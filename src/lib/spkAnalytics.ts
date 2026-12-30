import {
  DAY_MS,
  HOUR_MS,
  formatProdYmd,
  mergedDuration,
  parseProdYmd,
  productionDay,
  type Stop,
} from '@/lib/availability';
import { downtimeMinutes, spanMinutes } from '@/lib/spk-time';

export type SpkPeriodPreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type SpkScopeKey = 'ALL' | 'PRODUCTION' | 'UTILITY';
export type TrendGranularity = 'daily' | 'weekly' | 'monthly';
export type RepeatWindowDays = 7 | 30 | 90;

export interface RawSpkRow {
  id_spk: number;
  no_spk: number;
  timestamp_input: string | Date | null;
  departemen: string | null;
  shift: string | null;
  tanggal: string | Date | null;
  jam_kejadian: string | null;
  requester: string | null;
  grup_equipment: string | null;
  equipment: string | null;
  sub_equipment: string | null;
  kode_sub_equipment: string | null;
  kondisi_mesin_saat_lapor: string | null;
  masalah: string | null;
  action: string | null;
  start_perbaikan: string | Date | null;
  selesai_perbaikan: string | Date | null;
  waktu_perbaikan_menit: number | null;
  teknisi: string | null;
  sparepart_dipakai: string | null;
  status: string | null;
  apakah_menunggu_part: string | null;
  waktu_datang_part: string | Date | null;
  selesai_pasang_part: string | Date | null;
  stop_at: string | Date | null;
  ready_at: string | Date | null;
  waktu_part_pertama_datang: string | Date | null;
  waktu_part_lengkap: string | Date | null;
  status_part_spk: string | null;
  closed_at?: string | Date | null;
  failure_category?: string | null;
  root_cause?: string | null;
}

export interface RawStatusHistoryRow {
  id: number;
  id_spk: number;
  from_status: string | null;
  to_status: string;
  changed_at: string | Date;
  changed_by: string | null;
}

export interface RawTechRow {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  seksi_line: string | null;
  jabatan_role: string | null;
  role_akses: string | null;
  aktif: boolean | null;
}

export interface SpkAnalyticsFilterInput {
  period: SpkPeriodPreset;
  from: string;
  to: string;
  scope: SpkScopeKey;
  machine: string;
  status: string;
  department: string;
  equipmentGroup: string;
  subEquipment: string;
  shift: string;
  technician: string;
  condition: string;
  assigned: 'ALL' | 'ASSIGNED' | 'UNASSIGNED';
  pendingPart: 'ALL' | 'YES' | 'NO';
  quickFilter: 'ALL' | 'OPEN' | 'IN_PROGRESS' | 'PENDING_PART' | 'CLOSED' | 'UNASSIGNED' | 'GT_7D';
  search: string;
  sortKey: 'no_spk' | 'report_at' | 'equipment' | 'status' | 'downtime' | 'aging';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
  granularity: TrendGranularity;
  repeatDays: RepeatWindowDays;
}

export function isUtilityGroup(groupName: string): boolean {
  const g = groupName.trim().toUpperCase();
  return g === 'UTILITY & KELISTRIKAN' || g.includes('UTILITY') || g.includes('KELISTRIKAN');
}

export function normalizeSpkStatus(raw: string | null | undefined): 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CLOSED' || s === 'CLOSE') return 'CLOSED';
  if (s === 'PENDING PART') return 'PENDING PART';
  if (s === 'IN PROGRESS') return 'IN PROGRESS';
  return 'OPEN';
}

export function normalizeConditionCategory(raw: string | null | undefined): 'BREAKDOWN' | 'ABNORMAL' | 'MODIFICATION' | 'OTHER' {
  const c = String(raw || '').trim().toUpperCase();
  if (c.includes('BREAKDOWN') || c.includes('STOP')) return 'BREAKDOWN';
  if (c.includes('ABNORMAL')) return 'ABNORMAL';
  if (c.includes('SUPPORT') || c.includes('MODIF')) return 'MODIFICATION';
  return 'OTHER';
}

export function toIsoOrNull(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const ms = Date.parse(String(v));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function extractDateYmd(v: string | Date | null | undefined): string {
  if (!v) return '';
  if (v instanceof Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(v);
  }
  return String(v).slice(0, 10);
}

export function getEventTimestampMs(row: RawSpkRow): number | null {
  const ymd = extractDateYmd(row.tanggal);
  const rawClock = String(row.jam_kejadian || '').trim();
  const match = rawClock.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/);
  let clock = '08:00:00';
  if (match) {
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    const ss = match[3] ? Number(match[3]) : 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
      clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    const ms = Date.parse(`${ymd}T${clock}+07:00`);
    if (Number.isFinite(ms)) return ms;
  }
  const tsIso = toIsoOrNull(row.timestamp_input);
  if (tsIso) {
    const ms = Date.parse(tsIso);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function safeDowntimeMinutes(row: RawSpkRow, now: number): number | null {
  const st = normalizeSpkStatus(row.status);
  if (st === 'CLOSED' && row.stop_at && !row.ready_at) {
    const fallbackEnd = row.selesai_perbaikan || row.closed_at || null;
    if (!fallbackEnd) return null;
    return downtimeMinutes({ ...row, ready_at: fallbackEnd }, now);
  }
  return downtimeMinutes(row, now);
}

export function getReportReceivedMs(row: RawSpkRow): number | null {
  const tsIso = toIsoOrNull(row.timestamp_input);
  if (tsIso) {
    const ms = Date.parse(tsIso);
    if (Number.isFinite(ms)) return ms;
  }
  return getEventTimestampMs(row);
}

export function splitTechnicians(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function resolveSpkPeriodWindow(
  preset: SpkPeriodPreset,
  customFrom: string,
  customTo: string,
  now: number
):
  | {
      preset: SpkPeriodPreset;
      startMs: number;
      endMs: number;
      fromYmd: string;
      toYmd: string;
      days: number;
    }
  | { error: string } {
  const todayStart = productionDay(now);
  const todayYmd = formatProdYmd(todayStart);

  let startDay = todayStart;
  let endDay = todayStart;

  if (preset === 'today') {
    startDay = todayStart;
    endDay = todayStart;
  } else if (preset === 'yesterday') {
    startDay = todayStart - DAY_MS;
    endDay = todayStart - DAY_MS;
  } else if (preset === '7d') {
    startDay = todayStart - 6 * DAY_MS;
    endDay = todayStart;
  } else if (preset === '30d') {
    startDay = todayStart - 29 * DAY_MS;
    endDay = todayStart;
  } else if (preset === 'this_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    startDay = parseProdYmd(`${y}-${String(m).padStart(2, '0')}-01`) ?? todayStart;
    endDay = todayStart;
  } else if (preset === 'last_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    const prevY = m === 1 ? y - 1 : y;
    const prevM = m === 1 ? 12 : m - 1;
    const lastDom = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    startDay = parseProdYmd(`${prevY}-${String(prevM).padStart(2, '0')}-01`) ?? todayStart - 30 * DAY_MS;
    endDay =
      parseProdYmd(`${prevY}-${String(prevM).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`) ??
      todayStart - DAY_MS;
  } else {
    const pFrom = parseProdYmd(customFrom);
    const pTo = parseProdYmd(customTo);
    if (pFrom === null || pTo === null) {
      return { error: 'Rentang tanggal kustom (from & to) harus berformat YYYY-MM-DD.' };
    }
    if (pTo < pFrom) {
      return { error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.' };
    }
    const span = Math.round((pTo - pFrom) / DAY_MS) + 1;
    if (span > 366) {
      return { error: 'Rentang tanggal maksimal 366 hari.' };
    }
    startDay = pFrom;
    endDay = pTo;
  }

  const days = Math.max(1, Math.round((endDay - startDay) / DAY_MS) + 1);
  return {
    preset,
    startMs: startDay,
    endMs: endDay + DAY_MS,
    fromYmd: formatProdYmd(startDay),
    toYmd: formatProdYmd(endDay),
    days,
  };
}

function matchesStaticFilters(
  row: RawSpkRow,
  f: SpkAnalyticsFilterInput,
  includeStatus: boolean,
  includeShift = true
): boolean {
  const grp = String(row.grup_equipment || '').trim();
  const eq = String(row.equipment || '').trim().toUpperCase();
  const sub = String(row.sub_equipment || '').trim().toUpperCase();
  const dept = String(row.departemen || '').trim().toUpperCase();
  const sh = String(row.shift || '').trim();
  const cond = String(row.kondisi_mesin_saat_lapor || '').trim().toUpperCase();
  const st = normalizeSpkStatus(row.status);
  const techs = splitTechnicians(row.teknisi);
  const isWaitingPart =
    st !== 'CLOSED' &&
    (st === 'PENDING PART' || String(row.apakah_menunggu_part || '').trim().toUpperCase() === 'Y');

  if (f.scope === 'UTILITY' && !isUtilityGroup(grp)) return false;
  if (f.scope === 'PRODUCTION' && isUtilityGroup(grp)) return false;
  if (f.machine && eq !== f.machine.trim().toUpperCase()) return false;
  if (includeStatus && f.status && f.status !== 'ALL' && st !== f.status) return false;
  if (f.department && dept !== f.department.trim().toUpperCase()) return false;
  if (f.equipmentGroup && grp.toUpperCase() !== f.equipmentGroup.trim().toUpperCase()) return false;
  if (f.subEquipment && sub !== f.subEquipment.trim().toUpperCase()) return false;
  if (includeShift && f.shift && f.shift !== 'ALL' && sh !== f.shift) return false;
  if (f.condition && f.condition !== 'ALL') {
    const cat = normalizeConditionCategory(cond);
    if (f.condition !== cat && cond !== f.condition.trim().toUpperCase()) return false;
  }
  if (f.assigned === 'ASSIGNED' && techs.length === 0) return false;
  if (f.assigned === 'UNASSIGNED' && techs.length > 0) return false;
  if (f.pendingPart === 'YES' && !isWaitingPart) return false;
  if (f.pendingPart === 'NO' && isWaitingPart) return false;
  if (f.technician) {
    const target = f.technician.trim().toLowerCase();
    if (!techs.some((t) => t.toLowerCase() === target)) return false;
  }

  return true;
}

function computeMergedDowntimeByMachine(
  rows: RawSpkRow[],
  lo: number,
  hi: number,
  shiftNum: 0 | 1 | 2 | 3 = 0
): { totalMs: number; byMachine: Map<string, { ms: number; tickets: Set<number> }> } {
  const groups = new Map<string, Stop[]>();
  const ticketSets = new Map<string, Set<number>>();

  for (const r of rows) {
    const stopIso = toIsoOrNull(r.stop_at);
    if (!stopIso) continue;
    const start = Date.parse(stopIso);
    const st = normalizeSpkStatus(r.status);
    const readyIso =
      toIsoOrNull(r.ready_at) ||
      (st === 'CLOSED'
        ? toIsoOrNull(r.selesai_perbaikan) || toIsoOrNull(r.closed_at)
        : null);
    if (st === 'CLOSED' && !readyIso) continue;
    const end = readyIso ? Date.parse(readyIso) : null;
    if (!Number.isFinite(start) || start > hi) continue;
    if (end !== null && (!Number.isFinite(end) || end < start)) continue;
    if (Math.min(end ?? hi, hi) <= Math.max(lo, start)) continue;

    const eq = String(r.equipment || '').trim().toUpperCase();
    if (!eq) continue;
    const list = groups.get(eq) ?? [];
    list.push({ machine: eq, start, end, ticket: String(r.no_spk), active: false });
    groups.set(eq, list);

    const tSet = ticketSets.get(eq) ?? new Set<number>();
    tSet.add(r.no_spk);
    ticketSets.set(eq, tSet);
  }

  const byMachine = new Map<string, { ms: number; tickets: Set<number> }>();
  let totalMs = 0;
  if (hi <= lo) return { totalMs, byMachine };

  const firstDay = shiftNum ? productionDay(lo) : 0;
  const lastDay = shiftNum ? productionDay(Math.max(lo, hi - 1)) : 0;
  const shiftOffset = shiftNum ? (shiftNum - 1) * 8 : 0;

  for (const [eq, stops] of groups) {
    stops.sort((a, b) => a.start - b.start);
    let ms = 0;
    if (!shiftNum) {
      ms = mergedDuration(stops, lo, hi);
    } else {
      for (let day = firstDay; day <= lastDay; day += DAY_MS) {
        const segStart = Math.max(lo, day + shiftOffset * HOUR_MS);
        const segEnd = Math.min(hi, day + (shiftOffset + 8) * HOUR_MS);
        if (segEnd > segStart) {
          ms += mergedDuration(stops, segStart, segEnd);
        }
      }
    }
    if (ms > 0) {
      totalMs += ms;
      byMachine.set(eq, { ms, tickets: ticketSets.get(eq) ?? new Set<number>() });
    }
  }
  return { totalMs, byMachine };
}

function weekKeyWib(ymd: string): string {
  const dt = new Date(`${ymd}T08:00:00+07:00`);
  const day = dt.getUTCDay();
  const diffToMon = (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - diffToMon);
  return dt.toISOString().slice(0, 10);
}

interface ParsedHistoryEntry {
  fromStatus: string | null;
  toStatus: 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED';
  changedAtMs: number;
}

/**
 * Hitung total durasi menunggu sparepart (menit) dari log transisi PENDING PART.
 * Mengembalikan null bila tiket tidak memiliki riwayat transisi PENDING PART.
 */
function computeWaitingPartMinutesFromHistory(
  entries: ParsedHistoryEntry[],
  nowMs: number,
  includeOngoing: boolean
): number | null {
  if (!entries.length) return null;
  let totalMs = 0;
  let pendingStart: number | null = null;
  let hadPendingInterval = false;

  for (const e of entries) {
    if (e.toStatus === 'PENDING PART') {
      if (pendingStart === null) pendingStart = e.changedAtMs;
    } else if (pendingStart !== null) {
      if (e.changedAtMs >= pendingStart) {
        totalMs += e.changedAtMs - pendingStart;
        hadPendingInterval = true;
      }
      pendingStart = null;
    }
  }

  if (pendingStart !== null && includeOngoing && nowMs >= pendingStart) {
    totalMs += nowMs - pendingStart;
    hadPendingInterval = true;
  }

  return hadPendingInterval ? Math.round(totalMs / 60000) : null;
}

/**
 * Rekonstruksi status SPK pada titik waktu `atMs` menggunakan `spk_status_history`
 * (valid untuk `atMs >= historySinceMs`).
 */
function resolveStatusAtTime(
  row: RawSpkRow,
  entries: ParsedHistoryEntry[],
  atMs: number
): 'OPEN' | 'IN PROGRESS' | 'PENDING PART' | 'CLOSED' {
  if (entries.length > 0) {
    let lastBefore: ParsedHistoryEntry | null = null;
    let firstAfter: ParsedHistoryEntry | null = null;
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
  // Tiket pre-migrasi tanpa log transisi sejak historySinceMs: statusnya tidak berubah sejak historySinceMs
  const closedIso = toIsoOrNull(row.closed_at);
  if (closedIso) {
    const cMs = Date.parse(closedIso);
    if (Number.isFinite(cMs)) return cMs <= atMs ? 'CLOSED' : 'OPEN';
  }
  return normalizeSpkStatus(row.status);
}

export function buildSpkAnalytics({
  allRows,
  technicians,
  statusHistory = [],
  filter,
  now,
  trackingStartedAtMs,
  canViewAllTechnicians,
  currentUserNickname,
  currentUserFullName,
}: {
  allRows: RawSpkRow[];
  technicians: RawTechRow[];
  statusHistory?: RawStatusHistoryRow[];
  filter: SpkAnalyticsFilterInput;
  now: number;
  trackingStartedAtMs: number;
  canViewAllTechnicians: boolean;
  currentUserNickname: string;
  currentUserFullName: string;
}) {
  const win = resolveSpkPeriodWindow(filter.period, filter.from, filter.to, now);
  if ('error' in win) {
    return { error: win.error };
  }

  // Indeks riwayat transisi status per id_spk (terurut waktu naik)
  const historyBySpk = new Map<number, ParsedHistoryEntry[]>();
  let historySinceMs: number | null = null;

  for (const h of statusHistory) {
    const iso = toIsoOrNull(h.changed_at);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) continue;
    if (historySinceMs === null || ms < historySinceMs) historySinceMs = ms;
    const list = historyBySpk.get(Number(h.id_spk)) ?? [];
    list.push({
      fromStatus: h.from_status ? String(h.from_status) : null,
      toStatus: normalizeSpkStatus(h.to_status),
      changedAtMs: ms,
    });
    historyBySpk.set(Number(h.id_spk), list);
  }
  for (const list of historyBySpk.values()) {
    list.sort((a, b) => a.changedAtMs - b.changedAtMs);
  }

  // Filter options
  const deptSet = new Set<string>();
  const groupSet = new Set<string>();
  const machineSet = new Set<string>();
  const subSet = new Set<string>();
  const techNameSet = new Set<string>();

  const targetGroupUpper = filter.equipmentGroup.trim().toUpperCase();
  const targetMachineUpper = filter.machine.trim().toUpperCase();

  for (const r of allRows) {
    const grpRaw = (r.grup_equipment || '').trim();
    const eqUpper = (r.equipment || '').trim().toUpperCase();
    const matchesScope =
      filter.scope === 'ALL'
        ? true
        : filter.scope === 'UTILITY'
          ? isUtilityGroup(grpRaw)
          : !isUtilityGroup(grpRaw);
    const matchesGroup = !targetGroupUpper || grpRaw.toUpperCase() === targetGroupUpper;
    const matchesMachine = !targetMachineUpper || eqUpper === targetMachineUpper;

    if (r.departemen?.trim()) deptSet.add(r.departemen.trim());
    if (matchesScope && grpRaw) groupSet.add(grpRaw);
    if (matchesScope && matchesGroup && eqUpper) machineSet.add(eqUpper);
    if (matchesScope && matchesGroup && matchesMachine && r.sub_equipment?.trim()) {
      subSet.add(r.sub_equipment.trim());
    }
    for (const t of splitTechnicians(r.teknisi)) techNameSet.add(t);
  }
  for (const t of technicians) {
    if (t.nama_panggilan?.trim()) techNameSet.add(t.nama_panggilan.trim());
  }

  const staticMatched = allRows.filter((r) => matchesStaticFilters(r, filter, true, true));
  const staticNoStatus = allRows.filter((r) => matchesStaticFilters(r, filter, false, true));
  const staticForDowntime = allRows.filter((r) => matchesStaticFilters(r, filter, true, false));
  const parsedShiftNum: 0 | 1 | 2 | 3 = filter.shift === '1' ? 1 : filter.shift === '2' ? 2 : filter.shift === '3' ? 3 : 0;

  const periodRows = staticMatched.filter((r) => {
    const evMs = getEventTimestampMs(r);
    return evMs !== null && evMs >= win.startMs && evMs < win.endMs;
  });

  const prevEndMs = win.startMs;
  const prevStartMs = prevEndMs - win.days * DAY_MS;
  const prevPeriodRows = staticMatched.filter((r) => {
    const evMs = getEventTimestampMs(r);
    return evMs !== null && evMs >= prevStartMs && evMs < prevEndMs;
  });

  // Primary KPI counts
  let openCount = 0;
  let inProgressCount = 0;
  let pendingPartCount = 0;
  let closedCount = 0;
  let unassignedInPeriod = 0;

  for (const r of periodRows) {
    const st = normalizeSpkStatus(r.status);
    if (st === 'CLOSED') closedCount += 1;
    else if (st === 'PENDING PART') pendingPartCount += 1;
    else if (st === 'IN PROGRESS') inProgressCount += 1;
    else openCount += 1;

    if (st !== 'CLOSED' && splitTechnicians(r.teknisi).length === 0) {
      unassignedInPeriod += 1;
    }
  }

  const totalSpk = periodRows.length;
  const openTotal = openCount + inProgressCount + pendingPartCount;
  const completionRatePct = totalSpk > 0 ? Number(((closedCount / totalSpk) * 100).toFixed(1)) : null;

  const prevTotal = prevPeriodRows.length;
  const prevClosed = prevPeriodRows.filter((r) => normalizeSpkStatus(r.status) === 'CLOSED').length;
  const prevOpenTotal = prevTotal - prevClosed;
  const prevCompletionRatePct =
    prevTotal > 0 ? Number(((prevClosed / prevTotal) * 100).toFixed(1)) : null;

  // Merged non-overlapping machine downtime (alokasi waktu aktual per shift, identik dengan Availability)
  const lo = Math.max(trackingStartedAtMs, win.startMs);
  const hi = Math.min(now, win.endMs);
  const downtimeCur = computeMergedDowntimeByMachine(staticForDowntime, lo, hi, parsedShiftNum);
  const totalDowntimeMin = hi > lo ? Math.round(downtimeCur.totalMs / 60000) : 0;
  const shiftDowntimeAllocation = {
    shift1Min: hi > lo ? Math.round(computeMergedDowntimeByMachine(staticForDowntime, lo, hi, 1).totalMs / 60000) : 0,
    shift2Min: hi > lo ? Math.round(computeMergedDowntimeByMachine(staticForDowntime, lo, hi, 2).totalMs / 60000) : 0,
    shift3Min: hi > lo ? Math.round(computeMergedDowntimeByMachine(staticForDowntime, lo, hi, 3).totalMs / 60000) : 0,
  };

  const prevLo = Math.max(trackingStartedAtMs, prevStartMs);
  const prevHi = Math.min(now, prevEndMs);
  const prevComparableDowntime = prevHi > prevLo && prevLo <= prevStartMs + DAY_MS;
  const downtimePrev = prevComparableDowntime
    ? computeMergedDowntimeByMachine(staticForDowntime, prevLo, prevHi, parsedShiftNum)
    : null;
  const prevTotalDowntimeMin = downtimePrev ? Math.round(downtimePrev.totalMs / 60000) : null;

  // Machine analysis across ALL filtered machines
  const spkCountByMachine = new Map<string, number>();
  for (const r of periodRows) {
    const eq = String(r.equipment || '').trim().toUpperCase();
    if (!eq) continue;
    spkCountByMachine.set(eq, (spkCountByMachine.get(eq) || 0) + 1);
  }
  const allMachineKeys = new Set<string>([
    ...spkCountByMachine.keys(),
    ...downtimeCur.byMachine.keys(),
  ]);

  const machineAnalysis = [...allMachineKeys].map((equipment) => {
    const dtEntry = downtimeCur.byMachine.get(equipment);
    const downtimeMin = dtEntry ? Math.round(dtEntry.ms / 60000) : 0;
    const spkCount = spkCountByMachine.get(equipment) || 0;
    const contributionPct =
      totalDowntimeMin > 0 ? Number(((downtimeMin / totalDowntimeMin) * 100).toFixed(1)) : 0;
    return {
      equipment,
      spkCount,
      downtimeMin,
      contributionPct,
    };
  });

  const topByDowntime = [...machineAnalysis]
    .filter((m) => m.downtimeMin > 0)
    .sort((a, b) => b.downtimeMin - a.downtimeMin || b.spkCount - a.spkCount)
    .slice(0, 5);

  const topByFrequency = [...machineAnalysis]
    .filter((m) => m.spkCount > 0)
    .sort((a, b) => b.spkCount - a.spkCount || b.downtimeMin - a.downtimeMin)
    .slice(0, 5);

  // Work Order Trend (Incoming, Completed via official closed_at fallback completion time, Historical Backlog via spk_status_history)
  const bucketMap = new Map<string, { incoming: number; completed: number; endMs: number }>();
  for (let dMs = win.startMs; dMs < win.endMs; dMs += DAY_MS) {
    const ymd = formatProdYmd(dMs);
    const key =
      filter.granularity === 'monthly'
        ? ymd.slice(0, 7)
        : filter.granularity === 'weekly'
          ? weekKeyWib(ymd)
          : ymd;
    const dayEnd = Math.min(dMs + DAY_MS - 1, now);
    const existing = bucketMap.get(key);
    if (!existing) {
      bucketMap.set(key, { incoming: 0, completed: 0, endMs: dayEnd });
    } else {
      existing.endMs = Math.max(existing.endMs, dayEnd);
    }
  }

  for (const r of periodRows) {
    const evMs = getEventTimestampMs(r);
    if (evMs === null) continue;
    const ymd = formatProdYmd(productionDay(evMs));
    const key =
      filter.granularity === 'monthly'
        ? ymd.slice(0, 7)
        : filter.granularity === 'weekly'
          ? weekKeyWib(ymd)
          : ymd;
    const b = bucketMap.get(key);
    if (b) b.incoming += 1;
  }

  for (const r of staticMatched) {
    if (normalizeSpkStatus(r.status) !== 'CLOSED') continue;
    const compIso =
      toIsoOrNull(r.closed_at) ||
      toIsoOrNull(r.selesai_pasang_part) ||
      toIsoOrNull(r.selesai_perbaikan) ||
      toIsoOrNull(r.ready_at);
    if (!compIso) continue;
    const compMs = Date.parse(compIso);
    if (!Number.isFinite(compMs) || compMs < win.startMs || compMs >= win.endMs) continue;
    const ymd = formatProdYmd(productionDay(compMs));
    const key =
      filter.granularity === 'monthly'
        ? ymd.slice(0, 7)
        : filter.granularity === 'weekly'
          ? weekKeyWib(ymd)
          : ymd;
    const b = bucketMap.get(key);
    if (b) b.completed += 1;
  }

  const sortedBuckets = [...bucketMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let hasAnyBacklogPoint = false;

  const trend = sortedBuckets.map(([bucket, val]) => {
    let backlogVal: number | null = null;
    if (historySinceMs !== null && val.endMs >= historySinceMs) {
      let openAtEnd = 0;
      for (const r of staticNoStatus) {
        const createdMs = getReportReceivedMs(r);
        if (createdMs === null || createdMs > val.endMs) continue;
        const stAtEnd = resolveStatusAtTime(r, historyBySpk.get(r.id_spk) ?? [], val.endMs);
        if (stAtEnd !== 'CLOSED') openAtEnd += 1;
      }
      backlogVal = openAtEnd;
      hasAnyBacklogPoint = true;
    }

    return {
      bucket,
      incoming: val.incoming,
      completed: val.completed,
      netChange: val.incoming - val.completed,
      backlog: backlogVal,
    };
  });

  // Backlog Aging (all currently open tickets, separating total age vs waiting-part time vs technician repair time)
  const outstandingAll = staticNoStatus
    .filter((r) => normalizeSpkStatus(r.status) !== 'CLOSED')
    .map((r) => {
      const refStart = getReportReceivedMs(r);
      const ageMin = refStart !== null && now >= refStart ? Math.round((now - refStart) / 60000) : null;
      const st = normalizeSpkStatus(r.status);
      const waitingPartMin = computeWaitingPartMinutesFromHistory(
        historyBySpk.get(r.id_spk) ?? [],
        now,
        true
      );
      const startIso = toIsoOrNull(r.start_perbaikan);
      const endIso = toIsoOrNull(r.selesai_perbaikan);
      const repairMin = startIso && endIso ? spanMinutes(startIso, endIso) : null;
      return { row: r, status: st, ageMin, waitingPartMin, repairMin };
    });

  const buildAgingBuckets = (
    items: Array<{
      row: RawSpkRow;
      status: string;
      ageMin: number | null;
      waitingPartMin: number | null;
      repairMin: number | null;
    }>
  ) => {
    const counts = { lt24: 0, h24to72: 0, h72to168: 0, gte168: 0 };
    let sumAgeMin = 0;
    let validAgeCount = 0;
    let sumWaitMin = 0;
    let validWaitCount = 0;
    let oldest: { no_spk: number; equipment: string; ageMin: number; status: string } | null = null;
    let unassignedCount = 0;
    let pendingPartOnly = 0;

    for (const it of items) {
      if (splitTechnicians(it.row.teknisi).length === 0) unassignedCount += 1;
      if (it.status === 'PENDING PART') pendingPartOnly += 1;
      if (it.waitingPartMin !== null) {
        sumWaitMin += it.waitingPartMin;
        validWaitCount += 1;
      }
      if (it.ageMin === null) continue;
      validAgeCount += 1;
      sumAgeMin += it.ageMin;
      const hrs = it.ageMin / 60;
      if (hrs < 24) counts.lt24 += 1;
      else if (hrs < 72) counts.h24to72 += 1;
      else if (hrs < 168) counts.h72to168 += 1;
      else counts.gte168 += 1;

      if (!oldest || it.ageMin > oldest.ageMin) {
        oldest = {
          no_spk: it.row.no_spk,
          equipment: String(it.row.equipment || '—'),
          ageMin: it.ageMin,
          status: it.status,
        };
      }
    }

    const total = items.length;
    const pct = (n: number) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);
    return {
      total,
      unassignedCount,
      pendingPartCount: pendingPartOnly,
      avgAgeMin: validAgeCount > 0 ? Math.round(sumAgeMin / validAgeCount) : null,
      avgWaitingPartMin: validWaitCount > 0 ? Math.round(sumWaitMin / validWaitCount) : null,
      oldest,
      buckets: [
        { key: 'LT_24H' as const, labelId: '< 24 jam', labelEn: '< 24 hours', count: counts.lt24, pct: pct(counts.lt24), tone: 'success' as const },
        { key: 'H24_72' as const, labelId: '24 – <72 jam', labelEn: '24 – <72 hours', count: counts.h24to72, pct: pct(counts.h24to72), tone: 'yellow' as const },
        { key: 'H72_168' as const, labelId: '72 – <168 jam', labelEn: '72 – <168 hours', count: counts.h72to168, pct: pct(counts.h72to168), tone: 'warning' as const },
        { key: 'GTE_168H' as const, labelId: '≥ 168 jam (7+ hari)', labelEn: '≥ 168 hours (7+ days)', count: counts.gte168, pct: pct(counts.gte168), tone: 'danger' as const },
      ],
    };
  };

  const backlogAging = {
    all: buildAgingBuckets(outstandingAll),
    open: buildAgingBuckets(outstandingAll.filter((x) => x.status === 'OPEN' || x.status === 'IN PROGRESS')),
    pendingPart: buildAgingBuckets(outstandingAll.filter((x) => x.status === 'PENDING PART')),
  };

  // Response, Repair, Waiting Part & Completion Time (strictly valid timestamps)
  let respSum = 0;
  let respValid = 0;
  let repairSum = 0;
  let repairValid = 0;
  let waitPartSum = 0;
  let waitPartValid = 0;
  let compSum = 0;
  let compValid = 0;

  for (const r of periodRows) {
    const startIso = toIsoOrNull(r.start_perbaikan);
    const endIso = toIsoOrNull(r.selesai_perbaikan);
    const recvIso = toIsoOrNull(r.timestamp_input);
    const closedIso = toIsoOrNull(r.closed_at);

    if (recvIso && startIso) {
      const diffMin = spanMinutes(recvIso, startIso);
      if (diffMin !== null && diffMin >= 0) {
        respSum += diffMin;
        respValid += 1;
      }
    }
    if (startIso && endIso) {
      const diffMin = spanMinutes(startIso, endIso);
      if (diffMin !== null && diffMin >= 0) {
        repairSum += diffMin;
        repairValid += 1;
      }
    }
    const waitMin = computeWaitingPartMinutesFromHistory(
      historyBySpk.get(r.id_spk) ?? [],
      now,
      false
    );
    if (waitMin !== null && waitMin >= 0) {
      waitPartSum += waitMin;
      waitPartValid += 1;
    }
    if (normalizeSpkStatus(r.status) === 'CLOSED' && recvIso && closedIso) {
      const diffMin = spanMinutes(recvIso, closedIso);
      if (diffMin !== null && diffMin >= 0) {
        compSum += diffMin;
        compValid += 1;
      }
    }
  }

  const performance = {
    avgResponseMin: respValid > 0 ? Math.round(respSum / respValid) : null,
    responseValidCount: respValid,
    avgRepairMin: repairValid > 0 ? Math.round(repairSum / repairValid) : null,
    repairValidCount: repairValid,
    avgWaitingPartMin: waitPartValid > 0 ? Math.round(waitPartSum / waitPartValid) : null,
    waitingPartValidCount: waitPartValid,
    avgCompletionMin: compValid > 0 ? Math.round(compSum / compValid) : null,
    completionValidCount: compValid,
  };

  // Technician Performance (multi-technician: 1 involvement per technician)
  const techMasterByKey = new Map<string, RawTechRow>();
  for (const t of technicians) {
    if (t.nama_panggilan) techMasterByKey.set(t.nama_panggilan.trim().toLowerCase(), t);
    if (t.nama_karyawan) techMasterByKey.set(t.nama_karyawan.trim().toLowerCase(), t);
  }

  const techAgg = new Map<
    string,
    {
      name: string;
      section: string;
      assigned: number;
      individualCount: number;
      teamCount: number;
      completed: number;
      inProgress: number;
      pendingPart: number;
      open: number;
      respSum: number;
      respCount: number;
      repairSum: number;
      repairCount: number;
      machines: Set<string>;
    }
  >();

  const selfTargets = new Set(
    [currentUserNickname, currentUserFullName]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  for (const r of periodRows) {
    const names = splitTechnicians(r.teknisi);
    if (names.length === 0) continue;
    const isTeam = names.length > 1;
    const st = normalizeSpkStatus(r.status);
    const recvIso = toIsoOrNull(r.timestamp_input);
    const startIso = toIsoOrNull(r.start_perbaikan);
    const endIso = toIsoOrNull(r.selesai_perbaikan);
    const respMin = recvIso && startIso ? spanMinutes(recvIso, startIso) : null;
    const repMin = startIso && endIso ? spanMinutes(startIso, endIso) : null;

    const seenInTicket = new Set<string>();
    for (const rawName of names) {
      const key = rawName.toLowerCase();
      const master = techMasterByKey.get(key);
      const canonical = master ? master.nama_panggilan.trim() : rawName;
      const canonKey = canonical.toLowerCase();
      if (seenInTicket.has(canonKey)) continue;
      seenInTicket.add(canonKey);

      if (
        !canViewAllTechnicians &&
        !selfTargets.has(canonKey) &&
        !(master && selfTargets.has(master.nama_karyawan.trim().toLowerCase()))
      ) {
        continue;
      }

      const entry = techAgg.get(canonKey) ?? {
        name: canonical,
        section: master?.seksi_line?.trim() || 'Maintenance',
        assigned: 0,
        individualCount: 0,
        teamCount: 0,
        completed: 0,
        inProgress: 0,
        pendingPart: 0,
        open: 0,
        respSum: 0,
        respCount: 0,
        repairSum: 0,
        repairCount: 0,
        machines: new Set<string>(),
      };

      entry.assigned += 1;
      if (isTeam) entry.teamCount += 1;
      else entry.individualCount += 1;
      if (st === 'CLOSED') entry.completed += 1;
      else if (st === 'IN PROGRESS') entry.inProgress += 1;
      else if (st === 'PENDING PART') entry.pendingPart += 1;
      else entry.open += 1;

      if (respMin !== null && respMin >= 0) {
        entry.respSum += respMin;
        entry.respCount += 1;
      }
      if (repMin !== null && repMin >= 0) {
        entry.repairSum += repMin;
        entry.repairCount += 1;
      }
      if (r.equipment?.trim()) entry.machines.add(r.equipment.trim().toUpperCase());
      techAgg.set(canonKey, entry);
    }
  }

  const technicianPerformance = [...techAgg.values()]
    .map((e) => ({
      name: e.name,
      section: e.section,
      assigned: e.assigned,
      individualCount: e.individualCount,
      teamCount: e.teamCount,
      completed: e.completed,
      inProgress: e.inProgress,
      pendingPart: e.pendingPart,
      open: e.open,
      completionRatePct: e.assigned > 0 ? Number(((e.completed / e.assigned) * 100).toFixed(1)) : 0,
      avgResponseMin: e.respCount > 0 ? Math.round(e.respSum / e.respCount) : null,
      avgRepairMin: e.repairCount > 0 ? Math.round(e.repairSum / e.repairCount) : null,
      machinesCount: e.machines.size,
      machines: [...e.machines].slice(0, 12),
    }))
    .sort((a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name, 'id'));

  // Repeat Breakdown Analysis (equipment + sub_equipment + failure_category if available)
  const repeatStartMs = productionDay(now) - (filter.repeatDays - 1) * DAY_MS;
  const repeatGroups = new Map<
    string,
    {
      machine: string;
      subEquipment: string;
      failureCategory: string;
      events: RawSpkRow[];
    }
  >();

  for (const r of staticNoStatus) {
    if (normalizeConditionCategory(r.kondisi_mesin_saat_lapor) === 'MODIFICATION') continue;
    const evMs = getEventTimestampMs(r);
    if (evMs === null || evMs < repeatStartMs || evMs > now) continue;
    const eq = String(r.equipment || '').trim().toUpperCase();
    const sub = String(r.sub_equipment || 'UMUM').trim().toUpperCase() || 'UMUM';
    if (!eq) continue;
    const rawCat = String(r.failure_category || '').trim();
    const catLabel = rawCat || 'Potential Repeat Breakdown';
    const key = `${eq}||${sub}||${rawCat ? rawCat.toUpperCase() : '__POTENTIAL__'}`;
    const grp = repeatGroups.get(key) ?? {
      machine: eq,
      subEquipment: sub,
      failureCategory: catLabel,
      events: [],
    };
    grp.events.push(r);
    repeatGroups.set(key, grp);
  }

  const repeatBreakdowns = [...repeatGroups.values()]
    .filter((g) => g.events.length >= 2)
    .map((g) => {
      const sorted = [...g.events].sort(
        (a, b) => (getEventTimestampMs(b) ?? 0) - (getEventTimestampMs(a) ?? 0)
      );
      const dtMerged = computeMergedDowntimeByMachine(sorted, repeatStartMs, now);
      const lastEvMs = getEventTimestampMs(sorted[0]);
      return {
        machine: g.machine,
        subEquipment: g.subEquipment,
        failureCategory: g.failureCategory,
        breakdownCount: sorted.length,
        repeatCount: sorted.length - 1,
        totalDowntimeMin: Math.round(dtMerged.totalMs / 60000),
        lastBreakdownAt: lastEvMs ? new Date(lastEvMs).toISOString() : null,
        history: sorted.slice(0, 15).map((s) => ({
          id_spk: s.id_spk,
          no_spk: s.no_spk,
          tanggal: extractDateYmd(s.tanggal),
          jam_kejadian: s.jam_kejadian || '',
          masalah: s.masalah || '—',
          action: s.action || '—',
          root_cause: s.root_cause || '—',
          failure_category: s.failure_category || null,
          sparepart_dipakai: s.sparepart_dipakai || '—',
          teknisi: s.teknisi || null,
          status: normalizeSpkStatus(s.status),
          downtimeMin: safeDowntimeMinutes(s, now),
        })),
      };
    })
    .sort((a, b) => b.breakdownCount - a.breakdownCount || b.totalDowntimeMin - a.totalDowntimeMin)
    .slice(0, 20);

  // Dynamic Maintenance Insights
  const insights: Array<{
    id: string;
    tone: 'danger' | 'warning' | 'info';
    textId: string;
    textEn: string;
    actionType: 'MACHINE' | 'UNASSIGNED' | 'GT_7D' | 'PENDING_PART' | 'REPEAT';
    target?: string;
  }> = [];

  if (topByDowntime[0] && totalDowntimeMin > 0) {
    const m = topByDowntime[0];
    insights.push({
      id: 'top-downtime',
      tone: m.contributionPct >= 30 ? 'danger' : 'info',
      textId: `${m.equipment} menyumbang ${m.contributionPct.toFixed(1).replace('.', ',')}% total downtime (${m.spkCount} SPK).`,
      textEn: `${m.equipment} contributes ${m.contributionPct.toFixed(1)}% of total downtime (${m.spkCount} WOs).`,
      actionType: 'MACHINE',
      target: m.equipment,
    });
  }
  if (backlogAging.all.unassignedCount > 0) {
    insights.push({
      id: 'unassigned',
      tone: 'danger',
      textId: `${backlogAging.all.unassignedCount} SPK aktif belum memiliki PIC teknisi.`,
      textEn: `${backlogAging.all.unassignedCount} active work orders have no assigned technician.`,
      actionType: 'UNASSIGNED',
    });
  }
  if (backlogAging.all.buckets[3].count > 0) {
    insights.push({
      id: 'aging-7d',
      tone: 'warning',
      textId: `${backlogAging.all.buckets[3].count} SPK backlog telah terbuka lebih dari 7 hari.`,
      textEn: `${backlogAging.all.buckets[3].count} backlog work orders have been open for more than 7 days.`,
      actionType: 'GT_7D',
    });
  }
  if (backlogAging.all.pendingPartCount > 0) {
    insights.push({
      id: 'pending-part',
      tone: 'info',
      textId: `${backlogAging.all.pendingPartCount} SPK masih berstatus Pending Sparepart.`,
      textEn: `${backlogAging.all.pendingPartCount} work orders are still waiting for spareparts.`,
      actionType: 'PENDING_PART',
    });
  }
  if (repeatBreakdowns.length > 0) {
    const topRep = repeatBreakdowns[0];
    insights.push({
      id: 'repeat',
      tone: 'warning',
      textId: `Terdeteksi ${repeatBreakdowns.length} potensi repeat breakdown (${filter.repeatDays} hari), tertinggi: ${topRep.machine} — ${topRep.subEquipment} (${topRep.breakdownCount}x).`,
      textEn: `${repeatBreakdowns.length} potential repeat breakdowns detected (${filter.repeatDays}d), highest: ${topRep.machine} — ${topRep.subEquipment} (${topRep.breakdownCount}x).`,
      actionType: 'REPEAT',
      target: topRep.machine,
    });
  }

  // Detail Table Rows
  const baseTableSource =
    filter.quickFilter === 'GT_7D'
      ? outstandingAll
          .filter((x) => x.ageMin !== null && x.ageMin >= 168 * 60)
          .map((x) => x.row)
      : periodRows;

  const qSearch = filter.search.trim().toLowerCase();
  const detailEnriched = baseTableSource
    .map((r) => {
      const st = normalizeSpkStatus(r.status);
      const dtMin = safeDowntimeMinutes(r, now);
      const recvMs = getReportReceivedMs(r);
      const agingMin =
        st !== 'CLOSED' && recvMs !== null && now >= recvMs
          ? Math.round((now - recvMs) / 60000)
          : null;
      const techs = splitTechnicians(r.teknisi);
      return {
        id_spk: r.id_spk,
        no_spk: r.no_spk,
        tanggal: extractDateYmd(r.tanggal),
        jam_kejadian: r.jam_kejadian || '',
        reportAtIso: recvMs ? new Date(recvMs).toISOString() : null,
        departemen: r.departemen || '—',
        shift: r.shift || '—',
        requester: r.requester || '—',
        grup_equipment: r.grup_equipment || '—',
        equipment: String(r.equipment || '—'),
        sub_equipment: r.sub_equipment || '—',
        kondisi_mesin_saat_lapor: r.kondisi_mesin_saat_lapor || '—',
        conditionCategory: normalizeConditionCategory(r.kondisi_mesin_saat_lapor),
        masalah: r.masalah || '—',
        action: r.action || '—',
        failure_category: r.failure_category || '—',
        root_cause: r.root_cause || '—',
        sparepart_dipakai: r.sparepart_dipakai || '—',
        teknisi: r.teknisi || null,
        hasPic: techs.length > 0,
        status: st,
        isPendingPart:
          st !== 'CLOSED' &&
          (st === 'PENDING PART' || String(r.apakah_menunggu_part || '').trim().toUpperCase() === 'Y'),
        downtimeMin: dtMin,
        agingMin,
        start_perbaikan: toIsoOrNull(r.start_perbaikan),
        selesai_perbaikan: toIsoOrNull(r.selesai_perbaikan),
        closed_at: toIsoOrNull(r.closed_at),
        stop_at: toIsoOrNull(r.stop_at),
        ready_at: toIsoOrNull(r.ready_at),
      };
    })
    .filter((row) => {
      if (filter.quickFilter === 'OPEN' && row.status !== 'OPEN') return false;
      if (filter.quickFilter === 'IN_PROGRESS' && row.status !== 'IN PROGRESS') return false;
      if (filter.quickFilter === 'PENDING_PART' && row.status !== 'PENDING PART') return false;
      if (filter.quickFilter === 'CLOSED' && row.status !== 'CLOSED') return false;
      if (filter.quickFilter === 'UNASSIGNED' && (row.hasPic || row.status === 'CLOSED')) return false;

      if (qSearch) {
        const hay = `${row.no_spk} ${row.equipment} ${row.sub_equipment} ${row.masalah} ${row.teknisi || ''} ${row.departemen} ${row.failure_category} ${row.root_cause}`.toLowerCase();
        if (!hay.includes(qSearch)) return false;
      }
      return true;
    });

  const numSort = (v: number | null, dir: 'asc' | 'desc') =>
    v !== null && Number.isFinite(v)
      ? v
      : dir === 'asc'
        ? Number.POSITIVE_INFINITY
        : Number.NEGATIVE_INFINITY;

  detailEnriched.sort((a, b) => {
    let cmp = 0;
    if (filter.sortKey === 'no_spk') cmp = a.no_spk - b.no_spk;
    else if (filter.sortKey === 'report_at') {
      cmp = (a.reportAtIso ? Date.parse(a.reportAtIso) : 0) - (b.reportAtIso ? Date.parse(b.reportAtIso) : 0);
    } else if (filter.sortKey === 'equipment') cmp = a.equipment.localeCompare(b.equipment, 'id');
    else if (filter.sortKey === 'status') cmp = a.status.localeCompare(b.status, 'id');
    else if (filter.sortKey === 'downtime') {
      cmp = numSort(a.downtimeMin, filter.sortDir) - numSort(b.downtimeMin, filter.sortDir);
    } else if (filter.sortKey === 'aging') {
      cmp = numSort(a.agingMin, filter.sortDir) - numSort(b.agingMin, filter.sortDir);
    }
    return filter.sortDir === 'asc' ? cmp : -cmp;
  });

  const totalDetailRows = detailEnriched.length;
  const totalPages = Math.max(1, Math.ceil(totalDetailRows / filter.pageSize));
  const safePage = Math.min(Math.max(1, filter.page), totalPages);
  const startIdx = (safePage - 1) * filter.pageSize;
  const pagedRows = detailEnriched.slice(startIdx, startIdx + filter.pageSize);

  return {
    period: {
      preset: win.preset,
      from: win.fromYmd,
      to: win.toYmd,
      days: win.days,
      productionDayStart: '08:00 WIB',
      asOfIso: new Date(now).toISOString(),
    },
    summary: {
      total: totalSpk,
      openTotal,
      open: openCount,
      inProgress: inProgressCount,
      pendingPart: pendingPartCount,
      closed: closedCount,
      unassignedInPeriod,
      completionRatePct,
      totalDowntimeMin,
      shiftDowntimeAllocation,
      downtimeShiftMode: parsedShiftNum === 0 ? ("ALL_SHIFTS" as const) : ("ACTUAL_SHIFT_SLICE" as const),
    },
    previousPeriod: {
      from: formatProdYmd(prevStartMs),
      to: formatProdYmd(prevEndMs - DAY_MS),
      comparable: prevTotal > 0,
      total: prevTotal > 0 ? prevTotal : null,
      openTotal: prevTotal > 0 ? prevOpenTotal : null,
      closed: prevTotal > 0 ? prevClosed : null,
      completionRatePct: prevCompletionRatePct,
      totalDowntimeMin: prevTotalDowntimeMin,
    },
    statusDistribution: [
      { key: 'CLOSED' as const, labelId: 'Selesai', labelEn: 'Closed', count: closedCount, pct: totalSpk > 0 ? Number(((closedCount / totalSpk) * 100).toFixed(1)) : 0 },
      { key: 'OPEN' as const, labelId: 'Open', labelEn: 'Open', count: openCount, pct: totalSpk > 0 ? Number(((openCount / totalSpk) * 100).toFixed(1)) : 0 },
      { key: 'IN PROGRESS' as const, labelId: 'In Progress', labelEn: 'In Progress', count: inProgressCount, pct: totalSpk > 0 ? Number(((inProgressCount / totalSpk) * 100).toFixed(1)) : 0 },
      { key: 'PENDING PART' as const, labelId: 'Pending Part', labelEn: 'Pending Part', count: pendingPartCount, pct: totalSpk > 0 ? Number(((pendingPartCount / totalSpk) * 100).toFixed(1)) : 0 },
    ],
    topMachines: {
      byDowntime: topByDowntime,
      byFrequency: topByFrequency,
      all: machineAnalysis,
    },
    trend: {
      granularity: filter.granularity,
      points: trend,
      backlogAvailable: hasAnyBacklogPoint,
      historySinceIso: historySinceMs ? new Date(historySinceMs).toISOString() : null,
      backlogNoteId: hasAnyBacklogPoint
        ? 'Backlog historis direkonstruksi presisi dari spk_status_history mulai sejak pelacakan riwayat aktif.'
        : 'Pelacakan riwayat status (spk_status_history) sudah aktif dan akan menampilkan garis backlog historis otomatis mulai dari perubahan status berikutnya.',
      backlogNoteEn: hasAnyBacklogPoint
        ? 'Historical backlog is reconstructed accurately from spk_status_history starting from the first logged transition.'
        : 'Status transition tracking (spk_status_history) is active and will plot historical backlog automatically from upcoming status changes.',
    },
    backlogAging,
    performance,
    technicianPerformance,
    repeatBreakdowns: {
      windowDays: filter.repeatDays,
      rows: repeatBreakdowns,
    },
    insights: insights.slice(0, 5),
    details: {
      rows: pagedRows,
      allFilteredRows: detailEnriched,
      pagination: {
        page: safePage,
        pageSize: filter.pageSize,
        totalRows: totalDetailRows,
        totalPages,
      },
    },
    filterOptions: {
      departments: [...deptSet].sort((a, b) => a.localeCompare(b, 'id')),
      equipmentGroups: [...groupSet].sort((a, b) => a.localeCompare(b, 'id')),
      machines: [...machineSet].sort((a, b) => a.localeCompare(b, 'id')),
      subEquipments: [...subSet].sort((a, b) => a.localeCompare(b, 'id')),
      technicians: [...techNameSet].sort((a, b) => a.localeCompare(b, 'id')),
      sections: [...new Set(technicians.map((t) => t.seksi_line?.trim() || 'Maintenance'))].sort((a, b) =>
        a.localeCompare(b, 'id')
      ),
    },
    meta: {
      canViewAllTechnicians,
    },
  };
}
