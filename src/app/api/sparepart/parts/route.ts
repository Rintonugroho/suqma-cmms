import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageInventory } from '@/lib/roles';
import { generateNextItemId, toNonNegativeNumber } from '@/lib/sparepart';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || 'ALL').trim().toUpperCase();
    const status = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const equipment = (searchParams.get('equipment') || 'ALL').trim();
    const includeInactive = searchParams.get('includeInactive') === '1';
    const includeMeta = searchParams.get('meta') === '1';
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 50)));
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;

    const [rows, countRows, summaryRows, ppCounts, poCounts] = await Promise.all([
      sql`
        SELECT
          item_id, category, type_name, sub_category, descriptions, unit,
          kode_equipment, equipment, sub_equipment, location,
          min_stock::float8 AS min_stock,
          max_stock::float8 AS max_stock,
          lead_time_days, local_import, risk_level, default_supplier,
          current_stock::float8 AS current_stock,
          is_critical, aktif, updated_at
        FROM master_parts
        WHERE (${includeInactive} = TRUE OR aktif = TRUE)
          AND (${category} = 'ALL' OR UPPER(category) = ${category})
          AND (${equipment} = 'ALL' OR kode_equipment = ${equipment} OR equipment = ${equipment})
          AND (
            ${status} = 'ALL'
            OR (${status} = 'CRITICAL' AND is_critical = TRUE)
            OR (${status} = 'LOW' AND current_stock <= min_stock AND min_stock > 0)
            OR (${status} = 'OUT' AND current_stock <= 0)
          )
          AND (
            ${qPattern}::text IS NULL
            OR item_id ILIKE ${qPattern}
            OR descriptions ILIKE ${qPattern}
            OR COALESCE(type_name, '') ILIKE ${qPattern}
            OR COALESCE(sub_category, '') ILIKE ${qPattern}
            OR COALESCE(equipment, '') ILIKE ${qPattern}
            OR COALESCE(location, '') ILIKE ${qPattern}
          )
        ORDER BY
          CASE WHEN is_critical AND current_stock <= min_stock THEN 1
               WHEN current_stock <= min_stock AND min_stock > 0 THEN 2
               ELSE 3 END,
          item_id ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM master_parts
        WHERE (${includeInactive} = TRUE OR aktif = TRUE)
          AND (${category} = 'ALL' OR UPPER(category) = ${category})
          AND (${equipment} = 'ALL' OR kode_equipment = ${equipment} OR equipment = ${equipment})
          AND (
            ${status} = 'ALL'
            OR (${status} = 'CRITICAL' AND is_critical = TRUE)
            OR (${status} = 'LOW' AND current_stock <= min_stock AND min_stock > 0)
            OR (${status} = 'OUT' AND current_stock <= 0)
          )
          AND (
            ${qPattern}::text IS NULL
            OR item_id ILIKE ${qPattern}
            OR descriptions ILIKE ${qPattern}
            OR COALESCE(type_name, '') ILIKE ${qPattern}
            OR COALESCE(sub_category, '') ILIKE ${qPattern}
            OR COALESCE(equipment, '') ILIKE ${qPattern}
            OR COALESCE(location, '') ILIKE ${qPattern}
          )
      `,
      sql`
        SELECT
          COUNT(*)::int AS total_items,
          COUNT(*) FILTER (WHERE current_stock <= min_stock AND min_stock > 0)::int AS low_stock,
          COUNT(*) FILTER (WHERE current_stock <= 0)::int AS out_of_stock,
          COUNT(*) FILTER (WHERE is_critical = TRUE)::int AS critical_items,
          COUNT(*) FILTER (WHERE is_critical = TRUE AND current_stock <= min_stock)::int AS critical_reorder
        FROM master_parts
        WHERE aktif = TRUE
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_CHECK_MGR')::int AS menunggu_check_mgr,
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_APPROVE_PM')::int AS menunggu_approve_pm,
          COUNT(*) FILTER (WHERE approval_status = 'APPROVED_PLANT_MGR')::int AS approved_plant_mgr
        FROM purchase_requests
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE current_status = 'Siap Dibuat PO')::int AS siap_po,
          COUNT(*) FILTER (WHERE current_status IN ('PO Diajukan Direksi', 'In Order', 'Partial Received'))::int AS dalam_proses_po
        FROM purchase_orders_monitoring
      `,
    ]);

    let categories: unknown[] = [];
    let equipments: unknown[] = [];
    if (includeMeta) {
      [categories, equipments] = await Promise.all([
        sql`
          SELECT sub_cat_code, category, type_name, sub_category
          FROM master_part_categories
          ORDER BY category, sub_category
        `,
        sql`
          SELECT DISTINCT kode_equipment, equipment
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(kode_equipment), '') IS NOT NULL
          ORDER BY equipment ASC
        `,
      ]);
    }

    const total = Number(countRows[0]?.total ?? 0);

    return NextResponse.json({
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        ...(summaryRows[0] || {}),
        ...(ppCounts[0] || {}),
        ...(poCounts[0] || {}),
      },
      ...(includeMeta ? { categories, equipments } : {}),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat katalog sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !canManageInventory(user.role_akses)) {
      return NextResponse.json({ error: 'Akses ditolak. Hanya Staff/Supervisor atau Manager Maintenance.' }, { status: 403 });
    }

    const body = await req.json();
    const category = String(body.category || '').trim().toUpperCase();
    const descriptions = String(body.descriptions || '').trim();
    if (!category) {
      return NextResponse.json({ error: 'Kategori wajib dipilih.' }, { status: 400 });
    }
    if (!descriptions) {
      return NextResponse.json({ error: 'Deskripsi sparepart wajib diisi.' }, { status: 400 });
    }

    const rawItemId = String(body.item_id || '').trim().toUpperCase();
    const autoGenerated = Boolean(body.auto_generated) || !rawItemId;
    const unit = String(body.unit || 'pcs').trim();
    const minStock = toNonNegativeNumber(body.min_stock, 0);
    const maxStock = body.max_stock !== undefined && body.max_stock !== '' && body.max_stock !== null
      ? toNonNegativeNumber(body.max_stock, 0)
      : null;
    const initialStock = toNonNegativeNumber(body.current_stock, 0);
    const leadTime = Math.max(1, Math.round(toNonNegativeNumber(body.lead_time_days, 7)));

    let savedRow: Record<string, unknown> | null = null;
    const maxAttempts = autoGenerated ? 5 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidateId = attempt === 0 && rawItemId
        ? rawItemId
        : await generateNextItemId(category);

      const inserted = await sql`
        INSERT INTO master_parts (
          item_id, category, type_name, sub_category, descriptions, unit,
          kode_equipment, equipment, sub_equipment, location,
          min_stock, max_stock, lead_time_days, local_import, risk_level,
          default_supplier, current_stock, is_critical, aktif, updated_at
        ) VALUES (
          ${candidateId},
          ${category},
          ${body.type_name ? String(body.type_name).trim() : null},
          ${body.sub_category ? String(body.sub_category).trim() : null},
          ${descriptions},
          ${unit},
          ${body.kode_equipment ? String(body.kode_equipment).trim() : null},
          ${body.equipment ? String(body.equipment).trim() : null},
          ${body.sub_equipment ? String(body.sub_equipment).trim() : null},
          ${body.location ? String(body.location).trim() : null},
          ${minStock},
          ${maxStock},
          ${leadTime},
          ${String(body.local_import || 'Local').trim()},
          ${String(body.risk_level || 'Medium').trim()},
          ${body.default_supplier ? String(body.default_supplier).trim() : null},
          ${initialStock},
          ${Boolean(body.is_critical)},
          TRUE,
          NOW()
        )
        ON CONFLICT (item_id) DO NOTHING
        RETURNING *
      `;

      if (inserted[0]) {
        savedRow = inserted[0];
        break;
      }

      if (!autoGenerated) {
        return NextResponse.json(
          { error: `Item ID ${candidateId} sudah terdaftar di database.` },
          { status: 409 }
        );
      }
    }

    if (!savedRow) {
      return NextResponse.json(
        { error: 'Gagal menghasilkan Item ID unik. Silakan klik Generate ulang dan coba lagi.' },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true, part: savedRow }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan master sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !canManageInventory(user.role_akses)) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }

    const body = await req.json();
    const itemId = String(body.item_id || '').trim();
    if (!itemId) {
      return NextResponse.json({ error: 'item_id wajib diisi.' }, { status: 400 });
    }

    const minStock = body.min_stock !== undefined ? toNonNegativeNumber(body.min_stock, 0) : null;
    const maxStock = body.max_stock !== undefined && body.max_stock !== '' && body.max_stock !== null
      ? toNonNegativeNumber(body.max_stock, 0)
      : null;
    const leadTime = body.lead_time_days !== undefined ? Math.max(1, Math.round(toNonNegativeNumber(body.lead_time_days, 7))) : null;

    const updated = await sql`
      UPDATE master_parts
      SET
        descriptions     = COALESCE(${body.descriptions ? String(body.descriptions).trim() : null}::text, descriptions),
        category         = COALESCE(${body.category ? String(body.category).trim().toUpperCase() : null}::text, category),
        type_name        = COALESCE(${body.type_name !== undefined ? (body.type_name ? String(body.type_name).trim() : null) : null}::text, type_name),
        sub_category     = COALESCE(${body.sub_category !== undefined ? (body.sub_category ? String(body.sub_category).trim() : null) : null}::text, sub_category),
        unit             = COALESCE(${body.unit ? String(body.unit).trim() : null}::text, unit),
        kode_equipment   = COALESCE(${body.kode_equipment !== undefined ? (body.kode_equipment ? String(body.kode_equipment).trim() : null) : null}::text, kode_equipment),
        equipment        = COALESCE(${body.equipment !== undefined ? (body.equipment ? String(body.equipment).trim() : null) : null}::text, equipment),
        location         = COALESCE(${body.location !== undefined ? (body.location ? String(body.location).trim() : null) : null}::text, location),
        min_stock        = COALESCE(${minStock}::numeric, min_stock),
        max_stock        = COALESCE(${maxStock}::numeric, max_stock),
        lead_time_days   = COALESCE(${leadTime}::int, lead_time_days),
        local_import     = COALESCE(${body.local_import ? String(body.local_import).trim() : null}::text, local_import),
        risk_level       = COALESCE(${body.risk_level ? String(body.risk_level).trim() : null}::text, risk_level),
        default_supplier = COALESCE(${body.default_supplier !== undefined ? (body.default_supplier ? String(body.default_supplier).trim() : null) : null}::text, default_supplier),
        is_critical      = COALESCE(${typeof body.is_critical === 'boolean' ? body.is_critical : null}::boolean, is_critical),
        aktif            = COALESCE(${typeof body.aktif === 'boolean' ? body.aktif : null}::boolean, aktif),
        updated_at       = NOW()
      WHERE item_id = ${itemId}
      RETURNING *
    `;

    if (!updated[0]) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan.` }, { status: 404 });
    }

    return NextResponse.json({ success: true, part: updated[0] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
