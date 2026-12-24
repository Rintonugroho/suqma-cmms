'use client';

import {
  evaluatePdmValue,
  formatEvalLabel,
  formatThresholdLabel,
  type PdmEvalStatus,
  type PmMeasurementDraft,
  type PmMeasurementPoint,
  type PmMeasurementRecord,
} from '@/lib/pdm';

export interface PmNumericTaskInfo {
  is_predictive?: boolean;
  parameter_ukur?: string | null;
  satuan_ukur?: string | null;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  aturan_eval?: string | null;
  nilai_aktual?: number | string | null;
  satuan_aktual?: string | null;
  hasil_eval?: string | null;
  measurement_points?: PmMeasurementPoint[];
  measurements?: PmMeasurementRecord[];
}

function evalBadgeCls(status: string | null | undefined): string {
  switch (String(status || '').toUpperCase()) {
    case 'NG':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    case 'WARNING':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'NORMAL':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'INFO':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'NA':
      return 'bg-slate-200 text-slate-700 border-slate-300';
    case 'BELUM_DIEVALUASI':
      return 'bg-sky-100 text-sky-800 border-sky-300';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-300';
  }
}

export default function PmNumericInput({
  task,
  value,
  onChange,
  drafts,
  onChangeDrafts,
  readOnly = false,
  onAutoStatus,
}: {
  task: PmNumericTaskInfo;
  value: string;
  onChange: (val: string) => void;
  drafts?: Record<string, PmMeasurementDraft>;
  onChangeDrafts?: (next: Record<string, PmMeasurementDraft>) => void;
  readOnly?: boolean;
  onAutoStatus?: (status: PdmEvalStatus | null) => void;
}) {
  const points = Array.isArray(task.measurement_points) ? task.measurement_points : [];
  const saved = Array.isArray(task.measurements) ? task.measurements : [];

  // MODE READ-ONLY (Task sudah selesai / histori)
  if (readOnly) {
    if (saved.length > 0) {
      const grouped = new Map<string, PmMeasurementRecord[]>();
      for (const rec of saved) {
        const grp = rec.group_label || 'Hasil Pengukuran';
        const arr = grouped.get(grp) || [];
        arr.push(rec);
        grouped.set(grp, arr);
      }
      return (
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-xs font-bold text-slate-700">Hasil Pengukuran Tersimpan</p>
          {Array.from(grouped.entries()).map(([grp, list]) => (
            <div key={grp} className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{grp}</p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((m) => (
                  <div
                    key={m.point_key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-700">{m.point_label}</p>
                      {m.is_na ? (
                        <p className="text-[11px] text-slate-500">N/A · {m.na_reason || '-'}</p>
                      ) : (
                        <p className="font-bold tabular-nums text-slate-900">
                          {m.nilai_aktual} <span className="font-medium text-slate-500">{m.satuan}</span>
                        </p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${evalBadgeCls(m.hasil_eval)}`}
                    >
                      {formatEvalLabel(m.hasil_eval)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (task.nilai_aktual !== null && task.nilai_aktual !== undefined && task.nilai_aktual !== '') {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-700">
            {task.parameter_ukur || 'Nilai Aktual'}:{' '}
            <strong className="tabular-nums text-slate-900">
              {task.nilai_aktual} {task.satuan_aktual || task.satuan_ukur || ''}
            </strong>
          </span>
          {task.hasil_eval && (
            <span className={`rounded-md border px-2 py-0.5 font-bold ${evalBadgeCls(task.hasil_eval)}`}>
              {formatEvalLabel(task.hasil_eval)}
            </span>
          )}
        </div>
      );
    }

    return null;
  }

  // MODE INPUT MULTI-TITIK UKUR (OPEN)
  if (points.length > 0) {
    const grouped = new Map<string, PmMeasurementPoint[]>();
    for (const pt of points) {
      const grp = pt.group_label || 'Pengukuran Aktual';
      const arr = grouped.get(grp) || [];
      arr.push(pt);
      grouped.set(grp, arr);
    }

    const currentDrafts = drafts || {};

    const updatePoint = (ptKey: string, patch: Partial<PmMeasurementDraft>) => {
      const prev = currentDrafts[ptKey] || { value: '', is_na: false, na_reason: '' };
      const nextMap = { ...currentDrafts, [ptKey]: { ...prev, ...patch } };
      onChangeDrafts?.(nextMap);
    };

    const allAllowNa = points.length >= 2 && points.every((pt) => pt.allow_na);
    const allMarkedNa =
      allAllowNa && points.every((pt) => Boolean(currentDrafts[pt.point_key]?.is_na));

    const toggleAllNa = () => {
      const nextMap: Record<string, PmMeasurementDraft> = { ...currentDrafts };
      if (allMarkedNa) {
        for (const pt of points) {
          const prev = nextMap[pt.point_key] || { value: '', is_na: false, na_reason: '' };
          nextMap[pt.point_key] = { ...prev, is_na: false, na_reason: '' };
        }
      } else {
        for (const pt of points) {
          const prev = nextMap[pt.point_key] || { value: '', is_na: false, na_reason: '' };
          nextMap[pt.point_key] = {
            ...prev,
            value: '',
            is_na: true,
            na_reason: prev.na_reason || 'Mesin standby / tidak beroperasi',
          };
        }
      }
      onChangeDrafts?.(nextMap);
    };

    return (
      <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-900">
              Input Pengukuran Aktual ({points.length} titik ukur)
            </p>
            <p className="text-[11px] font-medium text-slate-600">
              Desimal diterima · Kosong ≠ 0 · Gunakan N/A + alasan jika mesin stop/tidak berlaku
            </p>
          </div>
          {allAllowNa && (
            <button
              type="button"
              onClick={toggleAllNa}
              className={`min-h-9 shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                allMarkedNa
                  ? 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {allMarkedNa ? 'Batalkan Semua N/A' : 'Mesin Stop / Standby (Semua N/A)'}
            </button>
          )}
        </div>

        {Array.from(grouped.entries()).map(([grp, pts]) => {
          const gridCls =
            pts.length === 4
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              : pts.length >= 3
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                : pts.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1';

          return (
            <div key={grp} className="space-y-2 rounded-lg border border-sky-200/80 bg-white p-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-sky-900">{grp}</p>
              <div className={`grid gap-2.5 ${gridCls}`}>
                {pts.map((pt) => {
                  const d = currentDrafts[pt.point_key] || { value: '', is_na: false, na_reason: '' };
                  const raw = d.value.trim();
                  const parsed = raw !== '' ? Number(raw.replace(',', '.')) : NaN;
                  const ptEval: PdmEvalStatus | null = d.is_na
                    ? 'NA'
                    : raw !== '' && Number.isFinite(parsed)
                      ? evaluatePdmValue(parsed, {
                          aturan_eval: pt.aturan_eval,
                          batas_min: pt.batas_min,
                          batas_warning: pt.batas_warning,
                          batas_max: pt.batas_max,
                          satuan_ukur: pt.unit,
                        })
                      : null;

                  return (
                    <div
                      key={pt.point_key}
                      className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <label
                          htmlFor={`pm-pt-${pt.kode_task}-${pt.point_key}`}
                          className="text-xs font-bold leading-snug text-slate-800"
                        >
                          {pt.point_label}
                          {pt.is_required ? ' *' : ''}
                        </label>
                        {ptEval && (
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${evalBadgeCls(ptEval)}`}
                          >
                            {formatEvalLabel(ptEval)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          id={`pm-pt-${pt.kode_task}-${pt.point_key}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={d.is_na}
                          aria-label={`${pt.point_label} (${pt.unit})`}
                          value={d.is_na ? '' : d.value}
                          onChange={(e) => updatePoint(pt.point_key, { value: e.target.value })}
                          placeholder={d.is_na ? 'N/A' : `Angka (${pt.unit})`}
                          className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-base font-semibold tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 md:min-h-10 md:text-sm"
                        />
                        <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-100 px-2 py-2 text-xs font-bold text-slate-700">
                          {pt.unit}
                        </span>
                        {pt.allow_na && (
                          <button
                            type="button"
                            aria-pressed={d.is_na}
                            onClick={() =>
                              updatePoint(pt.point_key, {
                                is_na: !d.is_na,
                                value: !d.is_na ? '' : d.value,
                                na_reason: !d.is_na ? d.na_reason : '',
                              })
                            }
                            className={`min-h-11 shrink-0 rounded-lg border px-2.5 text-xs font-bold transition md:min-h-10 ${
                              d.is_na
                                ? 'border-slate-700 bg-slate-800 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            N/A
                          </button>
                        )}
                      </div>

                      {d.is_na && (
                        <input
                          type="text"
                          value={d.na_reason}
                          onChange={(e) => updatePoint(pt.point_key, { na_reason: e.target.value })}
                          placeholder="Alasan N/A wajib diisi (mis. tidak ada meter / mesin stop)"
                          className="min-h-10 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                        />
                      )}

                      <p className="text-[11px] font-medium text-slate-500">
                        {formatThresholdLabel({
                          aturan_eval: pt.aturan_eval,
                          batas_min: pt.batas_min,
                          batas_warning: pt.batas_warning,
                          batas_max: pt.batas_max,
                          satuan_ukur: pt.unit,
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // MODE LEGACY SINGLE-POINT PREDICTIVE (209 TASK EKSISTING LAINNYA)
  if (!task.is_predictive) return null;

  const parsed = value.trim() !== '' ? Number(value.replace(',', '.')) : NaN;
  const evalStatus: PdmEvalStatus | null = Number.isFinite(parsed)
    ? evaluatePdmValue(parsed, task)
    : null;

  return (
    <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-bold text-slate-800">
          Nilai Ukur Aktual ({task.parameter_ukur || 'Predictive'}) *
        </label>
        <span className="text-[11px] font-medium text-sky-800">{formatThresholdLabel(task)}</span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          aria-label={task.parameter_ukur || 'Nilai aktual'}
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            const n = nextVal.trim() !== '' ? Number(nextVal.replace(',', '.')) : NaN;
            onAutoStatus?.(Number.isFinite(n) ? evaluatePdmValue(n, task) : null);
          }}
          placeholder={`Masukkan angka (${task.satuan_ukur || 'nilai'})`}
          className="min-h-11 min-w-0 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base font-semibold tabular-nums text-slate-900 focus:border-sky-500 focus:outline-none md:min-h-10 md:text-sm"
        />
        {task.satuan_ukur && (
          <span className="shrink-0 rounded-md bg-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700">
            {task.satuan_ukur}
          </span>
        )}
      </div>

      {evalStatus && (
        <div className={`rounded-md border px-2.5 py-1.5 text-xs font-bold ${evalBadgeCls(evalStatus)}`}>
          Status Otomatis: {formatEvalLabel(evalStatus)}
          {evalStatus === 'NG' && ' — Melewati ambang batas, disarankan buat SPK tindak lanjut.'}
          {evalStatus === 'WARNING' && ' — Mendekati batas kritis, pantau ketat pada inspeksi berikutnya.'}
        </div>
      )}
    </div>
  );
}
