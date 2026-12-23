export type NotificationPriority =
  | 'CRITICAL'
  | 'HIGH'
  | 'APPROVAL'
  | 'INFORMATION'
  | 'SUCCESS';

export type NotificationModule =
  | 'ALL'
  | 'SPK'
  | 'PM'
  | 'PROCUREMENT'
  | 'SHIFT'
  | 'INVENTORY';

export type NotificationTab = 'all' | 'unread' | 'action';

export type NotificationReferenceType =
  | 'SPK'
  | 'PP'
  | 'PO'
  | 'PM'
  | 'SHIFT'
  | 'PART'
  | 'OPNAME';

export type NotificationGroupKey = 'PRIORITY' | 'TODAY' | 'YESTERDAY' | 'OLDER';

export interface NotificationPriorityStyle {
  key: NotificationPriority;
  rank: number;
  labelId: string;
  labelEn: string;
  accentHex: string;
  rowBgCls: string;
  iconBoxCls: string;
  badgeCls: string;
}

export const NOTIFICATION_PRIORITY_CONFIG: Record<
  NotificationPriority,
  NotificationPriorityStyle
> = {
  CRITICAL: {
    key: 'CRITICAL',
    rank: 1,
    labelId: 'Kritis',
    labelEn: 'Critical',
    accentHex: '#E11D48',
    rowBgCls:
      'bg-[#FFF1F2] border-l-[3px] border-l-[#E11D48] dark:bg-rose-950/35 dark:border-l-rose-500',
    iconBoxCls: 'bg-rose-100 text-[#E11D48] dark:bg-rose-900/50 dark:text-rose-300',
    badgeCls:
      'bg-rose-100 text-[#BE123C] border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-800',
  },
  HIGH: {
    key: 'HIGH',
    rank: 2,
    labelId: 'Tinggi',
    labelEn: 'High',
    accentHex: '#EA580C',
    rowBgCls: 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/70',
    iconBoxCls: 'bg-orange-100 text-[#EA580C] dark:bg-orange-950/60 dark:text-orange-300',
    badgeCls:
      'bg-orange-50 text-[#C2410C] border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
  },
  APPROVAL: {
    key: 'APPROVAL',
    rank: 3,
    labelId: 'Persetujuan',
    labelEn: 'Approval',
    accentHex: '#D97706',
    rowBgCls: 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/70',
    iconBoxCls: 'bg-amber-100 text-[#D97706] dark:bg-amber-950/60 dark:text-amber-300',
    badgeCls:
      'bg-amber-50 text-[#B45309] border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  INFORMATION: {
    key: 'INFORMATION',
    rank: 4,
    labelId: 'Informasi',
    labelEn: 'Info',
    accentHex: '#0284C7',
    rowBgCls: 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/70',
    iconBoxCls: 'bg-sky-100 text-[#0284C7] dark:bg-sky-950/60 dark:text-sky-300',
    badgeCls:
      'bg-sky-50 text-[#0369A1] border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  },
  SUCCESS: {
    key: 'SUCCESS',
    rank: 5,
    labelId: 'Selesai',
    labelEn: 'Success',
    accentHex: '#059669',
    rowBgCls: 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/70',
    iconBoxCls: 'bg-emerald-100 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-300',
    badgeCls:
      'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
};

export const NOTIFICATION_MODULES: Array<{
  key: NotificationModule;
  labelId: string;
  labelEn: string;
}> = [
  { key: 'ALL', labelId: 'Semua Modul', labelEn: 'All Modules' },
  { key: 'SPK', labelId: 'SPK', labelEn: 'Work Orders' },
  { key: 'PM', labelId: 'Preventive PM', labelEn: 'Preventive PM' },
  { key: 'PROCUREMENT', labelId: 'PP / PO', labelEn: 'PR / PO' },
  { key: 'SHIFT', labelId: 'Jadwal Shift', labelEn: 'Shift Schedule' },
  { key: 'INVENTORY', labelId: 'Sparepart & Opname', labelEn: 'Parts & Opname' },
];

export const NOTIFICATION_GROUP_LABELS: Record<
  NotificationGroupKey,
  { id: string; en: string }
> = {
  PRIORITY: { id: 'PRIORITAS', en: 'PRIORITY' },
  TODAY: { id: 'HARI INI', en: 'TODAY' },
  YESTERDAY: { id: 'KEMARIN', en: 'YESTERDAY' },
  OLDER: { id: 'SEBELUMNYA', en: 'EARLIER' },
};

export function formatRelativeTime(
  iso: string,
  lang: 'id' | 'en',
  nowMs = Date.now()
): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return lang === 'en' ? 'Just now' : 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m` : `${diffMin} mnt`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return lang === 'en' ? `${diffHrs}h` : `${diffHrs} jam`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return lang === 'en' ? 'Yesterday' : 'Kemarin';
  if (diffDays < 30) return lang === 'en' ? `${diffDays}d` : `${diffDays} hr`;
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(ts));
}

export function classifyNotificationGroup(
  item: { priority: NotificationPriority; event_at: string; resolved_at: string | null },
  nowMs = Date.now()
): NotificationGroupKey {
  if (item.priority === 'CRITICAL' && !item.resolved_at) {
    return 'PRIORITY';
  }
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayYmd = fmt.format(new Date(nowMs));
  const yestYmd = fmt.format(new Date(nowMs - 86400000));
  const ts = Date.parse(item.event_at);
  if (!Number.isFinite(ts)) return 'OLDER';
  const evYmd = fmt.format(new Date(ts));
  if (evYmd === todayYmd) return 'TODAY';
  if (evYmd === yestYmd) return 'YESTERDAY';
  return 'OLDER';
}
