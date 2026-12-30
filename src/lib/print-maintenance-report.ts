import type { MaintenanceReportPayload } from '@/lib/maintenanceReport';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDur(ms: number | null, lang: 'id' | 'en'): string {
  if (ms === null || !Number.isFinite(ms)) return 'N/A';
  const min = Math.round(ms / 60000);
  if (min <= 0) return '0m';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0 && m > 0) return lang === 'en' ? `${h}h ${m}m` : `${h}j ${m}m`;
  if (h > 0) return lang === 'en' ? `${h}h` : `${h}j`;
  return `${m}m`;
}

function fmtMin(min: number | null, lang: 'id' | 'en'): string {
  if (min === null || !Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0 && m > 0) return lang === 'en' ? `${h}h ${m}m` : `${h}j ${m}m`;
  if (h > 0) return lang === 'en' ? `${h}h` : `${h}j`;
  return `${m}m`;
}

function fmtHrs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'N/A';
  return (ms / 3600000).toFixed(1) + 'j';
}

function fmtAgingCell(hours: number, lang: 'id' | 'en'): string {
  if (hours >= 24) {
    return `${(hours / 24).toFixed(1)}${lang === 'en' ? 'd' : 'hr'}`;
  }
  return `${hours}${lang === 'en' ? 'h' : 'j'}`;
}

function fmtWibTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function buildDowntimeSvg(data: MaintenanceReportPayload, lang: 'id' | 'en'): string {
  const rows = data.charts.downtimeByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return '<p class="muted">Data downtime tidak tersedia.</p>';
  }
  const maxMs = Math.max(1, ...rows.map((r) => r.downMs));
  const rowH = 20;
  const h = rows.length * rowH + 10;
  const bars = rows
    .map((r, i) => {
      const y = i * rowH + 4;
      const barW = r.downMs > 0 ? Math.max(4, Math.round((r.downMs / maxMs) * 260)) : 0;
      return `
        <text x="0" y="${y + 12}" font-size="9" font-weight="700" fill="#0F172A">${esc(r.machine.slice(0, 22))}</text>
        <rect x="130" y="${y + 2}" width="260" height="12" rx="2" fill="#F1F5F9" />
        <rect x="130" y="${y + 2}" width="${barW}" height="12" rx="2" fill="#0EA5E9" />
        <text x="396" y="${y + 11.5}" font-size="8.5" font-weight="700" fill="#0F172A">${esc(fmtDur(r.downMs, lang))} (${r.breakdownCount} BD · ${r.contributionPct}%)</text>
      `;
    })
    .join('');
  return `<svg width="100%" viewBox="0 0 510 ${h}" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
}

function buildMttrMtbfSvg(data: MaintenanceReportPayload): string {
  const rows = data.charts.mttrMtbfByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return '<p class="muted">Data MTTR & MTBF tidak tersedia.</p>';
  }
  const maxMttr = Math.max(1, ...rows.map((r) => r.mttrMs ?? 0));
  const maxMtbf = Math.max(1, ...rows.map((r) => r.mtbfMs ?? 0));
  const rowH = 20;
  const h = rows.length * rowH + 22;
  const body = rows
    .map((r, i) => {
      const y = i * rowH + 18;
      const w1 = r.mttrMs !== null ? Math.max(4, Math.round((r.mttrMs / maxMttr) * 120)) : 0;
      const w2 = r.mtbfMs !== null ? Math.max(4, Math.round((r.mtbfMs / maxMtbf) * 120)) : 0;
      return `
        <text x="0" y="${y + 11}" font-size="9" font-weight="700" fill="#0F172A">${esc(r.machine.slice(0, 20))}</text>
        <rect x="122" y="${y + 2}" width="120" height="11" rx="2" fill="#F1F5F9" />
        ${r.mttrMs !== null ? `<rect x="122" y="${y + 2}" width="${w1}" height="11" rx="2" fill="#2563EB" />` : ''}
        <text x="246" y="${y + 11}" font-size="8.5" font-weight="700" fill="#1E3A8A">${fmtHrs(r.mttrMs)}</text>
        <rect x="292" y="${y + 2}" width="120" height="11" rx="2" fill="#F1F5F9" />
        ${r.mtbfMs !== null ? `<rect x="292" y="${y + 2}" width="${w2}" height="11" rx="2" fill="#F59E0B" />` : ''}
        <text x="416" y="${y + 11}" font-size="8.5" font-weight="700" fill="#92400E">${fmtHrs(r.mtbfMs)}</text>
      `;
    })
    .join('');
  return `
    <svg width="100%" viewBox="0 0 480 ${h}" xmlns="http://www.w3.org/2000/svg">
      <text x="122" y="10" font-size="8.5" font-weight="700" fill="#2563EB">MTTR (jam)</text>
      <text x="292" y="10" font-size="8.5" font-weight="700" fill="#B45309">MTBF (jam)</text>
      ${body}
    </svg>
  `;
}

function buildTrendSvg(data: MaintenanceReportPayload): string {
  const pts = data.charts.dailyAvailabilityTrend;
  const valid = pts.filter((p) => p.value !== null && Number.isFinite(p.value));
  if (data.availabilityUnavailable || valid.length === 0) {
    return '<p class="muted">Tren availability tidak tersedia.</p>';
  }
  const W = 480;
  const H = 145;
  const padL = 36;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const minVal = Math.min(...valid.map((p) => p.value as number), data.availabilityTargetPct);
  const yMin = Math.max(0, Math.floor((minVal - 2) / 2) * 2);
  const yRange = Math.max(100 - yMin, 2);
  const toY = (v: number) => padT + ((100 - v) / yRange) * plotH;
  const stepX = pts.length > 1 ? plotW / (pts.length - 1) : 0;

  const coords = pts
    .map((p, i) => ({
      day: p.day.slice(5),
      val: p.value,
      x: pts.length === 1 ? padL + plotW / 2 : padL + i * stepX,
      y: p.value !== null ? toY(p.value) : null,
    }));
  const validCoords = coords.filter((c) => c.y !== null) as Array<{ day: string; val: number; x: number; y: number }>;
  const line = validCoords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const targetY = toY(Math.max(yMin, Math.min(100, data.availabilityTargetPct)));

  return `
    <svg width="100%" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <line x1="${padL}" x2="${W - padR}" y1="${padT}" y2="${padT}" stroke="#E2E8F0" />
      <line x1="${padL}" x2="${W - padR}" y1="${padT + plotH}" y2="${padT + plotH}" stroke="#E2E8F0" />
      <line x1="${padL}" x2="${W - padR}" y1="${targetY.toFixed(1)}" y2="${targetY.toFixed(1)}" stroke="#0284C7" stroke-dasharray="4 3" />
      <text x="${padL - 4}" y="${padT + 3}" text-anchor="end" font-size="8.5" fill="#64748B">100%</text>
      <text x="${padL - 4}" y="${padT + plotH + 3}" text-anchor="end" font-size="8.5" fill="#64748B">${yMin}%</text>
      <text x="${W - padR}" y="${targetY - 3}" text-anchor="end" font-size="8" font-weight="700" fill="#0369A1">Target ${data.availabilityTargetPct}%</text>
      <path d="${line}" fill="none" stroke="#059669" stroke-width="2" />
      ${validCoords
        .map(
          (c, i) => `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3" fill="#FFFFFF" stroke="#059669" stroke-width="1.8" />
        ${validCoords.length <= 12 || i === 0 || i === validCoords.length - 1 || i % Math.ceil(validCoords.length / 8) === 0 ? `<text x="${c.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8" fill="#64748B">${esc(c.day)}</text>` : ''}
      `
        )
        .join('')}
    </svg>
  `;
}

function buildAvailEquipmentSvg(data: MaintenanceReportPayload): string {
  const rows = data.charts.availabilityByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return '<p class="muted">Data availability per mesin tidak tersedia.</p>';
  }
  const rowH = 18;
  const h = rows.length * rowH + 10;
  const targetX = 130 + Math.round((data.availabilityTargetPct / 100) * 260);
  const bars = rows
    .map((r, i) => {
      const y = i * rowH + 4;
      const pct = r.availabilityPct;
      const w = pct !== null ? Math.max(2, Math.round((pct / 100) * 260)) : 0;
      const fill = pct === null ? '#CBD5E1' : pct >= data.availabilityTargetPct ? '#10B981' : pct >= 85 ? '#F59E0B' : '#DC2626';
      return `
        <text x="0" y="${y + 11}" font-size="8.5" font-weight="700" fill="#0F172A">${esc(r.machine.slice(0, 22))}</text>
        <rect x="130" y="${y + 2}" width="260" height="10" rx="2" fill="#F1F5F9" />
        ${pct !== null ? `<rect x="130" y="${y + 2}" width="${w}" height="10" rx="2" fill="${fill}" />` : ''}
        <text x="396" y="${y + 10.5}" font-size="8.5" font-weight="700" fill="#0F172A">${pct !== null ? pct.toFixed(1) + '%' : 'N/A'}</text>
      `;
    })
    .join('');
  return `
    <svg width="100%" viewBox="0 0 460 ${h}" xmlns="http://www.w3.org/2000/svg">
      ${bars}
      <line x1="${targetX}" x2="${targetX}" y1="0" y2="${h}" stroke="#0369A1" stroke-width="1" stroke-dasharray="3 2" />
    </svg>
  `;
}

export function printMaintenanceReportPdf(
  data: MaintenanceReportPayload,
  opts: { lang: 'id' | 'en'; printedBy: string }
) {
  const { lang, printedBy } = opts;
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);
  const printTime = fmtWibTime(new Date().toISOString()) + ' WIB';

  const spkRowsHtml =
    data.spkActivities.rows.length === 0
      ? `<tr><td colspan="11" class="center muted">${tr('Tidak ada aktivitas SPK pada periode ini.', 'No SPK activities in this period.')}</td></tr>`
      : data.spkActivities.rows
          .map(
            (r, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td><strong>${esc(r.equipment)}</strong><div class="sub">#${r.no_spk}</div></td>
          <td>${esc(r.sub_equipment)}</td>
          <td>${esc(r.masalah)}</td>
          <td class="center">${esc(r.shift)}</td>
          <td>${esc(r.action)}</td>
          <td>${esc(r.teknisi)}</td>
          <td class="nowrap">${esc(fmtWibTime(r.start_perbaikan))}</td>
          <td class="nowrap">${esc(fmtWibTime(r.selesai_perbaikan))}</td>
          <td class="nowrap"><strong>${esc(fmtMin(r.downtime_minutes, lang))}</strong></td>
          <td>${esc(r.next_improvement || '—')}${r.next_improvement_updated_by ? `<div class="sub">${esc(r.next_improvement_updated_by)}</div>` : ''}</td>
        </tr>`
          )
          .join('');

  const backlogAll = [
    ...data.backlog.pendingRows,
    ...data.backlog.inProgressRows,
  ];
  const backlogHtml =
    backlogAll.length === 0
      ? `<tr><td colspan="12" class="center muted">${tr('Tidak ada backlog SPK.', 'No SPK backlog.')}</td></tr>`
      : backlogAll
          .map(
            (r, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="nowrap"><strong>#${r.no_spk}</strong></td>
          <td class="nowrap">${esc(r.tanggal)} ${esc(r.jam_kejadian)}</td>
          <td><strong>${esc(r.equipment)}</strong></td>
          <td>${esc(r.sub_equipment)}</td>
          <td>${esc(r.masalah)}</td>
          <td class="center">${esc(r.shift)}</td>
          <td>${esc(r.teknisi)}</td>
          <td class="nowrap">${esc(fmtAgingCell(r.aging_hours, lang))}</td>
          <td class="nowrap"><strong>${esc(r.status_at_period_end)}</strong></td>
          <td>${esc(r.waiting_part)}</td>
          <td>${esc(r.follow_up)}</td>
        </tr>`
          )
          .join('');

  const pmRowsHtml =
    data.pmRealization.rows.length === 0
      ? `<tr><td colspan="7" class="center muted">${tr('Tidak ada jadwal PM pada periode ini.', 'No PM schedules in this period.')}</td></tr>`
      : data.pmRealization.rows
          .map(
            (r, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="nowrap">${esc(r.date)}</td>
          <td><strong>${esc(r.equipment)}</strong><div class="sub">${esc(r.sub_equipment)}</div></td>
          <td>
            ${esc(r.maintenance_task)}
            ${
              r.measurements && r.measurements.length > 0
                ? `<div class="sub">${esc(r.measurements.map((m) => `${m.point_name}: ${m.is_na ? `N/A (${m.na_reason || '-'})` : `${m.value ?? '-'} ${m.unit}`.trim()}`).join(' · '))}</div>`
                : ''
            }
          </td>
          <td><strong class="${r.inspection_result === 'NG' ? 'danger' : ''}">${esc(r.result_display)}</strong></td>
          <td>${esc(r.executor)}</td>
          <td class="center"><strong>${esc(r.completion_label)}</strong></td>
        </tr>`
          )
          .join('');

  const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>SUQMA CMMS — ${tr('Laporan Maintenance', 'Maintenance Report')} (${data.period.from} s/d ${data.period.to})</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm 10mm 13mm 10mm;
      @bottom-left { content: "SUQMA CMMS · Laporan Maintenance"; font-size: 8px; color: #64748B; }
      @bottom-right { content: "Halaman " counter(page) " / " counter(pages); font-size: 8px; color: #64748B; }
    }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0F172A; font-size: 9.5px; margin: 0; padding: 0; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F172A; padding-bottom: 8px; margin-bottom: 10px; }
    .brand { font-size: 16px; font-weight: 900; letter-spacing: -0.02em; color: #0F172A; }
    .brand span { color: #0284C7; }
    .meta { text-align: right; font-size: 8.5px; color: #475569; line-height: 1.45; }
    .kpi-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #CBD5E1; border-radius: 6px; padding: 6px 8px; background: #F8FAFC; }
    .kpi-label { font-size: 8px; font-weight: 700; color: #475569; text-transform: uppercase; }
    .kpi-val { font-size: 15px; font-weight: 900; margin-top: 2px; }
    h2 { font-size: 11.5px; font-weight: 800; margin: 12px 0 6px; padding: 4px 8px; background: #F1F5F9; border-left: 3px solid #0284C7; page-break-after: avoid; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 8.5px; table-layout: auto; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th, td { border: 1px solid #CBD5E1; padding: 4px 5px; vertical-align: top; text-align: left; word-wrap: break-word; }
    th { background: #0F172A; color: #FFFFFF; font-weight: 700; font-size: 8px; }
    .center { text-align: center; }
    .nowrap { white-space: nowrap; }
    .muted { color: #64748B; }
    .sub { font-size: 7.5px; color: #64748B; margin-top: 1px; }
    .danger { color: #DC2626; }
    .charts-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; page-break-inside: avoid; }
    .chart-box { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px; break-inside: avoid; page-break-inside: avoid; }
    .chart-title { font-size: 9.5px; font-weight: 800; margin: 0 0 6px; color: #0F172A; }
    .page-break { page-break-before: always; }
    .footer-note { margin-top: 10px; font-size: 8px; color: #64748B; display: flex; justify-content: space-between; border-top: 1px solid #E2E8F0; padding-top: 5px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SUQMA <span>CMMS</span> — ${tr('Laporan Maintenance', 'Maintenance Report')}</div>
      <div class="sub">${tr('Hari produksi 08:00 WIB - <08:00 WIB hari berikutnya (Asia/Jakarta)', 'Production day 08:00 WIB - <08:00 WIB next day (Asia/Jakarta)')}</div>
    </div>
    <div class="meta">
      <div><strong>${tr('Periode', 'Period')}:</strong> ${esc(data.period.from)} s/d ${esc(data.period.to)}</div>
      <div><strong>${tr('Filter', 'Filters')}:</strong> ${esc(data.filters.equipment || tr('Semua Mesin', 'All Machines'))} · ${data.filters.shift === '0' ? tr('Semua Shift', 'All Shifts') : 'Shift ' + data.filters.shift}</div>
      <div><strong>${tr('Dicetak', 'Printed')}:</strong> ${esc(printTime)} · ${esc(printedBy)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-label">${tr('Total SPK', 'Total SPK')}</div><div class="kpi-val">${data.kpi.totalSpk}</div></div>
    <div class="kpi"><div class="kpi-label">${tr('SPK Selesai', 'Completed SPK')}</div><div class="kpi-val" style="color:#059669">${data.kpi.spkCompleted}</div></div>
    <div class="kpi"><div class="kpi-label">${tr('Backlog SPK', 'SPK Backlog')}</div><div class="kpi-val" style="color:#D97706">${data.kpi.backlogSpk}</div></div>
    <div class="kpi"><div class="kpi-label">${tr('PM Completion', 'PM Completion')}</div><div class="kpi-val" style="color:#0284C7">${data.kpi.pmCompleted}/${data.kpi.pmScheduled}</div></div>
    <div class="kpi"><div class="kpi-label">${tr('Total Downtime', 'Total Downtime')}</div><div class="kpi-val" style="color:#EA580C">${esc(fmtDur(data.kpi.totalDowntimeMs, lang))}</div></div>
    <div class="kpi"><div class="kpi-label">Availability</div><div class="kpi-val" style="color:#059669">${data.availabilityUnavailable || data.kpi.availabilityPct === null ? 'N/A' : data.kpi.availabilityPct.toFixed(1) + '%'}</div></div>
  </div>

  <h2>1. ${tr('Ringkasan Aktivitas SPK', 'SPK Activity Summary')} (${data.spkActivities.total})</h2>
  <table>
    <thead>
      <tr>
        <th class="center">No.</th>
        <th>Equipment / No. SPK</th>
        <th>Sub Equipment</th>
        <th>Masalah</th>
        <th class="center">Shift</th>
        <th>Perbaikan</th>
        <th>PIC</th>
        <th>Mulai</th>
        <th>Selesai</th>
        <th>Downtime</th>
        <th>Next Improvement</th>
      </tr>
    </thead>
    <tbody>${spkRowsHtml}</tbody>
  </table>

  <h2>2. ${tr('Backlog SPK & In Progress', 'SPK Backlog & In Progress')} (${backlogAll.length})</h2>
  <table>
    <thead>
      <tr>
        <th class="center">No.</th>
        <th>No. SPK</th>
        <th>Tgl Kejadian</th>
        <th>Equipment</th>
        <th>Sub Equipment</th>
        <th>Masalah</th>
        <th class="center">Shift</th>
        <th>PIC</th>
        <th>Aging</th>
        <th>Status</th>
        <th>Sparepart Ditunggu</th>
        <th>Tindak Lanjut</th>
      </tr>
    </thead>
    <tbody>${backlogHtml}</tbody>
  </table>

  <h2>3. ${tr('Realisasi Preventive Maintenance', 'Preventive Maintenance Realization')} (${data.pmRealization.total})</h2>
  <table>
    <thead>
      <tr>
        <th class="center">No.</th>
        <th>Tanggal</th>
        <th>Equipment</th>
        <th>Task</th>
        <th>Hasil</th>
        <th>Eksekutor</th>
        <th class="center">Status</th>
      </tr>
    </thead>
    <tbody>${pmRowsHtml}</tbody>
  </table>

  <div class="page-break"></div>
  <h2>4. ${tr('Grafik Downtime, MTTR/MTBF & Availability', 'Downtime, MTTR/MTBF & Availability Charts')}</h2>
  <div class="charts-grid">
    <div class="chart-box">
      <div class="chart-title">${tr('Downtime per Mesin (Seluruh Mesin Aktif)', 'Downtime by Equipment (All Active)')}</div>
      ${buildDowntimeSvg(data, lang)}
    </div>
    <div class="chart-box">
      <div class="chart-title">${tr('MTTR & MTBF per Mesin (Skala Terpisah)', 'MTTR & MTBF by Equipment (Separate Scales)')}</div>
      ${buildMttrMtbfSvg(data)}
    </div>
    <div class="chart-box">
      <div class="chart-title">${tr('Tren Availability Harian', 'Daily Availability Trend')}</div>
      ${buildTrendSvg(data)}
    </div>
    <div class="chart-box">
      <div class="chart-title">${tr('Availability per Equipment', 'Availability by Equipment')}</div>
      ${buildAvailEquipmentSvg(data)}
    </div>
  </div>

  <div class="footer-note">
    <span>SUQMA CMMS — ${tr('Dokumen Resmi Laporan Maintenance', 'Official Maintenance Report Document')}</span>
    <span>${esc(printTime)}</span>
  </div>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  const autoPrintScript = `
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>`;
  const htmlEnd = `
</body>
</html>`;
  const baseHtml = html.replace(
    /\s*<script>\s*window\.addEventListener\('load'[\s\S]*?<\/script>\s*<\/body>\s*<\/html>\s*$/,
    ''
  );
  const popupHtml = `${baseHtml}${autoPrintScript}${htmlEnd}`;
  const iframeHtml = `${baseHtml}${htmlEnd}`;

  const w = window.open('', '_blank', 'width=1280,height=820');
  if (w) {
    w.document.open();
    w.document.write(popupHtml);
    w.document.close();
    return;
  }

  // Fallback jika pop-up diblokir browser / WebView Android (tanpa auto-print script ganda)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = win?.document;
  if (win && doc) {
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      iframe.remove();
    };
    win.addEventListener('afterprint', cleanup, { once: true });
    const safetyTimer = window.setTimeout(cleanup, 60_000);
    win.addEventListener('afterprint', () => window.clearTimeout(safetyTimer), { once: true });

    doc.open();
    doc.write(iframeHtml);
    doc.close();
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        cleanup();
      }
    }, 300);
  } else {
    iframe.remove();
  }
}
