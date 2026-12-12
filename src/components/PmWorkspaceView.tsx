'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';

import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

export interface PmBaseItem {
  id_jadwal: number;
  week_no: string;
  date: string;
  kode_equipment: string;
  equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  durasi_menit: number;
  responsible_party: string;
  comment: string | null;
  status: string;
  metode_pemeriksaan: string | null;
  kriteria_standar: string | null;
  is_predictive?: boolean;
  kondisi_mesin?: string | null;
}

interface CalendarDaySummary {
  date: string;
  total: number;
  done: number;
  open: number;
  ng: number;
  tags: string[];
}

interface ConditionVisual {
  label: string;
  badgeClass: string;
  cardClass: string;
}

interface DayInfoVisual {
  dayLabel: string;
  formattedDate: string;
  badgeClass: string;
}

interface PmWorkspaceViewProps<T extends PmBaseItem> {
  pmDate: string;
  onChangeDate: (nextDate: string) => void;
  pmPic: string;
  onChangePic: (nextPic: string) => void;
  pmFreq: string;
  onChangeFreq: (nextFreq: string) => void;
  pmList: T[];
  nearestDate: string | null;
  loading: boolean;
  isAdmin: boolean;
  canExecute: boolean;
  userNickname: string;
  teknisiList: Array<{ nama_panggilan: string }>;
  onCheckPm: (item: T, hasil: 'OK' | 'NG') => void;
  onReassignSingle: (item: T) => void;
  onGeneratePmH3: () => void;
  getConditionVisual: (kondisi: string | null | undefined) => ConditionVisual;
  getDayInfo: (itemDate: string, baseDate: string) => DayInfoVisual;
  renderPredictive?: (item: T) => ReactNode;
  adminToolsSlot?: ReactNode;
}

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const SHORT_MONTHS_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const SHORT_DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const FREQ_OPTIONS = [
  { key: 'ALL', label: 'Semua' },
  { key: 'NON_HARIAN', label: 'Non-Harian' },
  { key: 'HARIAN', label: 'Harian' },
  { key: 'MINGGUAN', label: 'Mingguan' },
  { key: 'BULANAN', label: 'Bulanan' },
  { key: 'TAHUNAN', label: 'Tahunan' },
] as const;

function getTodayWibIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(iso: string, delta: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : getTodayWibIso();
  const dt = new Date(`${base}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function formatReadableDateId(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const dt = new Date(`${iso}T00:00:00Z`);
  const dow = SHORT_DAYS_ID[dt.getUTCDay()] || '';
  const d = dt.getUTCDate();
  const m = SHORT_MONTHS_ID[dt.getUTCMonth()] || '';
  const y = dt.getUTCFullYear();
  return `${dow}, ${d} ${m} ${y}`;
}

function formatCompactMobileDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const dt = new Date(`${iso}T00:00:00Z`);
  const dow = SHORT_DAYS_ID[dt.getUTCDay()] || '';
  const d = dt.getUTCDate();
  const m = SHORT_MONTHS_ID[dt.getUTCMonth()] || '';
  return `${dow}, ${d} ${m}`;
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
    cells.push({
      iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      day: d,
      inMonth: m === month1to12,
    });
  }
  return cells;
}

export default function PmWorkspaceView<T extends PmBaseItem>({
  pmDate,
  onChangeDate,
  pmPic,
  onChangePic,
  pmFreq,
  onChangeFreq,
  pmList,
  nearestDate,
  loading,
  isAdmin,
  canExecute,
  userNickname,
  teknisiList,
  onCheckPm,
  onReassignSingle,
  onGeneratePmH3,
  getConditionVisual,
  getDayInfo,
  renderPredictive,
  adminToolsSlot,
}: PmWorkspaceViewProps<T>) {
  const todayIso = useMemo(() => getTodayWibIso(), []);
  const { tr } = useAppPreferences();
  const activeDate = /^\d{4}-\d{2}-\d{2}$/.test(pmDate) ? pmDate : todayIso;

  const [calYm, setCalYm] = useState<string>(() => activeDate.slice(0, 7));
  const [calDays, setCalDays] = useState<Record<string, CalendarDaySummary>>({});
  const [calNearest, setCalNearest] = useState<string | null>(null);
  const [calLoading, setCalLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [showAdminTools, setShowAdminTools] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Sinkronkan bulan kalender bila pmDate berubah ke bulan berbeda
  useEffect(() => {
    const nextYm = activeDate.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(nextYm) && nextYm !== calYm) {
      setCalYm(nextYm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDate]);

  // Muat ringkasan kalender bulanan dari server
  useEffect(() => {
    const controller = new AbortController();
    setCalLoading(true);
    const qs = new URLSearchParams({
      mode: 'calendar',
      month: calYm,
      pic: pmPic,
      freq: pmFreq,
    });
    fetch('/api/pm?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat kalender PM'))))
      .then((d: { days?: CalendarDaySummary[]; nearestDate?: string | null }) => {
        if (controller.signal.aborted) return;
        const map: Record<string, CalendarDaySummary> = {};
        for (const item of d.days || []) {
          map[item.date] = item;
        }
        setCalDays(map);
        setCalNearest(d.nearestDate || null);
      })
      .catch(() => {
        // Biarkan daftar harian tetap berfungsi bila kalender gagal sementara
      })
      .finally(() => {
        if (!controller.signal.aborted) setCalLoading(false);
      });

    return () => controller.abort();
  }, [calYm, pmPic, pmFreq, pmList.length]);

  const [calYear, calMonth] = useMemo(() => {
    const [y, m] = calYm.split('-').map(Number);
    return [y || Number(todayIso.slice(0, 4)), m || Number(todayIso.slice(5, 7))];
  }, [calYm, todayIso]);

  const calendarCells = useMemo(() => buildMonthGrid(calYear, calMonth), [calYear, calMonth]);

  function shiftMonth(delta: number) {
    const dt = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
    const nextYm = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    setCalYm(nextYm);
  }

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pmList;
    return pmList.filter((pm) =>
      `${pm.kode_task} ${pm.kode_equipment} ${pm.equipment} ${pm.sub_equipment} ${pm.maintenance_task} ${pm.responsible_party} ${pm.frequency}`
        .toLowerCase()
        .includes(q)
    );
  }, [pmList, searchQuery]);

  const progress = useMemo(() => {
    const total = filteredList.length;
    const done = filteredList.filter((p) => String(p.status || 'Open').toLowerCase() !== 'open').length;
    const ng = filteredList.filter((p) => String(p.status || '').toUpperCase().startsWith('NG')).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, ng, pct };
  }, [filteredList]);

  const jumpDate = nearestDate || calNearest;

  return (
    <section className="space-y-3 overflow-x-clip">
      {/* ================================================================= */}
      {/* DESKTOP CONTROL PANEL (PERSIS MOCKUP #4 — BIRU SUQMA)             */}
      {/* ================================================================= */}
      <div className="hidden rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={onGeneratePmH3}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-700"
              >
                <span>{tr('+ Generate PM H-3', '+ Generate PM (D-3)')}</span>
              </button>
            )}
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                Preventive Maintenance
              </h1>
              <p className="text-[11px] text-slate-500">
                Tanggal aktif: <strong className="text-slate-700">{formatReadableDateId(activeDate)}</strong>
                {' · '}
                {progress.done}/{progress.total} selesai ({progress.pct}%)
              </p>
            </div>
          </div>

          {/* Kanan: Pill Filter Frekuensi */}
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {FREQ_OPTIONS.map((opt) => {
              const active =
                pmFreq === opt.key || (pmFreq === 'SMART_UPCOMING' && opt.key === 'NON_HARIAN');
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onChangeFreq(opt.key)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Baris 2: Search + Tanggal + PIC + Toggle Alat Admin */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex w-64 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50/70 px-2.5 py-1.5 focus-within:border-sky-500 focus-within:bg-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 text-slate-400" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path strokeLinecap="round" d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr('Cari mesin, kode task, tugas...', 'Search machine, task code, job...')}
                className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} className="text-xs font-bold text-slate-400">
                  ×
                </button>
              )}
            </div>

            <input
              type="date"
              aria-label="Tanggal Jadwal PM"
              value={activeDate}
              onChange={(e) => onChangeDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            />

            {isAdmin ? (
              <select
                aria-label="Filter PIC Teknisi"
                value={pmPic}
                onChange={(e) => onChangePic(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value="ALL">{tr('Semua PIC Teknisi', 'All PIC Technicians')}</option>
                {teknisiList.map((t) => (
                  <option key={t.nama_panggilan} value={t.nama_panggilan}>
                    PIC: {t.nama_panggilan}
                  </option>
                ))}
              </select>
            ) : (
              <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800">
                PIC: {userNickname}
              </span>
            )}
          </div>

          {isAdmin && adminToolsSlot && (
            <button
              type="button"
              onClick={() => setShowAdminTools((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                showAdminTools
                  ? 'border-sky-500 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {showAdminTools ? 'Tutup Alat Admin (PIC & Import) ▴' : 'Ganti PIC Massal & Import Excel ▾'}
            </button>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* MOBILE HEADER & PROGRESS (PERSIS MOCKUP MOBILE #4)                */}
      {/* ================================================================= */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          {/* Date Stepper < Jum, 11 Des > */}
          <div className="flex flex-1 items-center justify-between rounded-xl border border-slate-200 bg-white px-1.5 py-1 shadow-xs">
            <button
              type="button"
              aria-label="Hari sebelumnya"
              onClick={() => onChangeDate(addDaysIso(activeDate, -1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-sm font-bold text-slate-600 active:bg-slate-100"
            >
              ‹
            </button>
            <label className="relative flex cursor-pointer items-center gap-1 px-1 text-xs font-extrabold text-slate-900">
              <span>{formatCompactMobileDate(activeDate)}</span>
              <input
                type="date"
                aria-label="Pilih tanggal PM"
                value={activeDate}
                onChange={(e) => e.target.value && onChangeDate(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
            <button
              type="button"
              aria-label="Hari berikutnya"
              onClick={() => onChangeDate(addDaysIso(activeDate, 1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-sm font-bold text-slate-600 active:bg-slate-100"
            >
              ›
            </button>
          </div>

          {isAdmin ? (
            <button
              type="button"
              onClick={onGeneratePmH3}
              className="shrink-0 rounded-xl bg-sky-600 px-3 py-2 text-[11px] font-bold text-white shadow-xs active:bg-sky-700"
            >
              + Generate PM H-3
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowMobileFilters((v) => !v)}
              className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 shadow-xs"
            >
              Filter ▾
            </button>
          )}
        </div>

        {/* Baris Progress + Toggle Filter Mobile */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-900">
              Pekerjaan PM: {progress.done} / {progress.total} Selesai ({progress.pct}%)
            </p>
            <button
              type="button"
              onClick={() => setShowMobileFilters((v) => !v)}
              className="text-[11px] font-bold text-sky-700"
            >
              {showMobileFilters ? 'Tutup Filter ▴' : 'Filter & Cari ▾'}
            </button>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all ${
                progress.pct === 100 && progress.total > 0 ? 'bg-emerald-500' : 'bg-sky-600'
              }`}
              style={{ width: `${progress.pct}%` }}
            />
          </div>

          {showMobileFilters && (
            <div className="space-y-2 border-t border-slate-100 pt-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari mesin, kode task, tugas..."
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={pmFreq === 'SMART_UPCOMING' ? 'NON_HARIAN' : pmFreq}
                  onChange={(e) => onChangeFreq(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                >
                  {FREQ_OPTIONS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {isAdmin ? (
                  <select
                    value={pmPic}
                    onChange={(e) => onChangePic(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">Semua PIC</option>
                    {teknisiList.map((t) => (
                      <option key={t.nama_panggilan} value={t.nama_panggilan}>
                        {t.nama_panggilan}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center justify-center rounded-lg bg-sky-50 px-2 py-1.5 text-xs font-bold text-sky-800">
                    PIC: {userNickname}
                  </div>
                )}
              </div>
              {isAdmin && adminToolsSlot && (
                <button
                  type="button"
                  onClick={() => setShowAdminTools((v) => !v)}
                  className="w-full rounded-lg border border-sky-200 bg-sky-50 py-1.5 text-xs font-bold text-sky-800"
                >
                  {showAdminTools ? 'Sembunyikan Alat Admin' : 'Buka Ganti PIC Massal & Import Excel'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SLOT ALAT ADMIN TERLIPAT (REASSIGN EQUIPMENT + EXCEL IMPORTER) */}
      {isAdmin && showAdminTools && adminToolsSlot && (
        <div className="space-y-3 rounded-xl border border-sky-200 bg-white p-3.5 shadow-xs">
          {adminToolsSlot}
        </div>
      )}

      {/* BANNER PERIODE KOSONG -> PINDAH KE JADWAL TERDEKAT */}
      {pmList.length === 0 && !loading && jumpDate && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-950">
          <span>
            Belum ada jadwal PM pada <strong>{formatReadableDateId(activeDate)}</strong>. Jadwal terdekat tersedia pada{' '}
            <strong>{formatReadableDateId(jumpDate)}</strong>.
          </span>
          <button
            type="button"
            onClick={() => onChangeDate(jumpDate)}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
          >
            Menuju Jadwal Terdekat ({jumpDate})
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* DESKTOP SPLIT-VIEW: KALENDER BULANAN (KIRI) + CHECKLIST (KANAN)   */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* KIRI (7 KOLOM, DESKTOP): KALENDER BULANAN PM */}
        <div className="hidden rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7 lg:block">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                ←
              </button>
              <h2 className="min-w-36 text-center text-sm font-extrabold text-slate-900">
                {MONTH_NAMES_ID[calMonth - 1]} {calYear}
              </h2>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                →
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalYm(todayIso.slice(0, 7));
                  onChangeDate(todayIso);
                }}
                className="ml-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-100"
              >
                Hari Ini
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              {calLoading && <span className="text-sky-600 font-semibold">Memuat…</span>}
              {!calLoading && Object.keys(calDays).length === 0 && calNearest && (
                <button
                  type="button"
                  onClick={() => onChangeDate(calNearest)}
                  className="rounded-md bg-sky-50 px-2 py-1 font-bold text-sky-700 hover:bg-sky-100"
                >
                  Bulan terdekat ({calNearest.slice(0, 7)}) →
                </button>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-500" /> Open
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Selesai
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> NG
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 border-l border-t border-slate-200">
            {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((dayName) => (
              <div
                key={dayName}
                className="border-b border-r border-slate-200 bg-slate-50 py-2 text-center text-[11px] font-bold text-slate-600"
              >
                {dayName}
              </div>
            ))}

            {calendarCells.map((cell) => {
              const info = calDays[cell.iso];
              const isSelected = cell.iso === activeDate;
              const isToday = cell.iso === todayIso;
              const allDone = Boolean(info && info.total > 0 && info.open === 0 && info.ng === 0);
              const hasNg = Boolean(info && info.ng > 0);

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => onChangeDate(cell.iso)}
                  className={`flex min-h-[86px] flex-col justify-between border-b border-r border-slate-200 p-1.5 text-left transition ${
                    isSelected
                      ? 'bg-sky-50/90 ring-2 ring-inset ring-sky-600'
                      : cell.inMonth
                        ? 'bg-white hover:bg-slate-50'
                        : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/70'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                        isToday
                          ? 'bg-sky-600 text-white'
                          : isSelected
                            ? 'text-sky-800'
                            : 'text-slate-700'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {info && info.total > 0 && (
                      <span
                        className={`rounded px-1 text-[9px] font-extrabold tabular-nums ${
                          hasNg
                            ? 'bg-rose-100 text-rose-700'
                            : allDone
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {info.done}/{info.total}
                      </span>
                    )}
                  </div>

                  {info && info.total > 0 && (
                    <div className="mt-1 space-y-0.5">
                      {info.tags.slice(0, 2).map((tag) => (
                        <div
                          key={tag}
                          className={`truncate rounded px-1 py-0.5 text-[9px] font-bold ${
                            hasNg
                              ? 'border-l-2 border-rose-500 bg-rose-50 text-rose-800'
                              : allDone
                                ? 'border-l-2 border-emerald-500 bg-emerald-50 text-emerald-800'
                                : 'border-l-2 border-sky-600 bg-sky-50 text-sky-900'
                          }`}
                        >
                          {tag}
                        </div>
                      ))}
                      {info.total > 2 && (
                        <p className="px-0.5 text-[9px] font-semibold text-slate-400">
                          +{info.total - Math.min(2, info.tags.length)} tugas
                        </p>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* KANAN (5 KOLOM DESKTOP, FULL WIDTH MOBILE): DAFTAR CHECKLIST PM */}
        <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
          {/* Header Panel Checklist */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold text-slate-900">
                {tr('Daftar Checklist PM', 'PM Checklist')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {formatReadableDateId(activeDate)} · {filteredList.length} item
              </p>
            </div>
            {progress.ng > 0 && (
              <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                {progress.ng} NG
              </span>
            )}
          </div>

          {/* Isi Daftar Checklist */}
          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto lg:max-h-[540px]">
            {loading ? (
              <p className="p-8 text-center text-xs text-slate-500">Memuat daftar checklist PM…</p>
            ) : filteredList.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada tugas PM pada tanggal dan filter ini.
              </div>
            ) : (
              filteredList.map((pm) => {
                const cond = getConditionVisual(pm.kondisi_mesin);
                const dayInfo = getDayInfo(pm.date, activeDate);
                const isClosed = pm.status === 'Closed';
                const isNg = String(pm.status || '').startsWith('NG');
                const isOpen = !isClosed && !isNg;

                return (
                  <article key={pm.id_jadwal} className="p-3.5 transition hover:bg-slate-50/70 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {/* Ikon Status Kotak Checklist */}
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                            isClosed
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : isNg
                                ? 'border-rose-500 bg-rose-500 text-white'
                                : 'border-slate-300 bg-white text-transparent'
                          }`}
                        >
                          {isNg ? '✕' : '✓'}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-extrabold text-sky-700">
                              {pm.kode_task}
                            </span>
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                              {pm.frequency}
                            </span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${cond.badgeClass}`}>
                              {cond.label}
                            </span>
                            {String(pm.date).slice(0, 10) !== activeDate && (
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${dayInfo.badgeClass}`}>
                                {dayInfo.formattedDate}
                              </span>
                            )}
                          </div>

                          <h3 className="mt-1 text-xs font-bold text-slate-900">
                            {pm.equipment}{' '}
                            <span className="font-normal text-slate-500">→ {pm.sub_equipment}</span>
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-700">{pm.maintenance_task}</p>

                          {pm.kriteria_standar && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              <strong className="text-slate-600">Kriteria:</strong> {pm.kriteria_standar}
                            </p>
                          )}

                          <p className="mt-1 text-[10px] text-slate-400">
                            PIC: <strong className="text-slate-600">{pm.responsible_party}</strong> · Est. {pm.durasi_menit} mnt
                          </p>
                        </div>
                      </div>

                      {/* Aksi Desktop Ringkas di Kanan */}
                      <div className="hidden shrink-0 flex-col items-end gap-1.5 sm:flex">
                        {isClosed ? (
                          <span className="rounded-md bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                            ✓ OK
                          </span>
                        ) : isNg ? (
                          <span className="rounded-md bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-800">
                            {pm.status}
                          </span>
                        ) : canExecute ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onCheckPm(pm, 'OK')}
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-600 hover:text-white"
                            >
                              ✓ OK
                            </button>
                            <button
                              type="button"
                              onClick={() => onCheckPm(pm, 'NG')}
                              className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-600 hover:text-white"
                            >
                              ✕ NG
                            </button>
                          </div>
                        ) : null}

                        {isAdmin && isOpen && (
                          <button
                            type="button"
                            onClick={() => onReassignSingle(pm)}
                            className="text-[10px] font-bold text-indigo-700 hover:underline"
                          >
                            Ganti PIC
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Slot Input Prediktif & Grafik Tren */}
                    {renderPredictive && pm.is_predictive && (
                      <div className="pl-6">{renderPredictive(pm)}</div>
                    )}

                    {/* Tombol Besar Mobile (✓ OK | ✕ NG) Persis Mockup Mobile #4 */}
                    <div className="pt-1 sm:hidden">
                      {isClosed ? (
                        <div className="rounded-lg bg-emerald-100 py-1.5 text-center text-xs font-bold text-emerald-800">
                          ✓ OK (Selesai)
                        </div>
                      ) : isNg ? (
                        <div className="rounded-lg bg-rose-100 py-1.5 text-center text-xs font-bold text-rose-800">
                          ✕ {pm.status}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {canExecute && (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => onCheckPm(pm, 'OK')}
                                className="rounded-xl border border-emerald-400 bg-emerald-50 py-2 text-xs font-extrabold text-emerald-800 active:bg-emerald-600 active:text-white"
                              >
                                ✓ OK
                              </button>
                              <button
                                type="button"
                                onClick={() => onCheckPm(pm, 'NG')}
                                className="rounded-xl border border-rose-300 bg-rose-50 py-2 text-xs font-extrabold text-rose-700 active:bg-rose-600 active:text-white"
                              >
                                ✕ NG
                              </button>
                            </div>
                          )}
                          {isAdmin && isOpen && (
                            <button
                              type="button"
                              onClick={() => onReassignSingle(pm)}
                              className="w-full rounded-lg border border-slate-200 py-1.5 text-[11px] font-bold text-indigo-700"
                            >
                              Ganti PIC ({pm.responsible_party})
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Footer Progress Bar (Persis Mockup Desktop #4) */}
          <div className="hidden border-t border-slate-100 bg-slate-50/70 px-4 py-3 md:block rounded-b-xl">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800">
              <span>
                {progress.done} / {progress.total} Selesai ({progress.pct}%)
              </span>
              {progress.ng > 0 && <span className="text-rose-600">{progress.ng} Temuan NG</span>}
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className={`h-full rounded-full transition-all ${
                  progress.pct === 100 && progress.total > 0 ? 'bg-emerald-500' : 'bg-sky-600'
                }`}
                style={{ width: `${progress.pct}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
