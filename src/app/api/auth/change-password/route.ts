import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import {
  ensureUserSchema,
  getSessionUser,
  hashPassword,
  SESSION_COOKIE,
  signSession,
  verifyPassword,
} from '@/lib/auth';
import { ensurePasswordResetSchema } from '@/lib/passwordReset';
import { consumeAuthRateLimit, getClientIp, resetAuthRateLimit } from '@/lib/rateLimit';

const MAX_PASSWORD_LENGTH = 128;

export async function POST(req: NextRequest) {
  try {
    await Promise.all([ensureUserSchema(), ensurePasswordResetSchema()]);
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    const body = await req.json();
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    const confirmPassword = String(body.confirm_password || '');

    if (!currentPassword) {
      return NextResponse.json({ error: 'Password saat ini wajib diisi.' }, { status: 400 });
    }
    if (currentPassword.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json({ error: 'Password saat ini salah.' }, { status: 400 });
    }
    if (newPassword.length < 6 || newPassword.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `Password baru harus 6–${MAX_PASSWORD_LENGTH} karakter.` },
        { status: 400 }
      );
    }
    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: 'Konfirmasi password baru tidak sama.' }, { status: 400 });
    }
    if (newPassword === currentPassword) {
      return NextResponse.json({ error: 'Password baru harus berbeda dari password lama.' }, { status: 400 });
    }

    const ip = getClientIp(req);
    const userBucket = `chpwd:uid:${user.id_teknisi}`;
    const [ipLimit, userLimit] = await Promise.all([
      consumeAuthRateLimit(`chpwd:ip:${ip}`, 15, 900, 900),
      consumeAuthRateLimit(userBucket, 8, 900, 900),
    ]);
    if (!ipLimit.allowed || !userLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, userLimit.retryAfterSeconds, 60);
      const waitMin = Math.max(1, Math.ceil(retryAfter / 60));
      return NextResponse.json(
        { error: `Terlalu banyak percobaan ubah password. Silakan coba lagi dalam ${waitMin} menit.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    const rows = await sql`
      SELECT password_hash
      FROM master_teknisi
      WHERE id_teknisi = ${user.id_teknisi}
      LIMIT 1
    `;
    const storedHash = rows[0]?.password_hash ? String(rows[0].password_hash) : '';
    if (!storedHash || !verifyPassword(currentPassword, storedHash)) {
      return NextResponse.json({ error: 'Password saat ini salah.' }, { status: 400 });
    }

    await resetAuthRateLimit(userBucket);

    const updated = await sql`
      UPDATE master_teknisi
      SET
        password_hash = ${hashPassword(newPassword)},
        session_version = COALESCE(session_version, 1) + 1
      WHERE id_teknisi = ${user.id_teknisi}
      RETURNING session_version
    `;
    const nextVersion = Number(updated[0]?.session_version ?? (user.session_version ?? 1) + 1);

    await sql`
      UPDATE password_reset_requests
      SET status = 'CANCELLED', reviewed_at = NOW(), reviewed_by = 'SELF_CHANGED'
      WHERE id_teknisi = ${user.id_teknisi}
        AND status = 'PENDING'
    `;

    const res = NextResponse.json({
      success: true,
      message: 'Password akun Anda berhasil diperbarui. Sesi pada perangkat lain telah keluar otomatis.',
    });
    res.cookies.set(
      SESSION_COOKIE,
      signSession({ ...user, session_version: nextVersion }),
      {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
      }
    );
    return res;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah password';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
