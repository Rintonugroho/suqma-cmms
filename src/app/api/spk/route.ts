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

    const validSubKode =
      !kode_sub_equipment || kode_sub_equipment.endsWith('-ALL') ? null : kode_sub_equipment;

    const inserted = await sql`
      WITH next_num AS (
        SELECT nextval('spk_corrective_no_spk_seq')::int AS next_no
      )
      INSERT INTO spk_corrective (
        no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
        requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
        kondisi_mesin_saat_lapor, masalah, status, stop_at
      )
      SELECT
        next_no, NOW(), ${departemen}, ${shift}, ${tanggal}, ${jam_kejadian},
        ${requester}, ${grup_equipment || ''}, ${equipment},
        ${sub_equipment || 'UMUM / SELURUH MESIN'}, ${validSubKode},
        ${kondisi_mesin_saat_lapor}, ${masalah}, 'OPEN',
        CASE WHEN ${kondisi_mesin_saat_lapor} = 'BREAKDOWN / STOP TOTAL' THEN (${tanggal}::date + ${jam_kejadian}::time) AT TIME ZONE 'Asia/Jakarta' END
      FROM next_num
      RETURNING *
    `;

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
