import { canViewAllCmms } from '@/lib/roles';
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
    const status = searchParams.get('status') || 'ALL';
    const scope = searchParams.get('scope') || (canViewAllCmms(user.role_akses) ? 'ALL' : 'MINE');
    const fromDate = parseDateParam(searchParams.get('from'));
    const toDate = parseDateParam(searchParams.get('to'));

    let rows;

    if (canViewAllCmms(user.role_akses) && scope === 'ALL') {
      rows = await sql`
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR tanggal >= ${fromDate}::date)
          AND (${toDate}::date IS NULL OR tanggal <= ${toDate}::date)
        ORDER BY
          CASE UPPER(status)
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
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR tanggal >= ${fromDate}::date)
          AND (${toDate}::date IS NULL OR tanggal <= ${toDate}::date)
          AND (teknisi IS NULL OR TRIM(teknisi) = '')
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        ORDER BY no_spk DESC
        LIMIT 200
      `;
    } else {
      rows = await sql`
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR tanggal >= ${fromDate}::date)
          AND (${toDate}::date IS NULL OR tanggal <= ${toDate}::date)
          AND EXISTS (
            SELECT 1
            FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
            WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
          )
        ORDER BY
          CASE UPPER(status)
            WHEN 'OPEN' THEN 1
            WHEN 'IN PROGRESS' THEN 2
            WHEN 'PENDING PART' THEN 3
            ELSE 4
          END,
          no_spk DESC
        LIMIT 300
      `;
    }

    return NextResponse.json({ data: rows });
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
      shift,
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

    if (kondisi_mesin_saat_lapor === 'BREAKDOWN / STOP TOTAL') {
      const stopTime = Date.parse(String(tanggal) + 'T' + String(jam_kejadian) + '+07:00');
      if (!Number.isFinite(stopTime) || stopTime > Date.now()) {
        return NextResponse.json({error: 'Waktu breakdown harus valid dan sudah terjadi (WIB).'}, {status: 400});
      }
    }

    if (!departemen || !tanggal || !jam_kejadian || !requester || !equipment || !masalah) {
      return NextResponse.json({ error: 'Semua kolom wajib harus diisi.' }, { status: 400 });
    }

    const validSubKode =
      !kode_sub_equipment || kode_sub_equipment.endsWith('-ALL') ? null : kode_sub_equipment;

    const inserted = await sql`
      WITH next_num AS (
        SELECT COALESCE(MAX(no_spk), 0) + 1 AS next_no FROM spk_corrective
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
