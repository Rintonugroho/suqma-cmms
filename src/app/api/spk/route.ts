import { wibInstant, shiftWib, downtimeMinutes } from '@/lib/spk-time';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { notifyNewSpk } from '@/lib/notify';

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
    const scope = (searchParams.get('scope') || 'ALL').trim().toUpperCase();
    const fromDate = parseDateParam(searchParams.get('from'));
    const toDate = parseDateParam(searchParams.get('to'));

    let rows;

    if (scope === 'ALL') {
      rows = await sql`
        SELECT *, xmin::text AS version
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(TRIM(status)) = ${status})
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
        ORDER BY
          CASE UPPER(TRIM(status))
            WHEN 'OPEN' THEN 1
            WHEN 'IN PROGRESS' THEN 2
            WHEN 'PENDING PART' THEN 3
            ELSE 4
          END,
          no_spk DESC
        LIMIT 300
      `;
    } else if (scope === 'UNASSIGNED') {
      rows = await sql`
        SELECT *, xmin::text AS version
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(TRIM(status)) = ${status})
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (teknisi IS NULL OR TRIM(teknisi) = '')
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        ORDER BY
          CASE UPPER(TRIM(status))
            WHEN 'OPEN' THEN 1
            WHEN 'IN PROGRESS' THEN 2
            WHEN 'PENDING PART' THEN 3
            ELSE 4
          END,
          no_spk DESC
        LIMIT 200
      `;
    } else {
      rows = await sql`
        SELECT *, xmin::text AS version
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(TRIM(status)) = ${status})
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND EXISTS (
            SELECT 1
            FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
            WHERE TRIM(t) <> ''
              AND (
                LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
              )
          )
        ORDER BY
          CASE UPPER(TRIM(status))
            WHEN 'OPEN' THEN 1
            WHEN 'IN PROGRESS' THEN 2
            WHEN 'PENDING PART' THEN 3
            ELSE 4
          END,
          no_spk DESC
        LIMIT 300
      `;
    }

    return NextResponse.json({ data: rows.map((r) => ({ ...r, total_downtime_menit: downtimeMinutes(r) })) });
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
    const {
      departemen,
      tanggal,
      jam_kejadian,
      requester,
      grup_equipment,
      equipment,
      sub_equipment,
      kode_sub_equipment,
      kondisi_mesin_saat_lapor,
      masalah,
    } = body;

    const event = wibInstant(String(tanggal) + 'T' + String(jam_kejadian));
    if (!event || Date.parse(event) > Date.now()) {
      return NextResponse.json({ error: 'Masukkan waktu kejadian yang sudah terjadi dalam WIB.' }, { status: 400 });
    }
    const shift = shiftWib(jam_kejadian);

    if (!departemen || !tanggal || !jam_kejadian || !requester || !equipment || !masalah) {
      return NextResponse.json({ error: 'Semua kolom wajib harus diisi.' }, { status: 400 });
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
