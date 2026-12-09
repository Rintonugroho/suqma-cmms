import { canManageUsers, normalizeRole, isFieldRole } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser, hashPassword } from '@/lib/auth';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || !canManageUsers(user.role_akses)) {
      return NextResponse.json({ error: 'Akses khusus Admin.' }, { status: 403 });
    }

    const [pendingRegistrations, users] = await Promise.all([
      sql`
        SELECT id_reg, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, username, created_at
        FROM user_registrations
        WHERE status = 'PENDING'
        ORDER BY created_at ASC
      `,
      sql`
        SELECT
          id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
          aktif, username, role_akses, status_akun
        FROM master_teknisi
        ORDER BY id_teknisi ASC
      `,
    ]);

    return NextResponse.json({ pendingRegistrations, users });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar akun';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await getSessionUser();
    if (!admin || !canManageUsers(admin.role_akses)) {
      return NextResponse.json({ error: 'Akses khusus Admin.' }, { status: 403 });
    }

    const body = await req.json();
    const { action, id_reg, link_teknisi_id, id_teknisi, role_akses, new_password } = body;

    // 1. Setujui pengajuan registrasi: hubungkan ke nama existing ATAU daftarkan sebagai teknisi baru
    if (action === 'APPROVE_REG') {
      const regRows = await sql`
        SELECT * FROM user_registrations WHERE id_reg = ${Number(id_reg)} AND status = 'PENDING' LIMIT 1
      `;
      const reg = regRows[0];
      if (!reg) {
        return NextResponse.json({ error: 'Data pengajuan tidak ditemukan atau sudah diproses.' }, { status: 404 });
      }

      const role = normalizeRole(role_akses);

      if (link_teknisi_id && link_teknisi_id !== 'NEW') {
        const targetId = Number(link_teknisi_id);
        const existing = await sql`
          SELECT id_teknisi, nama_panggilan, username, status_akun
          FROM master_teknisi
          WHERE id_teknisi = ${targetId}
          LIMIT 1
        `;
        if (!existing[0]) {
          return NextResponse.json({ error: 'Data teknisi tujuan tidak ditemukan.' }, { status: 404 });
        }
        if (existing[0].username && existing[0].status_akun === 'ACTIVE') {
          return NextResponse.json(
            { error: `${existing[0].nama_panggilan} sudah terhubung ke akun aktif lain.` },
            { status: 400 }
          );
        }

        await sql`
          UPDATE master_teknisi
          SET
            username = ${reg.username},
            password_hash = ${reg.password_hash},
            role_akses = ${role},
        is_field_technician = ${isFieldRole(role)},
            status_akun = 'ACTIVE',
            aktif = TRUE
          WHERE id_teknisi = ${targetId}
        `;
        await sql`DELETE FROM user_registrations WHERE id_reg = ${reg.id_reg}`;

        return NextResponse.json({
          success: true,
          message: `Akun "${reg.username}" berhasil dihubungkan ke ${existing[0].nama_panggilan} (${role}).`,
        });
      }

      // Daftarkan sebagai Teknisi Baru langsung ke master_teknisi
      const dupName = await sql`
        SELECT id_teknisi, nama_panggilan FROM master_teknisi
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(TRIM(${reg.nama_panggilan}))
        LIMIT 1
      `;
      if (dupName.length > 0) {
        return NextResponse.json(
          {
            error: `Nama panggilan "${reg.nama_panggilan}" sudah ada di master_teknisi. Pilih hubungkan ke "${dupName[0].nama_panggilan}" pada dropdown.`,
          },
          { status: 400 }
        );
      }

      await sql`
        INSERT INTO master_teknisi (
          nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
          aktif, username, password_hash, role_akses, status_akun
        )
        VALUES (
          ${reg.nama_karyawan},
          ${reg.nama_panggilan},
          ${reg.jabatan_role || 'Teknisi Maintenance'},
          ${reg.seksi_line || 'Maintenance'},
          TRUE,
          ${reg.username},
          ${reg.password_hash},
          ${role},
          'ACTIVE'
        )
      `;
      await sql`DELETE FROM user_registrations WHERE id_reg = ${reg.id_reg}`;

      return NextResponse.json({
        success: true,
        message: `Teknisi baru "${reg.nama_panggilan}" berhasil ditambahkan ke master_teknisi dan langsung aktif di menu SPK & PM.`,
      });
    }

    if (action === 'REJECT_REG') {
      await sql`DELETE FROM user_registrations WHERE id_reg = ${Number(id_reg)}`;
      return NextResponse.json({ success: true, message: 'Pengajuan registrasi ditolak dan dihapus.' });
    }

    // 2. Pengelolaan akun yang sudah ada di master_teknisi
    const targetId = Number(id_teknisi);
    if (!targetId) {
      return NextResponse.json({ error: 'ID teknisi tidak valid.' }, { status: 400 });
    }

    if (action === 'DEACTIVATE') {
      if (targetId === admin.id_teknisi) {
        return NextResponse.json({ error: 'Tidak bisa menonaktifkan akun Anda sendiri.' }, { status: 400 });
      }
      await sql`UPDATE master_teknisi SET status_akun = 'NONAKTIF' WHERE id_teknisi = ${targetId}`;
      return NextResponse.json({ success: true, message: 'Akun dinonaktifkan.' });
    }

    if (action === 'ACTIVATE') {
      await sql`UPDATE master_teknisi SET status_akun = 'ACTIVE', aktif = TRUE WHERE id_teknisi = ${targetId}`;
      return NextResponse.json({ success: true, message: 'Akun diaktifkan kembali.' });
    }

    if (action === 'TOGGLE_ROLE') {
      if (targetId === admin.id_teknisi) {
        return NextResponse.json({ error: 'Tidak bisa mengubah role akun Anda sendiri.' }, { status: 400 });
      }
      const nextRole = normalizeRole(role_akses);
      await sql`UPDATE master_teknisi SET role_akses = ${nextRole}, is_field_technician = ${isFieldRole(nextRole)} WHERE id_teknisi = ${targetId}`;
      return NextResponse.json({ success: true, message: `Role diubah menjadi ${nextRole}.` });
    }

    if (action === 'RESET_PASSWORD') {
      const pwd = String(new_password || '');
      if (pwd.length < 6) {
        return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
      }
      await sql`UPDATE master_teknisi SET password_hash = ${hashPassword(pwd)} WHERE id_teknisi = ${targetId}`;
      return NextResponse.json({ success: true, message: 'Password berhasil direset.' });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui akun';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
