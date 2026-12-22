'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import type { AnalisisSubTab, NavSectionKey } from '@/components/AppShell';
import type { SparepartSubTab } from '@/components/SparepartModule';
import OnDutyTechniciansCard from '@/components/OnDutyTechniciansCard';
import {
  ActionButton,
  AlertCard,
  EmptyState,
  KpiCard,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui';
import {
  formatDurationMinutes,
  formatLocaleDate,
  formatLocaleNumber,
  formatLocaleTimeWib,
  formatPercent,
  resolveOperationalTone,
  safeRatioPercent,
} from '@/lib/designSystem';
import {
  canAccessPurchaseRequest,
  canAccessPurchasingProcess,
  canAccessStockOpname,
  getRoleLabel,
  isCmmsAdmin,
  normalizeRole,
} from '@/lib/roles';

interface ActiveIssueRow {
  id_spk: number;
  no_spk: number;
  equipment: string;
  sub_equipment: string;
  kondisi: string;
  masalah: string;
  status: string;
  teknisi: string | null;
  isStoppedNow: boolean;
  stopAt: string | null;
}

interface AgendaPmRow {
  id_jadwal: number;
  date: string;
  kode_equipment: string;
  equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  responsible_party: string;
  status: string;
}

interface OverviewData {
  today: string;
  assets: {
    totalMachines: number;
    productionMachines: number;
    utilityMachines: number;
    totalSubEquipments: number;
  };
  machineHealth?: {
    running: number;
    stopped: number;
    abnormal: number;
    total: number;
    excluded?: number;
  };
  metrics?: {
    availabilityPct: number | null;
    availabilityUnavailable?: boolean;
    availabilityError?: string | null;
    mttrMinutes: number | null;
    mttrMs?: number | null;
    mtbfMs?: number | null;
    failureCount?: number;
    downMs?: number;
    mtbfHours?: number | null;
    closedSpk30d: number;
  };
  spk: {
    open: number;
    inProgress: number;
    pendingPart: number;
    unassignedOpen: number;
    unassignedActive?: number;
    myActive?: number;
    stoppedNow: number;
  };
  pm: {
    todayTotal: number;
    todayDone: number;
    todayOnTime?: number;
    monthTotal?: number;
    monthDone?: number;
    monthDue?: number;
    monthOnTimeDue?: number;
    completionRatePct?: number | null;
    compliancePct?: number | null;
    nearestDate: string | null;
    agendaDate?: string | null;
  };
  activeIssues?: ActiveIssueRow[];
  myActiveIssues?: ActiveIssueRow[];
  unassignedActiveIssues?: ActiveIssueRow[];
  agendaPm?: AgendaPmRow[];
}

export interface BerandaProcurementCounts {
  prWaitingMgr: number;
  prWaitingPm: number;
  prRejected: number;
  poReady: number;
  opnameDraft: number;
}

export interface BerandaShiftCounts {
  waitingMgr: number;
  waitingPm: number;
  approvedPm: number;
  revision: number;
}

export interface BerandaViewProps {
  userName: string;
  userNickname?: string;
  userRole: string;
  isSystemAdmin?: boolean;
  onNavigate: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onJumpPmDate: (dateStr: string) => void;
  onNavigateSparepart?: (sub: SparepartSubTab) => void;
  onOpenSpkFilter?: (opts: { scope?: 'ALL' | 'UNASSIGNED' | 'MINE'; status?: string }) => void;
  onOpenSpk?: (noSpk: string, equipment: string) => void;
  onOpenQrScanner?: () => void;
  procurementCounts?: BerandaProcurementCounts | null;
  shiftCounts?: BerandaShiftCounts | null;
}

function getActiveShiftLabel(now: Date): string {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(now);
  const hour = Number(hourStr);
  if (hour >= 8 && hour < 16) return 'Shift 1 (08:00–16:00)';
  if (hour >= 16 && hour < 24) return 'Shift 2 (16:00–00:00)';
  return 'Shift 3 (00:00–08:00)';
}

function formatWibHeaderDate(now: Date, lang: 'id' | 'en'): string {
  const dayDate = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(now);
  return `${dayDate} · ${formatLocaleTimeWib(now)}`;
}

function normalizeConditionLabel(issue: ActiveIssueRow, tr: (id: string, en: string) => string) {
  const kd = String(issue.kondisi || '').trim().toUpperCase();
  const st = String(issue.status || '').trim().toUpperCase();
  if (issue.isStoppedNow || kd.includes('STOP') || kd.includes('BREAKDOWN')) {
    return { label: tr('Stop total', 'Full Stop'), tone: 'danger' as const };
  }
  if (st === 'PENDING PART') {
    return { label: tr('Menunggu part', 'Pending Part'), tone: 'info' as const };
  }
  if (kd.includes('ABNORMAL')) {
    return { label: 'Abnormal', tone: 'warning' as const };
  }
  if (kd.includes('MODIF')) {
    return { label: tr('Modifikasi', 'Modification'), tone: 'neutral' as const };
  }
  return { label: issue.kondisi || issue.status || 'Open', tone: resolveOperationalTone(issue.status) };
}

function isAssignedToUser(teknisi: string | null, fullName: string, nickname?: string): boolean {
  if (!teknisi) return false;
  const targets = [fullName, nickname]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (targets.length === 0) return false;
  return teknisi
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .some((name) => targets.includes(name));
}

function MachineHealthDonut({
  running,
  abnormal,
  stopped,
  total,
  labelMachines,
}: {
  running: number;
  abnormal: number;
  stopped: number;
  total: number;
  labelMachines: string;
}) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(total, 1);

  const runLen = total > 0 ? (running / safeTotal) * circumference : 0;
  const abnLen = total > 0 ? (abnormal / safeTotal) * circumference : 0;
  const stopLen = total > 0 ? (stopped / safeTotal) * circumference : 0;

  return (
    <div className="relative mx-auto h-40 w-40 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={labelMachines}>
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="15" />
        {runLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#16A34A"
            strokeWidth="15"
            strokeDasharray={`${runLen} ${circumference}`}
            strokeDashoffset={0}
          />
        )}
        {abnLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#F59E0B"
            strokeWidth="15"
            strokeDasharray={`${abnLen} ${circumference}`}
            strokeDashoffset={-runLen}
          />
        )}
        {stopLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#DC2626"
            strokeWidth="15"
            strokeDasharray={`${stopLen} ${circumference}`}
            strokeDashoffset={-(runLen + abnLen)}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="suqma-kpi-num text-[32px] font-extrabold leading-none tracking-tight text-[#0F172A]">
          {total}
        </span>
        <span className="mt-0.5 text-[12.5px] font-bold text-[#475569]">{labelMachines}</span>
      </div>
    </div>
  );
}

export default function BerandaView({
  userName,
  userNickname,
  userRole,
  isSystemAdmin = false,
  onNavigate,
  onJumpPmDate,
  onNavigateSparepart,
  onOpenSpkFilter,
  onOpenSpk,
  onOpenQrScanner,
  procurementCounts,
  shiftCounts,
}: BerandaViewProps) {
  const { lang, tr } = useAppPreferences();
  const role = normalizeRole(userRole);
  const canAssign = isCmmsAdmin(role);
  const isTechnician = role === 'TEKNISI';
  const showPrQueue = canAccessPurchaseRequest(role, isSystemAdmin);
  const showPoQueue = canAccessPurchasingProcess(role, isSystemAdmin);
  const showOpnameQueue = canAccessStockOpname(role, isSystemAdmin);

  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [nowClock, setNowClock] = useState<Date | null>(null);
  const [techTab, setTechTab] = useState<'MINE' | 'UNASSIGNED'>('MINE');
  const [reloadKey, setReloadKey] = useState(0);
  const [retryingOverview, setRetryingOverview] = useState(false);

  const retryLoadOverview = useCallback(() => {
    setRetryingOverview(true);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/reports?type=overview', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat ringkasan beranda.'))))
      .then((d: OverviewData) => {
        if (!controller.signal.aborted) {
          setData(d);
          setLastUpdated(new Date());
          setError('');
          setRetryingOverview(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Gagal memuat data.');
          setRetryingOverview(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [reloadKey]);

  useEffect(() => {
    const t0 = window.setTimeout(() => setNowClock(new Date()), 0);
    const timer = window.setInterval(() => setNowClock(new Date()), 30000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(timer);
    };
  }, []);

  const openSpkTarget = (opts?: { scope?: 'ALL' | 'UNASSIGNED' | 'MINE'; status?: string }) => {
    if (onOpenSpkFilter && opts) {
      onOpenSpkFilter(opts);
      return;
    }
    onNavigate('spk');
  };

  const openSparepartSub = useCallback(
    (sub: SparepartSubTab) => {
      if (onNavigateSparepart) {
        onNavigateSparepart(sub);
      } else {
        onNavigate('sparepart');
      }
    },
    [onNavigate, onNavigateSparepart]
  );

  const activeIssues = useMemo(() => data?.activeIssues || [], [data?.activeIssues]);

  const prioritizedSpks = useMemo(() => {
    return [...activeIssues].sort((a, b) => {
      const aStop = a.isStoppedNow || String(a.kondisi || '').toUpperCase().includes('STOP') ? 0 : 1;
      const bStop = b.isStoppedNow || String(b.kondisi || '').toUpperCase().includes('STOP') ? 0 : 1;
      if (aStop !== bStop) return aStop - bStop;

      const aUnassigned = !String(a.teknisi || '').trim() ? 0 : 1;
      const bUnassigned = !String(b.teknisi || '').trim() ? 0 : 1;
      if (aUnassigned !== bUnassigned) return aUnassigned - bUnassigned;

      return b.id_spk - a.id_spk;
    });
  }, [activeIssues]);

  const serverMyActiveIssues = data?.myActiveIssues;
  const serverUnassignedActiveIssues = data?.unassignedActiveIssues;
  const pmData = data?.pm;

  const myTechTasks = useMemo(
    () => (serverMyActiveIssues ? serverMyActiveIssues : prioritizedSpks.filter((s) => isAssignedToUser(s.teknisi, userName, userNickname))),
    [serverMyActiveIssues, prioritizedSpks, userName, userNickname]
  );

  const unassignedTasks = useMemo(
    () => (serverUnassignedActiveIssues ? serverUnassignedActiveIssues : prioritizedSpks.filter((s) => !String(s.teknisi || '').trim())),
    [serverUnassignedActiveIssues, prioritizedSpks]
  );

  const myTechCount = data?.spk?.myActive ?? myTechTasks.length;
  const unassignedCount = data?.spk?.unassignedActive ?? data?.spk?.unassignedOpen ?? unassignedTasks.length;

  const topStoppedIssue = useMemo(
    () =>
      prioritizedSpks.find(
        (s) => s.isStoppedNow || String(s.kondisi || '').toUpperCase().includes('STOP')
      ) || null,
    [prioritizedSpks]
  );

  const health = useMemo(() => {
    const total = data?.machineHealth?.total ?? data?.assets?.totalMachines ?? 0;
    const stopped = data?.machineHealth?.stopped ?? data?.spk?.stoppedNow ?? 0;
    const abnormal = data?.machineHealth?.abnormal ?? 0;
    const running =
      data?.machineHealth?.running ?? Math.max(0, total - stopped - abnormal);
    return { total, running, abnormal, stopped };
  }, [data]);

  const activeSpkTotal =
    (data?.spk?.open ?? 0) + (data?.spk?.inProgress ?? 0) + (data?.spk?.pendingPart ?? 0);

  const pmComplianceText = useMemo(() => {
    if (typeof pmData?.compliancePct === "number") return formatPercent(pmData.compliancePct, lang, 1);
    if (pmData && "compliancePct" in pmData) return "—";
    const monthTotal = pmData?.monthTotal ?? 0;
    const monthDone = pmData?.monthDone ?? 0;
    if (monthTotal > 0) return safeRatioPercent(monthDone, monthTotal, lang, 1, '—');
    const todayTotal = pmData?.todayTotal ?? 0;
    const todayDone = pmData?.todayDone ?? 0;
    if (todayTotal > 0) return safeRatioPercent(todayDone, todayTotal, lang, 1, '—');
    return '—';
  }, [pmData, lang]);

  const pmSubtitle = useMemo(() => {
    const compPct = pmData?.completionRatePct;
    const dueCount = pmData?.monthDue ?? 0;
    const agendaDate = pmData?.agendaDate || pmData?.nearestDate;
    if (typeof compPct === "number") {
      const compLabel = `${tr('Realisasi', 'Completion')} ${formatPercent(compPct, lang, 1)}`;
      if (dueCount === 0) return `${compLabel} · ${tr('Belum jatuh tempo', 'No due tasks yet')}`;
      return agendaDate ? `${compLabel} · ${tr('Jadwal', 'Next')} ${formatLocaleDate(agendaDate, lang)}` : compLabel;
    }
    if (agendaDate) return `${tr('Jadwal berikutnya', 'Next schedule')} ${formatLocaleDate(agendaDate, lang)}`;
    return tr('Belum ada jadwal PM terdekat', 'No upcoming PM schedule');
  }, [pmData, lang, tr]);

  const agendaPmList = useMemo(() => (data?.agendaPm || []).slice(0, 5), [data?.agendaPm]);

  const procurementQueueItems = useMemo(() => {
    const items: Array<{
      id: string;
      label: string;
      count: number;
      tone: 'warning' | 'info' | 'danger';
      onClick: () => void;
    }> = [];

    if (showPrQueue && procurementCounts) {
      if (procurementCounts.prWaitingMgr > 0 || role === 'MGR_MAINTENANCE' || role === 'ADMIN') {
        items.push({
          id: 'pr-mgr',
          label: tr('Pemeriksaan Manager (PP)', 'Manager Check (PR)'),
          count: procurementCounts.prWaitingMgr,
          tone: 'warning',
          onClick: () => openSparepartSub('PR'),
        });
      }
      items.push({
        id: 'pr-pm',
        label: tr('Persetujuan Plant Manager', 'Plant Manager Approval'),
        count: procurementCounts.prWaitingPm,
        tone: 'warning',
        onClick: () => openSparepartSub('PR'),
      });
      if (procurementCounts.prRejected > 0) {
        items.push({
          id: 'pr-rej',
          label: tr('PP Ditolak / Revisi', 'PR Rejected / Revision'),
          count: procurementCounts.prRejected,
          tone: 'danger',
          onClick: () => openSparepartSub('PR'),
        });
      }
    }

    if (showPoQueue && procurementCounts) {
      items.push({
        id: 'po-ready',
        label: tr('Siap dibuat PO', 'Ready for PO'),
        count: procurementCounts.poReady,
        tone: 'info',
        onClick: () => openSparepartSub('PO'),
      });
    }

    if (showOpnameQueue && procurementCounts && procurementCounts.opnameDraft > 0) {
      items.push({
        id: 'opname-draft',
        label: tr('Draf Stock Opname', 'Draft Stock Opname'),
        count: procurementCounts.opnameDraft,
        tone: 'warning',
        onClick: () => openSparepartSub('OPNAME'),
      });
    }

    if (shiftCounts && role !== 'TEKNISI' && role !== 'PURCHASING' && role !== 'VIEWER') {
      const pendingShift =
        role === 'PLANT_MANAGER'
          ? shiftCounts.waitingPm
          : role === 'STAFF_SUPERVISOR'
            ? shiftCounts.revision
            : shiftCounts.waitingMgr;
      if (pendingShift > 0) {
        items.push({
          id: 'shift-approval',
          label: tr('Approval Jadwal Shift', 'Shift Schedule Approval'),
          count: pendingShift,
          tone: 'danger',
          onClick: () => onNavigate('shift'),
        });
      }
    }

    return items;
  }, [
    showPrQueue,
    showPoQueue,
    showOpnameQueue,
    procurementCounts,
    shiftCounts,
    role,
    tr,
    onNavigate,
    openSparepartSub,
  ]);

  if (error && !data) {
    return (
      <EmptyState
        title={tr('Gagal memuat ringkasan beranda', 'Failed to load dashboard overview')}
        description={error}
        action={
          <ActionButton size="sm" onClick={() => window.location.reload()}>
            {tr('Muat Ulang', 'Reload')}
          </ActionButton>
        }
      />
    );
  }

  if (!data) {
    return (
      <div className="space-y-3">
        <LoadingSkeleton variant="kpi" count={4} />
        <LoadingSkeleton variant="kpi" count={4} />
        <LoadingSkeleton variant="card" count={2} />
      </div>
    );
  }

  const runPct = health.total > 0 ? Math.round((health.running / health.total) * 100) : 0;
  const abnPct = health.total > 0 ? Math.round((health.abnormal / health.total) * 100) : 0;
  const stopPct = health.total > 0 ? Math.max(0, 100 - runPct - abnPct) : 0;

  return (
    <div className="space-y-3">
      {/* ================================================================== */}
      {/* MOBILE INTERFACE (< 768px) — ROLE-BASED (TEKNISI vs MANAGER/STAFF) */}
      {/* ================================================================== */}
      <div className="space-y-3 md:hidden">
        {isTechnician ? (
          <>
            {/* MOBILE TECHNICIAN HEADER */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[#0F172A]">
                  {tr('Tugas saya', 'My Tasks')}
                </h1>
                <p className="mt-0.5 text-[12.5px] font-semibold text-[#475569]">
                  {userName} · {getRoleLabel(role)}
                  {nowClock ? ` · ${getActiveShiftLabel(nowClock)}` : ''}
                </p>
              </div>
            </div>

            {/* SEGMENTED TABS: Tugas saya | Tanpa PIC */}
            <div className="grid grid-cols-2 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setTechTab('MINE')}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                  techTab === 'MINE'
                    ? 'bg-[#0369A1] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-slate-50'
                }`}
              >
                {tr('Tugas saya', 'My Tasks')} ({myTechCount})
              </button>
              <button
                type="button"
                onClick={() => setTechTab('UNASSIGNED')}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                  techTab === 'UNASSIGNED'
                    ? 'bg-[#0369A1] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-slate-50'
                }`}
              >
                {tr('Tanpa PIC', 'Unassigned')} ({unassignedCount})
              </button>
            </div>

            {/* VERTICAL WORK ORDER CARDS */}
            {(() => {
              const list = techTab === 'MINE' ? myTechTasks : unassignedTasks;
              if (list.length === 0) {
                return (
                  <EmptyState
                    title={
                      techTab === 'MINE'
                        ? tr('Tidak ada tugas SPK aktif atas nama Anda', 'No active work orders assigned to you')
                        : tr('Semua SPK sudah memiliki teknisi', 'All work orders have an assigned technician')
                    }
                    description={tr(
                      'Gunakan Scan QR mesin atau buka daftar SPK lengkap untuk cek riwayat.',
                      'Use machine QR scan or open the full SPK list to inspect history.'
                    )}
                  />
                );
              }
              return (
                <div className="space-y-3">
                  {list.slice(0, 6).map((wo) => {
                    const cond = normalizeConditionLabel(wo, tr);
                    const isPendingPart = wo.status.toUpperCase() === 'PENDING PART';
                    const isInProgress = wo.status.toUpperCase() === 'IN PROGRESS';
                    const ctaLabel = isPendingPart
                      ? tr('Cek status part', 'Check Part Status')
                      : isInProgress
                        ? tr('Update pekerjaan', 'Update Work')
                        : tr('Mulai pekerjaan', 'Start Work');

                    return (
                      <div
                        key={wo.id_spk}
                        className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-extrabold text-[#0369A1]">
                            #SPK-{wo.no_spk}
                          </span>
                          <StatusBadge label={cond.label} tone={cond.tone} />
                        </div>
                        <p className="mt-1 text-[17px] font-extrabold tracking-tight text-[#0F172A]">
                          {wo.equipment}
                        </p>
                        <p className="mt-0.5 text-[13.5px] font-medium text-[#475569]">{wo.masalah}</p>
                        {wo.stopAt && (
                          <p className="mt-2 flex items-center gap-1.5 text-xs text-[#64748B]">
                            <span>🕒</span>
                            <span>
                              {tr('Dilaporkan', 'Reported')} {formatLocaleDate(wo.stopAt, lang)} ·{' '}
                              {formatLocaleTimeWib(wo.stopAt)}
                            </span>
                          </p>
                        )}
                        <div className="mt-3">
                          <ActionButton
                            fullWidth
                            size="lg"
                            variant={isPendingPart ? 'secondary' : 'primary'}
                            onClick={() =>
                              onOpenSpk
                                ? onOpenSpk(String(wo.no_spk), wo.equipment)
                                : openSpkTarget({ scope: techTab })
                            }
                          >
                            {ctaLabel}
                          </ActionButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* QUICK SCAN QR & PM SHORTCUT */}
            <button
              type="button"
              onClick={() => (onOpenQrScanner ? onOpenQrScanner() : onNavigate('mesin'))}
              className="flex min-h-[54px] w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-left shadow-xs active:scale-[0.99]"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-[#0369A1]">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
                    <path strokeLinecap="round" d="M8 12h8" />
                  </svg>
                </span>
                <span className="text-sm font-bold text-[#0F172A]">
                  {tr('Pindai QR mesin', 'Scan Machine QR')}
                </span>
              </span>
              <span className="text-slate-400">›</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pm')}
              className="flex min-h-[54px] w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-left shadow-xs active:scale-[0.99]"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  ✓
                </span>
                <span>
                  <span className="block text-sm font-bold text-[#0F172A]">
                    {tr('Checklist PM Hari Ini', 'Today PM Checklist')}
                  </span>
                  <span className="block text-xs text-[#64748B]">{pmSubtitle}</span>
                </span>
              </span>
              <span className="text-slate-400">›</span>
            </button>
          </>
        ) : (
          <>
            {/* MOBILE MANAGER / SUPERVISOR / PURCHASING HEADER */}
            <div>
              <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[#0F172A]">
                {tr('Beranda', 'Home')}
              </h1>
              <p className="mt-0.5 text-[12.5px] font-semibold text-[#475569]">
                {userName} · {getRoleLabel(role)}
                {nowClock ? ` · ${getActiveShiftLabel(nowClock)}` : ''}
              </p>
            </div>

            {/* CRITICAL MACHINE BREAKDOWN ALERT CARD */}
            {topStoppedIssue && (
              <div className="rounded-xl border border-rose-200 border-l-4 border-l-[#DC2626] bg-rose-50/90 p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#DC2626]">
                    <span>⛔</span>
                    <span>{tr('MESIN BERHENTI', 'MACHINE STOPPED')}</span>
                  </span>
                  <span className="text-xs font-extrabold text-[#0369A1]">
                    #SPK-{topStoppedIssue.no_spk}
                  </span>
                </div>
                <p className="mt-1.5 text-lg font-extrabold leading-snug text-[#0F172A]">
                  {topStoppedIssue.equipment}
                </p>
                <p className="mt-0.5 text-[13.5px] font-medium text-[#475569]">{topStoppedIssue.masalah}</p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-800">
                    {topStoppedIssue.teknisi?.trim()
                      ? `PIC: ${topStoppedIssue.teknisi}`
                      : tr('Belum ada PIC', 'No PIC assigned')}
                  </span>
                  <ActionButton
                    size="sm"
                    onClick={() =>
                      onOpenSpk
                        ? onOpenSpk(String(topStoppedIssue.no_spk), topStoppedIssue.equipment)
                        : openSpkTarget({ scope: 'UNASSIGNED', status: 'OPEN' })
                    }
                  >
                    {canAssign ? tr('Tugaskan', 'Assign') : tr('Detail', 'Detail')}
                  </ActionButton>
                </div>
              </div>
            )}

            {/* 2x2 KPI GRID */}
            <div className="grid grid-cols-2 gap-2.5">
              <AlertCard
                label={tr('SPK aktif', 'Active WO')}
                value={formatLocaleNumber(activeSpkTotal, lang)}
                tone="info"
                onClick={() => openSpkTarget({ scope: 'ALL', status: 'ALL' })}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                    <rect x="4" y="4" width="16" height="16" rx="2" />
                    <path strokeLinecap="round" d="M8 9h8M8 13h6" />
                  </svg>
                }
              />
              <AlertCard
                label={tr('Tanpa PIC', 'No PIC')}
                value={formatLocaleNumber(data.spk.unassignedOpen, lang)}
                tone="warning"
                onClick={() => openSpkTarget({ scope: 'UNASSIGNED', status: 'OPEN' })}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                    <circle cx="12" cy="8" r="3.5" />
                    <path strokeLinecap="round" d="M5 20a7 7 0 0 1 14 0" />
                  </svg>
                }
              />
              <AlertCard
                label={tr('Mesin abnormal', 'Abnormal')}
                value={formatLocaleNumber(health.abnormal, lang)}
                tone="warning"
                onClick={() => openSpkTarget({ scope: 'ALL', status: 'OPEN' })}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4 3 19h18L12 4Zm0 6v4m0 3h.01" />
                  </svg>
                }
              />
              <AlertCard
                label={tr('Menunggu part', 'Pending Part')}
                value={formatLocaleNumber(data.spk.pendingPart, lang)}
                tone="info"
                onClick={() => openSpkTarget({ scope: 'ALL', status: 'PENDING PART' })}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
                  </svg>
                }
              />
            </div>

            {/* HORIZONTAL STACKED PROGRESS BAR — STATUS MESIN + AVAILABILITY & MTTR */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  {tr('Status mesin', 'Machine Status')}
                </h2>
                <span className="text-xs font-semibold text-[#64748B]">
                  {formatLocaleNumber(health.total, lang)} {tr('mesin', 'machines')}
                </span>
              </div>

              <div className="mt-3 flex h-6 w-full overflow-hidden rounded-lg bg-slate-100 text-[11px] font-bold text-white">
                {runPct > 0 && (
                  <div
                    style={{ width: `${runPct}%` }}
                    className="flex items-center justify-center bg-emerald-600"
                  >
                    {runPct >= 14 ? `${runPct}%` : ''}
                  </div>
                )}
                {abnPct > 0 && (
                  <div
                    style={{ width: `${abnPct}%` }}
                    className="flex items-center justify-center bg-amber-500"
                  >
                    {abnPct >= 14 ? `${abnPct}%` : ''}
                  </div>
                )}
                {stopPct > 0 && (
                  <div
                    style={{ width: `${stopPct}%` }}
                    className="flex items-center justify-center bg-[#DC2626]"
                  >
                    {stopPct >= 12 ? `${stopPct}%` : ''}
                  </div>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  {health.running} {tr('Beroperasi', 'Running')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  {health.abnormal} Abnormal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
                  {health.stopped} Stop
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-2 divide-x divide-[#E2E8F0] border-t border-[#E2E8F0] pt-3">
                <button
                  type="button"
                  onClick={() => onNavigate('analisis', 'AVAILABILITY')}
                  className="pr-3 text-left"
                >
                  <p className="text-xs text-[#64748B]">Availability</p>
                  {data.metrics?.availabilityUnavailable ? (
                    <p className="mt-0.5 text-sm font-extrabold text-[#B45309]">
                      {tr('Data tidak tersedia', 'Data unavailable')}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xl font-extrabold text-[#059669]">
                      {formatPercent(data.metrics?.availabilityPct, lang, 1, '—')}
                    </p>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('analisis', 'AVAILABILITY')}
                  className="pl-3 text-left"
                >
                  <p className="text-xs text-[#64748B]">MTTR</p>
                  <p className="mt-0.5 text-xl font-extrabold text-[#0F172A]">
                    {formatDurationMinutes(data.metrics?.mttrMinutes, lang, { compact: true })}
                  </p>
                </button>
              </div>
            </div>

            {data.metrics?.availabilityUnavailable && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="min-w-0">
                  <p className="font-bold">
                    {tr('Data tidak tersedia — Availability', 'Data unavailable — Availability')}
                  </p>
                  <p className="text-[11px] text-amber-800">
                    {data.metrics.availabilityError ||
                      tr('Gagal mengambil data downtime mesin.', 'Failed to fetch machine downtime data.')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={retryingOverview}
                  onClick={retryLoadOverview}
                  className="shrink-0 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  {retryingOverview ? tr('Memuat...', 'Retrying...') : tr('Coba lagi', 'Retry')}
                </button>
              </div>
            )}

            {/* QUICK ACTIONS: Buat SPK & Jadwal Shift */}
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href="/spk"
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#0369A1] shadow-xs active:scale-[0.99]"
              >
                <span>＋</span>
                <span>{tr('Buat SPK', 'Create SPK')}</span>
              </Link>
              <button
                type="button"
                onClick={() => onNavigate('shift')}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#0369A1] shadow-xs active:scale-[0.99]"
              >
                <span>📅</span>
                <span>{tr('Jadwal shift', 'Shift Schedule')}</span>
              </button>
            </div>

            {/* PENDING APPROVAL & PROCUREMENT QUEUE (Mobile) */}
            {procurementQueueItems.length > 0 && (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  {tr('Antrean Pengadaan & Approval', 'Procurement & Approvals')}
                </h2>
                <div className="mt-2.5 divide-y divide-[#E2E8F0]">
                  {procurementQueueItems.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={q.onClick}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 py-2 text-left text-xs"
                    >
                      <span className="font-semibold text-[#0F172A]">{q.label}</span>
                      <StatusBadge label={String(q.count)} tone={q.tone} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <OnDutyTechniciansCard onOpenSchedule={() => onNavigate('shift')} />
          </>
        )}
      </div>

      {/* ================================================================== */}
      {/* DESKTOP & TABLET ENTERPRISE CONTROL CENTER (>= 768px)              */}
      {/* ================================================================== */}
      <div className="hidden space-y-3 md:block">
        {/* HEADER */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[#0F172A] lg:text-[26px]">
              {tr('Ringkasan Maintenance', 'Maintenance Overview')}
            </h1>
            <p className="mt-0.5 text-[12.5px] font-semibold text-[#475569]">
              {nowClock ? formatWibHeaderDate(nowClock, lang) : formatLocaleDate(data.today, lang)}
              {nowClock ? ` · ${getActiveShiftLabel(nowClock)}` : ''}
              {lastUpdated
                ? ` · ${tr('Diperbarui', 'Updated')} ${formatLocaleTimeWib(lastUpdated)}`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              variant="secondary"
              size="md"
              onClick={() => onNavigate('shift')}
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 text-[#0369A1]">
                  <rect x="3" y="4" width="18" height="17" rx="2" />
                  <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
                </svg>
              }
            >
              {tr('Jadwal Shift', 'Shift Schedule')}
            </ActionButton>

            {onOpenQrScanner && (
              <ActionButton
                variant="secondary"
                size="md"
                onClick={onOpenQrScanner}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4 text-[#0369A1]">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
                  </svg>
                }
              >
                {tr('Scan QR', 'Scan QR')}
              </ActionButton>
            )}

            <Link
              href="/spk"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0369A1] px-4 py-1.5 text-[13px] font-bold tracking-tight text-white shadow-xs transition hover:bg-[#075985]"
            >
              <span>＋</span>
              <span>{tr('Buat SPK', 'Create SPK')}</span>
            </Link>
          </div>
        </div>

        {/* ROW 1 — CRITICAL ATTENTION (4 Compact Actionable Alert Cards) */}
        <section aria-label={tr('Perhatian Kritis', 'Critical Attention')} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <AlertCard
            label={tr('Mesin berhenti', 'Machines stopped')}
            value={formatLocaleNumber(health.stopped, lang)}
            tone="danger"
            onClick={() => openSpkTarget({ scope: 'ALL', status: 'OPEN' })}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
                <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
              </svg>
            }
          />
          <AlertCard
            label={tr('Mesin abnormal', 'Abnormal machines')}
            value={formatLocaleNumber(health.abnormal, lang)}
            tone="warning"
            onClick={() => openSpkTarget({ scope: 'ALL', status: 'OPEN' })}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4 3 19h18L12 4Zm0 6v4m0 3h.01" />
              </svg>
            }
          />
          <AlertCard
            label={tr('SPK tanpa PIC', 'Unassigned SPK')}
            value={formatLocaleNumber(data.spk.unassignedOpen, lang)}
            tone="warning"
            onClick={() => openSpkTarget({ scope: 'UNASSIGNED', status: 'OPEN' })}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
                <circle cx="12" cy="8" r="3.5" />
                <path strokeLinecap="round" d="M5 20a7 7 0 0 1 14 0" />
              </svg>
            }
          />
          <AlertCard
            label={tr('Menunggu part', 'Waiting for parts')}
            value={formatLocaleNumber(data.spk.pendingPart, lang)}
            tone="info"
            onClick={() => openSpkTarget({ scope: 'ALL', status: 'PENDING PART' })}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
              </svg>
            }
          />
        </section>

        {data.metrics?.availabilityUnavailable && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
          >
            <div>
              <p className="font-bold">
                {tr('Status Availability: Data tidak tersedia', 'Availability status: Data unavailable')}
              </p>
              <p className="mt-0.5 text-amber-800">
                {data.metrics.availabilityError ||
                  tr('Pengambilan data downtime gagal. Angka Availability tidak ditampilkan agar tidak menyesatkan.', 'Failed to fetch downtime data. Availability is withheld.')}
              </p>
            </div>
            <button
              type="button"
              disabled={retryingOverview}
              onClick={retryLoadOverview}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {retryingOverview ? tr('Memuat ulang...', 'Retrying...') : tr('Coba lagi', 'Retry')}
            </button>
          </div>
        )}

        {/* ROW 2 — MAIN KPI (Availability, SPK Aktif, MTTR, Kepatuhan PM) */}
        <section aria-label={tr('KPI Utama', 'Main KPIs')} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <KpiCard
            title="Availability"
            value={
              data.metrics?.availabilityUnavailable
                ? tr('Data tidak tersedia', 'Data unavailable')
                : formatPercent(data.metrics?.availabilityPct, lang, 1, '—')
            }
            valueTone={data.metrics?.availabilityUnavailable ? undefined : 'success'}
            subtitle={
              data.metrics?.availabilityUnavailable
                ? data.metrics.availabilityError || tr('Pengambilan data downtime gagal', 'Downtime fetch failed')
                : tr('30 hari terakhir', 'Last 30 days')
            }
            onClick={
              data.metrics?.availabilityUnavailable
                ? retryLoadOverview
                : () => onNavigate('analisis', 'AVAILABILITY')
            }
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5-6 4 12 2.5-6H21" />
              </svg>
            }
          />
          <KpiCard
            title={tr('SPK aktif', 'Active SPK')}
            value={formatLocaleNumber(activeSpkTotal, lang)}
            subtitle={`${data.spk.open + data.spk.inProgress} ${tr('terbuka', 'open')} · ${data.spk.pendingPart} ${tr('menunggu part', 'pending part')}`}
            onClick={() => openSpkTarget({ scope: 'ALL', status: 'ALL' })}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <rect x="5" y="4" width="14" height="17" rx="2" />
                <path strokeLinecap="round" d="M9 4V3h6v1" />
              </svg>
            }
          />
          <KpiCard
            title="MTTR"
            value={formatDurationMinutes(data.metrics?.mttrMinutes, lang, { compact: true })}
            subtitle={
              typeof data.metrics?.failureCount === 'number'
                ? data.metrics.failureCount > 0
                  ? `${formatLocaleNumber(data.metrics.failureCount, lang)} ${tr('kejadian breakdown (30 hari)', 'breakdowns (30d)')}`
                  : tr('Belum ada breakdown (30 hari)', 'No breakdowns (30d)')
                : data.metrics?.closedSpk30d
                  ? `${formatLocaleNumber(data.metrics.closedSpk30d, lang)} ${tr('SPK selesai', 'closed SPK')}`
                  : tr('Belum ada data breakdown (30 hari)', 'No breakdown data (30d)')
            }
            onClick={() => onNavigate('analisis', 'AVAILABILITY')}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <circle cx="12" cy="13" r="8" />
                <path strokeLinecap="round" d="M12 9v4l2.5 1.5M9 2h6" />
              </svg>
            }
          />
          <KpiCard
            title={tr('Kepatuhan PM', 'PM Compliance')}
            value={pmComplianceText}
            subtitle={pmSubtitle}
            onClick={() => {
              const target = data.pm.agendaDate || data.pm.nearestDate;
              if (target) onJumpPmDate(target);
              else onNavigate('pm');
            }}
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
              </svg>
            }
          />
        </section>

        {/* ROW 3 — OPERATIONAL MONITORING (SPK Prioritas 68% + Status Mesin 32%) */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left 8 cols (~67%): SPK Prioritas */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-2.5">
              <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#0F172A]">
                {tr('SPK prioritas', 'Priority Work Orders')}
              </h2>
              <button
                type="button"
                onClick={() => openSpkTarget({ scope: 'ALL', status: 'ALL' })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0369A1] hover:text-[#075985]"
              >
                <span>{tr('Lihat semua', 'View all')}</span>
                <span>→</span>
              </button>
            </div>

            {prioritizedSpks.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title={tr('Tidak ada SPK aktif saat ini', 'No active work orders right now')}
                  description={tr(
                    'Seluruh mesin dalam kondisi normal atau pekerjaan sudah selesai.',
                    'All machines are running normally or work orders are closed.'
                  )}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-left text-[13px]">
                  <thead className="border-b border-[#E2E8F0] bg-slate-50/70">
                    <tr>
                      <th className="whitespace-nowrap px-3.5 py-2 text-[12.5px] font-bold tracking-tight text-[#334155]">
                        {tr('No. SPK', 'WO No.')}
                      </th>
                      <th className="px-3.5 py-2 text-[12.5px] font-bold tracking-tight text-[#334155]">
                        {tr('Mesin / Keluhan', 'Equipment / Issue')}
                      </th>
                      <th className="whitespace-nowrap px-3 py-2 text-[12.5px] font-bold tracking-tight text-[#334155]">
                        {tr('Kondisi', 'Condition')}
                      </th>
                      <th className="whitespace-nowrap px-3 py-2 text-[12.5px] font-bold tracking-tight text-[#334155]">
                        PIC
                      </th>
                      <th className="whitespace-nowrap px-3.5 py-2 text-right text-[12.5px] font-bold tracking-tight text-[#334155]">
                        {tr('Aksi', 'Action')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {prioritizedSpks.slice(0, 6).map((wo) => {
                      const cond = normalizeConditionLabel(wo, tr);
                      const isCriticalRow = cond.tone === 'danger';
                      const hasPic = Boolean(String(wo.teknisi || '').trim());
                      return (
                        <tr
                          key={wo.id_spk}
                          className={`transition-colors ${
                            isCriticalRow ? 'bg-rose-50/65 hover:bg-rose-50' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="whitespace-nowrap px-3.5 py-2 font-extrabold tracking-tight text-[#0369A1]">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSpk
                                  ? onOpenSpk(String(wo.no_spk), wo.equipment)
                                  : openSpkTarget({ scope: 'ALL' })
                              }
                              className="hover:underline"
                            >
                              #SPK-{wo.no_spk}
                            </button>
                          </td>
                          <td className="max-w-[300px] px-3.5 py-2">
                            <p className="truncate text-[13.5px] font-extrabold tracking-tight text-[#0F172A]">{wo.equipment}</p>
                            <p className="truncate text-[12px] font-medium text-[#475569]">{wo.masalah}</p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <StatusBadge label={cond.label} tone={cond.tone} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {hasPic ? (
                              <span className="text-xs font-semibold text-[#0F172A]">{wo.teknisi}</span>
                            ) : (
                              <StatusBadge label={tr('Belum ada', 'Unassigned')} tone="warning" />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSpk
                                  ? onOpenSpk(String(wo.no_spk), wo.equipment)
                                  : openSpkTarget({ scope: hasPic ? 'ALL' : 'UNASSIGNED' })
                              }
                              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                                isCriticalRow
                                  ? 'bg-[#0369A1] text-white hover:bg-[#075985]'
                                  : 'border border-sky-300 bg-white text-[#0369A1] hover:bg-sky-50'
                              }`}
                            >
                              {canAssign && !hasPic
                                ? tr('Tugaskan', 'Assign')
                                : tr('Buka', 'Open')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right 4 cols (~33%): Status Mesin Donut */}
          <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#0F172A]">
                {tr('Status mesin', 'Machine Status')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('mesin')}
                className="text-xs font-semibold text-[#0369A1] hover:underline"
              >
                {tr('Detail aset', 'Assets')}
              </button>
            </div>

            <div className="my-3">
              <MachineHealthDonut
                running={health.running}
                abnormal={health.abnormal}
                stopped={health.stopped}
                total={health.total}
                labelMachines={tr('Mesin', 'Machines')}
              />
            </div>

            <div className="space-y-1.5 border-t border-[#E2E8F0] pt-2.5 text-[13px] font-semibold">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[#475569]">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  <span>{tr('Beroperasi', 'Running')}</span>
                </span>
                <span className="font-extrabold tabular-nums text-[#0F172A]">
                  {formatLocaleNumber(health.running, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[#475569]">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  <span>Abnormal</span>
                </span>
                <span className="font-extrabold tabular-nums text-[#0F172A]">
                  {formatLocaleNumber(health.abnormal, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[#475569]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
                  <span>{tr('Berhenti', 'Stopped')}</span>
                </span>
                <span className="font-extrabold tabular-nums text-[#0F172A]">
                  {formatLocaleNumber(health.stopped, lang)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ROW 4 — MANAGEMENT MONITORING (Agenda PM + Antrean Pengadaan / Approval) */}
        <section className={`grid grid-cols-1 gap-3 ${procurementQueueItems.length > 0 ? 'lg:grid-cols-12' : ''}`}>
          <div
            className={`rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
              procurementQueueItems.length > 0 ? 'lg:col-span-7' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-3">
              <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#0F172A]">
                {tr('Agenda PM', 'PM Agenda')}
              </h2>
              <button
                type="button"
                onClick={() => {
                  const target = data.pm.agendaDate || data.pm.nearestDate;
                  if (target) onJumpPmDate(target);
                  else onNavigate('pm');
                }}
                className="text-xs font-semibold text-[#475569] hover:text-[#0369A1]"
              >
                {data.pm.agendaDate || data.pm.nearestDate
                  ? formatLocaleDate(data.pm.agendaDate || data.pm.nearestDate, lang)
                  : tr('Buka PM →', 'Open PM →')}
              </button>
            </div>

            {agendaPmList.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-4 text-xs text-[#64748B]">
                {tr('Tidak ada jadwal PM terbuka pada periode terdekat.', 'No open PM tasks scheduled soon.')}
              </p>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {agendaPmList.map((pm) => (
                  <button
                    key={pm.id_jadwal}
                    type="button"
                    onClick={() => onJumpPmDate(pm.date)}
                    className="grid w-full grid-cols-12 items-center gap-2 py-2 text-left text-[13px] transition hover:bg-slate-50"
                  >
                    <span className="col-span-4 truncate text-[13.5px] font-extrabold tracking-tight text-[#0F172A]">
                      {pm.equipment}
                    </span>
                    <span className="col-span-6 truncate text-[12px] font-medium text-[#475569]">
                      {pm.maintenance_task || pm.sub_equipment}
                    </span>
                    <span className="col-span-2 truncate text-right text-xs font-medium text-[#64748B]">
                      {pm.responsible_party || '—'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {procurementQueueItems.length > 0 && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
              <div className="flex items-center justify-between pb-3">
                <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#0F172A]">
                  {tr('Antrean pengadaan', 'Procurement Queue')}
                </h2>
              </div>
              <div className="divide-y divide-[#E2E8F0]">
                {procurementQueueItems.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={q.onClick}
                    className="flex w-full items-center justify-between gap-3 py-2 text-left text-[13px] transition hover:bg-slate-50"
                  >
                    <span className="font-semibold text-[#0F172A]">{q.label}</span>
                    <StatusBadge label={formatLocaleNumber(q.count, lang)} tone={q.tone} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* ROW 5 — ADDITIONAL INFORMATION (Technician On Duty) */}
        <section aria-label={tr('Personel Bertugas', 'Technicians On Duty')}>
          <OnDutyTechniciansCard onOpenSchedule={() => onNavigate('shift')} />
        </section>
      </div>
    </div>
  );
}
