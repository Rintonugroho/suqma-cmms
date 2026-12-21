'use client';

import { useEffect, useState } from 'react';
import { formatThresholdLabel, type PmMeasurementPoint } from '@/lib/pdm';

interface PointFormState {
  mode: 'ADD' | 'EDIT';
  id_point?: number;
  point_key: string;
  point_label: string;
  group_label: string;
  unit: string;
  aturan_eval: 'MAX_ONLY' | 'MIN_ONLY' | 'RANGE';
  batas_min: string;
  batas_warning: string;
  batas_max: string;
  is_primary: boolean;
  is_required: boolean;
  allow_na: boolean;
  sort_order: string;
}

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
          batas_min: form.batas_min,
          batas_warning: form.batas_warning,
          batas_max: form.batas_max,
          is_primary: form.is_primary,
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
                  placeholder="Misal: V_RS / I_R / VIB_DE_V"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs read-only:bg-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Label Titik Ukur *</label>
                <input
                  required
                  value={form.point_label}
                  onChange={(e) => setForm({ ...form, point_label: e.target.value })}
                  placeholder="Misal: Tegangan R–S / DE Vertical (RMS)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Grup Tampilan</label>
                <input
                  value={form.group_label}
                  onChange={(e) => setForm({ ...form, group_label: e.target.value })}
                  placeholder="Misal: Tegangan Panel"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Satuan *</label>
                <input
                  required
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="VAC / A / °C / mm/s RMS / RPM"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Aturan Evaluasi</label>
                <select
                  value={form.aturan_eval}
                  onChange={(e) =>
                    setForm({ ...form, aturan_eval: e.target.value as 'MAX_ONLY' | 'MIN_ONLY' | 'RANGE' })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="MAX_ONLY">MAX_ONLY (NG jika &gt; Max)</option>
                  <option value="MIN_ONLY">MIN_ONLY (NG jika &lt; Min)</option>
                  <option value="RANGE">RANGE (Normal antara Min – Max)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Min</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.batas_min}
                  onChange={(e) => setForm({ ...form, batas_min: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Warning</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.batas_warning}
                  onChange={(e) => setForm({ ...form, batas_warning: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Batas Max (NG)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.batas_max}
                  onChange={(e) => setForm({ ...form, batas_max: e.target.value })}
                  placeholder="Kosong = NULL"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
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
                  checked={form.is_primary}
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
            Belum ada titik ukur multi-point untuk task ini. Klik <strong>+ Tambah Titik Ukur</strong> untuk menambahkan.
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
                        aturan_eval: (['MAX_ONLY', 'MIN_ONLY', 'RANGE'].includes(String(pt.aturan_eval || '').toUpperCase())
                          ? String(pt.aturan_eval).toUpperCase()
                          : 'MAX_ONLY') as 'MAX_ONLY' | 'MIN_ONLY' | 'RANGE',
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
