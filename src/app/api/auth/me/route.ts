import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export async function GET() {
  try {
    const [user, adminCheck] = await Promise.all([
      getSessionUser(),
      sql`
        SELECT COUNT(*)::int AS total
        FROM master_teknisi
        WHERE role_akses IN ('ADMIN', 'PLANT_MANAGER', 'MGR_MAINTENANCE', 'STAFF_SUPERVISOR') AND status_akun = 'ACTIVE'
      `,
    ]);

    const hasAdmin = (adminCheck[0]?.total ?? 0) > 0;
    const unregisteredList = !hasAdmin
      ? await sql`
          SELECT id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line
          FROM master_teknisi
          WHERE aktif = TRUE
            AND (username IS NULL OR status_akun = 'BELUM_DAFTAR')
          ORDER BY id_teknisi ASC
        `
      : [];

    return NextResponse.json(
      {
        user,
        hasAdmin,
        unregisteredList,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memeriksa sesi';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
