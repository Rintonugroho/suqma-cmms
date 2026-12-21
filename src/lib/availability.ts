export type Stop = {
  machine: string;
  start: number;
  end: number | null;
  ticket: string;
  active: boolean;
  description?: string | null;
  subEquipment?: string | null;
  pic?: string | null;
};

export type TrendPoint = {
  day: string;
  value: number | null;
  downMs: number;
  availableMs: number;
  breakdownCount: number;
  machineCount: number;
};

export type RunningStopItem = {
  machine: string;
  start: number;
  tickets: string[];
  description: string | null;
  subEquipment: string | null;
  pic: string | null;
};

export type MachinePeriodMetric = {
  machine: string;
  availableMs: number;
  downMs: number;
  availabilityPct: number | null;
  breakdownCount: number;
  mttrMs: number | null;
  mtbfMs: number | null;
};

export const HOUR_MS = 3600000;
export const DAY_MS = 24 * HOUR_MS;

export const wibDay = (stamp: number) =>
  Math.floor((stamp + 7 * HOUR_MS) / DAY_MS) * DAY_MS - 7 * HOUR_MS;

export const productionDay = (stamp: number) =>
  wibDay(stamp - 8 * HOUR_MS) + 8 * HOUR_MS;

export function formatProdYmd(dayStartMs: number): string {
  return new Date(dayStartMs + 7 * HOUR_MS).toISOString().slice(0, 10);
}

export function parseProdYmd(ymd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const ms = Date.parse(`${ymd}T08:00:00+07:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function mergedDuration(stops: Stop[], from: number, to: number) {
  let cursor = from;
  let duration = 0;
  for (const stop of stops) {
    // Sorted by start time.
    const start = Math.max(cursor, stop.start);
    const end = Math.min(to, stop.end ?? to);
    if (end > start) {
      duration += end - start;
      cursor = end;
    }
  }
  return duration;
}

export interface ReportRangeParams {
  machines: string[];
  events: Stop[];
  kpiStartDay: number;
  kpiEndDay: number;
  trendStartDay?: number;
  now: number;
  since: number;
  shift: number;
  machineSince?: Record<string, number>;
}

/**
 * Mesin perhitungan Availability, Downtime, MTTR, MTBF, tren harian,
 * serta metrik per-mesin berbasis hari produksi (08.00 WIB, 24 jam).
 */
export function reportRange({
  machines,
  events,
  kpiStartDay,
  kpiEndDay,
  trendStartDay,
  now,
  since,
  shift,
  machineSince,
}: ReportRangeParams) {
  const uniqueMachines = [...new Set(machines)];
  const groups = new Map(uniqueMachines.map((m) => [m, [] as Stop[]]));
  for (const e of [...events].sort((a, b) => a.start - b.start)) {
    groups.get(e.machine)?.push(e);
  }

  const startLoopDay =
    typeof trendStartDay === 'number' ? Math.min(trendStartDay, kpiStartDay) : kpiStartDay;
  const totalLoopDays = Math.max(1, Math.round((kpiEndDay - startLoopDay) / DAY_MS) + 1);

  const ranking = new Map(uniqueMachines.map((m) => [m, 0]));
  const machineAvailable = new Map(uniqueMachines.map((m) => [m, 0]));
  const machineTickets = new Map(uniqueMachines.map((m) => [m, new Set<string>()]));
  const periodTickets = new Set<string>();
  const trend: TrendPoint[] = [];

  let available = 0;
  let down = 0;

  for (let idx = 0; idx < totalLoopDays; idx++) {
    const day = startLoopDay + idx * DAY_MS;
    const inKpiWindow = day >= kpiStartDay && day <= kpiEndDay;
    const offset = (shift - 1) * 8;
    const ranges = shift ? [[offset, offset + 8]] : [[0, 24]];

    let possible = 0;
    let loss = 0;
    const dayMachines = new Set<string>();
    const dayTickets = new Set<string>();

    for (const [a, b] of ranges) {
      const rangeStart = day + a * HOUR_MS;
      const to = Math.min(day + b * HOUR_MS, now);
      for (const [machine, stops] of groups) {
        const mSince = Math.max(since, machineSince?.[machine] ?? since);
        const from = Math.max(rangeStart, mSince);
        if (to <= from) continue;

        const span = to - from;
        possible += span;
        dayMachines.add(machine);

        const duration = mergedDuration(stops, from, to);
        loss += duration;

        if (inKpiWindow) {
          machineAvailable.set(machine, (machineAvailable.get(machine) || 0) + span);
          ranking.set(machine, (ranking.get(machine) || 0) + duration);
        }

        for (const stop of stops) {
          const sStart = Math.max(from, stop.start);
          const sEnd = Math.min(to, stop.end ?? to);
          if (sEnd > sStart) {
            const ticketKey = `${machine}|${stop.ticket}|${stop.start}`;
            dayTickets.add(ticketKey);
            if (inKpiWindow) {
              periodTickets.add(ticketKey);
              machineTickets.get(machine)?.add(ticketKey);
            }
          }
        }
      }
    }

    if (inKpiWindow) {
      available += possible;
      down += loss;
    }

    trend.push({
      day: formatProdYmd(day),
      value: possible ? 100 * (1 - loss / possible) : null,
      downMs: loss,
      availableMs: possible,
      breakdownCount: dayTickets.size,
      machineCount: dayMachines.size,
    });
  }

  // Mesin sedang berhenti saat ini, diurutkan dari durasi stop terlama (start paling awal)
  const runningStops: RunningStopItem[] = [...groups]
    .flatMap(([machine, stops]) => {
      const mSince = Math.max(since, machineSince?.[machine] ?? since);
      if (now < mSince) return [];
      const current = stops.filter(
        (e) => (e.end === null || e.end > now) && e.start <= now
      );
      if (!current.length) return [];
      const primary = current[0];
      return [
        {
          machine,
          start: primary.start,
          tickets: current.map((e) => e.ticket),
          description: primary.description ?? null,
          subEquipment: primary.subEquipment ?? null,
          pic: primary.pic ?? null,
        },
      ];
    })
    .sort((a, b) => a.start - b.start);

  const failureCount = periodTickets.size;
  const uptimeMs = Math.max(0, available - down);
  const mttrMs = failureCount > 0 ? Math.round(down / failureCount) : null;
  const mtbfMs = failureCount > 0 ? Math.round(uptimeMs / failureCount) : null;

  const machineMetrics: MachinePeriodMetric[] = uniqueMachines.map((machine) => {
    const mAvail = machineAvailable.get(machine) || 0;
    const mDown = ranking.get(machine) || 0;
    const mFailures = machineTickets.get(machine)?.size || 0;
    const mUptime = Math.max(0, mAvail - mDown);
    return {
      machine,
      availableMs: mAvail,
      downMs: mDown,
      availabilityPct: mAvail > 0 ? 100 * (1 - mDown / mAvail) : null,
      breakdownCount: mFailures,
      mttrMs: mFailures > 0 ? Math.round(mDown / mFailures) : null,
      mtbfMs: mFailures > 0 ? Math.round(mUptime / mFailures) : null,
    };
  });

  const validTrendDays = trend.filter((t) => t.value !== null);
  const dataAvailable =
    validTrendDays.length > 0
      ? {
          from: validTrendDays[0].day,
          to: validTrendDays[validTrendDays.length - 1].day,
        }
      : null;

  return {
    percent: available ? 100 * (1 - down / available) : null,
    down,
    availableMs: available,
    failureCount,
    mttrMs,
    mtbfMs,
    trend,
    dataAvailable,
    ranking: [...ranking]
      .filter(([, ms]) => ms > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    machineMetrics,
    runningStops,
    active: events.filter((e) => {
      if (!groups.has(e.machine)) return false;
      const mSince = Math.max(since, machineSince?.[e.machine] ?? since);
      return now >= mSince && e.start <= now && e.active;
    }).length,
    now,
    since,
  };
}

/**
 * Wrapper backward-compatible untuk seluruh caller existing (mis. /api/reports?type=overview).
 */
export function report(
  machines: string[],
  events: Stop[],
  days: number,
  now: number,
  since: number,
  shift: number,
  machineSince?: Record<string, number>
) {
  const today = productionDay(now);
  const kpiStartDay = today - (days - 1) * DAY_MS;
  const trendStartDay = today - (Math.max(7, days) - 1) * DAY_MS;

  return reportRange({
    machines,
    events,
    kpiStartDay,
    kpiEndDay: today,
    trendStartDay,
    now,
    since,
    shift,
    machineSince,
  });
}
