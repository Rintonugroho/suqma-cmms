'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getRoleLabel } from '@/lib/roles';
import type { AnalisisSubTab, NavSectionKey } from '@/components/AppShell';
import OnDutyTechniciansCard from '@/components/OnDutyTechniciansCard';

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
  };
  metrics?: {
    availabilityPct: number | null;
    mttrMinutes: number | null;
    closedSpk30d: number;
  };
  spk: {
    open: number;
    inProgress: number;
    pendingPart: number;
    unassignedOpen: number;
    stoppedNow: number;
  };
  pm: {
    todayTotal: number;
    todayDone: number;
    monthTotal?: number;
    monthDone?: number;
    nearestDate: string | null;
    agendaDate?: string | null;
  };
  activeIssues?: ActiveIssueRow[];
  agendaPm?: AgendaPmRow[];
}

function MachineDonut({
  running,
  stopped,
  abnormal,
  total,
  compact = false,
}: {
  running: number;
  stopped: number;
  abnormal: number;
  total: number;
  compact?: boolean;
}) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(total, 1);

  const runLen = total > 0 ? (running / safeTotal) * circumference : 0;
  const stopLen = total > 0 ? (stopped / safeTotal) * circumference : 0;
  const abnLen = total > 0 ? (abnormal / safeTotal) * circumference : 0;

  return (
    <div className={`relative shrink-0 ${compact ? 'h-24 w-24' : 'h-44 w-44'}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label="Kondisi Mesin Real-Time">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#e2e8f0" strokeWidth={compact ? 18 : 16} />
        {runLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#22c55e"
            strokeWidth={compact ? 18 : 16}
            strokeDasharray={`${runLen} ${circumference}`}
            strokeDashoffset={0}
          />
        )}
        {stopLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#ef4444"
            strokeWidth={compact ? 18 : 16}
            strokeDasharray={`${stopLen} ${circumference}`}
            strokeDashoffset={-runLen}
          />
        )}
        {abnLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={compact ? 18 : 16}
            strokeDasharray={`${abnLen} ${circumference}`}
            strokeDashoffset={-(runLen + stopLen)}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={`${compact ? 'text-lg' : 'text-3xl'} font-extrabold leading-none tabular-nums text-slate-900`}>
          {running}
        </span>
        <span className={`${compact ? 'text-[9px]' : 'text-xs'} mt-0.5 font-semibold text-slate-500`}>
          Running
        </span>
      </div>
    </div>
  );
}

function issueStatusPill(issue: ActiveIssueRow): { label: string; cls: string } {
  const st = issue.status.trim().toUpperCase();
  const kd = issue.kondisi.trim().toUpperCase();
  if (issue.isStoppedNow || kd.includes('BREAKDOWN')) {
    return { label: 'STOP TOTAL', cls: 'bg-rose-100 text-rose-700 border-rose-200' };
  }
  if (st === 'PENDING PART') {
    return { label: 'PENDING PART', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
  }
  if (kd.includes('ABNORMAL')) {
    return { label: 'ABNORMAL', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
  }
  if (st === 'IN PROGRESS') {
    return { label: 'IN PROGRESS', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
  }
  return { label: 'OPEN', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
}

function formatDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${Number(parts[2])} ${months[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
}

function formatMttr(mins: number | null | undefined): string {
  if (mins == null || mins <= 0) return '—';
  if (mins < 60) return `${mins} mnt`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}j ${m}m` : `${h} jam`;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export default function BerandaView({
  userName,
  userRole,
  onNavigate,
  onJumpPmDate,
}: {
  userName: string;
  userRole: string;
  onNavigate: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onJumpPmDate: (dateStr: string) => void;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const { tr } = useAppPreferences();
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/reports?type=overview', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat ringkasan beranda.'))))
      .then((d: OverviewData) => {
        if (!controller.signal.aborted) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Gagal memuat ringkasan.');
        }
      });
    return () => controller.abort();
  }, []);

  const totalSpkAktif = data ? data.spk.open + data.spk.inProgress + data.spk.pendingPart : 0;
  const health = data?.machineHealth ?? {
    running: Math.max(0, (data?.assets.totalMachines ?? 0) - (data?.spk.stoppedNow ?? 0)),
    stopped: data?.spk.stoppedNow ?? 0,
    abnormal: 0,
    total: data?.assets.totalMachines ?? 0,
  };
  const availPct = data?.metrics?.availabilityPct;
  const mttrMin = data?.metrics?.mttrMinutes;
  const pmTodayTotal = data?.pm.todayTotal ?? 0;
  const pmTodayDone = data?.pm.todayDone ?? 0;
  const pmMonthTotal = data?.pm.monthTotal ?? 0;
  const pmMonthDone = data?.pm.monthDone ?? 0;
  const pmCompliancePct =
    pmTodayTotal > 0
      ? Math.round((pmTodayDone / pmTodayTotal) * 100)
      : pmMonthTotal > 0
        ? Math.round((pmMonthDone / pmMonthTotal) * 100)
        : null;

  const activeIssues = data?.activeIssues ?? [];
  const agendaPm = data?.agendaPm ?? [];
  const agendaDate = data?.pm.agendaDate ?? data?.pm.nearestDate ?? null;
  const isAgendaToday = Boolean(agendaDate && data?.today && agendaDate === data.today);

  return (
    <section className="space-y-4 overflow-x-clip">
      {/* MOBILE QUICK ACTION STRIP (Persis Mockup Mobile #1 — Biru SUQMA) */}
      <div className="grid grid-cols-2 gap-2 sm:hidden">
        <button
          type="button"
          onClick={() => onNavigate('shift')}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 shadow-xs active:bg-slate-50"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 text-sky-600" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
          </svg>
          <span>{tr('Jadwal Shift', 'Shift Schedule')}</span>
        </button>
        <Link
          href="/spk?from=dashboard"
          className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-bold text-white shadow-xs active:bg-sky-700"
        >
          <span>{tr('+ SPK Baru', '+ New WO')}</span>
        </Link>
      </div>

      {/* DESKTOP HEADER STRIP */}
      <div className="hidden items-center justify-between gap-3 sm:flex">
        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900">{tr('Beranda', 'Home')}</h1>
          <p className="text-xs text-slate-500">
            {tr('Selamat datang, ', 'Welcome, ')}<strong className="text-slate-700">{userName}</strong> ({getRoleLabel(userRole)})
            {data?.today ? ` · ${formatDateId(data.today)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('shift')}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
          >
            Jadwal Shift
          </button>
          <Link
            href="/spk?from=dashboard"
            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-sky-700"
          >
            + SPK Baru
          </Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {!data && !error && (
        <div className={`${cardCls} p-6 text-center text-xs text-slate-500`}>
          Memuat data kondisi pabrik secara real-time…
        </div>
      )}

      {data && (
        <>
          {/* 4 KARTU KPI UTAMA (2x2 di Mobile, 4 Kolom di Desktop) */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('analisis', 'AVAILABILITY')}
              className={`${cardCls} p-3.5 text-left transition hover:border-sky-300 sm:p-4`}
            >
              <p className="text-[11px] font-semibold text-slate-500">Availability</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-600 sm:text-[26px]">
                {availPct != null ? `${availPct.toFixed(1)}%` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">30 hari terakhir · {data.assets.totalMachines} mesin</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('spk')}
              className={`${cardCls} p-3.5 text-left transition hover:border-sky-300 sm:p-4`}
            >
              <p className="text-[11px] font-semibold text-slate-500">{tr('Total SPK Aktif', 'Active Work Orders')}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 sm:text-[26px]">
                {totalSpkAktif}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Open {data.spk.open} · Prog {data.spk.inProgress} · Part {data.spk.pendingPart}
              </p>
            </button>

            <button
              type="button"
              onClick={() => (agendaDate ? onJumpPmDate(agendaDate) : onNavigate('pm'))}
              className={`${cardCls} p-3.5 text-left transition hover:border-sky-300 sm:p-4`}
            >
              <p className="text-[11px] font-semibold text-slate-500">
                <span className="sm:hidden">{tr('PM Hari Ini', 'Today PM')}</span>
                <span className="hidden sm:inline">PM Compliance</span>
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-sky-700 sm:text-[26px]">
                <span className="sm:hidden">
                  {pmTodayDone}/{pmTodayTotal}
                </span>
                <span className="hidden sm:inline">
                  {pmCompliancePct != null ? `${pmCompliancePct}%` : `${pmTodayDone}/${pmTodayTotal}`}
                </span>
              </p>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                {pmTodayTotal > 0
                  ? `${pmTodayDone} dari ${pmTodayTotal} selesai hari ini`
                  : pmMonthTotal > 0
                    ? `${pmMonthDone}/${pmMonthTotal} bulan ini`
                    : agendaDate
                      ? `Jadwal terdekat ${formatDateId(agendaDate)}`
                      : 'Belum ada jadwal'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('mesin')}
              className={`${cardCls} p-3.5 text-left transition hover:border-rose-300 sm:p-4`}
            >
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-semibold text-slate-500">{tr('Mesin Stop', 'Stopped Machines')}</p>
                {data.spk.stoppedNow > 0 && (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">
                    Saat ini
                  </span>
                )}
              </div>
              <p
                className={`mt-1 text-2xl font-extrabold tabular-nums sm:text-[26px] ${
                  data.spk.stoppedNow > 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {data.spk.stoppedNow}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {health.abnormal > 0 ? `${health.abnormal} abnormal` : 'Semua unit terpantau'}
              </p>
            </button>
          </div>

          {/* KONTEN UTAMA: KIRI (DONUT CHART + MTTR) | KANAN (DAFTAR GANGGUAN + AGENDA PM) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* KOLOM KIRI: DONUT CHART KONDISI MESIN + RATA-RATA MTTR */}
            <div className="space-y-3 lg:col-span-4">
              <div className={`${cardCls} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">{tr('Kondisi Mesin Real-Time', 'Real-Time Machine Status')}</h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('mesin')}
                    className="text-[11px] font-bold text-sky-700 hover:underline"
                  >
                    Detail →
                  </button>
                </div>

                {/* Desktop Donut (Vertikal, Persis Mockup Desktop #1) */}
                <div className="mt-4 hidden flex-col items-center sm:flex">
                  <MachineDonut
                    running={health.running}
                    stopped={health.stopped}
                    abnormal={health.abnormal}
                    total={health.total}
                  />
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      Running <strong className="tabular-nums">{health.running}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                      Stop <strong className="tabular-nums">{health.stopped}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                      Abnormal <strong className="tabular-nums">{health.abnormal}</strong>
                    </span>
                  </div>
                </div>

                {/* Mobile Donut (Horizontal Ringkas, Persis Mockup Mobile #1) */}
                <div className="mt-3 flex items-center gap-4 sm:hidden">
                  <MachineDonut
                    running={health.running}
                    stopped={health.stopped}
                    abnormal={health.abnormal}
                    total={health.total}
                    compact
                  />
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-slate-800">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      <span className="tabular-nums">{health.running} Running</span>
                    </div>
                    <div className="flex items-center gap-2 font-semibold text-slate-800">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                      <span className="tabular-nums">{health.stopped} Stop</span>
                    </div>
                    <div className="flex items-center gap-2 font-semibold text-slate-800">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                      <span className="tabular-nums">{health.abnormal} Abnormal</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* KARTU RATA-RATA MTTR */}
              <div className={`${cardCls} flex items-center justify-between gap-3 px-4 py-3`}>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
                    </svg>
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-600">{tr('Rata-rata MTTR', 'Average MTTR')}</p>
                    <p className="text-[10px] text-slate-400">
                      {data.metrics?.closedSpk30d
                        ? `Dari ${data.metrics.closedSpk30d} SPK selesai (30 hari)`
                        : 'Rata-rata waktu perbaikan (30 hari)'}
                    </p>
                  </div>
                </div>
                <span className="text-base font-extrabold tabular-nums text-slate-900">
                  {formatMttr(mttrMin)}
                </span>
              </div>

              {/* KARTU TEKNISI ON DUTY */}
              <OnDutyTechniciansCard onOpenSchedule={() => onNavigate('shift')} />
            </div>

            {/* KOLOM KANAN: DAFTAR GANGGUAN AKTIF + AGENDA PM HARI INI */}
            <div className="space-y-4 lg:col-span-8">
              {/* DAFTAR GANGGUAN AKTIF */}
              <div className={`${cardCls} overflow-hidden`}>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{tr('Daftar Gangguan Aktif', 'Active Breakdowns / Issues')}</h2>
                    <p className="text-[11px] text-slate-500">
                      {activeIssues.length > 0
                        ? `${totalSpkAktif} SPK aktif · ${data.spk.unassignedOpen} belum ada teknisi`
                        : 'Tidak ada gangguan aktif saat ini'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('spk')}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    Buka SPK →
                  </button>
                </div>

                {activeIssues.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">
                    Semua mesin beroperasi normal tanpa tiket gangguan aktif.
                  </p>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden overflow-x-auto sm:block">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-semibold text-slate-500">
                            <th className="px-4 py-2">No. SPK</th>
                            <th className="px-3 py-2">Mesin &amp; Keluhan</th>
                            <th className="px-3 py-2">Sub Equipment</th>
                            <th className="px-3 py-2">PIC</th>
                            <th className="px-4 py-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeIssues.map((iss) => {
                            const pill = issueStatusPill(iss);
                            return (
                              <tr
                                key={iss.id_spk}
                                onClick={() => onNavigate('spk')}
                                className="cursor-pointer transition hover:bg-sky-50/50"
                              >
                                <td className="whitespace-nowrap px-4 py-2.5 font-mono font-bold text-sky-700">
                                  #SPK-{iss.no_spk}
                                </td>
                                <td className="max-w-xs px-3 py-2.5">
                                  <p className="truncate font-bold text-slate-900">{iss.equipment}</p>
                                  <p className="truncate text-[11px] text-slate-500">{iss.masalah}</p>
                                </td>
                                <td className="max-w-[160px] truncate px-3 py-2.5 text-slate-600">
                                  {iss.sub_equipment}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                                  {iss.teknisi || (
                                    <span className="font-semibold text-amber-700">Belum ada</span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-4 py-2.5 text-right">
                                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}>
                                    {pill.label}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Compact List */}
                    <div className="divide-y divide-slate-100 sm:hidden">
                      {activeIssues.slice(0, 4).map((iss) => {
                        const pill = issueStatusPill(iss);
                        return (
                          <button
                            key={iss.id_spk}
                            type="button"
                            onClick={() => onNavigate('spk')}
                            className="block w-full px-4 py-3 text-left active:bg-slate-50"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-extrabold text-sky-700">
                                #SPK-{iss.no_spk}
                              </span>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}>
                                {pill.label}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-bold text-slate-900">
                              {iss.equipment} · <span className="font-normal text-slate-500">{iss.sub_equipment}</span>
                            </p>
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-600">{iss.masalah}</p>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* AGENDA PM HARI INI */}
              <div className={`${cardCls} overflow-hidden`}>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {isAgendaToday ? tr('Agenda PM Hari Ini', "Today's PM Agenda") : tr('Agenda PM Terdekat', 'Upcoming PM Agenda')}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {agendaDate
                        ? `Jadwal ${formatDateId(agendaDate)} · ${isAgendaToday ? `${pmTodayDone}/${pmTodayTotal} selesai` : 'Hari ini tidak ada jadwal PM'}`
                        : 'Belum ada jadwal PM terjadwal'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (agendaDate ? onJumpPmDate(agendaDate) : onNavigate('pm'))}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    Buka PM →
                  </button>
                </div>

                {agendaPm.length === 0 ? (
                  <p className="px-4 py-5 text-center text-xs text-slate-500">
                    Tidak ada agenda Preventive Maintenance yang perlu ditampilkan.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {agendaPm.map((pm) => {
                      const done = pm.status.trim().toLowerCase() !== 'open';
                      const isNg = pm.status.trim().toUpperCase().startsWith('NG');
                      return (
                        <button
                          key={pm.id_jadwal}
                          type="button"
                          onClick={() => onJumpPmDate(pm.date || agendaDate || data.today)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-sky-50/50"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                                isNg
                                  ? 'border-rose-400 bg-rose-100 text-rose-700'
                                  : done
                                    ? 'border-emerald-500 bg-emerald-500 text-white'
                                    : 'border-slate-300 bg-white text-transparent'
                              }`}
                            >
                              {isNg ? '!' : '✓'}
                            </span>
                            <div className="min-w-0">
                              <p className={`truncate text-xs font-bold ${done ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                                <span className="font-mono text-sky-700">{pm.kode_equipment || pm.kode_task}</span>{' '}
                                {pm.equipment}
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {pm.sub_equipment ? `${pm.sub_equipment} — ` : ''}
                                {pm.maintenance_task}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {pm.responsible_party || pm.frequency}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* PINTASAN MODUL OPERASIONAL RINGKAS */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ['analisis', 'AVAILABILITY', 'Analisis', 'Availability & MTTR'],
                ['spk', undefined, 'Manajemen SPK', `${totalSpkAktif} tiket aktif`],
                ['pm', undefined, 'Jadwal PM', agendaDate ? formatDateId(agendaDate) : 'Preventive'],
                ['shift', undefined, 'Jadwal Shift', 'Roster & OT'],
                ['sparepart', undefined, 'Sparepart & PO', 'Stok & Pengadaan'],
                ['laporan', undefined, 'Laporan', 'Serah Terima & Excel'],
              ] as Array<[NavSectionKey, AnalisisSubTab | undefined, string, string]>
            ).map(([sec, sub, title, desc]) => (
              <button
                key={title}
                type="button"
                onClick={() => onNavigate(sec, sub)}
                className={`${cardCls} px-3 py-2.5 text-left transition hover:border-sky-400 hover:bg-sky-50/40`}
              >
                <p className="text-xs font-bold text-slate-900">{title}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-500">{desc}</p>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
