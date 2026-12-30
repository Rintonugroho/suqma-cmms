import { spanMinutes, downtimeMinutes } from '@/lib/spk-time';
import { canViewAllCmms } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';


function safeExcelText(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function parseDateParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function formatDateOnly(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(val);
  }
  return String(val).slice(0, 10);
}

function formatDateTime(val: unknown): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || 'ALL';
    const requestedScope = searchParams.get('scope') || (canViewAllCmms(user.role_akses) ? 'ALL' : 'MINE');
    const effectiveScope =
      canViewAllCmms(user.role_akses)
        ? requestedScope
        : requestedScope === 'UNASSIGNED'
        ? 'UNASSIGNED'
        : 'MINE';

    const fromDate = parseDateParam(searchParams.get('from'));
    const toDate = parseDateParam(searchParams.get('to'));

    let rows;

    if (effectiveScope === 'ALL') {
      rows = await sql`
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
        ORDER BY no_spk DESC
      `;
    } else if (effectiveScope === 'UNASSIGNED') {
      rows = await sql`
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (teknisi IS NULL OR TRIM(teknisi) = '')
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        ORDER BY no_spk DESC
      `;
    } else {
      rows = await sql`
        SELECT *
        FROM spk_corrective
        WHERE (${status} = 'ALL' OR UPPER(status) = UPPER(${status}))
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND EXISTS (
            SELECT 1
            FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
            WHERE TRIM(t) <> ''
              AND (
                LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
              )
          )
        ORDER BY no_spk DESC
      `;
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SUQMA CMMS';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Work Order SPK', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    sheet.columns = [
      { header: 'No SPK', key: 'no_spk', width: 10 },
      { header: 'Jenis SPK', key: 'jenis_spk', width: 14 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Tanggal', key: 'tanggal', width: 13 },
        { header: 'Laporan diterima (WIB)', key: 'timestamp_input', width: 23 },
        { header: 'Mesin stop (WIB)', key: 'stop_at', width: 23 },
        { header: 'Siap produksi (WIB)', key: 'ready_at', width: 23 },
      { header: 'Jam kejadian (WIB)', key: 'jam_kejadian', width: 12 },
      { header: 'Shift', key: 'shift', width: 8 },
      { header: 'Departemen', key: 'departemen', width: 18 },
      { header: 'Pelapor', key: 'requester', width: 20 },
      { header: 'Area / Grup', key: 'grup_equipment', width: 18 },
      { header: 'Equipment', key: 'equipment', width: 24 },
      { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
      { header: 'Kode Sub-Equipment', key: 'kode_sub_equipment', width: 20 },
      { header: 'Kondisi Mesin', key: 'kondisi_mesin_saat_lapor', width: 28 },
      { header: 'Masalah / Keluhan', key: 'masalah', width: 42 },
      { header: 'Teknisi Pelaksana', key: 'teknisi', width: 22 },
      { header: 'Tindakan Perbaikan', key: 'action', width: 40 },
      { header: 'Sparepart Diganti', key: 'sparepart_dipakai', width: 26 },
      { header: 'Mulai Perbaikan', key: 'start_perbaikan', width: 18 },
      { header: 'Selesai Perbaikan', key: 'selesai_perbaikan', width: 18 },
      { header: 'Durasi Perbaikan (Menit)', key: 'waktu_perbaikan_menit', width: 22 },
      { header: 'Total Downtime (Menit)', key: 'total_downtime_menit', width: 22 },
      { header: 'Tgl Rencana PM', key: 'tgl_rencana_pm', width: 15 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0369A1' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    for (const r of rows) {
      const addedRow = sheet.addRow({
        no_spk: r.no_spk ?? '',
        jenis_spk: r.jenis_spk || 'CORRECTIVE',
        status: r.status || '',
        tanggal: formatDateOnly(r.tanggal),
        timestamp_input: formatDateTime(r.timestamp_input), stop_at: formatDateTime(r.stop_at), ready_at: formatDateTime(r.ready_at),
        jam_kejadian: r.jam_kejadian ? String(r.jam_kejadian).slice(0, 8) : '',
        shift: r.shift ?? '',
        departemen: safeExcelText(r.departemen),
        requester: safeExcelText(r.requester),
        grup_equipment: safeExcelText(r.grup_equipment),
        equipment: safeExcelText(r.equipment),
        sub_equipment: safeExcelText(r.sub_equipment),
        kode_sub_equipment: safeExcelText(r.kode_sub_equipment),
        kondisi_mesin_saat_lapor: safeExcelText(r.kondisi_mesin_saat_lapor),
        masalah: safeExcelText(r.masalah),
        teknisi: safeExcelText(r.teknisi),
        action: safeExcelText(r.action),
        sparepart_dipakai: safeExcelText(r.sparepart_dipakai),
        start_perbaikan: formatDateTime(r.start_perbaikan),
        selesai_perbaikan: formatDateTime(r.selesai_perbaikan),
        waktu_perbaikan_menit: spanMinutes(r.start_perbaikan, r.selesai_perbaikan),
        total_downtime_menit: downtimeMinutes(r),
        tgl_rencana_pm: formatDateOnly(r.tgl_rencana_pm),
      });

      addedRow.eachCell((cell, colNumber) => {
        cell.alignment = {
          vertical: 'top',
          horizontal: [1, 3, 4, 5, 6, 20, 21, 22].includes(colNumber) ? 'center' : 'left',
          wrapText: colNumber === 14 || colNumber === 16,
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    }

    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: sheet.columns.length },
    };

    const buffer = await workbook.xlsx.writeBuffer();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const safeStatus = status.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `SUQMA_Work_Order_SPK_${safeStatus}_${todayStr}.xlsx`;

    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor data SPK ke Excel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
