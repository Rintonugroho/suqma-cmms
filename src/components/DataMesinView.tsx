'use client';

import { useEffect, useState } from 'react';

interface MachineItem {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  plant: string;
  kategori_aset: 'PRODUCTION' | 'UTILITY';
  sub_count: number;
  is_stopped: boolean;
  stop_since: string | null;
  stop_tickets: number[];
  open_spk_count: number;
  next_pm_date: string | null;
}

interface MachinesPayload {
  summary: {
    totalMachines: number;
    productionMachines: number;
    utilityMachines: number;
    stoppedNow: number;
  };
  data: MachineItem[];
}

interface MachineProfilePayload {
  machine: {
    kode_equipment: string;
    equipment: string;
    grup_equipment: string;
    plant: string;
    sub_count: number;
    is_stopped: boolean;
    active_stops: Array<{ id_spk: number; no_spk: number; stop_at: string; masalah: string; teknisi: string | null }>;
  };
  subEquipments: Array<{ kode_sub_equipment: string; sub_equipment: string }>;
  spkHistory: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    sub_equipment: string;
    masalah: string;
    teknisi: string | null;
    status: string;
    total_downtime_menit: number | null;
  }>;
  pmHistory: Array<{
    id_jadwal: number;
    date: string;
    kode_task: string;
    maintenance_task: string;
    frequency: string;
    status: string;
    executed_by: string | null;
    nilai_aktual: string | number | null;
    satuan_aktual: string | null;
  }>;
  nextPm: Array<{
    id_jadwal: number;
    date: string;
    kode_task: string;
    sub_equipment: string;
    maintenance_task: string;
    frequency: string;
    responsible_party: string;
  }>;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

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

export default function DataMesinView({
  onOpenSpk,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
}) {
  const [mode, setMode] = useState<'ALL' | 'STOP'>('ALL');
  const [scope, setScope] = useState('ALL');
  const [search, setSearch] = useState('');
  const [payload, setPayload] = useState<MachinesPayload | null>(null);
  const [error, setError] = useState('');

  const [selectedKode, setSelectedKode] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<'RINGKASAN' | 'SUB' | 'SPK' | 'PM'>('RINGKASAN');
  const [profile, setProfile] = useState<MachineProfilePayload | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ filter: mode, scope, q: search });
    fetch('/api/machines?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat data mesin.'))))
      .then((d: MachinesPayload) => {
        if (!controller.signal.aborted) {
          setPayload(d);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Gagal memuat.');
      });
    return () => controller.abort();
  }, [mode, scope, search]);

  useEffect(() => {
    if (!selectedKode) {
      setProfile(null);
      return;
    }
    const controller = new AbortController();
    setProfileLoading(true);
    fetch(`/api/machines/${encodeURIComponent(selectedKode)}`, { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat profil mesin.'))))
      .then((d: MachineProfilePayload) => {
        if (!controller.signal.aborted) {
          setProfile(d);
          setProfileLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [selectedKode]);

  if (selectedKode) {
    return (
      <section className="space-y-4 overflow-x-clip">
        <div className={cardCls}>
          <button
            type="button"
            onClick={() => setSelectedKode(null)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            ← Kembali ke Daftar Mesin
          </button>

          {profileLoading && <p className="mt-3 text-sm text-slate-500">Memuat profil mesin…</p>}

          {profile && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">{profile.machine.equipment}</h1>
                  <p className="text-xs text-slate-500">
                    {profile.machine.kode_equipment} · {profile.machine.grup_equipment} · {profile.machine.plant}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    profile.machine.is_stopped ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {profile.machine.is_stopped ? 'Sedang Stop (Saat ini)' : 'Siap / Operasi'}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                {(
                  [
                    ['RINGKASAN', 'Ringkasan'],
                    ['SUB', `Sub-equipment (${profile.subEquipments.length})`],
                    ['SPK', `Riwayat SPK (${profile.spkHistory.length})`],
                    ['PM', `Riwayat PM (${profile.pmHistory.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setProfileTab(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      profileTab === key ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {profile && profileTab === 'RINGKASAN' && (
          <div className="space-y-4">
            <div className={cardCls}>
              <h2 className="text-sm font-bold text-slate-900">Status Stop Aktif</h2>
              {!profile.machine.active_stops.length ? (
                <p className="mt-2 text-sm text-slate-500">Mesin tidak sedang stop saat ini.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {profile.machine.active_stops.map((s) => (
                    <div key={s.id_spk} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 p-3 text-xs">
                      <div>
                        <p className="font-bold text-rose-800">SPK #{s.no_spk} · Mulai {fmtWib(s.stop_at)} WIB</p>
                        <p className="text-rose-900">{s.masalah}</p>
                      </div>
                      <button type="button" onClick={() => onOpenSpk(String(s.no_spk), profile.machine.equipment)} className="rounded bg-rose-600 px-2.5 py-1 font-bold text-white">
                        Detail SPK
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={cardCls}>
              <h2 className="text-sm font-bold text-slate-900">Jadwal PM Berikutnya</h2>
              {!profile.nextPm.length ? (
                <p className="mt-2 text-sm text-slate-500">Belum ada jadwal PM mendatang untuk mesin ini.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {profile.nextPm.slice(0, 6).map((p) => (
                    <div key={p.id_jadwal} className="py-2 text-xs">
                      <p className="font-semibold text-slate-900">{String(p.date).slice(0, 10)} · {p.kode_task} ({p.frequency})</p>
                      <p className="text-slate-600">{p.sub_equipment} — {p.maintenance_task}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {profile && profileTab === 'SUB' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Daftar Sub-Equipment ({profile.subEquipments.length})</h2>
            <div className="mt-2 divide-y divide-slate-100">
              {profile.subEquipments.map((s) => (
                <div key={s.kode_sub_equipment} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs sm:text-sm">
                  <span className="font-semibold text-slate-800">{s.sub_equipment}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">{s.kode_sub_equipment}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {profile && profileTab === 'SPK' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Riwayat SPK Corrective</h2>
            {!profile.spkHistory.length ? (
              <p className="mt-2 text-sm text-slate-500">Belum ada riwayat SPK yang dapat diakses untuk mesin ini.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {profile.spkHistory.map((s) => (
                  <div key={s.id_spk} className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">SPK #{s.no_spk} · {String(s.tanggal).slice(0, 10)} · {s.status}</p>
                      <p className="truncate text-xs text-slate-600">{s.sub_equipment} — {s.masalah}</p>
                      <p className="text-[11px] text-slate-500">PIC: {s.teknisi || 'Belum ada PIC'} · Downtime: {s.total_downtime_menit ?? '—'} mnt</p>
                    </div>
                    <button type="button" onClick={() => onOpenSpk(String(s.no_spk), profile.machine.equipment)} className="w-fit rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                      Buka SPK
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {profile && profileTab === 'PM' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Riwayat Realisasi PM</h2>
            {!profile.pmHistory.length ? (
              <p className="mt-2 text-sm text-slate-500">Belum ada realisasi PM tercatat untuk mesin ini.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {profile.pmHistory.map((p) => (
                  <div key={p.id_jadwal} className="py-2 text-xs">
                    <p className="font-bold text-slate-900">{String(p.date).slice(0, 10)} · {p.kode_task} ({p.frequency}) — {p.status}</p>
                    <p className="text-slate-600">{p.maintenance_task}</p>
                    <p className="text-[11px] text-slate-500">
                      Pelaksana: {p.executed_by || '—'}{p.nilai_aktual !== null ? ` · Nilai: ${p.nilai_aktual} ${p.satuan_aktual || ''}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Data Mesin</h1>
          <p className="text-xs text-slate-500">
            Satu mesin dihitung satu kali per kode_equipment (tidak berlipat karena sub-equipment)
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setMode('ALL')} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === 'ALL' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            Daftar Mesin ({payload?.summary.totalMachines ?? '…'})
          </button>
          <button type="button" onClick={() => setMode('STOP')} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === 'STOP' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            Mesin Sedang Stop ({payload?.summary.stoppedNow ?? '…'})
          </button>
        </div>
      </div>

      <div className={cardCls}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Cakupan Aset
            <select value={scope} onChange={(e) => setScope(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
              <option value="ALL">Semua Aset</option>
              <option value="PRODUCTION">Produksi</option>
              <option value="UTILITY">Utility &amp; Kelistrikan</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-700">
            Cari Mesin / Kode / Grup
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Contoh: RBD 1, SMP-EXA, EXTRUDER..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {!payload && !error && <div className={cardCls}><p className="text-sm text-slate-500">Memuat daftar mesin…</p></div>}

      {payload && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {!payload.data.length && (
            <div className={`${cardCls} md:col-span-2`}>
              <p className="text-sm text-slate-500">Tidak ada mesin yang cocok dengan filter ini.</p>
            </div>
          )}
          {payload.data.map((m) => (
            <button
              key={m.kode_equipment}
              type="button"
              onClick={() => { setSelectedKode(m.kode_equipment); setProfileTab('RINGKASAN'); }}
              className={`${cardCls} text-left transition hover:border-sky-400`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{m.equipment}</p>
                  <p className="text-xs text-slate-500">{m.kode_equipment} · {m.grup_equipment}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${m.is_stopped ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {m.is_stopped ? 'STOP' : 'OPERASI'}
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-600">
                <span className="rounded bg-slate-100 px-2 py-0.5">{m.sub_count} sub-equipment</span>
                <span className="rounded bg-slate-100 px-2 py-0.5">SPK Aktif: {m.open_spk_count}</span>
                {m.next_pm_date && <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-800">PM Berikutnya: {m.next_pm_date}</span>}
              </div>
              {m.is_stopped && m.stop_since && (
                <p className="mt-2 text-[11px] font-semibold text-rose-700">
                  Stop sejak {fmtWib(m.stop_since)} WIB · SPK #{m.stop_tickets.join(', #')}
                </p>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
