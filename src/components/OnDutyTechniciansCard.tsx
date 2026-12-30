'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type DutyGroupKey =
  | 'STAFF_SUPERVISOR'
  | 'MEKANIK'
  | 'ELEKTRIK'
  | 'UTILITY_POWER'
  | 'LAINNYA';

type ViewMode = 'NOW' | 'S1' | 'S2' | 'S3' | 'OT';

interface DutyPerson {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  groupKey: DutyGroupKey;
  groupLabel: string;
  groupOrder: number;
  shiftCode: string;
  regularTime: string;
  otHours: number;
  otStart: string | null;
  otEnd: string | null;
  otReason: string | null;
  isOnRegularNow: boolean;
  isOnOtNow: boolean;
  isOnDutyNow: boolean;
  dutyModeLabel: string;
}

interface OnDutyPayload {
  todayIso: string;
  dayName: string;
  dayIndex: number;
  nowTimeWib: string;
  currentShift: 'S1' | 'S2' | 'S3' | 'OT' | 'OFF';
  currentShiftLabel: string;
  currentShiftHours: string;
  hasSchedule: boolean;
  scheduleDocNo: string | null;
  scheduleStatus: string | null;
  hasUnapprovedSchedule?: boolean;
  isApprovedSchedule?: boolean;
  onDutyNow: DutyPerson[];
  todayByShift: {
    S1: DutyPerson[];
    S2: DutyPerson[];
    S3: DutyPerson[];
    OT: DutyPerson[];
  };
}

const GROUP_STYLE: Record<
  DutyGroupKey,
  { badge: string; avatar: string; short: string; label: string }
> = {
  STAFF_SUPERVISOR: {
    badge: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    avatar: 'bg-indigo-600 text-white',
    short: 'Staff/Spv',
    label: 'Staff / Supervisor',
  },
  MEKANIK: {
    badge: 'border-sky-200 bg-sky-50 text-sky-700',
    avatar: 'bg-sky-600 text-white',
    short: 'Mekanik',
    label: 'Mekanik',
  },
  ELEKTRIK: {
    badge: 'border-amber-200 bg-amber-50 text-amber-800',
    avatar: 'bg-amber-600 text-white',
    short: 'Elektrik',
    label: 'Elektrik',
  },
  UTILITY_POWER: {
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    avatar: 'bg-emerald-600 text-white',
    short: 'Utility',
    label: 'Utility & Power',
  },
  LAINNYA: {
    badge: 'border-slate-200 bg-slate-100 text-slate-700',
    avatar: 'bg-slate-600 text-white',
    short: 'Lainnya',
    label: 'Maintenance',
  },
};

const CORE_GROUPS: DutyGroupKey[] = [
  'STAFF_SUPERVISOR',
  'MEKANIK',
  'ELEKTRIK',
  'UTILITY_POWER',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function fmtShortDateId(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const idx = Number(m[2]) - 1;
  return `${Number(m[3])} ${months[idx] || m[2]} ${m[1]}`;
}

export default function OnDutyTechniciansCard({
  onOpenSchedule,
  className = '',
}: {
  onOpenSchedule?: () => void;
  className?: string;
}) {
  const [data, setData] = useState<OnDutyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('NOW');

  const loadOnDuty = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/shift-schedule/on-duty', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Gagal memuat jadwal on duty.');
        return;
      }
      setData(json as OnDutyPayload);
      setError(null);
    } catch {
      setError('Gagal terhubung ke server jadwal shift.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initTimer = window.setTimeout(() => { void loadOnDuty(false); }, 0);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void loadOnDuty(true);
    }, 900_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, [loadOnDuty]);

  const activeList = useMemo<DutyPerson[]>(() => {
    if (!data) return [];
    if (viewMode === 'NOW') return data.onDutyNow;
    return data.todayByShift[viewMode] || [];
  }, [data, viewMode]);

  const groupCounts = useMemo(() => {
    const counts: Record<DutyGroupKey, number> = {
      STAFF_SUPERVISOR: 0,
      MEKANIK: 0,
      ELEKTRIK: 0,
      UTILITY_POWER: 0,
      LAINNYA: 0,
    };
    for (const p of activeList) {
      counts[p.groupKey] = (counts[p.groupKey] || 0) + 1;
    }
    return counts;
  }, [activeList]);

  const tabs: Array<{ key: ViewMode; label: string; count: number }> = useMemo(() => {
    if (!data) return [];
    const base: Array<{ key: ViewMode; label: string; count: number }> = [
      { key: 'NOW', label: 'On Duty', count: data.onDutyNow.length },
      { key: 'S1', label: 'S1', count: data.todayByShift.S1.length },
      { key: 'S2', label: 'S2', count: data.todayByShift.S2.length },
      { key: 'S3', label: 'S3', count: data.todayByShift.S3.length },
    ];
    if (data.todayByShift.OT.length > 0) {
      base.push({ key: 'OT', label: 'OT', count: data.todayByShift.OT.length });
    }
    return base;
  }, [data]);

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`.trim()}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <h3 className="truncate text-sm font-extrabold text-slate-900">
              Teknisi On Duty
            </h3>
          </div>
          {data ? (
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">
              {data.dayName}, {fmtShortDateId(data.todayIso)} · {data.nowTimeWib} WIB ·{' '}
              <span className="font-bold text-sky-700">
                {data.currentShiftLabel} ({data.currentShiftHours})
              </span>
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-slate-500">
              Memuat jadwal shift berjalan...
            </p>
          )}
        </div>

        {onOpenSchedule && (
          <button
            type="button"
            onClick={onOpenSchedule}
            className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-100"
          >
            Jadwal Shift →
          </button>
        )}
      </div>

      {/* Tab Shift Cepat */}
      {data && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => {
            const active = viewMode === t.key;
            const isCurrentShiftTab =
              t.key !== 'NOW' && data.currentShift === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setViewMode(t.key)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? 'border-sky-600 bg-sky-600 text-white shadow-sm'
                    : isCurrentShiftTab
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Ringkasan 4 Bidang */}
      {data && (data.hasSchedule || data.onDutyNow.length > 0) && (
        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
          {CORE_GROUPS.map((gKey) => {
            const meta = GROUP_STYLE[gKey];
            const count = groupCounts[gKey] || 0;
            return (
              <div
                key={gKey}
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  count > 0 ? meta.badge : 'border-slate-200/80 bg-slate-50/70 text-slate-400'
                }`}
              >
                <span className="truncate font-semibold">{meta.label}</span>
                <span className="ml-1.5 shrink-0 font-extrabold tabular-nums">{count}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Daftar Personel */}
      <div className="mt-3">
        {loading && !data ? (
          <div className="space-y-2 py-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-11 animate-pulse rounded-xl bg-slate-100"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        ) : !data || (!data.isApprovedSchedule && (viewMode !== 'NOW' || data.onDutyNow.length === 0)) ? (
          <div className={`rounded-xl border border-dashed px-3.5 py-4 text-center ${data?.hasUnapprovedSchedule ? 'border-amber-300 bg-amber-50/80' : 'border-slate-300 bg-slate-50/80'}`}>
            <p className={`text-xs font-bold ${data?.hasUnapprovedSchedule ? 'text-amber-900' : 'text-slate-700'}`}>
              {data?.hasUnapprovedSchedule
                ? 'Jadwal shift resmi belum disetujui Plant Manager'
                : 'Jadwal shift pekan ini belum tersedia'}
            </p>
            <p className={`mt-1 text-[11px] ${data?.hasUnapprovedSchedule ? 'text-amber-800' : 'text-slate-500'}`}>
              {data?.hasUnapprovedSchedule
                ? `Status saat ini: ${data.scheduleStatus === 'MENUNGGU_APPROVE_PM' ? 'Menunggu Persetujuan Plant Manager' : data.scheduleStatus === 'MENUNGGU_CHECK_MGR' ? 'Menunggu Pemeriksaan Manager Maintenance' : 'Draft'}. Daftar Teknisi On Duty hanya menggunakan jadwal resmi yang telah disetujui Plant Manager.`
                : 'Buat dan ajukan jadwal di menu Jadwal Shift hingga disetujui Plant Manager agar daftar personel On Duty tampil otomatis.'}
            </p>
            {onOpenSchedule && (
              <button
                type="button"
                onClick={onOpenSchedule}
                className="mt-2.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700"
              >
                {data?.hasUnapprovedSchedule ? 'Lihat / Proses Jadwal Shift' : 'Isi Jadwal Shift'}
              </button>
            )}
          </div>
        ) : activeList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-center text-xs text-slate-500">
            {viewMode === 'NOW'
              ? `Tidak ada teknisi terjadwal on duty saat ini (${data.currentShiftLabel}).`
              : `Tidak ada teknisi terjadwal pada ${viewMode} hari ini.`}
          </div>
        ) : (
          <div className="max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
            {activeList.map((p) => {
              const gMeta = GROUP_STYLE[p.groupKey] || GROUP_STYLE.LAINNYA;
              const showSubtitle =
                p.nama_panggilan &&
                p.nama_panggilan.toLowerCase() !== p.nama_karyawan.toLowerCase();

              return (
                <div
                  key={`${p.id_teknisi}-${viewMode}`}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/50 px-3 py-2 transition hover:border-sky-200 hover:bg-white"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold shadow-xs ${gMeta.avatar}`}
                    >
                      {getInitials(p.nama_karyawan)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-bold text-slate-900">
                          {p.nama_karyawan}
                        </p>
                        {showSubtitle && (
                          <span className="text-[10px] font-semibold text-slate-400">
                            ({p.nama_panggilan})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold leading-none ${gMeta.badge}`}
                        >
                          {p.groupLabel}
                        </span>
                        {p.otHours > 0 && (
                          <span className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-rose-700">
                            OT {p.otStart && p.otEnd ? `${p.otStart}–${p.otEnd}` : `+${p.otHours}j`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                        p.isOnDutyNow
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {p.shiftCode === 'OFF' && p.otHours > 0 ? 'OT' : p.shiftCode}
                    </span>
                    <p className="mt-0.5 text-[10px] font-medium tabular-nums text-slate-500">
                      {p.shiftCode === 'OFF' && p.otStart && p.otEnd
                        ? `${p.otStart}–${p.otEnd}`
                        : p.regularTime}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
