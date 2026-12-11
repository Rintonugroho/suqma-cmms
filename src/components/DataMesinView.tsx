'use client';

import { useEffect, useState } from 'react';
import {
  ASSET_LIFECYCLE_STATUSES,
  ASSET_STATUS_META,
  getAssetStatusMeta,
  normalizeAssetStatus,
  type AssetLifecycleStatus,
} from '@/lib/assetLifecycle';

interface MachineItem {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  plant: string;
  kategori_aset: 'PRODUCTION' | 'UTILITY';
  status_aset: AssetLifecycleStatus;
  active_since: string | null;
  lifecycle_note: string | null;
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
    activeMachines?: number;
    commissioningMachines?: number;
    onOrderMachines?: number;
    inactiveMachines?: number;
  };
  data: MachineItem[];
}

interface MachineProfilePayload {
  machine: {
    kode_equipment: string;
    equipment: string;
    grup_equipment: string;
    plant: string;
    status_aset: AssetLifecycleStatus;
    active_since: string | null;
    lifecycle_note: string | null;
    lifecycle_updated_at?: string | null;
    lifecycle_updated_by?: string | null;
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

function fmtWib(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DataMesinView({
  onOpenSpk,
  canEditLifecycle = false,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
  canEditLifecycle?: boolean;
}) {
  const [mode, setMode] = useState<'ALL' | 'STOP'>('ALL');
  const [scope, setScope] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AssetLifecycleStatus>('ALL');
  const [search, setSearch] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [payload, setPayload] = useState<MachinesPayload | null>(null);
  const [error, setError] = useState('');

  const [selectedKode, setSelectedKode] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<'RINGKASAN' | 'SUB' | 'SPK' | 'PM'>('RINGKASAN');
  const [profile, setProfile] = useState<MachineProfilePayload | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Form ubah status lifecycle mesin
  const [editStatus, setEditStatus] = useState<AssetLifecycleStatus>('ACTIVE');
  const [editActiveSince, setEditActiveSince] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingLifecycle, setSavingLifecycle] = useState(false);
  const [lifecycleMsg, setLifecycleMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ filter: mode, scope, status: statusFilter, q: search });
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
  }, [mode, scope, statusFilter, search, reloadKey]);

  useEffect(() => {
    if (!selectedKode) {
      setProfile(null);
      setLifecycleMsg(null);
      return;
    }
    const controller = new AbortController();
    setProfileLoading(true);
    setLifecycleMsg(null);
    fetch(`/api/machines/${encodeURIComponent(selectedKode)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat profil mesin.'))))
      .then((d: MachineProfilePayload) => {
        if (!controller.signal.aborted) {
          setProfile(d);
          setEditStatus(normalizeAssetStatus(d.machine.status_aset));
          setEditActiveSince(d.machine.active_since || '');
          setEditNote(d.machine.lifecycle_note || '');
          setProfileLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [selectedKode, reloadKey]);

  async function handleSaveLifecycle(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSavingLifecycle(true);
    setLifecycleMsg(null);
    try {
      const res = await fetch(
        `/api/machines/${encodeURIComponent(profile.machine.kode_equipment)}/lifecycle`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status_aset: editStatus,
            active_since: editActiveSince || null,
            lifecycle_note: editNote,
          }),
        }
      );
      const d = await res.json();
      if (!res.ok) {
        setLifecycleMsg({ type: 'err', text: d.error || 'Gagal menyimpan status aset.' });
        return;
      }
      setLifecycleMsg({ type: 'ok', text: d.message || 'Status aset berhasil diperbarui.' });
      setReloadKey((k) => k + 1);
    } catch {
      setLifecycleMsg({ type: 'err', text: 'Gagal menghubungi server saat menyimpan status aset.' });
    } finally {
      setSavingLifecycle(false);
    }
  }

  if (selectedKode) {
    const statusMeta = profile ? getAssetStatusMeta(profile.machine.status_aset) : null;
    const selectedEditMeta = ASSET_STATUS_META[editStatus];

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

          {profile && statusMeta && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-slate-900">{profile.machine.equipment}</h1>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusMeta.badgeClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {profile.machine.kode_equipment} · {profile.machine.grup_equipment} · {profile.machine.plant}
                    {profile.machine.active_since ? ` · Aktif sejak ${profile.machine.active_since}` : ''}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    profile.machine.is_stopped
                      ? 'bg-rose-100 text-rose-700'
                      : profile.machine.status_aset === 'ACTIVE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {profile.machine.is_stopped
                    ? 'Sedang Stop (Saat ini)'
                    : profile.machine.status_aset === 'ACTIVE'
                      ? 'Siap / Operasi'
                      : statusMeta.shortLabel}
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
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      profileTab === key
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {profile && statusMeta && profileTab === 'RINGKASAN' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className={cardCls}>
                <p className="text-xs text-slate-500">Status Siklus Hidup</p>
                <p className="mt-1 text-sm font-bold text-slate-900">{statusMeta.label}</p>
                <p className="mt-1 text-[11px] text-slate-500">{statusMeta.description}</p>
              </div>
              <div className={cardCls}>
                <p className="text-xs text-slate-500">Mulai Aktif / Komisioning</p>
                <p className="mt-1 text-sm font-bold text-slate-900">
                  {profile.machine.active_since || 'Sejak awal pelacakan'}
                </p>
                {profile.machine.lifecycle_updated_by && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Diperbarui: {profile.machine.lifecycle_updated_by} ({fmtWib(profile.machine.lifecycle_updated_at)})
                  </p>
                )}
              </div>
              <div className={cardCls}>
                <p className="text-xs text-slate-500">Komponen &amp; Catatan Aset</p>
                <p className="mt-1 text-sm font-bold text-slate-900">
                  {profile.machine.sub_count} Sub-equipment
                </p>
                <p className="mt-1 text-[11px] text-slate-600">
                  {profile.machine.lifecycle_note || 'Belum ada catatan status aset.'}
                </p>
              </div>
            </div>

            {canEditLifecycle && (
              <form onSubmit={handleSaveLifecycle} className={`${cardCls} border-sky-200 bg-sky-50/30 space-y-3`}>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Pengaturan Status Siklus Hidup Aset</h2>
                  <p className="text-xs text-slate-600">
                    Ubah status mesin agar perhitungan Availability (%), jadwal PM otomatis, dan Form SPK Operator tetap akurat.
                  </p>
                </div>

                {lifecycleMsg && (
                  <div
                    className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                      lifecycleMsg.type === 'ok'
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {lifecycleMsg.text}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    Status Aset
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as AssetLifecycleStatus)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                    >
                      {ASSET_LIFECYCLE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {ASSET_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    Tanggal Mulai Aktif (Opsional)
                    <input
                      type="date"
                      value={editActiveSince}
                      onChange={(e) => setEditActiveSince(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    Catatan (No. PO / Jadwal Trial / Alasan)
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Contoh: PO mesin baru ETA Mar 2027"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-600">
                    <strong>Dampak {selectedEditMeta.shortLabel}:</strong> {selectedEditMeta.description}
                  </p>
                  <button
                    type="submit"
                    disabled={savingLifecycle}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    {savingLifecycle ? 'Menyimpan...' : 'Simpan Status Aset'}
                  </button>
                </div>
              </form>
            )}

            {profile.machine.active_stops.length > 0 && (
              <div className={`${cardCls} border-rose-200 bg-rose-50/40`}>
                <h2 className="text-sm font-bold text-rose-800">Stop Breakdown Berjalan</h2>
                <div className="mt-2 divide-y divide-rose-100">
                  {profile.machine.active_stops.map((st) => (
                    <div key={st.id_spk} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          SPK #{st.no_spk} · Stop sejak {fmtWib(st.stop_at)}
                        </p>
                        <p className="text-xs text-slate-700">{st.masalah}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSpk(String(st.no_spk), profile.machine.equipment)}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                      >
                        Buka SPK
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className={cardCls}>
              <h2 className="text-sm font-bold text-slate-900">Jadwal PM Berikutnya</h2>
              {profile.machine.status_aset === 'ON_ORDER' || profile.machine.status_aset === 'INACTIVE' ? (
                <p className="mt-2 text-xs text-slate-500">
                  Jadwal PM ditangguhkan karena mesin berstatus <strong>{statusMeta.label}</strong>.
                </p>
              ) : profile.nextPm.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">Belum ada jadwal PM terbuka berikutnya.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {profile.nextPm.map((pm) => (
                    <div key={pm.id_jadwal} className="py-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {String(pm.date).slice(0, 10)} · {pm.kode_task} ({pm.frequency})
                        </span>
                        <span className="text-slate-500">PIC: {pm.responsible_party}</span>
                      </div>
                      <p className="mt-0.5 text-slate-700">
                        {pm.sub_equipment} — {pm.maintenance_task}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {profile && profileTab === 'SUB' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Daftar Sub-equipment</h2>
            <div className="mt-2 divide-y divide-slate-100">
              {profile.subEquipments.map((s) => (
                <div key={s.kode_sub_equipment} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <span className="font-semibold text-slate-900">{s.sub_equipment}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                    {s.kode_sub_equipment}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {profile && profileTab === 'SPK' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Riwayat SPK Corrective (50 Terbaru)</h2>
            {profile.spkHistory.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Belum ada riwayat SPK untuk mesin ini.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {profile.spkHistory.map((sp) => (
                  <div key={sp.id_spk} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900">
                        SPK #{sp.no_spk} · {String(sp.tanggal).slice(0, 10)} · {sp.status}
                      </p>
                      <p className="text-slate-600">{sp.sub_equipment} — {sp.masalah}</p>
                      <p className="text-[11px] text-slate-500">
                        Teknisi: {sp.teknisi || '—'} · Downtime: {sp.total_downtime_menit ?? 0} mnt
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenSpk(String(sp.no_spk), profile.machine.equipment)}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      Detail
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {profile && profileTab === 'PM' && (
          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Riwayat Realisasi PM (50 Terbaru)</h2>
            {profile.pmHistory.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Belum ada realisasi PM tercatat.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {profile.pmHistory.map((pm) => (
                  <div key={pm.id_jadwal} className="py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {String(pm.date).slice(0, 10)} · {pm.kode_task} ({pm.frequency})
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {pm.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-700">{pm.maintenance_task}</p>
                    <p className="text-[11px] text-slate-500">
                      Pelaksana: {pm.executed_by || '—'}
                      {pm.nilai_aktual !== null && pm.nilai_aktual !== undefined
                        ? ` · Ukur: ${pm.nilai_aktual} ${pm.satuan_aktual || ''}`
                        : ''}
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
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Data Mesin &amp; Siklus Hidup Aset</h1>
          <p className="text-xs text-slate-500">
            Pantau status operasional, fase aset (Aktif / Commissioning / On Order / Nonaktif), dan profil riwayat per mesin
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setMode('ALL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'ALL' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Daftar Mesin
          </button>
          <button
            type="button"
            onClick={() => setMode('STOP')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'STOP' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Mesin Sedang Stop ({payload?.summary.stoppedNow ?? 0})
          </button>
        </div>
      </div>

      {payload && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className={`${cardCls} border-l-4 border-l-emerald-600`}>
            <p className="text-xs text-slate-500">Aktif Beroperasi</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">
              {payload.summary.activeMachines ?? payload.summary.totalMachines}
            </p>
          </div>
          <div className={`${cardCls} border-l-4 border-l-amber-500`}>
            <p className="text-xs text-slate-500">Commissioning</p>
            <p className="mt-1 text-2xl font-bold text-amber-700">
              {payload.summary.commissioningMachines ?? 0}
            </p>
          </div>
          <div className={`${cardCls} border-l-4 border-l-slate-500`}>
            <p className="text-xs text-slate-500">Dalam Pembelian</p>
            <p className="mt-1 text-2xl font-bold text-slate-700">
              {payload.summary.onOrderMachines ?? 0}
            </p>
          </div>
          <div className={`${cardCls} border-l-4 border-l-rose-400`}>
            <p className="text-xs text-slate-500">Nonaktif</p>
            <p className="mt-1 text-2xl font-bold text-rose-600">
              {payload.summary.inactiveMachines ?? 0}
            </p>
          </div>
          <div className={`${cardCls} col-span-2 border-l-4 border-l-rose-600 lg:col-span-1`}>
            <p className="text-xs text-slate-500">Stop Breakdown Saat Ini</p>
            <p className="mt-1 text-2xl font-bold text-rose-700">{payload.summary.stoppedNow}</p>
          </div>
        </div>
      )}

      <div className={cardCls}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Cakupan Aset
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
            >
              <option value="ALL">Semua Aset</option>
              <option value="PRODUCTION">Produksi</option>
              <option value="UTILITY">Utility &amp; Kelistrikan</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Status Siklus Hidup
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AssetLifecycleStatus)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
            >
              <option value="ALL">Semua Status Aset</option>
              {ASSET_LIFECYCLE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {ASSET_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Cari Kode / Nama Mesin
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Contoh: EXTRUDER, RBD, SMP-EXA..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {!payload && !error && (
        <div className={cardCls}>
          <p className="text-sm text-slate-500">Memuat daftar mesin…</p>
        </div>
      )}

      {payload && payload.data.length === 0 && (
        <div className={cardCls}>
          <p className="text-sm text-slate-500">Tidak ada mesin yang cocok dengan filter ini.</p>
        </div>
      )}

      {payload && payload.data.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {payload.data.map((m) => {
            const meta = getAssetStatusMeta(m.status_aset);
            return (
              <div
                key={m.kode_equipment}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                      {m.kode_equipment}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}>
                        {meta.shortLabel}
                      </span>
                      {m.is_stopped && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          STOP
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-slate-900">{m.equipment}</h3>
                  <p className="text-xs text-slate-500">
                    {m.grup_equipment} · {m.sub_count} sub-unit
                  </p>
                  <div className="mt-2 space-y-0.5 text-[11px] text-slate-600">
                    <p>SPK Aktif: <strong>{m.open_spk_count}</strong></p>
                    <p>
                      PM Berikutnya:{' '}
                      <strong>
                        {m.status_aset === 'ON_ORDER' || m.status_aset === 'INACTIVE'
                          ? 'Ditangguhkan'
                          : m.next_pm_date || '—'}
                      </strong>
                    </p>
                    {m.active_since && (
                      <p>Mulai Aktif: <strong>{m.active_since}</strong></p>
                    )}
                    {m.lifecycle_note && (
                      <p className="truncate text-slate-500" title={m.lifecycle_note}>
                        Catatan: {m.lifecycle_note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileTab('RINGKASAN');
                      setSelectedKode(m.kode_equipment);
                    }}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                  >
                    {canEditLifecycle ? 'Profil & Atur Status' : 'Buka Profil'}
                  </button>
                  {m.is_stopped && m.stop_tickets[0] && (
                    <button
                      type="button"
                      onClick={() => onOpenSpk(String(m.stop_tickets[0]), m.equipment)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      SPK #{m.stop_tickets[0]}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
