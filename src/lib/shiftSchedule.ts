export const SHIFT_CODES = ['S1', 'S2', 'S3', 'OFF', 'CT', 'IZ'] as const;
export type ShiftCode = (typeof SHIFT_CODES)[number];

export const ACTIVE_SHIFT_CODES: ShiftCode[] = ['S1', 'S2', 'S3'];

export const OT_REASONS = [
  'Preventive Maintenance',
  'Perbaikan / SPK',
  'Support Produksi',
  'Project / Modifikasi',
  'Standby Operasional',
  'Lainnya',
] as const;

export const DAY_NAMES_ID = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
] as const;

export const DAY_SHORT_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;

export const SHIFT_META: Record<
  ShiftCode,
  { label: string; short: string; weekdayTime: string; saturdayTime: string; extendOtStart: string; extendOtEnd: string }
> = {
  S1: {
    label: 'Shift 1',
    short: 'S1',
    weekdayTime: '08:00–16:00',
    saturdayTime: '08:00–13:00',
    extendOtStart: '13:00',
    extendOtEnd: '16:00',
  },
  S2: {
    label: 'Shift 2',
    short: 'S2',
    weekdayTime: '16:00–00:00',
    saturdayTime: '13:00–18:00',
    extendOtStart: '18:00',
    extendOtEnd: '21:00',
  },
  S3: {
    label: 'Shift 3',
    short: 'S3',
    weekdayTime: '00:00–08:00',
    saturdayTime: '18:00–23:00',
    extendOtStart: '23:00',
    extendOtEnd: '02:00',
  },
  OFF: {
    label: 'Libur / OFF',
    short: 'OFF',
    weekdayTime: '-',
    saturdayTime: '-',
    extendOtStart: '',
    extendOtEnd: '',
  },
  CT: {
    label: 'Cuti',
    short: 'CT',
    weekdayTime: '-',
    saturdayTime: '-',
    extendOtStart: '',
    extendOtEnd: '',
  },
  IZ: {
    label: 'Izin / Sakit',
    short: 'IZ',
    weekdayTime: '-',
    saturdayTime: '-',
    extendOtStart: '',
    extendOtEnd: '',
  },
};

export const SUNDAY_OT_PRESETS = [
  { label: 'OT 5 Jam (08:00–13:00)', hours: 5, start: '08:00', end: '13:00' },
  { label: 'OT 7 Jam (08:00–15:00)', hours: 7, start: '08:00', end: '15:00' },
  { label: 'OT 8 Jam (08:00–16:00)', hours: 8, start: '08:00', end: '16:00' },
] as const;

export function normalizeShiftCode(raw: unknown): ShiftCode {
  const s = String(raw || '').trim().toUpperCase();
  return (SHIFT_CODES as readonly string[]).includes(s) ? (s as ShiftCode) : 'OFF';
}

export function getRegularTimeForDay(code: ShiftCode, dayIndex: number): string {
  if (code !== 'S1' && code !== 'S2' && code !== 'S3') return '-';
  if (dayIndex === 5) return SHIFT_META[code].saturdayTime;
  if (dayIndex === 6) return '-';
  return SHIFT_META[code].weekdayTime;
}

export function getSaturdayExtendPreset(code: ShiftCode): { hours: number; start: string; end: string } {
  if (code === 'S1' || code === 'S2' || code === 'S3') {
    return {
      hours: 3,
      start: SHIFT_META[code].extendOtStart,
      end: SHIFT_META[code].extendOtEnd,
    };
  }
  return { hours: 5, start: '08:00', end: '13:00' };
}

export function isValidIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function parseUtcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcIso(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseUtcDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcIso(dt);
}

/** Mengembalikan tanggal Senin (YYYY-MM-DD) dari minggu yang memuat isoDate */
export function getMondayOfWeek(iso: string): string {
  const dt = parseUtcDate(iso);
  const dow = dt.getUTCDay(); // 0=Min, 1=Sen .. 6=Sab
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return formatUtcIso(dt);
}

export function getTodayWibIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Default cerdas:
 * - Senin s/d Rabu -> minggu berjalan (untuk pemantauan)
 * - Kamis s/d Minggu -> Senin minggu depan (jadwal rutin disusun Kamis/Jumat)
 */
export function getDefaultTargetMondayWib(): string {
  const today = getTodayWibIso();
  const dt = parseUtcDate(today);
  const dow = dt.getUTCDay(); // 0=Min, 1=Sen, 2=Sel, 3=Rab, 4=Kam, 5=Jum, 6=Sab
  const thisMonday = getMondayOfWeek(today);
  if (dow === 0 || dow >= 4) {
    return addDaysIso(thisMonday, 7);
  }
  return thisMonday;
}

export function getWeekDates(mondayIso: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysIso(mondayIso, i));
}

export function getIsoWeekNumber(iso: string): number {
  const dt = parseUtcDate(iso);
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function toRomanMonth(month1to12: number): string {
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  return romans[Math.max(0, Math.min(11, month1to12 - 1))];
}

export function buildShiftDocNo(weekStartIso: string): string {
  const dt = parseUtcDate(weekStartIso);
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum); // Thursday of the ISO week determines ISO week-year
  const isoYear = dt.getUTCFullYear();
  const [, mStr] = weekStartIso.split('-');
  const wk = String(getIsoWeekNumber(weekStartIso)).padStart(2, '0');
  const roman = toRomanMonth(Number(mStr));
  return `SHF/W${wk}/SMP/${roman}/${isoYear}`;
}

export function formatShortDateId(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [, m, d] = iso.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${Number(d)} ${months[Number(m) - 1] || m}`;
}

export function formatFullDateId(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  return `${Number(d)} ${months[Number(m) - 1] || m} ${y}`;
}

export function getScheduleStatusMeta(status: string): { label: string; badgeCls: string } {
  switch (String(status || '').toUpperCase()) {
    case 'DRAFT':
      return { label: 'Draft', badgeCls: 'bg-slate-100 text-slate-700 border-slate-300' };
    case 'MENUNGGU_CHECK_MGR':
      return { label: 'Menunggu Check Manager', badgeCls: 'bg-amber-100 text-amber-800 border-amber-300' };
    case 'MENUNGGU_APPROVE_PM':
      return { label: 'Menunggu Approve Plant Mgr', badgeCls: 'bg-sky-100 text-sky-800 border-sky-300' };
    case 'APPROVED_PLANT_MGR':
      return { label: 'Approved Plant Manager', badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
    case 'SUBMITTED_HRD':
      return { label: 'Diserahkan ke HRD', badgeCls: 'bg-indigo-100 text-indigo-800 border-indigo-300' };
    default:
      return { label: status || 'Belum Dibuat', badgeCls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

export function rotateShiftCode(code: ShiftCode, direction: 'FORWARD' | 'BACKWARD'): ShiftCode {
  if (code === 'S1') return direction === 'FORWARD' ? 'S2' : 'S3';
  if (code === 'S2') return direction === 'FORWARD' ? 'S3' : 'S1';
  if (code === 'S3') return direction === 'FORWARD' ? 'S1' : 'S2';
  return code;
}
