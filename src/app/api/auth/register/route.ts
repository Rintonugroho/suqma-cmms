import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { hashPassword, signSession, SESSION_COOKIE } from '@/lib/auth';
import { consumeAuthRateLimit, getClientIp } from '@/lib/rateLimit';

const MAX_PASSWORD_LENGTH = 128;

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
    const ip = getClientIp(req);
    const ipLimit = await consumeAuthRateLimit(`register:ip:${ip}`, 10, 1800, 1800);
    if (!ipLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, 60);
      const waitMin = Math.max(1, Math.ceil(retryAfter / 60));
      return NextResponse.json(
        { error: `Terlalu banyak percobaan pendaftaran. Silakan coba lagi dalam ${waitMin} menit.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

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
    if (rawPassword.length < 6 || rawPassword.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `Password harus 6–${MAX_PASSWORD_LENGTH} karakter.` },
        { status: 400 }
      );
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
      const expectedPin = String(process.env.MAINTENANCE_PIN || '').trim();
      if (!expectedPin || String(setup_pin || '').trim() !== expectedPin) {
        return NextResponse.json(
          { error: 'Kode verifikasi Admin awal salah (gunakan PIN pabrik).' },
          { status: 401 }
        );
      }

      let savedRow;
      if (id_teknisi && id_teknisi !== 'NEW') {
        const targetId = Number(id_teknisi);
        if (!Number.isSafeInteger(targetId) || targetId <= 0) {
          return NextResponse.json({ error: 'ID personel tidak valid.' }, { status: 400 });
        }
        const updated = await sql`
          UPDATE master_teknisi
          SET
            username = ${cleanUsername},
            password_hash = ${passwordHash},
            role_akses = 'ADMIN',
            is_system_admin = TRUE,
            status_akun = 'ACTIVE',
            aktif = TRUE
          WHERE id_teknisi = ${targetId}
          RETURNING id_teknisi, username, nama_karyawan, nama_panggilan, role_akses
        `;
        savedRow = updated[0];
      } else {
        const cleanNama = String(nama_karyawan || '').trim().slice(0, 120);
        const cleanPanggilan = String(nama_panggilan || '').trim().slice(0, 60);
        if (!cleanNama || !cleanPanggilan) {
          return NextResponse.json({ error: 'Nama lengkap dan nama panggilan wajib diisi.' }, { status: 400 });
        }
        const dupNick = await sql`
          SELECT id_teknisi
          FROM master_teknisi
          WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${cleanPanggilan})
          LIMIT 1
        `;
        if (dupNick.length > 0) {
          return NextResponse.json(
            { error: `Nama panggilan "${cleanPanggilan}" sudah digunakan. Pilih nama panggilan lain.` },
            { status: 409 }
          );
        }
        const inserted = await sql`
          INSERT INTO master_teknisi (
            nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
            aktif, username, password_hash, role_akses, is_system_admin, status_akun
          )
          VALUES (
            ${cleanNama},
            ${cleanPanggilan},
            ${String(jabatan_role || 'Engineer / Staff').trim().slice(0, 80)},
            ${String(seksi_line || 'Maintenance').trim().slice(0, 80)},
            TRUE,
            ${cleanUsername},
            ${passwordHash},
            'ADMIN',
            TRUE,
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
        is_system_admin: true,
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
    const cleanNama = String(nama_karyawan || '').trim().slice(0, 120);
    const cleanPanggilan = String(nama_panggilan || '').trim().slice(0, 60);
    if (!cleanNama || !cleanPanggilan) {
      return NextResponse.json({ error: 'Nama lengkap dan nama panggilan wajib diisi.' }, { status: 400 });
    }

    const [dupNickActive, dupNickPending] = await Promise.all([
      sql`
        SELECT id_teknisi
        FROM master_teknisi
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${cleanPanggilan})
          AND UPPER(COALESCE(status_akun, '')) IN ('ACTIVE', 'PENDING')
        LIMIT 1
      `,
      sql`
        SELECT id_reg
        FROM user_registrations
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${cleanPanggilan})
          AND status = 'PENDING'
        LIMIT 1
      `,
    ]);
    if (dupNickActive.length > 0 || dupNickPending.length > 0) {
      return NextResponse.json(
        { error: `Nama panggilan "${cleanPanggilan}" sudah digunakan oleh akun aktif atau menunggu persetujuan.` },
        { status: 409 }
      );
    }

    await sql`
      INSERT INTO user_registrations (
        nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
        username, password_hash, status
      )
      VALUES (
        ${cleanNama},
        ${cleanPanggilan},
        ${(!String(jabatan_role || '').trim() || String(jabatan_role || '').trim() === 'Teknisi Maintenance' ? defaultJabatanFromSeksi(String(seksi_line || 'Maintenance')) : String(jabatan_role).trim()).slice(0, 80)},
        ${String(seksi_line || 'Maintenance').trim().slice(0, 80)},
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
