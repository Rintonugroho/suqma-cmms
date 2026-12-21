import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { loadSpkAnalyticsData } from '@/app/api/analytics/spk/route';

/** Cegah Excel Formula Injection pada seluruh teks input pengguna */
function safeCellText(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(',', '');
}

function styleHeaderRow(ws: ExcelJS.Worksheet, colCount: number) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: colCount },
  };
}

export async function GET(req: NextRequest) {
  try {
    const loaded = await loadSpkAnalyticsData(req);
    if (loaded.status !== 200) {
      return NextResponse.json({ error: loaded.error }, { status: loaded.status });
    }

    const d = loaded.data;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    // 1. Executive Summary
    const ws1 = wb.addWorksheet('Executive Summary');
    ws1.columns = [
      { header: 'Indikator', key: 'metric', width: 34 },
      { header: 'Nilai', key: 'value', width: 22 },
      { header: 'Keterangan', key: 'note', width: 48 },
    ];
    styleHeaderRow(ws1, 3);
    ws1.addRows([
      { metric: 'Periode Analisis (Hari Produksi 08:00 WIB)', value: `${d.period.from} s/d ${d.period.to}`, note: `${d.period.days} hari` },
      { metric: 'Total SPK Corrective', value: d.summary.total, note: 'Sesuai filter aktif' },
      { metric: 'Belum Selesai (Open + In Progress + Pending Part)', value: d.summary.openTotal, note: `Open: ${d.summary.open}, In Progress: ${d.summary.inProgress}, Pending Part: ${d.summary.pendingPart}` },
      { metric: 'Selesai (Closed)', value: d.summary.closed, note: `Completion Rate: ${d.summary.completionRatePct ?? 0}%` },
      { metric: 'Total Machine Downtime (Menit)', value: d.summary.totalDowntimeMin, note: 'Interval stop tumpang tindih per mesin sudah digabungkan' },
      { metric: 'Avg Response Time (Menit)', value: d.performance.avgResponseMin ?? 'N/A', note: `${d.performance.responseValidCount} tiket valid (timestamp_input -> start_perbaikan)` },
      { metric: 'Avg Repair Time (Menit)', value: d.performance.avgRepairMin ?? 'N/A', note: `${d.performance.repairValidCount} tiket valid (start_perbaikan -> selesai_perbaikan)` },
      { metric: 'Avg Waiting Part Time (Menit)', value: d.performance.avgWaitingPartMin ?? 'N/A', note: `${d.performance.waitingPartValidCount} tiket valid (riwayat transisi Pending Part)` },
      { metric: 'Avg Completion Time (Menit)', value: d.performance.avgCompletionMin ?? 'N/A', note: `${d.performance.completionValidCount} tiket valid (timestamp_input -> closed_at)` },
      { metric: 'Total Backlog Aktif Saat Ini', value: d.backlogAging.all.total, note: `Tanpa PIC: ${d.backlogAging.all.unassignedCount}, Pending Part: ${d.backlogAging.all.pendingPartCount}` },
    ]);

    // 2. Work Order Details (seluruh data hasil filter, bukan hanya 1 halaman)
    const ws2 = wb.addWorksheet('Work Order Details');
    ws2.columns = [
      { header: 'No SPK', key: 'no_spk', width: 10 },
      { header: 'Tanggal Laporan', key: 'tanggal', width: 15 },
      { header: 'Waktu Lapor (WIB)', key: 'report_at', width: 18 },
      { header: 'Departemen', key: 'departemen', width: 16 },
      { header: 'Shift', key: 'shift', width: 8 },
      { header: 'Grup Equipment', key: 'grup', width: 18 },
      { header: 'Mesin', key: 'equipment', width: 22 },
      { header: 'Sub Equipment', key: 'sub_equipment', width: 22 },
      { header: 'Kondisi Mesin', key: 'kondisi', width: 24 },
      { header: 'Keluhan / Masalah', key: 'masalah', width: 38 },
      { header: 'Kategori Kegagalan', key: 'failure_category', width: 22 },
      { header: 'Root Cause', key: 'root_cause', width: 32 },
      { header: 'Tindakan Perbaikan', key: 'action', width: 36 },
      { header: 'Sparepart Dipakai', key: 'sparepart', width: 26 },
      { header: 'PIC Teknisi', key: 'teknisi', width: 22 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Downtime (Menit)', key: 'downtime_min', width: 16 },
      { header: 'Waktu Closed (WIB)', key: 'closed_at', width: 18 },
      { header: 'Umur Backlog (Menit)', key: 'aging_min', width: 18 },
    ];
    styleHeaderRow(ws2, 19);
    for (const r of d.details.allFilteredRows) {
      ws2.addRow({
        no_spk: r.no_spk,
        tanggal: safeCellText(r.tanggal),
        report_at: formatWibDateTime(r.reportAtIso),
        departemen: safeCellText(r.departemen),
        shift: safeCellText(r.shift),
        grup: safeCellText(r.grup_equipment),
        equipment: safeCellText(r.equipment),
        sub_equipment: safeCellText(r.sub_equipment),
        kondisi: safeCellText(r.kondisi_mesin_saat_lapor),
        masalah: safeCellText(r.masalah),
        failure_category: safeCellText(r.failure_category),
        root_cause: safeCellText(r.root_cause),
        action: safeCellText(r.action),
        sparepart: safeCellText(r.sparepart_dipakai),
        teknisi: safeCellText(r.teknisi || 'Belum ada PIC'),
        status: safeCellText(r.status),
        downtime_min: r.downtimeMin ?? '',
        closed_at: formatWibDateTime(r.closed_at),
        aging_min: r.agingMin ?? '',
      });
    }

    // 3. Machine Analysis
    const ws3 = wb.addWorksheet('Machine Analysis');
    ws3.columns = [
      { header: 'Mesin', key: 'equipment', width: 26 },
      { header: 'Jumlah SPK', key: 'spkCount', width: 14 },
      { header: 'Total Downtime (Menit)', key: 'downtimeMin', width: 22 },
      { header: 'Kontribusi Downtime (%)', key: 'contributionPct', width: 22 },
    ];
    styleHeaderRow(ws3, 4);
    for (const m of [...d.topMachines.all].sort((a, b) => b.downtimeMin - a.downtimeMin)) {
      ws3.addRow({
        equipment: safeCellText(m.equipment),
        spkCount: m.spkCount,
        downtimeMin: m.downtimeMin,
        contributionPct: m.contributionPct,
      });
    }

    // 4. Backlog Aging
    const ws4 = wb.addWorksheet('Backlog Aging');
    ws4.columns = [
      { header: 'Kelompok Umur', key: 'bucket', width: 24 },
      { header: 'Jumlah SPK', key: 'count', width: 14 },
      { header: 'Persentase (%)', key: 'pct', width: 16 },
    ];
    styleHeaderRow(ws4, 3);
    for (const b of d.backlogAging.all.buckets) {
      ws4.addRow({ bucket: b.labelId, count: b.count, pct: b.pct });
    }

    // 5. Technician Performance
    const ws5 = wb.addWorksheet('Technician Performance');
    ws5.columns = [
      { header: 'Teknisi', key: 'name', width: 22 },
      { header: 'Seksi', key: 'section', width: 18 },
      { header: 'Keterlibatan SPK', key: 'assigned', width: 16 },
      { header: 'Mandiri', key: 'individual', width: 10 },
      { header: 'Tim', key: 'team', width: 10 },
      { header: 'Selesai', key: 'completed', width: 10 },
      { header: 'In Progress', key: 'inProgress', width: 12 },
      { header: 'Pending Part', key: 'pendingPart', width: 14 },
      { header: 'Completion Rate (%)', key: 'rate', width: 18 },
      { header: 'Avg Response (Menit)', key: 'resp', width: 20 },
      { header: 'Avg Repair (Menit)', key: 'rep', width: 18 },
    ];
    styleHeaderRow(ws5, 11);
    for (const t of d.technicianPerformance) {
      ws5.addRow({
        name: safeCellText(t.name),
        section: safeCellText(t.section),
        assigned: t.assigned,
        individual: t.individualCount,
        team: t.teamCount,
        completed: t.completed,
        inProgress: t.inProgress,
        pendingPart: t.pendingPart,
        rate: t.completionRatePct,
        resp: t.avgResponseMin ?? 'N/A',
        rep: t.avgRepairMin ?? 'N/A',
      });
    }

    // 6. Repeat Breakdown
    const ws6 = wb.addWorksheet('Repeat Breakdown');
    ws6.columns = [
      { header: 'Mesin', key: 'machine', width: 24 },
      { header: 'Sub Equipment', key: 'subEquipment', width: 24 },
      { header: 'Kategori', key: 'category', width: 26 },
      { header: 'Jumlah Kejadian', key: 'breakdownCount', width: 16 },
      { header: 'Repeat Count', key: 'repeatCount', width: 14 },
      { header: 'Total Downtime (Menit)', key: 'totalDowntimeMin', width: 22 },
      { header: 'Kejadian Terakhir (WIB)', key: 'lastBreakdown', width: 20 },
    ];
    styleHeaderRow(ws6, 7);
    for (const r of d.repeatBreakdowns.rows) {
      ws6.addRow({
        machine: safeCellText(r.machine),
        subEquipment: safeCellText(r.subEquipment),
        category: safeCellText(r.failureCategory),
        breakdownCount: r.breakdownCount,
        repeatCount: r.repeatCount,
        totalDowntimeMin: r.totalDowntimeMin,
        lastBreakdown: formatWibDateTime(r.lastBreakdownAt),
      });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const filename = `SUQMA_SPK_Analytics_${d.period.from}_${d.period.to}.xlsx`;

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Excel SPK Analytics.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
