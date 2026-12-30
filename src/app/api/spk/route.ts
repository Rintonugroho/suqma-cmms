import { wibInstant, shiftWib, downtimeMinutes } from '@/lib/spk-time';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { notifyNewSpk } from '@/lib/notify';
import { canViewAllCmms } from '@/lib/roles';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

const ALLOWED_KONDISI_MESIN = [
  'BREAKDOWN / STOP TOTAL',
  'RUNNING ABNORMAL / MASIH JALAN',
  'SUPPORT / MODIFIKASI',
] as const;

function parseDateParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const canViewAll = canViewAllCmms(user.role_akses);
    const requestedScope = (searchParams.get('scope') || (canViewAll ? 'ALL' : 'ACCESSIBLE')).trim().toUpperCase();
    const scope = canViewAll
      ? requestedScope
      : requestedScope === 'MINE'
        ? 'MINE'
        : requestedScope === 'UNASSIGNED'
          ? 'UNASSIGNED'
          : 'ACCESSIBLE';
    const fromDate = parseDateParam(searchParams.get('from'));
    const toDate = parseDateParam(searchParams.get('to'));
    const rawNoSpk = (searchParams.get('no_spk') || '').trim().replace(/^#?(?:SPK-)?/i, '');
    const rawQ = (searchParams.get('q') || '').trim();
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const limit = Math.min(300, Math.max(10, Number(searchParams.get('limit') || 100) || 100));
    const offset = (page - 1) * limit;
    const userNick = String(user.nama_panggilan || '').trim().toLowerCase();
    const userFull = String(user.nama_karyawan || '').trim().toLowerCase();

    // Pencarian langsung berdasarkan nomor SPK (membedakan FOUND / RESTRICTED / NOT_FOUND)
    if (rawNoSpk) {
      if (!/^\d+$/.test(rawNoSpk)) {
        return NextResponse.json({
          data: [],
          lookup: { status: 'NOT_FOUND', no_spk: null },
          pagination: { page: 1, limit: 1, total: 0, totalPages: 1 },
        });
      }
      const noSpkNum = Number(rawNoSpk);
      const directRows = await sql`
        SELECT *, xmin::text AS version
        FROM spk_corrective
        WHERE no_spk = ${noSpkNum}
        LIMIT 1
      `;
      const found = directRows[0];
      if (!found) {
        return NextResponse.json({
          data: [],
          lookup: { status: 'NOT_FOUND', no_spk: noSpkNum },
          pagination: { page: 1, limit: 1, total: 0, totalPages: 1 },
        });
      }
      const techTokens = String(found.teknisi || '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      const isUnassigned = techTokens.length === 0 && String(found.jenis_spk || 'CORRECTIVE').toUpperCase() !== 'PREVENTIVE';
      const isMine = techTokens.some((t) => (userNick && t === userNick) || (userFull && t === userFull));
      const allowed =
        scope === 'ALL'
          ? canViewAll
          : scope === 'ACCESSIBLE'
            ? canViewAll || isUnassigned || isMine
            : scope === 'UNASSIGNED'
              ? isUnassigned
              : isMine;
      if (!allowed) {
        return NextResponse.json({
          data: [],
          lookup: { status: 'RESTRICTED', no_spk: noSpkNum },
          pagination: { page: 1, limit: 1, total: 0, totalPages: 1 },
        });
      }
      return NextResponse.json({
        data: [{ ...found, total_downtime_menit: downtimeMinutes(found) }],
        lookup: { status: 'FOUND', no_spk: noSpkNum },
        pagination: { page: 1, limit: 1, total: 1, totalPages: 1 },
      });
    }

    const cleanNumericQ = rawQ.replace(/^#?(?:SPK-)?/i, '');
    const exactNoSpk = /^\d+$/.test(cleanNumericQ) ? Number(cleanNumericQ) : null;
    const qPattern = rawQ ? `%${rawQ}%` : null;

    const [rows, countRows] = await Promise.all([
      sql`
        SELECT *, xmin::text AS version
        FROM spk_corrective
        WHERE (
            ${status} = 'ALL'
            OR (${status} = 'ACTIVE' AND UPPER(TRIM(status)) <> 'CLOSED')
            OR UPPER(TRIM(status)) = ${status}
          )
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (
            ${scope} = 'ALL'
            OR (${scope} = 'UNASSIGNED' AND (teknisi IS NULL OR TRIM(teknisi) = '') AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE')
            OR (
              ${scope} = 'ACCESSIBLE'
              AND (
                ((teknisi IS NULL OR TRIM(teknisi) = '') AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE')
                OR EXISTS (
                  SELECT 1
                  FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                  WHERE TRIM(t) <> ''
                    AND (
                      LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                      OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
                    )
                )
              )
            )
            OR (
              ${scope} NOT IN ('ALL', 'UNASSIGNED', 'ACCESSIBLE')
              AND EXISTS (
                SELECT 1
                FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE TRIM(t) <> ''
                  AND (
                    LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                    OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
                  )
              )
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR (${exactNoSpk}::int IS NOT NULL AND no_spk = ${exactNoSpk}::int)
            OR no_spk::text ILIKE ${qPattern}
            OR COALESCE(equipment, '') ILIKE ${qPattern}
            OR COALESCE(sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(masalah, '') ILIKE ${qPattern}
            OR COALESCE(requester, '') ILIKE ${qPattern}
            OR COALESCE(teknisi, '') ILIKE ${qPattern}
            OR COALESCE(departemen, '') ILIKE ${qPattern}
          )
        ORDER BY
          CASE WHEN ${exactNoSpk}::int IS NOT NULL AND no_spk = ${exactNoSpk}::int THEN 0 ELSE 1 END,
          CASE UPPER(TRIM(status))
            WHEN 'OPEN' THEN 1
            WHEN 'IN PROGRESS' THEN 2
            WHEN 'PENDING PART' THEN 3
            ELSE 4
          END,
          no_spk DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM spk_corrective
        WHERE (
            ${status} = 'ALL'
            OR (${status} = 'ACTIVE' AND UPPER(TRIM(status)) <> 'CLOSED')
            OR UPPER(TRIM(status)) = ${status}
          )
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (
            ${scope} = 'ALL'
            OR (${scope} = 'UNASSIGNED' AND (teknisi IS NULL OR TRIM(teknisi) = '') AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE')
            OR (
              ${scope} = 'ACCESSIBLE'
              AND (
                ((teknisi IS NULL OR TRIM(teknisi) = '') AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE')
                OR EXISTS (
                  SELECT 1
                  FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                  WHERE TRIM(t) <> ''
                    AND (
                      LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                      OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
                    )
                )
              )
            )
            OR (
              ${scope} NOT IN ('ALL', 'UNASSIGNED', 'ACCESSIBLE')
              AND EXISTS (
                SELECT 1
                FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE TRIM(t) <> ''
                  AND (
                    LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                    OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
                  )
              )
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR (${exactNoSpk}::int IS NOT NULL AND no_spk = ${exactNoSpk}::int)
            OR no_spk::text ILIKE ${qPattern}
            OR COALESCE(equipment, '') ILIKE ${qPattern}
            OR COALESCE(sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(masalah, '') ILIKE ${qPattern}
            OR COALESCE(requester, '') ILIKE ${qPattern}
            OR COALESCE(teknisi, '') ILIKE ${qPattern}
            OR COALESCE(departemen, '') ILIKE ${qPattern}
          )
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: rows.map((r) => ({ ...r, total_downtime_menit: downtimeMinutes(r) })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengambil data SPK';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

let idempotencyColumnReady: Promise<void> | null = null;
function ensureSpkIdempotencyColumn(): Promise<void> {
  if (!idempotencyColumnReady) {
    idempotencyColumnReady = (async () => {
      await sql`ALTER TABLE spk_corrective ADD COLUMN IF NOT EXISTS idempotency_key TEXT`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_spk_corrective_idempotency_key ON spk_corrective (idempotency_key) WHERE idempotency_key IS NOT NULL`;
    })().catch((err) => {
      idempotencyColumnReady = null;
      console.error("Gagal memastikan kolom idempotency_key spk_corrective:", err);
    });
  }
  return idempotencyColumnReady;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const departemen = String(body.departemen ?? '').trim();
    const tanggal = String(body.tanggal ?? '').trim();
    const jam_kejadian = String(body.jam_kejadian ?? '').trim();
    const requester = String(body.requester ?? '').trim();
    const grup_equipment = String(body.grup_equipment ?? '').trim();
    const equipment = String(body.equipment ?? '').trim();
    const sub_equipment = String(body.sub_equipment ?? '').trim();
    const kode_sub_equipment = String(body.kode_sub_equipment ?? '').trim();
    const masalah = String(body.masalah ?? '').trim();

    if (!departemen || !tanggal || !jam_kejadian || !requester || !equipment || !masalah) {
      return NextResponse.json({ error: 'Semua kolom wajib harus diisi.' }, { status: 400 });
    }

    const rawKondisi = String(body.kondisi_mesin_saat_lapor ?? '').trim().toUpperCase();
    const kondisi_mesin_saat_lapor =
      rawKondisi === ''
        ? 'BREAKDOWN / STOP TOTAL'
        : ALLOWED_KONDISI_MESIN.find((k) => k === rawKondisi) ?? null;
    if (!kondisi_mesin_saat_lapor) {
      return NextResponse.json(
        { error: 'Kondisi mesin saat lapor tidak valid.' },
        { status: 400 }
      );
    }

    const event = wibInstant(tanggal + 'T' + jam_kejadian);
    if (!event || Date.parse(event) > Date.now()) {
      return NextResponse.json({ error: 'Masukkan waktu kejadian yang sudah terjadi dalam WIB.' }, { status: 400 });
    }
    const shift = shiftWib(jam_kejadian);

    await ensureAssetLifecycleColumns().catch(() => {});
    const equipStatusRows = await sql`
      SELECT COALESCE(NULLIF(TRIM(status_aset), ''), 'ACTIVE') AS status_aset
      FROM master_equipment_sub
      WHERE UPPER(TRIM(equipment)) = UPPER(${equipment})
    `;
    if (equipStatusRows.length === 0) {
      return NextResponse.json(
        { error: `Equipment "${equipment}" tidak ditemukan pada master mesin.` },
        { status: 400 }
      );
    }
    const hasOperationalRow = equipStatusRows.some((r) => {
      const st = String(r.status_aset || 'ACTIVE').trim().toUpperCase();
      return st !== 'ON_ORDER' && st !== 'INACTIVE';
    });
    if (!hasOperationalRow) {
      const statuses = Array.from(
        new Set(equipStatusRows.map((r) => String(r.status_aset || '').trim().toUpperCase()))
      ).join('/');
      return NextResponse.json(
        {
          error: `Equipment "${equipment}" berstatus ${statuses} (tidak operasional) sehingga tidak dapat dibuatkan SPK lapangan.`,
        },
        { status: 400 }
      );
    }

    await ensureSpkIdempotencyColumn();

    const rawIdem = req.headers.get("x-idempotency-key") || (typeof body.idempotency_key === "string" ? body.idempotency_key : "");
    const idempotencyKey = rawIdem.trim().slice(0, 128) || null;
    const normalizedSub = sub_equipment || "UMUM / SELURUH MESIN";

    if (idempotencyKey) {
      const existingByKey = await sql`SELECT * FROM spk_corrective WHERE idempotency_key = ${idempotencyKey} LIMIT 1`;
      if (existingByKey[0]) {
        return NextResponse.json({ success: true, spk: existingByKey[0], notified: false, deduplicated: true });
      }
    }

    const recentDuplicate = await sql`
      SELECT * FROM spk_corrective
      WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND UPPER(TRIM(equipment)) = UPPER(TRIM(${equipment}))
        AND UPPER(TRIM(COALESCE(sub_equipment, ''))) = UPPER(TRIM(${normalizedSub}))
        AND LOWER(TRIM(masalah)) = LOWER(TRIM(${masalah}))
        AND LOWER(TRIM(requester)) = LOWER(TRIM(${requester}))
        AND tanggal = ${tanggal}::date
        AND jam_kejadian = ${jam_kejadian}::time
        AND timestamp_input >= NOW() - INTERVAL '2 minutes'
      ORDER BY id_spk DESC
      LIMIT 1
    `;
    if (recentDuplicate[0]) {
      return NextResponse.json({ success: true, spk: recentDuplicate[0], notified: false, deduplicated: true });
    }

    const validSubKode =
      !kode_sub_equipment || kode_sub_equipment.endsWith('-ALL') ? null : kode_sub_equipment;

    let inserted;
    try {
      inserted = await sql`
        WITH next_num AS (
          SELECT nextval('spk_corrective_no_spk_seq')::int AS next_no
        )
        INSERT INTO spk_corrective (
          no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
          requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
          kondisi_mesin_saat_lapor, masalah, status, stop_at, idempotency_key
        )
        SELECT
          next_no, NOW(), ${departemen}, ${shift}, ${tanggal}, ${jam_kejadian},
          ${requester}, ${grup_equipment || ''}, ${equipment},
          ${normalizedSub}, ${validSubKode},
          ${kondisi_mesin_saat_lapor}, ${masalah}, 'OPEN',
          CASE WHEN ${kondisi_mesin_saat_lapor} = 'BREAKDOWN / STOP TOTAL' THEN (${tanggal}::date + ${jam_kejadian}::time) AT TIME ZONE 'Asia/Jakarta' END,
          ${idempotencyKey}
        FROM next_num
        RETURNING *
      `;
    } catch (insertErr: unknown) {
      const pgCode = typeof insertErr === 'object' && insertErr !== null && 'code' in insertErr ? String((insertErr as { code?: unknown }).code) : '';
      if (pgCode === '23505' && idempotencyKey) {
        const raced = await sql`SELECT * FROM spk_corrective WHERE idempotency_key = ${idempotencyKey} LIMIT 1`;
        if (raced[0]) {
          return NextResponse.json({ success: true, spk: raced[0], notified: false, deduplicated: true });
        }
      }
      throw insertErr;
    }

    const createdSpk = inserted[0];
    if (createdSpk?.id_spk) {
      await sql`
        INSERT INTO spk_status_history (id_spk, from_status, to_status, changed_at, changed_by, note)
        VALUES (
          ${Number(createdSpk.id_spk)},
          NULL,
          'OPEN',
          COALESCE(${createdSpk.timestamp_input || null}::timestamptz, NOW()),
          ${String(requester || '').slice(0, 100)},
          'SPK dibuat'
        )
      `.catch((e) => console.error('Gagal catat initial spk_status_history', e));
    }
    let notified = false;
    if (createdSpk) {
      notified = await notifyNewSpk({
        no_spk: createdSpk.no_spk,
        tanggal,
        jam_kejadian,
        departemen,
        shift,
        requester,
        equipment,
        sub_equipment: sub_equipment || 'UMUM / SELURUH MESIN',
        kondisi_mesin_saat_lapor,
        masalah,
      });
    }

    return NextResponse.json({ success: true, spk: createdSpk, notified });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan SPK';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
