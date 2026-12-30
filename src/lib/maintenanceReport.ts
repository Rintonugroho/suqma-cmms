import { sql } from '@/lib/db';
import {
  DAY_MS,
  HOUR_MS,
  formatProdYmd,
  parseProdYmd,
  productionDay,
  reportRange,
  type MachinePeriodMetric,
  type Stop,
  type TrendPoint,
} from '@/lib/availability';
import { isIncludedInAvailability } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';
import { calculatePmCompletionPct } from '@/lib/pmAnalytics';
import { canViewAllCmms, isCmmsAdmin, normalizeRole } from '@/lib/roles';
import { normalizeConditionCategory, normalizeSpkStatus, toIsoOrNull } from '@/lib/spkAnalytics';

export const AVAILABILITY_TARGET_PCT = 95;

export type ReportPeriodPreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type ReportSortKey =
  | 'no_spk'
  | 'equipment'
  | 'shift'
  | 'start_perbaikan'
  | 'selesai_perbaikan'
  | 'downtime_min';

export interface AgingThresholds {
  amberHours: number; // default 24
  redHours: number;   // default 72
}

export interface MaintenanceReportFilter {
  preset: ReportPeriodPreset;
  from: string;
  to: string;
  equipment: string; // '' = ALL
  shift: '0' | '1' | '2' | '3';
  spkSearch: string;
  spkSort: ReportSortKey;
  spkDir: 'asc' | 'desc';
  spkPage: number;
  spkPageSize: number;
  pmSearch: string;
  pmPage: number;
  pmPageSize: number;
  agingAmberHours: number;
  agingRedHours: number;
}

export interface SpkActivityRow {
  id_spk: number;
  no_spk: number;
  tanggal: string;
  jam_kejadian: string;
  equipment: string;
  sub_equipment: string;
  masalah: string;
  shift: string;
  action: string;
  sparepart_dipakai: string;
  teknisi: string;
  status: string;
  kondisi_mesin: string;
  start_perbaikan: string | null;
  selesai_perbaikan: string | null;
  repair_minutes: number | null;
  stop_at: string | null;
  ready_at: string | null;
  downtime_minutes: number | null;
  downtime_ongoing: boolean;
  next_improvement: string;
  next_improvement_updated_by: string | null;
  next_improvement_updated_at: string | null;
  next_improvement_version: number;
}

export interface BacklogSpkRow {
  id_spk: number;
  no_spk: number;
  tanggal: string;
  jam_kejadian: string;
  event_at: string | null;
  equipment: string;
  sub_equipment: string;
  masalah: string;
  shift: string;
  teknisi: string;
  kondisi_mesin: string;
  priority_rank: number;
  status_at_period_end: 'OPEN' | 'PENDING PART' | 'IN PROGRESS';
  aging_hours: number;
  aging_tone: 'success' | 'warning' | 'danger';
  waiting_part: string;
  follow_up: string;
}

export interface PmMeasurementDetail {
  point_name: string;
  parameter: string;
  value: number | null;
  unit: string;
  eval_status: string;
  is_na: boolean;
  na_reason: string | null;
  batas_min: number | null;
  batas_warning: number | null;
  batas_max: number | null;
}

export interface PmRealizationRow {
  id_jadwal: number;
  date: string;
  kode_equipment: string;
  equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  responsible_party: string;
  executor: string;
  executed_at: string | null;
  is_complete: boolean;
  is_carryover_execution: boolean;
  completion_label: 'Complete' | 'Incomplete';
  inspection_result: 'OK' | 'NG' | 'WARNING' | 'NORMAL' | 'NA' | 'PENDING';
  result_display: string;
  nilai_aktual: number | null;
  satuan: string;
  hasil_eval: string | null;
  is_predictive: boolean;
  parameter_ukur: string | null;
  comment: string;
  measurements: PmMeasurementDetail[];
}

export interface EquipmentDowntimeRow {
  machine: string;
  kode_equipment: string;
  grup_equipment: string;
  downMs: number;
  availableMs: number;
  breakdownCount: number;
  resolvedBreakdownCount: number;
  contributionPct: number;
  mttrMs: number | null;
  mtbfMs: number | null;
  availabilityPct: number | null;
}

export interface MaintenanceReportPayload {
  generatedAt: string;
  timezone: 'Asia/Jakarta';
  productionDayRule: '08:00 WIB - <08:00 WIB';
  availabilityTargetPct: number;
  availabilityUnavailable: boolean;
  availabilityError: string | null;
  nextImprovementReady: boolean;
  canEditNextImprovement: boolean;
  period: {
    preset: ReportPeriodPreset;
    from: string;
    to: string;
    days: number;
    windowStartIso: string;
    windowEndIso: string;
    asOfIso: string;
    isHistorical: boolean;
  };
  filters: {
    equipment: string;
    shift: '0' | '1' | '2' | '3';
    agingAmberHours: number;
    agingRedHours: number;
  };
  options: {
    equipments: Array<{ equipment: string; kode_equipment: string; grup_equipment: string }>;
  };
  kpi: {
    totalSpk: number;
    spkCompleted: number;
    backlogSpk: number;
    inProgressSpk: number;
    pmScheduled: number;
    pmCompleted: number;
    pmCarryoverExecuted: number;
    pmCompletionPct: number | null;
    totalDowntimeMs: number | null;
    availabilityPct: number | null;
    mttrMs: number | null;
    mtbfMs: number | null;
  };
  spkActivities: {
    rows: SpkActivityRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  backlog: {
    pendingRows: BacklogSpkRow[];
    inProgressRows: BacklogSpkRow[];
    historySinceIso: string | null;
  };
  pmRealization: {
    rows: PmRealizationRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  charts: {
    downtimeByEquipment: EquipmentDowntimeRow[];
    mttrMtbfByEquipment: EquipmentDowntimeRow[];
    dailyAvailabilityTrend: TrendPoint[];
    availabilityByEquipment: EquipmentDowntimeRow[];
  };
}

export function canEditNextImprovementRole(
  role?: string | null,
  isSystemAdmin?: boolean
): boolean {
  if (isSystemAdmin) return true;
  const r = normalizeRole(role);
  return isCmmsAdmin(r) || r === 'TEKNISI';
}

export function resolveReportWindow(
  presetRaw: string | null,
  fromRaw: string | null,
  toRaw: string | null,
  nowMs = Date.now()
):
  | {
      preset: ReportPeriodPreset;
      kpiStartDay: number;
      kpiEndDay: number;
      from: string;
      to: string;
      days: number;
      windowStartMs: number;
      windowEndMs: number;
      asOfMs: number;
      isHistorical: boolean;
    }
  | { error: string } {
  const today = productionDay(nowMs);
  const todayYmd = formatProdYmd(today);
  const cleanedPreset = (presetRaw || '').trim().toLowerCase();
  const validPresets: ReportPeriodPreset[] = [
    'today',
    'yesterday',
    '7d',
    '30d',
    'this_month',
    'last_month',
    'custom',
  ];

  let preset: ReportPeriodPreset = '7d';
  if (validPresets.includes(cleanedPreset as ReportPeriodPreset)) {
    preset = cleanedPreset as ReportPeriodPreset;
  } else if (fromRaw && toRaw && parseProdYmd(fromRaw.trim()) !== null && parseProdYmd(toRaw.trim()) !== null) {
    preset = 'custom';
  }

  let kpiStartDay = today - 6 * DAY_MS;
  let kpiEndDay = today;

  if (preset === 'today') {
    kpiStartDay = today;
    kpiEndDay = today;
  } else if (preset === 'yesterday') {
    kpiStartDay = today - DAY_MS;
    kpiEndDay = today - DAY_MS;
  } else if (preset === '7d') {
    kpiStartDay = today - 6 * DAY_MS;
    kpiEndDay = today;
  } else if (preset === '30d') {
    kpiStartDay = today - 29 * DAY_MS;
    kpiEndDay = today;
  } else if (preset === 'this_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    kpiStartDay = parseProdYmd(`${y}-${String(m).padStart(2, '0')}-01`) ?? today;
    kpiEndDay = today;
  } else if (preset === 'last_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    const prevY = m === 1 ? y - 1 : y;
    const prevM = m === 1 ? 12 : m - 1;
    const lastDom = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    kpiStartDay = parseProdYmd(`${prevY}-${String(prevM).padStart(2, '0')}-01`) ?? today - 30 * DAY_MS;
    kpiEndDay =
      parseProdYmd(`${prevY}-${String(prevM).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`) ??
      today - DAY_MS;
  } else {
    const parsedFrom = parseProdYmd((fromRaw || '').trim());
    const parsedTo = parseProdYmd((toRaw || '').trim());
    if (parsedFrom === null || parsedTo === null) {
      return { error: 'Rentang tanggal kustom wajib berformat YYYY-MM-DD.' };
    }
    if (parsedTo < parsedFrom) {
      return { error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.' };
    }
    const span = Math.round((parsedTo - parsedFrom) / DAY_MS) + 1;
    if (span > 366) {
      return { error: 'Rentang tanggal maksimal 366 hari.' };
    }
    kpiStartDay = parsedFrom;
    kpiEndDay = parsedTo;
  }

  const days = Math.max(1, Math.round((kpiEndDay - kpiStartDay) / DAY_MS) + 1);
  const windowStartMs = kpiStartDay;
  const windowEndMs = kpiEndDay + DAY_MS;
  const isHistorical = windowEndMs <= nowMs;
  const asOfMs = Math.min(windowEndMs, nowMs);

  return {
    preset,
    kpiStartDay,
    kpiEndDay,
    from: formatProdYmd(kpiStartDay),
    to: formatProdYmd(kpiEndDay),
    days,
    windowStartMs,
    windowEndMs,
    asOfMs,
    isHistorical,
  };
}

export function parseMaintenanceReportParams(q: URLSearchParams): MaintenanceReportFilter {
  const rawPreset = (q.get('preset') || '7d').trim().toLowerCase();
  const validPresets: ReportPeriodPreset[] = [
    'today',
    'yesterday',
    '7d',
    '30d',
    'this_month',
    'last_month',
    'custom',
  ];
  const preset: ReportPeriodPreset = validPresets.includes(rawPreset as ReportPeriodPreset)
    ? (rawPreset as ReportPeriodPreset)
    : '7d';

  const shiftRaw = (q.get('shift') || '0').trim();
  const shift: '0' | '1' | '2' | '3' =
    shiftRaw === '1' || shiftRaw === '2' || shiftRaw === '3' ? shiftRaw : '0';

  const rawSort = (q.get('spkSort') || 'no_spk').trim();
  const validSorts: ReportSortKey[] = [
    'no_spk',
    'equipment',
    'shift',
    'start_perbaikan',
    'selesai_perbaikan',
    'downtime_min',
  ];
  const spkSort: ReportSortKey = validSorts.includes(rawSort as ReportSortKey)
    ? (rawSort as ReportSortKey)
    : 'no_spk';
  const spkDir: 'asc' | 'desc' = (q.get('spkDir') || 'desc').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';

  const spkPage = Math.max(1, Number(q.get('spkPage') || 1) || 1);
  const spkPageSize = Math.min(100, Math.max(5, Number(q.get('spkPageSize') || 15) || 15));
  const pmPage = Math.max(1, Number(q.get('pmPage') || 1) || 1);
  const pmPageSize = Math.min(100, Math.max(5, Number(q.get('pmPageSize') || 15) || 15));

  const amber = Math.max(1, Math.min(168, Number(q.get('agingAmberHours') || 24) || 24));
  const red = Math.max(amber + 1, Math.min(720, Number(q.get('agingRedHours') || 72) || 72));

  return {
    preset,
    from: (q.get('from') || '').trim(),
    to: (q.get('to') || '').trim(),
    equipment: (q.get('equipment') || '').trim().toUpperCase(),
    shift,
    spkSearch: (q.get('spkSearch') || '').trim(),
    spkSort,
    spkDir,
    spkPage,
    spkPageSize,
    pmSearch: (q.get('pmSearch') || '').trim(),
    pmPage,
    pmPageSize,
    agingAmberHours: amber,
    agingRedHours: red,
  };
}

function normalizeShiftCode(raw: unknown): string {
  const s = String(raw || '').trim().toUpperCase();
  if (s === '1' || s === 'S1' || s.includes('SHIFT 1')) return 'S1';
  if (s === '2' || s === 'S2' || s.includes('SHIFT 2')) return 'S2';
  if (s === '3' || s === 'S3' || s.includes('SHIFT 3')) return 'S3';
  return s || '—';
}

function getSpkEventMs(row: {
  tanggal?: string | Date | null;
  jam_kejadian?: string | null;
  timestamp_input?: string | Date | null;
}): number | null {
  const ymd =
    row.tanggal instanceof Date
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(row.tanggal)
      : String(row.tanggal || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    const rawJam = String(row.jam_kejadian || '').trim();
    const m = rawJam.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const hh = m ? m[1].padStart(2, '0') : '08';
    const mm = m ? m[2] : '00';
    const ss = m && m[3] ? m[3] : '00';
    const ms = Date.parse(`${ymd}T${hh}:${mm}:${ss}+07:00`);
    if (Number.isFinite(ms)) return ms;
  }
  const ts = toIsoOrNull(row.timestamp_input);
  if (ts) {
    const ms = Date.parse(ts);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function shiftMatchesSpk(
  row: {
    shift?: string | null;
    stop_at?: string | Date | null;
    ready_at?: string | Date | null;
    start_perbaikan?: string | Date | null;
    selesai_perbaikan?: string | Date | null;
  },
  shiftFilter: '0' | '1' | '2' | '3'
): boolean {
  if (shiftFilter === '0') return true;
  const target = `S${shiftFilter}`;
  if (normalizeShiftCode(row.shift) === target) return true;

  // Cek apakah perbaikan / stop melintasi jam shift target (cross-shift)
  const shiftNum = Number(shiftFilter);
  const startIso = toIsoOrNull(row.start_perbaikan) || toIsoOrNull(row.stop_at);
  const endIso = toIsoOrNull(row.selesai_perbaikan) || toIsoOrNull(row.ready_at);
  if (!startIso) return false;
  const sMs = Date.parse(startIso);
  const eMs = endIso ? Date.parse(endIso) : sMs;
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs < sMs) return false;

  const firstDay = productionDay(sMs);
  const lastDay = productionDay(eMs);
  const maxCheckDays = Math.min(7, Math.round((lastDay - firstDay) / DAY_MS) + 1);
  const offset = (shiftNum - 1) * 8;
  for (let i = 0; i < maxCheckDays; i++) {
    const dStart = firstDay + i * DAY_MS + offset * HOUR_MS;
    const dEnd = dStart + 8 * HOUR_MS;
    if (eMs > dStart && sMs < dEnd) return true;
  }
  return false;
}

function resolveHistoricalStatusAt(
  row: { status?: string | null; closed_at?: string | Date | null },
  entries: Array<{ fromStatus: string | null; toStatus: 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED'; changedAtMs: number }>,
  atMs: number
): 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED' {
  if (entries.length > 0) {
    let lastBefore: (typeof entries)[number] | null = null;
    let firstAfter: (typeof entries)[number] | null = null;
    for (const e of entries) {
      if (e.changedAtMs <= atMs) lastBefore = e;
      else {
        firstAfter = e;
        break;
      }
    }
    if (lastBefore) return lastBefore.toStatus;
    if (firstAfter) {
      return firstAfter.fromStatus ? normalizeSpkStatus(firstAfter.fromStatus) : 'OPEN';
    }
  }
  const closedIso = toIsoOrNull(row.closed_at);
  if (closedIso) {
    const cMs = Date.parse(closedIso);
    if (Number.isFinite(cMs)) return cMs <= atMs ? 'CLOSED' : 'OPEN';
  }
  return normalizeSpkStatus(row.status);
}

function formatNumericValue(val: number): string {
  if (Object.is(val, -0) || val === 0) return '0';
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

function isMissingRelation(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return code === '42P01' || code === '42703';
}

export async function buildMaintenanceReportData(
  filter: MaintenanceReportFilter,
  user: {
    id_teknisi: number;
    nama_panggilan: string;
    nama_karyawan: string;
    role_akses: string;
    is_system_admin?: boolean;
  },
  opts: { exportAll?: boolean } = {}
): Promise<MaintenanceReportPayload | { error: string; status: number }> {
  const nowMs = Date.now();
  const win = resolveReportWindow(filter.preset, filter.from, filter.to, nowMs);
  if ('error' in win) {
    return { error: win.error, status: 400 };
  }

  await ensureAssetLifecycleColumns();

  const canSeeAll = canViewAllCmms(user.role_akses);
  const canEditNextImp = canEditNextImprovementRole(user.role_akses, user.is_system_admin);
  const shiftNum = Number(filter.shift) as 0 | 1 | 2 | 3;

  let availabilityDataError: string | null = null;
  let nextImprovementReady = true;

  const [
    masterRows,
    allSpkRows,
    historyRows,
    trackingRows,
    nextImpRows,
    pmRows,
    pmMeasRows,
    pmPointRows,
    pendingPrRows,
  ] = await Promise.all([
    sql`
      SELECT
        UPPER(TRIM(equipment)) AS machine,
        MAX(COALESCE(NULLIF(TRIM(kode_equipment), ''), '')) AS kode_equipment,
        MAX(COALESCE(NULLIF(TRIM(grup_equipment), ''), 'LAINNYA')) AS grup_equipment,
        MAX(COALESCE(NULLIF(TRIM(status_aset), ''), 'ACTIVE')) AS status_aset,
        MAX(active_since)::text AS active_since
      FROM master_equipment_sub
      WHERE NULLIF(TRIM(equipment), '') IS NOT NULL
      GROUP BY UPPER(TRIM(equipment))
      ORDER BY 1
    `,
    sql`
      SELECT
        id_spk,
        no_spk,
        tanggal::text AS tanggal,
        COALESCE(jam_kejadian::text, '') AS jam_kejadian,
        COALESCE(shift, '') AS shift,
        COALESCE(grup_equipment, '') AS grup_equipment,
        UPPER(TRIM(COALESCE(equipment, ''))) AS equipment,
        COALESCE(sub_equipment, '') AS sub_equipment,
        COALESCE(kondisi_mesin_saat_lapor, '') AS kondisi_mesin_saat_lapor,
        COALESCE(masalah, '') AS masalah,
        COALESCE(teknisi, '') AS teknisi,
        COALESCE(action, '') AS action,
        COALESCE(sparepart_dipakai, '') AS sparepart_dipakai,
        COALESCE(status, 'OPEN') AS status,
        timestamp_input,
        stop_at,
        ready_at,
        start_perbaikan,
        selesai_perbaikan,
        closed_at
      FROM spk_corrective
      WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND (
          ${canSeeAll}
          OR NULLIF(TRIM(teknisi), '') IS NULL
          OR EXISTS (
            SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
            WHERE LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan || ''}))
               OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
          )
        )
      ORDER BY no_spk DESC
    `,
    sql`
      SELECT id_spk, from_status, to_status, changed_at
      FROM spk_status_history
      ORDER BY changed_at ASC
    `.catch((err) => {
      if (isMissingRelation(err)) return [];
      console.error('Maintenance report status history error:', err);
      return [];
    }),
    sql`SELECT started_at FROM availability_tracking WHERE singleton LIMIT 1`.catch((err) => {
      console.error('Maintenance report availability_tracking error:', err);
      availabilityDataError = 'Gagal mengambil referensi awal pelacakan Availability.';
      return null;
    }),
    sql`
      SELECT id_spk, next_improvement, updated_by, updated_at, version
      FROM spk_next_improvements
    `.catch((err) => {
      if (isMissingRelation(err)) {
        nextImprovementReady = false;
        return [];
      }
      console.error('Maintenance report next_improvement query failed:', err);
      nextImprovementReady = false;
      return [];
    }),
    sql`
      SELECT
        j.id_jadwal,
        j.date::text AS date,
        COALESCE(j.kode_equipment, '') AS kode_equipment,
        COALESCE(j.equipment, '') AS equipment,
        COALESCE(j.sub_equipment, '') AS sub_equipment,
        COALESCE(j.kode_task, '') AS kode_task,
        COALESCE(j.maintenance_task, '') AS maintenance_task,
        COALESCE(j.frequency, '') AS frequency,
        COALESCE(j.responsible_party, '') AS responsible_party,
        COALESCE(j.executed_by, '') AS executed_by,
        j.executed_at,
        COALESCE(j.status, 'open') AS status,
        COALESCE(j.comment, '') AS comment,
        j.nilai_aktual,
        COALESCE(NULLIF(TRIM(j.satuan_aktual), ''), NULLIF(TRIM(t.satuan_ukur), ''), '') AS satuan,
        j.hasil_eval,
        COALESCE(t.is_predictive, FALSE) AS is_predictive,
        t.parameter_ukur
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE (
          (j.date >= ${win.from}::date AND j.date <= ${win.to}::date)
          OR (
            j.executed_at IS NOT NULL
            AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date >= ${win.from}::date
            AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= ${win.to}::date
          )
        )
        AND (
          ${canSeeAll}
          OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(TRIM(${user.nama_panggilan || ''}))
          OR LOWER(TRIM(COALESCE(j.executed_by, ''))) IN (
            LOWER(TRIM(${user.nama_panggilan || ''})),
            LOWER(TRIM(${user.nama_karyawan || ''}))
          )
        )
        AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
        AND (
          ${filter.equipment} = ''
          OR UPPER(TRIM(COALESCE(j.equipment, ''))) = ${filter.equipment}
        )
      ORDER BY j.date DESC, j.equipment ASC, j.kode_task ASC
    `,
    sql`
      SELECT
        m.id_jadwal,
        m.kode_task,
        m.point_key,
        m.point_label,
        m.group_label,
        m.nilai_aktual,
        m.satuan,
        m.hasil_eval,
        COALESCE(m.is_na, FALSE) AS is_na,
        m.na_reason
      FROM jadwal_pm_measurements m
      INNER JOIN jadwal_pm j ON j.id_jadwal = m.id_jadwal
      WHERE (
        (j.date >= ${win.from}::date AND j.date <= ${win.to}::date)
        OR (
          j.executed_at IS NOT NULL
          AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date >= ${win.from}::date
          AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= ${win.to}::date
        )
      )
      ORDER BY m.id_jadwal ASC, m.id_measurement ASC
    `.catch((err) => {
      if (isMissingRelation(err)) return [];
      console.error('Maintenance report pm measurements error:', err);
      return [];
    }),
    sql`
      SELECT id_point, kode_task, point_key, point_label, group_label, unit,
             batas_min, batas_warning, batas_max, aturan_eval, sort_order
      FROM pm_measurement_points
      ORDER BY kode_task ASC, sort_order ASC, id_point ASC
    `.catch((err) => {
      if (isMissingRelation(err)) return [];
      return [];
    }),
    sql`
      SELECT
        no_spk,
        STRING_AGG(DISTINCT COALESCE(NULLIF(TRIM(nama_part), ''), item_id), ', ') AS parts_text
      FROM purchase_requests
      WHERE no_spk IS NOT NULL
        AND COALESCE(approval_status, '') <> 'REJECTED'
      GROUP BY no_spk
    `.catch(() => []),
  ]);

  // 1. Metadata mesin & eligibility availability (100% sama dengan /api/availability)
  const equipmentOptions = masterRows.map((r) => ({
    equipment: String(r.machine),
    kode_equipment: String(r.kode_equipment || ''),
    grup_equipment: String(r.grup_equipment || 'LAINNYA'),
  }));

  const eligibleAssetRows = masterRows.filter((r) => isIncludedInAvailability(r.status_aset, false));
  const machineMeta = new Map<string, { kode_equipment: string; grup_equipment: string }>();
  const machineSince: Record<string, number> = {};

  for (const r of masterRows) {
    const m = String(r.machine);
    machineMeta.set(m, {
      kode_equipment: String(r.kode_equipment || ''),
      grup_equipment: String(r.grup_equipment || 'LAINNYA'),
    });
  }
  for (const r of eligibleAssetRows) {
    if (r.active_since) {
      const ymd = String(r.active_since).slice(0, 10);
      const ms = Date.parse(`${ymd}T08:00:00+07:00`);
      if (Number.isFinite(ms)) machineSince[String(r.machine)] = ms;
    }
  }

  const eligibleMachinesAll = eligibleAssetRows.map((r) => String(r.machine));
  const targetMachines = filter.equipment
    ? eligibleMachinesAll.includes(filter.equipment)
      ? [filter.equipment]
      : []
    : eligibleMachinesAll;
  const targetMachineSet = new Set(targetMachines);

  // 2. Indeks Next Improvement & PR Pending Parts & History Status SPK
  const nextImpMap = new Map<
    number,
    { text: string; updated_by: string | null; updated_at: string | null; version: number }
  >();
  for (const r of nextImpRows) {
    nextImpMap.set(Number(r.id_spk), {
      text: String(r.next_improvement || ''),
      updated_by: r.updated_by ? String(r.updated_by) : null,
      updated_at: toIsoOrNull(r.updated_at),
      version: Number(r.version || 1),
    });
  }

  const prPartsByNoSpk = new Map<number, string>();
  for (const r of pendingPrRows) {
    if (r.no_spk != null && r.parts_text) {
      prPartsByNoSpk.set(Number(r.no_spk), String(r.parts_text));
    }
  }

  const historyBySpk = new Map<
    number,
    Array<{ fromStatus: string | null; toStatus: 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED'; changedAtMs: number }>
  >();
  let historySinceMs: number | null = null;
  for (const h of historyRows) {
    const iso = toIsoOrNull(h.changed_at);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) continue;
    if (historySinceMs === null || ms < historySinceMs) historySinceMs = ms;
    const id = Number(h.id_spk);
    const list = historyBySpk.get(id) ?? [];
    list.push({
      fromStatus: h.from_status ? String(h.from_status) : null,
      toStatus: normalizeSpkStatus(h.to_status),
      changedAtMs: ms,
    });
    historyBySpk.set(id, list);
  }

  // 3. Availability, Downtime, MTTR & MTBF via Single Source of Truth (reportRange)
  const availabilityUnavailable = Boolean(availabilityDataError) || !Array.isArray(trackingRows);
  let availResult: ReturnType<typeof reportRange> | null = null;

  if (!availabilityUnavailable) {
    const startedAtMs = trackingRows[0]?.started_at
      ? new Date(trackingRows[0].started_at).getTime()
      : nowMs;

    const stopEvents: Stop[] = [];
    for (const r of allSpkRows) {
      if (!r.stop_at) continue;
      const m = String(r.equipment || '').trim().toUpperCase();
      if (!targetMachineSet.has(m)) continue;
      const stMs = new Date(r.stop_at).getTime();
      if (!Number.isFinite(stMs)) continue;
      const rdMs = r.ready_at ? new Date(r.ready_at).getTime() : null;
      const isActive = normalizeSpkStatus(r.status) !== 'CLOSED';
      if (rdMs === null && !isActive) continue;
      stopEvents.push({
        machine: m,
        ticket: String(r.no_spk),
        start: stMs,
        end: rdMs !== null && Number.isFinite(rdMs) ? rdMs : null,
        active: isActive,
        description: r.masalah ? String(r.masalah) : null,
        subEquipment: r.sub_equipment ? String(r.sub_equipment) : null,
        pic: r.teknisi ? String(r.teknisi) : null,
      });
    }

    availResult = reportRange({
      machines: targetMachines,
      events: stopEvents,
      kpiStartDay: win.kpiStartDay,
      kpiEndDay: win.kpiEndDay,
      trendStartDay: win.kpiStartDay,
      now: win.asOfMs,
      since: startedAtMs,
      shift: shiftNum,
      machineSince,
    });
  }

  // 4. Filter SPK untuk Aktivitas Periode & Backlog Historis
  const eqFilteredSpk = allSpkRows.filter((r) => {
    if (filter.equipment && String(r.equipment || '').trim().toUpperCase() !== filter.equipment) {
      return false;
    }
    if (!shiftMatchesSpk(r, filter.shift)) return false;
    return true;
  });

  const periodSpkAll: SpkActivityRow[] = [];
  let spkCompletedCount = 0;

  for (const r of eqFilteredSpk) {
    const evMs = getSpkEventMs(r);
    if (evMs === null || evMs < win.windowStartMs || evMs >= win.windowEndMs) continue;

    const idSpk = Number(r.id_spk);
    const startIso = toIsoOrNull(r.start_perbaikan);
    const endIso = toIsoOrNull(r.selesai_perbaikan);
    const repairMinutes =
      startIso && endIso && Date.parse(endIso) >= Date.parse(startIso)
        ? Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000)
        : null;

    const stopIso = toIsoOrNull(r.stop_at);
    const readyIso = toIsoOrNull(r.ready_at);
    const isClosed = normalizeSpkStatus(r.status) === 'CLOSED';
    let downtimeMinutes: number | null = null;
    let downtimeOngoing = false;
    if (stopIso) {
      const sMs = Date.parse(stopIso);
      if (readyIso) {
        const effectiveEnd = Math.min(Date.parse(readyIso), win.asOfMs);
        if (Number.isFinite(sMs) && Number.isFinite(effectiveEnd) && effectiveEnd > sMs) {
          downtimeMinutes = Math.round((effectiveEnd - sMs) / 60000);
        }
        downtimeOngoing = Date.parse(readyIso) > win.asOfMs;
      } else if (!isClosed) {
        const effectiveEnd = win.asOfMs;
        if (Number.isFinite(sMs) && Number.isFinite(effectiveEnd) && effectiveEnd > sMs) {
          downtimeMinutes = Math.round((effectiveEnd - sMs) / 60000);
        }
        downtimeOngoing = true;
      }
    }

    const statusAtEnd = resolveHistoricalStatusAt(r, historyBySpk.get(idSpk) ?? [], win.asOfMs);
    if (statusAtEnd === 'CLOSED') spkCompletedCount += 1;

    const ni = nextImpMap.get(idSpk);
    periodSpkAll.push({
      id_spk: idSpk,
      no_spk: Number(r.no_spk),
      tanggal: String(r.tanggal || '').slice(0, 10),
      jam_kejadian: String(r.jam_kejadian || '').slice(0, 5),
      equipment: String(r.equipment || '—'),
      sub_equipment: String(r.sub_equipment || '—'),
      masalah: String(r.masalah || '—'),
      shift: normalizeShiftCode(r.shift),
      action: String(r.action || '—'),
      sparepart_dipakai: String(r.sparepart_dipakai || '').trim(),
      teknisi: String(r.teknisi || '—'),
      status: normalizeSpkStatus(r.status),
      kondisi_mesin: String(r.kondisi_mesin_saat_lapor || ''),
      start_perbaikan: startIso,
      selesai_perbaikan: endIso,
      repair_minutes: repairMinutes,
      stop_at: stopIso,
      ready_at: readyIso,
      downtime_minutes: downtimeMinutes,
      downtime_ongoing: downtimeOngoing,
      next_improvement: ni?.text ?? '',
      next_improvement_updated_by: ni?.updated_by ?? null,
      next_improvement_updated_at: ni?.updated_at ?? null,
      next_improvement_version: ni?.version ?? 0,
    });
  }

  // Pencarian & Sorting & Pagination Aktivitas SPK (server-side)
  const spkQ = filter.spkSearch.toLowerCase();
  const searchedSpk = spkQ
    ? periodSpkAll.filter((r) =>
        `#${r.no_spk} ${r.equipment} ${r.sub_equipment} ${r.masalah} ${r.action} ${r.teknisi} ${r.next_improvement} ${r.shift}`
          .toLowerCase()
          .includes(spkQ)
      )
    : periodSpkAll;

  const sortedSpk = [...searchedSpk].sort((a, b) => {
    const dir = filter.spkDir === 'asc' ? 1 : -1;
    switch (filter.spkSort) {
      case 'equipment':
        return a.equipment.localeCompare(b.equipment) * dir;
      case 'shift':
        return a.shift.localeCompare(b.shift) * dir;
      case 'start_perbaikan':
        return ((a.start_perbaikan ? Date.parse(a.start_perbaikan) : 0) - (b.start_perbaikan ? Date.parse(b.start_perbaikan) : 0)) * dir;
      case 'selesai_perbaikan':
        return ((a.selesai_perbaikan ? Date.parse(a.selesai_perbaikan) : 0) - (b.selesai_perbaikan ? Date.parse(b.selesai_perbaikan) : 0)) * dir;
      case 'downtime_min':
        return ((a.downtime_minutes ?? -1) - (b.downtime_minutes ?? -1)) * dir;
      default:
        return (a.no_spk - b.no_spk) * dir;
    }
  });

  const spkTotal = sortedSpk.length;
  const spkTotalPages = Math.max(1, Math.ceil(spkTotal / filter.spkPageSize));
  const spkPageSafe = Math.min(filter.spkPage, spkTotalPages);
  const spkPagedRows = opts.exportAll
    ? sortedSpk
    : sortedSpk.slice((spkPageSafe - 1) * filter.spkPageSize, spkPageSafe * filter.spkPageSize);

  // 5. Backlog SPK (OPEN & PENDING PART pada akhir periode, termasuk dari periode sebelumnya; IN PROGRESS terpisah)
  const backlogPending: BacklogSpkRow[] = [];
  const backlogInProgress: BacklogSpkRow[] = [];

  for (const r of eqFilteredSpk) {
    const evMs = getSpkEventMs(r);
    if (evMs === null || evMs >= win.asOfMs) continue;

    const idSpk = Number(r.id_spk);
    const stAtEnd = resolveHistoricalStatusAt(r, historyBySpk.get(idSpk) ?? [], win.asOfMs);
    if (stAtEnd === 'CLOSED') continue;

    const agingHours = Math.max(0, Number(((win.asOfMs - evMs) / HOUR_MS).toFixed(1)));
    const agingTone: 'success' | 'warning' | 'danger' =
      agingHours >= filter.agingRedHours
        ? 'danger'
        : agingHours >= filter.agingAmberHours
          ? 'warning'
          : 'success';

    const cat = normalizeConditionCategory(r.kondisi_mesin_saat_lapor);
    const priorityRank = cat === 'BREAKDOWN' ? 1 : cat === 'ABNORMAL' ? 2 : cat === 'MODIFICATION' ? 3 : 4;

    const prParts = prPartsByNoSpk.get(Number(r.no_spk)) || '';
    const waitingPart =
      stAtEnd === 'PENDING PART'
        ? prParts || String(r.sparepart_dipakai || '').trim() || 'Menunggu konfirmasi sparepart'
        : String(r.sparepart_dipakai || '').trim() || '—';

    const item: BacklogSpkRow = {
      id_spk: idSpk,
      no_spk: Number(r.no_spk),
      tanggal: String(r.tanggal || '').slice(0, 10),
      jam_kejadian: String(r.jam_kejadian || '').slice(0, 5),
      event_at: new Date(evMs).toISOString(),
      equipment: String(r.equipment || '—'),
      sub_equipment: String(r.sub_equipment || '—'),
      masalah: String(r.masalah || '—'),
      shift: normalizeShiftCode(r.shift),
      teknisi: String(r.teknisi || 'Belum ditugaskan'),
      kondisi_mesin: String(r.kondisi_mesin_saat_lapor || '—'),
      priority_rank: priorityRank,
      status_at_period_end: stAtEnd,
      aging_hours: agingHours,
      aging_tone: agingTone,
      waiting_part: waitingPart,
      follow_up: String(r.action || '').trim() || (stAtEnd === 'PENDING PART' ? `Menunggu part: ${waitingPart}` : 'Perlu tindak lanjut'),
    };

    if (stAtEnd === 'IN PROGRESS') backlogInProgress.push(item);
    else backlogPending.push(item);
  }

  const sortBacklog = (a: BacklogSpkRow, b: BacklogSpkRow) =>
    a.priority_rank - b.priority_rank || b.aging_hours - a.aging_hours || a.no_spk - b.no_spk;
  backlogPending.sort(sortBacklog);
  backlogInProgress.sort(sortBacklog);

  // 6. Realisasi Preventive Maintenance + multi-point measurements (0 valid, NG tetap Complete)
  const pointMetaByKey = new Map<
    string,
    {
      point_name: string;
      parameter_ukur: string;
      satuan_ukur: string;
      batas_min: number | null;
      batas_warning: number | null;
      batas_max: number | null;
    }
  >();
  for (const pt of pmPointRows) {
    const k = `${String(pt.kode_task || '')}::${String(pt.point_key || '')}`;
    pointMetaByKey.set(k, {
      point_name: String(pt.point_label || pt.point_key || ''),
      parameter_ukur: String(pt.group_label || pt.point_label || 'Parameter'),
      satuan_ukur: String(pt.unit || ''),
      batas_min: pt.batas_min != null ? Number(pt.batas_min) : null,
      batas_warning: pt.batas_warning != null ? Number(pt.batas_warning) : null,
      batas_max: pt.batas_max != null ? Number(pt.batas_max) : null,
    });
  }

  const measByJadwal = new Map<number, PmMeasurementDetail[]>();
  for (const m of pmMeasRows) {
    const jid = Number(m.id_jadwal);
    const pk = String(m.point_key || '');
    const meta = pointMetaByKey.get(`${String(m.kode_task || '')}::${pk}`);
    const rawVal = m.nilai_aktual !== null && m.nilai_aktual !== undefined && m.nilai_aktual !== '' ? Number(m.nilai_aktual) : null;
    const rawEval = String(m.hasil_eval || '').toUpperCase();
    const isNa = Boolean(m.is_na) || rawEval === 'NA';
    const arr = measByJadwal.get(jid) ?? [];
    arr.push({
      point_name: String(m.point_label || meta?.point_name || pk || 'Titik Ukur'),
      parameter: String(m.group_label || meta?.parameter_ukur || 'Parameter'),
      value: rawVal !== null && Number.isFinite(rawVal) ? rawVal : null,
      unit: String(m.satuan || meta?.satuan_ukur || ''),
      eval_status: isNa ? 'NA' : rawEval || 'NORMAL',
      is_na: isNa,
      na_reason: m.na_reason ? String(m.na_reason) : null,
      batas_min: meta?.batas_min ?? null,
      batas_warning: meta?.batas_warning ?? null,
      batas_max: meta?.batas_max ?? null,
    });
    measByJadwal.set(jid, arr);
  }

  let pmScheduledCount = 0;
  let pmCompletedCount = 0;
  let pmCarryoverExecutedCount = 0;
  const allPmRealization: PmRealizationRow[] = pmRows.map((r) => {
    const jid = Number(r.id_jadwal);
    const schedYmd = String(r.date || '').slice(0, 10);
    const isCarryoverExecution = Boolean(schedYmd && (schedYmd < win.from || schedYmd > win.to));
    const stRaw = String(r.status || 'open').trim();
    const stLower = stRaw.toLowerCase();
    const stUpper = stRaw.toUpperCase();
    const isComplete = stLower !== 'open';
    if (isCarryoverExecution) {
      if (isComplete) pmCarryoverExecutedCount += 1;
    } else {
      pmScheduledCount += 1;
      if (isComplete) pmCompletedCount += 1;
    }

    const evalUpper = String(r.hasil_eval || '').trim().toUpperCase();
    const numericVal =
      r.nilai_aktual !== null && r.nilai_aktual !== undefined && r.nilai_aktual !== ''
        ? Number(r.nilai_aktual)
        : null;
    const hasNumeric = numericVal !== null && Number.isFinite(numericVal);
    const unit = String(r.satuan || '').trim();
    const measurements = measByJadwal.get(jid) ?? [];

    let inspectionResult: PmRealizationRow['inspection_result'] = 'PENDING';
    let resultDisplay = 'Belum diperiksa';

    if (!isComplete) {
      inspectionResult = 'PENDING';
      resultDisplay = 'Belum diperiksa';
    } else if (measurements.length > 0) {
      const hasNg = measurements.some((m) => m.eval_status === 'NG') || stUpper.includes('NG') || evalUpper === 'NG';
      const hasWarn = measurements.some((m) => m.eval_status === 'WARNING') || evalUpper === 'WARNING';
      const allNa = measurements.every((m) => m.is_na);
      inspectionResult = hasNg ? 'NG' : hasWarn ? 'WARNING' : allNa ? 'NA' : 'NORMAL';

      const rankEval = (m: PmMeasurementDetail) => {
        if (m.eval_status === 'NG') return 0;
        if (m.eval_status === 'WARNING') return 1;
        if (m.eval_status === 'INFO') return 4;
        if (m.is_na) return 3;
        return 2;
      };
      const prioritized = [...measurements].sort((a, b) => rankEval(a) - rankEval(b));
      const parts = prioritized.slice(0, 2).map((m) => {
        if (m.is_na) return `${measurements.length > 1 ? m.point_name + ': ' : ''}N/A${m.na_reason ? ` (${m.na_reason})` : ''}`;
        const vStr = m.value !== null ? `${formatNumericValue(m.value)}${m.unit ? ' ' + m.unit : ''}` : '—';
        const badge = m.eval_status === 'NG' ? 'NG · ' : m.eval_status === 'WARNING' ? 'Warn · ' : '';
        return measurements.length === 1
          ? `${badge}${vStr}`
          : `${badge}${m.point_name}: ${vStr}`;
      });
      resultDisplay = parts.join(' | ') + (measurements.length > 2 ? ` (+${measurements.length - 2})` : '');
    } else if (hasNumeric) {
      const valText = `${formatNumericValue(numericVal!)}${unit ? ' ' + unit : ''}`;
      if (stUpper.includes('NG') || evalUpper === 'NG') {
        inspectionResult = 'NG';
        resultDisplay = `NG · ${valText}`;
      } else if (evalUpper === 'WARNING') {
        inspectionResult = 'WARNING';
        resultDisplay = `Warning · ${valText}`;
      } else {
        inspectionResult = 'NORMAL';
        resultDisplay = valText;
      }
    } else if (stUpper.includes('NG') || evalUpper === 'NG') {
      inspectionResult = 'NG';
      resultDisplay = 'NG';
    } else if (evalUpper === 'NA' || stUpper === 'N/A' || stUpper === 'NA') {
      inspectionResult = 'NA';
      resultDisplay = r.comment ? `N/A · ${String(r.comment)}` : 'N/A';
    } else {
      inspectionResult = 'OK';
      resultDisplay = 'OK';
    }

    return {
      id_jadwal: jid,
      date: String(r.date || '').slice(0, 10),
      kode_equipment: String(r.kode_equipment || ''),
      equipment: String(r.equipment || '—'),
      sub_equipment: String(r.sub_equipment || '—'),
      kode_task: String(r.kode_task || ''),
      maintenance_task: String(r.maintenance_task || '—'),
      frequency: String(r.frequency || ''),
      responsible_party: String(r.responsible_party || '—'),
      executor: String(r.executed_by || '').trim() || String(r.responsible_party || '—'),
      executed_at: toIsoOrNull(r.executed_at),
      is_complete: isComplete,
      is_carryover_execution: isCarryoverExecution,
      completion_label: isComplete ? 'Complete' : 'Incomplete',
      inspection_result: inspectionResult,
      result_display: resultDisplay,
      nilai_aktual: hasNumeric ? numericVal : null,
      satuan: unit,
      hasil_eval: evalUpper || null,
      is_predictive: Boolean(r.is_predictive) || measurements.length > 0 || hasNumeric,
      parameter_ukur: r.parameter_ukur ? String(r.parameter_ukur) : null,
      comment: String(r.comment || ''),
      measurements,
    };
  });

  const pmQ = filter.pmSearch.toLowerCase();
  const searchedPm = pmQ
    ? allPmRealization.filter((r) =>
        `${r.date} ${r.equipment} ${r.sub_equipment} ${r.kode_task} ${r.maintenance_task} ${r.executor} ${r.result_display} ${r.completion_label}`
          .toLowerCase()
          .includes(pmQ)
      )
    : allPmRealization;

  const pmTotal = searchedPm.length;
  const pmTotalPages = Math.max(1, Math.ceil(pmTotal / filter.pmPageSize));
  const pmPageSafe = Math.min(filter.pmPage, pmTotalPages);
  const pmPagedRows = opts.exportAll
    ? searchedPm
    : searchedPm.slice((pmPageSafe - 1) * filter.pmPageSize, pmPageSafe * filter.pmPageSize);

  // 7. Data Grafik (Seluruh mesin aktif — tidak dibatasi Top 5)
  const totalDownMs = availResult ? availResult.down : 0;
  const machineRows: EquipmentDowntimeRow[] = availResult
    ? availResult.machineMetrics.map((m: MachinePeriodMetric) => {
        const meta = machineMeta.get(m.machine);
        return {
          machine: m.machine,
          kode_equipment: meta?.kode_equipment || '',
          grup_equipment: meta?.grup_equipment || 'LAINNYA',
          downMs: m.downMs,
          availableMs: m.availableMs,
          breakdownCount: m.breakdownCount,
          resolvedBreakdownCount: m.resolvedBreakdownCount,
          contributionPct: totalDownMs > 0 ? Number(((m.downMs / totalDownMs) * 100).toFixed(1)) : 0,
          mttrMs: m.mttrMs,
          mtbfMs: m.mtbfMs,
          availabilityPct: m.availabilityPct !== null ? Number(m.availabilityPct.toFixed(2)) : null,
        };
      })
    : [];

  const downtimeByEquipment = [...machineRows].sort(
    (a, b) => b.downMs - a.downMs || b.breakdownCount - a.breakdownCount || a.machine.localeCompare(b.machine)
  );
  const mttrMtbfByEquipment = [...machineRows].sort(
    (a, b) =>
      (b.mttrMs ?? -1) - (a.mttrMs ?? -1) ||
      (a.mtbfMs ?? Number.MAX_SAFE_INTEGER) - (b.mtbfMs ?? Number.MAX_SAFE_INTEGER) ||
      a.machine.localeCompare(b.machine)
  );
  const availabilityByEquipment = [...machineRows].sort(
    (a, b) =>
      (a.availabilityPct ?? 101) - (b.availabilityPct ?? 101) || a.machine.localeCompare(b.machine)
  );

  return {
    generatedAt: new Date(nowMs).toISOString(),
    timezone: 'Asia/Jakarta',
    productionDayRule: '08:00 WIB - <08:00 WIB',
    availabilityTargetPct: AVAILABILITY_TARGET_PCT,
    availabilityUnavailable,
    availabilityError: availabilityDataError,
    nextImprovementReady,
    canEditNextImprovement: canEditNextImp,
    period: {
      preset: win.preset,
      from: win.from,
      to: win.to,
      days: win.days,
      windowStartIso: new Date(win.windowStartMs).toISOString(),
      windowEndIso: new Date(win.windowEndMs).toISOString(),
      asOfIso: new Date(win.asOfMs).toISOString(),
      isHistorical: win.isHistorical,
    },
    filters: {
      equipment: filter.equipment,
      shift: filter.shift,
      agingAmberHours: filter.agingAmberHours,
      agingRedHours: filter.agingRedHours,
    },
    options: {
      equipments: equipmentOptions,
    },
    kpi: {
      totalSpk: periodSpkAll.length,
      spkCompleted: spkCompletedCount,
      backlogSpk: backlogPending.length,
      inProgressSpk: backlogInProgress.length,
      pmScheduled: pmScheduledCount,
      pmCompleted: pmCompletedCount,
      pmCarryoverExecuted: pmCarryoverExecutedCount,
      pmCompletionPct: calculatePmCompletionPct(pmCompletedCount, pmScheduledCount),
      totalDowntimeMs: availResult ? availResult.down : null,
      availabilityPct:
        availResult && availResult.percent !== null ? Number(availResult.percent.toFixed(2)) : null,
      mttrMs: availResult ? availResult.mttrMs : null,
      mtbfMs: availResult ? availResult.mtbfMs : null,
    },
    spkActivities: {
      rows: spkPagedRows,
      total: spkTotal,
      page: spkPageSafe,
      pageSize: filter.spkPageSize,
      totalPages: spkTotalPages,
    },
    backlog: {
      pendingRows: backlogPending,
      inProgressRows: backlogInProgress,
      historySinceIso: historySinceMs !== null ? new Date(historySinceMs).toISOString() : null,
    },
    pmRealization: {
      rows: pmPagedRows,
      total: pmTotal,
      page: pmPageSafe,
      pageSize: filter.pmPageSize,
      totalPages: pmTotalPages,
    },
    charts: {
      downtimeByEquipment,
      mttrMtbfByEquipment,
      dailyAvailabilityTrend: availResult ? availResult.trend : [],
      availabilityByEquipment,
    },
  };
}
