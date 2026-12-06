'use client';

import { useEffect, useState } from 'react';

interface TrendMeta {
  kode_task: string;
  equipment: string;
  sub_equipment: string;
  pekerjaan_pm: string;
  parameter_ukur: string | null;
  satuan_ukur: string | null;
  batas_min: number | string | null;
  batas_warning: number | string | null;
  batas_max: number | string | null;
}

interface TrendPoint {
  id_jadwal: number;
  date: string;
  nilai_aktual: number | string;
  hasil_eval: string | null;
  executed_by: string | null;
}

export default function PmTrendModal({
  kodeTask,
  onClose,
}: {
  kodeTask: string | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [meta, setMeta] = useState<TrendMeta | null>(null);
  const [history, setHistory] = useState<TrendPoint[]>([]);

  useEffect(() => {
    if (!kodeTask) return;
    let active = true;
    setLoading(true);
    fetch(`/api/pm/trend?kode_task=${encodeURIComponent(kodeTask)}`)
      .then((r) => r.json())
      .then((res) => {
        if (!active) return;
        setMeta(res.meta || null);
        setHistory(Array.isArray(res.history) ? res.history : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kodeTask]);

  if (!kodeTask) return null;

  const nums = history.map((h) => Number(h.nilai_aktual)).filter((n) => Number.isFinite(n));
  const refs = [meta?.batas_min, meta?.batas_warning, meta?.batas_max]
    .map((v) => (v !== null && v !== undefined && v !== '' ? Number(v) : NaN))
    .filter((n) => Number.isFinite(n));
  const allVals = [...nums, ...refs];
  const minY = allVals.length ? Math.min(...allVals) * 0.9 : 0;
  const maxY = allVals.length ? Math.max(...allVals) * 1.1 || 10 : 10;
  const spanY = maxY - minY || 1;

  const W = 520;
  const H = 200;
  const pad = 28;
  const toX = (i: number) =>
    history.length <= 1 ? W / 2 : pad + (i / (history.length - 1)) * (W - pad * 2);
  const toY = (v: number) => H - pad - ((v - minY) / spanY) * (H - pad * 2);

  const polylinePoints = history
    .map((h, i) => `${toX(i).toFixed(1)},${toY(Number(h.nilai_aktual)).toFixed(1)}`)
    .join(' ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tren Predictive — {meta?.parameter_ukur || kodeTask}
            </h3>
            <p className="text-xs text-slate-600">
              {meta?.equipment} • {meta?.sub_equipment} ({kodeTask})
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-md bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            Tutup
          </button>
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Memuat data tren...</p>
        ) : history.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada data pengukuran aktual untuk task ini.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
              <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full">
                {meta?.batas_warning != null && meta.batas_warning !== '' && (
                  <line
                    x1={pad}
                    x2={W - pad}
                    y1={toY(Number(meta.batas_warning))}
                    y2={toY(Number(meta.batas_warning))}
                    stroke="#d97706"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                )}
                {meta?.batas_max != null && meta.batas_max !== '' && (
                  <line
                    x1={pad}
                    x2={W - pad}
                    y1={toY(Number(meta.batas_max))}
                    y2={toY(Number(meta.batas_max))}
                    stroke="#dc2626"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                )}
                <polyline fill="none" stroke="#0284c7" strokeWidth="2.5" points={polylinePoints} />
                {history.map((h, i) => {
                  const val = Number(h.nilai_aktual);
                  const fill =
                    h.hasil_eval === 'NG'
                      ? '#dc2626'
                      : h.hasil_eval === 'WARNING'
                        ? '#d97706'
                        : '#059669';
                  return (
                    <g key={h.id_jadwal}>
                      <circle cx={toX(i)} cy={toY(val)} r="4.5" fill={fill} />
                      <text
                        x={toX(i)}
                        y={toY(val) - 8}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#0f172a"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Tanggal</th>
                    <th className="px-3 py-2">Nilai Aktual</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Teknisi</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history].reverse().map((row) => (
                    <tr key={row.id_jadwal} className="border-t border-slate-100">
                      <td className="px-3 py-1.5">{String(row.date).slice(0, 10)}</td>
                      <td className="px-3 py-1.5 font-bold">
                        {row.nilai_aktual} {meta?.satuan_ukur || ''}
                      </td>
                      <td className="px-3 py-1.5 font-semibold">{row.hasil_eval || '-'}</td>
                      <td className="px-3 py-1.5">{row.executed_by || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
