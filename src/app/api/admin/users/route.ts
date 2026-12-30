import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, getSessionUser } from '@/lib/auth';
import { ensurePasswordResetSchema } from '@/lib/passwordReset';
import {
  canManageUsers,
  getDefaultDepartmentForRole,
  getRoleLabel,
  isFieldRole,
  normalizeRole,
} from '@/lib/roles';

function parsePositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function isPgErrorCode(err: unknown, code: string): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      String((err as { code?: unknown }).code) === code
  );
}

export async function GET() {
  try {
    await Promise.all([ensureUserSchema(), ensurePasswordResetSchema()]);
    const user = await getSessionUser();
    if (!user || !canManageUsers(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: 'Akses khusus Admin Sistem.' }, { status: 403 });
    }

    await sql`
      UPDATE password_reset_requests
      SET status = 'EXPIRED'
      WHERE status = 'PENDING' AND expires_at <= NOW()
    `;

    const [pendingRegistrations, pendingPasswordResets, users] = await Promise.all([
      sql`
        SELECT id_reg, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, username, created_at
        FROM user_registrations
        WHERE status = 'PENDING'
        ORDER BY created_at ASC
      `,
      sql`
        SELECT
          r.id_reset,
          r.id_teknisi,
          r.username,
          r.reason,
          r.requested_at,
          m.nama_karyawan,
          m.nama_panggilan,
          COALESCE(m.departemen, 'Maintenance') AS departemen,
          m.role_akses
        FROM password_reset_requests r
        JOIN master_teknisi m ON m.id_teknisi = r.id_teknisi
        WHERE r.status = 'PENDING'
          AND r.expires_at > NOW()
        ORDER BY r.requested_at ASC
      `,
      sql`
        SELECT
          id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line,
          COALESCE(departemen, 'Maintenance') AS departemen,
          email,
          COALESCE(is_field_technician, TRUE) AS is_field_technician,
          COALESCE(is_system_admin, FALSE) AS is_system_admin,
          aktif, username, role_akses, status_akun
        FROM master_teknisi
        ORDER BY
          CASE status_akun
            WHEN 'PENDING' THEN 1
            WHEN 'ACTIVE' THEN 2
            WHEN 'BELUM_DAFTAR' THEN 3
            WHEN 'NONAKTIF' THEN 4
            ELSE 5
          END,
          is_system_admin DESC,
          id_teknisi ASC
      `,
    ]);

    return NextResponse.json(
      { pendingRegistrations, pendingPasswordResets, users },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar akun';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await Promise.all([ensureUserSchema(), ensurePasswordResetSchema()]);
    const admin = await getSessionUser();
    if (!admin || !canManageUsers(admin.role_akses, admin.is_system_admin)) {
      return NextResponse.json({ error: 'Akses khusus Admin Sistem.' }, { status: 403 });
    }

    const body = await req.json();
    const {
      action,
      id_reg,
      id_reset,
      link_teknisi_id,
      id_teknisi,
      role_akses,
      is_system_admin,
      is_field_technician,
    } = body;

    const reviewer = admin.nama_karyawan || admin.nama_panggilan;

    // 0. Persetujuan / Penolakan Permintaan Reset Password Mandiri User
    if (action === 'APPROVE_RESET') {
      const resetId = parsePositiveInt(id_reset);
      if (!resetId) {
        return NextResponse.json({ error: 'ID permintaan reset password tidak valid.' }, { status: 400 });
      }
      const reqRows = await sql`
        SELECT r.id_reset, r.id_teknisi, r.username, r.new_password_hash, m.nama_karyawan
        FROM password_reset_requests r
        JOIN master_teknisi m ON m.id_teknisi = r.id_teknisi
        WHERE r.id_reset = ${resetId}
          AND r.status = 'PENDING'
          AND r.expires_at > NOW()
        LIMIT 1
      `;
      const row = reqRows[0];
      if (!row) {
        return NextResponse.json(
          { error: 'Permintaan reset password tidak ditemukan, kedaluwarsa, atau sudah diproses.' },
          { status: 404 }
        );
      }

      await sql`
        UPDATE master_teknisi
        SET
          password_hash = ${row.new_password_hash},
          session_version = COALESCE(session_version, 1) + 1
        WHERE id_teknisi = ${Number(row.id_teknisi)}
      `;
      await sql`
        UPDATE password_reset_requests
        SET status = 'APPROVED', reviewed_at = NOW(), reviewed_by = ${reviewer}
        WHERE id_reset = ${resetId}
      `;

      return NextResponse.json({
        success: true,
        message: `Reset password untuk ${row.nama_karyawan} (${row.username}) telah disetujui. User kini dapat login dengan password barunya.`,
      });
    }

    if (action === 'REJECT_RESET') {
      const resetId = parsePositiveInt(id_reset);
      if (!resetId) {
        return NextResponse.json({ error: 'ID permintaan reset password tidak valid.' }, { status: 400 });
      }
      const updated = await sql`
        UPDATE password_reset_requests
        SET status = 'REJECTED', reviewed_at = NOW(), reviewed_by = ${reviewer}
        WHERE id_reset = ${resetId} AND status = 'PENDING'
        RETURNING username
      `;
      if (!updated[0]) {
        return NextResponse.json(
          { error: 'Permintaan reset password tidak ditemukan atau sudah diproses.' },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        message: `Permintaan reset password untuk akun ${updated[0].username} ditolak. Password lama tetap berlaku.`,
      });
    }

    // 1. Setujui pengajuan registrasi baru dari tabel user_registrations
    if (action === 'APPROVE_REG') {
      const regId = parsePositiveInt(id_reg);
      if (!regId) {
        return NextResponse.json({ error: 'ID pengajuan registrasi tidak valid.' }, { status: 400 });
      }
      const regRows = await sql`
        SELECT * FROM user_registrations WHERE id_reg = ${regId} AND status = 'PENDING' LIMIT 1
      `;
      const reg = regRows[0];
      if (!reg) {
        return NextResponse.json({ error: 'Data pengajuan tidak ditemukan atau sudah diproses.' }, { status: 404 });
      }

      const role = normalizeRole(role_akses);
      const isField = isFieldRole(role);
      const dept = getDefaultDepartmentForRole(role);

      if (link_teknisi_id && link_teknisi_id !== 'NEW') {
        const targetId = parsePositiveInt(link_teknisi_id);
        if (!targetId) {
          return NextResponse.json({ error: 'ID personel tujuan tidak valid.' }, { status: 400 });
        }
        const existing = await sql`
          SELECT id_teknisi, nama_panggilan, username, status_akun
          FROM master_teknisi
          WHERE id_teknisi = ${targetId}
          LIMIT 1
        `;
        if (!existing[0]) {
          return NextResponse.json({ error: 'Data personel tujuan tidak ditemukan.' }, { status: 404 });
        }
        if (existing[0].username && existing[0].status_akun === 'ACTIVE') {
          return NextResponse.json(
            { error: `${existing[0].nama_panggilan} sudah terhubung ke akun aktif lain.` },
            { status: 400 }
          );
        }

        const dupUser = await sql`
          SELECT id_teknisi FROM master_teknisi
          WHERE LOWER(COALESCE(username, '')) = LOWER(${String(reg.username)})
            AND id_teknisi <> ${targetId}
          LIMIT 1
        `;
        if (dupUser[0]) {
          return NextResponse.json(
            { error: `Username "${reg.username}" sudah digunakan oleh personel lain.` },
            { status: 409 }
          );
        }

        await sql`
          UPDATE master_teknisi
          SET
            username = ${reg.username},
            password_hash = ${reg.password_hash},
            role_akses = ${role},
            departemen = ${dept},
            is_field_technician = ${isField},
            is_system_admin = FALSE,
            signature_url = NULL,
            avatar_url = NULL,
            email = NULL,
            session_version = COALESCE(session_version, 1) + 1,
            status_akun = 'ACTIVE',
            aktif = TRUE
          WHERE id_teknisi = ${targetId}
        `;
      } else {
        const [dupUser, dupNick] = await Promise.all([
          sql`
            SELECT id_teknisi FROM master_teknisi
            WHERE LOWER(COALESCE(username, '')) = LOWER(${String(reg.username)})
            LIMIT 1
          `,
          sql`
            SELECT id_teknisi FROM master_teknisi
            WHERE LOWER(TRIM(COALESCE(nama_panggilan, ''))) = LOWER(TRIM(${String(reg.nama_panggilan)}))
            LIMIT 1
          `,
        ]);
        if (dupUser[0]) {
          return NextResponse.json(
            { error: `Username "${reg.username}" sudah digunakan di master personel.` },
            { status: 409 }
          );
        }
        if (dupNick[0]) {
          return NextResponse.json(
            { error: `Nama panggilan "${reg.nama_panggilan}" sudah terdaftar di master personel. Hubungkan ke personel yang ada.` },
            { status: 409 }
          );
        }

        await sql`
          INSERT INTO master_teknisi (
            nama_karyawan, nama_panggilan, jabatan_role, seksi_line, departemen,
            is_field_technician, is_system_admin, aktif, username, password_hash, role_akses, status_akun
          ) VALUES (
            ${reg.nama_karyawan},
            ${reg.nama_panggilan},
            ${reg.jabatan_role || getRoleLabel(role)},
            ${reg.seksi_line || dept},
            ${dept},
            ${isField},
            FALSE,
            TRUE,
            ${reg.username},
            ${reg.password_hash},
            ${role},
            'ACTIVE'
          )
        `;
      }

      await sql`UPDATE user_registrations SET status = 'APPROVED' WHERE id_reg = ${regId}`;
      return NextResponse.json({
        success: true,
        message: `Akun ${reg.username} disetujui sebagai ${getRoleLabel(role)}.`,
      });
    }

    if (action === 'REJECT_REG') {
      const regId = parsePositiveInt(id_reg);
      if (!regId) {
        return NextResponse.json({ error: 'ID pengajuan registrasi tidak valid.' }, { status: 400 });
      }
      await sql`DELETE FROM user_registrations WHERE id_reg = ${regId}`;
      return NextResponse.json({ success: true, message: 'Pengajuan registrasi ditolak dan dihapus.' });
    }

    if (action === 'RESET_PASSWORD') {
      return NextResponse.json(
        {
          error:
            'Reset password manual oleh Admin dinonaktifkan demi keamanan. Minta user mengajukan Lupa Password di halaman Login, lalu Admin cukup menyetujui (Approve) atau menolak (Reject).',
        },
        { status: 400 }
      );
    }

    const targetId = parsePositiveInt(id_teknisi);
    if (!targetId || !action) {
      return NextResponse.json({ error: 'Parameter tidak valid atau tidak lengkap.' }, { status: 400 });
    }

    if (action === 'APPROVE') {
      const role = normalizeRole(role_akses);
      const updated = await sql`
        UPDATE master_teknisi
        SET
          status_akun = 'ACTIVE',
          aktif = TRUE,
          role_akses = ${role},
          departemen = ${getDefaultDepartmentForRole(role)},
          is_field_technician = ${isFieldRole(role)}
        WHERE id_teknisi = ${targetId}
          AND status_akun = 'PENDING'
        RETURNING id_teknisi
      `;
      if (!updated[0]) {
        return NextResponse.json(
          { error: 'Hanya akun berstatus PENDING yang dapat disetujui.' },
          { status: 400 }
        );
      }
      return NextResponse.json({ success: true, message: `Akun disetujui sebagai ${getRoleLabel(role)}.` });
    }

    if (action === 'REJECT') {
      const existing = await sql`
        SELECT aktif FROM master_teknisi WHERE id_teknisi = ${targetId} LIMIT 1
      `;
      if (existing[0] && existing[0].aktif === false) {
        await sql`DELETE FROM master_teknisi WHERE id_teknisi = ${targetId} AND aktif = FALSE`;
      } else {
        await sql`
          UPDATE master_teknisi
          SET username = NULL, password_hash = NULL, status_akun = 'BELUM_DAFTAR', role_akses = 'TEKNISI', is_system_admin = FALSE
          WHERE id_teknisi = ${targetId}
        `;
      }
      return NextResponse.json({ success: true, message: 'Pengajuan akun ditolak.' });
    }

    if (action === 'DEACTIVATE') {
      if (targetId === admin.id_teknisi) {
        return NextResponse.json({ error: 'Tidak bisa menonaktifkan akun Anda sendiri.' }, { status: 400 });
      }
      const targetRows = await sql`
        SELECT is_system_admin FROM master_teknisi WHERE id_teknisi = ${targetId} LIMIT 1
      `;
      if (targetRows[0]?.is_system_admin) {
        const cnt = await sql`
          SELECT COUNT(*)::int AS total
          FROM master_teknisi
          WHERE is_system_admin = TRUE AND status_akun = 'ACTIVE' AND id_teknisi <> ${targetId}
        `;
        if (Number(cnt[0]?.total ?? 0) === 0) {
          return NextResponse.json(
            { error: 'Admin Sistem aktif terakhir tidak boleh dinonaktifkan.' },
            { status: 400 }
          );
        }
      }
      await sql`UPDATE master_teknisi SET status_akun = 'NONAKTIF', session_version = COALESCE(session_version, 1) + 1 WHERE id_teknisi = ${targetId}`;
      return NextResponse.json({ success: true, message: 'Akun dinonaktifkan.' });
    }

    if (action === 'ACTIVATE') {
      const updated = await sql`
        UPDATE master_teknisi
        SET status_akun = 'ACTIVE', aktif = TRUE
        WHERE id_teknisi = ${targetId}
          AND username IS NOT NULL
          AND password_hash IS NOT NULL
        RETURNING id_teknisi
      `;
      if (!updated[0]) {
        return NextResponse.json(
          { error: 'Akun belum memiliki kredensial login (BELUM_DAFTAR) sehingga tidak dapat diaktifkan.' },
          { status: 400 }
        );
      }
      return NextResponse.json({ success: true, message: 'Akun diaktifkan kembali.' });
    }

    if (action === 'TOGGLE_ROLE') {
      if (targetId === admin.id_teknisi) {
        return NextResponse.json({ error: 'Tidak bisa mengubah peran akun Anda sendiri.' }, { status: 400 });
      }
      const nextRole = normalizeRole(role_akses);
      await sql`
        UPDATE master_teknisi
        SET
          role_akses = ${nextRole},
          departemen = ${getDefaultDepartmentForRole(nextRole)},
          is_field_technician = ${isFieldRole(nextRole)}
        WHERE id_teknisi = ${targetId}
      `;
      return NextResponse.json({
        success: true,
        message: `Peran alur perusahaan diubah menjadi ${getRoleLabel(nextRole)}.`,
      });
    }

    if (action === 'TOGGLE_SYS_ADMIN') {
      const nextFlag = Boolean(is_system_admin);
      if (targetId === admin.id_teknisi && !nextFlag) {
        return NextResponse.json({ error: 'Tidak bisa mencabut hak Admin Sistem dari akun Anda sendiri.' }, { status: 400 });
      }
      if (!nextFlag) {
        const cnt = await sql`
          SELECT COUNT(*)::int AS total
          FROM master_teknisi
          WHERE is_system_admin = TRUE AND status_akun = 'ACTIVE' AND id_teknisi <> ${targetId}
        `;
        if (Number(cnt[0]?.total ?? 0) === 0) {
          return NextResponse.json(
            { error: 'Minimal harus ada 1 Admin Sistem yang aktif.' },
            { status: 400 }
          );
        }
      }
      await sql`
        UPDATE master_teknisi
        SET is_system_admin = ${nextFlag}
        WHERE id_teknisi = ${targetId}
      `;
      return NextResponse.json({
        success: true,
        message: nextFlag ? 'Hak Admin Sistem diaktifkan.' : 'Hak Admin Sistem dicabut.',
      });
    }

    if (action === 'TOGGLE_FIELD') {
      const nextField = Boolean(is_field_technician);
      await sql`
        UPDATE master_teknisi
        SET is_field_technician = ${nextField}
        WHERE id_teknisi = ${targetId}
      `;
      return NextResponse.json({
        success: true,
        message: nextField
          ? 'Personel ditampilkan di dropdown teknisi lapangan SPK/PM.'
          : 'Personel disaring keluar (Non-Lapangan) dari dropdown SPK/PM.',
      });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (error: unknown) {
    if (isPgErrorCode(error, '23505')) {
      return NextResponse.json(
        { error: 'Data duplikat terdeteksi (username atau nama panggilan sudah terdaftar).' },
        { status: 409 }
      );
    }
    const message = error instanceof Error ? error.message : 'Gagal memperbarui akun';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
