'use client';

import { useEffect, useMemo, useState } from 'react';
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
  aturan_eval?: string | null;
}

interface TrendPointDef {
  point_key: string;
  point_label: string;
  group_label?: string | null;
  unit: string;
  batas_min: number | string | null;
  batas_warning: number | string | null;
  batas_max: number | string | null;
  aturan_eval?: string | null;
  is_primary?: boolean;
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

interface MultiHistoryValue {
  nilai_aktual: number;
  satuan: string;
  hasil_eval: string;
}

interface MultiHistoryEntry {
  id_jadwal: number;
  date: string;
  executed_by: string | null;
  rpm_context: number | null;
  values: Record<string, MultiHistoryValue>;
}

interface CompareTab {
  id: string;
  label: string;
  kind: 'multi' | 'single';
  pointKeys: string[];
  unit: string;
  deltaWarn?: number;
  deltaHigh?: number;
}

const SERIES_COLORS = ['#0284c7', '#059669', '#d97706', '#7c3aed', '#e11d48', '#0891b2'];

function shortSeriesName(pt: TrendPointDef): string {
  const k = pt.point_key;
  if (k === 'TEMP_CH1') return 'CH1';
  if (k === 'TEMP_CH2') return 'CH2';
  if (k === 'TEMP_CH3') return 'CH3';
  if (k === 'TEMP_CH4') return 'CH4';
  if (k === 'DE_V') return 'DE-V';
  if (k === 'DE_H') return 'DE-H';
  if (k === 'DE_A') return 'DE-A';
  if (k === 'NDE_V') return 'NDE-V';
  if (k === 'NDE_H') return 'NDE-H';
  if (k === 'NDE_A') return 'NDE-A';
  if (k === 'DE_TEMP') return 'Suhu DE';
  if (k === 'NDE_TEMP') return 'Suhu NDE';
  if (k === 'MEGGER_HV_LV') return 'HV-LV';
  if (k === 'MEGGER_HV_GND') return 'HV-GND';
  if (k === 'MEGGER_LV_GND') return 'LV-GND';
  if (k === 'PULLEY_TEMP_UPPER') return 'Pulley Atas';
  if (k === 'PULLEY_TEMP_LOWER') return 'Pulley Bawah';
  return pt.point_label;
}

function buildCompareTabs(points: TrendPointDef[]): CompareTab[] {
  if (points.length === 0) return [];
  const keySet = new Set(points.map((p) => p.point_key));
  const tabs: CompareTab[] = [];

  // Preset 1: Bunching CH1-CH4
  if (['TEMP_CH1', 'TEMP_CH2', 'TEMP_CH3', 'TEMP_CH4'].every((k) => keySet.has(k))) {
    tabs.push({
      id: 'CMP:CH1_CH4',
      label: 'Bandingkan CH1–CH4 (°C)',
      kind: 'multi',
      pointKeys: ['TEMP_CH1', 'TEMP_CH2', 'TEMP_CH3', 'TEMP_CH4'],
      unit: '°C',
      deltaWarn: 15,
      deltaHigh: 20,
    });
  }

  // Preset 2: Vibrasi DE & NDE (V, H, A) + Suhu DE vs NDE
  if (['DE_V', 'DE_H', 'DE_A'].every((k) => keySet.has(k))) {
    tabs.push({
      id: 'CMP:DE_VHA',
      label: 'DE (V / H / A)',
      kind: 'multi',
      pointKeys: ['DE_V', 'DE_H', 'DE_A'],
      unit: 'mm/s',
    });
  }
  if (['NDE_V', 'NDE_H', 'NDE_A'].every((k) => keySet.has(k))) {
    tabs.push({
      id: 'CMP:NDE_VHA',
      label: 'NDE (V / H / A)',
      kind: 'multi',
      pointKeys: ['NDE_V', 'NDE_H', 'NDE_A'],
      unit: 'mm/s',
    });
  }
  if (keySet.has('DE_TEMP') && keySet.has('NDE_TEMP')) {
    tabs.push({
      id: 'CMP:TEMP_DE_NDE',
      label: 'Suhu DE vs NDE (°C)',
      kind: 'multi',
      pointKeys: ['DE_TEMP', 'NDE_TEMP'],
      unit: '°C',
      deltaWarn: 10,
      deltaHigh: 15,
    });
  }

  // Preset 3: Auto-group titik bersatuan sama (mis. Megger 3 jalur, Pulley Atas/Bawah)
  if (tabs.length === 0) {
    const byUnit = new Map<string, TrendPointDef[]>();
    for (const pt of points) {
      if (pt.aturan_eval === 'INFO_ONLY') continue;
      const arr = byUnit.get(pt.unit) || [];
      arr.push(pt);
      byUnit.set(pt.unit, arr);
    }
    for (const [unit, list] of byUnit.entries()) {
      if (list.length >= 2 && list.length <= 4) {
        tabs.push({
          id: `CMP:UNIT_${unit}`,
          label: `Bandingkan Semua (${unit})`,
          kind: 'multi',
          pointKeys: list.map((p) => p.point_key),
          unit,
          deltaWarn: unit === '°C' ? 10 : undefined,
          deltaHigh: unit === '°C' ? 15 : undefined,
        });
      }
    }
  }

  // Tab detail individual per titik
  for (const pt of points) {
    tabs.push({
      id: `PT:${pt.point_key}`,
      label: `${shortSeriesName(pt)} (${pt.unit})`,
      kind: 'single',
      pointKeys: [pt.point_key],
      unit: pt.unit,
    });
  }

  return tabs;
}

function toFinite(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export default function PmTrendModal({
  kodeTask,
  onClose,
}: {
  kodeTask: string | null;
  onClose: () => void;
}) {
  const [selectedTabId, setSelectedTabId] = useState<string>('');
  const [loadedTask, setLoadedTask] = useState<string>('');
  const [meta, setMeta] = useState<TrendMeta | null>(null);
  const [points, setPoints] = useState<TrendPointDef[]>([]);
  const [legacyHistory, setLegacyHistory] = useState<TrendPoint[]>([]);
  const [multiHistory, setMultiHistory] = useState<MultiHistoryEntry[]>([]);

  const loading = Boolean(kodeTask) && loadedTask !== kodeTask;

  useEffect(() => {
    if (!kodeTask) return;
    let active = true;
    fetch(`/api/pm/trend?kode_task=${encodeURIComponent(kodeTask)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((res) => {
        if (!active) return;
        setMeta(res.meta || null);
        setPoints(Array.isArray(res.points) ? res.points : []);
        setLegacyHistory(Array.isArray(res.history) ? res.history : []);
        setMultiHistory(Array.isArray(res.multiHistory) ? res.multiHistory : []);
        setLoadedTask(kodeTask);
      })
      .catch(() => {
        if (!active) return;
        setLegacyHistory([]);
        setMultiHistory([]);
        setLoadedTask(kodeTask);
      });
    return () => {
      active = false;
    };
  }, [kodeTask]);

  useEffect(() => {
    if (!kodeTask) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedTabId('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kodeTask, onClose]);

  const tabs = useMemo(() => buildCompareTabs(points), [points]);
  const pointByKey = useMemo(() => {
    const m = new Map<string, TrendPointDef>();
    for (const p of points) m.set(p.point_key, p);
    return m;
  }, [points]);

  const activeTab: CompareTab | null = useMemo(() => {
    if (tabs.length === 0) return null;
    return tabs.find((t) => t.id === selectedTabId) || tabs[0];
  }, [tabs, selectedTabId]);

  if (!kodeTask) return null;

  const isMultiMode = activeTab?.kind === 'multi';
  const singlePointDef =
    activeTab?.kind === 'single' ? pointByKey.get(activeTab.pointKeys[0]) || null : null;

  const firstPrimaryPointKey = points.find((p) => p.is_primary)?.point_key ?? null;

  // Data untuk mode SINGLE (baik dari multi-point maupun legacy single-point)
  const singleRows: TrendPoint[] = (() => {
    if (points.length === 0) return legacyHistory;
    if (!singlePointDef) return [];
    const pk = singlePointDef.point_key;
    const fromMulti: TrendPoint[] = multiHistory
      .filter((row) => row.values[pk] !== undefined)
      .map((row) => ({
        id_jadwal: row.id_jadwal,
        date: row.date,
        nilai_aktual: row.values[pk].nilai_aktual,
        satuan_aktual: row.values[pk].satuan,
        hasil_eval: row.values[pk].hasil_eval,
        executed_by: row.executed_by,
        rpm_context: row.rpm_context,
      }));
    const isFirstPrimary =
      Boolean(singlePointDef.is_primary) && pk === firstPrimaryPointKey;
    if (isFirstPrimary && legacyHistory.length > fromMulti.length) {
      return legacyHistory;
    }
    return fromMulti;
  })();

  // Data untuk mode MULTI
  const activeSeriesDefs: TrendPointDef[] = isMultiMode
    ? activeTab.pointKeys.map((k) => pointByKey.get(k)).filter((x): x is TrendPointDef => Boolean(x))
    : [];

  const multiRows: MultiHistoryEntry[] = isMultiMode
    ? multiHistory.filter((row) => activeTab.pointKeys.some((k) => row.values[k] !== undefined))
    : [];

  // Reference thresholds
  const refDef = isMultiMode ? activeSeriesDefs[0] : singlePointDef;
  const refRule = String(refDef?.aturan_eval || meta?.aturan_eval || '').toUpperCase();
  const isMinOnlyRule = refRule === 'MIN_ONLY';
  const refMin = toFinite(refDef ? refDef.batas_min : meta?.batas_min);
  const refWarn = toFinite(refDef ? refDef.batas_warning : meta?.batas_warning);
  const refMax = toFinite(refDef ? refDef.batas_max : meta?.batas_max);

  const displayTitle = activeTab ? activeTab.label : meta?.parameter_ukur || kodeTask;
  const displayUnit = activeTab?.unit || meta?.satuan_ukur || '';

  // Deteksi Delta T (selisih suhu antar-titik pada pengukuran terbaru)
  const latestDelta = (() => {
    if (!isMultiMode || activeTab.deltaWarn === undefined || multiRows.length === 0) return null;
    const latest = multiRows[multiRows.length - 1];
    const vals = activeTab.pointKeys
      .map((k) => latest.values[k]?.nilai_aktual)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length < 2) return null;
    const spread = Math.max(...vals) - Math.min(...vals);
    const level: 'HIGH' | 'WARN' | 'OK' =
      activeTab.deltaHigh !== undefined && spread >= activeTab.deltaHigh
        ? 'HIGH'
        : spread >= activeTab.deltaWarn
          ? 'WARN'
          : 'OK';
    return {
      date: latest.date,
      spread: Number(spread.toFixed(1)),
      min: Math.min(...vals),
      max: Math.max(...vals),
      level,
    };
  })();

  // SVG Chart geometry
  const W = 560;
  const H = 220;
  const padL = 42;
  const padR = 24;
  const padT = 22;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allNumericValues: number[] = [];
  if (isMultiMode) {
    for (const row of multiRows) {
      for (const k of activeTab.pointKeys) {
        const v = row.values[k]?.nilai_aktual;
        if (typeof v === 'number' && Number.isFinite(v)) allNumericValues.push(v);
      }
    }
  } else {
    for (const h of singleRows) {
      const v = toFinite(h.nilai_aktual);
      if (v !== null) allNumericValues.push(v);
    }
  }
  const refVals = [refMin, refWarn, refMax].filter((v): v is number => v !== null);
  const scalePool = [...allNumericValues, ...refVals];
  const rawMin = scalePool.length ? Math.min(...scalePool) : 0;
  const rawMax = scalePool.length ? Math.max(...scalePool) : 10;
  const minY = rawMin > 0 ? Math.max(0, rawMin * 0.85) : rawMin * 1.1;
  const maxY = rawMax === minY ? rawMax + 10 : rawMax * 1.1;
  const spanY = maxY - minY || 1;

  const rowCount = isMultiMode ? multiRows.length : singleRows.length;
  const toX = (i: number) => (rowCount <= 1 ? padL + plotW / 2 : padL + (i / (rowCount - 1)) * plotW);
  const toY = (v: number) => padT + plotH - ((v - minY) / spanY) * plotH;

  const yTicks = [minY, minY + spanY / 2, maxY];
  const firstDateLabel =
    rowCount > 0 ? String((isMultiMode ? multiRows[0].date : singleRows[0].date) || '').slice(0, 10) : '';
  const lastDateLabel =
    rowCount > 1
      ? String(
          (isMultiMode ? multiRows[rowCount - 1].date : singleRows[rowCount - 1].date) || ''
        ).slice(0, 10)
      : '';

  const showRpmInSingle =
    singlePointDef?.point_key !== 'ACTUAL_RPM' &&
    singleRows.some((h) => h.rpm_context !== null && h.rpm_context !== undefined && h.rpm_context !== '');
  const showRpmInMulti = multiRows.some((r) => r.rpm_context !== null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setSelectedTabId('');
          onClose();
        }
      }}
    >
      <div className="max-h-[92vh] w-full max-w-3xl space-y-3.5 overflow-y-auto rounded-xl bg-white p-4 shadow-xl sm:p-5">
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
              setSelectedTabId('');
              onClose();
            }}
            className="rounded-md bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            Tutup
          </button>
        </div>

        {tabs.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const isAct = activeTab?.id === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedTabId(tab.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isAct
                      ? tab.kind === 'multi'
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-sky-600 bg-sky-600 text-white'
                      : tab.kind === 'multi'
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {latestDelta && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              latestDelta.level === 'HIGH'
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : latestDelta.level === 'WARN'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <span className="font-bold">
              Selisih Suhu Antar-Titik (ΔT) per {latestDelta.date}: {latestDelta.spread} °C{' '}
              <span className="font-medium">
                (Min {latestDelta.min} °C · Maks {latestDelta.max} °C)
              </span>
            </span>
            <span className="rounded px-2 py-0.5 text-[11px] font-bold bg-white/80">
              {latestDelta.level === 'HIGH'
                ? 'Peringatan Tinggi — Cek Bearing'
                : latestDelta.level === 'WARN'
                  ? 'Perlu Pantau — Ketidakseimbangan Suhu'
                  : 'Seimbang (Normal)'}
            </span>
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Memuat data tren...</p>
        ) : rowCount === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada data pengukuran aktual untuk tampilan ini.
          </p>
        ) : (
          <>
            {isMultiMode && activeSeriesDefs.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {activeSeriesDefs.map((sd, idx) => {
                  const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                  const latestVal = multiRows[multiRows.length - 1]?.values[sd.point_key]?.nilai_aktual;
                  return (
                    <span key={sd.point_key} className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span>{shortSeriesName(sd)}</span>
                      {latestVal !== undefined && (
                        <span className="tabular-nums text-slate-500">
                          ({latestVal} {sd.unit})
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
              <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full min-w-[440px]">
                {/* Grid horizontal & label sumbu Y */}
                {yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={toY(tick)}
                      y2={toY(tick)}
                      stroke="#e2e8f0"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 6}
                      y={toY(tick) + 3}
                      textAnchor="end"
                      fontSize="9.5"
                      fill="#64748b"
                    >
                      {Number(tick.toFixed(1))}
                    </text>
                  </g>
                ))}

                {/* Garis batas referensi */}
                {refMin !== null && (
                  <g>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={toY(refMin)}
                      y2={toY(refMin)}
                      stroke={isMinOnlyRule ? '#dc2626' : '#0284c7'}
                      strokeDasharray="4 4"
                      strokeWidth="1.4"
                    />
                    <text
                      x={W - padR}
                      y={toY(refMin) - 3}
                      textAnchor="end"
                      fontSize="9"
                      fill={isMinOnlyRule ? '#b91c1c' : '#0369a1'}
                    >
                      {isMinOnlyRule ? `NG < ${refMin}` : `Min ${refMin}`}
                    </text>
                  </g>
                )}
                {refWarn !== null && (
                  <g>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={toY(refWarn)}
                      y2={toY(refWarn)}
                      stroke="#d97706"
                      strokeDasharray="4 4"
                      strokeWidth="1.4"
                    />
                    <text x={W - padR} y={toY(refWarn) - 3} textAnchor="end" fontSize="9" fill="#b45309">
                      Warn {refWarn}
                    </text>
                  </g>
                )}
                {refMax !== null && (
                  <g>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={toY(refMax)}
                      y2={toY(refMax)}
                      stroke="#dc2626"
                      strokeDasharray="4 4"
                      strokeWidth="1.4"
                    />
                    <text x={W - padR} y={toY(refMax) - 3} textAnchor="end" fontSize="9" fill="#b91c1c">
                      NG {refMax}
                    </text>
                  </g>
                )}

                {/* Garis & titik data */}
                {isMultiMode ? (
                  activeSeriesDefs.map((sd, sIdx) => {
                    const color = SERIES_COLORS[sIdx % SERIES_COLORS.length];
                    let pathD = '';
                    const dots: Array<{ x: number; y: number; val: number; id: number }> = [];
                    multiRows.forEach((row, i) => {
                      const rec = row.values[sd.point_key];
                      if (!rec || !Number.isFinite(rec.nilai_aktual)) return;
                      const x = toX(i);
                      const y = toY(rec.nilai_aktual);
                      pathD += `${pathD === '' ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
                      dots.push({ x, y, val: rec.nilai_aktual, id: row.id_jadwal });
                    });
                    return (
                      <g key={sd.point_key}>
                        {pathD && <path d={pathD} fill="none" stroke={color} strokeWidth="2.2" />}
                        {dots.map((d) => (
                          <circle key={d.id} cx={d.x} cy={d.y} r="3.8" fill={color} stroke="#fff" strokeWidth="1" />
                        ))}
                      </g>
                    );
                  })
                ) : (
                  <>
                    <polyline
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="2.4"
                      points={singleRows
                        .map((h, i) => `${toX(i).toFixed(1)},${toY(Number(h.nilai_aktual)).toFixed(1)}`)
                        .join(' ')}
                    />
                    {singleRows.map((h, i) => {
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
                          <circle cx={toX(i)} cy={toY(val)} r="4.2" fill={fill} stroke="#fff" strokeWidth="1" />
                          <text x={toX(i)} y={toY(val) - 8} textAnchor="middle" fontSize="9.5" fill="#0f172a">
                            {val}
                          </text>
                        </g>
                      );
                    })}
                  </>
                )}

                {/* Label tanggal awal & akhir */}
                {firstDateLabel && (
                  <text x={padL} y={H - 8} textAnchor="start" fontSize="9.5" fill="#64748b">
                    {firstDateLabel}
                  </text>
                )}
                {lastDateLabel && (
                  <text x={W - padR} y={H - 8} textAnchor="end" fontSize="9.5" fill="#64748b">
                    {lastDateLabel}
                  </text>
                )}
              </svg>
            </div>

            {/* Tabel riwayat */}
            <div className="max-h-56 overflow-auto rounded-lg border border-slate-200">
              {isMultiMode ? (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-2.5 py-2 text-left">Tanggal</th>
                      {showRpmInMulti && <th className="px-2.5 py-2 text-right">RPM</th>}
                      {activeSeriesDefs.map((sd, idx) => (
                        <th key={sd.point_key} className="px-2.5 py-2 text-right">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                            />
                            {shortSeriesName(sd)}
                          </span>
                        </th>
                      ))}
                      {activeTab.deltaWarn !== undefined && <th className="px-2.5 py-2 text-right">ΔT</th>}
                      <th className="px-2.5 py-2 text-left">PIC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {multiRows
                      .slice()
                      .reverse()
                      .map((row) => {
                        const rowVals = activeSeriesDefs
                          .map((sd) => row.values[sd.point_key]?.nilai_aktual)
                          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
                        const spread =
                          rowVals.length >= 2 ? Number((Math.max(...rowVals) - Math.min(...rowVals)).toFixed(1)) : null;
                        return (
                          <tr key={row.id_jadwal}>
                            <td className="whitespace-nowrap px-2.5 py-1.5 font-medium text-slate-700">{row.date}</td>
                            {showRpmInMulti && (
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-600">
                                {row.rpm_context != null ? `${row.rpm_context}` : '—'}
                              </td>
                            )}
                            {activeSeriesDefs.map((sd) => {
                              const rec = row.values[sd.point_key];
                              const txtCls =
                                rec?.hasil_eval === 'NG'
                                  ? 'font-bold text-rose-700'
                                  : rec?.hasil_eval === 'WARNING'
                                    ? 'font-bold text-amber-700'
                                    : 'font-semibold text-slate-900';
                              return (
                                <td key={sd.point_key} className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${txtCls}`}>
                                  {rec ? rec.nilai_aktual : '—'}
                                </td>
                              );
                            })}
                            {activeTab.deltaWarn !== undefined && (
                              <td
                                className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums font-bold ${
                                  spread !== null && activeTab.deltaHigh !== undefined && spread >= activeTab.deltaHigh
                                    ? 'text-rose-700'
                                    : spread !== null && spread >= activeTab.deltaWarn
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {spread !== null ? `${spread}°C` : '—'}
                              </td>
                            )}
                            <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-600">{row.executed_by || '—'}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 text-left">Tanggal</th>
                      <th className="px-3 py-2 text-right">Nilai Aktual</th>
                      {showRpmInSingle && <th className="px-3 py-2 text-right">RPM</th>}
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-left">PIC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {singleRows
                      .slice()
                      .reverse()
                      .map((h) => (
                        <tr key={h.id_jadwal}>
                          <td className="px-3 py-1.5">{String(h.date || '').slice(0, 10)}</td>
                          <td className="px-3 py-1.5 text-right font-bold tabular-nums">
                            {h.nilai_aktual} {h.satuan_aktual || displayUnit}
                          </td>
                          {showRpmInSingle && (
                            <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">
                              {h.rpm_context != null && h.rpm_context !== '' ? `${h.rpm_context} RPM` : '—'}
                            </td>
                          )}
                          <td className="px-3 py-1.5 font-semibold">{formatEvalLabel(h.hasil_eval)}</td>
                          <td className="px-3 py-1.5 text-slate-600">{h.executed_by || '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
