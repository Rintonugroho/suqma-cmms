import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canExecuteMaintenance, canManageInventory } from '@/lib/roles';
import { getWibDateString, toPositiveNumber } from '@/lib/sparepart';


let txSubColsReadyPromise: Promise<void> | null = null;

async function ensureTxSubEquipCols(): Promise<void> {
  if (!txSubColsReadyPromise) {
    txSubColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE part_transactions
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200)
      `;
    })().catch((err) => {
      txSubColsReadyPromise = null;
      throw err;
    });
  }
  return txSubColsReadyPromise;
}

export async function GET(req: NextRequest) {
  try {
    await ensureTxSubEquipCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const txType = (searchParams.get('type') || 'ALL').trim().toUpperCase();
    const itemId = (searchParams.get('item_id') || '').trim();
    const noSpkParam = searchParams.get('no_spk');
    const noSpk = noSpkParam && /^\d+$/.test(noSpkParam) ? Number(noSpkParam) : null;
    const q = (searchParams.get('q') || '').trim();
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 50)));
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;

    const [rows, countRows] = await Promise.all([
      sql`
        SELECT
          t.id_tx, t.tx_code, t.tx_type, t.tx_date, t.item_id,
          COALESCE(p.descriptions, t.item_id) AS descriptions,
          t.qty::float8 AS qty,
          t.stock_before::float8 AS stock_before,
          t.stock_after::float8 AS stock_after,
          COALESCE(t.unit, p.unit, 'pcs') AS unit,
          t.no_spk, t.id_jadwal_pm, t.kode_equipment, t.equipment, t.kode_sub_equipment, t.sub_equipment,
          t.technician_name, t.purpose, t.po_no, t.pp_no, t.supplier,
          t.condition_status, t.checked_by, t.location, t.remark,
          t.created_by, t.created_at
        FROM part_transactions t
        LEFT JOIN master_parts p ON p.item_id = t.item_id
        WHERE (${txType} = 'ALL' OR t.tx_type = ${txType})
          AND (${itemId || null}::text IS NULL OR t.item_id = ${itemId || null})
          AND (${noSpk}::int IS NULL OR t.no_spk = ${noSpk})
          AND (
            ${qPattern}::text IS NULL
            OR t.item_id ILIKE ${qPattern}
            OR COALESCE(p.descriptions, '') ILIKE ${qPattern}
            OR COALESCE(t.equipment, '') ILIKE ${qPattern}
            OR COALESCE(t.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(t.technician_name, '') ILIKE ${qPattern}
            OR COALESCE(t.po_no, '') ILIKE ${qPattern}
            OR COALESCE(t.pp_no, '') ILIKE ${qPattern}
            OR COALESCE(t.supplier, '') ILIKE ${qPattern}
            OR COALESCE(t.remark, '') ILIKE ${qPattern}
          )
        ORDER BY t.tx_date DESC, t.id_tx DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM part_transactions t
        LEFT JOIN master_parts p ON p.item_id = t.item_id
        WHERE (${txType} = 'ALL' OR t.tx_type = ${txType})
          AND (${itemId || null}::text IS NULL OR t.item_id = ${itemId || null})
          AND (${noSpk}::int IS NULL OR t.no_spk = ${noSpk})
          AND (
            ${qPattern}::text IS NULL
            OR t.item_id ILIKE ${qPattern}
            OR COALESCE(p.descriptions, '') ILIKE ${qPattern}
            OR COALESCE(t.equipment, '') ILIKE ${qPattern}
            OR COALESCE(t.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(t.technician_name, '') ILIKE ${qPattern}
            OR COALESCE(t.po_no, '') ILIKE ${qPattern}
            OR COALESCE(t.pp_no, '') ILIKE ${qPattern}
            OR COALESCE(t.supplier, '') ILIKE ${qPattern}
            OR COALESCE(t.remark, '') ILIKE ${qPattern}
          )
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat mutasi stok';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureTxSubEquipCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const txType = String(body.tx_type || '').trim().toUpperCase();
    if (txType !== 'IN' && txType !== 'OUT') {
      return NextResponse.json({ error: 'tx_type harus IN (Barang Masuk) atau OUT (Barang Keluar).' }, { status: 400 });
    }

    if (txType === 'IN' && !canManageInventory(user.role_akses)) {
      return NextResponse.json({ error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat mencatat Barang Masuk.' }, { status: 403 });
    }
    if (txType === 'OUT' && !canExecuteMaintenance(user.role_akses)) {
      return NextResponse.json({ error: 'Peran akun Anda tidak memiliki akses mencatat Barang Keluar.' }, { status: 403 });
    }

    const itemId = String(body.item_id || '').trim();
    const qty = toPositiveNumber(body.qty);
    if (!itemId || !qty) {
      return NextResponse.json({ error: 'Item ID dan jumlah (qty > 0) wajib diisi.' }, { status: 400 });
    }

    const requestId = body.request_id ? String(body.request_id).trim() : null;
    if (requestId) {
      const existing = await sql`
        SELECT id_tx, tx_code, stock_before::float8 AS stock_before, stock_after::float8 AS stock_after
        FROM part_transactions
        WHERE request_id = ${requestId}
        LIMIT 1
      `;
      if (existing[0]) {
        return NextResponse.json({
          success: true,
          duplicate: true,
          transaction: existing[0],
          message: 'Transaksi sudah pernah tersimpan (idempotent).',
        });
      }
    }

    const txDate = body.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.tx_date))
      ? String(body.tx_date)
      : getWibDateString();
    const txCode = `TX-${crypto.randomUUID()}`;
    const noSpk = body.no_spk && /^\d+$/.test(String(body.no_spk).trim()) ? Number(body.no_spk) : null;
    const idJadwalPm = body.id_jadwal_pm && /^\d+$/.test(String(body.id_jadwal_pm).trim()) ? Number(body.id_jadwal_pm) : null;
    const idMonitoring = body.id_monitoring && /^\d+$/.test(String(body.id_monitoring).trim()) ? Number(body.id_monitoring) : null;
    const reqKodeEq = body.kode_equipment ? String(body.kode_equipment).trim() : null;
    const reqEq = body.equipment ? String(body.equipment).trim() : null;
    const reqKodeSubEq = body.kode_sub_equipment ? String(body.kode_sub_equipment).trim() : null;
    const reqSubEq = body.sub_equipment ? String(body.sub_equipment).trim() : null;

    if (txType === 'OUT') {
      const result = await sql`
        WITH upd AS (
          UPDATE master_parts
          SET current_stock = current_stock - ${qty}::numeric, updated_at = NOW()
          WHERE item_id = ${itemId}
            AND current_stock >= ${qty}::numeric
          RETURNING
            item_id,
            descriptions,
            unit,
            kode_equipment,
            equipment,
            sub_equipment,
            (current_stock + ${qty}::numeric) AS stock_before,
            current_stock AS stock_after
        ),
        ins AS (
          INSERT INTO part_transactions (
            tx_code, request_id, tx_type, tx_date, item_id, qty,
            stock_before, stock_after, unit, no_spk, id_jadwal_pm,
            kode_equipment, equipment, kode_sub_equipment, sub_equipment, technician_name, purpose,
            condition_status, remark, created_by
          )
          SELECT
            ${txCode},
            ${requestId},
            'OUT',
            ${txDate}::date,
            u.item_id,
            ${qty}::numeric,
            u.stock_before,
            u.stock_after,
            u.unit,
            ${noSpk}::int,
            ${idJadwalPm}::bigint,
            COALESCE(${body.kode_equipment ? String(body.kode_equipment).trim() : null}::text, u.kode_equipment),
            COALESCE(${reqEq}::text, u.equipment),
            ${reqKodeSubEq}::text,
            CASE WHEN ${reqEq}::text IS NOT NULL THEN ${reqSubEq}::text ELSE COALESCE(${reqSubEq}::text, u.sub_equipment) END,
            ${String(body.technician_name || user.nama_karyawan).trim()},
            ${String(body.purpose || (noSpk ? 'Breakdown' : 'Repair')).trim()},
            'Completed',
            ${body.remark ? String(body.remark).trim() : null},
            ${user.nama_karyawan}
          FROM upd u
          RETURNING *
        )
        SELECT
          ins.*,
          (SELECT descriptions FROM upd LIMIT 1) AS descriptions
        FROM ins
      `;

      if (!result[0]) {
        const partCheck = await sql`
          SELECT item_id, current_stock::float8 AS current_stock, unit
          FROM master_parts
          WHERE item_id = ${itemId}
          LIMIT 1
        `;
        if (!partCheck[0]) {
          return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog.` }, { status: 404 });
        }
        return NextResponse.json(
          { error: `Stok ${itemId} tidak mencukupi (tersedia: ${partCheck[0].current_stock} ${partCheck[0].unit}).` },
          { status: 400 }
        );
      }

      // Catat juga ke spk_corrective.sparepart_dipakai bila terkait SPK
      if (noSpk) {
        const entryText = `${itemId} ${String(result[0].descriptions || '')} (${qty} ${String(result[0].unit || 'pcs')})`;
        await sql`
          UPDATE spk_corrective
          SET sparepart_dipakai = CASE
            WHEN NULLIF(TRIM(COALESCE(sparepart_dipakai, '')), '') IS NULL THEN ${entryText}
            ELSE sparepart_dipakai || '; ' || ${entryText}
          END
          WHERE no_spk = ${noSpk}
        `;
      }

      return NextResponse.json({
        success: true,
        transaction: result[0],
        message: `Barang keluar ${itemId} (${qty}) tercatat. Sisa stok: ${result[0].stock_after}.`,
      }, { status: 201 });
    }

    // txType === 'IN'
    let linkedPoNo = body.po_no ? String(body.po_no).trim() : null;
    let linkedPpNo = body.pp_no ? String(body.pp_no).trim() : null;
    let linkedSupplier = body.supplier ? String(body.supplier).trim() : null;
    let linkedNoSpk: number | null = null;

    if (idMonitoring) {
      const monRows = await sql`
        SELECT m.po_no, m.pp_no, m.supplier, pr.no_spk
        FROM purchase_orders_monitoring m
        LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
        WHERE m.id_monitoring = ${idMonitoring}
        LIMIT 1
      `;
      if (monRows[0]) {
        linkedPoNo = linkedPoNo || (monRows[0].po_no ? String(monRows[0].po_no) : null);
        linkedPpNo = linkedPpNo || (monRows[0].pp_no ? String(monRows[0].pp_no) : null);
        linkedSupplier = linkedSupplier || (monRows[0].supplier ? String(monRows[0].supplier) : null);
        linkedNoSpk = monRows[0].no_spk ? Number(monRows[0].no_spk) : null;
      }
    }

    const result = await sql`
      WITH upd AS (
        UPDATE master_parts
        SET
          current_stock = current_stock + ${qty}::numeric,
          location      = COALESCE(${body.location ? String(body.location).trim() : null}::text, location),
          updated_at    = NOW()
        WHERE item_id = ${itemId}
        RETURNING
          item_id,
          descriptions,
          unit,
          kode_equipment,
          equipment,
          sub_equipment,
          location,
          (current_stock - ${qty}::numeric) AS stock_before,
          current_stock AS stock_after
      ),
      ins AS (
        INSERT INTO part_transactions (
          tx_code, request_id, tx_type, tx_date, item_id, qty,
          stock_before, stock_after, unit, no_spk,
          kode_equipment, equipment, kode_sub_equipment, sub_equipment, purpose,
          po_no, pp_no, supplier, condition_status, checked_by, location, remark, created_by
        )
        SELECT
          ${txCode},
          ${requestId},
          'IN',
          ${txDate}::date,
          u.item_id,
          ${qty}::numeric,
          u.stock_before,
          u.stock_after,
          u.unit,
          ${linkedNoSpk}::int,
          u.kode_equipment,
          u.equipment,
          ${reqKodeSubEq}::text,
          COALESCE(${reqSubEq}::text, u.sub_equipment),
          'Stock Replenishment',
          ${linkedPoNo},
          ${linkedPpNo},
          ${linkedSupplier},
          ${String(body.condition_status || 'Good').trim()},
          ${String(body.checked_by || user.nama_karyawan).trim()},
          COALESCE(${body.location ? String(body.location).trim() : null}::text, u.location),
          ${body.remark ? String(body.remark).trim() : null},
          ${user.nama_karyawan}
        FROM upd u
        RETURNING *
      )
      SELECT * FROM ins
    `;

    if (!result[0]) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog.` }, { status: 404 });
    }

    // Sinkronkan qty_received & status pada Purchase Monitoring jika penerimaan berasal dari PO Monitoring
    if (idMonitoring) {
      await sql`
        UPDATE purchase_orders_monitoring
        SET
          qty_received = qty_received + ${qty}::numeric,
          qty_remaining = GREATEST(0, qty_ordered - (qty_received + ${qty}::numeric)),
          current_status = CASE
            WHEN (qty_received + ${qty}::numeric) >= qty_ordered THEN 'Delivered'
            ELSE 'Partial Received'
          END,
          last_procurement_status = CASE
            WHEN (qty_received + ${qty}::numeric) >= qty_ordered THEN 'Delivered'
            ELSE 'Partial Received'
          END,
          version = version + 1,
          updated_at = NOW()
        WHERE id_monitoring = ${idMonitoring}
      `;
    }

    // Jika PP terkait tiket SPK PENDING PART, catat waktu_datang_part otomatis
    if (linkedNoSpk) {
      await sql`
        UPDATE spk_corrective
        SET waktu_datang_part = COALESCE(waktu_datang_part, NOW())
        WHERE no_spk = ${linkedNoSpk}
      `;
    }

    return NextResponse.json({
      success: true,
      transaction: result[0],
      message: `Barang masuk ${itemId} (+${qty}) tercatat. Saldo terbaru: ${result[0].stock_after}.`,
    }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan transaksi sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
