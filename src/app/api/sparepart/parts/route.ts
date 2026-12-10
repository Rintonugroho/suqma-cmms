import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageInventory } from '@/lib/roles';
import { generateNextItemId, toNonNegativeNumber } from '@/lib/sparepart';

interface UsageInput {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string | null;
  sub_equipment: string | null;
}

let usagesTableReadyPromise: Promise<void> | null = null;

async function ensurePartUsagesTable(): Promise<void> {
  if (!usagesTableReadyPromise) {
    usagesTableReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS part_equipment_usages (
          id_usage BIGSERIAL PRIMARY KEY,
          item_id VARCHAR(30) NOT NULL REFERENCES master_parts(item_id) ON DELETE CASCADE,
          kode_equipment VARCHAR(30) NOT NULL,
          equipment VARCHAR(150) NOT NULL,
          kode_sub_equipment VARCHAR(40),
          sub_equipment VARCHAR(200),
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_part_equip_usage
          ON part_equipment_usages (
            item_id,
            kode_equipment,
            COALESCE(kode_sub_equipment, ''),
            COALESCE(sub_equipment, '')
          )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_part_equip_usage_item ON part_equipment_usages(item_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_part_equip_usage_eq ON part_equipment_usages(kode_equipment)`;
    })().catch((err) => {
      usagesTableReadyPromise = null;
      throw err;
    });
  }
  return usagesTableReadyPromise;
}

function truncateText(val: string, maxLen: number): string {
  const s = val.trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 3))}...`;
}

function normalizeUsages(body: Record<string, unknown>): UsageInput[] {
  const rawList: UsageInput[] = [];

  if (Array.isArray(body.usages) && body.usages.length > 0) {
    for (const u of body.usages) {
      if (!u || typeof u !== 'object') continue;
      const rec = u as Record<string, unknown>;
      const kodeEq = String(rec.kode_equipment || '').trim();
      const equip = String(rec.equipment || '').trim();
      if (!kodeEq || !equip || kodeEq.toUpperCase() === 'SMP-GEN' || equip.toUpperCase() === 'GENERAL') {
        continue;
      }
      const kodeSub = rec.kode_sub_equipment ? String(rec.kode_sub_equipment).trim() : null;
      const subEq = rec.sub_equipment ? String(rec.sub_equipment).trim() : null;
      rawList.push({
        kode_equipment: kodeEq,
        equipment: equip,
        kode_sub_equipment: kodeSub || null,
        sub_equipment: subEq || null,
      });
    }
  } else {
    const kodeEq = String(body.kode_equipment || '').trim();
    const equip = String(body.equipment || '').trim();
    if (kodeEq && equip && kodeEq.toUpperCase() !== 'SMP-GEN' && equip.toUpperCase() !== 'GENERAL') {
      const kodeSub = body.kode_sub_equipment ? String(body.kode_sub_equipment).trim() : null;
      const subEq = body.sub_equipment ? String(body.sub_equipment).trim() : null;
      rawList.push({
        kode_equipment: kodeEq,
        equipment: equip,
        kode_sub_equipment: kodeSub || null,
        sub_equipment: subEq || null,
      });
    }
  }

  const seen = new Set<string>();
  const deduped: UsageInput[] = [];
  for (const item of rawList) {
    const key = `${item.kode_equipment.toUpperCase()}|${(item.kode_sub_equipment || '').toUpperCase()}|${(item.sub_equipment || '').toUpperCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }
  return deduped;
}

function summarizeUsages(usages: UsageInput[]): {
  kode_equipment: string;
  equipment: string;
  sub_equipment: string | null;
} {
  if (usages.length === 0) {
    return { kode_equipment: 'SMP-GEN', equipment: 'GENERAL', sub_equipment: null };
  }
  if (usages.length === 1) {
    return {
      kode_equipment: usages[0].kode_equipment,
      equipment: usages[0].equipment,
      sub_equipment: usages[0].sub_equipment,
    };
  }

  const uniqueKodes = Array.from(new Set(usages.map((u) => u.kode_equipment)));
  const uniqueNames = Array.from(new Set(usages.map((u) => u.equipment)));

  if (uniqueKodes.length === 1) {
    const subs = Array.from(new Set(usages.map((u) => u.sub_equipment).filter(Boolean) as string[]));
    return {
      kode_equipment: uniqueKodes[0],
      equipment: uniqueNames[0],
      sub_equipment: subs.length > 0 ? truncateText(subs.join(', '), 140) : null,
    };
  }

  const equipLabel =
    uniqueNames.length <= 3
      ? truncateText(uniqueNames.join(', '), 120)
      : truncateText(`${uniqueNames.slice(0, 2).join(', ')} (+${uniqueNames.length - 2} mesin)`, 120);

  const subParts = usages
    .filter((u) => u.sub_equipment)
    .map((u) => `${u.equipment}: ${u.sub_equipment}`);

  return {
    kode_equipment: 'MULTI',
    equipment: equipLabel,
    sub_equipment: subParts.length > 0 ? truncateText(subParts.join('; '), 140) : null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    await ensurePartUsagesTable();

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
          p.item_id, p.category, p.type_name, p.sub_category, p.descriptions, p.unit,
          p.kode_equipment, p.equipment, p.sub_equipment, p.location,
          p.min_stock::float8 AS min_stock,
          p.max_stock::float8 AS max_stock,
          p.lead_time_days, p.local_import, p.risk_level, p.default_supplier,
          p.current_stock::float8 AS current_stock,
          p.is_critical, p.aktif, p.updated_at,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'kode_equipment', u.kode_equipment,
                  'equipment', u.equipment,
                  'kode_sub_equipment', u.kode_sub_equipment,
                  'sub_equipment', u.sub_equipment
                ) ORDER BY u.equipment ASC, u.sub_equipment ASC NULLS FIRST
              )
              FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
            ),
            '[]'::json
          ) AS usages
        FROM master_parts p
        WHERE (${includeInactive} = TRUE OR p.aktif = TRUE)
          AND (${category} = 'ALL' OR UPPER(p.category) = ${category})
          AND (
            ${equipment} = 'ALL'
            OR p.kode_equipment = ${equipment}
            OR p.equipment = ${equipment}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (u.kode_equipment = ${equipment} OR u.equipment = ${equipment})
            )
          )
          AND (
            ${status} = 'ALL'
            OR (${status} = 'CRITICAL' AND p.is_critical = TRUE)
            OR (${status} = 'LOW' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= p.min_stock AND p.min_stock > 0)
            OR (${status} = 'OUT' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= 0)
          )
          AND (
            ${qPattern}::text IS NULL
            OR p.item_id ILIKE ${qPattern}
            OR p.descriptions ILIKE ${qPattern}
            OR COALESCE(p.type_name, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_category, '') ILIKE ${qPattern}
            OR COALESCE(p.equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.location, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (u.equipment ILIKE ${qPattern} OR COALESCE(u.sub_equipment, '') ILIKE ${qPattern})
            )
          )
        ORDER BY
          CASE WHEN p.is_critical AND p.current_stock <= p.min_stock THEN 1
               WHEN p.current_stock <= p.min_stock AND p.min_stock > 0 THEN 2
               ELSE 3 END,
          p.item_id ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM master_parts p
        WHERE (${includeInactive} = TRUE OR p.aktif = TRUE)
          AND (${category} = 'ALL' OR UPPER(p.category) = ${category})
          AND (
            ${equipment} = 'ALL'
            OR p.kode_equipment = ${equipment}
            OR p.equipment = ${equipment}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (u.kode_equipment = ${equipment} OR u.equipment = ${equipment})
            )
          )
          AND (
            ${status} = 'ALL'
            OR (${status} = 'CRITICAL' AND p.is_critical = TRUE)
            OR (${status} = 'LOW' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= p.min_stock AND p.min_stock > 0)
            OR (${status} = 'OUT' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= 0)
          )
          AND (
            ${qPattern}::text IS NULL
            OR p.item_id ILIKE ${qPattern}
            OR p.descriptions ILIKE ${qPattern}
            OR COALESCE(p.type_name, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_category, '') ILIKE ${qPattern}
            OR COALESCE(p.equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(p.location, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM part_equipment_usages u
              WHERE u.item_id = p.item_id
                AND (u.equipment ILIKE ${qPattern} OR COALESCE(u.sub_equipment, '') ILIKE ${qPattern})
            )
          )
      `,
      sql`
        SELECT
          COUNT(*)::int AS total_items,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND current_stock <= min_stock AND min_stock > 0)::int AS low_stock,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND current_stock <= 0)::int AS out_of_stock,
          COUNT(*) FILTER (WHERE is_critical = TRUE)::int AS critical_items,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND is_critical = TRUE AND current_stock <= min_stock)::int AS critical_reorder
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
    let subEquipments: unknown[] = [];
    if (includeMeta) {
      [categories, equipments, subEquipments] = await Promise.all([
        sql`
          SELECT sub_cat_code, category, type_name, sub_category
          FROM master_part_categories
          ORDER BY category, sub_category
        `,
        sql`
          SELECT DISTINCT TRIM(kode_equipment) AS kode_equipment, TRIM(equipment) AS equipment
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(kode_equipment), '') IS NOT NULL
          ORDER BY 2 ASC
        `,
        sql`
          SELECT
            TRIM(kode_equipment) AS kode_equipment,
            TRIM(equipment) AS equipment,
            COALESCE(NULLIF(TRIM(kode_sub_equipment), ''), TRIM(sub_equipment)) AS kode_sub_equipment,
            TRIM(sub_equipment) AS sub_equipment
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(kode_equipment), '') IS NOT NULL
            AND NULLIF(TRIM(sub_equipment), '') IS NOT NULL
          ORDER BY no_urut ASC, sub_equipment ASC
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
      ...(includeMeta ? { categories, equipments, subEquipments } : {}),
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

    await ensurePartUsagesTable();

    const body = (await req.json()) as Record<string, unknown>;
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
    const isService = category === 'SERVICE';
    const minStock = isService ? 0 : toNonNegativeNumber(body.min_stock, 0);
    const maxStock = isService
      ? null
      : (body.max_stock !== undefined && body.max_stock !== '' && body.max_stock !== null
        ? toNonNegativeNumber(body.max_stock, 0)
        : null);
    const initialStock = isService ? 0 : toNonNegativeNumber(body.current_stock, 0);
    const leadTime = Math.max(1, Math.round(toNonNegativeNumber(body.lead_time_days, 7)));

    const usages = normalizeUsages(body);
    const eqSummary = summarizeUsages(usages);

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
          ${eqSummary.kode_equipment},
          ${eqSummary.equipment},
          ${eqSummary.sub_equipment},
          ${body.location ? String(body.location).trim() : null},
          ${minStock},
          ${maxStock},
          ${leadTime},
          ${String(body.local_import || 'Local').trim()},
          ${String(body.risk_level || 'Medium').trim()},
          ${body.default_supplier ? String(body.default_supplier).trim() : null},
          ${initialStock},
          ${isService ? false : Boolean(body.is_critical)},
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

    const savedItemId = String(savedRow.item_id);
    for (const u of usages) {
      await sql`
        INSERT INTO part_equipment_usages (
          item_id, kode_equipment, equipment, kode_sub_equipment, sub_equipment
        ) VALUES (
          ${savedItemId}, ${u.kode_equipment}, ${u.equipment}, ${u.kode_sub_equipment}, ${u.sub_equipment}
        )
        ON CONFLICT DO NOTHING
      `;
    }

    return NextResponse.json({ success: true, part: { ...savedRow, usages } }, { status: 201 });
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

    await ensurePartUsagesTable();

    const body = (await req.json()) as Record<string, unknown>;
    const itemId = String(body.item_id || '').trim();
    if (!itemId) {
      return NextResponse.json({ error: 'item_id wajib diisi.' }, { status: 400 });
    }

    const minStock = body.min_stock !== undefined ? toNonNegativeNumber(body.min_stock, 0) : null;
    const maxStock = body.max_stock !== undefined && body.max_stock !== '' && body.max_stock !== null
      ? toNonNegativeNumber(body.max_stock, 0)
      : null;
    const leadTime = body.lead_time_days !== undefined ? Math.max(1, Math.round(toNonNegativeNumber(body.lead_time_days, 7))) : null;

    const hasUsagesUpdate = Array.isArray(body.usages);
    const usages = hasUsagesUpdate ? normalizeUsages(body) : [];
    const eqSummary = hasUsagesUpdate ? summarizeUsages(usages) : null;

    const updated = await sql`
      UPDATE master_parts
      SET
        descriptions     = COALESCE(${body.descriptions ? String(body.descriptions).trim() : null}::text, descriptions),
        category         = COALESCE(${body.category ? String(body.category).trim().toUpperCase() : null}::text, category),
        type_name        = COALESCE(${body.type_name !== undefined ? (body.type_name ? String(body.type_name).trim() : null) : null}::text, type_name),
        sub_category     = COALESCE(${body.sub_category !== undefined ? (body.sub_category ? String(body.sub_category).trim() : null) : null}::text, sub_category),
        unit             = COALESCE(${body.unit ? String(body.unit).trim() : null}::text, unit),
        kode_equipment   = COALESCE(${eqSummary ? eqSummary.kode_equipment : (body.kode_equipment !== undefined ? (body.kode_equipment ? String(body.kode_equipment).trim() : null) : null)}::text, kode_equipment),
        equipment        = COALESCE(${eqSummary ? eqSummary.equipment : (body.equipment !== undefined ? (body.equipment ? String(body.equipment).trim() : null) : null)}::text, equipment),
        sub_equipment    = CASE
          WHEN ${hasUsagesUpdate} THEN ${eqSummary ? eqSummary.sub_equipment : null}::text
          ELSE COALESCE(${body.sub_equipment !== undefined ? (body.sub_equipment ? String(body.sub_equipment).trim() : null) : null}::text, sub_equipment)
        END,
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

    if (hasUsagesUpdate) {
      await sql`DELETE FROM part_equipment_usages WHERE item_id = ${itemId}`;
      for (const u of usages) {
        await sql`
          INSERT INTO part_equipment_usages (
            item_id, kode_equipment, equipment, kode_sub_equipment, sub_equipment
          ) VALUES (
            ${itemId}, ${u.kode_equipment}, ${u.equipment}, ${u.kode_sub_equipment}, ${u.sub_equipment}
          )
          ON CONFLICT DO NOTHING
        `;
      }
    }

    return NextResponse.json({ success: true, part: updated[0] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
