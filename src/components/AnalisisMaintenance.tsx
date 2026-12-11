'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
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

const pct = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';

const duration = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return Math.floor(m / 60) + 'j ' + (m % 60) + 'm';
};

const timeWib = (ms: number) =>
  new Date(ms).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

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
  const [days, setDays] = useState('1');
  const [scope, setScope] = useState<'PRODUCTION' | 'UTILITY' | 'ALL'>('ALL');
  const [machine, setMachine] = useState('');
  const [shift, setShift] = useState('0');
  const [includeCommissioning, setIncludeCommissioning] = useState(false);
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
        const params = new URLSearchParams({ days, scope, machine, shift, includeCommissioning: includeCommissioning ? '1' : '0' });
        const response = await fetch('/api/availability?' + params.toString(), {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? 'Sesi berakhir. Silakan login kembali.'
              : 'Data availability belum dapat dimuat.'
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

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Analisis Maintenance</h1>
          <p className="text-xs text-slate-500">
            Pemantauan Availability, Downtime Breakdown, SPK, dan Preventive Maintenance
          </p>
        </div>
        <div role="tablist" aria-label="Tab Analisis Maintenance" className="flex flex-wrap gap-1.5">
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
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                subTab === key
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'SPK' && (spkSlot ?? <div className={cardCls}>Memuat analisis SPK...</div>)}
      {subTab === 'PM' && (pmSlot ?? <div className={cardCls}>Memuat analisis PM...</div>)}

      {subTab === 'AVAILABILITY' && (
        <>
          <div className={cardCls}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Periode
                <select
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                >
                  <option value="1">Hari Ini</option>
                  <option value="7">7 Hari</option>
                  <option value="30">30 Hari</option>
                </select>
              </label>

              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Cakupan Aset
                <select
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as 'PRODUCTION' | 'UTILITY' | 'ALL');
                    setMachine('');
                  }}
                >
                  <option value="ALL">Semua Aset</option>
                  <option value="PRODUCTION">Produksi</option>
                  <option value="UTILITY">Utility &amp; Kelistrikan</option>
                </select>
              </label>

              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Mesin
                <select
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  value={machine}
                  onChange={(e) => setMachine(e.target.value)}
                >
                  <option value="">Semua Mesin</option>
                  {choices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Shift
                <select
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  value={shift}
                  onChange={(e) => setShift(e.target.value)}
                >
                  <option value="0">Semua Shift</option>
                  <option value="1">Shift 1 (08.00–16.00)</option>
                  <option value="2">Shift 2 (16.00–00.00)</option>
                  <option value="3">Shift 3 (00.00–08.00)</option>
                </select>
              </label>
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </div>
          )}

          {!data && !error && (
            <div className={cardCls}>
              <p className="text-sm text-slate-600">Memuat data availability mesin…</p>
            </div>
          )}

          {data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-sky-100 px-2.5 py-1 font-semibold text-sky-900">
                    Cakupan aktif: {SCOPE_LABELS[scope]}
                  </span>
                  <span>· Basis 24 jam/mesin · Hari produksi mulai 08.00 WIB</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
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
                      Sertakan Commissioning
                      {data.lifecycleCounts && data.lifecycleCounts.commissioning > 0
                        ? ` (${data.lifecycleCounts.commissioning})`
                        : ''}
                    </span>
                  </label>
                  {data.lifecycleCounts &&
                    (data.lifecycleCounts.onOrder > 0 ||
                      data.lifecycleCounts.inactive > 0 ||
                      (!includeCommissioning && data.lifecycleCounts.commissioning > 0)) && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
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

              {data.missing > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900 sm:text-sm">
                  {data.missing} SPK breakdown aktif belum memiliki waktu stop tercatat. Perhitungan persentase hanya memakai stop yang tercatat.
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className={`${cardCls} border-l-4 border-l-teal-600 bg-teal-50/30`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">Availability</p>
                    <span className="text-[11px] text-slate-500">{SCOPE_LABELS[scope]}</span>
                  </div>
                  <p className="mt-1.5 text-2xl font-bold text-teal-700">{pct(data.percent)}</p>
                </div>

                <div className={`${cardCls} border-l-4 border-l-amber-500 bg-amber-50/30`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">Downtime Breakdown</p>
                    <span className="text-[11px] text-slate-500">{SCOPE_LABELS[scope]}</span>
                  </div>
                  <p className="mt-1.5 text-2xl font-bold text-amber-700">{duration(data.down)}</p>
                </div>

                <div className={`${cardCls} border-l-4 border-l-rose-600 bg-rose-50/30`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">Mesin Masih Stop</p>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                      Saat ini
                    </span>
                  </div>
                  <p className="mt-1.5 text-2xl font-bold text-rose-700">{data.runningStops.length}</p>
                </div>

                <div className={`${cardCls} border-l-4 border-l-sky-600 bg-sky-50/30`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">SPK Breakdown Aktif</p>
                    <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700">
                      Saat ini
                    </span>
                  </div>
                  <p className="mt-1.5 text-2xl font-bold text-sky-700">{data.active + data.missing}</p>
                </div>
              </div>

              <div className={cardCls}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Tren Availability Harian</h2>
                    <p className="text-xs text-slate-500">
                      Cakupan: {SCOPE_LABELS[scope]} · {series.length} hari · Skala 0–100%
                    </p>
                  </div>
                </div>

                {!hasTrackingData && data.now < data.since ? (
                  <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                    Belum ada data pelacakan
                  </p>
                ) : (
                  <>
                    <svg
                      viewBox="0 0 600 120"
                      role="img"
                      aria-label="Tren availability harian"
                      className="mt-3 max-h-52 w-full"
                    >
                      {[0, 50, 100].map((n) => (
                        <g key={n}>
                          <line
                            x1="40"
                            x2="588"
                            y1={104 - n * 0.92}
                            y2={104 - n * 0.92}
                            stroke="#e2e8f0"
                          />
                          <text x="0" y={107 - n * 0.92} fontSize="9" fill="#64748b">
                            {n}%
                          </text>
                        </g>
                      ))}
                      {series.map((v, i) => {
                        if (v.value === null) return null;
                        const denom = Math.max(1, series.length - 1);
                        const x = 42 + (542 * i) / denom;
                        const y = 104 - 0.92 * v.value;
                        const prev = series[i - 1]?.value;
                        return (
                          <g key={v.day}>
                            {prev != null && (
                              <line
                                x1={42 + (542 * (i - 1)) / denom}
                                y1={104 - 0.92 * prev}
                                x2={x}
                                y2={y}
                                stroke="#0284c7"
                                strokeWidth="2.2"
                              />
                            )}
                            <circle cx={x} cy={y} r="3.2" fill="#0284c7">
                              <title>
                                {v.day} · {pct(v.value)}
                              </title>
                            </circle>
                          </g>
                        );
                      })}
                    </svg>
                    <div className="mt-1 flex justify-between text-xs text-slate-500">
                      <span>{series[0]?.day || '—'}</span>
                      <span>{series.at(-1)?.day || '—'}</span>
                    </div>
                  </>
                )}
              </div>

              <div className={cardCls}>
                <h2 className="text-base font-bold text-slate-900">
                  5 Mesin dengan Downtime Tertinggi
                </h2>
                <p className="text-xs text-slate-500">Cakupan: {SCOPE_LABELS[scope]}</p>
                {!data.ranking.length && (
                  <p className="mt-3 text-sm text-slate-600">
                    Belum ada downtime tercatat pada periode ini.
                  </p>
                )}
                <div className="mt-3 space-y-3">
                  {data.ranking.map(([m, ms], idx) => (
                    <div key={m}>
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="truncate font-semibold text-slate-800">
                          {idx + 1}. {m}
                        </span>
                        <span className="shrink-0 font-bold text-amber-700">{duration(ms)}</span>
                      </div>
                      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-amber-500"
                          style={{ width: `${Math.max(4, (100 * ms) / maxRankingMs)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={cardCls}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">Mesin Masih Stop</h2>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                    Saat ini
                  </span>
                </div>
                {!data.runningStops.length && (
                  <p className="mt-3 text-sm text-slate-600">
                    Tidak ada mesin yang masih stop saat ini.
                  </p>
                )}
                <div className="mt-3 divide-y divide-slate-100">
                  {data.runningStops.map((s) => (
                    <div
                      key={s.machine}
                      className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{s.machine}</p>
                        <p className="text-xs text-slate-500">
                          Mulai stop: {timeWib(s.start)} WIB · SPK #{s.tickets.join(', #')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700">
                          {duration(data.now - s.start)}
                        </span>
                        {s.tickets[0] && (
                          <button
                            type="button"
                            onClick={() => onOpenSpkDetail(String(s.tickets[0]), s.machine)}
                            className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                          >
                            Detail SPK
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
