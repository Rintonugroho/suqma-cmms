import { isPgPermissionError } from '@/lib/ddlSafe';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManagePo, canAccessPurchasingProcess } from '@/lib/roles';
import { parsePositiveInt } from '@/lib/sparepart';

const MANUAL_PO_STATUSES = [
  'Siap Dibuat PO',
  'PO Diajukan Direksi',
  'In Order',
  'Cancelled',
] as const;

const SYSTEM_RECEIPT_STATUSES = ['Partial Received', 'Delivered'] as const;

let poPrColsReadyPromise: Promise<void> | null = null;

async function ensurePoPrCols(): Promise<void> {
  if (!poPrColsReadyPromise) {
    poPrColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE purchase_requests
          ADD COLUMN IF NOT EXISTS unit VARCHAR(30),
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200)
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      poPrColsReadyPromise = null;
      throw err;
    });
  }
  return poPrColsReadyPromise;
}

export async function GET(req: NextRequest) {
  try {
    await ensurePoPrCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchasingProcess(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: "Akun Teknisi tidak memiliki akses ke Proses Purchasing." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get('status') || 'ALL').trim();
    const q = (searchParams.get('q') || '').trim();
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 60, 10, 200);
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;
    const itemId = (searchParams.get('item_id') || '').trim();
    const poNo = (searchParams.get('po_no') || '').trim();
    const ppNo = (searchParams.get('pp_no') || '').trim();
    const receivableOnly = status.toUpperCase() === 'RECEIVABLE';
    const poNoPattern = poNo ? `%${poNo}%` : null;
    const ppNoPattern = ppNo ? `%${ppNo}%` : null;
    const urgency = (searchParams.get('urgency') || 'ALL').trim().toUpperCase();

    const [rows, countRows, statusCounts] = await Promise.all([
      sql`
        SELECT
          m.id_monitoring, m.record_uuid, m.pp_id, m.pp_no,
          m.kode_equipment, m.equipment, pr.kode_sub_equipment, pr.sub_equipment, m.item_id, m.description,
          COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'pcs') AS unit,
          COALESCE(p.current_stock, 0)::float8 AS current_stock,
          p.location AS location,
          m.qty_ordered::float8 AS qty_ordered,
          m.qty_received::float8 AS qty_received,
          m.qty_remaining::float8 AS qty_remaining,
          m.local_import, m.urgency, m.supplier,
          m.po_no, m.po_date, m.eta_date,
          m.current_status, m.last_procurement_status,
          m.pic_purchasing, m.remark, m.version, m.updated_at,
          pr.pp_date, pr.no_spk, pr.required_date,
          pr.created_by AS pp_created_by,
          pr.checked_by AS pp_checked_by,
          pr.checked_at AS pp_checked_at,
          pr.approved_by AS pp_approved_by,
          pr.approved_at AS pp_approved_at
        FROM purchase_orders_monitoring m
        LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
        LEFT JOIN master_parts p ON p.item_id = m.item_id
        WHERE (
            (${receivableOnly}::boolean AND m.current_status IN ('In Order', 'Partial Received') AND COALESCE(m.qty_remaining, 0) > 0)
            OR (NOT ${receivableOnly}::boolean AND (${status} = 'ALL' OR m.current_status = ${status} OR (${status} = 'Siap Dibuat PO' AND m.current_status = 'PO Diajukan Direksi')))
          )
          AND (${itemId || null}::text IS NULL OR UPPER(TRIM(m.item_id)) = UPPER(TRIM(${itemId || null}::text)))
          AND (${poNoPattern}::text IS NULL OR COALESCE(m.po_no, '') ILIKE ${poNoPattern})
          AND (${ppNoPattern}::text IS NULL OR m.pp_no ILIKE ${ppNoPattern})
          AND (${urgency} = 'ALL' OR UPPER(COALESCE(m.urgency, 'Normal')) = ${urgency})
          AND (
            ${qPattern}::text IS NULL
            OR m.pp_no ILIKE ${qPattern}
            OR COALESCE(m.po_no, '') ILIKE ${qPattern}
            OR m.item_id ILIKE ${qPattern}
            OR m.description ILIKE ${qPattern}
            OR COALESCE(m.supplier, '') ILIKE ${qPattern}
            OR COALESCE(m.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(m.pic_purchasing, '') ILIKE ${qPattern}
          )
        ORDER BY
          CASE WHEN ${receivableOnly}::boolean AND NULLIF(TRIM(COALESCE(m.po_no, '')), '') IS NOT NULL THEN 0 ELSE 1 END,
          CASE WHEN ${receivableOnly}::boolean AND pr.no_spk IS NOT NULL THEN 0 ELSE 1 END,
          CASE m.current_status
            WHEN 'Siap Dibuat PO' THEN 1
            WHEN 'PO Diajukan Direksi' THEN 2
            WHEN 'In Order' THEN 3
            WHEN 'Partial Received' THEN 4
            WHEN 'Delivered' THEN 5
            ELSE 6
          END,
          m.updated_at DESC,
          m.id_monitoring DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM purchase_orders_monitoring m
        LEFT JOIN purchase_requests pr ON pr.id_pp = m.pp_id
        WHERE (
            (${receivableOnly}::boolean AND m.current_status IN ('In Order', 'Partial Received') AND COALESCE(m.qty_remaining, 0) > 0)
            OR (NOT ${receivableOnly}::boolean AND (${status} = 'ALL' OR m.current_status = ${status} OR (${status} = 'Siap Dibuat PO' AND m.current_status = 'PO Diajukan Direksi')))
          )
          AND (${itemId || null}::text IS NULL OR UPPER(TRIM(m.item_id)) = UPPER(TRIM(${itemId || null}::text)))
          AND (${poNoPattern}::text IS NULL OR COALESCE(m.po_no, '') ILIKE ${poNoPattern})
          AND (${ppNoPattern}::text IS NULL OR m.pp_no ILIKE ${ppNoPattern})
          AND (${urgency} = 'ALL' OR UPPER(COALESCE(m.urgency, 'Normal')) = ${urgency})
          AND (
            ${qPattern}::text IS NULL
            OR m.pp_no ILIKE ${qPattern}
            OR COALESCE(m.po_no, '') ILIKE ${qPattern}
            OR m.item_id ILIKE ${qPattern}
            OR m.description ILIKE ${qPattern}
            OR COALESCE(m.supplier, '') ILIKE ${qPattern}
            OR COALESCE(m.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(m.pic_purchasing, '') ILIKE ${qPattern}
          )
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE current_status = 'Siap Dibuat PO')::int AS siap_po,
          COUNT(*) FILTER (WHERE current_status = 'PO Diajukan Direksi')::int AS diajukan_direksi,
          COUNT(*) FILTER (WHERE current_status = 'In Order')::int AS in_order,
          COUNT(*) FILTER (WHERE current_status = 'Partial Received')::int AS partial_received,
          COUNT(*) FILTER (WHERE current_status = 'Delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE current_status = 'Cancelled')::int AS cancelled
        FROM purchase_orders_monitoring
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
    const message = error instanceof Error ? error.message : 'Gagal memuat Proses Purchasing';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManagePo(user.role_akses)) {
      return NextResponse.json(
        { error: 'Akses khusus Tim Purchasing, Manager Maintenance, atau Plant Manager.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const idMonitoring = Number(body.id_monitoring);
    if (!idMonitoring) {
      return NextResponse.json({ error: 'id_monitoring wajib diisi.' }, { status: 400 });
    }

    const expectedVersion = Number(body.version);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return NextResponse.json(
        { error: 'Nomor versi PO wajib disertakan. Muat ulang halaman lalu coba lagi.' },
        { status: 400 }
      );
    }

    const curRows = await sql`
      SELECT id_monitoring, pp_no, po_no, po_date::text AS po_date, eta_date::text AS eta_date, current_status, qty_received::float8 AS qty_received, remark, version
      FROM purchase_orders_monitoring
      WHERE id_monitoring = ${idMonitoring}
      LIMIT 1
    `;
    const cur = curRows[0];
    if (!cur) {
      return NextResponse.json({ error: 'Data Proses Purchasing tidak ditemukan.' }, { status: 404 });
    }
    if (Number(cur.version) !== expectedVersion) {
      return NextResponse.json(
        {
          error: `Data PO ini telah berubah oleh petugas lain sejak Anda membukanya (versi terbaru: v${cur.version}). Muat ulang daftar PO sebelum menyimpan.`,
          conflict: true,
          latestVersion: Number(cur.version),
        },
        { status: 409 }
      );
    }

    const curStatus = String(cur.current_status || '');
    const curPoNo = cur.po_no ? String(cur.po_no).trim() : null;
    const hasPoNoInput = body.po_no !== undefined;
    const rawNextPoNo = hasPoNoInput ? (String(body.po_no || '').trim() || null) : curPoNo;
    const isReceiptLocked = SYSTEM_RECEIPT_STATUSES.includes(curStatus as (typeof SYSTEM_RECEIPT_STATUSES)[number]);
    const nextPoNo = isReceiptLocked ? (rawNextPoNo || curPoNo) : rawNextPoNo;
    const qtyReceived = Number(cur.qty_received ?? 0);
    const rawRequested = body.current_status ? String(body.current_status).trim() : null;
    const requestedStatus = rawRequested === 'PO Diajukan Direksi' ? 'Siap Dibuat PO' : rawRequested;
    let nextStatusToSave: string | null = null;

    if (isReceiptLocked) {
      if (requestedStatus && requestedStatus !== curStatus) {
        return NextResponse.json(
          {
            error: `Status penerimaan "${curStatus}" dikelola otomatis oleh transaksi Gudang dan tidak dapat diubah manual.`,
          },
          { status: 400 }
        );
      }
    } else {
      if (requestedStatus && SYSTEM_RECEIPT_STATUSES.includes(requestedStatus as (typeof SYSTEM_RECEIPT_STATUSES)[number])) {
        return NextResponse.json(
          {
            error: `Status "${requestedStatus}" ditentukan otomatis oleh sistem dari transaksi Barang Masuk (IN) Gudang dan tidak dapat diubah manual.`,
          },
          { status: 400 }
        );
      }
      if (requestedStatus && !MANUAL_PO_STATUSES.includes(requestedStatus as (typeof MANUAL_PO_STATUSES)[number])) {
        return NextResponse.json({ error: `Status PO tidak valid: ${requestedStatus}` }, { status: 400 });
      }
      if (requestedStatus === 'Cancelled') {
        if (qtyReceived > 0) {
          return NextResponse.json(
            { error: `PO yang sudah memiliki penerimaan barang (${qtyReceived}) tidak dapat dibatalkan.` },
            { status: 400 }
          );
        }
        nextStatusToSave = 'Cancelled';
      } else if (requestedStatus === 'In Order') {
        if (!nextPoNo) {
          return NextResponse.json(
            { error: 'Isi No. PO terlebih dahulu sebelum mengubah status menjadi Sudah PO.' },
            { status: 400 }
          );
        }
        nextStatusToSave = 'In Order';
      } else if (requestedStatus === 'Siap Dibuat PO') {
        if (nextPoNo && (curStatus === 'Siap Dibuat PO' || curStatus === 'PO Diajukan Direksi')) {
          nextStatusToSave = 'In Order';
        } else if (nextPoNo && curStatus === 'In Order') {
          return NextResponse.json(
            { error: 'Kosongkan No. PO terlebih dahulu jika ingin mengembalikan status menjadi Belum PO.' },
            { status: 400 }
          );
        } else {
          nextStatusToSave = 'Siap Dibuat PO';
        }
    } else if (!requestedStatus && nextPoNo && (curStatus === 'Siap Dibuat PO' || curStatus === 'PO Diajukan Direksi')) {
        nextStatusToSave = 'In Order';
      }
    }

    // Cegah pemutusan / pembatalan monitoring jika masih tertaut aktif pada Dokumen PO berstatus ISSUED
    const activePoDocs = await sql`
      SELECT po.id_po, po.po_no
      FROM purchase_order_items poi
      JOIN purchase_orders po ON po.id_po = poi.id_po
      WHERE poi.id_monitoring = ${idMonitoring}
        AND poi.is_active = TRUE
        AND po.po_status = 'ISSUED'
      LIMIT 1
    `;
    const linkedIssuedPo = activePoDocs[0];
    if (linkedIssuedPo) {
      const linkedPoNo = String(linkedIssuedPo.po_no || '').trim();
      const isClearingOrChangingPoNo =
        hasPoNoInput &&
        (!nextPoNo || (linkedPoNo && nextPoNo.trim().toUpperCase() !== linkedPoNo.toUpperCase()));
      const isCancellingOrReverting =
        nextStatusToSave === 'Cancelled' || nextStatusToSave === 'Siap Dibuat PO';
      if (isClearingOrChangingPoNo || isCancellingOrReverting) {
        return NextResponse.json(
          {
            error: `Baris ini tertaut aktif ke Dokumen PO ${linkedPoNo || '#' + String(linkedIssuedPo.id_po)} (ISSUED). Untuk mengubah No. PO, mengembalikan ke Belum PO, atau membatalkan item, lakukan Cancel/Reject/Revisi pada menu Dokumen PO.`,
          },
          { status: 409 }
        );
      }
    }

    const poDate = body.po_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.po_date)) ? String(body.po_date) : null;
    const etaDate = body.eta_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.eta_date)) ? String(body.eta_date) : null;
    const effectivePoDate = poDate || (cur.po_date ? String(cur.po_date).slice(0, 10) : null);
    const effectiveEtaDate = etaDate || (cur.eta_date ? String(cur.eta_date).slice(0, 10) : null);
    const allowEarlierEta = body.allow_earlier_eta === true;
    const earlierEtaReason = String(body.earlier_eta_reason || '').trim();
    if (effectivePoDate && effectiveEtaDate && effectiveEtaDate < effectivePoDate) {
      if (!allowEarlierEta || earlierEtaReason.length < 5) {
        return NextResponse.json(
          {
            error: 'ETA kedatangan tidak boleh mendahului Tanggal PO. Bila ada pengecualian (mis. barang dikirim lebih dulu), centang pengecualian dan isi alasan minimal 5 karakter.',
            code: 'ETA_BEFORE_PO_DATE',
          },
          { status: 400 }
        );
      }
    }
    const rawRemark =
      body.remark !== undefined
        ? body.remark
          ? String(body.remark).trim()
          : null
        : cur.remark
          ? String(cur.remark).trim()
          : null;
    const etaExceptionTag =
      effectivePoDate && effectiveEtaDate && effectiveEtaDate < effectivePoDate && allowEarlierEta
        ? `[Pengecualian ETA < Tgl PO: ${earlierEtaReason}]`
        : '';
    const finalRemark = etaExceptionTag
      ? rawRemark && !rawRemark.includes(etaExceptionTag)
        ? `${rawRemark} ${etaExceptionTag}`
        : rawRemark || etaExceptionTag
      : rawRemark;

    const updated = await sql`
      UPDATE purchase_orders_monitoring
      SET
        supplier                = COALESCE(${body.supplier !== undefined ? (body.supplier ? String(body.supplier).trim() : null) : null}::text, supplier),
        po_no                   = CASE WHEN ${hasPoNoInput}::boolean THEN ${nextPoNo}::text ELSE po_no END,
        po_date                 = COALESCE(${poDate}::date, po_date),
        eta_date                = COALESCE(${etaDate}::date, eta_date),
        local_import            = COALESCE(${body.local_import ? String(body.local_import).trim() : null}::text, local_import),
        urgency                 = COALESCE(${body.urgency ? String(body.urgency).trim() : null}::text, urgency),
        current_status          = COALESCE(${nextStatusToSave}::text, current_status),
        last_procurement_status = COALESCE(${nextStatusToSave}::text, last_procurement_status),
        pic_purchasing          = COALESCE(${body.pic_purchasing ? String(body.pic_purchasing).trim() : user.nama_karyawan}::text, pic_purchasing),
        remark                  = ${finalRemark}::text,
        version                 = version + 1,
        updated_at              = NOW()
      WHERE id_monitoring = ${idMonitoring}
        AND version = ${expectedVersion}
      RETURNING *
    `;

    if (!updated[0]) {
      return NextResponse.json(
        {
          error: 'Data PO baru saja diperbarui petugas lain saat Anda menyimpan. Daftar PO dimuat ulang.',
          conflict: true,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      monitoring: updated[0],
      message: `Data PO untuk PP ${updated[0].pp_no} berhasil diperbarui (v${updated[0].version}).`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui Proses Purchasing';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
