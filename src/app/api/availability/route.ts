import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import {
  DAY_MS,
  formatProdYmd,
  parseProdYmd,
  productionDay,
  reportRange,
  type Stop,
} from '@/lib/availability';
import { isIncludedInAvailability, normalizeAssetStatus } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

type ScopeKey = 'PRODUCTION' | 'UTILITY' | 'ALL';
type PeriodPreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom';

function normalizeScope(raw: string | null): ScopeKey | null {
  const val = (raw || 'ALL').trim().toUpperCase();
  if (val === 'PRODUCTION' || val === 'PRODUKSI') return 'PRODUCTION';
  if (val === 'UTILITY' || val === 'UTILITY & KELISTRIKAN') return 'UTILITY';
  if (val === 'ALL' || val === 'SEMUA ASET') return 'ALL';
  return null;
}

function isUtilityGroup(groupName: string): boolean {
  const g = groupName.trim().toUpperCase();
  return g === 'UTILITY & KELISTRIKAN' || g.includes('UTILITY') || g.includes('KELISTRIKAN');
}

function resolvePeriodWindow(
  q: URLSearchParams,
  now: number
):
  | {
      preset: PeriodPreset;
      kpiStartDay: number;
      kpiEndDay: number;
      trendStartDay: number;
      periodDays: number;
      selectedFrom: string;
      selectedTo: string;
    }
  | { error: string } {
  const today = productionDay(now);
  const todayYmd = formatProdYmd(today);
  const rawPeriod = (q.get('period') || '').trim().toLowerCase();
  const rawDays = q.get('days');

  let preset: PeriodPreset;
  if (rawPeriod) {
    if (
      rawPeriod === 'today' ||
      rawPeriod === 'yesterday' ||
      rawPeriod === '7d' ||
      rawPeriod === '30d' ||
      rawPeriod === 'this_month' ||
      rawPeriod === 'last_month' ||
      rawPeriod === 'custom'
    ) {
      preset = rawPeriod;
    } else {
      return { error: 'Preset periode tidak valid.' };
    }
  } else {
    const daysNum = Number(rawDays || 1);
    if (![1, 7, 30].includes(daysNum)) {
      return { error: 'Filter tidak valid.' };
    }
    preset = daysNum === 30 ? '30d' : daysNum === 7 ? '7d' : 'today';
  }

  let kpiStartDay = today;
  let kpiEndDay = today;
  let trendStartDay = today;

  if (preset === 'today') {
    kpiStartDay = today;
    kpiEndDay = today;
    trendStartDay = today - 6 * DAY_MS;
  } else if (preset === 'yesterday') {
    kpiStartDay = today - DAY_MS;
    kpiEndDay = today - DAY_MS;
    trendStartDay = today - 6 * DAY_MS;
  } else if (preset === '7d') {
    kpiStartDay = today - 6 * DAY_MS;
    kpiEndDay = today;
    trendStartDay = kpiStartDay;
  } else if (preset === '30d') {
    kpiStartDay = today - 29 * DAY_MS;
    kpiEndDay = today;
    trendStartDay = kpiStartDay;
  } else if (preset === 'this_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    const firstMs = parseProdYmd(`${y}-${String(m).padStart(2, '0')}-01`);
    kpiStartDay = firstMs ?? today;
    kpiEndDay = today;
    trendStartDay = kpiStartDay;
  } else if (preset === 'last_month') {
    const [y, m] = todayYmd.split('-').map(Number);
    const prevY = m === 1 ? y - 1 : y;
    const prevM = m === 1 ? 12 : m - 1;
    const lastDom = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    const firstMs = parseProdYmd(`${prevY}-${String(prevM).padStart(2, '0')}-01`);
    const endMs = parseProdYmd(
      `${prevY}-${String(prevM).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`
    );
    kpiStartDay = firstMs ?? today - 30 * DAY_MS;
    kpiEndDay = endMs ?? today - DAY_MS;
    trendStartDay = kpiStartDay;
  } else {
    const fromParam = (q.get('from') || '').trim();
    const toParam = (q.get('to') || '').trim();
    const parsedFrom = parseProdYmd(fromParam);
    const parsedTo = parseProdYmd(toParam);
    if (parsedFrom === null || parsedTo === null) {
      return { error: 'Rentang tanggal kustom (from & to) harus berformat YYYY-MM-DD.' };
    }
    if (parsedTo < parsedFrom) {
      return { error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.' };
    }
    const spanDays = Math.round((parsedTo - parsedFrom) / DAY_MS) + 1;
    if (spanDays > 366) {
      return { error: 'Rentang tanggal maksimal 366 hari.' };
    }
    kpiStartDay = parsedFrom;
    kpiEndDay = Math.min(parsedTo, today);
    if (kpiEndDay < kpiStartDay) kpiEndDay = kpiStartDay;
    trendStartDay = kpiStartDay;
  }

  const periodDays = Math.max(1, Math.round((kpiEndDay - kpiStartDay) / DAY_MS) + 1);
  return {
    preset,
    kpiStartDay,
    kpiEndDay,
    trendStartDay,
    periodDays,
    selectedFrom: formatProdYmd(kpiStartDay),
    selectedTo: formatProdYmd(kpiEndDay),
  };
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  }

  await ensureAssetLifecycleColumns();

  const q = req.nextUrl.searchParams;
  const shift = Number(q.get('shift') || 0);
  const scope = normalizeScope(q.get('scope'));
  const includeCommissioning =
    q.get('includeCommissioning') === '1' || q.get('includeCommissioning') === 'true';

  if (![0, 1, 2, 3].includes(shift) || !scope) {
    return NextResponse.json({ error: 'Filter tidak valid.' }, { status: 400 });
  }

  const now = Date.now();
  const today = productionDay(now);
  const win = resolvePeriodWindow(q, now);
  if ('error' in win) {
    return NextResponse.json({ error: win.error }, { status: 400 });
  }

  // Hitung periode pembanding sebelumnya dengan durasi hari setara
  const prevEndDay = win.kpiStartDay - DAY_MS;
  const prevStartDay = prevEndDay - (win.periodDays - 1) * DAY_MS;
  const earliestNeededIso = new Date(
    Math.min(win.trendStartDay, prevStartDay)
  ).toISOString();

  const [masterRows, rows, tracking, missing, openAbnormalRows] = await Promise.all([
    sql`
      SELECT
        upper(trim(equipment)) AS machine,
        max(coalesce(nullif(trim(kode_equipment), ''), '')) AS kode_equipment,
        max(coalesce(nullif(trim(grup_equipment), ''), '')) AS grup_equipment,
        max(coalesce(nullif(trim(status_aset), ''), 'ACTIVE')) AS status_aset,
        max(active_since)::text AS active_since
      FROM master_equipment_sub
      WHERE nullif(trim(equipment), '') IS NOT NULL
      GROUP BY upper(trim(equipment))
      ORDER BY 1
    `,
    sql`
      SELECT
        upper(trim(equipment)) AS machine,
        no_spk,
        stop_at,
        COALESCE(
          ready_at,
          CASE
            WHEN upper(trim(status)) = 'CLOSED'
              THEN COALESCE(selesai_perbaikan, (to_jsonb(spk_corrective)->>'closed_at')::timestamptz)
            ELSE NULL
          END
        ) AS effective_ready_at,
        upper(trim(status)) <> 'CLOSED' AS active,
        coalesce(nullif(trim(masalah), ''), '') AS masalah,
        coalesce(nullif(trim(sub_equipment), ''), '') AS sub_equipment,
        coalesce(nullif(trim(teknisi), ''), '') AS teknisi
      FROM spk_corrective
      WHERE stop_at IS NOT NULL
        AND coalesce(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND (
          (ready_at IS NULL AND upper(trim(status)) <> 'CLOSED')
          OR COALESCE(
            ready_at,
            CASE
              WHEN upper(trim(status)) = 'CLOSED'
                THEN COALESCE(selesai_perbaikan, (to_jsonb(spk_corrective)->>'closed_at')::timestamptz)
              ELSE NULL
            END
          ) >= ${earliestNeededIso}::timestamptz
          OR upper(trim(status)) <> 'CLOSED'
        )
    `,
    sql`SELECT started_at FROM availability_tracking WHERE singleton LIMIT 1`,
    sql`
      SELECT upper(trim(equipment)) AS machine, count(*)::int AS n
      FROM spk_corrective
      WHERE stop_at IS NULL
        AND kondisi_mesin_saat_lapor = 'BREAKDOWN / STOP TOTAL'
        AND upper(trim(status)) <> 'CLOSED'
        AND coalesce(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
      GROUP BY 1
    `,
    sql`
      SELECT DISTINCT upper(trim(equipment)) AS machine
      FROM spk_corrective
      WHERE upper(trim(status)) <> 'CLOSED'
        AND coalesce(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
    `.catch(() => []),
  ]);

  const allMachines = masterRows.map((r) => String(r.machine));
  const scopeRows = masterRows.filter((r) => {
    const grp = String(r.grup_equipment || '');
    if (scope === 'UTILITY') return isUtilityGroup(grp);
    if (scope === 'PRODUCTION') return !isUtilityGroup(grp);
    return true;
  });

  const lifecycleCounts = {
    active: 0,
    commissioning: 0,
    onOrder: 0,
    inactive: 0,
  };
  for (const r of scopeRows) {
    const st = normalizeAssetStatus(r.status_aset);
    if (st === 'ACTIVE') lifecycleCounts.active += 1;
    else if (st === 'COMMISSIONING') lifecycleCounts.commissioning += 1;
    else if (st === 'ON_ORDER') lifecycleCounts.onOrder += 1;
    else lifecycleCounts.inactive += 1;
  }

  const eligibleRows = scopeRows.filter((r) =>
    isIncludedInAvailability(r.status_aset, includeCommissioning)
  );
  const excludedAssets = scopeRows
    .filter((r) => !isIncludedInAvailability(r.status_aset, includeCommissioning))
    .map((r) => ({
      machine: String(r.machine),
      kode_equipment: String(r.kode_equipment || ''),
      grup_equipment: String(r.grup_equipment || ''),
      status_aset: normalizeAssetStatus(r.status_aset),
    }));

  const scopedMachines = eligibleRows.map((r) => String(r.machine));

  const machineMetaMap = new Map<
    string,
    { kode_equipment: string; grup_equipment: string; status_aset: ReturnType<typeof normalizeAssetStatus> }
  >();
  const machineSince: Record<string, number> = {};

  for (const r of scopeRows) {
    const mName = String(r.machine);
    machineMetaMap.set(mName, {
      kode_equipment: String(r.kode_equipment || ''),
      grup_equipment: String(r.grup_equipment || ''),
      status_aset: normalizeAssetStatus(r.status_aset),
    });
  }

  for (const r of eligibleRows) {
    if (r.active_since) {
      const ymd = String(r.active_since).slice(0, 10);
      const ms = Date.parse(`${ymd}T08:00:00+07:00`);
      if (Number.isFinite(ms)) {
        machineSince[String(r.machine)] = ms;
      }
    }
  }

  const machine = (q.get('machine') || '').trim().toUpperCase();
  if (machine && !allMachines.includes(machine)) {
    return NextResponse.json({ error: 'Mesin tidak terdaftar.' }, { status: 400 });
  }

  const targetMachines = machine
    ? scopedMachines.includes(machine)
      ? [machine]
      : []
    : scopedMachines;

  const allowedSet = new Set(targetMachines);
  const events: Stop[] = rows
    .filter((r) => allowedSet.has(String(r.machine)))
    .filter((r) => Boolean(r.active) || Boolean(r.effective_ready_at))
    .map((r) => ({
      machine: String(r.machine),
      ticket: String(r.no_spk),
      start: new Date(r.stop_at).getTime(),
      end: r.effective_ready_at ? new Date(r.effective_ready_at).getTime() : null,
      active: Boolean(r.active),
      description: r.masalah ? String(r.masalah) : null,
      subEquipment: r.sub_equipment ? String(r.sub_equipment) : null,
      pic: r.teknisi ? String(r.teknisi) : null,
    }));

  const startedAtMs = tracking[0]?.started_at ? new Date(tracking[0].started_at).getTime() : now;

  const result = reportRange({
    machines: targetMachines,
    events,
    kpiStartDay: win.kpiStartDay,
    kpiEndDay: win.kpiEndDay,
    trendStartDay: win.trendStartDay,
    now,
    since: startedAtMs,
    shift,
    machineSince,
  });

  // Hitung periode pembanding sebelumnya menggunakan formula & mesin yang identik
  const prevNow =
    win.kpiEndDay === today
      ? now - win.periodDays * DAY_MS
      : prevEndDay + DAY_MS;
  const prevResult = reportRange({
    machines: targetMachines,
    events,
    kpiStartDay: prevStartDay,
    kpiEndDay: prevEndDay,
    trendStartDay: prevStartDay,
    now: prevNow,
    since: startedAtMs,
    shift,
    machineSince,
  });

  // Validasi kesetaraan cakupan data periode sebelumnya (>= 70% kapasitas tersedia agar tidak menyesatkan)
  const comparable =
    result.availableMs > 0 &&
    prevResult.availableMs > 0 &&
    prevResult.availableMs >= result.availableMs * 0.7;

  const stoppedNowSet = new Set(result.runningStops.map((s) => s.machine));
  const abnormalSet = new Set(openAbnormalRows.map((r) => String(r.machine)));

  const machinePerformance = result.machineMetrics.map((m) => {
    const meta = machineMetaMap.get(m.machine);
    const assetStatus = meta?.status_aset || 'ACTIVE';
    let currentStatus: 'RUNNING' | 'ABNORMAL' | 'STOP' | 'COMMISSIONING' | 'INACTIVE' = 'RUNNING';
    if (assetStatus === 'INACTIVE' || assetStatus === 'ON_ORDER') {
      currentStatus = 'INACTIVE';
    } else if (stoppedNowSet.has(m.machine)) {
      currentStatus = 'STOP';
    } else if (assetStatus === 'COMMISSIONING') {
      currentStatus = 'COMMISSIONING';
    } else if (abnormalSet.has(m.machine)) {
      currentStatus = 'ABNORMAL';
    }

    return {
      ...m,
      kode_equipment: meta?.kode_equipment || '',
      grup_equipment: meta?.grup_equipment || '',
      status_aset: assetStatus,
      currentStatus,
    };
  });

  return NextResponse.json(
    {
      ...result,
      period: win.preset,
      selectedPeriod: {
        from: win.selectedFrom,
        to: win.selectedTo,
        days: win.periodDays,
      },
      previousPeriod: {
        from: formatProdYmd(prevStartDay),
        to: formatProdYmd(prevEndDay),
        comparable,
        percent: comparable ? prevResult.percent : null,
        down: comparable ? prevResult.down : null,
        resolvedDownMs: comparable ? prevResult.resolvedDownMs : null,
        activeDownMs: comparable ? prevResult.activeDownMs : null,
        failureCount: comparable ? prevResult.failureCount : null,
        resolvedFailureCount: comparable ? prevResult.resolvedFailureCount : null,
        mttrMs: comparable ? prevResult.mttrMs : null,
        mtbfMs: comparable ? prevResult.mtbfMs : null,
      },
      machinePerformance,
      excludedAssets,
      scope,
      includeCommissioning,
      lifecycleCounts,
      machines: scopedMachines,
      missing: missing
        .filter((r) => allowedSet.has(String(r.machine)))
        .reduce((n, r) => n + Number(r.n), 0),
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
