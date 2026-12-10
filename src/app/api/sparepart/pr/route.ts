import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canApprovePp, canCheckPp, canCreatePp, normalizeRole } from '@/lib/roles';
import { generateNextPpNo, getWibDateString, toPositiveNumber } from '@/lib/sparepart';

interface PrLineInput {
  item_id?: string;
  qty?: number | string;
  kode_equipment?: string | null;
  equipment?: string | null;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
  unit?: string | null;
  purpose?: string;
  urgency?: string;
  local_import?: string;
  required_date?: string | null;
  kategori_pembelian?: string;
  remark?: string | null;
}


let prExtraColsReadyPromise: Promise<void> | null = null;

async function ensurePrExtraCols(): Promise<void> {
  if (!prExtraColsReadyPromise) {
    prExtraColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE purchase_requests
          ADD COLUMN IF NOT EXISTS unit VARCHAR(30),
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200)
      `;
    })().catch((err) => {
      prExtraColsReadyPromise = null;
      throw err;
    });
  }
  return prExtraColsReadyPromise;
}

export async function GET(req: NextRequest) {
  try {
    await ensurePrExtraCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const role = normalizeRole(user.role_akses);
    // Purchasing hanya melihat PP yang sudah disetujui Plant Manager
    const requestedStatus = (searchParams.get('status') || (role === 'PURCHASING' ? 'APPROVED_PLANT_MGR' : 'ALL')).trim().toUpperCase();
    const effectiveStatus = role === 'PURCHASING' ? 'APPROVED_PLANT_MGR' : requestedStatus;
    const q = (searchParams.get('q') || '').trim();
    const noSpkParam = searchParams.get('no_spk');
    const noSpk = noSpkParam && /^\d+$/.test(noSpkParam) ? Number(noSpkParam) : null;
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 60)));
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;

    const [rows, countRows, statusCounts] = await Promise.all([
      sql`
        SELECT
          pr.id_pp, pr.pp_no, pr.line_no, pr.pp_date, pr.no_spk,
          pr.kode_equipment, pr.equipment, pr.kode_sub_equipment, pr.sub_equipment, pr.item_id, pr.description,
          pr.qty::float8 AS qty,
          pr.stock_at_request::float8 AS stock_at_request,
          COALESCE(p.current_stock, 0)::float8 AS current_stock_now,
          COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'pcs') AS unit,
          pr.purpose, pr.urgency, pr.local_import, pr.required_date,
          pr.kategori_pembelian, pr.remark, pr.approval_status,
          pr.created_by, pr.created_at,
          pr.checked_by, pr.checked_at,
          pr.approved_by, pr.approved_at,
          pr.rejected_by, pr.rejected_at, pr.rejection_reason,
          m.id_monitoring, m.po_no, m.current_status AS po_status
        FROM purchase_requests pr
        LEFT JOIN master_parts p ON p.item_id = pr.item_id
        LEFT JOIN purchase_orders_monitoring m ON m.pp_id = pr.id_pp
        WHERE (${effectiveStatus} = 'ALL' OR pr.approval_status = ${effectiveStatus})
          AND (${noSpk}::int IS NULL OR pr.no_spk = ${noSpk})
          AND (
            ${qPattern}::text IS NULL
            OR pr.pp_no ILIKE ${qPattern}
            OR pr.item_id ILIKE ${qPattern}
            OR pr.description ILIKE ${qPattern}
            OR COALESCE(pr.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.created_by, '') ILIKE ${qPattern}
            OR COALESCE(pr.remark, '') ILIKE ${qPattern}
          )
        ORDER BY
          CASE pr.approval_status
            WHEN 'MENUNGGU_CHECK_MGR' THEN 1
            WHEN 'MENUNGGU_APPROVE_PM' THEN 2
            WHEN 'APPROVED_PLANT_MGR' THEN 3
            ELSE 4
          END,
          pr.pp_date DESC,
          pr.id_pp DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM purchase_requests pr
        WHERE (${effectiveStatus} = 'ALL' OR pr.approval_status = ${effectiveStatus})
          AND (${noSpk}::int IS NULL OR pr.no_spk = ${noSpk})
          AND (
            ${qPattern}::text IS NULL
            OR pr.pp_no ILIKE ${qPattern}
            OR pr.item_id ILIKE ${qPattern}
            OR pr.description ILIKE ${qPattern}
            OR COALESCE(pr.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.created_by, '') ILIKE ${qPattern}
            OR COALESCE(pr.remark, '') ILIKE ${qPattern}
          )
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_CHECK_MGR')::int AS menunggu_check_mgr,
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_APPROVE_PM')::int AS menunggu_approve_pm,
          COUNT(*) FILTER (WHERE approval_status = 'APPROVED_PLANT_MGR')::int AS approved_plant_mgr,
          COUNT(*) FILTER (WHERE approval_status = 'REJECTED')::int AS rejected
        FROM purchase_requests
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: rows,
      counts: statusCounts[0] || {},
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar Purchase Request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensurePrExtraCols();
    const user = await getSessionUser();
    if (!user || !canCreatePp(user.role_akses)) {
      return NextResponse.json({ error: 'Akun Anda tidak memiliki akses membuat Purchase Request (PP).' }, { status: 403 });
    }

    const body = await req.json();
    const rawItems: PrLineInput[] = Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : [body];

    const ppNo = body.pp_no ? String(body.pp_no).trim() : await generateNextPpNo();
    const ppDate = body.pp_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.pp_date))
      ? String(body.pp_date)
      : getWibDateString();
    const noSpk = body.no_spk && /^\d+$/.test(String(body.no_spk).trim()) ? Number(body.no_spk) : null;

    // Cari nomor baris terakhir jika menambahkan ke PP existing
    const lineRows = await sql`
      SELECT COALESCE(MAX(line_no), 0)::int AS max_line
      FROM purchase_requests
      WHERE pp_no = ${ppNo}
    `;
    let nextLine = Number(lineRows[0]?.max_line ?? 0);

    const inserted: unknown[] = [];

    for (const line of rawItems) {
      const itemId = String(line.item_id || '').trim();
      const qty = toPositiveNumber(line.qty);
      if (!itemId || !qty) {
        return NextResponse.json({ error: 'Setiap baris PP wajib memiliki Item ID dan Qty > 0.' }, { status: 400 });
      }

      const partRows = await sql`
        SELECT item_id, descriptions, current_stock::float8 AS current_stock, kode_equipment, equipment, sub_equipment, unit, local_import
        FROM master_parts
        WHERE item_id = ${itemId}
        LIMIT 1
      `;
      const part = partRows[0];
      if (!part) {
        return NextResponse.json({ error: `Item ${itemId} tidak ditemukan di katalog master_parts.` }, { status: 404 });
      }

      nextLine += 1;
      const reqDate = line.required_date && /^\d{4}-\d{2}-\d{2}$/.test(String(line.required_date))
        ? String(line.required_date)
        : (body.required_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.required_date)) ? String(body.required_date) : null);

      const reqKodeEq = line.kode_equipment
        ? String(line.kode_equipment).trim()
        : (body.kode_equipment ? String(body.kode_equipment).trim() : (part.kode_equipment || null));
      const reqEq = line.equipment
        ? String(line.equipment).trim()
        : (body.equipment ? String(body.equipment).trim() : (part.equipment || 'GENERAL'));
      const reqKodeSubEq = line.kode_sub_equipment
        ? String(line.kode_sub_equipment).trim()
        : (body.kode_sub_equipment ? String(body.kode_sub_equipment).trim() : null);
      const reqSubEq = line.sub_equipment !== undefined
        ? (String(line.sub_equipment || '').trim() || null)
        : (body.sub_equipment
          ? String(body.sub_equipment).trim()
          : (line.equipment ? null : (part.sub_equipment ? String(part.sub_equipment).trim() : null)));
      const reqUnit = line.unit && String(line.unit).trim()
        ? String(line.unit).trim()
        : (part.unit ? String(part.unit).trim() : 'pcs');

      const saved = await sql`
        INSERT INTO purchase_requests (
          pp_no, line_no, pp_date, no_spk, kode_equipment, equipment, kode_sub_equipment, sub_equipment, unit,
          item_id, description, qty, stock_at_request,
          purpose, urgency, local_import, required_date, kategori_pembelian,
          remark, approval_status, created_by
        ) VALUES (
          ${ppNo},
          ${nextLine},
          ${ppDate}::date,
          ${noSpk}::int,
          ${reqKodeEq},
          ${reqEq},
          ${reqKodeSubEq},
          ${reqSubEq},
          ${reqUnit},
          ${part.item_id},
          ${part.descriptions},
          ${qty}::numeric,
          ${Number(part.current_stock ?? 0)}::numeric,
          ${String(line.purpose || body.purpose || (noSpk ? 'Breakdown' : 'Stock Replenishment')).trim()},
          ${String(line.urgency || body.urgency || (noSpk ? 'Urgent' : 'Normal')).trim()},
          ${String(line.local_import || body.local_import || part.local_import || 'Local').trim()},
          ${reqDate}::date,
          ${String(line.kategori_pembelian || body.kategori_pembelian || 'Spare Part').trim()},
          ${line.remark ? String(line.remark).trim() : (body.remark ? String(body.remark).trim() : null)},
          'MENUNGGU_CHECK_MGR',
          ${user.nama_karyawan}
        )
        RETURNING *
      `;
      inserted.push(saved[0]);
    }

    return NextResponse.json({
      success: true,
      pp_no: ppNo,
      items: inserted,
      message: `PP ${ppNo} (${inserted.length} item) berhasil diajukan dan menunggu pemeriksaan Manager Maintenance.`,
    }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat Purchase Request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || '').trim().toUpperCase();
    const idPp = body.id_pp ? Number(body.id_pp) : null;
    const ppNo = body.pp_no ? String(body.pp_no).trim() : null;

    if (!idPp && !ppNo) {
      return NextResponse.json({ error: 'Sertakan id_pp atau pp_no yang akan diproses.' }, { status: 400 });
    }

    // TAHAP 1: CHECKED BY MANAGER MAINTENANCE (Harinto)
    if (action === 'CHECK_MGR') {
      if (!canCheckPp(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Manager Maintenance yang berwenang melakukan Check PP.' }, { status: 403 });
      }

      const updated = idPp
        ? await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'MENUNGGU_APPROVE_PM',
              checked_by = ${user.nama_karyawan},
              checked_at = NOW(),
              rejected_by = NULL,
              rejected_at = NULL,
              rejection_reason = NULL
            WHERE id_pp = ${idPp}
              AND approval_status = 'MENUNGGU_CHECK_MGR'
            RETURNING id_pp, pp_no, item_id, approval_status
          `
        : await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'MENUNGGU_APPROVE_PM',
              checked_by = ${user.nama_karyawan},
              checked_at = NOW(),
              rejected_by = NULL,
              rejected_at = NULL,
              rejection_reason = NULL
            WHERE pp_no = ${ppNo}
              AND approval_status = 'MENUNGGU_CHECK_MGR'
            RETURNING id_pp, pp_no, item_id, approval_status
          `;

      if (updated.length === 0) {
        return NextResponse.json({ error: 'Tidak ada baris PP berstatus Menunggu Check Manager.' }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP telah diperiksa (${user.nama_karyawan}) dan diteruskan ke Plant Manager (Mulyadi).`,
      });
    }

    // TAHAP 2 (FINAL): APPROVED BY PLANT MANAGER (Mulyadi) -> TRIGGER OTOMATIS KE PURCHASING
    if (action === 'APPROVE_PM') {
      if (!canApprovePp(user.role_akses)) {
        return NextResponse.json({ error: 'Persetujuan akhir PP khusus Plant Manager (Mulyadi).' }, { status: 403 });
      }

      const updated = idPp
        ? await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'APPROVED_PLANT_MGR',
              approved_by = ${user.nama_karyawan},
              approved_at = NOW()
            WHERE id_pp = ${idPp}
              AND approval_status = 'MENUNGGU_APPROVE_PM'
            RETURNING id_pp, pp_no, item_id, approval_status
          `
        : await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'APPROVED_PLANT_MGR',
              approved_by = ${user.nama_karyawan},
              approved_at = NOW()
            WHERE pp_no = ${ppNo}
              AND approval_status = 'MENUNGGU_APPROVE_PM'
            RETURNING id_pp, pp_no, item_id, approval_status
          `;

      if (updated.length === 0) {
        return NextResponse.json(
          { error: 'Tidak ada baris PP berstatus Menunggu Approve Plant Manager (pastikan sudah diperiksa Manager Maintenance).' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP disetujui oleh Plant Manager (${user.nama_karyawan}) dan otomatis masuk ke antrean Purchasing (Siap Dibuat PO).`,
      });
    }

    // TOLAK / MINTA REVISI
    if (action === 'REJECT') {
      const reason = String(body.rejection_reason || '').trim();
      if (!reason) {
        return NextResponse.json({ error: 'Alasan penolakan / revisi wajib diisi.' }, { status: 400 });
      }

      const allowedFrom: string[] = [];
      if (canCheckPp(user.role_akses)) allowedFrom.push('MENUNGGU_CHECK_MGR');
      if (canApprovePp(user.role_akses)) allowedFrom.push('MENUNGGU_APPROVE_PM');

      if (allowedFrom.length === 0) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang menolak PP.' }, { status: 403 });
      }

      const updated = idPp
        ? await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'REJECTED',
              rejected_by = ${user.nama_karyawan},
              rejected_at = NOW(),
              rejection_reason = ${reason}
            WHERE id_pp = ${idPp}
              AND approval_status = ANY(${allowedFrom}::text[])
            RETURNING id_pp, pp_no
          `
        : await sql`
            UPDATE purchase_requests
            SET
              approval_status = 'REJECTED',
              rejected_by = ${user.nama_karyawan},
              rejected_at = NOW(),
              rejection_reason = ${reason}
            WHERE pp_no = ${ppNo}
              AND approval_status = ANY(${allowedFrom}::text[])
            RETURNING id_pp, pp_no
          `;

      if (updated.length === 0) {
        return NextResponse.json({ error: 'Baris PP tidak dapat ditolak pada status saat ini.' }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP ditolak / dikembalikan untuk revisi.`,
      });
    }

    // AJUKAN ULANG SETELAH REVISI
    if (action === 'RESUBMIT') {
      if (!canCreatePp(user.role_akses) || !idPp) {
        return NextResponse.json({ error: 'Akses ditolak atau id_pp tidak ditemukan.' }, { status: 403 });
      }
      const nextQty = body.qty !== undefined ? toPositiveNumber(body.qty) : null;
      const updated = await sql`
        UPDATE purchase_requests
        SET
          qty = COALESCE(${nextQty}::numeric, qty),
          remark = COALESCE(${body.remark !== undefined ? String(body.remark).trim() : null}::text, remark),
          approval_status = 'MENUNGGU_CHECK_MGR',
          checked_by = NULL,
          checked_at = NULL,
          approved_by = NULL,
          approved_at = NULL,
          rejected_by = NULL,
          rejected_at = NULL,
          rejection_reason = NULL
        WHERE id_pp = ${idPp}
          AND approval_status = 'REJECTED'
        RETURNING id_pp, pp_no
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: 'Hanya PP berstatus REJECTED yang dapat diajukan ulang.' }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        message: 'PP berhasil diajukan ulang ke Manager Maintenance.',
      });
    }

    return NextResponse.json({ error: `Aksi "${action}" tidak dikenal.` }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses persetujuan PP';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
