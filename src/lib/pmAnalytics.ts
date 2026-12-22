export type PmPeriodPreset =
  | 'today'
  | 'this_week'
  | 'next_week'
  | 'this_month'
  | 'next_month'
  | '7d'
  | '30d'
  | 'custom';

export type PmChartGranularity = 'daily' | 'weekly' | 'monthly';
export type PmGroupMode = 'equipment' | 'technician' | 'date' | 'tasks';
export type PmStatusFilter =
  | 'ALL'
  | 'UPCOMING'
  | 'DUE_TODAY'
  | 'COMPLETED_ON_TIME'
  | 'COMPLETED_UNKNOWN_TIME'
  | 'COMPLETED_LATE'
  | 'OVERDUE'
  | 'NG';

export type PmResultFilter = 'ALL' | 'OK' | 'NG' | 'PENDING';
export type PmMeasureTypeFilter = 'ALL' | 'PREDICTIVE' | 'NON_PREDICTIVE';

export interface PmAnalyticsFilterInput {
  preset: PmPeriodPreset;
  from: string;
  to: string;
  equipment: string;
  frequency: string;
  pic: string;
  equipmentGroup: string;
  subEquipment: string;
  section: string;
  pmStatus: PmStatusFilter;
  inspectionResult: PmResultFilter;
  measurementType: PmMeasureTypeFilter;
  pmCategory: string;
  granularity: PmChartGranularity;
  groupMode: PmGroupMode;
  search: string;
  sortKey: 'date' | 'equipment' | 'kode_task' | 'frequency' | 'responsible_party' | 'status';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
  pdmParameter: string;
  pdmEquipment: string;
  pdmSubEquipment: string;
  pdmPeriod: '7d' | '30d' | '90d' | '6m' | '1y' | 'custom';
  pdmPage?: number;
  pdmPageSize?: number;
}

export function getTodayWibYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isValidYmd(s: string | null | undefined): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
}

/** Pure UTC calendar arithmetic — never shifts calendar DATE by local timezone */
export function shiftYmdCalendar(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysCalendar(fromYmd: string, toYmd: string): number {
  const [y1, m1, d1] = fromYmd.split('-').map(Number);
  const [y2, m2, d2] = toYmd.split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86400000);
}

export function resolvePmPeriodWindow(
  preset: PmPeriodPreset,
  customFrom: string,
  customTo: string,
  todayYmd: string
): { from: string; to: string; days: number } | { error: string } {
  const [y, m, d] = todayYmd.split('-').map(Number);
  const todayUtc = new Date(Date.UTC(y, m - 1, d));
  const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (dow + 6) % 7;

  let from = todayYmd;
  let to = todayYmd;

  if (preset === 'today') {
    from = todayYmd;
    to = todayYmd;
  } else if (preset === 'this_week') {
    from = shiftYmdCalendar(todayYmd, -diffToMon);
    to = shiftYmdCalendar(from, 6);
  } else if (preset === 'next_week') {
    const thisMon = shiftYmdCalendar(todayYmd, -diffToMon);
    from = shiftYmdCalendar(thisMon, 7);
    to = shiftYmdCalendar(from, 6);
  } else if (preset === 'this_month') {
    const lastDom = new Date(Date.UTC(y, m, 0)).getUTCDate();
    from = `${y}-${String(m).padStart(2, '0')}-01`;
    to = `${y}-${String(m).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`;
  } else if (preset === 'next_month') {
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    const lastDom = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    from = `${ny}-${String(nm).padStart(2, '0')}-01`;
    to = `${ny}-${String(nm).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`;
  } else if (preset === '7d') {
    from = shiftYmdCalendar(todayYmd, -6);
    to = todayYmd;
  } else if (preset === '30d') {
    from = shiftYmdCalendar(todayYmd, -29);
    to = todayYmd;
  } else {
    if (!isValidYmd(customFrom) || !isValidYmd(customTo)) {
      return { error: 'Rentang tanggal harus berformat YYYY-MM-DD.' };
    }
    if (customTo < customFrom) {
      return { error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.' };
    }
    const span = diffDaysCalendar(customFrom, customTo) + 1;
    if (span > 366) {
      return { error: 'Rentang tanggal PM Analytics maksimal 366 hari.' };
    }
    from = customFrom;
    to = customTo;
  }

  return {
    from,
    to,
    days: diffDaysCalendar(from, to) + 1,
  };
}

export function resolvePdmDateStart(
  pdmPeriod: PmAnalyticsFilterInput['pdmPeriod'],
  baseToYmd: string,
  baseFromYmd: string
): string {
  if (pdmPeriod === '7d') return shiftYmdCalendar(baseToYmd, -6);
  if (pdmPeriod === '30d') return shiftYmdCalendar(baseToYmd, -29);
  if (pdmPeriod === '90d') return shiftYmdCalendar(baseToYmd, -89);
  if (pdmPeriod === '6m') return shiftYmdCalendar(baseToYmd, -180);
  if (pdmPeriod === '1y') return shiftYmdCalendar(baseToYmd, -365);
  return baseFromYmd;
}

export function safeExcelText(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

/** PM Completion (%) = tugas selesai / total tugas terjadwal × 100 */
export function calculatePmCompletionPct(completed: number, scheduled: number): number | null {
  if (!Number.isFinite(scheduled) || scheduled <= 0) return null;
  const safeDone = Number.isFinite(completed) ? Math.max(0, completed) : 0;
  return Number(((safeDone / scheduled) * 100).toFixed(1));
}

/** PM Compliance (%) = tugas jatuh tempo yang selesai tepat waktu / total tugas jatuh tempo × 100 */
export function calculatePmCompliancePct(completedOnTimeDue: number, dueCount: number): number | null {
  if (!Number.isFinite(dueCount) || dueCount <= 0) return null;
  const safeOnTime = Number.isFinite(completedOnTimeDue) ? Math.max(0, completedOnTimeDue) : 0;
  return Number(((safeOnTime / dueCount) * 100).toFixed(1));
}

export function computePmKpiRates(input: {
  scheduled: number;
  completed: number;
  dueCount: number;
  completedOnTimeDue: number;
}): { completionRatePct: number | null; compliancePct: number | null } {
  return {
    completionRatePct: calculatePmCompletionPct(input.completed, input.scheduled),
    compliancePct: calculatePmCompliancePct(input.completedOnTimeDue, input.dueCount),
  };
}
