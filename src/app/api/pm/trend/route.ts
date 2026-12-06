import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const kodeTask = String(searchParams.get('kode_task') || '').trim();
    if (!kodeTask) {
      return NextResponse.json({ error: 'Parameter kode_task wajib diisi.' }, { status: 400 });
    }

    const metaRows = await sql`
      SELECT
        kode_task, equipment, sub_equipment, pekerjaan_pm,
        parameter_ukur, satuan_ukur, batas_min, batas_warning, batas_max, aturan_eval
      FROM master_task_list
      WHERE kode_task = ${kodeTask}
      LIMIT 1
    `;

    const historyRows = await sql`
      SELECT
        id_jadwal, date, nilai_aktual, satuan_aktual, hasil_eval, executed_by, executed_at, comment
      FROM jadwal_pm
      WHERE kode_task = ${kodeTask}
        AND nilai_aktual IS NOT NULL
      ORDER BY date ASC, id_jadwal ASC
      LIMIT 50
    `;

    return NextResponse.json({
      meta: metaRows[0] || null,
      history: historyRows,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat tren PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
