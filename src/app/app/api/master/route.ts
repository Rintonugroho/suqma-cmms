import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET() {
  try {
    const [departemen, teknisi, equipmentSub] = await Promise.all([
      sql`SELECT * FROM master_departemen ORDER BY 1 ASC`,
      sql`SELECT * FROM master_teknisi WHERE aktif = TRUE AND COALESCE(is_field_technician, TRUE) = TRUE ORDER BY 1 ASC`,
      sql`SELECT no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment FROM master_equipment_sub ORDER BY no_urut ASC`,
    ]);

    return NextResponse.json({
      departemen,
      teknisi,
      equipmentSub,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}