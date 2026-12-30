import { canViewAllCmms, isCmmsAdmin } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { notifyNewSpk } from '@/lib/notify';
import { evaluatePdmValue, formatThresholdLabel } from '@/lib/pdm';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function isValidCalendarYmd(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

const EVAL_SEVERITY: Record<string, number> = {
  NG: 5,
  WARNING: 4,
  NORMAL: 3,
  INFO: 2,
  BELUM_DIEVALUASI: 1,
  NA: 0,
};

function pointSeverityScore(m: {
  nilai_aktual: number | null;
  aturan_eval: string;
  batas_min: number | null;
  batas_max: number | null;
}): number {
  const val = m.nilai_aktual;
  if (val === null || !Number.isFinite(val)) return -Infinity;
  const mode = m.aturan_eval.toUpperCase();
  if (mode === 'MIN_ONLY') {
    return -val; // lower value is worse
  }
  if (mode === 'RANGE') {
    if (m.batas_min !== null && m.batas_max !== null) {
      if (val < m.batas_min) return m.batas_min - val;
      if (val > m.batas_max) return val - m.batas_max;
      return Math.abs(val - (m.batas_min + m.batas_max) / 2);
    }
    if (m.batas_min !== null) return m.batas_min - val;
    if (m.batas_max !== null) return val - m.batas_max;
    return val;
  }
  return val; // MAX_ONLY / INFO_ONLY: higher value is worse
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const mode = (searchParams.get('mode') || 'list').trim().toLowerCase();
    const rawDateParam = searchParams.get('date');
    const date = rawDateParam !== null ? rawDateParam.trim() : getTodayWib();
    if (!isValidCalendarYmd(date)) {
      return NextResponse.json(
        { error: 'Parameter tanggal (date) tidak valid. Gunakan format YYYY-MM-DD yang benar.' },
        { status: 400 }
      );
    }
    const daysRaw = Number(searchParams.get('days') || '1');
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.floor(daysRaw), 1), 7) : 1;
    const endOffset = days - 1;
    const requestedPic = searchParams.get('pic') || 'ALL';
    const freq = (searchParams.get('freq') || 'NON_HARIAN').trim().toUpperCase();

    await ensureAssetLifecycleColumns();
    const effectivePic = canViewAllCmms(user.role_akses) ? requestedPic : user.nama_panggilan;

    async function findNearest(start: string, monthly: boolean) {
      const [row] = await sql`
        SELECT COALESCE(
          MIN(j.date) FILTER (WHERE j.date >= CASE WHEN ${monthly}::boolean
            THEN (${start}::date + INTERVAL '1 month')::date
            ELSE ${start}::date + ${endOffset + 1}::int END),
          MAX(j.date) FILTER (WHERE j.date < ${start}::date)
        )::text AS d
        FROM jadwal_pm j
        WHERE (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${freq} = 'ALL'
            OR ${freq} = 'SMART_UPCOMING'
            OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
            OR (${freq} = 'MINGGUAN' AND LOWER(j.frequency) LIKE '%minggu%')
            OR (${freq} = 'BULANAN' AND LOWER(j.frequency) LIKE '%bulan%')
            OR (${freq} = 'TAHUNAN' AND LOWER(j.frequency) LIKE '%tahun%')
          )
      `;
      return row?.d ? String(row.d).slice(0, 10) : null;
    }

    if (mode === 'calendar') {
      const rawMonth = (searchParams.get('month') || date.slice(0, 7)).trim();
      const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : getTodayWib().slice(0, 7);
      const monthStart = `${month}-01`;

      const calRows = await sql`
        SELECT
          j.date::text AS date_str,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(j.status, 'open')) <> 'open')::int AS done,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(j.status, 'open')) = 'open')::int AS open_count,
          COUNT(*) FILTER (WHERE UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')::int AS ng_count,
          ARRAY_AGG(DISTINCT COALESCE(NULLIF(TRIM(j.kode_equipment), ''), LEFT(COALESCE(j.equipment, 'PM'), 12))) AS equip_codes
        FROM jadwal_pm j
        WHERE j.date >= ${monthStart}::date
          AND j.date < (${monthStart}::date + INTERVAL '1 month')
          AND (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${freq} = 'ALL'
            OR ${freq} = 'SMART_UPCOMING'
            OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
            OR (${freq} = 'MINGGUAN' AND LOWER(j.frequency) LIKE '%minggu%')
            OR (${freq} = 'BULANAN' AND LOWER(j.frequency) LIKE '%bulan%')
            OR (${freq} = 'TAHUNAN' AND LOWER(j.frequency) LIKE '%tahun%')
          )
        GROUP BY j.date
        ORDER BY j.date ASC
      `;

      const nearestDate = calRows.length ? null : await findNearest(monthStart, true);

      return NextResponse.json(
        {
          month,
          days: calRows.map((r) => ({
            date: String(r.date_str || '').slice(0, 10),
            total: Number(r.total || 0),
            done: Number(r.done || 0),
            open: Number(r.open_count || 0),
            ng: Number(r.ng_count || 0),
            tags: Array.isArray(r.equip_codes)
              ? r.equip_codes.map((x: unknown) => String(x || '')).filter(Boolean).slice(0, 3)
              : [],
          })),
          nearestDate,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const rawQ = (searchParams.get('q') || '').trim();
    const qPattern = rawQ ? `%${rawQ}%` : null;
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const limit = Math.min(300, Math.max(20, Number(searchParams.get('limit') || 100) || 100));
    const offset = (page - 1) * limit;

    const [rows, countRows] = await Promise.all([
      sql`
        SELECT
          j.id_jadwal, j.week_no, j.date::text AS date, j.day, j.grup_equipment,
          j.kode_equipment, j.equipment, j.kode_sub_equipment, j.sub_equipment,
          j.kode_task, j.maintenance_task, j.frequency, j.kondisi_mesin,
          j.durasi_menit, j.responsible_party, j.comment, j.status,
          j.nilai_aktual, j.satuan_aktual, j.hasil_eval, j.executed_at, j.executed_by,
          t.metode_pemeriksaan, t.kriteria_standar,
          COALESCE(t.is_predictive, FALSE) AS is_predictive,
          t.parameter_ukur, t.satuan_ukur,
          t.batas_min, t.batas_warning, t.batas_max, t.aturan_eval
        FROM jadwal_pm j
        LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
        WHERE j.date >= ${date}::date
          AND j.date <= (${date}::date + ${endOffset}::int)
          AND (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${freq} = 'ALL'
            OR (${freq} = 'SMART_UPCOMING' AND (j.date = ${date}::date OR LOWER(j.frequency) <> 'harian'))
            OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
            OR (${freq} = 'MINGGUAN' AND LOWER(j.frequency) LIKE '%minggu%')
            OR (${freq} = 'BULANAN' AND LOWER(j.frequency) LIKE '%bulan%')
            OR (${freq} = 'TAHUNAN' AND LOWER(j.frequency) LIKE '%tahun%')
          )
          AND (
            ${qPattern}::text IS NULL
            OR COALESCE(j.equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.kode_equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.maintenance_task, '') ILIKE ${qPattern}
            OR COALESCE(j.kode_task, '') ILIKE ${qPattern}
            OR COALESCE(j.responsible_party, '') ILIKE ${qPattern}
          )
        ORDER BY
          j.date ASC,
          CASE
            WHEN LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(stop|shutdown|loto|off|mati)' THEN 0
            WHEN LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(standby|praoperasi|pra-operasi)' THEN 1
            ELSE 2
          END ASC,
          j.kode_equipment ASC,
          j.kode_task ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM jadwal_pm j
        WHERE j.date >= ${date}::date
          AND j.date <= (${date}::date + ${endOffset}::int)
          AND (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${freq} = 'ALL'
            OR (${freq} = 'SMART_UPCOMING' AND (j.date = ${date}::date OR LOWER(j.frequency) <> 'harian'))
            OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
            OR (${freq} = 'MINGGUAN' AND LOWER(j.frequency) LIKE '%minggu%')
            OR (${freq} = 'BULANAN' AND LOWER(j.frequency) LIKE '%bulan%')
            OR (${freq} = 'TAHUNAN' AND LOWER(j.frequency) LIKE '%tahun%')
          )
          AND (
            ${qPattern}::text IS NULL
            OR COALESCE(j.equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.kode_equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(j.maintenance_task, '') ILIKE ${qPattern}
            OR COALESCE(j.kode_task, '') ILIKE ${qPattern}
            OR COALESCE(j.responsible_party, '') ILIKE ${qPattern}
          )
      `,
    ]);

    let enrichedRows = rows;
    if (rows.length > 0) {
      const taskCodes = Array.from(new Set(rows.map((r) => String(r.kode_task || '')).filter(Boolean)));
      const jadwalIds = rows.map((r) => Number(r.id_jadwal)).filter((n) => Number.isFinite(n));
      let measurementConfigError: string | null = null;
      const [ptRows, measRows] = await Promise.all([
        sql`
          SELECT id_point, kode_task, point_key, point_label, group_label, unit,
                 batas_min, batas_warning, batas_max, aturan_eval,
                 is_primary, is_required, allow_na, sort_order
          FROM pm_measurement_points
          WHERE kode_task = ANY(${taskCodes}::text[])
          ORDER BY sort_order ASC, id_point ASC
        `.catch((err) => {
          console.error('GET /api/pm gagal memuat pm_measurement_points:', err);
          measurementConfigError =
            'Konfigurasi titik pengukuran wajib gagal dimuat. Muat ulang halaman sebelum menyelesaikan checklist.';
          return null;
        }),
        sql`
          SELECT id_jadwal, point_key, point_label, group_label,
                 nilai_aktual::float8 AS nilai_aktual,
                 satuan, is_na, na_reason, hasil_eval, measured_at, measured_by
          FROM jadwal_pm_measurements
          WHERE id_jadwal = ANY(${jadwalIds}::bigint[])
          ORDER BY id_measurement ASC
        `.catch((err) => {
          console.error('GET /api/pm gagal memuat jadwal_pm_measurements:', err);
          return [];
        }),
      ]);
      const ptsByTask = new Map<string, unknown[]>();
      for (const p of ptRows || []) {
        const k = String(p.kode_task);
        const arr = ptsByTask.get(k) || [];
        arr.push(p);
        ptsByTask.set(k, arr);
      }
      const measByJadwal = new Map<number, unknown[]>();
      for (const m of measRows) {
        const jid = Number(m.id_jadwal);
        const arr = measByJadwal.get(jid) || [];
        arr.push(m);
        measByJadwal.set(jid, arr);
      }
      enrichedRows = rows.map((r) => ({
        ...r,
        measurement_points: ptRows ? ptsByTask.get(String(r.kode_task)) || [] : [],
        measurements: measByJadwal.get(Number(r.id_jadwal)) || [],
        measurement_config_failed: Boolean(measurementConfigError),
        measurement_config_error: measurementConfigError,
      }));
    }

    const nearestDate = rows.length ? null : await findNearest(date, false);

    const total = Number(countRows[0]?.total ?? enrichedRows.length);
    return NextResponse.json({
      data: enrichedRows,
      nearestDate,
      pagination: {
        page,
        limit,
        total,
        shown: enrichedRows.length,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat jadwal PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const {
      mode,
      id_jadwal,
      kode_equipment,
      kode_sub_equipment,
      frequency,
      new_pic,
      hasil,
      comment,
      create_spk_ng,
      nilai_aktual,
      measurements,
    } = body;

    if (mode === 'REASSIGN_SINGLE') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengubah PIC PM.' }, { status: 403 });
      }
      const idJadwalNum = Number(id_jadwal);
      if (!Number.isSafeInteger(idJadwalNum) || idJadwalNum <= 0) {
        return NextResponse.json({ error: 'ID jadwal PM tidak valid.' }, { status: 400 });
      }
      const targetPic = String(new_pic || '').trim();
      if (!targetPic) {
        return NextResponse.json({ error: 'Pilih teknisi PIC tujuan.' }, { status: 400 });
      }
      const validTech = await sql`
        SELECT nama_panggilan
        FROM master_teknisi
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${targetPic})
          AND aktif = TRUE
          AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
        LIMIT 1
      `;
      if (!validTech[0]) {
        return NextResponse.json(
          { error: `Teknisi "${targetPic}" tidak terdaftar atau tidak aktif di master_teknisi.` },
          { status: 400 }
        );
      }
      const canonicalPic = String(validTech[0].nama_panggilan);
      const updated = await sql`
        UPDATE jadwal_pm
        SET responsible_party = ${canonicalPic}
        WHERE id_jadwal = ${idJadwalNum}
          AND UPPER(TRIM(COALESCE(status, 'OPEN'))) = 'OPEN'
        RETURNING id_jadwal
      `;
      if (!updated[0]) {
        const existsRow = await sql`
          SELECT status FROM jadwal_pm WHERE id_jadwal = ${idJadwalNum} LIMIT 1
        `;
        if (!existsRow[0]) {
          return NextResponse.json({ error: 'Jadwal PM tidak ditemukan.' }, { status: 404 });
        }
        return NextResponse.json(
          { error: 'Jadwal PM ini sudah selesai dikerjakan dan tidak dapat diganti PIC-nya.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ success: true, message: `PIC jadwal PM diubah ke ${canonicalPic}.` });
    }

    if (mode === 'REASSIGN_EQUIPMENT') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengalokasikan PIC mesin.' }, { status: 403 });
      }

      const targetPic = String(new_pic || '').trim();
      const targetEquip = String(kode_equipment || '').trim();
      const targetSubEquip = String(kode_sub_equipment || 'ALL').trim() || 'ALL';
      const targetFreq = String(frequency || 'ALL').trim() || 'ALL';
      const targetFreqUpper = targetFreq.toUpperCase();

      if (!targetPic) {
        return NextResponse.json({ error: 'Pilih teknisi PIC tujuan.' }, { status: 400 });
      }
      if (!targetEquip) {
        return NextResponse.json({ error: 'Pilih equipment (atau Semua Equipment dengan filter frekuensi).' }, { status: 400 });
      }
      const isAllEquip = targetEquip.toUpperCase() === 'ALL';
      const isAllSub = targetSubEquip.toUpperCase() === 'ALL';
      const isAllFreq = targetFreqUpper === 'ALL';
      const isNonHarian = targetFreqUpper === 'NON_HARIAN';

      if (isAllEquip && isAllSub && isAllFreq) {
        return NextResponse.json(
          { error: 'Pilih minimal Equipment atau Frekuensi spesifik agar tidak mengubah seluruh jadwal pabrik sekaligus.' },
          { status: 400 }
        );
      }

      const validTech = await sql`
        SELECT nama_panggilan
        FROM master_teknisi
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${targetPic})
          AND aktif = TRUE
          AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
        LIMIT 1
      `;
      if (!validTech[0]) {
        return NextResponse.json(
          { error: `Teknisi "${targetPic}" tidak terdaftar atau tidak aktif di master_teknisi.` },
          { status: 400 }
        );
      }
      const canonicalPic = String(validTech[0].nama_panggilan);

      const [taskRes, jadwalRes] = await sql.transaction((txn) => [
        txn`
          WITH upd AS (
            UPDATE master_task_list
            SET pelaksana_usulan = ${canonicalPic}
            WHERE (${isAllEquip}::boolean OR kode_equipment = ${targetEquip})
              AND (${isAllSub}::boolean OR kode_sub_equipment = ${targetSubEquip})
              AND (
                ${isAllFreq}::boolean
                OR (${isNonHarian}::boolean AND LOWER(TRIM(COALESCE(frekuensi, ''))) <> 'harian')
                OR (NOT ${isNonHarian}::boolean AND LOWER(TRIM(COALESCE(frekuensi, ''))) = LOWER(${targetFreq}))
              )
            RETURNING 1
          )
          SELECT COUNT(*)::int AS cnt FROM upd
        `,
        txn`
          WITH upd AS (
            UPDATE jadwal_pm
            SET responsible_party = ${canonicalPic}
            WHERE (${isAllEquip}::boolean OR kode_equipment = ${targetEquip})
              AND (${isAllSub}::boolean OR kode_sub_equipment = ${targetSubEquip})
              AND (
                ${isAllFreq}::boolean
                OR (${isNonHarian}::boolean AND LOWER(TRIM(COALESCE(frequency, ''))) <> 'harian')
                OR (NOT ${isNonHarian}::boolean AND LOWER(TRIM(COALESCE(frequency, ''))) = LOWER(${targetFreq}))
              )
              AND LOWER(TRIM(COALESCE(status, 'open'))) = 'open'
            RETURNING 1
          )
          SELECT COUNT(*)::int AS cnt FROM upd
        `,
      ]);

      const updatedTasks = Number(taskRes?.[0]?.cnt ?? 0);
      const updatedJadwal = Number(jadwalRes?.[0]?.cnt ?? 0);

      const scopeParts: string[] = [isAllEquip ? 'Semua Equipment' : targetEquip];
      if (!isAllSub) scopeParts.push(`Sub: ${targetSubEquip}`);
      if (!isAllFreq) scopeParts.push(`Frekuensi: ${isNonHarian ? 'Non-Harian' : targetFreq}`);

      return NextResponse.json({
        success: true,
        updatedTasks,
        updatedJadwal,
        message:
          updatedTasks === 0 && updatedJadwal === 0
            ? `Tidak ada task PM yang cocok dengan filter (${scopeParts.join(' · ')}).`
            : `PIC (${scopeParts.join(' · ')}) diubah ke ${canonicalPic} — ${updatedTasks} Master Task & ${updatedJadwal.toLocaleString('id-ID')} jadwal Open diperbarui.`,
      });
    }

    const idJadwalNum = Number(id_jadwal);
    if (!Number.isSafeInteger(idJadwalNum) || idJadwalNum <= 0) {
      return NextResponse.json({ error: 'ID jadwal PM tidak valid.' }, { status: 400 });
    }

    const existingRows = await sql`
      SELECT
        j.*,
        COALESCE(t.is_predictive, FALSE) AS is_predictive,
        t.parameter_ukur, t.satuan_ukur,
        t.batas_min, t.batas_warning, t.batas_max, t.aturan_eval
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE j.id_jadwal = ${idJadwalNum}
        AND (${isCmmsAdmin(user.role_akses)} OR j.responsible_party = ${user.nama_panggilan})
      LIMIT 1
    `;

    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: 'Jadwal PM tidak ditemukan atau bukan tugas Anda.' }, { status: 403 });
    }

    if (String(existing.status || 'OPEN').trim().toUpperCase() !== 'OPEN') {
      return NextResponse.json(
        { error: 'Jadwal PM ini sudah selesai dikerjakan.' },
        { status: 409 }
      );
    }

    let pointDefs;
    try {
      pointDefs = await sql`
        SELECT id_point, kode_task, point_key, point_label, group_label, unit,
               batas_min, batas_warning, batas_max, aturan_eval,
               is_primary, is_required, allow_na, sort_order
        FROM pm_measurement_points
        WHERE kode_task = ${String(existing.kode_task)}
        ORDER BY sort_order ASC, id_point ASC
      `;
    } catch (cfgErr) {
      console.error('PATCH /api/pm gagal memuat pm_measurement_points:', cfgErr);
      return NextResponse.json(
        {
          error:
            'Konfigurasi titik pengukuran wajib gagal dimuat. Penyimpanan checklist diblokir sampai seluruh konfigurasi berhasil divalidasi.',
        },
        { status: 503 }
      );
    }

    let numericValue: number | null = null;
    let evalStatus: string | null = null;
    let effectiveHasil = hasil === 'NG' ? 'NG' : 'OK';
    let unit = existing.satuan_ukur ? String(existing.satuan_ukur) : null;
    const savedSummaries: string[] = [];
    const ngPointSummaries: string[] = [];
    const toPersist: Array<{
      point_key: string;
      point_label: string;
      group_label: string | null;
      nilai_aktual: number | null;
      satuan: string;
      is_na: boolean;
      na_reason: string | null;
      hasil_eval: string;
      is_primary: boolean;
      aturan_eval: string;
      batas_min: number | null;
      batas_max: number | null;
    }> = [];

    if (pointDefs.length > 0) {
      const incomingList: Array<Record<string, unknown>> = Array.isArray(measurements) ? measurements : [];
      const byKey = new Map<string, Record<string, unknown>>();
      for (const item of incomingList) {
        if (item && typeof item.point_key === 'string') {
          byKey.set(item.point_key.trim(), item);
        }
      }

      // toPersist diinisialisasi di atas agar dapat disimpan atomik bersama jadwal_pm & SPK

      for (const pt of pointDefs) {
        const key = String(pt.point_key);
        const label = String(pt.point_label);
        const ptUnit = String(pt.unit || '');
        const rec = byKey.get(key);
        const isNa = Boolean(rec?.is_na);
        const naReason = rec?.na_reason ? String(rec.na_reason).trim() : '';
        const rawVal = rec?.nilai_aktual;
        const hasVal = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '';

        if (isNa) {
          if (!pt.allow_na) {
            return NextResponse.json(
              { error: `Titik ukur "${label}" wajib diisi angka (tidak boleh N/A).` },
              { status: 400 }
            );
          }
          if (!naReason) {
            return NextResponse.json(
              { error: `Titik ukur "${label}" ditandai N/A — wajib isi alasan.` },
              { status: 400 }
            );
          }
          toPersist.push({
            point_key: key,
            point_label: label,
            group_label: pt.group_label ? String(pt.group_label) : null,
            nilai_aktual: null,
            satuan: ptUnit,
            is_na: true,
            na_reason: naReason,
            hasil_eval: 'NA',
            is_primary: Boolean(pt.is_primary),
            aturan_eval: pt.aturan_eval ? String(pt.aturan_eval) : 'MAX_ONLY',
            batas_min: pt.batas_min !== null && pt.batas_min !== undefined ? Number(pt.batas_min) : null,
            batas_max: pt.batas_max !== null && pt.batas_max !== undefined ? Number(pt.batas_max) : null,
          });
          savedSummaries.push(`${label}: N/A (${naReason})`);
          continue;
        }

        if (!hasVal) {
          if (pt.is_required) {
            return NextResponse.json(
              { error: `Titik ukur "${label}" (${ptUnit}) wajib diisi angka atau tandai N/A dengan alasan.` },
              { status: 400 }
            );
          }
          continue;
        }

        const parsed = Number(String(rawVal).replace(',', '.'));
        if (!Number.isFinite(parsed)) {
          return NextResponse.json(
            { error: `Nilai untuk "${label}" harus berupa angka valid.` },
            { status: 400 }
          );
        }

        const ptCfg = {
          aturan_eval: pt.aturan_eval ? String(pt.aturan_eval) : 'MAX_ONLY',
          batas_min: pt.batas_min !== null && pt.batas_min !== undefined ? Number(pt.batas_min) : null,
          batas_warning:
            pt.batas_warning !== null && pt.batas_warning !== undefined ? Number(pt.batas_warning) : null,
          batas_max: pt.batas_max !== null && pt.batas_max !== undefined ? Number(pt.batas_max) : null,
          satuan_ukur: ptUnit,
        };
        const ptEval = evaluatePdmValue(parsed, ptCfg);

        toPersist.push({
          point_key: key,
          point_label: label,
          group_label: pt.group_label ? String(pt.group_label) : null,
          nilai_aktual: parsed,
          satuan: ptUnit,
          is_na: false,
          na_reason: null,
          hasil_eval: ptEval,
          is_primary: Boolean(pt.is_primary),
          aturan_eval: ptCfg.aturan_eval,
          batas_min: ptCfg.batas_min,
          batas_max: ptCfg.batas_max,
        });
        savedSummaries.push(ptEval === 'INFO' ? `${label}: ${parsed} ${ptUnit}` : `${label}: ${parsed} ${ptUnit} (${ptEval})`);
        if (ptEval === 'NG') {
          effectiveHasil = 'NG';
          ngPointSummaries.push(`${label}: ${parsed} ${ptUnit} [Standar: ${formatThresholdLabel(ptCfg)}]`);
        }
      }

      // Pengukuran akan disimpan secara atomik di dalam sql.transaction di bawah

      // Sinkronkan nilai primary ke jadwal_pm hanya untuk task predictive eksisting
      // agar tren Analytics lama tidak pernah mencampur satuan/titik berbeda
      if (existing.is_predictive) {
        const primaryNumeric = toPersist.filter((m) => m.is_primary && !m.is_na && m.nilai_aktual !== null);
        if (primaryNumeric.length > 0) {
          const worst = primaryNumeric.reduce((a, b) => {
            const sevA = EVAL_SEVERITY[a.hasil_eval] ?? 0;
            const sevB = EVAL_SEVERITY[b.hasil_eval] ?? 0;
            if (sevB !== sevA) return sevB > sevA ? b : a;
            return pointSeverityScore(b) > pointSeverityScore(a) ? b : a;
          });
          numericValue = worst.nilai_aktual;
          unit = worst.satuan;
        }
      }

      if (toPersist.length === 0) evalStatus = null;
      else if (toPersist.some((m) => m.hasil_eval === 'NG')) evalStatus = 'NG';
      else if (toPersist.some((m) => m.hasil_eval === 'WARNING')) evalStatus = 'WARNING';
      else if (toPersist.some((m) => m.hasil_eval === 'NORMAL')) evalStatus = 'NORMAL';
      else if (toPersist.some((m) => m.hasil_eval === 'BELUM_DIEVALUASI')) evalStatus = 'BELUM_DIEVALUASI';
      else if (toPersist.some((m) => m.hasil_eval === 'INFO')) evalStatus = 'INFO';
      else if (toPersist.some((m) => m.hasil_eval === 'NA') && toPersist.every((m) => m.hasil_eval === 'NA')) evalStatus = 'NA';
    } else if (existing.is_predictive) {
      const parsed =
        nilai_aktual !== undefined && nilai_aktual !== null && String(nilai_aktual).trim() !== ''
          ? Number(String(nilai_aktual).replace(',', '.'))
          : NaN;

      if (!Number.isFinite(parsed)) {
        return NextResponse.json(
          {
            error: `Task ini wajib diisi nilai ukur aktual (${existing.parameter_ukur || 'Angka'}${unit ? ' dalam ' + unit : ''}).`,
          },
          { status: 400 }
        );
      }

      numericValue = parsed;
      evalStatus = evaluatePdmValue(parsed, {
        aturan_eval: existing.aturan_eval,
        batas_min: existing.batas_min,
        batas_warning: existing.batas_warning,
        batas_max: existing.batas_max,
        satuan_ukur: unit,
      });

      if (evalStatus === 'NG') {
        effectiveHasil = 'NG';
      }
    }

    const measurementNote =
      savedSummaries.length > 0
        ? savedSummaries.join('; ')
        : numericValue !== null
          ? `Aktual: ${numericValue}${unit ? ' ' + unit : ''} (${evalStatus})`
          : null;
    const mergedComment = [
      `[${user.nama_panggilan}]`,
      measurementNote,
      comment ? String(comment).trim() : effectiveHasil === 'OK' ? 'OK' : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const wantsSpk = effectiveHasil === 'NG' && Boolean(create_spk_ng);
    const targetPmStatus = effectiveHasil === 'OK' ? 'Closed' : wantsSpk ? 'NG - Escalated' : 'NG - Pending';
    const thresholdSummary =
      ngPointSummaries.length > 0
        ? ` | Temuan NG: ${ngPointSummaries.join('; ')}`
        : existing.is_predictive
          ? ` | ${measurementNote} | Standar: ${formatThresholdLabel(existing)}`
          : '';
    const masalahText = `[TEMUAN NG PM ${existing.kode_task}] ${existing.maintenance_task}${thresholdSummary} | Catatan: ${comment || '-'}`;
    const requesterText = `PM Inspection (${user.nama_panggilan})`;
    const refKey = `PM-NG-${existing.id_jadwal}`;

    const txResults = await sql.transaction((txn) => [
      ...toPersist.map(
        (m) => txn`
          INSERT INTO jadwal_pm_measurements (
            id_jadwal, kode_task, point_key, point_label, group_label,
            nilai_aktual, satuan, is_na, na_reason, hasil_eval, measured_at, measured_by
          ) VALUES (
            ${Number(id_jadwal)}, ${String(existing.kode_task)}, ${m.point_key}, ${m.point_label}, ${m.group_label},
            ${m.nilai_aktual}, ${m.satuan}, ${m.is_na}, ${m.na_reason}, ${m.hasil_eval}, NOW(), ${user.nama_panggilan}
          )
          ON CONFLICT (id_jadwal, point_key) DO UPDATE SET
            point_label = EXCLUDED.point_label,
            group_label = EXCLUDED.group_label,
            nilai_aktual = EXCLUDED.nilai_aktual,
            satuan = EXCLUDED.satuan,
            is_na = EXCLUDED.is_na,
            na_reason = EXCLUDED.na_reason,
            hasil_eval = EXCLUDED.hasil_eval,
            measured_at = NOW(),
            measured_by = EXCLUDED.measured_by
        `
      ),
      txn`
        UPDATE jadwal_pm
        SET
          status = ${targetPmStatus},
          comment = ${mergedComment},
          nilai_aktual = ${numericValue},
          satuan_aktual = ${unit},
          hasil_eval = ${evalStatus},
          executed_at = NOW(),
          executed_by = ${user.nama_panggilan}
        WHERE id_jadwal = ${idJadwalNum}
          AND UPPER(TRIM(COALESCE(status, 'OPEN'))) = 'OPEN'
        RETURNING *
      `,
      ...(wantsSpk
        ? [
            txn`
              WITH existing_spk AS (
                UPDATE spk_corrective
                SET masalah = ${masalahText}
                WHERE ref_pm_key = ${refKey}
                RETURNING no_spk, tanggal, jam_kejadian, shift, FALSE AS is_new
              ),
              inserted_spk AS (
                INSERT INTO spk_corrective (
                  no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
                  requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
                  kondisi_mesin_saat_lapor, masalah, teknisi, status, jenis_spk, ref_pm_key
                )
                SELECT
                  nextval('spk_corrective_no_spk_seq')::int, NOW(), '6. Maintenance',
                  CASE
                    WHEN EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Asia/Jakarta')) >= 8 AND EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Asia/Jakarta')) < 16 THEN '1'
                    WHEN EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Asia/Jakarta')) >= 16 THEN '2'
                    ELSE '3'
                  END,
                  (NOW() AT TIME ZONE 'Asia/Jakarta')::date,
                  (NOW() AT TIME ZONE 'Asia/Jakarta')::time(0),
                  ${requesterText},
                  ${existing.grup_equipment}, ${existing.equipment}, ${existing.sub_equipment},
                  ${existing.kode_sub_equipment}, 'RUNNING ABNORMAL / MASIH JALAN',
                  ${masalahText},
                  ${user.nama_panggilan}, 'OPEN', 'CORRECTIVE', ${refKey}
                WHERE NOT EXISTS (SELECT 1 FROM existing_spk)
                ON CONFLICT (ref_pm_key) DO UPDATE SET masalah = EXCLUDED.masalah
                RETURNING no_spk, tanggal, jam_kejadian, shift, (xmax = 0) AS is_new
              )
              SELECT * FROM existing_spk
              UNION ALL
              SELECT * FROM inserted_spk
            `,
          ]
        : []),
    ]);

    const pmRow = txResults[toPersist.length]?.[0];
    if (!pmRow) {
      return NextResponse.json(
        { error: 'Jadwal PM ini sudah selesai dikerjakan.' },
        { status: 409 }
      );
    }
    let createdSpk: number | null = null;

    if (wantsSpk) {
      const spkRow = txResults[toPersist.length + 1]?.[0];
      createdSpk = spkRow ? Number(spkRow.no_spk) : null;

      if (spkRow && spkRow.is_new) {
        await notifyNewSpk({
          no_spk: spkRow.no_spk,
          assignedTo: user.nama_panggilan,
          tanggal: spkRow.tanggal,
          jam_kejadian: spkRow.jam_kejadian,
          departemen: '6. Maintenance',
          shift: String(spkRow.shift || '1'),
          requester: requesterText,
          equipment: pmRow?.equipment ?? existing.equipment,
          sub_equipment: pmRow?.sub_equipment ?? existing.sub_equipment,
          kondisi_mesin_saat_lapor: 'RUNNING ABNORMAL / MASIH JALAN',
          masalah: masalahText,
        }).catch((notifyErr) => console.error('Notifikasi SPK PM tertunda:', notifyErr));
      }
    }

    return NextResponse.json({
      success: true,
      pm: pmRow,
      evalStatus,
      escalatedNoSpk: createdSpk,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal update PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
