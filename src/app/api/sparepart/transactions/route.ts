import { isPgPermissionError } from '@/lib/ddlSafe';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { sendRolePushNotification } from '@/lib/notify';
import { canExecuteMaintenance, canManageInventory, canViewAllCmms } from '@/lib/roles';
import { getWibDateString, parsePositiveInt, toPositiveNumber } from '@/lib/sparepart';

let txInfraReadyPromise: Promise<void> | null = null;

async function ensureTxInfra(): Promise<void> {
  if (!txInfraReadyPromise) {
    txInfraReadyPromise = (async () => {
      await sql`
        ALTER TABLE part_transactions
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200),
          ADD COLUMN IF NOT EXISTS is_voided BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS voided_by VARCHAR(150),
          ADD COLUMN IF NOT EXISTS void_reason TEXT,
          ADD COLUMN IF NOT EXISTS reversal_tx_id BIGINT,
          ADD COLUMN IF NOT EXISTS reversed_from_id BIGINT
      `;
      await sql`
        ALTER TABLE purchase_requests
          ADD COLUMN IF NOT EXISTS unit VARCHAR(30)
      `;
      await sql`
        ALTER TABLE spk_corrective
          ADD COLUMN IF NOT EXISTS waktu_part_pertama_datang TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS waktu_part_lengkap TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS status_part_spk VARCHAR(30)
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_part_transactions_request_id
          ON part_transactions (request_id)
          WHERE request_id IS NOT NULL
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      txInfraReadyPromise = null;
      throw err;
    });
  }
  return txInfraReadyPromise;
}

function isUniqueRequestIdError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; constraint?: string; message?: string };
  return (
    err.code === '23505' &&
    (String(err.constraint || '').includes('request_id') ||
      String(err.message || '').includes('request_id'))
  );
}

export async function GET(req: NextRequest) {
  try {
    await ensureTxInfra();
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
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 50, 10, 200);
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;
    const rawMonth = (searchParams.get('month') || 'ALL').trim();
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : null;
    const equipment = (searchParams.get('equipment') || 'ALL').trim();
    const includeVoid = searchParams.get('include_void') === '1' || searchParams.get('include_void') === 'true';

    const [rows, countRows, monthRows] = await Promise.all([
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
          t.created_by, t.created_at,
          COALESCE(t.is_voided, FALSE) AS is_voided,
          t.voided_at, t.voided_by, t.void_reason, t.reversal_tx_id, t.reversed_from_id
        FROM part_transactions t
        LEFT JOIN master_parts p ON p.item_id = t.item_id
        WHERE (${txType} = 'ALL' OR t.tx_type = ${txType})
          AND (${includeVoid}::boolean = TRUE OR (COALESCE(t.is_voided, FALSE) = FALSE AND t.tx_type <> 'REVERSAL'))
          AND (${itemId || null}::text IS NULL OR t.item_id = ${itemId || null})
          AND (${noSpk}::int IS NULL OR t.no_spk = ${noSpk})
          AND (${month}::text IS NULL OR TO_CHAR(t.tx_date, 'YYYY-MM') = ${month}::text)
          AND (
            ${equipment} = 'ALL'
            OR UPPER(TRIM(COALESCE(t.equipment, 'GENERAL'))) = UPPER(TRIM(${equipment}))
            OR UPPER(TRIM(COALESCE(t.kode_equipment, ''))) = UPPER(TRIM(${equipment}))
          )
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
          AND (${includeVoid}::boolean = TRUE OR (COALESCE(t.is_voided, FALSE) = FALSE AND t.tx_type <> 'REVERSAL'))
          AND (${itemId || null}::text IS NULL OR t.item_id = ${itemId || null})
          AND (${noSpk}::int IS NULL OR t.no_spk = ${noSpk})
          AND (${month}::text IS NULL OR TO_CHAR(t.tx_date, 'YYYY-MM') = ${month}::text)
          AND (
            ${equipment} = 'ALL'
            OR UPPER(TRIM(COALESCE(t.equipment, 'GENERAL'))) = UPPER(TRIM(${equipment}))
            OR UPPER(TRIM(COALESCE(t.kode_equipment, ''))) = UPPER(TRIM(${equipment}))
          )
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
      sql`
        SELECT DISTINCT TO_CHAR(tx_date, 'YYYY-MM') AS ym
        FROM part_transactions
        WHERE tx_date IS NOT NULL
        ORDER BY ym DESC
        LIMIT 36
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: rows,
      months: monthRows.map((r) => String(r.ym)).filter(Boolean),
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
  let requestId: string | null = null;
  try {
    await ensureTxInfra();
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
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat mencatat Barang Masuk.' },
        { status: 403 }
      );
    }
    if (txType === 'OUT' && !canExecuteMaintenance(user.role_akses)) {
      return NextResponse.json(
        { error: 'Peran akun Anda tidak memiliki akses mencatat Barang Keluar.' },
        { status: 403 }
      );
    }

    const itemId = String(body.item_id || '').trim();
    const qty = toPositiveNumber(body.qty);
    if (!itemId || !qty) {
      return NextResponse.json({ error: 'Item ID dan jumlah (qty > 0) wajib diisi.' }, { status: 400 });
    }

    requestId = body.request_id ? String(body.request_id).trim() : null;
    if (requestId) {
      const existing = await sql`
        SELECT
          id_tx, tx_code, tx_type, item_id, qty::float8 AS qty, unit, no_spk,
          stock_before::float8 AS stock_before, stock_after::float8 AS stock_after
        FROM part_transactions
        WHERE request_id = ${requestId}
        LIMIT 1
      `;
      if (existing[0]) {
        let dupSpkVersion: string | null = null;
        if (existing[0].no_spk) {
          const spkVerRows = await sql`
            SELECT xmin::text AS version
            FROM spk_corrective
            WHERE no_spk = ${Number(existing[0].no_spk)}
            LIMIT 1
          `;
          dupSpkVersion = spkVerRows[0]?.version ? String(spkVerRows[0].version) : null;
        }
        return NextResponse.json({
          success: true,
          duplicate: true,
          transaction: existing[0],
          ...(dupSpkVersion ? { spk_version: dupSpkVersion } : {}),
          message: `Transaksi sudah tercatat sebelumnya (${existing[0].tx_code}). Saldo akhir tetap ${existing[0].stock_after} ${existing[0].unit || ''}.`,
        });
      }
    }

    const txDate =
      body.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.tx_date))
        ? String(body.tx_date)
        : getWibDateString();
    const txCode = `TX-${crypto.randomUUID()}`;
    const noSpk = body.no_spk && /^\d+$/.test(String(body.no_spk).trim()) ? Number(body.no_spk) : null;
    const idJadwalPm =
      body.id_jadwal_pm && /^\d+$/.test(String(body.id_jadwal_pm).trim()) ? Number(body.id_jadwal_pm) : null;
    const idMonitoring =
      body.id_monitoring && /^\d+$/.test(String(body.id_monitoring).trim()) ? Number(body.id_monitoring) : null;
    const reqKodeEq = body.kode_equipment ? String(body.kode_equipment).trim() : null;
    const reqEq = body.equipment ? String(body.equipment).trim() : null;
    const reqKodeSubEq = body.kode_sub_equipment ? String(body.kode_sub_equipment).trim() : null;
    const reqSubEq = body.sub_equipment ? String(body.sub_equipment).trim() : null;
    const reqLocation = body.location ? String(body.location).trim() : null;
    const reqUnit = body.unit
      ? String(body.unit).trim()
      : body.item_unit
        ? String(body.item_unit).trim()
        : null;

    if (txType === 'OUT') {
      if (noSpk) {
        const spkRows = await sql`
          SELECT id_spk, no_spk, status, teknisi
          FROM spk_corrective
          WHERE no_spk = ${noSpk}
          LIMIT 1
        `;
        const spk = spkRows[0];
        if (!spk) {
          return NextResponse.json({ error: `SPK #${noSpk} tidak ditemukan.` }, { status: 404 });
        }
        if (String(spk.status || '').trim().toUpperCase() === 'CLOSED') {
          return NextResponse.json(
            { error: `SPK #${noSpk} sudah berstatus CLOSED dan tidak dapat ditambah pengeluaran sparepart.` },
            { status: 400 }
          );
        }
        if (!canViewAllCmms(user.role_akses)) {
          const assignedList = String(spk.teknisi || '')
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);
          if (assignedList.length > 0) {
            const nick = String(user.nama_panggilan || '').trim().toLowerCase();
            const full = String(user.nama_karyawan || '').trim().toLowerCase();
            const isAssigned = assignedList.some((n) => (nick && n === nick) || (full && n === full));
            if (!isAssigned) {
              return NextResponse.json(
                {
                  error: `SPK #${noSpk} ditugaskan ke teknisi lain (${String(spk.teknisi).trim()}). Anda hanya dapat mengeluarkan sparepart untuk SPK yang ditugaskan kepada Anda atau belum ditugaskan.`,
                },
                { status: 403 }
              );
            }
          }
        }
      }

      const result = await sql`
        WITH upd AS (
          UPDATE master_parts
          SET current_stock = current_stock - ${qty}::numeric, updated_at = NOW()
          WHERE item_id = ${itemId}
            AND aktif = TRUE
            AND UPPER(COALESCE(category, '')) <> 'SERVICE'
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
            COALESCE(${reqKodeEq}::text, u.kode_equipment),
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
          SELECT item_id, current_stock::float8 AS current_stock, unit, aktif, category
          FROM master_parts
          WHERE item_id = ${itemId}
          LIMIT 1
        `;
        if (!partCheck[0]) {
          return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog.` }, { status: 404 });
        }
        if (partCheck[0].aktif === false) {
          return NextResponse.json(
            { error: `Item ${itemId} berstatus Nonaktif dan tidak dapat diproses transaksi stok.` },
            { status: 400 }
          );
        }
        if (String(partCheck[0].category || '').trim().toUpperCase() === 'SERVICE') {
          return NextResponse.json(
            { error: `Item ${itemId} berkategori Jasa (SERVICE) bersifat non-stok dan tidak dapat dicatat melalui mutasi stok.` },
            { status: 400 }
          );
        }
        return NextResponse.json(
          { error: `Stok ${itemId} tidak mencukupi (tersedia: ${partCheck[0].current_stock} ${partCheck[0].unit}).` },
          { status: 400 }
        );
      }

      let spkVersion: string | null = null;
      if (noSpk) {
        const entryText = `${itemId} ${String(result[0].descriptions || '')} (${qty} ${String(result[0].unit || 'pcs')})`;
        const spkUpd = await sql`
          UPDATE spk_corrective
          SET sparepart_dipakai = CASE
            WHEN NULLIF(TRIM(COALESCE(sparepart_dipakai, '')), '') IS NULL THEN ${entryText}
            ELSE sparepart_dipakai || '; ' || ${entryText}
          END
          WHERE no_spk = ${noSpk}
          RETURNING xmin::text AS version
        `;
        spkVersion = spkUpd[0]?.version ? String(spkUpd[0].version) : null;
      }

      return NextResponse.json(
        {
          success: true,
          transaction: result[0],
          spk_version: spkVersion,
          message: `Barang keluar ${itemId} (${qty} ${result[0].unit || ''}) tercatat (${result[0].tx_code}). Sisa stok: ${result[0].stock_after}.`,
        },
        { status: 201 }
      );
    }

    // =========================================================================
    // txType === 'IN'
    // =========================================================================
    const linkedPoNo = body.po_no ? String(body.po_no).trim() : null;
    const linkedPpNo = body.pp_no ? String(body.pp_no).trim() : null;
    const linkedSupplier = body.supplier ? String(body.supplier).trim() : null;

    if (idMonitoring) {
      // ATOMIK: kunci PO + validasi item/satuan/status/sisa + tambah stok + update PO + simpan riwayat dalam 1 statement
      const poReceiveRows = await sql`
        WITH locked_po AS (
          SELECT
            m.id_monitoring,
            m.pp_id,
            m.pp_no,
            m.po_no,
            m.supplier,
            m.item_id,
            m.qty_ordered,
            m.qty_received,
            m.current_status,
            pr.no_spk,
            COALESCE(NULLIF(TRIM(pr.unit), ''), mp.unit, 'pcs') AS po_unit,
            COALESCE(mp.unit, 'pcs') AS part_unit,
            mp.aktif AS part_aktif,
            mp.category AS part_category
          FROM purchase_orders_monitoring m
          LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
          LEFT JOIN master_parts mp ON mp.item_id = m.item_id
          WHERE m.id_monitoring = ${idMonitoring}
          FOR UPDATE OF m
        ),
        valid_po AS (
          SELECT *
          FROM locked_po
          WHERE item_id = ${itemId}
            AND COALESCE(part_aktif, FALSE) = TRUE
            AND UPPER(COALESCE(part_category, '')) <> 'SERVICE'
            AND current_status IN ('In Order', 'Partial Received')
            AND GREATEST(0, qty_ordered - qty_received) >= ${qty}::numeric
            AND LOWER(TRIM(po_unit)) = LOWER(TRIM(part_unit))
            AND (${reqUnit}::text IS NULL OR LOWER(TRIM(po_unit)) = LOWER(TRIM(${reqUnit}::text)))
        ),
        upd_part AS (
          UPDATE master_parts mp
          SET
            current_stock = mp.current_stock + ${qty}::numeric,
            location      = COALESCE(${reqLocation}::text, mp.location),
            updated_at    = NOW()
          FROM valid_po vp
          WHERE mp.item_id = vp.item_id
            AND mp.aktif = TRUE
            AND UPPER(COALESCE(mp.category, '')) <> 'SERVICE'
          RETURNING
            mp.item_id,
            mp.descriptions,
            mp.unit,
            mp.kode_equipment,
            mp.equipment,
            mp.sub_equipment,
            mp.location,
            (mp.current_stock - ${qty}::numeric) AS stock_before,
            mp.current_stock AS stock_after,
            vp.id_monitoring,
            vp.po_no AS po_po_no,
            vp.pp_no AS po_pp_no,
            vp.supplier AS po_supplier,
            vp.no_spk AS po_no_spk,
            vp.po_unit
        ),
        upd_po AS (
          UPDATE purchase_orders_monitoring m
          SET
            qty_received = m.qty_received + ${qty}::numeric,
            qty_remaining = GREATEST(0, m.qty_ordered - (m.qty_received + ${qty}::numeric)),
            current_status = CASE
              WHEN (m.qty_received + ${qty}::numeric) >= m.qty_ordered THEN 'Delivered'
              ELSE 'Partial Received'
            END,
            last_procurement_status = CASE
              WHEN (m.qty_received + ${qty}::numeric) >= m.qty_ordered THEN 'Delivered'
              ELSE 'Partial Received'
            END,
            version = m.version + 1,
            updated_at = NOW()
          FROM upd_part u
          WHERE m.id_monitoring = u.id_monitoring
          RETURNING
            m.id_monitoring,
            m.qty_ordered::float8 AS qty_ordered,
            m.qty_received::float8 AS qty_received,
            m.qty_remaining::float8 AS qty_remaining,
            m.current_status,
            m.version
        ),
        ins_tx AS (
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
            u.po_unit,
            u.po_no_spk,
            u.kode_equipment,
            u.equipment,
            ${reqKodeSubEq}::text,
            COALESCE(${reqSubEq}::text, u.sub_equipment),
            'Stock Replenishment',
            COALESCE(${linkedPoNo}::text, u.po_po_no),
            COALESCE(${linkedPpNo}::text, u.po_pp_no),
            COALESCE(${linkedSupplier}::text, u.po_supplier),
            ${String(body.condition_status || 'Good').trim()},
            ${String(body.checked_by || user.nama_karyawan).trim()},
            COALESCE(${reqLocation}::text, u.location),
            ${body.remark ? String(body.remark).trim() : null},
            ${user.nama_karyawan}
          FROM upd_part u
          JOIN upd_po up ON up.id_monitoring = u.id_monitoring
          RETURNING *
        )
        SELECT
          ins_tx.*,
          up.qty_ordered AS po_qty_ordered,
          up.qty_received AS po_qty_received,
          up.qty_remaining AS po_qty_remaining,
          up.current_status AS po_current_status,
          up.version AS po_version
        FROM ins_tx
        JOIN upd_po up ON up.id_monitoring = ${idMonitoring}
      `;

      if (!poReceiveRows[0]) {
        const diag = await sql`
          SELECT
            m.id_monitoring,
            m.item_id,
            m.qty_ordered::float8 AS qty_ordered,
            m.qty_received::float8 AS qty_received,
            GREATEST(0, m.qty_ordered - m.qty_received)::float8 AS sisa,
            m.current_status,
            COALESCE(NULLIF(TRIM(pr.unit), ''), mp.unit, 'pcs') AS po_unit,
            mp.item_id AS part_exists,
            mp.aktif AS part_aktif,
            mp.category AS part_category,
            COALESCE(mp.unit, 'pcs') AS part_unit
          FROM purchase_orders_monitoring m
          LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
          LEFT JOIN master_parts mp ON mp.item_id = m.item_id
          WHERE m.id_monitoring = ${idMonitoring}
          LIMIT 1
        `;
        const row = diag[0];
        if (!row) {
          return NextResponse.json({ error: `Baris Proses Purchasing #${idMonitoring} tidak ditemukan.` }, { status: 404 });
        }
        if (String(row.item_id) !== itemId) {
          return NextResponse.json(
            { error: `Kode barang tidak cocok: transaksi mengirim "${itemId}", sedangkan baris PO ini untuk "${row.item_id}".` },
            { status: 400 }
          );
        }
        if (!row.part_exists) {
          return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog Master Parts.` }, { status: 404 });
        }
        if (row.part_aktif === false) {
          return NextResponse.json(
            { error: `Item ${itemId} berstatus Nonaktif dan tidak dapat menerima stok gudang.` },
            { status: 400 }
          );
        }
        if (String(row.part_category || '').trim().toUpperCase() === 'SERVICE') {
          return NextResponse.json(
            { error: `Item ${itemId} berkategori Jasa (SERVICE) bersifat non-stok (selesaikan via BAST, bukan Barang Masuk gudang).` },
            { status: 400 }
          );
        }
        if (row.current_status !== 'In Order' && row.current_status !== 'Partial Received') {
          return NextResponse.json(
            {
              error: `Penerimaan ditolak karena status PO saat ini "${row.current_status}". Hanya PO berstatus "In Order" atau "Partial Received" yang dapat diterima Gudang.`,
            },
            { status: 400 }
          );
        }
        const poUnit = String(row.po_unit || 'pcs').trim();
        const partUnit = String(row.part_unit || 'pcs').trim();
        if (poUnit.toLowerCase() !== partUnit.toLowerCase()) {
          return NextResponse.json(
            {
              error: `Satuan PO (${poUnit}) berbeda dengan satuan stok Master Part (${partUnit}). Seragamkan satuan terlebih dahulu agar stok tidak salah hitung.`,
            },
            { status: 400 }
          );
        }
        if (reqUnit && poUnit.toLowerCase() !== reqUnit.toLowerCase()) {
          return NextResponse.json(
            { error: `Satuan penerimaan (${reqUnit}) tidak cocok dengan satuan PO (${poUnit}).` },
            { status: 400 }
          );
        }
        const sisa = Number(row.sisa ?? 0);
        if (qty > sisa) {
          return NextResponse.json(
            { error: `Jumlah terima (${qty} ${poUnit}) melebihi sisa pesanan PO (${sisa} ${poUnit}).` },
            { status: 400 }
          );
        }
        return NextResponse.json({ error: 'Penerimaan PO gagal divalidasi. Muat ulang data lalu coba lagi.' }, { status: 400 });
      }

      const savedRow = poReceiveRows[0];
      let spkPartNote = '';
      let spkPartSummary: Record<string, unknown> | null = null;
      if (savedRow.no_spk) {
        const linkedSpk = Number(savedRow.no_spk);
        const spkUpd = await sql`
          WITH spk_parts AS (
            SELECT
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
            WHERE pr.no_spk = ${linkedSpk}
          )
          UPDATE spk_corrective s
          SET
            waktu_part_pertama_datang = COALESCE(s.waktu_part_pertama_datang, NOW()),
            waktu_part_lengkap = CASE
              WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_part_lengkap, NOW())
              ELSE NULL
            END,
            status_part_spk = CASE
              WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN 'LENGKAP'
              WHEN sp.received_lines > 0 THEN 'PARSIAL'
              ELSE s.status_part_spk
            END,
            waktu_datang_part = CASE
              WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_datang_part, NOW())
              ELSE s.waktu_datang_part
            END
          FROM spk_parts sp
          WHERE s.no_spk = ${linkedSpk}
          RETURNING
            s.no_spk,
            s.status,
            s.equipment,
            s.teknisi,
            s.status_part_spk,
            s.waktu_part_pertama_datang,
            s.waktu_part_lengkap,
            sp.total_lines,
            sp.remaining_lines
        `;
        if (spkUpd[0]) {
          spkPartSummary = spkUpd[0] as Record<string, unknown>;
          const remLines = Number(spkUpd[0].remaining_lines ?? 0);
          spkPartNote =
            remLines === 0
              ? ` • SPK #${linkedSpk}: seluruh part PO sudah LENGKAP.`
              : ` • SPK #${linkedSpk}: part tiba sebagian (masih menunggu ${remLines} item lagi).`;
          if (remLines === 0) {
            const techNames = String(spkUpd[0].teknisi || '')
              .split(',')
              .map((n) => n.trim())
              .filter(Boolean);
            await sendRolePushNotification({
              roles: ['STAFF_SUPERVISOR', 'MGR_MAINTENANCE'],
              targetNames: techNames,
              title: `Part SPK #${linkedSpk} Sudah Lengkap`,
              body: `Seluruh sparepart PO untuk ${String(spkUpd[0].equipment || 'mesin')} telah diterima Gudang. Perbaikan dapat dilanjutkan.`,
              tag: `spk-part-ready-${linkedSpk}`,
            }).catch(() => {});
          }
        }
      }

      return NextResponse.json(
        {
          success: true,
          transaction: savedRow,
          po: {
            id_monitoring: idMonitoring,
            qty_ordered: Number(savedRow.po_qty_ordered),
            qty_received: Number(savedRow.po_qty_received),
            qty_remaining: Number(savedRow.po_qty_remaining),
            current_status: String(savedRow.po_current_status),
            version: Number(savedRow.po_version),
          },
          ...(spkPartSummary ? { spk_parts: spkPartSummary } : {}),
          message: `Penerimaan PO ${itemId} (+${qty} ${savedRow.unit || ''}) tercatat (${savedRow.tx_code}). Saldo: ${savedRow.stock_after}, Sisa PO: ${savedRow.po_qty_remaining} (${savedRow.po_current_status}).${spkPartNote}`,
        },
        { status: 201 }
      );
    }

    // Barang Masuk (IN) non-PO — validasi part aktif & bukan SERVICE terlebih dahulu
    const nonPoPartCheck = await sql`
      SELECT item_id, aktif, category
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    if (!nonPoPartCheck[0]) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog.` }, { status: 404 });
    }
    if (nonPoPartCheck[0].aktif === false) {
      return NextResponse.json(
        { error: `Item ${itemId} berstatus Nonaktif dan tidak dapat menerima stok gudang.` },
        { status: 400 }
      );
    }
    if (String(nonPoPartCheck[0].category || '').trim().toUpperCase() === 'SERVICE') {
      return NextResponse.json(
        { error: `Item ${itemId} berkategori Jasa (SERVICE) bersifat non-stok dan tidak dapat dicatat melalui Barang Masuk gudang.` },
        { status: 400 }
      );
    }

    // Barang Masuk (IN) non-PO — P0 #8: cek PO aktif sebelum izinkan penerimaan non-PO
    const nonPoConfirmed = Boolean(body.non_po_confirmed);
    const nonPoReason = String(body.non_po_reason || '').trim();
    const activePos = await sql`
      SELECT
        m.id_monitoring, m.po_no, m.pp_no, m.supplier,
        m.qty_ordered::float8 AS qty_ordered,
        COALESCE(m.qty_received, 0)::float8 AS qty_received,
        GREATEST(0, m.qty_ordered - COALESCE(m.qty_received, 0))::float8 AS qty_remaining,
        m.current_status
      FROM purchase_orders_monitoring m
      WHERE m.item_id = ${itemId}
        AND m.current_status IN ('In Order', 'Partial Received')
        AND GREATEST(0, m.qty_ordered - COALESCE(m.qty_received, 0)) > 0
      ORDER BY m.id_monitoring ASC
      LIMIT 20
    `;
    if (activePos.length > 0 && (!nonPoConfirmed || nonPoReason.length < 3)) {
      return NextResponse.json(
        {
          error:
            activePos.length === 1
              ? `Item ${itemId} memiliki 1 PO aktif (${activePos[0].po_no || activePos[0].pp_no}, sisa ${activePos[0].qty_remaining}). Pilih PO tersebut atau tandai penerimaan Non-PO beserta alasannya (min. 3 karakter).`
              : `Item ${itemId} memiliki ${activePos.length} PO aktif yang siap diterima. Pilih nomor PO tujuan atau tandai penerimaan Non-PO beserta alasannya (min. 3 karakter).`,
          code: 'ACTIVE_PO_SELECTION_REQUIRED',
          active_pos: activePos,
        },
        { status: 409 }
      );
    }

    const rawNonPoRemark = body.remark ? String(body.remark).trim() : '';
    const finalNonPoRemark =
      nonPoConfirmed && nonPoReason
        ? rawNonPoRemark
          ? `[Non-PO: ${nonPoReason}] ${rawNonPoRemark}`
          : `[Non-PO: ${nonPoReason}]`
        : rawNonPoRemark || null;

    const result = await sql`
      WITH upd AS (
        UPDATE master_parts
        SET
          current_stock = current_stock + ${qty}::numeric,
          location      = COALESCE(${reqLocation}::text, location),
          updated_at    = NOW()
        WHERE item_id = ${itemId}
          AND aktif = TRUE
          AND UPPER(COALESCE(category, '')) <> 'SERVICE'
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
          NULL::int,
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
          COALESCE(${reqLocation}::text, u.location),
          ${finalNonPoRemark},
          ${user.nama_karyawan}
        FROM upd u
        RETURNING *
      )
      SELECT * FROM ins
    `;

    if (!result[0]) {
      const partRecheck = await sql`
        SELECT item_id, aktif, category FROM master_parts WHERE item_id = ${itemId} LIMIT 1
      `;
      if (!partRecheck[0]) {
        return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog.` }, { status: 404 });
      }
      if (partRecheck[0].aktif === false) {
        return NextResponse.json(
          { error: `Item ${itemId} berstatus Nonaktif dan tidak dapat menerima stok gudang.` },
          { status: 400 }
        );
      }
      if (String(partRecheck[0].category || '').trim().toUpperCase() === 'SERVICE') {
        return NextResponse.json(
          { error: `Item ${itemId} berkategori Jasa (SERVICE) bersifat non-stok dan tidak dapat dicatat melalui Barang Masuk gudang.` },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: `Gagal mencatat barang masuk untuk ${itemId}.` }, { status: 400 });
    }

    return NextResponse.json(
      {
        success: true,
        transaction: result[0],
        message: `Barang masuk ${itemId} (+${qty} ${result[0].unit || ''}) tercatat (${result[0].tx_code}). Saldo terbaru: ${result[0].stock_after}.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (requestId && isUniqueRequestIdError(error)) {
      const existing = await sql`
        SELECT
          id_tx, tx_code, tx_type, item_id, qty::float8 AS qty, unit, no_spk,
          stock_before::float8 AS stock_before, stock_after::float8 AS stock_after
        FROM part_transactions
        WHERE request_id = ${requestId}
        LIMIT 1
      `;
      if (existing[0]) {
        let dupSpkVersion: string | null = null;
        if (existing[0].no_spk) {
          const spkVerRows = await sql`
            SELECT xmin::text AS version
            FROM spk_corrective
            WHERE no_spk = ${Number(existing[0].no_spk)}
            LIMIT 1
          `;
          dupSpkVersion = spkVerRows[0]?.version ? String(spkVerRows[0].version) : null;
        }
        return NextResponse.json({
          success: true,
          duplicate: true,
          transaction: existing[0],
          ...(dupSpkVersion ? { spk_version: dupSpkVersion } : {}),
          message: `Transaksi sudah tercatat sebelumnya (${existing[0].tx_code}). Saldo akhir tetap ${existing[0].stock_after} ${existing[0].unit || ''}.`,
        });
      }
    }
    const message = error instanceof Error ? error.message : 'Gagal menyimpan transaksi sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
