import { spanMinutes, downtimeMinutes } from '@/lib/spk-time';
import { canViewAllCmms } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { report, productionDay } from '@/lib/availability';
import { buildMaintenanceReportData, parseMaintenanceReportParams } from '@/lib/maintenanceReport';
import { safeExcelText } from '@/lib/pmAnalytics';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

function parseDateParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function fmtDate(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(val);
  }
  return String(val).slice(0, 10);
}

function fmtDateTimeWib(val: unknown): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function isUtilityGroup(groupName: string): boolean {
  const g = groupName.trim().toUpperCase();
  return g === 'UTILITY & KELISTRIKAN' || g.includes('UTILITY') || g.includes('KELISTRIKAN');
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const type = (q.get('type') || 'handover').trim().toLowerCase();
    const isAdmin = canViewAllCmms(user.role_akses);
    const today = getTodayWib();

    const wb = new ExcelJS.Workbook();
    let filename = `SUQMA_Laporan_${today}.xlsx`;

    if (type === 'maintenance') {
      const filter = parseMaintenanceReportParams(q);
      const data = await buildMaintenanceReportData(
        filter,
        {
          id_teknisi: Number(user.id_teknisi),
          nama_panggilan: String(user.nama_panggilan || ''),
          nama_karyawan: String(user.nama_karyawan || ''),
          role_akses: String(user.role_akses || ''),
          is_system_admin: Boolean(user.is_system_admin),
        },
        { exportAll: true }
      );
      if ('error' in data) {
        return NextResponse.json({ error: data.error }, { status: data.status });
      }

      const fmtDur = (ms: number | null) => {
        if (ms === null || !Number.isFinite(ms)) return "N/A";
        const totalMin = Math.round(ms / 60000);
        const h = Math.floor(totalMin / 60);
        const m = totalMin % 60;
        return h > 0 ? `${h}j ${m}m` : `${m}m`;
      };
      const fmtMin = (min: number | null) => {
        if (min === null || !Number.isFinite(min)) return "—";
        const h = Math.floor(min / 60);
        const m = min % 60;
        return h > 0 ? `${h}j ${m}m` : `${m}m`;
      };
      const fmtHours = (ms: number | null) => {
        if (ms === null || !Number.isFinite(ms)) return "N/A";
        return Number((ms / 3600000).toFixed(2));
      };
      const styleHeader = (ws: ExcelJS.Worksheet) => {
        const row = ws.getRow(1);
        row.font = { bold: true, color: { argb: "FFFFFFFF" } };
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
        row.alignment = { vertical: "middle", horizontal: "left" };
        row.height = 24;
      };

      filename = `SUQMA_Laporan_Maintenance_${data.period.from}_${data.period.to}.xlsx`;

      // 01 - Executive Summary
      const ws1 = wb.addWorksheet("01 - Executive Summary");
      ws1.columns = [
        { header: "Metrik / Informasi", key: "metric", width: 34 },
        { header: "Nilai", key: "value", width: 26 },
        { header: "Keterangan", key: "note", width: 48 },
      ];
      styleHeader(ws1);
      ws1.addRows([
        { metric: "Periode Laporan", value: `${data.period.from} s/d ${data.period.to}`, note: "Hari produksi 08:00 WIB - <08:00 WIB hari berikutnya (Asia/Jakarta)" },
        { metric: "Filter Equipment", value: data.filters.equipment || "Semua Mesin", note: "" },
        { metric: "Filter Shift", value: data.filters.shift === "0" ? "Semua Shift" : `Shift ${data.filters.shift}`, note: "" },
        { metric: "Dicetak Oleh / Waktu", value: safeExcelText(user.nama_karyawan || user.nama_panggilan), note: fmtDateTimeWib(data.generatedAt) + " WIB" },
        { metric: "Total SPK", value: data.kpi.totalSpk, note: "Jumlah SPK corrective pada periode terpilih" },
        { metric: "SPK Selesai (Closed)", value: data.kpi.spkCompleted, note: "Status selesai pada akhir periode terpilih" },
        { metric: "Backlog SPK (Open + Pending Part)", value: data.kpi.backlogSpk, note: `Termasuk SPK lintas periode (+ ${data.kpi.inProgressSpk} In Progress terpisah)` },
        { metric: "PM Completion", value: data.kpi.pmCompletionPct !== null ? `${data.kpi.pmCompleted}/${data.kpi.pmScheduled} (${data.kpi.pmCompletionPct}%)` : `${data.kpi.pmCompleted}/${data.kpi.pmScheduled}`, note: data.kpi.pmCarryoverExecuted > 0 ? `PM NG yang sudah diperiksa tetap dihitung Complete (+ ${data.kpi.pmCarryoverExecuted} realisasi PM susulan tereksekusi di periode ini)` : "PM NG yang sudah diperiksa tetap dihitung Complete" },
        { metric: "Total Downtime", value: fmtDur(data.kpi.totalDowntimeMs), note: data.availabilityUnavailable ? "Data availability tidak tersedia" : "Interval stop tumpang tindih sudah digabung & dipotong ke periode" },
        { metric: "Availability (%)", value: data.kpi.availabilityPct !== null ? `${data.kpi.availabilityPct}%` : "N/A", note: `Target Availability: ${data.availabilityTargetPct}%` },
        { metric: "Rata-rata MTTR (Jam)", value: fmtHours(data.kpi.mttrMs), note: "Mean Time To Repair (episode gangguan selesai)" },
        { metric: "Rata-rata MTBF (Jam)", value: fmtHours(data.kpi.mtbfMs), note: "Mean Time Between Failures (rumus Analisis Availability)" },
      ]);

      // 02 - Aktivitas SPK
      const ws2 = wb.addWorksheet("02 - Aktivitas SPK");
      ws2.columns = [
        { header: "No.", key: "no", width: 6 },
        { header: "No. SPK", key: "no_spk", width: 12 },
        { header: "Equipment / Mesin", key: "equipment", width: 22 },
        { header: "Sub Equipment", key: "sub_equipment", width: 22 },
        { header: "Masalah / Problem", key: "masalah", width: 34 },
        { header: "Shift", key: "shift", width: 8 },
        { header: "Perbaikan / Corrective Action", key: "action", width: 34 },
        { header: "Sparepart Dipakai", key: "sparepart", width: 26 },
        { header: "PIC / Eksekutor", key: "teknisi", width: 20 },
        { header: "Jam Mulai Perbaikan (WIB)", key: "start_perbaikan", width: 22 },
        { header: "Jam Selesai Perbaikan (WIB)", key: "selesai_perbaikan", width: 22 },
        { header: "Durasi Perbaikan", key: "repair_dur", width: 16 },
        { header: "Downtime Mesin", key: "downtime", width: 16 },
        { header: "Next Improvement", key: "next_improvement", width: 34 },
        { header: "Diperbarui Oleh", key: "ni_by", width: 18 },
        { header: "Waktu Update", key: "ni_at", width: 20 },
      ];
      styleHeader(ws2);
      data.spkActivities.rows.forEach((r, idx) => {
        ws2.addRow({
          no: idx + 1,
          no_spk: `#${r.no_spk}`,
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          masalah: safeExcelText(r.masalah),
          shift: r.shift,
          action: safeExcelText(r.action),
          sparepart: safeExcelText(r.sparepart_dipakai || "—"),
          teknisi: safeExcelText(r.teknisi),
          start_perbaikan: fmtDateTimeWib(r.start_perbaikan) || "—",
          selesai_perbaikan: fmtDateTimeWib(r.selesai_perbaikan) || "—",
          repair_dur: fmtMin(r.repair_minutes),
          downtime: r.downtime_minutes !== null ? fmtMin(r.downtime_minutes) + (r.downtime_ongoing ? " (aktif)" : "") : "—",
          next_improvement: safeExcelText(r.next_improvement),
          ni_by: safeExcelText(r.next_improvement_updated_by || ""),
          ni_at: fmtDateTimeWib(r.next_improvement_updated_at),
        });
      });

      // 03 - Backlog SPK
      const ws3 = wb.addWorksheet("03 - Backlog SPK");
      ws3.columns = [
        { header: "No.", key: "no", width: 6 },
        { header: "Kategori", key: "group", width: 16 },
        { header: "Nomor SPK", key: "no_spk", width: 12 },
        { header: "Tanggal Kejadian", key: "tanggal", width: 16 },
        { header: "Equipment", key: "equipment", width: 22 },
        { header: "Sub Equipment", key: "sub_equipment", width: 22 },
        { header: "Masalah", key: "masalah", width: 34 },
        { header: "Shift", key: "shift", width: 8 },
        { header: "PIC", key: "teknisi", width: 20 },
        { header: "Aging (Jam)", key: "aging", width: 14 },
        { header: "Status Akhir Periode", key: "status", width: 18 },
        { header: "Sparepart Ditunggu", key: "waiting_part", width: 26 },
        { header: "Tindak Lanjut", key: "follow_up", width: 32 },
      ];
      styleHeader(ws3);
      [
        ...data.backlog.pendingRows.map((r) => ({ ...r, grp: "Backlog" })),
        ...data.backlog.inProgressRows.map((r) => ({ ...r, grp: "In Progress" })),
      ].forEach((r, idx) => {
        ws3.addRow({
          no: idx + 1,
          group: r.grp,
          no_spk: `#${r.no_spk}`,
          tanggal: `${r.tanggal} ${r.jam_kejadian || ""}`.trim(),
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          masalah: safeExcelText(r.masalah),
          shift: r.shift,
          teknisi: safeExcelText(r.teknisi),
          aging: r.aging_hours,
          status: r.status_at_period_end,
          waiting_part: safeExcelText(r.waiting_part),
          follow_up: safeExcelText(r.follow_up),
        });
      });

      // 04 - Realisasi PM
      const ws4 = wb.addWorksheet("04 - Realisasi PM");
      ws4.columns = [
        { header: "No.", key: "no", width: 6 },
        { header: "Tanggal", key: "date", width: 14 },
        { header: "Equipment", key: "equipment", width: 22 },
        { header: "Sub Equipment", key: "sub_equipment", width: 20 },
        { header: "Kode Task", key: "kode_task", width: 16 },
        { header: "Task", key: "task", width: 36 },
        { header: "Hasil Inspeksi / Pengukuran", key: "result", width: 28 },
        { header: "Kategori Hasil", key: "result_cat", width: 14 },
        { header: "Eksekutor Aktual", key: "executor", width: 20 },
        { header: "Status Pekerjaan", key: "status", width: 14 },
        { header: "Detail Multi-Point / Catatan", key: "detail", width: 38 },
      ];
      styleHeader(ws4);
      data.pmRealization.rows.forEach((r, idx) => {
        const mpDetail = r.measurements.length
          ? r.measurements
              .map((m) => `${m.point_name}: ${m.is_na ? `N/A (${m.na_reason || "-"})` : `${m.value ?? "-"} ${m.unit}`.trim()} [${m.eval_status}]`)
              .join("; ")
          : r.comment;
        ws4.addRow({
          no: idx + 1,
          date: r.date,
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          kode_task: safeExcelText(r.kode_task),
          task: safeExcelText(r.maintenance_task),
          result: safeExcelText(r.result_display),
          result_cat: r.inspection_result,
          executor: safeExcelText(r.executor),
          status: r.completion_label,
          detail: safeExcelText(mpDetail),
        });
      });

      // 05 - Downtime
      const ws5 = wb.addWorksheet("05 - Downtime");
      ws5.columns = [
        { header: "No.", key: "no", width: 6 },
        { header: "Equipment / Mesin", key: "machine", width: 26 },
        { header: "Grup", key: "grup", width: 22 },
        { header: "Total Downtime", key: "dur", width: 18 },
        { header: "Downtime (Jam)", key: "hours", width: 16 },
        { header: "Jumlah Breakdown", key: "breakdowns", width: 18 },
        { header: "Kontribusi Downtime (%)", key: "contrib", width: 22 },
      ];
      styleHeader(ws5);
      data.charts.downtimeByEquipment.forEach((r, idx) => {
        ws5.addRow({
          no: idx + 1,
          machine: safeExcelText(r.machine),
          grup: safeExcelText(r.grup_equipment),
          dur: fmtDur(r.downMs),
          hours: fmtHours(r.downMs),
          breakdowns: r.breakdownCount,
          contrib: r.contributionPct,
        });
      });

      // 06 - MTTR & MTBF
      const ws6 = wb.addWorksheet("06 - MTTR & MTBF");
      ws6.columns = [
        { header: "No.", key: "no", width: 6 },
        { header: "Equipment / Mesin", key: "machine", width: 26 },
        { header: "Episode Gangguan", key: "failures", width: 18 },
        { header: "Episode Selesai", key: "resolved", width: 16 },
        { header: "MTTR (Jam)", key: "mttr_h", width: 14 },
        { header: "MTBF (Jam)", key: "mtbf_h", width: 14 },
      ];
      styleHeader(ws6);
      data.charts.mttrMtbfByEquipment.forEach((r, idx) => {
        ws6.addRow({
          no: idx + 1,
          machine: safeExcelText(r.machine),
          failures: r.breakdownCount,
          resolved: r.resolvedBreakdownCount,
          mttr_h: fmtHours(r.mttrMs),
          mtbf_h: fmtHours(r.mtbfMs),
        });
      });

      // 07 - Availability
      const ws7 = wb.addWorksheet("07 - Availability");
      ws7.columns = [
        { header: "Bagian", key: "section", width: 20 },
        { header: "Tanggal / Equipment", key: "label", width: 26 },
        { header: "Available Time (Jam)", key: "avail_h", width: 20 },
        { header: "Downtime (Jam)", key: "down_h", width: 16 },
        { header: "Availability (%)", key: "pct", width: 16 },
        { header: "Target (%)", key: "target", width: 12 },
      ];
      styleHeader(ws7);
      data.charts.dailyAvailabilityTrend.forEach((d) => {
        ws7.addRow({
          section: "Tren Harian",
          label: d.day,
          avail_h: fmtHours(d.availableMs),
          down_h: fmtHours(d.downMs),
          pct: d.value !== null ? Number(d.value.toFixed(2)) : "N/A",
          target: data.availabilityTargetPct,
        });
      });
      data.charts.availabilityByEquipment.forEach((m) => {
        ws7.addRow({
          section: "Per Equipment",
          label: safeExcelText(m.machine),
          avail_h: fmtHours(m.availableMs),
          down_h: fmtHours(m.downMs),
          pct: m.availabilityPct !== null ? m.availabilityPct : "N/A",
          target: data.availabilityTargetPct,
        });
      });

      const buffer = await wb.xlsx.writeBuffer();
      return new NextResponse(Buffer.from(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (type === 'handover') {
      filename = `SUQMA_Serah_Terima_Shift_${today}.xlsx`;
      const [stopped, unassigned, pending] = await Promise.all([
        sql`
          SELECT no_spk, equipment, sub_equipment, stop_at, masalah, teknisi, action, status
          FROM spk_corrective
          WHERE stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP)
            AND UPPER(TRIM(status)) <> 'CLOSED'
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY stop_at ASC
        `,
        sql`
          SELECT no_spk, tanggal, jam_kejadian, shift, equipment, sub_equipment, kondisi_mesin_saat_lapor, masalah
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) = 'OPEN' AND NULLIF(TRIM(teknisi), '') IS NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY no_spk DESC
        `,
        sql`
          SELECT no_spk, tanggal, equipment, sub_equipment, teknisi, sparepart_dipakai, action, status
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) <> 'CLOSED'
            AND (UPPER(TRIM(status)) = 'PENDING PART' OR UPPER(TRIM(COALESCE(apakah_menunggu_part, 'T'))) = 'Y')
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
          ORDER BY no_spk DESC
        `,
      ]);

      const ws1 = wb.addWorksheet('Mesin Masih Stop');
      ws1.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Mulai Stop (WIB)', key: 'stop_at', width: 20 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Masalah', key: 'masalah', width: 35 },
        { header: 'Tindakan Terakhir', key: 'action', width: 35 },
      ];
      stopped.forEach((r) =>
        ws1.addRow({
          no_spk: r.no_spk,
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          stop_at: fmtDateTimeWib(r.stop_at),
          teknisi: safeExcelText(r.teknisi || '-'),
          masalah: safeExcelText(r.masalah),
          action: safeExcelText(r.action),
        })
      );

      const ws2 = wb.addWorksheet('SPK Tanpa PIC');
      ws2.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Jam', key: 'jam_kejadian', width: 10 },
        { header: 'Shift', key: 'shift', width: 10 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kondisi', key: 'kondisi_mesin_saat_lapor', width: 24 },
        { header: 'Masalah', key: 'masalah', width: 35 },
      ];
      unassigned.forEach((r) =>
        ws2.addRow({
          no_spk: r.no_spk,
          tanggal: fmtDate(r.tanggal),
          jam_kejadian: safeExcelText(r.jam_kejadian),
          shift: safeExcelText(r.shift),
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          kondisi_mesin_saat_lapor: safeExcelText(r.kondisi_mesin_saat_lapor),
          masalah: safeExcelText(r.masalah),
        })
      );

      const ws3 = wb.addWorksheet('Pending Part');
      ws3.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Sparepart', key: 'sparepart_dipakai', width: 24 },
        { header: 'Tindakan / Tindak Lanjut', key: 'action', width: 35 },
        { header: 'Status', key: 'status', width: 16 },
      ];
      pending.forEach((r) =>
        ws3.addRow({
          no_spk: r.no_spk,
          tanggal: fmtDate(r.tanggal),
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          teknisi: safeExcelText(r.teknisi),
          sparepart_dipakai: safeExcelText(r.sparepart_dipakai),
          action: safeExcelText(r.action),
          status: safeExcelText(r.status),
        })
      );
    } else if (type === 'spk') {
      const fromDate = parseDateParam(q.get('from'));
      const toDate = parseDateParam(q.get('to'));
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
      filename = `SUQMA_Rekap_SPK_${fromDate || 'all'}_${toDate || today}.xlsx`;

      const rows = await sql`
        SELECT
          no_spk, tanggal, jam_kejadian, shift, grup_equipment, equipment, sub_equipment,
          kondisi_mesin_saat_lapor, masalah, teknisi, action, sparepart_dipakai,
          status, timestamp_input, stop_at, ready_at, start_perbaikan, selesai_perbaikan
        FROM spk_corrective
        WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          AND (${status} = 'ALL' OR UPPER(TRIM(status)) = ${status})
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (
            ${scope} = 'ALL'
            OR (${scope} = 'UTILITY' AND UPPER(COALESCE(grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)')
            OR (${scope} = 'PRODUCTION' AND NOT (UPPER(COALESCE(grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)'))
          )
          AND (
            ${isAdmin}
            OR NULLIF(TRIM(teknisi), '') IS NULL
            OR EXISTS (
              SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
              WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
            )
          )
        ORDER BY no_spk DESC
        LIMIT 5000
      `;

      const ws = wb.addWorksheet('Rekap SPK');
      ws.columns = [
        { header: 'No SPK', key: 'no_spk', width: 10 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Jam kejadian (WIB)', key: 'jam_kejadian', width: 10 },
        { header: 'Shift', key: 'shift', width: 10 },
        { header: 'Grup', key: 'grup_equipment', width: 20 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kondisi', key: 'kondisi_mesin_saat_lapor', width: 24 },
        { header: 'Masalah', key: 'masalah', width: 32 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Tindakan', key: 'action', width: 32 },
        { header: 'Sparepart', key: 'sparepart_dipakai', width: 22 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Laporan diterima (WIB)', key: 'timestamp_input', width: 23 },
        { header: 'Mesin stop (WIB)', key: 'stop_at', width: 23 },
        { header: 'Siap produksi (WIB)', key: 'ready_at', width: 23 },
        { header: 'Mulai perbaikan (WIB)', key: 'start_perbaikan', width: 23 },
        { header: 'Selesai perbaikan (WIB)', key: 'selesai_perbaikan', width: 23 },
        { header: 'Durasi perbaikan (menit)', key: 'repair', width: 22 },
        { header: 'Downtime tiket (Menit)', key: 'total_downtime_menit', width: 18 },
      ];
      rows.forEach((r) =>
        ws.addRow({
          no_spk: r.no_spk,
          tanggal: fmtDate(r.tanggal),
          jam_kejadian: safeExcelText(r.jam_kejadian),
          shift: safeExcelText(r.shift),
          grup_equipment: safeExcelText(r.grup_equipment),
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          kondisi_mesin_saat_lapor: safeExcelText(r.kondisi_mesin_saat_lapor),
          masalah: safeExcelText(r.masalah),
          teknisi: safeExcelText(r.teknisi),
          action: safeExcelText(r.action),
          sparepart_dipakai: safeExcelText(r.sparepart_dipakai),
          status: safeExcelText(r.status),
          timestamp_input: fmtDateTimeWib(r.timestamp_input),
          stop_at: fmtDateTimeWib(r.stop_at),
          ready_at: fmtDateTimeWib(r.ready_at),
          start_perbaikan: fmtDateTimeWib(r.start_perbaikan),
          selesai_perbaikan: fmtDateTimeWib(r.selesai_perbaikan),
          repair: spanMinutes(r.start_perbaikan, r.selesai_perbaikan),
          total_downtime_menit: downtimeMinutes(r),
        })
      );
    } else if (type === 'pm') {
      const fromDate = parseDateParam(q.get('from')) || today;
      const toDate = parseDateParam(q.get('to')) || fromDate;
      const freq = (q.get('freq') || 'ALL').trim().toUpperCase();
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const requestedPic = (q.get('pic') || 'ALL').trim();
      const effectivePic = isAdmin ? requestedPic : user.nama_panggilan;
      filename = `SUQMA_Realisasi_PM_${fromDate}_${toDate}.xlsx`;

      const rows = await sql`
        SELECT
          id_jadwal, date, week_no, kode_equipment, equipment, sub_equipment, kode_task,
          maintenance_task, frequency, responsible_party, status,
          executed_at, executed_by, nilai_aktual, satuan_aktual, hasil_eval
        FROM jadwal_pm
        WHERE date >= ${fromDate}::date
          AND date <= ${toDate}::date
          AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(jadwal_pm.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${freq} = 'ALL'
            OR (${freq} = 'NON_HARIAN' AND LOWER(frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(frequency) = 'harian')
            OR UPPER(frequency) = ${freq}
          )
          AND (
            ${status} = 'ALL'
            OR (${status} = 'OPEN' AND LOWER(COALESCE(status, 'open')) = 'open')
            OR (${status} = 'DONE' AND LOWER(COALESCE(status, 'open')) <> 'open')
            OR (${status} = 'NG' AND (UPPER(COALESCE(status, '')) LIKE '%NG%' OR UPPER(COALESCE(hasil_eval, '')) = 'NG'))
            OR UPPER(COALESCE(status, '')) = ${status}
          )
        ORDER BY date ASC, kode_equipment ASC, kode_task ASC
        LIMIT 5000
      `;

      const jadwalIds = rows.map((r) => Number(r.id_jadwal)).filter((n) => Number.isFinite(n));
      const mpMap = new Map<number, string[]>();
      if (jadwalIds.length > 0) {
        const mpRows = await sql`
          SELECT id_jadwal, point_label, point_key, nilai_aktual, satuan, is_na, na_reason, hasil_eval
          FROM jadwal_pm_measurements
          WHERE id_jadwal = ANY(${jadwalIds}::bigint[])
          ORDER BY id_jadwal ASC, id_measurement ASC
        `.catch(() => []);
        for (const m of mpRows) {
          const jid = Number(m.id_jadwal);
          const lbl = String(m.point_label || m.point_key || '');
          const ev = String(m.hasil_eval || '').toUpperCase();
          const valText = m.is_na
            ? `N/A (${m.na_reason || '-'})`
            : `${m.nilai_aktual ?? '-'} ${m.satuan || ''}`.trim() + (ev && ev !== 'INFO' ? ` [${ev}]` : '');
          const arr = mpMap.get(jid) || [];
          arr.push(`${lbl}: ${valText}`);
          mpMap.set(jid, arr);
        }
      }

      const ws = wb.addWorksheet('Realisasi PM');
      ws.columns = [
        { header: 'Tanggal', key: 'date', width: 14 },
        { header: 'Week', key: 'week_no', width: 12 },
        { header: 'Kode Mesin', key: 'kode_equipment', width: 14 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kode Task', key: 'kode_task', width: 18 },
        { header: 'Aktivitas PM', key: 'maintenance_task', width: 38 },
        { header: 'Frekuensi', key: 'frequency', width: 14 },
        { header: 'PIC', key: 'responsible_party', width: 16 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Waktu Eksekusi (WIB)', key: 'executed_at', width: 20 },
        { header: 'Dieksekusi Oleh', key: 'executed_by', width: 18 },
        { header: 'Nilai Aktual', key: 'nilai_aktual', width: 14 },
        { header: 'Satuan', key: 'satuan_aktual', width: 12 },
        { header: 'Evaluasi', key: 'hasil_eval', width: 14 },
        { header: 'Klasifikasi', key: 'klasifikasi', width: 14 },
        { header: 'Detail Multi-Point', key: 'detail_multipoint', width: 48 },
      ];
      rows.forEach((r) => {
        const stUpper = String(r.status || 'Open').trim().toUpperCase();
        const evUpper = String(r.hasil_eval || '').trim().toUpperCase();
        const klasifikasi = stUpper.includes('NG') || evUpper === 'NG' ? 'NG' : stUpper === 'OPEN' ? 'Open' : 'OK';
        const details = mpMap.get(Number(r.id_jadwal)) || [];
        ws.addRow({
          date: fmtDate(r.date),
          week_no: safeExcelText(r.week_no),
          kode_equipment: safeExcelText(r.kode_equipment),
          equipment: safeExcelText(r.equipment),
          sub_equipment: safeExcelText(r.sub_equipment),
          kode_task: safeExcelText(r.kode_task),
          maintenance_task: safeExcelText(r.maintenance_task),
          frequency: safeExcelText(r.frequency),
          responsible_party: safeExcelText(r.responsible_party),
          status: safeExcelText(r.status),
          executed_at: fmtDateTimeWib(r.executed_at),
          executed_by: safeExcelText(r.executed_by),
          nilai_aktual: r.nilai_aktual,
          satuan_aktual: safeExcelText(r.satuan_aktual),
          hasil_eval: safeExcelText(r.hasil_eval),
          klasifikasi,
          detail_multipoint: safeExcelText(details.join('; ')),
        });
      });
    } else if (type === 'availability') {
      await ensureAssetLifecycleColumns();
      const days = [1, 7, 30].includes(Number(q.get('days'))) ? Number(q.get('days')) : 7;
      const shift = [0, 1, 2, 3].includes(Number(q.get('shift'))) ? Number(q.get('shift')) : 0;
      const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
      filename = `SUQMA_Availability_${scope}_${days}Hari_${today}.xlsx`;

      const now = Date.now();
      const fromIso = new Date(productionDay(now) - (Math.max(7, days) - 1) * 86400000).toISOString();

      const [masterRows, rows, tracking] = await Promise.all([
        sql`
          SELECT
            UPPER(TRIM(equipment)) AS machine,
            MAX(COALESCE(NULLIF(TRIM(grup_equipment), ''), '')) AS grup_equipment,
            MAX(active_since)::text AS active_since
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(equipment), '') IS NOT NULL
            AND UPPER(TRIM(COALESCE(status_aset, 'ACTIVE'))) = 'ACTIVE'
          GROUP BY UPPER(TRIM(equipment))
          ORDER BY 1
        `,
        sql`
          SELECT
            UPPER(TRIM(equipment)) AS machine, no_spk, stop_at, ready_at,
            UPPER(TRIM(status)) <> 'CLOSED' AS active
          FROM spk_corrective
          WHERE stop_at IS NOT NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (
              (ready_at IS NULL AND UPPER(TRIM(status)) <> 'CLOSED')
              OR ready_at >= ${fromIso}::timestamptz
              OR UPPER(TRIM(status)) <> 'CLOSED'
            )
        `,
        sql`SELECT started_at FROM availability_tracking WHERE singleton LIMIT 1`,
      ]);

      const scopedRows = masterRows.filter((r) => {
        const grp = String(r.grup_equipment || '');
        if (scope === 'UTILITY') return isUtilityGroup(grp);
        if (scope === 'PRODUCTION') return !isUtilityGroup(grp);
        return true;
      });
      const scopedMachines = scopedRows.map((r) => String(r.machine));
      const machineSince: Record<string, number> = {};
      for (const r of scopedRows) {
        if (r.active_since) {
          const ymd = String(r.active_since).slice(0, 10);
          const ms = Date.parse(`${ymd}T08:00:00+07:00`);
          if (Number.isFinite(ms)) {
            machineSince[String(r.machine)] = ms;
          }
        }
      }

      const allowed = new Set(scopedMachines);
      const events = rows
        .filter((r) => allowed.has(String(r.machine)) && (Boolean(r.ready_at) || Boolean(r.active)))
        .map((r) => ({
          machine: String(r.machine),
          ticket: String(r.no_spk),
          start: new Date(r.stop_at).getTime(),
          end: r.ready_at ? new Date(r.ready_at).getTime() : null,
          active: Boolean(r.active),
        }));

      const sinceMs = tracking[0]?.started_at ? new Date(tracking[0].started_at).getTime() : now;
      const res = report(scopedMachines, events, days, now, sinceMs, shift, machineSince);

      const ws1 = wb.addWorksheet('Tren Availability');
      ws1.columns = [
        { header: 'Tanggal Produksi', key: 'day', width: 18 },
        { header: 'Availability (%)', key: 'value', width: 18 },
      ];
      res.trend.forEach((t) =>
        ws1.addRow({ day: safeExcelText(t.day), value: t.value === null ? 'Belum ada data' : Number(t.value.toFixed(2)) })
      );

      const ws2 = wb.addWorksheet('Top Downtime');
      ws2.columns = [
        { header: 'Mesin', key: 'machine', width: 28 },
        { header: 'Downtime (Menit)', key: 'minutes', width: 18 },
      ];
      res.ranking.forEach(([m, ms]) => ws2.addRow({ machine: safeExcelText(m), minutes: Math.round(ms / 60000) }));
    } else {
      return NextResponse.json({ error: 'Tipe ekspor tidak valid.' }, { status: 400 });
    }

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Excel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
