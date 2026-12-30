import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser, hashPassword } from '@/lib/auth';
import {
  canManageUsers,
  getDefaultDepartmentForRole,
  getRoleLabel,
  isFieldRole,
  normalizeRole,
} from '@/lib/roles';

function clean(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

export async function POST(req: NextRequest) {
  try {
    const admin = await getSessionUser();
    if (!admin) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageUsers(admin.role_akses, admin.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat menambahkan personel baru.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const namaKaryawan = clean(body.nama_karyawan);
    const namaPanggilan = clean(body.nama_panggilan);
    const nik = clean(body.nik) || null;
    const seksiLine = clean(body.seksi_line) || 'Maintenance';
    const role = normalizeRole(body.role_akses || 'TEKNISI');
    const departemen = clean(body.departemen) || getDefaultDepartmentForRole(role);
    const jabatanRole = clean(body.jabatan_role) || getRoleLabel(role);
    const emailRaw = clean(body.email).toLowerCase();
    const email = emailRaw || null;
    const isField =
      typeof body.is_field_technician === 'boolean'
        ? body.is_field_technician
        : isFieldRole(role);

    const createLogin = Boolean(body.create_login);
    const cleanUsername = createLogin ? clean(body.username).toLowerCase() : null;
    const rawPassword = createLogin ? String(body.password || '') : '';

    if (!namaKaryawan || !namaPanggilan) {
      return NextResponse.json(
        { error: 'Nama lengkap dan nama panggilan wajib diisi.' },
        { status: 400 }
      );
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Format email tidak valid.' }, { status: 400 });
    }

    if (createLogin) {
      if (!cleanUsername || !/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
        return NextResponse.json(
          { error: 'Username harus 3–30 karakter (huruf, angka, titik, garis bawah, atau strip tanpa spasi).' },
          { status: 400 }
        );
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        return NextResponse.json({ error: 'Password harus 6–128 karakter.' }, { status: 400 });
      }
    }

    // Validasi duplikat nama panggilan
    const dupNick = await sql`
      SELECT id_teknisi, nama_karyawan
      FROM master_teknisi
      WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${namaPanggilan})
      LIMIT 1
    `;
    if (dupNick[0]) {
      return NextResponse.json(
        { error: `Nama panggilan "${namaPanggilan}" sudah dipakai oleh ${dupNick[0].nama_karyawan}.` },
        { status: 409 }
      );
    }

    // Validasi duplikat email (jika diisi)
    if (email) {
      const dupEmail = await sql`
        SELECT id_teknisi, nama_karyawan
        FROM master_teknisi
        WHERE LOWER(TRIM(COALESCE(email, ''))) = ${email}
        LIMIT 1
      `;
      if (dupEmail[0]) {
        return NextResponse.json(
          { error: `Email "${email}" sudah terdaftar pada akun ${dupEmail[0].nama_karyawan}.` },
          { status: 409 }
        );
      }
    }

    // Validasi duplikat username (jika langsung buat akun login)
    if (createLogin && cleanUsername) {
      const [dupUser, dupReg] = await Promise.all([
        sql`SELECT id_teknisi FROM master_teknisi WHERE LOWER(username) = ${cleanUsername} LIMIT 1`,
        sql`SELECT id_reg FROM user_registrations WHERE LOWER(username) = ${cleanUsername} AND status = 'PENDING' LIMIT 1`,
      ]);
      if (dupUser[0] || dupReg[0]) {
        return NextResponse.json(
          { error: `Username "${cleanUsername}" sudah digunakan. Pilih username lain.` },
          { status: 409 }
        );
      }
    }

    const passwordHash = createLogin ? hashPassword(rawPassword) : null;
    const statusAkun = createLogin ? 'ACTIVE' : 'BELUM_DAFTAR';

    const inserted = await sql`
      INSERT INTO master_teknisi (
        nik,
        nama_karyawan,
        nama_panggilan,
        jabatan_role,
        seksi_line,
        departemen,
        email,
        aktif,
        username,
        password_hash,
        role_akses,
        status_akun,
        is_field_technician,
        is_system_admin
      )
      VALUES (
        ${nik},
        ${namaKaryawan},
        ${namaPanggilan},
        ${jabatanRole},
        ${seksiLine},
        ${departemen},
        ${email},
        TRUE,
        ${cleanUsername},
        ${passwordHash},
        ${role},
        ${statusAkun},
        ${isField},
        FALSE
      )
      RETURNING
        id_teknisi, nik, nama_karyawan, nama_panggilan, jabatan_role,
        seksi_line, departemen, email, aktif, username, role_akses,
        status_akun, is_field_technician
    `;

    const person = inserted[0];
    return NextResponse.json(
      {
        success: true,
        person,
        message: createLogin
          ? `Personel ${person.nama_karyawan} (${person.nama_panggilan}) ditambahkan dengan akun login aktif "${person.username}".`
          : `Personel ${person.nama_karyawan} (${person.nama_panggilan}) berhasil ditambahkan ke Master Teknisi.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      String((error as { code?: unknown }).code) === '23505'
    ) {
      return NextResponse.json(
        { error: 'Data duplikat terdeteksi (nama panggilan, username, email, atau NIK sudah terdaftar).' },
        { status: 409 }
      );
    }
    const message = error instanceof Error ? error.message : 'Gagal menambahkan personel baru';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
