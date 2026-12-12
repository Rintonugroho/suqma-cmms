'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';

import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import type { report } from '@/lib/availability';

type AvailabilityPayload = ReturnType<typeof report> & {
  scope?: 'PRODUCTION' | 'UTILITY' | 'ALL';
  includeCommissioning?: boolean;
  lifecycleCounts?: {
    active: number;
    commissioning: number;
    onOrder: number;
    inactive: number;
  };
  machines: string[];
  missing: number;
};

const SCOPE_LABELS: Record<'PRODUCTION' | 'UTILITY' | 'ALL', string> = {
  ALL: 'Semua Aset',
  PRODUCTION: 'Produksi',
  UTILITY: 'Utility & Kelistrikan',
};

const PERIOD_LABELS: Record<string, string> = {
  '1': 'Hari Produksi Ini',
  '7': '7 Hari Terakhir',
  '30': '30 Hari Terakhir',
};

const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const pct = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';

const durationHm = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return Math.floor(m / 60) + 'j ' + (m % 60) + 'm';
};

const formatMttr = (ms: number | null | undefined) => {
  if (ms == null || ms <= 0) return '—';
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}j ${rem}m` : `${h} jam`;
};

const formatMtbf = (ms: number | null | undefined) => {
  if (ms == null || ms <= 0) return '—';
  const h = ms / 3600000;
  if (h < 1) return `${Math.round(ms / 60000)} mnt`;
  if (h < 10) return `${h.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`;
  return `${Math.round(h).toLocaleString('id-ID')} jam`;
};

const formatTotalDown = (ms: number) => {
  if (ms <= 0) return '0 mnt';
  const h = ms / 3600000;
  if (h < 1) return `${Math.round(ms / 60000)} mnt`;
  return `${h.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`;
};

const formatTotalDownShort = (ms: number) => {
  if (ms <= 0) return '0 m';
  const h = ms / 3600000;
  if (h < 1) return `${Math.round(ms / 60000)} m`;
  return `${h.toLocaleString('id-ID', { maximumFractionDigits: 1 })} j`;
};

const formatShortDay = (ymd: string | undefined) => {
  if (!ymd) return '—';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${Number(parts[2])} ${MONTHS_ID[Number(parts[1]) - 1] || parts[1]}`;
};

const timeWib = (ms: number) =>
  new Date(ms).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const cardCls =
  'min-w-0 rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export default function AnalisisMaintenance({
  subTab,
  onChangeSubTab,
  onOpenSpkDetail,
  spkSlot,
  pmSlot,
}: {
  subTab: 'AVAILABILITY' | 'SPK' | 'PM';
  onChangeSubTab: (next: 'AVAILABILITY' | 'SPK' | 'PM') => void;
  onOpenSpkDetail: (ticketNo: string, machineName: string) => void;
  spkSlot?: ReactNode;
  pmSlot?: ReactNode;
}) {
  const [days, setDays] = useState('30');
  const { tr } = useAppPreferences();
  const [scope, setScope] = useState<'PRODUCTION' | 'UTILITY' | 'ALL'>('ALL');
  const [machine, setMachine] = useState('');
  const [shift, setShift] = useState('0');
  const [includeCommissioning, setIncludeCommissioning] = useState(false);
  const [showMoreMobileFilters, setShowMoreMobileFilters] = useState(false);
  const [data, setData] = useState<AvailabilityPayload | null>(null);
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<string[]>([]);

  useEffect(() => {
    if (subTab !== 'AVAILABILITY') return;
    const controller = new AbortController();
    let busy = false;

    async function load() {
      if (busy) return;
      busy = true;
      try {
        const params = new URLSearchParams({
          days,
          scope,
          machine,
          shift,
          includeCommissioning: includeCommissioning ? '1' : '0',
        });
        const response = await fetch('/api/availability?' + params.toString(), {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? 'Sesi berakhir. Silakan login kembali.'
              : 'Data availability belum dapat dimuat.',
          );
        }
        const payload: AvailabilityPayload = await response.json();
        if (!controller.signal.aborted) {
          setChoices(payload.machines || []);
          setData(payload);
          setError('');
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Gagal memuat data.');
        }
      } finally {
        busy = false;
      }
    }

    setData(null);
    setError('');
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [days, scope, machine, shift, includeCommissioning, subTab]);

  const series = data?.trend ?? [];
  const hasTrackingData = data ? data.percent !== null || data.down > 0 : false;
  const maxRankingMs = data?.ranking?.[0]?.[1] || 1;

  // Bangun segmen garis & area SVG untuk grafik Tren Availability Harian
  const chartGeometry = useMemo(() => {
    if (!series.length) return { segments: [] as Array<Array<{ x: number; y: number; day: string; value: number }>>, ticks: [] as Array<{ x: number; label: string }> };

    const left = 42;
    const right = 588;
    const top = 14;
    const bottom = 132;
    const height = bottom - top;
    const denom = Math.max(1, series.length - 1);

    const segments: Array<Array<{ x: number; y: number; day: string; value: number }>> = [];
    let current: Array<{ x: number; y: number; day: string; value: number }> = [];

    series.forEach((pt, idx) => {
      if (pt.value === null || !Number.isFinite(pt.value)) {
        if (current.length) {
          segments.push(current);
          current = [];
        }
        return;
      }
      const clamped = Math.max(0, Math.min(100, pt.value));
      const x = left + ((right - left) * idx) / denom;
      const y = bottom - (clamped / 100) * height;
      current.push({ x, y, day: pt.day, value: pt.value });
    });
    if (current.length) segments.push(current);

    // Pilih maksimal 6 label sumbu X agar rapi di desktop & mobile
    const tickIndexes = new Set<number>([0, series.length - 1]);
    const step = Math.max(1, Math.ceil((series.length - 1) / 5));
    for (let i = step; i < series.length - 1; i += step) {
      tickIndexes.add(i);
    }
    const ticks = Array.from(tickIndexes)
      .sort((a, b) => a - b)
      .map((i) => ({
        x: left + ((right - left) * i) / denom,
        label: formatShortDay(series[i]?.day),
      }));

    return { segments, ticks, bottom };
  }, [series]);

  return (
    <section className="space-y-4 overflow-x-clip">
      {/* HEADER + SEGMENTED SUB-TAB SWITCHER (ODOO STYLE BIRU SUQMA) */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center">
        <div>
          <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
            {tr('Analisis Maintenance', 'Maintenance Analytics')}
          </h1>
          <p className="text-[11px] text-slate-500">
            {tr('Tren Availability, Top Downtime, MTTR, MTBF, SPK & Preventive Maintenance', 'Availability Trend, Top Downtime, MTTR, MTBF, Work Orders & PM')}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Tab Analisis Maintenance"
          className="inline-flex w-fit rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
        >
          {(
            [
              ['AVAILABILITY', 'Availability'],
              ['SPK', 'SPK'],
              ['PM', 'PM'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={subTab === key}
              onClick={() => onChangeSubTab(key)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
                subTab === key
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'SPK' && (spkSlot ?? <div className={cardCls}>Memuat analisis SPK…</div>)}
      {subTab === 'PM' && (pmSlot ?? <div className={cardCls}>Memuat analisis PM…</div>)}

      {subTab === 'AVAILABILITY' && (
        <>
          {/* FILTER BAR RINGKAS (PERSIS MOCKUP #2 DESKTOP & MOBILE) */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5">
            {/* Desktop Filter Row */}
            <div className="hidden flex-wrap items-center gap-2 md:flex">
              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-slate-500">{tr('Periode:', 'Period:')}</span>
                <select
                  aria-label="Periode"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="bg-transparent font-bold text-slate-800 focus:outline-none"
                >
                  <option value="1">Hari Produksi Ini</option>
                  <option value="7">7 Hari Terakhir</option>
                  <option value="30">30 Hari Terakhir</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-slate-500">{tr('Cakupan:', 'Scope:')}</span>
                <select
                  aria-label="Cakupan Aset"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as 'PRODUCTION' | 'UTILITY' | 'ALL');
                    setMachine('');
                  }}
                  className="bg-transparent font-bold text-slate-800 focus:outline-none"
                >
                  <option value="ALL">Semua Aset</option>
                  <option value="PRODUCTION">Produksi</option>
                  <option value="UTILITY">Utility &amp; Kelistrikan</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-slate-500">{tr('Mesin:', 'Machine:')}</span>
                <select
                  aria-label="Filter Mesin"
                  value={machine}
                  onChange={(e) => setMachine(e.target.value)}
                  className="max-w-44 bg-transparent font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">Semua Mesin</option>
                  {choices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-slate-500">Shift:</span>
                <select
                  aria-label="Filter Shift"
                  value={shift}
                  onChange={(e) => setShift(e.target.value)}
                  className="bg-transparent font-bold text-slate-800 focus:outline-none"
                >
                  <option value="0">Semua</option>
                  <option value="1">Shift 1 (08–16)</option>
                  <option value="2">Shift 2 (16–00)</option>
                  <option value="3">Shift 3 (00–08)</option>
                </select>
              </label>

              <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={includeCommissioning}
                  onChange={(e) => {
                    setIncludeCommissioning(e.target.checked);
                    setMachine('');
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                />
                <span>
                  Commissioning
                  {data?.lifecycleCounts && data.lifecycleCounts.commissioning > 0
                    ? ` (${data.lifecycleCounts.commissioning})`
                    : ''}
                </span>
              </label>
            </div>

            {/* Mobile Filter Row (2 Dropdown Utama + Toggle Lanjutan) */}
            <div className="space-y-2 md:hidden">
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Periode"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="1">Hari Ini</option>
                  <option value="7">7 Hari</option>
                  <option value="30">30 Hari</option>
                </select>

                <select
                  aria-label="Cakupan Aset"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as 'PRODUCTION' | 'UTILITY' | 'ALL');
                    setMachine('');
                  }}
                  className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="ALL">Semua Aset</option>
                  <option value="PRODUCTION">Produksi</option>
                  <option value="UTILITY">Utility</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowMoreMobileFilters((v) => !v)}
                  className="text-[11px] font-bold text-sky-700"
                >
                  {showMoreMobileFilters ? 'Sembunyikan Filter Mesin & Shift ▴' : 'Filter Mesin & Shift ▾'}
                </button>
                {(machine || shift !== '0' || includeCommissioning) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMachine('');
                      setShift('0');
                      setIncludeCommissioning(false);
                    }}
                    className="text-[11px] font-bold text-rose-600"
                  >
                    Reset
                  </button>
                )}
              </div>

              {showMoreMobileFilters && (
                <div className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-2">
                  <select
                    aria-label="Filter Mesin"
                    value={machine}
                    onChange={(e) => setMachine(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                  >
                    <option value="">Semua Mesin</option>
                    {choices.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter Shift"
                    value={shift}
                    onChange={(e) => setShift(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                  >
                    <option value="0">Semua Shift</option>
                    <option value="1">Shift 1 (08.00–16.00)</option>
                    <option value="2">Shift 2 (16.00–00.00)</option>
                    <option value="3">Shift 3 (00.00–08.00)</option>
                  </select>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={includeCommissioning}
                      onChange={(e) => {
                        setIncludeCommissioning(e.target.checked);
                        setMachine('');
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                    />
                    <span>Sertakan Mesin Commissioning</span>
                  </label>
                </div>
              )}
            </div>

            {/* Info Cakupan & Status Lifecycle Aset */}
            {data && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-sky-50 px-2 py-0.5 font-bold text-sky-800">
                    {SCOPE_LABELS[scope]}
                  </span>
                  <span>· {PERIOD_LABELS[days] || `${days} Hari`}</span>
                  <span>· Hari produksi 08.00 WIB</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {data.lifecycleCounts &&
                    (data.lifecycleCounts.onOrder > 0 ||
                      data.lifecycleCounts.inactive > 0 ||
                      (!includeCommissioning && data.lifecycleCounts.commissioning > 0)) && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                        Dikecualikan:{' '}
                        {[
                          data.lifecycleCounts.onOrder > 0 ? `${data.lifecycleCounts.onOrder} On Order` : '',
                          !includeCommissioning && data.lifecycleCounts.commissioning > 0
                            ? `${data.lifecycleCounts.commissioning} Commissioning`
                            : '',
                          data.lifecycleCounts.inactive > 0 ? `${data.lifecycleCounts.inactive} Nonaktif` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  <span>Pelacakan sejak {timeWib(data.since)} WIB</span>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}

          {!data && !error && (
            <div className={`${cardCls} py-8 text-center text-xs text-slate-500`}>
              Memuat analitik availability &amp; keandalan mesin…
            </div>
          )}

          {data && (
            <>
              {data.missing > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  {data.missing} SPK breakdown aktif belum memiliki waktu stop tercatat. Perhitungan hanya memakai stop tercatat.
                </div>
              )}

              {/* GRAFIK UTAMA: TREN AVAILABILITY HARIAN (LEBAR PENUH) */}
              <div className={cardCls}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                      {tr('Tren Availability Harian', 'Daily Availability Trend')}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {SCOPE_LABELS[scope]} · {series.length} hari produksi · Basis 24 jam/mesin
                    </p>
                  </div>

                  {/* Pill Ringkasan Langsung (Availability %, Stop, SPK Aktif) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-right">
                      <p className="text-[10px] font-semibold text-emerald-700">Availability</p>
                      <p className="text-base font-extrabold leading-tight tabular-nums text-emerald-700">
                        {pct(data.percent)}
                      </p>
                    </div>
                    <div className="hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-right sm:block">
                      <p className="text-[10px] font-semibold text-slate-500">Mesin Stop</p>
                      <p
                        className={`text-base font-extrabold leading-tight tabular-nums ${
                          data.runningStops.length > 0 ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        {data.runningStops.length}
                      </p>
                    </div>
                    <div className="hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-right sm:block">
                      <p className="text-[10px] font-semibold text-slate-500">SPK Aktif</p>
                      <p className="text-base font-extrabold leading-tight tabular-nums text-sky-700">
                        {data.active + data.missing}
                      </p>
                    </div>
                  </div>
                </div>

                {!hasTrackingData && data.now < data.since ? (
                  <p className="mt-4 rounded-lg bg-slate-50 p-4 text-xs text-slate-600">
                    Belum ada data pelacakan pada periode ini.
                  </p>
                ) : (
                  <div className="mt-3">
                    <svg
                      viewBox="0 0 600 156"
                      role="img"
                      aria-label="Tren availability harian"
                      className="max-h-56 w-full"
                    >
                      <defs>
                        <linearGradient id="suqmaAvailGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0284c7" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="#0284c7" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>

                      {/* Grid horizontal 0%, 50%, 85%, 100% */}
                      {[0, 50, 85, 100].map((val) => {
                        const y = 132 - (val / 100) * 118;
                        return (
                          <g key={val}>
                            <line
                              x1="42"
                              x2="588"
                              y1={y}
                              y2={y}
                              stroke={val === 0 ? '#cbd5e1' : '#e2e8f0'}
                              strokeDasharray={val === 85 ? '3 3' : undefined}
                            />
                            <text x="4" y={y + 3} fontSize="9.5" fill="#64748b">
                              {val}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Area & Garis Tren */}
                      {chartGeometry.segments.map((seg, sIdx) => {
                        const linePoints = seg.map((p) => `${p.x},${p.y}`).join(' ');
                        const areaPath =
                          seg.length > 1
                            ? `M ${seg[0].x},${chartGeometry.bottom} ` +
                              seg.map((p) => `L ${p.x},${p.y}`).join(' ') +
                              ` L ${seg[seg.length - 1].x},${chartGeometry.bottom} Z`
                            : '';

                        return (
                          <g key={sIdx}>
                            {areaPath && <path d={areaPath} fill="url(#suqmaAvailGrad)" />}
                            {seg.length > 1 && (
                              <polyline
                                fill="none"
                                stroke="#0284c7"
                                strokeWidth="2.4"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                points={linePoints}
                              />
                            )}
                            {seg.map((p) => (
                              <circle
                                key={p.day}
                                cx={p.x}
                                cy={p.y}
                                r={series.length > 15 ? 2.8 : 3.6}
                                fill="#ffffff"
                                stroke="#0284c7"
                                strokeWidth="2"
                              >
                                <title>
                                  {formatShortDay(p.day)} · Availability {pct(p.value)}
                                </title>
                              </circle>
                            ))}
                          </g>
                        );
                      })}

                      {/* Label sumbu X */}
                      {chartGeometry.ticks.map((tk, idx) => (
                        <text
                          key={`${tk.label}-${idx}`}
                          x={tk.x}
                          y="150"
                          textAnchor={
                            idx === 0
                              ? 'start'
                              : idx === chartGeometry.ticks.length - 1
                                ? 'end'
                                : 'middle'
                          }
                          fontSize="9.5"
                          fill="#64748b"
                        >
                          {tk.label}
                        </text>
                      ))}
                    </svg>
                  </div>
                )}
              </div>

              {/* BAGIAN BAWAH: TOP 5 MESIN DOWNTIME (KIRI) + MTTR / MTBF / TOTAL DOWNTIME (KANAN) */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* KIRI (7 KOLOM): TOP 5 MESIN DOWNTIME TERBANYAK */}
                <div className={`${cardCls} lg:col-span-7`}>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                      {tr('Top 5 Mesin Downtime Terbanyak', 'Top 5 Highest Downtime Machines')}
                    </h2>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {SCOPE_LABELS[scope]}
                    </span>
                  </div>

                  {!data.ranking.length ? (
                    <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-8 text-center text-xs text-slate-500">
                      Belum ada downtime breakdown tercatat pada periode ini.
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {data.ranking.map(([m, ms], idx) => {
                        const widthPct = Math.max(6, (100 * ms) / maxRankingMs);
                        return (
                          <div key={m} className="grid grid-cols-12 items-center gap-2 text-xs">
                            <span
                              className="col-span-5 truncate font-semibold text-slate-700 sm:col-span-4"
                              title={m}
                            >
                              {idx + 1}. {m}
                            </span>
                            <div className="col-span-5 h-3.5 overflow-hidden rounded-md bg-slate-100 sm:col-span-6">
                              <div
                                className={`h-full rounded-md transition-all ${
                                  idx === 0 ? 'bg-sky-700' : idx === 1 ? 'bg-sky-600' : 'bg-sky-400'
                                }`}
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                            <span className="col-span-2 text-right font-bold tabular-nums text-slate-800">
                              {durationHm(ms)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* KANAN (5 KOLOM) — DESKTOP: MTTR + MTBF + TOTAL DOWNTIME (PERSIS MOCKUP DESKTOP #2) */}
                <div className="hidden space-y-3 lg:col-span-5 lg:block">
                  <div className="grid grid-cols-2 gap-3">
                    <div className={cardCls}>
                      <p className="text-xs font-semibold text-slate-500">MTTR:</p>
                      <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                        {formatMttr(data.mttrMs)}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        Rata-rata durasi pemulihan
                      </p>
                    </div>

                    <div className={cardCls}>
                      <p className="text-xs font-semibold text-slate-500">MTBF:</p>
                      <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                        {formatMtbf(data.mtbfMs)}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        Rata-rata antar gangguan
                      </p>
                    </div>
                  </div>

                  <div className={cardCls}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-500">Total Downtime:</p>
                        <p className="mt-1 text-2xl font-extrabold tabular-nums text-sky-700">
                          {formatTotalDown(data.down)}
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">
                        {data.failureCount} kejadian
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Rincian: <strong>{durationHm(data.down)}</strong> · Mesin stop saat ini:{' '}
                      <strong className={data.runningStops.length > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                        {data.runningStops.length}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* MOBILE / TABLET STRIP 3 KOLOM: MTTR | MTBF | TOTAL (PERSIS MOCKUP MOBILE #2) */}
                <div className="rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:hidden">
                  <div className="grid grid-cols-3 divide-x divide-slate-200">
                    <div className="px-2.5 py-3 text-center">
                      <p className="text-[11px] font-semibold text-slate-500">MTTR</p>
                      <p className="mt-1 text-base font-extrabold tabular-nums text-slate-900">
                        {formatMttr(data.mttrMs)}
                      </p>
                    </div>
                    <div className="px-2.5 py-3 text-center">
                      <p className="text-[11px] font-semibold text-slate-500">MTBF</p>
                      <p className="mt-1 text-base font-extrabold tabular-nums text-slate-900">
                        {formatMtbf(data.mtbfMs)}
                      </p>
                    </div>
                    <div className="px-2.5 py-3 text-center">
                      <p className="text-[11px] font-semibold text-slate-500">Total</p>
                      <p className="mt-1 text-base font-extrabold tabular-nums text-sky-700">
                        {formatTotalDownShort(data.down)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* DAFTAR MESIN MASIH STOP SAAT INI */}
              <div className={cardCls}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                      {tr('Mesin Masih Stop', 'Currently Stopped Machines')}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Status breakdown aktif secara real-time
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      data.runningStops.length > 0
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {data.runningStops.length > 0
                      ? `${data.runningStops.length} Stop Saat Ini`
                      : 'Semua Berjalan'}
                  </span>
                </div>

                {!data.runningStops.length ? (
                  <p className="mt-3 text-xs text-slate-500">
                    Tidak ada mesin yang masih stop saat ini pada cakupan {SCOPE_LABELS[scope]}.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100">
                    {data.runningStops.map((s) => (
                      <div
                        key={s.machine}
                        className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                            {s.machine}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Mulai stop: {timeWib(s.start)} WIB · SPK #{s.tickets.join(', #')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-rose-50 px-2.5 py-1 text-xs font-bold tabular-nums text-rose-700">
                            {durationHm(data.now - s.start)}
                          </span>
                          {s.tickets[0] && (
                            <button
                              type="button"
                              onClick={() => onOpenSpkDetail(String(s.tickets[0]), s.machine)}
                              className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
                            >
                              Detail SPK
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
