'use client';

import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  formatDurationMinutes,
  formatLocaleDate,
  formatLocaleNumber,
  formatPercent,
  resolveOperationalTone,
} from '@/lib/designSystem';
import type {
  MachinePeriodMetric,
  RunningStopItem,
  TrendPoint,
} from '@/lib/availability';
import { safeExcelText } from '@/lib/pmAnalytics';

type ScopeKey = 'PRODUCTION' | 'UTILITY' | 'ALL';
type PeriodPreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';
type MachineStatusFilter =
  | 'ALL'
  | 'RUNNING'
  | 'ABNORMAL'
  | 'STOP'
  | 'COMMISSIONING'
  | 'INACTIVE';

interface MachinePerformanceRow extends MachinePeriodMetric {
  kode_equipment: string;
  grup_equipment: string;
  status_aset: string;
  currentStatus: 'RUNNING' | 'ABNORMAL' | 'STOP' | 'COMMISSIONING' | 'INACTIVE';
}

interface ExcludedAssetRow {
  machine: string;
  kode_equipment: string;
  grup_equipment: string;
  status_aset: string;
}

interface AvailabilityPayload {
  percent: number | null;
  down: number;
  resolvedDownMs?: number;
  activeDownMs?: number;
  availableMs: number;
  failureCount: number;
  resolvedFailureCount?: number;
  activeFailureCount?: number;
  mttrMs: number | null;
  mtbfMs: number | null;
  trend: TrendPoint[];
  dataAvailable: { from: string; to: string } | null;
  ranking: Array<[string, number]>;
  runningStops: RunningStopItem[];
  active: number;
  now: number;
  since: number;
  period: PeriodPreset;
  selectedPeriod: { from: string; to: string; days: number };
  previousPeriod?: {
    from: string;
    to: string;
    comparable: boolean;
    percent: number | null;
    down: number | null;
    resolvedDownMs?: number | null;
    activeDownMs?: number | null;
    failureCount: number | null;
    resolvedFailureCount?: number | null;
    mttrMs: number | null;
    mtbfMs: number | null;
  };
  machinePerformance?: MachinePerformanceRow[];
  excludedAssets?: ExcludedAssetRow[];
  scope: ScopeKey;
  includeCommissioning: boolean;
  lifecycleCounts?: {
    active: number;
    commissioning: number;
    onOrder: number;
    inactive: number;
  };
  machines?: string[];
  missing?: number;
}

interface MachineDrawerDetail {
  machine?: {
    kode_equipment: string;
    equipment: string;
    grup_equipment: string;
    plant: string;
    status_aset: string;
    is_stopped: boolean;
  };
  spkHistory?: Array<{
    id_spk: number;
    no_spk: number;
    sub_equipment?: string;
    kondisi?: string;
    masalah?: string;
    status?: string;
    teknisi?: string | null;
    stop_at?: string | null;
    ready_at?: string | null;
  }>;
}

const FILTER_STORAGE_KEY = 'suqma_avail_filters_v2';
const PAGE_SIZE = 10;

function todayProdYmd(): string {
  const now = Date.now();
  const prodStart = Math.floor((now - 3600000) / 86400000) * 86400000 + 3600000;
  return new Date(prodStart + 7 * 3600000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function formatShortDayMonth(ymd: string, lang: 'id' | 'en'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const dt = new Date(`${ymd}T08:00:00+07:00`);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(dt);
}

function formatDateRangeLabel(from: string, to: string, lang: 'id' | 'en'): string {
  if (!from || !to) return '—';
  if (from === to) return formatLocaleDate(`${from}T08:00:00+07:00`, lang);
  const f = formatShortDayMonth(from, lang);
  const t = formatLocaleDate(`${to}T08:00:00+07:00`, lang);
  return `${f} – ${t}`;
}

function formatStopSinceCompact(ts: number, lang: 'id' | 'en'): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const dayMonth = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(d);
  const hm = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(d);
  return `${dayMonth}, ${hm} WIB`;
}

function formatDurationMs(
  ms: number | null | undefined,
  lang: 'id' | 'en',
  fallback = '—'
): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return fallback;
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (lang === 'en') {
    if (h === 0) return `${m}m`;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  if (h === 0) return `${m}m`;
  return `${h}j ${String(m).padStart(2, '0')}m`;
}

function formatMtbfHours(
  ms: number | null | undefined,
  lang: 'id' | 'en',
  fallback = '—'
): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return fallback;
  const hours = ms / 3600000;
  const formatted = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    minimumFractionDigits: hours >= 20 ? 0 : 1,
    maximumFractionDigits: hours >= 20 ? 0 : 1,
  }).format(hours);
  return lang === 'en' ? `${formatted} hr` : `${formatted} jam`;
}

function formatAvailHeadline(
  value: number | null | undefined,
  lang: 'id' | 'en'
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const rounded1 = Math.round(value * 10) / 10;
  const isWhole = Math.abs(rounded1 - Math.round(rounded1)) < 0.05;
  const formatted = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    minimumFractionDigits: isWhole ? 0 : 1,
    maximumFractionDigits: 1,
  }).format(rounded1);
  return `${formatted}%`;
}

function formatDeltaBadge(
  current: number | null | undefined,
  prev: number | null | undefined,
  higherIsBetter: boolean,
  formatDiff: (absDiff: number) => string
): { text: string; toneCls: string } | null {
  if (
    typeof current !== 'number' ||
    typeof prev !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(prev)
  ) {
    return null;
  }
  const diff = current - prev;
  if (Math.abs(diff) < 0.0001) {
    return { text: '0', toneCls: 'text-[#64748B] bg-slate-100 border-slate-200' };
  }
  const up = diff > 0;
  const improved = higherIsBetter ? up : !up;
  return {
    text: `${up ? '▲' : '▼'} ${formatDiff(Math.abs(diff))}`,
    toneCls: improved
      ? 'text-[#059669] bg-emerald-50 border-emerald-200'
      : 'text-[#DC2626] bg-rose-50 border-rose-200',
  };
}

function statusMeta(
  st: MachinePerformanceRow['currentStatus'],
  tr: (id: string, en: string) => string
): { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' } {
  switch (st) {
    case 'RUNNING':
      return { label: 'Running', tone: 'success' };
    case 'ABNORMAL':
      return { label: 'Abnormal', tone: 'warning' };
    case 'STOP':
      return { label: 'Stop', tone: 'danger' };
    case 'COMMISSIONING':
      return { label: 'Commissioning', tone: 'info' };
    default:
      return { label: tr('Non-Aktif', 'Inactive'), tone: 'neutral' };
  }
}

export default function AnalisisMaintenance({
  subTab,
  onChangeSubTab,
  onOpenSpkDetail,
  spkSlot,
  pmSlot,
}: {
  subTab: 'AVAILABILITY' | 'SPK' | 'PM';
  onChangeSubTab: (next: 'AVAILABILITY' | 'SPK' | 'PM') => void;
  onOpenSpkDetail: (ticketNo: string, machineName: string) => void;
  spkSlot?: ReactNode;
  pmSlot?: ReactNode;
}) {
  const { lang, tr } = useAppPreferences();

  // Filter states (persisted in sessionStorage)
  const [period, setPeriod] = useState<PeriodPreset>('30d');
  const [customFrom, setCustomFrom] = useState<string>(() => shiftYmd(todayProdYmd(), -29));
  const [customTo, setCustomTo] = useState<string>(() => todayProdYmd());
  const [scope, setScope] = useState<ScopeKey>('ALL');
  const [machine, setMachine] = useState<string>('');
  const [shift, setShift] = useState<string>('0');
  const [includeCommissioning, setIncludeCommissioning] = useState<boolean>(false);

  // UI interaction states
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [excludedOpen, setExcludedOpen] = useState(false);
  const [topMode, setTopMode] = useState<'DURATION' | 'CONTRIBUTION'>('DURATION');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number | null>(null);

  // Machine performance table states
  const [perfSearch, setPerfSearch] = useState('');
  const [perfStatus, setPerfStatus] = useState<MachineStatusFilter>('ALL');
  const [perfSortKey, setPerfSortKey] = useState<
    'machine' | 'availabilityPct' | 'downMs' | 'breakdownCount' | 'mttrMs' | 'mtbfMs'
  >('downMs');
  const [perfSortDir, setPerfSortDir] = useState<'asc' | 'desc'>('desc');
  const [perfPage, setPerfPage] = useState(1);
  const [expandedPerfRow, setExpandedPerfRow] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Machine history drawer state
  const [drawerMachine, setDrawerMachine] = useState<MachinePerformanceRow | null>(null);
  const [drawerDetail, setDrawerDetail] = useState<MachineDrawerDetail | null>(null);
  const [drawerLoadedCode, setDrawerLoadedCode] = useState<string>('');

  // API state
  const [data, setData] = useState<AvailabilityPayload | null>(null);
  const [error, setError] = useState<string>('');
  const [choices, setChoices] = useState<string[]>([]);
  const [loadedKey, setLoadedKey] = useState<string>('');
  const restoredRef = useRef(false);
  const periodPopoverRef = useRef<HTMLDivElement | null>(null);

  // Restore saved filters asynchronously on mount
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const t = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<{
          period: PeriodPreset;
          customFrom: string;
          customTo: string;
          scope: ScopeKey;
          machine: string;
          shift: string;
          includeCommissioning: boolean;
        }>;
        if (saved.period) setPeriod(saved.period);
        if (saved.customFrom) setCustomFrom(saved.customFrom);
        if (saved.customTo) setCustomTo(saved.customTo);
        if (saved.scope) setScope(saved.scope);
        if (typeof saved.machine === 'string') setMachine(saved.machine);
        if (typeof saved.shift === 'string') setShift(saved.shift);
        if (typeof saved.includeCommissioning === 'boolean') {
          setIncludeCommissioning(saved.includeCommissioning);
        }
      } catch {
        // Ignore storage errors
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
          shift,
          includeCommissioning,
        })
      );
    } catch {
      // Ignore quota errors
    }
  }, [period, customFrom, customTo, scope, machine, shift, includeCommissioning]);

  // Close desktop period dropdown on outside click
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

  // Live clock tick for Running Downtime (every 30s)
  useEffect(() => {
    const t0 = window.setTimeout(() => setNowTick(Date.now()), 0);
    const interval = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(interval);
    };
  }, []);

  const queryParams = useMemo(() => {
    const params = new URLSearchParams({
      period,
      scope,
      machine,
      shift,
      includeCommissioning: includeCommissioning ? '1' : '0',
    });
    if (period === 'custom') {
      params.set('from', customFrom);
      params.set('to', customTo);
    }
    return params.toString();
  }, [period, customFrom, customTo, scope, machine, shift, includeCommissioning]);

  const loading = subTab === 'AVAILABILITY' && loadedKey !== queryParams && !error;

  useEffect(() => {
    if (subTab !== 'AVAILABILITY') return;
    if (period === 'custom' && (!customFrom || !customTo || customTo < customFrom)) {
      return;
    }

    const controller = new AbortController();
    let busy = false;

    async function load() {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch(`/api/availability?${queryParams}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const body = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setError(String(body?.error || 'Gagal memuat data availability.'));
          setLoadedKey(queryParams);
          return;
        }
        const payload = body as AvailabilityPayload;
        setData(payload);
        setError('');
        setLoadedKey(queryParams);
        if (Array.isArray(payload.machines)) {
          setChoices(payload.machines);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(
            tr(
              'Gagal terhubung ke server analytics. Coba muat ulang.',
              'Failed to connect to analytics server. Please retry.'
            )
          );
          setLoadedKey(queryParams);
        }
      } finally {
        busy = false;
      }
    }

    void load();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void load();
    }, 180000);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [subTab, queryParams, period, customFrom, customTo, tr]);

  // Fetch Machine Detail Drawer on demand
  useEffect(() => {
    const kode = drawerMachine?.kode_equipment;
    if (!kode) return;
    const controller = new AbortController();
    fetch(`/api/machines/${encodeURIComponent(kode)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!controller.signal.aborted) {
          setDrawerDetail(d as MachineDrawerDetail | null);
          setDrawerLoadedCode(kode);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDrawerDetail(null);
          setDrawerLoadedCode(kode);
        }
      });
    return () => controller.abort();
  }, [drawerMachine?.kode_equipment]);

  const resetFilters = useCallback(() => {
    setPeriod('30d');
    setCustomFrom(shiftYmd(todayProdYmd(), -29));
    setCustomTo(todayProdYmd());
    setScope('ALL');
    setMachine('');
    setShift('0');
    setIncludeCommissioning(false);
    setPerfPage(1);
    setPeriodMenuOpen(false);
    setError('');
  }, []);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (period !== '30d') n += 1;
    if (scope !== 'ALL') n += 1;
    if (machine) n += 1;
    if (shift !== '0') n += 1;
    if (includeCommissioning) n += 1;
    return n;
  }, [period, scope, machine, shift, includeCommissioning]);

  // Plot ONLY actual available range on trend chart (preserve internal null gaps)
  const plottedTrend = useMemo(() => {
    const raw = data?.trend || [];
    const firstValid = raw.findIndex((p) => p.value !== null);
    if (firstValid === -1) return [];
    let lastValid = raw.length - 1;
    while (lastValid >= firstValid && raw[lastValid].value === null) {
      lastValid -= 1;
    }
    return raw.slice(firstValid, lastValid + 1);
  }, [data?.trend]);

  // Adaptive Y-axis geometry matching the crisp clean chart in screenshots
  const chartGeom = useMemo(() => {
    const W = 620;
    const H = 248;
    const padL = 44;
    const padR = 26;
    const padT = 30;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const validVals = plottedTrend
      .map((p) => p.value)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    if (validVals.length === 0) {
      return {
        W,
        H,
        padL,
        padR,
        padT,
        padB,
        yMin: 90,
        yMax: 100,
        ticks: [90, 95, 100],
        points: [] as Array<{ x: number; y: number | null; item: TrendPoint; idx: number }>,
        segments: [] as Array<{ line: string; area: string }>,
        lastValidIdx: -1,
      };
    }

    const rawMin = Math.min(...validVals);
    const rawMax = Math.max(...validVals);
    const span = Math.max(rawMax - rawMin, 4);
    const yMin = Math.max(0, Math.floor((rawMin - span * 0.22) / 5) * 5);
    const yMax = Math.min(100, Math.max(yMin + 10, Math.ceil((rawMax + span * 0.1) / 5) * 5));
    const finalYMin = yMax - yMin < 5 ? Math.max(0, yMax - 10) : yMin;
    const yRange = Math.max(yMax - finalYMin, 1);

    const stepX = plottedTrend.length > 1 ? plotW / (plottedTrend.length - 1) : 0;
    const points = plottedTrend.map((item, idx) => {
      const x = plottedTrend.length === 1 ? padL + plotW / 2 : padL + idx * stepX;
      const y =
        item.value === null
          ? null
          : padT + plotH - ((item.value - finalYMin) / yRange) * plotH;
      return { x, y, item, idx };
    });

    const segments: Array<{ line: string; area: string }> = [];
    let cur: Array<{ x: number; y: number }> = [];
    const baseY = padT + plotH;

    const flush = () => {
      if (cur.length === 0) return;
      const line = cur
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        .join(' ');
      const area =
        cur.length > 1
          ? `${line} L${cur[cur.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${cur[0].x.toFixed(1)},${baseY.toFixed(1)} Z`
          : '';
      segments.push({ line, area });
      cur = [];
    };

    for (const pt of points) {
      if (pt.y === null) flush();
      else cur.push({ x: pt.x, y: pt.y });
    }
    flush();

    const midTick = Math.round((finalYMin + yMax) / 2);
    const ticks =
      yMax - finalYMin <= 10
        ? [finalYMin, midTick, yMax]
        : [
            finalYMin,
            Math.round(finalYMin + yRange * 0.33),
            Math.round(finalYMin + yRange * 0.67),
            yMax,
          ];

    let lastValidIdx = -1;
    for (let i = points.length - 1; i >= 0; i--) {
      if (points[i].y !== null) {
        lastValidIdx = i;
        break;
      }
    }

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      yMin: finalYMin,
      yMax,
      ticks: [...new Set(ticks)],
      points,
      segments,
      lastValidIdx,
    };
  }, [plottedTrend]);

  // Top 5 Downtime with safe Contribution %
  const top5Rows = useMemo(() => {
    const totalDown = data?.down ?? 0;
    const ranking = data?.ranking || [];
    const maxMs = ranking[0]?.[1] || 1;
    const perfMap = new Map((data?.machinePerformance || []).map((m) => [m.machine, m]));

    return ranking.map(([mName, downMs], idx) => {
      const contribPct = totalDown > 0 ? (downMs / totalDown) * 100 : 0;
      return {
        rank: idx + 1,
        machine: mName,
        downMs,
        contribPct,
        durationRatio: maxMs > 0 ? (downMs / maxMs) * 100 : 0,
        perf: perfMap.get(mName) || null,
      };
    });
  }, [data?.down, data?.ranking, data?.machinePerformance]);

  // Filtered, sorted & paginated Machine Performance Overview
  const filteredPerf = useMemo(() => {
    const all = data?.machinePerformance || [];
    const q = perfSearch.trim().toLowerCase();
    const list = all.filter((row) => {
      if (perfStatus !== 'ALL' && row.currentStatus !== perfStatus) return false;
      if (
        q &&
        !row.machine.toLowerCase().includes(q) &&
        !row.kode_equipment.toLowerCase().includes(q) &&
        !row.grup_equipment.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const numVal = (v: number | null | undefined, dir: 'asc' | 'desc') => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      return dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    };

    return [...list].sort((a, b) => {
      if (perfSortKey === 'machine') {
        const cmp = a.machine.localeCompare(b.machine, 'id');
        return perfSortDir === 'asc' ? cmp : -cmp;
      }
      const va = numVal(a[perfSortKey], perfSortDir);
      const vb = numVal(b[perfSortKey], perfSortDir);
      return perfSortDir === 'asc' ? va - vb : vb - va;
    });
  }, [data?.machinePerformance, perfSearch, perfStatus, perfSortKey, perfSortDir]);

  const totalPerfPages = Math.max(1, Math.ceil(filteredPerf.length / PAGE_SIZE));
  const safePerfPage = Math.min(perfPage, totalPerfPages);
  const pagedPerf = useMemo(() => {
    const start = (safePerfPage - 1) * PAGE_SIZE;
    return filteredPerf.slice(start, start + PAGE_SIZE);
  }, [filteredPerf, safePerfPage]);

  function togglePerfSort(key: typeof perfSortKey) {
    if (perfSortKey === key) {
      setPerfSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setPerfSortKey(key);
      setPerfSortDir(key === 'machine' ? 'asc' : 'desc');
    }
    setPerfPage(1);
  }

  async function handleExportExcel() {
    if (!data || filteredPerf.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const rows = filteredPerf.map((r) => ({
        'Kode Equipment': safeExcelText(r.kode_equipment || '-'),
        'Machine Name': safeExcelText(r.machine),
        Group: safeExcelText(r.grup_equipment || '-'),
        'Availability (%)':
          r.availabilityPct !== null ? Number(r.availabilityPct.toFixed(1)) : 'N/A',
        'Total Downtime (min)': Math.round(r.downMs / 60000),
        'Breakdown Count': r.breakdownCount,
        'MTTR (min)': r.mttrMs !== null ? Math.round(r.mttrMs / 60000) : 'N/A',
        'MTBF (hr)': r.mtbfMs !== null ? Number((r.mtbfMs / 3600000).toFixed(1)) : 'N/A',
        'Current Status': safeExcelText(r.currentStatus),
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Machine Performance');
      const fileName = `SUQMA_Availability_${data.selectedPeriod.from}_${data.selectedPeriod.to}.xlsx`;
      XLSX.writeFile(wb, fileName);
    } finally {
      setExporting(false);
    }
  }

  const effectiveNow = nowTick ?? data?.now ?? 0;
  const machineCount = data?.machinePerformance?.length ?? data?.machines?.length ?? 0;
  const excludedCount = data?.excludedAssets?.length ?? 0;
  const prev = data?.previousPeriod;

  const availDelta = prev?.comparable
    ? formatDeltaBadge(data?.percent, prev.percent, true, (d) =>
        `${formatPercent(d, lang, 1, '0%').replace('%', '')} pt`
      )
    : null;
  const downDelta = prev?.comparable
    ? formatDeltaBadge(data?.down, prev.down, false, (d) => formatDurationMs(d, lang, '0m'))
    : null;
  const mttrDelta = prev?.comparable
    ? formatDeltaBadge(data?.mttrMs, prev.mttrMs, false, (d) => formatDurationMs(d, lang, '0m'))
    : null;
  const mtbfDelta = prev?.comparable
    ? formatDeltaBadge(data?.mtbfMs, prev.mtbfMs, true, (d) => formatMtbfHours(d, lang, '0h'))
    : null;

  const periodOptions: Array<{ value: PeriodPreset; label: string }> = [
    { value: 'today', label: tr('Hari Ini', 'Today') },
    { value: 'yesterday', label: tr('Kemarin', 'Yesterday') },
    { value: '7d', label: tr('7 Hari Terakhir', 'Last 7 Days') },
    { value: '30d', label: tr('30 Hari Terakhir', 'Last 30 Days') },
    { value: 'this_month', label: tr('Bulan Ini', 'This Month') },
    { value: 'last_month', label: tr('Bulan Lalu', 'Last Month') },
    { value: 'custom', label: tr('Rentang Kustom', 'Custom Date Range') },
  ];

  const periodTriggerLabel = data?.selectedPeriod
    ? formatDateRangeLabel(data.selectedPeriod.from, data.selectedPeriod.to, lang)
    : periodOptions.find((p) => p.value === period)?.label ||
      tr('30 Hari Terakhir', 'Last 30 Days');

  const availColorCls =
    data?.percent == null
      ? 'text-[#0F172A]'
      : data.percent >= 95
        ? 'text-[#15803D]'
        : data.percent >= 85
          ? 'text-[#D97706]'
          : 'text-[#DC2626]';

  const hoveredPoint =
    hoveredIdx !== null && chartGeom.points[hoveredIdx]
      ? chartGeom.points[hoveredIdx]
      : null;

  const lastValidPoint =
    chartGeom.lastValidIdx >= 0 ? chartGeom.points[chartGeom.lastValidIdx] : null;

  return (
    <section className="space-y-3.5 overflow-x-clip">
      {/* ================================================================= */}
      {/* ROW 1 — PAGE HEADER & SEGMENTED TABS (Availability | SPK | PM)    */}
      {/* ================================================================= */}
      <div className="flex flex-col justify-between gap-2.5 md:flex-row md:items-center">
        <h1 className="text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]">
          {tr('Analisis Maintenance', 'Maintenance Analytics')}
        </h1>

        <div
          role="tablist"
          aria-label="Tab Analisis Maintenance"
          className="grid w-full grid-cols-3 rounded-xl border border-[#CBD5E1] bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:inline-flex md:w-auto"
        >
          {(
            [
              ['AVAILABILITY', 'Availability'],
              ['SPK', 'SPK'],
              ['PM', 'PM'],
            ] as const
          ).map(([key, label], idx) => {
            const active = subTab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeSubTab(key)}
                className={`relative min-h-[36px] rounded-[9px] px-5 text-[14px] font-extrabold tracking-tight transition md:min-h-[34px] ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-slate-50 hover:text-[#0F172A]'
                } ${
                  !active && idx === 2 && subTab === 'AVAILABILITY'
                    ? 'before:absolute before:left-0 before:top-2 before:bottom-2 before:w-px before:bg-[#E2E8F0]'
                    : ''
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'SPK' && (spkSlot ?? <LoadingSkeleton variant="card" count={2} />)}
      {subTab === 'PM' && (pmSlot ?? <LoadingSkeleton variant="card" count={2} />)}

      {subTab === 'AVAILABILITY' && (
        <>
          {/* =============================================================== */}
          {/* ROW 2 — COMPACT FILTER BAR (DESKTOP SINGLE ROW / MOBILE 2-COL)  */}
          {/* =============================================================== */}
          <div className="space-y-2">
            {/* Desktop Clean Single-Row Filter Bar */}
            <div className="hidden flex-wrap items-center gap-2.5 md:flex">
              {/* Period Date Picker Dropdown */}
              <div ref={periodPopoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => setPeriodMenuOpen((p) => !p)}
                  className="inline-flex h-[40px] min-w-[215px] items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#94A3B8]"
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
                            setPerfPage(1);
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
                              onChange={(e) => {
                                setCustomFrom(e.target.value);
                                setPerfPage(1);
                              }}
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
                              onChange={(e) => {
                                setCustomTo(e.target.value);
                                setPerfPage(1);
                              }}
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

              {/* Scope Select with Icon */}
              <div className="relative flex h-[40px] min-w-[162px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
                </svg>
                <select
                  aria-label={tr('Cakupan Aset', 'Asset Scope')}
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as ScopeKey);
                    setMachine('');
                    setPerfPage(1);
                  }}
                  className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
                >
                  <option value="ALL">{tr('Semua Aset', 'All Assets')}</option>
                  <option value="PRODUCTION">{tr('Produksi', 'Production')}</option>
                  <option value="UTILITY">{tr('Utility & Kelistrikan', 'Utility & Electrical')}</option>
                </select>
              </div>

              {/* Machine Select with Icon */}
              <div className="relative flex h-[40px] min-w-[175px] max-w-[230px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z" />
                </svg>
                <select
                  aria-label={tr('Pilih Mesin', 'Select Machine')}
                  value={machine}
                  onChange={(e) => {
                    setMachine(e.target.value);
                    setPerfPage(1);
                  }}
                  className="h-full w-full cursor-pointer truncate bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
                >
                  <option value="">{tr('Semua Mesin', 'All Machines')}</option>
                  {choices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {/* Shift Select with Icon */}
              <div className="relative flex h-[40px] min-w-[162px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <select
                  aria-label="Shift"
                  value={shift}
                  onChange={(e) => {
                    setShift(e.target.value);
                    setPerfPage(1);
                  }}
                  className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
                >
                  <option value="0">{tr('Semua Shift', 'All Shifts')}</option>
                  <option value="1">Shift 1 (08–16)</option>
                  <option value="2">Shift 2 (16–00)</option>
                  <option value="3">Shift 3 (00–08)</option>
                </select>
              </div>

              <span className="h-6 w-px bg-[#CBD5E1]" aria-hidden="true" />

              {/* Reset Button (Blue Outlined Pill matching screenshot) */}
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white px-4 text-[13px] font-bold text-[#0284C7] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:bg-sky-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5" />
                </svg>
                <span>{tr('Reset', 'Reset')}</span>
              </button>
            </div>

            {/* Mobile Filter Bar (2 Controls: Date Pill + Filter Button) */}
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
                <span>{tr('Filter', 'Filter')}</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-extrabold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Subtle Data Coverage Strip + Commissioning Toggle (Desktop & Mobile) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-[11.5px] font-medium text-[#64748B]">
              <span>
                {tr('Data aktual', 'Data available')}:{' '}
                <strong className="font-bold text-[#334155]">
                  {data?.dataAvailable
                    ? formatDateRangeLabel(data.dataAvailable.from, data.dataAvailable.to, lang)
                    : tr('Belum ada pelacakan', 'No tracking data')}
                </strong>
              </span>
              <span>
                <strong className="font-bold text-[#334155]">
                  {formatLocaleNumber(machineCount, lang)}
                </strong>{' '}
                {tr('mesin', 'machines')} · 08:00 WIB
              </span>
              {data?.since ? (
                <span className="hidden sm:inline">
                  {tr('Mulai pelacakan', 'Tracking start')}:{' '}
                  <strong className="font-bold text-[#334155]">
                    {formatLocaleDate(data.since, lang)}
                  </strong>
                </span>
              ) : null}
              <label className="hidden cursor-pointer items-center gap-1.5 select-none md:inline-flex">
                <input
                  type="checkbox"
                  checked={includeCommissioning}
                  onChange={(e) => {
                    setIncludeCommissioning(e.target.checked);
                    setPerfPage(1);
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#0284C7]"
                />
                <span className="font-semibold text-[#475569]">
                  {tr('Sertakan Commissioning', 'Include Commissioning')}
                </span>
              </label>
              {excludedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedOpen((p) => !p)}
                  className="inline-flex items-center gap-1 font-bold text-[#0284C7] hover:underline"
                >
                  <span>
                    {excludedCount} {tr('dikecualikan', 'excluded')}
                  </span>
                  <span>{excludedOpen ? '▴' : '▾'}</span>
                </button>
              )}
            </div>

            {excludedOpen && data?.excludedAssets && data.excludedAssets.length > 0 && (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs shadow-xs">
                <p className="font-bold text-[#0F172A]">
                  {tr('Aset dikecualikan dari perhitungan:', 'Assets excluded from calculation:')}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.excludedAssets.map((ex) => (
                    <span
                      key={`${ex.kode_equipment}-${ex.machine}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A]"
                    >
                      <span>{ex.machine}</span>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#64748B]">
                        {ex.status_aset}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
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
          ) : (
            <>
              {/* =========================================================== */}
              {/* ROW 3 — FOUR KPI CARDS (Horizontal Icon Box + Bold Metrics) */}
              {/* =========================================================== */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {/* CARD 1 — AVAILABILITY */}
                <div
                  title={tr(
                    'Persentase waktu operasi efektif mesin terhadap kapasitas 24 jam/hari produksi (mulai 08:00 WIB).',
                    'Effective operating time percentage over 24h production day (starting 08:00 WIB).'
                  )}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#16A34A]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5-6 4 12 2.5-6H21" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[12.5px] font-semibold text-[#475569]">
                        Availability
                      </span>
                      {availDelta && (
                        <span className={`hidden rounded border px-1 py-0.5 text-[9.5px] font-bold xl:inline ${availDelta.toneCls}`}>
                          {availDelta.text}
                        </span>
                      )}
                    </div>
                    <p className={`suqma-kpi-num mt-0.5 text-[27px] font-black leading-tight sm:text-[31px] ${availColorCls}`}>
                      {formatAvailHeadline(data?.percent, lang)}
                    </p>
                  </div>
                </div>

                {/* CARD 2 — TOTAL DOWNTIME */}
                <div
                  title={tr(
                    'Akumulasi durasi mesin berhenti (stop_at hingga ready_at, interval tumpang tindih digabungkan).',
                    'Accumulated stop duration (stop_at to ready_at, overlapping intervals merged).'
                  )}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                      <circle cx="12" cy="12" r="8.5" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 2" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[12.5px] font-semibold text-[#475569]">
                        Total Downtime
                      </span>
                      {downDelta && (
                        <span className={`hidden rounded border px-1 py-0.5 text-[9.5px] font-bold xl:inline ${downDelta.toneCls}`}>
                          {downDelta.text}
                        </span>
                      )}
                    </div>
                    <p className="suqma-kpi-num mt-0.5 truncate text-[24px] font-black leading-tight text-[#0F172A] sm:text-[29px]">
                      {data ? formatDurationMs(data.down, lang, '0m') : '—'}
                    </p>
                    <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                      {formatLocaleNumber(data?.failureCount ?? 0, lang)}{' '}
                      {tr('kejadian fisik', 'physical events')}
                      {(data?.activeDownMs ?? 0) > 0 && (
                        <span className="ml-1 font-semibold text-amber-700">
                          · {tr('Aktif', 'Active')} {formatDurationMs(data?.activeDownMs, lang, '0m')}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {/* CARD 3 — MTTR */}
                <div
                  title={tr(
                    'Mean Time To Repair = Downtime Kejadian Pulih ÷ Jumlah Kejadian Pulih (Active Downtime dipisahkan).',
                    'Mean Time To Repair = Recovered Downtime ÷ Recovered Failures (Active Downtime excluded).'
                  )}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0284C7]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.3 2.3-2.8-2.8 2.3-2.3Z" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[12.5px] font-semibold text-[#475569]">
                        MTTR
                      </span>
                      {mttrDelta && (
                        <span className={`hidden rounded border px-1 py-0.5 text-[9.5px] font-bold xl:inline ${mttrDelta.toneCls}`}>
                          {mttrDelta.text}
                        </span>
                      )}
                    </div>
                    <p className="suqma-kpi-num mt-0.5 truncate text-[24px] font-black leading-tight text-[#0F172A] sm:text-[29px]">
                      {formatDurationMs(data?.mttrMs, lang, '—')}
                    </p>
                    <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                      {(data?.resolvedFailureCount ?? 0) > 0
                        ? `${formatLocaleNumber(data?.resolvedFailureCount ?? 0, lang)} ${tr('kejadian pulih', 'recovered')}`
                        : (data?.activeFailureCount ?? 0) > 0
                          ? tr('Active downtime dipisahkan', 'Active downtime excluded')
                          : tr('Hanya kejadian pulih', 'Recovered events only')}
                    </p>
                  </div>
                </div>

                {/* CARD 4 — MTBF */}
                <div
                  title={tr(
                    'Mean Time Between Failures = Total Waktu Operasi (Uptime) ÷ Jumlah Kejadian Breakdown.',
                    'Mean Time Between Failures = Total Uptime ÷ Breakdown Count.'
                  )}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#7C3AED]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[12.5px] font-semibold text-[#475569]">
                        MTBF
                      </span>
                      {mtbfDelta && (
                        <span className={`hidden rounded border px-1 py-0.5 text-[9.5px] font-bold xl:inline ${mtbfDelta.toneCls}`}>
                          {mtbfDelta.text}
                        </span>
                      )}
                    </div>
                    <p className="suqma-kpi-num mt-0.5 truncate text-[24px] font-black leading-tight text-[#0F172A] sm:text-[29px]">
                      {formatMtbfHours(data?.mtbfMs, lang, '—')}
                    </p>
                  </div>
                </div>
              </div>

              {/* =========================================================== */}
              {/* ROW 4 — MESIN MASIH BERHENTI (CURRENTLY STOPPED MACHINES)   */}
              {/* =========================================================== */}
              <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                {/* Card Header */}
                <div className="flex items-center justify-between gap-2 px-4 py-3.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-50 text-[#DC2626]">
                      <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true">
                        <path d="M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86L7.86 2Z" />
                        <rect x="7" y="10.8" width="10" height="2.4" rx="1" fill="white" />
                      </svg>
                    </span>
                    <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                      {tr('Mesin Masih Berhenti', 'Currently Stopped Machines')}
                    </h2>
                    <span
                      className={`hidden rounded-full px-2.5 py-0.5 text-xs font-extrabold md:inline-flex ${
                        (data?.runningStops?.length ?? 0) > 0
                          ? 'bg-rose-50 text-[#DC2626]'
                          : 'bg-emerald-50 text-[#059669]'
                      }`}
                    >
                      {data?.runningStops?.length ?? 0} {tr('mesin', 'machines')}
                    </span>
                    {(data?.active ?? 0) > 0 && (
                      <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-[#475569] lg:inline-flex">
                        {tr('SPK terkait stop', 'Stop-related SPK')}: {data?.active}
                      </span>
                    )}
                    {(data?.missing ?? 0) > 0 && (
                      <span className="hidden rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-[#D97706] lg:inline-flex">
                        {data?.missing} {tr('tanpa jam stop', 'missing stop time')}
                      </span>
                    )}
                  </div>

                  {/* Mobile Pill on Right matching Mobile Mockup */}
                  <span
                    className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold md:hidden ${
                      (data?.runningStops?.length ?? 0) > 0
                        ? 'bg-rose-50 text-[#DC2626]'
                        : 'bg-emerald-50 text-[#059669]'
                    }`}
                  >
                    {data?.runningStops?.length ?? 0} {tr('mesin', 'machines')}
                  </span>
                </div>

                {!data?.runningStops || data.runningStops.length === 0 ? (
                  <div className="mx-4 mb-3.5 flex items-center gap-2.5 rounded-xl bg-emerald-50/80 px-3.5 py-2.5 text-xs font-bold text-[#059669]">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100">✓</span>
                    <span>
                      {tr('Tidak ada mesin yang sedang berhenti.', 'No machines currently stopped.')}
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Desktop Compact Table Matching Screenshot */}
                    <div className="hidden px-4 pb-4 md:block">
                      <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                        <table className="min-w-full border-collapse text-left text-[13px]">
                          <thead className="bg-[#EEF2F6]">
                            <tr>
                              <th className="px-4 py-2.5 font-extrabold text-[#0F172A]">
                                {tr('Mesin', 'Machine')}
                              </th>
                              <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">SPK</th>
                              <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">
                                {tr('Mulai berhenti', 'Stop since')}
                              </th>
                              <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">
                                {tr('Durasi', 'Duration')}
                              </th>
                              <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">PIC</th>
                              <th className="px-4 py-2.5 text-right font-bold text-[#334155]">
                                {tr('Aksi', 'Action')}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] bg-white">
                            {data.runningStops.map((stop) => {
                              const runMs = Math.max(0, effectiveNow - stop.start);
                              const mainTicket = stop.tickets[0] || '';
                              const hasPic = Boolean(stop.pic && stop.pic.trim());
                              return (
                                <tr
                                  key={`${stop.machine}-${mainTicket}`}
                                  className="transition hover:bg-slate-50/80"
                                >
                                  <td className="px-4 py-3">
                                    <p className="font-extrabold tracking-tight text-[#0F172A]">
                                      {stop.machine}
                                    </p>
                                    {stop.description && (
                                      <p className="mt-0.5 max-w-[260px] truncate text-[11.5px] font-medium text-[#64748B]">
                                        {stop.description}
                                      </p>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3 font-bold text-[#0284C7]">
                                    {stop.tickets.length > 0
                                      ? stop.tickets.map((t) => `SPK #${t}`).join(', ')
                                      : '—'}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3 font-medium text-[#334155]">
                                    {formatStopSinceCompact(stop.start, lang)}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3 font-extrabold tabular-nums text-[#DC2626]">
                                    {formatDurationMs(runMs, lang, '0m')}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    {hasPic ? (
                                      <span className="text-xs font-bold text-[#0F172A]">{stop.pic}</span>
                                    ) : (
                                      <StatusBadge label="Unassigned" tone="warning" />
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-4 py-3 text-right">
                                    {mainTicket ? (
                                      <button
                                        type="button"
                                        onClick={() => onOpenSpkDetail(mainTicket, stop.machine)}
                                        className="rounded-lg bg-[#0284C7] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#0369A1]"
                                      >
                                        {tr('Detail SPK', 'View SPK')}
                                      </button>
                                    ) : (
                                      '—'
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Mobile Clean Divided Rows Matching Mobile Screenshot */}
                    <div className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0] md:hidden">
                      {data.runningStops.map((stop) => {
                        const runMs = Math.max(0, effectiveNow - stop.start);
                        const mainTicket = stop.tickets[0] || '';
                        return (
                          <button
                            key={`m-${stop.machine}-${mainTicket}`}
                            type="button"
                            onClick={() => {
                              if (mainTicket) onOpenSpkDetail(mainTicket, stop.machine);
                            }}
                            className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:bg-slate-50"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[14.5px] font-extrabold tracking-tight text-[#0F172A]">
                                {stop.machine}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                                <span className="font-extrabold text-[#0284C7]">
                                  {mainTicket ? `SPK #${mainTicket}` : '—'}
                                </span>
                                <span className="text-slate-300">|</span>
                                <span className="font-medium text-[#475569]">
                                  {formatStopSinceCompact(stop.start, lang)}
                                </span>
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-[14.5px] font-extrabold tabular-nums text-[#DC2626]">
                                {formatDurationMs(runMs, lang, '0m')}
                              </span>
                              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 text-[#64748B]" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
                              </svg>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* =========================================================== */}
              {/* ROW 5 — TREN AVAILABILITY (58%) & DOWNTIME TERTINGGI (42%)  */}
              {/* =========================================================== */}
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
                {/* LEFT: TREN AVAILABILITY */}
                <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" className="h-4 w-4 text-[#0284C7]" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16l6-6 4 4 8-8" />
                      </svg>
                      <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                        {tr('Tren Availability', 'Daily Availability Trend')}
                      </h2>
                    </div>
                    {data?.dataAvailable && (
                      <span className="hidden text-[11px] font-semibold text-[#64748B] sm:inline">
                        {formatDateRangeLabel(data.dataAvailable.from, data.dataAvailable.to, lang)}
                      </span>
                    )}
                  </div>

                  {plottedTrend.length === 0 ? (
                    <div className="my-6">
                      <EmptyState
                        title={tr('Belum ada data pelacakan pada periode ini', 'No tracking data in this period')}
                        description={tr(
                          'Pilih periode setelah tanggal awal pelacakan untuk melihat grafik tren availability.',
                          'Select a period after the tracking start date to view the trend chart.'
                        )}
                      />
                    </div>
                  ) : (
                    <div className="relative mt-2">
                      <svg
                        viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                        className="h-[220px] w-full overflow-visible sm:h-[250px]"
                        role="img"
                        aria-label="Tren Availability"
                        onMouseLeave={() => setHoveredIdx(null)}
                      >
                        <defs>
                          <linearGradient id="suqmaAvailBlueGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#0284C7" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="#0284C7" stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Gridlines & Adaptive Y-Axis Labels */}
                        {chartGeom.ticks.map((tickVal) => {
                          const plotH = chartGeom.H - chartGeom.padT - chartGeom.padB;
                          const y =
                            chartGeom.padT +
                            plotH -
                            ((tickVal - chartGeom.yMin) /
                              Math.max(chartGeom.yMax - chartGeom.yMin, 1)) *
                              plotH;
                          return (
                            <g key={tickVal}>
                              <line
                                x1={chartGeom.padL}
                                x2={chartGeom.W - chartGeom.padR}
                                y1={y}
                                y2={y}
                                stroke={tickVal === chartGeom.yMin ? '#CBD5E1' : '#E2E8F0'}
                                strokeDasharray={tickVal === chartGeom.yMin ? undefined : '3 3'}
                                strokeWidth="1"
                              />
                              <text
                                x={chartGeom.padL - 8}
                                y={y + 4}
                                textAnchor="end"
                                className="fill-[#475569] text-[11px] font-semibold"
                              >
                                {tickVal}%
                              </text>
                            </g>
                          );
                        })}

                        {/* Vertical Subtle Dashed Gridlines at X-Axis Label Ticks */}
                        {chartGeom.points.map((pt) => {
                          const total = chartGeom.points.length;
                          const labelStep = total <= 5 ? 1 : total <= 10 ? 2 : Math.ceil(total / 4);
                          const showLabel =
                            pt.idx === 0 || pt.idx === total - 1 || pt.idx % labelStep === 0;
                          if (!showLabel) return null;
                          return (
                            <line
                              key={`vg-${pt.item.day}`}
                              x1={pt.x}
                              x2={pt.x}
                              y1={chartGeom.padT}
                              y2={chartGeom.H - chartGeom.padB}
                              stroke="#E2E8F0"
                              strokeDasharray={pt.idx === 0 ? undefined : '3 3'}
                              strokeWidth="1"
                            />
                          );
                        })}

                        {/* Area Fill + Smooth Crisp Blue Line */}
                        {chartGeom.segments.map((seg, i) => (
                          <g key={i}>
                            {seg.area && <path d={seg.area} fill="url(#suqmaAvailBlueGrad)" />}
                            <path
                              d={seg.line}
                              fill="none"
                              stroke="#0284C7"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </g>
                        ))}

                        {/* Points & X-Axis Labels */}
                        {chartGeom.points.map((pt) => {
                          const total = chartGeom.points.length;
                          const labelStep = total <= 5 ? 1 : total <= 10 ? 2 : Math.ceil(total / 4);
                          const showLabel =
                            pt.idx === 0 || pt.idx === total - 1 || pt.idx % labelStep === 0;
                          const isLast = pt.idx === chartGeom.lastValidIdx;
                          const isHovered = hoveredIdx === pt.idx;

                          return (
                            <g key={pt.item.day}>
                              {pt.y !== null && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={isLast || isHovered ? 5.2 : 3.8}
                                  fill={isLast || isHovered ? '#0284C7' : '#FFFFFF'}
                                  stroke="#0284C7"
                                  strokeWidth={isLast || isHovered ? 2.4 : 2.2}
                                />
                              )}
                              {showLabel && (
                                <text
                                  x={pt.x}
                                  y={chartGeom.H - 8}
                                  textAnchor={
                                    pt.idx === 0
                                      ? 'start'
                                      : pt.idx === total - 1
                                        ? 'end'
                                        : 'middle'
                                  }
                                  className="fill-[#475569] text-[11px] font-semibold"
                                >
                                  {formatShortDayMonth(pt.item.day, lang)}
                                </text>
                              )}
                              <rect
                                x={pt.x - 16}
                                y={chartGeom.padT}
                                width={32}
                                height={chartGeom.H - chartGeom.padT - chartGeom.padB}
                                fill="transparent"
                                className="cursor-pointer"
                                onMouseEnter={() => setHoveredIdx(pt.idx)}
                                onClick={() =>
                                  setHoveredIdx((prevIdx) => (prevIdx === pt.idx ? null : pt.idx))
                                }
                              />
                            </g>
                          );
                        })}

                        {/* Floating Blue Callout Pill Above Latest/Hovered Point (exact mockup style) */}
                        {(() => {
                          const activePt = hoveredPoint && hoveredPoint.y !== null ? hoveredPoint : lastValidPoint;
                          if (!activePt || activePt.y === null || activePt.item.value === null) return null;
                          const pillText = formatAvailHeadline(activePt.item.value, lang);
                          const pillW = 48;
                          const pillH = 22;
                          const cx = Math.min(
                            Math.max(activePt.x, chartGeom.padL + pillW / 2),
                            chartGeom.W - chartGeom.padR - pillW / 2 + 12
                          );
                          const py = Math.max(4, activePt.y - 34);
                          return (
                            <g className="pointer-events-none">
                              <rect
                                x={cx - pillW / 2}
                                y={py}
                                width={pillW}
                                height={pillH}
                                rx="6"
                                fill="#0284C7"
                              />
                              <polygon
                                points={`${cx - 4},${py + pillH} ${cx + 4},${py + pillH} ${cx},${py + pillH + 5}`}
                                fill="#0284C7"
                              />
                              <text
                                x={cx}
                                y={py + 14.5}
                                textAnchor="middle"
                                className="fill-white text-[11px] font-extrabold"
                              >
                                {pillText}
                              </text>
                            </g>
                          );
                        })()}
                      </svg>

                      {/* Detailed Tooltip Strip on Hover/Tap */}
                      {hoveredPoint && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-[#EDF5FD] px-3 py-2 text-xs">
                          <span className="font-extrabold text-[#0F172A]">
                            {formatLocaleDate(`${hoveredPoint.item.day}T08:00:00+07:00`, lang)}
                          </span>
                          <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-bold text-[#334155]">
                            <span>
                              Avail:{' '}
                              <span className="text-[#0284C7]">
                                {formatPercent(hoveredPoint.item.value, lang, 1, '—')}
                              </span>
                            </span>
                            <span>
                              Downtime:{' '}
                              <span className="text-[#D97706]">
                                {formatDurationMs(hoveredPoint.item.downMs, lang, '0m')}
                              </span>
                            </span>
                            <span>
                              Breakdown: <span className="text-[#0F172A]">{hoveredPoint.item.breakdownCount}</span>
                            </span>
                            <span>
                              {tr('Mesin', 'Machines')}:{' '}
                              <span className="text-[#0F172A]">{hoveredPoint.item.machineCount}</span>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* RIGHT: DOWNTIME TERTINGGI */}
                <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 text-[#0284C7]" aria-hidden="true">
                          <rect x="4" y="13" width="3.5" height="7" rx="1" />
                          <rect x="10.25" y="8" width="3.5" height="12" rx="1" />
                          <rect x="16.5" y="4" width="3.5" height="16" rx="1" />
                        </svg>
                        <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                          {tr('Downtime Tertinggi', 'Top 5 Downtime')}
                        </h2>
                      </div>

                      {/* Pill Toggle: [ Durasi | % ] matching screenshots */}
                      <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11.5px] font-bold">
                        <button
                          type="button"
                          onClick={() => setTopMode('DURATION')}
                          className={`rounded-full px-3 py-1 transition ${
                            topMode === 'DURATION'
                              ? 'bg-[#0284C7] text-white shadow-xs'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {tr('Durasi', 'Duration')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setTopMode('CONTRIBUTION')}
                          className={`rounded-full px-3 py-1 transition ${
                            topMode === 'CONTRIBUTION'
                              ? 'bg-[#0284C7] text-white shadow-xs'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          %
                        </button>
                      </div>
                    </div>

                    {top5Rows.length === 0 ? (
                      <div className="mt-6">
                        <EmptyState
                          title={tr('Tidak ada downtime tercatat', 'No downtime recorded')}
                          description={tr(
                            'Seluruh mesin pada cakupan filter beroperasi tanpa catatan downtime.',
                            'All machines ran without recorded downtime in this filter scope.'
                          )}
                        />
                      </div>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {top5Rows.map((row) => {
                          const barWidth =
                            topMode === 'DURATION'
                              ? Math.max(6, Math.min(100, row.durationRatio))
                              : Math.max(6, Math.min(100, row.contribPct));
                          const isTop = row.rank === 1;
                          return (
                            <button
                              key={row.machine}
                              type="button"
                              onClick={() => {
                                if (row.perf) setDrawerMachine(row.perf);
                              }}
                              className="group grid w-full grid-cols-12 items-center gap-2.5 text-left"
                            >
                              <span className="col-span-5 truncate text-[13.5px] font-black tracking-tight text-[#0F172A] group-hover:text-[#0284C7] group-hover:underline sm:col-span-4">
                                {row.machine}
                              </span>
                              <div className="col-span-4 h-3.5 overflow-hidden rounded-[5px] bg-[#E8F1FA] sm:col-span-5">
                                <div
                                  style={{ width: `${barWidth}%` }}
                                  className={`h-full rounded-[5px] transition-all duration-200 ${
                                    isTop
                                      ? 'bg-gradient-to-r from-[#0284C7] to-[#2563EB]'
                                      : 'bg-[#2196F3]'
                                  }`}
                                />
                              </div>
                              <span className="col-span-3 text-right text-[13.5px] font-extrabold tabular-nums text-[#0F172A]">
                                {topMode === 'DURATION'
                                  ? formatDurationMs(row.downMs, lang, '0m')
                                  : formatPercent(row.contribPct, lang, 1, '0%')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Soft Blue Info Insight Box Matching Screenshots */}
                  {top5Rows.length > 0 && (data?.down ?? 0) > 0 && (
                    <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#D7E8FA] bg-[#EDF5FD] px-3.5 py-2.5 text-[12.5px] text-[#1E3A5F]">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-[#0284C7] text-[11px] font-extrabold text-[#0284C7]">
                        i
                      </span>
                      <p className="leading-snug font-medium">
                        <strong className="font-extrabold text-[#0369A1]">
                          {top5Rows[0].machine}
                        </strong>{' '}
                        {tr('menyumbang', 'contributes')}{' '}
                        <strong className="font-extrabold text-[#0284C7]">
                          {formatPercent(top5Rows[0].contribPct, lang, 1, '0%')}
                        </strong>{' '}
                        {tr('total downtime.', 'of total downtime.')}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* =========================================================== */}
              {/* ROW 6 — MACHINE PERFORMANCE OVERVIEW (TABLE + MOBILE CARDS) */}
              {/* =========================================================== */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                      {tr('Performa Mesin', 'Machine Performance Overview')}
                    </h2>
                    <p className="text-[11.5px] font-medium text-[#64748B]">
                      {formatLocaleNumber(filteredPerf.length, lang)}{' '}
                      {tr('mesin sesuai filter aktif', 'machines matching active filter')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[180px] flex-1 sm:w-56 sm:flex-none">
                      <input
                        type="search"
                        value={perfSearch}
                        onChange={(e) => {
                          setPerfSearch(e.target.value);
                          setPerfPage(1);
                        }}
                        placeholder={tr('Cari nama / kode mesin...', 'Search machine...')}
                        className="min-h-[38px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-base font-medium text-[#0F172A] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none sm:text-xs"
                      />
                    </div>

                    <select
                      aria-label={tr('Filter status mesin', 'Filter machine status')}
                      value={perfStatus}
                      onChange={(e) => {
                        setPerfStatus(e.target.value as MachineStatusFilter);
                        setPerfPage(1);
                      }}
                      className="min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold text-[#0F172A]"
                    >
                      <option value="ALL">{tr('Semua Status', 'All Statuses')}</option>
                      <option value="RUNNING">Running</option>
                      <option value="ABNORMAL">Abnormal</option>
                      <option value="STOP">Stop</option>
                      <option value="COMMISSIONING">Commissioning</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>

                    <ActionButton
                      variant="secondary"
                      size="sm"
                      loading={exporting}
                      disabled={filteredPerf.length === 0}
                      onClick={() => void handleExportExcel()}
                    >
                      {tr('Export Excel', 'Export Excel')}
                    </ActionButton>
                  </div>
                </div>

                {pagedPerf.length === 0 ? (
                  <div className="mt-4">
                    <EmptyState
                      title={tr('Tidak ada mesin yang cocok dengan pencarian', 'No matching machines found')}
                    />
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="mt-3 hidden overflow-x-auto rounded-xl border border-[#E2E8F0] md:block">
                      <table className="min-w-full border-collapse text-left text-[12.5px]">
                        <thead className="border-b border-[#E2E8F0] bg-[#EEF2F6]">
                          <tr>
                            {(
                              [
                                ['machine', tr('Mesin', 'Machine Name'), 'left'],
                                ['availabilityPct', 'Availability %', 'right'],
                                ['downMs', tr('Total Downtime', 'Total Downtime'), 'right'],
                                ['breakdownCount', tr('Breakdown', 'Breakdown'), 'right'],
                                ['mttrMs', 'MTTR', 'right'],
                                ['mtbfMs', 'MTBF', 'right'],
                              ] as const
                            ).map(([k, label, align]) => (
                              <th
                                key={k}
                                className={`whitespace-nowrap px-3.5 py-2.5 font-extrabold text-[#0F172A] ${
                                  align === 'right' ? 'text-right' : 'text-left'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => togglePerfSort(k)}
                                  className="inline-flex items-center gap-1 hover:text-[#0284C7]"
                                >
                                  <span>{label}</span>
                                  <span className="text-[10px] text-slate-400">
                                    {perfSortKey === k ? (perfSortDir === 'asc' ? '▲' : '▼') : '↕'}
                                  </span>
                                </button>
                              </th>
                            ))}
                            <th className="whitespace-nowrap px-3 py-2.5 font-bold text-[#334155]">
                              {tr('Status', 'Status')}
                            </th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold text-[#334155]">
                              Detail
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] bg-white">
                          {pagedPerf.map((row) => {
                            const st = statusMeta(row.currentStatus, tr);
                            return (
                              <tr key={row.machine} className="hover:bg-slate-50/80">
                                <td className="px-3.5 py-2.5">
                                  <p className="font-extrabold text-[#0F172A]">{row.machine}</p>
                                  <p className="text-[11px] font-medium text-[#64748B]">
                                    {row.kode_equipment || '—'} · {row.grup_equipment || '—'}
                                  </p>
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-extrabold tabular-nums text-[#0F172A]">
                                  {formatPercent(row.availabilityPct, lang, 1, 'N/A')}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums text-[#0F172A]">
                                  {row.downMs > 0 ? formatDurationMs(row.downMs, lang, '0m') : '0m'}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums text-[#0F172A]">
                                  {formatLocaleNumber(row.breakdownCount, lang)}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#334155]">
                                  {formatDurationMs(row.mttrMs, lang, 'N/A')}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#334155]">
                                  {formatMtbfHours(row.mtbfMs, lang, 'N/A')}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  <StatusBadge label={st.label} tone={st.tone} dot />
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => setDrawerMachine(row)}
                                    className="rounded-lg border border-[#38BDF8] bg-white px-3 py-1 text-xs font-bold text-[#0284C7] hover:bg-sky-50"
                                  >
                                    {tr('Detail', 'Detail')}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Expandable Cards */}
                    <div className="mt-3 space-y-2 md:hidden">
                      {pagedPerf.map((row) => {
                        const st = statusMeta(row.currentStatus, tr);
                        const isOpen = expandedPerfRow === row.machine;
                        return (
                          <div
                            key={`mc-${row.machine}`}
                            className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPerfRow((prevRow) =>
                                  prevRow === row.machine ? null : row.machine
                                )
                              }
                              className="flex min-h-[56px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-extrabold text-[#0F172A]">
                                  {row.machine}
                                </p>
                                <div className="mt-1 flex items-center gap-2">
                                  <StatusBadge label={st.label} tone={st.tone} dot />
                                  <span className="text-xs font-bold text-[#475569]">
                                    {row.downMs > 0 ? formatDurationMs(row.downMs, lang, '0m') : '0m'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-sm font-extrabold tabular-nums text-[#0F172A]">
                                  {formatPercent(row.availabilityPct, lang, 1, 'N/A')}
                                </span>
                                <span className="text-slate-400">{isOpen ? '▴' : '▾'}</span>
                              </div>
                            </button>

                            {isOpen && (
                              <div className="space-y-2.5 border-t border-[#E2E8F0] bg-[#F5F7FA] px-3.5 py-3 text-xs">
                                <div className="grid grid-cols-3 gap-2">
                                  <div>
                                    <p className="text-[11px] font-semibold text-[#64748B]">Breakdown</p>
                                    <p className="font-extrabold text-[#0F172A]">
                                      {row.breakdownCount}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[11px] font-semibold text-[#64748B]">MTTR</p>
                                    <p className="font-extrabold text-[#0F172A]">
                                      {formatDurationMs(row.mttrMs, lang, 'N/A')}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[11px] font-semibold text-[#64748B]">MTBF</p>
                                    <p className="font-extrabold text-[#0F172A]">
                                      {formatMtbfHours(row.mtbfMs, lang, 'N/A')}
                                    </p>
                                  </div>
                                </div>
                                <ActionButton
                                  fullWidth
                                  size="md"
                                  variant="secondary"
                                  onClick={() => setDrawerMachine(row)}
                                >
                                  {tr('Buka Riwayat Downtime Mesin', 'Open Machine Downtime History')}
                                </ActionButton>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Pagination */}
                    {totalPerfPages > 1 && (
                      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#475569]">
                        <span>
                          {tr('Halaman', 'Page')} <strong>{safePerfPage}</strong> / {totalPerfPages}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <ActionButton
                            variant="secondary"
                            size="sm"
                            disabled={safePerfPage <= 1}
                            onClick={() => setPerfPage((p) => Math.max(1, p - 1))}
                          >
                            {tr('Sebelumnya', 'Prev')}
                          </ActionButton>
                          <ActionButton
                            variant="secondary"
                            size="sm"
                            disabled={safePerfPage >= totalPerfPages}
                            onClick={() => setPerfPage((p) => Math.min(totalPerfPages, p + 1))}
                          >
                            {tr('Berikutnya', 'Next')}
                          </ActionButton>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* MOBILE FILTER BOTTOM SHEET */}
      <BottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title={tr('Filter Analisis Availability', 'Availability Analytics Filters')}
      >
        <div className="space-y-3 pb-2">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">{tr('Periode', 'Period')}</span>
            <select
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value as PeriodPreset);
                setPerfPage(1);
              }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {period === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#475569]">{tr('Dari', 'From')}</span>
                <input
                  type="date"
                  value={customFrom}
                  max={customTo || todayProdYmd()}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setPerfPage(1);
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-sm font-semibold text-[#0F172A]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#475569]">{tr('Sampai', 'To')}</span>
                <input
                  type="date"
                  value={customTo}
                  min={customFrom}
                  max={todayProdYmd()}
                  onChange={(e) => {
                    setCustomTo(e.target.value);
                    setPerfPage(1);
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-sm font-semibold text-[#0F172A]"
                />
              </label>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">{tr('Cakupan Aset', 'Asset Scope')}</span>
            <select
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as ScopeKey);
                setMachine('');
                setPerfPage(1);
              }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              <option value="ALL">{tr('Semua Aset', 'All Assets')}</option>
              <option value="PRODUCTION">{tr('Produksi', 'Production')}</option>
              <option value="UTILITY">{tr('Utility & Kelistrikan', 'Utility & Electrical')}</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">{tr('Mesin', 'Machine')}</span>
            <select
              value={machine}
              onChange={(e) => {
                setMachine(e.target.value);
                setPerfPage(1);
              }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              <option value="">{tr('Semua Mesin', 'All Machines')}</option>
              {choices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">Shift</span>
            <select
              value={shift}
              onChange={(e) => {
                setShift(e.target.value);
                setPerfPage(1);
              }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              <option value="0">{tr('Semua Shift', 'All Shifts')}</option>
              <option value="1">Shift 1 (08–16)</option>
              <option value="2">Shift 2 (16–00)</option>
              <option value="3">Shift 3 (00–08)</option>
            </select>
          </label>

          <label className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] px-3.5 text-sm font-bold text-[#0F172A]">
            <span>{tr('Sertakan Commissioning', 'Include Commissioning')}</span>
            <input
              type="checkbox"
              checked={includeCommissioning}
              onChange={(e) => {
                setIncludeCommissioning(e.target.checked);
                setPerfPage(1);
              }}
              className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <ActionButton
              variant="secondary"
              size="lg"
              onClick={() => {
                resetFilters();
                setMobileFilterOpen(false);
              }}
            >
              {tr('Reset', 'Reset')}
            </ActionButton>
            <ActionButton size="lg" onClick={() => setMobileFilterOpen(false)}>
              {tr('Terapkan', 'Apply')}
            </ActionButton>
          </div>
        </div>
      </BottomSheet>

      {/* MACHINE DOWNTIME HISTORY DRAWER */}
      <ModalDrawer
        open={Boolean(drawerMachine)}
        onClose={() => setDrawerMachine(null)}
        mode="drawer"
        title={drawerMachine?.machine || ''}
        subtitle={
          drawerMachine
            ? `${drawerMachine.kode_equipment || '—'} · ${drawerMachine.grup_equipment || '—'}`
            : undefined
        }
      >
        {drawerMachine && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3">
                <p className="text-[11px] font-semibold text-[#64748B]">Availability</p>
                <p className="mt-0.5 text-xl font-extrabold text-[#15803D]">
                  {formatPercent(drawerMachine.availabilityPct, lang, 1, 'N/A')}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3">
                <p className="text-[11px] font-semibold text-[#64748B]">Total Downtime</p>
                <p className="mt-0.5 text-xl font-extrabold text-[#D97706]">
                  {formatDurationMs(drawerMachine.downMs, lang, '0m')}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3">
                <p className="text-[11px] font-semibold text-[#64748B]">MTTR</p>
                <p className="mt-0.5 text-base font-extrabold text-[#0F172A]">
                  {formatDurationMs(drawerMachine.mttrMs, lang, 'N/A')}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3">
                <p className="text-[11px] font-semibold text-[#64748B]">MTBF</p>
                <p className="mt-0.5 text-base font-extrabold text-[#0F172A]">
                  {formatMtbfHours(drawerMachine.mtbfMs, lang, 'N/A')}
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#475569]">
                {tr('Riwayat SPK & Downtime Terbaru', 'Recent SPK & Downtime History')}
              </h3>
              {drawerMachine.kode_equipment &&
              drawerLoadedCode !== drawerMachine.kode_equipment ? (
                <div className="mt-2">
                  <LoadingSkeleton variant="row" count={4} />
                </div>
              ) : !drawerDetail?.spkHistory?.length ? (
                <p className="mt-2 rounded-xl border border-dashed border-[#CBD5E1] p-4 text-center text-xs text-[#64748B]">
                  {tr('Belum ada riwayat SPK untuk mesin ini.', 'No SPK history found for this machine.')}
                </p>
              ) : (
                <div className="mt-2 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
                  {drawerDetail.spkHistory.slice(0, 15).map((spk) => {
                    const downMin =
                      spk.stop_at && spk.ready_at
                        ? Math.max(
                            0,
                            Math.round(
                              (new Date(spk.ready_at).getTime() -
                                new Date(spk.stop_at).getTime()) /
                                60000
                            )
                          )
                        : spk.stop_at
                          ? Math.max(
                              0,
                              Math.round((effectiveNow - new Date(spk.stop_at).getTime()) / 60000)
                            )
                          : null;

                    return (
                      <div key={spk.id_spk} className="space-y-1 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDrawerMachine(null);
                              onOpenSpkDetail(String(spk.no_spk), drawerMachine.machine);
                            }}
                            className="font-extrabold text-[#0284C7] hover:underline"
                          >
                            SPK #{spk.no_spk}
                          </button>
                          <StatusBadge
                            label={spk.status || 'OPEN'}
                            tone={resolveOperationalTone(spk.status)}
                          />
                        </div>
                        <p className="font-medium text-[#0F172A]">{spk.masalah || '—'}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                          <span>PIC: {spk.teknisi || tr('Belum ada', 'Unassigned')}</span>
                          {downMin !== null && (
                            <span className="font-bold text-[#D97706]">
                              Downtime: {formatDurationMinutes(downMin, lang, { compact: true })}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalDrawer>
    </section>
  );
}
