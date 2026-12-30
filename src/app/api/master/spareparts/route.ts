import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

interface UsageEntry {
  equipment?: string | null;
  sub_equipment?: string | null;
}

function formatEquipmentAndSub(row: Record<string, unknown>) {
  const usages: UsageEntry[] = Array.isArray(row.usages) ? (row.usages as UsageEntry[]) : [];
  if (usages.length > 0) {
    const eqList = Array.from(
      new Set(usages.map((u) => String(u.equipment || '').trim()).filter(Boolean))
    );
    const subList = Array.from(
      new Set(usages.map((u) => String(u.sub_equipment || '').trim()).filter(Boolean))
    );
    return {
      equipment:
        eqList.length > 0
          ? eqList.join(', ')
          : String(row.equipment || 'GENERAL').trim() || 'GENERAL',
      sub_equipment:
        subList.length > 0
          ? subList.join(', ')
          : String(row.sub_equipment || '').trim() || '-',
    };
  }
  return {
    equipment: String(row.equipment || 'GENERAL').trim() || 'GENERAL',
    sub_equipment: String(row.sub_equipment || '').trim() || '-',
  };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || 'SPAREPART').trim().toUpperCase();
    const equipment = (searchParams.get('equipment') || 'ALL').trim();
    const includeMeta = searchParams.get('meta') === '1';
    const rawPage = Number(searchParams.get('page'));
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const rawPageSize = Number(searchParams.get('pageSize'));
    const pageSize = Number.isFinite(rawPageSize)
      ? Math.min(200, Math.max(10, Math.floor(rawPageSize)))
      : 50;
    const offset = (page - 1) * pageSize;
    const qPattern = q ? `%${q}%` : null;

    const [rows, countRows, equipRows] = await Promise.all([
      sql`
        SELECT
          p.item_id,
          p.descriptions,
          p.category,
          p.equipment,
          p.sub_equipment,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'equipment', u.equipment,
                  'sub_equipment', u.sub_equipment
                ) ORDER BY u.equipment ASC, u.sub_equipment ASC NULLS FIRST
              )
              FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
            ),
            '[]'::json
          ) AS usages
        FROM master_parts p
        WHERE p.aktif = TRUE
          AND (
            ${category} = 'ALL'
            OR (${category} = 'SPAREPART' AND UPPER(TRIM(COALESCE(p.category, ''))) <> 'SERVICE')
            OR UPPER(TRIM(COALESCE(p.category, ''))) = ${category}
          )
          AND (
            ${equipment} = 'ALL'
            OR UPPER(TRIM(COALESCE(p.kode_equipment, ''))) = UPPER(${equipment})
            OR UPPER(TRIM(COALESCE(p.equipment, ''))) = UPPER(${equipment})
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (
                  UPPER(TRIM(COALESCE(u.kode_equipment, ''))) = UPPER(${equipment})
                  OR UPPER(TRIM(COALESCE(u.equipment, ''))) = UPPER(${equipment})
                )
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR p.item_id ILIKE ${qPattern}
            OR COALESCE(p.descriptions, '') ILIKE ${qPattern}
            OR COALESCE(p.equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_equipment, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (
                  COALESCE(u.equipment, '') ILIKE ${qPattern}
                  OR COALESCE(u.sub_equipment, '') ILIKE ${qPattern}
                )
            )
          )
        ORDER BY p.item_id ASC
        LIMIT ${pageSize}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM master_parts p
        WHERE p.aktif = TRUE
          AND (
            ${category} = 'ALL'
            OR (${category} = 'SPAREPART' AND UPPER(TRIM(COALESCE(p.category, ''))) <> 'SERVICE')
            OR UPPER(TRIM(COALESCE(p.category, ''))) = ${category}
          )
          AND (
            ${equipment} = 'ALL'
            OR UPPER(TRIM(COALESCE(p.kode_equipment, ''))) = UPPER(${equipment})
            OR UPPER(TRIM(COALESCE(p.equipment, ''))) = UPPER(${equipment})
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (
                  UPPER(TRIM(COALESCE(u.kode_equipment, ''))) = UPPER(${equipment})
                  OR UPPER(TRIM(COALESCE(u.equipment, ''))) = UPPER(${equipment})
                )
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR p.item_id ILIKE ${qPattern}
            OR COALESCE(p.descriptions, '') ILIKE ${qPattern}
            OR COALESCE(p.equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_equipment, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (
                  COALESCE(u.equipment, '') ILIKE ${qPattern}
                  OR COALESCE(u.sub_equipment, '') ILIKE ${qPattern}
                )
            )
          )
      `,
      includeMeta
        ? sql`
            SELECT DISTINCT
              kode_equipment,
              equipment
            FROM master_equipment_sub
            WHERE NULLIF(TRIM(equipment), '') IS NOT NULL
            ORDER BY equipment ASC
          `
        : Promise.resolve([]),
    ]);

    const totalRows = Number(countRows[0]?.total ?? 0);
    const data = rows.map((r) => {
      const formatted = formatEquipmentAndSub(r);
      return {
        item_id: String(r.item_id),
        nama_part: String(r.descriptions || ''),
        equipment: formatted.equipment,
        sub_equipment: formatted.sub_equipment,
      };
    });

    return NextResponse.json(
      {
        data,
        pagination: {
          page,
          pageSize,
          totalRows,
          totalPages: Math.max(1, Math.ceil(totalRows / pageSize)),
        },
        ...(includeMeta
          ? {
              equipments: equipRows.map((e) => ({
                kode_equipment: String(e.kode_equipment),
                equipment: String(e.equipment),
              })),
            }
          : {}),
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat master sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
