import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET() {
  try {
    const [departemen, teknisi, equipmentSub] = await Promise.all([
      sql`SELECT id_departemen, nama_departemen FROM master_departemen ORDER BY id_departemen ASC`,
      sql`
        SELECT id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, aktif
        FROM master_teknisi
        WHERE aktif = TRUE
          AND COALESCE(is_field_technician, TRUE) = TRUE
          AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
        ORDER BY id_teknisi ASC
      `,
      sql`
        SELECT no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment
        FROM master_equipment_sub
        ORDER BY no_urut ASC
      `,
    ]);

    return NextResponse.json({ departemen, teknisi, equipmentSub });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
