import { canAccessPurchasingProcess } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isPgPermissionError } from '@/lib/ddlSafe';
import { getWibDateString } from '@/lib/sparepart';

let poExportColsReadyPromise: Promise<void> | null = null;

async function ensurePoExportCols(): Promise<void> {
  if (!poExportColsReadyPromise) {
    poExportColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE purchase_requests
          ADD COLUMN IF NOT EXISTS unit VARCHAR(30),
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200)
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      poExportColsReadyPromise = null;
      throw err;
    });
  }
  return poExportColsReadyPromise;
}

function fmtDate(val: unknown): string {
  if (!val) return '-';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val).trim();
  return str ? str.slice(0, 10) : '-';
}

function formatPoStatusLabel(status: string): string {
  switch (status) {
    case 'Siap Dibuat PO':
    case 'PO Diajukan Direksi':
      return 'Belum PO';
    case 'In Order':
      return 'Sudah PO';
    case 'Partial Received':
      return 'Sudah PO (Parsial)';
    case 'Delivered':
      return 'Sudah PO (Selesai)';
    case 'Cancelled':
      return 'Dibatalkan';
    default:
      return status || '-';
  }
}

function statusMeta(status: string): { label: string; slug: string } {
  switch (status) {
    case 'Siap Dibuat PO':
    case 'PO Diajukan Direksi':
      return { label: 'Belum PO', slug: 'Belum_PO' };
    case 'In Order':
      return { label: 'Sudah PO', slug: 'Sudah_PO' };
    case 'Partial Received':
      return { label: 'Sudah PO (Parsial)', slug: 'Parsial' };
    case 'Delivered':
      return { label: 'Sudah PO (Selesai)', slug: 'Selesai' };
    case 'Cancelled':
      return { label: 'Dibatalkan', slug: 'Dibatalkan' };
    default:
      return { label: 'Semua Status', slug: 'Semua' };
  }
}

export async function GET(req: NextRequest) {
  try {
    await ensurePoExportCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchasingProcess(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: "Akun Teknisi tidak memiliki akses ekspor Proses Purchasing." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get('status') || 'ALL').trim();
    const q = (searchParams.get('q') || '').trim();
    const qPattern = q ? `%${q}%` : null;
    const itemId = (searchParams.get('item_id') || '').trim();
    const poNo = (searchParams.get('po_no') || '').trim();
    const ppNo = (searchParams.get('pp_no') || '').trim();
    const receivableOnly = status.toUpperCase() === 'RECEIVABLE';
    const poNoPattern = poNo ? `%${poNo}%` : null;
    const ppNoPattern = ppNo ? `%${ppNo}%` : null;
    const urgency = (searchParams.get('urgency') || 'ALL').trim().toUpperCase();

    const rows = await sql`
      SELECT
        m.id_monitoring, m.pp_no,
        m.kode_equipment, m.equipment, pr.kode_sub_equipment, pr.sub_equipment,
        m.item_id, m.description,
        COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'pcs') AS unit,
        COALESCE(p.current_stock, 0)::float8 AS current_stock,
        m.qty_ordered::float8 AS qty_ordered,
        m.qty_received::float8 AS qty_received,
        m.qty_remaining::float8 AS qty_remaining,
        m.local_import, m.urgency, m.supplier,
        m.po_no, m.po_date, m.eta_date,
        m.current_status, m.pic_purchasing, m.remark,
        pr.pp_date, pr.no_spk, pr.required_date,
        pr.created_by AS pp_created_by,
        pr.checked_by AS pp_checked_by,
        pr.approved_by AS pp_approved_by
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
    `;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    const ws = wb.addWorksheet('Proses Purchasing', {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    const filterInfo = statusMeta(status);
    const todayWib = getWibDateString();
    const printedAt = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(new Date());

    const columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'No. PP', key: 'pp_no', width: 22 },
      { header: 'Tgl PP', key: 'pp_date', width: 13 },
      { header: 'No. SPK', key: 'no_spk', width: 11 },
      { header: 'Item ID', key: 'item_id', width: 12 },
      { header: 'Deskripsi Barang / Jasa', key: 'description', width: 42 },
      { header: 'Mesin / Equipment', key: 'equipment', width: 22 },
      { header: 'Sub Mesin', key: 'sub_equipment', width: 22 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'Qty Order', key: 'qty_ordered', width: 12 },
      { header: 'Qty Diterima', key: 'qty_received', width: 13 },
      { header: 'Qty Sisa', key: 'qty_remaining', width: 11 },
      { header: 'Stok Saat Ini', key: 'current_stock', width: 13 },
      { header: 'Status', key: 'status', width: 20 },
      { header: 'No. PO', key: 'po_no', width: 20 },
      { header: 'Tgl PO', key: 'po_date', width: 13 },
      { header: 'ETA', key: 'eta_date', width: 13 },
      { header: 'Supplier', key: 'supplier', width: 26 },
      { header: 'Urgensi', key: 'urgency', width: 12 },
      { header: 'Local / Import', key: 'local_import', width: 14 },
      { header: 'PIC Purchasing', key: 'pic_purchasing', width: 20 },
      { header: 'Dibuat Oleh', key: 'pp_created_by', width: 20 },
      { header: 'Checked By', key: 'pp_checked_by', width: 20 },
      { header: 'Approved By', key: 'pp_approved_by', width: 20 },
      { header: 'Catatan', key: 'remark', width: 32 },
    ];

    ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

    const lastColLetter = ws.getColumn(columns.length).letter;
    ws.mergeCells(`A1:${lastColLetter}1`);
    const titleCell = ws.getCell('A1');
    titleCell.value = 'LAPORAN PROSES PURCHASING (MONITORING PO) — PT SUMMA MAKMUR PERSADA';
    titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(1).height = 24;

    ws.mergeCells(`A2:${lastColLetter}2`);
    const metaCell = ws.getCell('A2');
    metaCell.value = `Filter Status: ${filterInfo.label}  |  Pencarian: ${q || 'Semua'}  |  Total Baris: ${rows.length}  |  Diekspor: ${printedAt} WIB oleh ${user.nama_karyawan}`;
    metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    metaCell.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(2).height = 18;
    ws.getRow(3).height = 8;

    const headerRow = ws.getRow(4);
    headerRow.height = 24;
    columns.forEach((col, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = col.header;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    rows.forEach((r, idx) => {
      const row = ws.addRow({
        no: idx + 1,
        pp_no: String(r.pp_no || '-'),
        pp_date: fmtDate(r.pp_date),
        no_spk: r.no_spk ? `#${r.no_spk}` : '-',
        item_id: String(r.item_id || '-'),
        description: String(r.description || '-'),
        equipment: String(r.equipment || 'GENERAL'),
        sub_equipment: String(r.sub_equipment || '-'),
        unit: String(r.unit || 'pcs'),
        qty_ordered: Number(r.qty_ordered ?? 0),
        qty_received: Number(r.qty_received ?? 0),
        qty_remaining: Number(r.qty_remaining ?? 0),
        current_stock: Number(r.current_stock ?? 0),
        status: formatPoStatusLabel(String(r.current_status || '')),
        po_no: String(r.po_no || '-'),
        po_date: fmtDate(r.po_date),
        eta_date: fmtDate(r.eta_date),
        supplier: String(r.supplier || '-'),
        urgency: String(r.urgency || '-'),
        local_import: String(r.local_import || '-'),
        pic_purchasing: String(r.pic_purchasing || '-'),
        pp_created_by: String(r.pp_created_by || '-'),
        pp_checked_by: String(r.pp_checked_by || '-'),
        pp_approved_by: String(r.pp_approved_by || '-'),
        remark: String(r.remark || ''),
      });

      const isEven = idx % 2 === 1;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        if (isEven) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
        if (colNumber === 1 || colNumber === 3 || colNumber === 4 || colNumber === 9 || colNumber === 16 || colNumber === 17) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (colNumber >= 10 && colNumber <= 13) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = '#,##0.##';
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNumber === 6 || colNumber === 25 };
        }
      });
    });

    ws.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, rows.length + 4), column: columns.length },
    };

    const rawBuf = await wb.xlsx.writeBuffer();
    const bytes = new Uint8Array(rawBuf as ArrayBuffer);
    const filename = `Proses_Purchasing_${filterInfo.slug}_${todayWib}.xlsx`;

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor data Proses Purchasing';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
