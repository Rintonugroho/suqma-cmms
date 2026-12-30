import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canAccessPurchaseRequest, canViewAllCmms, normalizeRole } from '@/lib/roles';

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function matchesAssignedTechnician(
  rawTeknisi: unknown,
  nick: string,
  fullName: string
): boolean {
  const list = String(rawTeknisi || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return false;
  return (
    (Boolean(nick) && list.includes(nick)) ||
    (Boolean(fullName) && list.includes(fullName))
  );
}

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

  const role = normalizeRole(user.role_akses);
  const canViewAll = canViewAllCmms(user.role_akses);

  try {
    if (refType === 'SPK') {
      const id = parsePositiveInt(refId);
      if (id === null) {
        return NextResponse.json({ exists: false, message: 'ID SPK tidak valid.' }, { status: 400 });
      }
      const rows = await sql`
        SELECT id_spk, no_spk, equipment, status, teknisi
        FROM spk_corrective
        WHERE id_spk = ${id}
        LIMIT 1
      `;
      if (!rows.length) {
        return NextResponse.json({ exists: false, message: 'SPK sudah tidak ditemukan atau telah dihapus.' });
      }
      const teknisi = rows[0].teknisi ? String(rows[0].teknisi).trim() : '';
      if (!canViewAll && teknisi) {
        const nick = String(user.nama_panggilan || '').trim().toLowerCase();
        const fullName = String(user.nama_karyawan || '').trim().toLowerCase();
        if (!matchesAssignedTechnician(teknisi, nick, fullName)) {
          return NextResponse.json(
            { exists: false, error: 'Anda tidak memiliki akses ke SPK ini.' },
            { status: 403 }
          );
        }
      }
      return NextResponse.json({
        exists: true,
        status: String(rows[0].status || ''),
        no_spk: Number(rows[0].no_spk),
        equipment: String(rows[0].equipment || ''),
        teknisi: teknisi || null,
      });
    }

    if (refType === 'PP') {
      if (!canAccessPurchaseRequest(user.role_akses, user.is_system_admin)) {
        return NextResponse.json(
          { exists: false, error: 'Anda tidak memiliki akses ke Purchase Request (PP).' },
          { status: 403 }
        );
      }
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
      const ppStatus = String(rows[0].status || '').trim().toUpperCase();
      if (role === 'PURCHASING' && !user.is_system_admin && ppStatus !== 'APPROVED_PLANT_MGR') {
        return NextResponse.json(
          { exists: false, error: 'Dokumen PP belum disetujui Plant Manager.' },
          { status: 403 }
        );
      }
      return NextResponse.json({ exists: true, status: ppStatus });
    }

    if (refType === 'SHIFT') {
      const id = parsePositiveInt(refId);
      if (id === null) {
        return NextResponse.json({ exists: false, message: 'ID jadwal shift tidak valid.' }, { status: 400 });
      }
      const rows = await sql`
        SELECT id, status, week_start::text AS week_start
        FROM shift_schedules
        WHERE id = ${id}
        LIMIT 1
      `;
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
      const id = parsePositiveInt(refId);
      if (id === null) {
        return NextResponse.json({ exists: false, message: 'ID jadwal PM tidak valid.' }, { status: 400 });
      }
      const rows = await sql`
        SELECT id_jadwal, status, date::text AS date
        FROM jadwal_pm
        WHERE id_jadwal = ${id}
        LIMIT 1
      `;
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
