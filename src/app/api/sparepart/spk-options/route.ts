import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { parsePositiveInt } from '@/lib/sparepart';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const rawQ = (searchParams.get('q') || '').trim().replace(/^#+/, '');
    const limit = parsePositiveInt(searchParams.get('limit'), 60, 10, 150);
    const qPattern = rawQ ? `%${rawQ}%` : null;

    const rows = await sql`
      SELECT
        no_spk,
        COALESCE(NULLIF(TRIM(jenis_spk), ''), 'CORRECTIVE') AS jenis_spk,
        COALESCE(NULLIF(TRIM(status), ''), 'OPEN') AS status,
        tanggal::text AS tanggal,
        equipment,
        sub_equipment,
        kode_sub_equipment,
        teknisi,
        LEFT(COALESCE(masalah, ''), 120) AS masalah
      FROM spk_corrective
      WHERE (
        ${qPattern}::text IS NULL
        OR CAST(no_spk AS TEXT) ILIKE ${qPattern}
        OR COALESCE(equipment, '') ILIKE ${qPattern}
        OR COALESCE(sub_equipment, '') ILIKE ${qPattern}
        OR COALESCE(teknisi, '') ILIKE ${qPattern}
        OR COALESCE(masalah, '') ILIKE ${qPattern}
        OR COALESCE(jenis_spk, 'CORRECTIVE') ILIKE ${qPattern}
      )
      ORDER BY
        CASE UPPER(COALESCE(status, ''))
          WHEN 'OPEN' THEN 1
          WHEN 'IN PROGRESS' THEN 2
          WHEN 'PENDING PART' THEN 3
          ELSE 4
        END,
        no_spk DESC
      LIMIT ${limit}
    `;

    return NextResponse.json({ data: rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar SPK';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
