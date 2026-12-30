import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { isEligibleForPm, normalizeAssetStatus } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';
import { mergedDuration, type Stop } from '@/lib/availability';

function isUtilityGroup(groupName: string): boolean {
  const g = groupName.trim().toUpperCase();
  return g === 'UTILITY & KELISTRIKAN' || g.includes('UTILITY') || g.includes('KELISTRIKAN');
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
    }

    await ensureAssetLifecycleColumns();

    const q = req.nextUrl.searchParams;
    const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
    const filter = (q.get('filter') || 'ALL').trim().toUpperCase();
    const statusFilter = (q.get('status') || 'ALL').trim().toUpperCase();
    const search = (q.get('q') || '').trim().toLowerCase();

    const [machines, activeStops, openSpks, nextPms, downtime30d] = await Promise.all([
      sql`
        SELECT
          kode_equipment,
          MAX(equipment) AS equipment,
          MAX(COALESCE(NULLIF(TRIM(grup_equipment), ''), 'LAINNYA')) AS grup_equipment,
          MAX(COALESCE(NULLIF(TRIM(plant), ''), 'SUMMA MAKMUR PERSADA')) AS plant,
          MAX(COALESCE(NULLIF(TRIM(status_aset), ''), 'ACTIVE')) AS status_aset,
          MAX(active_since)::text AS active_since,
          MAX(lifecycle_note) AS lifecycle_note,
          MAX(lifecycle_updated_at) AS lifecycle_updated_at,
          MAX(lifecycle_updated_by) AS lifecycle_updated_by,
          COUNT(*)::int AS sub_count,
          ARRAY_AGG(
            COALESCE(NULLIF(TRIM(sub_equipment), ''), kode_sub_equipment)
            ORDER BY no_urut ASC, kode_sub_equipment ASC
          ) AS sub_names
        FROM master_equipment_sub
        WHERE NULLIF(TRIM(kode_equipment), '') IS NOT NULL
        GROUP BY kode_equipment
        ORDER BY MAX(grup_equipment) ASC, MAX(equipment) ASC
      `,
      sql`
        SELECT
          UPPER(TRIM(equipment)) AS machine_key,
          MIN(stop_at) AS stop_since,
          ARRAY_AGG(no_spk ORDER BY no_spk DESC) AS stop_tickets,
          COUNT(*)::int AS stop_count
        FROM spk_corrective
        WHERE stop_at IS NOT NULL
          AND ready_at IS NULL
          AND UPPER(TRIM(status)) <> 'CLOSED'
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        GROUP BY UPPER(TRIM(equipment))
      `,
      sql`
        SELECT
          UPPER(TRIM(equipment)) AS machine_key,
          COUNT(*)::int AS open_spk_count
        FROM spk_corrective
        WHERE UPPER(TRIM(status)) <> 'CLOSED'
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        GROUP BY UPPER(TRIM(equipment))
      `,
      sql`
        SELECT
          UPPER(TRIM(kode_equipment)) AS kode_key,
          MIN(date)::text AS next_pm_date
        FROM jadwal_pm
        WHERE date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date
          AND LOWER(COALESCE(status, 'open')) = 'open'
        GROUP BY UPPER(TRIM(kode_equipment))
      `,
      sql`
        SELECT
          UPPER(TRIM(equipment)) AS machine_key,
          no_spk,
          stop_at,
          COALESCE(
            ready_at,
            CASE
              WHEN UPPER(TRIM(status)) = 'CLOSED'
                THEN COALESCE(selesai_perbaikan, (to_jsonb(spk_corrective)->>'closed_at')::timestamptz)
              ELSE NULL
            END
          ) AS effective_ready_at,
          UPPER(TRIM(status)) <> 'CLOSED' AS active
        FROM spk_corrective
        WHERE stop_at IS NOT NULL
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          AND stop_at <= CURRENT_TIMESTAMP
          AND (
            (ready_at IS NULL AND UPPER(TRIM(status)) <> 'CLOSED')
            OR COALESCE(
              ready_at,
              CASE
                WHEN UPPER(TRIM(status)) = 'CLOSED'
                  THEN COALESCE(selesai_perbaikan, (to_jsonb(spk_corrective)->>'closed_at')::timestamptz)
                ELSE NULL
              END
            ) >= CURRENT_TIMESTAMP - INTERVAL '30 days'
          )
      `.catch(() => []),
    ]);

    const stopMap = new Map<
      string,
      { stop_since: string | null; stop_tickets: number[]; stop_count: number }
    >();
    for (const r of activeStops) {
      stopMap.set(String(r.machine_key), {
        stop_since: r.stop_since ? new Date(r.stop_since).toISOString() : null,
        stop_tickets: Array.isArray(r.stop_tickets) ? r.stop_tickets.map(Number) : [],
        stop_count: Number(r.stop_count || 0),
      });
    }

    const openSpkMap = new Map<string, number>();
    for (const r of openSpks) {
      openSpkMap.set(String(r.machine_key), Number(r.open_spk_count || 0));
    }

    const nextPmMap = new Map<string, string>();
    for (const r of nextPms) {
      if (r.next_pm_date) nextPmMap.set(String(r.kode_key), String(r.next_pm_date).slice(0, 10));
    }

    const nowMs = Date.now();
    const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
    const stopsByMachine = new Map<string, Stop[]>();
    for (const r of downtime30d) {
      if (!r.active && !r.effective_ready_at) continue;
      const startMs = r.stop_at ? new Date(r.stop_at).getTime() : Number.NaN;
      const endMs = r.effective_ready_at ? new Date(r.effective_ready_at).getTime() : null;
      if (!Number.isFinite(startMs) || startMs > nowMs) continue;
      if (endMs !== null && (!Number.isFinite(endMs) || endMs <= startMs)) continue;
      const key = String(r.machine_key);
      const list = stopsByMachine.get(key) ?? [];
      list.push({
        machine: key,
        start: startMs,
        end: endMs,
        ticket: String(r.no_spk),
        active: Boolean(r.active),
      });
      stopsByMachine.set(key, list);
    }

    const downtime30dMap = new Map<string, number>();
    for (const [key, stops] of stopsByMachine) {
      stops.sort((a, b) => a.start - b.start);
      const mergedMs = mergedDuration(stops, thirtyDaysAgoMs, nowMs);
      downtime30dMap.set(key, Math.round(mergedMs / 60000));
    }

    const mapped = machines.map((m) => {
      const kode = String(m.kode_equipment).trim();
      const nama = String(m.equipment).trim();
      const grup = String(m.grup_equipment).trim();
      const statusAset = normalizeAssetStatus(m.status_aset);
      const key = nama.toUpperCase();
      const stop = stopMap.get(key);
      const isOperationalAsset = statusAset !== 'ON_ORDER' && statusAset !== 'INACTIVE';
      const isStopped = isOperationalAsset && Boolean(stop);
      const openSpkCount = openSpkMap.get(key) || 0;
      const dt30Min = downtime30dMap.get(key) || 0;
      const avail30Pct = Math.max(0, Math.min(100, 100 * (1 - dt30Min / (30 * 24 * 60))));

      let opStatus: 'RUNNING' | 'ABNORMAL' | 'STOP' | 'COMMISSIONING' | 'ON_ORDER' | 'INACTIVE' = 'RUNNING';
      let healthPct: number | null = null;

      if (statusAset === 'ON_ORDER' || statusAset === 'INACTIVE') {
        opStatus = statusAset;
        healthPct = null;
      } else if (isStopped) {
        opStatus = 'STOP';
        healthPct = Math.max(10, Math.min(58, Math.round(avail30Pct - 42 - Math.min(15, openSpkCount * 3))));
      } else if (statusAset === 'COMMISSIONING') {
        opStatus = 'COMMISSIONING';
        healthPct = Math.max(60, Math.min(100, Math.round(avail30Pct)));
      } else if (openSpkCount > 0) {
        opStatus = 'ABNORMAL';
        healthPct = Math.max(35, Math.min(84, Math.round(avail30Pct - 16 - Math.min(10, (openSpkCount - 1) * 4))));
      } else {
        opStatus = 'RUNNING';
        healthPct = Math.max(60, Math.min(100, Math.round(avail30Pct)));
      }

      const subNames = Array.isArray(m.sub_names)
        ? m.sub_names.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [];

      return {
        kode_equipment: kode,
        equipment: nama,
        grup_equipment: grup,
        plant: String(m.plant),
        kategori_aset: isUtilityGroup(grup) ? ('UTILITY' as const) : ('PRODUCTION' as const),
        status_aset: statusAset,
        active_since: m.active_since ? String(m.active_since).slice(0, 10) : null,
        lifecycle_note: m.lifecycle_note ? String(m.lifecycle_note) : null,
        lifecycle_updated_at: m.lifecycle_updated_at ? new Date(m.lifecycle_updated_at).toISOString() : null,
        lifecycle_updated_by: m.lifecycle_updated_by ? String(m.lifecycle_updated_by) : null,
        sub_count: Number(m.sub_count || 0),
        sub_names: subNames,
        is_stopped: isStopped,
        stop_since: stop?.stop_since || null,
        stop_tickets: stop?.stop_tickets || [],
        open_spk_count: openSpkCount,
        downtime_30d_min: dt30Min,
        op_status: opStatus,
        health_pct: healthPct,
        next_pm_date: isEligibleForPm(statusAset) ? nextPmMap.get(kode.toUpperCase()) || null : null,
      };
    });

    const scopedForGroups = mapped.filter((m) => {
      if (scope === 'PRODUCTION' && m.kategori_aset !== 'PRODUCTION') return false;
      if (scope === 'UTILITY' && m.kategori_aset !== 'UTILITY') return false;
      if (statusFilter !== 'ALL' && m.status_aset !== statusFilter) return false;
      return true;
    });
    const groups = Array.from(new Set(scopedForGroups.map((m) => m.grup_equipment))).sort((a, b) =>
      a.localeCompare(b, 'id')
    );

    const filtered = mapped.filter((m) => {
      if (scope === 'PRODUCTION' && m.kategori_aset !== 'PRODUCTION') return false;
      if (scope === 'UTILITY' && m.kategori_aset !== 'UTILITY') return false;
      if (filter === 'STOP' && !m.is_stopped) return false;
      if (statusFilter !== 'ALL' && m.status_aset !== statusFilter) return false;
      if (search) {
        const hay = `${m.kode_equipment} ${m.equipment} ${m.grup_equipment} ${m.status_aset} ${m.sub_names.join(' ')}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return NextResponse.json(
      {
        summary: {
          totalMachines: mapped.length,
          productionMachines: mapped.filter((m) => m.kategori_aset === 'PRODUCTION').length,
          utilityMachines: mapped.filter((m) => m.kategori_aset === 'UTILITY').length,
          stoppedNow: mapped.filter(
            (m) => m.is_stopped && m.status_aset !== 'ON_ORDER' && m.status_aset !== 'INACTIVE'
          ).length,
          abnormalNow: mapped.filter((m) => m.op_status === 'ABNORMAL').length,
          runningNow: mapped.filter((m) => m.op_status === 'RUNNING').length,
          activeMachines: mapped.filter((m) => m.status_aset === 'ACTIVE').length,
          commissioningMachines: mapped.filter((m) => m.status_aset === 'COMMISSIONING').length,
          onOrderMachines: mapped.filter((m) => m.status_aset === 'ON_ORDER').length,
          inactiveMachines: mapped.filter((m) => m.status_aset === 'INACTIVE').length,
        },
        groups,
        data: filtered,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat data mesin';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
