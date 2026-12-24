'use client';

import { useEffect, useState } from 'react';
import { formatThresholdLabel, type PmMeasurementPoint } from '@/lib/pdm';

type EvalRule = 'MAX_ONLY' | 'MIN_ONLY' | 'RANGE' | 'INFO_ONLY';

interface PointFormState {
  mode: 'ADD' | 'EDIT';
  id_point?: number;
  point_key: string;
  point_label: string;
  group_label: string;
  unit: string;
  aturan_eval: EvalRule;
  batas_min: string;
  batas_warning: string;
  batas_max: string;
  is_primary: boolean;
  is_required: boolean;
  allow_na: boolean;
  sort_order: string;
}

interface PresetPointDef {
  point_key: string;
  point_label: string;
  group_label: string;
  unit: string;
  aturan_eval: EvalRule;
  batas_min: string;
  batas_warning: string;
  batas_max: string;
  is_primary: boolean;
  sort_order: number;
}

interface PresetTemplate {
  id: string;
  label: string;
  desc: string;
  points: PresetPointDef[];
}

const PRESET_TEMPLATES: PresetTemplate[] = [
  {
    id: 'VIB_DE_NDE_HEAVY',
    label: 'Vibrasi 9-Titik DE/NDE (Heavy)',
    desc: 'RPM + DE/NDE V,H,A (Warn 4.5 / NG 7.1 mm/s) + Suhu (75/85 °C)',
    points: [
      { point_key: 'ACTUAL_RPM', point_label: 'Actual RPM', group_label: 'Kondisi Operasi', unit: 'RPM', aturan_eval: 'INFO_ONLY', batas_min: '', batas_warning: '', batas_max: '', is_primary: false, sort_order: 10 },
      { point_key: 'DE_V', point_label: 'DE · Vertical (V)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 20 },
      { point_key: 'DE_H', point_label: 'DE · Horizontal (H)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 30 },
      { point_key: 'DE_A', point_label: 'DE · Axial (A)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 40 },
      { point_key: 'DE_TEMP', point_label: 'DE · Suhu Bearing', group_label: 'DE (Drive End)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '75', batas_max: '85', is_primary: false, sort_order: 50 },
      { point_key: 'NDE_V', point_label: 'NDE · Vertical (V)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 60 },
      { point_key: 'NDE_H', point_label: 'NDE · Horizontal (H)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 70 },
      { point_key: 'NDE_A', point_label: 'NDE · Axial (A)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '4.5', batas_max: '7.1', is_primary: true, sort_order: 80 },
      { point_key: 'NDE_TEMP', point_label: 'NDE · Suhu Bearing', group_label: 'NDE (Non-Drive End)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '75', batas_max: '85', is_primary: false, sort_order: 90 },
    ],
  },
  {
    id: 'VIB_DE_NDE_UTILITY',
    label: 'Vibrasi 9-Titik DE/NDE (Utility)',
    desc: 'RPM + DE/NDE V,H,A (Warn 2.8 / NG 4.5 mm/s) + Suhu (65/75 °C)',
    points: [
      { point_key: 'ACTUAL_RPM', point_label: 'Actual RPM', group_label: 'Kondisi Operasi', unit: 'RPM', aturan_eval: 'INFO_ONLY', batas_min: '', batas_warning: '', batas_max: '', is_primary: false, sort_order: 10 },
      { point_key: 'DE_V', point_label: 'DE · Vertical (V)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 20 },
      { point_key: 'DE_H', point_label: 'DE · Horizontal (H)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 30 },
      { point_key: 'DE_A', point_label: 'DE · Axial (A)', group_label: 'DE (Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 40 },
      { point_key: 'DE_TEMP', point_label: 'DE · Suhu Bearing', group_label: 'DE (Drive End)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '65', batas_max: '75', is_primary: false, sort_order: 50 },
      { point_key: 'NDE_V', point_label: 'NDE · Vertical (V)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 60 },
      { point_key: 'NDE_H', point_label: 'NDE · Horizontal (H)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 70 },
      { point_key: 'NDE_A', point_label: 'NDE · Axial (A)', group_label: 'NDE (Non-Drive End)', unit: 'mm/s', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '2.8', batas_max: '4.5', is_primary: true, sort_order: 80 },
      { point_key: 'NDE_TEMP', point_label: 'NDE · Suhu Bearing', group_label: 'NDE (Non-Drive End)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '65', batas_max: '75', is_primary: false, sort_order: 90 },
    ],
  },
  {
    id: 'BUNCHING_HMI_5',
    label: 'HMI Bunching 5-Titik',
    desc: 'Actual RPM + CH1–CH4 Suhu Main Bearing (Warn 80 / NG 90 °C)',
    points: [
      { point_key: 'ACTUAL_RPM', point_label: 'Actual RPM', group_label: 'Kondisi Operasi (HMI)', unit: 'RPM', aturan_eval: 'INFO_ONLY', batas_min: '', batas_warning: '', batas_max: '', is_primary: false, sort_order: 10 },
      { point_key: 'TEMP_CH1', point_label: 'CH1 · Left Bearing (Left)', group_label: 'Suhu Main Bearing (HMI)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '80', batas_max: '90', is_primary: true, sort_order: 20 },
      { point_key: 'TEMP_CH2', point_label: 'CH2 · Left Bearing (Right)', group_label: 'Suhu Main Bearing (HMI)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '80', batas_max: '90', is_primary: true, sort_order: 30 },
      { point_key: 'TEMP_CH3', point_label: 'CH3 · Right Bearing (Left)', group_label: 'Suhu Main Bearing (HMI)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '80', batas_max: '90', is_primary: true, sort_order: 40 },
      { point_key: 'TEMP_CH4', point_label: 'CH4 · Right Bearing (Right)', group_label: 'Suhu Main Bearing (HMI)', unit: '°C', aturan_eval: 'MAX_ONLY', batas_min: '', batas_warning: '80', batas_max: '90', is_primary: true, sort_order: 50 },
    ],
  },
];

const EMPTY_FORM: PointFormState = {
  mode: 'ADD',
  point_key: '',
  point_label: '',
  group_label: '',
  unit: 'A',
  aturan_eval: 'MAX_ONLY',
  batas_min: '',
  batas_warning: '',
  batas_max: '',
  is_primary: false,
  is_required: true,
  allow_na: true,
  sort_order: '50',
};

function normalizeEvalRule(raw: string | null | undefined): EvalRule {
  const u = String(raw || '').toUpperCase();
  if (u === 'MIN_ONLY' || u === 'RANGE' || u === 'INFO_ONLY') return u;
  return 'MAX_ONLY';
}

export default function PmMeasurementPointsModal({
  kodeTask,
  equipmentLabel,
  onClose,
}: {
  kodeTask: string;
  equipmentLabel: string;
  onClose: () => void;
}) {
  const [points, setPoints] = useState<PmMeasurementPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [form, setForm] = useState<PointFormState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(`/api/master/measurement-points?kode_task=${encodeURIComponent(kodeTask)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setPoints(Array.isArray(d.points) ? d.points : []);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kodeTask, reloadKey]);

  async function handleSavePoint(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setMsg(null);
    try {
      const isInfo = form.aturan_eval === 'INFO_ONLY';
      const res = await fetch('/api/master/measurement-points', {
        method: form.mode === 'ADD' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kode_task: kodeTask,
          id_point: form.id_point,
          point_key: form.point_key,
          point_label: form.point_label,
          group_label: form.group_label || null,
          unit: form.unit,
          aturan_eval: form.aturan_eval,
          batas_min: isInfo ? '' : form.batas_min,
          batas_warning: isInfo ? '' : form.batas_warning,
          batas_max: isInfo ? '' : form.batas_max,
          is_primary: isInfo ? false : form.is_primary,
          is_required: form.is_required,
          allow_na: form.allow_na,
          sort_order: Number(form.sort_order) || 50,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ type: 'err', text: d.error || 'Gagal menyimpan titik ukur.' });
        return;
      }
      setForm(null);
      setMsg({ type: 'ok', text: d.message || 'Titik ukur tersimpan.' });
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyPreset(preset: PresetTemplate) {
    const note =
      points.length > 0
        ? `Terapkan "${preset.label}" ke ${kodeTask}? Titik dengan key yang sama akan diperbarui, titik baru akan ditambahkan (key lama lain tetap dipertahankan).`
        : `Terapkan "${preset.label}" (${preset.points.length} titik ukur) ke ${kodeTask}?`;
    if (!window.confirm(note)) return;

    setBusy(true);
    setMsg(null);
    let applied = 0;
    const errors: string[] = [];

    try {
      const existingByKey = new Map<string, PmMeasurementPoint>();
      for (const p of points) existingByKey.set(String(p.point_key).toUpperCase(), p);

      for (const def of preset.points) {
        const ex = existingByKey.get(def.point_key.toUpperCase());
        const payload = {
          kode_task: kodeTask,
          id_point: ex?.id_point,
          point_key: def.point_key,
          point_label: def.point_label,
          group_label: def.group_label,
          unit: def.unit,
          aturan_eval: def.aturan_eval,
          batas_min: def.batas_min,
          batas_warning: def.batas_warning,
          batas_max: def.batas_max,
          is_primary: def.is_primary,
          is_required: true,
          allow_na: true,
          sort_order: def.sort_order,
        };
        const res = await fetch('/api/master/measurement-points', {
          method: ex?.id_point ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          errors.push(`${def.point_key}: ${d.error || 'gagal'}`);
        } else {
          applied += 1;
        }
      }

      if (errors.length > 0) {
        setMsg({
          type: 'err',
          text: `Preset "${preset.label}" selesai sebagian (${applied}/${preset.points.length}): ${errors.join('; ')}`,
        });
      } else {
        setMsg({
          type: 'ok',
          text: `Preset "${preset.label}" berhasil diterapkan (${applied} titik ukur aktif).`,
        });
      }
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePoint(pt: PmMeasurementPoint) {
    if (!pt.id_point) return;
    if (!window.confirm(`Hapus titik ukur "${pt.point_label}" (${pt.unit}) dari ${kodeTask}?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/master/measurement-points?id_point=${pt.id_point}`, {
        method: 'DELETE',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ type: 'err', text: d.error || 'Gagal menghapus titik ukur.' });
        return;
      }
      setMsg({ type: 'ok', text: d.message || 'Titik ukur dihapus.' });
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
    >
      <div className="max-h-[90vh] w-full max-w-3xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Editor Titik Ukur &amp; Batas — <span className="font-mono text-sky-700">{kodeTask}</span>
            </h3>
            <p className="text-xs text-slate-500">{equipmentLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Tutup
          </button>
        </div>

        {msg && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              msg.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {msg.text}
          </div>
        )}

        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Preset Template Cepat (1-Klik)
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PRESET_TEMPLATES.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                onClick={() => void handleApplyPreset(preset)}
                className="rounded-lg border border-indigo-200 bg-white p-2.5 text-left transition hover:border-indigo-400 hover:bg-indigo-50/60 disabled:opacity-50"
              >
                <p className="text-xs font-bold text-indigo-950">{preset.label}</p>
                <p className="mt-0.5 text-[10.5px] leading-snug text-slate-600">{preset.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-600">
            Total titik ukur aktif: <strong className="text-slate-900">{points.length}</strong> (Kosongkan batas untuk status <em>Belum dievaluasi</em>)
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setForm({
                ...EMPTY_FORM,
                sort_order: String((points.length + 1) * 10),
              })
            }
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            + Tambah Titik Ukur
          </button>
        </div>

        {form && (
          <form onSubmit={handleSavePoint} className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5">
            <p className="text-xs font-bold text-sky-950">
              {form.mode === 'ADD' ? 'Tambah Titik Ukur Baru' : `Edit Titik Ukur — ${form.point_key}`}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Key Titik *</label>
                <input
                  required
                  readOnly={form.mode === 'EDIT'}
                  value={form.point_key}
                  onChange={(e) =>
                    setForm({ ...form, point_key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]+/g, '_') })
                  }
                  placeholder="Misal: ACTUAL_RPM / DE_V / TEMP_CH1"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs read-only:bg-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Label Titik Ukur *</label>
                <input
                  required
                  value={form.point_label}
                  onChange={(e) => setForm({ ...form, point_label: e.target.value })}
                  placeholder="Misal: Actual RPM / DE · Vertical (V)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Grup Tampilan</label>
                <input
                  value={form.group_label}
                  onChange={(e) => setForm({ ...form, group_label: e.target.value })}
                  placeholder="Misal: DE (Drive End)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Satuan *</label>
                <input
                  required
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="RPM / mm/s / °C / bar / MΩ"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Aturan Evaluasi</label>
                <select
                  value={form.aturan_eval}
                  onChange={(e) => setForm({ ...form, aturan_eval: normalizeEvalRule(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="MAX_ONLY">MAX_ONLY (NG jika &gt; Max)</option>
                  <option value="MIN_ONLY">MIN_ONLY (NG jika &lt; Min)</option>
                  <option value="RANGE">RANGE (Normal antara Min – Max)</option>
                  <option value="INFO_ONLY">INFO_ONLY (Konteks / Tanpa batas NG)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Min</label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={form.aturan_eval === 'INFO_ONLY'}
                  value={form.aturan_eval === 'INFO_ONLY' ? '' : form.batas_min}
                  onChange={(e) => setForm({ ...form, batas_min: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Warning</label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={form.aturan_eval === 'INFO_ONLY'}
                  value={form.aturan_eval === 'INFO_ONLY' ? '' : form.batas_warning}
                  onChange={(e) => setForm({ ...form, batas_warning: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Max (NG)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={form.aturan_eval === 'INFO_ONLY'}
                  value={form.aturan_eval === 'INFO_ONLY' ? '' : form.batas_max}
                  onChange={(e) => setForm({ ...form, batas_max: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.is_required}
                  onChange={(e) => setForm({ ...form, is_required: e.target.checked })}
                />
                Wajib diisi
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.allow_na}
                  onChange={(e) => setForm({ ...form, allow_na: e.target.checked })}
                />
                Izinkan N/A + alasan
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={form.aturan_eval === 'INFO_ONLY'}
                  checked={form.aturan_eval !== 'INFO_ONLY' && form.is_primary}
                  onChange={(e) => setForm({ ...form, is_primary: e.target.checked })}
                />
                Titik Utama (Primary)
              </label>
              <label className="inline-flex items-center gap-1.5">
                Urutan:
                <input
                  type="number"
                  value={form.sort_order}
                  onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setForm(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan Titik'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Memuat daftar titik ukur...</p>
        ) : points.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
            Belum ada titik ukur multi-point untuk task ini. Pilih <strong>Preset Template Cepat</strong> di atas atau klik <strong>+ Tambah Titik Ukur</strong>.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {points.map((pt) => (
              <div key={pt.id_point ?? pt.point_key} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {pt.point_key}
                    </span>
                    <span className="font-bold text-slate-900">{pt.point_label}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      {pt.unit}
                    </span>
                    {pt.group_label && (
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                        {pt.group_label}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {formatThresholdLabel({
                      aturan_eval: pt.aturan_eval,
                      batas_min: pt.batas_min,
                      batas_warning: pt.batas_warning,
                      batas_max: pt.batas_max,
                      satuan_ukur: pt.unit,
                    })}{' '}
                    · Aturan: <strong>{pt.aturan_eval || 'MAX_ONLY'}</strong> ·{' '}
                    {pt.allow_na ? 'N/A diizinkan' : 'Wajib angka'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setForm({
                        mode: 'EDIT',
                        id_point: pt.id_point,
                        point_key: pt.point_key,
                        point_label: pt.point_label,
                        group_label: pt.group_label || '',
                        unit: pt.unit,
                        aturan_eval: normalizeEvalRule(pt.aturan_eval),
                        batas_min: pt.batas_min !== null && pt.batas_min !== undefined ? String(pt.batas_min) : '',
                        batas_warning:
                          pt.batas_warning !== null && pt.batas_warning !== undefined ? String(pt.batas_warning) : '',
                        batas_max: pt.batas_max !== null && pt.batas_max !== undefined ? String(pt.batas_max) : '',
                        is_primary: Boolean(pt.is_primary),
                        is_required: Boolean(pt.is_required),
                        allow_na: Boolean(pt.allow_na),
                        sort_order: String(pt.sort_order ?? 50),
                      })
                    }
                    className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    Edit Batas
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeletePoint(pt)}
                    className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}