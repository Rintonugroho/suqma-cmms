import { isPgPermissionError } from '@/lib/ddlSafe';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { sendRolePushNotification } from '@/lib/notify';
import { canManageInventory, canPostOpname, canAccessStockOpname } from '@/lib/roles';
import { getWibDateString, parsePositiveInt, toNumber } from '@/lib/sparepart';

let opInfraPromise: Promise<void> | null = null;
async function ensureOpInfra(): Promise<void> {
  if (!opInfraPromise) {
    opInfraPromise = (async () => {
      await sql`
        ALTER TABLE stock_opname_logs
          ADD COLUMN IF NOT EXISTS batch_id VARCHAR(60),
          ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ DEFAULT NOW(),
          ADD COLUMN IF NOT EXISTS stock_before_posting NUMERIC,
          ADD COLUMN IF NOT EXISTS stock_after_posting NUMERIC
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      opInfraPromise = null;
      throw err;
    });
  }
  return opInfraPromise;
}

function parseCapturedAtIso(raw: unknown): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  // Format datetime-local tanpa timezone (YYYY-MM-DDTHH:mm[:ss]) dianggap WIB (+07:00)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const withSec = s.length === 16 ? `${s}:00` : s;
    const d = new Date(`${withSec}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function GET(req: NextRequest) {
  try {
    await ensureOpInfra();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessStockOpname(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: "Akun Teknisi tidak memiliki akses ke Stock Opname." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const processStatus = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const q = (searchParams.get('q') || '').trim();
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 200, 10, 500);
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;

    const rows = await sql`
      SELECT
        o.audit_id, o.batch_id, o.opname_date, o.item_id,
        COALESCE(o.description, p.descriptions, o.item_id) AS description,
        COALESCE(p.unit, 'pcs') AS unit,
        o.location,
        o.system_stock::float8 AS system_stock,
        o.actual_stock::float8 AS actual_stock,
        o.difference::float8 AS difference,
        o.status_selisih, o.physical_condition, o.process_status,
        o.checked_by, o.posted_by, o.posted_at, o.remark, o.created_at,
        COALESCE(o.captured_at, o.created_at) AS captured_at,
        o.stock_before_posting::float8 AS stock_before_posting,
        o.stock_after_posting::float8 AS stock_after_posting,
        CASE
          WHEN o.process_status = 'DRAFT' THEN COALESCE((
            SELECT SUM(
              CASE
                WHEN t.tx_type = 'IN' THEN t.qty
                WHEN t.tx_type = 'OUT' THEN -t.qty
                WHEN t.tx_type = 'OPNAME_ADJ' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                WHEN t.tx_type = 'REVERSAL' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                ELSE 0
              END
            )::float8
            FROM part_transactions t
            WHERE t.item_id = o.item_id
              AND t.created_at > COALESCE(o.captured_at, o.created_at)
          ), 0)
          ELSE 0
        END AS pending_movement
      FROM stock_opname_logs o
      LEFT JOIN master_parts p ON p.item_id = o.item_id
      WHERE (${processStatus} = 'ALL' OR UPPER(o.process_status) = ${processStatus})
        AND (
          ${qPattern}::text IS NULL
          OR o.item_id ILIKE ${qPattern}
          OR COALESCE(o.batch_id, '') ILIKE ${qPattern}
          OR COALESCE(o.description, '') ILIKE ${qPattern}
          OR COALESCE(o.checked_by, '') ILIKE ${qPattern}
          OR COALESCE(o.remark, '') ILIKE ${qPattern}
        )
      ORDER BY
        CASE o.process_status WHEN 'DRAFT' THEN 1 ELSE 2 END,
        o.opname_date DESC,
        o.created_at DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `;

    return NextResponse.json({ data: rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function parseStrictActualStock(raw: unknown): number | null {
  const n = toNumber(raw);
  if (n === null || n < 0) return null;
  return Math.round(n * 10000) / 10000;
}

export async function POST(req: NextRequest) {
  try {
    await ensureOpInfra();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageInventory(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat membuat draf Stock Opname.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const itemId = String(body.item_id || '').trim();
    if (!itemId) {
      return NextResponse.json({ error: 'item_id wajib diisi.' }, { status: 400 });
    }
    const actualStock = parseStrictActualStock(body.actual_stock);
    if (actualStock === null) {
      return NextResponse.json(
        { error: 'Stok fisik aktual (actual_stock) wajib berupa angka valid >= 0 (masukkan 0 jika stok benar-benar habis).' },
        { status: 400 }
      );
    }

    const partRows = await sql`
      SELECT item_id, descriptions, category, aktif, location, current_stock::float8 AS current_stock
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    const part = partRows[0];
    if (!part) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan.` }, { status: 404 });
    }
    if (part.aktif === false) {
      return NextResponse.json(
        { error: `Item ${itemId} berstatus Nonaktif dan tidak dapat dibuatkan draf Stock Opname.` },
        { status: 400 }
      );
    }
    if (String(part.category || '').trim().toUpperCase() === 'SERVICE') {
      return NextResponse.json(
        { error: `Item ${itemId} berkategori Jasa (SERVICE) bersifat non-stok dan tidak dapat dilakukan Stock Opname.` },
        { status: 400 }
      );
    }

    const capturedAtIso = parseCapturedAtIso(body.captured_at) || new Date().toISOString();

    // Hitung mutasi yang terjadi setelah captured_at (bila petugas mengisi waktu hitung lebih awal)
    const moveRows = await sql`
      SELECT COALESCE(SUM(
        CASE
          WHEN tx_type = 'IN' THEN qty
          WHEN tx_type = 'OUT' THEN -qty
          WHEN tx_type = 'OPNAME_ADJ' THEN (COALESCE(stock_after, 0) - COALESCE(stock_before, 0))
          WHEN tx_type = 'REVERSAL' THEN (COALESCE(stock_after, 0) - COALESCE(stock_before, 0))
          ELSE 0
        END
      ), 0)::float8 AS net_after
      FROM part_transactions
      WHERE item_id = ${part.item_id}
        AND created_at > ${capturedAtIso}::timestamptz
    `;
    const netAfterAtCreate = Number(moveRows[0]?.net_after ?? 0);
    const systemStockAtCapture =
      Math.round((Number(part.current_stock ?? 0) - netAfterAtCreate) * 10000) / 10000;
    // actualStock sudah divalidasi ketat oleh parseStrictActualStock (>= 0, 0 valid)
    const diff = Math.round((actualStock - systemStockAtCapture) * 10000) / 10000;
    const statusSelisih = diff === 0 ? 'Sesuai' : diff > 0 ? 'Lebih' : 'Kurang';
    const auditId = `SO-${crypto.randomUUID()}`;
    const opnameDate =
      body.opname_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.opname_date))
        ? String(body.opname_date)
        : getWibDateString();

    const saved = await sql`
      INSERT INTO stock_opname_logs (
        audit_id, opname_date, captured_at, item_id, description, location,
        system_stock, actual_stock, difference, status_selisih,
        physical_condition, process_status, checked_by, remark
      ) VALUES (
        ${auditId},
        ${opnameDate}::date,
        ${capturedAtIso}::timestamptz,
        ${part.item_id},
        ${part.descriptions},
        ${body.location ? String(body.location).trim() : (part.location || null)},
        ${systemStockAtCapture}::numeric,
        ${actualStock}::numeric,
        ${diff}::numeric,
        ${statusSelisih},
        ${String(body.physical_condition || 'Good').trim()},
        'DRAFT',
        ${String(body.checked_by || user.nama_karyawan).trim()},
        ${body.remark ? String(body.remark).trim() : null}
      )
      RETURNING *
    `;

    await sendRolePushNotification({
      roles: ['MGR_MAINTENANCE', 'PLANT_MANAGER'],
      title: `Draf Stock Opname Baru — ${part.item_id}`,
      body: `Sistem: ${systemStockAtCapture}, Fisik: ${actualStock} (Selisih: ${diff}). Menunggu posting Manager.`,
      tag: `opname-${auditId}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        opname: saved[0],
        message: `Draf opname ${itemId} tersimpan (Sistem saat hitung: ${systemStockAtCapture}, Fisik: ${actualStock}, Selisih: ${diff}). Menunggu posting Manager.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat draf Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await ensureOpInfra();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const auditId = String(body.audit_id || '').trim();
    const batchId = body.batch_id ? String(body.batch_id).trim() : null;
    const action = String(body.action || '').trim().toUpperCase();
    const rawAuditIds = Array.isArray(body.audit_ids) ? body.audit_ids : null;
    const auditIds = rawAuditIds
      ? Array.from(new Set(rawAuditIds.map((v: unknown) => String(v || "").trim()).filter(Boolean)))
      : [];

    // 1. Aksi Massal: POST_SELECTED (wajib daftar audit_ids eksplisit) atau POST_BATCH
    if (action === 'POST_SELECTED' || action === 'POST_ALL_DRAFT' || action === 'POST_BATCH') {
      if (!canPostOpname(user.role_akses)) {
        return NextResponse.json(
          { error: 'Posting Stock Opname khusus Manager Maintenance atau Plant Manager.' },
          { status: 403 }
        );
      }
      if (action === 'POST_BATCH' && !batchId) {
        return NextResponse.json({ error: 'batch_id wajib diisi untuk POST_BATCH.' }, { status: 400 });
      }
      if (action !== 'POST_BATCH' && auditIds.length === 0) {
        return NextResponse.json(
          { error: 'Daftar audit_ids yang dipilih wajib dikirim secara eksplisit agar draf tersembunyi tidak ikut terposting.' },
          { status: 400 }
        );
      }

      const targetBatch = action === 'POST_BATCH' ? batchId : null;
      const auditIdsParam = auditIds.length > 0 ? auditIds : null;
      const bulkPosted = await sql`
        WITH locked_logs AS (
          SELECT
            l.audit_id, l.item_id, l.actual_stock, l.remark, l.created_at,
            COALESCE(l.captured_at, l.created_at) AS captured_ts
          FROM stock_opname_logs l
          WHERE l.process_status = 'DRAFT'
            AND (${auditIdsParam}::text[] IS NULL OR l.audit_id = ANY(${auditIdsParam}::text[]))
            AND (${targetBatch}::text IS NULL OR l.batch_id = ${targetBatch})
          ORDER BY l.item_id, l.created_at DESC
          FOR UPDATE OF l
        ),
        target_drafts AS (
          SELECT DISTINCT ON (l.item_id)
            l.audit_id, l.item_id, l.actual_stock, l.remark, l.captured_ts
          FROM locked_logs l
          ORDER BY l.item_id, l.created_at DESC
        ),
        locked_parts AS (
          SELECT
            mp.item_id, mp.current_stock, mp.unit, mp.kode_equipment, mp.equipment, mp.location,
            td.audit_id, td.actual_stock, td.remark, td.captured_ts,
            COALESCE((
              SELECT SUM(
                CASE
                  WHEN t.tx_type = 'IN' THEN t.qty
                  WHEN t.tx_type = 'OUT' THEN -t.qty
                  WHEN t.tx_type = 'OPNAME_ADJ' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                  WHEN t.tx_type = 'REVERSAL' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                  ELSE 0
                END
              )
              FROM part_transactions t
              WHERE t.item_id = mp.item_id
                AND t.created_at > td.captured_ts
            ), 0) AS net_after
          FROM master_parts mp
          JOIN target_drafts td ON td.item_id = mp.item_id
          FOR UPDATE OF mp
        ),
        reconciled AS (
          SELECT
            *,
            (actual_stock + net_after) AS target_stock
          FROM locked_parts
        ),
        valid_reconciled AS (
          SELECT * FROM reconciled WHERE target_stock >= 0
        ),
        upd_part AS (
          UPDATE master_parts mp
          SET current_stock = r.target_stock, updated_at = NOW()
          FROM valid_reconciled r
          WHERE mp.item_id = r.item_id
          RETURNING
            mp.item_id, r.audit_id, r.remark, r.actual_stock, r.net_after,
            r.current_stock AS stock_before,
            mp.current_stock AS stock_after,
            r.unit, r.kode_equipment, r.equipment, r.location
        ),
        ins_tx AS (
          INSERT INTO part_transactions (
            tx_code, tx_type, tx_date, item_id, qty, stock_before, stock_after, unit,
            kode_equipment, equipment, purpose, condition_status, checked_by, location, remark, created_by
          )
          SELECT
            'ADJ-' || u.audit_id,
            'OPNAME_ADJ',
            ${getWibDateString()}::date,
            u.item_id,
            ABS(u.stock_after - u.stock_before),
            u.stock_before,
            u.stock_after,
            u.unit,
            u.kode_equipment,
            u.equipment,
            'Stock adjustment [Stock opname]',
            'Completed',
            ${user.nama_karyawan},
            u.location,
            TRIM(
              COALESCE(u.remark, 'Posting Stock Opname ' || u.audit_id) ||
              CASE
                WHEN u.net_after <> 0 THEN ' [Mutasi pasca-hitung: ' || CASE WHEN u.net_after > 0 THEN '+' ELSE '' END || u.net_after::text || ']'
                ELSE ''
              END
            ),
            ${user.nama_karyawan}
          FROM upd_part u
          WHERE u.stock_after <> u.stock_before
          ON CONFLICT (tx_code) DO NOTHING
          RETURNING tx_code
        ),
        upd_log AS (
          UPDATE stock_opname_logs l
          SET
            stock_before_posting = u.stock_before,
            stock_after_posting  = u.stock_after,
            difference           = u.stock_after - u.stock_before,
            status_selisih       = CASE
              WHEN u.stock_after = u.stock_before THEN 'Sesuai'
              WHEN u.stock_after > u.stock_before THEN 'Lebih'
              ELSE 'Kurang'
            END,
            remark = CASE
              WHEN u.net_after <> 0 THEN TRIM(COALESCE(l.remark, '') || ' [Rekonsiliasi mutasi pasca-hitung: ' || CASE WHEN u.net_after > 0 THEN '+' ELSE '' END || u.net_after::text || ' -> saldo ' || u.stock_after::text || ']')
              ELSE l.remark
            END,
            process_status = 'POSTED',
            posted_by      = ${user.nama_karyawan},
            posted_at      = NOW()
          FROM upd_part u
          WHERE l.audit_id = u.audit_id
            AND l.process_status = 'DRAFT'
          RETURNING l.audit_id, l.difference::float8 AS difference, u.net_after::float8 AS net_after
        )
        SELECT
          (SELECT COUNT(*)::int FROM upd_log) AS posted_count,
          (SELECT COUNT(*) FILTER (WHERE difference <> 0)::int FROM upd_log) AS adjusted_count,
          (SELECT COUNT(*) FILTER (WHERE net_after <> 0)::int FROM upd_log) AS reconciled_count,
          (SELECT COUNT(*)::int FROM reconciled WHERE target_stock < 0) AS skipped_negative_count
      `;

      const postedCount = Number(bulkPosted[0]?.posted_count ?? 0);
      const adjustedCount = Number(bulkPosted[0]?.adjusted_count ?? 0);
      const reconciledCount = Number(bulkPosted[0]?.reconciled_count ?? 0);
      const skippedNegative = Number(bulkPosted[0]?.skipped_negative_count ?? 0);

      if (postedCount === 0 && skippedNegative > 0) {
        return NextResponse.json(
          {
            error: `${skippedNegative} draf ditahan karena mutasi susulan pasca-hitung menghasilkan saldo negatif. Mohon cek fisik & rekonsiliasi manual.`,
          },
          { status: 409 }
        );
      }
      if (postedCount === 0) {
        return NextResponse.json(
          { error: 'Tidak ada draf Stock Opname (DRAFT) yang bisa diposting.' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        postedCount,
        adjustedCount,
        reconciledCount,
        skippedNegativeCount: skippedNegative,
        message: `${postedCount} draf Stock Opname diposting (${adjustedCount} item disesuaikan${reconciledCount > 0 ? `, ${reconciledCount} item direkonsiliasi dengan mutasi susulan` : ''}${skippedNegative > 0 ? `, ${skippedNegative} item ditahan karena saldo terhitung negatif` : ''}).`,
      });
    }

    // 2. Aksi Massal: CANCEL_SELECTED (wajib daftar audit_ids eksplisit) atau CANCEL_BATCH
    if (action === 'CANCEL_SELECTED' || action === 'CANCEL_ALL_DRAFT' || action === 'CANCEL_BATCH') {
      if (!canManageInventory(user.role_akses)) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
      if (action === 'CANCEL_BATCH' && !batchId) {
        return NextResponse.json({ error: 'batch_id wajib diisi untuk CANCEL_BATCH.' }, { status: 400 });
      }
      if (action !== 'CANCEL_BATCH' && auditIds.length === 0) {
        return NextResponse.json(
          { error: 'Daftar audit_ids yang dipilih wajib dikirim secara eksplisit sebelum pembatalan massal.' },
          { status: 400 }
        );
      }

      const targetBatch = action === 'CANCEL_BATCH' ? batchId : null;
      const auditIdsParam = auditIds.length > 0 ? auditIds : null;
      const cancelled = await sql`
        UPDATE stock_opname_logs
        SET
          process_status = 'CANCELLED',
          remark = COALESCE(remark, '') || ' [Dibatalkan massal oleh ' || ${user.nama_karyawan} || ']'
        WHERE process_status = 'DRAFT'
          AND (${auditIdsParam}::text[] IS NULL OR audit_id = ANY(${auditIdsParam}::text[]))
          AND (${targetBatch}::text IS NULL OR batch_id = ${targetBatch})
        RETURNING audit_id
      `;
      if (cancelled.length === 0) {
        return NextResponse.json({ error: 'Tidak ada draf opname (DRAFT) untuk dibatalkan.' }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        cancelledCount: cancelled.length,
        message: `${cancelled.length} draf Stock Opname berhasil dibatalkan.`,
      });
    }

    // 3. Aksi Per Item (Single audit_id)
    if (!auditId) {
      return NextResponse.json({ error: 'audit_id wajib diisi.' }, { status: 400 });
    }

    if (action === 'CANCEL') {
      if (!canManageInventory(user.role_akses)) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
      const cancelled = await sql`
        UPDATE stock_opname_logs
        SET process_status = 'CANCELLED', remark = COALESCE(remark, '') || ' [Dibatalkan oleh ' || ${user.nama_karyawan} || ']'
        WHERE audit_id = ${auditId} AND process_status = 'DRAFT'
        RETURNING audit_id
      `;
      if (!cancelled[0]) {
        return NextResponse.json({ error: 'Hanya draf opname (DRAFT) yang bisa dibatalkan.' }, { status: 400 });
      }
      return NextResponse.json({ success: true, message: 'Draf Stock Opname dibatalkan.' });
    }

    if (action === 'POST') {
      if (!canPostOpname(user.role_akses)) {
        return NextResponse.json(
          { error: 'Posting Stock Opname khusus Manager Maintenance atau Plant Manager.' },
          { status: 403 }
        );
      }

      const opRows = await sql`
        SELECT
          audit_id, opname_date, item_id,
          actual_stock::float8 AS actual_stock,
          process_status, remark,
          COALESCE(captured_at, created_at) AS captured_ts
        FROM stock_opname_logs
        WHERE audit_id = ${auditId}
        LIMIT 1
      `;
      const op = opRows[0];
      if (!op || op.process_status !== 'DRAFT') {
        return NextResponse.json({ error: 'Draf opname tidak ditemukan atau sudah diposting.' }, { status: 400 });
      }

      const actualStock = Number(op.actual_stock);
      const txCode = `ADJ-${auditId}`;

      const posted = await sql`
        WITH locked_log AS (
          SELECT
            l.audit_id,
            l.item_id,
            l.actual_stock,
            l.remark AS log_remark,
            COALESCE(l.captured_at, l.created_at) AS captured_ts
          FROM stock_opname_logs l
          WHERE l.audit_id = ${auditId}
            AND l.process_status = 'DRAFT'
          FOR UPDATE
        ),
        prev AS (
          SELECT
            ll.audit_id,
            ll.actual_stock,
            ll.log_remark,
            ll.captured_ts,
            mp.item_id, mp.current_stock, mp.unit, mp.kode_equipment, mp.equipment, mp.location,
            COALESCE((
              SELECT SUM(
                CASE
                  WHEN t.tx_type = 'IN' THEN t.qty
                  WHEN t.tx_type = 'OUT' THEN -t.qty
                  WHEN t.tx_type = 'OPNAME_ADJ' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                  WHEN t.tx_type = 'REVERSAL' THEN (COALESCE(t.stock_after, 0) - COALESCE(t.stock_before, 0))
                  ELSE 0
                END
              )
              FROM part_transactions t
              WHERE t.item_id = mp.item_id
                AND t.created_at > ll.captured_ts
            ), 0) AS net_after
          FROM master_parts mp
          JOIN locked_log ll ON ll.item_id = mp.item_id
          FOR UPDATE OF mp
        ),
        calc AS (
          SELECT
            *,
            (actual_stock + net_after) AS target_stock
          FROM prev
        ),
        upd_part AS (
          UPDATE master_parts mp
          SET current_stock = c.target_stock, updated_at = NOW()
          FROM calc c
          WHERE mp.item_id = c.item_id
            AND c.target_stock >= 0
          RETURNING
            mp.item_id,
            c.audit_id,
            c.log_remark,
            c.current_stock AS stock_before,
            mp.current_stock AS stock_after,
            c.net_after,
            c.unit, c.kode_equipment, c.equipment, c.location
        ),
        ins_tx AS (
          INSERT INTO part_transactions (
            tx_code, tx_type, tx_date, item_id, qty, stock_before, stock_after, unit,
            kode_equipment, equipment, purpose, condition_status, checked_by, location, remark, created_by
          )
          SELECT
            ${txCode},
            'OPNAME_ADJ',
            ${getWibDateString()}::date,
            u.item_id,
            ABS(u.stock_after - u.stock_before),
            u.stock_before,
            u.stock_after,
            u.unit,
            u.kode_equipment,
            u.equipment,
            'Stock adjustment [Stock opname]',
            'Completed',
            ${user.nama_karyawan},
            u.location,
            TRIM(
              COALESCE(u.log_remark, 'Posting Stock Opname ' || u.audit_id) ||
              CASE
                WHEN u.net_after <> 0 THEN ' [Mutasi pasca-hitung: ' || CASE WHEN u.net_after > 0 THEN '+' ELSE '' END || u.net_after::text || ']'
                ELSE ''
              END
            ),
            ${user.nama_karyawan}
          FROM upd_part u
          WHERE u.stock_after <> u.stock_before
          ON CONFLICT (tx_code) DO NOTHING
          RETURNING tx_code
        ),
        upd_log AS (
          UPDATE stock_opname_logs l
          SET
            stock_before_posting = u.stock_before,
            stock_after_posting  = u.stock_after,
            difference           = u.stock_after - u.stock_before,
            status_selisih       = CASE
              WHEN u.stock_after = u.stock_before THEN 'Sesuai'
              WHEN u.stock_after > u.stock_before THEN 'Lebih'
              ELSE 'Kurang'
            END,
            remark = CASE
              WHEN u.net_after <> 0 THEN TRIM(COALESCE(l.remark, '') || ' [Rekonsiliasi mutasi pasca-hitung: ' || CASE WHEN u.net_after > 0 THEN '+' ELSE '' END || u.net_after::text || ' -> saldo ' || u.stock_after::text || ']')
              ELSE l.remark
            END,
            process_status = 'POSTED',
            posted_by      = ${user.nama_karyawan},
            posted_at      = NOW()
          FROM upd_part u
          WHERE l.audit_id = u.audit_id
            AND l.process_status = 'DRAFT'
          RETURNING
            l.audit_id, l.item_id,
            l.system_stock::float8 AS system_stock,
            l.actual_stock::float8 AS actual_stock,
            l.stock_before_posting::float8 AS stock_before_posting,
            l.stock_after_posting::float8 AS stock_after_posting,
            l.difference::float8 AS difference,
            u.net_after::float8 AS net_after
        )
        SELECT * FROM upd_log
      `;

      if (!posted[0]) {
        const recheckLog = await sql`
          SELECT process_status FROM stock_opname_logs WHERE audit_id = ${auditId} LIMIT 1
        `;
        if (!recheckLog[0] || recheckLog[0].process_status !== 'DRAFT') {
          return NextResponse.json(
            { error: 'Draf opname sudah diposting atau dibatalkan oleh pengguna lain.' },
            { status: 409 }
          );
        }
        const negCheck = await sql`
          SELECT COALESCE(SUM(
            CASE
              WHEN tx_type = 'IN' THEN qty
              WHEN tx_type = 'OUT' THEN -qty
              WHEN tx_type = 'OPNAME_ADJ' THEN (COALESCE(stock_after, 0) - COALESCE(stock_before, 0))
              WHEN tx_type = 'REVERSAL' THEN (COALESCE(stock_after, 0) - COALESCE(stock_before, 0))
              ELSE 0
            END
          ), 0)::float8 AS net_after
          FROM part_transactions
          WHERE item_id = ${op.item_id}
            AND created_at > ${op.captured_ts}::timestamptz
        `;
        const netAfter = Number(negCheck[0]?.net_after ?? 0);
        if (actualStock + netAfter < 0) {
          return NextResponse.json(
            {
              error: `Posting ditolak untuk rekonsiliasi: fisik saat hitung (${actualStock}) + mutasi pasca-hitung (${netAfter}) = ${actualStock + netAfter} (negatif). Mohon cek fisik ulang.`,
            },
            { status: 409 }
          );
        }
        return NextResponse.json({ error: 'Gagal memposting Stock Opname.' }, { status: 500 });
      }

      const p = posted[0];
      const net = Number(p.net_after ?? 0);
      const reconNote =
        net !== 0
          ? ` (memperhitungkan mutasi pasca-hitung ${net > 0 ? `+${net}` : net})`
          : '';

      return NextResponse.json({
        success: true,
        opname: p,
        message: `Stock Opname ${p.item_id} berhasil diposting${reconNote}. Saldo akhir disesuaikan dari ${p.stock_before_posting} menjadi ${p.stock_after_posting}.`,
      });
    }

    return NextResponse.json({ error: `Aksi "${action}" tidak dikenal.` }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
