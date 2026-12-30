import { isPgPermissionError } from '@/lib/ddlSafe';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canEditMasterPart, canRegisterMasterPart } from '@/lib/roles';
import { generateNextItemId, parsePositiveInt, toNonNegativeNumber } from '@/lib/sparepart';

const ALLOWED_PART_CATEGORIES = new Set(['MECHANICAL', 'ELECTRICAL', 'CONSUMABLE', 'SERVICE']);
const MANUAL_ITEM_ID_REGEX = /^[A-Za-z0-9._-]{1,50}$/;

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
      if (isPgPermissionError(err)) return;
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

  if (Array.isArray(body.usages)) {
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
    if ((searchParams.get('mode') || '').trim().toLowerCase() === 'qr') {
      const qrRows = await sql`
        SELECT item_id, descriptions, category, location
        FROM master_parts
        WHERE aktif = TRUE
        ORDER BY item_id ASC
      `;
      return NextResponse.json(
        { data: qrRows, parts: qrRows, rows: qrRows, items: qrRows, total: qrRows.length },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if ((searchParams.get('mode') || '').trim().toLowerCase() === 'picker') {
      const qPicker = (searchParams.get('q') || '').trim();
      const catPicker = (searchParams.get('category') || 'ALL').trim().toUpperCase();
      const limPicker = parsePositiveInt(searchParams.get('limit'), 10, 1, 25);
      const qPat = qPicker ? `%${qPicker}%` : null;
      const pickerRows = await sql`
        WITH matched AS (
          SELECT
            p.item_id, p.category, p.type_name, p.sub_category, p.descriptions, p.unit,
            p.kode_equipment, p.equipment, p.sub_equipment, p.location,
            p.min_stock::float8 AS min_stock,
            p.max_stock::float8 AS max_stock,
            p.lead_time_days, p.local_import, p.risk_level, p.default_supplier,
            p.current_stock::float8 AS current_stock,
            p.is_critical, p.aktif, p.updated_at,
            p.photo_path, p.photo_thumb_path, p.photo_updated_at, p.photo_updated_by
          FROM master_parts p
          WHERE p.aktif = TRUE
            AND (${catPicker} = 'ALL' OR UPPER(p.category) = ${catPicker})
            AND (
              ${qPat}::text IS NULL
              OR p.item_id ILIKE ${qPat}
              OR p.descriptions ILIKE ${qPat}
              OR COALESCE(p.equipment, '') ILIKE ${qPat}
              OR COALESCE(p.location, '') ILIKE ${qPat}
              OR COALESCE(p.sub_category, '') ILIKE ${qPat}
            )
          ORDER BY
            CASE WHEN ${qPicker} <> '' AND UPPER(p.item_id) = UPPER(${qPicker}) THEN 0 ELSE 1 END,
            p.item_id ASC
          LIMIT ${limPicker}
        )
        SELECT
          m.*,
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
              WHERE u.item_id = m.item_id
            ),
            '[]'::json
          ) AS usages
        FROM matched m
      `;
      return NextResponse.json(
        { data: pickerRows },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || 'ALL').trim().toUpperCase();
    const status = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const equipment = (searchParams.get('equipment') || 'ALL').trim();
    const includeInactive =
      searchParams.get('includeInactive') === '1' &&
      canEditMasterPart(user.role_akses, user.is_system_admin);
    const includeMeta = searchParams.get('meta') === '1';
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 50, 10, 200);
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
          p.photo_path, p.photo_thumb_path, p.photo_updated_at, p.photo_updated_by,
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
            OR (${status} = 'LOW' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock > 0 AND p.current_stock <= p.min_stock AND p.min_stock > 0)
            OR (${status} = 'OUT' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= 0)
            OR (${status} = 'NORMAL' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock > 0 AND (p.min_stock <= 0 OR p.current_stock > p.min_stock))
            OR (${status} = 'NO_PHOTO' AND NULLIF(TRIM(COALESCE(p.photo_path, '')), '') IS NULL)
            OR (${status} = 'HAS_PHOTO' AND NULLIF(TRIM(COALESCE(p.photo_path, '')), '') IS NOT NULL)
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
          p.aktif DESC,
          CASE WHEN p.is_critical AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= p.min_stock THEN 1
               WHEN UPPER(p.category) <> 'SERVICE' AND p.current_stock <= 0 THEN 2
               WHEN UPPER(p.category) <> 'SERVICE' AND p.current_stock > 0 AND p.current_stock <= p.min_stock AND p.min_stock > 0 THEN 3
               ELSE 4 END,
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
            OR (${status} = 'LOW' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock > 0 AND p.current_stock <= p.min_stock AND p.min_stock > 0)
            OR (${status} = 'OUT' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock <= 0)
            OR (${status} = 'NORMAL' AND UPPER(p.category) <> 'SERVICE' AND p.current_stock > 0 AND (p.min_stock <= 0 OR p.current_stock > p.min_stock))
            OR (${status} = 'NO_PHOTO' AND NULLIF(TRIM(COALESCE(p.photo_path, '')), '') IS NULL)
            OR (${status} = 'HAS_PHOTO' AND NULLIF(TRIM(COALESCE(p.photo_path, '')), '') IS NOT NULL)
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
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND current_stock > 0 AND current_stock <= min_stock AND min_stock > 0)::int AS low_stock,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND current_stock <= 0)::int AS out_of_stock,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND current_stock > 0 AND (min_stock <= 0 OR current_stock > min_stock))::int AS normal_stock,
          COUNT(*) FILTER (WHERE is_critical = TRUE)::int AS critical_items,
          COUNT(*) FILTER (WHERE UPPER(category) <> 'SERVICE' AND is_critical = TRUE AND current_stock <= min_stock)::int AS critical_reorder,
          COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(photo_path, '')), '') IS NOT NULL)::int AS with_photo,
          COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(photo_path, '')), '') IS NULL)::int AS without_photo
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
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canRegisterMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses ditolak. Pendaftaran part/jasa baru hanya untuk Admin Sistem atau Manager Maintenance.' },
        { status: 403 }
      );
    }

    await ensurePartUsagesTable();

    const body = (await req.json()) as Record<string, unknown>;
    const category = String(body.category || '').trim().toUpperCase();
    const descriptions = String(body.descriptions || '').trim();
    if (!category || !ALLOWED_PART_CATEGORIES.has(category)) {
      return NextResponse.json(
        { error: 'Kategori tidak valid. Pilih MECHANICAL, ELECTRICAL, CONSUMABLE, atau SERVICE.' },
        { status: 400 }
      );
    }
    if (!descriptions) {
      return NextResponse.json({ error: 'Deskripsi sparepart/jasa wajib diisi.' }, { status: 400 });
    }

    const rawItemId = String(body.item_id || '').trim().toUpperCase();
    if (rawItemId && !MANUAL_ITEM_ID_REGEX.test(rawItemId)) {
      return NextResponse.json(
        { error: 'Format Item ID tidak valid. Hanya huruf, angka, titik (.), strip (-), dan underscore (_), maksimal 50 karakter.' },
        { status: 400 }
      );
    }
    const autoGenerated = Boolean(body.auto_generated) || !rawItemId;
    const unit = String(body.unit || (category === 'SERVICE' ? 'lot' : 'pcs')).trim();
    const isService = category === 'SERVICE';
    const minStock = isService ? 0 : toNonNegativeNumber(body.min_stock, 0);
    const maxStock = isService
      ? null
      : (body.max_stock !== undefined && body.max_stock !== '' && body.max_stock !== null
        ? toNonNegativeNumber(body.max_stock, 0)
        : null);
    if (!isService && maxStock !== null && maxStock < minStock) {
      return NextResponse.json(
        { error: `Stok Maksimum (${maxStock}) tidak boleh lebih kecil dari Stok Minimum (${minStock}).` },
        { status: 400 }
      );
    }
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
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canEditMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses ditolak. Perubahan & penonaktifan Master Part hanya untuk Admin Sistem.' },
        { status: 403 }
      );
    }

    await ensurePartUsagesTable();

    const body = (await req.json()) as Record<string, unknown>;
    const itemId = String(body.item_id || '').trim();
    if (!itemId) {
      return NextResponse.json({ error: 'item_id wajib diisi.' }, { status: 400 });
    }

    // Mode cepat: hanya aktifkan / nonaktifkan item
    if (body.mode === 'TOGGLE_ACTIVE' && typeof body.aktif === 'boolean') {
      const toggled = await sql`
        UPDATE master_parts
        SET aktif = ${body.aktif}, updated_at = NOW()
        WHERE item_id = ${itemId}
        RETURNING *
      `;
      if (!toggled[0]) {
        return NextResponse.json({ error: `Item ${itemId} tidak ditemukan.` }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        part: toggled[0],
        message: body.aktif
          ? `Item ${itemId} diaktifkan kembali.`
          : `Item ${itemId} dinonaktifkan (riwayat transaksi tetap terjaga).`,
      });
    }

    const existingRows = await sql`SELECT * FROM master_parts WHERE item_id = ${itemId} LIMIT 1`;
    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan.` }, { status: 404 });
    }

    const nextCategory = body.category !== undefined
      ? String(body.category || '').trim().toUpperCase()
      : String(existing.category || 'MECHANICAL').trim().toUpperCase();
    if (!ALLOWED_PART_CATEGORIES.has(nextCategory)) {
      return NextResponse.json(
        { error: 'Kategori tidak valid. Pilih MECHANICAL, ELECTRICAL, CONSUMABLE, atau SERVICE.' },
        { status: 400 }
      );
    }
    const isService = nextCategory === 'SERVICE';

    const nextDescriptions = body.descriptions !== undefined
      ? String(body.descriptions || '').trim()
      : String(existing.descriptions || '').trim();
    if (!nextDescriptions) {
      return NextResponse.json({ error: 'Deskripsi sparepart/jasa wajib diisi.' }, { status: 400 });
    }

    const nextTypeName = body.type_name !== undefined
      ? (String(body.type_name || '').trim() || null)
      : (existing.type_name ? String(existing.type_name) : null);
    const nextSubCategory = body.sub_category !== undefined
      ? (String(body.sub_category || '').trim() || null)
      : (existing.sub_category ? String(existing.sub_category) : null);
    const nextUnit = body.unit !== undefined
      ? (String(body.unit || '').trim() || (isService ? 'lot' : 'pcs'))
      : String(existing.unit || 'pcs');
    const nextLocation = body.location !== undefined
      ? (String(body.location || '').trim() || null)
      : (existing.location ? String(existing.location) : null);
    const nextDefaultSupplier = body.default_supplier !== undefined
      ? (String(body.default_supplier || '').trim() || null)
      : (existing.default_supplier ? String(existing.default_supplier) : null);

    const nextMinStock = isService
      ? 0
      : (body.min_stock !== undefined
        ? toNonNegativeNumber(body.min_stock, 0)
        : Number(existing.min_stock ?? 0));
    const nextMaxStock = isService
      ? null
      : (body.max_stock !== undefined
        ? (body.max_stock === '' || body.max_stock === null ? null : toNonNegativeNumber(body.max_stock, 0))
        : (existing.max_stock !== null && existing.max_stock !== undefined ? Number(existing.max_stock) : null));
    if (!isService && nextMaxStock !== null && nextMaxStock < nextMinStock) {
      return NextResponse.json(
        { error: `Stok Maksimum (${nextMaxStock}) tidak boleh lebih kecil dari Stok Minimum (${nextMinStock}).` },
        { status: 400 }
      );
    }
    const nextLeadTime = body.lead_time_days !== undefined
      ? Math.max(1, Math.round(toNonNegativeNumber(body.lead_time_days, 7)))
      : Number(existing.lead_time_days ?? 7);
    const nextLocalImport = body.local_import !== undefined
      ? (String(body.local_import || 'Local').trim() || 'Local')
      : String(existing.local_import || 'Local');
    const nextRiskLevel = body.risk_level !== undefined
      ? (String(body.risk_level || 'Medium').trim() || 'Medium')
      : String(existing.risk_level || 'Medium');
    const nextCritical = isService
      ? false
      : (typeof body.is_critical === 'boolean' ? body.is_critical : Boolean(existing.is_critical));
    const nextAktif = typeof body.aktif === 'boolean' ? body.aktif : Boolean(existing.aktif);

    const hasUsagesUpdate = Array.isArray(body.usages);
    const usages = hasUsagesUpdate ? normalizeUsages(body) : [];
    const eqSummary = hasUsagesUpdate ? summarizeUsages(usages) : null;

    const nextKodeEq = eqSummary
      ? eqSummary.kode_equipment
      : (body.kode_equipment !== undefined ? (String(body.kode_equipment || '').trim() || 'SMP-GEN') : String(existing.kode_equipment || 'SMP-GEN'));
    const nextEq = eqSummary
      ? eqSummary.equipment
      : (body.equipment !== undefined ? (String(body.equipment || '').trim() || 'GENERAL') : String(existing.equipment || 'GENERAL'));
    const nextSubEq = eqSummary
      ? eqSummary.sub_equipment
      : (body.sub_equipment !== undefined ? (String(body.sub_equipment || '').trim() || null) : (existing.sub_equipment ? String(existing.sub_equipment) : null));

    const updated = await sql`
      UPDATE master_parts
      SET
        descriptions     = ${nextDescriptions},
        category         = ${nextCategory},
        type_name        = ${nextTypeName},
        sub_category     = ${nextSubCategory},
        unit             = ${nextUnit},
        kode_equipment   = ${nextKodeEq},
        equipment        = ${nextEq},
        sub_equipment    = ${nextSubEq},
        location         = ${nextLocation},
        min_stock        = ${nextMinStock},
        max_stock        = ${nextMaxStock},
        lead_time_days   = ${nextLeadTime},
        local_import     = ${nextLocalImport},
        risk_level       = ${nextRiskLevel},
        default_supplier = ${nextDefaultSupplier},
        is_critical      = ${nextCritical},
        aktif            = ${nextAktif},
        updated_at       = NOW()
      WHERE item_id = ${itemId}
      RETURNING *
    `;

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

    return NextResponse.json({
      success: true,
      part: { ...updated[0], ...(hasUsagesUpdate ? { usages } : {}) },
      message: `Master item ${itemId} berhasil diperbarui.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
