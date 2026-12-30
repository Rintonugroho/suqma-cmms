import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canAccessPurchaseOrder, canRejectPurchaseOrder, normalizeRole } from '@/lib/roles';
import { parsePositiveInt, toNumber } from '@/lib/sparepart';

const DEFAULT_DELIVERY_NAME = 'PT. Summa Makmur Persada';
const DEFAULT_DELIVERY_ADDR =
  'Jl. Raya Cikande Rangkas Bitung KM 5,2 Kawasan Buditexindo, Kel. Junti, Kec. Jawilan, Serang, Banten - 42177';

interface PoItemPayload {
  id_monitoring?: number | string | null;
  pp_no?: string | null;
  item_id?: string | null;
  description?: string | null;
  qty?: number | string | null;
  unit?: string | null;
  unit_price?: number | string | null;
  equipment?: string | null;
}

interface CleanPoItem {
  id_monitoring: number | null;
  pp_no: string | null;
  item_id: string;
  description: string;
  qty: number;
  unit: string;
  unit_price: number;
  line_total: number;
  equipment: string | null;
}

function todayWib(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function parseIsoDate(val: unknown): string | null {
  if (!val) return null;
  const s = String(val).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function parsePpnRate(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = toNumber(raw);
  if (n === null || !Number.isFinite(n) || n < 0 || n > 100) return Number.NaN;
  return Math.round(n * 100) / 100;
}

function parseDiscountAmount(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
  const n = toNumber(raw);
  if (n === null || !Number.isFinite(n) || n < 0) return null;
  return roundMoney(n);
}

function isUniquePoNoError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; constraint?: string; message?: string };
  return (
    err.code === '23505' &&
    (String(err.constraint || '').toLowerCase().includes('po_no') ||
      String(err.message || '').toLowerCase().includes('po_no'))
  );
}

async function resolvePoSignatories(params: {
  userRole: string;
  isSystemAdmin?: boolean;
  monIds: number[];
  reqCheckedBy: string | null;
  reqApprovedBy: string | null;
  existingCheckedBy?: string | null;
  existingApprovedBy?: string | null;
  isEdit: boolean;
}): Promise<
  | { ok: true; checkedBy: string | null; approvedBy: string | null }
  | { ok: false; error: string; status: number }
> {
  const role = normalizeRole(params.userRole);
  const isSysAdmin = Boolean(params.isSystemAdmin || role === 'ADMIN');
  const canEditChecked = isSysAdmin || role === 'MGR_MAINTENANCE' || role === 'PLANT_MANAGER';
  const canEditApproved = isSysAdmin || role === 'PLANT_MANAGER';

  let prCheckedList: string[] = [];
  let prApprovedList: string[] = [];
  if (params.monIds.length > 0) {
    const prSigRows = await sql`
      SELECT DISTINCT
        NULLIF(TRIM(pr.checked_by), '') AS checked_by,
        NULLIF(TRIM(pr.approved_by), '') AS approved_by
      FROM purchase_orders_monitoring m
      JOIN purchase_requests pr ON pr.id_pp = m.pp_id
      WHERE m.id_monitoring = ANY(${params.monIds}::bigint[])
        AND pr.approval_status = 'APPROVED_PLANT_MGR'
    `;
    prCheckedList = Array.from(
      new Set(prSigRows.map((r) => (r.checked_by ? String(r.checked_by).trim() : '')).filter(Boolean))
    );
    prApprovedList = Array.from(
      new Set(prSigRows.map((r) => (r.approved_by ? String(r.approved_by).trim() : '')).filter(Boolean))
    );
  }

  const defaultPrChecked = prCheckedList.length > 0 ? prCheckedList.join(' / ') : null;
  const defaultPrApproved = prApprovedList.length > 0 ? prApprovedList.join(' / ') : null;

  let checkedBy: string | null;
  if (canEditChecked) {
    checkedBy = params.reqCheckedBy || (params.isEdit ? null : defaultPrChecked);
  } else if (!params.reqCheckedBy) {
    checkedBy = params.isEdit ? null : defaultPrChecked;
  } else {
    const allowedChecked = new Set(
      [
        ...prCheckedList,
        ...(defaultPrChecked ? [defaultPrChecked] : []),
        ...(params.isEdit && params.existingCheckedBy ? [params.existingCheckedBy.trim()] : []),
      ]
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!allowedChecked.has(params.reqCheckedBy.trim().toLowerCase())) {
      return {
        ok: false,
        status: 403,
        error:
          'Anda tidak berwenang menetapkan nama Checked By di luar data persetujuan PP terkait. Kosongkan kolom atau gunakan nama pemeriksa sesuai PP yang disetujui.',
      };
    }
    checkedBy = params.reqCheckedBy.trim();
  }

  let approvedBy: string | null;
  if (canEditApproved) {
    approvedBy = params.reqApprovedBy || (params.isEdit ? null : defaultPrApproved);
  } else if (!params.reqApprovedBy) {
    approvedBy = params.isEdit ? null : defaultPrApproved;
  } else {
    const allowedApproved = new Set(
      [
        ...prApprovedList,
        ...(defaultPrApproved ? [defaultPrApproved] : []),
        ...(params.isEdit && params.existingApprovedBy ? [params.existingApprovedBy.trim()] : []),
      ]
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!allowedApproved.has(params.reqApprovedBy.trim().toLowerCase())) {
      return {
        ok: false,
        status: 403,
        error:
          'Anda tidak berwenang menetapkan nama Approved By di luar data persetujuan Plant Manager pada PP terkait. Kosongkan kolom atau gunakan nama penyetuju sesuai PP yang disetujui.',
      };
    }
    approvedBy = params.reqApprovedBy.trim();
  }

  return { ok: true, checkedBy, approvedBy };
}

async function syncSpkPartStatusForMonitoringIds(monIds: number[]): Promise<void> {
  if (monIds.length === 0) return;
  try {
    await sql`
      WITH affected_spks AS (
        SELECT DISTINCT pr.no_spk
        FROM purchase_orders_monitoring m
        JOIN purchase_requests pr ON pr.id_pp = m.pp_id
        WHERE m.id_monitoring = ANY(${monIds}::bigint[])
          AND pr.no_spk IS NOT NULL
      ),
      spk_parts AS (
        SELECT
          pr.no_spk,
          COUNT(*) FILTER (
            WHERE pr.approval_status <> 'REJECTED'
              AND COALESCE(m.current_status, '') <> 'Cancelled'
          )::int AS total_lines,
          COUNT(*) FILTER (
            WHERE pr.approval_status <> 'REJECTED'
              AND COALESCE(m.current_status, '') <> 'Cancelled'
              AND (m.id_monitoring IS NULL OR m.current_status <> 'Delivered' OR COALESCE(m.qty_remaining, 0) > 0)
          )::int AS remaining_lines,
          COUNT(*) FILTER (WHERE COALESCE(m.qty_received, 0) > 0)::int AS received_lines
        FROM purchase_requests pr
        LEFT JOIN purchase_orders_monitoring m ON m.pp_id = pr.id_pp
        WHERE pr.no_spk IN (SELECT no_spk FROM affected_spks)
        GROUP BY pr.no_spk
      )
      UPDATE spk_corrective s
      SET
        waktu_part_lengkap = CASE
          WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_part_lengkap, NOW())
          ELSE NULL
        END,
        waktu_datang_part = CASE
          WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_datang_part, NOW())
          ELSE NULL
        END,
        status_part_spk = CASE
          WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN 'LENGKAP'
          WHEN sp.received_lines > 0 THEN 'PARSIAL'
          ELSE NULL
        END
      FROM spk_parts sp
      WHERE s.no_spk = sp.no_spk
    `;
  } catch (err) {
    console.error('Gagal menyinkronkan status part SPK setelah revisi PO:', err);
  }
}

function sanitizeItems(rawItems: unknown): { items: CleanPoItem[]; error?: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { items: [], error: 'Minimal pilih 1 item untuk membuat Purchase Order.' };
  }
  const seenMon = new Set<number>();
  const clean: CleanPoItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i] as PoItemPayload;
    const itemId = String(raw.item_id || '').trim();
    const description = String(raw.description || '').trim();
    const qty = Number(raw.qty);
    const unitPrice = Number(raw.unit_price ?? 0);
    const unit = String(raw.unit || 'Pcs').trim() || 'Pcs';
    const monId =
      raw.id_monitoring !== null && raw.id_monitoring !== undefined && String(raw.id_monitoring).trim() !== ''
        ? Number(raw.id_monitoring)
        : null;

    if (!itemId || !description) {
      return { items: [], error: `Baris #${i + 1}: Item ID dan deskripsi wajib diisi.` };
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return { items: [], error: `Baris #${i + 1} (${itemId}): Qty harus lebih besar dari 0.` };
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return { items: [], error: `Baris #${i + 1} (${itemId}): Harga satuan tidak valid.` };
    }
    if (monId !== null) {
      if (!Number.isInteger(monId) || monId <= 0) {
        return { items: [], error: `Baris #${i + 1}: Referensi Proses Purchasing tidak valid.` };
      }
      if (seenMon.has(monId)) {
        return { items: [], error: `Baris #${i + 1} (${itemId}): Item antrean yang sama dipilih lebih dari sekali.` };
      }
      seenMon.add(monId);
    }

    const roundedQty = Number(qty.toFixed(4));
    const roundedUnitPrice = roundMoney(unitPrice);
    clean.push({
      id_monitoring: monId,
      pp_no: raw.pp_no ? String(raw.pp_no).trim() : null,
      item_id: itemId,
      description,
      qty: roundedQty,
      unit,
      unit_price: roundedUnitPrice,
      line_total: roundMoney(roundedQty * roundedUnitPrice),
      equipment: raw.equipment ? String(raw.equipment).trim() : null,
    });
  }
  return { items: clean };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseOrder(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses khusus Purchasing, Plant Manager, atau Admin Sistem.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const mode = (searchParams.get('mode') || 'list').trim().toLowerCase();

    if (mode === 'available_items') {
      const q = (searchParams.get('q') || '').trim();
      const qPattern = q ? `%${q}%` : null;
      const includePoIdParam = searchParams.get('include_po_id');
      const includePoId =
        includePoIdParam && /^\d+$/.test(includePoIdParam.trim()) ? Number(includePoIdParam.trim()) : null;

      const [availableRows, vendorRows] = await Promise.all([
        sql`
          SELECT
            m.id_monitoring,
            m.pp_no,
            m.item_id,
            m.description,
            m.qty_ordered::float8 AS qty_ordered,
            m.qty_received::float8 AS qty_received,
            m.qty_remaining::float8 AS qty_remaining,
            COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'Pcs') AS unit,
            m.equipment,
            m.urgency,
            m.supplier,
            pr.no_spk,
            pr.required_date,
            m.current_status
          FROM purchase_orders_monitoring m
          LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
          LEFT JOIN master_parts p ON p.item_id = m.item_id
          WHERE (
            (
              m.current_status IN ('Siap Dibuat PO', 'PO Diajukan Direksi')
              AND NULLIF(NULLIF(TRIM(COALESCE(m.po_no, '')), ''), '-') IS NULL
              AND NOT EXISTS (
                SELECT 1
                FROM purchase_order_items poi
                JOIN purchase_orders po ON po.id_po = poi.id_po
                WHERE poi.id_monitoring = m.id_monitoring
                  AND poi.is_active = TRUE
                  AND po.po_status IN ('ISSUED', 'REJECTED')
                  AND (${includePoId}::bigint IS NULL OR po.id_po <> ${includePoId}::bigint)
              )
            )
            OR (
              ${includePoId}::bigint IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM purchase_order_items poi
                WHERE poi.id_po = ${includePoId}::bigint
                  AND poi.id_monitoring = m.id_monitoring
                  AND poi.is_active = TRUE
              )
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR m.pp_no ILIKE ${qPattern}
            OR m.item_id ILIKE ${qPattern}
            OR m.description ILIKE ${qPattern}
            OR COALESCE(m.equipment, '') ILIKE ${qPattern}
            OR COALESCE(m.supplier, '') ILIKE ${qPattern}
          )
          ORDER BY
            CASE WHEN pr.no_spk IS NOT NULL THEN 0 ELSE 1 END,
            m.updated_at DESC,
            m.id_monitoring DESC
          LIMIT 1000
        `,
        sql`
          WITH v AS (
            SELECT DISTINCT ON (UPPER(TRIM(vendor_name)))
              TRIM(vendor_name) AS vendor_name,
              vendor_address,
              vendor_contact,
              1 AS priority
            FROM purchase_orders
            WHERE NULLIF(TRIM(vendor_name), '') IS NOT NULL
            ORDER BY UPPER(TRIM(vendor_name)), updated_at DESC
          ),
          m AS (
            SELECT DISTINCT
              TRIM(supplier) AS vendor_name,
              NULL::text AS vendor_address,
              NULL::text AS vendor_contact,
              2 AS priority
            FROM purchase_orders_monitoring
            WHERE NULLIF(NULLIF(TRIM(COALESCE(supplier, '')), ''), '-') IS NOT NULL
          )
          SELECT DISTINCT ON (UPPER(vendor_name))
            vendor_name,
            vendor_address,
            vendor_contact
          FROM (SELECT * FROM v UNION ALL SELECT * FROM m) all_v
          ORDER BY UPPER(vendor_name), priority ASC
          LIMIT 150
        `,
      ]);

      return NextResponse.json({
        items: availableRows,
        vendors: vendorRows,
      });
    }

    const status = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const q = (searchParams.get('q') || '').trim();
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 30, 10, 100);
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;
    const rawMonth = (searchParams.get('month') || 'ALL').trim();
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : null;

    const [poRows, countRows, statusCounts, monthRows] = await Promise.all([
      sql`
        SELECT
          po.id_po, po.po_no, po.tax_type, po.po_date, po.delivery_date,
          po.vendor_name, po.vendor_address, po.vendor_contact,
          po.delivery_to_name, po.delivery_to_address,
          po.currency, po.payment_term, po.notes,
          po.subtotal::float8 AS subtotal,
          po.discount_amount::float8 AS discount_amount,
          po.ppn_rate::float8 AS ppn_rate,
          po.ppn_amount::float8 AS ppn_amount,
          po.grand_total::float8 AS grand_total,
          po.po_status, po.rejection_reason, po.rejected_by, po.rejected_at,
          po.prepared_by, po.checked_by, po.approved_by,
          po.version, po.created_by, po.created_at, po.updated_at
        FROM purchase_orders po
        WHERE (${status} = 'ALL' OR po.po_status = ${status})
          AND (${month}::text IS NULL OR TO_CHAR(po.po_date, 'YYYY-MM') = ${month}::text)
          AND (
            ${qPattern}::text IS NULL
            OR po.po_no ILIKE ${qPattern}
            OR po.vendor_name ILIKE ${qPattern}
            OR COALESCE(po.prepared_by, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM purchase_order_items pi
              WHERE pi.id_po = po.id_po
                AND (
                  COALESCE(pi.pp_no, '') ILIKE ${qPattern}
                  OR pi.item_id ILIKE ${qPattern}
                  OR pi.description ILIKE ${qPattern}
                )
            )
          )
        ORDER BY
          CASE po.po_status
            WHEN 'REJECTED' THEN 1
            WHEN 'ISSUED' THEN 2
            ELSE 3
          END,
          po.po_date DESC,
          po.id_po DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM purchase_orders po
        WHERE (${status} = 'ALL' OR po.po_status = ${status})
          AND (${month}::text IS NULL OR TO_CHAR(po.po_date, 'YYYY-MM') = ${month}::text)
          AND (
            ${qPattern}::text IS NULL
            OR po.po_no ILIKE ${qPattern}
            OR po.vendor_name ILIKE ${qPattern}
            OR COALESCE(po.prepared_by, '') ILIKE ${qPattern}
            OR EXISTS (
              SELECT 1 FROM purchase_order_items pi
              WHERE pi.id_po = po.id_po
                AND (
                  COALESCE(pi.pp_no, '') ILIKE ${qPattern}
                  OR pi.item_id ILIKE ${qPattern}
                  OR pi.description ILIKE ${qPattern}
                )
            )
          )
      `,
      sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE po_status = 'ISSUED')::int AS issued,
          COUNT(*) FILTER (WHERE po_status = 'REJECTED')::int AS rejected,
          COUNT(*) FILTER (WHERE po_status = 'CANCELLED')::int AS cancelled
        FROM purchase_orders
      `,
      sql`
        SELECT DISTINCT TO_CHAR(po_date, 'YYYY-MM') AS ym
        FROM purchase_orders
        WHERE po_date IS NOT NULL
        ORDER BY ym DESC
        LIMIT 36
      `,
    ]);

    const poIds = poRows.map((r) => Number(r.id_po));
    const itemRows = poIds.length
      ? await sql`
          SELECT
            pi.id_po_item, pi.id_po, pi.line_no, pi.id_monitoring,
            pi.pp_no, pi.item_id, pi.description,
            pi.qty::float8 AS qty,
            pi.unit,
            pi.unit_price::float8 AS unit_price,
            pi.line_total::float8 AS line_total,
            pi.equipment,
            COALESCE(m.qty_received, 0)::float8 AS qty_received,
            COALESCE(m.qty_remaining, pi.qty)::float8 AS qty_remaining,
            m.current_status AS monitoring_status
          FROM purchase_order_items pi
          LEFT JOIN purchase_orders_monitoring m ON m.id_monitoring = pi.id_monitoring
          WHERE pi.id_po = ANY(${poIds}::bigint[])
          ORDER BY pi.id_po, pi.line_no, pi.id_po_item
        `
      : [];

    const itemsByPo = new Map<number, unknown[]>();
    for (const row of itemRows) {
      const pid = Number(row.id_po);
      const arr = itemsByPo.get(pid) || [];
      arr.push(row);
      itemsByPo.set(pid, arr);
    }

    const enriched = poRows.map((r) => ({
      ...r,
      items: itemsByPo.get(Number(r.id_po)) || [],
    }));

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: enriched,
      counts: statusCounts[0] || { total: 0, issued: 0, rejected: 0, cancelled: 0 },
      months: monthRows.map((r) => String(r.ym)).filter(Boolean),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar Purchase Order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseOrder(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses khusus Purchasing, Plant Manager, atau Admin Sistem.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const rawTax = String(body.tax_type || 'PPN').trim().toUpperCase();
    const taxType: 'PPN' | 'NON-PPN' = rawTax === 'NON-PPN' || rawTax === 'NON_PPN' ? 'NON-PPN' : 'PPN';
    const vendorName = String(body.vendor_name || '').trim();
    if (!vendorName) {
      return NextResponse.json({ error: 'Nama Vendor / Supplier wajib diisi.' }, { status: 400 });
    }

    const { items, error: itemError } = sanitizeItems(body.items);
    if (itemError) {
      return NextResponse.json({ error: itemError }, { status: 400 });
    }

    const manualPoNo = body.po_no ? String(body.po_no).trim() || null : null;
    if (manualPoNo) {
      const dupCheck = await sql`
        SELECT id_po FROM purchase_orders WHERE UPPER(TRIM(po_no)) = UPPER(TRIM(${manualPoNo})) LIMIT 1
      `;
      if (dupCheck[0]) {
        return NextResponse.json(
          { error: `Nomor PO "${manualPoNo}" sudah digunakan. Silakan ubah atau generate ulang nomor PO.` },
          { status: 409 }
        );
      }
    }

    const monIds = items.map((it) => it.id_monitoring).filter((id): id is number => id !== null);
    if (monIds.length > 0) {
      const monRows = await sql`
        SELECT id_monitoring, item_id, pp_no, po_no, current_status, COALESCE(qty_received, 0)::float8 AS qty_received
        FROM purchase_orders_monitoring
        WHERE id_monitoring = ANY(${monIds}::bigint[])
      `;
      if (monRows.length !== monIds.length) {
        return NextResponse.json(
          { error: 'Sebagian item Proses Purchasing yang dipilih tidak ditemukan.' },
          { status: 400 }
        );
      }
      const monMap = new Map(monRows.map((m) => [Number(m.id_monitoring), m]));
      for (const m of monRows) {
        const hasPo = Boolean(String(m.po_no || '').trim().replace(/^-$/, ''));
        if (hasPo || (m.current_status !== 'Siap Dibuat PO' && m.current_status !== 'PO Diajukan Direksi')) {
          return NextResponse.json(
            { error: `Item ${m.item_id} (PP ${m.pp_no}) sudah memiliki PO (${m.po_no || m.current_status}). Muat ulang daftar item.` },
            { status: 409 }
          );
        }
      }
      for (const it of items) {
        if (it.id_monitoring !== null) {
          const rec = Number(monMap.get(it.id_monitoring)?.qty_received ?? 0);
          if (it.qty < rec) {
            return NextResponse.json(
              { error: `Qty PO ${it.item_id} (${it.qty}) < jumlah sudah diterima (${rec}).` },
              { status: 400 }
            );
          }
        }
      }
    }

    const sigRes = await resolvePoSignatories({
      userRole: user.role_akses,
      isSystemAdmin: user.is_system_admin,
      monIds,
      reqCheckedBy: body.checked_by ? String(body.checked_by).trim() || null : null,
      reqApprovedBy: body.approved_by ? String(body.approved_by).trim() || null : null,
      isEdit: false,
    });
    if (!sigRes.ok) {
      return NextResponse.json({ error: sigRes.error }, { status: sigRes.status });
    }

    const subtotal = roundMoney(items.reduce((acc, it) => acc + it.line_total, 0));
    const discountAmount = parseDiscountAmount(body.discount_amount);
    if (discountAmount === null) {
      return NextResponse.json({ error: 'Diskon harus berupa angka valid >= 0.' }, { status: 400 });
    }
    if (discountAmount > subtotal) {
      return NextResponse.json({ error: 'Diskon tidak boleh melebihi subtotal PO.' }, { status: 400 });
    }
    const ppnRate = taxType === 'PPN' ? parsePpnRate(body.ppn_rate, 11) : 0;
    if (Number.isNaN(ppnRate)) {
      return NextResponse.json({ error: 'Tarif PPN harus berupa angka 0% sampai 100%.' }, { status: 400 });
    }
    const dpp = Math.max(0, roundMoney(subtotal - discountAmount));
    const ppnAmount = roundMoney((dpp * ppnRate) / 100);
    const grandTotal = roundMoney(dpp + ppnAmount);

    const poDate = parseIsoDate(body.po_date) || todayWib();
    const deliveryDate = parseIsoDate(body.delivery_date);
    const allowEarlierDelivery = body.allow_earlier_delivery === true;
    const earlierDeliveryReason = String(body.earlier_delivery_reason || '').trim();
    if (poDate && deliveryDate && deliveryDate < poDate) {
      if (!allowEarlierDelivery || earlierDeliveryReason.length < 5) {
        return NextResponse.json(
          {
            error: 'Delivery Date / ETA tidak boleh mendahului Tanggal PO. Bila ada pengecualian, centang pengecualian dan isi alasan minimal 5 karakter.',
            code: 'DELIVERY_BEFORE_PO_DATE',
          },
          { status: 400 }
        );
      }
    }
    const rawPostNotes = body.notes ? String(body.notes).trim() : null;
    const postExcTag =
      poDate && deliveryDate && deliveryDate < poDate && allowEarlierDelivery
        ? `[Pengecualian ETA < Tgl PO: ${earlierDeliveryReason}]`
        : '';
    const finalPostNotes = postExcTag
      ? rawPostNotes && !rawPostNotes.includes(postExcTag)
        ? `${rawPostNotes} ${postExcTag}`
        : rawPostNotes || postExcTag
      : rawPostNotes;
    const currency = String(body.currency || 'IDR').trim().toUpperCase() || 'IDR';
    const preparedBy = String(body.prepared_by || user.nama_karyawan).trim() || user.nama_karyawan;

    const poItemsJson = JSON.stringify(items.map((it, idx) => ({ line_no: idx + 1, ...it })));
    const prefix = taxType === 'NON-PPN' ? 'PO/NON-PPN/' : 'PO/PPN/';
    const regexPattern = taxType === 'NON-PPN' ? '^PO/NON-PPN/([0-9]+)$' : '^PO/PPN/([0-9]+)$';
    const poLockKey = `PO_GEN:${taxType}`;

    let savedPo: Record<string, unknown> | null = null;
    const maxAttempts = manualPoNo ? 1 : 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const insertedPo = await sql`
          WITH tx_lock AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(hashtext(${poLockKey})) AS locked, 1 AS ok
          ),
          item_rows AS (
            SELECT * FROM jsonb_to_recordset(${poItemsJson}::jsonb) AS x(
              line_no int, id_monitoring bigint, pp_no text, item_id text, description text,
              qty numeric, unit text, unit_price numeric, line_total numeric, equipment text
            )
          ),
          locked_mon AS (
            SELECT
              m.id_monitoring,
              m.po_no,
              m.current_status,
              COALESCE(m.qty_received, 0) AS qty_received
            FROM purchase_orders_monitoring m
            WHERE ${monIds.length}::int > 0
              AND m.id_monitoring = ANY(${monIds}::bigint[])
            FOR UPDATE OF m
          ),
          mon_guard AS (
            SELECT
              COUNT(*)::int AS found_cnt,
              COUNT(*) FILTER (
                WHERE NULLIF(NULLIF(TRIM(COALESCE(lm.po_no, '')), ''), '-') IS NULL
                  AND lm.current_status IN ('Siap Dibuat PO', 'PO Diajukan Direksi')
                  AND NOT EXISTS (
                    SELECT 1
                    FROM purchase_order_items poi
                    JOIN purchase_orders ep ON ep.id_po = poi.id_po
                    WHERE poi.id_monitoring = lm.id_monitoring
                      AND poi.is_active = TRUE
                      AND ep.po_status IN ('ISSUED', 'REJECTED')
                  )
              )::int AS eligible_cnt,
              COUNT(*) FILTER (
                WHERE EXISTS (
                  SELECT 1 FROM item_rows ir
                  WHERE ir.id_monitoring = lm.id_monitoring
                    AND ir.qty < lm.qty_received
                )
              )::int AS qty_invalid_cnt
            FROM locked_mon lm
          ),
          resolved_po_no AS (
            SELECT
              tl.ok,
              CASE
                WHEN ${manualPoNo}::text IS NOT NULL THEN ${manualPoNo}::text
                ELSE ${prefix} || LPAD((
                  COALESCE((
                    SELECT MAX((regexp_match(UPPER(TRIM(all_po.po_no)), ${regexPattern}))[1]::int)
                    FROM (
                      SELECT po_no FROM purchase_orders WHERE po_no IS NOT NULL
                      UNION ALL
                      SELECT po_no FROM purchase_orders_monitoring WHERE po_no IS NOT NULL
                    ) all_po
                    WHERE UPPER(TRIM(all_po.po_no)) ~ ${regexPattern}
                      AND tl.ok = 1
                  ), 0) + 1
                )::text, 4, '0')
              END AS po_no
            FROM tx_lock tl
          ),
          dup_po AS (
            SELECT 1 AS exists_flag
            FROM purchase_orders ep
            JOIN resolved_po_no rpn ON UPPER(TRIM(ep.po_no)) = UPPER(TRIM(rpn.po_no))
            LIMIT 1
          ),
          ins_po AS (
            INSERT INTO purchase_orders (
              po_no, tax_type, po_date, delivery_date, vendor_name, vendor_address, vendor_contact,
              delivery_to_name, delivery_to_address, currency, payment_term, notes,
              subtotal, discount_amount, ppn_rate, ppn_amount, grand_total,
              po_status, prepared_by, checked_by, approved_by, created_by, updated_by
            )
            SELECT
              rpn.po_no, ${taxType}, ${poDate}::date, ${deliveryDate}::date, ${vendorName},
              ${body.vendor_address ? String(body.vendor_address).trim() : null},
              ${body.vendor_contact ? String(body.vendor_contact).trim() : null},
              ${String(body.delivery_to_name || DEFAULT_DELIVERY_NAME).trim()},
              ${String(body.delivery_to_address || DEFAULT_DELIVERY_ADDR).trim()},
              ${currency}, ${body.payment_term ? String(body.payment_term).trim() : null},
              ${finalPostNotes},
              ${subtotal}::numeric, ${discountAmount}::numeric, ${ppnRate}::numeric, ${ppnAmount}::numeric, ${grandTotal}::numeric,
              'ISSUED', ${preparedBy}, ${sigRes.checkedBy}, ${sigRes.approvedBy}, ${user.nama_karyawan}, ${user.nama_karyawan}
            FROM resolved_po_no rpn, mon_guard mg
            WHERE mg.found_cnt = ${monIds.length}::int
              AND mg.eligible_cnt = ${monIds.length}::int
              AND mg.qty_invalid_cnt = 0
              AND NOT EXISTS (SELECT 1 FROM dup_po)
            RETURNING *
          ),
          ins_items AS (
            INSERT INTO purchase_order_items (id_po, line_no, id_monitoring, pp_no, item_id, description, qty, unit, unit_price, line_total, equipment, is_active)
            SELECT po.id_po, x.line_no, x.id_monitoring, x.pp_no, x.item_id, x.description, x.qty, x.unit, x.unit_price, x.line_total, x.equipment, TRUE
            FROM ins_po po CROSS JOIN item_rows x RETURNING id_po_item
          ),
          upd_mon AS (
            UPDATE purchase_orders_monitoring m SET
              po_no = po.po_no, supplier = ${vendorName}, po_date = ${poDate}::date,
              eta_date = COALESCE(${deliveryDate}::date, m.eta_date), pic_purchasing = ${preparedBy},
              qty_ordered = x.qty, qty_remaining = GREATEST(0, x.qty - COALESCE(m.qty_received, 0)),
              current_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
              last_procurement_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
              version = m.version + 1, updated_at = NOW()
            FROM ins_po po
            JOIN item_rows x ON x.id_monitoring IS NOT NULL
            WHERE m.id_monitoring = x.id_monitoring
              AND NULLIF(NULLIF(TRIM(COALESCE(m.po_no, '')), ''), '-') IS NULL
              AND m.current_status IN ('Siap Dibuat PO', 'PO Diajukan Direksi')
            RETURNING m.id_monitoring
          )
          SELECT
            po.*,
            (SELECT COUNT(*)::int FROM ins_items) AS _n_items,
            (SELECT COUNT(*)::int FROM upd_mon) AS _n_mon
          FROM ins_po po
        `;

        if (insertedPo[0]) {
          savedPo = insertedPo[0] as Record<string, unknown>;
          break;
        }

        if (manualPoNo) {
          const dupRecheck = await sql`
            SELECT id_po FROM purchase_orders WHERE UPPER(TRIM(po_no)) = UPPER(TRIM(${manualPoNo})) LIMIT 1
          `;
          if (dupRecheck[0]) {
            return NextResponse.json(
              { error: `Nomor PO "${manualPoNo}" sudah digunakan. Silakan ubah atau generate ulang nomor PO.` },
              { status: 409 }
            );
          }
        }
        return NextResponse.json(
          { error: 'Sebagian item Proses Purchasing sudah memiliki PO atau statusnya berubah secara bersamaan. Muat ulang daftar item lalu coba lagi.' },
          { status: 409 }
        );
      } catch (insErr: unknown) {
        if (isUniquePoNoError(insErr)) {
          if (manualPoNo) {
            return NextResponse.json(
              { error: `Nomor PO "${manualPoNo}" sudah digunakan. Silakan ubah atau generate ulang nomor PO.` },
              { status: 409 }
            );
          }
          if (attempt < maxAttempts - 1) continue;
          return NextResponse.json(
            { error: 'Gagal menghasilkan nomor PO unik karena transaksi bersamaan. Silakan coba lagi.' },
            { status: 409 }
          );
        }
        throw insErr;
      }
    }

    if (!savedPo) {
      return NextResponse.json({ error: 'Gagal menerbitkan Purchase Order.' }, { status: 500 });
    }
    const savedPoNo = String(savedPo.po_no || manualPoNo || '');

    return NextResponse.json(
      {
        success: true,
        po: savedPo,
        message: `Purchase Order ${savedPoNo} (${items.length} item) berhasil diterbitkan. Status item pada Proses Purchasing otomatis menjadi Sudah PO.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menerbitkan Purchase Order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseOrder(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses khusus Purchasing, Plant Manager, atau Admin Sistem.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const idPo = Number(body.id_po);
    const action = String(body.action || 'EDIT_REISSUE').trim().toUpperCase();
    if (!idPo) {
      return NextResponse.json({ error: 'id_po wajib disertakan.' }, { status: 400 });
    }

    const curPoRows = await sql`
      SELECT * FROM purchase_orders WHERE id_po = ${idPo}::bigint LIMIT 1
    `;
    const curPo = curPoRows[0];
    if (!curPo) {
      return NextResponse.json({ error: 'Dokumen Purchase Order tidak ditemukan.' }, { status: 404 });
    }

    const hasExpectedVersion =
      body.version !== undefined && body.version !== null && String(body.version).trim() !== '';
    const expectedVersion = hasExpectedVersion ? Number(body.version) : null;
    if (hasExpectedVersion && (!Number.isInteger(expectedVersion) || (expectedVersion ?? 0) < 1)) {
      return NextResponse.json({ error: 'Nomor versi PO tidak valid.' }, { status: 400 });
    }
    if (expectedVersion !== null && Number(curPo.version) !== expectedVersion) {
      return NextResponse.json(
        {
          error: `Dokumen PO ${curPo.po_no} telah diubah oleh pengguna lain (versi terbaru: v${curPo.version}). Muat ulang halaman sebelum menyimpan.`,
          conflict: true,
          latestVersion: Number(curPo.version),
        },
        { status: 409 }
      );
    }

    const curItems = await sql`
      SELECT
        pi.id_po_item, pi.id_monitoring, pi.item_id, pi.pp_no,
        COALESCE(m.qty_received, 0)::float8 AS qty_received
      FROM purchase_order_items pi
      LEFT JOIN purchase_orders_monitoring m ON m.id_monitoring = pi.id_monitoring
      WHERE pi.id_po = ${idPo}::bigint
    `;

    // 1. REJECT / MINTA REVISI (Plant Manager / Admin Sistem)
    if (action === 'REJECT') {
      if (!canRejectPurchaseOrder(user.role_akses, user.is_system_admin)) {
        return NextResponse.json(
          { error: 'Hanya Plant Manager atau Admin Sistem yang dapat me-reject Purchase Order.' },
          { status: 403 }
        );
      }
      const reason = String(body.rejection_reason || '').trim();
      if (!reason) {
        return NextResponse.json({ error: 'Alasan reject / catatan revisi wajib diisi.' }, { status: 400 });
      }
      const receivedItem = curItems.find((it) => Number(it.qty_received ?? 0) > 0);
      if (receivedItem) {
        return NextResponse.json(
          {
            error: `PO tidak dapat di-reject karena item ${receivedItem.item_id} sudah memiliki penerimaan barang di Gudang.`,
          },
          { status: 400 }
        );
      }

      const [rejectRes] = await sql`
        WITH locked_po AS (
          SELECT id_po
          FROM purchase_orders
          WHERE id_po = ${idPo}::bigint
            AND (${expectedVersion}::int IS NULL OR version = ${expectedVersion}::int)
          FOR UPDATE
        ),
        locked_mon AS (
          SELECT m.id_monitoring, COALESCE(m.qty_received, 0) AS qty_received
          FROM purchase_orders_monitoring m
          WHERE m.id_monitoring IN (
            SELECT pi.id_monitoring
            FROM purchase_order_items pi
            WHERE pi.id_po = ${idPo}::bigint
              AND pi.id_monitoring IS NOT NULL
          )
          FOR UPDATE OF m
        ),
        guard AS (
          SELECT
            (SELECT COUNT(*)::int FROM locked_po) AS po_ok,
            (SELECT COUNT(*)::int FROM locked_mon WHERE qty_received > 0) AS received_cnt
        ),
        upd_po AS (
          UPDATE purchase_orders po
          SET
            po_status = 'REJECTED',
            rejection_reason = ${reason},
            rejected_by = ${user.nama_karyawan},
            rejected_at = NOW(),
            version = po.version + 1,
            updated_by = ${user.nama_karyawan},
            updated_at = NOW()
          FROM guard g
          WHERE po.id_po = ${idPo}::bigint
            AND g.po_ok = 1
            AND g.received_cnt = 0
          RETURNING po.*
        ),
        upd_mon AS (
          UPDATE purchase_orders_monitoring m
          SET
            po_no = NULL,
            qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
            qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
            current_status = 'Siap Dibuat PO',
            last_procurement_status = 'Siap Dibuat PO',
            version = m.version + 1,
            updated_at = NOW()
          FROM guard g
          WHERE m.id_monitoring IN (SELECT id_monitoring FROM locked_mon)
            AND g.po_ok = 1
            AND g.received_cnt = 0
            AND COALESCE(m.qty_received, 0) = 0
          RETURNING m.id_monitoring
        )
        SELECT
          g.po_ok,
          g.received_cnt,
          (SELECT row_to_json(upd_po.*) FROM upd_po LIMIT 1) AS po,
          (SELECT COUNT(*)::int FROM upd_mon) AS updated_mon_count
        FROM guard g
      `;

      if (!rejectRes || Number(rejectRes.po_ok ?? 0) === 0) {
        return NextResponse.json(
          {
            error: `Dokumen PO ${curPo.po_no} baru saja diubah oleh pengguna lain. Muat ulang halaman lalu coba lagi.`,
            conflict: true,
          },
          { status: 409 }
        );
      }
      if (Number(rejectRes.received_cnt ?? 0) > 0) {
        return NextResponse.json(
          { error: 'PO tidak dapat di-reject karena salah satu item baru saja menerima barang di Gudang.' },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        po: rejectRes.po,
        message: `PO ${curPo.po_no} dikembalikan ke Purchasing untuk revisi.`,
      });
    }

    // 2. BATALKAN PO
    if (action === 'CANCEL') {
      const receivedItem = curItems.find((it) => Number(it.qty_received ?? 0) > 0);
      if (receivedItem) {
        return NextResponse.json(
          {
            error: `PO tidak dapat dibatalkan karena item ${receivedItem.item_id} sudah memiliki penerimaan barang di Gudang.`,
          },
          { status: 400 }
        );
      }

      const [cancelRes] = await sql`
        WITH locked_po AS (
          SELECT id_po
          FROM purchase_orders
          WHERE id_po = ${idPo}::bigint
            AND (${expectedVersion}::int IS NULL OR version = ${expectedVersion}::int)
          FOR UPDATE
        ),
        locked_mon AS (
          SELECT m.id_monitoring, COALESCE(m.qty_received, 0) AS qty_received
          FROM purchase_orders_monitoring m
          WHERE m.id_monitoring IN (
            SELECT pi.id_monitoring
            FROM purchase_order_items pi
            WHERE pi.id_po = ${idPo}::bigint
              AND pi.id_monitoring IS NOT NULL
          )
          FOR UPDATE OF m
        ),
        guard AS (
          SELECT
            (SELECT COUNT(*)::int FROM locked_po) AS po_ok,
            (SELECT COUNT(*)::int FROM locked_mon WHERE qty_received > 0) AS received_cnt
        ),
        upd_po AS (
          UPDATE purchase_orders po
          SET
            po_status = 'CANCELLED',
            version = po.version + 1,
            updated_by = ${user.nama_karyawan},
            updated_at = NOW()
          FROM guard g
          WHERE po.id_po = ${idPo}::bigint
            AND g.po_ok = 1
            AND g.received_cnt = 0
          RETURNING po.*
        ),
        upd_items AS (
          UPDATE purchase_order_items pi
          SET is_active = FALSE
          FROM guard g
          WHERE pi.id_po = ${idPo}::bigint
            AND g.po_ok = 1
            AND g.received_cnt = 0
          RETURNING pi.id_po_item
        ),
        upd_mon AS (
          UPDATE purchase_orders_monitoring m
          SET
            po_no = NULL,
            po_date = NULL,
            eta_date = NULL,
            qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
            qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
            current_status = 'Siap Dibuat PO',
            last_procurement_status = 'Siap Dibuat PO',
            version = m.version + 1,
            updated_at = NOW()
          FROM guard g
          WHERE m.id_monitoring IN (SELECT id_monitoring FROM locked_mon)
            AND g.po_ok = 1
            AND g.received_cnt = 0
            AND COALESCE(m.qty_received, 0) = 0
          RETURNING m.id_monitoring
        )
        SELECT
          g.po_ok,
          g.received_cnt,
          (SELECT row_to_json(upd_po.*) FROM upd_po LIMIT 1) AS po,
          (SELECT COUNT(*)::int FROM upd_items) AS updated_items_count,
          (SELECT COUNT(*)::int FROM upd_mon) AS updated_mon_count
        FROM guard g
      `;

      if (!cancelRes || Number(cancelRes.po_ok ?? 0) === 0) {
        return NextResponse.json(
          {
            error: `Dokumen PO ${curPo.po_no} baru saja diubah oleh pengguna lain. Muat ulang halaman lalu coba lagi.`,
            conflict: true,
          },
          { status: 409 }
        );
      }
      if (Number(cancelRes.received_cnt ?? 0) > 0) {
        return NextResponse.json(
          { error: 'PO tidak dapat dibatalkan karena salah satu item baru saja menerima barang di Gudang.' },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        po: cancelRes.po,
        message: `PO ${curPo.po_no} dibatalkan dan seluruh item dikembalikan ke antrean Belum PO.`,
      });
    }

    // 3. EDIT & TERBITKAN ULANG PO (EDIT_REISSUE)
    if (curPo.po_status === 'CANCELLED') {
      return NextResponse.json({ error: 'PO yang sudah dibatalkan tidak dapat diedit.' }, { status: 400 });
    }

    const rawTax = String(body.tax_type || curPo.tax_type || 'PPN').trim().toUpperCase();
    const taxType: 'PPN' | 'NON-PPN' = rawTax === 'NON-PPN' || rawTax === 'NON_PPN' ? 'NON-PPN' : 'PPN';
    const vendorName = String(body.vendor_name || '').trim();
    if (!vendorName) {
      return NextResponse.json({ error: 'Nama Vendor / Supplier wajib diisi.' }, { status: 400 });
    }

    const { items, error: itemError } = sanitizeItems(body.items);
    if (itemError) {
      return NextResponse.json({ error: itemError }, { status: 400 });
    }

    const poNo = String(body.po_no || curPo.po_no).trim();
    const dupCheck = await sql`
      SELECT id_po
      FROM purchase_orders
      WHERE UPPER(TRIM(po_no)) = UPPER(TRIM(${poNo}))
        AND id_po <> ${idPo}::bigint
      LIMIT 1
    `;
    if (dupCheck[0]) {
      return NextResponse.json({ error: `Nomor PO "${poNo}" sudah dipakai dokumen lain.` }, { status: 409 });
    }

    const nextMonSet = new Set(items.map((it) => it.id_monitoring).filter((id): id is number => id !== null));
    for (const oldIt of curItems) {
      const oldMon = oldIt.id_monitoring ? Number(oldIt.id_monitoring) : null;
      if (oldMon && Number(oldIt.qty_received ?? 0) > 0 && !nextMonSet.has(oldMon)) {
        return NextResponse.json(
          {
            error: `Item ${oldIt.item_id} sudah memiliki penerimaan barang di Gudang dan tidak dapat dihapus dari PO.`,
          },
          { status: 400 }
        );
      }
    }

    const prevMonSet = new Set(
      curItems
        .map((it) => (it.id_monitoring ? Number(it.id_monitoring) : null))
        .filter((id): id is number => id !== null)
    );
    const addedMonIds = [...nextMonSet].filter((id) => !prevMonSet.has(id));
    if (addedMonIds.length > 0) {
      const addedCheck = await sql`
        SELECT id_monitoring, item_id, pp_no, po_no, current_status
        FROM purchase_orders_monitoring
        WHERE id_monitoring = ANY(${addedMonIds}::bigint[])
      `;
      if (addedCheck.length !== addedMonIds.length) {
        return NextResponse.json({ error: 'Sebagian item baru tidak ditemukan di Proses Purchasing.' }, { status: 400 });
      }
      for (const m of addedCheck) {
        const hasPo = Boolean(String(m.po_no || '').trim().replace(/^-$/, ''));
        if (hasPo || (m.current_status !== 'Siap Dibuat PO' && m.current_status !== 'PO Diajukan Direksi')) {
          return NextResponse.json(
            { error: `Item ${m.item_id} (PP ${m.pp_no}) sudah memiliki PO lain.` },
            { status: 409 }
          );
        }
      }
    }

    const subtotal = roundMoney(items.reduce((acc, it) => acc + it.line_total, 0));
    const discountAmount = parseDiscountAmount(body.discount_amount);
    if (discountAmount === null) {
      return NextResponse.json({ error: 'Diskon harus berupa angka valid >= 0.' }, { status: 400 });
    }
    if (discountAmount > subtotal) {
      return NextResponse.json({ error: 'Diskon tidak boleh melebihi subtotal PO.' }, { status: 400 });
    }
    const existingPpnFallback = curPo.ppn_rate !== null && curPo.ppn_rate !== undefined && Number.isFinite(Number(curPo.ppn_rate)) ? Number(curPo.ppn_rate) : 11;
    const ppnRate = taxType === 'PPN' ? parsePpnRate(body.ppn_rate, existingPpnFallback) : 0;
    if (Number.isNaN(ppnRate)) {
      return NextResponse.json({ error: 'Tarif PPN harus berupa angka 0% sampai 100%.' }, { status: 400 });
    }
    const dpp = Math.max(0, roundMoney(subtotal - discountAmount));
    const ppnAmount = roundMoney((dpp * ppnRate) / 100);
    const grandTotal = roundMoney(dpp + ppnAmount);

    const poDate = parseIsoDate(body.po_date) || parseIsoDate(curPo.po_date) || todayWib();
    const deliveryDate = parseIsoDate(body.delivery_date);
    const allowEarlierDelivery = body.allow_earlier_delivery === true;
    const earlierDeliveryReason = String(body.earlier_delivery_reason || '').trim();
    if (poDate && deliveryDate && deliveryDate < poDate) {
      if (!allowEarlierDelivery || earlierDeliveryReason.length < 5) {
        return NextResponse.json(
          {
            error: 'Delivery Date / ETA tidak boleh mendahului Tanggal PO. Bila ada pengecualian, centang pengecualian dan isi alasan minimal 5 karakter.',
            code: 'DELIVERY_BEFORE_PO_DATE',
          },
          { status: 400 }
        );
      }
    }
    const rawPatchNotes = body.notes ? String(body.notes).trim() : null;
    const patchExcTag =
      poDate && deliveryDate && deliveryDate < poDate && allowEarlierDelivery
        ? `[Pengecualian ETA < Tgl PO: ${earlierDeliveryReason}]`
        : '';
    const finalPatchNotes = patchExcTag
      ? rawPatchNotes && !rawPatchNotes.includes(patchExcTag)
        ? `${rawPatchNotes} ${patchExcTag}`
        : rawPatchNotes || patchExcTag
      : rawPatchNotes;
    const currency = String(body.currency || curPo.currency || 'IDR').trim().toUpperCase();
    const preparedBy = String(body.prepared_by || curPo.prepared_by || user.nama_karyawan).trim();

    const activeMonIds = [...nextMonSet];
    const sigRes = await resolvePoSignatories({
      userRole: user.role_akses,
      isSystemAdmin: user.is_system_admin,
      monIds: activeMonIds,
      reqCheckedBy: body.checked_by ? String(body.checked_by).trim() || null : null,
      reqApprovedBy: body.approved_by ? String(body.approved_by).trim() || null : null,
      existingCheckedBy: curPo.checked_by ? String(curPo.checked_by) : null,
      existingApprovedBy: curPo.approved_by ? String(curPo.approved_by) : null,
      isEdit: true,
    });
    if (!sigRes.ok) {
      return NextResponse.json({ error: sigRes.error }, { status: sigRes.status });
    }

    if (activeMonIds.length > 0) {
      const mq = await sql`SELECT id_monitoring, COALESCE(qty_received, 0)::float8 AS qty_received FROM purchase_orders_monitoring WHERE id_monitoring = ANY(${activeMonIds}::bigint[])`;
      const recMap = new Map(mq.map((r) => [Number(r.id_monitoring), Number(r.qty_received ?? 0)]));
      for (const it of items) {
        if (it.id_monitoring !== null && it.qty < (recMap.get(it.id_monitoring) ?? 0)) {
          return NextResponse.json({ error: `Qty PO ${it.item_id} (${it.qty}) < jumlah sudah diterima (${recMap.get(it.id_monitoring)}).` }, { status: 400 });
        }
      }
    }
    const removedMonIds = [...prevMonSet].filter((id) => !nextMonSet.has(id));
    const allLockedMonIds = Array.from(new Set([...activeMonIds, ...removedMonIds]));
    const editItemsJson = JSON.stringify(items.map((it, idx) => ({ line_no: idx + 1, ...it })));
    const monSyncJson = JSON.stringify(items.filter((it) => it.id_monitoring !== null).map((it) => ({ id_monitoring: it.id_monitoring, qty: it.qty })));

    const txResults = await sql.transaction((txn) => [
      txn`SELECT set_config('app.po_edit_ok', '0', true)`,
      txn`
        WITH locked_po AS (
          SELECT id_po
          FROM purchase_orders
          WHERE id_po = ${idPo}::bigint
            AND po_status <> 'CANCELLED'
            AND (${expectedVersion}::int IS NULL OR version = ${expectedVersion}::int)
          FOR UPDATE
        ),
        locked_mon AS (
          SELECT m.id_monitoring, m.po_no, m.current_status, COALESCE(m.qty_received, 0) AS qty_received
          FROM purchase_orders_monitoring m
          WHERE ${allLockedMonIds.length}::int > 0
            AND m.id_monitoring = ANY(${allLockedMonIds}::bigint[])
          FOR UPDATE OF m
        ),
        mon_sync AS (
          SELECT * FROM jsonb_to_recordset(${monSyncJson}::jsonb) AS x(id_monitoring bigint, qty numeric)
        ),
        guard AS (
          SELECT
            (SELECT COUNT(*)::int FROM locked_po) AS po_ok,
            (
              SELECT COUNT(*)::int FROM locked_mon lm
              WHERE ${removedMonIds.length}::int > 0
                AND lm.id_monitoring = ANY(${removedMonIds}::bigint[])
                AND lm.qty_received > 0
            ) AS removed_recv_cnt,
            (
              SELECT COUNT(*)::int FROM locked_mon lm
              WHERE ${addedMonIds.length}::int > 0
                AND lm.id_monitoring = ANY(${addedMonIds}::bigint[])
                AND (
                  NULLIF(NULLIF(TRIM(COALESCE(lm.po_no, '')), ''), '-') IS NOT NULL
                  OR lm.current_status NOT IN ('Siap Dibuat PO', 'PO Diajukan Direksi')
                )
            ) AS added_taken_cnt,
            (
              SELECT COUNT(*)::int FROM mon_sync ms
              JOIN locked_mon lm ON lm.id_monitoring = ms.id_monitoring
              WHERE ms.qty < lm.qty_received
            ) AS qty_below_recv_cnt
        ),
        upd_po AS (
          UPDATE purchase_orders po SET
            po_no = ${poNo}, tax_type = ${taxType}, po_date = ${poDate}::date, delivery_date = ${deliveryDate}::date,
            vendor_name = ${vendorName}, vendor_address = ${body.vendor_address ? String(body.vendor_address).trim() : null},
            vendor_contact = ${body.vendor_contact ? String(body.vendor_contact).trim() : null},
            delivery_to_name = ${String(body.delivery_to_name || DEFAULT_DELIVERY_NAME).trim()},
            delivery_to_address = ${String(body.delivery_to_address || DEFAULT_DELIVERY_ADDR).trim()},
            currency = ${currency}, payment_term = ${body.payment_term ? String(body.payment_term).trim() : null},
            notes = ${finalPatchNotes},
            subtotal = ${subtotal}::numeric, discount_amount = ${discountAmount}::numeric, ppn_rate = ${ppnRate}::numeric,
            ppn_amount = ${ppnAmount}::numeric, grand_total = ${grandTotal}::numeric, po_status = 'ISSUED', rejection_reason = NULL,
            prepared_by = ${preparedBy}, checked_by = ${sigRes.checkedBy}, approved_by = ${sigRes.approvedBy},
            version = po.version + 1, updated_by = ${user.nama_karyawan}, updated_at = NOW()
          FROM guard g
          WHERE po.id_po = ${idPo}::bigint
            AND g.po_ok = 1
            AND g.removed_recv_cnt = 0
            AND g.added_taken_cnt = 0
            AND g.qty_below_recv_cnt = 0
          RETURNING po.*
        ),
        flag AS (
          SELECT set_config('app.po_edit_ok', CASE WHEN EXISTS (SELECT 1 FROM upd_po) THEN '1' ELSE '0' END, true) AS ok
        )
        SELECT
          g.po_ok,
          g.removed_recv_cnt,
          g.added_taken_cnt,
          g.qty_below_recv_cnt,
          f.ok AS edit_ok,
          (SELECT row_to_json(upd_po.*) FROM upd_po LIMIT 1) AS po
        FROM guard g, flag f
      `,
      ...(removedMonIds.length > 0 ? [txn`
        UPDATE purchase_orders_monitoring m SET
          po_no = NULL, po_date = NULL, eta_date = NULL,
          qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
          qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
          current_status = 'Siap Dibuat PO', last_procurement_status = 'Siap Dibuat PO', version = m.version + 1, updated_at = NOW()
        WHERE current_setting('app.po_edit_ok', true) = '1'
          AND m.id_monitoring = ANY(${removedMonIds}::bigint[])
          AND COALESCE(m.qty_received, 0) = 0
      `] : []),
      txn`
        DELETE FROM purchase_order_items
        WHERE current_setting('app.po_edit_ok', true) = '1'
          AND id_po = ${idPo}::bigint
      `,
      txn`
        INSERT INTO purchase_order_items (id_po, line_no, id_monitoring, pp_no, item_id, description, qty, unit, unit_price, line_total, equipment, is_active)
        SELECT ${idPo}::bigint, x.line_no, x.id_monitoring, x.pp_no, x.item_id, x.description, x.qty, x.unit, x.unit_price, x.line_total, x.equipment, TRUE
        FROM jsonb_to_recordset(${editItemsJson}::jsonb) AS x(
          line_no int, id_monitoring bigint, pp_no text, item_id text, description text,
          qty numeric, unit text, unit_price numeric, line_total numeric, equipment text
        )
        WHERE current_setting('app.po_edit_ok', true) = '1'
      `,
      ...(activeMonIds.length > 0 ? [txn`
        UPDATE purchase_orders_monitoring m SET
          po_no = ${poNo}, supplier = ${vendorName}, po_date = ${poDate}::date,
          eta_date = COALESCE(${deliveryDate}::date, m.eta_date), pic_purchasing = ${preparedBy},
          qty_ordered = x.qty, qty_remaining = GREATEST(0, x.qty - COALESCE(m.qty_received, 0)),
          current_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
          last_procurement_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
          version = m.version + 1, updated_at = NOW()
        FROM jsonb_to_recordset(${monSyncJson}::jsonb) AS x(id_monitoring bigint, qty numeric)
        WHERE current_setting('app.po_edit_ok', true) = '1'
          AND m.id_monitoring = x.id_monitoring
      `] : []),
    ]);

    const editOutcome = (txResults[1] as Array<Record<string, unknown>>)?.[0];
    if (!editOutcome || editOutcome.edit_ok !== '1') {
      if (Number(editOutcome?.po_ok ?? 0) === 0) {
        return NextResponse.json(
          {
            error: `Dokumen PO ${curPo.po_no} telah diubah oleh pengguna lain. Muat ulang halaman sebelum menyimpan.`,
            conflict: true,
          },
          { status: 409 }
        );
      }
      if (Number(editOutcome?.removed_recv_cnt ?? 0) > 0) {
        return NextResponse.json(
          { error: 'Item yang ingin dihapus baru saja memiliki penerimaan barang di Gudang.' },
          { status: 409 }
        );
      }
      if (Number(editOutcome?.added_taken_cnt ?? 0) > 0) {
        return NextResponse.json(
          { error: 'Sebagian item baru sudah digunakan oleh PO lain secara bersamaan.' },
          { status: 409 }
        );
      }
      if (Number(editOutcome?.qty_below_recv_cnt ?? 0) > 0) {
        return NextResponse.json(
          { error: 'Qty PO lebih kecil dari jumlah barang yang sudah diterima di Gudang.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'Gagal memperbarui Purchase Order.' }, { status: 409 });
    }

    if (allLockedMonIds.length > 0) {
      await syncSpkPartStatusForMonitoringIds(allLockedMonIds);
    }

    return NextResponse.json({
      success: true,
      po: editOutcome.po,
      message: `Revisi PO ${poNo} berhasil disimpan dan diterbitkan ulang (Sudah PO).`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui Purchase Order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
