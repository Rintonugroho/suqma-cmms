import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';
import { isIncludedInAvailability } from '@/lib/assetLifecycle';
import { downtimeMinutes } from '@/lib/spk-time';
import { canViewAllCmms } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { mergedDuration, productionDay, report, type Stop } from '@/lib/availability';
import { sql } from '@/lib/db';
import { calculatePmCompliancePct, calculatePmCompletionPct } from '@/lib/pmAnalytics';
import { buildMaintenanceReportData, parseMaintenanceReportParams } from '@/lib/maintenanceReport';

function parseDateParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parsePositivePage(raw: string | null, fallback = 1): number {
  const n = Number(raw || fallback);
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : fallback;
}

function parsePageSize(raw: string | null, fallback = 25, min = 10, max = 100): number {
  const n = Number(raw || fallback);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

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

    const q = req.nextUrl.searchParams;
    const type = (q.get('type') || 'overview').trim().toLowerCase();
    const isAdmin = canViewAllCmms(user.role_akses);
    const today = getTodayWib();

    if (type === 'maintenance') {
      const filter = parseMaintenanceReportParams(q);
      const exportAll = q.get('exportAll') === '1' || q.get('exportAll') === 'true';
      const result = await buildMaintenanceReportData(
        filter,
        {
        id_teknisi: Number(user.id_teknisi),
        nama_panggilan: String(user.nama_panggilan || ''),
        nama_karyawan: String(user.nama_karyawan || ''),
        role_akses: String(user.role_akses || ''),
          is_system_admin: Boolean(user.is_system_admin),
        },
        { exportAll }
      );
      if ('error' in result) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    if (type === 'overview') {
      await ensureAssetLifecycleColumns();
      const nowMs = Date.now();
      const from30Iso = new Date(productionDay(nowMs) - 29 * 86400000).toISOString();
      let availabilityDataError: string | null = null;

      const [
        assetRows,
        allActiveSpkRows,
        mttrRows,
        availEventRows,
        trackingRows,
        pmCombinedStats,
        pmNearestRows,
      ] = await Promise.all([
        sql`
          SELECT
            kode_equipment,
            MAX(UPPER(TRIM(equipment))) AS equipment_name,
            MAX(COALESCE(NULLIF(TRIM(grup_equipment), ''), 'LAINNYA')) AS grup_equipment,
            MAX(COALESCE(NULLIF(TRIM(status_aset), ''), 'ACTIVE')) AS status_aset,
            MAX(active_since)::text AS active_since,
            COUNT(*)::int AS sub_count
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(kode_equipment), '') IS NOT NULL
          GROUP BY kode_equipment
        `,
        sql`
          SELECT
            id_spk,
            no_spk,
            equipment,
            COALESCE(sub_equipment, '-') AS sub_equipment,
            COALESCE(kondisi_mesin_saat_lapor, '') AS kondisi_mesin_saat_lapor,
            COALESCE(masalah, '') AS masalah,
            COALESCE(status, 'OPEN') AS status,
            teknisi,
            tanggal::text AS tanggal,
            COALESCE(jam_kejadian::text, '') AS jam_kejadian,
            stop_at,
            ready_at,
            (stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP)) AS is_stopped_now
          FROM spk_corrective
          WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND UPPER(TRIM(status)) <> 'CLOSED'
          ORDER BY
            CASE
              WHEN stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP) THEN 1
              WHEN UPPER(COALESCE(kondisi_mesin_saat_lapor, '')) LIKE '%BREAKDOWN%' THEN 2
              WHEN UPPER(TRIM(status)) = 'OPEN' THEN 3
              WHEN UPPER(TRIM(status)) = 'IN PROGRESS' THEN 4
              ELSE 5
            END,
            no_spk DESC
        `,
        sql`
          SELECT
            ROUND(AVG(dur_min))::int AS avg_mttr_min,
            COUNT(*)::int AS closed_count
          FROM (
            SELECT
              CASE
                WHEN COALESCE(waktu_perbaikan_menit, 0) > 0 THEN waktu_perbaikan_menit::numeric
                WHEN stop_at IS NOT NULL AND ready_at IS NOT NULL AND ready_at > stop_at
                  THEN EXTRACT(EPOCH FROM (ready_at - stop_at)) / 60.0
                ELSE NULL
              END AS dur_min
            FROM spk_corrective
            WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
              AND UPPER(TRIM(status)) = 'CLOSED'
              AND tanggal >= (${today}::date - 30)
          ) t
          WHERE dur_min IS NOT NULL AND dur_min > 0
        `.catch(() => [{ avg_mttr_min: null, closed_count: 0 }]),
        sql`
          SELECT
            UPPER(TRIM(equipment)) AS machine,
            no_spk,
            stop_at,
            ready_at,
            UPPER(TRIM(status)) <> 'CLOSED' AS active
          FROM spk_corrective
          WHERE stop_at IS NOT NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (
              (ready_at IS NULL AND UPPER(TRIM(status)) <> 'CLOSED')
              OR ready_at >= ${from30Iso}::timestamptz
              OR UPPER(TRIM(status)) <> 'CLOSED'
            )
        `.catch((err) => {
          console.error('Overview availability events query failed:', err);
          availabilityDataError = 'Gagal mengambil data downtime mesin untuk perhitungan Availability.';
          return null;
        }),
        sql`SELECT started_at FROM availability_tracking WHERE singleton LIMIT 1`.catch((err) => {
          console.error('Overview availability_tracking query failed:', err);
          if (!availabilityDataError) {
            availabilityDataError = 'Gagal mengambil referensi awal pelacakan Availability.';
          }
          return null;
        }),
        sql`
          SELECT
            COUNT(*) FILTER (WHERE date = ${today}::date)::int AS total_today,
            COUNT(*) FILTER (WHERE date = ${today}::date AND LOWER(COALESCE(status, 'open')) <> 'open')::int AS done_today,
            COUNT(*) FILTER (WHERE date = ${today}::date AND LOWER(COALESCE(status, 'open')) <> 'open' AND (executed_at IS NOT NULL AND (executed_at AT TIME ZONE 'Asia/Jakarta')::date <= date))::int AS on_time_today,
            COUNT(*)::int AS total_month,
            COUNT(*) FILTER (WHERE LOWER(COALESCE(status, 'open')) <> 'open')::int AS done_month,
            COUNT(*) FILTER (WHERE date <= ${today}::date)::int AS due_month,
            COUNT(*) FILTER (WHERE LOWER(COALESCE(status, 'open')) <> 'open' AND date <= ${today}::date AND (executed_at IS NOT NULL AND (executed_at AT TIME ZONE 'Asia/Jakarta')::date <= date))::int AS on_time_due_month
          FROM jadwal_pm
          WHERE date >= date_trunc('month', ${today}::date)::date
            AND date < (date_trunc('month', ${today}::date) + interval '1 month')::date
            AND (${isAdmin} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
        `.catch(() => [{ total_today: 0, done_today: 0, on_time_today: 0, total_month: 0, done_month: 0, due_month: 0, on_time_due_month: 0 }]),
        sql`
          SELECT
            (
              SELECT MIN(date)::text
              FROM jadwal_pm
              WHERE date >= ${today}::date
                AND (${isAdmin} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
            ) AS nearest_next,
            (
              SELECT MAX(date)::text
              FROM jadwal_pm
              WHERE date < ${today}::date
                AND (${isAdmin} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
            ) AS nearest_prev
        `,
      ]);

      // Derivasi in-memory dari 1 hasil query aktif spk_corrective (100% identik dengan 5 query sebelumnya)
      const meFullLower = String(user.nama_karyawan || '').trim().toLowerCase();
      const meNickLower = String(user.nama_panggilan || '').trim().toLowerCase();
      const matchesMeSpk = (rawTek: unknown): boolean => {
        const list = String(rawTek || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        return list.some((t) => (meFullLower !== '' && t === meFullLower) || (meNickLower !== '' && t === meNickLower));
      };
      const priorityRankSpk = (r: Record<string, unknown>): number => {
        if (Boolean(r.is_stopped_now)) return 1;
        if (String(r.kondisi_mesin_saat_lapor || '').toUpperCase().includes('BREAKDOWN')) return 2;
        return 3;
      };

      let openCount = 0;
      let progressCount = 0;
      let pendingPartCount = 0;
      let unassignedOpen = 0;
      let unassignedActive = 0;
      let myActive = 0;
      const healthMap = new Map<string, boolean>();
      const myCandidates: Array<Record<string, unknown>> = [];
      const unassignedCandidates: Array<Record<string, unknown>> = [];

      for (const r of allActiveSpkRows) {
        const st = String(r.status || 'OPEN').trim().toUpperCase();
        const tek = String(r.teknisi || '').trim();
        if (st === 'OPEN') openCount++;
        else if (st === 'IN PROGRESS') progressCount++;
        else if (st === 'PENDING PART') pendingPartCount++;

        if (!tek) {
          unassignedActive++;
          if (st === 'OPEN') unassignedOpen++;
          unassignedCandidates.push(r);
        } else if (matchesMeSpk(tek)) {
          myActive++;
          myCandidates.push(r);
        }

        const eqKey = String(r.equipment || '').trim().toUpperCase();
        if (eqKey) {
          healthMap.set(eqKey, Boolean(healthMap.get(eqKey)) || Boolean(r.is_stopped_now));
        }
      }

      const byPriorityThenId = (a: Record<string, unknown>, b: Record<string, unknown>) =>
        priorityRankSpk(a) - priorityRankSpk(b) || Number(b.id_spk) - Number(a.id_spk);

      const spkStats = [
        {
          open_count: openCount,
          progress_count: progressCount,
          pending_part_count: pendingPartCount,
          unassigned_open: unassignedOpen,
          unassigned_active: unassignedActive,
          my_active: myActive,
        },
      ];
      const activeSpkRows = allActiveSpkRows.slice(0, 50);
      const mySpkRows = myCandidates.sort(byPriorityThenId).slice(0, 6);
      const unassignedSpkRows = unassignedCandidates.sort(byPriorityThenId).slice(0, 6);
      const machineHealthSpkRows = Array.from(healthMap.entries()).map(([eq, is_stopped_now]) => ({
        eq,
        is_stopped_now,
      }));
      const pmTodayStats = pmCombinedStats;
      const pmMonthStats = pmCombinedStats;
      const nextPmRow = pmNearestRows;
      const prevPmRow = pmNearestRows;

      const totalMachines = assetRows.length;
      const utilityMachines = assetRows.filter((r) => isUtilityGroup(String(r.grup_equipment))).length;
      const totalSubEquipments = assetRows.reduce((s, r) => s + Number(r.sub_count || 0), 0);
      const eligibleAvailRows = assetRows.filter((r) => isIncludedInAvailability(r.status_aset, false));
      const eligibleAvailMachines = eligibleAvailRows.map((r) => String(r.equipment_name || '').trim().toUpperCase()).filter(Boolean);
      const eligibleAvailSet = new Set(eligibleAvailMachines);
      const healthTotal = eligibleAvailMachines.length;
      const excludedMachines = Math.max(0, totalMachines - healthTotal);
      const stoppedSet = new Set<string>();
      const abnormalSet = new Set<string>();
      for (const row of machineHealthSpkRows) {
        const eq = String(row.eq || '').trim().toUpperCase();
        if (!eq || !eligibleAvailSet.has(eq)) continue;
        if (Boolean(row.is_stopped_now)) stoppedSet.add(eq); else abnormalSet.add(eq);
      }
      const stoppedNow = stoppedSet.size;
      const abnormalNow = Math.min(Math.max(0, healthTotal - stoppedNow), abnormalSet.size);
      const runningNow = Math.max(0, healthTotal - stoppedNow - abnormalNow);
      const availabilityUnavailable = Boolean(availabilityDataError) || !Array.isArray(availEventRows) || !Array.isArray(trackingRows);
      const safeAvailEventRows = Array.isArray(availEventRows) ? availEventRows : [];
      const safeTrackingRows = Array.isArray(trackingRows) ? trackingRows : [];
      const overviewMachineSince: Record<string, number> = {};
      for (const r of eligibleAvailRows) {
        if (r.active_since) {
          const ymd = String(r.active_since).slice(0, 10);
          const ms = Date.parse(`${ymd}T08:00:00+07:00`);
          if (Number.isFinite(ms)) {
            overviewMachineSince[String(r.equipment_name || '').trim().toUpperCase()] = ms;
          }
        }
      }
      const overviewAvailEvents: Stop[] = safeAvailEventRows
        .filter((r) => {
          if (!eligibleAvailSet.has(String(r.machine || '').trim().toUpperCase())) return false;
          if (!r.ready_at && !r.active) return false;
          return true;
        })
        .map((r) => ({
          machine: String(r.machine || '').trim().toUpperCase(),
          ticket: String(r.no_spk),
          start: new Date(r.stop_at).getTime(),
          end: r.ready_at ? new Date(r.ready_at).getTime() : null,
          active: Boolean(r.active),
        }));
      const overviewStartedAtMs = safeTrackingRows[0]?.started_at
        ? new Date(safeTrackingRows[0].started_at).getTime()
        : nowMs;
      const availSummary = report(
        eligibleAvailMachines,
        overviewAvailEvents,
        30,
        nowMs,
        overviewStartedAtMs,
        0,
        overviewMachineSince
      );
      const availabilityPct =
        typeof availSummary.percent === 'number' && Number.isFinite(availSummary.percent)
          ? Number(availSummary.percent.toFixed(1))
          : null;

      const todayTotal = Number(pmTodayStats[0]?.total_today || 0);
      const todayDone = Number(pmTodayStats[0]?.done_today || 0);
      const todayOnTime = Number(pmTodayStats[0]?.on_time_today || 0);
      const monthTotal = Number(pmMonthStats[0]?.total_month || 0);
      const monthDone = Number(pmMonthStats[0]?.done_month || 0);
      const monthDue = Number(pmMonthStats[0]?.due_month || 0);
      const monthOnTimeDue = Number(pmMonthStats[0]?.on_time_due_month || 0);
      const pmCompletionRatePct = monthTotal > 0 ? calculatePmCompletionPct(monthDone, monthTotal) : calculatePmCompletionPct(todayDone, todayTotal);
      const pmCompliancePct = monthDue > 0 ? calculatePmCompliancePct(monthOnTimeDue, monthDue) : calculatePmCompliancePct(todayOnTime, todayTotal);

      const nearestDate =
        (nextPmRow[0]?.nearest_next ? String(nextPmRow[0].nearest_next).slice(0, 10) : null) ||
        (prevPmRow[0]?.nearest_prev ? String(prevPmRow[0].nearest_prev).slice(0, 10) : null);

      const agendaDate = todayTotal > 0 ? today : nearestDate;
      const agendaPmRows = agendaDate
        ? await sql`
            SELECT
              id_jadwal,
              date::text AS date,
              COALESCE(kode_equipment, '') AS kode_equipment,
              COALESCE(equipment, '') AS equipment,
              COALESCE(sub_equipment, '') AS sub_equipment,
              COALESCE(kode_task, '') AS kode_task,
              COALESCE(maintenance_task, '') AS maintenance_task,
              COALESCE(frequency, '') AS frequency,
              COALESCE(responsible_party, '') AS responsible_party,
              COALESCE(status, 'Open') AS status
            FROM jadwal_pm
            WHERE date = ${agendaDate}::date
              AND (${isAdmin} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
            ORDER BY
              CASE WHEN LOWER(COALESCE(status, 'open')) = 'open' THEN 1 ELSE 2 END,
              id_jadwal ASC
            LIMIT 6
          `.catch(() => [])
        : [];

      const mapIssue = (r: Record<string, unknown>) => ({
        id_spk: Number(r.id_spk), no_spk: Number(r.no_spk), equipment: String(r.equipment || '-'),
        sub_equipment: String(r.sub_equipment || '-'), kondisi: String(r.kondisi_mesin_saat_lapor || ''),
        masalah: String(r.masalah || ''), status: String(r.status || 'OPEN'),
        teknisi: r.teknisi ? String(r.teknisi) : null, isStoppedNow: Boolean(r.is_stopped_now), stopAt: r.stop_at ? String(r.stop_at) : null,
      });
      const activeIssues = activeSpkRows.slice(0, 6).map(mapIssue);
      const myActiveIssues = mySpkRows.map(mapIssue);
      const unassignedActiveIssues = unassignedSpkRows.map(mapIssue);

      return NextResponse.json(
        {
          today,
          assets: {
            totalMachines,
            productionMachines: totalMachines - utilityMachines,
            utilityMachines,
            totalSubEquipments,
          },
          machineHealth: {
            running: runningNow,
            stopped: stoppedNow,
            abnormal: abnormalNow,
            total: healthTotal,
            excluded: excludedMachines,
          },
          metrics: {
            availabilityPct: availabilityUnavailable ? null : availabilityPct,
            availabilityUnavailable,
            availabilityError: availabilityUnavailable
              ? availabilityDataError || 'Data downtime tidak tersedia.'
              : null,
            mttrMinutes:
              availabilityUnavailable || availSummary.mttrMs === null
                ? null
                : Math.round(availSummary.mttrMs / 60000),
            mttrMs: availabilityUnavailable ? null : availSummary.mttrMs,
            mtbfMs: availabilityUnavailable ? null : availSummary.mtbfMs,
            mtbfHours:
              availabilityUnavailable || availSummary.mtbfMs === null
                ? null
                : Number((availSummary.mtbfMs / 3600000).toFixed(1)),
            failureCount: availabilityUnavailable ? 0 : availSummary.failureCount,
            downMs: availabilityUnavailable ? 0 : availSummary.down,
            closedSpk30d: Number(mttrRows[0]?.closed_count || 0),
          },
          spk: {
            open: Number(spkStats[0]?.open_count || 0),
            inProgress: Number(spkStats[0]?.progress_count || 0),
            pendingPart: Number(spkStats[0]?.pending_part_count || 0),
            unassignedOpen: Number(spkStats[0]?.unassigned_open || 0),
            unassignedActive: Number(spkStats[0]?.unassigned_active || 0),
            myActive: Number(spkStats[0]?.my_active || 0),
            stoppedNow,
          },
          pm: {
            todayTotal, todayDone, todayOnTime, monthTotal, monthDone, monthDue, monthOnTimeDue,
            completionRatePct: pmCompletionRatePct, compliancePct: pmCompliancePct,
            nearestDate, agendaDate,
          },
          activeIssues, myActiveIssues, unassignedActiveIssues,
          agendaPm: agendaPmRows.map((p) => ({
            id_jadwal: Number(p.id_jadwal),
            date: String(p.date || '').slice(0, 10),
            kode_equipment: String(p.kode_equipment || ''),
            equipment: String(p.equipment || ''),
            sub_equipment: String(p.sub_equipment || ''),
            kode_task: String(p.kode_task || ''),
            maintenance_task: String(p.maintenance_task || ''),
            frequency: String(p.frequency || ''),
            responsible_party: String(p.responsible_party || ''),
            status: String(p.status || 'Open'),
          })),
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if (type === 'spk') {
      const fromDate = parseDateParam(q.get('from'));
      const toDate = parseDateParam(q.get('to'));
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
      const page = parsePositivePage(q.get('page'), 1);
      const pageSize = parsePageSize(q.get('pageSize'), 25, 10, 100);
      const offset = (page - 1) * pageSize;

      const [summaryRows, tracking, intervals, rows] = await Promise.all([
        sql`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE UPPER(TRIM(status)) = 'OPEN')::int AS open_count,
            COUNT(*) FILTER (WHERE UPPER(TRIM(status)) = 'IN PROGRESS')::int AS progress_count,
            COUNT(*) FILTER (WHERE UPPER(TRIM(status)) = 'PENDING PART')::int AS pending_part_count,
            COUNT(*) FILTER (WHERE UPPER(TRIM(status)) = 'CLOSED')::int AS closed_count,
            COUNT(*) FILTER (WHERE UPPER(TRIM(COALESCE(apakah_menunggu_part, 'T'))) = 'Y')::int AS waiting_part_count
          FROM spk_corrective s
          WHERE COALESCE(s.jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (${status} = 'ALL' OR UPPER(TRIM(s.status)) = ${status})
            AND (${fromDate}::date IS NULL OR (s.tanggal + coalesce(s.jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
            AND (${toDate}::date IS NULL OR (s.tanggal + coalesce(s.jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
            AND (
              ${scope} = 'ALL'
              OR (${scope} = 'UTILITY' AND UPPER(COALESCE(s.grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)')
              OR (${scope} = 'PRODUCTION' AND NOT (UPPER(COALESCE(s.grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)'))
            )
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(s.teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
        `,
        sql`SELECT started_at, CURRENT_TIMESTAMP AS as_of FROM availability_tracking WHERE singleton LIMIT 1`,
        sql`
          SELECT
            upper(trim(s.equipment)) AS machine,
            s.stop_at,
            s.ready_at,
            s.no_spk,
            upper(trim(s.status)) <> 'CLOSED' AS active
          FROM spk_corrective s
          WHERE coalesce(s.jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND s.stop_at <= CURRENT_TIMESTAMP
            AND (s.ready_at IS NOT NULL OR upper(trim(s.status)) <> 'CLOSED')
            AND (${status} = 'ALL' OR upper(trim(s.status)) = ${status})
            AND (${toDate}::date IS NULL OR s.stop_at < ((${toDate}::date + 1 + time '08:00') AT TIME ZONE 'Asia/Jakarta'))
            AND (${fromDate}::date IS NULL OR (s.ready_at IS NULL AND upper(trim(s.status)) <> 'CLOSED') OR s.ready_at > ((${fromDate}::date + time '08:00') AT TIME ZONE 'Asia/Jakarta'))
            AND EXISTS (SELECT 1 FROM master_equipment_sub m
              WHERE upper(trim(m.equipment)) = upper(trim(s.equipment))
                AND (${scope} = 'ALL' OR (${scope} = 'UTILITY') = (upper(coalesce(m.grup_equipment,'')) ~ '(UTILITY|KELISTRIKAN)')))
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(s.teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
        `,
        sql`
          SELECT
            s.id_spk, s.no_spk, s.tanggal, s.jam_kejadian, s.shift,
            s.grup_equipment, s.equipment, s.sub_equipment,
            s.kondisi_mesin_saat_lapor, s.masalah, s.teknisi, s.action,
            s.sparepart_dipakai, s.status, s.apakah_menunggu_part,
            s.stop_at, s.ready_at, s.timestamp_input, s.start_perbaikan, s.selesai_perbaikan
          FROM spk_corrective s
          WHERE COALESCE(s.jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (${status} = 'ALL' OR UPPER(TRIM(s.status)) = ${status})
            AND (${fromDate}::date IS NULL OR (s.tanggal + coalesce(s.jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
            AND (${toDate}::date IS NULL OR (s.tanggal + coalesce(s.jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
            AND (
              ${scope} = 'ALL'
              OR (${scope} = 'UTILITY' AND UPPER(COALESCE(s.grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)')
              OR (${scope} = 'PRODUCTION' AND NOT (UPPER(COALESCE(s.grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)'))
            )
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(s.teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
          ORDER BY s.no_spk DESC
          LIMIT ${pageSize} OFFSET ${offset}
        `,
      ]);

      const total = Number(summaryRows[0]?.total || 0);
      const asOf = tracking[0] ? new Date(tracking[0].as_of).getTime() : Date.now();
      const since = tracking[0] ? new Date(tracking[0].started_at).getTime() : asOf;
      const lo = Math.max(since, fromDate ? Date.parse(fromDate + 'T08:00:00+07:00') : since);
      const hi = Math.min(asOf, toDate ? Date.parse(toDate + 'T08:00:00+07:00') + 86400000 : asOf);
      const byMachine = new Map<string, Stop[]>();
      let completed = 0, completedMs = 0;
      for (const r of intervals) {
        if (!r.ready_at && !r.active) continue;
        const start = new Date(r.stop_at).getTime();
        const end = r.ready_at ? new Date(r.ready_at).getTime() : null;
        if (Math.min(end ?? hi, hi) <= Math.max(lo, start)) continue;
        const group = byMachine.get(r.machine) ?? [];
        group.push({ machine: r.machine, ticket: String(r.no_spk), start, end, active: Boolean(r.active) });
        byMachine.set(r.machine, group);
        if (end !== null && start >= lo && end <= hi) { completed++; completedMs += end - start; }
      }
      const ranked = [...byMachine].map(([equipment, stops]) => ({ equipment, ticket_count: stops.length,
        ms: mergedDuration(stops.sort((a,b) => a.start-b.start), lo, hi) })).sort((a,b) => b.ms-a.ms);
      const totalDowntimeMin = hi > lo ? Math.round(ranked.reduce((sum, m) => sum + m.ms, 0) / 60000) : null;
      const topMachines = ranked.slice(0,5).map(m => ({ equipment: m.equipment, ticket_count: m.ticket_count, downtime_min: Math.round(m.ms / 60000) }));

      return NextResponse.json(
        {
          summary: {
            total,
            open: Number(summaryRows[0]?.open_count || 0),
            inProgress: Number(summaryRows[0]?.progress_count || 0),
            pendingPart: Number(summaryRows[0]?.pending_part_count || 0),
            closed: Number(summaryRows[0]?.closed_count || 0),
            waitingPart: Number(summaryRows[0]?.waiting_part_count || 0),
            totalDowntimeMin,
            avgDowntimeMin: completed ? Math.round(completedMs / completed / 60000) : null,
          },
          topMachines,
          rows: rows.map(r => ({ ...r, total_downtime_menit: downtimeMinutes(r, asOf) })),
          pagination: { page, pageSize, totalRows: total },
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    if (type === 'pm') {
      const fromDate = parseDateParam(q.get('from')) || today;
      const toDate = parseDateParam(q.get('to')) || fromDate;
      const freq = (q.get('freq') || 'ALL').trim().toUpperCase();
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const requestedPic = (q.get('pic') || 'ALL').trim();
      const effectivePic = isAdmin ? requestedPic : user.nama_panggilan;
      const page = parsePositivePage(q.get('page'), 1);
      const pageSize = parsePageSize(q.get('pageSize'), 25, 10, 100);
      const offset = (page - 1) * pageSize;

      const [summaryRows, rows, predictiveSeries] = await Promise.all([
        sql`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE LOWER(COALESCE(j.status, 'open')) <> 'open')::int AS completed,
            COUNT(*) FILTER (WHERE j.date <= ${today}::date)::int AS due_count,
            COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' AND j.date <= ${today}::date AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date))::int AS completed_on_time_due,
            COUNT(*) FILTER (WHERE LOWER(COALESCE(j.status, 'open')) = 'open')::int AS open_count,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')::int AS ng_count,
            COUNT(*) FILTER (WHERE j.nilai_aktual IS NOT NULL)::int AS predictive_filled,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'NORMAL')::int AS eval_normal,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'WARNING')::int AS eval_warning,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'NG')::int AS eval_ng
          FROM jadwal_pm j
          WHERE j.date >= ${fromDate}::date
            AND j.date <= ${toDate}::date
            AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
            AND (
              ${freq} = 'ALL'
              OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
              OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
              OR UPPER(j.frequency) = ${freq}
            )
            AND (
              ${status} = 'ALL'
              OR (${status} = 'OPEN' AND LOWER(COALESCE(j.status, 'open')) = 'open')
              OR (${status} = 'DONE' AND LOWER(COALESCE(j.status, 'open')) <> 'open')
              OR (${status} = 'NG' AND (UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG'))
              OR UPPER(COALESCE(j.status, '')) = ${status}
            )
        `,
        sql`
          SELECT
            j.id_jadwal, j.date::text AS date, j.week_no, j.kode_equipment, j.equipment,
            j.sub_equipment, j.kode_task, j.maintenance_task, j.frequency,
            j.responsible_party, j.status, j.executed_at, j.executed_by,
            j.nilai_aktual, j.satuan_aktual, j.hasil_eval, j.durasi_menit,
            t.parameter_ukur, t.satuan_ukur, COALESCE(t.is_predictive, FALSE) AS is_predictive
          FROM jadwal_pm j
          LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
          WHERE j.date >= ${fromDate}::date
            AND j.date <= ${toDate}::date
            AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
            AND (
              ${freq} = 'ALL'
              OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
              OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
              OR UPPER(j.frequency) = ${freq}
            )
            AND (
              ${status} = 'ALL'
              OR (${status} = 'OPEN' AND LOWER(COALESCE(j.status, 'open')) = 'open')
              OR (${status} = 'DONE' AND LOWER(COALESCE(j.status, 'open')) <> 'open')
              OR (${status} = 'NG' AND (UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG'))
              OR UPPER(COALESCE(j.status, '')) = ${status}
            )
          ORDER BY j.date ASC, j.kode_equipment ASC, j.kode_task ASC
          LIMIT ${pageSize} OFFSET ${offset}
        `,
        sql`
          SELECT
            j.date::text AS date, j.equipment, j.kode_task, j.nilai_aktual,
            COALESCE(j.satuan_aktual, t.satuan_ukur, '') AS satuan,
            j.hasil_eval, t.parameter_ukur
          FROM jadwal_pm j
          LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
          WHERE j.nilai_aktual IS NOT NULL
            AND j.date >= ${fromDate}::date
            AND j.date <= ${toDate}::date
            AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          ORDER BY j.date DESC, j.executed_at DESC NULLS LAST
          LIMIT 30
        `,
      ]);

      const total = Number(summaryRows[0]?.total || 0);
      const completed = Number(summaryRows[0]?.completed || 0);
      let nearestDate: string | null = null;

      if (total === 0) {
        const [nextRow, prevRow] = await Promise.all([
          sql`
            SELECT MIN(date)::text AS d
            FROM jadwal_pm
            WHERE date > ${toDate}::date
              AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          `,
          sql`
            SELECT MAX(date)::text AS d
            FROM jadwal_pm
            WHERE date < ${fromDate}::date
              AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          `,
        ]);
        nearestDate =
          (nextRow[0]?.d ? String(nextRow[0].d).slice(0, 10) : null) ||
          (prevRow[0]?.d ? String(prevRow[0].d).slice(0, 10) : null);
      }

      return NextResponse.json(
        {
          summary: {
            total,
            completed,
            open: Number(summaryRows[0]?.open_count || 0),
            ngCount: Number(summaryRows[0]?.ng_count || 0),
            predictiveFilled: Number(summaryRows[0]?.predictive_filled || 0),
            dueCount: Number(summaryRows[0]?.due_count || 0),
            completedOnTimeDue: Number(summaryRows[0]?.completed_on_time_due || 0),
            completionRatePct: calculatePmCompletionPct(completed, total),
            compliancePct: calculatePmCompliancePct(Number(summaryRows[0]?.completed_on_time_due || 0), Number(summaryRows[0]?.due_count || 0)),
          },
          predictiveStats: {
            normal: Number(summaryRows[0]?.eval_normal || 0),
            warning: Number(summaryRows[0]?.eval_warning || 0),
            ng: Number(summaryRows[0]?.eval_ng || 0),
          },
          predictiveSeries,
          nearestDate,
          rows,
          pagination: { page, pageSize, totalRows: total },
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    if (type === 'handover') {
      const [stoppedMachines, unassignedSpk, pendingPartSpk, recentActions] = await Promise.all([
        sql`
          SELECT
            id_spk, no_spk, equipment, sub_equipment, stop_at,
            masalah, teknisi, action, status
          FROM spk_corrective
          WHERE stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP)
            AND UPPER(TRIM(status)) <> 'CLOSED'
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY stop_at ASC
          LIMIT 50
        `,
        sql`
          SELECT
            id_spk, no_spk, tanggal, jam_kejadian, shift,
            equipment, sub_equipment, kondisi_mesin_saat_lapor, masalah, status
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) = 'OPEN'
            AND NULLIF(TRIM(teknisi), '') IS NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY no_spk DESC
          LIMIT 50
        `,
        sql`
          SELECT
            id_spk, no_spk, tanggal, equipment, sub_equipment,
            masalah, teknisi, action, sparepart_dipakai, status
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) <> 'CLOSED'
            AND (
              UPPER(TRIM(status)) = 'PENDING PART'
              OR UPPER(TRIM(COALESCE(apakah_menunggu_part, 'T'))) = 'Y'
            )
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
          ORDER BY no_spk DESC
          LIMIT 50
        `,
        sql`
          SELECT
            id_spk, no_spk, tanggal, shift, equipment, sub_equipment,
            teknisi, action, sparepart_dipakai, status
          FROM spk_corrective
          WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND NULLIF(TRIM(action), '') IS NOT NULL
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
          ORDER BY no_spk DESC
          LIMIT 20
        `,
      ]);

      return NextResponse.json(
        {
          generatedAt: new Date().toISOString(),
          stoppedMachines,
          unassignedSpk,
          pendingPartSpk,
          recentActions,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    if (type === 'templates') {
      const search = (q.get('q') || '').trim();
      const freq = (q.get('freq') || 'ALL').trim();
      const page = parsePositivePage(q.get('page'), 1);
      const pageSize = parsePageSize(q.get('pageSize'), 25, 10, 100);
      const offset = (page - 1) * pageSize;
      const like = `%${search}%`;

      const [countRows, rows] = await Promise.all([
        sql`
          SELECT COUNT(*)::int AS total
          FROM master_task_list
          WHERE (${freq} = 'ALL' OR LOWER(frekuensi) = LOWER(${freq}))
            AND (
              ${search} = ''
              OR kode_task ILIKE ${like}
              OR equipment ILIKE ${like}
              OR sub_equipment ILIKE ${like}
              OR pekerjaan_pm ILIKE ${like}
            )
        `,
        sql`
          SELECT
            kode_task, kode_equipment, equipment, kode_sub_equipment, sub_equipment,
            frekuensi, pekerjaan_pm, metode_pemeriksaan, kriteria_standar,
            pelaksana_usulan, durasi_estimasi_menit, jumlah_personel,
            COALESCE(is_predictive, FALSE) AS is_predictive,
            parameter_ukur, satuan_ukur
          FROM master_task_list
          WHERE (${freq} = 'ALL' OR LOWER(frekuensi) = LOWER(${freq}))
            AND (
              ${search} = ''
              OR kode_task ILIKE ${like}
              OR equipment ILIKE ${like}
              OR sub_equipment ILIKE ${like}
              OR pekerjaan_pm ILIKE ${like}
            )
          ORDER BY kode_equipment ASC, kode_task ASC
          LIMIT ${pageSize} OFFSET ${offset}
        `,
      ]);

      return NextResponse.json(
        {
          rows,
          pagination: {
            page,
            pageSize,
            totalRows: Number(countRows[0]?.total || 0),
          },
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    return NextResponse.json({ error: 'Tipe laporan tidak dikenali.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat laporan';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
