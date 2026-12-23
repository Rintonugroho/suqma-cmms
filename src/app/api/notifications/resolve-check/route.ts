import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  }

  const refType = (req.nextUrl.searchParams.get('type') || '').trim().toUpperCase();
  const refId = (req.nextUrl.searchParams.get('id') || '').trim();

  if (!refType || !refId) {
    return NextResponse.json({ exists: false, message: 'Referensi tidak lengkap.' }, { status: 400 });
  }

  try {
    if (refType === 'SPK') {
      const id = Number(refId);
      const rows = Number.isSafeInteger(id) && id > 0
        ? await sql`SELECT id_spk, no_spk, equipment, status, teknisi FROM spk_corrective WHERE id_spk = ${id} LIMIT 1`
        : [];
      if (!rows.length) {
        return NextResponse.json({ exists: false, message: 'SPK sudah tidak ditemukan atau telah dihapus.' });
      }
      return NextResponse.json({
        exists: true,
        status: String(rows[0].status || ''),
        no_spk: Number(rows[0].no_spk),
        equipment: String(rows[0].equipment || ''),
        teknisi: rows[0].teknisi ? String(rows[0].teknisi) : null,
      });
    }

    if (refType === 'PP') {
      const rows = await sql`
        SELECT pp_no, MAX(approval_status) AS status
        FROM purchase_requests
        WHERE pp_no = ${refId}
        GROUP BY pp_no
        LIMIT 1
      `;
      if (!rows.length) {
        return NextResponse.json({ exists: false, message: 'Dokumen PP tidak ditemukan.' });
      }
      return NextResponse.json({ exists: true, status: String(rows[0].status || '') });
    }

    if (refType === 'SHIFT') {
      const id = Number(refId);
      const rows = Number.isSafeInteger(id) && id > 0
        ? await sql`SELECT id, status, week_start::text AS week_start FROM shift_schedules WHERE id = ${id} LIMIT 1`
        : [];
      if (!rows.length) {
        return NextResponse.json({ exists: false, message: 'Jadwal shift tidak ditemukan.' });
      }
      return NextResponse.json({
        exists: true,
        status: String(rows[0].status || ''),
        week_start: String(rows[0].week_start || ''),
      });
    }

    if (refType === 'PM') {
      const id = Number(refId);
      const rows = Number.isSafeInteger(id) && id > 0
        ? await sql`SELECT id_jadwal, status, date::text AS date FROM jadwal_pm WHERE id_jadwal = ${id} LIMIT 1`
        : [];
      if (!rows.length) {
        return NextResponse.json({ exists: false, message: 'Jadwal PM tidak ditemukan.' });
      }
      return NextResponse.json({
        exists: true,
        status: String(rows[0].status || ''),
        date: String(rows[0].date || ''),
      });
    }

    return NextResponse.json({ exists: true });
  } catch (err) {
    console.error('RESOLVE_CHECK_FAILED:', err);
    return NextResponse.json({ exists: true, checkFailed: true });
  }
}
