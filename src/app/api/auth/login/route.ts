import { normalizeRole } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { verifyPassword, signSession, SESSION_COOKIE } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!cleanUsername || !rawPassword) {
      return NextResponse.json({ error: 'ID Login dan Password wajib diisi.' }, { status: 400 });
    }

    const rows = await sql`
      SELECT id_teknisi, username, nama_karyawan, nama_panggilan, password_hash, role_akses, status_akun
      FROM master_teknisi
      WHERE LOWER(username) = ${cleanUsername} OR LOWER(COALESCE(email, '')) = ${cleanUsername}
      LIMIT 1
    `;
    const row = rows[0];

    if (!row) {
      const pendingRows = await sql`
        SELECT password_hash, status FROM user_registrations
        WHERE LOWER(username) = ${cleanUsername} OR LOWER(COALESCE(email, '')) = ${cleanUsername} AND status = 'PENDING'
        LIMIT 1
      `;
      if (pendingRows[0] && verifyPassword(rawPassword, String(pendingRows[0].password_hash))) {
        return NextResponse.json(
          { error: 'Akun Anda masih menunggu persetujuan & penyambungan oleh Admin.' },
          { status: 403 }
        );
      }
      return NextResponse.json({ error: 'ID Login atau Password salah.' }, { status: 401 });
    }

    if (!row.password_hash || !verifyPassword(rawPassword, String(row.password_hash))) {
      return NextResponse.json({ error: 'ID Login atau Password salah.' }, { status: 401 });
    }

    if (row.status_akun !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'Akun Anda tidak aktif. Silakan hubungi Admin Maintenance.' },
        { status: 403 }
      );
    }

    const sessionUser = {
      id_teknisi: Number(row.id_teknisi),
      username: String(row.username),
      nama_karyawan: String(row.nama_karyawan),
      nama_panggilan: String(row.nama_panggilan),
      role_akses: normalizeRole(row.role_akses),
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
