import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || '2027-01-04';
    const pic = searchParams.get('pic') || 'ALL';
    const freq = searchParams.get('freq') || 'NON_HARIAN';

    const rows = await sql`
      SELECT
        j.id_jadwal, j.week_no, j.date, j.day, j.grup_equipment,
        j.kode_equipment, j.equipment, j.kode_sub_equipment, j.sub_equipment,
        j.kode_task, j.maintenance_task, j.frequency, j.kondisi_mesin,
        j.durasi_menit, j.responsible_party, j.comment, j.status,
        t.metode_pemeriksaan, t.kriteria_standar
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE j.date = ${date}::date
        AND (${pic} = 'ALL' OR j.responsible_party = ${pic})
        AND (
          ${freq} = 'ALL'
          OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
          OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
        )
      ORDER BY j.kode_equipment, j.kode_task
      LIMIT 400
    `;

    return NextResponse.json({ data: rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat jadwal PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { pin, id_jadwal, hasil, comment, teknisi, create_spk_ng } = body;

    if (pin !== process.env.MAINTENANCE_PIN) {
      return NextResponse.json({ error: 'PIN Maintenance salah.' }, { status: 401 });
    }

    const updated = await sql`
      UPDATE jadwal_pm
      SET
        status = ${hasil === 'NG' ? 'NG - Escalated' : 'Closed'},
        comment = ${comment || null}
      WHERE id_jadwal = ${Number(id_jadwal)}
      RETURNING *
    `;

    const pmRow = updated[0];
    let createdSpk = null;

    if (hasil === 'NG' && create_spk_ng && pmRow) {
      const spkRes = await sql`
        WITH next_num AS (
          SELECT COALESCE(MAX(no_spk), 0) + 1 AS next_no FROM spk_corrective
        )
        INSERT INTO spk_corrective (
          no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
          requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
          kondisi_mesin_saat_lapor, masalah, teknisi, status, jenis_spk
        )
        SELECT
          next_no, NOW(), '6. Maintenance', 'NS', CURRENT_DATE, LOCALTIME(0),
          ${'PM Inspection (' + (teknisi || pmRow.responsible_party) + ')'},
          ${pmRow.grup_equipment}, ${pmRow.equipment}, ${pmRow.sub_equipment},
          ${pmRow.kode_sub_equipment}, 'RUNNING ABNORMAL / MASIH JALAN',
          ${'[TEMUAN NG PM ' + pmRow.kode_task + '] ' + pmRow.maintenance_task + ' | Catatan: ' + (comment || '-')},
          ${teknisi || pmRow.responsible_party}, 'OPEN', 'CORRECTIVE'
        FROM next_num
        RETURNING no_spk
      `;
      createdSpk = spkRes[0]?.no_spk;
    }

    return NextResponse.json({ success: true, pm: pmRow, escalatedNoSpk: createdSpk });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal update PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
