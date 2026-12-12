import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, getSessionUser, hashPassword, verifyPassword } from '@/lib/auth';
import { ensurePasswordResetSchema } from '@/lib/passwordReset';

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
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
    }
    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: 'Konfirmasi password baru tidak sama.' }, { status: 400 });
    }
    if (newPassword === currentPassword) {
      return NextResponse.json({ error: 'Password baru harus berbeda dari password lama.' }, { status: 400 });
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

    await sql`
      UPDATE master_teknisi
      SET password_hash = ${hashPassword(newPassword)}
      WHERE id_teknisi = ${user.id_teknisi}
    `;

    // Tutup permintaan reset PENDING bila ada
    await sql`
      UPDATE password_reset_requests
      SET status = 'CANCELLED', reviewed_at = NOW(), reviewed_by = 'SELF_CHANGED'
      WHERE id_teknisi = ${user.id_teknisi}
        AND status = 'PENDING'
    `;

    return NextResponse.json({
      success: true,
      message: 'Password akun Anda berhasil diperbarui.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah password';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
