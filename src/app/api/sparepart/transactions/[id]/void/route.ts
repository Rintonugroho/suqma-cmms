import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isPgPermissionError } from '@/lib/ddlSafe';
import { getWibDateString } from '@/lib/sparepart';

let voidColsReadyPromise: Promise<void> | null = null;

async function ensureVoidCols(): Promise<void> {
  if (!voidColsReadyPromise) {
    voidColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE part_transactions
          ADD COLUMN IF NOT EXISTS is_voided BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS voided_by VARCHAR(150),
          ADD COLUMN IF NOT EXISTS void_reason TEXT,
          ADD COLUMN IF NOT EXISTS reversal_tx_id BIGINT,
          ADD COLUMN IF NOT EXISTS reversed_from_id BIGINT
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      voidColsReadyPromise = null;
      throw err;
    });
  }
  return voidColsReadyPromise;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await ensureVoidCols();

    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const isSysAdmin =
      typeof user.is_system_admin === 'boolean'
        ? user.is_system_admin
        : String(user.role_akses || '').trim().toUpperCase() === 'ADMIN';

    if (!isSysAdmin) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat membatalkan transaksi stok.' },
        { status: 403 }
      );
    }

    const idTx = Number((await params).id);
    if (!Number.isSafeInteger(idTx) || idTx <= 0) {
      return NextResponse.json({ error: 'ID transaksi tidak valid.' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const reason = String(body?.reason || '').trim();
    if (reason.length < 3) {
      return NextResponse.json(
        { error: 'Alasan pembatalan wajib diisi (minimal 3 karakter).' },
        { status: 400 }
      );
    }

    const [orig] = await sql`
      SELECT
        id_tx, tx_code, tx_type, item_id, qty::float8 AS qty, unit,
        no_spk, po_no, pp_no,
        COALESCE(is_voided, FALSE) AS is_voided,
        reversed_from_id
      FROM part_transactions
      WHERE id_tx = ${idTx}
      LIMIT 1
    `;

    if (!orig) {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }
    if (orig.is_voided) {
      return NextResponse.json({ error: 'Transaksi ini sudah dibatalkan sebelumnya.' }, { status: 409 });
    }
    if (orig.tx_type === 'REVERSAL' || orig.reversed_from_id != null) {
      return NextResponse.json(
        { error: 'Transaksi pembalikan (Reversal) tidak dapat dibatalkan ulang.' },
        { status: 400 }
      );
    }
    if (orig.tx_type !== 'IN' && orig.tx_type !== 'OUT') {
      return NextResponse.json(
        { error: 'Transaksi Stock Opname hanya dapat dibatalkan melalui tab Stock Opname.' },
        { status: 400 }
      );
    }

    const revTxCode = `REV-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const txDate = getWibDateString();
    const revPurpose = orig.tx_type === 'OUT' ? 'Reversal (Void OUT)' : 'Reversal (Void IN)';
    const revRemark = `Pembatalan ${orig.tx_code} (${orig.tx_type}): ${reason}`;

    // =========================================================================
    // ATOMIK: kunci transaksi + kunci part + balik stok + catat REVERSAL + tandai VOID
    // =========================================================================
    const resRows =
      orig.tx_type === 'OUT'
        ? await sql`
            WITH locked_orig AS (
              SELECT *
              FROM part_transactions
              WHERE id_tx = ${idTx}
                AND tx_type = 'OUT'
                AND COALESCE(is_voided, FALSE) = FALSE
                AND reversed_from_id IS NULL
              FOR UPDATE
            ),
            locked_part AS (
              SELECT p.item_id, p.current_stock, p.unit, p.descriptions
              FROM master_parts p
              JOIN locked_orig o ON o.item_id = p.item_id
              FOR UPDATE
            ),
            upd_part AS (
              UPDATE master_parts p
              SET current_stock = p.current_stock + o.qty,
                  updated_at = NOW()
              FROM locked_orig o, locked_part lp
              WHERE p.item_id = lp.item_id
              RETURNING
                p.item_id,
                lp.current_stock AS stock_before,
                p.current_stock AS stock_after,
                COALESCE(o.unit, p.unit, 'pcs') AS unit,
                p.descriptions
            ),
            ins_rev AS (
              INSERT INTO part_transactions (
                tx_code, tx_type, tx_date, item_id, qty,
                stock_before, stock_after, unit, no_spk, id_jadwal_pm,
                kode_equipment, equipment, kode_sub_equipment, sub_equipment,
                technician_name, purpose, po_no, pp_no, supplier,
                condition_status, checked_by, location, remark, created_by,
                is_voided, reversed_from_id
              )
              SELECT
                ${revTxCode},
                'REVERSAL',
                ${txDate}::date,
                o.item_id,
                o.qty,
                u.stock_before,
                u.stock_after,
                u.unit,
                o.no_spk,
                o.id_jadwal_pm,
                o.kode_equipment,
                o.equipment,
                o.kode_sub_equipment,
                o.sub_equipment,
                o.technician_name,
                ${revPurpose},
                o.po_no,
                o.pp_no,
                o.supplier,
                o.condition_status,
                ${user.nama_karyawan},
                o.location,
                ${revRemark},
                ${user.nama_karyawan},
                FALSE,
                o.id_tx
              FROM locked_orig o
              JOIN upd_part u ON u.item_id = o.item_id
              RETURNING *
            ),
            mark_orig AS (
              UPDATE part_transactions t
              SET is_voided = TRUE,
                  voided_at = NOW(),
                  voided_by = ${user.nama_karyawan},
                  void_reason = ${reason},
                  reversal_tx_id = r.id_tx
              FROM ins_rev r
              WHERE t.id_tx = ${idTx}
              RETURNING t.id_tx
            )
            SELECT
              r.id_tx AS reversal_id_tx,
              r.tx_code AS reversal_tx_code,
              r.stock_before::float8 AS stock_before,
              r.stock_after::float8 AS stock_after,
              r.qty::float8 AS qty,
              r.unit,
              u.descriptions
            FROM ins_rev r
            JOIN upd_part u ON u.item_id = r.item_id
            JOIN mark_orig m ON m.id_tx = ${idTx}
          `
        : await sql`
            WITH locked_orig AS (
              SELECT *
              FROM part_transactions
              WHERE id_tx = ${idTx}
                AND tx_type = 'IN'
                AND COALESCE(is_voided, FALSE) = FALSE
                AND reversed_from_id IS NULL
              FOR UPDATE
            ),
            locked_part AS (
              SELECT p.item_id, p.current_stock, p.unit, p.descriptions
              FROM master_parts p
              JOIN locked_orig o ON o.item_id = p.item_id
              FOR UPDATE
            ),
            upd_part AS (
              UPDATE master_parts p
              SET current_stock = p.current_stock - o.qty,
                  updated_at = NOW()
              FROM locked_orig o, locked_part lp
              WHERE p.item_id = lp.item_id
                AND lp.current_stock >= o.qty
              RETURNING
                p.item_id,
                lp.current_stock AS stock_before,
                p.current_stock AS stock_after,
                COALESCE(o.unit, p.unit, 'pcs') AS unit,
                p.descriptions
            ),
            ins_rev AS (
              INSERT INTO part_transactions (
                tx_code, tx_type, tx_date, item_id, qty,
                stock_before, stock_after, unit, no_spk, id_jadwal_pm,
                kode_equipment, equipment, kode_sub_equipment, sub_equipment,
                technician_name, purpose, po_no, pp_no, supplier,
                condition_status, checked_by, location, remark, created_by,
                is_voided, reversed_from_id
              )
              SELECT
                ${revTxCode},
                'REVERSAL',
                ${txDate}::date,
                o.item_id,
                o.qty,
                u.stock_before,
                u.stock_after,
                u.unit,
                o.no_spk,
                o.id_jadwal_pm,
                o.kode_equipment,
                o.equipment,
                o.kode_sub_equipment,
                o.sub_equipment,
                o.technician_name,
                ${revPurpose},
                o.po_no,
                o.pp_no,
                o.supplier,
                o.condition_status,
                ${user.nama_karyawan},
                o.location,
                ${revRemark},
                ${user.nama_karyawan},
                FALSE,
                o.id_tx
              FROM locked_orig o
              JOIN upd_part u ON u.item_id = o.item_id
              RETURNING *
            ),
            mark_orig AS (
              UPDATE part_transactions t
              SET is_voided = TRUE,
                  voided_at = NOW(),
                  voided_by = ${user.nama_karyawan},
                  void_reason = ${reason},
                  reversal_tx_id = r.id_tx
              FROM ins_rev r
              WHERE t.id_tx = ${idTx}
              RETURNING t.id_tx
            )
            SELECT
              r.id_tx AS reversal_id_tx,
              r.tx_code AS reversal_tx_code,
              r.stock_before::float8 AS stock_before,
              r.stock_after::float8 AS stock_after,
              r.qty::float8 AS qty,
              r.unit,
              u.descriptions
            FROM ins_rev r
            JOIN upd_part u ON u.item_id = r.item_id
            JOIN mark_orig m ON m.id_tx = ${idTx}
          `;

    if (!resRows[0]) {
      const [recheck] = await sql`
        SELECT COALESCE(is_voided, FALSE) AS is_voided FROM part_transactions WHERE id_tx = ${idTx} LIMIT 1
      `;
      if (recheck?.is_voided) {
        return NextResponse.json({ error: 'Transaksi ini sudah dibatalkan oleh pengguna lain.' }, { status: 409 });
      }
      if (orig.tx_type === 'IN') {
        const [pCheck] = await sql`
          SELECT current_stock::float8 AS current_stock, unit FROM master_parts WHERE item_id = ${orig.item_id} LIMIT 1
        `;
        return NextResponse.json(
          {
            error: `Tidak dapat membatalkan Barang Masuk ${orig.item_id} (${orig.qty} ${orig.unit || ''}) karena stok katalog saat ini hanya ${pCheck?.current_stock ?? 0} ${pCheck?.unit || ''}. Sebagian barang kemungkinan sudah terpakai.`,
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Gagal membatalkan transaksi stok.' }, { status: 500 });
    }

    const saved = resRows[0];
    let extraNote = '';

    // 1. Jika Void OUT terhubung SPK -> bersihkan 1 entri part tersebut di spk_corrective.sparepart_dipakai
    if (orig.tx_type === 'OUT' && orig.no_spk) {
      try {
        const spkRows = await sql`
          SELECT id_spk, sparepart_dipakai
          FROM spk_corrective
          WHERE no_spk = ${orig.no_spk}
          LIMIT 1
        `;

        if (spkRows[0]?.sparepart_dipakai) {
          const rawParts = String(spkRows[0].sparepart_dipakai)
            .split(';')
            .map((s) => s.trim())
            .filter(Boolean);
          const itemPrefix = `${String(orig.item_id).trim()} `;
          const qtyNum = Number(orig.qty);
          let removed = false;
          const kept = rawParts.filter((entry) => {
            if (!removed && entry.startsWith(itemPrefix)) {
              const mQty = /\((\d+(?:[.,]\d+)?)\s+[^)]+\)\s*$/.exec(entry);
              if (!mQty || Math.abs(Number(mQty[1].replace(',', '.')) - qtyNum) < 0.0001) {
                removed = true;
                return false;
              }
            }
            return true;
          });
          if (removed) {
            await sql`
              UPDATE spk_corrective
              SET sparepart_dipakai = ${kept.length ? kept.join('; ') : null}
              WHERE id_spk = ${spkRows[0].id_spk}
            `;
            extraNote += ` Catatan part pada SPK #${orig.no_spk} ikut diperbarui.`;
          }
        }
      } catch (spkErr) {
        console.error('Gagal menyinkronkan sparepart_dipakai SPK setelah Void OUT:', spkErr);
      }
    }

    // 2. Jika Void IN terhubung PO/PP -> kunci & kembalikan qty_received, qty_remaining & status PO secara atomik
    if (orig.tx_type === 'IN' && (orig.pp_no || orig.po_no)) {
      try {
        const poUpdatedRows = await sql`
          WITH matched AS (
            SELECT
              m.id_monitoring,
              m.po_no,
              m.pp_no,
              pr.no_spk,
              m.qty_ordered,
              COALESCE(m.qty_received, 0) AS qty_received
            FROM purchase_orders_monitoring m
            LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
            WHERE m.item_id = ${orig.item_id}
              AND COALESCE(m.current_status, '') <> 'Cancelled'
              AND COALESCE(m.qty_received, 0) >= ${orig.qty}::numeric
              AND (
                (${orig.pp_no || null}::text IS NOT NULL AND m.pp_no = ${orig.pp_no || null})
                OR (${orig.po_no || null}::text IS NOT NULL AND m.po_no = ${orig.po_no || null})
              )
            ORDER BY
              CASE
                WHEN ${orig.pp_no || null}::text IS NOT NULL AND m.pp_no = ${orig.pp_no || null}
                  AND ${orig.po_no || null}::text IS NOT NULL AND m.po_no = ${orig.po_no || null} THEN 0
                WHEN ${orig.pp_no || null}::text IS NOT NULL AND m.pp_no = ${orig.pp_no || null} THEN 1
                ELSE 2
              END,
              m.updated_at DESC,
              m.id_monitoring DESC
            LIMIT 1
            FOR UPDATE OF m
          ),
          calc AS (
            SELECT
              l.id_monitoring,
              l.po_no,
              l.pp_no,
              l.no_spk,
              l.qty_ordered,
              GREATEST(0, ROUND((l.qty_received - ${orig.qty}::numeric), 4)) AS next_received
            FROM matched l
          ),
          upd AS (
            UPDATE purchase_orders_monitoring m
            SET
              qty_received = c.next_received,
              qty_remaining = LEAST(
                c.qty_ordered,
                GREATEST(0, ROUND((c.qty_ordered - c.next_received), 4))
              ),
              current_status = CASE
                WHEN c.next_received <= 0 THEN
                  CASE WHEN NULLIF(TRIM(COALESCE(c.po_no, '')), '') IS NOT NULL THEN 'In Order' ELSE 'Siap Dibuat PO' END
                WHEN c.next_received < c.qty_ordered THEN 'Partial Received'
                ELSE 'Delivered'
              END,
              last_procurement_status = CASE
                WHEN c.next_received <= 0 THEN
                  CASE WHEN NULLIF(TRIM(COALESCE(c.po_no, '')), '') IS NOT NULL THEN 'In Order' ELSE 'Siap Dibuat PO' END
                WHEN c.next_received < c.qty_ordered THEN 'Partial Received'
                ELSE 'Delivered'
              END,
              version = COALESCE(m.version, 1) + 1,
              updated_at = NOW()
            FROM calc c
            WHERE m.id_monitoring = c.id_monitoring
              AND COALESCE(m.qty_received, 0) >= ${orig.qty}::numeric
            RETURNING
              m.id_monitoring,
              m.po_no,
              m.pp_no,
              c.no_spk,
              m.qty_remaining::float8 AS qty_remaining,
              m.current_status
          )
          SELECT * FROM upd
        `;

        const po = poUpdatedRows[0];
        if (po) {
          extraNote += ` Status ${po.po_no || po.pp_no} dikembalikan ke ${po.current_status} (sisa ${po.qty_remaining}).`;

          if (po.no_spk) {
            try {
              await sql`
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
                  WHERE pr.no_spk = ${po.no_spk}
                )
                UPDATE spk_corrective s
                SET
                  waktu_part_pertama_datang = CASE
                    WHEN sp.received_lines = 0 THEN NULL
                    ELSE s.waktu_part_pertama_datang
                  END,
                  waktu_datang_part = CASE
                    WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_datang_part, NOW())
                    ELSE NULL
                  END,
                  waktu_part_lengkap = CASE
                    WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN COALESCE(s.waktu_part_lengkap, NOW())
                    ELSE NULL
                  END,
                  status_part_spk = CASE
                    WHEN sp.total_lines > 0 AND sp.remaining_lines = 0 THEN 'LENGKAP'
                    WHEN sp.received_lines > 0 THEN 'PARSIAL'
                    ELSE NULL
                  END
                FROM spk_parts sp
                WHERE s.no_spk = ${po.no_spk}
              `;
            } catch (spkSyncErr) {
              console.error('Gagal memperbarui status part SPK setelah Void IN:', spkSyncErr);
            }
          }
        }
      } catch (poErr) {
        console.error('Gagal mengembalikan status PO monitoring setelah Void IN:', poErr);
      }
    }

    return NextResponse.json({
      success: true,
      reversal_tx_code: saved.reversal_tx_code,
      stock_before: saved.stock_before,
      stock_after: saved.stock_after,
      message: `Transaksi ${orig.tx_code} (${orig.item_id}, ${orig.qty} ${saved.unit}) dibatalkan via ${saved.reversal_tx_code}. Stok kini: ${saved.stock_after} ${saved.unit}.${extraNote}`,
    });
  } catch (err) {
    console.error('Gagal void transaksi sparepart:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal membatalkan transaksi stok.' },
      { status: 500 }
    );
  }
}
