import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canAccessPurchaseOrder, canRejectPurchaseOrder } from '@/lib/roles';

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
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) return Number.NaN;
  return Math.round(n * 100) / 100;
}

async function generatePoNo(taxType: 'PPN' | 'NON-PPN'): Promise<string> {
  const prefix = taxType === 'NON-PPN' ? 'PO/NON-PPN/' : 'PO/PPN/';
  const regexPattern = taxType === 'NON-PPN' ? '^PO/NON-PPN/([0-9]+)$' : '^PO/PPN/([0-9]+)$';
  const rows = await sql`
    WITH all_po_nos AS (
      SELECT po_no FROM purchase_orders WHERE po_no IS NOT NULL
      UNION ALL
      SELECT po_no FROM purchase_orders_monitoring WHERE po_no IS NOT NULL
    )
    SELECT COALESCE(
      MAX((regexp_match(UPPER(TRIM(po_no)), ${regexPattern}))[1]::int),
      0
    )::int AS max_seq
    FROM all_po_nos
    WHERE UPPER(TRIM(po_no)) ~ ${regexPattern}
  `;
  const nextSeq = Number(rows[0]?.max_seq ?? 0) + 1;
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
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

    clean.push({
      id_monitoring: monId,
      pp_no: raw.pp_no ? String(raw.pp_no).trim() : null,
      item_id: itemId,
      description,
      qty: Number(qty.toFixed(4)),
      unit,
      unit_price: roundMoney(unitPrice),
      line_total: roundMoney(qty * unitPrice),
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
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(100, Math.max(10, Number(searchParams.get('limit') || 30)));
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

    const poNo = String(body.po_no || '').trim() || (await generatePoNo(taxType));
    const dupCheck = await sql`
      SELECT id_po FROM purchase_orders WHERE UPPER(TRIM(po_no)) = UPPER(TRIM(${poNo})) LIMIT 1
    `;
    if (dupCheck[0]) {
      return NextResponse.json(
        { error: `Nomor PO "${poNo}" sudah digunakan. Silakan ubah atau generate ulang nomor PO.` },
        { status: 409 }
      );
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
          return NextResponse.json({ error: `Item ${m.item_id} (PP ${m.pp_no}) sudah memiliki PO (${m.po_no || m.current_status}). Muat ulang daftar item.` }, { status: 409 });
        }
      }
      for (const it of items) {
        if (it.id_monitoring !== null) {
          const rec = Number(monMap.get(it.id_monitoring)?.qty_received ?? 0);
          if (it.qty < rec) return NextResponse.json({ error: `Qty PO ${it.item_id} (${it.qty}) < jumlah sudah diterima (${rec}).` }, { status: 400 });
        }
      }
    }

    const subtotal = roundMoney(items.reduce((acc, it) => acc + it.line_total, 0));
    const discountAmount = Math.max(0, roundMoney(Number(body.discount_amount ?? 0) || 0));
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
    const insertedPo = await sql`
      WITH ins_po AS (
        INSERT INTO purchase_orders (
          po_no, tax_type, po_date, delivery_date, vendor_name, vendor_address, vendor_contact,
          delivery_to_name, delivery_to_address, currency, payment_term, notes,
          subtotal, discount_amount, ppn_rate, ppn_amount, grand_total,
          po_status, prepared_by, checked_by, approved_by, created_by, updated_by
        ) VALUES (
          ${poNo}, ${taxType}, ${poDate}::date, ${deliveryDate}::date, ${vendorName},
          ${body.vendor_address ? String(body.vendor_address).trim() : null},
          ${body.vendor_contact ? String(body.vendor_contact).trim() : null},
          ${String(body.delivery_to_name || DEFAULT_DELIVERY_NAME).trim()},
          ${String(body.delivery_to_address || DEFAULT_DELIVERY_ADDR).trim()},
          ${currency}, ${body.payment_term ? String(body.payment_term).trim() : null},
          ${finalPostNotes},
          ${subtotal}::numeric, ${discountAmount}::numeric, ${ppnRate}::numeric, ${ppnAmount}::numeric, ${grandTotal}::numeric,
          'ISSUED', ${preparedBy}, ${body.checked_by ? String(body.checked_by).trim() : null},
          ${body.approved_by ? String(body.approved_by).trim() : null}, ${user.nama_karyawan}, ${user.nama_karyawan}
        ) RETURNING *
      ),
      item_rows AS (
        SELECT * FROM jsonb_to_recordset(${poItemsJson}::jsonb) AS x(
          line_no int, id_monitoring bigint, pp_no text, item_id text, description text,
          qty numeric, unit text, unit_price numeric, line_total numeric, equipment text
        )
      ),
      ins_items AS (
        INSERT INTO purchase_order_items (id_po, line_no, id_monitoring, pp_no, item_id, description, qty, unit, unit_price, line_total, equipment, is_active)
        SELECT po.id_po, x.line_no, x.id_monitoring, x.pp_no, x.item_id, x.description, x.qty, x.unit, x.unit_price, x.line_total, x.equipment, TRUE
        FROM ins_po po CROSS JOIN item_rows x RETURNING id_po_item
      ),
      upd_mon AS (
        UPDATE purchase_orders_monitoring m SET
          po_no = ${poNo}, supplier = ${vendorName}, po_date = ${poDate}::date,
          eta_date = COALESCE(${deliveryDate}::date, m.eta_date), pic_purchasing = ${preparedBy},
          qty_ordered = x.qty, qty_remaining = GREATEST(0, x.qty - COALESCE(m.qty_received, 0)),
          current_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
          last_procurement_status = CASE WHEN COALESCE(m.qty_received, 0) >= x.qty AND x.qty > 0 THEN 'Delivered' WHEN COALESCE(m.qty_received, 0) > 0 THEN 'Partial Received' ELSE 'In Order' END,
          version = m.version + 1, updated_at = NOW()
        FROM item_rows x WHERE x.id_monitoring IS NOT NULL AND m.id_monitoring = x.id_monitoring
        RETURNING m.id_monitoring
      )
      SELECT po.*, (SELECT COUNT(*)::int FROM ins_items) AS _n_items, (SELECT COUNT(*)::int FROM upd_mon) AS _n_mon FROM ins_po po
    `;
    const savedPo = insertedPo[0];

    return NextResponse.json(
      {
        success: true,
        po: savedPo,
        message: `Purchase Order ${poNo} (${items.length} item) berhasil diterbitkan. Status item pada Proses Purchasing otomatis menjadi Sudah PO.`,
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

      const monIds = curItems.map((it) => (it.id_monitoring ? Number(it.id_monitoring) : null)).filter((id): id is number => id !== null);
      const [upd] = await sql.transaction((txn) => [
        txn`UPDATE purchase_orders SET po_status = 'REJECTED', rejection_reason = ${reason}, rejected_by = ${user.nama_karyawan}, rejected_at = NOW(), version = version + 1, updated_by = ${user.nama_karyawan}, updated_at = NOW() WHERE id_po = ${idPo}::bigint RETURNING *`,
        ...(monIds.length > 0 ? [txn`
          UPDATE purchase_orders_monitoring m SET
            po_no = NULL,
            qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
            qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
            current_status = 'Siap Dibuat PO', last_procurement_status = 'Siap Dibuat PO', version = m.version + 1, updated_at = NOW()
          WHERE m.id_monitoring = ANY(${monIds}::bigint[]) AND COALESCE(m.qty_received, 0) = 0
        `] : []),
      ]);

      return NextResponse.json({
        success: true,
        po: upd[0],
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

      const monIds = curItems.map((it) => (it.id_monitoring ? Number(it.id_monitoring) : null)).filter((id): id is number => id !== null);
      const [upd] = await sql.transaction((txn) => [
        txn`UPDATE purchase_orders SET po_status = 'CANCELLED', version = version + 1, updated_by = ${user.nama_karyawan}, updated_at = NOW() WHERE id_po = ${idPo}::bigint RETURNING *`,
        txn`UPDATE purchase_order_items SET is_active = FALSE WHERE id_po = ${idPo}::bigint`,
        ...(monIds.length > 0 ? [txn`
          UPDATE purchase_orders_monitoring m SET
            po_no = NULL, po_date = NULL, eta_date = NULL,
            qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
            qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
            current_status = 'Siap Dibuat PO', last_procurement_status = 'Siap Dibuat PO', version = m.version + 1, updated_at = NOW()
          WHERE m.id_monitoring = ANY(${monIds}::bigint[]) AND COALESCE(m.qty_received, 0) = 0
        `] : []),
      ]);

      return NextResponse.json({
        success: true,
        po: upd[0],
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
    const discountAmount = Math.max(0, roundMoney(Number(body.discount_amount ?? 0) || 0));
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
    const editItemsJson = JSON.stringify(items.map((it, idx) => ({ line_no: idx + 1, ...it })));
    const monSyncJson = JSON.stringify(items.filter((it) => it.id_monitoring !== null).map((it) => ({ id_monitoring: it.id_monitoring, qty: it.qty })));
    const [updatedPo] = await sql.transaction((txn) => [
      txn`UPDATE purchase_orders SET
        po_no = ${poNo}, tax_type = ${taxType}, po_date = ${poDate}::date, delivery_date = ${deliveryDate}::date,
        vendor_name = ${vendorName}, vendor_address = ${body.vendor_address ? String(body.vendor_address).trim() : null},
        vendor_contact = ${body.vendor_contact ? String(body.vendor_contact).trim() : null},
        delivery_to_name = ${String(body.delivery_to_name || DEFAULT_DELIVERY_NAME).trim()},
        delivery_to_address = ${String(body.delivery_to_address || DEFAULT_DELIVERY_ADDR).trim()},
        currency = ${currency}, payment_term = ${body.payment_term ? String(body.payment_term).trim() : null},
        notes = ${finalPatchNotes},
        subtotal = ${subtotal}::numeric, discount_amount = ${discountAmount}::numeric, ppn_rate = ${ppnRate}::numeric,
        ppn_amount = ${ppnAmount}::numeric, grand_total = ${grandTotal}::numeric, po_status = 'ISSUED', rejection_reason = NULL,
        prepared_by = ${preparedBy}, checked_by = ${body.checked_by ? String(body.checked_by).trim() : null},
        approved_by = ${body.approved_by ? String(body.approved_by).trim() : null},
        version = version + 1, updated_by = ${user.nama_karyawan}, updated_at = NOW()
        WHERE id_po = ${idPo}::bigint RETURNING *`,
      ...(removedMonIds.length > 0 ? [txn`
        UPDATE purchase_orders_monitoring m SET
          po_no = NULL, po_date = NULL, eta_date = NULL,
          qty_ordered = COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered),
          qty_remaining = GREATEST(0, COALESCE((SELECT pr.qty FROM purchase_requests pr WHERE pr.id_pp = m.pp_id), m.qty_ordered) - COALESCE(m.qty_received, 0)),
          current_status = 'Siap Dibuat PO', last_procurement_status = 'Siap Dibuat PO', version = m.version + 1, updated_at = NOW()
        WHERE m.id_monitoring = ANY(${removedMonIds}::bigint[]) AND COALESCE(m.qty_received, 0) = 0
      `] : []),
      txn`DELETE FROM purchase_order_items WHERE id_po = ${idPo}::bigint`,
      txn`
        INSERT INTO purchase_order_items (id_po, line_no, id_monitoring, pp_no, item_id, description, qty, unit, unit_price, line_total, equipment, is_active)
        SELECT ${idPo}::bigint, x.line_no, x.id_monitoring, x.pp_no, x.item_id, x.description, x.qty, x.unit, x.unit_price, x.line_total, x.equipment, TRUE
        FROM jsonb_to_recordset(${editItemsJson}::jsonb) AS x(
          line_no int, id_monitoring bigint, pp_no text, item_id text, description text,
          qty numeric, unit text, unit_price numeric, line_total numeric, equipment text
        )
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
        WHERE m.id_monitoring = x.id_monitoring
      `] : []),
    ]);

    return NextResponse.json({
      success: true,
      po: updatedPo[0],
      message: `Revisi PO ${poNo} berhasil disimpan dan diterbitkan ulang (Sudah PO).`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui Purchase Order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
