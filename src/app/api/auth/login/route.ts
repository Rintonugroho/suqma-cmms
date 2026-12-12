import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, verifyPassword, signSession, SESSION_COOKIE } from '@/lib/auth';
import { consumeAuthRateLimit, getClientIp, resetAuthRateLimit } from '@/lib/rateLimit';
import { normalizeRole } from '@/lib/roles';

export async function POST(req: NextRequest) {
  try {
    await ensureUserSchema();
    const { username, password } = await req.json();
    const cleanIdentity = String(username || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!cleanIdentity || !rawPassword) {
      return NextResponse.json({ error: 'ID Login dan Password wajib diisi.' }, { status: 400 });
    }

    const ip = getClientIp(req);
    const ipBucket = `login:ip:${ip}`;
    const idBucket = `login:id:${cleanIdentity}`;

    const [ipLimit, idLimit] = await Promise.all([
      consumeAuthRateLimit(ipBucket, 20, 900, 900),
      consumeAuthRateLimit(idBucket, 8, 900, 900),
    ]);

    if (!ipLimit.allowed || !idLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, idLimit.retryAfterSeconds, 60);
      const waitMin = Math.max(1, Math.ceil(retryAfter / 60));
      return NextResponse.json(
        { error: `Terlalu banyak percobaan login. Silakan coba lagi dalam ${waitMin} menit.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    const rows = await sql`
      SELECT
        id_teknisi, username, nama_karyawan, nama_panggilan, password_hash,
        role_akses, status_akun, email, avatar_url,
        COALESCE(departemen, 'Maintenance') AS departemen,
        COALESCE(is_field_technician, TRUE) AS is_field_technician,
        COALESCE(is_system_admin, FALSE) AS is_system_admin,
        COALESCE(session_version, 1) AS session_version
      FROM master_teknisi
      WHERE LOWER(COALESCE(username, '')) = ${cleanIdentity}
         OR LOWER(COALESCE(email, '')) = ${cleanIdentity}
      LIMIT 1
    `;
    const row = rows[0];

    if (!row || !row.password_hash || !verifyPassword(rawPassword, String(row.password_hash))) {
      return NextResponse.json({ error: 'ID Login atau Password salah.' }, { status: 401 });
    }

    if (row.status_akun === 'PENDING') {
      return NextResponse.json(
        { error: 'Akun Anda masih menunggu persetujuan Admin Sistem.' },
        { status: 403 }
      );
    }

    if (row.status_akun !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'Akun Anda tidak aktif. Silakan hubungi Admin Sistem.' },
        { status: 403 }
      );
    }

    await resetAuthRateLimit(idBucket);

    const sessionUser = {
      id_teknisi: Number(row.id_teknisi),
      username: String(row.username),
      nama_karyawan: String(row.nama_karyawan),
      nama_panggilan: String(row.nama_panggilan),
      role_akses: normalizeRole(row.role_akses),
      email: row.email ? String(row.email) : null,
      departemen: String(row.departemen || 'Maintenance'),
      is_field_technician: Boolean(row.is_field_technician),
      is_system_admin: Boolean(row.is_system_admin),
      avatar_url: row.avatar_url ? String(row.avatar_url) : null,
      session_version: Number(row.session_version ?? 1),
    };

    const res = NextResponse.json({ success: true, user: sessionUser });
    res.cookies.set(SESSION_COOKIE, signSession(sessionUser), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal login';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
