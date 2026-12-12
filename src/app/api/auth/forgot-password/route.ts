import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, hashPassword } from '@/lib/auth';
import { ensurePasswordResetSchema } from '@/lib/passwordReset';

export async function POST(req: NextRequest) {
  try {
    await Promise.all([ensureUserSchema(), ensurePasswordResetSchema()]);

    const body = await req.json();
    const username = String(body.username || '').trim();
    const newPassword = String(body.new_password || '');
    const confirmPassword = String(body.confirm_password || '');
    const reason = String(body.reason || '').trim().slice(0, 200) || null;

    if (!username) {
      return NextResponse.json({ error: 'Username wajib diisi.' }, { status: 400 });
    }
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
    }
    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: 'Konfirmasi password baru tidak sama.' }, { status: 400 });
    }

    const userRows = await sql`
      SELECT id_teknisi, username, nama_karyawan, status_akun
      FROM master_teknisi
      WHERE LOWER(TRIM(COALESCE(username, ''))) = LOWER(${username})
      LIMIT 1
    `;
    const target = userRows[0];
    if (!target || !target.username) {
      return NextResponse.json(
        { error: 'Username tidak ditemukan. Periksa kembali ID Login Anda.' },
        { status: 404 }
      );
    }
    if (String(target.status_akun || '').toUpperCase() !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'Akun Anda belum aktif atau sedang dinonaktifkan. Hubungi Admin Sistem.' },
        { status: 400 }
      );
    }

    const newHash = hashPassword(newPassword);

    // Ganti permintaan PENDING lama milik user yang sama agar antrean Admin tetap rapi
    await sql`
      UPDATE password_reset_requests
      SET status = 'CANCELLED', reviewed_at = NOW(), reviewed_by = 'AUTO_REPLACED'
      WHERE id_teknisi = ${Number(target.id_teknisi)}
        AND status = 'PENDING'
    `;

    await sql`
      INSERT INTO password_reset_requests (
        id_teknisi, username, new_password_hash, reason, status
      ) VALUES (
        ${Number(target.id_teknisi)},
        ${String(target.username)},
        ${newHash},
        ${reason},
        'PENDING'
      )
    `;

    return NextResponse.json({
      success: true,
      message:
        'Permintaan reset password berhasil dikirim. Password baru Anda akan aktif setelah disetujui (Approve) oleh Admin Sistem.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengirim permintaan reset password';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
