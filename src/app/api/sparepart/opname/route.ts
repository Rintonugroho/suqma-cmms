import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageInventory, canPostOpname } from '@/lib/roles';
import { getWibDateString, toNonNegativeNumber } from '@/lib/sparepart';

let opBatchColPromise: Promise<void> | null = null;
async function ensureOpBatchCol(): Promise<void> {
  if (!opBatchColPromise) {
    opBatchColPromise = (async () => {
      await sql`ALTER TABLE stock_opname_logs ADD COLUMN IF NOT EXISTS batch_id VARCHAR(60)`;
    })().catch((err) => {
      opBatchColPromise = null;
      throw err;
    });
  }
  return opBatchColPromise;
}

export async function GET(req: NextRequest) {
  try {
    await ensureOpBatchCol();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const processStatus = (searchParams.get('status') || 'ALL').trim().toUpperCase();
    const q = (searchParams.get('q') || '').trim();
    const limit = Math.min(500, Math.max(10, Number(searchParams.get('limit') || 200)));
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
        o.checked_by, o.posted_by, o.posted_at, o.remark, o.created_at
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
    `;

    return NextResponse.json({ data: rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureOpBatchCol();
    const user = await getSessionUser();
    if (!user || !canManageInventory(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat membuat draf Stock Opname.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const itemId = String(body.item_id || '').trim();
    if (!itemId || body.actual_stock === undefined || body.actual_stock === '') {
      return NextResponse.json({ error: 'item_id dan actual_stock wajib diisi.' }, { status: 400 });
    }

    const partRows = await sql`
      SELECT item_id, descriptions, location, current_stock::float8 AS current_stock
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    const part = partRows[0];
    if (!part) {
      return NextResponse.json({ error: `Item ${itemId} tidak ditemukan.` }, { status: 404 });
    }

    const systemStock = Number(part.current_stock ?? 0);
    const actualStock = toNonNegativeNumber(body.actual_stock, 0);
    const diff = Math.round((actualStock - systemStock) * 10000) / 10000;
    const statusSelisih = diff === 0 ? 'Sesuai' : diff > 0 ? 'Lebih' : 'Kurang';
    const auditId = `SO-${crypto.randomUUID()}`;
    const opnameDate =
      body.opname_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.opname_date))
        ? String(body.opname_date)
        : getWibDateString();

    const saved = await sql`
      INSERT INTO stock_opname_logs (
        audit_id, opname_date, item_id, description, location,
        system_stock, actual_stock, difference, status_selisih,
        physical_condition, process_status, checked_by, remark
      ) VALUES (
        ${auditId},
        ${opnameDate}::date,
        ${part.item_id},
        ${part.descriptions},
        ${body.location ? String(body.location).trim() : (part.location || null)},
        ${systemStock}::numeric,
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

    return NextResponse.json(
      {
        success: true,
        opname: saved[0],
        message: `Draf opname ${itemId} tersimpan (Sistem: ${systemStock}, Fisik: ${actualStock}, Selisih: ${diff}). Menunggu posting Manager.`,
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
    await ensureOpBatchCol();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const auditId = String(body.audit_id || '').trim();
    const batchId = body.batch_id ? String(body.batch_id).trim() : null;
    const action = String(body.action || '').trim().toUpperCase();

    // 1. Aksi Massal: POST_ALL_DRAFT atau POST_BATCH
    if (action === 'POST_ALL_DRAFT' || action === 'POST_BATCH') {
      if (!canPostOpname(user.role_akses)) {
        return NextResponse.json(
          { error: 'Posting Stock Opname khusus Manager Maintenance atau Plant Manager.' },
          { status: 403 }
        );
      }
      if (action === 'POST_BATCH' && !batchId) {
        return NextResponse.json({ error: 'batch_id wajib diisi untuk POST_BATCH.' }, { status: 400 });
      }

      const targetBatch = action === 'POST_BATCH' ? batchId : null;
      const bulkPosted = await sql`
        WITH target_drafts AS (
          SELECT DISTINCT ON (l.item_id)
            l.audit_id, l.item_id, l.actual_stock, l.remark
          FROM stock_opname_logs l
          WHERE l.process_status = 'DRAFT'
            AND (${targetBatch}::text IS NULL OR l.batch_id = ${targetBatch})
          ORDER BY l.item_id, l.created_at DESC
        ),
        prev AS (
          SELECT
            mp.item_id, mp.current_stock, mp.unit, mp.kode_equipment, mp.equipment, mp.location,
            td.audit_id, td.actual_stock, td.remark
          FROM master_parts mp
          JOIN target_drafts td ON td.item_id = mp.item_id
          FOR UPDATE OF mp
        ),
        upd_part AS (
          UPDATE master_parts mp
          SET current_stock = p.actual_stock, updated_at = NOW()
          FROM prev p
          WHERE mp.item_id = p.item_id
          RETURNING
            mp.item_id, p.audit_id, p.remark,
            p.current_stock AS stock_before,
            mp.current_stock AS stock_after,
            p.unit, p.kode_equipment, p.equipment, p.location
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
            COALESCE(u.remark, 'Posting Stock Opname ' || u.audit_id),
            ${user.nama_karyawan}
          FROM upd_part u
          WHERE u.stock_after <> u.stock_before
          ON CONFLICT (tx_code) DO NOTHING
          RETURNING tx_code
        ),
        upd_log AS (
          UPDATE stock_opname_logs l
          SET
            system_stock   = u.stock_before,
            difference     = u.stock_after - u.stock_before,
            status_selisih = CASE
              WHEN u.stock_after = u.stock_before THEN 'Sesuai'
              WHEN u.stock_after > u.stock_before THEN 'Lebih'
              ELSE 'Kurang'
            END,
            process_status = 'POSTED',
            posted_by      = ${user.nama_karyawan},
            posted_at      = NOW()
          FROM upd_part u
          WHERE l.audit_id = u.audit_id
            AND l.process_status = 'DRAFT'
          RETURNING l.audit_id, l.difference::float8 AS difference
        )
        SELECT
          COUNT(*)::int AS posted_count,
          COUNT(*) FILTER (WHERE difference <> 0)::int AS adjusted_count
        FROM upd_log
      `;

      const postedCount = Number(bulkPosted[0]?.posted_count ?? 0);
      const adjustedCount = Number(bulkPosted[0]?.adjusted_count ?? 0);
      if (postedCount === 0) {
        return NextResponse.json({ error: 'Tidak ada draf Stock Opname (DRAFT) yang bisa diposting.' }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        postedCount,
        adjustedCount,
        message: `${postedCount} draf Stock Opname berhasil diposting sekaligus (${adjustedCount} item disesuaikan saldonya & dicatat jurnal OPNAME_ADJ).`,
      });
    }

    // 2. Aksi Massal: CANCEL_ALL_DRAFT atau CANCEL_BATCH
    if (action === 'CANCEL_ALL_DRAFT' || action === 'CANCEL_BATCH') {
      if (!canManageInventory(user.role_akses)) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
      if (action === 'CANCEL_BATCH' && !batchId) {
        return NextResponse.json({ error: 'batch_id wajib diisi untuk CANCEL_BATCH.' }, { status: 400 });
      }

      const targetBatch = action === 'CANCEL_BATCH' ? batchId : null;
      const cancelled = await sql`
        UPDATE stock_opname_logs
        SET
          process_status = 'CANCELLED',
          remark = COALESCE(remark, '') || ' [Dibatalkan massal oleh ' || ${user.nama_karyawan} || ']'
        WHERE process_status = 'DRAFT'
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
        SELECT audit_id, opname_date, item_id, actual_stock::float8 AS actual_stock, process_status, remark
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
        WITH prev AS (
          SELECT item_id, current_stock, unit, kode_equipment, equipment, location
          FROM master_parts
          WHERE item_id = ${op.item_id}
          FOR UPDATE
        ),
        upd_part AS (
          UPDATE master_parts mp
          SET current_stock = ${actualStock}::numeric, updated_at = NOW()
          FROM prev p
          WHERE mp.item_id = p.item_id
          RETURNING mp.item_id, p.current_stock AS stock_before, mp.current_stock AS stock_after, p.unit, p.kode_equipment, p.equipment, p.location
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
            COALESCE(${op.remark || null}::text, 'Posting Stock Opname ' || ${auditId}),
            ${user.nama_karyawan}
          FROM upd_part u
          WHERE u.stock_after <> u.stock_before
          ON CONFLICT (tx_code) DO NOTHING
          RETURNING tx_code
        ),
        upd_log AS (
          UPDATE stock_opname_logs l
          SET
            system_stock   = u.stock_before,
            difference     = u.stock_after - u.stock_before,
            status_selisih = CASE
              WHEN u.stock_after = u.stock_before THEN 'Sesuai'
              WHEN u.stock_after > u.stock_before THEN 'Lebih'
              ELSE 'Kurang'
            END,
            process_status = 'POSTED',
            posted_by      = ${user.nama_karyawan},
            posted_at      = NOW()
          FROM upd_part u
          WHERE l.audit_id = ${auditId}
            AND l.process_status = 'DRAFT'
          RETURNING l.audit_id, l.item_id, l.system_stock::float8 AS system_stock, l.actual_stock::float8 AS actual_stock, l.difference::float8 AS difference
        )
        SELECT * FROM upd_log
      `;

      if (!posted[0]) {
        return NextResponse.json({ error: 'Gagal memposting Stock Opname.' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        opname: posted[0],
        message: `Stock Opname ${posted[0].item_id} berhasil diposting. Saldo disesuaikan dari ${posted[0].system_stock} menjadi ${posted[0].actual_stock}.`,
      });
    }

    return NextResponse.json({ error: `Aksi "${action}" tidak dikenal.` }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
