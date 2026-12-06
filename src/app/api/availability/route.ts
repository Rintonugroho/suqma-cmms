import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { report, productionDay } from '@/lib/availability';

export async function GET(req: NextRequest) {
  if (!(await getSessionUser()))
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  const q = req.nextUrl.searchParams,
    days = Number(q.get('days') || 1),
    shift = Number(q.get('shift') || 0);
  if (![1, 7, 30].includes(days) || ![0, 1, 2, 3].includes(shift))
    return NextResponse.json({ error: 'Filter tidak valid.' }, { status: 400 });
  const now = Date.now(),
    from = new Date(
      productionDay(now) - (Math.max(7, days) - 1) * 86400000,
    ).toISOString();
  const [master, rows, tracking, missing] = await Promise.all([
    sql`SELECT DISTINCT upper(trim(equipment)) AS machine FROM master_equipment_sub WHERE nullif(trim(equipment),'') IS NOT NULL ORDER BY 1`,
    sql`SELECT upper(trim(equipment)) AS machine, no_spk, stop_at, ready_at, upper(trim(status)) <> 'CLOSED' AS active FROM spk_corrective WHERE stop_at IS NOT NULL AND (ready_at IS NULL OR ready_at >= ${from}::timestamptz OR upper(trim(status)) <> 'CLOSED')`,
    sql`SELECT started_at FROM availability_tracking WHERE singleton`,
    sql`SELECT upper(trim(equipment)) AS machine,count(*)::int AS n FROM spk_corrective WHERE stop_at IS NULL AND kondisi_mesin_saat_lapor='BREAKDOWN / STOP TOTAL' AND upper(trim(status)) <> 'CLOSED' GROUP BY 1`,
  ]);
  const machines = master.map((r) => String(r.machine));
  const machine = q.get('machine') || '';
  if (machine && !machines.includes(machine))
    return NextResponse.json(
      { error: 'Mesin tidak terdaftar.' },
      { status: 400 },
    );
  const events = rows.map((r) => ({
    machine: String(r.machine),
    ticket: String(r.no_spk),
    start: new Date(r.stop_at).getTime(),
    end: r.ready_at ? new Date(r.ready_at).getTime() : null,
    active: Boolean(r.active),
  }));
  const result = report(
    machine ? [machine] : machines,
    events,
    days,
    now,
    new Date(tracking[0].started_at).getTime(),
    shift,
  );
  return NextResponse.json(
    {
      ...result,
      machines,
      missing: missing
        .filter((r) => !machine || r.machine === machine)
        .reduce((n, r) => n + Number(r.n), 0),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
