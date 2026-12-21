import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { loadPmAnalyticsPayload } from '@/app/api/analytics/pm/route';
import { safeExcelText } from '@/lib/pmAnalytics';

function styleHeader(ws: ExcelJS.Worksheet, cols: number) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols } };
}

export async function GET(req: NextRequest) {
  try {
    const loaded = await loadPmAnalyticsPayload(req, { forExport: true });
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
      { header: 'Indikator', key: 'k', width: 36 },
      { header: 'Nilai', key: 'v', width: 22 },
      { header: 'Keterangan', key: 'n', width: 52 },
    ];
    styleHeader(ws1, 3);
    ws1.addRows([
      { k: 'Periode Analisis (Calendar Date WIB)', v: `${d.period.from} s/d ${d.period.to}`, n: `${d.period.days} hari${d.period.isFuturePeriod ? ' (Periode Mendatang)' : ''}` },
      { k: 'PM Terjadwal', v: d.summary.scheduled, n: `${d.summary.machinesCount} mesin terkait` },
      { k: 'PM Jatuh Tempo (<= Hari Ini)', v: d.summary.dueCount, n: 'Denominator resmi PM Compliance' },
      { k: 'PM Selesai Total', v: d.summary.completed, n: `Tepat waktu: ${d.summary.completedOnTime}, Terlambat: ${d.summary.completedLate}` },
      { k: 'PM Terlambat Aktif (Overdue)', v: d.summary.overdue, n: `${d.summary.overdueMachines} mesin terdampak` },
      { k: 'PM Completion Rate (%)', v: d.summary.completionRatePct ?? 'N/A', n: 'Completed / Scheduled x 100%' },
      { k: 'PM Compliance (%)', v: d.summary.compliancePct ?? 'N/A', n: d.summary.dueCount > 0 ? 'Completed On Time (Due) / Due x 100%' : 'Belum ada pekerjaan jatuh tempo' },
      { k: 'Estimasi Beban Kerja (Man-Hours)', v: d.summary.estimatedManHours, n: 'Durasi estimasi x jumlah personel' },
      { k: 'Temuan NG', v: d.inspection.ngCount, n: `Open: ${d.ngMonitoring.openFindings}, SPK Dibuat: ${d.ngMonitoring.spkCreated}, Selesai: ${d.ngMonitoring.verifiedClosed}` },
      { k: 'Pengukuran Prediktif (PdM) Terisi', v: d.inspection.predictiveFilled, n: `Dari ${d.inspection.predictiveScheduled} task prediktif terjadwal` },
    ]);

    // 2. PM Schedule vs Actual
    const ws2 = wb.addWorksheet('PM Schedule vs Actual');
    ws2.columns = [
      { header: 'Periode / Tanggal', key: 'bucket', width: 18 },
      { header: 'Terjadwal', key: 'scheduled', width: 14 },
      { header: 'Selesai Tepat Waktu', key: 'onTime', width: 20 },
      { header: 'Selesai Terlambat', key: 'late', width: 18 },
      { header: 'Overdue', key: 'overdue', width: 12 },
      { header: 'Estimasi Man-Hours', key: 'mh', width: 20 },
    ];
    styleHeader(ws2, 6);
    for (const s of d.series) {
      ws2.addRow({
        bucket: safeExcelText(s.bucket),
        scheduled: s.scheduled,
        onTime: s.completedOnTime,
        late: s.completedLate,
        overdue: s.overdue,
        mh: s.estimatedManHours,
      });
    }

    // 3. Equipment Compliance
    const ws3 = wb.addWorksheet('Equipment Compliance');
    ws3.columns = [
      { header: 'Kode Mesin', key: 'kode', width: 14 },
      { header: 'Nama Mesin', key: 'eq', width: 28 },
      { header: 'Grup', key: 'grp', width: 22 },
      { header: 'Terjadwal', key: 'sch', width: 12 },
      { header: 'Jatuh Tempo', key: 'due', width: 14 },
      { header: 'Selesai Tepat Waktu', key: 'ot', width: 20 },
      { header: 'Overdue', key: 'ov', width: 12 },
      { header: 'Temuan NG', key: 'ng', width: 12 },
      { header: 'Compliance (%)', key: 'cmp', width: 16 },
    ];
    styleHeader(ws3, 9);
    for (const e of d.equipmentCompliance) {
      ws3.addRow({
        kode: safeExcelText(e.kode_equipment),
        eq: safeExcelText(e.equipment),
        grp: safeExcelText(e.grup_equipment),
        sch: e.scheduled,
        due: e.due,
        ot: e.completedOnTime,
        ov: e.overdue,
        ng: e.ngCount,
        cmp: e.compliancePct ?? 'N/A',
      });
    }

    // 4. Technician Workload
    const ws4 = wb.addWorksheet('Technician Workload');
    ws4.columns = [
      { header: 'Teknisi', key: 'tech', width: 22 },
      { header: 'Seksi', key: 'sec', width: 18 },
      { header: 'Shift Terjadwal', key: 'sh', width: 16 },
      { header: 'Assigned PM', key: 'asgn', width: 14 },
      { header: 'Completed PM', key: 'comp', width: 14 },
      { header: 'Overdue PM', key: 'ov', width: 12 },
      { header: 'Est. Durasi (Jam)', key: 'dh', width: 18 },
      { header: 'Est. Man-Hours', key: 'mh', width: 16 },
      { header: 'Available PM Hours', key: 'av', width: 18 },
      { header: 'Workload (%)', key: 'wl', width: 14 },
    ];
    styleHeader(ws4, 10);
    for (const t of d.technicianWorkload) {
      ws4.addRow({
        tech: safeExcelText(t.technician),
        sec: safeExcelText(t.section),
        sh: safeExcelText(t.shiftLabel),
        asgn: t.assignedPm,
        comp: t.completedPm,
        ov: t.overduePm,
        dh: t.estimatedDurationHours,
        mh: t.estimatedManHours,
        av: t.availablePmHours ?? 'N/A',
        wl: t.workloadPct ?? 'N/A',
      });
    }

    // 5. Overdue Maintenance
    const ws5 = wb.addWorksheet('Overdue Maintenance');
    ws5.columns = [
      { header: 'Tanggal Jatuh Tempo', key: 'date', width: 18 },
      { header: 'Terlambat (Hari)', key: 'days', width: 16 },
      { header: 'Mesin', key: 'eq', width: 24 },
      { header: 'Sub-Equipment', key: 'sub', width: 24 },
      { header: 'Kode Task', key: 'code', width: 20 },
      { header: 'Pekerjaan PM', key: 'task', width: 42 },
      { header: 'Frekuensi', key: 'freq', width: 14 },
      { header: 'PIC', key: 'pic', width: 18 },
      { header: 'Seksi', key: 'sec', width: 16 },
    ];
    styleHeader(ws5, 9);
    for (const o of d.overdueAnalysis.rows) {
      ws5.addRow({
        date: safeExcelText(o.date),
        days: o.overdueDays,
        eq: safeExcelText(o.equipment),
        sub: safeExcelText(o.sub_equipment),
        code: safeExcelText(o.kode_task),
        task: safeExcelText(o.maintenance_task),
        freq: safeExcelText(o.frequency),
        pic: safeExcelText(o.responsible_party || 'Unassigned'),
        sec: safeExcelText(o.section),
      });
    }

    // 6. NG Findings
    const ws6 = wb.addWorksheet('NG Findings');
    ws6.columns = [
      { header: 'Tanggal Temuan', key: 'date', width: 16 },
      { header: 'Mesin', key: 'eq', width: 24 },
      { header: 'Sub-Equipment', key: 'sub', width: 24 },
      { header: 'Kode Task', key: 'code', width: 20 },
      { header: 'Item Inspeksi', key: 'task', width: 38 },
      { header: 'Catatan / Temuan', key: 'note', width: 38 },
      { header: 'PIC', key: 'pic', width: 18 },
      { header: 'No SPK Terkait', key: 'spk', width: 16 },
      { header: 'Status Tindak Lanjut', key: 'st', width: 20 },
      { header: 'Aging (Hari)', key: 'age', width: 14 },
    ];
    styleHeader(ws6, 10);
    for (const n of d.ngMonitoring.rows) {
      ws6.addRow({
        date: safeExcelText(n.date),
        eq: safeExcelText(n.equipment),
        sub: safeExcelText(n.sub_equipment),
        code: safeExcelText(n.kode_task),
        task: safeExcelText(n.maintenance_task),
        note: safeExcelText(n.comment),
        pic: safeExcelText(n.responsible_party),
        spk: n.relatedSpkNo ? `#${n.relatedSpkNo}` : 'Belum ada SPK',
        st: safeExcelText(n.followUpStatus),
        age: n.agingDays ?? '',
      });
    }

    // 7. Predictive Measurement
    const ws7 = wb.addWorksheet('Predictive Measurement');
    ws7.columns = [
      { header: 'Tanggal', key: 'date', width: 14 },
      { header: 'Mesin', key: 'eq', width: 24 },
      { header: 'Sub-Equipment', key: 'sub', width: 24 },
      { header: 'Kode Task', key: 'code', width: 20 },
      { header: 'Parameter', key: 'param', width: 24 },
      { header: 'Nilai Aktual', key: 'val', width: 14 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'Min', key: 'min', width: 10 },
      { header: 'Warning', key: 'warn', width: 10 },
      { header: 'Max', key: 'max', width: 10 },
      { header: 'Status Evaluasi', key: 'eval', width: 16 },
      { header: 'Teknisi', key: 'tech', width: 18 },
    ];
    styleHeader(ws7, 12);
    for (const p of d.predictive.readings) {
      ws7.addRow({
        date: safeExcelText(p.date),
        eq: safeExcelText(p.equipment),
        sub: safeExcelText(p.sub_equipment),
        code: safeExcelText(p.kode_task),
        param: safeExcelText(p.parameter),
        val: p.value,
        unit: safeExcelText(p.unit),
        min: p.batas_min ?? '',
        warn: p.batas_warning ?? '',
        max: p.batas_max ?? '',
        eval: safeExcelText(p.evalStatus),
        tech: safeExcelText(p.technician),
      });
    }

    // 8. PM Task Details
    const ws8 = wb.addWorksheet('PM Task Details');
    ws8.columns = [
      { header: 'Tanggal Jadwal', key: 'date', width: 14 },
      { header: 'Kode Task', key: 'code', width: 20 },
      { header: 'Mesin', key: 'eq', width: 24 },
      { header: 'Sub-Equipment', key: 'sub', width: 24 },
      { header: 'Pekerjaan PM', key: 'task', width: 42 },
      { header: 'Frekuensi', key: 'freq', width: 14 },
      { header: 'Durasi (Menit)', key: 'dur', width: 14 },
      { header: 'Personel', key: 'pers', width: 10 },
      { header: 'PIC', key: 'pic', width: 18 },
      { header: 'Status Sistem', key: 'st', width: 18 },
      { header: 'Nilai Ukur', key: 'val', width: 12 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'Hasil Eval', key: 'eval', width: 14 },
    ];
    styleHeader(ws8, 13);
    for (const r of d.details.rows) {
      ws8.addRow({
        date: safeExcelText(r.date),
        code: safeExcelText(r.kode_task),
        eq: safeExcelText(r.equipment),
        sub: safeExcelText(r.sub_equipment),
        task: safeExcelText(r.maintenance_task),
        freq: safeExcelText(r.frequency),
        dur: r.durasi_menit,
        pers: r.jumlah_personel,
        pic: safeExcelText(r.responsible_party || 'Unassigned'),
        st: safeExcelText(r.computedStatus),
        val: r.nilai_aktual ?? '',
        unit: safeExcelText(r.satuan),
        eval: safeExcelText(r.hasil_eval || ''),
      });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const filename = `SUQMA_PM_Analytics_${d.period.from}_${d.period.to}.xlsx`;

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Excel PM Analytics.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
