'use client';

import { useEffect, useState } from 'react';
import { AnalisisPmTab, AnalisisSpkTab } from '@/components/AnalisisSpkPm';

interface HandoverPayload {
  generatedAt: string;
  stoppedMachines: Array<{
    id_spk: number;
    no_spk: number;
    equipment: string;
    sub_equipment: string;
    stop_at: string;
    masalah: string;
    teknisi: string | null;
    action: string | null;
  }>;
  unassignedSpk: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    shift: string;
    equipment: string;
    sub_equipment: string;
    masalah: string;
  }>;
  pendingPartSpk: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    equipment: string;
    sub_equipment: string;
    teknisi: string | null;
    sparepart_dipakai: string | null;
    action: string | null;
    status: string;
  }>;
  recentActions: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    shift: string;
    equipment: string;
    teknisi: string | null;
    action: string | null;
    status: string;
  }>;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function fmtWib(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function LaporanView({
  isAdmin,
  teknisiList,
  onOpenSpk,
  onOpenTrend,
}: {
  isAdmin: boolean;
  teknisiList: Array<{ nama_panggilan: string }>;
  onOpenSpk: (noSpk: string, equipment: string) => void;
  onOpenTrend: (kodeTask: string) => void;
}) {
  const [subTab, setSubTab] = useState<'HANDOVER' | 'SPK' | 'PM' | 'AVAILABILITY'>('HANDOVER');
  const [handover, setHandover] = useState<HandoverPayload | null>(null);
  const [exporting, setExporting] = useState(false);

  // Filter khusus ekspor Availability & Downtime
  const [availDays, setAvailDays] = useState('7');
  const [availScope, setAvailScope] = useState('ALL');
  const [availShift, setAvailShift] = useState('0');
  const [availPreview, setAvailPreview] = useState<{ percent: number | null; down: number; ranking: Array<[string, number]> } | null>(null);

  // Filter cepat ekspor SPK/PM
  const today = todayWib();
  const [exportFrom, setExportFrom] = useState(today);
  const [exportTo, setExportTo] = useState(today);

  useEffect(() => {
    if (subTab !== 'HANDOVER') return;
    const controller = new AbortController();
    fetch('/api/reports?type=handover', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat serah terima shift.'))))
      .then((d: HandoverPayload) => {
        if (!controller.signal.aborted) setHandover(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [subTab]);

  useEffect(() => {
    if (subTab !== 'AVAILABILITY') return;
    const controller = new AbortController();
    const qs = new URLSearchParams({ days: availDays, scope: availScope, shift: availShift });
    fetch('/api/availability?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat availability.'))))
      .then((d) => {
        if (!controller.signal.aborted) setAvailPreview(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [subTab, availDays, availScope, availShift]);

  async function downloadExcel(query: Record<string, string>, fallbackName: string) {
    setExporting(true);
    try {
      const qs = new URLSearchParams(query);
      const res = await fetch('/api/reports/export?' + qs.toString());
      if (!res.ok) throw new Error('Ekspor Excel gagal.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Gagal mengunduh Excel.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Laporan Maintenance</h1>
          <p className="text-xs text-slate-500">Serah Terima Shift, Rekap SPK, Realisasi PM, dan Availability &amp; Downtime</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['HANDOVER', 'Serah Terima Shift'],
              ['SPK', 'Rekap SPK'],
              ['PM', 'Realisasi PM'],
              ['AVAILABILITY', 'Availability & Downtime'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                subTab === k ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'HANDOVER' && (
        <div className="space-y-4">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-2`}>
            <p className="text-xs text-slate-600">
              Diperbarui: {handover ? fmtWib(handover.generatedAt) + ' WIB' : 'Memuat…'}
            </p>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void downloadExcel({ type: 'handover' }, `SUQMA_Serah_Terima_Shift_${today}.xlsx`)}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {exporting ? 'Menyiapkan…' : 'Ekspor Excel Serah Terima'}
            </button>
          </div>

          {handover && (
            <>
              <div className={cardCls}>
                <h2 className="text-sm font-bold text-rose-700">1. Mesin Masih Stop ({handover.stoppedMachines.length})</h2>
                {!handover.stoppedMachines.length ? (
                  <p className="mt-2 text-sm text-slate-500">Tidak ada mesin yang masih stop saat ini.</p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100">
                    {handover.stoppedMachines.map((s) => (
                      <div key={s.id_spk} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">SPK #{s.no_spk} · {s.equipment} ({s.sub_equipment})</p>
                          <p className="text-slate-600">Mulai stop: {fmtWib(s.stop_at)} WIB · PIC: {s.teknisi || 'Belum ada PIC'}</p>
                          <p className="text-slate-700">Masalah: {s.masalah}</p>
                          {s.action && <p className="text-sky-800">Tindakan terakhir: {s.action}</p>}
                        </div>
                        <button type="button" onClick={() => onOpenSpk(String(s.no_spk), s.equipment)} className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">
                          Buka SPK
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={cardCls}>
                <h2 className="text-sm font-bold text-amber-800">2. SPK OPEN Tanpa PIC ({handover.unassignedSpk.length})</h2>
                {!handover.unassignedSpk.length ? (
                  <p className="mt-2 text-sm text-slate-500">Semua SPK OPEN sudah memiliki teknisi.</p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100">
                    {handover.unassignedSpk.map((s) => (
                      <div key={s.id_spk} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">SPK #{s.no_spk} · {s.equipment}</p>
                          <p className="text-slate-600">{String(s.tanggal).slice(0, 10)} · Shift {s.shift} — {s.masalah}</p>
                        </div>
                        <button type="button" onClick={() => onOpenSpk(String(s.no_spk), s.equipment)} className="rounded bg-amber-600 px-2.5 py-1 font-bold text-white">
                          Ambil SPK
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={cardCls}>
                <h2 className="text-sm font-bold text-sky-900">3. Pending Part ({handover.pendingPartSpk.length})</h2>
                {!handover.pendingPartSpk.length ? (
                  <p className="mt-2 text-sm text-slate-500">Tidak ada SPK berstatus pending part.</p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100">
                    {handover.pendingPartSpk.map((s) => (
                      <div key={s.id_spk} className="py-2.5 text-xs">
                        <p className="font-bold text-slate-900">SPK #{s.no_spk} · {s.equipment} ({s.status})</p>
                        <p className="text-slate-600">PIC: {s.teknisi || '—'} · Part: {s.sparepart_dipakai || 'Belum dicatat'}</p>
                        {s.action && <p className="text-sky-800">Tindak lanjut: {s.action}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={cardCls}>
                <h2 className="text-sm font-bold text-slate-900">4. Tindakan Terakhir &amp; Tindak Lanjut</h2>
                {!handover.recentActions.length ? (
                  <p className="mt-2 text-sm text-slate-500">Belum ada catatan tindakan terbaru.</p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100">
                    {handover.recentActions.slice(0, 10).map((s) => (
                      <div key={s.id_spk} className="py-2 text-xs">
                        <p className="font-semibold text-slate-900">SPK #{s.no_spk} · {s.equipment} ({s.status})</p>
                        <p className="text-slate-700">{s.action}</p>
                        <p className="text-[11px] text-slate-500">{String(s.tanggal).slice(0, 10)} · Shift {s.shift} · {s.teknisi || '—'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'SPK' && (
        <div className="space-y-3">
          <div className={`${cardCls} flex flex-wrap items-end justify-between gap-3`}>
            <div className="flex flex-wrap gap-2">
              <label className="flex flex-col text-xs font-semibold text-slate-700">
                Ekspor Dari
                <input type="date" value={exportFrom} onChange={(e) => setExportFrom(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-normal" />
              </label>
              <label className="flex flex-col text-xs font-semibold text-slate-700">
                Sampai
                <input type="date" value={exportTo} onChange={(e) => setExportTo(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-normal" />
              </label>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void downloadExcel({ type: 'spk', from: exportFrom, to: exportTo }, `SUQMA_Rekap_SPK_${exportFrom}_${exportTo}.xlsx`)}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {exporting ? 'Menyiapkan…' : 'Ekspor Excel Rekap SPK'}
            </button>
          </div>
          <AnalisisSpkTab onOpenSpk={onOpenSpk} />
        </div>
      )}

      {subTab === 'PM' && (
        <div className="space-y-3">
          <div className={`${cardCls} flex flex-wrap items-end justify-between gap-3`}>
            <div className="flex flex-wrap gap-2">
              <label className="flex flex-col text-xs font-semibold text-slate-700">
                Ekspor Dari
                <input type="date" value={exportFrom} onChange={(e) => setExportFrom(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-normal" />
              </label>
              <label className="flex flex-col text-xs font-semibold text-slate-700">
                Sampai
                <input type="date" value={exportTo} onChange={(e) => setExportTo(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-normal" />
              </label>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void downloadExcel({ type: 'pm', from: exportFrom, to: exportTo }, `SUQMA_Realisasi_PM_${exportFrom}_${exportTo}.xlsx`)}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {exporting ? 'Menyiapkan…' : 'Ekspor Excel Realisasi PM'}
            </button>
          </div>
          <AnalisisPmTab isAdmin={isAdmin} teknisiList={teknisiList} onOpenTrend={onOpenTrend} />
        </div>
      )}

      {subTab === 'AVAILABILITY' && (
        <div className="space-y-4">
          <div className={cardCls}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Periode
                <select value={availDays} onChange={(e) => setAvailDays(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
                  <option value="1">Hari Ini</option>
                  <option value="7">7 Hari</option>
                  <option value="30">30 Hari</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Cakupan Aset
                <select value={availScope} onChange={(e) => setAvailScope(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
                  <option value="ALL">Semua Aset</option>
                  <option value="PRODUCTION">Produksi</option>
                  <option value="UTILITY">Utility &amp; Kelistrikan</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
                Shift
                <select value={availShift} onChange={(e) => setAvailShift(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
                  <option value="0">Semua Shift</option>
                  <option value="1">Shift 1 (08.00–16.00)</option>
                  <option value="2">Shift 2 (16.00–00.00)</option>
                  <option value="3">Shift 3 (00.00–08.00)</option>
                </select>
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="text-xs text-slate-600">
                Availability:{' '}
                <strong className="text-teal-700">
                  {availPreview?.percent === null || availPreview?.percent === undefined
                    ? '—'
                    : `${availPreview.percent.toFixed(1)}%`}
                </strong>{' '}
                · Downtime:{' '}
                <strong className="text-amber-700">
                  {availPreview ? `${Math.round(availPreview.down / 60000)} menit` : '…'}
                </strong>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={() =>
                  void downloadExcel(
                    { type: 'availability', days: availDays, scope: availScope, shift: availShift },
                    `SUQMA_Availability_${availScope}_${availDays}Hari_${today}.xlsx`
                  )
                }
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {exporting ? 'Menyiapkan…' : 'Ekspor Excel Availability'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
