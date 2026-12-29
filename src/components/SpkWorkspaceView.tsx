'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  ActionButton,
  BottomSheet,
  EmptyState,
  LoadingSkeleton,
  ModalDrawer,
} from '@/components/ui';
import SpkDetailDrawer from '@/components/SpkDetailDrawer';
import type { SpkProcurementSummary } from '@/app/api/spk/enrichment/route';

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
type SortMode = 'PRIORITY' | 'NEWEST' | 'OLDEST' | 'LONGEST_DOWNTIME';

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
  onOpenPurchasingTab?: (sub: 'PR' | 'PO' | 'PO_DOC') => void;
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
  serverSearch?: string;
  onChangeServerSearch?: (q: string) => void;
  serverPage?: number;
  serverTotalPages?: number;
  serverTotalRows?: number;
  serverPageSize?: number;
  onChangeServerPage?: (page: number) => void;
  onChangeServerPageSize?: (size: number) => void;
}

const FILTER_STORAGE_KEY = 'suqma_spk_workspace_state_v2';
const COLLAPSE_STORAGE_KEY = 'suqma_spk_kanban_collapse_v2';

const STAGES: Array<{
  key: StageKey;
  labelId: string;
  labelEn: string;
  mobileShortId: string;
  mobileShortEn: string;
  dotCls: string;
  headerBg: string;
  colBg: string;
  pillCls: string;
  titleColor: string;
}> = [
  {
    key: 'OPEN',
    labelId: 'Open',
    labelEn: 'Open',
    mobileShortId: 'Open',
    mobileShortEn: 'Open',
    dotCls: 'bg-[#0284C7]',
    headerBg: 'bg-[#EBF4FD] border-[#D4E8FB]',
    colBg: 'bg-[#F3F8FE]/70 border-[#DFECFA]',
    pillCls: 'bg-white text-[#0369A1] border border-[#CFE4FA]',
    titleColor: 'text-[#0F172A]',
  },
  {
    key: 'IN PROGRESS',
    labelId: 'In Progress',
    labelEn: 'In Progress',
    mobileShortId: 'Proses',
    mobileShortEn: 'Active',
    dotCls: 'bg-[#7C3AED]',
    headerBg: 'bg-[#F3EEFF] border-[#E4D8FE]',
    colBg: 'bg-[#F8F6FE]/70 border-[#EAE3FA]',
    pillCls: 'bg-white text-[#6D28D9] border border-[#DDD6FE]',
    titleColor: 'text-[#3B0764]',
  },
  {
    key: 'PENDING PART',
    labelId: 'Pending Part',
    labelEn: 'Pending Part',
    mobileShortId: 'Part',
    mobileShortEn: 'Part',
    dotCls: 'bg-[#D97706]',
    headerBg: 'bg-[#FDF4E7] border-[#F6DFC0]',
    colBg: 'bg-[#FEF9F2]/75 border-[#F5E7D2]',
    pillCls: 'bg-white text-[#B45309] border border-[#FDE68A]',
    titleColor: 'text-[#78350F]',
  },
  {
    key: 'CLOSED',
    labelId: 'Closed',
    labelEn: 'Closed',
    mobileShortId: 'Selesai',
    mobileShortEn: 'Closed',
    dotCls: 'bg-[#059669]',
    headerBg: 'bg-[#E9F9F0] border-[#C9F0DA]',
    colBg: 'bg-[#F3FCF7]/75 border-[#D8F3E4]',
    pillCls: 'bg-white text-[#047857] border border-[#A7F3D0]',
    titleColor: 'text-[#064E3B]',
  },
];

const AVATAR_TONES = [
  'bg-[#0284C7] text-white',
  'bg-[#7C3AED] text-white',
  'bg-[#E11D48] text-white',
  'bg-[#D97706] text-white',
  'bg-[#059669] text-white',
  'bg-[#4F46E5] text-white',
];

function normalizeStage(raw: string): StageKey {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'IN PROGRESS') return 'IN PROGRESS';
  if (s === 'PENDING PART') return 'PENDING PART';
  if (s === 'CLOSED') return 'CLOSED';
  return 'OPEN';
}

function parseTechList(raw: string | null): string[] {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function getConditionMeta(raw: string): {
  rank: number;
  isStopTotal: boolean;
  label: string;
  badgeCls: string;
} {
  const c = String(raw || '').trim().toUpperCase();
  if (c.includes('BREAKDOWN') || c.includes('STOP')) {
    return {
      rank: 1,
      isStopTotal: true,
      label: 'STOP TOTAL',
      badgeCls: 'bg-[#FDE8E8] text-[#DC2626] border-[#F8C6C6]',
    };
  }
  if (c.includes('ABNORMAL')) {
    return {
      rank: 2,
      isStopTotal: false,
      label: 'ABNORMAL',
      badgeCls: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
    };
  }
  if (c.includes('SUPPORT') || c.includes('MODIF')) {
    return {
      rank: 3,
      isStopTotal: false,
      label: 'SUPPORT / MODIF',
      badgeCls: 'bg-slate-100 text-[#475569] border-slate-200',
    };
  }
  return {
    rank: 4,
    isStopTotal: false,
    label: c || 'NORMAL',
    badgeCls: 'bg-slate-100 text-[#475569] border-slate-200',
  };
}

function formatDurationCompact(mins: number | null | undefined, lang: 'id' | 'en'): string {
  if (mins == null || !Number.isFinite(mins) || mins < 0) return '—';
  const r = Math.round(mins);
  if (r < 60) return lang === 'en' ? `${r}m` : `${r} mnt`;
  if (r >= 1440) {
    const d = Math.floor(r / 1440);
    const rem = r % 1440;
    const h = Math.floor(rem / 60);
    const m = rem % 60;
    return lang === 'en'
      ? `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`
      : `${d} hari ${String(h).padStart(2, '0')}j ${String(m).padStart(2, '0')}m`;
  }
  const h = Math.floor(r / 60);
  const m = r % 60;
  return lang === 'en'
    ? `${h}h ${String(m).padStart(2, '0')}m`
    : `${h}j ${String(m).padStart(2, '0')}m`;
}

function formatReportShort(tanggal: string, jam: string, lang: 'id' | 'en'): string {
  const ymd = String(tanggal || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '—';
  const dt = new Date(`${ymd}T08:00:00+07:00`);
  const dStr = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(dt);
  const tStr = String(jam || '').slice(0, 5).replace(':', '.');
  return tStr ? `${dStr} · ${tStr} WIB` : dStr;
}

function avatarToneFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % AVATAR_TONES.length;
  return AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length];
}

function buildMonthGrid(year: number, monthIdx: number): Array<{ iso: string; day: number; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, monthIdx, 1));
  const startOffset = (first.getUTCDay() + 6) % 7; // Mon=0
  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(Date.UTC(year, monthIdx, 1 - startOffset + i));
    cells.push({
      iso: dt.toISOString().slice(0, 10),
      day: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === monthIdx,
    });
  }
  return cells;
}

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
  canAssignSpk,
  canExecSpk,
  allowDeleteSpk,
  onAssignSpk,
  onEditSpk,
  onDeleteSpk,
  onOpenPurchasingTab,
  spkNow,
  formatWib,
  getSpanMinutes,
  getDowntimeMinutes,
  totalCounts,
  serverSearch,
  onChangeServerSearch,
  serverPage,
  serverTotalPages,
  serverTotalRows,
  serverPageSize,
  onChangeServerPage,
  onChangeServerPageSize,
}: SpkWorkspaceViewProps) {
  const { lang, tr } = useAppPreferences();

  // Persisted workspace UI states
  const [viewMode, setViewMode] = useState<ViewMode>('KANBAN');
  const [mobileStage, setMobileStage] = useState<StageKey>('OPEN');
  const [search, setSearch] = useState(serverSearch || '');
  const lastSyncedSearchRef = useRef<string>(serverSearch || '');
  useEffect(() => {
    if (!onChangeServerSearch) return;
    if (search === lastSyncedSearchRef.current) return;
    lastSyncedSearchRef.current = search;
    onChangeServerSearch(search);
  }, [search, onChangeServerSearch]);
  const [sortMode, setSortMode] = useState<SortMode>('PRIORITY');
  const [equipFilter, setEquipFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [condFilter, setCondFilter] = useState('ALL');
  const [picFilter, setPicFilter] = useState('');

  // Column collapse preferences (persisted in localStorage)
  const [collapsedCols, setCollapsedCols] = useState<Record<StageKey, boolean>>({
    OPEN: false,
    'IN PROGRESS': false,
    'PENDING PART': false,
    CLOSED: false,
  });
  const [closedVisibleCount, setClosedVisibleCount] = useState(15);

  // List pagination & Calendar state
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(25);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  // Popovers, Drawers & Procurement Enrichment Map
  const [advFilterOpen, setAdvFilterOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [detailTarget, setDetailTarget] = useState<{ item: SpkWorkspaceItem; focus: 'ALL' | 'PART' } | null>(null);
  const [procurementMap, setProcurementMap] = useState<Record<number, SpkProcurementSummary>>({});

  const restoredRef = useRef(false);

  // Restore saved workspace state asynchronously
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const t = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
        if (raw) {
          const s = JSON.parse(raw) as Partial<{
            viewMode: ViewMode;
            search: string;
            sortMode: SortMode;
            equipFilter: string;
            deptFilter: string;
            shiftFilter: string;
            condFilter: string;
            picFilter: string;
          }>;
          if (s.viewMode) setViewMode(s.viewMode);
          if (typeof s.search === 'string') setSearch(s.search);
          if (s.sortMode) setSortMode(s.sortMode);
          if (typeof s.equipFilter === 'string') setEquipFilter(s.equipFilter);
          if (typeof s.deptFilter === 'string') setDeptFilter(s.deptFilter);
          if (typeof s.shiftFilter === 'string') setShiftFilter(s.shiftFilter);
          if (typeof s.condFilter === 'string') setCondFilter(s.condFilter);
          if (typeof s.picFilter === 'string') setPicFilter(s.picFilter);
        }
        const colRaw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
        if (colRaw) {
          const c = JSON.parse(colRaw) as Partial<Record<StageKey, boolean>>;
          setCollapsedCols((prev) => ({ ...prev, ...c }));
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({ viewMode, search, sortMode, equipFilter, deptFilter, shiftFilter, condFilter, picFilter })
      );
    } catch {
      // ignore
    }
  }, [viewMode, search, sortMode, equipFilter, deptFilter, shiftFilter, condFilter, picFilter]);

  // Close 3-dot popover on outside click
  useEffect(() => {
    if (openMenuId === null) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  // Fetch PP/PO procurement summary for all PENDING PART tickets in 1 batched call
  const pendingPartNoSpks = useMemo(
    () =>
      spkList
        .filter((s) => normalizeStage(s.status) === 'PENDING PART')
        .map((s) => s.no_spk)
        .sort((a, b) => b - a)
        .join(','),
    [spkList]
  );

  useEffect(() => {
    if (!pendingPartNoSpks) return;
    const controller = new AbortController();
    fetch(`/api/spk/enrichment?no_spk=${encodeURIComponent(pendingPartNoSpks)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!controller.signal.aborted && d?.procurement) {
          setProcurementMap(d.procurement as Record<number, SpkProcurementSummary>);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pendingPartNoSpks]);

  const toggleColumnCollapse = useCallback((key: StageKey) => {
    setCollapsedCols((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Derive filter option lists from loaded data
  const filterOptions = useMemo(() => {
    const eq = new Set<string>();
    const dept = new Set<string>();
    const pics = new Set<string>();
    for (const s of spkList) {
      if (s.equipment?.trim()) eq.add(s.equipment.trim().toUpperCase());
      if (s.departemen?.trim()) dept.add(s.departemen.trim());
      for (const p of parseTechList(s.teknisi)) pics.add(p);
    }
    return {
      equipments: [...eq].sort((a, b) => a.localeCompare(b, 'id')),
      departments: [...dept].sort((a, b) => a.localeCompare(b, 'id')),
      pics: [...pics].sort((a, b) => a.localeCompare(b, 'id')),
    };
  }, [spkList]);

  const activeAdvancedCount = useMemo(() => {
    let n = 0;
    if (fromDate || toDate) n += 1;
    if (statusFilter !== 'ALL') n += 1;
    if (equipFilter) n += 1;
    if (deptFilter) n += 1;
    if (shiftFilter !== 'ALL') n += 1;
    if (condFilter !== 'ALL') n += 1;
    if (picFilter) n += 1;
    return n;
  }, [fromDate, toDate, statusFilter, equipFilter, deptFilter, shiftFilter, condFilter, picFilter]);

  const resetAllFilters = useCallback(() => {
    setSearch('');
    setEquipFilter('');
    setDeptFilter('');
    setShiftFilter('ALL');
    setCondFilter('ALL');
    setPicFilter('');
    onChangeFromDate('');
    onChangeToDate('');
    onChangeStatusFilter('ALL');
    onChangeScope('ALL');
    setListPage(1);
  }, [onChangeFromDate, onChangeScope, onChangeStatusFilter, onChangeToDate]);

  // Filter & Sort tickets
  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return spkList.filter((s) => {
      if (equipFilter && s.equipment.trim().toUpperCase() !== equipFilter) return false;
      if (deptFilter && (s.departemen || '').trim() !== deptFilter) return false;
      if (shiftFilter !== 'ALL' && String(s.shift || '').trim() !== shiftFilter) return false;
      if (condFilter !== 'ALL') {
        const cm = getConditionMeta(s.kondisi_mesin_saat_lapor);
        if (condFilter === 'STOP_TOTAL' && !cm.isStopTotal) return false;
        if (condFilter === 'ABNORMAL' && cm.rank !== 2) return false;
        if (condFilter === 'SUPPORT' && cm.rank !== 3) return false;
      }
      if (picFilter) {
        const techs = parseTechList(s.teknisi).map((t) => t.toLowerCase());
        if (!techs.includes(picFilter.toLowerCase())) return false;
      }
      if (q) {
        const hay = `${s.no_spk} #spk-${s.no_spk} ${s.equipment} ${s.sub_equipment} ${s.masalah} ${s.requester} ${s.teknisi || ''} ${s.departemen}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [spkList, search, equipFilter, deptFilter, shiftFilter, condFilter, picFilter]);

  const sortBucket = useCallback(
    (items: SpkWorkspaceItem[], stage: StageKey) => {
      const arr = [...items];
      if (stage === 'CLOSED' && sortMode === 'PRIORITY') {
        return arr.sort((a, b) => b.no_spk - a.no_spk);
      }
      if (sortMode === 'NEWEST') return arr.sort((a, b) => b.no_spk - a.no_spk);
      if (sortMode === 'OLDEST') return arr.sort((a, b) => a.no_spk - b.no_spk);
      if (sortMode === 'LONGEST_DOWNTIME') {
        return arr.sort(
          (a, b) => (getDowntimeMinutes(b, spkNow) ?? -1) - (getDowntimeMinutes(a, spkNow) ?? -1)
        );
      }
      // Default PRIORITY sorting: Stop Total tanpa PIC -> Stop Total dgn PIC -> Abnormal tanpa PIC -> Abnormal dgn PIC -> Support -> terlama menunggu
      return arr.sort((a, b) => {
        const ca = getConditionMeta(a.kondisi_mesin_saat_lapor).rank;
        const cb = getConditionMeta(b.kondisi_mesin_saat_lapor).rank;
        const pa = parseTechList(a.teknisi).length === 0 ? 0 : 1;
        const pb = parseTechList(b.teknisi).length === 0 ? 0 : 1;
        const scoreA = ca * 2 + pa;
        const scoreB = cb * 2 + pb;
        if (scoreA !== scoreB) return scoreA - scoreB;
        return Date.parse(a.timestamp_input || '') - Date.parse(b.timestamp_input || '');
      });
    },
    [getDowntimeMinutes, sortMode, spkNow]
  );

  const groupedByStage = useMemo(() => {
    const map: Record<StageKey, SpkWorkspaceItem[]> = {
      OPEN: [],
      'IN PROGRESS': [],
      'PENDING PART': [],
      CLOSED: [],
    };
    for (const s of filteredList) {
      map[normalizeStage(s.status)].push(s);
    }
    return {
      OPEN: sortBucket(map.OPEN, 'OPEN'),
      'IN PROGRESS': sortBucket(map['IN PROGRESS'], 'IN PROGRESS'),
      'PENDING PART': sortBucket(map['PENDING PART'], 'PENDING PART'),
      CLOSED: sortBucket(map.CLOSED, 'CLOSED'),
    };
  }, [filteredList, sortBucket]);

  const totalActiveCount = totalCounts.open + totalCounts.inProgress + totalCounts.pendingPart;
  const totalAllCount = totalActiveCount + totalCounts.closed;

  // List & Server pagination
  const listSorted = useMemo(
    () => sortBucket(filteredList, 'OPEN'),
    [filteredList, sortBucket]
  );
  const isServerPaginated =
    typeof serverPage === 'number' && typeof serverTotalPages === 'number' && Boolean(onChangeServerPage);
  const activePageSize = isServerPaginated && serverPageSize ? serverPageSize : listPageSize;
  const totalListPages = isServerPaginated
    ? Math.max(1, serverTotalPages!)
    : Math.max(1, Math.ceil(listSorted.length / activePageSize));
  const safeListPage = isServerPaginated
    ? Math.min(Math.max(1, serverPage!), totalListPages)
    : Math.min(listPage, totalListPages);
  const pagedList = isServerPaginated
    ? listSorted
    : listSorted.slice((safeListPage - 1) * activePageSize, safeListPage * activePageSize);
  const totalDisplayCount =
    isServerPaginated && typeof serverTotalRows === 'number' ? serverTotalRows : listSorted.length;

  // Calendar mapping
  const calCells = useMemo(() => buildMonthGrid(calMonth.y, calMonth.m), [calMonth]);
  const spkByDate = useMemo(() => {
    const m = new Map<string, SpkWorkspaceItem[]>();
    for (const s of filteredList) {
      const key = String(s.tanggal || '').slice(0, 10);
      if (!key) continue;
      const arr = m.get(key) ?? [];
      arr.push(s);
      m.set(key, arr);
    }
    return m;
  }, [filteredList]);

  const calMonthLabel = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(calMonth.y, calMonth.m, 15)));

  // Reusable Work Order Card (Desktop Kanban & Mobile Single-Column)
  const renderCard = (s: SpkWorkspaceItem, isMobile = false) => {
    const stage = normalizeStage(s.status);
    const cond = getConditionMeta(s.kondisi_mesin_saat_lapor);
    const techs = parseTechList(s.teknisi);
    const hasPic = techs.length > 0;
    const dtMin = getDowntimeMinutes(s, spkNow);
    const proc = stage === 'PENDING PART' ? procurementMap[s.no_spk] : undefined;
    const isMenuOpen = openMenuId === s.id_spk;

    return (
      <div
        key={`${isMobile ? 'm-' : ''}${s.id_spk}`}
        className={`relative rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#94A3B8] ${
          cond.isStopTotal && stage !== 'CLOSED'
            ? 'border-[#E2E8F0] border-l-[3.5px] border-l-[#DC2626]'
            : 'border-[#E2E8F0]'
        }`}
      >
        {/* A. CARD HEADER: #SPK-XX + Three-dot Menu */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
            className="text-[13.5px] font-black tracking-tight text-[#0F172A] hover:text-[#0284C7]"
          >
            #SPK-{s.no_spk}
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="Menu Aksi SPK"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuId((prev) => (prev === s.id_spk ? null : s.id_spk));
              }}
              className={`flex items-center justify-center rounded-lg text-[#64748B] transition hover:bg-slate-100 hover:text-[#0F172A] ${
                isMobile ? 'h-9 w-9 border border-[#E2E8F0]' : 'h-7 w-7'
              }`}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                {isMobile ? (
                  <>
                    <circle cx="12" cy="5" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="12" cy="19" r="1.8" />
                  </>
                ) : (
                  <>
                    <circle cx="5" cy="12" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="19" cy="12" r="1.8" />
                  </>
                )}
              </svg>
            </button>

            {isMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full z-30 mt-1 w-44 rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-xs shadow-xl"
              >
                <button
                  type="button"
                  onClick={() => { setOpenMenuId(null); setDetailTarget({ item: s, focus: 'ALL' }); }}
                  className="flex w-full items-center rounded-lg px-2.5 py-2 text-left font-bold text-[#0F172A] hover:bg-slate-50"
                >
                  {tr('Lihat Detail', 'View Detail')}
                </button>
                {canExecSpk && (
                  <button
                    type="button"
                    onClick={() => { setOpenMenuId(null); onEditSpk(s); }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-left font-bold text-[#0F172A] hover:bg-slate-50"
                  >
                    {stage === 'CLOSED' ? tr('Koreksi / Lihat Form', 'Edit / View Form') : tr('Perbarui / Eksekusi', 'Update / Execute')}
                  </button>
                )}
                {canAssignSpk && stage !== 'CLOSED' && (
                  <button
                    type="button"
                    onClick={() => { setOpenMenuId(null); onAssignSpk(s); }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-left font-bold text-[#0284C7] hover:bg-sky-50"
                  >
                    {hasPic ? tr('Ubah PIC Teknisi', 'Change PIC') : tr('Tugaskan Teknisi', 'Assign PIC')}
                  </button>
                )}
                {stage === 'PENDING PART' && (
                  <button
                    type="button"
                    onClick={() => { setOpenMenuId(null); setDetailTarget({ item: s, focus: 'PART' }); }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-left font-bold text-[#D97706] hover:bg-amber-50"
                  >
                    {tr('Cek Status Part', 'Check Sparepart')}
                  </button>
                )}
                {allowDeleteSpk && (
                  <button
                    type="button"
                    onClick={() => { setOpenMenuId(null); onDeleteSpk(s); }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-left font-bold text-[#DC2626] hover:bg-rose-50"
                  >
                    {tr('Hapus SPK', 'Delete SPK')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* B. EQUIPMENT & SUB-EQUIPMENT */}
        <div className="mt-1">
          <p className={`truncate font-black tracking-tight text-[#0F172A] ${isMobile ? 'text-[17px]' : 'text-[14.5px]'}`}>
            {s.equipment}
          </p>
          <p className="truncate text-[12px] font-medium text-[#64748B]">
            {s.sub_equipment || '—'} · S{s.shift || '—'}
          </p>
        </div>

        {/* C. PROBLEM DESCRIPTION */}
        <button
          type="button"
          onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
          className="mt-2.5 block w-full rounded-xl bg-[#F3F6FA] px-3 py-2 text-left text-[12.5px] font-medium leading-snug text-[#1E293B] hover:bg-[#EAF0F7]"
        >
          <span className="line-clamp-2">{s.masalah || '—'}</span>
        </button>

        {/* D. CONDITION & ASSIGNMENT BADGES (OPEN / IN PROGRESS) */}
        {(stage === 'OPEN' || stage === 'IN PROGRESS') && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-extrabold ${cond.badgeCls}`}>
              {cond.label}
            </span>
            {!hasPic ? (
              <span className="inline-flex rounded-lg border border-[#FDE68A] bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-extrabold text-[#B45309]">
                {tr('Tanpa PIC', 'Unassigned')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#334155]">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${avatarToneFor(techs[0])}`}>
                  {techs[0].slice(0, 1).toUpperCase()}
                </span>
                <span className="max-w-[140px] truncate">{techs.join(', ')}</span>
              </span>
            )}
          </div>
        )}

        {/* E. PENDING PART PROCUREMENT SUMMARY & AVATARS */}
        {stage === 'PENDING PART' && (
          <div className="mt-2.5 space-y-2">
            {proc && proc.total_items > 0 && (
              <div className="rounded-xl border border-amber-200/80 bg-[#FFFBF2] px-2.5 py-2 text-[11.5px]">
                <p className="line-clamp-1 font-extrabold text-[#0F172A]">{proc.items[0].description}</p>
                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#64748B]">
                  <span>PP: <strong className="text-[#334155]">{proc.primary_pp_no || '—'}</strong></span>
                  <span className="font-bold text-[#B45309]">{proc.primary_status}</span>
                </div>
                {proc.primary_po_no && (
                  <p className="text-[10.5px] text-[#64748B]">
                    PO: <strong className="text-[#0F172A]">{proc.primary_po_no}</strong>
                    {proc.primary_eta ? ` · ETA ${proc.primary_eta}` : ''}
                  </p>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              {hasPic ? (
                <div className="flex items-center -space-x-1">
                  {techs.slice(0, 4).map((t) => (
                    <span
                      key={t}
                      title={t}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-extrabold ${avatarToneFor(t)}`}
                    >
                      {t.slice(0, 1).toUpperCase()}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-[#B45309]">
                  {tr('Tanpa PIC', 'Unassigned')}
                </span>
              )}
              {dtMin !== null && dtMin !== undefined && dtMin > 0 && (
                <span className="suqma-kpi-num text-[11px] font-bold text-[#64748B]">
                  DT: {formatDurationCompact(dtMin, lang)}
                </span>
              )}
            </div>
          </div>
        )}

        {/* CLOSED AVATARS */}
        {stage === 'CLOSED' && hasPic && (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center -space-x-1">
              {techs.slice(0, 4).map((t) => (
                <span
                  key={t}
                  title={t}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-extrabold ${avatarToneFor(t)}`}
                >
                  {t.slice(0, 1).toUpperCase()}
                </span>
              ))}
            </div>
            {dtMin !== null && dtMin !== undefined && dtMin > 0 && (
              <span className="suqma-kpi-num text-[11px] font-bold text-[#64748B]">
                DT: {formatDurationCompact(dtMin, lang)}
              </span>
            )}
          </div>
        )}

        {/* F. TIME & LIVE DOWNTIME (OPEN / IN PROGRESS) */}
        {(stage === 'OPEN' || stage === 'IN PROGRESS') && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-[11.5px] font-medium text-[#64748B]">
            <span className="inline-flex items-center gap-1.5">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
              </svg>
              <span>Lapor {formatReportShort(s.tanggal, s.jam_kejadian, lang)}</span>
            </span>
            {dtMin !== null && dtMin !== undefined && dtMin > 0 && (
              <span className="suqma-kpi-num font-bold text-[#DC2626]">
                {formatDurationCompact(dtMin, lang)}
              </span>
            )}
          </div>
        )}

        {/* G. DYNAMIC ACTION BUTTONS */}
        <div className="mt-3">
          {stage === 'CLOSED' ? (
            <button
              type="button"
              onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
              className="flex min-h-[34px] w-full items-center justify-between border-t border-[#E2E8F0] pt-2 text-[13px] font-bold text-[#0284C7] hover:text-[#0369A1]"
            >
              <span>Detail</span>
              <span>›</span>
            </button>
          ) : stage === 'PENDING PART' ? (
            <div className="grid grid-cols-12 gap-2">
              <button
                type="button"
                onClick={() => setDetailTarget({ item: s, focus: 'PART' })}
                className={`col-span-7 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white font-bold text-[#0284C7] transition hover:bg-sky-50 ${
                  isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
                </svg>
                <span>{tr('Cek Part', 'Check Part')}</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
                className={`col-span-5 inline-flex items-center justify-center rounded-xl border border-[#CBD5E1] bg-white font-bold text-[#334155] transition hover:bg-slate-50 ${
                  isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                }`}
              >
                Detail
              </button>
            </div>
          ) : stage === 'OPEN' && !hasPic ? (
            <div className="grid grid-cols-12 gap-2">
              {canAssignSpk ? (
                <button
                  type="button"
                  onClick={() => onAssignSpk(s)}
                  className={`col-span-7 inline-flex items-center justify-center rounded-xl bg-[#0284C7] font-bold text-white shadow-xs transition hover:bg-[#0369A1] ${
                    isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                  }`}
                >
                  {tr('Tugaskan', 'Assign')}
                </button>
              ) : canExecSpk ? (
                <button
                  type="button"
                  onClick={() => onEditSpk(s)}
                  className={`col-span-7 inline-flex items-center justify-center rounded-xl bg-[#0284C7] font-bold text-white shadow-xs transition hover:bg-[#0369A1] ${
                    isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                  }`}
                >
                  {tr('Ambil Tugas', 'Take Task')}
                </button>
              ) : (
                <div className="col-span-7" />
              )}
              <button
                type="button"
                onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
                className={`col-span-5 inline-flex items-center justify-center rounded-xl border border-[#CBD5E1] bg-white font-bold text-[#334155] transition hover:bg-slate-50 ${
                  isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                }`}
              >
                Detail
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-2">
              {canExecSpk ? (
                <button
                  type="button"
                  onClick={() => onEditSpk(s)}
                  className={`col-span-7 inline-flex items-center justify-center rounded-xl border border-[#38BDF8] bg-white font-bold text-[#0284C7] transition hover:bg-sky-50 ${
                    isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                  }`}
                >
                  {tr('Perbarui', 'Update')}
                </button>
              ) : (
                <div className="col-span-7" />
              )}
              <button
                type="button"
                onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
                className={`col-span-5 inline-flex items-center justify-center rounded-xl border border-[#CBD5E1] bg-white font-bold text-[#334155] transition hover:bg-slate-50 ${
                  isMobile ? 'min-h-[44px] text-sm' : 'min-h-[36px] text-xs'
                }`}
              >
                Detail
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderAdvancedFilterFields = () => (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">{tr('Dari Tanggal', 'From Date')}</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => { onChangeFromDate(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] sm:text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">{tr('Sampai Tanggal', 'To Date')}</span>
          <input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => { onChangeToDate(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] sm:text-xs"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="font-bold text-[#475569]">{tr('Status SPK', 'Work Order Status')}</span>
        <select
          value={statusFilter}
          onChange={(e) => { onChangeStatusFilter(e.target.value); setListPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 font-semibold text-[#0F172A]"
        >
          <option value="ALL">{tr('Semua Status', 'All Statuses')}</option>
          <option value="OPEN">Open</option>
          <option value="IN PROGRESS">In Progress</option>
          <option value="PENDING PART">Pending Part</option>
          <option value="CLOSED">Closed</option>
        </select>
      </label>

      <label className="block space-y-1">
        <span className="font-bold text-[#475569]">Equipment</span>
        <select
          value={equipFilter}
          onChange={(e) => { setEquipFilter(e.target.value); setListPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 font-semibold text-[#0F172A]"
        >
          <option value="">{tr('Semua Mesin', 'All Machines')}</option>
          {filterOptions.equipments.map((eq) => <option key={eq} value={eq}>{eq}</option>)}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">{tr('Departemen', 'Department')}</span>
          <select
            value={deptFilter}
            onChange={(e) => { setDeptFilter(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 font-semibold text-[#0F172A]"
          >
            <option value="">{tr('Semua', 'All')}</option>
            {filterOptions.departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">Shift</span>
          <select
            value={shiftFilter}
            onChange={(e) => { setShiftFilter(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua', 'All')}</option>
            <option value="1">Shift 1</option>
            <option value="2">Shift 2</option>
            <option value="3">Shift 3</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">{tr('Kondisi Mesin', 'Condition')}</span>
          <select
            value={condFilter}
            onChange={(e) => { setCondFilter(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua', 'All')}</option>
            <option value="STOP_TOTAL">Stop Total</option>
            <option value="ABNORMAL">Abnormal</option>
            <option value="SUPPORT">Support / Modif</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-[#475569]">PIC Teknisi</span>
          <select
            value={picFilter}
            onChange={(e) => { setPicFilter(e.target.value); setListPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 font-semibold text-[#0F172A]"
          >
            <option value="">{tr('Semua PIC', 'All PIC')}</option>
            {filterOptions.pics.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      </div>

      <label className="block space-y-1">
        <span className="font-bold text-[#475569]">{tr('Urutan Tiket', 'Sort Order')}</span>
        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 font-semibold text-[#0F172A]"
        >
          <option value="PRIORITY">{tr('Prioritas (Stop Total & Tanpa PIC)', 'Priority (Stop Total & Unassigned)')}</option>
          <option value="NEWEST">{tr('Terbaru', 'Newest')}</option>
          <option value="OLDEST">{tr('Terlama Menunggu', 'Oldest First')}</option>
          <option value="LONGEST_DOWNTIME">{tr('Downtime Terlama', 'Longest Downtime')}</option>
        </select>
      </label>
    </div>
  );

  return (
    <div className="space-y-3.5 overflow-x-clip">
      {/* ================================================================= */}
      {/* ROW 1 — PAGE TITLE, VIEW SWITCHER & CREATE NEW SPK                */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]">
            {tr('Manajemen SPK', 'Work Orders (SPK)')}
          </h1>
          <p className="mt-0.5 hidden text-xs font-medium text-[#64748B] sm:block">
            {totalAllCount} {tr('tiket', 'tickets')} •{' '}
            <strong className="font-bold text-[#0F172A]">{totalActiveCount}</strong>{' '}
            {tr('pekerjaan aktif', 'active work orders')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Desktop View Switcher: [ Kanban | Daftar | Kalender ] */}
          <div className="hidden items-center rounded-xl border border-[#CBD5E1] bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.03)] md:inline-flex">
            {(
              [
                ['KANBAN', 'Kanban'],
                ['LIST', tr('Daftar', 'List')],
                ['CALENDAR', tr('Kalender', 'Calendar')],
              ] as const
            ).map(([vm, lbl]) => {
              const active = viewMode === vm;
              return (
                <button
                  key={vm}
                  type="button"
                  onClick={() => setViewMode(vm)}
                  className={`inline-flex h-[32px] items-center gap-1.5 rounded-[9px] px-3.5 text-[13px] font-extrabold transition ${
                    active
                      ? 'bg-[#0284C7] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <span>{lbl}</span>
                </button>
              );
            })}
          </div>

          <Link
            href="/spk"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 text-[13.5px] font-extrabold text-white shadow-xs transition hover:bg-[#0369A1]"
          >
            <span>+</span>
            <span className="hidden sm:inline">{tr('SPK Baru', 'New SPK')}</span>
            <span className="sm:hidden">SPK</span>
          </Link>
        </div>
      </div>

      {/* ================================================================= */}
      {/* ROW 2 — COMPACT SEARCH & FILTER TOOLBAR                           */}
      {/* ================================================================= */}
      {/* Desktop Single Toolbar */}
      <div className="hidden flex-wrap items-center justify-between gap-2.5 md:flex">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] max-w-[320px] flex-1">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setListPage(1); }}
              placeholder={tr('Cari nomor SPK, mesin, keluhan atau teknisi...', 'Search SPK #, machine, problem, or tech...')}
              className="h-[40px] w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[13px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus:border-[#0284C7] focus:outline-none"
            />
          </div>

          {/* Quick Filters: [ Semua SPK ] [ Tanpa PIC ] [ Tugas Saya ] */}
          {(
            [
              ['ALL', tr('Semua SPK', 'All SPK')],
              ['UNASSIGNED', tr('Tanpa PIC', 'Unassigned')],
              ['MINE', tr('Tugas Saya', 'My Tasks')],
            ] as const
          ).map(([sc, lbl]) => {
            const active = spkScope === sc;
            return (
              <button
                key={sc}
                type="button"
                onClick={() => { onChangeScope(sc); setListPage(1); }}
                className={`h-[40px] rounded-xl border px-3.5 text-[13px] font-bold transition ${
                  active
                    ? 'border-[#0284C7] bg-[#0284C7] text-white shadow-xs'
                    : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#94A3B8] hover:text-[#0F172A]'
                }`}
              >
                {lbl}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label={tr('Urutkan', 'Sort')}
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="h-[40px] rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <option value="PRIORITY">{tr('Urut: Prioritas', 'Sort: Priority')}</option>
            <option value="NEWEST">{tr('Urut: Terbaru', 'Sort: Newest')}</option>
            <option value="OLDEST">{tr('Urut: Terlama', 'Sort: Oldest')}</option>
            <option value="LONGEST_DOWNTIME">{tr('Urut: Downtime Terlama', 'Sort: Longest Downtime')}</option>
          </select>

          <button
            type="button"
            onClick={() => setAdvFilterOpen(true)}
            className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-[13px] font-bold text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#0284C7] hover:text-[#0284C7]"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 5h18l-7 8v5l-4 2v-7L3 5Z" />
            </svg>
            <span>Filter</span>
            {activeAdvancedCount > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-extrabold text-white">
                {activeAdvancedCount}
              </span>
            )}
          </button>

          <ActionButton
            variant="secondary"
            size="sm"
            loading={exporting}
            onClick={onExportExcel}
          >
            {tr('Export Excel', 'Export Excel')}
          </ActionButton>
        </div>
      </div>

      {/* Mobile Search + Filter + Quick Filters + 4 Status Tabs */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setListPage(1); }}
              placeholder={tr('Cari SPK atau mesin', 'Search SPK or machine')}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-base text-[#0F172A]"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white px-4 text-sm font-bold text-[#0284C7]"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" d="M4 7h16M4 17h16" />
              <circle cx="9" cy="7" r="2" fill="white" />
              <circle cx="15" cy="17" r="2" fill="white" />
            </svg>
            <span>Filter</span>
            {activeAdvancedCount > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-extrabold text-white">
                {activeAdvancedCount}
              </span>
            )}
          </button>
        </div>

        {/* 3 Quick Filters */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['ALL', tr('Semua SPK', 'All SPK')],
              ['UNASSIGNED', tr('Tanpa PIC', 'Unassigned')],
              ['MINE', tr('Tugas Saya', 'My Tasks')],
            ] as const
          ).map(([sc, lbl]) => (
            <button
              key={`m-${sc}`}
              type="button"
              onClick={() => { onChangeScope(sc); setListPage(1); }}
              className={`min-h-[40px] rounded-xl border px-2 text-[13px] font-bold transition ${
                spkScope === sc
                  ? 'border-[#0284C7] bg-[#0284C7] text-white'
                  : 'border-[#CBD5E1] bg-white text-[#334155]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* 4 Mobile Status Tabs: Open | Proses | Part | Selesai */}
        <div className="grid grid-cols-4 border-b border-[#E2E8F0]">
          {STAGES.map((st) => {
            const active = mobileStage === st.key;
            const cnt = groupedByStage[st.key].length;
            return (
              <button
                key={`mtab-${st.key}`}
                type="button"
                onClick={() => setMobileStage(st.key)}
                className={`flex min-h-[44px] items-center justify-center gap-1 border-b-[2.5px] px-1 text-[13px] font-extrabold transition ${
                  active
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-[#64748B]'
                }`}
              >
                <span>{lang === 'en' ? st.mobileShortEn : st.mobileShortId}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
                    active ? 'bg-[#E0F2FE] text-[#0284C7]' : 'bg-slate-200/80 text-[#475569]'
                  }`}
                >
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* ROW 3 — WORKSPACE CONTENT                                         */}
      {/* ================================================================= */}
      {loading && spkList.length === 0 ? (
        <LoadingSkeleton variant="card" count={4} />
      ) : (
        <>
          {/* MOBILE SINGLE-COLUMN CARD LIST */}
          <div className="space-y-3 pb-4 md:hidden">
            {groupedByStage[mobileStage].length === 0 ? (
              <EmptyState
                title={tr('Belum ada pekerjaan pada tahap ini', 'No work orders in this stage')}
                action={activeAdvancedCount > 0 || search ? <ActionButton size="sm" variant="secondary" onClick={resetAllFilters}>Reset Filter</ActionButton> : undefined}
              />
            ) : (
              <>
                {(mobileStage === 'CLOSED'
                  ? groupedByStage.CLOSED.slice(0, closedVisibleCount)
                  : groupedByStage[mobileStage]
                ).map((s) => renderCard(s, true))}
                {mobileStage === 'CLOSED' && groupedByStage.CLOSED.length > closedVisibleCount && (
                  <ActionButton
                    fullWidth
                    variant="secondary"
                    onClick={() => setClosedVisibleCount((n) => n + 15)}
                  >
                    {tr(
                      `Muat 15 tiket lagi (${groupedByStage.CLOSED.length - closedVisibleCount} tersisa)`,
                      `Load 15 more (${groupedByStage.CLOSED.length - closedVisibleCount} remaining)`
                    )}
                  </ActionButton>
                )}
              </>
            )}
          </div>

          {/* DESKTOP KANBAN BOARD (4 COLUMNS) */}
          {viewMode === 'KANBAN' && (
            <div className="hidden gap-3 md:flex md:items-start">
              {STAGES.map((st) => {
                const items = groupedByStage[st.key];
                const isColCollapsed = Boolean(collapsedCols[st.key]);
                const visibleItems =
                  st.key === 'CLOSED' ? items.slice(0, closedVisibleCount) : items;

                if (isColCollapsed) {
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => toggleColumnCollapse(st.key)}
                      title={tr(`Buka kolom ${st.labelId}`, `Expand ${st.labelEn} column`)}
                      className={`flex w-12 shrink-0 flex-col items-center gap-3 rounded-2xl border py-3.5 transition hover:opacity-90 ${st.headerBg}`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full ${st.dotCls}`} />
                      <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-black ${st.pillCls}`}>
                        {items.length}
                      </span>
                      <span className={`[writing-mode:vertical-rl] text-xs font-black tracking-wide ${st.titleColor}`}>
                        {lang === 'en' ? st.labelEn : st.labelId}
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={st.key}
                    className={`flex min-w-0 flex-1 flex-col rounded-2xl border ${st.colBg}`}
                  >
                    {/* Sticky Column Header */}
                    <div className={`sticky top-0 z-10 flex items-center justify-between gap-2 rounded-t-2xl border-b px-3.5 py-2.5 ${st.headerBg}`}>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dotCls}`} />
                        <h2 className={`truncate text-[15px] font-black tracking-[-0.02em] ${st.titleColor}`}>
                          {lang === 'en' ? st.labelEn : st.labelId}
                        </h2>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-black tabular-nums ${st.pillCls}`}>
                          {items.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleColumnCollapse(st.key)}
                        title={tr('Lipat kolom', 'Collapse column')}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[#475569] transition hover:bg-white/70 hover:text-[#0F172A]"
                      >
                        —
                      </button>
                    </div>

                    {/* Column Cards */}
                    <div className="max-h-[calc(100vh-235px)] space-y-2.5 overflow-y-auto p-2.5">
                      {visibleItems.length === 0 ? (
                        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white/60 px-3 py-8 text-center">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-7 w-7 text-[#94A3B8]" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.3 2.3-2.8-2.8 2.3-2.3Z" />
                          </svg>
                          <p className="mt-2 text-xs font-semibold text-[#64748B]">
                            {tr('Belum ada pekerjaan aktif', 'No active work orders')}
                          </p>
                        </div>
                      ) : (
                        <>
                          {visibleItems.map((s) => renderCard(s, false))}
                          {st.key === 'CLOSED' && items.length > closedVisibleCount && (
                            <button
                              type="button"
                              onClick={() => setClosedVisibleCount((n) => n + 15)}
                              className="w-full rounded-xl border border-[#CBD5E1] bg-white py-2 text-xs font-bold text-[#0284C7] hover:bg-sky-50"
                            >
                              {tr(
                                `Muat 15 lagi (${items.length - closedVisibleCount} tersisa)`,
                                `Load 15 more (${items.length - closedVisibleCount} left)`
                              )}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* DESKTOP LIST VIEW (IDENTICAL TO ANALYTICS SPK TABLE) */}
          {viewMode === 'LIST' && (
            <div className="hidden overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block">
              <div className="max-h-[580px] overflow-auto">
                <table className="min-w-full border-collapse text-left text-[13px]">
                  <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#EEF2F6]">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-2.5 font-extrabold text-[#0F172A]">No. SPK</th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">{tr('Tanggal Lapor', 'Reported')}</th>
                      <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">{tr('Mesin & Keluhan', 'Equipment & Problem')}</th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">{tr('Kondisi', 'Condition')}</th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">PIC</th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">Status</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold text-[#0F172A]">Downtime</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-right font-extrabold text-[#0F172A]">{tr('Aksi', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] bg-white">
                    {pagedList.map((s) => {
                      const stage = normalizeStage(s.status);
                      const cond = getConditionMeta(s.kondisi_mesin_saat_lapor);
                      const dtMin = getDowntimeMinutes(s, spkNow);
                      const stCls =
                        stage === 'CLOSED'
                          ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                          : stage === 'PENDING PART'
                            ? 'bg-amber-50 text-[#D97706] border-amber-200'
                            : stage === 'IN PROGRESS'
                              ? 'bg-purple-50 text-[#7C3AED] border-purple-200'
                              : 'bg-sky-50 text-[#0284C7] border-sky-200';
                      return (
                        <tr
                          key={`l-${s.id_spk}`}
                          onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
                          className="cursor-pointer hover:bg-slate-50/90"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-extrabold text-[#0284C7]">#SPK-{s.no_spk}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs font-medium text-[#475569]">
                            {formatReportShort(s.tanggal, s.jam_kejadian, lang)}
                          </td>
                          <td className="max-w-[320px] px-3.5 py-3">
                            <p className="font-extrabold text-[#0F172A]">{s.equipment} <span className="font-semibold text-[#64748B]">· {s.sub_equipment}</span></p>
                            <p className="line-clamp-1 text-xs text-[#475569]">{s.masalah}</p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[10.5px] font-extrabold ${cond.badgeCls}`}>
                              {cond.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-[#0F172A]">
                            {s.teknisi || <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-[#B45309]">Tanpa PIC</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${stCls}`}>
                              {stage}
                            </span>
                          </td>
                          <td className="suqma-kpi-num whitespace-nowrap px-3 py-3 text-right font-bold text-[#0F172A]">
                            {formatDurationCompact(dtMin, lang)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex gap-1.5">
                              {canExecSpk && (
                                <button
                                  type="button"
                                  onClick={() => onEditSpk(s)}
                                  className="rounded-lg border border-[#38BDF8] px-2.5 py-1 text-xs font-bold text-[#0284C7] hover:bg-sky-50"
                                >
                                  {tr('Perbarui', 'Update')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDetailTarget({ item: s, focus: 'ALL' })}
                                className="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-xs font-bold text-[#334155] hover:bg-slate-50"
                              >
                                Detail
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
                <div className="flex items-center gap-2">
                  <span>
                    {tr('Halaman', 'Page')} <strong>{safeListPage}</strong> / {totalListPages} ({totalDisplayCount} SPK
                    {isServerPaginated && listSorted.length !== totalDisplayCount ? `, tampil ${listSorted.length}` : ''})
                  </span>
                  <select
                    value={activePageSize}
                    onChange={(e) => {
                      const nextSize = Number(e.target.value);
                      if (isServerPaginated && onChangeServerPageSize) {
                        onChangeServerPageSize(nextSize);
                      } else {
                        setListPageSize(nextSize);
                        setListPage(1);
                      }
                    }}
                    className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-xs font-bold"
                  >
                    {[15, 25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} / hal</option>)}
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    disabled={safeListPage <= 1 || loading}
                    onClick={() => (isServerPaginated ? onChangeServerPage!(safeListPage - 1) : setListPage((p) => p - 1))}
                  >
                    Prev
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    disabled={safeListPage >= totalListPages || loading}
                    onClick={() => (isServerPaginated ? onChangeServerPage!(safeListPage + 1) : setListPage((p) => p + 1))}
                  >
                    Next
                  </ActionButton>
                </div>
              </div>
            </div>
          )}

          {isServerPaginated && viewMode !== 'LIST' && totalListPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-xs text-[#475569] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <span>
                {tr('Halaman', 'Page')} <strong>{safeListPage}</strong> / {totalListPages} ({totalDisplayCount} total SPK · {tr('tampil', 'showing')} {listSorted.length})
              </span>
              <div className="flex items-center gap-1.5">
                <ActionButton variant="secondary" size="sm" disabled={safeListPage <= 1 || loading} onClick={() => onChangeServerPage!(safeListPage - 1)}>Prev</ActionButton>
                <ActionButton variant="secondary" size="sm" disabled={safeListPage >= totalListPages || loading} onClick={() => onChangeServerPage!(safeListPage + 1)}>Next</ActionButton>
              </div>
            </div>
          )}

          {/* DESKTOP CALENDAR VIEW */}
          {viewMode === 'CALENDAR' && (
            <div className="hidden rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-[18px] font-black capitalize tracking-[-0.025em] text-[#0F172A]">
                    {calMonthLabel}
                  </h2>
                  <p className="text-[11px] font-medium text-[#64748B]">
                    {tr('Dikelompokkan berdasarkan tanggal kejadian laporan SPK.', 'Grouped by reported incident date.')}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setCalMonth((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))
                    }
                  >
                    ‹ {tr('Bulan Lalu', 'Prev')}
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const n = new Date();
                      setCalMonth({ y: n.getFullYear(), m: n.getMonth() });
                    }}
                  >
                    {tr('Hari Ini', 'Today')}
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setCalMonth((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))
                    }
                  >
                    {tr('Berikutnya', 'Next')} ›
                  </ActionButton>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-xs font-extrabold text-[#475569]">
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                  <div key={d} className="py-1.5">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {calCells.map((cell) => {
                  const events = spkByDate.get(cell.iso) || [];
                  return (
                    <div
                      key={cell.iso}
                      className={`min-h-[96px] rounded-xl border p-1.5 ${
                        cell.inMonth ? 'border-[#E2E8F0] bg-white' : 'border-transparent bg-slate-50/70 opacity-60'
                      }`}
                    >
                      <p className="text-right text-[11px] font-bold text-[#64748B]">{cell.day}</p>
                      <div className="mt-1 space-y-1">
                        {events.slice(0, 3).map((ev) => {
                          const st = normalizeStage(ev.status);
                          const pill =
                            st === 'CLOSED'
                              ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                              : st === 'PENDING PART'
                                ? 'bg-amber-50 text-[#B45309] border-amber-200'
                                : st === 'IN PROGRESS'
                                  ? 'bg-purple-50 text-[#7C3AED] border-purple-200'
                                  : 'bg-sky-50 text-[#0284C7] border-sky-200';
                          return (
                            <button
                              key={`ev-${ev.id_spk}`}
                              type="button"
                              onClick={() => setDetailTarget({ item: ev, focus: 'ALL' })}
                              className={`block w-full truncate rounded-md border px-1.5 py-0.5 text-left text-[10.5px] font-bold ${pill}`}
                            >
                              #{ev.no_spk} {ev.equipment}
                            </button>
                          );
                        })}
                        {events.length > 3 && (
                          <p className="text-center text-[10px] font-bold text-[#64748B]">+{events.length - 3} lainnya</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* DESKTOP ADVANCED FILTER DRAWER */}
      <ModalDrawer
        open={advFilterOpen}
        onClose={() => setAdvFilterOpen(false)}
        mode="drawer"
        title={tr('Filter Lanjutan Manajemen SPK', 'Advanced Work Order Filters')}
      >
        <div className="space-y-4">
          {renderAdvancedFilterFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" onClick={() => { resetAllFilters(); setAdvFilterOpen(false); }}>
              Reset
            </ActionButton>
            <ActionButton onClick={() => setAdvFilterOpen(false)}>
              {tr('Terapkan', 'Apply')}
            </ActionButton>
          </div>
        </div>
      </ModalDrawer>

      {/* MOBILE FILTER BOTTOM SHEET */}
      <BottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title={tr('Filter & Urutan SPK', 'Work Order Filters & Sort')}
      >
        <div className="space-y-3 pb-2">
          {renderAdvancedFilterFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" size="lg" onClick={() => { resetAllFilters(); setMobileFilterOpen(false); }}>
              Reset
            </ActionButton>
            <ActionButton size="lg" onClick={() => setMobileFilterOpen(false)}>
              {tr('Terapkan', 'Apply')}
            </ActionButton>
          </div>
          <ActionButton fullWidth variant="secondary" loading={exporting} onClick={onExportExcel}>
            {tr('Export Excel (.xlsx)', 'Export Excel (.xlsx)')}
          </ActionButton>
        </div>
      </BottomSheet>

      {/* QUICK DETAIL DRAWER (7 SECTIONS + CEK PART FOCUS) */}
      <SpkDetailDrawer
        spk={detailTarget?.item ?? null}
        focusSection={detailTarget?.focus ?? 'ALL'}
        onClose={() => setDetailTarget(null)}
        canAssignSpk={canAssignSpk}
        canExecSpk={canExecSpk}
        onAssignSpk={onAssignSpk}
        onEditSpk={onEditSpk}
        allowDeleteSpk={allowDeleteSpk}
        onDeleteSpk={onDeleteSpk}
        onOpenPurchasingTab={onOpenPurchasingTab}
        spkNow={spkNow}
        formatWib={formatWib}
        getSpanMinutes={getSpanMinutes}
        getDowntimeMinutes={getDowntimeMinutes}
      />
    </div>
  );
}
