export type AppLocale = 'id' | 'en';

export type StatusTone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

export type PriorityCode = 'P1' | 'P2' | 'P3' | 'P4';

/**
 * Centralized Enterprise Color Palette — SUQMA CMMS
 */
export const SUQMA_COLORS = {
  primaryBlue: '#0369A1',
  primaryHover: '#075985',
  sidebarNavy: '#0F172A',
  sidebarActive: '#0284C7',
  background: '#F5F7FA',
  cardBackground: '#FFFFFF',
  border: '#E2E8F0',
  primaryText: '#0F172A',
  secondaryText: '#475569',
  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',
  information: '#2563EB',
  neutral: '#64748B',
} as const;

export interface StatusStyleTokens {
  badge: string;
  dot: string;
  alertCard: string;
  alertIcon: string;
  text: string;
}

const STATUS_STYLE_MAP: Record<StatusTone, StatusStyleTokens> = {
  danger: {
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-red-600',
    alertCard: 'bg-rose-50/90 border-rose-200/90 hover:border-rose-300',
    alertIcon: 'text-red-600',
    text: 'text-red-600',
  },
  warning: {
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
    alertCard: 'bg-amber-50/90 border-amber-200/90 hover:border-amber-300',
    alertIcon: 'text-amber-600',
    text: 'text-amber-600',
  },
  success: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-600',
    alertCard: 'bg-emerald-50/90 border-emerald-200/90 hover:border-emerald-300',
    alertIcon: 'text-emerald-600',
    text: 'text-emerald-600',
  },
  info: {
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-blue-600',
    alertCard: 'bg-sky-50/90 border-sky-200/90 hover:border-sky-300',
    alertIcon: 'text-sky-700',
    text: 'text-sky-700',
  },
  neutral: {
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    dot: 'bg-slate-500',
    alertCard: 'bg-slate-50 border-slate-200 hover:border-slate-300',
    alertIcon: 'text-slate-600',
    text: 'text-slate-600',
  },
};

export function getStatusStyle(tone: StatusTone): StatusStyleTokens {
  return STATUS_STYLE_MAP[tone] || STATUS_STYLE_MAP.neutral;
}

/**
 * Pemetaan kondisi/status operasional ke tone warna standar:
 * Merah = Breakdown / Critical / Overdue
 * Oranye = Abnormal / Warning / Attention
 * Hijau = Running / Completed / Approved
 * Biru = Information / Pending Material
 * Abu-abu = Draft / Inactive / Secondary
 */
export function resolveOperationalTone(rawStatus?: string | null): StatusTone {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (!s) return 'neutral';
  if (
    s.includes('STOP') ||
    s.includes('BREAKDOWN') ||
    s.includes('CRITICAL') ||
    s.includes('OVERDUE') ||
    s.includes('REJECT') ||
    s.includes('CANCEL') ||
    s.includes('NG')
  ) {
    return 'danger';
  }
  if (
    s.includes('ABNORMAL') ||
    s.includes('WARN') ||
    s.includes('OPEN') ||
    s.includes('MENUNGGU') ||
    s.includes('IN PROGRESS') ||
    s.includes('PARSIAL') ||
    s.includes('PARTIAL') ||
    s.includes('REVIS')
  ) {
    return 'warning';
  }
  if (
    s.includes('RUN') ||
    s.includes('OPERASI') ||
    s.includes('CLOSED') ||
    s.includes('COMPLETE') ||
    s.includes('SELESAI') ||
    s.includes('DELIVERED') ||
    s.includes('APPROVED') ||
    s.includes('POSTED') ||
    s === 'OK' ||
    s === 'GOOD'
  ) {
    return 'success';
  }
  if (
    s.includes('PENDING') ||
    s.includes('PART') ||
    s.includes('ORDER') ||
    s.includes('INFO') ||
    s.includes('SUBMITTED')
  ) {
    return 'info';
  }
  return 'neutral';
}

export const PRIORITY_META: Record<
  PriorityCode,
  { code: PriorityCode; labelId: string; labelEn: string; tone: StatusTone }
> = {
  P1: { code: 'P1', labelId: 'P1 Kritis', labelEn: 'P1 Critical', tone: 'danger' },
  P2: { code: 'P2', labelId: 'P2 Tinggi', labelEn: 'P2 High', tone: 'warning' },
  P3: { code: 'P3', labelId: 'P3 Sedang', labelEn: 'P3 Medium', tone: 'info' },
  P4: { code: 'P4', labelId: 'P4 Rendah', labelEn: 'P4 Low', tone: 'neutral' },
};

export function inferSpkPriority(kondisi?: string | null): PriorityCode {
  const k = String(kondisi || '').trim().toUpperCase();
  if (k.includes('STOP') || k.includes('BREAKDOWN')) return 'P1';
  if (k.includes('ABNORMAL')) return 'P2';
  if (k.includes('PREVENTIVE') || k.includes('PM')) return 'P3';
  return 'P4';
}

function toValidDate(input?: string | number | Date | null): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Format tanggal lokal sesuai standar:
 * ID: 19 Des 2026 | EN: 19 Dec 2026 (Timezone Asia/Jakarta)
 */
export function formatLocaleDate(
  input?: string | number | Date | null,
  lang: AppLocale = 'id',
  fallback = '—'
): string {
  const d = toValidDate(input);
  if (!d) return fallback;
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}

/**
 * Format jam WIB: 14:30 WIB (Timezone Asia/Jakarta)
 */
export function formatLocaleTimeWib(
  input?: string | number | Date | null,
  fallback = '—'
): string {
  const d = toValidDate(input);
  if (!d) return fallback;
  const time = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  })
    .format(d)
    .replace('.', ':');
  return `${time} WIB`;
}

export function formatLocaleDateTime(
  input?: string | number | Date | null,
  lang: AppLocale = 'id',
  fallback = '—'
): string {
  const d = toValidDate(input);
  if (!d) return fallback;
  return `${formatLocaleDate(d, lang, fallback)} · ${formatLocaleTimeWib(d, fallback)}`;
}

/**
 * Format durasi dari menit:
 * ID: 2 jam 15 menit (atau 2 jam 15 mnt jika compact)
 * EN: 2 hr 15 min
 */
export function formatDurationMinutes(
  minutes?: number | null,
  lang: AppLocale = 'id',
  options?: { compact?: boolean; fallback?: string }
): string {
  const fb = options?.fallback ?? '—';
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
    return fb;
  }
  const totalMin = Math.round(minutes);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  const compact = Boolean(options?.compact);

  if (lang === 'en') {
    if (hrs === 0) return `${mins} min`;
    if (mins === 0) return `${hrs} hr`;
    return `${hrs} hr ${mins} min`;
  }
  const minUnit = compact ? 'mnt' : 'menit';
  if (hrs === 0) return `${mins} ${minUnit}`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs} jam ${mins} ${minUnit}`;
}

/**
 * Format persentase aman (bebas NaN / Infinity / 0/0):
 * ID: 95,6% | EN: 95.6%
 */
export function formatPercent(
  value?: number | null,
  lang: AppLocale = 'id',
  digits = 1,
  fallback = '—'
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const formatted = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return `${formatted}%`;
}

export function safeRatioPercent(
  numerator?: number | null,
  denominator?: number | null,
  lang: AppLocale = 'id',
  digits = 1,
  fallback = '—'
): string {
  if (
    typeof numerator !== 'number' ||
    typeof denominator !== 'number' ||
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator <= 0
  ) {
    return fallback;
  }
  return formatPercent((numerator / denominator) * 100, lang, digits, fallback);
}

/**
 * Format angka dengan pemisah ribuan sesuai locale:
 * ID: 1.357 | EN: 1,357
 */
export function formatLocaleNumber(
  value?: number | null,
  lang: AppLocale = 'id',
  fallback = '—'
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID').format(value);
}
