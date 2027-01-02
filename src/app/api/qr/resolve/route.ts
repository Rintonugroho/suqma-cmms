import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  canAccessPurchaseOrder,
  canAccessPurchaseRequest,
  canAccessPurchasingProcess,
  canAccessStockOpname,
  canCreatePp,
  canExecuteMaintenance,
  canManageInventory,
  normalizeRole,
} from '@/lib/roles';
import { parseUniversalQr, type ParsedQrPayload, type QrEntityType } from '@/lib/qrParser';

export interface QrResolvedAction {
  id: string;
  labelId: string;
  labelEn: string;
  primary?: boolean;
}

export interface QrResolvePayload {
  found: boolean;
  entityType: QrEntityType;
  parsed: ParsedQrPayload;
  title: string;
  subtitle?: string;
  statusLabel?: string;
  data: Record<string, unknown>;
  actions: QrResolvedAction[];
}

async function resolveEquipment(code: string, role: ReturnType<typeof normalizeRole>) {
  const clean = code.trim();
  const rows = await sql`
    SELECT
      TRIM(kode_equipment) AS kode_equipment,
      TRIM(equipment) AS equipment,
      MAX(COALESCE(grup_equipment, '')) AS grup_equipment,
      COUNT(*)::int AS sub_count
    FROM master_equipment_sub
    WHERE UPPER(TRIM(kode_equipment)) = UPPER(${clean})
       OR UPPER(TRIM(equipment)) = UPPER(${clean})
    GROUP BY TRIM(kode_equipment), TRIM(equipment)
    LIMIT 1
  `.catch(() => []);

  const eq = rows[0];
  if (!eq) return null;

  const eqCode = String(eq.kode_equipment || clean);
  const eqName = String(eq.equipment || clean);

  const [spkRows, pmRows, partCountRows] = await Promise.all([
    sql`
      SELECT id_spk, no_spk, sub_equipment, kondisi_mesin_saat_lapor, masalah, status, teknisi
      FROM spk_corrective
      WHERE UPPER(TRIM(equipment)) = UPPER(${eqName})
        AND UPPER(TRIM(status)) <> 'CLOSED'
      ORDER BY id_spk DESC
      LIMIT 8
    `.catch(() => []),
    sql`
      SELECT id_jadwal, date, sub_equipment, kode_task, maintenance_task, responsible_party, status
      FROM jadwal_pm
      WHERE UPPER(TRIM(kode_equipment)) = UPPER(${eqCode})
         OR UPPER(TRIM(equipment)) = UPPER(${eqName})
      ORDER BY date DESC
      LIMIT 6
    `.catch(() => []),
    sql`
      SELECT COUNT(*)::int AS total
      FROM master_parts
      WHERE aktif = TRUE
        AND (UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqCode})
          OR UPPER(TRIM(COALESCE(equipment, ''))) = UPPER(${eqName}))
    `.catch(() => [{ total: 0 }]),
  ]);

  const hasStopped = spkRows.some((s) => {
    const k = String(s.kondisi_mesin_saat_lapor || '').toUpperCase();
    return k.includes('STOP') || k.includes('BREAKDOWN');
  });
  const hasAbnormal = spkRows.length > 0;
  const machineStatus = hasStopped ? 'STOP' : hasAbnormal ? 'ABNORMAL' : 'RUNNING';

  const actions: QrResolvedAction[] = [
    { id: 'OPEN_EQUIPMENT', labelId: 'Buka Detail Mesin', labelEn: 'Open Equipment Detail', primary: true },
  ];
  if (canExecuteMaintenance(role)) {
    actions.push(
      { id: 'CREATE_SPK_EQ', labelId: 'Buat SPK Mesin Ini', labelEn: 'Create WO for Machine' },
      { id: 'OPEN_PM_EQ', labelId: 'Buka Checklist PM', labelEn: 'Open PM Checklist' }
    );
  }
  actions.push(
    { id: 'OPEN_DOCS_EQ', labelId: 'Buka Dokumen Teknis', labelEn: 'Open Technical Docs' },
    { id: 'OPEN_PARTS_EQ', labelId: 'Lihat Sparepart Terkait', labelEn: 'View Linked Spareparts' }
  );

  return {
    entityType: 'EQUIPMENT' as const,
    title: `${eqCode} — ${eqName}`,
    subtitle: `${String(eq.grup_equipment || 'Equipment')} · ${Number(eq.sub_count || 0)} sub-equipment`,
    statusLabel: machineStatus,
    data: {
      kode_equipment: eqCode,
      equipment: eqName,
      grup_equipment: String(eq.grup_equipment || ''),
      sub_count: Number(eq.sub_count || 0),
      machine_status: machineStatus,
      active_spks: spkRows,
      recent_pm: pmRows,
      linked_parts_count: Number(partCountRows[0]?.total ?? 0),
    },
    actions,
  };
}

async function resolveSubEquipment(code: string, parentHint: string | undefined, role: ReturnType<typeof normalizeRole>) {
  const clean = code.trim();
  const rows = await sql`
    SELECT
      TRIM(kode_equipment) AS kode_equipment,
      TRIM(equipment) AS equipment,
      COALESCE(NULLIF(TRIM(kode_sub_equipment), ''), TRIM(sub_equipment)) AS kode_sub_equipment,
      TRIM(sub_equipment) AS sub_equipment,
      COALESCE(grup_equipment, '') AS grup_equipment
    FROM master_equipment_sub
    WHERE (
      UPPER(TRIM(COALESCE(kode_sub_equipment, ''))) = UPPER(${clean})
      OR UPPER(TRIM(COALESCE(sub_equipment, ''))) = UPPER(${clean})
    )
      AND (${parentHint || null}::text IS NULL OR UPPER(TRIM(kode_equipment)) = UPPER(${parentHint || ''}))
    LIMIT 1
  `.catch(() => []);

  const sub = rows[0];
  if (!sub) return null;

  const actions: QrResolvedAction[] = [
    { id: 'OPEN_EQUIPMENT', labelId: 'Buka Detail Mesin', labelEn: 'Open Equipment Detail', primary: true },
  ];
  if (canExecuteMaintenance(role)) {
    actions.push({ id: 'CREATE_SPK_EQ', labelId: 'Buat SPK Sub-Mesin', labelEn: 'Create WO for Sub-Equipment' });
  }

  return {
    entityType: 'SUB_EQUIPMENT' as const,
    title: `${String(sub.sub_equipment)}`,
    subtitle: `${String(sub.kode_equipment)} — ${String(sub.equipment)}`,
    statusLabel: 'SUB_EQUIPMENT',
    data: {
      kode_equipment: String(sub.kode_equipment),
      equipment: String(sub.equipment),
      kode_sub_equipment: String(sub.kode_sub_equipment),
      sub_equipment: String(sub.sub_equipment),
      grup_equipment: String(sub.grup_equipment || ''),
    },
    actions,
  };
}

async function resolvePart(code: string, role: ReturnType<typeof normalizeRole>, isSystemAdmin: boolean) {
  const clean = code.trim();
  const rows = await sql`
    SELECT
      item_id, descriptions, category, type_name, sub_category,
      COALESCE(unit, 'pcs') AS unit,
      COALESCE(location, '') AS location,
      COALESCE(current_stock, 0)::float8 AS current_stock,
      COALESCE(min_stock, 0)::float8 AS min_stock,
      COALESCE(max_stock, 0)::float8 AS max_stock,
      COALESCE(is_critical, FALSE) AS is_critical,
      kode_equipment, equipment, sub_equipment, default_supplier, aktif
    FROM master_parts
    WHERE UPPER(TRIM(item_id)) = UPPER(${clean})
    LIMIT 1
  `.catch(() => []);

  const part = rows[0];
  if (!part) return null;

  const itemId = String(part.item_id);
  const [lastTxRows, openPoRows] = await Promise.all([
    sql`
      SELECT id_tx, tx_type, tx_date, qty::float8 AS qty, unit, equipment, technician_name, no_spk
      FROM part_transactions
      WHERE UPPER(TRIM(item_id)) = UPPER(${itemId})
      ORDER BY id_tx DESC
      LIMIT 1
    `.catch(() => []),
    canAccessPurchasingProcess(role, isSystemAdmin)
      ? sql`
          SELECT COUNT(*)::int AS open_po
          FROM purchase_orders_monitoring
          WHERE UPPER(TRIM(item_id)) = UPPER(${itemId})
            AND current_status NOT IN ('Delivered', 'Cancelled')
        `.catch(() => [{ open_po: 0 }])
      : Promise.resolve([{ open_po: 0 }]),
  ]);

  const stock = Number(part.current_stock ?? 0);
  const minStock = Number(part.min_stock ?? 0);
  const isActive = Boolean(part.aktif);
  const isService = String(part.category || '').toUpperCase() === 'SERVICE';
  const statusLabel = !isActive
    ? 'INACTIVE'
    : isService
      ? 'SERVICE'
      : stock <= 0
        ? 'OUT OF STOCK'
        : minStock > 0 && stock <= minStock
          ? 'LOW STOCK'
          : 'AVAILABLE';

  const actions: QrResolvedAction[] = [];
  if (isActive && !isService) {
    if (canExecuteMaintenance(role)) {
      actions.push({ id: 'PART_ISSUE', labelId: 'Barang Keluar (OUT)', labelEn: 'Issue Material (OUT)', primary: true });
    }
    if (canManageInventory(role)) {
      actions.push({ id: 'PART_RECEIVE', labelId: 'Barang Masuk (IN)', labelEn: 'Receive Material (IN)' });
    }
    if (canAccessStockOpname(role, isSystemAdmin) && canManageInventory(role)) {
      actions.push({ id: 'PART_OPNAME', labelId: 'Stock Opname', labelEn: 'Stock Opname' });
    }
  }
  if (isActive && canCreatePp(role)) {
    actions.push({
      id: 'PART_CREATE_PP',
      labelId: 'Buat PP',
      labelEn: 'Create PR',
      ...(actions.length === 0 ? { primary: true } : {}),
    });
  }
  actions.push({
    id: 'OPEN_PART_CATALOG',
    labelId: 'Buka di Katalog',
    labelEn: 'Open in Catalog',
    ...(actions.length === 0 ? { primary: true } : {}),
  });

  return {
    entityType: 'PART' as const,
    title: `${itemId} — ${String(part.descriptions || '')}`,
    subtitle: `Stok: ${stock} ${String(part.unit)} · Lokasi: ${String(part.location || '-')}`,
    statusLabel,
    data: {
      ...part,
      current_stock: stock,
      min_stock: minStock,
      max_stock: Number(part.max_stock ?? 0),
      outstanding_po_count: Number(openPoRows[0]?.open_po ?? 0),
      last_transaction: lastTxRows[0] || null,
    },
    actions,
  };
}

async function resolveLocation(code: string, role: ReturnType<typeof normalizeRole>, isSystemAdmin: boolean) {
  const clean = code.trim();
  const rows = await sql`
    SELECT
      item_id, descriptions,
      COALESCE(unit, 'pcs') AS unit,
      COALESCE(location, '') AS location,
      COALESCE(current_stock, 0)::float8 AS current_stock,
      COALESCE(min_stock, 0)::float8 AS min_stock,
      COALESCE(is_critical, FALSE) AS is_critical
    FROM master_parts
    WHERE aktif = TRUE
      AND UPPER(TRIM(COALESCE(location, ''))) = UPPER(${clean})
    ORDER BY item_id ASC
    LIMIT 40
  `.catch(() => []);

  if (rows.length === 0) return null;

  const actions: QrResolvedAction[] = [
    { id: 'OPEN_LOCATION_PARTS', labelId: 'Buka Daftar Part Lokasi Ini', labelEn: 'Open Parts in Location', primary: true },
  ];
  if (canAccessStockOpname(role, isSystemAdmin) && canManageInventory(role)) {
    actions.push({ id: 'OPEN_OPNAME', labelId: 'Lanjut Stock Opname', labelEn: 'Go to Stock Opname' });
  }

  return {
    entityType: 'LOCATION' as const,
    title: `Lokasi Gudang: ${clean}`,
    subtitle: `${rows.length} item terdaftar pada rak/bin ini`,
    statusLabel: 'LOCATION',
    data: {
      location: clean,
      total_items: rows.length,
      items: rows,
    },
    actions,
  };
}

async function resolveSpk(code: string) {
  const num = Number(code.replace(/\D/g, ''));
  if (!Number.isSafeInteger(num) || num <= 0) return null;

  const rows = await sql`
    SELECT id_spk, no_spk, equipment, sub_equipment, kondisi_mesin_saat_lapor, masalah, status, teknisi, requester
    FROM spk_corrective
    WHERE no_spk = ${num} OR id_spk = ${num}
    ORDER BY CASE WHEN no_spk = ${num} THEN 0 ELSE 1 END
    LIMIT 1
  `.catch(() => []);

  const spk = rows[0];
  if (!spk) return null;

  return {
    entityType: 'SPK' as const,
    title: `#SPK-${String(spk.no_spk)} — ${String(spk.equipment || '')}`,
    subtitle: `${String(spk.masalah || '-')}`,
    statusLabel: String(spk.status || 'OPEN'),
    data: spk,
    actions: [
      { id: 'OPEN_SPK', labelId: 'Buka Detail SPK', labelEn: 'Open Work Order', primary: true },
    ],
  };
}

async function resolvePp(code: string, role: ReturnType<typeof normalizeRole>, isSystemAdmin: boolean) {
  if (!canAccessPurchaseRequest(role, isSystemAdmin)) {
    return { forbidden: 'Akun Anda tidak memiliki akses ke dokumen Purchase Request (PP).' as const };
  }
  const clean = code.trim();
  const restrictPurchasingApproved = role === 'PURCHASING' && !isSystemAdmin;
  const rows = await sql`
    SELECT
      pp_no,
      MIN(pp_date) AS pp_date,
      MAX(approval_status) AS approval_status,
      MAX(created_by) AS created_by,
      MAX(checked_by) AS checked_by,
      MAX(approved_by) AS approved_by,
      MAX(equipment) AS equipment,
      COUNT(*)::int AS item_count
    FROM purchase_requests
    WHERE UPPER(TRIM(pp_no)) = UPPER(${clean})
      AND (${restrictPurchasingApproved} = FALSE OR approval_status = 'APPROVED_PLANT_MGR')
    GROUP BY pp_no
    LIMIT 1
  `.catch(() => []);

  const pp = rows[0];
  if (!pp) return null;

  return {
    entityType: 'PP' as const,
    title: `PP ${String(pp.pp_no)}`,
    subtitle: `${Number(pp.item_count || 0)} item · Mesin: ${String(pp.equipment || 'GENERAL')}`,
    statusLabel: String(pp.approval_status || ''),
    data: pp,
    actions: [
      { id: 'OPEN_PR_DOC', labelId: 'Buka Purchase Request', labelEn: 'Open Purchase Request', primary: true },
    ],
  };
}

async function resolvePo(code: string, role: ReturnType<typeof normalizeRole>, isSystemAdmin: boolean) {
  if (!canAccessPurchasingProcess(role, isSystemAdmin)) {
    return { forbidden: 'Akun Anda tidak memiliki akses ke dokumen Purchase Order (PO).' as const };
  }
  const clean = code.trim();
  const rows = await sql`
    SELECT
      po_no,
      MAX(pp_no) AS pp_no,
      MAX(supplier) AS supplier,
      MAX(po_date) AS po_date,
      MAX(eta_date) AS eta_date,
      MAX(current_status) AS current_status,
      MAX(pic_purchasing) AS pic_purchasing,
      COUNT(*)::int AS item_count
    FROM purchase_orders_monitoring
    WHERE UPPER(TRIM(COALESCE(po_no, ''))) = UPPER(${clean})
    GROUP BY po_no
    LIMIT 1
  `.catch(() => []);

  const po = rows[0];
  if (!po) return null;

  const actions: QrResolvedAction[] = [
    { id: 'OPEN_PO_MONITORING', labelId: 'Buka Proses Purchasing', labelEn: 'Open Purchasing Process', primary: true },
  ];
  if (canAccessPurchaseOrder(role, isSystemAdmin)) {
    actions.push({ id: 'OPEN_PO_DOC', labelId: 'Buka Dokumen PO', labelEn: 'Open PO Document' });
  }

  return {
    entityType: 'PO' as const,
    title: `PO ${String(po.po_no)}`,
    subtitle: `Supplier: ${String(po.supplier || '-')} · ${Number(po.item_count || 0)} item`,
    statusLabel: String(po.current_status || ''),
    data: po,
    actions,
  };
}

async function resolveInspectionPoint(
  code: string,
  eqHint: string | undefined,
  preferredType: 'PM_POINT' | 'PDM_POINT'
) {
  const clean = code.trim();
  const rows = await sql`
    SELECT id_jadwal, date, kode_equipment, equipment, sub_equipment, kode_task, maintenance_task, responsible_party, status
    FROM jadwal_pm
    WHERE UPPER(TRIM(COALESCE(kode_task, ''))) = UPPER(${clean})
       OR (
         ${eqHint || null}::text IS NOT NULL
         AND UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqHint || ''})
       )
    ORDER BY
      CASE WHEN UPPER(TRIM(COALESCE(kode_task, ''))) = UPPER(${clean}) THEN 0 ELSE 1 END,
      date DESC
    LIMIT 5
  `.catch(() => []);

  if (rows.length === 0) return null;
  const latest = rows[0];
  return {
    entityType: preferredType,
    title: `${String(latest.kode_task || clean)} — ${String(latest.maintenance_task || 'Titik Inspeksi')}`,
    subtitle: `${String(latest.equipment || '')} · ${String(latest.sub_equipment || '-')}`,
    statusLabel: String(latest.status || 'Open'),
    data: {
      latest,
      recent_entries: rows,
    },
    actions: [
      { id: 'OPEN_PM_POINT', labelId: 'Buka Checklist / Tren Pengukuran', labelEn: 'Open Checklist / Trend', primary: true },
    ],
  };
}

async function handleResolve(rawCode: string) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
  }

  const parsed = parseUniversalQr(rawCode);
  if (!parsed.valid) {
    return NextResponse.json(
      {
        found: false,
        entityType: 'UNKNOWN',
        parsed,
        error: parsed.error || 'Format QR tidak valid.',
      },
      { status: 400 }
    );
  }

  const role = normalizeRole(user.role_akses);
  const isSysAdmin = Boolean(user.is_system_admin);

  type ResolvedCandidate =
    | Omit<QrResolvePayload, 'found' | 'parsed'>
    | { forbidden: string }
    | null;

  let result: ResolvedCandidate = null;

  switch (parsed.type) {
    case 'EQUIPMENT':
      result =
        (await resolveEquipment(parsed.code, role)) ||
        (await resolveSubEquipment(parsed.code, parsed.secondaryCode, role)) ||
        (await resolveInspectionPoint(parsed.code, parsed.secondaryCode, 'PM_POINT'));
      break;
    case 'SUB_EQUIPMENT':
      result = await resolveSubEquipment(parsed.code, parsed.secondaryCode, role);
      break;
    case 'PART':
      result = await resolvePart(parsed.code, role, isSysAdmin);
      break;
    case 'LOCATION':
      result = await resolveLocation(parsed.code, role, isSysAdmin);
      break;
    case 'SPK':
      result = await resolveSpk(parsed.code);
      break;
    case 'PP':
      result = await resolvePp(parsed.code, role, isSysAdmin);
      break;
    case 'PO':
      result = await resolvePo(parsed.code, role, isSysAdmin);
      break;
    case 'PM_POINT':
    case 'PDM_POINT':
      result = await resolveInspectionPoint(parsed.code, parsed.secondaryCode, parsed.type);
      break;
    case 'UNKNOWN':
      result =
        (await resolvePart(parsed.code, role, isSysAdmin)) ||
        (await resolveEquipment(parsed.code, role)) ||
        (await resolveLocation(parsed.code, role, isSysAdmin)) ||
        (await resolveSpk(parsed.code));
      break;
  }

  if (result && 'forbidden' in result) {
    return NextResponse.json(
      {
        found: false,
        entityType: parsed.type,
        parsed,
        error: result.forbidden,
      },
      { status: 403 }
    );
  }

  if (!result) {
    return NextResponse.json(
      {
        found: false,
        entityType: parsed.type,
        parsed,
        error: `Data untuk kode "${parsed.code}" tidak ditemukan di master SUQMA CMMS.`,
      },
      { status: 404 }
    );
  }

  const payload: QrResolvePayload = {
    found: true,
    parsed,
    ...result,
  };
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(req: NextRequest) {
  try {
    const code = new URL(req.url).searchParams.get('code') || '';
    return await handleResolve(code);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses kode QR.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === 'string' ? body.code : '';
    return await handleResolve(code);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses kode QR.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
