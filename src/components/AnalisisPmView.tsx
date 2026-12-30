'use client';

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
  formatLocaleDate,
  formatLocaleNumber,
  formatPercent,
} from '@/lib/designSystem';
import {
  getTodayWibYmd,
  shiftYmdCalendar,
  type PmChartGranularity,
  type PmGroupMode,
  type PmMeasureTypeFilter,
  type PmPeriodPreset,
  type PmResultFilter,
  type PmStatusFilter,
} from '@/lib/pmAnalytics';

type SecondaryTab = 'SCHEDULE' | 'COMPLIANCE' | 'WORKLOAD' | 'PREDICTIVE' | 'NG_OVERDUE';

interface PmTaskRow {
  id_jadwal: number;
  date: string;
  week_no: string;
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  kondisi_mesin: string;
  durasi_menit: number;
  jumlah_personel: number;
  responsible_party: string;
  status: string;
  computedStatus: 'UPCOMING' | 'DUE_TODAY' | 'COMPLETED_ON_TIME' | 'COMPLETED_LATE' | 'COMPLETED_UNKNOWN_TIME' | 'OVERDUE';
  comment: string | null;
  executed_at: string | null;
  executed_by: string | null;
  nilai_aktual: number | null;
  satuan: string;
  hasil_eval: string | null;
  is_predictive: boolean;
  parameter_ukur: string | null;
}

interface EquipComplianceRow {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  scheduled: number;
  due: number;
  completed: number;
  completedOnTime: number;
  overdue: number;
  ngCount: number;
  pdmCount: number;
  estimatedManHours: number;
  compliancePct: number | null;
}

interface PmAnalyticsPayload {
  period: {
    preset: PmPeriodPreset;
    from: string;
    to: string;
    days: number;
    todayWib: string;
    isFuturePeriod: boolean;
  };
  summary: {
    scheduled: number;
    machinesCount: number;
    dueCount: number;
    completed: number;
    completedOnTime: number;
    completedOnTimeDue: number;
    completedLate: number;
    overdue: number;
    overdueMachines: number;
    oldestOverdueDate: string | null;
    dueToday: number;
    upcoming: number;
    unassignedOpen: number;
    estimatedManHours: number;
    completionRatePct: number | null;
    compliancePct: number | null;
    previousCompliancePct: number | null;
    previousDueCount: number;
    previousOverdue: number;
  };
  inspection: {
    totalInspected: number;
    okCount: number;
    ngCount: number;
    pendingInspection: number;
    predictiveScheduled: number;
    predictiveFilled: number;
    evalNormal: number;
    evalWarning: number;
    evalNg: number;
  };
  series: Array<{
    bucket: string;
    scheduled: number;
    completedOnTime: number;
    completedLate: number;
    overdue: number;
    estimatedManHours: number;
  }>;
  equipmentCompliance: EquipComplianceRow[];
  frequencyCompliance: Array<{
    frequency: string;
    scheduled: number;
    due: number;
    completed: number;
    completedOnTime: number;
    overdue: number;
    estimatedManHours: number;
    compliancePct: number | null;
  }>;
  technicianWorkload: Array<{
    technician: string;
    section: string;
    shiftLabel: string;
    scheduledShiftDays: number | null;
    assignedPm: number;
    completedPm: number;
    overduePm: number;
    estimatedDurationHours: number;
    estimatedManHours: number;
    availablePmHours: number | null;
    workloadPct: number | null;
    machinesCount: number;
  }>;
  sectionWorkload: Array<{
    section: string;
    technicians: number;
    assignedPm: number;
    completedPm: number;
    overduePm: number;
    estimatedManHours: number;
  }>;
  overdueAnalysis: {
    total: number;
    oldestDate: string | null;
    buckets: Array<{ key: string; labelId: string; labelEn: string; count: number }>;
    rows: Array<{
      id_jadwal: number;
      date: string;
      kode_equipment: string;
      equipment: string;
      sub_equipment: string;
      kode_task: string;
      maintenance_task: string;
      frequency: string;
      responsible_party: string;
      section: string;
      overdueDays: number;
    }>;
  };
  ngMonitoring: {
    totalNg: number;
    openFindings: number;
    spkCreated: number;
    verifiedClosed: number;
    rows: Array<{
      id_jadwal: number;
      date: string;
      kode_equipment: string;
      equipment: string;
      sub_equipment: string;
      kode_task: string;
      maintenance_task: string;
      comment: string;
      responsible_party: string;
      nilai_aktual: number | null;
      satuan: string;
      parameter_ukur: string | null;
      relatedSpkNo: number | null;
      relatedSpkStatus: string | null;
      followUpStatus: 'OPEN_FINDING' | 'SPK_CREATED' | 'VERIFIED_CLOSED';
      agingDays: number | null;
    }>;
  };
  predictive: {
    parameters: Array<{
      parameter: string;
      unit: string;
      rule: string;
      taskCount: number;
      minLimit: number | null;
      warnLimit: number | null;
      maxLimit: number | null;
    }>;
    summary: {
      count: number;
      latestValue: number | null;
      previousValue: number | null;
      delta: number | null;
      avgValue: number | null;
      minValue: number | null;
      maxValue: number | null;
      unit: string;
      lastDate: string | null;
      batas_min: number | null;
      batas_warning: number | null;
      batas_max: number | null;
      aturan_eval: string | null;
    };
    readings: Array<{
      id_jadwal: number;
      date: string;
      executed_at: string | null;
      kode_equipment: string;
      equipment: string;
      sub_equipment: string;
      kode_task: string;
      maintenance_task: string;
      technician: string;
      value: number;
      unit: string;
      parameter: string;
      evalStatus: string;
      batas_min: number | null;
      batas_warning: number | null;
      batas_max: number | null;
      aturan_eval: string;
      comment: string | null;
    }>;
  };
  insights: Array<{
    id: string;
    tone: 'danger' | 'warning' | 'info';
    textId: string;
    textEn: string;
    action: 'OVERDUE' | 'NG' | 'UNASSIGNED' | 'PDM' | 'WORKLOAD';
  }>;
  nearestDate: string | null;
  details: {
    groupMode: PmGroupMode;
    groups: Array<{
      key: string;
      samplePic: string;
      total: number;
      due: number;
      completed: number;
      outstanding: number;
      overdue: number;
      compliancePct: number | null;
    }>;
    rows: PmTaskRow[];
    pagination: {
      page: number;
      pageSize: number;
      totalRows: number;
      totalPages: number;
    };
  };
  filterOptions: {
    equipments: string[];
    equipmentGroups: string[];
    frequencies: string[];
    technicians: string[];
    sections: string[];
  };
  meta: {
    canViewAll: boolean;
  };
}

const STORAGE_KEY = 'suqma_pm_analytics_filters_v1';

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
  if (from.slice(0, 7) === to.slice(0, 7)) {
    const d1 = Number(from.slice(8, 10));
    const endFull = formatLocaleDate(`${to}T08:00:00+07:00`, lang);
    return `${d1} – ${endFull}`;
  }
  return `${formatShortDayMonth(from, lang)} – ${formatLocaleDate(`${to}T08:00:00+07:00`, lang)}`;
}

function formatNumberIdEn(v: number | null | undefined, lang: 'id' | 'en', maxDec = 1): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDec,
  }).format(v);
}

function pmComputedStatusBadge(
  row: PmTaskRow,
  tr: (id: string, en: string) => string
): { label: string; cls: string } {
  const isNg =
    row.status.toUpperCase().includes('NG') || (row.hasil_eval || '').toUpperCase() === 'NG';
  if (isNg) return { label: 'NG', cls: 'bg-rose-50 text-[#DC2626] border-rose-200' };
  switch (row.computedStatus) {
    case 'COMPLETED_ON_TIME':
      return { label: tr('Selesai', 'Completed'), cls: 'bg-emerald-50 text-[#059669] border-emerald-200' };
    case 'COMPLETED_LATE':
      return { label: tr('Selesai Terlambat', 'Completed Late'), cls: 'bg-orange-50 text-[#EA580C] border-orange-200' };
    case 'COMPLETED_UNKNOWN_TIME':
      return { label: tr('Waktu Tidak Diketahui', 'Time Unknown'), cls: 'bg-slate-100 text-[#475569] border-slate-300' };
    case 'OVERDUE':
      return { label: tr('Terlambat', 'Overdue'), cls: 'bg-rose-50 text-[#DC2626] border-rose-200' };
    case 'DUE_TODAY':
      return { label: tr('Jatuh Tempo', 'Due Today'), cls: 'bg-amber-50 text-[#D97706] border-amber-200' };
    default:
      return { label: tr('Terjadwal', 'Scheduled'), cls: 'bg-[#E8F4FD] text-[#0284C7] border-[#BAE6FD]' };
  }
}

function buildCreateSpkUrl(item: {
  kode_equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  comment: string;
  nilai_aktual: number | null;
  satuan: string;
}): string {
  const params = new URLSearchParams();
  if (item.kode_equipment) params.set('eq', item.kode_equipment);
  const valNote = item.nilai_aktual !== null ? ` | Nilai: ${item.nilai_aktual} ${item.satuan}` : '';
  params.set(
    'prefill',
    `[TEMUAN NG PM ${item.kode_task}] ${item.maintenance_task}${valNote} | Catatan: ${item.comment}`
  );
  return `/spk?${params.toString()}`;
}

export default function AnalisisPmView({
  isAdmin,
  teknisiList,
  onOpenTrend,
}: {
  isAdmin: boolean;
  teknisiList: Array<{ nama_panggilan: string }>;
  onOpenTrend: (kodeTask: string) => void;
}) {
  const { lang, tr } = useAppPreferences();

  // Main & Advanced Filters
  const [preset, setPreset] = useState<PmPeriodPreset>('this_week');
  const [customFrom, setCustomFrom] = useState<string>(() => getTodayWibYmd());
  const [customTo, setCustomTo] = useState<string>(() => shiftYmdCalendar(getTodayWibYmd(), 6));
  const [equipment, setEquipment] = useState<string>('');
  const [frequency, setFrequency] = useState<string>('ALL');
  const [pic, setPic] = useState<string>('ALL');
  const [equipmentGroup, setEquipmentGroup] = useState<string>('');
  const [subEquipment, setSubEquipment] = useState<string>('');
  const [section, setSection] = useState<string>('ALL');
  const [pmStatus, setPmStatus] = useState<PmStatusFilter>('ALL');
  const [inspectionResult, setInspectionResult] = useState<PmResultFilter>('ALL');
  const [measurementType, setMeasurementType] = useState<PmMeasureTypeFilter>('ALL');
  const [pmCategory, setPmCategory] = useState<string>('ALL');

  // View & Chart Controls
  const [granularity, setGranularity] = useState<PmChartGranularity>('daily');
  const [chartMetric, setChartMetric] = useState<'TASKS' | 'HOURS'>('TASKS');
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [activeSubView, setActiveSubView] = useState<SecondaryTab>('SCHEDULE');
  const [groupMode, setGroupMode] = useState<PmGroupMode>('equipment');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<'date' | 'equipment' | 'kode_task' | 'frequency' | 'responsible_party' | 'status'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);

  // Compliance / Workload / Overdue / PdM sub-filters
  const [compSortMode, setCompSortMode] = useState<'LOWEST' | 'HIGHEST' | 'OVERDUE'>('LOWEST');
  const [workloadMode, setWorkloadMode] = useState<'TECHNICIAN' | 'SECTION'>('TECHNICIAN');
  const [overdueSectionFilter, setOverdueSectionFilter] = useState<string>('ALL');
  const [pdmParameter, setPdmParameter] = useState<string>('');
  const [pdmEquipment, setPdmEquipment] = useState<string>('');
  const [pdmPeriod, setPdmPeriod] = useState<'7d' | '30d' | '90d' | '6m' | '1y' | 'custom'>('30d');

  // Popovers, Drawers & Loading
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [selectedTask, setSelectedTask] = useState<PmTaskRow | null>(null);
  const [selectedEquipDrawer, setSelectedEquipDrawer] = useState<EquipComplianceRow | null>(null);

  // API state
  const [data, setData] = useState<PmAnalyticsPayload | null>(null);
  const [error, setError] = useState<string>('');
  const [loadedKey, setLoadedKey] = useState<string>('');

  const restoredRef = useRef(false);
  const periodPopoverRef = useRef<HTMLDivElement | null>(null);
  const subSectionRef = useRef<HTMLDivElement | null>(null);

  // Restore persisted filters asynchronously
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const t = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const s = JSON.parse(raw) as Partial<{
          preset: PmPeriodPreset;
          customFrom: string;
          customTo: string;
          equipment: string;
          frequency: string;
          pic: string;
          equipmentGroup: string;
          section: string;
          pmStatus: PmStatusFilter;
        }>;
        if (s.preset) setPreset(s.preset);
        if (s.customFrom) setCustomFrom(s.customFrom);
        if (s.customTo) setCustomTo(s.customTo);
        if (typeof s.equipment === 'string') setEquipment(s.equipment);
        if (typeof s.frequency === 'string') setFrequency(s.frequency);
        if (typeof s.pic === 'string') setPic(s.pic);
        if (typeof s.equipmentGroup === 'string') setEquipmentGroup(s.equipmentGroup);
        if (typeof s.section === 'string') setSection(s.section);
        if (s.pmStatus) setPmStatus(s.pmStatus);
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          preset,
          customFrom,
          customTo,
          equipment,
          frequency,
          pic,
          equipmentGroup,
          section,
          pmStatus,
        })
      );
    } catch {
      // ignore
    }
  }, [preset, customFrom, customTo, equipment, frequency, pic, equipmentGroup, section, pmStatus]);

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
      preset,
      frequency,
      pic: isAdmin ? pic : 'ALL',
      section,
      pmStatus,
      inspectionResult,
      measurementType,
      pmCategory,
      granularity,
      groupMode,
      sortKey,
      sortDir,
      page: String(page),
      pageSize: String(pageSize),
      pdmPeriod,
    });
    if (preset === 'custom') {
      p.set('from', customFrom);
      p.set('to', customTo);
    }
    if (equipment) p.set('equipment', equipment);
    if (equipmentGroup) p.set('equipmentGroup', equipmentGroup);
    if (subEquipment) p.set('subEquipment', subEquipment);
    if (search.trim()) p.set('search', search.trim());
    if (pdmParameter) p.set('pdmParameter', pdmParameter);
    if (pdmEquipment) p.set('pdmEquipment', pdmEquipment);
    return p.toString();
  }, [
    preset,
    customFrom,
    customTo,
    equipment,
    frequency,
    isAdmin,
    pic,
    equipmentGroup,
    subEquipment,
    section,
    pmStatus,
    inspectionResult,
    measurementType,
    pmCategory,
    granularity,
    groupMode,
    search,
    sortKey,
    sortDir,
    page,
    pageSize,
    pdmParameter,
    pdmEquipment,
    pdmPeriod,
  ]);

  const loading = loadedKey !== queryParams && !error;

  useEffect(() => {
    if (preset === 'custom' && (!customFrom || !customTo || customTo < customFrom)) {
      return;
    }
    const controller = new AbortController();
    fetch(`/api/analytics/pm?${queryParams}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(String(body?.error || 'Gagal memuat analitik PM.'));
        return body as PmAnalyticsPayload;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData(payload);
        setError('');
        setLoadedKey(queryParams);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data PM.');
        setLoadedKey(queryParams);
      });
    return () => controller.abort();
  }, [queryParams, preset, customFrom, customTo]);

  const resetFilters = useCallback(() => {
    setPreset('this_week');
    setCustomFrom(getTodayWibYmd());
    setCustomTo(shiftYmdCalendar(getTodayWibYmd(), 6));
    setEquipment('');
    setFrequency('ALL');
    setPic('ALL');
    setEquipmentGroup('');
    setSubEquipment('');
    setSection('ALL');
    setPmStatus('ALL');
    setInspectionResult('ALL');
    setMeasurementType('ALL');
    setPmCategory('ALL');
    setSearch('');
    setPage(1);
    setPeriodMenuOpen(false);
    setError('');
  }, []);

  const jumpToNearestPeriod = useCallback((nearestYmd: string) => {
    setPreset('custom');
    setCustomFrom(nearestYmd);
    setCustomTo(shiftYmdCalendar(nearestYmd, 6));
    setPage(1);
    setPeriodMenuOpen(false);
  }, []);

  const jumpToSubView = useCallback((view: SecondaryTab) => {
    setActiveSubView(view);
    window.setTimeout(() => {
      subSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, []);

  const periodOptions: Array<{ value: PmPeriodPreset; label: string }> = [
    { value: 'today', label: tr('Hari Ini', 'Today') },
    { value: 'this_week', label: tr('Minggu Ini', 'This Week') },
    { value: 'next_week', label: tr('Minggu Depan', 'Next Week') },
    { value: 'this_month', label: tr('Bulan Ini', 'This Month') },
    { value: 'next_month', label: tr('Bulan Depan', 'Next Month') },
    { value: '7d', label: tr('7 Hari Terakhir', 'Last 7 Days') },
    { value: '30d', label: tr('30 Hari Terakhir', 'Last 30 Days') },
    { value: 'custom', label: tr('Rentang Kustom', 'Custom Date Range') },
  ];

  const periodTriggerLabel = data?.period
    ? formatRangeDdMmmYyyy(data.period.from, data.period.to, lang)
    : tr('Minggu Ini', 'This Week');

  const advancedChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (equipmentGroup) chips.push({ key: 'grp', label: `Grup: ${equipmentGroup}`, clear: () => setEquipmentGroup('') });
    if (subEquipment) chips.push({ key: 'sub', label: `Sub: ${subEquipment}`, clear: () => setSubEquipment('') });
    if (section !== 'ALL') chips.push({ key: 'sec', label: `Seksi: ${section}`, clear: () => setSection('ALL') });
    if (pmStatus !== 'ALL') chips.push({ key: 'st', label: `Status: ${pmStatus}`, clear: () => setPmStatus('ALL') });
    if (inspectionResult !== 'ALL') chips.push({ key: 'res', label: `Hasil: ${inspectionResult}`, clear: () => setInspectionResult('ALL') });
    if (measurementType !== 'ALL') chips.push({ key: 'mt', label: measurementType === 'PREDICTIVE' ? 'Prediktif (PdM)' : 'Non-Prediktif', clear: () => setMeasurementType('ALL') });
    if (pmCategory !== 'ALL') chips.push({ key: 'cat', label: `Kategori: ${pmCategory}`, clear: () => setPmCategory('ALL') });
    return chips;
  }, [equipmentGroup, subEquipment, section, pmStatus, inspectionResult, measurementType, pmCategory]);

  const totalFilterBadge = useMemo(() => {
    let n = advancedChips.length;
    if (equipment) n += 1;
    if (frequency !== 'ALL') n += 1;
    if (pic !== 'ALL') n += 1;
    return n;
  }, [advancedChips.length, equipment, frequency, pic]);

  // Group current page detail rows by groupMode for clean accordion display matching screenshots
  const groupedPageRows = useMemo(() => {
    const rows = data?.details.rows || [];
    if (groupMode === 'tasks') return [];
    const map = new Map<string, { header: string; sub: string; rows: PmTaskRow[] }>();
    for (const r of rows) {
      const key =
        groupMode === 'technician'
          ? r.responsible_party || tr('Belum Ditugaskan', 'Unassigned')
          : groupMode === 'date'
            ? r.date
            : r.equipment;
      const existing = map.get(key);
      if (existing) {
        existing.rows.push(r);
      } else {
        const sub =
          groupMode === 'equipment'
            ? `PIC ${r.responsible_party || '—'}`
            : groupMode === 'technician'
              ? `${r.frequency}`
              : formatLocaleDate(`${r.date}T08:00:00+07:00`, lang);
        map.set(key, { header: key, sub, rows: [r] });
      }
    }
    return [...map.values()];
  }, [data?.details.rows, groupMode, lang, tr]);

  // Sorted equipment compliance list
  const sortedEquipCompliance = useMemo(() => {
    const list = [...(data?.equipmentCompliance || [])];
    if (compSortMode === 'OVERDUE') {
      return list.sort((a, b) => b.overdue - a.overdue || b.scheduled - a.scheduled);
    }
    if (compSortMode === 'HIGHEST') {
      return list.sort((a, b) => {
        if (a.compliancePct === null && b.compliancePct === null) return b.scheduled - a.scheduled;
        if (a.compliancePct === null) return 1;
        if (b.compliancePct === null) return -1;
        return b.compliancePct - a.compliancePct || b.due - a.due;
      });
    }
    return list.sort((a, b) => {
      if (a.compliancePct === null && b.compliancePct === null) return b.scheduled - a.scheduled;
      if (a.compliancePct === null) return 1;
      if (b.compliancePct === null) return -1;
      return a.compliancePct - b.compliancePct || b.overdue - a.overdue;
    });
  }, [data?.equipmentCompliance, compSortMode]);

  // Filtered overdue rows
  const filteredOverdueRows = useMemo(() => {
    const rows = data?.overdueAnalysis.rows || [];
    if (overdueSectionFilter === 'ALL') return rows;
    if (overdueSectionFilter === 'UNASSIGNED') {
      return rows.filter((r) => !r.responsible_party.trim());
    }
    const target = overdueSectionFilter.toLowerCase();
    return rows.filter((r) => r.section.toLowerCase().includes(target));
  }, [data?.overdueAnalysis.rows, overdueSectionFilter]);

  // Bar chart max value & peak index (real DB distribution, never simulated!)
  const seriesStats = useMemo(() => {
    const items = data?.series || [];
    if (items.length === 0) return { maxVal: 1, peakIdx: -1 };
    let maxVal = 0;
    let peakIdx = 0;
    items.forEach((it, idx) => {
      const v = chartMetric === 'HOURS' ? it.estimatedManHours : it.scheduled;
      if (v > maxVal) {
        maxVal = v;
        peakIdx = idx;
      }
    });
    return { maxVal: Math.max(1, maxVal), peakIdx };
  }, [data?.series, chartMetric]);

  async function handleExportExcel() {
    setExporting(true);
    try {
      const res = await fetch(`/api/analytics/pm/export?${queryParams}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal ekspor Excel PM.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SUQMA_PM_Analytics_${data?.period.from || 'export'}_${data?.period.to || ''}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(tr('Gagal mengunduh file Excel PM.', 'Failed to download PM Excel file.'));
    } finally {
      setExporting(false);
    }
  }

  function toggleSort(key: typeof sortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }

  const picChoices = useMemo(() => {
    const fromApi = data?.filterOptions.technicians || [];
    if (fromApi.length > 0) return fromApi;
    return teknisiList.map((t) => t.nama_panggilan);
  }, [data?.filterOptions.technicians, teknisiList]);

  const hoveredBar =
    hoveredBarIdx !== null && data?.series[hoveredBarIdx] ? data.series[hoveredBarIdx] : null;

  const renderAdvancedFields = () => (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">{tr('Grup Equipment', 'Equipment Group')}</span>
        <select
          value={equipmentGroup}
          onChange={(e) => { setEquipmentGroup(e.target.value); setEquipment(''); setSubEquipment(''); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="">{tr('Semua Grup', 'All Groups')}</option>
          {(data?.filterOptions.equipmentGroups || []).map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#475569]">{tr('Seksi Maintenance', 'Maintenance Section')}</span>
        <select
          value={section}
          onChange={(e) => { setSection(e.target.value); setPage(1); }}
          className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
        >
          <option value="ALL">{tr('Semua Seksi', 'All Sections')}</option>
          {(data?.filterOptions.sections || []).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('Status PM', 'PM Status')}</span>
          <select
            value={pmStatus}
            onChange={(e) => { setPmStatus(e.target.value as PmStatusFilter); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua Status', 'All')}</option>
            <option value="UPCOMING">{tr('Mendatang', 'Upcoming')}</option>
            <option value="DUE_TODAY">{tr('Jatuh Tempo Hari Ini', 'Due Today')}</option>
            <option value="COMPLETED_ON_TIME">{tr('Selesai Tepat Waktu', 'Completed On Time')}</option>
            <option value="COMPLETED_LATE">{tr('Selesai Terlambat', 'Completed Late')}</option>
            <option value="OVERDUE">{tr('Terlambat (Overdue)', 'Overdue')}</option>
            <option value="NG">{tr('Temuan NG', 'NG Finding')}</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('Hasil Inspeksi', 'Inspection Result')}</span>
          <select
            value={inspectionResult}
            onChange={(e) => { setInspectionResult(e.target.value as PmResultFilter); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua', 'All')}</option>
            <option value="OK">OK</option>
            <option value="NG">NG</option>
            <option value="PENDING">{tr('Belum Diperiksa', 'Pending')}</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('Tipe Pengukuran', 'Measurement Type')}</span>
          <select
            value={measurementType}
            onChange={(e) => { setMeasurementType(e.target.value as PmMeasureTypeFilter); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua Task', 'All Tasks')}</option>
            <option value="PREDICTIVE">{tr('Prediktif (PdM Numerik)', 'Predictive (Numeric)')}</option>
            <option value="NON_PREDICTIVE">{tr('Checklist Visual / Non-PdM', 'Visual / Non-PdM')}</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-[#475569]">{tr('Kondisi Pengerjaan', 'PM Category')}</span>
          <select
            value={pmCategory}
            onChange={(e) => { setPmCategory(e.target.value); setPage(1); }}
            className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ALL">{tr('Semua Kondisi', 'All Conditions')}</option>
            <option value="SHUTDOWN">Shutdown / LOTO</option>
            <option value="STANDBY">Standby / Praoperasi</option>
            <option value="RUNNING">Running</option>
          </select>
        </label>
      </div>
    </div>
  );

  return (
    <div className="space-y-3.5 overflow-x-clip">
      {/* ================================================================= */}
      {/* ROW 2 — COMPACT FILTER BAR (IDENTICAL HEIGHT & STYLE TO AVAIL/SPK) */}
      {/* ================================================================= */}
      <div className="space-y-2">
        {/* Desktop Horizontal Filter Bar */}
        <div className="hidden flex-wrap items-center gap-2.5 md:flex">
          {/* Date Range Popover */}
          <div ref={periodPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setPeriodMenuOpen((p) => !p)}
              className="inline-flex h-[40px] min-w-[200px] items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#94A3B8]"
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
                        setPreset(opt.value);
                        setPage(1);
                        if (opt.value !== 'custom') setPeriodMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-bold transition ${
                        preset === opt.value
                          ? 'bg-sky-50 text-[#0284C7]'
                          : 'text-[#334155] hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {preset === opt.value && <span>✓</span>}
                    </button>
                  ))}
                </div>
                {preset === 'custom' && (
                  <div className="mt-2 space-y-2 border-t border-[#E2E8F0] pt-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] font-bold text-[#475569]">
                        {tr('Dari', 'From')}
                        <input
                          type="date"
                          value={customFrom}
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

          {/* Equipment */}
          <div className="flex h-[40px] min-w-[165px] max-w-[220px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
            </svg>
            <select
              aria-label={tr('Pilih Mesin', 'Select Equipment')}
              value={equipment}
              onChange={(e) => { setEquipment(e.target.value); setSubEquipment(''); setPage(1); }}
              className="h-full w-full cursor-pointer truncate bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="">{tr('Semua Mesin', 'All Equipment')}</option>
              {(data?.filterOptions.equipments || []).map((eq) => (
                <option key={eq} value={eq}>{eq}</option>
              ))}
            </select>
          </div>

          {/* Frequency */}
          <div className="flex h-[40px] min-w-[160px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            <select
              aria-label={tr('Frekuensi PM', 'PM Frequency')}
              value={frequency}
              onChange={(e) => { setFrequency(e.target.value); setPage(1); }}
              className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
            >
              <option value="ALL">{tr('Semua Frekuensi', 'All Frequencies')}</option>
              <option value="NON_HARIAN">{tr('Non-Harian', 'Non-Daily')}</option>
              {(data?.filterOptions.frequencies || ['Harian', 'Mingguan', 'Bulanan', '3 Bulanan', 'Semester', 'Tahunan', '2 Tahunan']).map((fr) => (
                <option key={fr} value={fr}>{fr}</option>
              ))}
            </select>
          </div>

          {/* PIC Technician (Admin/Manager) */}
          {isAdmin && (
            <div className="flex h-[40px] min-w-[148px] items-center rounded-xl border border-[#CBD5E1] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="mr-2 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path strokeLinecap="round" d="M4 20a8 8 0 0 1 16 0" />
              </svg>
              <select
                aria-label="PIC Teknisi"
                value={pic}
                onChange={(e) => { setPic(e.target.value); setPage(1); }}
                className="h-full w-full cursor-pointer bg-transparent pr-1 text-[13px] font-semibold text-[#0F172A] focus:outline-none"
              >
                <option value="ALL">{tr('Semua PIC', 'All PIC')}</option>
                {picChoices.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          )}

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
            <span>{tr('Lanjutan', 'More')}</span>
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
            onClick={resetFilters}
            className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-[#38BDF8] bg-white px-4 text-[13px] font-bold text-[#0284C7] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:bg-sky-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5" />
            </svg>
            <span>Reset</span>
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

        {/* Active Advanced Filter Chips */}
        {advancedChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-0.5">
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
      ) : data && data.summary.scheduled === 0 ? (
        /* EMPTY PERIOD STATE WITH 1-CLICK JUMP TO NEAREST SCHEDULE */
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-base font-extrabold text-[#0F172A]">
            {tr(
              `Belum ada jadwal PM pada periode ${formatRangeDdMmmYyyy(data.period.from, data.period.to, lang)}`,
              `No PM schedules found for ${formatRangeDdMmmYyyy(data.period.from, data.period.to, lang)}`
            )}
          </p>
          <p className="mt-1 text-xs font-medium text-[#64748B]">
            {tr(
              'Gunakan tombol di bawah untuk langsung menuju periode jadwal PM terdekat yang tersedia di database.',
              'Use the button below to jump directly to the nearest available PM schedule period.'
            )}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {data.nearestDate && (
              <ActionButton onClick={() => jumpToNearestPeriod(data.nearestDate!)}>
                {tr(
                  `Menuju Periode Terdekat (${formatRangeDdMmmYyyy(data.nearestDate, shiftYmdCalendar(data.nearestDate, 6), lang)})`,
                  `Jump to Nearest (${formatRangeDdMmmYyyy(data.nearestDate, shiftYmdCalendar(data.nearestDate, 6), lang)})`
                )}
              </ActionButton>
            )}
            <ActionButton variant="secondary" onClick={resetFilters}>
              {tr('Reset Filter', 'Reset Filters')}
            </ActionButton>
          </div>
        </div>
      ) : data ? (
        <>
          {/* =============================================================== */}
          {/* ROW 3 — INFORMATION BANNER (FUTURE PERIOD)                      */}
          {/* =============================================================== */}
          {data.period.isFuturePeriod && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[#CFE4FA] bg-[#E8F3FE] px-3.5 py-2.5 text-[13px] text-[#0F172A]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-[#0284C7]" aria-hidden="true">
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
              </svg>
              <p className="leading-snug">
                <strong className="font-extrabold">
                  {tr('Periode mendatang', 'Upcoming period')}
                </strong>{' '}
                •{' '}
                <span className="font-medium text-[#334155]">
                  {tr(
                    'Kepatuhan dinilai saat tugas jatuh tempo.',
                    'PM compliance will be evaluated once tasks become due.'
                  )}
                </span>
              </p>
            </div>
          )}

          {/* =============================================================== */}
          {/* ROW 4 — FOUR PRIMARY KPI CARDS (IDENTICAL TO AVAIL & SPK)       */}
          {/* =============================================================== */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {/* CARD 1 — PM TERJADWAL */}
            <button
              type="button"
              onClick={() => { setPmStatus('ALL'); setPage(1); jumpToSubView('SCHEDULE'); }}
              title={tr('Total tugas PM terjadwal pada periode terpilih.', 'Total scheduled PM tasks in selected period.')}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-sky-300"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0284C7]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <rect x="4" y="5" width="16" height="15" rx="2" />
                  <path strokeLinecap="round" d="M8 3v4M16 3v4M4 10h16" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('PM Terjadwal', 'Scheduled PM')}
                </span>
                <p className="suqma-kpi-num mt-0.5 text-[26px] font-black leading-tight text-[#0F172A] sm:text-[30px]">
                  {formatLocaleNumber(data.summary.scheduled, lang)}
                </p>
                <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                  {tr('tugas', 'tasks')} · {data.summary.machinesCount} {tr('mesin', 'machines')}
                </p>
              </div>
            </button>

            {/* CARD 2 — SELESAI */}
            <button
              type="button"
              onClick={() => { setPmStatus('COMPLETED_ON_TIME'); setPage(1); jumpToSubView('SCHEDULE'); }}
              title={tr('Total tugas PM yang telah diselesaikan pada periode terpilih.', 'Total completed PM tasks in selected period.')}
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
                <p className="suqma-kpi-num mt-0.5 text-[26px] font-black leading-tight text-[#0F172A] sm:text-[30px]">
                  {formatLocaleNumber(data.summary.completed, lang)}
                </p>
                <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                  {tr('dari', 'of')} {formatLocaleNumber(data.summary.scheduled, lang)} {tr('tugas', 'tasks')}
                </p>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                  <div
                    style={{ width: `${Math.min(100, data.summary.completionRatePct ?? 0)}%` }}
                    className="h-full rounded-full bg-[#059669]"
                  />
                </div>
              </div>
            </button>

            {/* CARD 3 — TERLAMBAT */}
            <button
              type="button"
              onClick={() => jumpToSubView('NG_OVERDUE')}
              title={tr('Tugas PM yang telah melewati tanggal jadwal dan masih berstatus Open.', 'PM tasks past their scheduled date and still Open.')}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-amber-300"
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${data.summary.overdue > 0 ? 'bg-rose-50 text-[#DC2626]' : 'bg-amber-50 text-[#D97706]'}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 2" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('Terlambat', 'Overdue')}
                </span>
                <p className={`suqma-kpi-num mt-0.5 text-[26px] font-black leading-tight sm:text-[30px] ${data.summary.overdue > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>
                  {formatLocaleNumber(data.summary.overdue, lang)}
                </p>
                <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                  {data.summary.overdue > 0
                    ? `${data.summary.overdueMachines} ${tr('mesin', 'machines')}`
                    : tr('tugas', 'tasks')}
                </p>
              </div>
            </button>

            {/* CARD 4 — KEPATUHAN PM */}
            <button
              type="button"
              onClick={() => jumpToSubView('COMPLIANCE')}
              title={tr(
                'PM Compliance = Tugas selesai tepat waktu (dari kelompok jatuh tempo) ÷ Total tugas jatuh tempo × 100%.',
                'PM Compliance = Due tasks completed on time ÷ Total due tasks × 100%.'
              )}
              className="flex items-center gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-purple-300"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#7C3AED]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.5" />
                  <circle cx="12" cy="12" r="4.5" />
                  <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[#475569]">
                  {tr('Kepatuhan PM', 'PM Compliance')}
                </span>
                <p className="suqma-kpi-num mt-0.5 text-[26px] font-black leading-tight text-[#0F172A] sm:text-[30px]">
                  {data.summary.compliancePct !== null
                    ? formatPercent(data.summary.compliancePct, lang, 1)
                    : '—'}
                </p>
                <p className="truncate text-[11.5px] font-medium text-[#64748B]">
                  {data.summary.dueCount > 0
                    ? `${data.summary.completedOnTimeDue}/${data.summary.dueCount} ${tr('tepat waktu', 'on time')}`
                    : tr('Belum jatuh tempo', 'No due tasks yet')}
                </p>
              </div>
            </button>
          </div>

          {/* =============================================================== */}
          {/* DYNAMIC MAINTENANCE INSIGHTS (COLLAPSIBLE, MAX 5)               */}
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
                  <span>Maintenance Insights ({data.insights.length})</span>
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
                          if (ins.action === 'OVERDUE' || ins.action === 'NG') jumpToSubView('NG_OVERDUE');
                          else if (ins.action === 'PDM') jumpToSubView('PREDICTIVE');
                          else if (ins.action === 'WORKLOAD') jumpToSubView('WORKLOAD');
                          else jumpToSubView('SCHEDULE');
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
          {/* ROW 5 — RENCANA BEBAN KERJA / JADWAL VS REALISASI (60%)         */}
          {/*         & HASIL INSPEKSI (40%)                                  */}
          {/* =============================================================== */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* LEFT 60% (7/12): WORKLOAD / SCHEDULE VS ACTUAL */}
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
                      {data.period.isFuturePeriod
                        ? tr('Rencana Beban Kerja', 'Workload Planning')
                        : tr('Jadwal vs Realisasi PM', 'PM Schedule vs Actual')}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Metric Toggle: [ Tugas | Jam kerja ] */}
                    <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11.5px] font-bold">
                      <button
                        type="button"
                        onClick={() => setChartMetric('TASKS')}
                        className={`rounded-full px-3 py-1 transition ${
                          chartMetric === 'TASKS'
                            ? 'bg-[#0284C7] text-white shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {tr('Tugas', 'Tasks')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMetric('HOURS')}
                        className={`rounded-full px-3 py-1 transition ${
                          chartMetric === 'HOURS'
                            ? 'bg-[#0284C7] text-white shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {tr('Jam kerja', 'Man-hours')}
                      </button>
                    </div>

                    {/* Granularity: [ Harian | Mingguan | Bulanan ] */}
                    <div className="hidden rounded-full border border-[#E2E8F0] bg-slate-50 p-0.5 text-[10.5px] font-bold sm:inline-flex">
                      {(
                        [
                          ['daily', tr('Hr', 'D')],
                          ['weekly', tr('Mg', 'W')],
                          ['monthly', tr('Bl', 'M')],
                        ] as const
                      ).map(([g, lbl]) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGranularity(g)}
                          className={`rounded-full px-2 py-0.5 transition ${
                            granularity === g ? 'bg-white text-[#0284C7] shadow-xs' : 'text-[#64748B]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Actual Bar Distribution Chart */}
                {data.series.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#64748B]">
                    {tr('Tidak ada data distribusi jadwal pada periode ini.', 'No schedule distribution data.')}
                  </p>
                ) : (
                  <div className="mt-4">
                    <div
                      className="flex h-[175px] items-end gap-1.5 border-b border-[#E2E8F0] px-1 pt-4 sm:gap-2.5"
                      onMouseLeave={() => setHoveredBarIdx(null)}
                    >
                      {data.series.map((bar, idx) => {
                        const val = chartMetric === 'HOURS' ? bar.estimatedManHours : bar.scheduled;
                        const pctH = Math.max(8, Math.round((val / seriesStats.maxVal) * 100));
                        const isPeak = idx === seriesStats.peakIdx;
                        const isHov = hoveredBarIdx === idx;
                        const compPct =
                          bar.scheduled > 0
                            ? Math.round(((bar.completedOnTime + bar.completedLate) / bar.scheduled) * 100)
                            : 0;
                        return (
                          <button
                            key={bar.bucket}
                            type="button"
                            onMouseEnter={() => setHoveredBarIdx(idx)}
                            onClick={() => {
                              setHoveredBarIdx(idx);
                              if (/^\d{4}-\d{2}-\d{2}$/.test(bar.bucket)) {
                                setPreset('custom');
                                setCustomFrom(bar.bucket);
                                setCustomTo(bar.bucket);
                                setPage(1);
                              }
                            }}
                            title={`${formatShortDayMonth(bar.bucket, lang)}: ${bar.scheduled} tugas (${bar.estimatedManHours} jam)`}
                            className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                          >
                            <span className="mb-1 text-[10px] font-bold tabular-nums text-[#64748B] opacity-90 group-hover:text-[#0284C7]">
                              {chartMetric === 'HOURS'
                                ? `${formatNumberIdEn(bar.estimatedManHours, lang, 0)}j`
                                : formatLocaleNumber(bar.scheduled, lang)}
                            </span>
                            <div
                              style={{ height: `${pctH}%` }}
                              className={`relative w-full max-w-[54px] overflow-hidden rounded-t-lg transition-all ${
                                isPeak || isHov
                                  ? 'bg-[#0284C7]'
                                  : 'bg-[#56ADF7] hover:bg-[#0284C7]'
                              }`}
                            >
                              {!data.period.isFuturePeriod && compPct > 0 && (
                                <div
                                  style={{ height: `${compPct}%` }}
                                  className="absolute inset-x-0 bottom-0 bg-[#059669]"
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* X-Axis Dates */}
                    <div className="mt-1.5 flex items-center gap-1.5 px-1 sm:gap-2.5">
                      {data.series.map((bar, idx) => {
                        const showLbl =
                          data.series.length <= 8 ||
                          idx === 0 ||
                          idx === data.series.length - 1 ||
                          idx % Math.ceil(data.series.length / 7) === 0;
                        return (
                          <span
                            key={`lbl-${bar.bucket}`}
                            className="min-w-0 flex-1 truncate text-center text-[11px] font-semibold text-[#475569]"
                          >
                            {showLbl ? formatShortDayMonth(bar.bucket, lang) : ''}
                          </span>
                        );
                      })}
                    </div>

                    {/* Interactive Tooltip Strip */}
                    {hoveredBar && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-[#EDF5FD] px-3 py-1.5 text-[11.5px] font-bold text-[#0F172A]">
                        <span>{formatShortDayMonth(hoveredBar.bucket, lang)}</span>
                        <span className="text-[#0284C7]">
                          {tr('Terjadwal', 'Scheduled')}: {formatLocaleNumber(hoveredBar.scheduled, lang)}
                        </span>
                        <span className="text-[#059669]">
                          {tr('Selesai', 'Done')}: {hoveredBar.completedOnTime + hoveredBar.completedLate}
                        </span>
                        <span className="text-[#DC2626]">
                          Overdue: {hoveredBar.overdue}
                        </span>
                        <span className="text-[#475569]">
                          Est: {formatNumberIdEn(hoveredBar.estimatedManHours, lang)} man-hr
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 text-[11px] font-medium text-[#64748B]">
                {tr(
                  `Total estimasi beban periode ini: ${formatNumberIdEn(data.summary.estimatedManHours, lang)} man-hours · Klik batang untuk melihat daftar tanggal tersebut.`,
                  `Total estimated workload: ${formatNumberIdEn(data.summary.estimatedManHours, lang)} man-hours · Click a bar to filter that date.`
                )}
              </p>
            </div>

            {/* RIGHT 40% (5/12): HASIL INSPEKSI */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-4 w-4 text-[#0F172A]" aria-hidden="true">
                      <rect x="5" y="4" width="14" height="17" rx="2" />
                      <path strokeLinecap="round" d="M9 4V3h6v1M9 10h6M9 14h4" />
                    </svg>
                    <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                      {tr('Hasil Inspeksi', 'Inspection Results')}
                    </h2>
                  </div>
                  <span className="text-[11px] font-semibold text-[#64748B]">
                    {formatLocaleNumber(data.inspection.totalInspected, lang)} {tr('diperiksa', 'inspected')}
                  </span>
                </div>

                {/* Two Compact Metric Boxes Matching Reference Screenshot */}
                <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => jumpToSubView('NG_OVERDUE')}
                    className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 text-left transition hover:border-amber-300"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706]">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#475569]">
                        {tr('Temuan NG', 'NG Findings')}
                      </p>
                      <p className="suqma-kpi-num text-[22px] font-black leading-tight text-[#0F172A]">
                        {formatLocaleNumber(data.inspection.ngCount, lang)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => jumpToSubView('PREDICTIVE')}
                    className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 text-left transition hover:border-cyan-300"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-[#0891B2]">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5-6 4 12 2.5-6H21" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#475569]">
                        {tr('Pengukuran PdM', 'PdM Readings')}
                      </p>
                      <p className="suqma-kpi-num text-[22px] font-black leading-tight text-[#0F172A]">
                        {formatLocaleNumber(data.inspection.predictiveFilled, lang)}
                      </p>
                    </div>
                  </button>
                </div>

                {/* Empty State vs Actual Stacked Breakdown */}
                {data.inspection.totalInspected === 0 ? (
                  <div className="mt-5 flex flex-col items-center justify-center py-4 text-center">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-9 w-9 text-[#CBD5E1]" aria-hidden="true">
                      <rect x="5" y="4" width="14" height="17" rx="2" />
                      <path strokeLinecap="round" d="M9 4V3h6v1M9 10h6M9 14h4" />
                    </svg>
                    <p className="mt-2 text-xs font-semibold text-[#64748B]">
                      {tr('Belum ada hasil inspeksi pada periode ini.', 'No inspection results in this period.')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                      {formatLocaleNumber(data.inspection.pendingInspection, lang)}{' '}
                      {tr('tugas menunggu inspeksi', 'tasks pending inspection')} ·{' '}
                      {formatLocaleNumber(data.inspection.predictiveScheduled, lang)} PdM
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    <div className="flex h-6 w-full overflow-hidden rounded-lg bg-slate-100 text-[11px] font-extrabold text-white">
                      {data.inspection.okCount > 0 && (
                        <div
                          style={{ width: `${(data.inspection.okCount / data.summary.scheduled) * 100}%` }}
                          className="flex items-center justify-center bg-[#059669]"
                        >
                          OK
                        </div>
                      )}
                      {data.inspection.ngCount > 0 && (
                        <div
                          style={{ width: `${(data.inspection.ngCount / data.summary.scheduled) * 100}%` }}
                          className="flex items-center justify-center bg-[#DC2626]"
                        >
                          NG
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-xs font-semibold text-[#475569]">
                      <span className="text-[#059669]">OK: {data.inspection.okCount}</span>
                      <span className="text-[#DC2626]">NG: {data.inspection.ngCount}</span>
                      <span>Pending: {data.inspection.pendingInspection}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => jumpToSubView('NG_OVERDUE')}
                  className="rounded-xl border border-[#E2E8F0] bg-white py-2 text-xs font-bold text-[#334155] transition hover:border-[#0284C7] hover:text-[#0284C7]"
                >
                  {tr('Lihat Temuan NG', 'View NG Findings')}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSubView('PREDICTIVE')}
                  className="rounded-xl border border-[#E2E8F0] bg-white py-2 text-xs font-bold text-[#334155] transition hover:border-[#0891B2] hover:text-[#0891B2]"
                >
                  {tr('Lihat Pengukuran', 'View Measurements')}
                </button>
              </div>
            </div>
          </div>

          {/* =============================================================== */}
          {/* SECONDARY ANALYTICS MODULE NAVIGATION (CLEAN PROGRESSIVE UI)    */}
          {/* =============================================================== */}
          <div ref={subSectionRef} className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xs">
              {(
                [
                  ['SCHEDULE', tr('Jadwal & Realisasi', 'Schedule & Actual'), data.summary.scheduled],
                  ['COMPLIANCE', tr('Kepatuhan Mesin & Frek.', 'Compliance'), data.equipmentCompliance.length],
                  ['WORKLOAD', tr('Beban Teknisi', 'Tech Workload'), data.technicianWorkload.length],
                  ['PREDICTIVE', tr('Prediktif (PdM)', 'Predictive (PdM)'), data.predictive.parameters.length],
                  ['NG_OVERDUE', tr('NG & Overdue', 'NG & Overdue'), data.ngMonitoring.totalNg + data.overdueAnalysis.total],
                ] as const
              ).map(([tabKey, lbl, cnt]) => {
                const active = activeSubView === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveSubView(tabKey)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition ${
                      active
                        ? 'bg-[#0284C7] text-white shadow-xs'
                        : 'text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]'
                    }`}
                  >
                    <span>{lbl}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      {formatLocaleNumber(cnt, lang)}
                    </span>
                  </button>
                );
              })}
            </div>

            <ActionButton
              variant="secondary"
              size="sm"
              loading={exporting}
              onClick={() => void handleExportExcel()}
            >
              {tr('Export Excel (8 Sheet)', 'Export Excel (8 Sheets)')}
            </ActionButton>
          </div>

          {/* =============================================================== */}
          {/* VIEW A — JADWAL & REALISASI PM (DEFAULT, MATCHES SCREENSHOTS)   */}
          {/* =============================================================== */}
          {activeSubView === 'SCHEDULE' && (
            <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5 text-[#0F172A]" aria-hidden="true">
                    <rect x="5" y="4" width="14" height="17" rx="2" />
                    <path strokeLinecap="round" d="M9 4V3h6v1M9 10h6M9 14h4" />
                  </svg>
                  <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A] sm:text-[19px]">
                    {tr('Jadwal & Realisasi', 'PM Schedule & Actual')}
                  </h2>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-[#334155]">
                    {formatLocaleNumber(data.details.pagination.totalRows, lang)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['equipment', tr('Per Mesin', 'By Equipment')],
                      ['technician', tr('Per PIC', 'By Tech')],
                      ['date', tr('Per Tanggal', 'By Date')],
                      ['tasks', tr('Semua Tugas', 'All Tasks')],
                    ] as const
                  ).map(([gm, lbl]) => (
                    <button
                      key={gm}
                      type="button"
                      onClick={() => { setGroupMode(gm); setPage(1); }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        groupMode === gm
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-slate-100 text-[#475569] hover:bg-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search & Page Size Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder={tr('Cari kode PM, mesin, pekerjaan, atau PIC...', 'Search PM code, equipment, task, PIC...')}
                  className="min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A] sm:w-72 sm:text-xs"
                />
                <div className="flex items-center gap-2">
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

              {/* Quick Group Filter Pills (when grouped mode active) */}
              {groupMode !== 'tasks' && data.details.groups.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#E2E8F0] px-4 py-2 text-xs">
                  <span className="shrink-0 font-bold text-[#64748B]">{tr('Grup cepat:', 'Quick group:')}</span>
                  {data.details.groups.slice(0, 15).map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => {
                        if (groupMode === 'equipment') setEquipment(g.key);
                        else if (groupMode === 'technician' && isAdmin) setPic(g.key);
                        else if (groupMode === 'date') {
                          setPreset('custom');
                          setCustomFrom(g.key);
                          setCustomTo(g.key);
                        }
                        setPage(1);
                      }}
                      className="shrink-0 rounded-full border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#334155] hover:border-[#0284C7] hover:text-[#0284C7]"
                    >
                      {g.key} ({g.total})
                    </button>
                  ))}
                </div>
              )}

              {/* Grouped Desktop & Mobile Views Matching Reference Screenshots */}
              {groupMode !== 'tasks' ? (
                <div className="divide-y divide-[#E2E8F0]">
                  {groupedPageRows.map((grp) => (
                    <div key={grp.header}>
                      {/* Group Banner e.g. ANNEALING | PIC Restu */}
                      <div className="flex items-center justify-between gap-2 bg-[#F1F5F9] px-4 py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-black tracking-tight text-[#0F172A]">{grp.header}</span>
                          <span className="text-slate-300">|</span>
                          <span className="font-semibold text-[#475569]">{grp.sub}</span>
                        </div>
                        <span className="font-bold text-[#64748B]">{grp.rows.length} {tr('item hal. ini', 'items on page')}</span>
                      </div>

                      {/* Desktop Rows */}
                      <div className="hidden overflow-x-auto md:block">
                        <table className="min-w-full border-collapse text-left text-[13px]">
                          <thead className="border-b border-[#E2E8F0] bg-white">
                            <tr>
                              <th className="w-12 px-4 py-2 font-extrabold text-[#475569]">No.</th>
                              <th className="px-3 py-2 font-extrabold text-[#475569]">{tr('Pekerjaan', 'Inspection Task')}</th>
                              <th className="whitespace-nowrap px-3 py-2 font-extrabold text-[#475569]">{tr('Kode', 'Code')}</th>
                              <th className="whitespace-nowrap px-3 py-2 font-extrabold text-[#475569]">{tr('Tanggal', 'Date')}</th>
                              <th className="whitespace-nowrap px-3 py-2 font-extrabold text-[#475569]">{tr('Frekuensi', 'Freq')}</th>
                              <th className="whitespace-nowrap px-3 py-2 font-extrabold text-[#475569]">Status</th>
                              <th className="px-4 py-2 text-right font-extrabold text-[#475569]">{tr('Aksi', 'Action')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] bg-white">
                            {grp.rows.map((r, i) => {
                              const badge = pmComputedStatusBadge(r, tr);
                              return (
                                <tr key={r.id_jadwal} className="hover:bg-slate-50/90">
                                  <td className="px-4 py-2.5 font-semibold text-[#64748B]">{i + 1}</td>
                                  <td className="max-w-[340px] px-3 py-2.5">
                                    <p className="line-clamp-1 font-extrabold text-[#0F172A]">{r.maintenance_task}</p>
                                    <p className="text-[11px] font-medium text-[#64748B]">{r.sub_equipment}</p>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-semibold text-[#334155]">
                                    {r.kode_task}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-[#475569]">
                                    {formatShortDayMonth(r.date, lang)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-[#334155]">
                                    {r.frequency}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5">
                                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badge.cls}`}>
                                      {badge.label}
                                    </span>
                                  </td>
                                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedTask(r)}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] hover:bg-sky-50 hover:text-[#0284C7]"
                                    >
                                      ›
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Cards Matching Reference Screenshot */}
                      <div className="divide-y divide-[#E2E8F0] md:hidden">
                        {grp.rows.map((r) => {
                          const badge = pmComputedStatusBadge(r, tr);
                          return (
                            <button
                              key={`m-${r.id_jadwal}`}
                              type="button"
                              onClick={() => setSelectedTask(r)}
                              className="flex min-h-[68px] w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-slate-50"
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[#0284C7]">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                                    <rect x="5" y="4" width="14" height="17" rx="2" />
                                    <path strokeLinecap="round" d="M9 10h6M9 14h4" />
                                  </svg>
                                </span>
                                <div className="min-w-0">
                                  <p className="line-clamp-1 text-[13.5px] font-extrabold text-[#0F172A]">
                                    {r.maintenance_task}
                                  </p>
                                  <p className="mt-0.5 text-[11.5px] font-medium text-[#64748B]">
                                    {r.kode_task} | {r.frequency} | {formatShortDayMonth(r.date, lang)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                                <span className="text-slate-400">›</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* Flat All Tasks Table */
                <div className="max-h-[520px] overflow-auto">
                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#EEF2F6]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('kode_task')}>Kode PM</button>
                        </th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('equipment')}>{tr('Mesin & Task', 'Equipment & Task')}</button>
                        </th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('frequency')}>{tr('Frekuensi', 'Freq')}</button>
                        </th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('date')}>{tr('Jadwal', 'Schedule')}</button>
                        </th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">
                          <button type="button" onClick={() => toggleSort('responsible_party')}>PIC</button>
                        </th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">Status</th>
                        <th className="px-3.5 py-2.5 text-right font-extrabold text-[#0F172A]">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] bg-white">
                      {data.details.rows.map((r) => {
                        const badge = pmComputedStatusBadge(r, tr);
                        return (
                          <tr key={r.id_jadwal} className="hover:bg-slate-50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono font-bold text-[#0284C7]">{r.kode_task}</td>
                            <td className="max-w-[300px] px-3 py-2.5">
                              <p className="font-extrabold text-[#0F172A]">{r.equipment} · <span className="font-semibold text-[#64748B]">{r.sub_equipment}</span></p>
                              <p className="line-clamp-1 text-[#475569]">{r.maintenance_task}</p>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{r.frequency}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{r.date}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{r.responsible_party || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${badge.cls}`}>{badge.label}</span>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                              <button type="button" onClick={() => setSelectedTask(r)} className="font-extrabold text-[#0284C7] hover:underline">
                                Detail
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Server-Side Pagination Footer */}
              <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
                <span>
                  {tr('Halaman', 'Page')} <strong>{data.details.pagination.page}</strong> /{' '}
                  {data.details.pagination.totalPages} ({formatLocaleNumber(data.details.pagination.totalRows, lang)}{' '}
                  {tr('tugas', 'tasks')})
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
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW B — COMPLIANCE BY MACHINE & BY FREQUENCY (ROW 6)           */}
          {/* =============================================================== */}
          {activeSubView === 'COMPLIANCE' && (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Kepatuhan PM per Mesin', 'PM Compliance by Machine')}
                  </h2>
                  <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11px] font-bold">
                    {(
                      [
                        ['LOWEST', tr('Terendah', 'Lowest')],
                        ['HIGHEST', tr('Tertinggi', 'Highest')],
                        ['OVERDUE', tr('Overdue', 'Most Overdue')],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setCompSortMode(k)}
                        className={`rounded-full px-2.5 py-1 transition ${
                          compSortMode === k ? 'bg-[#0284C7] text-white' : 'text-[#475569]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                  {sortedEquipCompliance.map((eq) => (
                    <button
                      key={eq.equipment}
                      type="button"
                      onClick={() => setSelectedEquipDrawer(eq)}
                      className="group block w-full rounded-xl border border-[#E2E8F0] p-2.5 text-left transition hover:border-[#0284C7]"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-extrabold text-[#0F172A] group-hover:text-[#0284C7]">
                          {eq.equipment}
                        </span>
                        <span className="shrink-0 font-extrabold tabular-nums text-[#0F172A]">
                          {eq.compliancePct !== null ? formatPercent(eq.compliancePct, lang, 1) : 'N/A'}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          style={{ width: `${eq.compliancePct ?? 0}%` }}
                          className="h-full rounded-full bg-[#0284C7]"
                        />
                      </div>
                      <p className="mt-1 text-[11px] font-medium text-[#64748B]">
                        {tr('Terjadwal', 'Sched')}: {eq.scheduled} · {tr('Jatuh Tempo', 'Due')}: {eq.due} ·{' '}
                        {tr('Tepat Waktu', 'On Time')}: {eq.completedOnTime} · Overdue:{' '}
                        <strong className={eq.overdue > 0 ? 'text-[#DC2626]' : 'text-[#475569]'}>{eq.overdue}</strong>
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
                <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                  {tr('Kepatuhan per Frekuensi', 'Compliance by Frequency')}
                </h2>
                <div className="mt-3 space-y-3">
                  {data.frequencyCompliance.map((fr) => (
                    <div key={fr.frequency} className="rounded-xl border border-[#E2E8F0] p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-[#0F172A]">{fr.frequency}</span>
                        <span className="font-extrabold tabular-nums text-[#0284C7]">
                          {fr.compliancePct !== null ? formatPercent(fr.compliancePct, lang, 1) : 'N/A'}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div style={{ width: `${fr.compliancePct ?? 0}%` }} className="h-full rounded-full bg-[#0284C7]" />
                      </div>
                      <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-[11px] font-medium text-[#64748B]">
                        <span>{tr('Jadwal', 'Sched')}: {formatLocaleNumber(fr.scheduled, lang)}</span>
                        <span>{tr('Jatuh Tempo', 'Due')}: {fr.due}</span>
                        <span>{tr('Selesai', 'Done')}: {fr.completed}</span>
                        <span>Overdue: {fr.overdue}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW C — TECHNICIAN WORKLOAD & CAPACITY PLANNING (ROW 7)        */}
          {/* =============================================================== */}
          {activeSubView === 'WORKLOAD' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Beban Kerja Teknisi', 'Technician Workload & Capacity')}
                  </h2>
                  <p className="text-xs font-medium text-[#64748B]">
                    {tr(
                      'Estimated Man-hours = durasi estimasi task × jumlah personel. Available PM Hours ditampilkan N/A sampai data alokasi jam efektif non-corrective tersedia.',
                      'Estimated Man-hours = task duration × required personnel. Available PM Hours is N/A until net non-corrective capacity allocation is configured.'
                    )}
                  </p>
                </div>
                <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setWorkloadMode('TECHNICIAN')}
                    className={`rounded-full px-3 py-1 ${workloadMode === 'TECHNICIAN' ? 'bg-[#0284C7] text-white' : 'text-[#475569]'}`}
                  >
                    {tr('Per Teknisi', 'By Technician')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkloadMode('SECTION')}
                    className={`rounded-full px-3 py-1 ${workloadMode === 'SECTION' ? 'bg-[#0284C7] text-white' : 'text-[#475569]'}`}
                  >
                    {tr('Per Seksi', 'By Section')}
                  </button>
                </div>
              </div>

              {workloadMode === 'TECHNICIAN' ? (
                <div className="mt-3 overflow-x-auto rounded-xl border border-[#E2E8F0]">
                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[#E2E8F0] bg-[#EEF2F6]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">{tr('Teknisi', 'Technician')}</th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">{tr('Seksi', 'Section')}</th>
                        <th className="px-3 py-2.5 font-extrabold text-[#0F172A]">Shift</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-[#0F172A]">Assigned</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-[#0F172A]">{tr('Selesai', 'Done')}</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-[#0F172A]">Overdue</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-[#0F172A]">Est. Man-Hours</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-[#0F172A]">Avail. Hours</th>
                        <th className="px-3.5 py-2.5 text-right font-extrabold text-[#0F172A]">Workload</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] bg-white">
                      {data.technicianWorkload.map((t) => (
                        <tr key={t.technician} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2.5 font-extrabold text-[#0F172A]">
                            {t.technician}
                            <span className="block text-[10.5px] font-medium text-[#64748B]">{t.machinesCount} {tr('mesin', 'machines')}</span>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-[#475569]">{t.section}</td>
                          <td className="px-3 py-2.5 font-semibold text-[#475569]">{t.shiftLabel}</td>
                          <td className="px-3 py-2.5 text-right font-extrabold tabular-nums">{formatLocaleNumber(t.assignedPm, lang)}</td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#059669]">{t.completedPm}</td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#DC2626]">{t.overduePm}</td>
                          <td className="px-3 py-2.5 text-right font-extrabold tabular-nums text-[#0284C7]">
                            {formatNumberIdEn(t.estimatedManHours, lang)} jam
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-[#94A3B8]">N/A</td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-[#94A3B8]">N/A</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {data.sectionWorkload.map((s) => (
                    <div key={s.section} className="rounded-xl border border-[#E2E8F0] p-3.5">
                      <p className="text-sm font-black text-[#0F172A]">{s.section}</p>
                      <p className="text-xs font-medium text-[#64748B]">{s.technicians} {tr('teknisi', 'technicians')}</p>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                        <div><span className="text-[#64748B]">Tugas</span><p className="font-extrabold">{formatLocaleNumber(s.assignedPm, lang)}</p></div>
                        <div><span className="text-[#64748B]">Overdue</span><p className="font-extrabold text-[#DC2626]">{s.overduePm}</p></div>
                        <div><span className="text-[#64748B]">Man-Hrs</span><p className="font-extrabold text-[#0284C7]">{formatNumberIdEn(s.estimatedManHours, lang)}j</p></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW D — PREDICTIVE MAINTENANCE ANALYTICS (ROWS 8, 15, 16, 17)  */}
          {/* =============================================================== */}
          {activeSubView === 'PREDICTIVE' && (
            <div className="space-y-3.5">
              {/* Predictive Controls & Parameter Catalog */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                      Predictive Maintenance Analytics
                    </h2>
                    <p className="text-xs font-medium text-[#64748B]">
                      {data.predictive.parameters.length}{' '}
                      {tr('parameter ukur resmi terdeteksi di master_task_list.', 'official numeric parameters found in master_task_list.')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={pdmParameter}
                      onChange={(e) => setPdmParameter(e.target.value)}
                      className="min-h-[36px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold text-[#0F172A]"
                    >
                      <option value="">{tr('Semua Parameter PdM', 'All PdM Parameters')}</option>
                      {data.predictive.parameters.map((p) => (
                        <option key={`${p.parameter}-${p.unit}`} value={p.parameter}>
                          {p.parameter} ({p.unit || '-'}) · {p.taskCount} task
                        </option>
                      ))}
                    </select>

                    <select
                      value={pdmEquipment}
                      onChange={(e) => setPdmEquipment(e.target.value)}
                      className="min-h-[36px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold text-[#0F172A]"
                    >
                      <option value="">{tr('Semua Mesin', 'All Equipment')}</option>
                      {data.filterOptions.equipments.map((eq) => (
                        <option key={eq} value={eq}>{eq}</option>
                      ))}
                    </select>

                    <div className="inline-flex rounded-full border border-[#CBD5E1] bg-white p-0.5 text-[11px] font-bold">
                      {(['7d', '30d', '90d', '6m', '1y'] as const).map((pp) => (
                        <button
                          key={pp}
                          type="button"
                          onClick={() => setPdmPeriod(pp)}
                          className={`rounded-full px-2.5 py-1 uppercase ${
                            pdmPeriod === pp ? 'bg-[#0891B2] text-white' : 'text-[#475569]'
                          }`}
                        >
                          {pp}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 7 PdM Summary KPIs */}
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {[
                    [tr('Terakhir', 'Latest'), data.predictive.summary.latestValue !== null ? `${data.predictive.summary.latestValue} ${data.predictive.summary.unit}` : '—'],
                    [tr('Sebelumnya', 'Previous'), data.predictive.summary.previousValue !== null ? `${data.predictive.summary.previousValue} ${data.predictive.summary.unit}` : '—'],
                    ['Delta', data.predictive.summary.delta !== null ? `${data.predictive.summary.delta >= 0 ? '+' : ''}${data.predictive.summary.delta}` : '—'],
                    [tr('Rata-rata', 'Average'), data.predictive.summary.avgValue !== null ? `${data.predictive.summary.avgValue}` : '—'],
                    ['Min', data.predictive.summary.minValue !== null ? `${data.predictive.summary.minValue}` : '—'],
                    ['Max', data.predictive.summary.maxValue !== null ? `${data.predictive.summary.maxValue}` : '—'],
                    [tr('Inspeksi Terakhir', 'Last Date'), data.predictive.summary.lastDate || '—'],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      <p className="text-[10.5px] font-semibold text-[#64748B]">{lbl}</p>
                      <p className="mt-0.5 truncate text-sm font-black tabular-nums text-[#0F172A]">{val}</p>
                    </div>
                  ))}
                </div>

                {/* Predictive Readings or Official Parameter Directory */}
                {data.predictive.readings.length === 0 ? (
                  <div className="mt-4 space-y-3">
                    <EmptyState
                      title={tr('Belum ada angka pengukuran prediktif yang tercatat pada rentang ini', 'No numeric predictive readings logged in this range')}
                      description={tr(
                        'Grafik tren dan tabel pengukuran akan otomatis terisi begitu teknisi menginput nilai aktual pada checklist PM prediktif.',
                        'Trend chart and measurement table will populate automatically once technicians record actual readings on predictive PM checklists.'
                      )}
                    />
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <p className="text-xs font-extrabold text-[#0F172A]">
                        {tr('Daftar 13 Parameter Pengukuran Resmi (master_task_list):', 'Official Predictive Parameters in Master Data:')}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {data.predictive.parameters.map((p) => (
                          <button
                            key={`${p.parameter}-${p.unit}`}
                            type="button"
                            onClick={() => setPdmParameter(p.parameter)}
                            className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F172A] hover:border-[#0891B2] hover:text-[#0891B2]"
                          >
                            {p.parameter} ({p.unit || '-'}) · {p.taskCount} task
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-[#E2E8F0]">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead className="border-b border-[#E2E8F0] bg-[#EEF2F6]">
                        <tr>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">{tr('Tanggal', 'Date')}</th>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">{tr('Mesin & Sub', 'Equipment & Sub')}</th>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">Parameter</th>
                          <th className="px-3 py-2 text-right font-extrabold text-[#0F172A]">{tr('Nilai', 'Actual')}</th>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">{tr('Batas Standar', 'Standard')}</th>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">Status</th>
                          <th className="px-3 py-2 font-extrabold text-[#0F172A]">PIC</th>
                          <th className="px-3 py-2 text-right font-extrabold text-[#0F172A]">Tren</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] bg-white">
                        {data.predictive.readings.map((r) => (
                          <tr key={r.id_jadwal} className="hover:bg-slate-50">
                            <td className="whitespace-nowrap px-3 py-2 font-semibold">{r.date}</td>
                            <td className="px-3 py-2">
                              <p className="font-extrabold text-[#0F172A]">{r.equipment}</p>
                              <p className="text-[11px] text-[#64748B]">{r.sub_equipment}</p>
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#334155]">{r.parameter}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-black tabular-nums text-[#0F172A]">
                              {r.value} {r.unit}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-[11px] text-[#64748B]">
                              {[
                                r.batas_min !== null ? `Min ${r.batas_min}` : '',
                                r.batas_warning !== null ? `Warn ${r.batas_warning}` : '',
                                r.batas_max !== null ? `Max ${r.batas_max}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || tr('Belum ditentukan', 'No standard')}
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge
                                label={r.evalStatus}
                                tone={
                                  r.evalStatus === 'NG'
                                    ? 'danger'
                                    : r.evalStatus === 'WARNING'
                                      ? 'warning'
                                      : r.evalStatus === 'NORMAL'
                                        ? 'success'
                                        : 'neutral'
                                }
                              />
                            </td>
                            <td className="px-3 py-2 font-semibold">{r.technician}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => onOpenTrend(r.kode_task)}
                                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-[#0284C7] hover:bg-sky-100"
                              >
                                {tr('Grafik', 'Trend')}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW E — NG FINDINGS & OVERDUE PM ANALYSIS (ROWS 9 & 10)        */}
          {/* =============================================================== */}
          {activeSubView === 'NG_OVERDUE' && (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
              {/* NG Findings */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
                <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                  {tr('Temuan NG & Tindak Lanjut', 'NG Findings & Follow-up')}
                </h2>
                <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-[#F8FAFC] p-2.5"><p className="text-[10.5px] text-[#64748B]">Total NG</p><p className="text-base font-black text-[#DC2626]">{data.ngMonitoring.totalNg}</p></div>
                  <div className="rounded-xl bg-[#F8FAFC] p-2.5"><p className="text-[10.5px] text-[#64748B]">Open</p><p className="text-base font-black text-[#D97706]">{data.ngMonitoring.openFindings}</p></div>
                  <div className="rounded-xl bg-[#F8FAFC] p-2.5"><p className="text-[10.5px] text-[#64748B]">SPK Dibuat</p><p className="text-base font-black text-[#0284C7]">{data.ngMonitoring.spkCreated}</p></div>
                  <div className="rounded-xl bg-[#F8FAFC] p-2.5"><p className="text-[10.5px] text-[#64748B]">Selesai</p><p className="text-base font-black text-[#059669]">{data.ngMonitoring.verifiedClosed}</p></div>
                </div>

                {data.ngMonitoring.rows.length === 0 ? (
                  <div className="mt-4">
                    <EmptyState title={tr('Tidak ada temuan NG pada periode ini', 'No NG findings in this period')} />
                  </div>
                ) : (
                  <div className="mt-3 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
                    {data.ngMonitoring.rows.map((ng) => (
                      <div key={ng.id_jadwal} className="space-y-1.5 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-[#0F172A]">{ng.equipment} · {ng.sub_equipment}</span>
                          <StatusBadge
                            label={ng.relatedSpkNo ? `SPK #${ng.relatedSpkNo} (${ng.relatedSpkStatus})` : tr('Belum ada SPK', 'Open Finding')}
                            tone={ng.followUpStatus === 'VERIFIED_CLOSED' ? 'success' : ng.relatedSpkNo ? 'info' : 'danger'}
                          />
                        </div>
                        <p className="font-semibold text-[#334155]">{ng.maintenance_task}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {ng.date} · PIC: {ng.responsible_party} · {ng.comment}
                        </p>
                        {!ng.relatedSpkNo && (
                          <a
                            href={buildCreateSpkUrl(ng)}
                            className="inline-flex rounded-lg bg-[#0284C7] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#0369A1]"
                          >
                            {tr('Buat SPK Tindak Lanjut', 'Create Follow-up SPK')}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Overdue Aging */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
                <h2 className="text-[18px] font-black tracking-[-0.025em] text-[#0F172A]">
                  {tr('Overdue Maintenance', 'Overdue Maintenance')}
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {data.overdueAnalysis.buckets.map((b) => (
                    <div key={b.key} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      <p className="text-[10.5px] font-semibold text-[#64748B]">
                        {lang === 'en' ? b.labelEn : b.labelId}
                      </p>
                      <p className="mt-0.5 text-lg font-black text-[#0F172A]">{b.count}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap gap-1">
                  {['ALL', 'Mekanik', 'Elektrik', 'Utility', 'UNASSIGNED'].map((sf) => (
                    <button
                      key={sf}
                      type="button"
                      onClick={() => setOverdueSectionFilter(sf)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        overdueSectionFilter === sf
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-slate-100 text-[#475569]'
                      }`}
                    >
                      {sf === 'ALL' ? tr('Semua', 'All') : sf === 'UNASSIGNED' ? tr('Tanpa PIC', 'Unassigned') : sf}
                    </button>
                  ))}
                </div>

                {filteredOverdueRows.length === 0 ? (
                  <div className="mt-4">
                    <EmptyState title={tr('Tidak ada PM terlambat (overdue) pada filter ini', 'No overdue PM tasks for this filter')} />
                  </div>
                ) : (
                  <div className="mt-3 max-h-[300px] divide-y divide-[#E2E8F0] overflow-y-auto rounded-xl border border-[#E2E8F0]">
                    {filteredOverdueRows.slice(0, 30).map((ov) => (
                      <div key={ov.id_jadwal} className="p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-[#0F172A]">{ov.equipment}</span>
                          <span className="font-extrabold text-[#DC2626]">+{ov.overdueDays} {tr('hari', 'd')}</span>
                        </div>
                        <p className="line-clamp-1 text-[#475569]">{ov.maintenance_task}</p>
                        <p className="text-[10.5px] text-[#64748B]">{ov.date} · {ov.frequency} · PIC: {ov.responsible_party || 'Unassigned'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* DESKTOP ADVANCED FILTER DRAWER */}
      <ModalDrawer
        open={advancedOpen}
        onClose={() => setAdvancedOpen(false)}
        mode="drawer"
        title={tr('Filter Lanjutan PM Analytics', 'Advanced PM Filters')}
      >
        <div className="space-y-4">
          {renderAdvancedFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" onClick={() => { resetFilters(); setAdvancedOpen(false); }}>Reset</ActionButton>
            <ActionButton onClick={() => setAdvancedOpen(false)}>{tr('Terapkan', 'Apply')}</ActionButton>
          </div>
        </div>
      </ModalDrawer>

      {/* MOBILE FILTER BOTTOM SHEET */}
      <BottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title={tr('Filter Analitik PM', 'PM Analytics Filters')}
      >
        <div className="space-y-3 pb-2">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-[#475569]">{tr('Periode', 'Period')}</span>
            <select
              value={preset}
              onChange={(e) => { setPreset(e.target.value as PmPeriodPreset); setPage(1); }}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F172A]"
            >
              {periodOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {preset === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="min-h-[44px] rounded-xl border border-[#CBD5E1] px-2.5 text-sm" />
              <input type="date" value={customTo} min={customFrom} onChange={(e) => setCustomTo(e.target.value)} className="min-h-[44px] rounded-xl border border-[#CBD5E1] px-2.5 text-sm" />
            </div>
          )}
          <select value={equipment} onChange={(e) => { setEquipment(e.target.value); setSubEquipment(''); setPage(1); }} className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-bold">
            <option value="">{tr('Semua Mesin', 'All Equipment')}</option>
            {(data?.filterOptions.equipments || []).map((eq) => <option key={eq} value={eq}>{eq}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select value={frequency} onChange={(e) => { setFrequency(e.target.value); setPage(1); }} className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold">
              <option value="ALL">{tr('Semua Frekuensi', 'All Freq')}</option>
              <option value="NON_HARIAN">Non-Harian</option>
              {(data?.filterOptions.frequencies || []).map((fr) => <option key={fr} value={fr}>{fr}</option>)}
            </select>
            {isAdmin && (
              <select value={pic} onChange={(e) => { setPic(e.target.value); setPage(1); }} className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-bold">
                <option value="ALL">{tr('Semua PIC', 'All PIC')}</option>
                {picChoices.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            )}
          </div>
          {renderAdvancedFields()}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <ActionButton variant="secondary" size="lg" onClick={() => { resetFilters(); setMobileFilterOpen(false); }}>Reset</ActionButton>
            <ActionButton size="lg" onClick={() => setMobileFilterOpen(false)}>{tr('Terapkan', 'Apply')}</ActionButton>
          </div>
        </div>
      </BottomSheet>

      {/* PM TASK DETAIL DRAWER */}
      <ModalDrawer
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        mode="drawer"
        title={selectedTask?.kode_task || ''}
        subtitle={selectedTask ? `${selectedTask.equipment} · ${selectedTask.sub_equipment}` : undefined}
      >
        {selectedTask && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[#F8FAFC] p-3">
              <p className="font-extrabold text-[#0F172A]">{selectedTask.maintenance_task}</p>
              <p className="mt-1 text-[#64748B]">
                {tr('Jadwal', 'Schedule')}: <strong>{selectedTask.date}</strong> · {selectedTask.frequency} · {selectedTask.durasi_menit} mnt ({selectedTask.jumlah_personel} org)
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[#E2E8F0] p-2.5"><span className="text-[#64748B]">PIC</span><p className="font-extrabold">{selectedTask.responsible_party || 'Unassigned'}</p></div>
              <div className="rounded-xl border border-[#E2E8F0] p-2.5"><span className="text-[#64748B]">{tr('Kondisi', 'State')}</span><p className="font-extrabold">{selectedTask.kondisi_mesin || '—'}</p></div>
            </div>
            {selectedTask.nilai_aktual !== null && (
              <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-3">
                <p className="font-bold text-[#0E7490]">{selectedTask.parameter_ukur || 'Nilai Prediktif'}</p>
                <p className="text-lg font-black text-[#0F172A]">{selectedTask.nilai_aktual} {selectedTask.satuan} ({selectedTask.hasil_eval || '—'})</p>
              </div>
            )}
            {selectedTask.is_predictive && (
              <ActionButton
                fullWidth
                onClick={() => {
                  const code = selectedTask.kode_task;
                  setSelectedTask(null);
                  onOpenTrend(code);
                }}
              >
                {tr('Buka Grafik Tren Prediktif (PdM)', 'Open Predictive Trend Chart')}
              </ActionButton>
            )}
          </div>
        )}
      </ModalDrawer>

      {/* EQUIPMENT COMPLIANCE DETAIL DRAWER */}
      <ModalDrawer
        open={Boolean(selectedEquipDrawer)}
        onClose={() => setSelectedEquipDrawer(null)}
        mode="drawer"
        title={selectedEquipDrawer?.equipment || ''}
        subtitle={selectedEquipDrawer ? `${selectedEquipDrawer.kode_equipment} · ${selectedEquipDrawer.grup_equipment}` : undefined}
      >
        {selectedEquipDrawer && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#F8FAFC] p-3"><p className="text-[#64748B]">Terjadwal</p><p className="text-lg font-black">{selectedEquipDrawer.scheduled}</p></div>
              <div className="rounded-xl bg-[#F8FAFC] p-3"><p className="text-[#64748B]">Compliance</p><p className="text-lg font-black text-[#0284C7]">{selectedEquipDrawer.compliancePct !== null ? formatPercent(selectedEquipDrawer.compliancePct, lang, 1) : 'N/A'}</p></div>
              <div className="rounded-xl bg-[#F8FAFC] p-3"><p className="text-[#64748B]">Overdue</p><p className="text-lg font-black text-[#DC2626]">{selectedEquipDrawer.overdue}</p></div>
              <div className="rounded-xl bg-[#F8FAFC] p-3"><p className="text-[#64748B]">Est. Man-Hours</p><p className="text-lg font-black">{formatNumberIdEn(selectedEquipDrawer.estimatedManHours, lang)}j</p></div>
            </div>
            <ActionButton
              fullWidth
              onClick={() => {
                setEquipment(selectedEquipDrawer.equipment);
                setPage(1);
                setSelectedEquipDrawer(null);
                setActiveSubView('SCHEDULE');
              }}
            >
              {tr(`Filter Jadwal PM untuk ${selectedEquipDrawer.equipment}`, `Filter PM Schedule for ${selectedEquipDrawer.equipment}`)}
            </ActionButton>
          </div>
        )}
      </ModalDrawer>
    </div>
  );
}
