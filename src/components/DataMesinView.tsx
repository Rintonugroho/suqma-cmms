'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';

import { useEffect, useMemo, useState } from 'react';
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
  sub_names?: string[];
  is_stopped: boolean;
  stop_since: string | null;
  stop_tickets: number[];
  open_spk_count: number;
  downtime_30d_min?: number;
  op_status?: 'RUNNING' | 'ABNORMAL' | 'STOP' | 'COMMISSIONING' | 'ON_ORDER' | 'INACTIVE';
  health_pct?: number | null;
  next_pm_date: string | null;
}

interface MachinesPayload {
  summary: {
    totalMachines: number;
    productionMachines: number;
    utilityMachines: number;
    stoppedNow: number;
    abnormalNow?: number;
    runningNow?: number;
    activeMachines?: number;
    commissioningMachines?: number;
    onOrderMachines?: number;
    inactiveMachines?: number;
  };
  groups?: string[];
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

function getOpVisual(m: MachineItem): {
  label: string;
  dotCls: string;
  textCls: string;
  barCls: string;
} {
  if (m.status_aset === 'ON_ORDER') {
    return { label: 'ON ORDER', dotCls: 'bg-slate-400', textCls: 'text-slate-600', barCls: 'bg-slate-300' };
  }
  if (m.status_aset === 'INACTIVE') {
    return { label: 'NONAKTIF', dotCls: 'bg-slate-400', textCls: 'text-slate-500', barCls: 'bg-slate-300' };
  }
  if (m.is_stopped || m.op_status === 'STOP') {
    return { label: 'STOP', dotCls: 'bg-rose-500', textCls: 'text-rose-600', barCls: 'bg-rose-500' };
  }
  if (m.op_status === 'COMMISSIONING' || m.status_aset === 'COMMISSIONING') {
    return { label: 'COMMISSIONING', dotCls: 'bg-amber-500', textCls: 'text-amber-700', barCls: 'bg-amber-400' };
  }
  if (m.open_spk_count > 0 || m.op_status === 'ABNORMAL') {
    return { label: 'ABNORMAL', dotCls: 'bg-amber-500', textCls: 'text-amber-600', barCls: 'bg-amber-500' };
  }
  return { label: 'RUNNING', dotCls: 'bg-emerald-500', textCls: 'text-emerald-600', barCls: 'bg-emerald-500' };
}

function healthBarColor(pct: number | null | undefined, opLabel: string): string {
  if (pct == null) return 'bg-slate-300';
  if (opLabel === 'STOP' || pct < 60) return 'bg-rose-500';
  if (opLabel === 'ABNORMAL' || pct < 85) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export default function DataMesinView({
  onOpenSpk,
  canEditLifecycle = false,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
  canEditLifecycle?: boolean;
}) {
  const [mode, setMode] = useState<'ALL' | 'STOP'>('ALL');
  const { tr } = useAppPreferences();
  const [scope, setScope] = useState<'ALL' | 'PRODUCTION' | 'UTILITY'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AssetLifecycleStatus>('ALL');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [payload, setPayload] = useState<MachinesPayload | null>(null);
  const [error, setError] = useState('');

  // Tree-View expanded states
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedMachines, setExpandedMachines] = useState<Record<string, boolean>>({});

  // Profile Modal state
  const [selectedKode, setSelectedKode] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<'RINGKASAN' | 'SUB' | 'SPK' | 'PM'>('RINGKASAN');
  const [profileState, setProfileState] = useState<{
    key: string;
    data: MachineProfilePayload | null;
  }>({ key: '', data: null });

  // Lifecycle Editor state
  const [editStatus, setEditStatus] = useState<AssetLifecycleStatus>('ACTIVE');
  const [editActiveSince, setEditActiveSince] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingLifecycle, setSavingLifecycle] = useState(false);
  const [lifecycleMsg, setLifecycleMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const profileRequestKey = selectedKode ? `${selectedKode}:${reloadKey}` : '';
  const profileLoading = Boolean(selectedKode) && profileState.key !== profileRequestKey;
  const profile =
    selectedKode && profileState.data?.machine.kode_equipment === selectedKode
      ? profileState.data
      : null;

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
    if (!selectedKode) return;
    const reqKey = `${selectedKode}:${reloadKey}`;
    const controller = new AbortController();
    fetch(`/api/machines/${encodeURIComponent(selectedKode)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat profil mesin.'))))
      .then((d: MachineProfilePayload) => {
        if (!controller.signal.aborted) {
          setProfileState({ key: reqKey, data: d });
          setEditStatus(normalizeAssetStatus(d.machine.status_aset));
          setEditActiveSince(d.machine.active_since ? String(d.machine.active_since).slice(0, 10) : '');
          setEditNote(d.machine.lifecycle_note || '');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileState({ key: reqKey, data: null });
      });
    return () => controller.abort();
  }, [selectedKode, reloadKey]);

  async function handleSaveLifecycle(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKode || !canEditLifecycle) return;
    setSavingLifecycle(true);
    setLifecycleMsg(null);
    try {
      const trimmedDate = editActiveSince.trim();
      const prevActiveSince = profile?.machine.active_since
        ? String(profile.machine.active_since).slice(0, 10)
        : '';
      const payloadBody: Record<string, unknown> = {
        status_aset: editStatus,
        lifecycle_note: editNote.trim(),
      };
      if (editStatus === 'ON_ORDER') {
        // Biarkan backend mereset active_since ke null secara otomatis
      } else if (trimmedDate) {
        payloadBody.active_since = trimmedDate;
      } else if (prevActiveSince) {
        // Pengguna sengaja menghapus tanggal aktif yang sebelumnya tersimpan
        payloadBody.active_since = null;
      }

      const res = await fetch(`/api/machines/${encodeURIComponent(selectedKode)}/lifecycle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      });
      const d = await res.json();
      if (!res.ok || !d.success) {
        setLifecycleMsg({ type: 'err', text: d.error || 'Gagal menyimpan status aset.' });
      } else {
        setLifecycleMsg({ type: 'ok', text: d.message || 'Status aset berhasil diperbarui.' });
        setReloadKey((k) => k + 1);
      }
    } catch {
      setLifecycleMsg({ type: 'err', text: 'Terjadi gangguan jaringan saat menyimpan.' });
    } finally {
      setSavingLifecycle(false);
    }
  }

  const allRows = useMemo(() => payload?.data ?? [], [payload]);

  // Bangun pohon hierarki: Plant -> Grup Equipment -> Equipment -> Sub-Equipments
  const treeGroups = useMemo(() => {
    const map = new Map<string, MachineItem[]>();
    for (const m of allRows) {
      const g = m.grup_equipment || 'LAINNYA';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(m);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'id'));
  }, [allRows]);

  const firstGroupName = treeGroups[0]?.[0] ?? null;
  const hasExpandedOverride = Object.keys(expandedGroups).length > 0;
  const isGroupExpanded = (groupName: string) =>
    hasExpandedOverride ? Boolean(expandedGroups[groupName]) : groupName === firstGroupName;

  const visibleMachines = useMemo(() => {
    if (selectedGroup === 'ALL') return allRows;
    return allRows.filter((m) => m.grup_equipment === selectedGroup);
  }, [allRows, selectedGroup]);

  const summary = payload?.summary;
  const availableGroups = useMemo(() => {
    const base = payload?.groups ?? treeGroups.map(([g]) => g);
    return base;
  }, [payload?.groups, treeGroups]);

  function openProfile(kode: string, tab: 'RINGKASAN' | 'SUB' | 'SPK' | 'PM' = 'RINGKASAN') {
    setSelectedKode(kode);
    setProfileTab(tab);
    setLifecycleMsg(null);
  }

  function closeProfile() {
    setSelectedKode(null);
    setLifecycleMsg(null);
  }

  function toggleGroupTree(groupName: string) {
    setExpandedGroups((prev) => {
      const base =
        Object.keys(prev).length === 0 && firstGroupName
          ? { [firstGroupName]: true }
          : prev;
      return { ...base, [groupName]: !base[groupName] };
    });
  }

  function toggleMachineTree(kode: string) {
    setExpandedMachines((prev) => ({ ...prev, [kode]: !prev[kode] }));
  }

  return (
    <section className="space-y-3 overflow-x-clip">
      {/* ================================================================= */}
      {/* DESKTOP CONTROL PANEL (PERSIS MOCKUP #5 — BIRU SUQMA)             */}
      {/* ================================================================= */}
      <div className="hidden rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Search Input */}
          <div className="flex min-w-[260px] flex-1 max-w-md items-center gap-2 rounded-lg border border-slate-300 bg-slate-50/70 px-3 py-1.5 focus-within:border-sky-500 focus-within:bg-white">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 text-slate-400" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Cari mesin, kode, grup, atau sub-equipment...', 'Search machine, code, group, or sub-equipment...')}
              className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} className="text-xs font-bold text-slate-400 hover:text-slate-700">
                ×
              </button>
            )}
          </div>

          {/* Kanan: Plant Line / Scope Quick Pills + Lifecycle Select */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500">{tr('Cakupan:', 'Scope:')}</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { key: 'ALL', label: tr('Semua', 'All') },
                  { key: 'PRODUCTION', label: tr('Produksi', 'Production') },
                  { key: 'UTILITY', label: 'Utility' },
                ] as const
              ).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => {
                    setScope(s.key);
                    setSelectedGroup('ALL');
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                    scope === s.key
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setMode((m) => (m === 'STOP' ? 'ALL' : 'STOP'))}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                mode === 'STOP'
                  ? 'border-rose-500 bg-rose-600 text-white'
                  : 'border-slate-200 bg-white text-rose-700 hover:bg-rose-50'
              }`}
            >
              Stop ({summary?.stoppedNow ?? 0})
            </button>

            <select
              aria-label="Filter Status Siklus Hidup"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AssetLifecycleStatus)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Siklus Hidup ({summary?.totalMachines ?? 0})</option>
              <option value="ACTIVE">Aktif ({summary?.activeMachines ?? 0})</option>
              <option value="COMMISSIONING">Commissioning ({summary?.commissioningMachines ?? 0})</option>
              <option value="ON_ORDER">On Order ({summary?.onOrderMachines ?? 0})</option>
              <option value="INACTIVE">Nonaktif ({summary?.inactiveMachines ?? 0})</option>
            </select>
          </div>
        </div>

        {/* Baris 2: Pill Ringkasan Status Real-Time & Grup */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedGroup('ALL')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                selectedGroup === 'ALL'
                  ? 'bg-slate-800 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Semua Grup ({allRows.length})
            </button>
            {availableGroups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setSelectedGroup((prev) => (prev === g ? 'ALL' : g));
                  setExpandedGroups((prev) => ({ ...prev, [g]: true }));
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  selectedGroup === g
                    ? 'bg-sky-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {summary && (
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {summary.runningNow ?? 0} Running
              </span>
              <span className="inline-flex items-center gap-1 text-amber-700">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {summary.abnormalNow ?? 0} Abnormal
              </span>
              <span className="inline-flex items-center gap-1 text-rose-700">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                {summary.stoppedNow} Stop
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* MOBILE HEADER: SEARCH + SCROLLABLE PILLS (PERSIS MOCKUP MOBILE #5)*/}
      {/* ================================================================= */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path strokeLinecap="round" d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('Cari mesin, kode, atau sub-unit...', 'Search machine, code, or sub-unit...')}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="text-xs font-bold text-slate-400">
              ×
            </button>
          )}
        </div>

        {/* Scrollable Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => {
              setMode('ALL');
              setScope('ALL');
              setSelectedGroup('ALL');
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
              mode === 'ALL' && scope === 'ALL' && selectedGroup === 'ALL'
                ? 'bg-sky-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Semua ({summary?.totalMachines ?? allRows.length})
          </button>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'STOP' ? 'ALL' : 'STOP'))}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
              mode === 'STOP'
                ? 'bg-rose-600 text-white'
                : 'border border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            Stop ({summary?.stoppedNow ?? 0})
          </button>
          <button
            type="button"
            onClick={() => {
              setScope(scope === 'UTILITY' ? 'ALL' : 'UTILITY');
              setSelectedGroup('ALL');
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
              scope === 'UTILITY'
                ? 'bg-sky-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Utility
          </button>
          {availableGroups.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                setScope('ALL');
                setSelectedGroup((prev) => (prev === g ? 'ALL' : g));
              }}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                selectedGroup === g
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {!payload && !error && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Memuat hierarki aset &amp; kesehatan mesin…
        </div>
      )}

      {/* ================================================================= */}
      {/* KONTEN UTAMA: TREE-VIEW KIRI (DESKTOP) + GRID KARTU HEALTH BAR    */}
      {/* ================================================================= */}
      {payload && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* PANEL KIRI (DESKTOP): TREE-VIEW HIERARKI ASET */}
          <aside className="hidden rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4 lg:block xl:col-span-3">
            <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className="flex items-center gap-1.5 text-left text-xs font-extrabold text-slate-900 hover:text-sky-700"
              >
                <span className="text-sky-600">▾</span>
                <span>Plant SMP ({allRows.length})</span>
              </button>
              {selectedGroup !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedGroup('ALL')}
                  className="text-[10px] font-bold text-sky-700 hover:underline"
                >
                  Semua
                </button>
              )}
            </div>

            <div className="max-h-[68vh] space-y-1 overflow-y-auto pr-1 text-xs">
              {treeGroups.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-slate-400">Tidak ada aset cocok.</p>
              ) : (
                treeGroups.map(([groupName, groupMachines]) => {
                  const isOpen = isGroupExpanded(groupName);
                  const isGroupSelected = selectedGroup === groupName;
                  const groupStopCount = groupMachines.filter((m) => m.is_stopped).length;

                  return (
                    <div key={groupName} className="select-none">
                      <div
                        className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition ${
                          isGroupSelected
                            ? 'bg-sky-50 font-bold text-sky-800'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroupTree(groupName)}
                          aria-label={`Toggle ${groupName}`}
                          className="flex h-4 w-4 shrink-0 items-center justify-center text-[10px] text-slate-400 hover:text-slate-700"
                        >
                          {isOpen ? '▾' : '▸'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGroup((prev) => (prev === groupName ? 'ALL' : groupName));
                            setExpandedGroups((prev) => ({ ...prev, [groupName]: true }));
                          }}
                          className="min-w-0 flex-1 truncate text-left text-[11px] font-bold"
                        >
                          {groupName}
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {groupStopCount > 0 && (
                            <span className="h-2 w-2 rounded-full bg-rose-500" title={`${groupStopCount} stop`} />
                          )}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                            {groupMachines.length}
                          </span>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-slate-200 pl-2">
                          {groupMachines.map((m) => {
                            const op = getOpVisual(m);
                            const mExpanded = Boolean(expandedMachines[m.kode_equipment]);
                            const isActiveProfile = selectedKode === m.kode_equipment;
                            const subs = m.sub_names ?? [];

                            return (
                              <div key={m.kode_equipment}>
                                <div
                                  className={`flex items-center gap-1 rounded-md px-1.5 py-1 transition ${
                                    isActiveProfile
                                      ? 'bg-sky-100/80 font-bold text-sky-900'
                                      : 'text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleMachineTree(m.kode_equipment)}
                                    className="flex h-4 w-4 shrink-0 items-center justify-center text-[10px] text-slate-400 hover:text-slate-700"
                                    title="Lihat sub-equipment"
                                  >
                                    {subs.length > 0 ? (mExpanded ? '▾' : '▸') : '·'}
                                  </button>
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${op.dotCls}`} />
                                  <button
                                    type="button"
                                    onClick={() => openProfile(m.kode_equipment)}
                                    className="min-w-0 flex-1 truncate text-left text-[11px] font-medium hover:text-sky-700"
                                    title={`${m.equipment} (${m.kode_equipment})`}
                                  >
                                    {m.equipment}
                                  </button>
                                </div>

                                {mExpanded && subs.length > 0 && (
                                  <div className="ml-4 space-y-0.5 border-l border-slate-200/80 pl-2 py-0.5">
                                    {subs.slice(0, 8).map((subName, idx) => (
                                      <button
                                        key={`${m.kode_equipment}-sub-${idx}`}
                                        type="button"
                                        onClick={() => openProfile(m.kode_equipment, 'SUB')}
                                        className="block w-full truncate py-0.5 text-left text-[10px] text-slate-500 hover:text-sky-700"
                                      >
                                        {subName}
                                      </button>
                                    ))}
                                    {subs.length > 8 && (
                                      <button
                                        type="button"
                                        onClick={() => openProfile(m.kode_equipment, 'SUB')}
                                        className="text-[10px] font-semibold text-sky-600 hover:underline"
                                      >
                                        +{subs.length - 8} sub-unit lainnya
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* PANEL KANAN: GRID KARTU MESIN DENGAN HEALTH PROGRESS BAR */}
          <div className="lg:col-span-8 xl:col-span-9">
            {visibleMachines.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500 shadow-xs">
                Tidak ada mesin yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visibleMachines.map((m) => {
                  const op = getOpVisual(m);
                  const lifeMeta = getAssetStatusMeta(m.status_aset);
                  const healthPct = m.health_pct;
                  const barCls = healthBarColor(healthPct, op.label);
                  const subs = m.sub_names ?? [];
                  const subSummary =
                    subs.length > 0
                      ? subs.slice(0, 3).join(', ') + (subs.length > 3 ? ` (+${subs.length - 3})` : '')
                      : `${m.sub_count} sub-equipment`;

                  return (
                    <article
                      key={m.kode_equipment}
                      onClick={() => openProfile(m.kode_equipment)}
                      className="group cursor-pointer rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-sky-400 hover:shadow-md space-y-2.5"
                    >
                      {/* Baris 1: Nama + Kode + Dot Status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-extrabold text-slate-900 group-hover:text-sky-700">
                            {m.equipment}
                          </h3>
                          <p className="text-[11px] font-semibold text-slate-400">
                            <span className="font-mono text-slate-500">{m.kode_equipment}</span> · {m.grup_equipment}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {m.status_aset !== 'ACTIVE' && (
                            <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${lifeMeta.badgeClass}`}>
                              {lifeMeta.shortLabel}
                            </span>
                          )}
                          <span className={`h-2.5 w-2.5 rounded-full ${op.dotCls}`} title={op.label} />
                        </div>
                      </div>

                      {/* Baris 2: Health % + Status Label + Progress Bar (Persis Mockup #5) */}
                      <div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-700">
                            {healthPct != null ? (
                              <>
                                Health: <span className="tabular-nums">{healthPct}%</span>
                              </>
                            ) : (
                              <span className="text-slate-400">Siklus: {lifeMeta.shortLabel}</span>
                            )}
                          </span>
                          <span className={`text-[11px] font-extrabold tracking-wide ${op.textCls}`}>
                            {op.label}
                          </span>
                        </div>

                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${barCls}`}
                            style={{ width: `${healthPct != null ? Math.max(6, healthPct) : 100}%` }}
                          />
                        </div>
                      </div>

                      {/* Baris 3: Sub-equipment summary + info SPK/PM */}
                      <div className="border-t border-slate-100 pt-2 space-y-1.5">
                        <p className="truncate text-[11px] text-slate-500" title={subs.join(', ')}>
                          <strong className="font-semibold text-slate-600">Sub-equip:</strong> {subSummary}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {m.open_spk_count > 0 && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 font-bold text-rose-700">
                                {m.open_spk_count} SPK Aktif
                              </span>
                            )}
                            {m.next_pm_date && (
                              <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">
                                Next PM: {m.next_pm_date}
                              </span>
                            )}
                            {!m.open_spk_count && !m.next_pm_date && (
                              <span className="text-slate-400">{m.sub_count} sub-unit terdaftar</span>
                            )}
                          </div>

                          <span className="font-bold text-sky-700 group-hover:underline">
                            {canEditLifecycle ? 'Profil & Status →' : 'Profil →'}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL PROFIL MESIN 4 TAB + PENGATURAN STATUS SIKLUS HIDUP         */}
      {/* ================================================================= */}
      {selectedKode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            {/* Header Modal */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-sky-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                    {selectedKode}
                  </span>
                  {profile?.machine && (
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                        getAssetStatusMeta(profile.machine.status_aset).badgeClass
                      }`}
                    >
                      {getAssetStatusMeta(profile.machine.status_aset).label}
                    </span>
                  )}
                </div>
                <h2 className="mt-1 truncate text-base font-extrabold text-slate-900">
                  {profile?.machine.equipment || 'Memuat Profil Mesin…'}
                </h2>
                {profile?.machine && (
                  <p className="text-[11px] text-slate-500">
                    {profile.machine.plant} · {profile.machine.grup_equipment} · {profile.machine.sub_count} Sub-Equipment
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeProfile}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Tutup
              </button>
            </div>

            {/* Sub-Tabs Modal */}
            <div className="flex gap-1 border-b border-slate-200 bg-white px-5 pt-2">
              {(
                [
                  ['RINGKASAN', 'Ringkasan & Status'],
                  ['SUB', `Sub-Equipment (${profile?.subEquipments.length ?? 0})`],
                  ['SPK', `Histori SPK (${profile?.spkHistory.length ?? 0})`],
                  ['PM', `PM (${(profile?.nextPm.length ?? 0) + (profile?.pmHistory.length ?? 0)})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProfileTab(key)}
                  className={`relative whitespace-nowrap px-3 py-2 text-xs font-bold transition ${
                    profileTab === key
                      ? 'text-sky-700 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-sky-600'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Body Modal */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {profileLoading ? (
                <p className="py-10 text-center text-xs text-slate-500">Memuat data profil mesin…</p>
              ) : !profile ? (
                <p className="py-10 text-center text-xs text-rose-600">Profil mesin tidak dapat dimuat.</p>
              ) : (
                <>
                  {profileTab === 'RINGKASAN' && (
                    <div className="space-y-4">
                      {/* Stop Aktif jika ada */}
                      {profile.machine.active_stops.length > 0 && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2">
                          <p className="text-xs font-extrabold text-rose-800">
                            Mesin Sedang Stop Breakdown ({profile.machine.active_stops.length} Tiket)
                          </p>
                          {profile.machine.active_stops.map((st) => (
                            <div
                              key={st.id_spk}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900">
                                  SPK #{st.no_spk} · Mulai {fmtWib(st.stop_at)} WIB
                                </p>
                                <p className="text-slate-600">{st.masalah}</p>
                                <p className="text-[11px] text-slate-400">PIC: {st.teknisi || 'Belum ada'}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedKode(null);
                                  onOpenSpk(String(st.no_spk), profile.machine.equipment);
                                }}
                                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                              >
                                Buka SPK
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Info Siklus Hidup Saat Ini */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1">
                          <p className="text-[11px] font-bold uppercase text-slate-400">Status Siklus Hidup</p>
                          <p className="font-extrabold text-slate-900">
                            {getAssetStatusMeta(profile.machine.status_aset).label}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {getAssetStatusMeta(profile.machine.status_aset).description}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1">
                          <p className="text-[11px] font-bold uppercase text-slate-400">Tanggal Efektif &amp; Catatan</p>
                          <p className="font-semibold text-slate-800">
                            Mulai Aktif: <strong>{profile.machine.active_since || 'Sejak awal pelacakan'}</strong>
                          </p>
                          <p className="text-slate-600">Catatan: {profile.machine.lifecycle_note || '—'}</p>
                          {profile.machine.lifecycle_updated_by && (
                            <p className="text-[10px] text-slate-400">
                              Terakhir diubah oleh {profile.machine.lifecycle_updated_by} ({fmtWib(profile.machine.lifecycle_updated_at)})
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Form Edit Lifecycle Khusus Pengelola */}
                      {canEditLifecycle && (
                        <form
                          onSubmit={handleSaveLifecycle}
                          className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3"
                        >
                          <div>
                            <h3 className="text-xs font-extrabold text-sky-950">
                              Atur Status Siklus Hidup Mesin
                            </h3>
                            <p className="text-[11px] text-slate-600">
                              Berlaku otomatis pada perhitungan Availability, antrean PM, dan Form Request SPK Operator.
                            </p>
                          </div>

                          {lifecycleMsg && (
                            <div
                              className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                                lifecycleMsg.type === 'ok'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {lifecycleMsg.text}
                            </div>
                          )}

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="block text-xs font-semibold text-slate-700">
                              Status Aset
                              <select
                                value={editStatus}
                                onChange={(e) => setEditStatus(e.target.value as AssetLifecycleStatus)}
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                              >
                                {ASSET_LIFECYCLE_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {ASSET_STATUS_META[st].label}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="block text-xs font-semibold text-slate-700">
                              Tanggal Mulai Aktif (Opsional)
                              <input
                                type="date"
                                value={editActiveSince}
                                onChange={(e) => setEditActiveSince(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                              />
                            </label>
                          </div>

                          <label className="block text-xs font-semibold text-slate-700">
                            Catatan (No. PO / Jadwal Trial / Alasan Nonaktif)
                            <input
                              type="text"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Contoh: PO #2026-088, estimasi tiba Januari"
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                            />
                          </label>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={savingLifecycle}
                              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-400"
                            >
                              {savingLifecycle ? 'Menyimpan…' : 'Simpan Status Aset'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {profileTab === 'SUB' && (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {profile.subEquipments.length === 0 ? (
                        <p className="p-6 text-center text-xs text-slate-500">Belum ada sub-equipment terdaftar.</p>
                      ) : (
                        profile.subEquipments.map((s) => (
                          <div key={s.kode_sub_equipment} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                            <span className="font-semibold text-slate-900">{s.sub_equipment}</span>
                            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                              {s.kode_sub_equipment}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'SPK' && (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {profile.spkHistory.length === 0 ? (
                        <p className="p-6 text-center text-xs text-slate-500">Belum ada histori SPK pada mesin ini.</p>
                      ) : (
                        profile.spkHistory.map((s) => (
                          <div key={s.id_spk} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs">
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-900">
                                <span className="font-mono text-sky-700">#SPK-{s.no_spk}</span> · {s.sub_equipment}
                              </p>
                              <p className="mt-0.5 text-slate-600">{s.masalah}</p>
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                {String(s.tanggal).slice(0, 10)} · PIC: {s.teknisi || '—'} · DT: {s.total_downtime_menit ?? '—'} mnt
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                {s.status}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedKode(null);
                                  onOpenSpk(String(s.no_spk), profile.machine.equipment);
                                }}
                                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                              >
                                Buka
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'PM' && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="mb-2 text-xs font-extrabold text-slate-800">
                          Jadwal PM Berikutnya ({profile.nextPm.length})
                        </h3>
                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                          {profile.nextPm.length === 0 ? (
                            <p className="p-4 text-center text-xs text-slate-500">Tidak ada jadwal PM terbuka mendatang.</p>
                          ) : (
                            profile.nextPm.map((p) => (
                              <div key={p.id_jadwal} className="px-3.5 py-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-bold text-sky-700">{p.kode_task}</span>
                                  <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                                    {String(p.date).slice(0, 10)} · {p.frequency}
                                  </span>
                                </div>
                                <p className="mt-0.5 font-semibold text-slate-800">{p.sub_equipment}</p>
                                <p className="text-slate-600">{p.maintenance_task}</p>
                                <p className="text-[10px] text-slate-400">PIC: {p.responsible_party}</p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      <div>
                        <h3 className="mb-2 text-xs font-extrabold text-slate-800">
                          Riwayat Realisasi PM ({profile.pmHistory.length})
                        </h3>
                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                          {profile.pmHistory.length === 0 ? (
                            <p className="p-4 text-center text-xs text-slate-500">Belum ada riwayat eksekusi PM.</p>
                          ) : (
                            profile.pmHistory.map((p) => (
                              <div key={p.id_jadwal} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900">
                                    {String(p.date).slice(0, 10)} · {p.kode_task} ({p.frequency})
                                  </p>
                                  <p className="truncate text-slate-600">{p.maintenance_task}</p>
                                  <p className="text-[10px] text-slate-400">
                                    Eksekutor: {p.executed_by || '—'}
                                    {p.nilai_aktual != null ? ` · Aktual: ${p.nilai_aktual} ${p.satuan_aktual || ''}` : ''}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${
                                    String(p.status).startsWith('NG')
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-emerald-100 text-emerald-700'
                                  }`}
                                >
                                  {p.status}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
