'use client';

import { useEffect, useState } from 'react';
import { formatEvalLabel } from '@/lib/pdm';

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

interface TrendPointDef {
  point_key: string;
  point_label: string;
  group_label?: string | null;
  unit: string;
  batas_min: number | string | null;
  batas_warning: number | string | null;
  batas_max: number | string | null;
}

interface TrendPoint {
  id_jadwal: number;
  date: string;
  nilai_aktual: number | string;
  satuan_aktual?: string | null;
  hasil_eval: string | null;
  executed_by: string | null;
  rpm_context?: number | string | null;
}

export default function PmTrendModal({
  kodeTask,
  onClose,
}: {
  kodeTask: string | null;
  onClose: () => void;
}) {
  const [selectedPointKey, setSelectedPointKey] = useState<string>('');
  const [loadedKey, setLoadedKey] = useState<string>('');
  const [meta, setMeta] = useState<TrendMeta | null>(null);
  const [points, setPoints] = useState<TrendPointDef[]>([]);
  const [activePoint, setActivePoint] = useState<TrendPointDef | null>(null);
  const [history, setHistory] = useState<TrendPoint[]>([]);

  const requestKey = kodeTask ? `${kodeTask}::${selectedPointKey}` : '';
  const loading = Boolean(kodeTask) && loadedKey !== requestKey;

  useEffect(() => {
    if (!kodeTask) return;
    let active = true;
    const qs = new URLSearchParams({ kode_task: kodeTask });
    if (selectedPointKey) qs.set('point_key', selectedPointKey);

    fetch(`/api/pm/trend?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((res) => {
        if (!active) return;
        setMeta(res.meta || null);
        setPoints(Array.isArray(res.points) ? res.points : []);
        setActivePoint(res.activePoint || null);
        setHistory(Array.isArray(res.history) ? res.history : []);
        setLoadedKey(`${kodeTask}::${selectedPointKey}`);
      })
      .catch(() => {
        if (!active) return;
        setHistory([]);
        setLoadedKey(`${kodeTask}::${selectedPointKey}`);
      });
    return () => {
      active = false;
    };
  }, [kodeTask, selectedPointKey]);

  if (!kodeTask) return null;

  const displayTitle = activePoint
    ? `${activePoint.point_label} (${activePoint.unit})`
    : meta?.parameter_ukur || kodeTask;
  const displayUnit = activePoint?.unit || meta?.satuan_ukur || '';
  const refMin = activePoint ? activePoint.batas_min : meta?.batas_min;
  const refWarn = activePoint ? activePoint.batas_warning : meta?.batas_warning;
  const refMax = activePoint ? activePoint.batas_max : meta?.batas_max;

  const nums = history.map((h) => Number(h.nilai_aktual)).filter((n) => Number.isFinite(n));
  const refs = [refMin, refWarn, refMax]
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

  const showRpmCol = activePoint?.point_key !== 'ACTUAL_RPM' && history.some((h) => h.rpm_context !== null && h.rpm_context !== undefined && h.rpm_context !== '');
  const polylinePoints = history
    .map((h, i) => `${toX(i).toFixed(1)},${toY(Number(h.nilai_aktual)).toFixed(1)}`)
    .join(' ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Tren Pengukuran — {displayTitle}</h3>
            <p className="text-xs text-slate-600">
              {meta?.equipment} • {meta?.sub_equipment} ({kodeTask})
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedPointKey('');
              onClose();
            }}
            className="rounded-md bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            Tutup
          </button>
        </div>

        {points.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {points.map((pt) => {
              const isAct = (activePoint?.point_key || '') === pt.point_key;
              return (
                <button
                  key={pt.point_key}
                  type="button"
                  onClick={() => setSelectedPointKey(pt.point_key)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isAct
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {pt.point_label} ({pt.unit})
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Memuat data tren...</p>
        ) : history.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada data pengukuran aktual untuk titik ini.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
              <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full">
                {refMin != null && refMin !== '' && (
                  <line
                    x1={pad}
                    x2={W - pad}
                    y1={toY(Number(refMin))}
                    y2={toY(Number(refMin))}
                    stroke="#0284c7"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                )}
                {refWarn != null && refWarn !== '' && (
                  <line
                    x1={pad}
                    x2={W - pad}
                    y1={toY(Number(refWarn))}
                    y2={toY(Number(refWarn))}
                    stroke="#d97706"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                )}
                {refMax != null && refMax !== '' && (
                  <line
                    x1={pad}
                    x2={W - pad}
                    y1={toY(Number(refMax))}
                    y2={toY(Number(refMax))}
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
                        : h.hasil_eval === 'INFO' || h.hasil_eval === 'BELUM_DIEVALUASI'
                          ? '#0284c7'
                          : '#059669';
                  return (
                    <g key={h.id_jadwal}>
                      <circle cx={toX(i)} cy={toY(val)} r="4.5" fill={fill} />
                      <text x={toX(i)} y={toY(val) - 8} textAnchor="middle" fontSize="10" fill="#0f172a">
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
                      <td className="px-3 py-1.5 tabular-nums">{String(row.date).slice(0, 10)}</td>
                      <td className="px-3 py-1.5 font-bold tabular-nums">
                        {row.nilai_aktual} {displayUnit}
                      </td>
                      <td className="px-3 py-1.5 font-semibold">{formatEvalLabel(row.hasil_eval)}</td>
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
