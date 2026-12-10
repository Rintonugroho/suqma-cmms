'use client';

import { wibInput } from '@/lib/spk-time';
import { useEffect, useState } from 'react';

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDate(baseYmd: string, deltaDays: number): string {
  const d = new Date(`${baseYmd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

interface SpkReportPayload {
  summary: {
    total: number;
    open: number;
    inProgress: number;
    pendingPart: number;
    closed: number;
    waitingPart: number;
    totalDowntimeMin: number | null;
    avgDowntimeMin: number | null;
  };
  topMachines: Array<{ equipment: string; ticket_count: number; downtime_min: number }>;
  rows: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    shift: string;
    equipment: string;
    sub_equipment: string;
    masalah: string;
    teknisi: string | null;
    status: string;
    total_downtime_menit: number | null;
  }>;
  pagination: { page: number; pageSize: number; totalRows: number };
}

export function AnalisisSpkTab({
  onOpenSpk,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
}) {
  const today = wibInput(Date.now() - 8 * 3600000).slice(0, 10);
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SpkReportPayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ type: 'spk', from, to, scope, status, page: String(page), pageSize: '15' });
    fetch('/api/reports?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat analisis SPK.'))))
      .then((d: SpkReportPayload) => {
        if (!controller.signal.aborted) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Gagal memuat data.');
      });
    return () => controller.abort();
  }, [from, to, scope, status, page]);

  const maxCount = data?.topMachines?.[0]?.downtime_min || 1;
  const totalPages = data ? Math.max(1, Math.ceil(data.pagination.totalRows / data.pagination.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className={cardCls}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Dari hari produksi (08.00 WIB)
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Sampai hari produksi
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Cakupan Aset
            <select value={scope} onChange={(e) => { setScope(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
              <option value="ALL">Semua Aset</option>
              <option value="PRODUCTION">Produksi</option>
              <option value="UTILITY">Utility &amp; Kelistrikan</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Status SPK
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
              <option value="ALL">Semua Status</option>
              <option value="OPEN">OPEN</option>
              <option value="IN PROGRESS">IN PROGRESS</option>
              <option value="PENDING PART">PENDING PART</option>
              <option value="CLOSED">CLOSED</option>
            </select>
          </label>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {!data && !error && <div className={cardCls}><p className="text-sm text-slate-500">Memuat analisis SPK…</p></div>}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className={`${cardCls} border-l-4 border-l-sky-600`}>
              <p className="text-xs font-semibold text-slate-500">Total SPK Corrective</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.summary.total}</p>
            </div>
            <div className={`${cardCls} border-l-4 border-l-rose-600`}>
              <p className="text-xs font-semibold text-slate-500">Open / Pending Part</p>
              <p className="mt-1 text-2xl font-bold text-rose-700">{data.summary.open + data.summary.pendingPart}</p>
              <p className="text-[11px] text-slate-500">Open: {data.summary.open} · Pending: {data.summary.pendingPart}</p>
            </div>
            <div className={`${cardCls} border-l-4 border-l-teal-600`}>
              <p className="text-xs font-semibold text-slate-500">SPK Selesai (Closed)</p>
              <p className="mt-1 text-2xl font-bold text-teal-700">{data.summary.closed}</p>
            </div>
            <div className={`${cardCls} border-l-4 border-l-amber-500`}>
              <p className="text-xs font-semibold text-slate-500">Downtime mesin · hari produksi 08.00 WIB</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{data.summary.totalDowntimeMin === null ? 'Belum ada data pelacakan' : data.summary.totalDowntimeMin + ' mnt'}</p>
              <p className="text-[11px] text-slate-500">Rata-rata stop per tiket yang mulai dan siap dalam periode: {data.summary.avgDowntimeMin ?? '—'} mnt</p>
            </div>
          </div>

          <div className={cardCls}>
            <h2 className="text-base font-bold text-slate-900">5 Mesin dengan Downtime Tertinggi</h2>
            {!data.topMachines.length ? (
              <p className="mt-2 text-sm text-slate-500">Belum ada gangguan SPK corrective pada periode ini.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {data.topMachines.map((m, i) => (
                  <div key={m.equipment}>
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <span className="truncate font-semibold text-slate-800">{i + 1}. {m.equipment}</span>
                      <span className="shrink-0 font-bold text-sky-700">{m.ticket_count} SPK ({m.downtime_min} mnt)</span>
                    </div>
                    <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-sky-600" style={{ width: `${Math.max(5, (100 * m.downtime_min) / maxCount)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Daftar SPK Corrective ({data.pagination.totalRows})</h2>
              <div className="flex items-center gap-2 text-xs">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Prev</button>
                <span>Hal {page}/{totalPages}</span>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Next</button>
              </div>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {!data.rows.length && <p className="py-3 text-sm text-slate-500">Tidak ada data SPK pada filter ini.</p>}
              {data.rows.map((r) => (
                <div key={r.id_spk} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">
                      SPK #{r.no_spk} · {r.equipment}
                    </p>
                    <p className="truncate text-xs text-slate-600">{r.sub_equipment} — {r.masalah}</p>
                    <p className="text-[11px] text-slate-500">
                      Downtime tiket {r.total_downtime_menit ?? '—'} mnt · Kejadian {String(r.tanggal).slice(0, 10)} · Shift {r.shift} · PIC: {r.teknisi || 'Belum ada PIC'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700">{r.status}</span>
                    <button type="button" onClick={() => onOpenSpk(String(r.no_spk), r.equipment)} className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100">
                      Buka
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

interface PmReportPayload {
  summary: {
    total: number;
    completed: number;
    open: number;
    ngCount: number;
    predictiveFilled: number;
    compliancePct: number | null;
  };
  predictiveStats: { normal: number; warning: number; ng: number };
  predictiveSeries: Array<{
    date: string;
    equipment: string;
    kode_task: string;
    nilai_aktual: string | number;
    satuan: string;
    hasil_eval: string | null;
    parameter_ukur: string | null;
  }>;
  nearestDate: string | null;
  rows: Array<{
    id_jadwal: number;
    date: string;
    equipment: string;
    sub_equipment: string;
    kode_task: string;
    maintenance_task: string;
    frequency: string;
    responsible_party: string;
    status: string;
    nilai_aktual: string | number | null;
    satuan_aktual: string | null;
    hasil_eval: string | null;
  }>;
  pagination: { page: number; pageSize: number; totalRows: number };
}

export function AnalisisPmTab({
  isAdmin,
  teknisiList,
  onOpenTrend,
}: {
  isAdmin: boolean;
  teknisiList: Array<{ nama_panggilan: string }>;
  onOpenTrend: (kodeTask: string) => void;
}) {
  const today = todayWib();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => shiftDate(today, 6));
  const [freq, setFreq] = useState('ALL');
  const [pic, setPic] = useState('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PmReportPayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ type: 'pm', from, to, freq, pic, page: String(page), pageSize: '15' });
    fetch('/api/reports?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat analisis PM.'))))
      .then((d: PmReportPayload) => {
        if (!controller.signal.aborted) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Gagal memuat data.');
      });
    return () => controller.abort();
  }, [from, to, freq, pic, page]);

  const totalPages = data ? Math.max(1, Math.ceil(data.pagination.totalRows / data.pagination.pageSize)) : 1;
  const predTotal = data ? data.predictiveStats.normal + data.predictiveStats.warning + data.predictiveStats.ng : 0;

  return (
    <div className="space-y-4">
      <div className={cardCls}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Dari Tanggal
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Sampai Tanggal
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Frekuensi
            <select value={freq} onChange={(e) => { setFreq(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
              <option value="ALL">Semua Frekuensi</option>
              <option value="NON_HARIAN">Non-Harian</option>
              <option value="HARIAN">Harian</option>
            </select>
          </label>
          {isAdmin && (
            <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
              PIC Teknisi
              <select value={pic} onChange={(e) => { setPic(e.target.value); setPage(1); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
                <option value="ALL">Semua PIC</option>
                {teknisiList.map((t) => (
                  <option key={t.nama_panggilan} value={t.nama_panggilan}>{t.nama_panggilan}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {!data && !error && <div className={cardCls}><p className="text-sm text-slate-500">Memuat analisis PM…</p></div>}

      {data && (
        <>
          {data.summary.total === 0 ? (
            <div className={cardCls}>
              <p className="text-sm font-semibold text-slate-800">Belum ada jadwal pada periode ini</p>
              {data.nearestDate && (
                <button
                  type="button"
                  onClick={() => {
                    setFrom(data.nearestDate!);
                    setTo(shiftDate(data.nearestDate!, 6));
                    setPage(1);
                  }}
                  className="mt-3 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700"
                >
                  Menuju Periode Terdekat ({data.nearestDate})
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className={`${cardCls} border-l-4 border-l-teal-600`}>
                  <p className="text-xs font-semibold text-slate-500">Realisasi PM</p>
                  <p className="mt-1 text-2xl font-bold text-teal-700">
                    {data.summary.compliancePct === null ? '—' : `${data.summary.compliancePct}%`}
                  </p>
                  <p className="text-[11px] text-slate-500">{data.summary.completed} / {data.summary.total} tugas</p>
                </div>
                <div className={`${cardCls} border-l-4 border-l-amber-500`}>
                  <p className="text-xs font-semibold text-slate-500">Belum Dikerjakan</p>
                  <p className="mt-1 text-2xl font-bold text-amber-700">{data.summary.open}</p>
                </div>
                <div className={`${cardCls} border-l-4 border-l-rose-600`}>
                  <p className="text-xs font-semibold text-slate-500">Temuan NG</p>
                  <p className="mt-1 text-2xl font-bold text-rose-700">{data.summary.ngCount}</p>
                </div>
                <div className={`${cardCls} border-l-4 border-l-sky-600`}>
                  <p className="text-xs font-semibold text-slate-500">Pengukuran Prediktif</p>
                  <p className="mt-1 text-2xl font-bold text-sky-700">{data.summary.predictiveFilled}</p>
                </div>
              </div>

              <div className={cardCls}>
                <h2 className="text-base font-bold text-slate-900">Ringkasan Pengukuran Prediktif Aktual</h2>
                {predTotal === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">Belum ada angka pengukuran prediktif yang diisi pada periode ini.</p>
                ) : (
                  <>
                    <div className="mt-3 space-y-2">
                      {[
                        ['NORMAL', data.predictiveStats.normal, 'bg-emerald-500'],
                        ['WARNING', data.predictiveStats.warning, 'bg-amber-500'],
                        ['NG', data.predictiveStats.ng, 'bg-rose-600'],
                      ].map(([label, count, color]) => (
                        <div key={String(label)}>
                          <div className="flex justify-between text-xs font-semibold text-slate-700">
                            <span>{label}</span>
                            <span>{count} pengukuran</span>
                          </div>
                          <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(4, (100 * Number(count)) / predTotal)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 divide-y divide-slate-100">
                      {data.predictiveSeries.slice(0, 10).map((p, idx) => (
                        <div key={`${p.kode_task}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800">{p.equipment} · {p.kode_task}</p>
                            <p className="text-slate-500">{String(p.date).slice(0, 10)} · {p.parameter_ukur || 'Parameter'}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{p.nilai_aktual} {p.satuan}</span>
                            <button type="button" onClick={() => onOpenTrend(p.kode_task)} className="rounded border border-sky-200 bg-sky-50 px-2 py-1 font-semibold text-sky-800">
                              Tren
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className={cardCls}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">Jadwal &amp; Realisasi ({data.pagination.totalRows})</h2>
                  <div className="flex items-center gap-2 text-xs">
                    <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Prev</button>
                    <span>Hal {page}/{totalPages}</span>
                    <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Next</button>
                  </div>
                </div>
                <div className="mt-3 divide-y divide-slate-100">
                  {data.rows.map((r) => (
                    <div key={r.id_jadwal} className="flex flex-col justify-between gap-1.5 py-2.5 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 sm:text-sm">{r.equipment} · {r.kode_task}</p>
                        <p className="truncate text-xs text-slate-600">{r.maintenance_task}</p>
                        <p className="text-[11px] text-slate-500">{String(r.date).slice(0, 10)} · {r.frequency} · PIC: {r.responsible_party}</p>
                      </div>
                      <span className="w-fit shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700">
                        {r.status}{r.nilai_aktual !== null ? ` (${r.nilai_aktual} ${r.satuan_aktual || ''})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
