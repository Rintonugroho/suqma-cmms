import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || 'ALL';

    const rows = await sql`
      SELECT *
      FROM spk_corrective
      WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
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
        no_spk,
        timestamp_input,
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
        status
      )
      SELECT
        next_no,
        NOW(),
        ${departemen},
        ${shift},
        ${tanggal},
        ${jam_kejadian},
        ${requester},
        ${grup_equipment || ''},
        ${equipment},
        ${sub_equipment || 'UMUM / SELURUH MESIN'},
        ${validSubKode},
        ${kondisi_mesin_saat_lapor},
        ${masalah},
        'OPEN'
      FROM next_num
      RETURNING *
    `;

    return NextResponse.json({ success: true, spk: inserted[0] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan SPK';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
