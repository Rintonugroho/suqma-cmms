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

export type MergedEpisode = {
  start: number;
  end: number;
  recovered: boolean;
  tickets: string[];
};

export type MachinePeriodMetric = {
  machine: string;
  availableMs: number;
  downMs: number;
  resolvedDownMs: number;
  activeDownMs: number;
  availabilityPct: number | null;
  breakdownCount: number;
  resolvedBreakdownCount: number;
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
  if (!Number.isFinite(ms)) return null;
  return formatProdYmd(ms) === ymd ? ms : null;
}

/** Gabungkan interval stop tumpang tindih pada mesin yang sama menjadi episode gangguan fisik. */
export function mergeMachineEpisodes(stops: Stop[], now: number): MergedEpisode[] {
  const valid = [...stops]
    .filter((st) => Number.isFinite(st.start) && st.start <= now && (st.end === null || st.end > st.start))
    .sort((a, b) => a.start - b.start);
  const episodes: MergedEpisode[] = [];
  let cur: MergedEpisode | null = null;
  for (const st of valid) {
    const ongoing = st.end === null || st.end > now;
    const sEnd = ongoing ? now : (st.end as number);
    if (!cur) {
      cur = { start: st.start, end: sEnd, recovered: !ongoing, tickets: [st.ticket] };
      continue;
    }
    if (st.start <= cur.end) {
      if (ongoing) {
        cur.recovered = false;
        cur.end = now;
      } else if (sEnd > cur.end) {
        cur.end = sEnd;
      }
      if (!cur.tickets.includes(st.ticket)) cur.tickets.push(st.ticket);
    } else {
      episodes.push(cur);
      cur = { start: st.start, end: sEnd, recovered: !ongoing, tickets: [st.ticket] };
    }
  }
  if (cur) episodes.push(cur);
  return episodes.filter((ep) => ep.end > ep.start || !ep.recovered);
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

  const machineEpisodes = new Map(
    uniqueMachines.map((m) => [m, mergeMachineEpisodes(groups.get(m) || [], now)])
  );

  const ranking = new Map(uniqueMachines.map((m) => [m, 0]));
  const machineResolvedDown = new Map(uniqueMachines.map((m) => [m, 0]));
  const machineActiveDown = new Map(uniqueMachines.map((m) => [m, 0]));
  const machineAvailable = new Map(uniqueMachines.map((m) => [m, 0]));
  const machinePeriodEpisodes = new Map(uniqueMachines.map((m) => [m, new Set<number>()]));
  const machineResolvedEpisodes = new Map(uniqueMachines.map((m) => [m, new Set<number>()]));
  const periodEpisodes = new Set<string>();
  const periodResolvedEpisodes = new Set<string>();
  const periodActiveEpisodes = new Set<string>();
  const trend: TrendPoint[] = [];

  let available = 0;
  let down = 0;
  let resolvedDownMs = 0;
  let activeDownMs = 0;

  for (let idx = 0; idx < totalLoopDays; idx++) {
    const day = startLoopDay + idx * DAY_MS;
    const inKpiWindow = day >= kpiStartDay && day <= kpiEndDay;
    const offset = (shift - 1) * 8;
    const ranges = shift ? [[offset, offset + 8]] : [[0, 24]];

    let possible = 0;
    let loss = 0;
    let dayResolvedLoss = 0;
    let dayActiveLoss = 0;
    const dayMachines = new Set<string>();
    const dayEpisodes = new Set<string>();

    for (const [a, b] of ranges) {
      const rangeStart = day + a * HOUR_MS;
      const to = Math.min(day + b * HOUR_MS, now);
      for (const machine of uniqueMachines) {
        const mSince = Math.max(since, machineSince?.[machine] ?? since);
        const from = Math.max(rangeStart, mSince);
        if (to <= from) continue;

        const span = to - from;
        possible += span;
        dayMachines.add(machine);

        const episodes = machineEpisodes.get(machine) || [];
        let mRangeResolved = 0;
        let mRangeActive = 0;
        for (let epIdx = 0; epIdx < episodes.length; epIdx++) {
          const ep = episodes[epIdx];
          const ovStart = Math.max(from, ep.start);
          const ovEnd = Math.min(to, ep.end);
          if (ovEnd > ovStart) {
            const ov = ovEnd - ovStart;
            const epKey = `${machine}#${epIdx}`;
            dayEpisodes.add(epKey);
            if (ep.recovered) mRangeResolved += ov;
            else mRangeActive += ov;
            if (inKpiWindow) {
              periodEpisodes.add(epKey);
              machinePeriodEpisodes.get(machine)?.add(epKey ? epIdx : epIdx);
              if (ep.recovered) {
                periodResolvedEpisodes.add(epKey);
                machineResolvedEpisodes.get(machine)?.add(epIdx);
              } else {
                periodActiveEpisodes.add(epKey);
              }
            }
          }
        }

        const duration = mRangeResolved + mRangeActive;
        loss += duration;
        dayResolvedLoss += mRangeResolved;
        dayActiveLoss += mRangeActive;

        if (inKpiWindow) {
          machineAvailable.set(machine, (machineAvailable.get(machine) || 0) + span);
          ranking.set(machine, (ranking.get(machine) || 0) + duration);
          machineResolvedDown.set(machine, (machineResolvedDown.get(machine) || 0) + mRangeResolved);
          machineActiveDown.set(machine, (machineActiveDown.get(machine) || 0) + mRangeActive);
        }
      }
    }

    if (inKpiWindow) {
      available += possible;
      down += loss;
      resolvedDownMs += dayResolvedLoss;
      activeDownMs += dayActiveLoss;
    }

    trend.push({
      day: formatProdYmd(day),
      value: possible ? 100 * (1 - loss / possible) : null,
      downMs: loss,
      availableMs: possible,
      breakdownCount: dayEpisodes.size,
      machineCount: dayMachines.size,
    });
  }

  // Mesin sedang berhenti saat ini, diurutkan dari durasi stop terlama (start paling awal)
  const runningStops: RunningStopItem[] = [...groups]
    .flatMap(([machine, stops]) => {
      const mSince = Math.max(since, machineSince?.[machine] ?? since);
      if (now < mSince) return [];
      const current = stops.filter((e) => (e.end === null || e.end > now) && e.start <= now);
      if (!current.length) return [];
      const primary = current[0];
      return [{
        machine,
        start: primary.start,
        tickets: current.map((e) => e.ticket),
        description: primary.description ?? null,
        subEquipment: primary.subEquipment ?? null,
        pic: primary.pic ?? null,
      }];
    })
    .sort((a, b) => a.start - b.start);

  const failureCount = periodEpisodes.size;
  const resolvedFailureCount = periodResolvedEpisodes.size;
  const activeFailureCount = periodActiveEpisodes.size;
  const uptimeMs = Math.max(0, available - down);
  let resolvedEpisodeTotalMs = 0;
  for (const epKey of periodResolvedEpisodes) {
    const sepIdx = epKey.lastIndexOf('#');
    const mName = epKey.slice(0, sepIdx);
    const epIdx = Number(epKey.slice(sepIdx + 1));
    const ep = machineEpisodes.get(mName)?.[epIdx];
    if (ep) resolvedEpisodeTotalMs += Math.max(0, ep.end - ep.start);
  }
  const mttrMs =
    resolvedFailureCount > 0 ? Math.round(resolvedEpisodeTotalMs / resolvedFailureCount) : null;
  const mtbfMs = failureCount > 0 ? Math.round(uptimeMs / failureCount) : null;

  const machineMetrics: MachinePeriodMetric[] = uniqueMachines.map((machine) => {
    const mAvail = machineAvailable.get(machine) || 0;
    const mDown = ranking.get(machine) || 0;
    const mResolvedDown = machineResolvedDown.get(machine) || 0;
    const mActiveDown = machineActiveDown.get(machine) || 0;
    const mFailures = machinePeriodEpisodes.get(machine)?.size || 0;
    const mResolvedSet = machineResolvedEpisodes.get(machine);
    const mResolvedFailures = mResolvedSet?.size || 0;
    let mResolvedEpisodeTotalMs = 0;
    if (mResolvedSet) {
      const eps = machineEpisodes.get(machine) || [];
      for (const epIdx of mResolvedSet) {
        const ep = eps[epIdx];
        if (ep) mResolvedEpisodeTotalMs += Math.max(0, ep.end - ep.start);
      }
    }
    const mUptime = Math.max(0, mAvail - mDown);
    return {
      machine,
      availableMs: mAvail,
      downMs: mDown,
      resolvedDownMs: mResolvedDown,
      activeDownMs: mActiveDown,
      availabilityPct: mAvail > 0 ? 100 * (1 - mDown / mAvail) : null,
      breakdownCount: mFailures,
      resolvedBreakdownCount: mResolvedFailures,
      mttrMs:
        mResolvedFailures > 0
          ? Math.round(mResolvedEpisodeTotalMs / mResolvedFailures)
          : null,
      mtbfMs: mFailures > 0 ? Math.round(mUptime / mFailures) : null,
    };
  });

  const validTrendDays = trend.filter((t) => t.value !== null);
  const dataAvailable =
    validTrendDays.length > 0
      ? { from: validTrendDays[0].day, to: validTrendDays[validTrendDays.length - 1].day }
      : null;

  return {
    percent: available ? 100 * (1 - down / available) : null,
    down,
    resolvedDownMs,
    activeDownMs,
    availableMs: available,
    failureCount,
    resolvedFailureCount,
    activeFailureCount,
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
