import type {
  BacklogSpkRow,
  EquipmentDowntimeRow,
  MaintenanceReportPayload,
} from '@/lib/maintenanceReport';

export type MaintenancePaperSize = 'A4' | 'F4' | 'LETTER' | 'LEGAL' | 'A3';
export type MaintenancePaperOrientation = 'landscape' | 'portrait';
export type MaintenanceChartScope = 'affected' | 'all';

export interface MaintenancePrintOptions {
  lang: 'id' | 'en';
  printedBy: string;
  paperSize?: MaintenancePaperSize;
  orientation?: MaintenancePaperOrientation;
  chartScope?: MaintenanceChartScope;
  includeSignatures?: boolean;
  autoPrint?: boolean;
}

export const PAPER_META: Record<
  MaintenancePaperSize,
  { label: string; widthMm: number; heightMm: number }
> = {
  A4: { label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  F4: { label: 'F4 / Folio (215 × 330 mm)', widthMm: 215, heightMm: 330 },
  LETTER: { label: 'Letter (216 × 279 mm)', widthMm: 215.9, heightMm: 279.4 },
  LEGAL: { label: 'Legal (216 × 356 mm)', widthMm: 215.9, heightMm: 355.6 },
  A3: { label: 'A3 (297 × 420 mm)', widthMm: 297, heightMm: 420 },
};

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
  if (min <= 0) return '0m';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0 && m > 0) return lang === 'en' ? `${h}h ${m}m` : `${h}j ${m}m`;
  if (h > 0) return lang === 'en' ? `${h}h` : `${h}j`;
  return `${m}m`;
}

function fmtHrs(ms: number | null, lang: 'id' | 'en'): string {
  if (ms === null || !Number.isFinite(ms)) return 'N/A';
  return `${(ms / 3600000).toFixed(1)}${lang === 'en' ? 'h' : 'j'}`;
}

function fmtAgingCell(hours: number, lang: 'id' | 'en'): string {
  if (hours >= 24) {
    return `${(hours / 24).toFixed(1)} ${lang === 'en' ? 'd' : 'hr'}`;
  }
  return `${hours} ${lang === 'en' ? 'h' : 'j'}`;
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

function fmtWibDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function buildPageRuleCss(
  paperSize: MaintenancePaperSize,
  orientation: MaintenancePaperOrientation,
  lang: 'id' | 'en'
): string {
  const meta = PAPER_META[paperSize] || PAPER_META.A4;
  const pageW = orientation === 'landscape' ? meta.heightMm : meta.widthMm;
  const pageH = orientation === 'landscape' ? meta.widthMm : meta.heightMm;
  const marginTop = paperSize === 'A3' ? '10mm' : orientation === 'portrait' ? '8mm' : '9mm';
  const marginSide = paperSize === 'A3' ? '10mm' : orientation === 'portrait' ? '7.5mm' : '9mm';
  const marginBottom = paperSize === 'A3' ? '13mm' : '11.5mm';
  const footerLeft = lang === 'en' ? 'SUQMA CMMS · Maintenance Report' : 'SUQMA CMMS · Laporan Maintenance';
  const pageWord = lang === 'en' ? 'Page' : 'Halaman';

  return `@page {
    size: ${pageW}mm ${pageH}mm;
    margin: ${marginTop} ${marginSide} ${marginBottom} ${marginSide};
    @bottom-left { content: "${footerLeft}"; font-size: 7.5px; color: #64748B; }
    @bottom-right { content: "${pageWord} " counter(page) " / " counter(pages); font-size: 7.5px; color: #64748B; }
  }`;
}

function buildSpkStatusBadge(status: string): string {
  const s = String(status || '').trim().toUpperCase();
  if (s === 'CLOSED') return `<span class="pill pill-ok">CLOSED</span>`;
  if (s === 'PENDING PART') return `<span class="pill pill-warn">PENDING PART</span>`;
  if (s === 'IN PROGRESS') return `<span class="pill pill-info">IN PROGRESS</span>`;
  return `<span class="pill pill-danger">${esc(s || 'OPEN')}</span>`;
}

function buildAgingBadge(row: BacklogSpkRow, lang: 'id' | 'en'): string {
  const cls =
    row.aging_tone === 'danger'
      ? 'pill-danger'
      : row.aging_tone === 'warning'
        ? 'pill-warn'
        : 'pill-ok';
  return `<span class="pill ${cls}">${esc(fmtAgingCell(row.aging_hours, lang))}</span>`;
}

function buildTrendSvg(data: MaintenanceReportPayload, lang: 'id' | 'en'): string {
  const pts = data.charts.dailyAvailabilityTrend;
  const valid = pts.filter((p) => p.value !== null && Number.isFinite(p.value));
  if (data.availabilityUnavailable || valid.length === 0) {
    return `<p class="muted">${lang === 'en' ? 'Daily availability trend is unavailable.' : 'Tren availability harian tidak tersedia.'}</p>`;
  }

  const W = 760;
  const H = 165;
  const padL = 42;
  const padR = 24;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const minVal = Math.min(...valid.map((p) => p.value as number), data.availabilityTargetPct);
  const yMin = Math.max(0, Math.floor((minVal - 2) / 2) * 2);
  const yRange = Math.max(100 - yMin, 2);
  const toY = (v: number) => padT + ((100 - v) / yRange) * plotH;
  const stepX = pts.length > 1 ? plotW / (pts.length - 1) : 0;

  const coords = pts.map((p, i) => ({
    day: p.day.slice(5),
    val: p.value,
    x: pts.length === 1 ? padL + plotW / 2 : padL + i * stepX,
    y: p.value !== null ? toY(p.value) : null,
  }));
  const validCoords = coords.filter((c) => c.y !== null) as Array<{
    day: string;
    val: number;
    x: number;
    y: number;
  }>;
  const line = validCoords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const area =
    validCoords.length > 1
      ? `${line} L${validCoords[validCoords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L${validCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const targetClamped = Math.max(yMin, Math.min(100, data.availabilityTargetPct));
  const targetY = toY(targetClamped);
  const midVal = Number(((100 + yMin) / 2).toFixed(1));
  const midY = toY(midVal);
  const showAllValLabels = validCoords.length <= 16;
  const labelStride = showAllValLabels ? 1 : Math.ceil(validCoords.length / 10);

  return `
    <svg class="trend-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="availAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10B981" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#10B981" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      <line x1="${padL}" x2="${W - padR}" y1="${padT}" y2="${padT}" stroke="#E2E8F0" stroke-width="1" />
      <line x1="${padL}" x2="${W - padR}" y1="${midY.toFixed(1)}" y2="${midY.toFixed(1)}" stroke="#F1F5F9" stroke-width="1" />
      <line x1="${padL}" x2="${W - padR}" y1="${padT + plotH}" y2="${padT + plotH}" stroke="#CBD5E1" stroke-width="1" />
      <line x1="${padL}" x2="${W - padR}" y1="${targetY.toFixed(1)}" y2="${targetY.toFixed(1)}" stroke="#0284C7" stroke-width="1.2" stroke-dasharray="4 3" />
      <text x="${padL - 6}" y="${padT + 3}" text-anchor="end" font-size="9" fill="#64748B">100%</text>
      <text x="${padL - 6}" y="${midY + 3}" text-anchor="end" font-size="8.5" fill="#94A3B8">${midVal}%</text>
      <text x="${padL - 6}" y="${padT + plotH + 3}" text-anchor="end" font-size="9" fill="#64748B">${yMin}%</text>
      <text x="${W - padR}" y="${Math.max(padT + 10, targetY - 4)}" text-anchor="end" font-size="8.5" font-weight="700" fill="#0369A1">Target ${data.availabilityTargetPct}%</text>
      ${area ? `<path d="${area}" fill="url(#availAreaGrad)" />` : ''}
      <path d="${line}" fill="none" stroke="#059669" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
      ${validCoords
        .map((c, i) => {
          const showLbl = i === 0 || i === validCoords.length - 1 || i % labelStride === 0;
          const belowTarget = c.val < data.availabilityTargetPct;
          const dotStroke = belowTarget ? '#D97706' : '#059669';
          const lblY = c.y < padT + 16 ? c.y + 14 : c.y - 7;
          return `
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="${dotStroke}" stroke-width="2" />
            ${showLbl ? `<text x="${c.x.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${belowTarget ? '#B45309' : '#065F46'}">${c.val.toFixed(1)}%</text>` : ''}
            ${showLbl ? `<text x="${c.x.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" fill="#475569">${esc(c.day)}</text>` : ''}
          `;
        })
        .join('')}
    </svg>
  `;
}

function buildDowntimeTableHtml(data: MaintenanceReportPayload, lang: 'id' | 'en'): string {
  const rows = data.charts.downtimeByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return `<p class="muted">${lang === 'en' ? 'Downtime data is unavailable.' : 'Data downtime tidak tersedia.'}</p>`;
  }
  const maxMs = Math.max(1, ...rows.map((r) => r.downMs));
  const unaffected = rows.filter((r) => r.downMs <= 0 && r.breakdownCount <= 0);
  const affectedCount = rows.length - unaffected.length;

  const trRows = rows
    .map((r, idx) => {
      const isZero = r.downMs <= 0 && r.breakdownCount <= 0;
      const pct = r.downMs > 0 ? Math.max(2, Math.round((r.downMs / maxMs) * 100)) : 0;
      return `
        <tr class="${isZero ? 'zero-impact-row' : ''}">
          <td class="center muted">${idx + 1}</td>
          <td><strong>${esc(r.machine)}</strong></td>
          <td>
            <div class="bar-track"><div class="bar-fill bar-sky" style="width:${pct}%"></div></div>
          </td>
          <td class="nowrap right"><strong>${esc(fmtDur(r.downMs, lang))}</strong></td>
          <td class="nowrap center">${r.breakdownCount} BD</td>
          <td class="nowrap right">${r.contributionPct.toFixed(1)}%</td>
        </tr>`;
    })
    .join('');

  const summaryBox =
    unaffected.length > 0
      ? `<div class="unaffected-summary">
          <strong>${affectedCount > 0 ? (lang === 'en' ? `${unaffected.length} other active machines had 0 downtime (0 BD):` : `${unaffected.length} mesin aktif lainnya tanpa downtime (0m · 0 BD):`) : (lang === 'en' ? `All ${unaffected.length} active machines operated with 0 downtime:` : `Seluruh ${unaffected.length} mesin aktif beroperasi tanpa downtime (0m):`)}</strong>
          <span>${esc(unaffected.map((u) => u.machine).join(', '))}</span>
        </div>`
      : '';

  return `
    <table class="metric-table">
      <colgroup>
        <col style="width:5%" />
        <col style="width:27%" />
        <col style="width:36%" />
        <col style="width:12%" />
        <col style="width:10%" />
        <col style="width:10%" />
      </colgroup>
      <thead>
        <tr>
          <th class="center">No.</th>
          <th>${lang === 'en' ? 'Equipment / Machine' : 'Equipment / Mesin'}</th>
          <th>${lang === 'en' ? 'Downtime Proportion' : 'Proporsi Downtime'}</th>
          <th class="right">Downtime</th>
          <th class="center">Breakdown</th>
          <th class="right">${lang === 'en' ? 'Share' : 'Kontribusi'}</th>
        </tr>
      </thead>
      <tbody>${trRows}</tbody>
    </table>
    ${summaryBox}
  `;
}

function buildMttrMtbfTableHtml(data: MaintenanceReportPayload, lang: 'id' | 'en'): string {
  const rows = data.charts.mttrMtbfByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return `<p class="muted">${lang === 'en' ? 'MTTR & MTBF data is unavailable.' : 'Data MTTR & MTBF tidak tersedia.'}</p>`;
  }
  const maxMttr = Math.max(1, ...rows.map((r) => r.mttrMs ?? 0));
  const maxMtbf = Math.max(1, ...rows.map((r) => r.mtbfMs ?? 0));
  const unaffected = rows.filter((r) => r.mttrMs === null && r.mtbfMs === null && r.breakdownCount <= 0);

  const trRows = rows
    .map((r, idx) => {
      const isZero = r.mttrMs === null && r.mtbfMs === null && r.breakdownCount <= 0;
      const wMttr = r.mttrMs !== null ? Math.max(2, Math.round((r.mttrMs / maxMttr) * 100)) : 0;
      const wMtbf = r.mtbfMs !== null ? Math.max(2, Math.round((r.mtbfMs / maxMtbf) * 100)) : 0;
      return `
        <tr class="${isZero ? 'zero-impact-row' : ''}">
          <td class="center muted">${idx + 1}</td>
          <td><strong>${esc(r.machine)}</strong></td>
          <td class="center nowrap">${r.breakdownCount}</td>
          <td>
            <div class="bar-inline">
              <div class="bar-track"><div class="bar-fill bar-blue" style="width:${wMttr}%"></div></div>
              <span class="bar-val text-blue">${esc(fmtHrs(r.mttrMs, lang))}</span>
            </div>
          </td>
          <td>
            <div class="bar-inline">
              <div class="bar-track"><div class="bar-fill bar-amber" style="width:${wMtbf}%"></div></div>
              <span class="bar-val text-amber">${esc(fmtHrs(r.mtbfMs, lang))}</span>
            </div>
          </td>
        </tr>`;
    })
    .join('');

  const summaryBox =
    unaffected.length > 0
      ? `<div class="unaffected-summary">
          <strong>${lang === 'en' ? `${unaffected.length} active machines with no breakdown episodes (MTTR/MTBF: N/A):` : `${unaffected.length} mesin aktif lainnya tanpa episode gangguan (MTTR/MTBF: N/A):`}</strong>
          <span>${esc(unaffected.map((u) => u.machine).join(', '))}</span>
        </div>`
      : '';

  return `
    <table class="metric-table">
      <colgroup>
        <col style="width:5%" />
        <col style="width:27%" />
        <col style="width:8%" />
        <col style="width:30%" />
        <col style="width:30%" />
      </colgroup>
      <thead>
        <tr>
          <th class="center">No.</th>
          <th>${lang === 'en' ? 'Equipment / Machine' : 'Equipment / Mesin'}</th>
          <th class="center">BD</th>
          <th>MTTR (${lang === 'en' ? 'hrs' : 'jam'})</th>
          <th>MTBF (${lang === 'en' ? 'hrs' : 'jam'})</th>
        </tr>
      </thead>
      <tbody>${trRows}</tbody>
    </table>
    ${summaryBox}
  `;
}

function buildAvailabilityTableHtml(data: MaintenanceReportPayload, lang: 'id' | 'en'): string {
  const rows = data.charts.availabilityByEquipment;
  if (data.availabilityUnavailable || rows.length === 0) {
    return `<p class="muted">${lang === 'en' ? 'Availability per equipment is unavailable.' : 'Data availability per mesin tidak tersedia.'}</p>`;
  }
  const target = data.availabilityTargetPct;
  const fullHundred = rows.filter(
    (r: EquipmentDowntimeRow) => r.availabilityPct !== null && r.availabilityPct >= 99.995 && r.downMs <= 0
  );

  const trRows = rows
    .map((r, idx) => {
      const isFull = r.availabilityPct !== null && r.availabilityPct >= 99.995 && r.downMs <= 0;
      const pct = r.availabilityPct;
      const barCls =
        pct === null
          ? 'bar-slate'
          : pct >= target
            ? 'bar-green'
            : pct >= 85
              ? 'bar-amber'
              : 'bar-red';
      const statusBadge =
        pct === null
          ? `<span class="pill pill-muted">N/A</span>`
          : pct >= target
            ? `<span class="pill pill-ok">${lang === 'en' ? 'On Target' : 'Sesuai Target'}</span>`
            : pct >= 85
              ? `<span class="pill pill-warn">${lang === 'en' ? 'Warning' : 'Perlu Perhatian'}</span>`
              : `<span class="pill pill-danger">${lang === 'en' ? 'Critical' : 'Kritis'}</span>`;
      return `
        <tr class="${isFull ? 'zero-impact-row' : ''}">
          <td class="center muted">${idx + 1}</td>
          <td><strong>${esc(r.machine)}</strong></td>
          <td>
            <div class="bar-track bar-with-target">
              <div class="bar-fill ${barCls}" style="width:${pct !== null ? Math.max(2, Math.min(100, pct)) : 0}%"></div>
              <div class="target-tick" style="left:${Math.min(100, Math.max(0, target))}%"></div>
            </div>
          </td>
          <td class="nowrap right"><strong>${pct !== null ? pct.toFixed(1) + '%' : 'N/A'}</strong></td>
          <td class="nowrap center">${statusBadge}</td>
        </tr>`;
    })
    .join('');

  const summaryBox =
    fullHundred.length > 0
      ? `<div class="unaffected-summary unaffected-green">
          <strong>${lang === 'en' ? `${fullHundred.length} other active machines achieved 100.0% Availability:` : `${fullHundred.length} mesin aktif lainnya mencapai Availability 100.0%:`}</strong>
          <span>${esc(fullHundred.map((u) => u.machine).join(', '))}</span>
        </div>`
      : '';

  return `
    <table class="metric-table">
      <colgroup>
        <col style="width:5%" />
        <col style="width:27%" />
        <col style="width:42%" />
        <col style="width:11%" />
        <col style="width:15%" />
      </colgroup>
      <thead>
        <tr>
          <th class="center">No.</th>
          <th>${lang === 'en' ? 'Equipment / Machine' : 'Equipment / Mesin'}</th>
          <th>Availability (Target ${target}%)</th>
          <th class="right">%</th>
          <th class="center">Status</th>
        </tr>
      </thead>
      <tbody>${trRows}</tbody>
    </table>
    ${summaryBox}
  `;
}

function buildBacklogRowsHtml(
  rows: BacklogSpkRow[],
  lang: 'id' | 'en',
  emptyText: string
): string {
  if (rows.length === 0) {
    return `<tr><td colspan="12" class="center muted">${esc(emptyText)}</td></tr>`;
  }
  return rows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td class="nowrap"><strong>#${r.no_spk}</strong></td>
        <td class="nowrap">${esc(r.tanggal)}<div class="sub">${esc(r.jam_kejadian)}</div></td>
        <td><strong>${esc(r.equipment)}</strong></td>
        <td>${esc(r.sub_equipment)}</td>
        <td>${esc(r.masalah)}</td>
        <td class="center"><span class="shift-tag">${esc(r.shift)}</span></td>
        <td>${esc(r.teknisi)}</td>
        <td class="nowrap center">${buildAgingBadge(r, lang)}</td>
        <td class="nowrap center">${buildSpkStatusBadge(r.status_at_period_end)}</td>
        <td>${esc(r.waiting_part)}</td>
        <td>${esc(r.follow_up)}</td>
      </tr>`
    )
    .join('');
}

export function printMaintenanceReportPdf(
  data: MaintenanceReportPayload,
  opts: MaintenancePrintOptions
) {
  const {
    lang,
    printedBy,
    paperSize = 'A4',
    orientation = 'landscape',
    chartScope = 'affected',
    includeSignatures = true,
    autoPrint = false,
  } = opts;
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);
  const printTime = fmtWibTime(new Date().toISOString()) + ' WIB';
  const spkCompletionPct =
    data.kpi.totalSpk > 0 ? Math.round((data.kpi.spkCompleted / data.kpi.totalSpk) * 100) : null;
  const hasAnyNextImprovement = data.spkActivities.rows.some((r) => Boolean(r.next_improvement?.trim()));

  const spkRowsHtml =
    data.spkActivities.rows.length === 0
      ? `<tr><td colspan="11" class="center muted">${tr('Tidak ada aktivitas SPK pada periode ini.', 'No SPK activities in this period.')}</td></tr>`
      : data.spkActivities.rows
          .map(
            (r, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td>
            <strong>${esc(r.equipment)}</strong>
            <div class="sub-row"><span class="spk-no">#${r.no_spk}</span> ${buildSpkStatusBadge(r.status)}</div>
          </td>
          <td>${esc(r.sub_equipment)}</td>
          <td>${esc(r.masalah)}</td>
          <td class="center"><span class="shift-tag">${esc(r.shift)}</span></td>
          <td>
            ${esc(r.action)}
            ${r.sparepart_dipakai ? `<div class="part-note"><strong>Part:</strong> ${esc(r.sparepart_dipakai)}</div>` : ''}
          </td>
          <td>${esc(r.teknisi)}</td>
          <td class="nowrap">${esc(fmtWibTime(r.start_perbaikan))}</td>
          <td class="nowrap">
            ${esc(fmtWibTime(r.selesai_perbaikan))}
            ${r.repair_minutes !== null ? `<div class="sub">${tr('Kerja', 'Repair')}: ${esc(fmtMin(r.repair_minutes, lang))}</div>` : ''}
          </td>
          <td class="nowrap">
            <strong class="${r.downtime_ongoing ? 'danger' : ''}">${esc(fmtMin(r.downtime_minutes, lang))}</strong>
            ${r.downtime_ongoing ? `<div class="sub danger">${tr('Sedang stop', 'Ongoing')}</div>` : ''}
          </td>
          <td>${esc(r.next_improvement || '—')}${r.next_improvement_updated_by ? `<div class="sub">${esc(r.next_improvement_updated_by)}</div>` : ''}</td>
        </tr>`
          )
          .join('');

  const backlogPendingHtml = buildBacklogRowsHtml(
    data.backlog.pendingRows,
    lang,
    tr('Tidak ada Backlog SPK (Open / Pending Part).', 'No Open / Pending Part SPK backlog.')
  );
  const backlogInProgressHtml = buildBacklogRowsHtml(
    data.backlog.inProgressRows,
    lang,
    tr('Tidak ada SPK yang sedang In Progress.', 'No SPK currently In Progress.')
  );

  const pmRowsHtml =
    data.pmRealization.rows.length === 0
      ? `<tr><td colspan="7" class="center muted">${tr(
          'Belum ada jadwal PM terjadwal maupun realisasi PM yang tereksekusi pada periode ini.',
          'No scheduled or executed PM activities in this period.'
        )}</td></tr>`
      : data.pmRealization.rows
          .map((r, idx) => {
            const resCls =
              r.inspection_result === 'NG'
                ? 'pill-danger'
                : r.inspection_result === 'WARNING'
                  ? 'pill-warn'
                  : r.inspection_result === 'NA' || r.inspection_result === 'PENDING'
                    ? 'pill-muted'
                    : 'pill-ok';
            return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td class="nowrap">
            <strong>${esc(r.date)}</strong>
            ${
              r.is_carryover_execution
                ? `<div class="sub info-text">${tr('Susulan', 'Carryover')} · ${tr('Eksekusi', 'Done')} ${esc(fmtWibDate(r.executed_at))}</div>`
                : r.executed_at
                  ? `<div class="sub">${esc(fmtWibTime(r.executed_at))}</div>`
                  : ''
            }
          </td>
          <td><strong>${esc(r.equipment)}</strong><div class="sub">${esc(r.sub_equipment)}</div></td>
          <td>
            ${esc(r.maintenance_task)}
            ${
              r.measurements && r.measurements.length > 0
                ? `<div class="sub">${esc(
                    r.measurements
                      .map(
                        (m) =>
                          `${m.point_name}: ${
                            m.is_na ? `N/A (${m.na_reason || '-'})` : `${m.value ?? '-'} ${m.unit}`.trim()
                          }`
                      )
                      .join(' · ')
                  )}</div>`
                : ''
            }
          </td>
          <td><span class="pill ${resCls}">${esc(r.result_display)}</span></td>
          <td>${esc(r.executor)}</td>
          <td class="center"><span class="pill ${r.is_complete ? 'pill-ok' : 'pill-warn'}">${esc(r.completion_label)}</span></td>
        </tr>`;
          })
          .join('');

  const initialPageRule = buildPageRuleCss(paperSize, orientation, lang);
  const availValStr =
    data.availabilityUnavailable || data.kpi.availabilityPct === null
      ? 'N/A'
      : `${data.kpi.availabilityPct.toFixed(1)}%`;
  const availValCls =
    data.availabilityUnavailable || data.kpi.availabilityPct === null
      ? 'muted'
      : data.kpi.availabilityPct >= data.availabilityTargetPct
        ? 'text-green'
        : data.kpi.availabilityPct >= 85
          ? 'text-amber'
          : 'danger';

  const paperOptionsHtml = (Object.keys(PAPER_META) as MaintenancePaperSize[])
    .map(
      (k) =>
        `<option value="${k}"${k === paperSize ? ' selected' : ''}>${esc(PAPER_META[k].label)}</option>`
    )
    .join('');

  const baseBodyHtml = `
  <nav class="print-toolbar">
    <div class="toolbar-left">
      <button type="button" class="tb-btn tb-back" onclick="suqmaPrintBack()">&larr; ${tr('Kembali', 'Back')}</button>
      <span class="tb-title">${tr('Pratinjau Cetak', 'Print Preview')}</span>
    </div>
    <div class="toolbar-controls">
      <label class="tb-field">
        <span>${tr('Kertas', 'Paper')}</span>
        <select id="selPaper">${paperOptionsHtml}</select>
      </label>
      <label class="tb-field">
        <span>${tr('Orientasi', 'Orientation')}</span>
        <select id="selOrient">
          <option value="landscape"${orientation === 'landscape' ? ' selected' : ''}>Landscape</option>
          <option value="portrait"${orientation === 'portrait' ? ' selected' : ''}>Portrait</option>
        </select>
      </label>
      <label class="tb-field">
        <span>${tr('Grafik Mesin', 'Machine Charts')}</span>
        <select id="selScope">
          <option value="affected"${chartScope === 'affected' ? ' selected' : ''}>${tr('Mesin Terdampak + Ringkasan 100%', 'Affected Machines + 100% Summary')}</option>
          <option value="all"${chartScope === 'all' ? ' selected' : ''}>${tr('Semua Mesin Aktif', 'All Active Machines')} (${data.charts.downtimeByEquipment.length})</option>
        </select>
      </label>
      <label class="tb-check">
        <input type="checkbox" id="chkSig"${includeSignatures ? ' checked' : ''} />
        <span>${tr('Blok TTD', 'Signatures')}</span>
      </label>
      <button type="button" class="tb-btn tb-print" onclick="window.print()">${tr('Cetak / Simpan PDF', 'Print / Save PDF')}</button>
    </div>
  </nav>

  <main class="sheet">
    <!-- KOP RESMI -->
    <header class="doc-header">
      <div class="brand-wrap">
        <img src="/suqma-cable-print.png" alt="SUQMA Cable" class="brand-logo" />
        <div>
          <div class="company-name">PT. SUMMA MAKMUR PERSADA</div>
          <div class="doc-title">SUQMA <span>CMMS</span> — ${tr('LAPORAN MAINTENANCE', 'MAINTENANCE REPORT')}</div>
          <div class="doc-sub">${tr('Hari produksi 08:00 WIB – <08:00 WIB hari berikutnya (Asia/Jakarta)', 'Production day 08:00 WIB – <08:00 WIB next day (Asia/Jakarta)')}</div>
        </div>
      </div>
      <div class="meta-box">
        <div><strong>${tr('Periode', 'Period')}:</strong> ${esc(data.period.from)} s/d ${esc(data.period.to)} (${data.period.days} ${tr('hari', 'd')})</div>
        <div><strong>${tr('Filter', 'Filters')}:</strong> ${esc(data.filters.equipment || tr('Semua Mesin', 'All Machines'))} · ${data.filters.shift === '0' ? tr('Semua Shift', 'All Shifts') : 'Shift ' + data.filters.shift}</div>
        <div><strong>${tr('Batas Aging', 'Aging Threshold')}:</strong> &lt;${data.filters.agingAmberHours}j / ${data.filters.agingAmberHours}–${data.filters.agingRedHours}j / &gt;${data.filters.agingRedHours}j</div>
        <div><strong>${tr('Dicetak', 'Printed')}:</strong> ${esc(printTime)} · ${esc(printedBy)}</div>
      </div>
    </header>

    <!-- 8 KPI RINGKASAN EKSEKUTIF -->
    <section class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">${tr('Total SPK', 'Total SPK')}</div>
        <div class="kpi-val">${data.kpi.totalSpk}</div>
        <div class="kpi-sub">${tr('SPK corrective periode', 'Corrective SPK in period')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('SPK Selesai', 'Completed SPK')}</div>
        <div class="kpi-val text-green">${data.kpi.spkCompleted}</div>
        <div class="kpi-sub">${spkCompletionPct !== null ? `${spkCompletionPct}% ${tr('terselesaikan', 'closed')}` : '—'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('Backlog SPK', 'SPK Backlog')}</div>
        <div class="kpi-val text-amber">${data.kpi.backlogSpk}</div>
        <div class="kpi-sub">${data.kpi.inProgressSpk > 0 ? `+ ${data.kpi.inProgressSpk} In Progress` : tr('Open & Pending Part', 'Open & Pending Part')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('PM Completion', 'PM Completion')}</div>
        <div class="kpi-val text-sky">${data.kpi.pmCompleted}/${data.kpi.pmScheduled}</div>
        <div class="kpi-sub">${data.kpi.pmCompletionPct !== null ? `${data.kpi.pmCompletionPct}%` : '—'}${data.kpi.pmCarryoverExecuted > 0 ? ` · +${data.kpi.pmCarryoverExecuted} ${tr('susulan', 'carryover')}` : ''}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('Total Downtime', 'Total Downtime')}</div>
        <div class="kpi-val text-orange">${esc(fmtDur(data.kpi.totalDowntimeMs, lang))}</div>
        <div class="kpi-sub">${tr('Interval tumpang tindih digabung', 'Overlapping stops merged')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Availability</div>
        <div class="kpi-val ${availValCls}">${esc(availValStr)}</div>
        <div class="kpi-sub">Target ${data.availabilityTargetPct}%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('Rata-rata MTTR', 'Avg MTTR')}</div>
        <div class="kpi-val text-blue">${esc(fmtHrs(data.kpi.mttrMs, lang))}</div>
        <div class="kpi-sub">${tr('Waktu pulih rata-rata', 'Mean Time To Repair')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${tr('Rata-rata MTBF', 'Avg MTBF')}</div>
        <div class="kpi-val text-amber">${esc(fmtHrs(data.kpi.mtbfMs, lang))}</div>
        <div class="kpi-sub">${tr('Jeda antar gangguan', 'Mean Time Between Failures')}</div>
      </div>
    </section>

    <!-- SECTION 1: RINGKASAN AKTIVITAS SPK -->
    <section class="report-section">
      <h2>1. ${tr('Ringkasan Aktivitas SPK', 'SPK Activity Summary')} (${data.spkActivities.total})</h2>
      <table class="data-table spk-table ${hasAnyNextImprovement ? '' : 'compact-ni'}">
        <colgroup>
          <col class="c-no" />
          <col class="c-eq" />
          <col class="c-sub" />
          <col class="c-prob" />
          <col class="c-shift" />
          <col class="c-act" />
          <col class="c-pic" />
          <col class="c-start" />
          <col class="c-end" />
          <col class="c-dt" />
          <col class="c-ni" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">No.</th>
            <th>Equipment / SPK</th>
            <th>Sub Equipment</th>
            <th>${tr('Masalah', 'Problem')}</th>
            <th class="center">Shift</th>
            <th>${tr('Perbaikan & Part', 'Action & Parts')}</th>
            <th>PIC</th>
            <th>${tr('Mulai', 'Start')}</th>
            <th>${tr('Selesai', 'End')}</th>
            <th>Downtime</th>
            <th>Next Improvement</th>
          </tr>
        </thead>
        <tbody>${spkRowsHtml}</tbody>
      </table>
    </section>

    <!-- SECTION 2: BACKLOG SPK & IN PROGRESS (TERPISAH JELAS) -->
    <section class="report-section">
      <h2>2. ${tr('Backlog SPK & In Progress', 'SPK Backlog & In Progress')} (${data.backlog.pendingRows.length} Backlog${data.backlog.inProgressRows.length > 0 ? ` + ${data.backlog.inProgressRows.length} In Progress` : ''})</h2>

      <h3>2A. ${tr('Backlog — Open & Pending Part', 'Backlog — Open & Pending Part')} (${data.backlog.pendingRows.length})</h3>
      <table class="data-table backlog-table">
        <colgroup>
          <col class="b-no" />
          <col class="b-spk" />
          <col class="b-tgl" />
          <col class="b-eq" />
          <col class="b-sub" />
          <col class="b-prob" />
          <col class="b-shift" />
          <col class="b-pic" />
          <col class="b-age" />
          <col class="b-st" />
          <col class="b-part" />
          <col class="b-fu" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">No.</th>
            <th>No. SPK</th>
            <th>${tr('Tgl Kejadian', 'Reported')}</th>
            <th>Equipment</th>
            <th>Sub Equipment</th>
            <th>${tr('Masalah', 'Problem')}</th>
            <th class="center">Shift</th>
            <th>PIC</th>
            <th class="center">Aging</th>
            <th class="center">Status</th>
            <th>${tr('Sparepart Ditunggu', 'Waiting Part')}</th>
            <th>${tr('Tindak Lanjut', 'Follow Up')}</th>
          </tr>
        </thead>
        <tbody>${backlogPendingHtml}</tbody>
      </table>

      ${
        data.backlog.inProgressRows.length > 0
          ? `
      <h3>2B. ${tr('Sedang Dikerjakan — In Progress', 'Currently In Progress')} (${data.backlog.inProgressRows.length})</h3>
      <table class="data-table backlog-table">
        <colgroup>
          <col class="b-no" />
          <col class="b-spk" />
          <col class="b-tgl" />
          <col class="b-eq" />
          <col class="b-sub" />
          <col class="b-prob" />
          <col class="b-shift" />
          <col class="b-pic" />
          <col class="b-age" />
          <col class="b-st" />
          <col class="b-part" />
          <col class="b-fu" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">No.</th>
            <th>No. SPK</th>
            <th>${tr('Tgl Kejadian', 'Reported')}</th>
            <th>Equipment</th>
            <th>Sub Equipment</th>
            <th>${tr('Masalah', 'Problem')}</th>
            <th class="center">Shift</th>
            <th>PIC</th>
            <th class="center">Aging</th>
            <th class="center">Status</th>
            <th>${tr('Sparepart', 'Sparepart')}</th>
            <th>${tr('Tindak Lanjut', 'Follow Up')}</th>
          </tr>
        </thead>
        <tbody>${backlogInProgressHtml}</tbody>
      </table>`
          : ''
      }
    </section>

    <!-- SECTION 3: REALISASI PREVENTIVE MAINTENANCE -->
    <section class="report-section">
      <h2>3. ${tr('Realisasi Preventive Maintenance', 'Preventive Maintenance Realization')} (${data.pmRealization.total})</h2>
      <table class="data-table pm-table">
        <colgroup>
          <col style="width:4%" />
          <col style="width:11%" />
          <col style="width:18%" />
          <col style="width:31%" />
          <col style="width:15%" />
          <col style="width:12%" />
          <col style="width:9%" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">No.</th>
            <th>${tr('Tanggal', 'Date')}</th>
            <th>Equipment</th>
            <th>Task &amp; ${tr('Pengukuran', 'Measurements')}</th>
            <th>${tr('Hasil', 'Result')}</th>
            <th>${tr('Eksekutor', 'Executor')}</th>
            <th class="center">Status</th>
          </tr>
        </thead>
        <tbody>${pmRowsHtml}</tbody>
      </table>
    </section>

    <!-- SECTION 4: ANALISIS GRAFIK DOWNTIME, MTTR/MTBF & AVAILABILITY (NATIVE FLOW, ZERO BLANK PAGE) -->
    <section class="report-section">
      <h2>4. ${tr('Analisis Grafik Downtime, MTTR/MTBF & Availability', 'Downtime, MTTR/MTBF & Availability Analysis')}</h2>

      <div class="trend-card">
        <div class="card-head">
          <span>4A. ${tr('Tren Availability Harian', 'Daily Availability Trend')}</span>
          <span class="muted">Target ${data.availabilityTargetPct}% · ${esc(data.period.from)} s/d ${esc(data.period.to)}</span>
        </div>
        ${buildTrendSvg(data, lang)}
      </div>

      <div class="chart-section">
        <h3>4B. ${tr('Downtime per Mesin', 'Downtime by Equipment')}</h3>
        ${buildDowntimeTableHtml(data, lang)}
      </div>

      <div class="chart-section">
        <h3>4C. ${tr('MTTR & MTBF per Mesin (Skala Terpisah)', 'MTTR & MTBF by Equipment (Separate Scales)')}</h3>
        ${buildMttrMtbfTableHtml(data, lang)}
      </div>

      <div class="chart-section">
        <h3>4D. ${tr('Availability per Equipment', 'Availability by Equipment')}</h3>
        ${buildAvailabilityTableHtml(data, lang)}
      </div>
    </section>

    <!-- SECTION 5: PENGESAHAN / TANDA TANGAN RESMI -->
    <section class="signoff-section">
      <div class="signoff-grid">
        <div class="sign-box">
          <div class="sign-role">${tr('Dibuat Oleh,', 'Prepared By,')}</div>
          <div class="sign-space"></div>
          <div class="sign-name">${esc(printedBy)}</div>
          <div class="sign-title">Maintenance Dept.</div>
        </div>
        <div class="sign-box">
          <div class="sign-role">${tr('Diperiksa Oleh,', 'Checked By,')}</div>
          <div class="sign-space"></div>
          <div class="sign-name">&nbsp;</div>
          <div class="sign-title">Manager Maintenance</div>
        </div>
        <div class="sign-box">
          <div class="sign-role">${tr('Disetujui Oleh,', 'Approved By,')}</div>
          <div class="sign-space"></div>
          <div class="sign-name">&nbsp;</div>
          <div class="sign-title">Plant Manager</div>
        </div>
      </div>
    </section>
  </main>`;

  const stylesCss = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0F172A;
      background: #E2E8F0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* Sticky Preview Toolbar (auto-hidden saat cetak) */
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 100;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #0F172A;
      color: #F8FAFC;
      padding: 9px 16px;
      border-bottom: 1px solid #334155;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.25);
    }
    .toolbar-left { display: flex; align-items: center; gap: 10px; }
    .tb-title { font-size: 13px; font-weight: 800; letter-spacing: -0.01em; }
    .toolbar-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .tb-field {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 600;
      color: #CBD5E1;
    }
    .tb-field select {
      border: 1px solid #475569;
      background: #1E293B;
      color: #F8FAFC;
      border-radius: 6px;
      padding: 4px 8px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .tb-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 600;
      color: #E2E8F0;
      cursor: pointer;
      padding: 0 4px;
    }
    .tb-btn {
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .tb-back { background: #334155; color: #FFFFFF; }
    .tb-back:hover { background: #475569; }
    .tb-print { background: #0284C7; color: #FFFFFF; }
    .tb-print:hover { background: #0369A1; }

    /* Paper Sheet Simulation on Screen */
    .sheet {
      background: #FFFFFF;
      margin: 14px auto 28px;
      padding: 10mm;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.14);
      border-radius: 4px;
      width: var(--sheet-w, 297mm);
      max-width: calc(100vw - 24px);
      font-size: var(--base-fs, 8.8px);
      line-height: 1.32;
    }

    /* Paper & Orientation Adaptive Variables */
    body[data-paper="A4"][data-orientation="landscape"] { --sheet-w: 297mm; --base-fs: 8.8px; --tbl-fs: 7.9px; --cell-pad: 3.5px 4.5px; --kpi-cols: 4; }
    body[data-paper="A4"][data-orientation="portrait"]  { --sheet-w: 210mm; --base-fs: 7.8px; --tbl-fs: 6.8px; --cell-pad: 2.5px 3px; --kpi-cols: 4; }
    body[data-paper="F4"][data-orientation="landscape"] { --sheet-w: 330mm; --base-fs: 9px;   --tbl-fs: 8.2px; --cell-pad: 3.5px 5px; --kpi-cols: 4; }
    body[data-paper="F4"][data-orientation="portrait"]  { --sheet-w: 215mm; --base-fs: 7.9px; --tbl-fs: 6.9px; --cell-pad: 2.5px 3px; --kpi-cols: 4; }
    body[data-paper="LETTER"][data-orientation="landscape"] { --sheet-w: 279.4mm; --base-fs: 8.5px; --tbl-fs: 7.6px; --cell-pad: 3px 4px; --kpi-cols: 4; }
    body[data-paper="LETTER"][data-orientation="portrait"]  { --sheet-w: 215.9mm; --base-fs: 7.8px; --tbl-fs: 6.8px; --cell-pad: 2.5px 3px; --kpi-cols: 4; }
    body[data-paper="LEGAL"][data-orientation="landscape"]  { --sheet-w: 355.6mm; --base-fs: 9.2px; --tbl-fs: 8.4px; --cell-pad: 4px 5px; --kpi-cols: 8; }
    body[data-paper="LEGAL"][data-orientation="portrait"]   { --sheet-w: 215.9mm; --base-fs: 7.9px; --tbl-fs: 6.9px; --cell-pad: 2.5px 3px; --kpi-cols: 4; }
    body[data-paper="A3"][data-orientation="landscape"]     { --sheet-w: 420mm; --base-fs: 10px;  --tbl-fs: 9.2px; --cell-pad: 4.5px 6px; --kpi-cols: 8; }
    body[data-paper="A3"][data-orientation="portrait"]      { --sheet-w: 297mm; --base-fs: 9px;   --tbl-fs: 8.1px; --cell-pad: 3.5px 4.5px; --kpi-cols: 4; }

    /* Chart Scope & Signature Toggles */
    body[data-chart-scope="affected"] .zero-impact-row { display: none; }
    body[data-chart-scope="all"] .zero-impact-row { display: table-row; }
    body[data-chart-scope="affected"] .unaffected-summary { display: block; }
    body[data-chart-scope="all"] .unaffected-summary { display: none; }
    body[data-signatures="hide"] .signoff-section { display: none; }

    /* Header / Kop Resmi */
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border-bottom: 2px solid #0F172A;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .brand-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-logo { height: 34px; width: auto; object-fit: contain; display: block; }
    .company-name { font-size: 8.5px; font-weight: 800; letter-spacing: 0.04em; color: #334155; }
    .doc-title { font-size: 14.5px; font-weight: 900; letter-spacing: -0.02em; color: #0F172A; line-height: 1.15; }
    .doc-title span { color: #0284C7; }
    .doc-sub { font-size: 7.5px; color: #64748B; margin-top: 2px; }
    .meta-box {
      text-align: right;
      font-size: 8px;
      color: #334155;
      line-height: 1.42;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 5px;
      padding: 5px 8px;
      flex-shrink: 0;
    }

    body[data-orientation="portrait"] .doc-header { align-items: flex-start; gap: 8px; }
    body[data-orientation="portrait"] .brand-logo { height: 26px; }
    body[data-orientation="portrait"] .doc-title { font-size: 12px; }
    body[data-orientation="portrait"] .meta-box { font-size: 7px; padding: 4px 6px; }

    /* KPI Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(var(--kpi-cols, 4), 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    .kpi {
      border: 1px solid #CBD5E1;
      border-radius: 5px;
      padding: 5px 7px;
      background: #F8FAFC;
    }
    .kpi-label { font-size: 7.2px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.02em; }
    .kpi-val { font-size: 14px; font-weight: 900; line-height: 1.15; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .kpi-sub { font-size: 7px; color: #64748B; margin-top: 1px; }
    body[data-orientation="portrait"] .kpi-val { font-size: 12px; }

    /* Section Headings */
    .report-section { margin-bottom: 10px; }
    h2 {
      font-size: 10.5px;
      font-weight: 800;
      margin: 10px 0 6px;
      padding: 4px 8px;
      background: #F1F5F9;
      border-left: 3.5px solid #0284C7;
      color: #0F172A;
      break-after: avoid;
      page-break-after: avoid;
    }
    h3 {
      font-size: 9px;
      font-weight: 800;
      margin: 7px 0 4px;
      color: #1E293B;
      break-after: avoid;
      page-break-after: avoid;
    }

    /* Tables */
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: var(--tbl-fs, 7.9px);
      table-layout: fixed;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td {
      border: 0.75px solid #CBD5E1;
      padding: var(--cell-pad, 3.5px 4.5px);
      vertical-align: top;
      text-align: left;
      overflow-wrap: break-word;
      word-break: break-word;
    }
    th {
      background: #0F172A;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 7.4px;
      line-height: 1.25;
    }
    tbody tr:nth-child(even) { background: #F8FAFC; }

    /* Column proportions — Landscape SPK */
    .spk-table .c-no    { width: 3.2%; }
    .spk-table .c-eq    { width: 11.5%; }
    .spk-table .c-sub   { width: 10.5%; }
    .spk-table .c-prob  { width: 16%; }
    .spk-table .c-shift { width: 4%; }
    .spk-table .c-act   { width: 19%; }
    .spk-table .c-pic   { width: 8.5%; }
    .spk-table .c-start { width: 6.8%; }
    .spk-table .c-end   { width: 7.2%; }
    .spk-table .c-dt    { width: 6.3%; }
    .spk-table .c-ni    { width: 7%; }

    /* When Next Improvement is mostly empty, give more room to Masalah & Perbaikan */
    .spk-table.compact-ni .c-prob { width: 17.5%; }
    .spk-table.compact-ni .c-act  { width: 20.5%; }
    .spk-table.compact-ni .c-ni   { width: 4%; }

    /* Portrait SPK adjustments */
    body[data-orientation="portrait"] .spk-table .c-no    { width: 3.5%; }
    body[data-orientation="portrait"] .spk-table .c-eq    { width: 12%; }
    body[data-orientation="portrait"] .spk-table .c-sub   { width: 9.5%; }
    body[data-orientation="portrait"] .spk-table .c-prob  { width: 16%; }
    body[data-orientation="portrait"] .spk-table .c-shift { width: 4%; }
    body[data-orientation="portrait"] .spk-table .c-act   { width: 18%; }
    body[data-orientation="portrait"] .spk-table .c-pic   { width: 8.5%; }
    body[data-orientation="portrait"] .spk-table .c-start { width: 7%; }
    body[data-orientation="portrait"] .spk-table .c-end   { width: 7.5%; }
    body[data-orientation="portrait"] .spk-table .c-dt    { width: 7%; }
    body[data-orientation="portrait"] .spk-table .c-ni    { width: 7%; }
    body[data-orientation="portrait"] .spk-table.compact-ni .c-ni { width: 4.5%; }
    body[data-orientation="portrait"] .spk-table.compact-ni .c-act { width: 20.5%; }

    /* Backlog column proportions */
    .backlog-table .b-no    { width: 3%; }
    .backlog-table .b-spk   { width: 5.5%; }
    .backlog-table .b-tgl   { width: 8%; }
    .backlog-table .b-eq    { width: 10.5%; }
    .backlog-table .b-sub   { width: 10%; }
    .backlog-table .b-prob  { width: 16%; }
    .backlog-table .b-shift { width: 3.8%; }
    .backlog-table .b-pic   { width: 8.5%; }
    .backlog-table .b-age   { width: 6.2%; }
    .backlog-table .b-st    { width: 8.5%; }
    .backlog-table .b-part  { width: 9.5%; }
    .backlog-table .b-fu    { width: 10.5%; }

    /* Utilities & Badges */
    .center { text-align: center; }
    .right { text-align: right; }
    .nowrap { white-space: nowrap; }
    body[data-orientation="portrait"] .nowrap { white-space: normal; }
    .muted { color: #64748B; }
    .sub { font-size: 0.88em; color: #64748B; margin-top: 1.5px; line-height: 1.25; }
    .sub-row { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; margin-top: 2px; }
    .spk-no { font-size: 0.9em; font-weight: 700; color: #0369A1; }
    .part-note { font-size: 0.9em; color: #0F766E; margin-top: 2px; padding-top: 2px; border-top: 0.5px dashed #CBD5E1; }
    .danger { color: #DC2626; }
    .text-green { color: #059669; }
    .text-sky { color: #0284C7; }
    .text-blue { color: #1D4ED8; }
    .text-amber { color: #B45309; }
    .text-orange { color: #EA580C; }
    .info-text { color: #0369A1; font-weight: 600; }

    .shift-tag {
      display: inline-block;
      background: #E0F2FE;
      color: #0369A1;
      font-weight: 800;
      font-size: 0.9em;
      padding: 1px 4px;
      border-radius: 3px;
    }
    .pill {
      display: inline-block;
      font-size: 0.86em;
      font-weight: 800;
      padding: 1px 4.5px;
      border-radius: 3px;
      border: 0.5px solid transparent;
      line-height: 1.25;
      white-space: nowrap;
    }
    .pill-ok     { background: #ECFDF5; color: #047857; border-color: #A7F3D0; }
    .pill-warn   { background: #FFFBEB; color: #B45309; border-color: #FDE68A; }
    .pill-danger { background: #FEF2F2; color: #B91C1C; border-color: #FECACA; }
    .pill-info   { background: #EFF6FF; color: #1D4ED8; border-color: #BFDBFE; }
    .pill-muted  { background: #F1F5F9; color: #475569; border-color: #CBD5E1; }

    /* Trend & HTML Bar Charts */
    .trend-card {
      border: 1px solid #CBD5E1;
      border-radius: 6px;
      padding: 7px 9px;
      margin-bottom: 10px;
      background: #FFFFFF;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9px;
      font-weight: 800;
      margin-bottom: 4px;
    }
    .trend-svg { width: 100%; height: auto; max-height: 175px; display: block; }
    .chart-section { margin-bottom: 10px; }
    .metric-table td { vertical-align: middle; }
    .bar-track {
      position: relative;
      width: 100%;
      height: 10px;
      background: #F1F5F9;
      border-radius: 3px;
      overflow: hidden;
    }
    .bar-with-target { overflow: visible; }
    .bar-fill { height: 100%; border-radius: 3px; }
    .bar-sky   { background: #0EA5E9; }
    .bar-blue  { background: #2563EB; }
    .bar-amber { background: #F59E0B; }
    .bar-green { background: #10B981; }
    .bar-red   { background: #DC2626; }
    .bar-slate { background: #94A3B8; }
    .target-tick {
      position: absolute;
      top: -2px;
      bottom: -2px;
      width: 0;
      border-left: 1.5px dashed #0369A1;
    }
    .bar-inline { display: flex; align-items: center; gap: 6px; }
    .bar-inline .bar-track { flex: 1; }
    .bar-val { width: 38px; text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; flex-shrink: 0; }

    .unaffected-summary {
      background: #F8FAFC;
      border: 1px dashed #CBD5E1;
      border-radius: 5px;
      padding: 5px 8px;
      font-size: 7.5px;
      color: #475569;
      line-height: 1.4;
      margin-top: -3px;
      margin-bottom: 8px;
      break-inside: avoid;
    }
    .unaffected-summary strong { color: #0F172A; display: block; margin-bottom: 1.5px; }
    .unaffected-green { background: #F0FDF4; border-color: #BBF7D0; }
    .unaffected-green strong { color: #065F46; }

    /* Official Sign-off Block */
    .signoff-section {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #CBD5E1;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .signoff-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 14px;
      text-align: center;
    }
    .sign-box {
      border: 0.75px solid #E2E8F0;
      border-radius: 5px;
      padding: 6px 8px;
      background: #FAFCFF;
    }
    .sign-role { font-size: 8px; font-weight: 700; color: #475569; }
    .sign-space { height: 42px; }
    .sign-name {
      font-size: 8.5px;
      font-weight: 800;
      color: #0F172A;
      border-bottom: 1px dotted #64748B;
      padding-bottom: 2px;
      margin: 0 12px;
    }
    .sign-title { font-size: 7.5px; color: #64748B; margin-top: 3px; }

    @media print {
      html, body { background: #FFFFFF !important; }
      .print-toolbar { display: none !important; }
      .sheet {
        width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        padding: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
    }
  `;

  const paperMetaJson = JSON.stringify(PAPER_META);
  const footerLeftJs = JSON.stringify(
    lang === 'en' ? 'SUQMA CMMS · Maintenance Report' : 'SUQMA CMMS · Laporan Maintenance'
  );
  const pageWordJs = JSON.stringify(lang === 'en' ? 'Page' : 'Halaman');

  const interactiveScript = `
  <script>
    (function () {
      var PAPER_META = ${paperMetaJson};
      var FOOTER_LEFT = ${footerLeftJs};
      var PAGE_WORD = ${pageWordJs};
      var pageStyleEl = document.getElementById('suqma-page-size');
      var selPaper = document.getElementById('selPaper');
      var selOrient = document.getElementById('selOrient');
      var selScope = document.getElementById('selScope');
      var chkSig = document.getElementById('chkSig');

      function applyLayout() {
        var paper = (selPaper && selPaper.value) || 'A4';
        var orient = (selOrient && selOrient.value) || 'landscape';
        var scope = (selScope && selScope.value) || 'affected';
        var sig = !chkSig || chkSig.checked;

        document.body.setAttribute('data-paper', paper);
        document.body.setAttribute('data-orientation', orient);
        document.body.setAttribute('data-chart-scope', scope);
        document.body.setAttribute('data-signatures', sig ? 'show' : 'hide');

        var m = PAPER_META[paper] || PAPER_META.A4;
        var w = orient === 'landscape' ? m.heightMm : m.widthMm;
        var h = orient === 'landscape' ? m.widthMm : m.heightMm;
        var mt = paper === 'A3' ? '10mm' : orient === 'portrait' ? '8mm' : '9mm';
        var ms = paper === 'A3' ? '10mm' : orient === 'portrait' ? '7.5mm' : '9mm';
        var mb = paper === 'A3' ? '13mm' : '11.5mm';
        if (pageStyleEl) {
          pageStyleEl.textContent =
            '@page { size: ' + w + 'mm ' + h + 'mm; margin: ' + mt + ' ' + ms + ' ' + mb + ' ' + ms + ';' +
            ' @bottom-left { content: "' + FOOTER_LEFT + '"; font-size: 7.5px; color: #64748B; }' +
            ' @bottom-right { content: "' + PAGE_WORD + ' " counter(page) " / " counter(pages); font-size: 7.5px; color: #64748B; } }';
        }
        try {
          localStorage.setItem('suqma_maint_print_prefs_v1', JSON.stringify({
            paperSize: paper,
            orientation: orient,
            chartScope: scope,
            includeSignatures: sig
          }));
        } catch (e) {}
      }

      if (selPaper) selPaper.addEventListener('change', applyLayout);
      if (selOrient) selOrient.addEventListener('change', applyLayout);
      if (selScope) selScope.addEventListener('change', applyLayout);
      if (chkSig) chkSig.addEventListener('change', applyLayout);

      window.suqmaPrintBack = function () {
        if (window.opener && !window.opener.closed) {
          window.close();
          return;
        }
        if (window.history.length > 1) {
          window.history.back();
        } else {
          window.location.href = '/dashboard';
        }
      };

      ${
        autoPrint
          ? `window.addEventListener('load', function () {
               setTimeout(function () { window.print(); }, 260);
             }, { once: true });`
          : ''
      }
    })();
  </script>`;

  const buildDoc = (withInteractive: boolean) => `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SUQMA CMMS — ${tr('Laporan Maintenance', 'Maintenance Report')} (${esc(data.period.from)} s/d ${esc(data.period.to)})</title>
  <style id="suqma-page-size">${initialPageRule}</style>
  <style>${stylesCss}</style>
</head>
<body data-paper="${esc(paperSize)}" data-orientation="${esc(orientation)}" data-chart-scope="${esc(chartScope)}" data-signatures="${includeSignatures ? 'show' : 'hide'}">
  ${baseBodyHtml}
  ${withInteractive ? interactiveScript : ''}
</body>
</html>`;

  const w = window.open('', '_blank', 'width=1280,height=860');
  if (w) {
    w.document.open();
    w.document.write(buildDoc(true));
    w.document.close();
    return;
  }

  // Fallback jika pop-up diblokir browser / WebView Android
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
    doc.write(buildDoc(false));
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
