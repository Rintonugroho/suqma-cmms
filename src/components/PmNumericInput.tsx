'use client';

import { evaluatePdmValue, formatThresholdLabel, type PdmEvalStatus } from '@/lib/pdm';

export interface PmNumericTaskInfo {
  is_predictive?: boolean;
  parameter_ukur?: string | null;
  satuan_ukur?: string | null;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  aturan_eval?: string | null;
}

export default function PmNumericInput({
  task,
  value,
  onChange,
  onAutoStatus,
}: {
  task: PmNumericTaskInfo;
  value: string;
  onChange: (val: string) => void;
  onAutoStatus?: (status: PdmEvalStatus | null) => void;
}) {
  if (!task.is_predictive) return null;

  const parsed = value.trim() !== '' ? Number(value) : NaN;
  const evalStatus: PdmEvalStatus | null = Number.isFinite(parsed)
    ? evaluatePdmValue(parsed, task)
    : null;

  const badgeStyle =
    evalStatus === 'NG'
      ? 'bg-red-100 text-red-700 border-red-300'
      : evalStatus === 'WARNING'
        ? 'bg-amber-100 text-amber-800 border-amber-300'
        : evalStatus === 'NORMAL'
          ? 'bg-emerald-100 text-emerald-700 border-emerald-300'
          : 'bg-slate-100 text-slate-600 border-slate-300';

  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-bold text-slate-800">
          Nilai Ukur Aktual ({task.parameter_ukur || 'Predictive'}) *
        </label>
        <span className="text-[11px] font-medium text-sky-800">
          {formatThresholdLabel(task)}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="number"
          step="any"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            const n = nextVal.trim() !== '' ? Number(nextVal) : NaN;
            onAutoStatus?.(Number.isFinite(n) ? evaluatePdmValue(n, task) : null);
          }}
          placeholder={`Masukkan angka (${task.satuan_ukur || 'nilai'})`}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
        />
        {task.satuan_ukur && (
          <span className="shrink-0 rounded-md bg-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700">
            {task.satuan_ukur}
          </span>
        )}
      </div>

      {evalStatus && (
        <div className={`rounded-md border px-2.5 py-1.5 text-xs font-bold ${badgeStyle}`}>
          Status Otomatis: {evalStatus}
          {evalStatus === 'NG' && ' — Melewati ambang batas, disarankan buat SPK tindak lanjut.'}
          {evalStatus === 'WARNING' && ' — Mendekati batas kritis, pantau ketat pada inspeksi berikutnya.'}
        </div>
      )}
    </div>
  );
}
