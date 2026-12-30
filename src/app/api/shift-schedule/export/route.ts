import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { safeExcelText } from '@/lib/pmAnalytics';
import {
  addDaysIso,
  buildShiftDocNo,
  DAY_NAMES_ID,
  DAY_SHORT_ID,
  formatFullDateId,
  formatShortDateId,
  getDefaultTargetMondayWib,
  getIsoWeekNumber,
  getMondayOfWeek,
  getRegularTimeForDay,
  getScheduleStatusMeta,
  getWeekDates,
  isValidIsoDate,
  normalizeShiftCode,
  type ShiftCode,
} from '@/lib/shiftSchedule';

function fmtWibStamp(iso: unknown): string {
  if (!iso) return '';
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' WIB';
}

function shiftFillArgb(code: ShiftCode, otHours: number): string {
  if (otHours > 0) return 'FFFEF3C7'; // amber muda untuk OT
  switch (code) {
    case 'S1':
      return 'FFE0F2FE'; // sky muda
    case 'S2':
      return 'FFFFEDD5'; // orange muda
    case 'S3':
      return 'FFE0E7FF'; // indigo muda
    case 'CT':
      return 'FFFCE7F3'; // pink muda
    case 'IZ':
      return 'FFFEE2E2'; // rose muda
    default:
      return 'FFF1F5F9'; // slate muda (OFF)
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const rawWeek = (req.nextUrl.searchParams.get('week_start') || '').trim();
    const weekStart = isValidIsoDate(rawWeek)
      ? getMondayOfWeek(rawWeek)
      : getDefaultTargetMondayWib();
    const weekEnd = addDaysIso(weekStart, 6);
    const dates = getWeekDates(weekStart);

    const [schedRows, personnelRows] = await Promise.all([
      sql`
        SELECT
          id, doc_no, status, revision_no, COALESCE(notes, '') AS notes,
          submitted_by, submitted_at, checked_by, checked_at,
          approved_by, approved_at, hrd_submitted_by, hrd_submitted_at, hrd_receiver_name
        FROM shift_schedules
        WHERE week_start = ${weekStart}::date
        LIMIT 1
      `,
      sql`
        SELECT
          id_teknisi, nama_karyawan, nama_panggilan,
          COALESCE(jabatan_role, '') AS jabatan_role,
          COALESCE(seksi_line, 'Maintenance') AS seksi_line,
          COALESCE(role_akses, 'TEKNISI') AS role_akses
        FROM master_teknisi
        WHERE aktif = TRUE AND COALESCE(is_field_technician, TRUE) = TRUE
        ORDER BY
          CASE
            WHEN LOWER(COALESCE(jabatan_role, '')) LIKE '%staff%'
              OR LOWER(COALESCE(jabatan_role, '')) LIKE '%super%'
              OR UPPER(COALESCE(role_akses, '')) = 'STAFF_SUPERVISOR' THEN 1
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%mekan%' THEN 2
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%elektr%' THEN 3
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%util%' THEN 4
            ELSE 5
          END,
          id_teknisi ASC
      `,
    ]);

    const sched = schedRows[0] || null;
    const itemMap = new Map<
      string,
      { shift_code: ShiftCode; ot_hours: number; ot_start: string; ot_end: string; ot_reason: string; note: string }
    >();

    if (sched) {
      const items = await sql`
        SELECT
          id_teknisi,
          TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date,
          shift_code,
          COALESCE(ot_hours, 0)::float8 AS ot_hours,
          COALESCE(ot_start, '') AS ot_start,
          COALESCE(ot_end, '') AS ot_end,
          COALESCE(ot_reason, '') AS ot_reason,
          COALESCE(note, '') AS note
        FROM shift_schedule_items
        WHERE schedule_id = ${Number(sched.id)}
      `;
      for (const r of items) {
        itemMap.set(`${r.id_teknisi}|${r.work_date}`, {
          shift_code: normalizeShiftCode(r.shift_code),
          ot_hours: Number(r.ot_hours || 0),
          ot_start: String(r.ot_start || ''),
          ot_end: String(r.ot_end || ''),
          ot_reason: String(r.ot_reason || ''),
          note: String(r.note || ''),
        });
      }
    }

    const docNo = sched ? String(sched.doc_no) : buildShiftDocNo(weekStart);
    const revSuffix = sched && Number(sched.revision_no || 0) > 0 ? ` (Rev.${sched.revision_no})` : '';
    const statusLabel = sched ? getScheduleStatusMeta(String(sched.status)).label : 'Draft';

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    // =========================================================================
    // SHEET 1: JADWAL SHIFT MINGGUAN
    // =========================================================================
    const ws1 = wb.addWorksheet('Jadwal Shift', {
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    ws1.columns = [
      { key: 'no', width: 5 },
      { key: 'nama', width: 26 },
      { key: 'seksi', width: 18 },
      ...dates.map((_, idx) => ({ key: `d${idx}`, width: 13 })),
      { key: 'ot', width: 11 },
    ];

    ws1.mergeCells('A1:K1');
    ws1.getCell('A1').value = 'PT SUMMA MAKMUR PERSADA — JADWAL SHIFT & OVERTIME MAINTENANCE';
    ws1.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
    ws1.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws1.getRow(1).height = 24;

    ws1.mergeCells('A2:K2');
    ws1.getCell('A2').value = safeExcelText(`Periode: ${formatFullDateId(weekStart)} s/d ${formatFullDateId(weekEnd)}  |  No. Dok: ${docNo}${revSuffix}  |  Status: ${statusLabel}`);
    ws1.getCell('A2').font = { size: 10, color: { argb: 'FF334155' } };
    ws1.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
    ws1.getRow(2).height = 18;

    const headerValues = [
      'No',
      'Nama Personel',
      'Seksi / Bagian',
      ...dates.map((d, idx) => `${DAY_SHORT_ID[idx]}\n${formatShortDateId(d)}`),
      'Total OT\n(Jam)',
    ];
    const headerRow = ws1.getRow(4);
    headerRow.values = headerValues;
    headerRow.height = 30;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF0369A1' } },
        bottom: { style: 'thin', color: { argb: 'FF0369A1' } },
        left: { style: 'thin', color: { argb: 'FF0369A1' } },
        right: { style: 'thin', color: { argb: 'FF0369A1' } },
      };
    });

    const dailyCounts = dates.map(() => ({ S1: 0, S2: 0, S3: 0, OT: 0 }));
    const otRowsList: Array<{
      date: string;
      dayName: string;
      nama: string;
      seksi: string;
      baseShift: string;
      otTime: string;
      otHours: number;
      otReason: string;
      note: string;
    }> = [];

    personnelRows.forEach((p, idx) => {
      let personOt = 0;
      const rowData: (string | number)[] = [
        idx + 1,
        safeExcelText(String(p.nama_karyawan)),
        safeExcelText(String(p.seksi_line || '-')),
      ];

      const cellStyles: Array<{ code: ShiftCode; ot: number }> = [];

      dates.forEach((d, dayIdx) => {
        const entry = itemMap.get(`${p.id_teknisi}|${d}`);
        const code: ShiftCode = dayIdx === 6 ? 'OFF' : (entry?.shift_code ?? 'OFF');
        const ot = Number(entry?.ot_hours || 0);
        personOt += ot;

        if (code === 'S1') dailyCounts[dayIdx].S1 += 1;
        if (code === 'S2') dailyCounts[dayIdx].S2 += 1;
        if (code === 'S3') dailyCounts[dayIdx].S3 += 1;
        if (ot > 0) dailyCounts[dayIdx].OT += 1;

        let display: string = code;
        if (dayIdx === 6) {
          display = ot > 0 ? `OT ${ot}j` : 'OFF';
        } else if (ot > 0) {
          display = `${code} +${ot}j`;
        }
        rowData.push(display);
        cellStyles.push({ code, ot });

        if (ot > 0) {
          const otTime =
            entry?.ot_start && entry?.ot_end
              ? `${entry.ot_start}–${entry.ot_end}`
              : `${ot} jam`;
          otRowsList.push({
            date: d,
            dayName: `${DAY_NAMES_ID[dayIdx]}, ${formatShortDateId(d)}`,
            nama: safeExcelText(String(p.nama_karyawan)),
            seksi: safeExcelText(String(p.seksi_line || '-')),
            baseShift:
              dayIdx === 6
                ? 'Libur (Minggu)'
                : `${code} (${getRegularTimeForDay(code, dayIdx)})`,
            otTime: safeExcelText(otTime),
            otHours: ot,
            otReason: safeExcelText(entry?.ot_reason || '-'),
            note: safeExcelText(entry?.note || '-'),
          });
        }
      });

      rowData.push(personOt > 0 ? personOt : '-');
      const r = ws1.addRow(rowData);
      r.height = 20;
      r.eachCell((cell, colNumber) => {
        cell.font = { size: 10, bold: colNumber >= 4 && colNumber <= 11 };
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber === 2 || colNumber === 3 ? 'left' : 'center',
        };
        if (colNumber >= 4 && colNumber <= 10) {
          const st = cellStyles[colNumber - 4];
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: shiftFillArgb(st.code, st.ot) },
          };
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    });

    // Baris rekap per shift
    const summaryDefs: Array<{ label: string; key: 'S1' | 'S2' | 'S3' | 'OT'; fill: string }> = [
      { label: 'Total Shift 1 (S1)', key: 'S1', fill: 'FFE0F2FE' },
      { label: 'Total Shift 2 (S2)', key: 'S2', fill: 'FFFFEDD5' },
      { label: 'Total Shift 3 (S3)', key: 'S3', fill: 'FFE0E7FF' },
      { label: 'Jumlah Personel OT', key: 'OT', fill: 'FFFEF3C7' },
    ];

    for (const def of summaryDefs) {
      const totalAll = dailyCounts.reduce((acc, c) => acc + c[def.key], 0);
      const r = ws1.addRow([
        '',
        def.label,
        '',
        ...dailyCounts.map((c) => c[def.key]),
        def.key === 'OT' ? otRowsList.reduce((acc, o) => acc + o.otHours, 0) : totalAll,
      ]);
      r.height = 19;
      r.eachCell((cell, col) => {
        cell.font = { size: 9, bold: true };
        cell.alignment = { vertical: 'middle', horizontal: col === 2 ? 'left' : 'center' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.fill } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF94A3B8' } },
          bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    }

    // Legenda jam kerja
    ws1.addRow([]);
    const leg1 = ws1.addRow([
      '',
      'Jam Kerja Senin–Jumat (8 Jam): S1 = 08:00–16:00 | S2 = 16:00–00:00 | S3 = 00:00–08:00',
    ]);
    ws1.mergeCells(`B${leg1.number}:K${leg1.number}`);
    leg1.getCell(2).font = { size: 9, italic: true, color: { argb: 'FF475569' } };

    const leg2 = ws1.addRow([
      '',
      'Jam Kerja Sabtu (5 Jam, Bergeser Rapat): S1 = 08:00–13:00 (Extend +3j → 16:00) | S2 = 13:00–18:00 (Extend +3j → 21:00) | S3 = 18:00–23:00 (Extend +3j → 02:00)',
    ]);
    ws1.mergeCells(`B${leg2.number}:K${leg2.number}`);
    leg2.getCell(2).font = { size: 9, italic: true, color: { argb: 'FF475569' } };

    // 4 Blok Pengesahan
    ws1.addRow([]);
    const sigTitleRow = ws1.addRow([
      '',
      '1. Dibuat Oleh (Staff / Supervisor)',
      '',
      '2. Diperiksa Oleh (Manager Maintenance)',
      '',
      '',
      '3. Disetujui Oleh (Plant Manager)',
      '',
      '',
      '4. Diketahui / Diterima (HRD)',
      '',
    ]);
    ws1.mergeCells(`B${sigTitleRow.number}:C${sigTitleRow.number}`);
    ws1.mergeCells(`D${sigTitleRow.number}:F${sigTitleRow.number}`);
    ws1.mergeCells(`G${sigTitleRow.number}:I${sigTitleRow.number}`);
    ws1.mergeCells(`J${sigTitleRow.number}:K${sigTitleRow.number}`);
    sigTitleRow.eachCell((cell) => {
      cell.font = { bold: true, size: 9 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const sigValRow = ws1.addRow([
      '',
      sched?.submitted_by ? safeExcelText(`${sched.submitted_by}\n${fmtWibStamp(sched.submitted_at)}`) : '(Tanda Tangan)',
      '',
      sched?.checked_by ? safeExcelText(`${sched.checked_by}\n${fmtWibStamp(sched.checked_at)}`) : '(Tanda Tangan)',
      '',
      '',
      sched?.approved_by ? safeExcelText(`${sched.approved_by}\n${fmtWibStamp(sched.approved_at)}`) : '(Tanda Tangan)',
      '',
      '',
      sched?.hrd_receiver_name ? safeExcelText(`Diterima: ${sched.hrd_receiver_name}`) : '(Tanda Tangan Basah HRD)',
      '',
    ]);
    sigValRow.height = 42;
    ws1.mergeCells(`B${sigValRow.number}:C${sigValRow.number}`);
    ws1.mergeCells(`D${sigValRow.number}:F${sigValRow.number}`);
    ws1.mergeCells(`G${sigValRow.number}:I${sigValRow.number}`);
    ws1.mergeCells(`J${sigValRow.number}:K${sigValRow.number}`);
    sigValRow.eachCell((cell) => {
      cell.font = { size: 9 };
      cell.alignment = { horizontal: 'center', vertical: 'bottom', wrapText: true };
    });

    // =========================================================================
    // SHEET 2: LAMPIRAN RENCANA LEMBUR (OT) SABTU & MINGGU
    // =========================================================================
    const ws2 = wb.addWorksheet('Rencana Lembur OT', {
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    ws2.columns = [
      { key: 'no', width: 6 },
      { key: 'hari', width: 20 },
      { key: 'nama', width: 26 },
      { key: 'seksi', width: 18 },
      { key: 'shift', width: 22 },
      { key: 'jam_ot', width: 16 },
      { key: 'durasi', width: 14 },
      { key: 'alasan', width: 26 },
      { key: 'catatan', width: 28 },
    ];

    ws2.mergeCells('A1:I1');
    ws2.getCell('A1').value = safeExcelText(`LAMPIRAN RENCANA LEMBUR (OVERTIME) — ${docNo}${revSuffix}`);
    ws2.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
    ws2.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws2.getRow(1).height = 24;

    ws2.mergeCells('A2:I2');
    ws2.getCell('A2').value = `Periode: ${formatFullDateId(weekStart)} s/d ${formatFullDateId(weekEnd)} | Total Rencana Lembur: ${otRowsList.length} entri (${otRowsList.reduce((a, b) => a + b.otHours, 0)} jam)`;
    ws2.getCell('A2').font = { size: 10, color: { argb: 'FF334155' } };
    ws2.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

    const otHead = ws2.getRow(4);
    otHead.values = [
      'No',
      'Hari / Tanggal',
      'Nama Personel',
      'Seksi / Bagian',
      'Shift Reguler',
      'Jam Lembur (OT)',
      'Durasi OT (Jam)',
      'Keperluan / Alasan',
      'Catatan',
    ];
    otHead.height = 24;
    otHead.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });

    if (otRowsList.length === 0) {
      const emptyRow = ws2.addRow(['', 'Tidak ada rencana overtime pada minggu ini.']);
      ws2.mergeCells(`B${emptyRow.number}:I${emptyRow.number}`);
      emptyRow.getCell(2).font = { italic: true, color: { argb: 'FF64748B' } };
    } else {
      otRowsList.forEach((o, i) => {
        const r = ws2.addRow([
          i + 1,
          o.dayName,
          o.nama,
          o.seksi,
          o.baseShift,
          o.otTime,
          o.otHours,
          o.otReason,
          o.note,
        ]);
        r.eachCell((cell, col) => {
          cell.font = { size: 10, bold: col === 7 };
          cell.alignment = {
            vertical: 'middle',
            horizontal: col === 1 || col === 6 || col === 7 ? 'center' : 'left',
            wrapText: true,
          };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
        });
      });

      const totRow = ws2.addRow([
        '',
        'TOTAL OVERTIME',
        '',
        '',
        '',
        '',
        otRowsList.reduce((a, b) => a + b.otHours, 0),
        '',
        '',
      ]);
      totRow.eachCell((cell, col) => {
        cell.font = { bold: true, size: 10 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.alignment = { horizontal: col === 7 ? 'center' : 'left', vertical: 'middle' };
      });
    }

    const rawBuf = await wb.xlsx.writeBuffer();
    const bytes = new Uint8Array(Buffer.from(rawBuf));
    const wk = String(getIsoWeekNumber(weekStart)).padStart(2, '0');
    const filename = `Jadwal_Shift_Maintenance_W${wk}_${weekStart}.xlsx`;

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor jadwal shift';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
