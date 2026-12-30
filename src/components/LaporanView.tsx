'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  AvailabilityChartsSection,
  DowntimeByEquipmentChart,
  MttrMtbfChart,
  formatDurationCompact,
  formatPctLocale,
} from '@/components/reports/MaintenanceReportCharts';
import { formatProdYmd, productionDay } from '@/lib/availability';
import {
  PAPER_META,
  printMaintenanceReportPdf,
  type MaintenanceChartScope,
  type MaintenancePaperOrientation,
  type MaintenancePaperSize,
} from '@/lib/print-maintenance-report';
import type {
  BacklogSpkRow,
  MaintenanceReportPayload,
  PmRealizationRow,
  ReportPeriodPreset,
  ReportSortKey,
  SpkActivityRow,
} from '@/lib/maintenanceReport';

interface FilterDraft {
  preset: ReportPeriodPreset;
  from: string;
  to: string;
  equipment: string;
  shift: '0' | '1' | '2' | '3';
  agingAmberHours: number;
  agingRedHours: number;
}

const DEFAULT_FILTER: FilterDraft = {
  preset: '7d',
  from: '',
  to: '',
  equipment: '',
  shift: '0',
  agingAmberHours: 24,
  agingRedHours: 72,
};

function todayWibYmd(): string {
  // Gunakan hari produksi (batas 08:00 WIB) agar cocok dengan maintenanceReport.ts pada 00:00-07:59 WIB
  return formatProdYmd(productionDay(Date.now()));
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function fmtShortDate(ymd: string, lang: 'id' | 'en'): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3) return ymd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

function fmtDayMonth(ymd: string, lang: 'id' | 'en'): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3) return ymd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

function fmtRangeLabel(from: string, to: string, lang: 'id' | 'en'): string {
  if (!from || !to) return '';
  if (from === to) return fmtShortDate(from, lang);
  if (from.slice(0, 4) === to.slice(0, 4)) {
    return `${fmtDayMonth(from, lang)} – ${fmtShortDate(to, lang)}`;
  }
  return `${fmtShortDate(from, lang)} – ${fmtShortDate(to, lang)}`;
}

function fmtTimeWib(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function fmtDateTimeWib(iso: string | null, lang: 'id' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function fmtMinutesCompact(min: number | null, lang: 'id' | 'en'): string {
  if (min === null || !Number.isFinite(min)) return '—';
  if (min <= 0) return '0m';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0 && m > 0) return lang === 'en' ? `${h}h ${m}m` : `${h}j ${m}m`;
  if (h > 0) return lang === 'en' ? `${h}h` : `${h}j`;
  return `${m}m`;
}

function fmtAging(hours: number, lang: 'id' | 'en'): string {
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = Math.round(hours % 24);
    if (days >= 1 && remH > 0 && days < 5) {
      return lang === 'en' ? `${days}d ${remH}h` : `${days} hari ${remH}j`;
    }
    return lang === 'en' ? `${days} days` : `${days} hari`;
  }
  const rounded = Math.max(1, Math.round(hours));
  return lang === 'en' ? `${rounded} hrs` : `${rounded} jam`;
}

export default function LaporanView({
  onOpenSpk,
  onOpenTrend,
  currentUserName,
}: {
  isAdmin?: boolean;
  teknisiList?: Array<{ nama_panggilan: string }>;
  onOpenSpk: (noSpk: string, equipment: string) => void;
  onOpenTrend: (kodeTask: string) => void;
  currentUserName?: string;
}) {
  const { lang } = useAppPreferences();
  const tr = useCallback((id: string, en: string) => (lang === 'en' ? en : id), [lang]);

  // Global filter: draft (sedang dipilih) vs applied (aktif di server)
  const [draft, setDraft] = useState<FilterDraft>(() => {
    const today = todayWibYmd();
    return { ...DEFAULT_FILTER, from: shiftYmd(today, -6), to: today };
  });
  const [applied, setApplied] = useState<FilterDraft>(() => {
    const today = todayWibYmd();
    return { ...DEFAULT_FILTER, from: shiftYmd(today, -6), to: today };
  });

  // Server-side search, sort & pagination untuk Aktivitas SPK & Realisasi PM
  const [spkSearchInput, setSpkSearchInput] = useState('');
  const [spkSearch, setSpkSearch] = useState('');
  const [spkSort, setSpkSort] = useState<ReportSortKey>('no_spk');
  const [spkDir, setSpkDir] = useState<'asc' | 'desc'>('desc');
  const [spkPage, setSpkPage] = useState(1);
  const [spkPageSize, setSpkPageSize] = useState(15);

  const [pmSearchInput, setPmSearchInput] = useState('');
  const [pmSearch, setPmSearch] = useState('');
  const [pmPage, setPmPage] = useState(1);
  const [pmPageSize, setPmPageSize] = useState(15);

  // Data state
  const [data, setData] = useState<MaintenanceReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // UI popovers, bottom sheets & modals
  const [periodPopoverOpen, setPeriodPopoverOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [agingPopoverOpen, setAgingPopoverOpen] = useState(false);
  const [showInProgress, setShowInProgress] = useState(true);
  const [expandedSpkIds, setExpandedSpkIds] = useState<Record<number, boolean>>({});
  const [expandedBacklogIds, setExpandedBacklogIds] = useState<Record<number, boolean>>({});

  // Next Improvement Editor state
  const [editingNiRow, setEditingNiRow] = useState<SpkActivityRow | null>(null);
  const [niDraftText, setNiDraftText] = useState('');
  const [niSaving, setNiSaving] = useState(false);
  const [niError, setNiError] = useState<string | null>(null);
  const [niConflict, setNiConflict] = useState<{
    next_improvement: string;
    updated_by: string;
    updated_at: string | null;
    version: number;
  } | null>(null);

  // PM Detail inspection modal state
  const [detailPmRow, setDetailPmRow] = useState<PmRealizationRow | null>(null);

  // Export & Print loading state + Print Options Modal
  const [exportingExcel, setExportingExcel] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printPaper, setPrintPaper] = useState<MaintenancePaperSize>('A4');
  const [printOrientation, setPrintOrientation] = useState<MaintenancePaperOrientation>('landscape');
  const [printChartScope, setPrintChartScope] = useState<MaintenanceChartScope>('affected');
  const [printIncludeSig, setPrintIncludeSig] = useState(true);
  const [toastMsg, setToastMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const periodPopoverRef = useRef<HTMLDivElement | null>(null);

  // Debounce search inputs
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSpkSearch(spkSearchInput.trim());
      setSpkPage(1);
    }, 280);
    return () => window.clearTimeout(t);
  }, [spkSearchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPmSearch(pmSearchInput.trim());
      setPmPage(1);
    }, 280);
    return () => window.clearTimeout(t);
  }, [pmSearchInput]);

  // Tutup popover periode saat klik di luar
  useEffect(() => {
    if (!periodPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (periodPopoverRef.current && !periodPopoverRef.current.contains(e.target as Node)) {
        setPeriodPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [periodPopoverOpen]);

  // Auto-hide toast
  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const buildQueryParams = useCallback(
    (src: FilterDraft, opts?: { exportAll?: boolean }) => {
      const qs = new URLSearchParams({
        type: 'maintenance',
        preset: src.preset,
        shift: src.shift,
        spkSort,
        spkDir,
        spkPage: String(spkPage),
        spkPageSize: String(spkPageSize),
        pmPage: String(pmPage),
        pmPageSize: String(pmPageSize),
        agingAmberHours: String(src.agingAmberHours),
        agingRedHours: String(src.agingRedHours),
      });
      if (src.preset === 'custom') {
        if (src.from) qs.set('from', src.from);
        if (src.to) qs.set('to', src.to);
      }
      if (src.equipment) qs.set('equipment', src.equipment);
      if (spkSearch) qs.set('spkSearch', spkSearch);
      if (pmSearch) qs.set('pmSearch', pmSearch);
      if (opts?.exportAll) qs.set('exportAll', '1');
      return qs;
    },
    [spkSort, spkDir, spkPage, spkPageSize, pmPage, pmPageSize, spkSearch, pmSearch]
  );

  // Fetch utama dengan AbortController (anti race-condition)
  useEffect(() => {
    const controller = new AbortController();
    const qs = buildQueryParams(applied);

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError(null);
      }
    });

    fetch('/api/reports?' + qs.toString(), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || tr('Gagal memuat Laporan Maintenance.', 'Failed to load Maintenance Report.'));
        return json as MaintenanceReportPayload;
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : tr('Gagal memuat data laporan.', 'Failed to load report data.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [applied, buildQueryParams, reloadTick, tr]);

  const presetOptions: Array<{ key: ReportPeriodPreset; labelId: string; labelEn: string }> = useMemo(
    () => [
      { key: 'today', labelId: 'Hari Ini', labelEn: 'Today' },
      { key: 'yesterday', labelId: 'Kemarin', labelEn: 'Yesterday' },
      { key: '7d', labelId: '7 Hari Terakhir', labelEn: 'Last 7 Days' },
      { key: '30d', labelId: '30 Hari Terakhir', labelEn: 'Last 30 Days' },
      { key: 'this_month', labelId: 'Bulan Ini', labelEn: 'This Month' },
      { key: 'last_month', labelId: 'Bulan Sebelumnya', labelEn: 'Last Month' },
      { key: 'custom', labelId: 'Rentang Kustom', labelEn: 'Custom Range' },
    ],
    []
  );

  function selectQuickPreset(preset: ReportPeriodPreset, applyImmediately = false) {
    const today = todayWibYmd();
    let nextFrom = draft.from || shiftYmd(today, -6);
    let nextTo = draft.to || today;
    if (preset === 'today') {
      nextFrom = today;
      nextTo = today;
    } else if (preset === 'yesterday') {
      const y = shiftYmd(today, -1);
      nextFrom = y;
      nextTo = y;
    } else if (preset === '7d') {
      nextFrom = shiftYmd(today, -6);
      nextTo = today;
    } else if (preset === '30d') {
      nextFrom = shiftYmd(today, -29);
      nextTo = today;
    } else if (preset === 'this_month') {
      nextFrom = `${today.slice(0, 7)}-01`;
      nextTo = today;
    } else if (preset === 'last_month') {
      const [y, m] = today.split('-').map(Number);
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      const lastDom = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      nextFrom = `${py}-${String(pm).padStart(2, '0')}-01`;
      nextTo = `${py}-${String(pm).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`;
    }

    const updated: FilterDraft = { ...draft, preset, from: nextFrom, to: nextTo };
    setDraft(updated);
    if (applyImmediately && preset !== 'custom') {
      setApplied(updated);
      setSpkPage(1);
      setPmPage(1);
      setPeriodPopoverOpen(false);
    }
  }

  function handleApplyFilter() {
    if (draft.preset === 'custom') {
      if (!draft.from || !draft.to) {
        setToastMsg({ tone: 'danger', text: tr('Pilih tanggal awal dan tanggal akhir.', 'Select start and end dates.') });
        return;
      }
      if (draft.to < draft.from) {
        setToastMsg({ tone: 'danger', text: tr('Tanggal akhir tidak boleh lebih awal dari tanggal mulai.', 'End date cannot precede start date.') });
        return;
      }
    }
    setApplied({ ...draft });
    setSpkPage(1);
    setPmPage(1);
    setPeriodPopoverOpen(false);
    setMobileFilterOpen(false);
    setAgingPopoverOpen(false);
  }

  function handleResetFilter() {
    const today = todayWibYmd();
    const fresh: FilterDraft = { ...DEFAULT_FILTER, from: shiftYmd(today, -6), to: today };
    setDraft(fresh);
    setApplied(fresh);
    setSpkSearchInput('');
    setSpkSearch('');
    setPmSearchInput('');
    setPmSearch('');
    setSpkPage(1);
    setPmPage(1);
    setSpkSort('no_spk');
    setSpkDir('desc');
    setPeriodPopoverOpen(false);
    setMobileFilterOpen(false);
  }

  function toggleSpkSort(col: ReportSortKey) {
    if (spkSort === col) {
      setSpkDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSpkSort(col);
      setSpkDir(col === 'equipment' || col === 'shift' ? 'asc' : 'desc');
    }
    setSpkPage(1);
  }

  async function handleExportExcel() {
    setExportingExcel(true);
    try {
      const qs = buildQueryParams(applied, { exportAll: true });
      const res = await fetch('/api/reports/export?' + qs.toString(), { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || tr('Gagal mengekspor Excel.', 'Excel export failed.'));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fromLbl = data?.period.from || applied.from || todayWibYmd();
      const toLbl = data?.period.to || applied.to || todayWibYmd();
      a.download = `SUQMA_Laporan_Maintenance_${fromLbl}_${toLbl}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToastMsg({ tone: 'success', text: tr('File Excel (7 worksheet) berhasil diunduh.', 'Excel file (7 worksheets) downloaded.') });
    } catch (err: unknown) {
      setToastMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : tr('Gagal mengekspor Excel.', 'Failed to export Excel.'),
      });
    } finally {
      setExportingExcel(false);
    }
  }

  function openPrintModal() {
    try {
      const raw = window.localStorage.getItem('suqma_maint_print_prefs_v1');
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          paperSize: MaintenancePaperSize;
          orientation: MaintenancePaperOrientation;
          chartScope: MaintenanceChartScope;
          includeSignatures: boolean;
        }>;
        if (saved.paperSize && saved.paperSize in PAPER_META) setPrintPaper(saved.paperSize);
        if (saved.orientation === 'landscape' || saved.orientation === 'portrait') setPrintOrientation(saved.orientation);
        if (saved.chartScope === 'affected' || saved.chartScope === 'all') setPrintChartScope(saved.chartScope);
        if (typeof saved.includeSignatures === 'boolean') setPrintIncludeSig(saved.includeSignatures);
      }
    } catch {
      // Abaikan error localStorage
    }
    setPrintModalOpen(true);
  }

  async function handlePrintPdf(autoPrint: boolean) {
    setPrintingPdf(true);
    try {
      try {
        window.localStorage.setItem(
          'suqma_maint_print_prefs_v1',
          JSON.stringify({
            paperSize: printPaper,
            orientation: printOrientation,
            chartScope: printChartScope,
            includeSignatures: printIncludeSig,
          })
        );
      } catch {
        // Abaikan error localStorage
      }
      const qs = buildQueryParams(applied, { exportAll: true });
      const res = await fetch('/api/reports?' + qs.toString(), { cache: 'no-store' });
      const fullPayload = await res.json();
      if (!res.ok) {
        throw new Error(fullPayload?.error || tr('Gagal menyiapkan dokumen PDF.', 'Failed to prepare PDF report.'));
      }
      setPrintModalOpen(false);
      printMaintenanceReportPdf(fullPayload as MaintenanceReportPayload, {
        lang,
        printedBy: currentUserName || 'SUQMA User',
        paperSize: printPaper,
        orientation: printOrientation,
        chartScope: printChartScope,
        includeSignatures: printIncludeSig,
        autoPrint,
      });
    } catch (err: unknown) {
      setToastMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : tr('Gagal mencetak PDF.', 'Failed to print PDF.'),
      });
    } finally {
      setPrintingPdf(false);
    }
  }

  function openNextImprovementEditor(row: SpkActivityRow) {
    setEditingNiRow(row);
    setNiDraftText(row.next_improvement || '');
    setNiError(null);
    setNiConflict(null);
  }

  async function saveNextImprovement() {
    if (!editingNiRow) return;
    setNiSaving(true);
    setNiError(null);
    setNiConflict(null);
    try {
      const res = await fetch('/api/reports/next-improvement', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_spk: editingNiRow.id_spk,
          next_improvement: niDraftText.trim(),
          expected_version: editingNiRow.next_improvement_version,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json?.current) {
        setNiConflict(json.current);
        setNiError(json.error);
        return;
      }
      if (!res.ok) {
        throw new Error(json?.error || tr('Gagal menyimpan Next Improvement.', 'Failed to save Next Improvement.'));
      }
      const saved = json.data as {
        id_spk: number;
        next_improvement: string;
        updated_by: string;
        updated_at: string;
        version: number;
      };
      // Sinkronkan ke state lokal agar langsung terlihat tanpa jitter
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          spkActivities: {
            ...prev.spkActivities,
            rows: prev.spkActivities.rows.map((r) =>
              r.id_spk === saved.id_spk
                ? {
                    ...r,
                    next_improvement: saved.next_improvement,
                    next_improvement_updated_by: saved.updated_by,
                    next_improvement_updated_at: saved.updated_at,
                    next_improvement_version: saved.version,
                  }
                : r
            ),
          },
        };
      });
      setEditingNiRow(null);
      setToastMsg({ tone: 'success', text: tr('Catatan Next Improvement berhasil disimpan.', 'Next Improvement note saved.') });
    } catch (err: unknown) {
      setNiError(err instanceof Error ? err.message : tr('Gagal menyimpan catatan.', 'Failed to save note.'));
    } finally {
      setNiSaving(false);
    }
  }

  const activePresetOption = presetOptions.find((x) => x.key === applied.preset);
  const periodDisplayLabel = data?.period
    ? fmtRangeLabel(data.period.from, data.period.to, lang)
    : draft.from && draft.to
      ? fmtRangeLabel(draft.from, draft.to, lang)
      : activePresetOption
        ? tr(activePresetOption.labelId, activePresetOption.labelEn)
        : tr('7 Hari Terakhir', 'Last 7 Days');

  const activeFilterCount =
    (applied.equipment ? 1 : 0) +
    (applied.shift !== '0' ? 1 : 0) +
    (applied.preset !== '7d' ? 1 : 0);

  const availPct = data?.availabilityUnavailable ? null : data?.kpi.availabilityPct ?? null;
  const availColorCls =
    availPct === null
      ? 'text-[#64748B]'
      : availPct >= (data?.availabilityTargetPct ?? 95)
        ? 'text-[#059669]'
        : availPct >= 85
          ? 'text-[#D97706]'
          : 'text-[#DC2626]';

  const spkRows = data?.spkActivities.rows ?? [];
  const backlogPending = data?.backlog.pendingRows ?? [];
  const backlogInProgress = data?.backlog.inProgressRows ?? [];
  const pmRows = data?.pmRealization.rows ?? [];

  const renderAgingBadge = (row: BacklogSpkRow) => {
    const toneCls =
      row.aging_tone === 'danger'
        ? 'bg-rose-50 text-[#DC2626] border-rose-200'
        : row.aging_tone === 'warning'
          ? 'bg-amber-50 text-[#B45309] border-amber-200'
          : 'bg-emerald-50 text-[#059669] border-emerald-200';
    return (
      <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11.5px] font-bold tabular-nums ${toneCls}`}>
        {fmtAging(row.aging_hours, lang)}
      </span>
    );
  };

  const renderStatusPill = (status: BacklogSpkRow['status_at_period_end']) => {
    if (status === 'PENDING PART') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-bold text-[#B45309]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
          Pending Part
        </span>
      );
    }
    if (status === 'IN PROGRESS') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11.5px] font-bold text-[#0369A1]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#0284C7]" />
          In Progress
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11.5px] font-bold text-[#DC2626]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
        Open
      </span>
    );
  };

  const renderPmResult = (row: PmRealizationRow, large = false) => {
    const isNg = row.inspection_result === 'NG';
    const isWarn = row.inspection_result === 'WARNING';
    const isNa = row.inspection_result === 'NA';
    const isPending = row.inspection_result === 'PENDING';
    const textCls = isNg
      ? 'text-[#DC2626]'
      : isWarn
        ? 'text-[#D97706]'
        : isNa || isPending
          ? 'text-[#64748B]'
          : 'text-[#0F172A]';
    return (
      <span className={`font-extrabold tabular-nums ${large ? 'text-[18px] leading-tight' : 'text-[13px]'} ${textCls}`}>
        {row.result_display}
      </span>
    );
  };

  const renderSortIcon = (col: ReportSortKey) => {
    if (spkSort !== col) return <span className="ml-1 text-[10px] text-slate-400">↕</span>;
    return <span className="ml-1 text-[10px] text-[#0284C7]">{spkDir === 'asc' ? '↑' : '↓'}</span>;
  };

  return (
    <section className="space-y-4 overflow-x-clip pb-6">
      {/* ================================================================= */}
      {/* TOAST NOTIFICATION                                                */}
      {/* ================================================================= */}
      {toastMsg && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-sm ${
            toastMsg.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{toastMsg.text}</span>
          <button type="button" onClick={() => setToastMsg(null)} className="text-current opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* ROW 1 — HEADER JUDUL & TOMBOL EKSPOR / CETAK PDF                  */}
      {/* ================================================================= */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]">
            {tr('Laporan Maintenance', 'Maintenance Report')}
          </h1>
          <p className="mt-0.5 hidden text-[12px] text-[#64748B] md:block">
            {tr(
              'Ringkasan terpadu SPK, Backlog, Realisasi PM, Downtime, MTTR/MTBF & Availability · Hari produksi 08:00 WIB',
              'Unified SPK, Backlog, PM Realization, Downtime, MTTR/MTBF & Availability · 08:00 WIB production day'
            )}
          </p>
        </div>

        {/* Desktop Action Buttons */}
        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            disabled={exportingExcel || loading}
            onClick={handleExportExcel}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#15803D] px-3.5 py-2 text-[13px] font-bold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-50"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" />
            </svg>
            <span>{exportingExcel ? tr('Menyiapkan...', 'Exporting...') : tr('Ekspor Excel', 'Export Excel')}</span>
          </button>
          <button
            type="button"
            disabled={printingPdf || loading}
            onClick={openPrintModal}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-[13px] font-bold text-[#0F172A] shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 7V3.5h8V7M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14M6 11.5h8v5H6v-5Z" />
            </svg>
            <span>{printingPdf ? tr('Menyiapkan...', 'Preparing...') : tr('Cetak PDF', 'Print PDF')}</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* ROW 2 — GLOBAL FILTER BAR (DESKTOP INLINE + MOBILE COMPACT)       */}
      {/* ================================================================= */}
      {/* Mobile Compact Filter & Export Bar (sesuai referensi mobile) */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A] shadow-xs"
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                <rect x="3" y="4" width="14" height="13" rx="2" />
                <path strokeLinecap="round" d="M7 2.5v3M13 2.5v3M3 8.5h14" />
              </svg>
              <span className="truncate">{periodDisplayLabel}</span>
            </span>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-[13px] font-semibold text-[#0F172A] shadow-xs"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-[#475569]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 5h14M6 10h8M8.5 15h3" />
            </svg>
            <span>{tr('Filter', 'Filter')}</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={exportingExcel || loading}
            onClick={handleExportExcel}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#0F172A] shadow-xs disabled:opacity-50"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 text-[#15803D]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" />
            </svg>
            <span>{exportingExcel ? tr('Ekspor...', 'Exporting...') : tr('Ekspor Excel', 'Export Excel')}</span>
          </button>
          <button
            type="button"
            disabled={printingPdf || loading}
            onClick={openPrintModal}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#0F172A] shadow-xs disabled:opacity-50"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-[#334155]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 7V3.5h8V7M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14M6 11.5h8v5H6v-5Z" />
            </svg>
            <span>{printingPdf ? tr('Siapkan...', 'Preparing...') : tr('Cetak PDF', 'Print PDF')}</span>
          </button>
        </div>
      </div>

      {/* Desktop Inline Global Filter Bar (sesuai referensi desktop) */}
      <div className="hidden flex-wrap items-center gap-2.5 md:flex">
        {/* Period Picker with Quick Presets & Custom Range */}
        <div ref={periodPopoverRef} className="relative min-w-[235px] flex-1 max-w-[300px]">
          <button
            type="button"
            onClick={() => setPeriodPopoverOpen((o) => !o)}
            className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] shadow-xs hover:border-[#0284C7]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true">
                <rect x="3" y="4" width="14" height="13" rx="2" />
                <path strokeLinecap="round" d="M7 2.5v3M13 2.5v3M3 8.5h14" />
              </svg>
              <span className="truncate">{periodDisplayLabel}</span>
            </span>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
            </svg>
          </button>

          {periodPopoverOpen && (
            <div className="absolute left-0 top-full z-30 mt-1.5 w-[330px] rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-xl">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                {tr('Filter Cepat Periode', 'Quick Period Filter')}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {presetOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => selectQuickPreset(opt.key, false)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-[12px] font-semibold transition ${
                      draft.preset === opt.key
                        ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
                        : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-slate-50'
                    }`}
                  >
                    {tr(opt.labelId, opt.labelEn)}
                  </button>
                ))}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-2.5">
                <label className="text-[11px] font-semibold text-[#475569]">
                  {tr('Dari Tanggal', 'From Date')}
                  <input
                    type="date"
                    value={draft.from}
                    onChange={(e) => setDraft((d) => ({ ...d, preset: 'custom', from: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 py-1.5 text-[12px] text-[#0F172A]"
                  />
                </label>
                <label className="text-[11px] font-semibold text-[#475569]">
                  {tr('Sampai Tanggal', 'To Date')}
                  <input
                    type="date"
                    value={draft.to}
                    onChange={(e) => setDraft((d) => ({ ...d, preset: 'custom', to: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 py-1.5 text-[12px] text-[#0F172A]"
                  />
                </label>
              </div>
              <div className="mt-2.5 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPeriodPopoverOpen(false)}
                  className="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-[12px] font-semibold text-[#475569]"
                >
                  {tr('Tutup', 'Close')}
                </button>
                <button
                  type="button"
                  onClick={handleApplyFilter}
                  className="rounded-lg bg-[#0284C7] px-3 py-1 text-[12px] font-bold text-white"
                >
                  {tr('Terapkan', 'Apply')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Equipment Selector */}
        <select
          aria-label={tr('Filter Equipment / Mesin', 'Filter Equipment')}
          value={draft.equipment}
          onChange={(e) => setDraft((d) => ({ ...d, equipment: e.target.value }))}
          className="min-h-[38px] min-w-[200px] flex-1 max-w-[260px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] shadow-xs"
        >
          <option value="">{tr('Semua Mesin', 'All Equipment')}</option>
          {(data?.options.equipments ?? []).map((eq) => (
            <option key={eq.equipment} value={eq.equipment}>
              {eq.equipment}
            </option>
          ))}
        </select>

        {/* Shift Selector */}
        <select
          aria-label={tr('Filter Shift', 'Filter Shift')}
          value={draft.shift}
          onChange={(e) => setDraft((d) => ({ ...d, shift: e.target.value as FilterDraft['shift'] }))}
          className="min-h-[38px] min-w-[165px] max-w-[210px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] shadow-xs"
        >
          <option value="0">{tr('Semua Shift', 'All Shifts')}</option>
          <option value="1">Shift 1 (08.00–16.00)</option>
          <option value="2">Shift 2 (16.00–00.00)</option>
          <option value="3">Shift 3 (00.00–08.00)</option>
        </select>

        {/* Apply & Reset */}
        <button
          type="button"
          onClick={handleApplyFilter}
          className="min-h-[38px] rounded-lg bg-[#0284C7] px-4 py-1.5 text-[13px] font-bold text-white shadow-xs transition hover:bg-[#0369A1]"
        >
          {tr('Terapkan', 'Apply')}
        </button>
        <button
          type="button"
          onClick={handleResetFilter}
          className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#334155] shadow-xs transition hover:bg-slate-50"
        >
          {tr('Reset', 'Reset')}
        </button>
      </div>

      {/* ================================================================= */}
      {/* ERROR BANNER / MIGRATION INFO                                     */}
      {/* ================================================================= */}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1 font-bold text-rose-700 hover:bg-rose-100"
          >
            {tr('Coba Lagi', 'Retry')}
          </button>
        </div>
      )}

      {data && !data.nextImprovementReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2 text-[11.5px] text-amber-900">
          {tr(
            'Catatan: Tabel penyimpanan Next Improvement belum dimigrasi di database. Tampilan laporan tetap berjalan normal; jalankan skrip migrasi setelah disetujui untuk mengaktifkan simpan permanen.',
            'Note: The Next Improvement database table is not yet migrated. Report viewing works normally; run the SQL migration after approval to enable permanent saving.'
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* ROW 3 — 6 KPI SUMMARY CARDS (6 desktop / 3 tablet / 2 mobile)     */}
      {/* ================================================================= */}
      {loading && !data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-[82px] animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-3.5" />
          ))}
        </div>
      ) : (
        <div className={`grid grid-cols-2 gap-3 transition-opacity duration-150 sm:grid-cols-3 xl:grid-cols-6 ${loading ? 'opacity-60' : ''}`}>
          {/* 1. Total SPK */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <rect x="5" y="4" width="14" height="17" rx="2" />
                <path strokeLinecap="round" d="M9 4.5h6M9 10h6M9 14h4" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">{tr('Total SPK', 'Total SPK')}</p>
              <p className="mt-0.5 text-[24px] font-black leading-none tracking-tight tabular-nums text-[#0F172A]">
                {data?.kpi.totalSpk ?? 0}
              </p>
            </div>
          </div>

          {/* 2. SPK Selesai */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#059669]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <circle cx="12" cy="12" r="9" />
                <path strokeLinecap="round" strokeLinejoin="round" d="m8.5 12.2 2.4 2.4 4.8-5.1" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">{tr('SPK Selesai', 'Completed SPK')}</p>
              <p className="mt-0.5 text-[24px] font-black leading-none tracking-tight tabular-nums text-[#059669]">
                {data?.kpi.spkCompleted ?? 0}
              </p>
            </div>
          </div>

          {/* 3. Backlog SPK */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4 3 19h18L12 4Zm0 5.5v4.5m0 2.5h.01" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">{tr('Backlog SPK', 'SPK Backlog')}</p>
              <p className="mt-0.5 text-[24px] font-black leading-none tracking-tight tabular-nums text-[#D97706]">
                {data?.kpi.backlogSpk ?? 0}
              </p>
            </div>
          </div>

          {/* 4. PM Completion */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <rect x="4" y="5" width="16" height="15" rx="2" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 3v4M16 3v4M4 10h16m-9.5 4.2 1.8 1.8 3.5-3.6" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">{tr('PM Selesai', 'PM Completion')}</p>
              <p className="mt-0.5 text-[22px] font-black leading-none tracking-tight tabular-nums text-[#0D9488]">
                {data?.kpi.pmCompleted ?? 0}/{data?.kpi.pmScheduled ?? 0}
              </p>
              {(data?.kpi.pmCarryoverExecuted ?? 0) > 0 && (
                <p className="mt-0.5 truncate text-[10.5px] font-bold text-[#0369A1]">
                  +{data?.kpi.pmCarryoverExecuted} {tr('susulan', 'carryover')}
                </p>
              )}
            </div>
          </div>

          {/* 5. Total Downtime */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <circle cx="12" cy="13" r="8" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4l2.5 1.8M9.5 3h5" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">{tr('Total Downtime', 'Total Downtime')}</p>
              <p className="mt-0.5 truncate text-[22px] font-black leading-none tracking-tight tabular-nums text-[#EA580C]">
                {data?.availabilityUnavailable ? 'N/A' : formatDurationCompact(data?.kpi.totalDowntimeMs ?? null, lang)}
              </p>
            </div>
          </div>

          {/* 6. Availability */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#059669]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5-6 4 12 2.5-6H21" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-[#475569]">Availability</p>
              <p className={`mt-0.5 text-[23px] font-black leading-none tracking-tight tabular-nums ${availColorCls}`}>
                {formatPctLocale(availPct, lang)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION 1 — RINGKASAN AKTIVITAS SPK                               */}
      {/* ================================================================= */}
      <div className={`rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-opacity duration-150 ${loading && data ? 'opacity-70' : ''}`}>
        <div className="flex flex-col gap-2.5 border-b border-[#E2E8F0] px-4 py-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[16px] font-extrabold tracking-tight text-[#0F172A]">
              {tr('Ringkasan Aktivitas SPK', 'SPK Activity Summary')}
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-[#334155]">
              {data?.spkActivities.total ?? 0}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 md:w-[240px] md:flex-initial">
              <input
                type="search"
                value={spkSearchInput}
                onChange={(e) => setSpkSearchInput(e.target.value)}
                placeholder={tr('Cari mesin, masalah, PIC, #SPK...', 'Search machine, issue, PIC, #SPK...')}
                className="min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12.5px] text-[#0F172A]"
              />
            </div>
            <select
              aria-label={tr('Baris per halaman SPK', 'SPK rows per page')}
              value={spkPageSize}
              onChange={(e) => {
                setSpkPageSize(Number(e.target.value));
                setSpkPage(1);
              }}
              className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[12px] font-semibold text-[#334155]"
            >
              {[10, 15, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n} / {tr('hal', 'pg')}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Desktop Table (11 kolom penuh + sticky header) */}
        <div className="hidden max-h-[520px] overflow-auto md:block">
          <table className="w-full min-w-[1120px] border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11.5px] font-bold text-[#334155]">
              <tr>
                <th className="w-11 px-3 py-2.5 text-center">No.</th>
                <th className="cursor-pointer px-3 py-2.5 hover:text-[#0284C7]" onClick={() => toggleSpkSort('equipment')}>
                  {tr('Equipment / Mesin', 'Equipment')} {renderSortIcon('equipment')}
                </th>
                <th className="px-3 py-2.5">{tr('Sub Equipment', 'Sub Equipment')}</th>
                <th className="px-3 py-2.5">{tr('Masalah / Problem', 'Problem')}</th>
                <th className="w-16 cursor-pointer px-2.5 py-2.5 text-center hover:text-[#0284C7]" onClick={() => toggleSpkSort('shift')}>
                  Shift {renderSortIcon('shift')}
                </th>
                <th className="px-3 py-2.5">{tr('Perbaikan / Action', 'Corrective Action')}</th>
                <th className="px-3 py-2.5">{tr('PIC / Eksekutor', 'PIC / Executor')}</th>
                <th className="cursor-pointer whitespace-nowrap px-2.5 py-2.5 hover:text-[#0284C7]" onClick={() => toggleSpkSort('start_perbaikan')}>
                  {tr('Mulai Perbaikan', 'Repair Start')} {renderSortIcon('start_perbaikan')}
                </th>
                <th className="cursor-pointer whitespace-nowrap px-2.5 py-2.5 hover:text-[#0284C7]" onClick={() => toggleSpkSort('selesai_perbaikan')}>
                  {tr('Selesai Perbaikan', 'Repair End')} {renderSortIcon('selesai_perbaikan')}
                </th>
                <th className="cursor-pointer whitespace-nowrap px-2.5 py-2.5 hover:text-[#0284C7]" onClick={() => toggleSpkSort('downtime_min')}>
                  Downtime {renderSortIcon('downtime_min')}
                </th>
                <th className="min-w-[190px] px-3 py-2.5">Next Improvement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {spkRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-xs text-[#64748B]">
                    {tr('Tidak ada aktivitas SPK pada periode dan filter ini.', 'No SPK activities found for this period and filter.')}
                  </td>
                </tr>
              ) : (
                spkRows.map((row, idx) => {
                  const rowNo = (spkPage - 1) * spkPageSize + idx + 1;
                  return (
                    <tr key={row.id_spk} className="align-top transition-colors hover:bg-slate-50/80">
                      <td className="px-3 py-2.5 text-center font-semibold tabular-nums text-[#64748B]">{rowNo}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-extrabold text-[#0F172A]">{row.equipment}</div>
                        <button
                          type="button"
                          onClick={() => onOpenSpk(String(row.no_spk), row.equipment)}
                          className="mt-0.5 text-[11.5px] font-bold tabular-nums text-[#0284C7] hover:underline"
                        >
                          #{row.no_spk}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155]">{row.sub_equipment}</td>
                      <td className="max-w-[220px] px-3 py-2.5 text-[#0F172A]">{row.masalah}</td>
                      <td className="px-2.5 py-2.5 text-center">
                        <span className="inline-flex rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-extrabold text-[#0369A1]">
                          {row.shift}
                        </span>
                      </td>
                      <td className="max-w-[220px] px-3 py-2.5 text-[#334155]">
                        <div>{row.action}</div>
                        {row.sparepart_dipakai && (
                          <div className="mt-1 text-[11px] font-semibold text-[#0F766E]">
                            Part: {row.sparepart_dipakai}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#0F172A]">{row.teknisi}</td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 tabular-nums text-[#334155]">
                        <div>{fmtTimeWib(row.start_perbaikan)}</div>
                        {row.start_perbaikan && (
                          <div className="text-[10.5px] text-[#64748B]">{fmtDayMonth(row.start_perbaikan.slice(0, 10), lang)}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 tabular-nums text-[#334155]">
                        <div>{fmtTimeWib(row.selesai_perbaikan)}</div>
                        {row.repair_minutes !== null && (
                          <div className="text-[10.5px] text-[#64748B]">
                            ({tr('Kerja', 'Repair')}: {fmtMinutesCompact(row.repair_minutes, lang)})
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <span
                          className={`font-extrabold tabular-nums ${
                            row.downtime_ongoing
                              ? 'text-[#DC2626]'
                              : row.downtime_minutes && row.downtime_minutes > 0
                                ? 'text-[#0F172A]'
                                : 'text-[#64748B]'
                          }`}
                        >
                          {fmtMinutesCompact(row.downtime_minutes, lang)}
                        </span>
                        {row.downtime_ongoing && (
                          <div className="text-[10px] font-semibold text-[#DC2626]">{tr('Sedang stop', 'Ongoing')}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.next_improvement ? (
                          <div className="space-y-1">
                            <p className="text-[12px] leading-snug text-[#0F172A]">{row.next_improvement}</p>
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#64748B]">
                              <span>
                                {row.next_improvement_updated_by || '—'} · {fmtDateTimeWib(row.next_improvement_updated_at, lang)}
                              </span>
                              {data?.canEditNextImprovement && (
                                <button
                                  type="button"
                                  onClick={() => openNextImprovementEditor(row)}
                                  className="font-bold text-[#0284C7] hover:underline"
                                >
                                  {tr('Ubah', 'Edit')}
                                </button>
                              )}
                            </div>
                          </div>
                        ) : data?.canEditNextImprovement ? (
                          <button
                            type="button"
                            onClick={() => openNextImprovementEditor(row)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#334155] transition hover:border-[#0284C7] hover:text-[#0369A1]"
                          >
                            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m14.5 3.5 2 2L7 15H5v-2l9.5-9.5Z" />
                            </svg>
                            <span>{tr('Isi catatan', 'Add note')}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Expandable Cards (sesuai referensi mobile) */}
        <div className="divide-y divide-[#E2E8F0] md:hidden">
          {spkRows.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#64748B]">
              {tr('Tidak ada aktivitas SPK pada periode ini.', 'No SPK activities in this period.')}
            </p>
          ) : (
            spkRows.map((row) => {
              const expanded = Boolean(expandedSpkIds[row.id_spk]);
              return (
                <div key={row.id_spk} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-extrabold text-[#0369A1]">
                          {row.shift}
                        </span>
                        <span className="truncate text-[14.5px] font-extrabold text-[#0F172A]">{row.equipment}</span>
                        <button
                          type="button"
                          onClick={() => onOpenSpk(String(row.no_spk), row.equipment)}
                          className="text-[12px] font-bold tabular-nums text-[#0284C7]"
                        >
                          #{row.no_spk}
                        </button>
                      </div>
                      <p className="mt-1 text-[12.5px] text-[#475569]">
                        {row.sub_equipment} · {row.masalah}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={tr('Detail kartu SPK', 'Toggle SPK card details')}
                      onClick={() => setExpandedSpkIds((m) => ({ ...m, [row.id_spk]: !m[row.id_spk] }))}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#64748B]"
                    >
                      <svg
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
                      </svg>
                    </button>
                  </div>

                  <div className="space-y-1 text-[12.5px] text-[#334155]">
                    <div className="flex items-center gap-2">
                      <span className="text-[#64748B]">🔧</span>
                      <span className="truncate">
                        {row.action} · <strong className="text-[#0F172A]">{row.teknisi}</strong>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="tabular-nums text-[#475569]">
                        🕒 {fmtTimeWib(row.start_perbaikan)} – {fmtTimeWib(row.selesai_perbaikan)}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-extrabold tabular-nums text-[#0F172A]">
                        {fmtMinutesCompact(row.downtime_minutes, lang)}
                      </span>
                    </div>
                  </div>

                  {expanded && (
                    <div className="rounded-lg bg-slate-50 p-2.5 text-[11.5px] text-[#475569] space-y-1">
                      <div>
                        <strong>{tr('Durasi Perbaikan', 'Repair Duration')}:</strong>{' '}
                        {fmtMinutesCompact(row.repair_minutes, lang)}
                      </div>
                      <div>
                        <strong>{tr('Stop → Ready', 'Stop → Ready')}:</strong>{' '}
                        {fmtDateTimeWib(row.stop_at, lang)} → {row.ready_at ? fmtDateTimeWib(row.ready_at, lang) : tr('Belum ready', 'Ongoing')}
                      </div>
                      <div>
                        <strong>{tr('Status', 'Status')}:</strong> {row.status}
                      </div>
                    </div>
                  )}

                  {/* Dashed Next Improvement CTA (matching mobile reference) */}
                  <button
                    type="button"
                    disabled={!data?.canEditNextImprovement}
                    onClick={() => openNextImprovementEditor(row)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-dashed border-[#7DD3FC] bg-sky-50/40 px-3 py-2 text-left text-[12.5px] disabled:opacity-60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="font-bold text-[#0F172A]">Next Improvement</span>
                      {row.next_improvement && (
                        <span className="mt-0.5 block truncate text-[12px] text-[#334155]">
                          {row.next_improvement}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-bold text-[#0284C7]">
                      {row.next_improvement ? tr('Ubah', 'Edit') : tr('+ Isi catatan', '+ Add note')}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Aktivitas SPK */}
        {(data?.spkActivities.total ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-[12px] text-[#475569]">
            <span className="tabular-nums">
              {tr('Halaman', 'Page')} <strong>{data?.spkActivities.page ?? 1}</strong> /{' '}
              {data?.spkActivities.totalPages ?? 1} · {tr('Total', 'Total')}{' '}
              <strong>{data?.spkActivities.total ?? 0}</strong> SPK
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={(data?.spkActivities.page ?? 1) <= 1 || loading}
                onClick={() => setSpkPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-3 font-semibold text-[#334155] disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={(data?.spkActivities.page ?? 1) >= (data?.spkActivities.totalPages ?? 1) || loading}
                onClick={() => setSpkPage((p) => p + 1)}
                className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-3 font-semibold text-[#334155] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SECTION 2 — BACKLOG SPK (OPEN & PENDING PART + IN PROGRESS)       */}
      {/* ================================================================= */}
      <div className={`rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-opacity duration-150 ${loading && data ? 'opacity-70' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-extrabold tracking-tight text-[#0F172A]">
              {tr('Backlog SPK', 'SPK Backlog')}
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-[#334155]">
              {backlogPending.length}
            </span>
            {data?.period.isHistorical && (
              <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#0369A1]">
                {tr(`Posisi akhir ${data.period.to}`, `As of ${data.period.to}`)}
              </span>
            )}
          </div>

          <div className="relative flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-semibold text-[#059669]">
              &lt;{applied.agingAmberHours}j
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 font-semibold text-[#B45309]">
              {applied.agingAmberHours}–{applied.agingRedHours}j
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 font-semibold text-[#DC2626]">
              &gt;{applied.agingRedHours}j
            </span>
            <button
              type="button"
              onClick={() => setAgingPopoverOpen((v) => !v)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-slate-50"
            >
              {tr('Atur Aging', 'Aging Threshold')}
            </button>

            {agingPopoverOpen && (
              <div className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-xl">
                <p className="text-[11px] font-bold text-[#0F172A]">{tr('Batas Indikator Aging (Jam)', 'Aging Thresholds (Hours)')}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#475569]">
                    Amber (jam)
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={draft.agingAmberHours}
                      onChange={(e) => setDraft((d) => ({ ...d, agingAmberHours: Math.max(1, Number(e.target.value) || 24) }))}
                      className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2 py-1 text-xs font-bold tabular-nums text-[#0F172A]"
                    />
                  </label>
                  <label className="text-[11px] text-[#475569]">
                    Merah (jam)
                    <input
                      type="number"
                      min={2}
                      max={720}
                      value={draft.agingRedHours}
                      onChange={(e) => setDraft((d) => ({ ...d, agingRedHours: Math.max(2, Number(e.target.value) || 72) }))}
                      className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2 py-1 text-xs font-bold tabular-nums text-[#0F172A]"
                    />
                  </label>
                </div>
                <div className="mt-2.5 flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAgingPopoverOpen(false)}
                    className="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-[11px] font-semibold text-[#475569]"
                  >
                    {tr('Batal', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyFilter}
                    className="rounded-lg bg-[#0284C7] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    {tr('Simpan', 'Apply')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Backlog Table (12 kolom) */}
        <div className="hidden max-h-[420px] overflow-auto md:block">
          <table className="w-full min-w-[1140px] border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11.5px] font-bold text-[#334155]">
              <tr>
                <th className="w-10 px-3 py-2.5 text-center">No.</th>
                <th className="whitespace-nowrap px-3 py-2.5">{tr('No. SPK', 'SPK No.')}</th>
                <th className="whitespace-nowrap px-3 py-2.5">{tr('Tgl Kejadian', 'Reported')}</th>
                <th className="px-3 py-2.5">Equipment</th>
                <th className="px-3 py-2.5">Sub Equipment</th>
                <th className="px-3 py-2.5">{tr('Masalah', 'Problem')}</th>
                <th className="px-2.5 py-2.5 text-center">Shift</th>
                <th className="px-3 py-2.5">PIC</th>
                <th className="whitespace-nowrap px-3 py-2.5">Aging</th>
                <th className="whitespace-nowrap px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">{tr('Sparepart Ditunggu', 'Waiting Part')}</th>
                <th className="px-3 py-2.5">{tr('Tindak Lanjut', 'Follow Up')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {backlogPending.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-7 text-center text-xs text-[#64748B]">
                    {tr('Tidak ada Backlog SPK (Open / Pending Part) pada akhir periode terpilih.', 'No Open / Pending Part SPK backlog at the end of selected period.')}
                  </td>
                </tr>
              ) : (
                backlogPending.map((row, idx) => (
                  <tr key={row.id_spk} className="align-top transition-colors hover:bg-slate-50/80">
                    <td className="px-3 py-2.5 text-center font-semibold tabular-nums text-[#64748B]">{idx + 1}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenSpk(String(row.no_spk), row.equipment)}
                        className="font-extrabold tabular-nums text-[#0284C7] hover:underline"
                      >
                        #{row.no_spk}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[#334155]">
                      {fmtDayMonth(row.tanggal, lang)} {row.jam_kejadian}
                    </td>
                    <td className="px-3 py-2.5 font-extrabold text-[#0F172A]">{row.equipment}</td>
                    <td className="px-3 py-2.5 text-[#334155]">{row.sub_equipment}</td>
                    <td className="max-w-[200px] px-3 py-2.5 text-[#0F172A]">{row.masalah}</td>
                    <td className="px-2.5 py-2.5 text-center font-bold text-[#334155]">{row.shift}</td>
                    <td className="px-3 py-2.5 font-semibold text-[#0F172A]">{row.teknisi}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{renderAgingBadge(row)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{renderStatusPill(row.status_at_period_end)}</td>
                    <td className="max-w-[180px] px-3 py-2.5 text-[#334155]">{row.waiting_part}</td>
                    <td className="max-w-[200px] px-3 py-2.5 text-[#334155]">{row.follow_up}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Backlog Cards (sesuai referensi mobile screen 2) */}
        <div className="divide-y divide-[#E2E8F0] md:hidden">
          {backlogPending.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#64748B]">
              {tr('Tidak ada Backlog SPK pada akhir periode terpilih.', 'No SPK backlog at the end of selected period.')}
            </p>
          ) : (
            backlogPending.map((row) => {
              const exp = Boolean(expandedBacklogIds[row.id_spk]);
              return (
                <div key={row.id_spk} className="space-y-2 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenSpk(String(row.no_spk), row.equipment)}
                      className="text-left text-[14.5px] font-extrabold text-[#0F172A]"
                    >
                      <span className="text-[#0284C7]">#{row.no_spk}</span> · {row.equipment}
                    </button>
                    {renderStatusPill(row.status_at_period_end)}
                  </div>
                  <p className="text-[13px] text-[#334155]">{row.masalah}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-[12px] text-[#475569]">
                    <span className="flex items-center gap-1.5">
                      <span>👤 {row.teknisi}</span>
                      <span>·</span>
                      {renderAgingBadge(row)}
                    </span>
                    {row.status_at_period_end === 'PENDING PART' && (
                      <span className="truncate font-semibold text-[#B45309]">📦 {row.waiting_part}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedBacklogIds((m) => ({ ...m, [row.id_spk]: !m[row.id_spk] }))}
                    className="min-h-[36px] text-[12px] font-semibold text-[#0284C7]"
                  >
                    {exp ? tr('Sembunyikan detail ▲', 'Hide details ▲') : tr('Lihat detail & tindak lanjut ▼', 'View details & follow-up ▼')}
                  </button>
                  {exp && (
                    <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-[11.5px] text-[#475569]">
                      <div><strong>Sub Equipment:</strong> {row.sub_equipment}</div>
                      <div><strong>{tr('Kejadian', 'Reported')}:</strong> {row.tanggal} {row.jam_kejadian} ({row.shift})</div>
                      <div><strong>{tr('Tindak Lanjut', 'Follow Up')}:</strong> {row.follow_up}</div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* IN PROGRESS Terpisah (bila ada) */}
        {backlogInProgress.length > 0 && (
          <div className="border-t border-[#E2E8F0] bg-sky-50/35 px-4 py-3">
            <button
              type="button"
              onClick={() => setShowInProgress((v) => !v)}
              className="flex w-full items-center justify-between text-left text-[13px] font-bold text-[#0369A1]"
            >
              <span>
                {tr('SPK Sedang Dikerjakan (In Progress — Terpisah dari Backlog)', 'Work Orders In Progress (Shown Separately)')} ({backlogInProgress.length})
              </span>
              <span>{showInProgress ? '▾' : '▸'}</span>
            </button>
            {showInProgress && (
              <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {backlogInProgress.map((row) => (
                  <div key={row.id_spk} className="rounded-lg border border-sky-200/80 bg-white p-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenSpk(String(row.no_spk), row.equipment)}
                        className="font-extrabold text-[#0F172A] hover:text-[#0284C7]"
                      >
                        #{row.no_spk} · {row.equipment}
                      </button>
                      {renderAgingBadge(row)}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[#475569]">{row.masalah}</p>
                    <p className="mt-1 text-[11px] font-semibold text-[#334155]">
                      PIC: {row.teknisi} · {row.shift}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SECTION 3 — REALISASI PREVENTIVE MAINTENANCE                      */}
      {/* ================================================================= */}
      <div className={`rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-opacity duration-150 ${loading && data ? 'opacity-70' : ''}`}>
        <div className="flex flex-col gap-2.5 border-b border-[#E2E8F0] px-4 py-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[16px] font-extrabold tracking-tight text-[#0F172A]">
              {tr('Realisasi PM', 'PM Realization')}
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-[#334155]">
              {data?.pmRealization.total ?? 0}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={pmSearchInput}
              onChange={(e) => setPmSearchInput(e.target.value)}
              placeholder={tr('Cari mesin, task PM, eksekutor...', 'Search machine, PM task, executor...')}
              className="min-h-[36px] min-w-[200px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12.5px] text-[#0F172A] md:w-[240px] md:flex-initial"
            />
            <select
              aria-label={tr('Baris per halaman PM', 'PM rows per page')}
              value={pmPageSize}
              onChange={(e) => {
                setPmPageSize(Number(e.target.value));
                setPmPage(1);
              }}
              className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[12px] font-semibold text-[#334155]"
            >
              {[10, 15, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n} / {tr('hal', 'pg')}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Desktop PM Table (7 kolom) */}
        <div className="hidden max-h-[460px] overflow-auto md:block">
          <table className="w-full min-w-[860px] border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11.5px] font-bold text-[#334155]">
              <tr>
                <th className="w-11 px-3 py-2.5 text-center">No.</th>
                <th className="whitespace-nowrap px-3 py-2.5">{tr('Tanggal', 'Date')}</th>
                <th className="px-3 py-2.5">Equipment</th>
                <th className="px-3 py-2.5">Task</th>
                <th className="px-3 py-2.5">{tr('Hasil (OK / NG / Angka)', 'Result (OK / NG / Value)')}</th>
                <th className="px-3 py-2.5">{tr('Eksekutor Aktual', 'Actual Executor')}</th>
                <th className="w-32 px-3 py-2.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {pmRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#64748B]">
                    {tr('Tidak ada jadwal PM pada periode dan filter ini.', 'No PM schedules found for this period and filter.')}
                  </td>
                </tr>
              ) : (
                pmRows.map((row, idx) => {
                  const rowNo = (pmPage - 1) * pmPageSize + idx + 1;
                  return (
                    <tr key={row.id_jadwal} className="align-top transition-colors hover:bg-slate-50/80">
                      <td className="px-3 py-2.5 text-center font-semibold tabular-nums text-[#64748B]">{rowNo}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[#334155]">
                        <div>{fmtDayMonth(row.date, lang)}</div>
                        {row.is_carryover_execution && (
                          <span className="mt-0.5 inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0369A1]">
                            {tr('Susulan', 'Carryover')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-extrabold text-[#0F172A]">{row.equipment}</div>
                        <div className="text-[11px] text-[#64748B]">{row.sub_equipment}</div>
                      </td>
                      <td className="max-w-[280px] px-3 py-2.5 text-[#0F172A]">
                        <div>{row.maintenance_task}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDetailPmRow(row)}
                            className="font-semibold text-[#0284C7] hover:underline"
                          >
                            {tr('Detail inspeksi', 'Inspection detail')}
                          </button>
                          {row.is_predictive && row.kode_task && (
                            <button
                              type="button"
                              onClick={() => onOpenTrend(row.kode_task)}
                              className="font-semibold text-[#0D9488] hover:underline"
                            >
                              {tr('Tren prediktif', 'Predictive trend')}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {renderPmResult(row, false)}
                        {row.measurements.length > 1 && (
                          <div className="mt-0.5 text-[10.5px] font-semibold text-[#64748B]">
                            {row.measurements.length} {tr('titik ukur', 'measurement points')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#0F172A]">{row.executor}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold ${
                            row.is_complete
                              ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                              : 'border-slate-200 bg-slate-100 text-[#475569]'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${row.is_complete ? 'bg-[#059669]' : 'bg-[#64748B]'}`} />
                          {row.completion_label}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile PM Cards (sesuai referensi mobile screen 2) */}
        <div className="divide-y divide-[#E2E8F0] md:hidden">
          {pmRows.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#64748B]">
              {tr('Tidak ada realisasi PM pada periode ini.', 'No PM realization in this period.')}
            </p>
          ) : (
            pmRows.map((row) => (
              <div key={row.id_jadwal} className="space-y-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-extrabold text-[#0F172A]">{row.equipment}</p>
                    <p className="text-[12.5px] text-[#475569]">{row.maintenance_task}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold ${
                      row.is_complete
                        ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                        : 'border-slate-200 bg-slate-100 text-[#475569]'
                    }`}
                  >
                    {row.completion_label}
                  </span>
                </div>

                <div>{renderPmResult(row, true)}</div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-[12px] text-[#475569]">
                  <span>
                    📅 {fmtDayMonth(row.date, lang)} · {row.executor}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setDetailPmRow(row)}
                      className="min-h-[36px] font-bold text-[#0284C7]"
                    >
                      {tr('Detail', 'Detail')}
                    </button>
                    {row.is_predictive && row.kode_task && (
                      <button
                        type="button"
                        onClick={() => onOpenTrend(row.kode_task)}
                        className="min-h-[36px] font-bold text-[#0D9488]"
                      >
                        {tr('Tren', 'Trend')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination PM */}
        {(data?.pmRealization.total ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-[12px] text-[#475569]">
            <span className="tabular-nums">
              {tr('Halaman', 'Page')} <strong>{data?.pmRealization.page ?? 1}</strong> /{' '}
              {data?.pmRealization.totalPages ?? 1} · {tr('Total', 'Total')}{' '}
              <strong>{data?.pmRealization.total ?? 0}</strong> PM
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={(data?.pmRealization.page ?? 1) <= 1 || loading}
                onClick={() => setPmPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-3 font-semibold text-[#334155] disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={(data?.pmRealization.page ?? 1) >= (data?.pmRealization.totalPages ?? 1) || loading}
                onClick={() => setPmPage((p) => p + 1)}
                className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-3 font-semibold text-[#334155] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SECTION 4 — GRAFIK DOWNTIME, MTTR & MTBF, DAN AVAILABILITY        */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DowntimeByEquipmentChart
          rows={data?.charts.downtimeByEquipment ?? []}
          unavailable={Boolean(data?.availabilityUnavailable)}
          errorText={data?.availabilityError ?? null}
          lang={lang}
        />
        <MttrMtbfChart
          rows={data?.charts.mttrMtbfByEquipment ?? []}
          unavailable={Boolean(data?.availabilityUnavailable)}
          lang={lang}
        />
      </div>

      <AvailabilityChartsSection
        trend={data?.charts.dailyAvailabilityTrend ?? []}
        byEquipment={data?.charts.availabilityByEquipment ?? []}
        overallPct={availPct}
        targetPct={data?.availabilityTargetPct ?? 95}
        unavailable={Boolean(data?.availabilityUnavailable)}
        errorText={data?.availabilityError ?? null}
        lang={lang}
      />

      {/* ================================================================= */}
      {/* MOBILE GLOBAL FILTER BOTTOM SHEET                                 */}
      {/* ================================================================= */}
      {mobileFilterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-900/50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={tr('Filter Laporan Maintenance', 'Maintenance Report Filters')}
          onClick={() => setMobileFilterOpen(false)}
        >
          <div
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-extrabold text-[#0F172A]">
                {tr('Filter Laporan Maintenance', 'Maintenance Report Filters')}
              </h3>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#64748B]"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 space-y-3.5">
              <div>
                <p className="text-[12px] font-bold text-[#334155]">{tr('Periode Cepat', 'Quick Period')}</p>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {presetOptions.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => selectQuickPreset(opt.key, false)}
                      className={`min-h-[44px] rounded-xl border px-3 text-[12.5px] font-semibold ${
                        draft.preset === opt.key
                          ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
                          : 'border-[#CBD5E1] bg-white text-[#334155]'
                      }`}
                    >
                      {tr(opt.labelId, opt.labelEn)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[12px] font-semibold text-[#334155]">
                  {tr('Dari Tanggal', 'From Date')}
                  <input
                    type="date"
                    value={draft.from}
                    onChange={(e) => setDraft((d) => ({ ...d, preset: 'custom', from: e.target.value }))}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]"
                  />
                </label>
                <label className="text-[12px] font-semibold text-[#334155]">
                  {tr('Sampai Tanggal', 'To Date')}
                  <input
                    type="date"
                    value={draft.to}
                    onChange={(e) => setDraft((d) => ({ ...d, preset: 'custom', to: e.target.value }))}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]"
                  />
                </label>
              </div>

              <label className="block text-[12px] font-semibold text-[#334155]">
                {tr('Equipment / Mesin', 'Equipment')}
                <select
                  value={draft.equipment}
                  onChange={(e) => setDraft((d) => ({ ...d, equipment: e.target.value }))}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]"
                >
                  <option value="">{tr('Semua Mesin', 'All Equipment')}</option>
                  {(data?.options.equipments ?? []).map((eq) => (
                    <option key={eq.equipment} value={eq.equipment}>
                      {eq.equipment}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-[12px] font-semibold text-[#334155]">
                Shift
                <select
                  value={draft.shift}
                  onChange={(e) => setDraft((d) => ({ ...d, shift: e.target.value as FilterDraft['shift'] }))}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#0F172A]"
                >
                  <option value="0">{tr('Semua Shift', 'All Shifts')}</option>
                  <option value="1">Shift 1 (08.00–16.00)</option>
                  <option value="2">Shift 2 (16.00–00.00)</option>
                  <option value="3">Shift 3 (00.00–08.00)</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleResetFilter}
                  className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white text-[13px] font-bold text-[#334155]"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleApplyFilter}
                  className="min-h-[44px] rounded-xl bg-[#0284C7] text-[13px] font-bold text-white"
                >
                  {tr('Terapkan Filter', 'Apply Filters')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL / BOTTOM SHEET EDITOR: NEXT IMPROVEMENT                     */}
      {/* ================================================================= */}
      {editingNiRow && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Next Improvement"
          onClick={() => !niSaving && setEditingNiRow(null)}
        >
          <div
            className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:max-w-lg md:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 md:hidden" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-extrabold text-[#0F172A]">
                  Next Improvement · #{editingNiRow.no_spk}
                </h3>
                <p className="mt-0.5 text-[12px] text-[#64748B]">
                  {editingNiRow.equipment} — {editingNiRow.sub_equipment}
                </p>
              </div>
              <button
                type="button"
                disabled={niSaving}
                onClick={() => setEditingNiRow(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B]"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[12px] text-[#475569]">
              <div><strong>{tr('Masalah', 'Problem')}:</strong> {editingNiRow.masalah}</div>
              <div className="mt-1"><strong>{tr('Corrective Action (tidak ditimpa)', 'Corrective Action (preserved)')}:</strong> {editingNiRow.action}</div>
            </div>

            {niError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-[12px] text-rose-800">
                <p className="font-semibold">{niError}</p>
                {niConflict && (
                  <div className="mt-2 rounded bg-white p-2 text-[11.5px] text-[#334155]">
                    <p>
                      <strong>{tr('Versi terbaru oleh', 'Latest by')} {niConflict.updated_by}:</strong>
                    </p>
                    <p className="mt-0.5">{niConflict.next_improvement || '—'}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNiRow({
                          ...editingNiRow,
                          next_improvement: niConflict.next_improvement,
                          next_improvement_updated_by: niConflict.updated_by,
                          next_improvement_updated_at: niConflict.updated_at,
                          next_improvement_version: niConflict.version,
                        });
                        setNiDraftText(niConflict.next_improvement);
                        setNiConflict(null);
                        setNiError(null);
                      }}
                      className="mt-1.5 rounded bg-[#0284C7] px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      {tr('Muat Versi Terbaru', 'Load Latest Version')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <label className="mt-3 block text-[12px] font-bold text-[#334155]">
              {tr('Rencana Pencegahan / Perbaikan Berkelanjutan', 'Preventive / Continuous Improvement Plan')}
              <textarea
                rows={4}
                maxLength={2000}
                value={niDraftText}
                onChange={(e) => setNiDraftText(e.target.value)}
                placeholder={tr('Contoh: Jadwalkan penggantian seal berkala tiap 3 bulan & tambahkan pengecekan suhu pada PM mingguan.', 'Example: Schedule seal replacement every 3 months & add temperature check to weekly PM.')}
                className="mt-1.5 w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-[13px] text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
              />
            </label>

            {editingNiRow.next_improvement_updated_by && (
              <p className="mt-1 text-[11px] text-[#64748B]">
                {tr('Terakhir diperbarui oleh', 'Last updated by')}{' '}
                <strong>{editingNiRow.next_improvement_updated_by}</strong> ·{' '}
                {fmtDateTimeWib(editingNiRow.next_improvement_updated_at, lang)}
              </p>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={niSaving}
                onClick={() => setEditingNiRow(null)}
                className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-4 text-[13px] font-bold text-[#334155]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={niSaving}
                onClick={saveNextImprovement}
                className="min-h-[44px] rounded-xl bg-[#0284C7] px-5 text-[13px] font-bold text-white disabled:opacity-50"
              >
                {niSaving ? tr('Menyimpan...', 'Saving...') : tr('Simpan', 'Save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL PENGATURAN CETAK PDF (UKURAN KERTAS, ORIENTASI & GRAFIK)    */}
      {/* ================================================================= */}
      {printModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={tr('Pengaturan Cetak PDF', 'PDF Print Settings')}
          onClick={() => !printingPdf && setPrintModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:max-w-md md:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 md:hidden" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-extrabold text-[#0F172A]">
                  {tr('Pengaturan Cetak PDF', 'PDF Print Settings')}
                </h3>
                <p className="mt-0.5 text-[12px] text-[#64748B]">
                  {tr(
                    'Format tabel, ukuran font, dan grafik otomatis menyesuaikan ukuran kertas yang dipilih.',
                    'Table widths, typography, and charts automatically adapt to the selected paper size.'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={printingPdf}
                onClick={() => setPrintModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-[12px] font-bold text-[#334155]">
                  {tr('Ukuran Kertas', 'Paper Size')}
                </label>
                <select
                  value={printPaper}
                  onChange={(e) => setPrintPaper(e.target.value as MaintenancePaperSize)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A]"
                >
                  {(Object.keys(PAPER_META) as MaintenancePaperSize[]).map((k) => (
                    <option key={k} value={k}>
                      {PAPER_META[k].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-[12px] font-bold text-[#334155]">
                  {tr('Orientasi Kertas', 'Orientation')}
                </span>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintOrientation('landscape')}
                    className={`min-h-[42px] rounded-xl border px-3 text-[12.5px] font-bold transition ${
                      printOrientation === 'landscape'
                        ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
                    }`}
                  >
                    Landscape ({tr('Rekomendasi', 'Recommended')})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintOrientation('portrait')}
                    className={`min-h-[42px] rounded-xl border px-3 text-[12.5px] font-bold transition ${
                      printOrientation === 'portrait'
                        ? 'border-[#0284C7] bg-sky-50 text-[#0369A1]'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
                    }`}
                  >
                    Portrait
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-bold text-[#334155]">
                  {tr('Cakupan Grafik Mesin', 'Machine Chart Scope')}
                </label>
                <select
                  value={printChartScope}
                  onChange={(e) => setPrintChartScope(e.target.value as MaintenanceChartScope)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0F172A]"
                >
                  <option value="affected">
                    {tr('Mesin Terdampak + Ringkasan Mesin 100% (Ringkas)', 'Affected Machines + 100% Summary (Compact)')}
                  </option>
                  <option value="all">
                    {tr('Tampilkan Semua Mesin Aktif', 'Show All Active Machines')} ({data?.charts.downtimeByEquipment.length ?? 0})
                  </option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2.5 text-[12.5px] font-semibold text-[#334155]">
                <input
                  type="checkbox"
                  checked={printIncludeSig}
                  onChange={(e) => setPrintIncludeSig(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
                />
                <span>{tr('Sertakan Blok Pengesahan / Tanda Tangan Resmi', 'Include Official Sign-off / Signature Block')}</span>
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={printingPdf}
                onClick={() => setPrintModalOpen(false)}
                className="min-h-[42px] rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-[12.5px] font-bold text-[#475569]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={printingPdf}
                onClick={() => void handlePrintPdf(false)}
                className="min-h-[42px] rounded-xl border border-[#0284C7] bg-sky-50 px-3.5 text-[12.5px] font-bold text-[#0369A1] hover:bg-sky-100 disabled:opacity-50"
              >
                {printingPdf ? tr('Menyiapkan...', 'Preparing...') : tr('Buka Pratinjau', 'Open Preview')}
              </button>
              <button
                type="button"
                disabled={printingPdf}
                onClick={() => void handlePrintPdf(true)}
                className="min-h-[42px] rounded-xl bg-[#0284C7] px-4 text-[12.5px] font-bold text-white hover:bg-[#0369A1] disabled:opacity-50"
              >
                {printingPdf ? tr('Menyiapkan...', 'Preparing...') : tr('Cetak / Simpan PDF', 'Print / Save PDF')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL DETAIL INSPEKSI PM & PENGUKURAN PREDIKTIF                   */}
      {/* ================================================================= */}
      {detailPmRow && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={tr('Detail Inspeksi PM', 'PM Inspection Details')}
          onClick={() => setDetailPmRow(null)}
        >
          <div
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:max-w-xl md:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 md:hidden" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-extrabold text-[#0F172A]">{detailPmRow.equipment}</h3>
                <p className="text-[12px] text-[#64748B]">
                  {detailPmRow.sub_equipment} · {detailPmRow.kode_task} · {detailPmRow.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailPmRow(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B]"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 space-y-2 rounded-xl border border-[#E2E8F0] bg-slate-50/70 p-3 text-[12.5px]">
              <div><strong>Task:</strong> {detailPmRow.maintenance_task}</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span><strong>{tr('Eksekutor', 'Executor')}:</strong> {detailPmRow.executor}</span>
                <span><strong>{tr('Status Pekerjaan', 'Job Status')}:</strong> {detailPmRow.completion_label}</span>
                <span><strong>{tr('Hasil', 'Result')}:</strong> {detailPmRow.result_display}</span>
              </div>
              {detailPmRow.executed_at && (
                <div><strong>{tr('Waktu Eksekusi', 'Executed At')}:</strong> {fmtDateTimeWib(detailPmRow.executed_at, lang)} WIB</div>
              )}
              {detailPmRow.comment && (
                <div><strong>{tr('Catatan', 'Notes')}:</strong> {detailPmRow.comment}</div>
              )}
            </div>

            {detailPmRow.measurements.length > 0 && (
              <div className="mt-3">
                <p className="text-[12px] font-bold text-[#0F172A]">
                  {tr('Detail Titik Pengukuran Prediktif', 'Predictive Measurement Points')} ({detailPmRow.measurements.length})
                </p>
                <div className="mt-2 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
                  {detailPmRow.measurements.map((m, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]">
                      <div className="min-w-0">
                        <p className="font-bold text-[#0F172A]">{m.point_name}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {m.parameter}
                          {m.batas_min !== null ? ` · Min: ${m.batas_min} ${m.unit}` : ''}
                          {m.batas_warning !== null ? ` · Warn: ${m.batas_warning}` : ''}
                          {m.batas_max !== null ? ` · Max: ${m.batas_max} ${m.unit}` : ''}
                        </p>
                        {m.is_na && m.na_reason && (
                          <p className="text-[11px] italic text-[#64748B]">{tr('Alasan N/A', 'N/A Reason')}: {m.na_reason}</p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`font-extrabold tabular-nums ${m.eval_status === 'NG' ? 'text-[#DC2626]' : m.eval_status === 'WARNING' ? 'text-[#D97706]' : 'text-[#0F172A]'}`}>
                          {m.is_na ? 'N/A' : m.value !== null ? `${m.value} ${m.unit}`.trim() : '—'}
                        </p>
                        <span className={`text-[10.5px] font-bold ${m.eval_status === 'INFO' ? 'text-[#0284C7]' : 'text-[#64748B]'}`}>
                          {m.eval_status === 'INFO' ? 'Tercatat' : m.eval_status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {detailPmRow.is_predictive && detailPmRow.kode_task && (
                <button
                  type="button"
                  onClick={() => {
                    const kt = detailPmRow.kode_task;
                    setDetailPmRow(null);
                    onOpenTrend(kt);
                  }}
                  className="min-h-[44px] rounded-xl border border-[#0D9488] bg-teal-50 px-4 text-[13px] font-bold text-[#0F766E]"
                >
                  {tr('Buka Grafik Tren Prediktif', 'Open Predictive Trend')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailPmRow(null)}
                className="min-h-[44px] rounded-xl bg-[#0F172A] px-4 text-[13px] font-bold text-white"
              >
                {tr('Tutup', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
