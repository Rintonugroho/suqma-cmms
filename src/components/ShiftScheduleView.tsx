'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { canApprovePp, canCheckPp, isCmmsAdmin } from '@/lib/roles';
import { findSignatureByName, type SignatureMapEntry } from '@/lib/signature';
import {
  addDaysIso,
  DAY_NAMES_ID,
  DAY_SHORT_ID,
  formatFullDateId,
  formatShortDateId,
  getDefaultTargetMondayWib,
  getMondayOfWeek,
  getRegularTimeForDay,
  getSaturdayExtendPreset,
  getScheduleStatusMeta,
  getTodayWibIso,
  OT_REASONS,
  rotateShiftCode,
  SHIFT_CODES,
  SHIFT_META,
  SUNDAY_OT_PRESETS,
  type ShiftCode,
} from '@/lib/shiftSchedule';

interface ShiftUser {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: string;
}

interface PersonnelRow {
  employeeNik?: string;
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  role_akses: string;
}

interface ScheduleHeader {
  id: number;
  doc_no: string;
  week_start: string;
  week_end: string;
  status: string;
  revision_no: number;
  notes: string;
  created_by: string | null;
  created_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  checked_by: string | null;
  checked_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_note: string;
  hrd_submitted_by: string | null;
  hrd_submitted_at: string | null;
  hrd_receiver_name: string;
  hrd_note: string;
}

interface CellData {
  shift_code: ShiftCode;
  ot_hours: number;
  ot_start: string;
  ot_end: string;
  ot_reason: string;
  note: string;
}

interface RecentWeekRow {
  id: number;
  doc_no: string;
  week_start: string;
  week_end: string;
  status: string;
  revision_no: number;
}

interface ApiPayload {
  week_start: string;
  week_end: string;
  dates: string[];
  suggested_doc_no: string;
  schedule: ScheduleHeader | null;
  personnel: PersonnelRow[];
  items: Array<{
    id_teknisi: number;
    work_date: string;
    shift_code: ShiftCode;
    ot_hours: number;
    ot_start: string;
    ot_end: string;
    ot_reason: string;
    note: string;
  }>;
  recentWeeks: RecentWeekRow[];
}

interface WarningEntry {
  id: string;
  category: 'COVERAGE' | 'ROTATION' | 'OTHER';
  message: string;
  personId?: number;
  dayIndex?: number;
  shiftCode?: 'S1' | 'S2' | 'S3';
}

const DAY_NAMES_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const DAY_SHORT_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_FULL_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;
const MONTH_FULL_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;
const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function cellKey(idTeknisi: number, workDate: string): string {
  return `${idTeknisi}|${workDate}`;
}

function defaultCell(dayIndex: number, isUnset = false): CellData {
  return {
    shift_code: dayIndex === 6 || isUnset ? 'OFF' : 'S1',
    ot_hours: 0,
    ot_start: '',
    ot_end: '',
    ot_reason: '',
    note: '',
  };
}

function fmtWib(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    d.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDotTime(range: string): string {
  if (!range || range === '-') return '-';
  return range.replace(/:/g, '.');
}

function formatWeekRangeLabel(weekStart: string, weekEnd: string, lang: 'id' | 'en'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnd)) {
    return '-';
  }
  const [y1, m1, d1] = weekStart.split('-').map(Number);
  const [y2, m2, d2] = weekEnd.split('-').map(Number);
  const monthsFull = lang === 'en' ? MONTH_FULL_EN : MONTH_FULL_ID;
  const monthsShort = lang === 'en' ? MONTH_SHORT_EN : MONTH_SHORT_ID;

  if (y1 === y2 && m1 === m2) {
    return `${d1} – ${d2} ${monthsFull[m1 - 1]} ${y1}`;
  }
  if (y1 === y2) {
    return `${d1} ${monthsShort[m1 - 1]} – ${d2} ${monthsShort[m2 - 1]} ${y1}`;
  }
  return `${d1} ${monthsShort[m1 - 1]} ${y1} – ${d2} ${monthsShort[m2 - 1]} ${y2}`;
}

function formatDayShortNum(iso: string, dayIdx: number, lang: 'id' | 'en'): string {
  const shortDay = lang === 'en' ? DAY_SHORT_EN[dayIdx] : DAY_SHORT_ID[dayIdx];
  const dayNum = Number(iso.split('-')[2] || 0);
  return `${shortDay} ${dayNum}`;
}

function formatDayCommaShort(iso: string, dayIdx: number, lang: 'id' | 'en'): string {
  const fullDay = lang === 'en' ? DAY_NAMES_EN[dayIdx] : DAY_NAMES_ID[dayIdx];
  const [, m, d] = iso.split('-').map(Number);
  const shortMon = (lang === 'en' ? MONTH_SHORT_EN : MONTH_SHORT_ID)[m - 1] || '';
  return `${fullDay}, ${d} ${shortMon}`;
}

function getInitials(name: string): string {
  const parts = String(name || 'U').trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(name || 'U').trim().slice(0, 2).toUpperCase();
}

function getShiftPeriodName(code: ShiftCode, lang: 'id' | 'en'): string {
  switch (code) {
    case 'S1':
      return lang === 'en' ? 'Shift 1 · Morning' : 'Shift 1 · Pagi';
    case 'S2':
      return lang === 'en' ? 'Shift 2 · Afternoon' : 'Shift 2 · Sore';
    case 'S3':
      return lang === 'en' ? 'Shift 3 · Night' : 'Shift 3 · Malam';
    case 'CT':
      return lang === 'en' ? 'Annual Leave' : 'Cuti';
    case 'IZ':
      return lang === 'en' ? 'Permit / Sick' : 'Izin / Sakit';
    default:
      return lang === 'en' ? 'Day Off' : 'Libur · OFF';
  }
}

function getShiftBadgeTone(code: ShiftCode, otHours = 0, isConflict = false): string {
  if (isConflict) {
    return 'bg-[#FEF2F2] border-[#FCA5A5] text-[#B91C1C] dark:bg-rose-950/60 dark:border-rose-700 dark:text-rose-200';
  }
  if (otHours > 0 && code === 'OFF') {
    return 'bg-[#ECFDF5] border-[#6EE7B7] text-[#047857] dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-200';
  }
  switch (code) {
    case 'S1':
      return 'bg-[#F0F9FF] border-[#7DD3FC] text-[#075985] dark:bg-sky-950/60 dark:border-sky-700 dark:text-sky-200';
    case 'S2':
      return 'bg-[#FFF7ED] border-[#FDBA74] text-[#9A3412] dark:bg-orange-950/60 dark:border-orange-700 dark:text-orange-200';
    case 'S3':
      return 'bg-[#F5F3FF] border-[#C4B5FD] text-[#5B21B6] dark:bg-violet-950/60 dark:border-violet-700 dark:text-violet-200';
    case 'CT':
      return 'bg-[#FDF2F8] border-[#F9A8D4] text-[#9D174D] dark:bg-pink-950/60 dark:border-pink-700 dark:text-pink-200';
    case 'IZ':
      return 'bg-[#FEF2F2] border-[#FCA5A5] text-[#B91C1C] dark:bg-rose-950/60 dark:border-rose-700 dark:text-rose-200';
    default:
      return 'bg-[#F1F5F9] border-[#CBD5E1] text-[#475569] dark:bg-slate-800/80 dark:border-slate-600 dark:text-slate-300';
  }
}

function getPersonalCardSurface(code: ShiftCode, isToday: boolean, otHours: number): string {
  if (isToday) {
    return 'bg-[#0284C7] border-[#0284C7] text-white shadow-sm';
  }
  if (otHours > 0 && code === 'OFF') {
    return 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46] dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200';
  }
  switch (code) {
    case 'S1':
      return 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0F172A] dark:bg-sky-950/40 dark:border-sky-800/80 dark:text-slate-100';
    case 'S2':
      return 'bg-[#FFF7ED] border-[#FED7AA] text-[#0F172A] dark:bg-orange-950/40 dark:border-orange-800/80 dark:text-slate-100';
    case 'S3':
      return 'bg-[#F5F3FF] border-[#DDD6FE] text-[#0F172A] dark:bg-violet-950/40 dark:border-violet-800/80 dark:text-slate-100';
    case 'CT':
      return 'bg-[#FDF2F8] border-[#FBCFE8] text-[#0F172A] dark:bg-pink-950/40 dark:border-pink-800/80 dark:text-slate-100';
    case 'IZ':
      return 'bg-[#FEF2F2] border-[#FECACA] text-[#0F172A] dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-slate-100';
    default:
      return 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300';
  }
}

function getPersonalInnerPill(code: ShiftCode, isToday: boolean, otHours: number): string {
  if (isToday) {
    return 'bg-white/20 text-white border border-white/25';
  }
  if (otHours > 0 && code === 'OFF') {
    return 'bg-[#D1FAE5] text-[#047857] dark:bg-emerald-900/70 dark:text-emerald-200';
  }
  switch (code) {
    case 'S1':
      return 'bg-[#DFF2FE] text-[#075985] dark:bg-sky-900/70 dark:text-sky-200';
    case 'S2':
      return 'bg-[#FFEDD5] text-[#9A3412] dark:bg-orange-900/70 dark:text-orange-200';
    case 'S3':
      return 'bg-[#EDE9FE] text-[#5B21B6] dark:bg-violet-900/70 dark:text-violet-200';
    case 'CT':
      return 'bg-[#FCE7F3] text-[#9D174D] dark:bg-pink-900/70 dark:text-pink-200';
    case 'IZ':
      return 'bg-[#FEE2E2] text-[#B91C1C] dark:bg-rose-900/70 dark:text-rose-200';
    default:
      return 'bg-[#E2E8F0] text-[#475569] dark:bg-slate-700 dark:text-slate-200';
  }
}

function getHeroCardTone(code: ShiftCode, otHours: number): string {
  if (otHours > 0 && code === 'OFF') return 'bg-[#059669] text-white';
  switch (code) {
    case 'S1':
      return 'bg-[#0284C7] text-white';
    case 'S2':
      return 'bg-[#C2410C] text-white';
    case 'S3':
      return 'bg-[#5B21B6] text-white';
    case 'CT':
      return 'bg-[#9D174D] text-white';
    case 'IZ':
      return 'bg-[#B91C1C] text-white';
    default:
      return 'bg-[#334155] text-white';
  }
}

function getStatusPillPresentation(
  status: string,
  lang: 'id' | 'en'
): { label: string; cls: string; icon: 'check' | 'clock' | 'draft' | 'hrd' } {
  switch (String(status || '').toUpperCase()) {
    case 'APPROVED_PLANT_MGR':
      return {
        label: lang === 'en' ? 'Approved by Plant Manager' : 'Disetujui Plant Manager',
        cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
        icon: 'check',
      };
    case 'SUBMITTED_HRD':
      return {
        label: lang === 'en' ? 'Submitted to HRD' : 'Diserahkan ke HRD',
        cls: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
        icon: 'hrd',
      };
    case 'MENUNGGU_APPROVE_PM':
      return {
        label: lang === 'en' ? 'Pending Plant Manager Approval' : 'Menunggu Persetujuan Plant Mgr',
        cls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
        icon: 'clock',
      };
    case 'MENUNGGU_CHECK_MGR':
      return {
        label: lang === 'en' ? 'Pending Manager Review' : 'Menunggu Pemeriksaan Manager',
        cls: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
        icon: 'clock',
      };
    default:
      return {
        label: lang === 'en' ? 'Draft' : 'Draft',
        cls: 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
        icon: 'draft',
      };
  }
}

function IconSvg({
  name,
  className = 'h-4 w-4',
}: {
  name:
    | 'printer'
    | 'excel'
    | 'chevronLeft'
    | 'chevronRight'
    | 'chevronDown'
    | 'users'
    | 'clock'
    | 'warning'
    | 'checkCircle'
    | 'search'
    | 'sun'
    | 'sunset'
    | 'moon'
    | 'calendarOff'
    | 'user'
    | 'fileText'
    | 'history'
    | 'more'
    | 'refresh'
    | 'calendar'
    | 'x'
    | 'edit';
  className?: string;
}) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (name) {
    case 'printer':
      return (
        <svg {...common}>
          <path d="M6 9V2h12v7" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" rx="1" />
        </svg>
      );
    case 'excel':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="m9.5 12.5 5 5" />
          <path d="m14.5 12.5-5 5" />
        </svg>
      );
    case 'chevronLeft':
      return (
        <svg {...common}>
          <path d="m15 18-6-6 6-6" />
        </svg>
      );
    case 'chevronRight':
      return (
        <svg {...common}>
          <path d="m9 18 6-6-6-6" />
        </svg>
      );
    case 'chevronDown':
      return (
        <svg {...common}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    case 'users':
      return (
        <svg {...common}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...common}>
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      );
    case 'checkCircle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>
      );
    case 'sunset':
      return (
        <svg {...common}>
          <path d="M12 10V2" />
          <path d="m4.93 10.93 1.41 1.41" />
          <path d="M2 18h2" />
          <path d="M20 18h2" />
          <path d="m19.07 10.93-1.41 1.41" />
          <path d="M22 22H2" />
          <path d="M16 18a4 4 0 0 0-8 0" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      );
    case 'calendarOff':
      return (
        <svg {...common}>
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M3 10h18" />
          <path d="m9.5 14.5 5 5" />
          <path d="m14.5 14.5-5 5" />
        </svg>
      );
    case 'user':
      return (
        <svg {...common}>
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case 'fileText':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
          <path d="M10 9H8" />
        </svg>
      );
    case 'history':
      return (
        <svg {...common}>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'more':
      return (
        <svg {...common}>
          <circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
          <path d="M16 16h5v5" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M3 10h18" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...common}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      );
  }
}

export default function ShiftScheduleView({
  currentUser,
  notificationRequest,
}: {
  currentUser: ShiftUser;
  notificationRequest?: { week: string } | null;
}) {
  const { lang, tr } = useAppPreferences();
  const canEdit = isCmmsAdmin(currentUser.role_akses);
  const canCheck = canCheckPp(currentUser.role_akses);
  const canApprove = canApprovePp(currentUser.role_akses);
  const isManagerialRole = canEdit || canCheck || canApprove;

  const [weekStart, setWeekStart] = useState<string>(() => getDefaultTargetMondayWib());
  const [payload, setPayload] = useState<ApiPayload | null>(null);
  const [grid, setGrid] = useState<Record<string, CellData>>({});
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [seksiFilter, setSeksiFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'S1' | 'S2' | 'S3' | 'OFF' | 'OT' | 'LEAVE'>('ALL');
  const [searchPerson, setSearchPerson] = useState('');

  const [warningsOpen, setWarningsOpen] = useState(false);
  const [highlightTarget, setHighlightTarget] = useState<{ personId?: number; dayIndex?: number } | null>(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [openAccordions, setOpenAccordions] = useState<{
    hours: boolean;
    notes: boolean;
    history: boolean;
  }>({ hours: false, notes: false, history: false });

  const [mobileTab, setMobileTab] = useState<'MY' | 'TEAM'>(() => (canEdit ? 'TEAM' : 'MY'));
  const [mobileDayIdx, setMobileDayIdx] = useState<number>(0);
  const [mobileShiftGroupsOpen, setMobileShiftGroupsOpen] = useState<Record<string, boolean>>({
    S1: true,
    S2: true,
    S3: true,
    OFF: false,
    LEAVE: true,
  });

  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const weekPickerRef = useRef<HTMLDivElement | null>(null);
  const teamTableRef = useRef<HTMLDivElement | null>(null);

  const [editingCell, setEditingCell] = useState<{
    person: PersonnelRow;
    date: string;
    dayIndex: number;
  } | null>(null);
  const [modalShift, setModalShift] = useState<ShiftCode>('S1');
  const [modalOtHours, setModalOtHours] = useState<string>('0');
  const [modalOtStart, setModalOtStart] = useState('');
  const [modalOtEnd, setModalOtEnd] = useState('');
  const [modalOtReason, setModalOtReason] = useState('');
  const [modalNote, setModalNote] = useState('');

  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectNote, setRejectNote] = useState('');

  const [showHrdModal, setShowHrdModal] = useState(false);
  const [hrdReceiver, setHrdReceiver] = useState('HRD');
  const [hrdNote, setHrdNote] = useState('');
  const [unsetKeys, setUnsetKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(t)) {
        setActionsMenuOpen(false);
      }
      if (weekPickerRef.current && !weekPickerRef.current.contains(t)) {
        setWeekPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const loadWeek = useCallback(async (targetMonday: string) => {
    setLoading(true);
    setNotice(null);
    setHighlightTarget(null);
    try {
      const res = await fetch(
        `/api/shift-schedule?week_start=${encodeURIComponent(targetMonday)}`,
        { cache: 'no-store' }
      );
      const d = (await res.json()) as ApiPayload & { error?: string };
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat jadwal shift.' });
        return;
      }

      setPayload(d);
      setWeekStart(d.week_start);
      setNotes(d.schedule?.notes || '');

      const nextGrid: Record<string, CellData> = {};
      const nextUnset = new Set<string>();
      const itemLookup = new Map(d.items.map((it) => [cellKey(it.id_teknisi, it.work_date), it]));

      for (const p of d.personnel) {
        d.dates.forEach((dt, dayIdx) => {
          const k = cellKey(p.id_teknisi, dt);
          const found = itemLookup.get(k);
          if (found) {
            nextGrid[k] = {
              shift_code: dayIdx === 6 ? 'OFF' : found.shift_code,
              ot_hours: Number(found.ot_hours || 0),
              ot_start: found.ot_start || '',
              ot_end: found.ot_end || '',
              ot_reason: found.ot_reason || '',
              note: found.note || '',
            };
          } else {
            const markUnset = dayIdx < 6;
            nextGrid[k] = defaultCell(dayIdx, markUnset);
            if (markUnset) nextUnset.add(k);
          }
        });
      }

      setGrid(nextGrid);
      setUnsetKeys(nextUnset);
      setDirty(false);

      const today = getTodayWibIso();
      const idxToday = d.dates.indexOf(today);
      setMobileDayIdx(idxToday >= 0 ? idxToday : 0);
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (notificationRequest && (busy || (payload && loading))) return;
    if (
      dirty &&
      !confirm(
        tr(
          'Perubahan belum disimpan. Buka jadwal dari notifikasi dan abaikan perubahan?',
          'Unsaved changes will be lost. Open schedule from notification?'
        )
      )
    ) {
      return;
    }
    const targetWeek = notificationRequest?.week ?? weekStart;
    const timer = window.setTimeout(() => {
      void loadWeek(targetWeek);
    }, 0);
    return () => window.clearTimeout(timer);
    // Hanya muat saat mulai atau saat notifikasi diklik, bukan saat pengguna mengedit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notificationRequest, loadWeek]);

  const schedule = payload?.schedule ?? null;
  const dates = useMemo(() => payload?.dates ?? [], [payload]);
  const personnel = useMemo(() => payload?.personnel ?? [], [payload]);
  const status = schedule?.status || 'DRAFT';
  const isLocked = status === 'APPROVED_PLANT_MGR' || status === 'SUBMITTED_HRD';
  const isEditable = canEdit && !isLocked;
  const todayIso = getTodayWibIso();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const currentWeekMonday = getMondayOfWeek(todayIso);

  const seksiOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of personnel) {
      if (p.seksi_line) set.add(p.seksi_line);
    }
    return Array.from(set);
  }, [personnel]);

  const myPerson = useMemo(
    () => personnel.find((p) => p.id_teknisi === currentUser.id_teknisi) || null,
    [personnel, currentUser.id_teknisi]
  );

  const effectiveMobileTab: 'MY' | 'TEAM' = !myPerson ? 'TEAM' : mobileTab;

  const analytics = useMemo(() => {
    const daily = dates.map(() => ({ S1: 0, S2: 0, S3: 0, OFF: 0, OT: 0 }));
    const otList: Array<{
      person: PersonnelRow;
      date: string;
      dayIndex: number;
      cell: CellData;
    }> = [];

    let satExtendCount = 0;
    let satExtendHours = 0;
    let sunOtCount = 0;
    let sunOtHours = 0;
    let totalOtHours = 0;

    const coverageWarnings: WarningEntry[] = [];
    const rotationWarnings: WarningEntry[] = [];
    const otherWarnings: WarningEntry[] = [];
    const conflictCellKeys = new Set<string>();

    for (const p of personnel) {
      let activeDays = 0;
      let prevShift: ShiftCode | null = null;
      let turnaroundDayIdx: number | null = null;

      dates.forEach((dt, idx) => {
        const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
        const code: ShiftCode = idx === 6 ? 'OFF' : c.shift_code;

        if (code === 'S1') daily[idx].S1 += 1;
        else if (code === 'S2') daily[idx].S2 += 1;
        else if (code === 'S3') daily[idx].S3 += 1;
        else daily[idx].OFF += 1;

        if (code === 'S1' || code === 'S2' || code === 'S3' || c.ot_hours > 0) {
          activeDays += 1;
        }

        if (prevShift === 'S3' && code === 'S1') {
          turnaroundDayIdx = idx;
          conflictCellKeys.add(cellKey(p.id_teknisi, dt));
        }
        prevShift = code;

        if (c.ot_hours > 0) {
          daily[idx].OT += 1;
          totalOtHours += c.ot_hours;
          if (idx === 5) {
            satExtendCount += 1;
            satExtendHours += c.ot_hours;
          } else if (idx === 6) {
            sunOtCount += 1;
            sunOtHours += c.ot_hours;
          }
          otList.push({ person: p, date: dt, dayIndex: idx, cell: c });
        }
      });

      if (turnaroundDayIdx !== null) {
        rotationWarnings.push({
          id: `rot-${p.id_teknisi}-${turnaroundDayIdx}`,
          category: 'ROTATION',
          personId: p.id_teknisi,
          dayIndex: turnaroundDayIdx,
          message:
            lang === 'en'
              ? `Tight turnaround: ${p.nama_panggilan} shifts directly from S3 night to S1 morning (${DAY_SHORT_EN[turnaroundDayIdx]}).`
              : `Transisi rapat: ${p.nama_panggilan} berpindah langsung dari S3 malam ke S1 pagi (${DAY_SHORT_ID[turnaroundDayIdx]}).`,
        });
      }
      if (activeDays >= 7) {
        otherWarnings.push({
          id: `fat-${p.id_teknisi}`,
          category: 'OTHER',
          personId: p.id_teknisi,
          message:
            lang === 'en'
              ? `7 consecutive workdays: ${p.nama_panggilan} is scheduled Mon–Sun without a day off.`
              : `7 hari kerja penuh: ${p.nama_panggilan} dijadwalkan aktif Senin–Minggu tanpa hari libur.`,
        });
      }
    }

    const mekanikList = personnel.filter((p) => p.seksi_line.toLowerCase().includes('mekan'));
    const elektrikList = personnel.filter((p) => p.seksi_line.toLowerCase().includes('elektr'));

    const isBlankUnstarted = !schedule && personnel.length > 0 && unsetKeys.size >= personnel.length * 6;
    if (dates.length === 7 && !isBlankUnstarted && personnel.length > 0) {
      for (let dIdx = 0; dIdx < 6; dIdx++) {
        const dt = dates[dIdx];
        for (const shift of ['S1', 'S2', 'S3'] as const) {
          if (daily[dIdx][shift] === 0) {
            coverageWarnings.push({
              id: `cov-empty-${dIdx}-${shift}`,
              category: 'COVERAGE',
              dayIndex: dIdx,
              shiftCode: shift,
              message:
                lang === 'en'
                  ? `${DAY_NAMES_EN[dIdx]} ${shift}: no personnel assigned (0).`
                  : `${DAY_NAMES_ID[dIdx]} ${shift} masih kosong (0 personel).`,
            });
            continue;
          }
          const hasMek = mekanikList.some((p) => grid[cellKey(p.id_teknisi, dt)]?.shift_code === shift);
          const hasElk = elektrikList.some((p) => grid[cellKey(p.id_teknisi, dt)]?.shift_code === shift);
          if (mekanikList.length > 0 && !hasMek) {
            coverageWarnings.push({
              id: `cov-mek-${dIdx}-${shift}`,
              category: 'COVERAGE',
              dayIndex: dIdx,
              shiftCode: shift,
              message:
                lang === 'en'
                  ? `${DAY_NAMES_EN[dIdx]} ${shift}: no Mechanical technician assigned.`
                  : `${DAY_NAMES_ID[dIdx]} ${shift} belum ada teknisi Mekanik.`,
            });
          }
          if (elektrikList.length > 0 && !hasElk) {
            coverageWarnings.push({
              id: `cov-elk-${dIdx}-${shift}`,
              category: 'COVERAGE',
              dayIndex: dIdx,
              shiftCode: shift,
              message:
                lang === 'en'
                  ? `${DAY_NAMES_EN[dIdx]} ${shift}: no Electrical technician assigned.`
                  : `${DAY_NAMES_ID[dIdx]} ${shift} belum ada teknisi Elektrik.`,
            });
          }
        }
      }
    }

    const allWarnings = [...coverageWarnings, ...rotationWarnings, ...otherWarnings];

    return {
      daily,
      otList,
      satExtendCount,
      satExtendHours,
      sunOtCount,
      sunOtHours,
      totalOtHours,
      coverageWarnings,
      rotationWarnings,
      otherWarnings,
      allWarnings,
      conflictCellKeys,
    };
  }, [dates, personnel, grid, lang, schedule, unsetKeys]);

  const filteredPersonnel = useMemo(() => {
    const q = searchPerson.trim().toLowerCase();
    return personnel.filter((p) => {
      if (seksiFilter !== 'ALL' && p.seksi_line !== seksiFilter) return false;
      if (q && !`${p.nama_karyawan} ${p.nama_panggilan} ${p.seksi_line} ${p.jabatan_role}`.toLowerCase().includes(q)) {
        return false;
      }
      if (shiftFilter !== 'ALL' && dates.length === 7) {
        const hasMatch = dates.some((dt, idx) => {
          const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
          const code = idx === 6 ? 'OFF' : c.shift_code;
          if (shiftFilter === 'OT') return c.ot_hours > 0;
          if (shiftFilter === 'LEAVE') return code === 'CT' || code === 'IZ';
          return code === shiftFilter;
        });
        if (!hasMatch) return false;
      }
      return true;
    });
  }, [personnel, seksiFilter, searchPerson, shiftFilter, dates, grid]);

  const mobileDayGroups = useMemo(() => {
    const dt = dates[mobileDayIdx];
    const groups: Record<'S1' | 'S2' | 'S3' | 'OFF' | 'LEAVE', Array<{ person: PersonnelRow; cell: CellData }>> = {
      S1: [],
      S2: [],
      S3: [],
      OFF: [],
      LEAVE: [],
    };
    if (!dt) return groups;

    const q = searchPerson.trim().toLowerCase();
    for (const p of personnel) {
      if (seksiFilter !== 'ALL' && p.seksi_line !== seksiFilter) continue;
      if (q && !`${p.nama_karyawan} ${p.nama_panggilan} ${p.seksi_line} ${p.jabatan_role}`.toLowerCase().includes(q)) {
        continue;
      }
      const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(mobileDayIdx);
      const code = mobileDayIdx === 6 ? 'OFF' : c.shift_code;
      if (shiftFilter === 'OT' && c.ot_hours <= 0) continue;
      if (shiftFilter === 'S1' && code !== 'S1') continue;
      if (shiftFilter === 'S2' && code !== 'S2') continue;
      if (shiftFilter === 'S3' && code !== 'S3') continue;
      if (shiftFilter === 'OFF' && code !== 'OFF') continue;
      if (shiftFilter === 'LEAVE' && code !== 'CT' && code !== 'IZ') continue;

      if (code === 'S1' || code === 'S2' || code === 'S3') {
        groups[code].push({ person: p, cell: c });
      } else if (code === 'CT' || code === 'IZ') {
        groups.LEAVE.push({ person: p, cell: c });
      } else {
        groups.OFF.push({ person: p, cell: c });
      }
    }
    return groups;
  }, [dates, mobileDayIdx, personnel, seksiFilter, searchPerson, shiftFilter, grid]);

  function updateCell(idTeknisi: number, workDate: string, updater: (prev: CellData) => CellData) {
    const k = cellKey(idTeknisi, workDate);
    setGrid((prev) => {
      const dayIdx = dates.indexOf(workDate);
      const cur = prev[k] || defaultCell(dayIdx >= 0 ? dayIdx : 0);
      return { ...prev, [k]: updater(cur) };
    });
    setUnsetKeys((prev) => {
      if (!prev.has(k)) return prev;
      const next = new Set(prev);
      next.delete(k);
      return next;
    });
    setDirty(true);
  }

  function handleQuickShiftChange(person: PersonnelRow, dt: string, dayIdx: number, nextShift: ShiftCode) {
    if (!isEditable) return;
    updateCell(person.id_teknisi, dt, (cur) => {
      if (dayIdx === 5 && cur.ot_hours > 0) {
        if (nextShift === 'OFF' || nextShift === 'CT' || nextShift === 'IZ') {
          return { ...cur, shift_code: nextShift, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
        }
        const preset = getSaturdayExtendPreset(nextShift);
        return { ...cur, shift_code: nextShift, ot_start: preset.start, ot_end: preset.end };
      }
      return { ...cur, shift_code: nextShift };
    });
  }

  function handleRowQuickFill(person: PersonnelRow, code: ShiftCode) {
    if (!isEditable || dates.length < 6) return;
    setGrid((prev) => {
      const next = { ...prev };
      for (let i = 0; i < 6; i++) {
        const dt = dates[i];
        const k = cellKey(person.id_teknisi, dt);
        const cur = prev[k] || defaultCell(i);
        if (i === 5 && cur.ot_hours > 0 && (code === 'S1' || code === 'S2' || code === 'S3')) {
          const preset = getSaturdayExtendPreset(code);
          next[k] = { ...cur, shift_code: code, ot_start: preset.start, ot_end: preset.end };
        } else if (code === 'OFF' || code === 'CT' || code === 'IZ') {
          next[k] = { ...cur, shift_code: code, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
        } else {
          next[k] = { ...cur, shift_code: code };
        }
      }
      return next;
    });
    setDirty(true);
  }

  function openCellModal(person: PersonnelRow, dt: string, dayIndex: number, autoExtendSat = false) {
    const cur = grid[cellKey(person.id_teknisi, dt)] || defaultCell(dayIndex);
    setEditingCell({ person, date: dt, dayIndex });
    setModalShift(dayIndex === 6 ? 'OFF' : cur.shift_code);

    if (autoExtendSat && dayIndex === 5 && cur.ot_hours === 0) {
      const code = cur.shift_code === 'S1' || cur.shift_code === 'S2' || cur.shift_code === 'S3' ? cur.shift_code : 'S1';
      const preset = getSaturdayExtendPreset(code);
      setModalShift(code);
      setModalOtHours(String(preset.hours));
      setModalOtStart(preset.start);
      setModalOtEnd(preset.end);
      setModalOtReason(cur.ot_reason || OT_REASONS[0]);
      setModalNote(cur.note || '');
    } else if (dayIndex === 6 && cur.ot_hours === 0) {
      const preset = SUNDAY_OT_PRESETS[2];
      setModalOtHours(String(preset.hours));
      setModalOtStart(preset.start);
      setModalOtEnd(preset.end);
      setModalOtReason(cur.ot_reason || OT_REASONS[0]);
      setModalNote(cur.note || '');
    } else {
      setModalOtHours(String(cur.ot_hours || 0));
      setModalOtStart(cur.ot_start || '');
      setModalOtEnd(cur.ot_end || '');
      setModalOtReason(cur.ot_reason || '');
      setModalNote(cur.note || '');
    }
  }

  function saveCellModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell) return;
    const otNum = Math.max(0, Math.min(16, Math.round(Number(modalOtHours || 0) * 2) / 2));
    if (otNum > 0 && !modalOtReason.trim()) {
      setNotice({
        type: 'err',
        text: tr('Pilih atau isi keperluan lembur (OT) terlebih dahulu.', 'Please select or enter an overtime reason first.'),
      });
      return;
    }

    updateCell(editingCell.person.id_teknisi, editingCell.date, () => ({
      shift_code: editingCell.dayIndex === 6 ? 'OFF' : modalShift,
      ot_hours: otNum,
      ot_start: otNum > 0 ? modalOtStart.trim() : '',
      ot_end: otNum > 0 ? modalOtEnd.trim() : '',
      ot_reason: otNum > 0 ? modalOtReason.trim() : '',
      note: modalNote.trim(),
    }));
    setEditingCell(null);
  }

  async function handleCopyFromPrevWeek(rotateMode: 'NONE' | 'FORWARD' | 'BACKWARD') {
    if (!isEditable || dates.length < 7) return;
    setActionsMenuOpen(false);
    setBusy(true);
    setNotice(null);
    try {
      const prevMonday = addDaysIso(weekStart, -7);
      const res = await fetch(
        `/api/shift-schedule?week_start=${encodeURIComponent(prevMonday)}`,
        { cache: 'no-store' }
      );
      const prevData = (await res.json()) as ApiPayload & { error?: string };
      if (!res.ok || !prevData.schedule || prevData.items.length === 0) {
        if (rotateMode === 'NONE') {
          setNotice({
            type: 'err',
            text: `Belum ada jadwal tersimpan pada minggu lalu (${formatShortDateId(prevMonday)}).`,
          });
          return;
        }
        setGrid((curGrid) => {
          const next = { ...curGrid };
          for (const p of personnel) {
            for (let i = 0; i < 6; i++) {
              const k = cellKey(p.id_teknisi, dates[i]);
              const c = curGrid[k] || defaultCell(i);
              const rotated = rotateShiftCode(c.shift_code, rotateMode);
              next[k] = { ...c, shift_code: rotated, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
            }
          }
          return next;
        });
        setUnsetKeys(new Set());
        setDirty(true);
        setNotice({
          type: 'ok',
          text: `Rotasi ${rotateMode === 'FORWARD' ? 'S1→S2→S3' : 'S1→S3→S2'} diterapkan pada jadwal saat ini.`,
        });
        return;
      }

      const prevLookup = new Map(
        prevData.items.map((it) => [cellKey(it.id_teknisi, it.work_date), it])
      );
      const prevDates = prevData.dates;

      setGrid((curGrid) => {
        const next = { ...curGrid };
        for (const p of personnel) {
          dates.forEach((dt, idx) => {
            const k = cellKey(p.id_teknisi, dt);
            if (idx === 6) {
              next[k] = defaultCell(6);
              return;
            }
            const src = prevLookup.get(cellKey(p.id_teknisi, prevDates[idx]));
            const baseCode: ShiftCode = src ? src.shift_code : 'OFF';
            const nextCode: ShiftCode =
              !src ? 'OFF' : rotateMode === 'NONE' ? baseCode : rotateShiftCode(baseCode, rotateMode);
            next[k] = {
              shift_code: nextCode,
              ot_hours: 0,
              ot_start: '',
              ot_end: '',
              ot_reason: '',
              note: '',
            };
          });
        }
        return next;
      });
      const stillUnset = new Set<string>();
      for (const p of personnel) {
        for (let i = 0; i < 6; i++) {
          if (!prevLookup.has(cellKey(p.id_teknisi, prevDates[i]))) {
            stillUnset.add(cellKey(p.id_teknisi, dates[i]));
          }
        }
      }
      setUnsetKeys(stillUnset);
      setDirty(true);
      setNotice({
        type: 'ok',
        text:
          rotateMode === 'NONE'
            ? `Jadwal berhasil disalin dari minggu ${formatShortDateId(prevMonday)} (OT Sabtu/Minggu direset agar diisi sesuai rencana baru).`
            : `Jadwal minggu ${formatShortDateId(prevMonday)} disalin & diputar (${rotateMode === 'FORWARD' ? 'S1→S2→S3' : 'S1→S3→S2'}).`,
      });
    } catch {
      setNotice({ type: 'err', text: 'Gagal mengambil jadwal minggu sebelumnya.' });
    } finally {
      setBusy(false);
    }
  }

  function handleResetBlankWeek() {
    if (!isEditable || dates.length < 7) return;
    if (
      !confirm(
        tr(
          'Kosongkan seluruh shift Senin–Sabtu minggu ini agar bisa diisi ulang dari awal?',
          'Clear all Mon–Sat shifts for this week to start over?'
        )
      )
    ) {
      return;
    }
    const nextGrid: Record<string, CellData> = {};
    const nextUnset = new Set<string>();
    for (const p of personnel) {
      dates.forEach((dt, dayIdx) => {
        const k = cellKey(p.id_teknisi, dt);
        nextGrid[k] = defaultCell(dayIdx, dayIdx < 6);
        if (dayIdx < 6) nextUnset.add(k);
      });
    }
    setGrid(nextGrid);
    setUnsetKeys(nextUnset);
    setDirty(true);
    setNotice({
      type: 'ok',
      text: tr(
        'Seluruh sel Senin–Sabtu dikosongkan. Gunakan "Salin dari Minggu Lalu" atau pil S1/S2/S3/OFF per baris.',
        'All Mon–Sat cells cleared. Use "Copy Previous Week" or row quick-fill pills.'
      ),
    });
  }

  async function handleSaveOrSubmit(mode: 'SAVE_DRAFT' | 'SUBMIT') {
    if (!isEditable || dates.length < 7) return;

    const totalWeekdaySlots = personnel.length * 6;
    if (mode === 'SAVE_DRAFT') {
      if (totalWeekdaySlots > 0 && unsetKeys.size >= totalWeekdaySlots) {
        setNotice({
          type: 'err',
          text: tr(
            'Jadwal minggu ini masih kosong. Klik "Salin dari Minggu Lalu" atau isi shift personel terlebih dahulu.',
            'This week schedule is still empty. Click "Copy Previous Week" or assign shifts first.'
          ),
        });
        return;
      }
      if (unsetKeys.size > 0) {
        const okDraft = confirm(
          tr(
            `Masih ada ${unsetKeys.size} sel shift yang belum diisi (—) dan akan tersimpan sementara sebagai OFF. Tetap simpan draft?`,
            `There are ${unsetKeys.size} unfilled shift cells (—) that will temporarily be saved as OFF. Continue saving draft?`
          )
        );
        if (!okDraft) return;
      }
    }

    if (mode === 'SUBMIT') {
      if (unsetKeys.size > 0) {
        const incompletePersons = personnel.filter((p) =>
          dates.slice(0, 6).some((dt) => unsetKeys.has(cellKey(p.id_teknisi, dt)))
        ).length;
        setNotice({
          type: 'err',
          text: tr(
            `Masih ada ${unsetKeys.size} sel shift pada ${incompletePersons} personel yang belum diisi (—). Lengkapi jadwal atau gunakan "Salin dari Minggu Lalu" sebelum mengajukan persetujuan.`,
            `${unsetKeys.size} shift cells across ${incompletePersons} personnel are still empty (—). Complete them before submitting.`
          ),
        });
        return;
      }
      const missingReason = analytics.otList.find((o) => !o.cell.ot_reason.trim());
      if (missingReason) {
        setNotice({
          type: 'err',
          text: `Alasan lembur untuk ${missingReason.person.nama_panggilan} (${DAY_SHORT_ID[missingReason.dayIndex]}) wajib diisi sebelum submit.`,
        });
        return;
      }
      const totS1 = analytics.daily.reduce((a, b) => a + b.S1, 0);
      const totS2 = analytics.daily.reduce((a, b) => a + b.S2, 0);
      const totS3 = analytics.daily.reduce((a, b) => a + b.S3, 0);
      const summaryLines = [
        `Ringkasan Minggu Ini (Sen–Sab):`,
        `• S1: ${totS1} slot · S2: ${totS2} slot · S3: ${totS3} slot`,
        `• Total Lembur (OT): ${analytics.totalOtHours} jam (${analytics.otList.length} entri)`,
        analytics.coverageWarnings.length > 0
          ? `• Perhatian: masih ada ${analytics.coverageWarnings.length} catatan kekosongan shift.`
          : `• Cakupan shift: semua shift S1/S2/S3 & teknisi tercukupi.`,
      ].join('\n');
      const actionPrompt = canApprove
        ? tr('Submit sekaligus setujui (Approve Plant Manager) jadwal shift minggu ini?', 'Submit and approve (Plant Manager) this week shift schedule?')
        : canCheck
          ? tr('Submit dan teruskan jadwal shift minggu ini ke Plant Manager?', 'Submit and forward this week shift schedule to Plant Manager?')
          : tr('Submit jadwal shift minggu ini ke Manager Maintenance untuk pemeriksaan?', 'Submit this week shift schedule to Maintenance Manager for review?');
      if (!confirm(`${summaryLines}\n\n${actionPrompt}`)) return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const itemsPayload: Array<{
        id_teknisi: number;
        work_date: string;
        shift_code: ShiftCode;
        ot_hours: number;
        ot_start: string;
        ot_end: string;
        ot_reason: string;
        note: string;
      }> = [];

      for (const p of personnel) {
        dates.forEach((dt, idx) => {
          const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
          itemsPayload.push({
            id_teknisi: p.id_teknisi,
            work_date: dt,
            shift_code: idx === 6 ? 'OFF' : c.shift_code,
            ot_hours: c.ot_hours,
            ot_start: c.ot_start,
            ot_end: c.ot_end,
            ot_reason: c.ot_reason,
            note: c.note,
          });
        });
      }

      const res = await fetch('/api/shift-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_start: weekStart,
          mode,
          notes,
          items: itemsPayload,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan jadwal shift.' });
        return;
      }
      window.dispatchEvent(new Event('suqma:refresh-badge'));
      await loadWeek(weekStart);
      setNotice({ type: 'ok', text: d.message || 'Jadwal berhasil disimpan.' });
    } catch {
      setNotice({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleWorkflowAction(
    action: 'CHECK_MGR' | 'APPROVE_PM' | 'REJECT' | 'MARK_HRD' | 'REOPEN_REVISION',
    extra: Record<string, string> = {}
  ) {
    if (!schedule) return;
    setActionsMenuOpen(false);
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/shift-schedule', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: schedule.id, action, ...extra }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memproses status jadwal.' });
        return;
      }
      setShowRejectModal(false);
      setRejectNote('');
      setShowHrdModal(false);
      window.dispatchEvent(new Event('suqma:refresh-badge'));
      await loadWeek(weekStart);
      setNotice({ type: 'ok', text: d.message || 'Status jadwal diperbarui.' });
    } catch {
      setNotice({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/shift-schedule/export?week_start=${encodeURIComponent(weekStart)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Gagal mengekspor Excel.');
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = cd.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || `Jadwal_Shift_${weekStart}.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Gagal mengunduh Excel.' });
    } finally {
      setExporting(false);
    }
  }

  const [sigEntries, setSigEntries] = useState<SignatureMapEntry[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/signature?mode=map', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && Array.isArray(d.signatures)) {
          setSigEntries(d.signatures as SignatureMapEntry[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function handlePrintA4() {
    if (!payload) return;
    const docNo = schedule?.doc_no || payload.suggested_doc_no;
    const revTxt = schedule && schedule.revision_no > 0 ? ` (Revisi #${schedule.revision_no})` : '';
    const statusTxt = getScheduleStatusMeta(status).label;

    const matrixRowsHtml = personnel
      .map((p, idx) => {
        let personOt = 0;
        const cols = dates
          .map((dt, dIdx) => {
            const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(dIdx);
            const code = dIdx === 6 ? 'OFF' : c.shift_code;
            personOt += c.ot_hours;
            let text: string = code;
            let bg = '#f8fafc';
            let color = '#475569';

            if (dIdx === 6) {
              if (c.ot_hours > 0) {
                text = `OT ${c.ot_hours}j`;
                bg = '#fef3c7';
                color = '#92400e';
              }
            } else {
              if (c.ot_hours > 0) {
                text = `${code} +${c.ot_hours}j`;
                bg = '#fef3c7';
                color = '#92400e';
              } else if (code === 'S1') {
                bg = '#e0f2fe';
                color = '#075985';
              } else if (code === 'S2') {
                bg = '#ffedd5';
                color = '#9a3412';
              } else if (code === 'S3') {
                bg = '#e0e7ff';
                color = '#3730a3';
              } else if (code === 'CT') {
                bg = '#fce7f3';
                color = '#9d174d';
              } else if (code === 'IZ') {
                bg = '#fee2e2';
                color = '#991b1b';
              }
            }
            return `<td style="text-align:center;font-weight:700;background:${bg};color:${color};">${escHtml(text)}</td>`;
          })
          .join('');

        return `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="text-align:center;font-weight:600;max-width:88px;overflow-wrap:anywhere;">
            ${escHtml(p.employeeNik || '-')}
          </td>
          <td style="font-weight:600;">${escHtml(p.nama_karyawan)}</td>
          <td>${escHtml(p.seksi_line)}</td>
          ${cols}
          <td style="text-align:center;font-weight:700;">${personOt > 0 ? `${personOt}j` : '-'}</td>
        </tr>`;
      })
      .join('');

    const summaryHtml = (['S1', 'S2', 'S3', 'OT'] as const)
      .map((k) => {
        const label =
          k === 'S1'
            ? 'Total Shift 1 (S1)'
            : k === 'S2'
              ? 'Total Shift 2 (S2)'
              : k === 'S3'
                ? 'Total Shift 3 (S3)'
                : 'Jumlah Personel OT';
        const bg =
          k === 'S1' ? '#e0f2fe' : k === 'S2' ? '#ffedd5' : k === 'S3' ? '#e0e7ff' : '#fef3c7';
        const tds = analytics.daily
          .map((d) => `<td style="text-align:center;font-weight:700;background:${bg};">${d[k]}</td>`)
          .join('');
        const lastVal =
          k === 'OT'
            ? `${analytics.totalOtHours}j`
            : String(analytics.daily.reduce((a, b) => a + b[k], 0));
        return `<tr>
          <td colspan="4" style="font-weight:700;background:${bg};">${label}</td>
          ${tds}
          <td style="text-align:center;font-weight:700;background:${bg};">${lastVal}</td>
        </tr>`;
      })
      .join('');

    const otTableHtml =
      analytics.otList.length === 0
        ? `<p style="font-size:10px;color:#64748b;margin:4px 0 0;">Tidak ada jadwal lembur (overtime) pada periode ini.</p>`
        : `<table class="tbl" style="margin-top:6px;">
            <thead>
              <tr>
                <th style="width:28px;">No</th>
                <th>Hari / Tanggal</th>
                <th>Nama Personel</th>
                <th>Seksi</th>
                <th>Shift Reguler</th>
                <th>Jam Lembur (OT)</th>
                <th>Durasi</th>
                <th>Keperluan / Alasan</th>
              </tr>
            </thead>
            <tbody>
              ${analytics.otList
                .map((o, i) => {
                  const base =
                    o.dayIndex === 6
                      ? 'Libur (Minggu)'
                      : `${o.cell.shift_code} (${getRegularTimeForDay(o.cell.shift_code, o.dayIndex)})`;
                  const jamOt =
                    o.cell.ot_start && o.cell.ot_end
                      ? `${o.cell.ot_start}–${o.cell.ot_end}`
                      : `${o.cell.ot_hours} jam`;
                  return `<tr>
                    <td style="text-align:center;">${i + 1}</td>
                    <td>${DAY_NAMES_ID[o.dayIndex]}, ${formatShortDateId(o.date)}</td>
                    <td style="font-weight:600;">${escHtml(o.person.nama_karyawan)}</td>
                    <td>${escHtml(o.person.seksi_line)}</td>
                    <td>${escHtml(base)}</td>
                    <td style="text-align:center;font-weight:600;">${escHtml(jamOt)}</td>
                    <td style="text-align:center;font-weight:700;">${o.cell.ot_hours} jam</td>
                    <td>${escHtml(o.cell.ot_reason || '-')}${o.cell.note ? ` — ${escHtml(o.cell.note)}` : ''}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`;

    const sigBlock = (
      title: string,
      roleLabel: string,
      by: string | null | undefined,
      at: string | null | undefined,
      forceWet = false,
      extraName = ''
    ) => {
      if (!forceWet && by) {
        const sigUrl = findSignatureByName(sigEntries, by);
        return `<td class="sig-cell">
          <div class="sig-title">${title}</div>
          <div class="sig-role">${roleLabel}</div>
          ${
            sigUrl
              ? `<div class="sig-img-wrap"><img class="sig-img" src="${escHtml(sigUrl)}" alt="TTD ${escHtml(by)}" /></div><div class="sig-stamp-mini">APPROVED DIGITAL</div>`
              : `<div class="sig-stamp">APPROVED DIGITAL</div>`
          }
          <div class="sig-name">${escHtml(by)}</div>
          <div class="sig-date">${escHtml(fmtWib(at))}</div>
        </td>`;
      }
      return `<td class="sig-cell">
        <div class="sig-title">${title}</div>
        <div class="sig-role">${roleLabel}</div>
        <div class="sig-wet"></div>
        <div class="sig-name">${extraName ? escHtml(extraName) : '( .................................... )'}</div>
        <div class="sig-date">Tgl: ........ / ........ / 20....</div>
      </td>`;
    };

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Jadwal Shift Maintenance — ${escHtml(docNo)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 0 10px 12px; font-size: 10px; }
    .hdr { display: flex; justify-content: space-between; align-items: center; gap: 10px; border-bottom: 2px solid #0284c7; padding-bottom: 6px; margin-bottom: 8px; }
    .hdr > img { flex: none; width: 132px; height: auto; object-fit: contain; }
    .hdr > img + div { flex: 1; min-width: 0; }
    .hdr h1 { margin: 0; font-size: 12.5px; line-height: 1.25; color: #0f172a; letter-spacing: 0.2px; }
    .hdr p { margin: 2px 0 0; font-size: 9.5px; color: #334155; }
    .hdr .meta { text-align: right; font-size: 9.5px; flex-shrink: 0; max-width: 34%; word-break: break-word; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #e0f2fe; color: #0369a1; font-weight: 700; font-size: 8.5px; border: 1px solid #7dd3fc; }
    .tbl { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 9px; }
    .tbl th, .tbl td { border: 1px solid #94a3b8; padding: 3px 4px; word-break: break-word; overflow-wrap: anywhere; }
    .tbl th { background: #0284c7; color: #fff; font-weight: 700; text-align: center; }
    .legend { margin-top: 6px; padding: 5px 8px; background: #f8fafc; border: 1px solid #cbd5e1; font-size: 9px; color: #334155; }
    .sec-title { margin: 10px 0 2px; font-size: 11px; font-weight: 700; color: #0f172a; border-left: 3px solid #0284c7; padding-left: 6px; }
    .sig-tbl { width: 100%; border-collapse: collapse; margin-top: 12px; page-break-inside: avoid; }
    .sig-cell { width: 25%; border: 1px solid #94a3b8; padding: 6px; text-align: center; vertical-align: top; }
    .sig-title { font-weight: 700; font-size: 9.5px; }
    .sig-role { font-size: 8.5px; color: #475569; margin-bottom: 6px; }
    .sig-stamp { display: inline-block; margin: 10px 0 6px; padding: 3px 8px; border: 1.5px solid #059669; color: #059669; font-weight: 700; font-size: 8.5px; border-radius: 4px; }
    .sig-img-wrap { height: 34px; display: flex; align-items: center; justify-content: center; margin: 2px 0; }
    .sig-img { max-height: 32px; max-width: 100%; object-fit: contain; display: block; }
    .sig-stamp-mini { font-size: 7px; font-weight: 700; color: #059669; letter-spacing: 0.3px; margin-bottom: 2px; }
    .sig-wet { height: 38px; }
    .sig-name { font-weight: 700; font-size: 9.5px; }
    .sig-date { font-size: 8.5px; color: #475569; margin-top: 2px; }
    .suqma-print-nav { display: flex !important; justify-content: space-between !important; align-items: center !important; gap: 8px; position: sticky; top: 0; z-index: 50; background: #e2e8f0; border-bottom: 1px solid #cbd5e1; padding: 8px 10px; }
    .suqma-back-btn { padding: 7px 14px; font-weight: 700; font-size: 13px; border: 1px solid #94a3b8 !important; background: #ffffff !important; color: #0f172a !important; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .suqma-back-btn:hover { background: #f1f5f9 !important; }
    @media print {
      body { padding: 0; }
      .no-print, .suqma-print-nav, .suqma-back-btn { display: none !important; }
      .tbl th { color: #16334b; background: #edf5fb; }
      .hdr, .tbl tr { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="no-print suqma-print-nav" style="margin-bottom:8px;">
    <button type="button" class="suqma-back-btn" onclick="suqmaPrintBack()">&larr; Kembali</button>
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;padding:6px 14px;border-radius:6px;font-weight:700;cursor:pointer;">Cetak / Simpan PDF</button>
  </div>

  <div class="hdr">
    <img src="${escHtml(window.location.origin)}/suqma-shift.svg" alt="SUQMA Cable" width="146" height="27" loading="eager" />
    <div>
      <h1>PT SUMMA MAKMUR PERSADA — JADWAL SHIFT &amp; OVERTIME MAINTENANCE</h1>
      <p>Periode: <strong>${escHtml(formatFullDateId(payload.week_start))}</strong> s/d <strong>${escHtml(formatFullDateId(payload.week_end))}</strong></p>
    </div>
    <div class="meta">
      <div><strong>No. Dokumen:</strong> ${escHtml(docNo)}${escHtml(revTxt)}</div>
      <div style="margin-top:3px;"><span class="badge">${escHtml(statusTxt)}</span></div>
    </div>
  </div>

  <table class="tbl">
    <thead>
      <tr>
        <th style="width:24px;">No</th>
        <th style="width:70px;">ID Karyawan</th>
        <th style="width:142px;">Nama Personel</th>
        <th style="width:84px;">Seksi</th>
        ${dates.map((d, i) => `<th>${DAY_SHORT_ID[i]}<br/>${formatShortDateId(d)}</th>`).join('')}
        <th style="width:48px;">Total OT</th>
      </tr>
    </thead>
    <tbody>
      ${matrixRowsHtml}
      ${summaryHtml}
    </tbody>
  </table>

  <div class="legend">
    <strong>Jam Kerja Senin–Jumat (8 Jam):</strong> S1 = 08:00–16:00 &nbsp;|&nbsp; S2 = 16:00–00:00 &nbsp;|&nbsp; S3 = 00:00–08:00<br/>
    <strong>Jam Kerja Sabtu (5 Jam, Bergeser Rapat):</strong> S1 = 08:00–13:00 (Extend +3j → 16:00) &nbsp;|&nbsp; S2 = 13:00–18:00 (Extend +3j → 21:00) &nbsp;|&nbsp; S3 = 18:00–23:00 (Extend +3j → 02:00) &nbsp;|&nbsp; <strong>Kode:</strong> OFF = Libur, CT = Cuti, IZ = Izin/Sakit
    ${notes.trim() ? `<br/><strong>Catatan Jadwal:</strong> ${escHtml(notes.trim())}` : ''}
  </div>

  <div class="sec-title">Lampiran Rencana Lembur (Overtime) — Total ${analytics.otList.length} Entri (${analytics.totalOtHours} Jam)</div>
  ${otTableHtml}

  <table class="sig-tbl">
    <tr>
      ${sigBlock(
        '1. Dibuat Oleh',
        (() => {
          const sub = String(schedule?.submitted_by || '').trim().toLowerCase();
          const chk = String(schedule?.checked_by || '').trim().toLowerCase();
          const app = String(schedule?.approved_by || '').trim().toLowerCase();
          if (sub && app && sub === app) return 'Plant Manager';
          if (sub && chk && sub === chk) return 'Manager Maintenance';
          return 'Staff / Supervisor Maintenance';
        })(),
        schedule?.submitted_by,
        schedule?.submitted_at
      )}
      ${sigBlock('2. Diperiksa Oleh', 'Manager Maintenance', schedule?.checked_by, schedule?.checked_at)}
      ${sigBlock('3. Disetujui Oleh', 'Plant Manager', schedule?.approved_by, schedule?.approved_at)}
      ${sigBlock('4. Diketahui / Diterima', 'HRD', null, null, true, schedule?.hrd_receiver_name || '')}
    </tr>
  </table>

  <script>
    function suqmaPrintBack() {
      var fallback = '/dashboard';
      try {
        if (document.referrer && document.referrer.indexOf('http') === 0) {
          fallback = document.referrer;
        } else if (window.opener && !window.opener.closed && window.opener.location && window.opener.location.href) {
          fallback = window.opener.location.href;
        } else if (window.location && window.location.origin && window.location.origin !== 'null') {
          fallback = window.location.origin + '/dashboard';
        }
      } catch (e) {}
      if (window.opener && !window.opener.closed) {
        try { window.opener.focus(); } catch (e) {}
        try { window.close(); } catch (e) {}
      }
      setTimeout(function () {
        if (document.hidden) return;
        if (window.history.length > 1 && window.location.href !== 'about:blank' && window.location.href.indexOf('blob:') !== 0) {
          window.history.back();
          setTimeout(function () {
            if (!document.hidden) window.location.href = fallback;
          }, 350);
        } else {
          window.location.href = fallback;
        }
      }, 120);
    }
  </script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1120,height=780');
    if (!win) {
      setNotice({
        type: 'err',
        text: tr('Pop-up diblokir browser. Izinkan pop-up untuk mencetak lembar A4.', 'Pop-up blocked. Please allow pop-ups to print A4 sheet.'),
      });
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
  }

  function handleNavigateWeek(nextMonday: string) {
    if (dirty && !confirm(tr('Perubahan belum disimpan. Pindah minggu dan abaikan perubahan?', 'Unsaved changes will be lost. Switch week anyway?'))) {
      return;
    }
    setWeekPickerOpen(false);
    void loadWeek(nextMonday);
  }

  function handleWarningFocus(w: WarningEntry) {
    setHighlightTarget({ personId: w.personId, dayIndex: w.dayIndex });
    if (typeof w.dayIndex === 'number') {
      setMobileDayIdx(w.dayIndex);
    }
    if (teamTableRef.current) {
      teamTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  const statusPill = getStatusPillPresentation(status, lang);
  const docNoDisplay = schedule?.doc_no || payload?.suggested_doc_no || '-';
  const weekRangeLabel = payload ? formatWeekRangeLabel(payload.week_start, payload.week_end, lang) : '—';

  const mobileHeroData = useMemo(() => {
    if (!myPerson || dates.length !== 7) return null;
    const todayIdx = dates.indexOf(todayIso);
    const heroIdx = todayIdx >= 0 ? todayIdx : 0;
    const heroDate = dates[heroIdx];
    const heroCell = grid[cellKey(myPerson.id_teknisi, heroDate)] || defaultCell(heroIdx);
    const heroCode: ShiftCode = heroIdx === 6 ? 'OFF' : heroCell.shift_code;
    const isHeroToday = todayIdx >= 0;

    let nextWorkDay: { date: string; dayIdx: number; code: ShiftCode; time: string } | null = null;
    if ((heroCode === 'OFF' || heroCode === 'CT' || heroCode === 'IZ') && heroCell.ot_hours === 0) {
      for (let i = heroIdx + 1; i < 7; i++) {
        const dt = dates[i];
        const c = grid[cellKey(myPerson.id_teknisi, dt)] || defaultCell(i);
        const code = i === 6 ? 'OFF' : c.shift_code;
        if (code === 'S1' || code === 'S2' || code === 'S3') {
          nextWorkDay = {
            date: dt,
            dayIdx: i,
            code,
            time: formatDotTime(getRegularTimeForDay(code, i)),
          };
          break;
        }
      }
    }

    const workDaysCount = dates.reduce((acc, dt, idx) => {
      const c = grid[cellKey(myPerson.id_teknisi, dt)] || defaultCell(idx);
      const code = idx === 6 ? 'OFF' : c.shift_code;
      return acc + (code === 'S1' || code === 'S2' || code === 'S3' || c.ot_hours > 0 ? 1 : 0);
    }, 0);

    const otherDays = dates
      .map((dt, idx) => ({
        date: dt,
        dayIdx: idx,
        cell: grid[cellKey(myPerson.id_teknisi, dt)] || defaultCell(idx),
      }))
      .filter((d) => d.dayIdx !== heroIdx);

    return {
      heroIdx,
      heroDate,
      heroCell,
      heroCode,
      isHeroToday,
      nextWorkDay,
      workDaysCount,
      otherDays,
    };
  }, [myPerson, dates, grid, todayIso]);

  const warningSummaryParts = useMemo(() => {
    const parts: string[] = [];
    if (analytics.coverageWarnings.length > 0) {
      parts.push(
        lang === 'en'
          ? `${analytics.coverageWarnings.length} technician coverage gaps`
          : `${analytics.coverageWarnings.length} kekosongan teknisi`
      );
    }
    if (analytics.rotationWarnings.length > 0) {
      parts.push(
        lang === 'en'
          ? `${analytics.rotationWarnings.length} tight shift transitions`
          : `${analytics.rotationWarnings.length} transisi shift rapat`
      );
    }
    if (analytics.otherWarnings.length > 0) {
      parts.push(
        lang === 'en'
          ? `${analytics.otherWarnings.length} fatigue notes`
          : `${analytics.otherWarnings.length} catatan hari kerja penuh`
      );
    }
    return parts.join(' · ');
  }, [analytics.coverageWarnings.length, analytics.rotationWarnings.length, analytics.otherWarnings.length, lang]);

  const hasSecondaryActions =
    isEditable ||
    Boolean(schedule && canEdit && status === 'APPROVED_PLANT_MGR') ||
    Boolean(schedule && canEdit && isLocked);

  const mobileGroupDefs: Array<{
    key: 'S1' | 'S2' | 'S3' | 'OFF' | 'LEAVE';
    title: string;
    time: string;
    barCls: string;
    countCls: string;
  }> = [
    {
      key: 'S1',
      title: tr('SHIFT 1 · PAGI', 'SHIFT 1 · MORNING'),
      time: mobileDayIdx === 6 ? '-' : `${formatDotTime(getRegularTimeForDay('S1', mobileDayIdx))} WIB`,
      barCls: 'border-l-4 border-l-[#0284C7]',
      countCls: 'bg-[#F0F9FF] text-[#075985] border-[#7DD3FC]',
    },
    {
      key: 'S2',
      title: tr('SHIFT 2 · SORE', 'SHIFT 2 · AFTERNOON'),
      time: mobileDayIdx === 6 ? '-' : `${formatDotTime(getRegularTimeForDay('S2', mobileDayIdx))} WIB`,
      barCls: 'border-l-4 border-l-[#D97706]',
      countCls: 'bg-[#FFF7ED] text-[#9A3412] border-[#FDBA74]',
    },
    {
      key: 'S3',
      title: tr('SHIFT 3 · MALAM', 'SHIFT 3 · NIGHT'),
      time: mobileDayIdx === 6 ? '-' : `${formatDotTime(getRegularTimeForDay('S3', mobileDayIdx))} WIB`,
      barCls: 'border-l-4 border-l-[#7C3AED]',
      countCls: 'bg-[#F5F3FF] text-[#5B21B6] border-[#C4B5FD]',
    },
    {
      key: 'OFF',
      title: tr('OFF / LIBUR', 'OFF / DAY OFF'),
      time: mobileDayIdx === 6 ? tr('Hari Minggu (OT Terjadwal)', 'Sunday (Scheduled OT)') : tr('Libur', 'Day Off'),
      barCls: 'border-l-4 border-l-[#94A3B8]',
      countCls: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]',
    },
    ...(mobileDayGroups.LEAVE.length > 0
      ? [
          {
            key: 'LEAVE' as const,
            title: tr('CUTI / IZIN', 'LEAVE / PERMIT'),
            time: 'CT / IZ',
            barCls: 'border-l-4 border-l-[#DC2626]',
            countCls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FCA5A5]',
          },
        ]
      : []),
  ];

  return (
    <section className="space-y-4 overflow-x-clip pb-4">
      {/* DESKTOP HEADER (TANPA CARD PEMBUNGKUS BESAR) */}
      <div className="hidden md:block space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]">
                {tr('Jadwal Shift', 'Shift Schedule')}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-extrabold ${
                  !schedule
                    ? 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    : statusPill.cls
                }`}
              >
                <IconSvg
                  name={!schedule ? 'clock' : statusPill.icon === 'check' || statusPill.icon === 'hrd' ? 'checkCircle' : 'clock'}
                  className="h-3.5 w-3.5 shrink-0"
                />
                <span>{!schedule ? tr('Belum Dibuat', 'Not Created') : statusPill.label}</span>
              </span>
              {schedule && schedule.revision_no > 0 && (
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Rev. #{schedule.revision_no}
                </span>
              )}
              {dirty && isEditable && (
                <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                  {tr('Belum disimpan', 'Unsaved')}
                </span>
              )}
            </div>
            <p className="mt-1 text-[14px] font-medium text-[#475569]">
              {tr('No. Dok:', 'Doc No:')}{' '}
              <span className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{docNoDisplay}</span>
              {!schedule && (
                <span className="ml-2 text-[12px] font-medium text-[#64748B]">
                  ({tr('otomatis aktif saat disimpan', 'activated upon save')})
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isEditable && (
              <>
                <button
                  type="button"
                  disabled={busy || loading}
                  onClick={() => void handleSaveOrSubmit('SAVE_DRAFT')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#CBD5E1] bg-white px-4 text-[14px] font-bold text-[#0F172A] shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {busy ? tr('Menyimpan...', 'Saving...') : dirty ? tr('Simpan Draft *', 'Save Draft *') : tr('Simpan Draft', 'Save Draft')}
                </button>
                <button
                  type="button"
                  disabled={busy || loading}
                  onClick={() => void handleSaveOrSubmit('SUBMIT')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#0284C7] px-4 text-[14px] font-bold text-white shadow-xs transition hover:bg-[#0369A1] disabled:opacity-50"
                >
                  {canApprove
                    ? tr('Setujui Jadwal', 'Submit & Approve')
                    : tr('Ajukan Persetujuan', 'Submit for Approval')}
                </button>
              </>
            )}

            {schedule && status === 'MENUNGGU_CHECK_MGR' && canCheck && !canApprove && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleWorkflowAction('CHECK_MGR')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#059669] px-4 text-[14px] font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <IconSvg name="checkCircle" className="h-4 w-4" />
                  <span>{tr('Periksa & Teruskan', 'Check & Forward')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowRejectModal(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-rose-200 bg-rose-50 px-3.5 text-[14px] font-bold text-[#DC2626] transition hover:bg-rose-100 disabled:opacity-50"
                >
                  {tr('Minta Revisi', 'Request Revision')}
                </button>
              </>
            )}

            {schedule && (status === 'MENUNGGU_APPROVE_PM' || status === 'MENUNGGU_CHECK_MGR') && canApprove && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleWorkflowAction('APPROVE_PM')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#059669] px-4 text-[14px] font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <IconSvg name="checkCircle" className="h-4 w-4" />
                  <span>{tr('Setujui', 'Approve')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowRejectModal(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-rose-200 bg-rose-50 px-3.5 text-[14px] font-bold text-[#DC2626] transition hover:bg-rose-100 disabled:opacity-50"
                >
                  {tr('Minta Revisi', 'Request Revision')}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handlePrintA4}
              disabled={loading || !payload}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#BAE6FD] bg-[#F0F9FF] px-4 text-[14px] font-bold text-[#0369A1] transition hover:bg-sky-100/80 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
            >
              <IconSvg name="printer" className="h-4 w-4" />
              <span>{tr('Cetak A4', 'Print A4')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting || loading}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 text-[14px] font-bold text-[#059669] transition hover:bg-emerald-100/80 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <IconSvg name="excel" className="h-4 w-4" />
              <span>{exporting ? tr('Menyiapkan...', 'Exporting...') : tr('Ekspor Excel', 'Export Excel')}</span>
            </button>

            {hasSecondaryActions && (
              <div ref={actionsMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setActionsMenuOpen((v) => !v)}
                  aria-label={tr('Menu tindakan lainnya', 'More actions')}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white text-[#475569] shadow-xs transition hover:bg-slate-50 hover:text-[#0F172A]"
                >
                  <IconSvg name="more" className="h-4 w-4" />
                </button>
                {actionsMenuOpen && (
                  <div className="absolute right-0 top-11 z-40 w-60 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-lg">
                    {isEditable && (
                      <>
                        <p className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                          {tr('Generate & Rotasi Cepat', 'Quick Generate & Rotate')}
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCopyFromPrevWeek('NONE')}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#0F172A] hover:bg-slate-50"
                        >
                          <IconSvg name="refresh" className="h-4 w-4 text-[#0284C7]" />
                          <span>{tr('Salin Minggu Lalu', 'Copy Previous Week')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCopyFromPrevWeek('FORWARD')}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#0F172A] hover:bg-slate-50"
                        >
                          <IconSvg name="refresh" className="h-4 w-4 text-[#0284C7]" />
                          <span>{tr('Rotasi S1 → S2 → S3', 'Rotate S1 → S2 → S3')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCopyFromPrevWeek('BACKWARD')}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#0F172A] hover:bg-slate-50"
                        >
                          <IconSvg name="refresh" className="h-4 w-4 text-[#0284C7]" />
                          <span>{tr('Rotasi S1 → S3 → S2', 'Rotate S1 → S3 → S2')}</span>
                        </button>
                      </>
                    )}

                    {schedule && canEdit && status === 'APPROVED_PLANT_MGR' && (
                      <>
                        {isEditable && <div className="my-1 h-px bg-[#E2E8F0]" />}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setActionsMenuOpen(false);
                            setHrdReceiver(schedule.hrd_receiver_name || 'HRD');
                            setHrdNote(schedule.hrd_note || '');
                            setShowHrdModal(true);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          <IconSvg name="checkCircle" className="h-4 w-4" />
                          <span>{tr('Tandai Diserahkan HRD', 'Mark Handed to HRD')}</span>
                        </button>
                      </>
                    )}

                    {schedule && canEdit && isLocked && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setActionsMenuOpen(false);
                          if (
                            confirm(
                              tr(
                                'Buka kembali jadwal ini sebagai revisi baru? Status approval akan direset agar bisa disubmit ulang.',
                                'Reopen this schedule as a new revision? Approval status will reset for resubmission.'
                              )
                            )
                          ) {
                            void handleWorkflowAction('REOPEN_REVISION');
                          }
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-amber-800 hover:bg-amber-50"
                      >
                        <IconSvg name="edit" className="h-4 w-4" />
                        <span>{tr('Buka Revisi Jadwal', 'Reopen for Revision')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* WEEK NAVIGATION BAR */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div ref={weekPickerRef} className="relative flex items-center gap-1.5">
              <button
                type="button"
                disabled={loading || busy}
                onClick={() => handleNavigateWeek(addDaysIso(weekStart, -7))}
                aria-label={tr('Minggu sebelumnya', 'Previous week')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white text-[#475569] shadow-xs transition hover:bg-slate-50 hover:text-[#0F172A] disabled:opacity-50"
              >
                <IconSvg name="chevronLeft" className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => setWeekPickerOpen((v) => !v)}
                className="inline-flex h-10 min-w-[240px] items-center justify-between gap-2 rounded-[10px] border border-[#E2E8F0] bg-white px-4 text-[15px] font-extrabold tabular-nums text-[#0F172A] shadow-xs transition hover:border-[#CBD5E1] hover:bg-slate-50"
              >
                <span>{weekRangeLabel}</span>
                <IconSvg name="chevronDown" className="h-3.5 w-3.5 text-[#64748B]" />
              </button>

              <button
                type="button"
                disabled={loading || busy}
                onClick={() => handleNavigateWeek(addDaysIso(weekStart, 7))}
                aria-label={tr('Minggu berikutnya', 'Next week')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white text-[#475569] shadow-xs transition hover:bg-slate-50 hover:text-[#0F172A] disabled:opacity-50"
              >
                <IconSvg name="chevronRight" className="h-4 w-4" />
              </button>

              {weekPickerOpen && payload && (
                <div className="absolute left-0 top-11 z-40 w-80 rounded-xl border border-[#E2E8F0] bg-white p-2 shadow-xl">
                  <div className="flex items-center justify-between px-2 pb-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      {tr('Riwayat Dokumen Jadwal', 'Schedule Document History')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNavigateWeek(getDefaultTargetMondayWib())}
                      className="text-[11px] font-bold text-[#0284C7] hover:underline"
                    >
                      {tr('Minggu Target', 'Target Week')}
                    </button>
                  </div>
                  <div className="max-h-60 space-y-1 overflow-y-auto">
                    {payload.recentWeeks.length === 0 ? (
                      <p className="px-2 py-3 text-center text-xs text-[#64748B]">
                        {tr('Belum ada dokumen tersimpan.', 'No saved documents yet.')}
                      </p>
                    ) : (
                      payload.recentWeeks.map((w) => {
                        const isActive = w.week_start === weekStart;
                        const pill = getStatusPillPresentation(w.status, lang);
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => handleNavigateWeek(w.week_start)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                              isActive
                                ? 'bg-[#F0F9FF] text-[#0369A1] dark:bg-sky-950/60 dark:text-sky-200'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-bold text-[#0F172A]">
                                {formatWeekRangeLabel(w.week_start, w.week_end, lang)}
                              </p>
                              <p className="truncate font-mono text-[11px] text-[#64748B]">
                                {w.doc_no}{w.revision_no > 0 ? ` (Rev.${w.revision_no})` : ''}
                              </p>
                            </div>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}>
                              {pill.label.split(' ')[0]}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={loading || busy}
              onClick={() => handleNavigateWeek(currentWeekMonday)}
              className={`inline-flex h-10 items-center rounded-[10px] border px-4 text-[14px] font-bold transition disabled:opacity-50 ${
                weekStart === currentWeekMonday
                  ? 'border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1] dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200'
                  : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              {tr('Minggu ini', 'This week')}
            </button>

            {getDefaultTargetMondayWib() !== currentWeekMonday && (
              <button
                type="button"
                disabled={loading || busy}
                onClick={() => handleNavigateWeek(getDefaultTargetMondayWib())}
                className={`inline-flex h-10 items-center rounded-[10px] border px-4 text-[14px] font-bold transition disabled:opacity-50 ${
                  weekStart === getDefaultTargetMondayWib()
                    ? 'border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1] dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50 hover:text-[#0F172A]'
                }`}
              >
                {tr('Minggu Target', 'Target Week')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-4 text-[14.5px] font-bold tabular-nums text-[#0F172A]">
            <span className="inline-flex items-center gap-1.5">
              <IconSvg name="users" className="h-4 w-4 text-[#64748B]" />
              <span>
                {personnel.length} {tr('personel', 'personnel')}
              </span>
            </span>
            <span className="h-4 w-px bg-[#CBD5E1]" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5">
              <IconSvg name="clock" className="h-4 w-4 text-[#64748B]" />
              <span>
                {analytics.totalOtHours} {tr('jam lembur', 'OT hrs')}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* MOBILE HEADER COMPACT */}
      <div className="space-y-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => handleNavigateWeek(addDaysIso(weekStart, -7))}
            aria-label={tr('Minggu sebelumnya', 'Previous week')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#334155] shadow-xs active:scale-95 disabled:opacity-50"
          >
            <IconSvg name="chevronLeft" className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setWeekPickerOpen((v) => !v)}
            className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EEF6FD] px-3 text-[15px] font-black tabular-nums text-[#0F172A] dark:bg-sky-950/60 dark:text-slate-100"
          >
            <span className="truncate">{weekRangeLabel}</span>
            <IconSvg name="chevronDown" className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
          </button>

          <button
            type="button"
            disabled={loading || busy}
            onClick={() => handleNavigateWeek(addDaysIso(weekStart, 7))}
            aria-label={tr('Minggu berikutnya', 'Next week')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#334155] shadow-xs active:scale-95 disabled:opacity-50"
          >
            <IconSvg name="chevronRight" className="h-5 w-5" />
          </button>
        </div>

        {weekPickerOpen && payload && (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-2.5 shadow-md space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                {tr('Pilih Minggu', 'Select Week')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleNavigateWeek(currentWeekMonday)}
                  className="text-xs font-bold text-[#0284C7]"
                >
                  {tr('Minggu ini', 'This week')}
                </button>
                <button
                  type="button"
                  onClick={() => setWeekPickerOpen(false)}
                  className="text-xs font-semibold text-[#64748B]"
                >
                  {tr('Tutup', 'Close')}
                </button>
              </div>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {payload.recentWeeks.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => handleNavigateWeek(w.week_start)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs ${
                    w.week_start === weekStart ? 'bg-[#F0F9FF] font-bold text-[#0369A1]' : 'bg-slate-50 text-[#0F172A]'
                  }`}
                >
                  <span>{formatWeekRangeLabel(w.week_start, w.week_end, lang)}</span>
                  <span className="font-mono text-[11px] text-[#64748B]">{w.doc_no}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-[13px] font-extrabold ${statusPill.cls}`}
          >
            <IconSvg
              name={statusPill.icon === 'check' || statusPill.icon === 'hrd' ? 'checkCircle' : 'clock'}
              className="h-3.5 w-3.5"
            />
            <span>{statusPill.label}</span>
          </span>
          {schedule && schedule.revision_no > 0 && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
              Rev. #{schedule.revision_no}
            </span>
          )}
        </div>

        {myPerson && (
          <div className="grid grid-cols-2 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setMobileTab('MY')}
              className={`flex min-h-[42px] items-center justify-center rounded-lg text-[15px] font-extrabold transition ${
                effectiveMobileTab === 'MY'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-[#334155] hover:bg-slate-50'
              }`}
            >
              {tr('Jadwal Saya', 'My Schedule')}
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('TEAM')}
              className={`flex min-h-[42px] items-center justify-center rounded-lg text-[15px] font-extrabold transition ${
                effectiveMobileTab === 'TEAM'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-[#334155] hover:bg-slate-50'
              }`}
            >
              {tr('Jadwal Tim', 'Team Schedule')}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-[13px] font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 rounded p-1 opacity-70 hover:opacity-100"
            aria-label={tr('Tutup pesan', 'Dismiss message')}
          >
            <IconSvg name="x" className="h-4 w-4" />
          </button>
        </div>
      )}

      {schedule?.rejection_note && status === 'DRAFT' && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-900">
          <strong className="font-bold">{tr('Dikembalikan untuk revisi', 'Returned for revision')}</strong>{' '}
          {tr('oleh', 'by')} {schedule.rejected_by} ({fmtWib(schedule.rejected_at)}): {schedule.rejection_note}
        </div>
      )}

      {loading && !payload && (
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white" />
          <div className="h-72 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white" />
        </div>
      )}

      {/* 4 KPI CARDS KHUSUS SUPERVISOR / MANAGER / PLANT MANAGER */}
      {payload && isManagerialRole && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-[#475569]">{tr('Total Personel', 'Total Personnel')}</p>
              <IconSvg name="users" className="h-4 w-4 text-[#0284C7]" />
            </div>
            <p className="mt-1.5 text-[28px] font-black leading-none tabular-nums text-[#0F172A]">
              {personnel.length}
            </p>
            <p className="mt-1.5 text-[12px] text-[#64748B]">{tr('Staff & Teknisi aktif', 'Active Staff & Technicians')}</p>
          </div>

          {(() => {
            const isBlankWeek = !schedule && personnel.length > 0 && unsetKeys.size >= personnel.length * 6;
            const gapCount = analytics.coverageWarnings.length;
            return (
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-bold text-[#475569]">{tr('Kekosongan Shift', 'Shift Gaps')}</p>
                  <IconSvg
                    name="warning"
                    className={`h-4 w-4 ${
                      isBlankWeek
                        ? 'text-[#94A3B8]'
                        : gapCount > 0 || unsetKeys.size > 0
                          ? 'text-[#D97706]'
                          : 'text-[#059669]'
                    }`}
                  />
                </div>
                <p
                  className={`mt-1.5 text-[28px] font-black leading-none tabular-nums ${
                    isBlankWeek
                      ? 'text-[#94A3B8]'
                      : gapCount > 0 || unsetKeys.size > 0
                        ? 'text-[#D97706]'
                        : 'text-[#059669]'
                  }`}
                >
                  {isBlankWeek ? '—' : gapCount}
                </p>
                <p className="mt-1.5 text-[12px] text-[#64748B]">
                  {isBlankWeek
                    ? tr('Jadwal belum mulai diisi', 'Schedule not started yet')
                    : unsetKeys.size > 0
                      ? tr(`${unsetKeys.size} sel belum diisi (—)`, `${unsetKeys.size} empty cells (—)`)
                      : gapCount > 0
                        ? tr('Shift kosong / cakupan teknisi', 'Empty shifts / tech coverage')
                        : tr('Semua shift tercukupi', 'All shifts covered')}
                </p>
              </div>
            );
          })()}

          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-[#475569]">{tr('Konflik Rotasi', 'Rotation Conflicts')}</p>
              <IconSvg
                name="refresh"
                className={`h-4 w-4 ${analytics.rotationWarnings.length + analytics.otherWarnings.length > 0 ? 'text-[#DC2626]' : 'text-[#059669]'}`}
              />
            </div>
            <p
              className={`mt-1.5 text-[28px] font-black leading-none tabular-nums ${
                analytics.rotationWarnings.length + analytics.otherWarnings.length > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {analytics.rotationWarnings.length + analytics.otherWarnings.length}
            </p>
            <p className="mt-1.5 text-[12px] text-[#64748B]">
              {tr('Transisi S3→S1 & 7 hari penuh', 'S3→S1 turnaround & 7-day check')}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-[#475569]">{tr('Estimasi Lembur', 'Estimated Overtime')}</p>
              <IconSvg name="clock" className="h-4 w-4 text-[#059669]" />
            </div>
            <p className="mt-1.5 text-[28px] font-black leading-none tabular-nums text-[#0F172A]">
              {analytics.totalOtHours}
              <span className="ml-1 text-[13px] font-bold text-[#64748B]">{tr('jam', 'hrs')}</span>
            </p>
            <p
              className="mt-1.5 truncate text-[12px] tabular-nums text-[#64748B]"
              title={`Extend Sabtu: ${analytics.satExtendCount} org (${analytics.satExtendHours}j) · OT Minggu: ${analytics.sunOtCount} org (${analytics.sunOtHours}j)`}
            >
              {tr('Sab', 'Sat')} +{analytics.satExtendHours}j ({analytics.satExtendCount}) · {tr('Min', 'Sun')} +{analytics.sunOtHours}j ({analytics.sunOtCount})
            </p>
          </div>
        </div>
      )}

      {/* DESKTOP CONTENT */}
      {payload && (
        <div className="hidden md:block space-y-4">
          {myPerson && dates.length === 7 && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-[19px] font-black tracking-[-0.025em] text-[#0F172A]">
                  {tr('Jadwal Saya', 'My Schedule')}
                </h2>
                <span className="h-4 w-px bg-[#CBD5E1]" aria-hidden="true" />
                <p className="text-[14.5px] font-semibold text-[#334155]">
                  {myPerson.nama_karyawan} · {myPerson.seksi_line}
                </p>
              </div>

              <div className="mt-3.5 grid grid-cols-7 gap-2.5">
                {dates.map((dt, idx) => {
                  const c = grid[cellKey(myPerson.id_teknisi, dt)] || defaultCell(idx);
                  const code: ShiftCode = idx === 6 ? 'OFF' : c.shift_code;
                  const isToday = dt === todayIso;
                  const timeText =
                    idx === 6
                      ? c.ot_hours > 0
                        ? formatDotTime(c.ot_start && c.ot_end ? `${c.ot_start}–${c.ot_end}` : `${c.ot_hours}j OT`)
                        : tr('Libur', 'Off')
                      : code === 'OFF'
                        ? tr('Libur', 'Off')
                        : code === 'CT'
                          ? tr('Cuti', 'Leave')
                          : code === 'IZ'
                            ? tr('Izin', 'Permit')
                            : formatDotTime(getRegularTimeForDay(code, idx));

                  return (
                    <div
                      key={dt}
                      className={`flex flex-col items-center justify-between rounded-xl border px-2 py-3 text-center transition ${getPersonalCardSurface(code, isToday, c.ot_hours)}`}
                    >
                      <span
                        className={`text-[14.5px] font-extrabold tabular-nums ${
                          isToday ? 'text-white' : 'text-[#0F172A] dark:text-slate-100'
                        }`}
                      >
                        {formatDayShortNum(dt, idx, lang)}
                      </span>

                      <span
                        className={`mt-2 inline-flex min-w-[54px] items-center justify-center rounded-lg px-3 py-1 text-[14px] font-black tabular-nums ${getPersonalInnerPill(code, isToday, c.ot_hours)}`}
                      >
                        {idx === 6 ? (c.ot_hours > 0 ? `OT ${c.ot_hours}j` : 'OFF') : code}
                      </span>

                      <span
                        className={`mt-2 text-[13.5px] font-semibold tabular-nums ${
                          isToday ? 'text-white/95' : 'text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {timeText}
                      </span>

                      {idx !== 6 && c.ot_hours > 0 && (
                        <span
                          className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${
                            isToday
                              ? 'bg-emerald-400/25 text-white'
                              : 'border border-[#6EE7B7] bg-[#ECFDF5] text-[#047857]'
                          }`}
                        >
                          +{c.ot_hours}j OT
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {analytics.allWarnings.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-[#FDE68A] bg-[#FFFBEB] dark:border-amber-800/80 dark:bg-amber-950/40">
              <button
                type="button"
                onClick={() => setWarningsOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-amber-100/40"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-2 text-[14.5px] font-extrabold text-[#92400E] dark:text-amber-300">
                    <IconSvg name="warning" className="h-4 w-4 shrink-0 text-[#D97706]" />
                    <span className="tabular-nums">
                      {analytics.allWarnings.length} {tr('catatan jadwal', 'schedule notes')}
                    </span>
                  </span>
                  {warningSummaryParts && (
                    <>
                      <span className="h-4 w-px bg-amber-300/90" aria-hidden="true" />
                      <span className="text-[14px] font-semibold text-[#78350F] dark:text-amber-200/90">
                        {warningSummaryParts}
                      </span>
                    </>
                  )}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[14px] font-extrabold text-[#0284C7]">
                  <span>{warningsOpen ? tr('Tutup detail', 'Hide details') : tr('Lihat detail', 'View details')}</span>
                  <IconSvg
                    name={warningsOpen ? 'chevronDown' : 'chevronRight'}
                    className="h-4 w-4"
                  />
                </span>
              </button>

              {warningsOpen && (
                <div className="border-t border-amber-200/80 bg-white/85 px-4 py-3 dark:border-amber-800/60 dark:bg-slate-900/60">
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {analytics.coverageWarnings.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[12px] font-bold uppercase tracking-wider text-[#92400E]">
                          {tr('A. Kekosongan Personel', 'A. Personnel Coverage Gaps')} ({analytics.coverageWarnings.length})
                        </p>
                        <ul className="space-y-1">
                          {analytics.coverageWarnings.map((w) => (
                            <li key={w.id}>
                              <button
                                type="button"
                                onClick={() => handleWarningFocus(w)}
                                className="flex w-full items-center justify-between rounded-lg border border-amber-100 bg-amber-50/50 px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#78350F] transition hover:border-amber-300 hover:bg-amber-50"
                              >
                                <span>{w.message}</span>
                                <span className="text-[11px] font-bold text-[#0284C7]">{tr('Sorot', 'Highlight')}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(analytics.rotationWarnings.length > 0 || analytics.otherWarnings.length > 0) && (
                      <div className="space-y-2">
                        {analytics.rotationWarnings.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[12px] font-bold uppercase tracking-wider text-[#B91C1C]">
                              {tr('B. Konflik Rotasi', 'B. Rotation Conflicts')} ({analytics.rotationWarnings.length})
                            </p>
                            <ul className="space-y-1">
                              {analytics.rotationWarnings.map((w) => (
                                <li key={w.id}>
                                  <button
                                    type="button"
                                    onClick={() => handleWarningFocus(w)}
                                    className="flex w-full items-center justify-between rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#B91C1C] transition hover:bg-rose-100/70"
                                  >
                                    <span>{w.message}</span>
                                    <span className="text-[11px] font-bold">{tr('Sorot', 'Highlight')}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {analytics.otherWarnings.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[12px] font-bold uppercase tracking-wider text-[#475569]">
                              {tr('C. Catatan Lainnya', 'C. Other Notes')} ({analytics.otherWarnings.length})
                            </p>
                            <ul className="space-y-1">
                              {analytics.otherWarnings.map((w) => (
                                <li key={w.id}>
                                  <button
                                    type="button"
                                    onClick={() => handleWarningFocus(w)}
                                    className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#334155] transition hover:border-sky-300"
                                  >
                                    <span>{w.message}</span>
                                    <span className="text-[11px] font-bold text-[#0284C7]">{tr('Sorot', 'Highlight')}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* JADWAL TIM — DESKTOP TABLE CARD */}
          <div
            ref={teamTableRef}
            className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[19px] font-black tracking-[-0.025em] text-[#0F172A]">
                  {tr('Jadwal Tim', 'Team Schedule')}
                </h2>
                {highlightTarget && (
                  <button
                    type="button"
                    onClick={() => setHighlightTarget(null)}
                    className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0369A1]"
                  >
                    <span>{tr('Hapus Sorotan', 'Clear Highlight')}</span>
                    <IconSvg name="x" className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <IconSvg
                    name="search"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  />
                  <input
                    type="text"
                    value={searchPerson}
                    onChange={(e) => setSearchPerson(e.target.value)}
                    placeholder={tr('Cari personel...', 'Search personnel...')}
                    className="h-10 w-56 rounded-[10px] border border-[#E2E8F0] bg-white pl-9 pr-3 text-[14px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0284C7] focus:outline-none"
                  />
                </div>

                <select
                  value={seksiFilter}
                  onChange={(e) => setSeksiFilter(e.target.value)}
                  aria-label={tr('Filter bagian', 'Filter section')}
                  className="h-10 rounded-[10px] border border-[#E2E8F0] bg-white px-3.5 text-[14px] font-bold text-[#334155] focus:border-[#0284C7] focus:outline-none"
                >
                  <option value="ALL">{tr('Semua bagian', 'All sections')}</option>
                  {seksiOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                <select
                  value={shiftFilter}
                  onChange={(e) => setShiftFilter(e.target.value as typeof shiftFilter)}
                  aria-label={tr('Filter shift', 'Filter shift')}
                  className="h-10 rounded-[10px] border border-[#E2E8F0] bg-white px-3.5 text-[14px] font-bold text-[#334155] focus:border-[#0284C7] focus:outline-none"
                >
                  <option value="ALL">{tr('Semua shift', 'All shifts')}</option>
                  <option value="S1">Shift 1 (S1)</option>
                  <option value="S2">Shift 2 (S2)</option>
                  <option value="S3">Shift 3 (S3)</option>
                  <option value="OFF">OFF / Libur</option>
                  <option value="OT">Overtime (OT)</option>
                  <option value="LEAVE">{tr('Cuti / Izin (CT/IZ)', 'Leave / Permit')}</option>
                </select>
              </div>
            </div>

            {isEditable && (!schedule || unsetKeys.size > 0) && (() => {
              const filledPersons = personnel.filter((p) =>
                dates.slice(0, 6).every((dt) => !unsetKeys.has(cellKey(p.id_teknisi, dt)))
              ).length;
              const isAllBlank = personnel.length > 0 && unsetKeys.size >= personnel.length * 6;
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#BAE6FD] bg-[#F0F9FF]/85 px-5 py-3 dark:border-sky-900 dark:bg-sky-950/35">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-extrabold text-[#075985] dark:text-sky-200">
                        {isAllBlank
                          ? tr('Jadwal minggu ini belum dibuat', 'This week schedule has not been created')
                          : tr('Lengkapi pembagian shift minggu ini', 'Complete this week shift assignment')}
                      </span>
                      <span className="rounded-full border border-[#7DD3FC] bg-white px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#0369A1] dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300">
                        {tr(`Terisi ${filledPersons}/${personnel.length} personel`, `Filled ${filledPersons}/${personnel.length} personnel`)}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#334155] dark:text-slate-300">
                      {tr(
                        'Klik "Salin dari Minggu Lalu" untuk mengisi cepat (OT direset), atau klik pil S1 / S2 / S3 / OFF di bawah nama personel untuk mengisi Senin–Sabtu sekaligus.',
                        'Click "Copy Previous Week" to prefill quickly (OT reset), or use the S1 / S2 / S3 / OFF pills under each name to fill Mon–Sat at once.'
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || loading}
                      onClick={() => void handleCopyFromPrevWeek('NONE')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 text-[13px] font-bold text-white shadow-xs transition hover:bg-[#0369A1] disabled:opacity-50"
                    >
                      <IconSvg name="refresh" className="h-3.5 w-3.5" />
                      <span>{tr('Salin dari Minggu Lalu', 'Copy Previous Week')}</span>
                    </button>
                    {!isAllBlank && (
                      <button
                        type="button"
                        disabled={busy || loading}
                        onClick={handleResetBlankWeek}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12.5px] font-bold text-[#475569] transition hover:bg-slate-50 disabled:opacity-50"
                      >
                        {tr('Kosongkan Semua', 'Clear All')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="max-h-[580px] overflow-auto">
              <table className="w-full min-w-[880px] border-collapse">
                <thead className="sticky top-0 z-20 bg-[#F8FAFC] dark:bg-slate-900">
                  <tr className="border-b border-[#E2E8F0] text-[13.5px] font-extrabold text-[#0F172A]">
                    <th className="sticky left-0 z-30 w-[230px] bg-[#F8FAFC] px-5 py-3 text-left dark:bg-slate-900">
                      {tr('Personel', 'Personnel')}
                    </th>
                    {dates.map((dt, idx) => {
                      const isTodayCol = dt === todayIso;
                      const isHighlightedCol = highlightTarget?.dayIndex === idx;
                      return (
                        <th
                          key={dt}
                          className={`w-[92px] px-2 py-3 text-center tabular-nums transition ${
                            isHighlightedCol
                              ? 'bg-amber-100/80 text-amber-950'
                              : isTodayCol
                                ? 'bg-[#EFF6FF] text-[#0369A1] dark:bg-sky-950/60 dark:text-sky-300'
                                : ''
                          }`}
                        >
                          <div>{formatDayShortNum(dt, idx, lang)}</div>
                          {isEditable && (
                            <div className="mt-0.5 text-[10px] font-medium text-[#64748B]">
                              {idx === 5 ? '5j / +3j' : idx === 6 ? 'OT' : '8j'}
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="w-[68px] px-3 py-3 text-center">OT</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-[#EEF2F6] dark:divide-slate-800">
                  {filteredPersonnel.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[13px] text-[#64748B]">
                        {tr('Tidak ada personel yang sesuai filter pencarian.', 'No personnel match the current filters.')}
                      </td>
                    </tr>
                  ) : (
                    filteredPersonnel.map((p, rowIdx) => {
                      const prevSection = rowIdx > 0 ? filteredPersonnel[rowIdx - 1].seksi_line : null;
                      const showSectionHeader = rowIdx === 0 || p.seksi_line !== prevSection;
                      const sectionCount = showSectionHeader
                        ? filteredPersonnel.filter((x) => x.seksi_line === p.seksi_line).length
                        : 0;
                      const isMe = p.id_teknisi === currentUser.id_teknisi;
                      const isHighlightedRow = highlightTarget?.personId === p.id_teknisi;
                      const personOt = dates.reduce(
                        (acc, dt, idx) => acc + (grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx)).ot_hours,
                        0
                      );
                      const rowWeekdayCells = dates.slice(0, 6).map((dt, idx) => ({
                        key: cellKey(p.id_teknisi, dt),
                        cell: grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx),
                      }));
                      const rowHasUnset = rowWeekdayCells.some((x) => unsetKeys.has(x.key));
                      const uniformCode =
                        !rowHasUnset &&
                        rowWeekdayCells.length === 6 &&
                        rowWeekdayCells.every((x) => x.cell.shift_code === rowWeekdayCells[0].cell.shift_code)
                          ? rowWeekdayCells[0].cell.shift_code
                          : null;

                      const rowBgClass = isHighlightedRow
                        ? 'bg-amber-50/90 dark:bg-amber-950/40'
                        : isMe
                          ? 'bg-[#EFF6FF]/75 dark:bg-sky-950/35'
                          : 'bg-white hover:bg-[#F8FAFC] dark:bg-slate-900 dark:hover:bg-slate-800/60';

                      const stickyBgClass = isHighlightedRow
                        ? 'bg-amber-50 dark:bg-amber-950/60'
                        : isMe
                          ? 'bg-[#EFF6FF] dark:bg-sky-950/50'
                          : 'bg-white group-hover:bg-[#F8FAFC] dark:bg-slate-900 dark:group-hover:bg-slate-800/60';

                      return (
                        <Fragment key={p.id_teknisi}>
                          {showSectionHeader && (
                            <tr className="bg-[#F1F5F9]/90 dark:bg-slate-800/80">
                              <td
                                colSpan={9}
                                className="px-5 py-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-[#475569] dark:text-slate-300"
                              >
                                {p.seksi_line || 'Maintenance'}{' '}
                                <span className="font-semibold text-[#64748B]">({sectionCount})</span>
                              </td>
                            </tr>
                          )}
                          <tr className={`group transition ${rowBgClass}`}>
                          <td className={`sticky left-0 z-10 px-5 py-2.5 align-middle transition ${stickyBgClass}`}>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-[14.5px] font-bold leading-snug text-[#0F172A]">
                                  {p.nama_karyawan}
                                </p>
                                {isEditable && rowHasUnset && (
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" title={tr('Belum lengkap', 'Incomplete')} />
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {isEditable ? (
                                  (['S1', 'S2', 'S3', 'OFF'] as const).map((code) => {
                                    const active = uniformCode === code;
                                    const pillCls =
                                      code === 'S1'
                                        ? active
                                          ? 'border-[#0284C7] bg-[#0284C7] text-white'
                                          : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#075985] hover:border-[#0284C7]'
                                        : code === 'S2'
                                          ? active
                                            ? 'border-[#EA580C] bg-[#EA580C] text-white'
                                            : 'border-[#FED7AA] bg-[#FFF7ED] text-[#9A3412] hover:border-[#EA580C]'
                                          : code === 'S3'
                                            ? active
                                              ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                                              : 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6] hover:border-[#7C3AED]'
                                            : active
                                              ? 'border-[#475569] bg-[#475569] text-white'
                                              : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] hover:border-[#64748B]';
                                    return (
                                      <button
                                        key={code}
                                        type="button"
                                        title={`Isi penuh Senin–Sabtu: ${code}`}
                                        onClick={() => {
                                          handleRowQuickFill(p, code);
                                          setUnsetKeys((prev) => {
                                            if (prev.size === 0) return prev;
                                            const next = new Set(prev);
                                            for (let i = 0; i < 6; i++) next.delete(cellKey(p.id_teknisi, dates[i]));
                                            return next;
                                          });
                                        }}
                                        className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold leading-none transition ${pillCls}`}
                                      >
                                        {code}
                                      </button>
                                    );
                                  })
                                ) : (
                                  <span className="text-[12.5px] font-medium text-[#64748B]">{p.seksi_line}</span>
                                )}
                              </div>
                            </div>
                          </td>

                          {dates.map((dt, idx) => {
                            const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
                            const code: ShiftCode = idx === 6 ? 'OFF' : c.shift_code;
                            const isSat = idx === 5;
                            const isSun = idx === 6;
                            const isTodayCol = dt === todayIso;
                            const isHighlightedCol = highlightTarget?.dayIndex === idx;
                            const isConflictCell = analytics.conflictCellKeys.has(cellKey(p.id_teknisi, dt));

                            const tdTone = isHighlightedCol
                              ? 'bg-amber-50/70'
                              : isTodayCol && !isMe
                                ? 'bg-[#F0F9FF]/45 dark:bg-sky-950/20'
                                : '';

                            if (isSun) {
                              return (
                                <td key={dt} className={`px-2 py-2.5 text-center align-middle ${tdTone}`}>
                                  {isEditable ? (
                                    <button
                                      type="button"
                                      onClick={() => openCellModal(p, dt, 6)}
                                      className={`inline-flex h-9 w-full min-w-[74px] items-center justify-center rounded-lg border px-2 text-[13.5px] font-extrabold tabular-nums transition ${
                                        c.ot_hours > 0
                                          ? 'border-[#6EE7B7] bg-[#ECFDF5] text-[#047857] hover:bg-emerald-100'
                                          : 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B] hover:border-[#0284C7] hover:text-[#0369A1]'
                                      }`}
                                    >
                                      {c.ot_hours > 0 ? `OT ${c.ot_hours}j` : '+ OT'}
                                    </button>
                                  ) : (
                                    <span
                                      className={`inline-flex h-9 w-full min-w-[74px] items-center justify-center rounded-lg border px-2 text-[14px] font-extrabold tabular-nums ${getShiftBadgeTone('OFF', c.ot_hours)}`}
                                    >
                                      {c.ot_hours > 0 ? `OT ${c.ot_hours}j` : 'OFF'}
                                    </span>
                                  )}
                                </td>
                              );
                            }

                            const isUnsetCell = unsetKeys.has(cellKey(p.id_teknisi, dt));
                            return (
                              <td key={dt} className={`px-2 py-2.5 text-center align-middle ${tdTone}`}>
                                {isEditable ? (
                                  <div className="flex flex-col items-center gap-1">
                                    <select
                                      value={isUnsetCell ? '' : c.shift_code}
                                      onChange={(e) => {
                                        const val = e.target.value as ShiftCode | '';
                                        if (!val) return;
                                        handleQuickShiftChange(p, dt, idx, val);
                                        setUnsetKeys((prev) => {
                                          if (!prev.has(cellKey(p.id_teknisi, dt))) return prev;
                                          const next = new Set(prev);
                                          next.delete(cellKey(p.id_teknisi, dt));
                                          return next;
                                        });
                                      }}
                                      className={`h-9 w-full min-w-[74px] cursor-pointer rounded-lg border px-2 text-center text-[14px] font-extrabold transition focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 ${
                                        isUnsetCell
                                          ? 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#94A3B8] hover:border-[#0284C7] dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-400'
                                          : getShiftBadgeTone(code, 0, isConflictCell)
                                      }`}
                                    >
                                      {isUnsetCell && (
                                        <option value="" disabled>
                                          —
                                        </option>
                                      )}
                                      {SHIFT_CODES.map((sc) => (
                                        <option key={sc} value={sc}>
                                          {sc}
                                        </option>
                                      ))}
                                    </select>
                                    {isSat && !isUnsetCell && (code === 'S1' || code === 'S2' || code === 'S3') && (
                                      <button
                                        type="button"
                                        onClick={() => openCellModal(p, dt, 5, c.ot_hours === 0)}
                                        className={`w-full rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums transition ${
                                          c.ot_hours > 0
                                            ? 'bg-[#059669] text-white hover:bg-emerald-700'
                                            : 'border border-[#6EE7B7] bg-[#ECFDF5] text-[#047857] hover:bg-emerald-100'
                                        }`}
                                      >
                                        {c.ot_hours > 0 ? `+${c.ot_hours}j OT` : '+3j OT'}
                                      </button>
                                    )}
                                    {!isSat && c.ot_hours > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => openCellModal(p, dt, idx)}
                                        className="w-full rounded-md bg-[#059669] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white"
                                      >
                                        +{c.ot_hours}j OT
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-center gap-0.5">
                                    <span
                                      title={c.ot_hours > 0 ? `+${c.ot_hours}j OT (${c.ot_start}–${c.ot_end})` : undefined}
                                      className={`inline-flex h-9 w-full min-w-[74px] items-center justify-center rounded-lg border px-2 text-[14px] font-extrabold tabular-nums ${getShiftBadgeTone(code, 0, isConflictCell)}`}
                                    >
                                      {code}
                                    </span>
                                    {c.ot_hours > 0 && (
                                      <span className="inline-flex rounded-full border border-[#6EE7B7] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#047857]">
                                        +{c.ot_hours}j OT
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}

                          <td className="px-3 py-2.5 text-center text-[14.5px] font-extrabold tabular-nums text-[#0F172A]">
                            {personOt > 0 ? (
                              <span className="inline-flex rounded-md border border-[#6EE7B7] bg-[#ECFDF5] px-2 py-0.5 text-[12px] font-bold text-[#047857]">
                                {personOt}j
                              </span>
                            ) : (
                              <span className="text-[#0F172A]">0j</span>
                            )}
                          </td>
                        </tr>
                        </Fragment>
                      );
                    })
                  )}
                </tbody>

                <tfoot className="border-t-2 border-[#E2E8F0] bg-[#F8FAFC] dark:bg-slate-900/90">
                  {(['S1', 'S2', 'S3', 'OT'] as const).map((key) => {
                    const label =
                      key === 'S1'
                        ? tr('Rekap Shift 1', 'Shift 1 Summary')
                        : key === 'S2'
                          ? tr('Rekap Shift 2', 'Shift 2 Summary')
                          : key === 'S3'
                            ? tr('Rekap Shift 3', 'Shift 3 Summary')
                            : tr('Rekap Personel OT', 'Overtime Personnel');
                    const dotColor =
                      key === 'S1'
                        ? 'bg-[#0284C7]'
                        : key === 'S2'
                          ? 'bg-[#D97706]'
                          : key === 'S3'
                            ? 'bg-[#7C3AED]'
                            : 'bg-[#059669]';
                    const sumTotal =
                      key === 'OT'
                        ? `${analytics.totalOtHours}j`
                        : analytics.daily.reduce((a, b) => a + b[key], 0);
                    return (
                      <tr key={key} className="border-t border-[#E2E8F0]/80 text-[13.5px] font-extrabold text-[#0F172A]">
                        <td className="sticky left-0 z-10 bg-[#F8FAFC] px-5 py-2 dark:bg-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                            <span>{label}</span>
                          </span>
                        </td>
                        {analytics.daily.map((d, i) => (
                          <td key={i} className="px-2 py-2 text-center tabular-nums text-[#0F172A]">
                            {d[key]}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-center tabular-nums text-[#0F172A]">{sumTotal}</td>
                      </tr>
                    );
                  })}
                </tfoot>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#FAFCFE] px-5 py-3.5 text-[13px] font-medium text-[#334155] dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="font-semibold text-[#334155]">{tr('Legenda:', 'Legend:')}</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-md border px-2.5 py-0.5 text-[12px] font-extrabold ${getShiftBadgeTone('S1')}`}>S1</span>
                  <span className="tabular-nums">{tr('Pagi', 'Morning')} (08.00–16.00)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-md border px-2.5 py-0.5 text-[12px] font-extrabold ${getShiftBadgeTone('S2')}`}>S2</span>
                  <span className="tabular-nums">{tr('Sore', 'Afternoon')} (16.00–00.00)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-md border px-2.5 py-0.5 text-[12px] font-extrabold ${getShiftBadgeTone('S3')}`}>S3</span>
                  <span className="tabular-nums">{tr('Malam', 'Night')} (00.00–08.00)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-md border px-2.5 py-0.5 text-[12px] font-extrabold ${getShiftBadgeTone('OFF')}`}>OFF</span>
                  <span>{tr('Libur', 'Off')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-md border border-[#6EE7B7] bg-[#ECFDF5] px-2.5 py-0.5 text-[12px] font-extrabold text-[#047857]">OT</span>
                  <span>{tr('Lembur', 'Overtime')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-md border px-2.5 py-0.5 text-[12px] font-extrabold ${getShiftBadgeTone('CT')}`}>CT/IZ</span>
                  <span>{tr('Cuti / Izin', 'Leave / Permit')}</span>
                </span>
              </div>
              <span className="text-[11.5px] tabular-nums text-[#64748B]">
                {filteredPersonnel.length}/{personnel.length} {tr('personel ditampilkan', 'shown')}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* MOBILE / APK ANDROID CONTENT (< 768px) */}
      {payload && (
        <div className="space-y-3.5 md:hidden">
          {effectiveMobileTab === 'MY' && myPerson && mobileHeroData && (
            <>
              <div
                className={`rounded-2xl p-4 shadow-sm ${getHeroCardTone(
                  mobileHeroData.heroCode,
                  mobileHeroData.heroCell.ot_hours
                )}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-bold text-white/95">
                      {mobileHeroData.isHeroToday ? `${tr('Hari ini', 'Today')} · ` : ''}
                      {formatDayCommaShort(mobileHeroData.heroDate, mobileHeroData.heroIdx, lang)}
                    </p>
                    <h2 className="mt-1 text-[26px] font-black leading-tight tracking-[-0.02em] text-white">
                      {mobileHeroData.heroIdx === 6 && mobileHeroData.heroCell.ot_hours > 0
                        ? `Overtime · ${mobileHeroData.heroCell.ot_hours} ${tr('Jam', 'Hrs')}`
                        : getShiftPeriodName(mobileHeroData.heroCode, lang)}
                    </h2>
                    <p className="mt-1 text-[27px] font-black leading-tight tabular-nums tracking-[-0.02em] text-white">
                      {mobileHeroData.heroIdx === 6
                        ? mobileHeroData.heroCell.ot_hours > 0
                          ? `${formatDotTime(
                              mobileHeroData.heroCell.ot_start && mobileHeroData.heroCell.ot_end
                                ? `${mobileHeroData.heroCell.ot_start} – ${mobileHeroData.heroCell.ot_end}`
                                : `${mobileHeroData.heroCell.ot_hours} jam`
                            )} WIB`
                          : tr('Hari Libur', 'Day Off')
                        : mobileHeroData.heroCode === 'OFF' ||
                            mobileHeroData.heroCode === 'CT' ||
                            mobileHeroData.heroCode === 'IZ'
                          ? tr('Tidak Masuk Kerja', 'Off Duty')
                          : `${formatDotTime(
                              getRegularTimeForDay(mobileHeroData.heroCode, mobileHeroData.heroIdx).replace('–', ' – ')
                            )} WIB`}
                    </p>

                    {mobileHeroData.heroIdx !== 6 && mobileHeroData.heroCell.ot_hours > 0 && (
                      <span className="mt-2 inline-flex items-center rounded-full bg-white/20 px-2.5 py-0.5 text-[12px] font-bold tabular-nums text-white">
                        +{mobileHeroData.heroCell.ot_hours}j OT
                        {mobileHeroData.heroCell.ot_start && mobileHeroData.heroCell.ot_end
                          ? ` (${formatDotTime(mobileHeroData.heroCell.ot_start)}–${formatDotTime(mobileHeroData.heroCell.ot_end)})`
                          : ''}
                      </span>
                    )}

                    {mobileHeroData.nextWorkDay && (
                      <p className="mt-2 text-[12.5px] font-medium text-white/90">
                        {tr('Masuk berikutnya:', 'Next shift:')}{' '}
                        <strong className="font-bold">
                          {formatDayCommaShort(mobileHeroData.nextWorkDay.date, mobileHeroData.nextWorkDay.dayIdx, lang)}{' '}
                          ({mobileHeroData.nextWorkDay.code} · {mobileHeroData.nextWorkDay.time})
                        </strong>
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-white/90">
                    <IconSvg
                      name={
                        mobileHeroData.heroCode === 'S1'
                          ? 'sun'
                          : mobileHeroData.heroCode === 'S2'
                            ? 'sunset'
                            : mobileHeroData.heroCode === 'S3'
                              ? 'moon'
                              : 'calendarOff'
                      }
                      className="h-11 w-11"
                    />
                  </div>
                </div>

                <div className="mt-3.5 flex items-center gap-2 border-t border-white/25 pt-3 text-[14.5px] font-bold text-white">
                  <IconSvg name="user" className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {myPerson.nama_karyawan} · {myPerson.seksi_line}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between px-0.5">
                  <h3 className="text-[19px] font-black tracking-[-0.025em] text-[#0F172A]">
                    {tr('Jadwal Minggu Ini', 'This Week Schedule')}
                  </h3>
                  <span className="text-[14px] font-bold tabular-nums text-[#475569]">
                    {mobileHeroData.workDaysCount} {tr('hari kerja', 'work days')}
                  </span>
                </div>

                <div className="divide-y divide-[#EEF2F6] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs dark:divide-slate-800">
                  {mobileHeroData.otherDays.map(({ date, dayIdx, cell }) => {
                    const code: ShiftCode = dayIdx === 6 ? 'OFF' : cell.shift_code;
                    const isTomorrow = date === tomorrowIso;
                    const timeStr =
                      dayIdx === 6
                        ? cell.ot_hours > 0
                          ? formatDotTime(
                              cell.ot_start && cell.ot_end ? `${cell.ot_start} – ${cell.ot_end}` : `OT ${cell.ot_hours}j`
                            )
                          : tr('Libur', 'Off')
                        : code === 'OFF'
                          ? tr('Libur', 'Off')
                          : code === 'CT'
                            ? tr('Cuti', 'Leave')
                            : code === 'IZ'
                              ? tr('Izin', 'Permit')
                              : formatDotTime(getRegularTimeForDay(code, dayIdx).replace('–', ' – '));

                    return (
                      <div key={date} className="flex items-center justify-between gap-2 px-4 py-3">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="truncate text-[15px] font-bold text-[#0F172A]">
                            {formatDayCommaShort(date, dayIdx, lang)}
                          </span>
                          {isTomorrow && (
                            <span className="shrink-0 rounded-md bg-[#E0F2FE] px-1.5 py-0.5 text-[11px] font-bold text-[#0369A1]">
                              {tr('Besok', 'Tomorrow')}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`inline-flex min-w-[58px] items-center justify-center rounded-lg border px-3 py-1 text-[13.5px] font-extrabold tabular-nums ${getShiftBadgeTone(code, cell.ot_hours)}`}
                          >
                            {dayIdx === 6 ? (cell.ot_hours > 0 ? `OT ${cell.ot_hours}j` : 'OFF') : code}
                          </span>
                          <div className="min-w-[92px] text-right">
                            <p className="text-[14.5px] font-bold tabular-nums text-[#0F172A]">{timeStr}</p>
                            {dayIdx !== 6 && cell.ot_hours > 0 && (
                              <p className="text-[11px] font-bold tabular-nums text-[#047857]">+{cell.ot_hours}j OT</p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {analytics.allWarnings.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] dark:border-amber-800/80 dark:bg-amber-950/40">
                  <button
                    type="button"
                    onClick={() => setWarningsOpen((v) => !v)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-3 text-left"
                  >
                    <span className="inline-flex items-center gap-2.5 text-[15px] font-extrabold text-[#92400E] dark:text-amber-300">
                      <IconSvg name="warning" className="h-5 w-5 shrink-0 text-[#D97706]" />
                      <span className="tabular-nums">
                        {analytics.allWarnings.length} {tr('catatan jadwal tim', 'team schedule notes')}
                      </span>
                    </span>
                    <IconSvg
                      name={warningsOpen ? 'chevronDown' : 'chevronRight'}
                      className="h-4 w-4 shrink-0 text-[#92400E]"
                    />
                  </button>
                  {warningsOpen && (
                    <div className="space-y-1.5 border-t border-amber-200/80 bg-white/90 px-3.5 py-3 text-[12.5px] dark:bg-slate-900/60">
                      {analytics.allWarnings.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            if (typeof w.dayIndex === 'number') setMobileDayIdx(w.dayIndex);
                            setMobileTab('TEAM');
                          }}
                          className="flex w-full items-start justify-between gap-2 rounded-lg border border-amber-100 bg-amber-50/50 px-2.5 py-2 text-left text-[#78350F]"
                        >
                          <span>{w.message}</span>
                          <IconSvg name="chevronRight" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0284C7]" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {effectiveMobileTab === 'TEAM' && dates.length === 7 && (
            <div className="space-y-3">
              <div className="grid grid-cols-7 gap-1.5">
                {dates.map((dt, idx) => {
                  const active = idx === mobileDayIdx;
                  const isToday = dt === todayIso;
                  const dayNum = Number(dt.split('-')[2] || 0);
                  const shortName = lang === 'en' ? DAY_SHORT_EN[idx] : DAY_SHORT_ID[idx];
                  return (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => setMobileDayIdx(idx)}
                      className={`flex min-h-[54px] flex-col items-center justify-center rounded-xl border px-1 py-1.5 transition ${
                        active
                          ? 'border-[#0284C7] bg-[#0284C7] text-white shadow-xs'
                          : isToday
                            ? 'border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1]'
                            : 'border-[#E2E8F0] bg-white text-[#334155]'
                      }`}
                    >
                      <span className="text-[11px] font-semibold">{shortName}</span>
                      <span className="mt-0.5 text-[14px] font-extrabold tabular-nums">{dayNum}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-xs">
                <div className="relative">
                  <IconSvg
                    name="search"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  />
                  <input
                    type="text"
                    value={searchPerson}
                    onChange={(e) => setSearchPerson(e.target.value)}
                    placeholder={tr('Cari personel...', 'Search personnel...')}
                    className="h-11 w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-[14px] text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={seksiFilter}
                    onChange={(e) => setSeksiFilter(e.target.value)}
                    className="h-10 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-[13px] font-semibold text-[#334155]"
                  >
                    <option value="ALL">{tr('Semua Bagian', 'All Sections')}</option>
                    {seksiOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={shiftFilter}
                    onChange={(e) => setShiftFilter(e.target.value as typeof shiftFilter)}
                    className="h-10 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-[13px] font-semibold text-[#334155]"
                  >
                    <option value="ALL">{tr('Semua Shift', 'All Shifts')}</option>
                    <option value="S1">Shift 1 (S1)</option>
                    <option value="S2">Shift 2 (S2)</option>
                    <option value="S3">Shift 3 (S3)</option>
                    <option value="OFF">OFF / Libur</option>
                    <option value="OT">Overtime (OT)</option>
                    <option value="LEAVE">Cuti / Izin</option>
                  </select>
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
                  <div className="rounded-lg border border-[#7DD3FC] bg-[#F0F9FF] py-1.5">
                    <p className="text-[10px] font-bold text-[#075985]">S1</p>
                    <p className="text-[14px] font-extrabold tabular-nums text-[#075985]">
                      {analytics.daily[mobileDayIdx]?.S1 ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#FDBA74] bg-[#FFF7ED] py-1.5">
                    <p className="text-[10px] font-bold text-[#9A3412]">S2</p>
                    <p className="text-[14px] font-extrabold tabular-nums text-[#9A3412]">
                      {analytics.daily[mobileDayIdx]?.S2 ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#C4B5FD] bg-[#F5F3FF] py-1.5">
                    <p className="text-[10px] font-bold text-[#5B21B6]">S3</p>
                    <p className="text-[14px] font-extrabold tabular-nums text-[#5B21B6]">
                      {analytics.daily[mobileDayIdx]?.S3 ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6EE7B7] bg-[#ECFDF5] py-1.5">
                    <p className="text-[10px] font-bold text-[#047857]">OT</p>
                    <p className="text-[14px] font-extrabold tabular-nums text-[#047857]">
                      {analytics.daily[mobileDayIdx]?.OT ?? 0}
                    </p>
                  </div>
                </div>
              </div>

              {(isEditable ||
                (schedule && status === 'MENUNGGU_CHECK_MGR' && canCheck) ||
                (schedule && (status === 'MENUNGGU_APPROVE_PM' || status === 'MENUNGGU_CHECK_MGR') && canApprove)) && (
                <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-xs">
                  {isEditable && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveOrSubmit('SAVE_DRAFT')}
                        className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#0F172A]"
                      >
                        {dirty ? tr('Simpan Draft *', 'Save Draft *') : tr('Simpan Draft', 'Save Draft')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveOrSubmit('SUBMIT')}
                        className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-3 text-[13px] font-bold text-white"
                      >
                        {canApprove ? tr('Setujui', 'Approve') : tr('Ajukan', 'Submit')}
                      </button>
                    </>
                  )}
                  {schedule && status === 'MENUNGGU_CHECK_MGR' && canCheck && !canApprove && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleWorkflowAction('CHECK_MGR')}
                        className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#059669] px-3 text-[13px] font-bold text-white"
                      >
                        {tr('Periksa & Teruskan', 'Check & Forward')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setShowRejectModal(true)}
                        className="flex min-h-[44px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-[13px] font-bold text-[#DC2626]"
                      >
                        {tr('Revisi', 'Revise')}
                      </button>
                    </>
                  )}
                  {schedule && (status === 'MENUNGGU_APPROVE_PM' || status === 'MENUNGGU_CHECK_MGR') && canApprove && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleWorkflowAction('APPROVE_PM')}
                        className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#059669] px-3 text-[13px] font-bold text-white"
                      >
                        {tr('Setujui (Plant Mgr)', 'Approve (Plant Mgr)')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setShowRejectModal(true)}
                        className="flex min-h-[44px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-[13px] font-bold text-[#DC2626]"
                      >
                        {tr('Revisi', 'Revise')}
                      </button>
                    </>
                  )}
                </div>
              )}

              {mobileGroupDefs.map((grp) => {
                const members = mobileDayGroups[grp.key];
                const isOpen = Boolean(mobileShiftGroupsOpen[grp.key]);
                const groupWarnings =
                  grp.key === 'S1' || grp.key === 'S2' || grp.key === 'S3'
                    ? analytics.coverageWarnings.filter(
                        (w) => w.dayIndex === mobileDayIdx && w.shiftCode === grp.key
                      )
                    : [];

                return (
                  <div
                    key={grp.key}
                    className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs ${grp.barCls}`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setMobileShiftGroupsOpen((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                      }
                      className="flex min-h-[54px] w-full items-center justify-between gap-2 px-4 py-3 text-left"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-black tracking-wide text-[#0F172A]">{grp.title}</p>
                        <p className="text-[12px] font-medium tabular-nums text-[#64748B]">{grp.time}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold tabular-nums ${grp.countCls}`}
                        >
                          {members.length} {tr('Orang', 'Staff')}
                        </span>
                        <IconSvg
                          name={isOpen ? 'chevronDown' : 'chevronRight'}
                          className="h-4 w-4 text-[#64748B]"
                        />
                      </div>
                    </button>

                    {groupWarnings.length > 0 && (
                      <div className="mx-3 mb-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-[12px] font-semibold text-[#B91C1C]">
                        {groupWarnings.map((w) => (
                          <div key={w.id} className="flex items-center gap-1.5">
                            <IconSvg name="warning" className="h-3.5 w-3.5 shrink-0" />
                            <span>{w.message}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {isOpen && (
                      <div className="divide-y divide-[#EEF2F6] border-t border-[#EEF2F6] dark:divide-slate-800">
                        {members.length === 0 ? (
                          <p className="px-4 py-3 text-[12.5px] text-[#64748B]">
                            {tr('Tidak ada personel pada kelompok ini.', 'No personnel in this group.')}
                          </p>
                        ) : (
                          members.map(({ person, cell }) => {
                            const isMe = person.id_teknisi === currentUser.id_teknisi;
                            return (
                              <div
                                key={person.id_teknisi}
                                className={`flex items-center justify-between gap-2.5 px-4 py-2.5 ${
                                  isMe ? 'bg-[#EFF6FF]/70' : ''
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E2E8F0] text-[12px] font-bold text-[#334155]">
                                    {getInitials(person.nama_karyawan)}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-[15px] font-bold text-[#0F172A]">
                                      {person.nama_karyawan}
                                    </p>
                                    <p className="truncate text-[12px] text-[#64748B]">{person.seksi_line}</p>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {cell.ot_hours > 0 && (
                                    <span className="rounded-full border border-[#6EE7B7] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#047857]">
                                      +{cell.ot_hours}j OT
                                    </span>
                                  )}
                                  {isEditable && (
                                    <button
                                      type="button"
                                      onClick={() => openCellModal(person, dates[mobileDayIdx], mobileDayIdx)}
                                      aria-label={`Edit ${person.nama_karyawan}`}
                                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] active:bg-slate-100"
                                    >
                                      <IconSvg name="edit" className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePrintA4}
                  disabled={loading || !payload}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-3 text-[13px] font-bold text-[#0369A1]"
                >
                  <IconSvg name="printer" className="h-4 w-4" />
                  <span>{tr('Cetak A4', 'Print A4')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportExcel()}
                  disabled={exporting || loading}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-[13px] font-bold text-[#059669]"
                >
                  <IconSvg name="excel" className="h-4 w-4" />
                  <span>{exporting ? '...' : tr('Ekspor Excel', 'Export Excel')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ACCORDIONS: STANDAR JAM KERJA, CATATAN & OT, RIWAYAT PERSETUJUAN */}
      {payload && (
        <div className="space-y-2.5">
          <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => setOpenAccordions((p) => ({ ...p, hours: !p.hours }))}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50/70 md:px-5"
            >
              <span className="inline-flex items-center gap-2.5 text-[15px] font-extrabold text-[#0F172A]">
                <IconSvg name="clock" className="h-4 w-4 text-[#0284C7]" />
                <span>{tr('Standar Jam Kerja', 'Standard Working Hours')}</span>
              </span>
              <IconSvg
                name={openAccordions.hours ? 'chevronDown' : 'chevronRight'}
                className="h-4 w-4 text-[#64748B]"
              />
            </button>
            {openAccordions.hours && (
              <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] px-4 py-3.5 text-[13px] text-[#475569] md:grid-cols-2 md:px-5">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:bg-slate-800/60">
                  <p className="font-bold text-[#0F172A]">{tr('Senin – Jumat (8 Jam)', 'Monday – Friday (8 Hours)')}</p>
                  <ul className="mt-1.5 space-y-1 tabular-nums">
                    <li>
                      <strong className="text-[#075985]">S1 ({tr('Pagi', 'Morning')}):</strong>{' '}
                      {formatDotTime(SHIFT_META.S1.weekdayTime)} WIB
                    </li>
                    <li>
                      <strong className="text-[#9A3412]">S2 ({tr('Sore', 'Afternoon')}):</strong>{' '}
                      {formatDotTime(SHIFT_META.S2.weekdayTime)} WIB
                    </li>
                    <li>
                      <strong className="text-[#5B21B6]">S3 ({tr('Malam', 'Night')}):</strong>{' '}
                      {formatDotTime(SHIFT_META.S3.weekdayTime)} WIB
                    </li>
                  </ul>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:bg-slate-800/60">
                  <p className="font-bold text-[#0F172A]">{tr('Sabtu (5 Jam, Bergeser Rapat)', 'Saturday (5 Hours, Compact)')}</p>
                  <ul className="mt-1.5 space-y-1 tabular-nums">
                    <li>
                      <strong className="text-[#075985]">S1:</strong> {formatDotTime(SHIFT_META.S1.saturdayTime)}{' '}
                      <span className="text-[12px] text-[#047857]">
                        (Extend +3j → {formatDotTime(SHIFT_META.S1.extendOtEnd)})
                      </span>
                    </li>
                    <li>
                      <strong className="text-[#9A3412]">S2:</strong> {formatDotTime(SHIFT_META.S2.saturdayTime)}{' '}
                      <span className="text-[12px] text-[#047857]">
                        (Extend +3j → {formatDotTime(SHIFT_META.S2.extendOtEnd)})
                      </span>
                    </li>
                    <li>
                      <strong className="text-[#5B21B6]">S3:</strong> {formatDotTime(SHIFT_META.S3.saturdayTime)}{' '}
                      <span className="text-[12px] text-[#047857]">
                        (Extend +3j → {formatDotTime(SHIFT_META.S3.extendOtEnd)})
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => setOpenAccordions((p) => ({ ...p, notes: !p.notes }))}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50/70 md:px-5"
            >
              <span className="inline-flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-[#0F172A]">
                <IconSvg name="fileText" className="h-4 w-4 text-[#0284C7]" />
                <span>{tr('Catatan Jadwal Mingguan & Rencana Lembur', 'Weekly Schedule Notes & Overtime Plan')}</span>
                {analytics.otList.length > 0 && (
                  <span className="rounded-full border border-[#6EE7B7] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#047857]">
                    {analytics.otList.length} OT · {analytics.totalOtHours}j
                  </span>
                )}
              </span>
              <IconSvg
                name={openAccordions.notes ? 'chevronDown' : 'chevronRight'}
                className="h-4 w-4 shrink-0 text-[#64748B]"
              />
            </button>
            {openAccordions.notes && (
              <div className="space-y-4 border-t border-[#E2E8F0] px-4 py-4 md:px-5">
                <div>
                  <label className="block text-[12px] font-bold text-[#334155]">
                    {tr('Catatan Jadwal Minggu Ini (Ikut Tercetak di Lembar A4)', 'Weekly Notes (Included on A4 Printout)')}
                  </label>
                  <textarea
                    rows={2}
                    disabled={!isEditable}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setDirty(true);
                    }}
                    placeholder={tr(
                      'Contoh: Fokus PM Bulanan Extruder Line A hari Sabtu & perbaikan panel utility hari Minggu...',
                      'Example: Monthly PM focus on Extruder Line A Saturday & utility panel maintenance Sunday...'
                    )}
                    className="mt-1.5 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-[13px] text-[#0F172A] focus:border-[#0284C7] focus:outline-none disabled:bg-slate-50 disabled:text-[#64748B]"
                  />
                </div>

                <div className="space-y-2">
                  <h3 className="text-[13.5px] font-bold text-[#0F172A]">
                    {tr('Lampiran Rencana Lembur (OT)', 'Overtime Plan Attachment')} ({analytics.otList.length}{' '}
                    {tr('entri', 'entries')} · {analytics.totalOtHours} {tr('jam', 'hrs')})
                  </h3>

                  {analytics.otList.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#CBD5E1] py-4 text-center text-[12.5px] text-[#64748B]">
                      {tr(
                        'Tidak ada rencana lembur (overtime) pada minggu ini.',
                        'No overtime planned for this week.'
                      )}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                      <table className="w-full min-w-[640px] border-collapse text-left text-[12.5px]">
                        <thead className="bg-[#F8FAFC] text-[12px] font-bold text-[#334155]">
                          <tr className="border-b border-[#E2E8F0]">
                            <th className="px-3 py-2">{tr('Hari / Tanggal', 'Day / Date')}</th>
                            <th className="px-3 py-2">{tr('Personel', 'Personnel')}</th>
                            <th className="px-3 py-2">{tr('Shift Reguler', 'Regular Shift')}</th>
                            <th className="px-3 py-2">{tr('Jam OT', 'OT Hours')}</th>
                            <th className="px-3 py-2 text-center">{tr('Durasi', 'Duration')}</th>
                            <th className="px-3 py-2">{tr('Keperluan / Alasan', 'Reason')}</th>
                            {isEditable && <th className="px-3 py-2 text-right">{tr('Aksi', 'Action')}</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2F6]">
                          {analytics.otList.map((o) => (
                            <tr key={`${o.person.id_teknisi}-${o.date}`} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-semibold text-[#0F172A]">
                                {formatDayCommaShort(o.date, o.dayIndex, lang)}
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-semibold text-[#0F172A]">{o.person.nama_karyawan}</span>
                                <span className="ml-1.5 text-[11.5px] text-[#64748B]">({o.person.seksi_line})</span>
                              </td>
                              <td className="px-3 py-2 tabular-nums text-[#475569]">
                                {o.dayIndex === 6
                                  ? tr('Libur (Minggu)', 'Off (Sunday)')
                                  : `${o.cell.shift_code} (${formatDotTime(getRegularTimeForDay(o.cell.shift_code, o.dayIndex))})`}
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold text-[#047857]">
                                {o.cell.ot_start && o.cell.ot_end ? `${o.cell.ot_start}–${o.cell.ot_end}` : '-'}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className="rounded-full border border-[#6EE7B7] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#047857]">
                                  {o.cell.ot_hours} {tr('jam', 'hrs')}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-[#334155]">
                                <span className="font-semibold">{o.cell.ot_reason || tr('Belum diisi', 'Not filled')}</span>
                                {o.cell.note && <span className="block text-[11.5px] text-[#64748B]">{o.cell.note}</span>}
                              </td>
                              {isEditable && (
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openCellModal(o.person, o.date, o.dayIndex)}
                                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11.5px] font-semibold text-[#0369A1] hover:bg-sky-100"
                                  >
                                    {tr('Edit', 'Edit')}
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {schedule && (
            <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <button
                type="button"
                onClick={() => setOpenAccordions((p) => ({ ...p, history: !p.history }))}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50/70 md:px-5"
              >
                <span className="inline-flex items-center gap-2.5 text-[15px] font-extrabold text-[#0F172A]">
                  <IconSvg name="history" className="h-4 w-4 text-[#0284C7]" />
                  <span>{tr('Riwayat Persetujuan', 'Approval History')}</span>
                </span>
                <IconSvg
                  name={openAccordions.history ? 'chevronDown' : 'chevronRight'}
                  className="h-4 w-4 text-[#64748B]"
                />
              </button>
              {openAccordions.history && (
                <div className="grid grid-cols-1 gap-2.5 border-t border-[#E2E8F0] p-4 sm:grid-cols-2 lg:grid-cols-4 md:px-5">
                  {[
                    {
                      step: tr('1. Dibuat & Diajukan', '1. Prepared & Submitted'),
                      role: 'Staff / Supervisor',
                      done: Boolean(schedule.submitted_by),
                      by: schedule.submitted_by,
                      at: schedule.submitted_at,
                    },
                    {
                      step: tr('2. Diperiksa (Check)', '2. Reviewed (Check)'),
                      role: 'Manager Maintenance',
                      done: Boolean(schedule.checked_by),
                      by: schedule.checked_by,
                      at: schedule.checked_at,
                    },
                    {
                      step: tr('3. Disetujui (Approve)', '3. Approved'),
                      role: 'Plant Manager',
                      done: Boolean(schedule.approved_by),
                      by: schedule.approved_by,
                      at: schedule.approved_at,
                    },
                    {
                      step: tr('4. Serah Terima HRD', '4. HRD Handover'),
                      role: tr('Cetak A4 / Excel', 'A4 Print / Excel'),
                      done: Boolean(schedule.hrd_submitted_at),
                      by: schedule.hrd_receiver_name
                        ? `${tr('Penerima:', 'Receiver:')} ${schedule.hrd_receiver_name}`
                        : schedule.hrd_submitted_by,
                      at: schedule.hrd_submitted_at,
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className={`rounded-xl border p-3 text-[12px] ${
                        item.done
                          ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/40'
                          : 'border-[#E2E8F0] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F172A]">{item.step}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.done ? 'bg-[#059669] text-white' : 'bg-slate-200 text-[#64748B]'
                          }`}
                        >
                          {item.done ? tr('SELESAI', 'DONE') : tr('MENUNGGU', 'PENDING')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-[#64748B]">{item.role}</p>
                      {item.done && (
                        <p className="mt-1.5 text-[11.5px] font-semibold text-emerald-900 dark:text-emerald-200">
                          {item.by} · <span className="font-normal text-[#475569]">{fmtWib(item.at)}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODAL EDIT SEL / OVERTIME */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={saveCellModal}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-extrabold text-[#0F172A]">
                  {editingCell.dayIndex === 6
                    ? tr('Atur Overtime Minggu', 'Configure Sunday Overtime')
                    : tr('Atur Shift & Overtime', 'Configure Shift & Overtime')}
                </h3>
                <p className="mt-0.5 text-[12.5px] text-[#64748B]">
                  {editingCell.person.nama_karyawan} · {formatDayCommaShort(editingCell.date, editingCell.dayIndex, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:bg-slate-50"
                aria-label={tr('Tutup', 'Close')}
              >
                <IconSvg name="x" className="h-4 w-4" />
              </button>
            </div>

            {editingCell.dayIndex !== 6 && (
              <label className="block text-[12.5px] font-semibold text-[#334155]">
                {tr('Kode Shift', 'Shift Code')} (
                {editingCell.dayIndex === 5 ? tr('Sabtu 5 Jam Rapat', 'Saturday 5h Compact') : tr('Sen–Jum 8 Jam', 'Mon–Fri 8h')})
                <select
                  value={modalShift}
                  onChange={(e) => {
                    const next = e.target.value as ShiftCode;
                    setModalShift(next);
                    if (editingCell.dayIndex === 5 && Number(modalOtHours) > 0) {
                      if (next === 'S1' || next === 'S2' || next === 'S3') {
                        const p = getSaturdayExtendPreset(next);
                        setModalOtStart(p.start);
                        setModalOtEnd(p.end);
                      } else {
                        setModalOtHours('0');
                        setModalOtStart('');
                        setModalOtEnd('');
                        setModalOtReason('');
                      }
                    }
                  }}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13.5px] font-semibold text-[#0F172A]"
                >
                  {SHIFT_CODES.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc} — {SHIFT_META[sc].label} (
                      {editingCell.dayIndex === 5 ? SHIFT_META[sc].saturdayTime : SHIFT_META[sc].weekdayTime})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="space-y-2 rounded-xl border border-[#6EE7B7] bg-[#ECFDF5]/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#047857]">{tr('Paket Cepat Overtime', 'Quick Overtime Preset')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setModalOtHours('0');
                    setModalOtStart('');
                    setModalOtEnd('');
                    setModalOtReason('');
                  }}
                  className="text-[11.5px] font-bold text-[#DC2626] hover:underline"
                >
                  {tr('Hapus OT (0 jam)', 'Clear OT (0 hrs)')}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {editingCell.dayIndex === 5 && (modalShift === 'S1' || modalShift === 'S2' || modalShift === 'S3') && (
                  <button
                    type="button"
                    onClick={() => {
                      const p = getSaturdayExtendPreset(modalShift);
                      setModalOtHours(String(p.hours));
                      setModalOtStart(p.start);
                      setModalOtEnd(p.end);
                      if (!modalOtReason) setModalOtReason(OT_REASONS[0]);
                    }}
                    className="rounded-lg border border-[#6EE7B7] bg-white px-2.5 py-1.5 text-[12px] font-bold text-[#047857] hover:bg-emerald-50"
                  >
                    Extend 8 Jam (+3j: {getSaturdayExtendPreset(modalShift).start}–
                    {getSaturdayExtendPreset(modalShift).end})
                  </button>
                )}
                {editingCell.dayIndex === 6 &&
                  SUNDAY_OT_PRESETS.map((p) => (
                    <button
                      key={p.hours}
                      type="button"
                      onClick={() => {
                        setModalOtHours(String(p.hours));
                        setModalOtStart(p.start);
                        setModalOtEnd(p.end);
                        if (!modalOtReason) setModalOtReason(OT_REASONS[0]);
                      }}
                      className="rounded-lg border border-[#6EE7B7] bg-white px-2.5 py-1.5 text-[12px] font-bold text-[#047857] hover:bg-emerald-50"
                    >
                      {p.label}
                    </button>
                  ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-[#334155]">
                {tr('Durasi OT (Jam)', 'OT Duration')}
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="16"
                  value={modalOtHours}
                  onChange={(e) => setModalOtHours(e.target.value)}
                  className="h-10 rounded-xl border border-[#CBD5E1] px-2.5 text-[13.5px] tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-[#334155]">
                {tr('Mulai OT', 'OT Start')}
                <input
                  type="text"
                  placeholder="13:00"
                  value={modalOtStart}
                  onChange={(e) => setModalOtStart(e.target.value)}
                  className="h-10 rounded-xl border border-[#CBD5E1] px-2.5 text-[13.5px] tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-[#334155]">
                {tr('Selesai OT', 'OT End')}
                <input
                  type="text"
                  placeholder="16:00"
                  value={modalOtEnd}
                  onChange={(e) => setModalOtEnd(e.target.value)}
                  className="h-10 rounded-xl border border-[#CBD5E1] px-2.5 text-[13.5px] tabular-nums"
                />
              </label>
            </div>

            {Number(modalOtHours) > 0 && (
              <label className="block text-[12.5px] font-semibold text-[#334155]">
                {tr('Keperluan / Alasan Lembur *', 'Overtime Reason *')}
                <select
                  required
                  value={modalOtReason}
                  onChange={(e) => setModalOtReason(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px]"
                >
                  <option value="">{tr('-- Pilih Keperluan OT --', '-- Select OT Reason --')}</option>
                  {OT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-[12.5px] font-semibold text-[#334155]">
              {tr('Catatan Tambahan (Opsional)', 'Additional Notes (Optional)')}
              <input
                type="text"
                value={modalNote}
                onChange={(e) => setModalNote(e.target.value)}
                placeholder={tr('Contoh: PM Motor Extruder 01 / Standby Line B', 'Example: PM Extruder 01 / Standby Line B')}
                className="mt-1.5 h-10 w-full rounded-xl border border-[#CBD5E1] px-3 text-[13px]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="h-10 rounded-xl border border-[#CBD5E1] px-4 text-[13px] font-semibold text-[#475569] hover:bg-slate-50"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-10 rounded-xl bg-[#0284C7] px-4 text-[13px] font-bold text-white hover:bg-[#0369A1]"
              >
                {tr('Terapkan ke Jadwal', 'Apply to Schedule')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL KEMBALIKAN REVISI */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleWorkflowAction('REJECT', { rejection_note: rejectNote });
            }}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-[16px] font-extrabold text-[#0F172A]">
              {tr('Kembalikan Jadwal untuk Revisi', 'Return Schedule for Revision')}
            </h3>
            <textarea
              required
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder={tr('Tuliskan alasan atau penyesuaian yang diminta...', 'Enter revision reason or requested changes...')}
              className="w-full rounded-xl border border-[#CBD5E1] p-3 text-[13px]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="h-10 rounded-xl border border-[#CBD5E1] px-4 text-[13px] font-semibold text-[#475569]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-xl bg-[#DC2626] px-4 text-[13px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {tr('Kembalikan ke Draft', 'Return to Draft')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL SERAH TERIMA HRD */}
      {showHrdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleWorkflowAction('MARK_HRD', {
                hrd_receiver_name: hrdReceiver,
                hrd_note: hrdNote,
              });
            }}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-[16px] font-extrabold text-[#0F172A]">
              {tr('Catat Serah Terima ke HRD', 'Record HRD Handover')}
            </h3>
            <p className="text-[12.5px] text-[#64748B]">
              {tr(
                'HRD menerima salinan cetak A4 (TTD basah) dan/atau file Excel. Catat nama penerima untuk arsip.',
                'HRD receives the A4 printout (wet signature) and/or Excel file. Record receiver name for archive.'
              )}
            </p>
            <label className="block text-[12.5px] font-semibold text-[#334155]">
              {tr('Nama Penerima di HRD *', 'HRD Receiver Name *')}
              <input
                required
                type="text"
                value={hrdReceiver}
                onChange={(e) => setHrdReceiver(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-[#CBD5E1] px-3 text-[13px]"
              />
            </label>
            <label className="block text-[12.5px] font-semibold text-[#334155]">
              {tr('Catatan (Opsional)', 'Notes (Optional)')}
              <input
                type="text"
                value={hrdNote}
                onChange={(e) => setHrdNote(e.target.value)}
                placeholder={tr('Contoh: Diserahkan hardcopy + email Excel', 'Example: Submitted hardcopy + Excel email')}
                className="mt-1.5 h-10 w-full rounded-xl border border-[#CBD5E1] px-3 text-[13px]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowHrdModal(false)}
                className="h-10 rounded-xl border border-[#CBD5E1] px-4 text-[13px] font-semibold text-[#475569]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-xl bg-indigo-600 px-4 text-[13px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {tr('Simpan Status HRD', 'Save HRD Status')}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}