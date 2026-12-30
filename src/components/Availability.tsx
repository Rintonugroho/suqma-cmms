'use client';
import { useEffect, useState } from 'react';
import type { report } from '@/lib/availability';
type Data = ReturnType<typeof report> & { machines: string[]; missing: number };
const pct = (n: number | null) =>
  n === null
    ? '—'
    : n.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
const duration = (ms: number) => {
  const m = Math.round(ms / 60000);
  return Math.floor(m / 60) + 'j ' + (m % 60) + 'm';
};
const time = (ms: number) =>
  new Date(ms).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const panel = 'rounded-xl border border-slate-200 bg-white p-4 shadow-sm';
export default function Availability() {
  const [days, setDays] = useState('1'),
    [machine, setMachine] = useState(''),
    [shift, setShift] = useState('0');
  const [loadedState, setLoadedState] = useState<{
    key: string;
    data: Data | null;
    error: string;
  }>({ key: '', data: null, error: '' });
  const [choices, setChoices] = useState<string[]>([]);
  const queryKey = `${days}|${machine}|${shift}`;
  const data = loadedState.key === queryKey ? loadedState.data : null;
  const error = loadedState.key === queryKey ? loadedState.error : '';

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function load() {
      if (busy) return;
      busy = true;
      try {
        const response = await fetch(
          '/api/availability?' + new URLSearchParams({ days, machine, shift }),
          { signal: controller.signal, cache: 'no-store' },
        );
        if (!response.ok)
          throw Error(
            response.status === 401
              ? 'Sesi berakhir. Silakan login kembali.'
              : 'Data availability belum dapat dimuat.',
          );
        const d: Data = await response.json();
        if (!controller.signal.aborted) {
          setChoices(d.machines);
          setLoadedState({ key: queryKey, data: d, error: '' });
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setLoadedState({
            key: queryKey,
            data: null,
            error: e instanceof Error ? e.message : 'Gagal memuat data.',
          });
      } finally {
        busy = false;
      }
    }
    void load();
    const timer = setInterval(() => {
      if (document.hidden) return;
      void load();
    }, 180000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [days, machine, shift, queryKey]);
  const filters = [
    {
      label: 'Periode',
      value: days,
      set: setDays,
      items: [
        ['1', 'Hari produksi ini'],
        ['7', '7 hari'],
        ['30', '30 hari'],
      ],
    },
    {
      label: 'Mesin',
      value: machine,
      set: setMachine,
      items: [['', 'Semua mesin'], ...choices.map((m) => [m, m])],
    },
    {
      label: 'Shift',
      value: shift,
      set: setShift,
      items: [
        ['0', 'Semua shift'],
        ['1', '1 · 08–16'],
        ['2', '2 · 16–00'],
        ['3', '3 · 00–08'],
      ],
    },
  ];
  const series = data?.trend ?? [];
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Analisis Maintenance</h1>
      <div className={panel}>
        <h2 className="font-bold text-sky-800">
          Availability terhadap breakdown
        </h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {filters.map((f) => (
            <label
              key={f.label}
              className="flex min-w-0 flex-col gap-1 text-sm"
            >
              {f.label}
              <select
                className="max-w-full rounded border p-2"
                value={f.value}
                onChange={(e) => f.set(e.target.value)}
              >
                {f.items.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {!data && !error && <p>Memuat data mesin…</p>}
      {data && (
        <>
          <p className="text-xs text-slate-600">
            Hari produksi 08.00–08.00 WIB · Basis 24 jam per mesin · Pelacakan
            sejak {time(data.since)} · Diperbarui {time(data.now)}
          </p>
          {data.missing > 0 && (
            <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">
              {data.missing} SPK breakdown aktif belum memiliki waktu stop.
              Persentase hanya mencakup stop tercatat.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Availability', pct(data.percent), 'text-teal-700'],
              ['Downtime breakdown', duration(data.down), 'text-amber-700'],
              ['Mesin masih stop', data.runningStops.length, 'text-red-700'],
              [
                'SPK breakdown aktif',
                data.active + data.missing,
                'text-blue-700',
              ],
            ].map(([label, value, color]) => (
              <div key={label} className={panel}>
                <p className="text-xs">{label}</p>
                <strong className={'text-2xl ' + color}>{value}</strong>
              </div>
            ))}
          </div>
          <div className={panel}>
            <h2 className="font-bold">Tren availability harian</h2>
            <p className="text-xs text-slate-500">
              {series.length} hari · Skala 0–100%
            </p>
            <svg
              viewBox="0 0 600 112"
              role="img"
              aria-label="Tren availability per hari"
              className="mt-3 w-full max-h-48"
            >
              {[0, 50, 100].map((n) => (
                <g key={n}>
                  <line
                    x1="37"
                    x2="588"
                    y1={102 - n * 0.92}
                    y2={102 - n * 0.92}
                    stroke="#e2e8f0"
                  />
                  <text x="0" y={105 - n * 0.92} fontSize="9">
                    {n}%
                  </text>
                </g>
              ))}
              {series.map((v, i) => {
                if (v.value === null) return null;
                const xAt = (idx: number) =>
                  series.length <= 1 ? 312.5 : 40 + (545 * idx) / (series.length - 1);
                const x = xAt(i),
                  y = 102 - 0.92 * v.value,
                  prev = series[i - 1]?.value;
                return (
                  <g key={v.day}>
                    {prev != null && (
                      <line
                        x1={xAt(i - 1)}
                        y1={102 - 0.92 * prev}
                        x2={x}
                        y2={y}
                        stroke="#0284c7"
                        strokeWidth="2"
                      />
                    )}
                    <circle cx={x} cy={y} r="3" fill="#0284c7">
                      <title>
                        {v.day} · {pct(v.value)}
                      </title>
                    </circle>
                  </g>
                );
              })}
            </svg>
            <div className="flex justify-between text-xs">
              <span>{series[0]?.day}</span>
              <span>{series.at(-1)?.day}</span>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className={panel}>
              <h2 className="font-bold">5 mesin dengan downtime tertinggi</h2>
              {!data.ranking.length && (
                <p className="mt-3 text-sm">
                  Belum ada downtime tercatat pada periode ini.
                </p>
              )}
              {data.ranking.map(([m, ms]) => (
                <div key={m} className="mt-3">
                  <p className="flex justify-between text-sm">
                    <span>{m}</span>
                    {duration(ms)}
                  </p>
                  <div
                    className="mt-1 h-2 rounded bg-amber-500"
                    style={{ width: (100 * ms) / data.ranking[0][1] + '%' }}
                  />
                </div>
              ))}
            </div>
            <div className={panel}>
              <h2 className="font-bold">Mesin masih stop sekarang</h2>
              {!data.runningStops.length && (
                <p className="mt-3 text-sm">
                  Tidak ada stop aktif yang tercatat.
                </p>
              )}
              {data.runningStops.map((s) => (
                <div key={s.machine} className="mt-3 border-t pt-2 text-sm">
                  <b>{s.machine}</b> · {duration(data.now - s.start)}
                  <p>
                    Sejak {time(s.start)} WIB · SPK #{s.tickets.join(', #')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
