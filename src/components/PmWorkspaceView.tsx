'use client';

import { useAppPreferences } from '@/components/AppPreferencesProvider';
import PmQrVerificationBanner from '@/components/PmQrVerificationBanner';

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
  measurement_points?: Array<{ point_key: string; point_label: string; unit: string }>;
  measurements?: unknown[];
  measurement_config_failed?: boolean;
  measurement_config_error?: string | null;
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
  saving?: boolean;
  pmDate: string;
  onChangeDate: (nextDate: string) => void;
  pmPic: string;
  onChangePic: (nextPic: string) => void;
  pmFreq: string;
  onChangeFreq: (nextFreq: string) => void;
  pmList: T[];
  pmPage?: number;
  pmTotalPages?: number;
  pmTotal?: number;
  pmPageSize?: number;
  onChangePage?: (page: number) => void;
  onChangePageSize?: (size: number) => void;
  serverSearch?: string;
  onChangeServerSearch?: (q: string) => void;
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
  { key: 'SMART_UPCOMING', label: 'Otomatis' },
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
  while (!cells[cells.length - 7].inMonth) cells.splice(-7);
  return cells;
}

export default function PmWorkspaceView<T extends PmBaseItem>({
  saving = false,
  pmDate,
  onChangeDate,
  pmPic,
  onChangePic,
  pmFreq,
  onChangeFreq,
  pmList,
  pmPage,
  pmTotalPages,
  pmTotal,
  pmPageSize,
  onChangePage,
  onChangePageSize,
  serverSearch,
  onChangeServerSearch,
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
  const todayIso = getTodayWibIso();
  const { tr } = useAppPreferences();
  const activeDate = /^\d{4}-\d{2}-\d{2}$/.test(pmDate) ? pmDate : todayIso;

  const [calYm, setCalYm] = useState<string>(() => activeDate.slice(0, 7));
  const [calDays, setCalDays] = useState<Record<string, CalendarDaySummary>>({});
  const [calNearest, setCalNearest] = useState<string | null>(null);
  const [calLoading, setCalLoading] = useState(false);

  const [localSearchQuery, setLocalSearchQuery] = useState('');
  const searchQuery = serverSearch ?? localSearchQuery;
  const setSearchQuery = onChangeServerSearch ?? setLocalSearchQuery;
  const isServerPaginated =
    typeof pmPage === 'number' && typeof pmTotalPages === 'number' && Boolean(onChangePage);
  const serverTotalCount = typeof pmTotal === 'number' ? pmTotal : pmList.length;
  const currentFilterKey = `${activeDate}|${pmPic}|${pmFreq}`;
  const [qrState, setQrState] = useState<{
    kode_equipment: string;
    equipment: string;
    scannedAt: string;
    filterKey: string;
  } | null>(null);
  const qrVerified = useMemo(
    () => (qrState && qrState.filterKey === currentFilterKey ? qrState : null),
    [qrState, currentFilterKey]
  );
  const [extraQrMachines, setExtraQrMachines] = useState<Array<{ kode_equipment: string; equipment: string }>>([]);

  // Bila daftar PM terpaginasi (> 1 halaman), lengkapi daftar mesin untuk verifikasi QR agar mesin di halaman 2+ tidak ditolak
  useEffect(() => {
    if (!isServerPaginated || serverTotalCount <= pmList.length) {
      queueMicrotask(() => setExtraQrMachines([]));
      return;
    }
    const controller = new AbortController();
    const qs = new URLSearchParams({
      date: activeDate,
      pic: pmPic,
      freq: pmFreq,
      page: '1',
      limit: '300',
    });
    fetch('/api/pm?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { data?: Array<{ kode_equipment?: string; equipment?: string }> } | null) => {
        if (controller.signal.aborted || !d || !Array.isArray(d.data)) return;
        const list: Array<{ kode_equipment: string; equipment: string }> = [];
        for (const item of d.data) {
          const k = String(item.kode_equipment || '').trim();
          if (k) list.push({ kode_equipment: k, equipment: String(item.equipment || k) });
        }
        setExtraQrMachines(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isServerPaginated, serverTotalCount, pmList.length, activeDate, pmPic, pmFreq]);

  const qrAvailableMachines = useMemo(() => {
    const map = new Map<string, { kode_equipment: string; equipment: string }>();
    for (const item of pmList) {
      const k = String(item.kode_equipment || '').trim();
      if (k && !map.has(k.toUpperCase())) {
        map.set(k.toUpperCase(), { kode_equipment: k, equipment: item.equipment });
      }
    }
    for (const item of extraQrMachines) {
      const k = String(item.kode_equipment || '').trim();
      if (k && !map.has(k.toUpperCase())) {
        map.set(k.toUpperCase(), { kode_equipment: k, equipment: item.equipment });
      }
    }
    return Array.from(map.values());
  }, [pmList, extraQrMachines]);
  const [showAdminTools, setShowAdminTools] = useState(false);


  // Sinkronkan bulan kalender bila pmDate berubah ke bulan berbeda
  useEffect(() => {
    const nextYm = activeDate.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(nextYm) && nextYm !== calYm) {
      const timer = window.setTimeout(() => setCalYm(nextYm), 0);
      return () => window.clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDate]);

  // Muat ringkasan kalender bulanan dari server
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setCalLoading(true);
    });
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
  }, [calYm, pmPic, pmFreq, pmList]);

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

  const matches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const verifiedCode = qrVerified?.kode_equipment.trim().toUpperCase() || '';
    return pmList.filter(pm =>
      (!verifiedCode || String(pm.kode_equipment || '').trim().toUpperCase() === verifiedCode) &&
      (!q || [pm.kode_task,pm.kode_equipment,pm.equipment,pm.sub_equipment,pm.maintenance_task,pm.responsible_party,pm.frequency].join(' ').toLowerCase().includes(q))
    );
  }, [pmList, searchQuery, qrVerified]);
  const groups = useMemo(() => {
    const map = new Map<string,T[]>();
    for(const task of matches) {
      const key = task.date + ':' + (task.kode_equipment || task.equipment);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(task);
    }
    return Array.from(map);
  }, [matches]);
  const current = matches.filter(t => t.date === activeDate);
  const complete = (t:T) => /^(closed|ng)/i.test(t.status || '');
  const done = current.filter(complete).length;
  const next = matches.find(t => t.date > activeDate)?.date || (!searchQuery && !qrVerified && !pmList.length ? nearestDate : null);
  const selectDate = (iso:string) => {
    if(!iso) return;
    setCalYm(iso.slice(0,7));
    setExpandedTask(null);
    setLimit(12);
    onChangeDate(iso);
  };
  const [limit, setLimit] = useState(12);
  const [choice,setChoice] = useState<Record<string, 'OK'|'NG'>>({});
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const week = useMemo(() => {
    const day = new Date(activeDate + 'T12:00:00Z').getUTCDay();
    return Array.from({length: 7}, (_, i) => addDaysIso(activeDate, i - ((day + 6) % 7)));
  }, [activeDate]);
  const input = 'h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-800 md:h-10 md:text-sm';
  const btn = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-sky-400 disabled:opacity-60 md:min-h-10';
  const primary = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60 md:min-h-10';
  const box = 'min-w-0 rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
  const weekLabels = ['Sen','Sel','Rab','Kam','Jum','Sab','Min'];
  const dateInput = (
    <label className={btn + ' relative min-w-0 flex-1 focus-within:ring-2 whitespace-nowrap'}>
      {formatCompactMobileDate(activeDate)}
      <input type="date" aria-label="Pilih tanggal PM" onClick={e=>e.currentTarget.showPicker?.()} value={activeDate}
        onChange={e => { if(e.target.value) selectDate(e.target.value); }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  );
  return (
    <section className="min-w-0 space-y-3 md:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h1 className="text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]">Preventive Maintenance</h1>
        {isAdmin && <div className="flex flex-wrap items-center gap-2">
          {adminToolsSlot && <button type="button" className={btn} aria-expanded={showAdminTools} onClick={() => setShowAdminTools(v => !v)}>Kelola PM {showAdminTools ? '▴' : '▾'}</button>}
          <button type="button" className={primary} disabled={saving} onClick={() => void onGeneratePmH3()}>+ Generate PM H-3</button>
        </div>}
      </div>
      {isAdmin && showAdminTools && adminToolsSlot && <div className={box+' space-y-3 p-3'}>{adminToolsSlot}</div>}
      <div className={box+' grid gap-3 p-3 md:p-4 xl:grid-cols-[minmax(0,1fr)_auto]'}>
        <div className="flex items-center gap-1 md:hidden">
          <button type="button" aria-label="Hari sebelumnya" className={btn+' min-w-11'} onClick={() => selectDate(addDaysIso(activeDate,-1))}>‹</button>
          {dateInput}
          <button type="button" aria-label="Hari berikutnya" className={btn+' min-w-11'} onClick={() => selectDate(addDaysIso(activeDate,1))}>›</button>
          <button type="button" aria-expanded={filterOpen} className={btn} onClick={() => setFilterOpen(!filterOpen)}>Filter</button>
        </div>
        <div className="grid grid-cols-7 gap-1 lg:hidden">
          {week.map((iso,i) => <button key={iso} type="button" onClick={() => selectDate(iso)} aria-pressed={activeDate === iso}
            className={'flex min-h-14 flex-col items-center justify-center rounded-lg border text-sm font-bold ' + (iso === activeDate ? 'border-sky-600 bg-sky-600 text-white' : 'border-slate-200 text-slate-700')}>
            <span className="text-xs font-medium">{weekLabels[i]}</span>{Number(iso.slice(-2))}
          </button>)}
        </div>

        <div className={(filterOpen?'grid':'hidden')+' gap-3 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(130px,0.6fr)] md:items-center'}>
          <input type="search" aria-label="Cari tugas PM" className={input} placeholder={tr('Cari mesin, kode atau tugas…','Search equipment or task…')} value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} />
          <div className="relative hidden md:block">
            <label className={btn+' focus-within:ring-2'}>{formatReadableDateId(activeDate)}
              <input type="date" aria-label="Tanggal PM" className="absolute inset-0 h-full w-full opacity-0" value={activeDate} onChange={e=>selectDate(e.target.value)} onClick={e=>e.currentTarget.showPicker?.()}/>
            </label>
          </div>
          {isAdmin ? <select aria-label="PIC" value={pmPic} onChange={e=>onChangePic(e.target.value)} className={input}>
            <option value="ALL">{tr('Semua PIC','All technicians')}</option>
            {teknisiList.map(t=><option key={t.nama_panggilan} value={t.nama_panggilan}>{t.nama_panggilan}</option>)}
          </select> : <span className="text-sm font-semibold">PIC · {userNickname}</span>}

          <div className="col-span-full grid grid-cols-2 gap-1 rounded-lg bg-slate-50 p-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7">
            {FREQ_OPTIONS.map(opt => <button type="button" key={opt.key} aria-pressed={pmFreq===opt.key}
              onClick={()=>onChangeFreq(opt.key)} className={'min-h-11 rounded-md px-1 text-xs font-bold md:min-h-9 xl:text-sm '+(pmFreq===opt.key?'bg-sky-600 text-white':'text-slate-700 hover:bg-slate-100')}>
              {opt.label}
            </button>)}
          </div>
        </div>
        <PmQrVerificationBanner availableMachines={qrAvailableMachines} verifiedEquipment={qrVerified}
          onVerified={info=>{
            if (!info) {
              setQrState(null);
              setSearchQuery('');
              setExpandedTask(null);
              return;
            }
            setQrState({ ...info, filterKey: currentFilterKey });
            setExpandedTask(null);
            const codeUpper = info.kode_equipment.trim().toUpperCase();
            const inCurrentPage = pmList.some(
              (item) => String(item.kode_equipment || '').trim().toUpperCase() === codeUpper
            );
            if (!inCurrentPage && onChangeServerSearch) {
              onChangeServerSearch(info.kode_equipment.trim());
              onChangePage?.(1);
            } else {
              setSearchQuery('');
            }
          }}/>
        {!filterOpen && <p className="break-words text-xs text-slate-600 md:hidden">{FREQ_OPTIONS.find(o=>o.key===pmFreq)?.label} · {pmPic==='ALL' ? tr('Semua PIC','All technicians') : pmPic} {searchQuery && ' · '+searchQuery}</p>}
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(320px,38fr)_minmax(0,62fr)] 2xl:grid-cols-[minmax(320px,35fr)_minmax(0,65fr)]">
        <aside className={box+' hidden p-4 lg:block'}>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <button className={btn} type="button" aria-label="Bulan sebelumnya" onClick={()=>shiftMonth(-1)}>←</button>
            <h2 className="text-base font-bold">{MONTH_NAMES_ID[calMonth-1]} {calYear}</h2>
            <button className={btn} type="button" aria-label="Bulan berikutnya" onClick={()=>shiftMonth(1)}>→</button>
            <button type="button" className={btn} onClick={()=>selectDate(todayIso)}>{tr('Hari ini','Today')}</button>
          </div>
          <div className="mt-3 grid grid-cols-7 border-l border-t border-slate-200" aria-busy={calLoading}>
            {weekLabels.map(day=><span key={day} className="border-b border-r border-slate-200 bg-slate-50 py-2 text-center text-xs font-semibold">{day}</span>)}
            {calendarCells.map(({iso,day,inMonth})=>{
              const item=calDays[iso];
              const selected=iso===activeDate;
              const info=item ? item.total+' tugas, '+item.done+' selesai, '+item.ng+' NG' : '';
              return <button type="button" key={iso} aria-label={formatReadableDateId(iso)+' '+info} title={info} aria-pressed={selected} onClick={()=>selectDate(iso)}
                className={'flex h-12 flex-col items-center justify-center gap-1 border-b border-r border-slate-200 text-sm font-semibold hover:bg-sky-50 2xl:h-16 '+(selected?'bg-sky-50':inMonth?'text-slate-800':'text-slate-400')}>
                <span className={'grid size-7 place-items-center rounded-full '+(selected?'bg-sky-600 text-white':iso===todayIso?'ring-1 ring-sky-600':'')}>{day}</span>
                <span className="flex h-1.5 gap-0.5">
                  {item?.open>0 && <span className="size-1.5 rounded-full bg-sky-500"/>}
                  {item?.done>0 && <span className="size-1.5 rounded-full bg-emerald-600"/>}
                  {item?.ng>0 && <span className="size-1.5 rounded-full bg-rose-600"/>}
                </span>
              </button>
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-medium">
            <span className="text-sky-700">● Open</span><span className="text-emerald-700">● Selesai</span><span className="text-rose-700">● NG</span>
            {calLoading && <span>Memuat…</span>}
            {calNearest && !calLoading && <button className="text-sky-700 underline" type="button" onClick={()=>selectDate(calNearest)}>Buka {formatReadableDateId(calNearest)}</button>}
          </div>
        </aside>
        <div className={box+' space-y-3 p-3 md:p-4'}>
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-lg font-bold">Checklist PM</h2><p className="text-xs text-slate-500">{formatReadableDateId(activeDate)}</p></div>
            {!!current.length && !loading && <span className="text-sm font-semibold">{done} / {current.length} {tr('selesai','complete')}</span>}
          </header>
          {!loading && serverTotalCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>
                {tr('Menampilkan', 'Showing')} <strong>{pmList.length}</strong> {tr('dari', 'of')} <strong>{serverTotalCount}</strong> {tr('tugas PM', 'PM tasks')}
                {isServerPaginated && pmTotalPages! > 1 ? ` · ${tr('Halaman', 'Page')} ${pmPage} / ${pmTotalPages}` : ''}
              </span>
              {isServerPaginated && (pmTotalPages! > 1 || onChangePageSize) && (
                <div className="flex items-center gap-2">
                  {onChangePageSize && (
                    <select
                      value={pmPageSize || 100}
                      onChange={(e) => onChangePageSize(Number(e.target.value))}
                      aria-label={tr('Jumlah tugas per halaman', 'Tasks per page')}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                    >
                      {[50, 100, 200, 300].map((n) => (
                        <option key={n} value={n}>{n} / hal</option>
                      ))}
                    </select>
                  )}
                  {pmTotalPages! > 1 && (
                    <div className="flex items-center gap-1">
                      <button type="button" className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 disabled:opacity-40" disabled={pmPage! <= 1 || loading} onClick={() => onChangePage!(pmPage! - 1)}>Prev</button>
                      <button type="button" className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 disabled:opacity-40" disabled={pmPage! >= pmTotalPages! || loading} onClick={() => onChangePage!(pmPage! + 1)}>Next</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {loading && pmList.length === 0 ? <div role="status" className="space-y-2 py-1"><div className="h-14 animate-pulse rounded-xl bg-slate-100" /><div className="h-14 animate-pulse rounded-xl bg-slate-100" /><div className="h-14 animate-pulse rounded-xl bg-slate-100" /></div> : <div className={loading ? 'space-y-3 opacity-60 transition-opacity duration-150 pointer-events-none' : 'space-y-3 transition-opacity duration-150'}>
            {current.length ? <progress aria-label="Progres tanggal aktif" className="block h-2 w-full accent-emerald-600" max={current.length} value={done}/> :
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm">
                <div><strong>{tr('Tidak ada tugas sesuai tanggal dan filter.','No tasks for this date and filter.')}</strong>
                  {next && <p>{next>activeDate?'Jadwal berikutnya':'Jadwal sebelumnya'} · {formatReadableDateId(next)}</p>}</div>
                {next && <button type="button" className={primary} onClick={()=>selectDate(next)}>{tr('Buka jadwal','Open schedule')}</button>}
                {(searchQuery || qrVerified) && <button type="button" className={btn} onClick={()=>{setSearchQuery('');setQrState(null);}}>Reset</button>}
              </div>}
            {groups.slice(0,limit).map(([key,items],index)=>{
              const first=items[0];
              const preview=first.date!==activeDate;
              const count=items.filter(complete).length;
              const closed=collapsed[key] ?? (index>0);
              const pic=[...new Set(items.map(t=>t.responsible_party).filter(Boolean))].join(', ');
              return <section key={key} className="rounded-xl border border-slate-200">
                <button type="button" className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left" aria-expanded={!closed}
                  onClick={()=>setCollapsed(prev=>({...prev,[key]:!closed}))}>
                  <span className="min-w-0 break-words">
                    {preview && <span className="block text-xs font-semibold text-sky-700">Pratinjau · {formatReadableDateId(first.date)}</span>}
                    <strong className="text-[15px]">{first.equipment}</strong>
                    <span className="block text-xs text-slate-600">PIC · {pic || '—'}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{count}/{items.length} {closed?'▸':'▾'}</span>
                </button>
                {!closed && <div className="divide-y divide-slate-100">
                  {preview && <button type="button" className={btn+' m-2'} onClick={()=>selectDate(first.date)}>Buka {formatReadableDateId(first.date)}</button>}
                  {items.map(pm=>{
                    const id=String(pm.id_jadwal);
                    const expanded=expandedTask===id;
                    const ng=/^ng/i.test(pm.status);
                    const finished=complete(pm);
                    const cond=getConditionVisual(pm.kondisi_mesin);
                    const day=getDayInfo(pm.date,todayIso);
                    const tone=ng?'bg-rose-100 text-rose-800':finished?'bg-emerald-100 text-emerald-800':'bg-sky-50 text-sky-800';
                    return <article key={id} className="min-w-0 px-3">
                      <button type="button" className="scale-100! flex min-h-16 w-full flex-wrap items-center justify-between gap-2 py-3 text-left" aria-expanded={expanded}
                        onClick={()=>setExpandedTask(expanded?null:id)}>
                        <span className="min-w-0 flex-[1_1_190px] break-words">
                          <span className="block text-sm font-semibold leading-5">{pm.maintenance_task}</span>
                          <span className="text-xs text-slate-500">{pm.kode_task} · {pm.sub_equipment} · {pm.frequency}</span>
                        </span>
                        <span className={'rounded-md px-2 py-1 text-xs font-semibold '+tone}>{ng?'NG':finished?'Selesai':'Terjadwal'} {expanded?'⌃':'⌄'}</span>
                      </button>
                      {expanded && <div className="space-y-2 pb-3 text-sm">
                        <div className="flex flex-wrap gap-2 text-xs font-semibold">
                          <span className={'rounded px-2 py-1 '+cond.badgeClass}>{cond.label}</span>
                          <span className={'rounded px-2 py-1 '+day.badgeClass}>{day.dayLabel} · {day.formattedDate}</span>
                        </div>
                        <p>PIC · {pm.responsible_party || '—'} {pm.durasi_menit>0 && ' · '+pm.durasi_menit+' mnt'}</p>
                        {pm.metode_pemeriksaan && <p>Metode · {pm.metode_pemeriksaan}</p>}
                        {pm.kriteria_standar && <p>Kriteria · {pm.kriteria_standar}</p>}
                        {pm.comment && <p className="break-words">{pm.comment}</p>}
                        {(pm.is_predictive || (Array.isArray(pm.measurement_points) && pm.measurement_points.length > 0) || (Array.isArray(pm.measurements) && pm.measurements.length > 0)) && (!preview || finished) && renderPredictive?.(pm)}
                        {preview && !finished && Array.isArray(pm.measurement_points) && pm.measurement_points.length > 0 && (
                          <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2.5 text-xs">
                            <p className="font-bold text-sky-900">
                              Titik ukur yang akan diisi ({pm.measurement_points.length}):
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {pm.measurement_points.map((pt) => (
                                <span key={pt.point_key} className="rounded border border-sky-200 bg-white px-2 py-0.5 font-semibold text-slate-700">
                                  {pt.point_label} ({pt.unit})
                                </span>
                              ))}
                            </div>
                            <button type="button" className={primary} onClick={() => selectDate(first.date)}>
                              Buka {formatReadableDateId(first.date)} untuk mengisi
                            </button>
                          </div>
                        )}
                        {!preview && !finished && pm.measurement_config_failed && (
                          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                            <p className="font-bold">
                              {tr('Penyimpanan checklist diblokir', 'Checklist saving blocked')}
                            </p>
                            <p className="mt-0.5">
                              {pm.measurement_config_error ||
                                tr('Konfigurasi titik pengukuran wajib gagal dimuat. Muat ulang daftar PM sebelum menyimpan.', 'Required measurement points configuration failed to load. Reload PM list before saving.')}
                            </p>
                          </div>
                        )}
                        {!preview && !finished && <div className="flex flex-wrap gap-2">
                          {canExecute && <>
                            {(['OK','NG'] as const).map(v=><button type="button" key={v} disabled={saving || Boolean(pm.measurement_config_failed)}
                              aria-pressed={choice[id]===v} className={btn+(choice[id]===v?' ring-2 ring-sky-600':'')}
                              onClick={()=>setChoice(prev=>({...prev,[id]:v}))}>{choice[id]===v?'✓ ':''}{v}</button>)}
                            <button type="button" className={primary} disabled={saving || !choice[id] || Boolean(pm.measurement_config_failed)} onClick={()=>onCheckPm(pm,choice[id])}>{tr('Simpan hasil','Save result')}</button>
                          </>}
                          {isAdmin && <button type="button" className={btn} disabled={saving} onClick={()=>onReassignSingle(pm)}>Ganti PIC</button>}
                        </div>}
                      </div>}
                    </article>
                  })}
                </div>}
              </section>
            })}
            {groups.length>limit && <button type="button" className={btn} onClick={()=>setLimit(n=>n+12)}>Lihat lebih banyak</button>}
            {isServerPaginated && pmTotalPages! > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <span>
                  {tr('Halaman', 'Page')} <strong>{pmPage}</strong> / {pmTotalPages} ({tr('Menampilkan', 'Showing')} {pmList.length} / {serverTotalCount} {tr('tugas', 'tasks')})
                </span>
                <div className="flex items-center gap-1.5">
                  <button type="button" className={btn} disabled={pmPage! <= 1 || loading} onClick={() => onChangePage!(pmPage! - 1)}>Prev</button>
                  <button type="button" className={btn} disabled={pmPage! >= pmTotalPages! || loading} onClick={() => onChangePage!(pmPage! + 1)}>Next</button>
                </div>
              </div>
            )}
          </div>}
        </div>
      </div>
    </section>
  );
}
