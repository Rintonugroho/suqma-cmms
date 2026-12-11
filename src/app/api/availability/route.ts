import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { report, productionDay } from '@/lib/availability';
import { isIncludedInAvailability, normalizeAssetStatus } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

type ScopeKey = 'PRODUCTION' | 'UTILITY' | 'ALL';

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

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  }

  await ensureAssetLifecycleColumns();

  const q = req.nextUrl.searchParams;
  const days = Number(q.get('days') || 1);
  const shift = Number(q.get('shift') || 0);
  const scope = normalizeScope(q.get('scope'));
  const includeCommissioning =
    q.get('includeCommissioning') === '1' || q.get('includeCommissioning') === 'true';

  if (![1, 7, 30].includes(days) || ![0, 1, 2, 3].includes(shift) || !scope) {
    return NextResponse.json({ error: 'Filter tidak valid.' }, { status: 400 });
  }

  const now = Date.now();
  const from = new Date(
    productionDay(now) - (Math.max(7, days) - 1) * 86400000
  ).toISOString();

  const [masterRows, rows, tracking, missing] = await Promise.all([
    sql`
      SELECT
        upper(trim(equipment)) AS machine,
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
        ready_at,
        upper(trim(status)) <> 'CLOSED' AS active
      FROM spk_corrective
      WHERE stop_at IS NOT NULL
        AND coalesce(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND (
          ready_at IS NULL
          OR ready_at >= ${from}::timestamptz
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
  const scopedMachines = eligibleRows.map((r) => String(r.machine));

  const machineSince: Record<string, number> = {};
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
  const events = rows
    .filter((r) => allowedSet.has(String(r.machine)))
    .map((r) => ({
      machine: String(r.machine),
      ticket: String(r.no_spk),
      start: new Date(r.stop_at).getTime(),
      end: r.ready_at ? new Date(r.ready_at).getTime() : null,
      active: Boolean(r.active),
    }));

  const startedAtMs = tracking[0]?.started_at ? new Date(tracking[0].started_at).getTime() : now;
  const result = report(targetMachines, events, days, now, startedAtMs, shift, machineSince);

  return NextResponse.json(
    {
      ...result,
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
