'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

export interface SpkWorkspaceItem {
  version: string;
  timestamp_input: string;
  start_perbaikan?: string | null;
  selesai_perbaikan?: string | null;
  stop_at?: string | null;
  ready_at?: string | null;
  id_spk: number;
  no_spk: number;
  departemen: string;
  shift: string;
  tanggal: string;
  jam_kejadian: string;
  requester: string;
  equipment: string;
  sub_equipment: string;
  kondisi_mesin_saat_lapor: string;
  masalah: string;
  teknisi: string | null;
  action: string | null;
  sparepart_dipakai: string | null;
  status: string;
  jenis_spk?: string;
  total_downtime_menit?: number;
}

type SpkScope = 'ALL' | 'MINE' | 'UNASSIGNED';
type ViewMode = 'KANBAN' | 'LIST' | 'CALENDAR';
type StageKey = 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED';

interface SpkWorkspaceViewProps {
  spkList: SpkWorkspaceItem[];
  loading: boolean;
  spkScope: SpkScope;
  onChangeScope: (scope: SpkScope) => void;
  statusFilter: string;
  onChangeStatusFilter: (status: string) => void;
  fromDate: string;
  toDate: string;
  onChangeFromDate: (val: string) => void;
  onChangeToDate: (val: string) => void;
  exporting: boolean;
  onExportExcel: () => void;
  userNickname: string;
  canAssignSpk: boolean;
  canExecSpk: boolean;
  allowDeleteSpk: boolean;
  onAssignSpk: (item: SpkWorkspaceItem) => void;
  onEditSpk: (item: SpkWorkspaceItem) => void;
  onDeleteSpk: (item: SpkWorkspaceItem) => void;
  spkNow: number;
  formatWib: (iso: string | null | undefined) => string;
  getSpanMinutes: (start: string | null | undefined, end: string | null | undefined) => number | null | undefined;
  getTimeWarnings: (item: SpkWorkspaceItem, nowMs: number) => string | null | undefined;
  getDowntimeMinutes: (item: SpkWorkspaceItem, nowMs: number) => number | null | undefined;
  totalCounts: {
    open: number;
    inProgress: number;
    pendingPart: number;
    closed: number;
  };
}

const STAGES: Array<{
  key: StageKey;
  label: string;
  shortLabel: string;
  stripeCls: string;
  dotCls: string;
  headerBg: string;
  pillCls: string;
}> = [
  {
    key: 'OPEN',
    label: 'OPEN',
    shortLabel: 'OPEN',
    stripeCls: 'border-l-rose-500',
    dotCls: 'bg-rose-500',
    headerBg: 'bg-rose-50/70 border-rose-200/80 text-rose-900',
    pillCls: 'bg-rose-100 text-rose-700',
  },
  {
    key: 'IN PROGRESS',
    label: 'IN PROGRESS',
    shortLabel: 'IN PROGRESS',
    stripeCls: 'border-l-amber-500',
    dotCls: 'bg-amber-500',
    headerBg: 'bg-amber-50/70 border-amber-200/80 text-amber-900',
    pillCls: 'bg-amber-100 text-amber-800',
  },
  {
    key: 'PENDING PART',
    label: 'PENDING PART',
    shortLabel: 'PENDING',
    stripeCls: 'border-l-sky-600',
    dotCls: 'bg-sky-600',
    headerBg: 'bg-sky-50/80 border-sky-200/80 text-sky-900',
    pillCls: 'bg-sky-100 text-sky-800',
  },
  {
    key: 'CLOSED',
    label: 'CLOSED',
    shortLabel: 'CLOSED',
    stripeCls: 'border-l-emerald-500',
    dotCls: 'bg-emerald-500',
    headerBg: 'bg-emerald-50/70 border-emerald-200/80 text-emerald-900',
    pillCls: 'bg-emerald-100 text-emerald-800',
  },
];

const AVATAR_TONES = [
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-violet-600 text-white',
];

function normalizeStage(raw: string): StageKey {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'IN PROGRESS') return 'IN PROGRESS';
  if (s === 'PENDING PART') return 'PENDING PART';
  if (s === 'CLOSED') return 'CLOSED';
  return 'OPEN';
}

function formatDurationCompact(mins: number | null | undefined): string {
  if (mins == null || !Number.isFinite(mins) || mins < 0) return '—';
  const rounded = Math.round(mins);
  if (rounded < 60) return `${rounded} mnt`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${String(h).padStart(2, '0')}j ${String(m).padStart(2, '0')}m`;
}

function getConditionBadge(item: SpkWorkspaceItem): { label: string; cls: string } {
  const st = normalizeStage(item.status);
  const kd = String(item.kondisi_mesin_saat_lapor || '').toUpperCase();
  const isStopped = Boolean(item.stop_at && !item.ready_at);

  if (st === 'CLOSED') {
    return { label: 'CLOSED', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  }
  if (st === 'PENDING PART') {
    return { label: 'PENDING SPAREPART', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
  }
  if (isStopped || kd.includes('BREAKDOWN') || kd.includes('STOP')) {
    return { label: 'STOP TOTAL', cls: 'bg-rose-600 text-white border-rose-600' };
  }
  if (kd.includes('ABNORMAL') || kd.includes('JALAN')) {
    return { label: 'ABNORMAL', cls: 'bg-amber-100 text-amber-900 border-amber-300' };
  }
  return {
    label: item.kondisi_mesin_saat_lapor?.trim() || 'NORMAL',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

function parseTechList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function avatarToneFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function getTodayWibYm(): { year: number; month: number; todayIso: string } {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m] = iso.split('-').map(Number);
  return { year: y, month: m, todayIso: iso };
}

function buildMonthGrid(year: number, month1to12: number): Array<{ iso: string; day: number; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, month1to12 - 1, 1));
  const startDow = (first.getUTCDay() + 6) % 7; // Senin = 0 .. Minggu = 6
  const startDate = new Date(Date.UTC(year, month1to12 - 1, 1 - startDow));
  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(startDate.getTime() + i * 86400000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ iso, day: d, inMonth: m === month1to12 });
  }
  return cells;
}

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export default function SpkWorkspaceView({
  spkList,
  loading,
  spkScope,
  onChangeScope,
  statusFilter,
  onChangeStatusFilter,
  fromDate,
  toDate,
  onChangeFromDate,
  onChangeToDate,
  exporting,
  onExportExcel,
  userNickname,
  canAssignSpk,
  canExecSpk,
  allowDeleteSpk,
  onAssignSpk,
  onEditSpk,
  onDeleteSpk,
  spkNow,
  formatWib,
  getSpanMinutes,
  getTimeWarnings,
  getDowntimeMinutes,
  totalCounts,
}: SpkWorkspaceViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('KANBAN');
  const { tr } = useAppPreferences();
  const [searchQuery, setSearchQuery] = useState('');
  const [showDateFilters, setShowDateFilters] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [mobileStage, setMobileStage] = useState<StageKey | 'ALL'>(() =>
    statusFilter !== 'ALL' ? normalizeStage(statusFilter) : 'OPEN'
  );

  const wibToday = useMemo(() => getTodayWibYm(), []);
  const [calYear, setCalYear] = useState(wibToday.year);
  const [calMonth, setCalMonth] = useState(wibToday.month);

  // Sinkronkan tab mobile bila statusFilter diubah dari luar (mis. klik Popover Lonceng)
  useEffect(() => {
    if (statusFilter !== 'ALL') {
      setMobileStage(normalizeStage(statusFilter));
    }
  }, [statusFilter]);

  const searchedList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return spkList;
    return spkList.filter((s) => {
      const hay = [
        `#spk-${s.no_spk}`,
        `spk ${s.no_spk}`,
        String(s.no_spk),
        s.equipment,
        s.sub_equipment,
        s.masalah,
        s.requester,
        s.departemen,
        s.teknisi || '',
        s.action || '',
        s.kondisi_mesin_saat_lapor || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [spkList, searchQuery]);

  const byStage = useMemo(() => {
    const map: Record<StageKey, SpkWorkspaceItem[]> = {
      OPEN: [],
      'IN PROGRESS': [],
      'PENDING PART': [],
      CLOSED: [],
    };
    for (const s of searchedList) {
      map[normalizeStage(s.status)].push(s);
    }
    return map;
  }, [searchedList]);

  const mobileItems = useMemo(() => {
    if (mobileStage === 'ALL') return searchedList;
    return byStage[mobileStage];
  }, [mobileStage, searchedList, byStage]);

  const calendarCells = useMemo(() => buildMonthGrid(calYear, calMonth), [calYear, calMonth]);
  const spkByDate = useMemo(() => {
    const map = new Map<string, SpkWorkspaceItem[]>();
    for (const s of searchedList) {
      const key = String(s.tanggal || '').slice(0, 10);
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    return map;
  }, [searchedList]);

  function handleSelectViewMode(next: ViewMode) {
    setViewMode(next);
    if ((next === 'KANBAN' || next === 'CALENDAR') && statusFilter !== 'ALL') {
      onChangeStatusFilter('ALL');
    }
  }

  function handleSelectMobileTab(tab: StageKey | 'ALL') {
    setMobileStage(tab);
    if (statusFilter !== 'ALL' && statusFilter !== tab) {
      onChangeStatusFilter('ALL');
    }
  }

  function shiftCalendarMonth(delta: number) {
    const dt = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
    setCalYear(dt.getUTCFullYear());
    setCalMonth(dt.getUTCMonth() + 1);
  }

  const scopeLabel =
    spkScope === 'ALL'
      ? 'Semua SPK'
      : spkScope === 'UNASSIGNED'
        ? 'Belum Ada Teknisi'
        : `Tugas Saya (${userNickname})`;

  const totalServerCount =
    totalCounts.open + totalCounts.inProgress + totalCounts.pendingPart + totalCounts.closed;

  return (
    <section className="space-y-3 overflow-x-clip">
      {/* =================================================================== */}
      {/* DESKTOP / TABLET CONTROL PANEL (ODOO STYLE — BIRU SUQMA)            */}
      {/* =================================================================== */}
      <div className="hidden rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block space-y-3">
        {/* Baris 1: + Baru | Judul | Search Bar Facet | View Switcher & Excel */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Link
              href="/spk?from=dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-700"
            >
              <span className="text-sm leading-none">+</span>
              <span>{tr('Baru', 'New')}</span>
            </Link>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                {tr('Manajemen SPK', 'Work Order Management')}
              </h1>
              <p className="text-[11px] text-slate-500">
                {searchedList.length} dari {totalServerCount} tiket · {scopeLabel}
              </p>
            </div>
          </div>

          {/* Search Bar Ala Odoo dengan Facet Chip */}
          <div className="flex min-w-[260px] flex-1 max-w-xl items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50/60 px-2.5 py-1.5 focus-within:border-sky-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-500/15">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="m20 20-3.5-3.5" />
            </svg>

            {statusFilter !== 'ALL' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                {statusFilter}
                <button
                  type="button"
                  onClick={() => onChangeStatusFilter('ALL')}
                  aria-label="Hapus filter status"
                  className="hover:text-sky-950"
                >
                  ×
                </button>
              </span>
            )}

            {(fromDate || toDate) && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                {fromDate || '...'} → {toDate || '...'}
                <button
                  type="button"
                  onClick={() => {
                    onChangeFromDate('');
                    onChangeToDate('');
                  }}
                  aria-label="Reset filter tanggal"
                  className="hover:text-slate-950"
                >
                  ×
                </button>
              </span>
            )}

            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr('Cari #SPK, mesin, sub-mesin, keluhan, teknisi...', 'Search #WO, machine, sub-unit, issue, technician...')}
              className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded px-1 text-xs font-bold text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            )}
          </div>

          {/* Kanan: View Switcher (Kanban / List / Calendar) + Export Excel */}
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { key: 'KANBAN', label: 'Kanban' },
                  { key: 'LIST', label: 'List' },
                  { key: 'CALENDAR', label: 'Calendar' },
                ] as const
              ).map((m) => {
                const active = viewMode === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => handleSelectViewMode(m.key)}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-white text-sky-700 shadow-xs ring-1 ring-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.key === 'KANBAN' && (
                      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                        <rect x="2.5" y="3" width="4" height="14" rx="1" />
                        <rect x="8" y="3" width="4" height="10" rx="1" />
                        <rect x="13.5" y="3" width="4" height="12" rx="1" />
                      </svg>
                    )}
                    {m.key === 'LIST' && (
                      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                        <path strokeLinecap="round" d="M3 5h14M3 10h14M3 15h14" />
                      </svg>
                    )}
                    {m.key === 'CALENDAR' && (
                      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                        <rect x="2.5" y="4" width="15" height="13" rx="2" />
                        <path strokeLinecap="round" d="M6.5 2.5v3M13.5 2.5v3M2.5 8.5h15" />
                      </svg>
                    )}
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onExportExcel}
              disabled={exporting}
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              {exporting ? tr('Menyiapkan...', 'Preparing...') : tr('Export Excel', 'Export Excel')}
            </button>
          </div>
        </div>

        {/* Baris 2: Filter Scope + Filter Status + Toggle Tanggal */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'ALL', label: tr('Semua SPK', 'All Work Orders') },
                { key: 'UNASSIGNED', label: tr('Belum Ada Teknisi', 'Unassigned') },
                { key: 'MINE', label: tr(`Tugas Saya (${userNickname})`, `My Tasks (${userNickname})`) },
              ] as const
            ).map((sc) => (
              <button
                key={sc.key}
                type="button"
                onClick={() => onChangeScope(sc.key)}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                  spkScope === sc.key
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {sc.label}
              </button>
            ))}

            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />

            {(['ALL', 'OPEN', 'IN PROGRESS', 'PENDING PART', 'CLOSED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onChangeStatusFilter(st)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  statusFilter === st
                    ? 'bg-slate-800 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {st === 'ALL' ? tr('Semua Status', 'All Status') : st}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowDateFilters((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              showDateFilters || fromDate || toDate
                ? 'border-sky-300 bg-sky-50 text-sky-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tr('Filter Tanggal', 'Date Filter')} {fromDate || toDate ? '●' : '▾'}
          </button>
        </div>

        {showDateFilters && (
          <div className="flex flex-wrap items-end gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500">Dari Tanggal</label>
              <input
                type="date"
                title="Hari produksi mulai 08.00 WIB"
                value={fromDate}
                onChange={(e) => onChangeFromDate(e.target.value)}
                className="mt-0.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500">Sampai Tanggal</label>
              <input
                type="date"
                title="Akhir hari produksi pukul 08.00 WIB keesokan hari"
                value={toDate}
                onChange={(e) => onChangeToDate(e.target.value)}
                className="mt-0.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </div>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  onChangeFromDate('');
                  onChangeToDate('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Reset Tanggal
              </button>
            )}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* MOBILE HEADER: SEARCH + STAGE TABS (PERSIS MOCKUP MOBILE #3)        */}
      {/* =================================================================== */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr('Cari #SPK, mesin, masalah...', 'Search #WO, machine, issue...')}
              className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} className="text-xs font-bold text-slate-400">
                ×
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className={`flex h-9 items-center gap-1 rounded-xl border px-3 text-xs font-bold shadow-xs ${
              showMobileFilters || spkScope !== 'ALL' || fromDate || toDate
                ? 'border-sky-500 bg-sky-50 text-sky-700'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <span>Filter</span>
          </button>
        </div>

        {showMobileFilters && (
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'ALL', label: 'Semua SPK' },
                  { key: 'UNASSIGNED', label: 'Belum Ada Teknisi' },
                  { key: 'MINE', label: `Tugas Saya (${userNickname})` },
                ] as const
              ).map((sc) => (
                <button
                  key={sc.key}
                  type="button"
                  onClick={() => onChangeScope(sc.key)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                    spkScope === sc.key ? 'bg-sky-600 text-white' : 'border border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => onChangeFromDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="date"
                value={toDate}
                onChange={(e) => onChangeToDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              {(fromDate || toDate || statusFilter !== 'ALL') ? (
                <button
                  type="button"
                  onClick={() => {
                    onChangeFromDate('');
                    onChangeToDate('');
                    onChangeStatusFilter('ALL');
                  }}
                  className="text-xs font-bold text-rose-600"
                >
                  Reset Semua Filter
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">{scopeLabel}</span>
              )}
              <button
                type="button"
                onClick={onExportExcel}
                disabled={exporting}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                {exporting ? 'Menyiapkan...' : 'Export Excel'}
              </button>
            </div>
          </div>
        )}

        {/* Mobile Stage Tabs Bar (OPEN | IN PROGRESS | PENDING | CLOSED) */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 pt-1 rounded-t-xl">
          {STAGES.map((st) => {
            const active = mobileStage === st.key;
            const count = byStage[st.key].length;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => handleSelectMobileTab(st.key)}
                className={`relative whitespace-nowrap px-2.5 py-2 text-[11px] font-bold transition ${
                  active
                    ? 'text-sky-700 after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:bg-sky-600'
                    : 'text-slate-500'
                }`}
              >
                {st.shortLabel} ({count})
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelectMobileTab('ALL')}
            className={`relative whitespace-nowrap px-2.5 py-2 text-[11px] font-bold transition ${
              mobileStage === 'ALL'
                ? 'text-sky-700 after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:bg-sky-600'
                : 'text-slate-500'
            }`}
          >
            SEMUA ({searchedList.length})
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* LOADING STATE                                                       */}
      {/* =================================================================== */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500 shadow-xs">
          Memuat daftar Work Order (SPK)...
        </div>
      ) : (
        <>
          {/* =============================================================== */}
          {/* DESKTOP VIEW 1: PAPAN KANBAN 4 KOLOM                            */}
          {/* =============================================================== */}
          {viewMode === 'KANBAN' && (
            <div className="hidden md:block">
              {statusFilter !== 'ALL' && (
                <div className="mb-3 flex items-center justify-between rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
                  <span>
                    Menampilkan khusus kolom <strong>{statusFilter}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeStatusFilter('ALL')}
                    className="rounded-md bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-700"
                  >
                    Tampilkan Semua 4 Kolom
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {STAGES.map((stage) => {
                  const colItems = byStage[stage.key];
                  return (
                    <div
                      key={stage.key}
                      className="flex min-h-[420px] flex-col rounded-xl border border-slate-200/90 bg-slate-100/70"
                    >
                      {/* Header Kolom Kanban */}
                      <div
                        className={`flex items-center justify-between rounded-t-xl border-b px-3 py-2.5 ${stage.headerBg}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full ${stage.dotCls}`} />
                          <span className="text-xs font-extrabold tracking-wide">
                            {stage.label}
                          </span>
                          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-extrabold tabular-nums">
                            {colItems.length}
                          </span>
                        </div>
                        {stage.key === 'OPEN' && (
                          <Link
                            href="/spk?from=dashboard"
                            title="Buat SPK Baru"
                            className="flex h-6 w-6 items-center justify-center rounded-md bg-white/80 text-sm font-bold text-slate-700 hover:bg-white hover:text-sky-700"
                          >
                            +
                          </Link>
                        )}
                      </div>

                      {/* Daftar Kartu Kanban */}
                      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5 max-h-[72vh]">
                        {colItems.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-slate-300/80 bg-white/50 px-3 py-6 text-center text-[11px] text-slate-400">
                            {statusFilter !== 'ALL' && statusFilter !== stage.key
                              ? 'Terfilter status lain'
                              : 'Tidak ada tiket'}
                          </div>
                        ) : (
                          colItems.map((s) => {
                            const cond = getConditionBadge(s);
                            const techs = parseTechList(s.teknisi);
                            const dtMin = getDowntimeMinutes(s, spkNow);
                            const runningStop = Boolean(s.stop_at && !s.ready_at);
                            const warn = spkNow > 0 ? getTimeWarnings(s, spkNow) : null;

                            return (
                              <article
                                key={s.id_spk}
                                className={`group rounded-xl border border-slate-200/90 border-l-[3.5px] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-sky-300 hover:shadow-md ${stage.stripeCls}`}
                              >
                                {/* Baris atas: #SPK + AUTO-PM + tanggal */}
                                <div className="flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-xs font-extrabold text-slate-900">
                                      #SPK-{s.no_spk}
                                    </span>
                                    {s.jenis_spk === 'PREVENTIVE' && (
                                      <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700">
                                        AUTO-PM
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] font-medium text-slate-400">
                                    {String(s.tanggal).slice(0, 10)} · {String(s.jam_kejadian || '').slice(0, 5)}
                                  </span>
                                </div>

                                {/* Mesin & Sub-Mesin */}
                                <h3 className="mt-1.5 text-[13px] font-bold leading-snug text-slate-900">
                                  {s.equipment}
                                </h3>
                                <p className="truncate text-[11px] text-slate-500">
                                  {s.sub_equipment} · {s.departemen} (S{s.shift})
                                </p>

                                {/* Keluhan singkat */}
                                <p className="mt-1.5 line-clamp-2 rounded-md bg-slate-50 px-2 py-1.5 text-[11px] leading-relaxed text-slate-700">
                                  {s.masalah}
                                </p>

                                {/* Badge Kondisi */}
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${cond.cls}`}
                                  >
                                    {cond.label}
                                  </span>
                                  {s.sparepart_dipakai && (
                                    <span className="max-w-[140px] truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600" title={s.sparepart_dipakai}>
                                      Part: {s.sparepart_dipakai}
                                    </span>
                                  )}
                                </div>

                                {warn && (
                                  <p className="mt-1.5 rounded bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">
                                    ⚠ {warn}
                                  </p>
                                )}

                                {/* Footer: Downtime + Avatar Inisial Teknisi */}
                                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                                  <div
                                    className={`flex items-center gap-1 text-[11px] font-semibold tabular-nums ${
                                      runningStop ? 'text-rose-600' : 'text-slate-500'
                                    }`}
                                    title={`Mesin stop: ${formatWib(s.stop_at)} · Siap: ${formatWib(s.ready_at)}`}
                                  >
                                    {runningStop && (
                                      <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                                    )}
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
                                      <circle cx="12" cy="12" r="9" />
                                      <path strokeLinecap="round" d="M12 7v5l3 2" />
                                    </svg>
                                    <span>{formatDurationCompact(dtMin)}</span>
                                  </div>

                                  {techs.length > 0 ? (
                                    <div className="flex items-center -space-x-1.5" title={`Teknisi: ${techs.join(', ')}`}>
                                      {techs.slice(0, 3).map((name) => (
                                        <span
                                          key={name}
                                          className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ring-2 ring-white ${avatarToneFor(name)}`}
                                        >
                                          {name.slice(0, 1).toUpperCase()}
                                        </span>
                                      ))}
                                      {techs.length > 3 && (
                                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-700 ring-2 ring-white">
                                          +{techs.length - 3}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="rounded-full border border-dashed border-amber-400 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                      Tanpa PIC
                                    </span>
                                  )}
                                </div>

                                {/* Bar Tombol Aksi */}
                                {(canExecSpk || (canAssignSpk && stage.key !== 'CLOSED') || allowDeleteSpk) && (
                                  <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2">
                                    {canExecSpk && (
                                      <button
                                        type="button"
                                        onClick={() => onEditSpk(s)}
                                        className="flex-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-sky-700"
                                      >
                                        Update
                                      </button>
                                    )}
                                    {canAssignSpk && stage.key !== 'CLOSED' && (
                                      <button
                                        type="button"
                                        onClick={() => onAssignSpk(s)}
                                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                                          techs.length > 0
                                            ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                            : 'border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                                        }`}
                                      >
                                        {techs.length > 0 ? 'PIC' : 'Tugaskan'}
                                      </button>
                                    )}
                                    {allowDeleteSpk && (
                                      <button
                                        type="button"
                                        onClick={() => onDeleteSpk(s)}
                                        title="Hapus SPK"
                                        aria-label={`Hapus SPK #${s.no_spk}`}
                                        className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </div>
                                )}
                              </article>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* DESKTOP VIEW 2: LIST / TABEL DETAIL                             */}
          {/* =============================================================== */}
          {viewMode === 'LIST' && (
            <div className="hidden overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs md:block">
              {searchedList.length === 0 ? (
                <p className="p-10 text-center text-xs text-slate-500">
                  Tidak ada tiket SPK pada filter ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                        <th className="px-3.5 py-2.5">No. SPK</th>
                        <th className="px-3 py-2.5">Mesin &amp; Masalah</th>
                        <th className="px-3 py-2.5">Pelapor &amp; Waktu</th>
                        <th className="px-3 py-2.5">Teknisi &amp; Tindakan</th>
                        <th className="px-3 py-2.5">Downtime / Perbaikan</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3.5 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {searchedList.map((s) => {
                        const stage = normalizeStage(s.status);
                        const stageMeta = STAGES.find((x) => x.key === stage) || STAGES[0];
                        const cond = getConditionBadge(s);
                        const dtMin = getDowntimeMinutes(s, spkNow);
                        const repMin = getSpanMinutes(s.start_perbaikan, s.selesai_perbaikan);
                        const warn = spkNow > 0 ? getTimeWarnings(s, spkNow) : null;
                        const hasTech = Boolean(s.teknisi && s.teknisi.trim());

                        return (
                          <tr key={s.id_spk} className="align-top transition hover:bg-sky-50/40">
                            <td className="whitespace-nowrap px-3.5 py-3">
                              <span className="font-mono font-extrabold text-slate-900">
                                #SPK-{s.no_spk}
                              </span>
                              <div className="mt-1 flex flex-col gap-1">
                                <span className={`inline-block w-fit rounded border px-1.5 py-0.5 text-[10px] font-bold ${cond.cls}`}>
                                  {cond.label}
                                </span>
                                {s.jenis_spk === 'PREVENTIVE' && (
                                  <span className="inline-block w-fit rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700">
                                    AUTO-PM
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="max-w-xs px-3 py-3">
                              <p className="font-bold text-slate-900">
                                {s.equipment}{' '}
                                <span className="font-normal text-slate-500">→ {s.sub_equipment}</span>
                              </p>
                              <p className="mt-1 whitespace-pre-line text-[11px] text-slate-700">
                                {s.masalah}
                              </p>
                              {warn && (
                                <p className="mt-1 text-[10px] font-semibold text-amber-800">
                                  ⚠ Cocokkan log shift: {warn}
                                </p>
                              )}
                            </td>

                            <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600">
                              <p className="font-semibold text-slate-800">{s.requester}</p>
                              <p>
                                {s.departemen} · Shift {s.shift}
                              </p>
                              <p className="text-slate-400">
                                {String(s.tanggal).slice(0, 10)} {String(s.jam_kejadian || '').slice(0, 5)} WIB
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Masuk: {formatWib(s.timestamp_input)}
                              </p>
                            </td>

                            <td className="max-w-[220px] px-3 py-3 text-[11px] text-slate-600">
                              <p className="font-bold text-slate-800">
                                {hasTech ? s.teknisi : <span className="text-amber-700">Belum ada teknisi</span>}
                              </p>
                              <p className="mt-0.5 line-clamp-2 text-slate-600">{s.action || '—'}</p>
                              {s.sparepart_dipakai && (
                                <p className="mt-0.5 text-[10px] text-sky-700">
                                  Part: {s.sparepart_dipakai}
                                </p>
                              )}
                            </td>

                            <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600">
                              <p className="font-bold text-slate-900 tabular-nums">
                                DT: {formatDurationCompact(dtMin)}
                                {s.stop_at && !s.ready_at ? ' (berjalan)' : ''}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                Perbaikan: {repMin != null ? `${repMin} mnt` : '—'}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Stop: {formatWib(s.stop_at)}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Siap: {formatWib(s.ready_at)}
                              </p>
                            </td>

                            <td className="whitespace-nowrap px-3 py-3">
                              <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${stageMeta.pillCls}`}>
                                {stage}
                              </span>
                            </td>

                            <td className="whitespace-nowrap px-3.5 py-3 text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {canAssignSpk && stage !== 'CLOSED' && (
                                  <button
                                    type="button"
                                    onClick={() => onAssignSpk(s)}
                                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                                      hasTech
                                        ? 'border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                                        : 'bg-indigo-600 text-white hover:bg-indigo-700'
                                    }`}
                                  >
                                    {hasTech ? 'Ubah PIC' : 'Tugaskan'}
                                  </button>
                                )}
                                {canExecSpk && (
                                  <button
                                    type="button"
                                    onClick={() => onEditSpk(s)}
                                    className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700"
                                  >
                                    Update
                                  </button>
                                )}
                                {allowDeleteSpk && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteSpk(s)}
                                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                                  >
                                    Hapus
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* DESKTOP VIEW 3: CALENDAR BULANAN                                */}
          {/* =============================================================== */}
          {viewMode === 'CALENDAR' && (
            <div className="hidden rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs md:block space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(-1)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    ←
                  </button>
                  <h2 className="min-w-40 text-center text-sm font-extrabold text-slate-900">
                    {MONTH_NAMES_ID[calMonth - 1]} {calYear}
                  </h2>
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(1)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalYear(wibToday.year);
                      setCalMonth(wibToday.month);
                    }}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-100"
                  >
                    Bulan Ini
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500">
                  {STAGES.map((st) => (
                    <span key={st.key} className="inline-flex items-center gap-1">
                      <span className={`h-2 w-2 rounded-full ${st.dotCls}`} />
                      {st.shortLabel}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-7 border-l border-t border-slate-200">
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                  <div
                    key={d}
                    className="border-b border-r border-slate-200 bg-slate-50 py-2 text-center text-[11px] font-bold text-slate-600"
                  >
                    {d}
                  </div>
                ))}
                {calendarCells.map((cell) => {
                  const list = spkByDate.get(cell.iso) || [];
                  const isToday = cell.iso === wibToday.todayIso;
                  return (
                    <div
                      key={cell.iso}
                      className={`min-h-24 border-b border-r border-slate-200 p-1.5 ${
                        cell.inMonth ? 'bg-white' : 'bg-slate-50/70 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                            isToday ? 'bg-sky-600 text-white' : 'text-slate-700'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {list.length > 0 && (
                          <span className="text-[10px] font-bold text-slate-400">{list.length}</span>
                        )}
                      </div>
                      <div className="mt-1 space-y-1">
                        {list.slice(0, 3).map((s) => {
                          const stage = normalizeStage(s.status);
                          const meta = STAGES.find((x) => x.key === stage) || STAGES[0];
                          return (
                            <button
                              key={s.id_spk}
                              type="button"
                              disabled={!canExecSpk}
                              onClick={() => canExecSpk && onEditSpk(s)}
                              className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-bold transition hover:opacity-85 ${meta.pillCls}`}
                              title={`#SPK-${s.no_spk} ${s.equipment} (${stage})`}
                            >
                              #{s.no_spk} {s.equipment}
                            </button>
                          );
                        })}
                        {list.length > 3 && (
                          <p className="px-1 text-[10px] font-semibold text-slate-500">
                            +{list.length - 3} tiket lagi
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* MOBILE VIEW: KARTU ERGONOMIS + FAB '+' (PERSIS MOCKUP MOBILE #3)*/}
          {/* =============================================================== */}
          <div className="space-y-3 md:hidden">
            {mobileItems.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-xs">
                Tidak ada tiket SPK pada tab <strong>{mobileStage}</strong>.
              </div>
            ) : (
              mobileItems.map((s) => {
                const stage = normalizeStage(s.status);
                const cond = getConditionBadge(s);
                const techs = parseTechList(s.teknisi);
                const dtMin = getDowntimeMinutes(s, spkNow);
                const runningStop = Boolean(s.stop_at && !s.ready_at);
                const warn = spkNow > 0 ? getTimeWarnings(s, spkNow) : null;

                return (
                  <article
                    key={s.id_spk}
                    className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900">
                          <span className="font-mono text-sky-700">#SPK-{s.no_spk}</span> · {s.equipment}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {s.sub_equipment} · {s.departemen} (S{s.shift})
                        </p>
                      </div>
                      <span className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-bold ${cond.cls}`}>
                        {cond.label}
                      </span>
                    </div>

                    <p className="whitespace-pre-line rounded-xl bg-slate-50 p-2.5 text-xs text-slate-800">
                      {s.masalah}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className={`inline-flex items-center gap-1 font-semibold tabular-nums ${runningStop ? 'text-rose-600' : ''}`}>
                        {runningStop && <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />}
                        ⏱ {formatDurationCompact(dtMin)} · {String(s.tanggal).slice(0, 10)} {String(s.jam_kejadian || '').slice(0, 5)}
                      </span>
                      <span className="font-semibold text-slate-700">
                        {techs.length > 0 ? `PIC: ${techs.join(', ')}` : 'Belum ada PIC'}
                      </span>
                    </div>

                    {s.action && (
                      <p className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                        <strong>Tindakan:</strong> {s.action}
                      </p>
                    )}

                    {warn && (
                      <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                        ⚠ {warn}
                      </p>
                    )}

                    {/* Tombol Aksi Ramah Ibu Jari */}
                    <div className="space-y-2 pt-1">
                      {canExecSpk && (
                        <button
                          type="button"
                          onClick={() => onEditSpk(s)}
                          className="w-full rounded-xl bg-sky-600 py-2.5 text-xs font-extrabold tracking-wide text-white shadow-xs active:bg-sky-700"
                        >
                          UPDATE / EKSEKUSI
                        </button>
                      )}
                      {((canAssignSpk && stage !== 'CLOSED') || allowDeleteSpk) && (
                        <div className="flex gap-2">
                          {canAssignSpk && stage !== 'CLOSED' && (
                            <button
                              type="button"
                              onClick={() => onAssignSpk(s)}
                              className="flex-1 rounded-xl border border-slate-300 bg-white py-2 text-xs font-bold text-slate-700 active:bg-slate-50"
                            >
                              {techs.length > 0 ? 'Ubah Teknisi' : 'Tugaskan Teknisi'}
                            </button>
                          )}
                          {allowDeleteSpk && (
                            <button
                              type="button"
                              onClick={() => onDeleteSpk(s)}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 active:bg-rose-100"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })
            )}

            {/* Floating Action Button '+' di atas Bottom Navigation Bar */}
            <Link
              href="/spk?from=dashboard"
              aria-label="Buat SPK Baru"
              className="fixed bottom-20 right-4 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-sky-600 text-2xl font-bold text-white shadow-lg ring-4 ring-white/80 active:bg-sky-700"
            >
              +
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
