import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { isEligibleForPm, normalizeAssetStatus } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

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

    const [machines, activeStops, openSpks, nextPms] = await Promise.all([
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
          COUNT(*)::int AS sub_count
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

    const mapped = machines.map((m) => {
      const kode = String(m.kode_equipment).trim();
      const nama = String(m.equipment).trim();
      const grup = String(m.grup_equipment).trim();
      const statusAset = normalizeAssetStatus(m.status_aset);
      const key = nama.toUpperCase();
      const stop = stopMap.get(key);
      return {
        kode_equipment: kode,
        equipment: nama,
        grup_equipment: grup,
        plant: String(m.plant),
        kategori_aset: isUtilityGroup(grup) ? 'UTILITY' : 'PRODUCTION',
        status_aset: statusAset,
        active_since: m.active_since ? String(m.active_since).slice(0, 10) : null,
        lifecycle_note: m.lifecycle_note ? String(m.lifecycle_note) : null,
        lifecycle_updated_at: m.lifecycle_updated_at ? new Date(m.lifecycle_updated_at).toISOString() : null,
        lifecycle_updated_by: m.lifecycle_updated_by ? String(m.lifecycle_updated_by) : null,
        sub_count: Number(m.sub_count || 0),
        is_stopped: Boolean(stop),
        stop_since: stop?.stop_since || null,
        stop_tickets: stop?.stop_tickets || [],
        open_spk_count: openSpkMap.get(key) || 0,
        next_pm_date: isEligibleForPm(statusAset) ? nextPmMap.get(kode.toUpperCase()) || null : null,
      };
    });

    const filtered = mapped.filter((m) => {
      if (scope === 'PRODUCTION' && m.kategori_aset !== 'PRODUCTION') return false;
      if (scope === 'UTILITY' && m.kategori_aset !== 'UTILITY') return false;
      if (filter === 'STOP' && !m.is_stopped) return false;
      if (statusFilter !== 'ALL' && m.status_aset !== statusFilter) return false;
      if (search) {
        const hay = `${m.kode_equipment} ${m.equipment} ${m.grup_equipment} ${m.status_aset}`.toLowerCase();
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
          stoppedNow: mapped.filter((m) => m.is_stopped).length,
          activeMachines: mapped.filter((m) => m.status_aset === 'ACTIVE').length,
          commissioningMachines: mapped.filter((m) => m.status_aset === 'COMMISSIONING').length,
          onOrderMachines: mapped.filter((m) => m.status_aset === 'ON_ORDER').length,
          inactiveMachines: mapped.filter((m) => m.status_aset === 'INACTIVE').length,
        },
        data: filtered,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat data mesin';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
