export type Stop = {
  machine: string;
  start: number;
  end: number | null;
  ticket: string;
  active: boolean;
};

const HOUR = 3600000;
const DAY = 24 * HOUR;

export const wibDay = (stamp: number) =>
  Math.floor((stamp + 7 * HOUR) / DAY) * DAY - 7 * HOUR;

export const productionDay = (stamp: number) =>
  wibDay(stamp - 8 * HOUR) + 8 * HOUR;

export function mergedDuration(stops: Stop[], from: number, to: number) {
  let cursor = from,
    duration = 0;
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

export function report(
  machines: string[],
  events: Stop[],
  days: number,
  now: number,
  since: number,
  shift: number,
  machineSince?: Record<string, number>,
) {
  const today = productionDay(now);
  machines = [...new Set(machines)];
  const groups = new Map(machines.map((m) => [m, [] as Stop[]]));
  for (const e of [...events].sort((a, b) => a.start - b.start))
    groups.get(e.machine)?.push(e);

  const ranking = new Map(machines.map((m) => [m, 0]));
  const periodTickets = new Set<string>();
  const trend = [];
  let available = 0,
    down = 0;

  for (let i = Math.max(7, days) - 1; i >= 0; i--) {
    const day = today - i * DAY;
    const offset = (shift - 1) * 8;
    const ranges = shift ? [[offset, offset + 8]] : [[0, 24]];
    let possible = 0,
      loss = 0;

    for (const [a, b] of ranges) {
      const rangeStart = day + a * HOUR;
      const to = Math.min(day + b * HOUR, now);
      for (const [machine, stops] of groups) {
        const mSince = Math.max(since, machineSince?.[machine] ?? since);
        const from = Math.max(rangeStart, mSince);
        if (to <= from) continue;
        possible += to - from;
        const duration = mergedDuration(stops, from, to);
        loss += duration;
        if (i < days) {
          ranking.set(machine, ranking.get(machine)! + duration);
          for (const stop of stops) {
            const sStart = Math.max(from, stop.start);
            const sEnd = Math.min(to, stop.end ?? to);
            if (sEnd > sStart) {
              periodTickets.add(`${machine}|${stop.ticket}|${stop.start}`);
            }
          }
        }
      }
    }

    if (i < days) {
      available += possible;
      down += loss;
    }

    trend.push({
      day: new Date(day + 7 * HOUR).toISOString().slice(0, 10),
      value: possible ? 100 * (1 - loss / possible) : null,
    });
  }

  const runningStops = [...groups].flatMap(([machine, stops]) => {
    const mSince = Math.max(since, machineSince?.[machine] ?? since);
    if (now < mSince) return [];
    const current = stops.filter(
      (e) => (e.end === null || e.end > now) && e.start <= now,
    );
    return current.length
      ? [
          {
            machine,
            start: current[0].start,
            tickets: current.map((e) => e.ticket),
          },
        ]
      : [];
  });

  const failureCount = periodTickets.size;
  const uptimeMs = Math.max(0, available - down);
  const mttrMs = failureCount > 0 ? Math.round(down / failureCount) : null;
  const mtbfMs = failureCount > 0 ? Math.round(uptimeMs / failureCount) : null;

  return {
    percent: available ? 100 * (1 - down / available) : null,
    down,
    availableMs: available,
    failureCount,
    mttrMs,
    mtbfMs,
    trend,
    ranking: [...ranking]
      .filter(([, ms]) => ms > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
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
