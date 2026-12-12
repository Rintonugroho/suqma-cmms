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

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const mode = (searchParams.get('mode') || 'list').trim().toLowerCase();
    const date = searchParams.get('date') || getTodayWib();
    const daysRaw = Number(searchParams.get('days') || '1');
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.floor(daysRaw), 1), 7) : 1;
    const endOffset = days - 1;
    const requestedPic = searchParams.get('pic') || 'ALL';
    const freq = (searchParams.get('freq') || 'NON_HARIAN').trim().toUpperCase();

    await ensureAssetLifecycleColumns();
    const effectivePic = canViewAllCmms(user.role_akses) ? requestedPic : user.nama_panggilan;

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
          COUNT(*) FILTER (WHERE UPPER(COALESCE(j.status, '')) LIKE 'NG%')::int AS ng_count,
          ARRAY_AGG(DISTINCT COALESCE(NULLIF(TRIM(j.kode_equipment), ''), LEFT(COALESCE(j.equipment, 'PM'), 12))) AS equip_codes
        FROM jadwal_pm j
        WHERE j.date >= ${monthStart}::date
          AND j.date < (${monthStart}::date + INTERVAL '1 month')
          AND (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
          AND NOT EXISTS (
            SELECT 1 FROM master_equipment_sub me
            WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(j.kode_equipment))
              AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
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

      let nearestDate: string | null = null;
      if (calRows.length === 0) {
        const [nextRow, prevRow] = await Promise.all([
          sql`
            SELECT MIN(date)::text AS d
            FROM jadwal_pm
            WHERE date >= (${monthStart}::date + INTERVAL '1 month')::date
              AND (${effectivePic} = 'ALL' OR responsible_party = ${effectivePic})
              AND NOT EXISTS (
                SELECT 1 FROM master_equipment_sub me
                WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(jadwal_pm.kode_equipment))
                  AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
              )
          `,
          sql`
            SELECT MAX(date)::text AS d
            FROM jadwal_pm
            WHERE date < ${monthStart}::date
              AND (${effectivePic} = 'ALL' OR responsible_party = ${effectivePic})
              AND NOT EXISTS (
                SELECT 1 FROM master_equipment_sub me
                WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(jadwal_pm.kode_equipment))
                  AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
              )
          `,
        ]);
        nearestDate =
          (nextRow[0]?.d ? String(nextRow[0].d).slice(0, 10) : null) ||
          (prevRow[0]?.d ? String(prevRow[0].d).slice(0, 10) : null);
      }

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

    const rows = await sql`
      SELECT
        j.id_jadwal, j.week_no, j.date, j.day, j.grup_equipment,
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
        AND NOT EXISTS (
          SELECT 1 FROM master_equipment_sub me
          WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(j.kode_equipment))
            AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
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
      ORDER BY
        j.date ASC,
        CASE
          WHEN LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(stop|shutdown|loto|off|mati)' THEN 0
          WHEN LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(standby|praoperasi|pra-operasi)' THEN 1
          ELSE 2
        END ASC,
        j.kode_equipment ASC,
        j.kode_task ASC
      LIMIT 800
    `;

    let nearestDate: string | null = null;
    if (rows.length === 0) {
      const [nextRow, prevRow] = await Promise.all([
        sql`
          SELECT MIN(date)::text AS d
          FROM jadwal_pm
          WHERE date > (${date}::date + ${endOffset}::int)
            AND (${effectivePic} = 'ALL' OR responsible_party = ${effectivePic})
            AND NOT EXISTS (
              SELECT 1 FROM master_equipment_sub me
              WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(jadwal_pm.kode_equipment))
                AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
            )
        `,
        sql`
          SELECT MAX(date)::text AS d
          FROM jadwal_pm
          WHERE date < ${date}::date
            AND (${effectivePic} = 'ALL' OR responsible_party = ${effectivePic})
            AND NOT EXISTS (
              SELECT 1 FROM master_equipment_sub me
              WHERE UPPER(TRIM(me.kode_equipment)) = UPPER(TRIM(jadwal_pm.kode_equipment))
                AND UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'INACTIVE')
            )
        `,
      ]);
      nearestDate =
        (nextRow[0]?.d ? String(nextRow[0].d).slice(0, 10) : null) ||
        (prevRow[0]?.d ? String(prevRow[0].d).slice(0, 10) : null);
    }

    return NextResponse.json({ data: rows, nearestDate });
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
      new_pic,
      hasil,
      comment,
      create_spk_ng,
      nilai_aktual,
    } = body;

    if (mode === 'REASSIGN_SINGLE') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengubah PIC PM.' }, { status: 403 });
      }
      await sql`
        UPDATE jadwal_pm
        SET responsible_party = ${String(new_pic)}
        WHERE id_jadwal = ${Number(id_jadwal)}
      `;
      return NextResponse.json({ success: true, message: `PIC jadwal PM diubah ke ${new_pic}.` });
    }

    if (mode === 'REASSIGN_EQUIPMENT') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengalokasikan PIC mesin.' }, { status: 403 });
      }
      if (!kode_equipment || !new_pic) {
        return NextResponse.json({ error: 'Pilih equipment dan teknisi PIC tujuan.' }, { status: 400 });
      }

      await sql`
        UPDATE master_task_list
        SET pelaksana_usulan = ${String(new_pic)}
        WHERE kode_equipment = ${String(kode_equipment)}
      `;
      const updatedJadwal = await sql`
        UPDATE jadwal_pm
        SET responsible_party = ${String(new_pic)}
        WHERE kode_equipment = ${String(kode_equipment)}
          AND LOWER(TRIM(COALESCE(status, 'open'))) = 'open'
        RETURNING id_jadwal
      `;

      return NextResponse.json({
        success: true,
        message: `PIC mesin ${kode_equipment} berhasil diubah ke ${new_pic} (${updatedJadwal.length} jadwal Open diperbarui).`,
      });
    }

    const existingRows = await sql`
      SELECT
        j.*,
        COALESCE(t.is_predictive, FALSE) AS is_predictive,
        t.parameter_ukur, t.satuan_ukur,
        t.batas_min, t.batas_warning, t.batas_max, t.aturan_eval
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE j.id_jadwal = ${Number(id_jadwal)}
        AND (${isCmmsAdmin(user.role_akses)} OR j.responsible_party = ${user.nama_panggilan})
      LIMIT 1
    `;

    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: 'Jadwal PM tidak ditemukan atau bukan tugas Anda.' }, { status: 403 });
    }

    let numericValue: number | null = null;
    let evalStatus: string | null = null;
    let effectiveHasil = hasil === 'NG' ? 'NG' : 'OK';
    const unit = existing.satuan_ukur ? String(existing.satuan_ukur) : null;

    if (existing.is_predictive) {
      const parsed =
        nilai_aktual !== undefined && nilai_aktual !== null && String(nilai_aktual).trim() !== ''
          ? Number(nilai_aktual)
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
      numericValue !== null
        ? `Aktual: ${numericValue}${unit ? ' ' + unit : ''} (${evalStatus})`
        : null;
    const mergedComment = [
      `[${user.nama_panggilan}]`,
      measurementNote,
      comment ? String(comment).trim() : effectiveHasil === 'OK' ? 'OK' : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const updated = await sql`
      UPDATE jadwal_pm
      SET
        status = ${effectiveHasil === 'NG' ? 'NG - Escalated' : 'Closed'},
        comment = ${mergedComment},
        nilai_aktual = ${numericValue},
        satuan_aktual = ${unit},
        hasil_eval = ${evalStatus},
        executed_at = NOW(),
        executed_by = ${user.nama_panggilan}
      WHERE id_jadwal = ${Number(id_jadwal)}
      RETURNING *
    `;

    const pmRow = updated[0];
    let createdSpk = null;

    if (effectiveHasil === 'NG' && create_spk_ng) {
      const thresholdSummary = existing.is_predictive
        ? ` | ${measurementNote} | Standar: ${formatThresholdLabel(existing)}`
        : '';
      const masalahText = `[TEMUAN NG PM ${pmRow.kode_task}] ${pmRow.maintenance_task}${thresholdSummary} | Catatan: ${comment || '-'}`;
      const requesterText = `PM Inspection (${user.nama_panggilan})`;

      const spkRes = await sql`
        WITH next_num AS (
          SELECT nextval('spk_corrective_no_spk_seq')::int AS next_no
        )
        INSERT INTO spk_corrective (
          no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
          requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
          kondisi_mesin_saat_lapor, masalah, teknisi, status, jenis_spk
        )
        SELECT
          next_no, NOW(), '6. Maintenance', '1', CURRENT_DATE, LOCALTIME(0),
          ${requesterText},
          ${pmRow.grup_equipment}, ${pmRow.equipment}, ${pmRow.sub_equipment},
          ${pmRow.kode_sub_equipment}, 'RUNNING ABNORMAL / MASIH JALAN',
          ${masalahText},
          ${user.nama_panggilan}, 'OPEN', 'CORRECTIVE'
        FROM next_num
        RETURNING no_spk, tanggal, jam_kejadian
      `;
      const spkRow = spkRes[0];
      createdSpk = spkRow?.no_spk;

      if (spkRow) {
        await notifyNewSpk({
          no_spk: spkRow.no_spk,
          assignedTo: user.nama_panggilan,
          tanggal: spkRow.tanggal,
          jam_kejadian: spkRow.jam_kejadian,
          departemen: '6. Maintenance',
          shift: '1',
          requester: requesterText,
          equipment: pmRow.equipment,
          sub_equipment: pmRow.sub_equipment,
          kondisi_mesin_saat_lapor: 'RUNNING ABNORMAL / MASIH JALAN',
          masalah: masalahText,
        });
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
