'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  ActionButton,
  BottomSheet,
  EmptyState,
  LoadingSkeleton,
  ModalDrawer,
  StatusBadge,
} from '@/components/ui';
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatLocaleTimeWib,
  formatPercent,
} from '@/lib/designSystem';
import type {
  RepeatWindowDays,
  SpkPeriodPreset,
  SpkScopeKey,
  TrendGranularity,
} from '@/lib/spkAnalytics';

type QuickFilterKey =
  | 'ALL'
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'PENDING_PART'
  | 'CLOSED'
  | 'UNASSIGNED'
  | 'GT_7D';

type SortKey = 'no_spk' | 'report_at' | 'equipment' | 'status' | 'downtime' | 'aging';

interface SpkDetailRow {
  id_spk: number;
  no_spk: number;
  tanggal: string;
  jam_kejadian: string;
  reportAtIso: string | null;
  departemen: string;
  shift: string;
  requester: string;
  grup_equipment: string;
  equipment: string;
  sub_equipment: string;
  kondisi_mesin_saat_lapor: string;
  conditionCategory: 'BREAKDOWN' | 'ABNORMAL' | 'MODIFICATION' | 'OTHER';
  masalah: string;
  action: string;
  failure_category?: string;
  root_cause?: string;
  sparepart_dipakai: string;
  teknisi: string | null;
  hasPic: boolean;
  status: 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED';
  isPendingPart: boolean;
  downtimeMin: number | null;
  agingMin: number | null;
  start_perbaikan: string | null;
  selesai_perbaikan: string | null;
  closed_at?: string | null;
  stop_at: string | null;
  ready_at: string | null;
}

interface MachineRankItem {
  equipment: string;
  spkCount: number;
  downtimeMin: number;
  contributionPct: number;
}

interface AgingBucketGroup {
  total: number;
  unassignedCount: number;
  pendingPartCount: number;
  avgAgeMin: number | null;
  avgWaitingPartMin?: number | null;
  oldest: { no_spk: number; equipment: string; ageMin: number; status: string } | null;
  buckets: Array<{
    key: 'LT_24H' | 'H24_72' | 'H72_168' | 'GTE_168H';
    labelId: string;
    labelEn: string;
    count: number;
    pct: number;
    tone: 'success' | 'yellow' | 'warning' | 'danger';
  }>;
}

interface TechPerfRow {
  name: string;
  section: string;
  assigned: number;
  individualCount: number;
  teamCount: number;
  completed: number;
  inProgress: number;
  pendingPart: number;
  open: number;
  completionRatePct: number;
  avgResponseMin: number | null;
  avgRepairMin: number | null;
  machinesCount: number;
  machines: string[];
}

interface RepeatBreakdownRow {
  machine: string;
  subEquipment: string;
  failureCategory: string;
  breakdownCount: number;
  repeatCount: number;
  totalDowntimeMin: number;
  lastBreakdownAt: string | null;
  history: Array<{
    id_spk: number;
    no_spk: number;
    tanggal: string;
    jam_kejadian: string;
    masalah: string;
    action: string;
    root_cause?: string;
    sparepart_dipakai: string;
    teknisi: string | null;
    status: string;
    downtimeMin: number | null;
  }>;
}

interface SpkAnalyticsPayload {
  period: {
    preset: SpkPeriodPreset;
    from: string;
    to: string;
    days: number;
    productionDayStart: string;
    asOfIso: string;
  };
  summary: {
    total: number;
    openTotal: number;
    open: number;
    inProgress: number;
    pendingPart: number;
    closed: number;
    unassignedInPeriod: number;
    completionRatePct: number | null;
    totalDowntimeMin: number;
    shiftDowntimeAllocation?: {
      shift1Min: number;
      shift2Min: number;
      shift3Min: number;
    };
    downtimeShiftMode?: 'ALL_SHIFTS' | 'ACTUAL_SHIFT_SLICE';
  };
  previousPeriod: {
    from: string;
    to: string;
    comparable: boolean;
    total: number | null;
    openTotal: number | null;
    closed: number | null;
    completionRatePct: number | null;
    totalDowntimeMin: number | null;
  };
  statusDistribution: Array<{
    key: 'CLOSED' | 'OPEN' | 'IN PROGRESS' | 'PENDING PART';
    labelId: string;
    labelEn: string;
    count: number;
    pct: number;
  }>;
  topMachines: {
    byDowntime: MachineRankItem[];
    byFrequency: MachineRankItem[];
    all: MachineRankItem[];
  };
  trend: {
    granularity: TrendGranularity;
    points: Array<{
      bucket: string;
      incoming: number;
      completed: number;
      netChange: number;
      backlog: number | null;
    }>;
    backlogAvailable: boolean;
    backlogNoteId: string;
    backlogNoteEn: string;
  };
  backlogAging: {
    all: AgingBucketGroup;
    open: AgingBucketGroup;
    pendingPart: AgingBucketGroup;
  };
  performance: {
    avgResponseMin: number | null;
    responseValidCount: number;
    avgRepairMin: number | null;
    repairValidCount: number;
    avgWaitingPartMin: number | null;
    waitingPartValidCount: number;
    avgCompletionMin: number | null;
    completionValidCount: number;
  };
  technicianPerformance: TechPerfRow[];
  repeatBreakdowns: {
    windowDays: RepeatWindowDays;
    rows: RepeatBreakdownRow[];
  };
  insights: Array<{
    id: string;
    tone: 'danger' | 'warning' | 'info';
    textId: string;
    textEn: string;
    actionType: 'MACHINE' | 'UNASSIGNED' | 'GT_7D' | 'PENDING_PART' | 'REPEAT';
    target?: string;
  }>;
  details: {
    rows: SpkDetailRow[];
    pagination: {
      page: number;
      pageSize: number;
      totalRows: number;
      totalPages: number;
    };
  };
  filterOptions: {
    departments: string[];
    equipmentGroups: string[];
    machines: string[];
    subEquipments: string[];
    technicians: string[];
    sections: string[];
  };
  meta: {
    canViewAllTechnicians: boolean;
  };
}

const FILTER_STORAGE_KEY = 'suqma_spk_analytics_filters_v1';

function todayProdYmd(): string {
  const now = Date.now();
  const prodStart = Math.floor((now - 3600000) / 86400000) * 86400000 + 3600000;
  return new Date(prodStart + 7 * 3600000).toISOString().slice(0, 10);
}

function firstOfMonthYmd(): string {
  return `${todayProdYmd().slice(0, 7)}-01`;
}

function formatShortDayMonth(ymd: string, lang: 'id' | 'en'): string {
  if (/^\d{4}-\d{2}$/.test(ymd)) {
    const dt = new Date(`${ymd}-01T08:00:00+07:00`);
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
      month: 'short',
      year: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(dt);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const dt = new Date(`${ymd}T08:00:00+07:00`);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(dt);
}

function formatRangeDdMmmYyyy(from: string, to: string, lang: 'id' | 'en'): string {
  if (!from || !to) return '—';
  if (from === to) return formatLocaleDate(`${from}T08:00:00+07:00`, lang);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  if (sameMonth) {
    const d1 = Number(from.slice(8, 10));
    const endFull = formatLocaleDate(`${to}T08:00:00+07:00`, lang);
    return `${d1} – ${endFull}`;
  }
  return `${formatShortDayMonth(from, lang)} – ${formatLocaleDate(`${to}T08:00:00+07:00`, lang)}`;
}

function formatMinCompact(
  mins: number | null | undefined,
  lang: 'id' | 'en',
  opts?: { showDays?: boolean; fallback?: string }
): string {
  const fb = opts?.fallback ?? '—';
  if (typeof mins !== 'number' || !Number.isFinite(mins) || mins < 0) return fb;
  const rounded = Math.round(mins);
  if (rounded < 60) return lang === 'en' ? `${rounded}m` : `${rounded} mnt`;

  if (opts?.showDays && rounded >= 1440) {
    const d = Math.floor(rounded / 1440);
    const rem = rounded % 1440;
    const h = Math.floor(rem / 60);
    const m = rem % 60;
    return lang === 'en'
      ? `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`
      : `${d}h ${String(h).padStart(2, '0')}j ${String(m).padStart(2, '0')}m`;
  }

  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return lang === 'en'
    ? `${h}h ${String(m).padStart(2, '0')}m`
    : `${h}j ${String(m).padStart(2, '0')}m`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function spkStatusPillClass(status: string): string {
  const s = status.trim().toUpperCase();
  if (s === 'CLOSED') return 'bg-emerald-50 text-[#059669] border-emerald-200';
  if (s === 'PENDING PART') return 'bg-sky-50 text-[#0284C7] border-sky-200';
  if (s === 'IN PROGRESS') return 'bg-purple-50 text-[#7C3AED] border-purple-200';
  return 'bg-amber-50 text-[#D97706] border-amber-200';
}

function conditionBadgeMeta(
  cat: SpkDetailRow['conditionCategory'],
  tr: (id: string, en: string) => string
): { label: string; cls: string } {
  if (cat === 'BREAKDOWN') {
    return { label: tr('Stop Total', 'Full Stop'), cls: 'bg-rose-50 text-[#DC2626] border-rose-200' };
  }
  if (cat === 'ABNORMAL') {
    return { label: 'Abnormal', cls: 'bg-amber-50 text-[#D97706] border-amber-200' };
  }
  if (cat === 'MODIFICATION') {
    return { label: tr('Support / Modif', 'Support / Mod'), cls: 'bg-slate-100 text-[#475569] border-slate-200' };
  }
  return { label: '—', cls: 'bg-slate-100 text-[#64748B] border-slate-200' };
}

export default function AnalisisSpkView({
  onOpenSpk,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
}) {
  const { lang, tr } = useAppPreferences();

  // Main & Advanced Filter States
  const [period, setPeriod] = useState<SpkPeriodPreset>('this_month');
  const [customFrom, setCustomFrom] = useState<string>(() => firstOfMonthYmd());
  const [customTo, setCustomTo] = useState<string>(() => todayProdYmd());
  const [scope, setScope] = useState<SpkScopeKey>('ALL');
  const [machine, setMachine] = useState<string>('');
  const [status, setStatus] = useState<string>('ALL');
  const [department, setDepartment] = useState<string>('');
  const [equipmentGroup, setEquipmentGroup] = useState<string>('');
  const [subEquipment, setSubEquipment] = useState<string>('');
  const [shift, setShift] = useState<string>('ALL');
  const [technician, setTechnician] = useState<string>('');
  const [condition, setCondition] = useState<string>('ALL');
  const [assigned, setAssigned] = useState<'ALL' | 'ASSIGNED' | 'UNASSIGNED'>('ALL');
  const [pendingPart, setPendingPart] = useState<'ALL' | 'YES' | 'NO'>('ALL');

  // Table & Chart Control States
  const [quickFilter, setQuickFilter] = useState<QuickFilterKey>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('no_spk');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [granularity, setGranularity] = useState<TrendGranularity>('daily');
  const [repeatDays, setRepeatDays] = useState<RepeatWindowDays>(30);

  // Interactive UI States
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(true);
  const [topMode, setTopMode] = useState<'DOWNTIME' | 'FREQUENCY' | 'CONTRIBUTION'>('DOWNTIME');
  const [agingMode, setAgingMode] = useState<'all' | 'open' | 'pendingPart'>('all');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [expandedSpkId, setExpandedSpkId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  // Technician table local filters
  const [techSearch, setTechSearch] = useState('');
  const [techSection, setTechSection] = useState('ALL');
  const [techSortKey, setTechSortKey] = useState<'assigned' | 'completed' | 'completionRatePct'>('assigned');
  const [techPage, setTechPage] = useState(1);
  const [expandedTechName, setExpandedTechName] = useState<string | null>(null);

  // Drawers
  const [drawerMachine, setDrawerMachine] = useState<MachineRankItem | null>(null);
  const [drawerTech, setDrawerTech] = useState<TechPerfRow | null>(null);
  const [drawerRepeat, setDrawerRepeat] = useState<RepeatBreakdownRow | null>(null);

  // Data state
  const [data, setData] = useState<SpkAnalyticsPayload | null>(null);
  const [error, setError] = useState<string>('');
  const [loadedKey, setLoadedKey] = useState<string>('');

  const restoredRef = useRef(false);
  const periodPopoverRef = useRef<HTMLDivElement | null>(null);
  const detailTableRef = useRef<HTMLDivElement | null>(null);
  const repeatSectionRef = useRef<HTMLDivElement | null>(null);

  // Restore saved filters asynchronously on mount
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const t = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
        if (!raw) return;
        const s = JSON.parse(raw) as Partial<{
          period: SpkPeriodPreset;
          customFrom: string;
          customTo: string;
          scope: SpkScopeKey;
          machine: string;
          status: string;
          department: string;
          equipmentGroup: string;
          subEquipment: string;
          shift: string;
          technician: string;
          condition: string;
          assigned: 'ALL' | 'ASSIGNED' | 'UNASSIGNED';
          pendingPart: 'ALL' | 'YES' | 'NO';
          quickFilter: QuickFilterKey;
        }>;
        if (s.period) setPeriod(s.period);
        if (s.customFrom) setCustomFrom(s.customFrom);
        if (s.customTo) setCustomTo(s.customTo);
        if (s.scope) setScope(s.scope);
        if (typeof s.machine === 'string') setMachine(s.machine);
        if (typeof s.status === 'string') setStatus(s.status);
        if (typeof s.department === 'string') setDepartment(s.department);
        if (typeof s.equipmentGroup === 'string') setEquipmentGroup(s.equipmentGroup);
        if (typeof s.subEquipment === 'string') setSubEquipment(s.subEquipment);
        if (typeof s.shift === 'string') setShift(s.shift);
        if (typeof s.technician === 'string') setTechnician(s.technician);
        if (typeof s.condition === 'string') setCondition(s.condition);
        if (s.assigned) setAssigned(s.assigned);
        if (s.pendingPart) setPendingPart(s.pendingPart);
        if (s.quickFilter) setQuickFilter(s.quickFilter);
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // Persist filters
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({
          period,
          customFrom,
          customTo,
          scope,
          machine,
          status,
          department,
          equipmentGroup,
          subEquipment,
          shift,
          technician,
          condition,
          assigned,
          pendingPart,
          quickFilter,
        })
      );
    } catch {
      // ignore
    }
  }, [
    period,
    customFrom,
    customTo,
    scope,
    machine,
    status,
    department,
    equipmentGroup,
    subEquipment,
    shift,
    technician,
    condition,
    assigned,
    pendingPart,
    quickFilter,
  ]);

  useEffect(() => {
    if (!periodMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (periodPopoverRef.current && !periodPopoverRef.current.contains(e.target as Node)) {
        setPeriodMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [periodMenuOpen]);

  const queryParams = useMemo(() => {
    const p = new URLSearchParams({
      period,
      scope,
      status,
      shift,
      condition,
      assigned,
      pendingPart,
      quickFilter,
      sortKey,
      sortDir,
      page: String(page),
      pageSize: String(pageSize),
      granularity,
      repeatDays: String(repeatDays),
    });
    if (period === 'custom') {
      p.set('from', customFrom);
      p.set('to', customTo);
    }
    if (machine) p.set('machine', machine);
    if (department) p.set('department', department);
    if (equipmentGroup) p.set('equipmentGroup', equipmentGroup);
    if (subEquipment) p.set('subEquipment', subEquipment);
    if (technician) p.set('technician', technician);
    if (search.trim()) p.set('search', search.trim());
    return p.toString();
  }, [
    period,
    customFrom,
    customTo,
    scope,
    machine,
    status,
    department,
    equipmentGroup,
    subEquipment,
    shift,
    technician,
    condition,
    assigned,
    pendingPart,
    quickFilter,
    search,
    sortKey,
    sortDir,
    page,
    pageSize,
    granularity,
    repeatDays,
  ]);

  const loading = loadedKey !== queryParams && !error;

  useEffect(() => {
    if (period === 'custom' && (!customFrom || !customTo || customTo < customFrom)) {
      return;
    }
    const controller = new AbortController();
    fetch(`/api/analytics/spk?${queryParams}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(String(body?.error || 'Gagal memuat analitik SPK.'));
        return body as SpkAnalyticsPayload;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData(payload);
        setError('');
        setLoadedKey(queryParams);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data.');
        setLoadedKey(queryParams);
      });
    return () => controller.abort();
  }, [queryParams, period, customFrom, customTo]);

  const resetAllFilters = useCallback(() => {
    setPeriod('this_month');
    setCustomFrom(firstOfMonthYmd());
    setCustomTo(todayProdYmd());
    setScope('ALL');
    setMachine('');
    setStatus('ALL');
    setDepartment('');
    setEquipmentGroup('');
    setSubEquipment('');
    setShift('ALL');
    setTechnician('');
    setCondition('ALL');
    setAssigned('ALL');
    setPendingPart('ALL');
    setQuickFilter('ALL');
    setSearch('');
    setPage(1);
    setPeriodMenuOpen(false);
    setError('');
  }, []);

  const advancedChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (department) chips.push({ key: 'dept', label: `Dept: ${department}`, clear: () => setDepartment('') });
    if (equipmentGroup) chips.push({ key: 'grp', label: `Grup: ${equipmentGroup}`, clear: () => setEquipmentGroup('') });
    if (subEquipment) chips.push({ key: 'sub', label: `Sub: ${subEquipment}`, clear: () => setSubEquipment('') });
    if (shift !== 'ALL') chips.push({ key: 'shift', label: `Shift ${shift}`, clear: () => setShift('ALL') });
    if (technician) chips.push({ key: 'tech', label: `PIC: ${technician}`, clear: () => setTechnician('') });
    if (condition !== 'ALL') chips.push({ key: 'cond', label: `Kondisi: ${condition}`, clear: () => setCondition('ALL') });
    if (assigned !== 'ALL') chips.push({ key: 'asgn', label: assigned === 'UNASSIGNED' ? 'Tanpa PIC' : 'Ada PIC', clear: () => setAssigned('ALL') });
    if (pendingPart !== 'ALL') chips.push({ key: 'pp', label: pendingPart === 'YES' ? 'Menunggu Part' : 'Tanpa Pending Part', clear: () => setPendingPart('ALL') });
    return chips;
  }, [department, equipmentGroup, subEquipment, shift, technician, condition, assigned, pendingPart]);

  const totalFilterBadge = useMemo(() => {
    let n = advancedChips.length;
    if (period !== 'this_month') n += 1;
    if (scope !== 'ALL') n += 1;
    if (machine) n += 1;
    if (status !== 'ALL') n += 1;
    return n;
  }, [advancedChips.length, period, scope, machine, status]);

  const periodOptions: Array<{ value: SpkPeriodPreset; label: string }> = [
    { value: 'today', label: tr('Hari Ini', 'Today') },
    { value: 'yesterday', label: tr('Kemarin', 'Yesterday') },
    { value: '7d', label: tr('7 Hari Terakhir', 'Last 7 Days') },
    { value: '30d', label: tr('30 Hari Terakhir', 'Last 30 Days') },
    { value: 'this_month', label: tr('Bulan Ini', 'This Month') },
    { value: 'last_month', label: tr('Bulan Lalu', 'Last Month') },
    { value: 'custom', label: tr('Rentang Kustom', 'Custom Date Range') },
  ];

  const periodTriggerLabel = data?.period
    ? formatRangeDdMmmYyyy(data.period.from, data.period.to, lang)
    : tr('Bulan Ini', 'This Month');

  const scrollToDetail = useCallback((nextQuick?: QuickFilterKey) => {
    if (nextQuick) {
      setQuickFilter(nextQuick);
      setPage(1);
    }
    detailTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // Top 5 list based on selected segmented tab
  const topMachineList = useMemo(() => {
    if (!data) return [];
    if (topMode === 'FREQUENCY') return data.topMachines.byFrequency;
    return data.topMachines.byDowntime;
  }, [data, topMode]);

  const topMaxVal = useMemo(() => {
    if (topMachineList.length === 0) return 1;
    if (topMode === 'FREQUENCY') return Math.max(1, topMachineList[0].spkCount);
    if (topMode === 'CONTRIBUTION') return 100;
    return Math.max(1, topMachineList[0].downtimeMin);
  }, [topMachineList, topMode]);

  // Trend SVG geometry
  const trendGeom = useMemo(() => {
    const pts = data?.trend.points || [];
    const W = 560;
    const H = 220;
    const padL = 34;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxY = Math.max(
      4,
      ...pts.map((p) => Math.max(p.incoming, p.completed, p.backlog ?? 0))
    );
    const niceMax = Math.ceil(maxY / 2) * 2;
    const stepX = pts.length > 1 ? plotW / (pts.length - 1) : 0;

    const mapped = pts.map((item, idx) => {
      const x = pts.length === 1 ? padL + plotW / 2 : padL + idx * stepX;
      const yInc = padT + plotH - (item.incoming / niceMax) * plotH;
      const yComp = padT + plotH - (item.completed / niceMax) * plotH;
      const yBacklog = item.backlog !== null ? padT + plotH - (item.backlog / niceMax) * plotH : null;
      return { x, yInc, yComp, yBacklog, item, idx };
    });

    const incPath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yInc.toFixed(1)}`)
      .join(' ');
    const compPath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yComp.toFixed(1)}`)
      .join(' ');

    const ticks = [0, Math.round(niceMax / 2), niceMax];
    const backlogSegs: string[] = [];
    let curB: string[] = [];
    for (const p of mapped) {
      if (p.yBacklog === null) {
        if (curB.length) { backlogSegs.push(curB.join(' ')); curB = []; }
      } else {
        curB.push(`${curB.length === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yBacklog.toFixed(1)}`);
      }
    }
    if (curB.length) backlogSegs.push(curB.join(' '));
    return { W, H, padL, padR, padT, padB, plotH, niceMax, ticks, mapped, incPath, compPath, backlogSegs };
  }, [data?.trend.points]);

  // Filtered technician performance
  const filteredTechs = useMemo(() => {
    const list = data?.technicianPerformance || [];
    const q = techSearch.trim().toLowerCase();
    return list
      .filter((t) => {
        if (techSection !== 'ALL' && t.section !== techSection) return false;
        if (q && !t.name.toLowerCase().includes(q) && !t.section.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b[techSortKey] - a[techSortKey] || a.name.localeCompare(b.name, 'id'));
  }, [data?.technicianPerformance, techSearch, techSection, techSortKey]);

  const TECH_PAGE_SIZE = 8;
  const totalTechPages = Math.max(1, Math.ceil(filteredTechs.length / TECH_PAGE_SIZE));
  const safeTechPage = Math.min(techPage, totalTechPages);
  const pagedTechs = filteredTechs.slice(
    (safeTechPage - 1) * TECH_PAGE_SIZE,
    safeTechPage * TECH_PAGE_SIZE
  );

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'equipment' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const res = await fetch(`/api/analytics/spk/export?${queryParams}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal mengekspor Excel.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SUQMA_SPK_Analytics_${data?.period.from || 'export'}_${data?.period.to || ''}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(tr('Gagal mengunduh file Excel.', 'Failed to download Excel file.'));
    } finally {
      setExporting(false);
    }
  }

  const activeAging = data?.backlogAging[agingMode] || null;
  const hoveredTrend = hoveredTrendIdx !== null ? trendGeom.mapped[hoveredTrendIdx] : null;

  // Stacked status bar segments (non-zero)
  const statusBarSegments = useMemo(() => {
    const dist = data?.statusDistribution || [];
    const colorMap: Record<string, string> = {
      CLOSED: 'bg-[#16A34A]',
      OPEN: 'bg-[#F59E0B]',
      'IN PROGRESS': 'bg-[#7C3AED]',
      'PENDING PART': 'bg-[#0284C7]',
    };
    const dotMap: Record<string, string> = {
      CLOSED: 'bg-[#16A34A]',
      OPEN: 'bg-[#F59E0B]',
      'IN PROGRESS': 'bg-[#7C3AED]',
      'PENDING PART': 'bg-[#0284C7]',
    };
    const qfMap: Record<string, QuickFilterKey> = {
      CLOSED: 'CLOSED',
      OPEN: 'OPEN',
      'IN PROGRESS': 'IN_PROGRESS',
      'PENDING PART': 'PENDING_PART',
    };
    return dist.map((d) => ({
      ...d,
      barCls: colorMap[d.key] || 'bg-slate-400',
      dotCls: dotMap[d.key] || 'bg-slate-400',
      quickKey: qfMap[d.key] || 'ALL',
    }));
  }, [data?.statusDistribution]);

  const renderAdvancedFields = () => (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">{tr('Departemen', 'Department')}</span>
        <select
          value={department}
          onChange={(e) => { setDepartment(e.target.value); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="">{tr('Semua Departemen', 'All Departments')}</option>
          {(data?.filterOptions.departments || []).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">{tr('Grup Equipment', 'Equipment Group')}</span>
        <select
          value={equipmentGroup}
          onChange={(e) => { setEquipmentGroup(e.target.value); setMachine(''); setSubEquipment(''); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="">{tr('Semua Grup', 'All Groups')}</option>
          {(data?.filterOptions.equipmentGroups || []).map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">Sub-Equipment</span>
        <select
          value={subEquipment}
          onChange={(e) => { setSubEquipment(e.target.value); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="">{tr('Semua Sub-Equipment', 'All Sub-Equipments')}</option>
          {(data?.filterOptions.subEquipments || []).slice(0, 120).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">Shift</span>
          <select
            value={shift}
            onChange={(e) => { setShift(e.target.value); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua Shift', 'All Shifts')}</option>
            <option value="1">Shift 1 (08–16)</option>
            <option value="2">Shift 2 (16–00)</option>
            <option value="3">Shift 3 (00–08)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('PIC Teknisi', 'PIC Technician')}</span>
          <select
            value={technician}
            onChange={(e) => { setTechnician(e.target.value); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
          >
            <option value="">{tr('Semua Teknisi', 'All Technicians')}</option>
            {(data?.filterOptions.technicians || []).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">{tr('Kondisi / Kategori Mesin', 'Machine Condition / Category')}</span>
        <select
          value={condition}
          onChange={(e) => { setCondition(e.target.value); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="ALL">{tr('Semua Kondisi', 'All Conditions')}</option>
          <option value="BREAKDOWN">Breakdown / Stop Total</option>
          <option value="ABNORMAL">Running Abnormal</option>
          <option value="MODIFICATION">Support / Modifikasi</option>
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('Penugasan PIC', 'Assignment')}</span>
          <select
            value={assigned}
            onChange={(e) => { setAssigned(e.target.value as 'ALL' | 'ASSIGNED' | 'UNASSIGNED'); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua', 'All')}</option>
            <option value="ASSIGNED">{tr('Sudah Ada PIC', 'Assigned')}</option>
            <option value="UNASSIGNED">{tr('Tanpa PIC', 'Unassigned')}</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">Pending Sparepart</span>
          <select
            value={pendingPart}
            onChange={(e) => { setPendingPart(e.target.value as 'ALL' | 'YES' | 'NO'); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua', 'All')}</option>
            <option value="YES">{tr('Ya (Menunggu Part)', 'Yes (Pending Part)')}</option>
            <option value="NO">{tr('Tidak', 'No')}</option>
          </select>
        </label>
      </div>
    </div>
  );

  return (
    <div className="space-y-3.5 overflow-x-clip">
      {/* ================================================================= */}
      {/* ROW 2 — COMPACT FILTER BAR (DESKTOP SINGLE ROW / MOBILE 2-COL)    */}
      {/* ================================================================= */}
      <div className="space-y-2">
        {/* Desktop Filter Bar Matching Reference */}
        <div className="hidden flex-wrap items-center gap-2.5 md:flex">
          {/* Date Range Popover */}
          <div ref={periodPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setPeriodMenuOpen((p) => !p)}
              className="inline-flex h-[40px] min-w-[205px] items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#94A3B8]"
            >
              <span className="flex items-center gap-2 truncate">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="17" rx="2" />
                  <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
                </svg>
                <span className="truncate">{periodTriggerLabel}</span>
              </span>
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true">
                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
              </svg>
            </button>

            {periodMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-[#E2E8F0] bg-white p-2 shadow-xl">
                <div className="space-y-0.5">
                  {periodOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setPeriod(opt.value);
                        setPage(1);
                        if (opt.value !== 'custom') setPeriodMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-bold transition ${
                        period === opt.value
                          ? 'bg-sky-50 text-[#0284C7]'
                          : 'text-[#334155] hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {period === opt.value && <span>✓</span>}
                    </button>
                  ))}
                </div>
                {period === 'custom' && (
                  <div className="mt-2 space-y-2 border-t border-[#E2E8F0] pt-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] font-bold text-[#475569]">
                        {tr('Dari', 'From')}
                        <input
                          type="date"
                          value={customFrom}
                          max={customTo || todayProdYmd()}
                          onChange={(e) => { setCustomFrom(e.target.value); setPage(1); }}
                          className="mt-0.5 w-full rounded-lg border border-[#CBD5E1] px-2 py-1.5 text-xs font-semibold text-[#0F172A]"
                        />
                      </label>
                      <label className="text-[11px] font-bold text-[#475569]">
                        {tr('Sampai', 'To')}
                        <input
                          type="date"
                          value={customTo}
                          min={customFrom}
                          max={todayProdYmd()}
                          onChange={(e) => { setCustomTo(e.target.value); setPage(1); }}
                          className="mt-0.5 w-full rounded-lg border border-[#CBD5E1] px-2 py-1.5 text-xs font-semibold text-[#0F172A]"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPeriodMenuOpen(false)}
                      className="w-full rounded-lg bg-[#0284C7] py-1.5 text-xs font-bold text-white hover:bg-[#0369A1]"
                    >
                      {tr('Terapkan', 'Apply')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scope */}
          <div className="flex h-[40px] min-w-[155px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
            </svg>
            <select
              aria-label={tr('Cakupan Aset', 'Asset Scope')}
              value={scope}
              onChange={(e) => { setScope(e.target.value as SpkScopeKey); setEquipmentGroup(''); setMachine(''); setSubEquipment(''); setPage(1); }}
              className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="ALL">{tr('Semua Aset', 'All Assets')}</option>
              <option value="PRODUCTION">{tr('Produksi', 'Production')}</option>
              <option value="UTILITY">{tr('Utility & Kelistrikan', 'Utility & Electrical')}</option>
            </select>
          </div>

          {/* Machine */}
          <div className="flex h-[40px] min-w-[165px] max-w-[220px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z" />
            </svg>
            <select
              aria-label={tr('Mesin', 'Machine')}
              value={machine}
              onChange={(e) => { setMachine(e.target.value); setSubEquipment(''); setPage(1); }}
              className="h-full w-full cursor-pointer truncate bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="">{tr('Semua Mesin', 'All Machines')}</option>
              {(data?.filterOptions.machines || []).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {/* Status */}
          <div className="flex h-[40px] min-w-[155px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            <select
              aria-label={tr('Status SPK', 'Work Order Status')}
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
              className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="ALL">{tr('Semua Status', 'All Statuses')}</option>
              <option value="OPEN">Open</option>
              <option value="IN PROGRESS">In Progress</option>
              <option value="PENDING PART">Pending Part</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>

          {/* Advanced Filter Drawer Trigger */}
          <button
            type="button"
            onClick={() => setAdvancedOpen(true)}
            className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#0284C7] hover:text-[#0284C7]"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" d="M4 7h16M4 17h16" />
              <circle cx="9" cy="7" r="2" fill="white" />
              <circle cx="15" cy="17" r="2" fill="white" />
            </svg>
            <span>{tr('Filter Lanjutan', 'More Filters')}</span>
            {advancedChips.length > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-extrabold text-white">
                {advancedChips.length}
              </span>
            )}
          </button>

          <span className="h-6 w-px bg-[#CBD5E1]" aria-hidden="true" />

          {/* Reset Button */}
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white px-4 text-[13px] font-bold text-[#0284C7] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:bg-sky-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5" />
            </svg>
            <span>{tr('Reset', 'Reset')}</span>
          </button>
        </div>

        {/* Mobile 2-Control Filter Bar */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="flex min-h-[42px] flex-1 items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#0F172A] shadow-xs"
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-[#0284C7]" aria-hidden="true">
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
              </svg>
              <span className="truncate">{periodTriggerLabel}</span>
            </span>
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true">
              <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white px-4 text-[13px] font-bold text-[#0284C7] shadow-xs"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" d="M4 7h16M4 17h16" />
              <circle cx="9" cy="7" r="2" fill="white" />
              <circle cx="15" cy="17" r="2" fill="white" />
            </svg>
            <span>Filter</span>
            {totalFilterBadge > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-extrabold text-white">
                {totalFilterBadge}
              </span>
            )}
          </button>
        </div>

        {/* Active Advanced Filter Chips & Production Day Info */}
        <div className="flex flex-wrap items-center gap-2 px-0.5 text-[11.5px] font-medium text-[#64748B]">
          <span>
            {tr('Hari produksi mulai', 'Production day starts')}{' '}
            <strong className="font-bold text-[#334155]">08:00 WIB</strong>
          </span>
          {data?.period && (
            <span>
              · {tr('Periode', 'Period')}:{' '}
              <strong className="font-bold text-[#334155]">
                {formatRangeDdMmmYyyy(data.period.from, data.period.to, lang)}
              </strong>
            </span>
          )}
          {advancedChips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => { c.clear(); setPage(1); }}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0284C7] hover:bg-sky-100"
            >
              <span>{c.label}</span>
              <span>×</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-[#DC2626]">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3">
          <LoadingSkeleton variant="kpi" count={4} />
          <LoadingSkeleton variant="card" count={2} />
        </div>
      ) : data ? (
        <>
          {/* =============================================================== */}
          {/* ROW 3 — FOUR PRIMARY KPI CARDS (DESKTOP 4-COL / MOBILE 2x2)     */}
          {/* =============================================================== */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {/* CARD 1: TOTAL SPK */}
            <button
              type="button"
              onClick={() => scrollToDetail('ALL')}
              title={tr(
                'Total tiket SPK Corrective yang dilaporkan pada periode terpilih (hari produksi 08:00 WIB).',
                'Total corrective work orders reported in the selected period (production day 08:00 WIB).'
              )}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-sky-300"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0284C7]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <rect x="5" y="4" width="14" height="17" rx="2" />
                  <path strokeLinecap="round" d="M9 4V3h6v1M9 10h6M9 14h4" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[12.5px] font-semibold text-[#475569]">
                    {tr('Total SPK', 'Total Work Orders')}
                  </span>
                  {data.previousPeriod.comparable && data.previousPeriod.total !== null && (
                    <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-[#475569] xl:inline">
                      {data.summary.total - data.previousPeriod.total >= 0 ? '+' : ''}
                      {data.summary.total - data.previousPeriod.total}
                    </span>
                  )}
                </div>
                <p className="suqma-kpi-num mt-0.5 text-[28px] font-black leading-tight text-[#0F172A] sm:text-[32px]">
                  {formatLocaleNumber(data.summary.total, lang)}
                </p>
              </div>
            </button>

            {/* CARD 2: BELUM SELESAI */}
            <button
              type="button"
              onClick={() => scrollToDetail('OPEN')}
              title={tr(
                'Total SPK dalam periode terpilih yang berstatus Open, In Progress, atau Pending Part (saling eksklusif).',
                'Total work orders in selected period with Open, In Progress, or Pending Part status.'
              )}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-amber-300"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 2" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('Belum Selesai', 'Open Work Orders')}
                </span>
                <p className="suqma-kpi-num mt-0.5 text-[28px] font-black leading-tight text-[#0F172A] sm:text-[32px]">
                  {formatLocaleNumber(data.summary.openTotal, lang)}
                </p>
                <p className="truncate text-[10.5px] font-medium text-[#64748B]">
                  {data.summary.open} Open · {data.summary.inProgress} Prog · {data.summary.pendingPart} Part
                </p>
              </div>
            </button>

            {/* CARD 3: SELESAI + COMPLETION RATE */}
            <button
              type="button"
              onClick={() => scrollToDetail('CLOSED')}
              title={tr(
                'Completion Rate = Total SPK Closed ÷ Total SPK periode yang sama × 100%.',
                'Completion Rate = Total Closed SPK ÷ Total SPK in same period × 100%.'
              )}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-emerald-300"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#059669]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="m8.5 12.2 2.3 2.3 4.7-4.8" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('Selesai', 'Completed')}
                </span>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="suqma-kpi-num text-[28px] font-black leading-tight text-[#0F172A] sm:text-[32px]">
                    {formatLocaleNumber(data.summary.closed, lang)}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="suqma-kpi-num text-[18px] font-black text-[#059669] sm:text-[21px]">
                    {formatPercent(data.summary.completionRatePct, lang, 1, '—')}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                  <div
                    style={{ width: `${Math.min(100, data.summary.completionRatePct ?? 0)}%` }}
                    className="h-full rounded-full bg-[#059669]"
                  />
                </div>
              </div>
            </button>

            {/* CARD 4: TOTAL DOWNTIME */}
            <div
              title={tr(
                'Akumulasi downtime mesin (stop_at hingga ready_at, interval tumpang tindih digabungkan & lintas shift dipotong sesuai waktu aktual shift).',
                'Accumulated machine downtime (stop_at to ready_at, overlapping intervals merged & cross-shift intervals sliced by actual shift time).'
              )}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#7C3AED]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <circle cx="12" cy="13" r="7.5" />
                  <path strokeLinecap="round" d="M12 9v4l2.5 1.5M9.5 3h5" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('Downtime', 'Total Downtime')}
                </span>
                <p className="suqma-kpi-num mt-0.5 truncate text-[24px] font-black leading-tight text-[#0F172A] sm:text-[29px]">
                  {formatMinCompact(data.summary.totalDowntimeMin, lang, { fallback: '0 mnt' })}
                </p>
                <p className="truncate text-[10.5px] font-medium text-[#64748B]">
                  {shift !== 'ALL'
                    ? `${formatLocaleNumber(data.summary.totalDowntimeMin, lang)} ${tr('mnt · alokasi aktual Shift', 'mins · actual Shift')} ${shift}`
                    : data.summary.shiftDowntimeAllocation
                      ? `S1 ${formatMinCompact(data.summary.shiftDowntimeAllocation.shift1Min, lang, { fallback: '0m' })} · S2 ${formatMinCompact(data.summary.shiftDowntimeAllocation.shift2Min, lang, { fallback: '0m' })} · S3 ${formatMinCompact(data.summary.shiftDowntimeAllocation.shift3Min, lang, { fallback: '0m' })}`
                      : `${formatLocaleNumber(data.summary.totalDowntimeMin, lang)} ${tr('menit total', 'total mins')}`}
                </p>
              </div>
            </div>
          </div>

          {/* =============================================================== */}
          {/* DYNAMIC MAINTENANCE INSIGHTS (COLLAPSIBLE, MAX 5 DETERMINISTIC) */}
          {/* =============================================================== */}
          {data.insights.length > 0 && (
            <div className="rounded-2xl border border-[#D7E8FA] bg-[#F3F8FE] px-4 py-2.5">
              <button
                type="button"
                onClick={() => setInsightsOpen((p) => !p)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-2 text-xs font-extrabold text-[#0369A1]">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0284C7] text-[10px] text-white">
                    i
                  </span>
                  <span>
                    {tr('Maintenance Insights', 'Maintenance Insights')} ({data.insights.length})
                  </span>
                </span>
                <span className="text-xs font-bold text-[#0284C7]">{insightsOpen ? '▴' : '▾'}</span>
              </button>
              {insightsOpen && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {data.insights.map((ins) => {
                    const cls =
                      ins.tone === 'danger'
                        ? 'border-rose-200 bg-rose-50 text-[#991B1B] hover:bg-rose-100'
                        : ins.tone === 'warning'
                          ? 'border-amber-200 bg-amber-50 text-[#92400E] hover:bg-amber-100'
                          : 'border-sky-200 bg-white text-[#0C4A6E] hover:bg-sky-50';
                    return (
                      <button
                        key={ins.id}
                        type="button"
                        onClick={() => {
                          if (ins.actionType === 'UNASSIGNED') scrollToDetail('UNASSIGNED');
                          else if (ins.actionType === 'GT_7D') scrollToDetail('GT_7D');
                          else if (ins.actionType === 'PENDING_PART') scrollToDetail('PENDING_PART');
                          else if (ins.actionType === 'REPEAT') {
                            repeatSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                          } else if (ins.actionType === 'MACHINE' && ins.target) {
                            const found = data.topMachines.all.find((m) => m.equipment === ins.target);
                            if (found) setDrawerMachine(found);
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-left text-[11.5px] font-bold transition ${cls}`}
                      >
                        {lang === 'en' ? ins.textEn : ins.textId} →
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* ROW 4 — STATUS SPK (40%) & DOWNTIME TERTINGGI (60%)             */}
          {/* =============================================================== */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* LEFT 40% (5 cols): STATUS SPK */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
              <div>
                <div className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-4 w-4 text-[#0284C7]" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
                  </svg>
                  <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                    {tr('Status SPK', 'Work Order Status')}
                  </h2>
                </div>

                {data.summary.total === 0 ? (
                  <p className="mt-6 text-center text-xs font-medium text-[#64748B]">
                    {tr('Tidak ada SPK pada periode terpilih.', 'No work orders in selected period.')}
                  </p>
                ) : (
                  <>
                    {/* Horizontal Stacked Bar Matching Reference */}
                    <div className="mt-4 flex h-9 w-full overflow-hidden rounded-xl bg-slate-100 text-[13px] font-black text-white">
                      {statusBarSegments
                        .filter((seg) => seg.count > 0)
                        .map((seg) => (
                          <button
                            key={seg.key}
                            type="button"
                            onClick={() => scrollToDetail(seg.quickKey)}
                            style={{ width: `${seg.pct}%` }}
                            title={`${lang === 'en' ? seg.labelEn : seg.labelId}: ${seg.count} (${seg.pct}%)`}
                            className={`flex items-center justify-center transition hover:opacity-90 ${seg.barCls}`}
                          >
                            {seg.pct >= 10 ? `${Math.round(seg.pct)}%` : ''}
                          </button>
                        ))}
                    </div>

                    {/* Legend List (Clickable to Filter) */}
                    <div className="mt-4 divide-y divide-[#E2E8F0]">
                      {statusBarSegments
                        .filter((seg) => seg.count > 0 || seg.key !== 'IN PROGRESS')
                        .map((seg) => (
                          <button
                            key={seg.key}
                            type="button"
                            onClick={() => scrollToDetail(seg.quickKey)}
                            className="flex w-full items-center justify-between py-2 text-left text-[13px] transition hover:bg-slate-50"
                          >
                            <span className="inline-flex items-center gap-2.5 font-bold text-[#0F172A]">
                              <span className={`h-3 w-3 rounded-[4px] ${seg.dotCls}`} />
                              <span>{lang === 'en' ? seg.labelEn : seg.labelId}</span>
                            </span>
                            <span className="flex items-center gap-3 tabular-nums">
                              <span className="font-extrabold text-[#0F172A]">{seg.count}</span>
                              <span className="w-12 text-right text-xs font-semibold text-[#64748B]">
                                {formatPercent(seg.pct, lang, 1, '0%')}
                              </span>
                            </span>
                          </button>
                        ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* RIGHT 60% (7 cols): DOWNTIME TERTINGGI / TOP 5 MACHINES */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 text-[#0284C7]" aria-hidden="true">
                      <rect x="4" y="13" width="3.5" height="7" rx="1" />
                      <rect x="10.25" y="8" width="3.5" height="12" rx="1" />
                      <rect x="16.5" y="4" width="3.5" height="16" rx="1" />
                    </svg>
                    <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                      {tr('Downtime Tertinggi', 'Top 5 Machines')}
                    </h2>
                  </div>

                  {/* Segmented Control: [ Durasi | Jumlah SPK | % ] */}
                  <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11.5px] font-bold">
                    {(
                      [
                        ['DOWNTIME', tr('Durasi', 'Downtime')],
                        ['FREQUENCY', tr('Jumlah SPK', 'SPK Freq')],
                        ['CONTRIBUTION', '%'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setTopMode(k)}
                        className={`rounded-full px-3 py-1 transition ${
                          topMode === k
                            ? 'bg-[#0284C7] text-white shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {topMachineList.length === 0 ? (
                  <div className="mt-6">
                    <EmptyState
                      title={tr('Belum ada data mesin pada filter ini', 'No machine data for this filter')}
                    />
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {topMachineList.map((m, idx) => {
                      const val =
                        topMode === 'FREQUENCY'
                          ? m.spkCount
                          : topMode === 'CONTRIBUTION'
                            ? m.contributionPct
                            : m.downtimeMin;
                      const pctW = Math.max(6, Math.min(100, (val / topMaxVal) * 100));
                      return (
                        <button
                          key={m.equipment}
                          type="button"
                          onClick={() => setDrawerMachine(m)}
                          className="group grid w-full grid-cols-12 items-center gap-2 text-left"
                        >
                          <span className="col-span-4 truncate text-[13.5px] font-black tracking-tight text-[#0F172A] group-hover:text-[#0284C7] group-hover:underline">
                            {m.equipment}
                          </span>
                          <div className="col-span-4 h-3.5 overflow-hidden rounded-[5px] bg-[#E8F1FA] sm:col-span-4">
                            <div
                              style={{ width: `${pctW}%` }}
                              className={`h-full rounded-[5px] ${
                                idx === 0
                                  ? 'bg-gradient-to-r from-[#0284C7] to-[#2563EB]'
                                  : 'bg-[#2196F3]'
                              }`}
                            />
                          </div>
                          <span className="col-span-4 flex items-center justify-end gap-2 text-[13px] tabular-nums">
                            <span className="font-semibold text-[#475569]">
                              {m.spkCount} SPK
                            </span>
                            <span className="text-slate-300">|</span>
                            <span className="min-w-[60px] text-right font-extrabold text-[#0F172A]">
                              {topMode === 'CONTRIBUTION'
                                ? formatPercent(m.contributionPct, lang, 1, '0%')
                                : formatMinCompact(m.downtimeMin, lang, { fallback: '0 mnt' })}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dynamic Insight */}
              {topMachineList[0] && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#D7E8FA] bg-[#EDF5FD] px-3 py-2 text-[12px] font-medium text-[#1E3A5F]">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#0284C7] text-[10px] font-extrabold text-[#0284C7]">
                    i
                  </span>
                  <span>
                    {topMode === 'FREQUENCY' ? (
                      <>
                        <strong className="font-extrabold text-[#0369A1]">
                          {topMachineList[0].equipment}
                        </strong>{' '}
                        {tr(
                          `mencatat ${topMachineList[0].spkCount} tiket SPK (frekuensi tertinggi).`,
                          `recorded ${topMachineList[0].spkCount} work orders (highest frequency).`
                        )}
                      </>
                    ) : (
                      <>
                        <strong className="font-extrabold text-[#0369A1]">
                          {topMachineList[0].equipment}
                        </strong>{' '}
                        {tr('menyumbang', 'contributes')}{' '}
                        <strong className="font-extrabold text-[#0284C7]">
                          {formatPercent(topMachineList[0].contributionPct, lang, 1, '0%')}
                        </strong>{' '}
                        {tr('total downtime.', 'of total downtime.')}
                      </>
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* =============================================================== */}
          {/* ROW 5 — WORK ORDER TREND & BACKLOG AGING                        */}
          {/* =============================================================== */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* LEFT: WORK ORDER TREND */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[17.5px] font-black tracking-[-0.025em] text-[#0F172A]">
                      {tr('Tren Work Order', 'Work Order Trend')}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#475569]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#0284C7]" />
                        {tr('SPK Masuk', 'Incoming')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" />
                        {tr('Selesai Perbaikan', 'Completed')}
                      </span>
                      <span
                        title={lang === 'en' ? data.trend.backlogNoteEn : data.trend.backlogNoteId}
                        className="inline-flex cursor-help items-center gap-1 text-[#94A3B8]"
                      >
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
                        {data.trend.backlogAvailable ? tr('Backlog Aktif', 'Outstanding Backlog') : 'Backlog: N/A ⓘ'}
                      </span>
                    </div>
                  </div>

                  <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11px] font-bold">
                    {(
                      [
                        ['daily', tr('Harian', 'Daily')],
                        ['weekly', tr('Mingguan', 'Weekly')],
                        ['monthly', tr('Bulanan', 'Monthly')],
                      ] as const
                    ).map(([g, lbl]) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGranularity(g)}
                        className={`rounded-full px-2.5 py-1 transition ${
                          granularity === g
                            ? 'bg-[#0284C7] text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {trendGeom.mapped.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#64748B]">
                    {tr('Belum ada data tren pada periode ini.', 'No trend data in this period.')}
                  </p>
                ) : (
                  <div className="mt-2">
                    <svg
                      viewBox={`0 0 ${trendGeom.W} ${trendGeom.H}`}
                      className="h-[210px] w-full overflow-visible"
                      role="img"
                      aria-label="Work Order Trend"
                      onMouseLeave={() => setHoveredTrendIdx(null)}
                    >
                      {trendGeom.ticks.map((t) => {
                        const y = trendGeom.padT + trendGeom.plotH - (t / trendGeom.niceMax) * trendGeom.plotH;
                        return (
                          <g key={t}>
                            <line
                              x1={trendGeom.padL}
                              x2={trendGeom.W - trendGeom.padR}
                              y1={y}
                              y2={y}
                              stroke="#E2E8F0"
                              strokeDasharray="3 3"
                            />
                            <text x={trendGeom.padL - 8} y={y + 3.5} textAnchor="end" className="fill-[#64748B] text-[10px] font-semibold">
                              {t}
                            </text>
                          </g>
                        );
                      })}
                      <path d={trendGeom.incPath} fill="none" stroke="#0284C7" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                      <path d={trendGeom.compPath} fill="none" stroke="#059669" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                      {trendGeom.backlogSegs.map((seg, bi) => (
                        <path key={`bl-${bi}`} d={seg} fill="none" stroke="#F59E0B" strokeWidth="2.2" strokeDasharray="4 3" strokeLinecap="round" strokeLinejoin="round" />
                      ))}

                      {trendGeom.mapped.map((pt) => {
                        const total = trendGeom.mapped.length;
                        const step = total <= 7 ? 1 : Math.ceil(total / 6);
                        const showLbl = pt.idx === 0 || pt.idx === total - 1 || pt.idx % step === 0;
                        const isHov = hoveredTrendIdx === pt.idx;
                        return (
                          <g key={pt.item.bucket}>
                            <circle cx={pt.x} cy={pt.yInc} r={isHov ? 4.5 : 2.8} fill="#FFFFFF" stroke="#0284C7" strokeWidth="2" />
                            <circle cx={pt.x} cy={pt.yComp} r={isHov ? 4.5 : 2.8} fill="#FFFFFF" stroke="#059669" strokeWidth="2" />
                            {pt.yBacklog !== null && (
                              <circle cx={pt.x} cy={pt.yBacklog} r={isHov ? 4.5 : 2.8} fill="#FFFFFF" stroke="#F59E0B" strokeWidth="2" />
                            )}
                            {showLbl && (
                              <text x={pt.x} y={trendGeom.H - 6} textAnchor="middle" className="fill-[#64748B] text-[10px] font-semibold">
                                {formatShortDayMonth(pt.item.bucket, lang)}
                              </text>
                            )}
                            <rect
                              x={pt.x - 14}
                              y={trendGeom.padT}
                              width={28}
                              height={trendGeom.plotH}
                              fill="transparent"
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredTrendIdx(pt.idx)}
                              onClick={() => setHoveredTrendIdx((p) => (p === pt.idx ? null : pt.idx))}
                            />
                          </g>
                        );
                      })}
                    </svg>

                    {hoveredTrend && (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-1.5 text-[11.5px] font-bold">
                        <span className="text-[#0F172A]">{formatShortDayMonth(hoveredTrend.item.bucket, lang)}</span>
                        <span className="text-[#0284C7]">Masuk: {hoveredTrend.item.incoming}</span>
                        <span className="text-[#059669]">Selesai: {hoveredTrend.item.completed}</span>
                        <span className="text-[#475569]">
                          Net: {hoveredTrend.item.netChange >= 0 ? `+${hoveredTrend.item.netChange}` : hoveredTrend.item.netChange}
                        </span>
                        <span className="text-[#D97706]">Backlog: {hoveredTrend.item.backlog !== null ? hoveredTrend.item.backlog : 'N/A'}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 text-[10.5px] text-[#64748B]">
                {lang === 'en' ? data.trend.backlogNoteEn : data.trend.backlogNoteId}
              </p>
            </div>

            {/* RIGHT: BACKLOG AGING */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[17.5px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Backlog Aging', 'Backlog Aging')}
                  </h2>
                  <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[10.5px] font-bold">
                    {(
                      [
                        ['all', tr('Semua', 'All')],
                        ['open', 'Open'],
                        ['pendingPart', 'Pending Part'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setAgingMode(k)}
                        className={`rounded-full px-2.5 py-1 transition ${
                          agingMode === k
                            ? 'bg-[#0284C7] text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {activeAging && (
                  <>
                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#F5F7FA] p-2.5 text-center text-xs">
                      <div>
                        <p className="text-[10.5px] font-semibold text-[#64748B]">Outstanding</p>
                        <p className="text-base font-extrabold text-[#0F172A]">{activeAging.total}</p>
                      </div>
                      <div>
                        <p className="text-[10.5px] font-semibold text-[#64748B]">{tr('Tanpa PIC', 'Unassigned')}</p>
                        <p className="text-base font-extrabold text-[#DC2626]">{activeAging.unassignedCount}</p>
                      </div>
                      <div>
                        <p className="text-[10.5px] font-semibold text-[#64748B]">{tr('Rata-rata Umur', 'Avg Age')}</p>
                        <p className="text-sm font-extrabold text-[#0F172A]">
                          {formatMinCompact(activeAging.avgAgeMin, lang, { showDays: true, fallback: '—' })}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2.5">
                      {activeAging.buckets.map((b) => {
                        const barCls =
                          b.tone === 'success'
                            ? 'bg-[#059669]'
                            : b.tone === 'yellow'
                              ? 'bg-[#EAB308]'
                              : b.tone === 'warning'
                                ? 'bg-[#F97316]'
                                : 'bg-[#DC2626]';
                        return (
                          <button
                            key={b.key}
                            type="button"
                            onClick={() => scrollToDetail(b.key === 'GTE_168H' ? 'GT_7D' : 'OPEN')}
                            className="block w-full text-left"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#334155]">
                                {lang === 'en' ? b.labelEn : b.labelId}
                              </span>
                              <span className="font-extrabold tabular-nums text-[#0F172A]">
                                {b.count}{' '}
                                <span className="font-semibold text-[#64748B]">({b.pct}%)</span>
                              </span>
                            </div>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div style={{ width: `${Math.max(b.count > 0 ? 4 : 0, b.pct)}%` }} className={`h-full rounded-full ${barCls}`} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {activeAging?.oldest && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11.5px]">
                  <span className="truncate font-semibold text-[#991B1B]">
                    {tr('Tertua', 'Oldest')}:{' '}
                    <strong>#{activeAging.oldest.no_spk} {activeAging.oldest.equipment}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenSpk(String(activeAging.oldest!.no_spk), activeAging.oldest!.equipment)}
                    className="shrink-0 font-extrabold text-[#DC2626] hover:underline"
                  >
                    {formatMinCompact(activeAging.oldest.ageMin, lang, { showDays: true })} ›
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* =============================================================== */}
          {/* ROW 6 — RESPONSE TIME & MAINTENANCE PERFORMANCE (4 CARDS)       */}
          {/* =============================================================== */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-[11.5px] font-bold text-[#475569]">
                {tr('Avg Response Time', 'Average Response Time')}
              </p>
              <p className="suqma-kpi-num mt-1 text-xl font-extrabold text-[#0F172A]">
                {formatMinCompact(data.performance.avgResponseMin, lang, { showDays: true, fallback: 'N/A' })}
              </p>
              <p className="mt-1 text-[10.5px] text-[#64748B]">
                {data.performance.responseValidCount} {tr('tiket valid (lapor → mulai)', 'valid tickets (report → start)')}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-[11.5px] font-bold text-[#475569]">
                {tr('Avg Repair Time', 'Average Repair Time')}
              </p>
              <p className="suqma-kpi-num mt-1 text-xl font-extrabold text-[#0F172A]">
                {formatMinCompact(data.performance.avgRepairMin, lang, { showDays: true, fallback: 'N/A' })}
              </p>
              <p className="mt-1 text-[10.5px] text-[#64748B]">
                {data.performance.repairValidCount} {tr('tiket valid (mulai → selesai)', 'valid tickets (start → finish)')}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-[11.5px] font-bold text-[#475569]">
                {tr('Avg Waiting Part Time', 'Average Waiting Part Time')}
              </p>
              <p className={`suqma-kpi-num mt-1 text-xl font-extrabold ${data.performance.avgWaitingPartMin !== null ? 'text-[#0F172A]' : 'text-[#64748B]'}`}>
                {formatMinCompact(data.performance.avgWaitingPartMin, lang, { showDays: true, fallback: 'N/A' })}
              </p>
              <p className="mt-1 text-[10.5px] text-[#64748B]">
                {data.performance.waitingPartValidCount > 0
                  ? `${data.performance.waitingPartValidCount} ${tr('tiket valid (riwayat Pending Part)', 'valid tickets (Pending Part log)')}`
                  : tr('Aktif — menunggu transisi Pending Part baru', 'Active — awaiting new Pending Part transitions')}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-[11.5px] font-bold text-[#475569]">
                {tr('Avg Completion Time', 'Average Completion Time')}
              </p>
              <p className={`suqma-kpi-num mt-1 text-xl font-extrabold ${data.performance.avgCompletionMin !== null ? 'text-[#0F172A]' : 'text-[#64748B]'}`}>
                {formatMinCompact(data.performance.avgCompletionMin, lang, { showDays: true, fallback: 'N/A' })}
              </p>
              <p className="mt-1 text-[10.5px] text-[#64748B]">
                {data.performance.completionValidCount > 0
                  ? `${data.performance.completionValidCount} ${tr('tiket valid (lapor → closed)', 'valid tickets (report → closed)')}`
                  : tr('Aktif — otomatis tercatat saat SPK ditutup', 'Active — logged automatically when SPK closes')}
              </p>
            </div>
          </div>

          {/* =============================================================== */}
          {/* ROW 7 — TECHNICIAN PERFORMANCE & REPEAT BREAKDOWN ANALYSIS      */}
          {/* =============================================================== */}
          <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
            {/* TECHNICIAN PERFORMANCE */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[17.5px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Performa Teknisi', 'Technician Performance')}
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    {tr(
                      'Keterlibatan per teknisi (SPK tim dihitung 1 keterlibatan per orang, bukan penjumlahan total SPK pabrik).',
                      'Per-technician involvement (team WOs count once per member, not summed as company total).'
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="search"
                    value={techSearch}
                    onChange={(e) => { setTechSearch(e.target.value); setTechPage(1); }}
                    placeholder={tr('Cari teknisi...', 'Search tech...')}
                    className="min-h-[34px] w-36 rounded-lg border border-[#CBD5E1] px-2.5 text-xs"
                  />
                  <select
                    value={techSection}
                    onChange={(e) => { setTechSection(e.target.value); setTechPage(1); }}
                    className="min-h-[34px] rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-bold"
                  >
                    <option value="ALL">{tr('Semua Seksi', 'All Sections')}</option>
                    {data.filterOptions.sections.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {pagedTechs.length === 0 ? (
                <div className="mt-4">
                  <EmptyState title={tr('Belum ada data penugasan teknisi pada periode ini', 'No technician assignment data in this period')} />
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="mt-3 hidden overflow-x-auto rounded-xl border border-[#E2E8F0] md:block">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead className="border-b border-[#E2E8F0] bg-[#EEF2F6]">
                        <tr>
                          <th className="px-3 py-2 font-bold text-[#334155]">{tr('Teknisi', 'Technician')}</th>
                          <th className="px-2.5 py-2 text-right font-bold text-[#334155]">
                            <button type="button" onClick={() => setTechSortKey('assigned')} className="hover:text-[#0284C7]">
                              SPK {techSortKey === 'assigned' ? '▼' : ''}
                            </button>
                          </th>
                          <th className="px-2.5 py-2 text-right font-bold text-[#334155]">
                            <button type="button" onClick={() => setTechSortKey('completed')} className="hover:text-[#0284C7]">
                              {tr('Selesai', 'Done')} {techSortKey === 'completed' ? '▼' : ''}
                            </button>
                          </th>
                          <th className="px-2.5 py-2 font-bold text-[#334155]">
                            <button type="button" onClick={() => setTechSortKey('completionRatePct')} className="hover:text-[#0284C7]">
                              Rate {techSortKey === 'completionRatePct' ? '▼' : ''}
                            </button>
                          </th>
                          <th className="px-2.5 py-2 text-right font-bold text-[#334155]">Resp.</th>
                          <th className="px-2.5 py-2 text-right font-bold text-[#334155]">Repair</th>
                          <th className="px-3 py-2 text-right font-bold text-[#334155]">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] bg-white">
                        {pagedTechs.map((t) => (
                          <tr key={t.name} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[10.5px] font-extrabold text-[#0369A1]">
                                  {getInitials(t.name)}
                                </span>
                                <div className="min-w-0">
                                  <p className="truncate font-extrabold text-[#0F172A]">{t.name}</p>
                                  <p className="truncate text-[10.5px] text-[#64748B]">
                                    {t.section} · {t.individualCount}M / {t.teamCount}T
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 text-right font-extrabold tabular-nums text-[#0F172A]">{t.assigned}</td>
                            <td className="px-2.5 py-2 text-right font-bold tabular-nums text-[#059669]">{t.completed}</td>
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-1.5">
                                <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                                  <div style={{ width: `${t.completionRatePct}%` }} className="h-full rounded-full bg-[#059669]" />
                                </div>
                                <span className="font-bold tabular-nums text-[#334155]">{t.completionRatePct}%</span>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-[#475569]">
                              {formatMinCompact(t.avgResponseMin, lang, { fallback: 'N/A' })}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-[#475569]">
                              {formatMinCompact(t.avgRepairMin, lang, { fallback: 'N/A' })}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => setDrawerTech(t)}
                                className="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-[11px] font-bold text-[#0284C7] hover:bg-sky-50"
                              >
                                Detail
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Expandable Cards */}
                  <div className="mt-3 space-y-2 md:hidden">
                    {pagedTechs.map((t) => {
                      const open = expandedTechName === t.name;
                      return (
                        <div key={`mt-${t.name}`} className="overflow-hidden rounded-xl border border-[#E2E8F0]">
                          <button
                            type="button"
                            onClick={() => setExpandedTechName((p) => (p === t.name ? null : t.name))}
                            className="flex min-h-[54px] w-full items-center justify-between gap-2 px-3 py-2 text-left"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-extrabold text-[#0369A1]">
                                {getInitials(t.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-extrabold text-[#0F172A]">{t.name}</p>
                                <p className="text-[11px] text-[#64748B]">{t.section} · {t.assigned} SPK</p>
                              </div>
                            </div>
                            <span className="text-xs font-extrabold text-[#059669]">{t.completionRatePct}% {open ? '▴' : '▾'}</span>
                          </button>
                          {open && (
                            <div className="space-y-2 border-t border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
                              <div className="grid grid-cols-3 gap-2">
                                <div><span className="text-[#64748B]">Selesai</span><p className="font-extrabold">{t.completed}</p></div>
                                <div><span className="text-[#64748B]">Resp.</span><p className="font-extrabold">{formatMinCompact(t.avgResponseMin, lang, { fallback: 'N/A' })}</p></div>
                                <div><span className="text-[#64748B]">Repair</span><p className="font-extrabold">{formatMinCompact(t.avgRepairMin, lang, { fallback: 'N/A' })}</p></div>
                              </div>
                              <ActionButton fullWidth size="sm" variant="secondary" onClick={() => setDrawerTech(t)}>
                                {tr('Lihat Detail Keterlibatan', 'View Involvement Detail')}
                              </ActionButton>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {totalTechPages > 1 && (
                    <div className="mt-2.5 flex items-center justify-between text-xs text-[#64748B]">
                      <span>{safeTechPage} / {totalTechPages}</span>
                      <div className="flex gap-1.5">
                        <ActionButton variant="secondary" size="sm" disabled={safeTechPage <= 1} onClick={() => setTechPage((p) => p - 1)}>Prev</ActionButton>
                        <ActionButton variant="secondary" size="sm" disabled={safeTechPage >= totalTechPages} onClick={() => setTechPage((p) => p + 1)}>Next</ActionButton>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* REPEAT BREAKDOWN ANALYSIS */}
            <div ref={repeatSectionRef} className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] xl:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[17.5px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Repeat Breakdown Analysis', 'Repeat Breakdown Analysis')}
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    {tr('Indikasi awal (equipment + sub-equipment ≥ 2x, non-modifikasi).', 'Early indicator (same equipment + sub-equipment ≥ 2x, non-modification).')}
                  </p>
                </div>
                <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[10.5px] font-bold">
                  {([7, 30, 90] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setRepeatDays(d)}
                      className={`rounded-full px-2.5 py-1 transition ${
                        repeatDays === d ? 'bg-[#0284C7] text-white' : 'text-[#475569]'
                      }`}
                    >
                      {d} {tr('Hr', 'd')}
                    </button>
                  ))}
                </div>
              </div>

              {data.repeatBreakdowns.rows.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={tr('Tidak ada potensi repeat breakdown', 'No potential repeat breakdowns')}
                    description={tr(
                      `Belum ditemukan sub-equipment dengan ≥ 2 gangguan dalam ${repeatDays} hari terakhir.`,
                      `No sub-equipment recorded ≥ 2 breakdowns in the last ${repeatDays} days.`
                    )}
                  />
                </div>
              ) : (
                <div className="mt-3 max-h-[370px] divide-y divide-[#E2E8F0] overflow-y-auto rounded-xl border border-[#E2E8F0]">
                  {data.repeatBreakdowns.rows.map((r) => (
                    <div key={`${r.machine}-${r.subEquipment}`} className="flex items-center justify-between gap-2.5 bg-white p-3 text-xs hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-[#0F172A]">{r.machine}</span>
                          <StatusBadge label={`${r.breakdownCount}x (${r.repeatCount} repeat)`} tone={r.breakdownCount >= 4 ? 'danger' : 'warning'} />
                        </div>
                        <p className="mt-0.5 truncate font-semibold text-[#475569]">{r.subEquipment}</p>
                        <p className="mt-0.5 text-[10.5px] text-[#64748B]">
                          {r.failureCategory} · Downtime: <strong className="text-[#0F172A]">{formatMinCompact(r.totalDowntimeMin, lang, { fallback: '0 mnt' })}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrawerRepeat(r)}
                        className="shrink-0 rounded-lg border border-[#38BDF8] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0284C7] hover:bg-sky-50"
                      >
                        {tr('Riwayat', 'History')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* =============================================================== */}
          {/* ROW 8 — DAFTAR SPK KOREKTIF (CORRECTIVE WORK ORDER DETAILS)     */}
          {/* =============================================================== */}
          <div ref={detailTableRef} className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {/* Header matching screenshot */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 text-[#0F172A]" aria-hidden="true">
                  <rect x="5" y="4" width="14" height="17" rx="2" />
                  <path strokeLinecap="round" d="M9 4V3h6v1M9 10h6M9 14h4" />
                </svg>
                <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px] sm:text-[17px]">
                  {tr('Daftar SPK Korektif', 'Corrective Work Order Details')}
                </h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-[#334155]">
                  {formatLocaleNumber(data.details.pagination.totalRows, lang)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickFilter((prev) => (prev === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED'));
                    setPage(1);
                  }}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                    quickFilter === 'UNASSIGNED'
                      ? 'border-[#0284C7] bg-[#0284C7] text-white'
                      : 'border-[#38BDF8] bg-white text-[#0284C7] hover:bg-sky-50'
                  }`}
                >
                  <span>{tr('Tanpa PIC', 'Unassigned')}</span>
                </button>

                <ActionButton
                  variant="secondary"
                  size="sm"
                  loading={exporting}
                  disabled={data.details.pagination.totalRows === 0}
                  onClick={() => void handleExportExcel()}
                >
                  {tr('Export Excel', 'Export Excel')}
                </ActionButton>
              </div>
            </div>

            {/* Quick Filter Pills + Search + Page Size */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['ALL', tr('Semua', 'All')],
                    ['OPEN', 'Open'],
                    ['IN_PROGRESS', 'In Progress'],
                    ['PENDING_PART', 'Pending Part'],
                    ['CLOSED', 'Closed'],
                    ['UNASSIGNED', tr('Tanpa PIC', 'Unassigned')],
                    ['GT_7D', '> 7 Hari'],
                  ] as const
                ).map(([qk, lbl]) => (
                  <button
                    key={qk}
                    type="button"
                    onClick={() => { setQuickFilter(qk); setPage(1); }}
                    className={`rounded-lg px-2.5 py-1 text-[11.5px] font-bold transition ${
                      quickFilter === qk
                        ? 'bg-[#0284C7] text-white shadow-xs'
                        : 'bg-white text-[#475569] ring-1 ring-[#E2E8F0] hover:bg-slate-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder={tr('Cari #SPK, mesin, keluhan, PIC...', 'Search #SPK, machine, issue, PIC...')}
                  className="min-h-[34px] w-52 rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A] sm:text-xs"
                />
                <select
                  aria-label="Baris per halaman"
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                  className="min-h-[34px] rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-bold text-[#0F172A]"
                >
                  {[15, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>{n} / hal</option>
                  ))}
                </select>
              </div>
            </div>

            {data.details.rows.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title={tr('Tidak ada SPK yang sesuai filter', 'No work orders match the filter')}
                  action={<ActionButton size="sm" variant="secondary" onClick={resetAllFilters}>Reset Filter</ActionButton>}
                />
              </div>
            ) : (
              <>
                {/* Desktop Sticky Header Table Matching Reference */}
                <div className="hidden max-h-[540px] overflow-auto md:block">
                  <table className="min-w-full border-collapse text-left text-[13px]">
                    <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#EEF2F6]">
                      <tr>
                        <th className="whitespace-nowrap px-4 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('no_spk')} className="hover:text-[#0284C7]">
                            No. SPK {sortKey === 'no_spk' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('report_at')} className="hover:text-[#0284C7]">
                            {tr('Tanggal', 'Date')} {sortKey === 'report_at' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('equipment')} className="hover:text-[#0284C7]">
                            {tr('Mesin & Keluhan', 'Machine & Problem')} {sortKey === 'equipment' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">PIC</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('status')} className="hover:text-[#0284C7]">
                            Status {sortKey === 'status' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-[#334155]">
                          <button type="button" onClick={() => toggleSort('downtime')} className="hover:text-[#0284C7]">
                            Downtime {sortKey === 'downtime' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-[#334155]">
                          <button type="button" onClick={() => toggleSort('aging')} className="hover:text-[#0284C7]">
                            Aging {sortKey === 'aging' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                          </button>
                        </th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right font-bold text-[#334155]">
                          {tr('Aksi', 'Action')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] bg-white">
                      {data.details.rows.map((r) => {
                        const isExp = expandedSpkId === r.id_spk;
                        const cond = conditionBadgeMeta(r.conditionCategory, tr);
                        return (
                          <Fragment key={r.id_spk}>
                            <tr className="hover:bg-slate-50/90">
                              <td className="whitespace-nowrap px-4 py-3 font-extrabold text-[#0284C7]">
                                <button
                                  type="button"
                                  onClick={() => setExpandedSpkId((p) => (p === r.id_spk ? null : r.id_spk))}
                                  className="inline-flex items-center gap-1 hover:underline"
                                >
                                  <span className="text-[10px] text-slate-400">{isExp ? '▾' : '▸'}</span>
                                  <span>#{r.no_spk}</span>
                                </button>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-xs font-medium text-[#475569]">
                                {r.tanggal ? formatShortDayMonth(r.tanggal, lang) : '—'}
                                {r.jam_kejadian ? <span className="block text-[10.5px] text-[#94A3B8]">{r.jam_kejadian.slice(0, 5)} WIB</span> : null}
                              </td>
                              <td className="max-w-[320px] px-3.5 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-extrabold text-[#0F172A]">{r.equipment}</span>
                                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${cond.cls}`}>
                                    {cond.label}
                                  </span>
                                </div>
                                <p className="mt-0.5 line-clamp-1 text-xs font-medium text-[#475569]">{r.masalah}</p>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                {r.hasPic ? (
                                  <span className="text-xs font-semibold text-[#0F172A]">{r.teknisi}</span>
                                ) : (
                                  <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-[#DC2626]">
                                    {tr('Belum ada PIC', 'Unassigned')}
                                  </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${spkStatusPillClass(r.status)}`}>
                                  {r.status}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-[#0F172A]">
                                {formatMinCompact(r.downtimeMin, lang, { fallback: '—' })}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right text-xs font-semibold tabular-nums text-[#64748B]">
                                {r.agingMin !== null ? formatMinCompact(r.agingMin, lang, { showDays: true }) : '—'}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onOpenSpk(String(r.no_spk), r.equipment)}
                                  title={tr('Buka Detail SPK', 'View SPK Detail')}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] transition hover:bg-sky-50 hover:text-[#0284C7]"
                                >
                                  ›
                                </button>
                              </td>
                            </tr>
                            {isExp && (
                              <tr className="bg-[#F8FAFC]">
                                <td colSpan={8} className="px-6 py-3 text-xs">
                                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                                    <div><span className="text-[#64748B]">Dept / Shift:</span> <strong className="text-[#0F172A]">{r.departemen} · Shift {r.shift}</strong></div>
                                    <div><span className="text-[#64748B]">Sub-Equipment:</span> <strong className="text-[#0F172A]">{r.sub_equipment}</strong></div>
                                    <div><span className="text-[#64748B]">Start → Finish:</span> <strong className="text-[#0F172A]">{r.start_perbaikan ? formatLocaleTimeWib(r.start_perbaikan) : '—'} → {r.selesai_perbaikan ? formatLocaleTimeWib(r.selesai_perbaikan) : '—'}</strong></div>
                                    <div><span className="text-[#64748B]">Stop → Ready:</span> <strong className="text-[#0F172A]">{r.stop_at ? formatLocaleTimeWib(r.stop_at) : '—'} → {r.ready_at ? formatLocaleTimeWib(r.ready_at) : '—'}</strong></div>
                                    <div className="col-span-2"><span className="text-[#64748B]">{tr('Tindakan Perbaikan', 'Corrective Action')}:</span> <strong className="text-[#0F172A]">{r.action}</strong></div>
                                    <div className="col-span-2"><span className="text-[#64748B]">Sparepart:</span> <strong className="text-[#0F172A]">{r.sparepart_dipakai}</strong></div>
                                    <div><span className="text-[#64748B]">Kategori:</span> <strong className="text-[#0F172A]">{r.failure_category || '—'}</strong></div>
                                    <div className="col-span-2"><span className="text-[#64748B]">Root Cause:</span> <strong className="text-[#0F172A]">{r.root_cause || '—'}</strong></div>
                                    <div><span className="text-[#64748B]">Closed At:</span> <strong className="text-[#0F172A]">{r.closed_at ? formatLocaleTimeWib(r.closed_at) : '—'}</strong></div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile List Cards Matching Reference */}
                <div className="divide-y divide-[#E2E8F0] md:hidden">
                  {data.details.rows.map((r) => (
                    <button
                      key={`ms-${r.id_spk}`}
                      type="button"
                      onClick={() => onOpenSpk(String(r.no_spk), r.equipment)}
                      className="flex min-h-[76px] w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-[14px]">
                          <span className="font-extrabold text-[#0284C7]">#{r.no_spk}</span>
                          <span className="truncate font-extrabold text-[#0F172A]">{r.equipment}</span>
                        </p>
                        <p className="mt-0.5 line-clamp-1 text-xs font-medium text-[#475569]">{r.masalah}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {r.hasPic ? (
                            <span className="text-[11px] font-semibold text-[#64748B]">PIC: {r.teknisi}</span>
                          ) : (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-[#DC2626]">
                              {tr('Belum ada PIC', 'Unassigned')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${spkStatusPillClass(r.status)}`}>
                            {r.status}
                          </span>
                          <p className="mt-1 text-xs font-extrabold tabular-nums text-[#0F172A]">
                            {formatMinCompact(r.downtimeMin, lang, { fallback: '—' })}
                          </p>
                        </div>
                        <span className="text-slate-400">›</span>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Server-side Pagination */}
                <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
                  <span>
                    {tr('Halaman', 'Page')} <strong>{data.details.pagination.page}</strong> / {data.details.pagination.totalPages}{' '}
                    ({formatLocaleNumber(data.details.pagination.totalRows, lang)} SPK)
                  </span>
                  <div className="flex gap-1.5">
                    <ActionButton variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                      {tr('Sebelumnya', 'Prev')}
                    </ActionButton>
                    <ActionButton variant="secondary" size="sm" disabled={page >= data.details.pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
                      {tr('Berikutnya', 'Next')}
                    </ActionButton>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      ) : null}

      {/* DESKTOP ADVANCED FILTER DRAWER */}
      <ModalDrawer
        open={advancedOpen}
        onClose={() => setAdvancedOpen(false)}
        mode="drawer"
        title={tr('Filter Lanjutan SPK Analytics', 'Advanced Work Order Filters')}
      >
        <div className="space-y-4">
          {renderAdvancedFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" onClick={() => { resetAllFilters(); setAdvancedOpen(false); }}>
              Reset
            </ActionButton>
            <ActionButton onClick={() => setAdvancedOpen(false)}>
              {tr('Terapkan', 'Apply')}
            </ActionButton>
          </div>
        </div>
      </ModalDrawer>

      {/* MOBILE FILTER BOTTOM SHEET */}
      <BottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title={tr('Filter Analitik SPK', 'Work Order Analytics Filters')}
      >
        <div className="space-y-3 pb-2">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">{tr('Periode', 'Period')}</span>
            <select
              value={period}
              onChange={(e) => { setPeriod(e.target.value as SpkPeriodPreset); setPage(1); }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
          {period === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={customFrom} max={customTo || todayProdYmd()} onChange={(e) => setCustomFrom(e.target.value)} className="min-h-[44px] rounded-xl border border-[#CBD5E1] px-2.5 text-sm" />
              <input type="date" value={customTo} min={customFrom} max={todayProdYmd()} onChange={(e) => setCustomTo(e.target.value)} className="min-h-[44px] rounded-xl border border-[#CBD5E1] px-2.5 text-sm" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <select value={scope} onChange={(e) => { setScope(e.target.value as SpkScopeKey); setEquipmentGroup(''); setMachine(''); setSubEquipment(''); setPage(1); }} className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold">
              <option value="ALL">{tr('Semua Aset', 'All Assets')}</option>
              <option value="PRODUCTION">{tr('Produksi', 'Production')}</option>
              <option value="UTILITY">Utility</option>
            </select>
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold">
              <option value="ALL">{tr('Semua Status', 'All Status')}</option>
              <option value="OPEN">Open</option>
              <option value="IN PROGRESS">In Progress</option>
              <option value="PENDING PART">Pending Part</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <select value={machine} onChange={(e) => { setMachine(e.target.value); setSubEquipment(''); setPage(1); }} className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold">
            <option value="">{tr('Semua Mesin', 'All Machines')}</option>
            {(data?.filterOptions.machines || []).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          {renderAdvancedFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" size="lg" onClick={() => { resetAllFilters(); setMobileFilterOpen(false); }}>Reset</ActionButton>
            <ActionButton size="lg" onClick={() => setMobileFilterOpen(false)}>{tr('Terapkan', 'Apply')}</ActionButton>
          </div>
        </div>
      </BottomSheet>

      {/* MACHINE BREAKDOWN DRAWER */}
      <ModalDrawer
        open={Boolean(drawerMachine)}
        onClose={() => setDrawerMachine(null)}
        mode="drawer"
        title={drawerMachine?.equipment || ''}
        subtitle={tr('Ringkasan SPK & Downtime pada periode terpilih', 'Work orders & downtime summary in selected period')}
      >
        {drawerMachine && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#F5F7FA] p-3 text-center">
                <p className="text-[11px] font-semibold text-[#64748B]">Total SPK</p>
                <p className="text-lg font-extrabold text-[#0F172A]">{drawerMachine.spkCount}</p>
              </div>
              <div className="rounded-xl bg-[#F5F7FA] p-3 text-center">
                <p className="text-[11px] font-semibold text-[#64748B]">Downtime</p>
                <p className="text-sm font-extrabold text-[#D97706]">{formatMinCompact(drawerMachine.downtimeMin, lang, { fallback: '0 mnt' })}</p>
              </div>
              <div className="rounded-xl bg-[#F5F7FA] p-3 text-center">
                <p className="text-[11px] font-semibold text-[#64748B]">{tr('Kontribusi', 'Share')}</p>
                <p className="text-lg font-extrabold text-[#0284C7]">{formatPercent(drawerMachine.contributionPct, lang, 1, '0%')}</p>
              </div>
            </div>
            <ActionButton
              fullWidth
              onClick={() => {
                setMachine(drawerMachine.equipment);
                setPage(1);
                setDrawerMachine(null);
                scrollToDetail('ALL');
              }}
            >
              {tr(`Filter Daftar SPK untuk ${drawerMachine.equipment}`, `Filter SPK List for ${drawerMachine.equipment}`)}
            </ActionButton>
          </div>
        )}
      </ModalDrawer>

      {/* TECHNICIAN INVOLVEMENT DRAWER */}
      <ModalDrawer
        open={Boolean(drawerTech)}
        onClose={() => setDrawerTech(null)}
        mode="drawer"
        title={drawerTech?.name || ''}
        subtitle={drawerTech ? `${drawerTech.section} · ${drawerTech.machinesCount} mesin` : undefined}
      >
        {drawerTech && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#F5F7FA] p-3">
                <p className="text-[#64748B]">{tr('Total Keterlibatan', 'Total Involvement')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-[#0F172A]">{drawerTech.assigned}</p>
                <p className="text-[10.5px] text-[#64748B]">{drawerTech.individualCount} mandiri · {drawerTech.teamCount} tim</p>
              </div>
              <div className="rounded-xl bg-[#F5F7FA] p-3">
                <p className="text-[#64748B]">{tr('Selesai', 'Completed')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-[#059669]">{drawerTech.completed} ({drawerTech.completionRatePct}%)</p>
                <p className="text-[10.5px] text-[#64748B]">Open: {drawerTech.open} · Part: {drawerTech.pendingPart}</p>
              </div>
            </div>
            <div>
              <p className="text-xs font-bold text-[#475569]">{tr('Mesin yang Ditangani', 'Machines Involved')}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {drawerTech.machines.map((m) => (
                  <span key={m} className="rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] px-2 py-1 text-[11px] font-bold text-[#0F172A]">
                    {m}
                  </span>
                ))}
              </div>
            </div>
            <ActionButton
              fullWidth
              onClick={() => {
                setTechnician(drawerTech.name);
                setPage(1);
                setDrawerTech(null);
                scrollToDetail('ALL');
              }}
            >
              {tr(`Tampilkan Semua SPK ${drawerTech.name}`, `Show All Work Orders for ${drawerTech.name}`)}
            </ActionButton>
          </div>
        )}
      </ModalDrawer>

      {/* REPEAT BREAKDOWN HISTORY DRAWER */}
      <ModalDrawer
        open={Boolean(drawerRepeat)}
        onClose={() => setDrawerRepeat(null)}
        mode="drawer"
        title={drawerRepeat ? `${drawerRepeat.machine}` : ''}
        subtitle={drawerRepeat ? `${drawerRepeat.subEquipment} · ${drawerRepeat.breakdownCount}x (${repeatDays} hari)` : undefined}
      >
        {drawerRepeat && (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              {tr(
                'Label: Potential Repeat Breakdown (indikasi berdasarkan kesamaan equipment & sub-equipment, belum menyimpulkan root cause yang sama).',
                'Label: Potential Repeat Breakdown (based on equipment & sub-equipment match; does not assume identical root cause).'
              )}
            </div>
            <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
              {drawerRepeat.history.map((h) => (
                <div key={h.id_spk} className="space-y-1 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerRepeat(null);
                        onOpenSpk(String(h.no_spk), drawerRepeat.machine);
                      }}
                      className="font-extrabold text-[#0284C7] hover:underline"
                    >
                      SPK #{h.no_spk} · {h.tanggal}
                    </button>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${spkStatusPillClass(h.status)}`}>
                      {h.status}
                    </span>
                  </div>
                  <p className="font-bold text-[#0F172A]">{h.masalah}</p>
                  <p className="text-[11px] text-[#475569]">{tr('Tindakan', 'Action')}: {h.action}</p>
                  {h.root_cause && h.root_cause !== '—' && <p className="text-[11px] text-[#475569]">Root Cause: {h.root_cause}</p>}
                  <p className="text-[11px] text-[#64748B]">
                    PIC: {h.teknisi || 'Unassigned'} · Sparepart: {h.sparepart_dipakai} · Downtime: {formatMinCompact(h.downtimeMin, lang)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalDrawer>
    </div>
  );
}
