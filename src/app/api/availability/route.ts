import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { report, productionDay } from '@/lib/availability';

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

  const q = req.nextUrl.searchParams;
  const days = Number(q.get('days') || 1);
  const shift = Number(q.get('shift') || 0);
  const scope = normalizeScope(q.get('scope'));

  if (![1, 7, 30].includes(days) || ![0, 1, 2, 3].includes(shift) || !scope) {
    return NextResponse.json({ error: 'Filter tidak valid.' }, { status: 400 });
  }

  const now = Date.now();
  const from = new Date(
    productionDay(now) - (Math.max(7, days) - 1) * 86400000
  ).toISOString();

  const [masterRows, rows, tracking, missing] = await Promise.all([
    sql`
      SELECT DISTINCT
        upper(trim(equipment)) AS machine,
        coalesce(nullif(trim(grup_equipment), ''), '') AS grup_equipment
      FROM master_equipment_sub
      WHERE nullif(trim(equipment), '') IS NOT NULL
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
  const scopedMachines = masterRows
    .filter((r) => {
      const grp = String(r.grup_equipment || '');
      if (scope === 'UTILITY') return isUtilityGroup(grp);
      if (scope === 'PRODUCTION') return !isUtilityGroup(grp);
      return true;
    })
    .map((r) => String(r.machine));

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
  const result = report(targetMachines, events, days, now, startedAtMs, shift);

  return NextResponse.json(
    {
      ...result,
      scope,
      machines: scopedMachines,
      missing: missing
        .filter((r) => allowedSet.has(String(r.machine)))
        .reduce((n, r) => n + Number(r.n), 0),
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
