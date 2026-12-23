'use client';

import { useMemo, useState } from 'react';
import type { EquipmentDowntimeRow } from '@/lib/maintenanceReport';
import type { TrendPoint } from '@/lib/availability';

export function formatDurationCompact(ms: number | null, lang: 'id' | 'en'): string {
  if (ms === null || !Number.isFinite(ms)) return 'N/A';
  const totalMin = Math.round(ms / 60000);
  if (totalMin <= 0) return '0m';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return lang === 'en' ? `${h}h ${m}m` : `${h}j ${m}m`;
  if (h > 0) return lang === 'en' ? `${h}h` : `${h}j`;
  return `${m}m`;
}

export function formatHoursNumber(ms: number | null, lang: 'id' | 'en'): string {
  if (ms === null || !Number.isFinite(ms)) return 'N/A';
  const hrs = ms / 3600000;
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(hrs);
}

export function formatPctLocale(pct: number | null, lang: 'id' | 'en'): string {
  if (pct === null || !Number.isFinite(pct)) return 'N/A';
  return (
    new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(pct) + '%'
  );
}

function formatShortDay(ymd: string, lang: 'id' | 'en'): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3) return ymd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

/* -------------------------------------------------------------------------- */
/* 1. GRAFIK DOWNTIME PER MESIN (SELURUH MESIN AKTIF — HORIZONTAL BAR)        */
/* -------------------------------------------------------------------------- */
export function DowntimeByEquipmentChart({
  rows,
  unavailable,
  errorText,
  lang,
}: {
  rows: EquipmentDowntimeRow[];
  unavailable: boolean;
  errorText: string | null;
  lang: 'id' | 'en';
}) {
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);
  const [hovered, setHovered] = useState<string | null>(null);
  const [onlyWithDowntime, setOnlyWithDowntime] = useState(false);

  const visibleRows = useMemo(
    () => (onlyWithDowntime ? rows.filter((r) => r.downMs > 0) : rows),
    [rows, onlyWithDowntime]
  );

  const maxDownMs = useMemo(
    () => visibleRows.reduce((m, r) => Math.max(m, r.downMs), 0),
    [visibleRows]
  );

  const hoveredItem = hovered ? visibleRows.find((r) => r.machine === hovered) ?? null : null;

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold tracking-tight text-[#0F172A]">
            {tr('Downtime per Mesin', 'Downtime by Equipment')}
          </h3>
          <p className="text-[11.5px] text-[#64748B]">
            {tr(
              `Seluruh ${rows.length} mesin aktif (interval stop tumpang tindih digabung)`,
              `All ${rows.length} active machines (overlapping stops merged)`
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyWithDowntime((v) => !v)}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            onlyWithDowntime
              ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
              : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
          }`}
        >
          {onlyWithDowntime
            ? tr('Hanya yang Downtime', 'Downtime Only')
            : tr('Semua Mesin Aktif', 'All Active Machines')}
        </button>
      </div>

      {unavailable ? (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {errorText || tr('Data downtime tidak tersedia saat ini.', 'Downtime data is currently unavailable.')}
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-[#CBD5E1] bg-slate-50/70 p-6 text-center text-xs text-[#64748B]">
          {tr('Tidak ada data downtime pada filter terpilih.', 'No downtime recorded for the selected filters.')}
        </div>
      ) : (
        <>
          {/* Fixed-height info bar (selalu terpasang agar 0px layout shift saat hover) */}
          <div
            className={`mt-2.5 flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 text-[11.5px] transition-colors ${
              hoveredItem
                ? 'border-sky-200 bg-sky-50/80 text-[#0F172A]'
                : 'border-slate-200/80 bg-slate-50/70 text-[#64748B]'
            }`}
          >
            {hoveredItem ? (
              <>
                <span className="min-w-0 truncate font-bold">{hoveredItem.machine}</span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-[#334155]">
                  <strong>{formatDurationCompact(hoveredItem.downMs, lang)}</strong> ·{' '}
                  <strong>{hoveredItem.breakdownCount}</strong> BD ·{' '}
                  <strong>{hoveredItem.contributionPct}%</strong>
                </span>
              </>
            ) : (
              <span className="truncate">
                {tr('Arahkan kursor / ketuk mesin untuk melihat rincian downtime & kontribusi.', 'Hover or tap a machine for downtime & contribution details.')}
              </span>
            )}
          </div>

          <div
            onMouseLeave={() => setHovered(null)}
            className="mt-2.5 max-h-[380px] space-y-2 overflow-y-auto pr-1"
          >
            {visibleRows.map((item) => {
              const pctWidth = maxDownMs > 0 ? Math.max(item.downMs > 0 ? 4 : 0, (item.downMs / maxDownMs) * 100) : 0;
              const isActive = hovered === item.machine;
              return (
                <div
                  key={item.machine}
                  onMouseEnter={() => setHovered(item.machine)}
                  onClick={() => setHovered((cur) => (cur === item.machine ? null : item.machine))}
                  className={`grid cursor-pointer grid-cols-12 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors ${
                    isActive ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="col-span-4 min-w-0 sm:col-span-3">
                    <p className="truncate text-[12px] font-bold text-[#0F172A]" title={item.machine}>
                      {item.machine}
                    </p>
                    <p className="text-[10.5px] tabular-nums text-[#64748B]">
                      {item.breakdownCount} BD · {item.contributionPct}%
                    </p>
                  </div>
                  <div className="col-span-5 sm:col-span-6">
                    <div className="h-5 w-full overflow-hidden rounded-md bg-slate-100">
                      <div
                        className="h-full rounded-md bg-[#0EA5E9] transition-[width] duration-200"
                        style={{ width: `${pctWidth}%` }}
                      />
                    </div>
                  </div>
                  <div className="col-span-3 text-right">
                    <span className="text-[12px] font-extrabold tabular-nums text-[#0F172A]">
                      {formatDurationCompact(item.downMs, lang)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. GRAFIK MTTR & MTBF PER MESIN (SKALA TERPISAH & JELAS — SELURUH MESIN)   */
/* -------------------------------------------------------------------------- */
export function MttrMtbfChart({
  rows,
  unavailable,
  lang,
}: {
  rows: EquipmentDowntimeRow[];
  unavailable: boolean;
  lang: 'id' | 'en';
}) {
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);
  const [hovered, setHovered] = useState<string | null>(null);
  const [onlyMeasured, setOnlyMeasured] = useState(false);

  const visibleRows = useMemo(
    () =>
      onlyMeasured
        ? rows.filter((r) => r.mttrMs !== null || r.mtbfMs !== null)
        : rows,
    [rows, onlyMeasured]
  );

  const maxMttr = useMemo(
    () => visibleRows.reduce((m, r) => Math.max(m, r.mttrMs ?? 0), 0),
    [visibleRows]
  );
  const maxMtbf = useMemo(
    () => visibleRows.reduce((m, r) => Math.max(m, r.mtbfMs ?? 0), 0),
    [visibleRows]
  );

  const hoveredItem = hovered ? visibleRows.find((r) => r.machine === hovered) ?? null : null;

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold tracking-tight text-[#0F172A]">
            {tr('MTTR & MTBF per Mesin', 'MTTR & MTBF by Equipment')}
          </h3>
          <p className="text-[11.5px] text-[#64748B]">
            {tr(
              'Skala terpisah (jam) · Rumus identik Analisis Availability',
              'Separate scales (hours) · Same formula as Availability Analytics'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2.5 text-[11px] font-semibold text-[#334155]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#2563EB]" />
              {tr('MTTR (jam)', 'MTTR (hrs)')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#F59E0B]" />
              {tr('MTBF (jam)', 'MTBF (hrs)')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOnlyMeasured((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              onlyMeasured
                ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
                : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
            }`}
          >
            {onlyMeasured ? tr('Ada Data MTTR/MTBF', 'With MTTR/MTBF') : tr('Semua Mesin', 'All Machines')}
          </button>
        </div>
      </div>

      {unavailable ? (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {tr('Perhitungan MTTR & MTBF tidak tersedia saat data availability gagal dimuat.', 'MTTR & MTBF unavailable while availability data failed to load.')}
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-[#CBD5E1] bg-slate-50/70 p-6 text-center text-xs text-[#64748B]">
          {tr('Belum cukup data episode gangguan selesai untuk menghitung MTTR/MTBF.', 'Insufficient recovered failure episodes to compute MTTR/MTBF.')}
        </div>
      ) : (
        <>
          {/* Fixed-height info bar */}
          <div
            className={`mt-2.5 flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 text-[11.5px] transition-colors ${
              hoveredItem
                ? 'border-sky-200 bg-sky-50/80 text-[#0F172A]'
                : 'border-slate-200/80 bg-slate-50/70 text-[#64748B]'
            }`}
          >
            {hoveredItem ? (
              <>
                <span className="min-w-0 truncate font-bold">{hoveredItem.machine}</span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-[#334155]">
                  MTTR <strong>{hoveredItem.mttrMs !== null ? `${formatHoursNumber(hoveredItem.mttrMs, lang)}${lang === 'en' ? 'h' : 'j'}` : 'N/A'}</strong> · MTBF{' '}
                  <strong>{hoveredItem.mtbfMs !== null ? `${formatHoursNumber(hoveredItem.mtbfMs, lang)}${lang === 'en' ? 'h' : 'j'}` : 'N/A'}</strong>{' '}
                  ({hoveredItem.resolvedBreakdownCount}/{hoveredItem.breakdownCount})
                </span>
              </>
            ) : (
              <span className="truncate">
                {tr('Arahkan kursor / ketuk mesin untuk melihat rincian MTTR, MTBF & episode selesai.', 'Hover or tap a machine for MTTR, MTBF & resolved episodes.')}
              </span>
            )}
          </div>

          {/* Header skala terpisah */}
          <div className="mt-2.5 grid grid-cols-12 gap-2 border-b border-[#E2E8F0] pb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
            <span className="col-span-4">{tr('Mesin', 'Equipment')}</span>
            <span className="col-span-4">
              MTTR ({tr('Maks', 'Max')} {maxMttr > 0 ? `${formatHoursNumber(maxMttr, lang)}j` : '0'})
            </span>
            <span className="col-span-4">
              MTBF ({tr('Maks', 'Max')} {maxMtbf > 0 ? `${formatHoursNumber(maxMtbf, lang)}j` : '0'})
            </span>
          </div>

          <div
            onMouseLeave={() => setHovered(null)}
            className="mt-2 max-h-[340px] space-y-2 overflow-y-auto pr-1"
          >
            {visibleRows.map((item) => {
              const mttrW =
                item.mttrMs !== null && maxMttr > 0
                  ? Math.max(6, (item.mttrMs / maxMttr) * 100)
                  : 0;
              const mtbfW =
                item.mtbfMs !== null && maxMtbf > 0
                  ? Math.max(6, (item.mtbfMs / maxMtbf) * 100)
                  : 0;
              const isActive = hovered === item.machine;
              return (
                <div
                  key={item.machine}
                  onMouseEnter={() => setHovered(item.machine)}
                  onClick={() => setHovered((cur) => (cur === item.machine ? null : item.machine))}
                  className={`grid cursor-pointer grid-cols-12 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors ${
                    isActive ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="col-span-4 min-w-0">
                    <p className="truncate text-[12px] font-bold text-[#0F172A]" title={item.machine}>
                      {item.machine}
                    </p>
                  </div>

                  {/* Skala MTTR */}
                  <div className="col-span-4 flex items-center gap-1.5">
                    <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
                      {item.mttrMs !== null && (
                        <div
                          className="h-full rounded bg-[#2563EB]"
                          style={{ width: `${mttrW}%` }}
                        />
                      )}
                    </div>
                    <span className="w-11 shrink-0 text-right text-[11px] font-bold tabular-nums text-[#1E3A8A]">
                      {item.mttrMs !== null ? `${formatHoursNumber(item.mttrMs, lang)}${lang === 'en' ? 'h' : 'j'}` : 'N/A'}
                    </span>
                  </div>

                  {/* Skala MTBF */}
                  <div className="col-span-4 flex items-center gap-1.5">
                    <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
                      {item.mtbfMs !== null && (
                        <div
                          className="h-full rounded bg-[#F59E0B]"
                          style={{ width: `${mtbfW}%` }}
                        />
                      )}
                    </div>
                    <span className="w-12 shrink-0 text-right text-[11px] font-bold tabular-nums text-[#92400E]">
                      {item.mtbfMs !== null ? `${formatHoursNumber(item.mtbfMs, lang)}${lang === 'en' ? 'h' : 'j'}` : 'N/A'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. GRAFIK AVAILABILITY: TREN HARIAN (LINE/AREA) + PER EQUIPMENT (BAR)      */
/* -------------------------------------------------------------------------- */
export function AvailabilityChartsSection({
  trend,
  byEquipment,
  overallPct,
  targetPct,
  unavailable,
  errorText,
  lang,
}: {
  trend: TrendPoint[];
  byEquipment: EquipmentDowntimeRow[];
  overallPct: number | null;
  targetPct: number;
  unavailable: boolean;
  errorText: string | null;
  lang: 'id' | 'en';
}) {
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredEq, setHoveredEq] = useState<string | null>(null);

  const geom = useMemo(() => {
    const W = 560;
    const H = 210;
    const padL = 48;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const validVals = trend
      .map((t) => t.value)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    if (validVals.length === 0) {
      return {
        W,
        H,
        padL,
        padR,
        padT,
        padB,
        yMin: 90,
        yMax: 100,
        ticks: [90, 95, 100],
        points: [] as Array<{ x: number; y: number | null; item: TrendPoint; idx: number }>,
        linePath: '',
        areaPath: '',
        targetY: padT + plotH * 0.5,
      };
    }

    const rawMin = Math.min(...validVals, targetPct);
    const span = Math.max(100 - rawMin, 4);
    const yMin = Math.max(0, Math.floor((rawMin - span * 0.25) / 2) * 2);
    const yMax = 100;
    const yRange = Math.max(yMax - yMin, 2);
    const tickStep = yRange <= 6 ? 1 : yRange <= 12 ? 2 : yRange <= 25 ? 5 : 10;
    const ticks: number[] = [];
    for (let v = yMin; v <= yMax; v += tickStep) ticks.push(v);
    if (ticks[ticks.length - 1] !== 100) ticks.push(100);

    const stepX = trend.length > 1 ? plotW / (trend.length - 1) : 0;
    const toY = (v: number) => padT + ((yMax - v) / yRange) * plotH;

    const points = trend.map((item, idx) => {
      const x = trend.length === 1 ? padL + plotW / 2 : padL + idx * stepX;
      const y = item.value !== null && Number.isFinite(item.value) ? toY(item.value) : null;
      return { x, y, item, idx };
    });

    const validPts = points.filter((p): p is { x: number; y: number; item: TrendPoint; idx: number } => p.y !== null);
    let linePath = '';
    let areaPath = '';
    if (validPts.length > 0) {
      linePath = validPts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ');
      const baseY = (padT + plotH).toFixed(1);
      areaPath = `${linePath} L ${validPts[validPts.length - 1].x.toFixed(1)} ${baseY} L ${validPts[0].x.toFixed(1)} ${baseY} Z`;
    }

    const clampedTarget = Math.min(yMax, Math.max(yMin, targetPct));
    const targetY = toY(clampedTarget);

    return { W, H, padL, padR, padT, padB, yMin, yMax, ticks, points, linePath, areaPath, targetY };
  }, [trend, targetPct]);

  const hoveredPoint = hoveredIdx !== null && geom.points[hoveredIdx] ? geom.points[hoveredIdx] : null;
  const hoveredEqItem = hoveredEq ? byEquipment.find((r) => r.machine === hoveredEq) ?? null : null;

  const overallToneCls =
    overallPct === null
      ? 'text-[#64748B]'
      : overallPct >= targetPct
        ? 'text-[#059669]'
        : overallPct >= 85
          ? 'text-[#D97706]'
          : 'text-[#DC2626]';

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {/* A. DAILY AVAILABILITY TREND (LINE/AREA CHART) */}
      <div className="flex min-w-0 flex-col rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-bold tracking-tight text-[#0F172A]">
              {tr('Tren Availability Harian', 'Daily Availability Trend')}
            </h3>
            <p className="text-[11.5px] text-[#64748B]">
              {tr(`Target Availability: ${targetPct}% · Hari produksi 08.00 WIB`, `Target Availability: ${targetPct}% · 08:00 WIB production day`)}
            </p>
          </div>
          <span className={`text-[20px] font-black leading-none tabular-nums ${overallToneCls}`}>
            {unavailable ? 'N/A' : formatPctLocale(overallPct, lang)}
          </span>
        </div>

        {unavailable ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {errorText || tr('Data tren availability gagal dimuat.', 'Failed to load availability trend.')}
          </div>
        ) : geom.points.every((p) => p.y === null) ? (
          <div className="mt-4 rounded-lg border border-dashed border-[#CBD5E1] bg-slate-50/70 p-6 text-center text-xs text-[#64748B]">
            {tr('Belum ada data availability valid pada periode ini.', 'No valid availability data in this period.')}
          </div>
        ) : (
          <>
            {/* Fixed-height info bar */}
            <div
              className={`mt-2.5 flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 text-[11.5px] transition-colors ${
                hoveredPoint
                  ? 'border-emerald-200 bg-emerald-50/80 text-[#0F172A]'
                  : 'border-slate-200/80 bg-slate-50/70 text-[#64748B]'
              }`}
            >
              {hoveredPoint ? (
                <>
                  <span className="shrink-0 font-bold">{formatShortDay(hoveredPoint.item.day, lang)}</span>
                  <span className="min-w-0 truncate whitespace-nowrap tabular-nums text-[#334155]">
                    {tr('Tersedia', 'Avail')} <strong>{formatDurationCompact(hoveredPoint.item.availableMs, lang)}</strong> ·{' '}
                    {tr('Down', 'Down')} <strong>{formatDurationCompact(hoveredPoint.item.downMs, lang)}</strong> ·{' '}
                    <strong>{formatPctLocale(hoveredPoint.item.value, lang)}</strong>
                  </span>
                </>
              ) : (
                <span className="truncate">
                  {tr('Arahkan kursor / ketuk titik tanggal untuk melihat rincian available time & downtime.', 'Hover or tap any date point for available time & downtime details.')}
                </span>
              )}
            </div>

            <div className="mt-2 w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${geom.W} ${geom.H}`}
                className="h-[205px] w-full min-w-[320px]"
                role="img"
                aria-label={tr('Grafik tren availability harian', 'Daily availability trend chart')}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id="suqmaAvailAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.30" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid & Y Labels */}
                {geom.ticks.map((tick) => {
                  const y = geom.padT + ((geom.yMax - tick) / Math.max(geom.yMax - geom.yMin, 1)) * (geom.H - geom.padT - geom.padB);
                  return (
                    <g key={tick}>
                      <line x1={geom.padL} x2={geom.W - geom.padR} y1={y} y2={y} stroke="#E2E8F0" strokeWidth="1" />
                      <text x={geom.padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#64748B">
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {/* Target Line */}
                <line
                  x1={geom.padL}
                  x2={geom.W - geom.padR}
                  y1={geom.targetY}
                  y2={geom.targetY}
                  stroke="#0284C7"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                />
                <text
                  x={geom.W - geom.padR - 2}
                  y={geom.targetY - 4}
                  textAnchor="end"
                  fontSize="9.5"
                  fontWeight="700"
                  fill="#0369A1"
                >
                  Target {targetPct}%
                </text>

                {/* Area & Line */}
                {geom.areaPath && <path d={geom.areaPath} fill="url(#suqmaAvailAreaGrad)" />}
                {geom.linePath && (
                  <path
                    d={geom.linePath}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Points & X Labels */}
                {geom.points.map((pt, i) => {
                  const showLabel =
                    geom.points.length <= 8 ||
                    i === 0 ||
                    i === geom.points.length - 1 ||
                    i % Math.ceil(geom.points.length / 7) === 0;
                  const isActive = hoveredIdx === i;
                  return (
                    <g key={pt.item.day}>
                      {showLabel && (
                        <text
                          x={pt.x}
                          y={geom.H - 10}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#64748B"
                        >
                          {formatShortDay(pt.item.day, lang)}
                        </text>
                      )}
                      {pt.y !== null && (
                        <>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="14"
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredIdx(i)}
                            onClick={() => setHoveredIdx((cur) => (cur === i ? null : i))}
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 5.2 : 3.8}
                            fill="#FFFFFF"
                            stroke="#059669"
                            strokeWidth={isActive ? 2.6 : 2.2}
                            className="pointer-events-none"
                          />
                          {geom.points.length <= 10 && (
                            <text
                              x={pt.x}
                              y={pt.y - 8}
                              textAnchor="middle"
                              fontSize="9.5"
                              fontWeight="700"
                              fill="#0F172A"
                              className="pointer-events-none"
                            >
                              {formatPctLocale(pt.item.value, lang)}
                            </text>
                          )}
                        </>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </>
        )}
      </div>

      {/* B. AVAILABILITY PER EQUIPMENT (HORIZONTAL BAR CHART) */}
      <div className="flex min-w-0 flex-col rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-bold tracking-tight text-[#0F172A]">
              {tr('Availability per Equipment', 'Availability by Equipment')}
            </h3>
            <p className="text-[11.5px] text-[#64748B]">
              {tr(
                `Diurutkan dari terendah · Garis target ${targetPct}%`,
                `Sorted lowest first · Target line ${targetPct}%`
              )}
            </p>
          </div>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#334155]">
            {byEquipment.length} {tr('mesin', 'machines')}
          </span>
        </div>

        {unavailable ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {tr('Data availability per mesin tidak tersedia.', 'Per-equipment availability data is unavailable.')}
          </div>
        ) : byEquipment.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-[#CBD5E1] bg-slate-50/70 p-6 text-center text-xs text-[#64748B]">
            {tr('Tidak ada mesin aktif yang memenuhi syarat pada filter ini.', 'No eligible active equipment for this filter.')}
          </div>
        ) : (
          <>
            {/* Fixed-height info bar */}
            <div
              className={`mt-2.5 flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 text-[11.5px] transition-colors ${
                hoveredEqItem
                  ? 'border-sky-200 bg-sky-50/80 text-[#0F172A]'
                  : 'border-slate-200/80 bg-slate-50/70 text-[#64748B]'
              }`}
            >
              {hoveredEqItem ? (
                <>
                  <span className="min-w-0 truncate font-bold">{hoveredEqItem.machine}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-[#334155]">
                    {tr('Tersedia', 'Avail')} <strong>{formatDurationCompact(hoveredEqItem.availableMs, lang)}</strong> ·{' '}
                    Down <strong>{formatDurationCompact(hoveredEqItem.downMs, lang)}</strong> ·{' '}
                    <strong>{formatPctLocale(hoveredEqItem.availabilityPct, lang)}</strong>
                  </span>
                </>
              ) : (
                <span className="truncate">
                  {tr('Arahkan kursor / ketuk mesin untuk melihat available time & downtime.', 'Hover or tap a machine for available time & downtime.')}
                </span>
              )}
            </div>

            <div
              onMouseLeave={() => setHoveredEq(null)}
              className="mt-2.5 max-h-[250px] space-y-2 overflow-y-auto pr-1"
            >
              {byEquipment.map((item) => {
                const pct = item.availabilityPct;
                const barCls =
                  pct === null
                    ? 'bg-slate-300'
                    : pct >= targetPct
                      ? 'bg-[#10B981]'
                      : pct >= 85
                        ? 'bg-[#F59E0B]'
                        : 'bg-[#DC2626]';
                const textCls =
                  pct === null
                    ? 'text-[#64748B]'
                    : pct >= targetPct
                      ? 'text-[#059669]'
                      : pct >= 85
                        ? 'text-[#D97706]'
                        : 'text-[#DC2626]';
                const isActive = hoveredEq === item.machine;

                return (
                  <div
                    key={item.machine}
                    onMouseEnter={() => setHoveredEq(item.machine)}
                    onClick={() => setHoveredEq((cur) => (cur === item.machine ? null : item.machine))}
                    className={`grid cursor-pointer grid-cols-12 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors ${
                      isActive ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="col-span-4 truncate text-[12px] font-bold text-[#0F172A]" title={item.machine}>
                      {item.machine}
                    </span>
                    <div className="relative col-span-6 h-4 overflow-hidden rounded bg-slate-100">
                      {pct !== null && (
                        <div
                          className={`h-full rounded ${barCls}`}
                          style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                        />
                      )}
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-[#0369A1]"
                        style={{ left: `${targetPct}%` }}
                        title={`Target ${targetPct}%`}
                      />
                    </div>
                    <span className={`col-span-2 text-right text-[12px] font-extrabold tabular-nums ${textCls}`}>
                      {formatPctLocale(pct, lang)}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
