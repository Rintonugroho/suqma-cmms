import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { hashPassword, signSession, SESSION_COOKIE } from '@/lib/auth';

function defaultJabatanFromSeksi(seksi: string): string {
  const s = seksi.trim().toUpperCase();
  if (s.includes('PURCHASING')) return 'Staff Purchasing';
  if (s.includes('PLANT MANAGER')) return 'Plant Manager';
  if (s.includes('MANAGER MAINTENANCE')) return 'Manager Maintenance';
  if (s.includes('AUDIT') || s.includes('VIEWER')) return 'Auditor / Viewer';
  if (s === 'MAINTENANCE' || s.includes('STAFF') || s.includes('SUPERVISOR')) {
    return 'Staff / Supervisor Maintenance';
  }
  if (s.includes('ELEKTRIK')) return 'Teknisi Elektrik';
  if (s.includes('UTILITY')) return 'Teknisi Utility';
  if (s.includes('MEKANIK')) return 'Teknisi Mekanik';
  return 'Staff / Lainnya';
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      id_teknisi,
      nama_karyawan,
      nama_panggilan,
      jabatan_role,
      seksi_line,
      username,
      password,
      setup_pin,
    } = body;

    const cleanUsername = String(username || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
      return NextResponse.json(
        { error: 'ID Login harus 3-30 karakter (huruf, angka, titik, garis bawah, atau strip tanpa spasi).' },
        { status: 400 }
      );
    }
    if (rawPassword.length < 6) {
      return NextResponse.json({ error: 'Password minimal 6 karakter.' }, { status: 400 });
    }

    const [dupMaster, dupPending] = await Promise.all([
      sql`SELECT id_teknisi FROM master_teknisi WHERE LOWER(username) = ${cleanUsername} LIMIT 1`,
      sql`SELECT id_reg FROM user_registrations WHERE LOWER(username) = ${cleanUsername} AND status = 'PENDING' LIMIT 1`,
    ]);
    if (dupMaster.length > 0 || dupPending.length > 0) {
      return NextResponse.json({ error: 'ID Login sudah dipakai. Gunakan ID Login lain.' }, { status: 400 });
    }

    const adminRows = await sql`
      SELECT COUNT(*)::int AS total
      FROM master_teknisi
      WHERE role_akses IN ('ADMIN', 'PLANT_MANAGER', 'MGR_MAINTENANCE', 'STAFF_SUPERVISOR') AND status_akun = 'ACTIVE'
    `;
    const isFirstAdmin = (adminRows[0]?.total ?? 0) === 0;
    const passwordHash = hashPassword(rawPassword);

    // Alur 1: Aktivasi Admin Pertama (1x saja memakai PIN pabrik)
    if (isFirstAdmin) {
      if (setup_pin !== process.env.MAINTENANCE_PIN) {
        return NextResponse.json(
          { error: 'Kode verifikasi Admin awal salah (gunakan PIN pabrik).' },
          { status: 401 }
        );
      }

      let savedRow;
      if (id_teknisi && id_teknisi !== 'NEW') {
        const updated = await sql`
          UPDATE master_teknisi
          SET
            username = ${cleanUsername},
            password_hash = ${passwordHash},
            role_akses = 'ADMIN',
            status_akun = 'ACTIVE',
            aktif = TRUE
          WHERE id_teknisi = ${Number(id_teknisi)}
          RETURNING id_teknisi, username, nama_karyawan, nama_panggilan, role_akses
        `;
        savedRow = updated[0];
      } else {
        const cleanNama = String(nama_karyawan || '').trim();
        const cleanPanggilan = String(nama_panggilan || '').trim();
        if (!cleanNama || !cleanPanggilan) {
          return NextResponse.json({ error: 'Nama lengkap dan nama panggilan wajib diisi.' }, { status: 400 });
        }
        const inserted = await sql`
          INSERT INTO master_teknisi (
            nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
            aktif, username, password_hash, role_akses, status_akun
          )
          VALUES (
            ${cleanNama},
            ${cleanPanggilan},
            ${String(jabatan_role || 'Engineer / Staff').trim()},
            ${String(seksi_line || 'Maintenance').trim()},
            TRUE,
            ${cleanUsername},
            ${passwordHash},
            'ADMIN',
            'ACTIVE'
          )
          RETURNING id_teknisi, username, nama_karyawan, nama_panggilan, role_akses
        `;
        savedRow = inserted[0];
      }

      if (!savedRow) {
        return NextResponse.json({ error: 'Gagal mengaktifkan akun Admin.' }, { status: 500 });
      }

      const sessionUser = {
        id_teknisi: Number(savedRow.id_teknisi),
        username: String(savedRow.username),
        nama_karyawan: String(savedRow.nama_karyawan),
        nama_panggilan: String(savedRow.nama_panggilan),
        role_akses: 'ADMIN' as const,
      };
      const res = NextResponse.json({
        success: true,
        autoLogin: true,
        user: sessionUser,
        message: 'Akun Admin pertama berhasil diaktifkan!',
      });
      res.cookies.set(SESSION_COOKIE, signSession(sessionUser), {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
      });
      return res;
    }

    // Alur 2: Registrasi Teknisi -> Masuk antrean PENDING untuk dihubungkan/disetujui Admin
    const cleanNama = String(nama_karyawan || '').trim();
    const cleanPanggilan = String(nama_panggilan || '').trim();
    if (!cleanNama || !cleanPanggilan) {
      return NextResponse.json({ error: 'Nama lengkap dan nama panggilan wajib diisi.' }, { status: 400 });
    }

    await sql`
      INSERT INTO user_registrations (
        nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
        username, password_hash, status
      )
      VALUES (
        ${cleanNama},
        ${cleanPanggilan},
        ${(!String(jabatan_role || '').trim() || String(jabatan_role || '').trim() === 'Teknisi Maintenance' ? defaultJabatanFromSeksi(String(seksi_line || 'Maintenance')) : String(jabatan_role).trim())},
        ${String(seksi_line || 'Maintenance').trim()},
        ${cleanUsername},
        ${passwordHash},
        'PENDING'
      )
    `;

    return NextResponse.json({
      success: true,
      autoLogin: false,
      message: 'Registrasi terkirim! Tunggu Admin menyetujui dan menghubungkan akun Anda sebelum login.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mendaftar akun';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
