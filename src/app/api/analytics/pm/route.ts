import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canViewAllCmms } from '@/lib/roles';
import {
  calculatePmCompliancePct,
  calculatePmCompletionPct,
  diffDaysCalendar,
  getTodayWibYmd,
  isValidYmd,
  resolvePdmDateStart,
  resolvePmPeriodWindow,
  shiftYmdCalendar,
  type PmAnalyticsFilterInput,
  type PmChartGranularity,
  type PmGroupMode,
  type PmMeasureTypeFilter,
  type PmPeriodPreset,
  type PmResultFilter,
  type PmStatusFilter,
} from '@/lib/pmAnalytics';

export function parsePmAnalyticsFilters(q: URLSearchParams): PmAnalyticsFilterInput {
  const rawPreset = (q.get('preset') || '').trim().toLowerCase();
  const validPresets: PmPeriodPreset[] = [
    'today',
    'this_week',
    'next_week',
    'this_month',
    'next_month',
    '7d',
    '30d',
    'custom',
  ];
  const fromParam = (q.get('from') || '').trim();
  const toParam = (q.get('to') || '').trim();

  let preset: PmPeriodPreset;
  if (validPresets.includes(rawPreset as PmPeriodPreset)) {
    preset = rawPreset as PmPeriodPreset;
  } else if (isValidYmd(fromParam) && isValidYmd(toParam)) {
    preset = 'custom';
  } else {
    preset = 'this_week';
  }

  const rawGran = (q.get('granularity') || 'daily').trim().toLowerCase();
  const granularity: PmChartGranularity =
    rawGran === 'weekly' || rawGran === 'monthly' ? rawGran : 'daily';

  const rawGroup = (q.get('groupMode') || 'equipment').trim().toLowerCase();
  const groupMode: PmGroupMode =
    rawGroup === 'technician' || rawGroup === 'date' || rawGroup === 'tasks'
      ? rawGroup
      : 'equipment';

  const rawStatus = (q.get('pmStatus') || 'ALL').trim().toUpperCase();
  const validStatus: PmStatusFilter[] = [
    'ALL',
    'UPCOMING',
    'DUE_TODAY',
    'COMPLETED_ON_TIME',
    'COMPLETED_LATE',
    'COMPLETED_UNKNOWN_TIME',
    'OVERDUE',
    'NG',
  ];
  const pmStatus: PmStatusFilter = validStatus.includes(rawStatus as PmStatusFilter)
    ? (rawStatus as PmStatusFilter)
    : 'ALL';

  const rawRes = (q.get('inspectionResult') || 'ALL').trim().toUpperCase();
  const inspectionResult: PmResultFilter =
    rawRes === 'OK' || rawRes === 'NG' || rawRes === 'PENDING' ? rawRes : 'ALL';

  const rawMType = (q.get('measurementType') || 'ALL').trim().toUpperCase();
  const measurementType: PmMeasureTypeFilter =
    rawMType === 'PREDICTIVE' || rawMType === 'NON_PREDICTIVE' ? rawMType : 'ALL';

  const rawSort = (q.get('sortKey') || 'date').trim().toLowerCase();
  const validSort = ['date', 'equipment', 'kode_task', 'frequency', 'responsible_party', 'status'] as const;
  const sortKey = validSort.includes(rawSort as (typeof validSort)[number])
    ? (rawSort as PmAnalyticsFilterInput['sortKey'])
    : 'date';
  const sortDir: 'asc' | 'desc' = (q.get('sortDir') || 'asc').trim().toLowerCase() === 'desc' ? 'desc' : 'asc';

  const page = Math.max(1, Number(q.get('page') || 1) || 1);
  const rawPageSize = Number(q.get('pageSize') || 15) || 15;
  const pageSize = [15, 25, 50, 100].includes(rawPageSize) ? rawPageSize : 15;

  const rawPdmP = (q.get('pdmPeriod') || '30d').trim().toLowerCase();
  const pdmPeriod: PmAnalyticsFilterInput['pdmPeriod'] =
    rawPdmP === '7d' ||
    rawPdmP === '30d' ||
    rawPdmP === '90d' ||
    rawPdmP === '6m' ||
    rawPdmP === '1y' ||
    rawPdmP === 'custom'
      ? rawPdmP
      : '30d';

  return {
    preset,
    from: fromParam,
    to: toParam,
    equipment: (q.get('equipment') || '').trim(),
    frequency: (q.get('frequency') || 'ALL').trim(),
    pic: (q.get('pic') || 'ALL').trim(),
    equipmentGroup: (q.get('equipmentGroup') || '').trim(),
    subEquipment: (q.get('subEquipment') || '').trim(),
    section: (q.get('section') || 'ALL').trim(),
    pmStatus,
    inspectionResult,
    measurementType,
    pmCategory: (q.get('pmCategory') || 'ALL').trim().toUpperCase(),
    granularity,
    groupMode,
    search: (q.get('search') || '').trim(),
    sortKey,
    sortDir,
    page,
    pageSize,
    pdmParameter: (q.get('pdmParameter') || '').trim(),
    pdmEquipment: (q.get('pdmEquipment') || '').trim(),
    pdmSubEquipment: (q.get('pdmSubEquipment') || '').trim(),
    pdmPeriod,
    pdmPage: Math.max(1, Number(q.get('pdmPage') || 1) || 1),
    pdmPageSize: Math.min(500, Math.max(20, Number(q.get('pdmPageSize') || 100) || 100)),
  };
}

function buildWhereClause(
  f: PmAnalyticsFilterInput,
  fromDate: string,
  toDate: string,
  todayYmd: string,
  effectivePic: string
) {
  const conds: string[] = [
    `COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(ARRAY(SELECT DISTINCT UPPER(TRIM(me.kode_equipment)) FROM master_equipment_sub me WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE') AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL))`,
    `j.date >= $1::date`,
    `j.date <= $2::date`,
  ];
  const params: unknown[] = [fromDate, toDate];
  const add = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (effectivePic && effectivePic !== 'ALL') {
    const p = add(effectivePic.toLowerCase());
    conds.push(`LOWER(TRIM(COALESCE(j.responsible_party, ''))) = ${p}`);
  }
  if (f.equipment) {
    const p = add(f.equipment.toUpperCase());
    conds.push(`UPPER(TRIM(COALESCE(j.equipment, ''))) = ${p}`);
  }
  if (f.equipmentGroup) {
    const p = add(f.equipmentGroup.toUpperCase());
    conds.push(`UPPER(TRIM(COALESCE(j.grup_equipment, ''))) = ${p}`);
  }
  if (f.subEquipment) {
    const p = add(f.subEquipment.toUpperCase());
    conds.push(`UPPER(TRIM(COALESCE(j.sub_equipment, ''))) = ${p}`);
  }
  if (f.frequency && f.frequency.toUpperCase() !== 'ALL') {
    const fu = f.frequency.toUpperCase();
    if (fu === 'NON_HARIAN') {
      conds.push(`LOWER(TRIM(COALESCE(j.frequency, ''))) <> 'harian'`);
    } else if (fu === 'HARIAN') {
      conds.push(`LOWER(TRIM(COALESCE(j.frequency, ''))) = 'harian'`);
    } else {
      const p = add(fu);
      conds.push(`UPPER(TRIM(COALESCE(j.frequency, ''))) = ${p}`);
    }
  }
  if (f.section && f.section.toUpperCase() !== 'ALL') {
    const p = add(f.section.toLowerCase());
    conds.push(`LOWER(TRIM(COALESCE(mt.seksi_line, 'Maintenance'))) = ${p}`);
  }
  if (f.measurementType === 'PREDICTIVE') {
    conds.push(`COALESCE(t.is_predictive, FALSE) = TRUE`);
  } else if (f.measurementType === 'NON_PREDICTIVE') {
    conds.push(`COALESCE(t.is_predictive, FALSE) = FALSE`);
  }
  if (f.pmCategory && f.pmCategory !== 'ALL') {
    if (f.pmCategory === 'SHUTDOWN') {
      conds.push(`LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(stop|shutdown|loto|off|mati)'`);
    } else if (f.pmCategory === 'STANDBY') {
      conds.push(`LOWER(COALESCE(j.kondisi_mesin, '')) ~ '(standby|praoperasi|pra-operasi)'`);
    } else if (f.pmCategory === 'RUNNING') {
      conds.push(`LOWER(COALESCE(j.kondisi_mesin, '')) ~ 'running'`);
    }
  }

  const pToday = add(todayYmd);
  conds.push(`${pToday}::date IS NOT NULL`);
  if (f.pmStatus === 'UPCOMING') {
    conds.push(`LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date > ${pToday}::date`);
  } else if (f.pmStatus === 'DUE_TODAY') {
    conds.push(`LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date = ${pToday}::date`);
  } else if (f.pmStatus === 'OVERDUE') {
    conds.push(`LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${pToday}::date`);
  } else if (f.pmStatus === 'COMPLETED_ON_TIME') {
    conds.push(
      `LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)`
    );
  } else if (f.pmStatus === 'COMPLETED_LATE') {
    conds.push(
      `LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' AND j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date > j.date`
    );
  } else if (f.pmStatus === 'COMPLETED_UNKNOWN_TIME') {
    conds.push(
      `LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' AND j.executed_at IS NULL`
    );
  } else if (f.pmStatus === 'NG') {
    conds.push(`(UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')`);
  }

  if (f.inspectionResult === 'NG') {
    conds.push(`(UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')`);
  } else if (f.inspectionResult === 'OK') {
    conds.push(
      `LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' AND NOT (UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')`
    );
  } else if (f.inspectionResult === 'PENDING') {
    conds.push(`LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open'`);
  }

  if (f.search) {
    const pSearch = add(`%${f.search.toLowerCase()}%`);
    conds.push(
      `(LOWER(COALESCE(j.kode_task, '')) LIKE ${pSearch}
        OR LOWER(COALESCE(j.equipment, '')) LIKE ${pSearch}
        OR LOWER(COALESCE(j.sub_equipment, '')) LIKE ${pSearch}
        OR LOWER(COALESCE(j.maintenance_task, '')) LIKE ${pSearch}
        OR LOWER(COALESCE(j.responsible_party, '')) LIKE ${pSearch})`
    );
  }

  return {
    whereSql: conds.join(' AND '),
    params,
    todayParamRef: pToday,
  };
}

export async function loadPmAnalyticsPayload(req: NextRequest, options?: { forExport?: boolean }) {
  const user = await getSessionUser();
  if (!user) {
    return { status: 401 as const, error: 'Sesi login berakhir. Silakan login ulang.' };
  }

  const canViewAll = canViewAllCmms(user.role_akses);
  const f = parsePmAnalyticsFilters(req.nextUrl.searchParams);
  const todayYmd = getTodayWibYmd();

  const effectivePic = canViewAll ? f.pic : user.nama_panggilan;

  const win = resolvePmPeriodWindow(f.preset, f.from, f.to, todayYmd);
  if ('error' in win) {
    return { status: 400 as const, error: win.error };
  }

  const fromDate = win.from;
  const toDate = win.to;
  const isFuturePeriod = fromDate > todayYmd;

  // Previous period for compliance trend comparison
  const prevTo = shiftYmdCalendar(fromDate, -1);
  const prevFrom = shiftYmdCalendar(prevTo, -(win.days - 1));

  const mainWhere = buildWhereClause(f, fromDate, toDate, todayYmd, effectivePic);
  const prevWhere = buildWhereClause(f, prevFrom, prevTo, todayYmd, effectivePic);

  const baseJoins = `
    FROM jadwal_pm j
    LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
    LEFT JOIN LATERAL (
      SELECT seksi_line, id_teknisi
      FROM master_teknisi
      WHERE LOWER(TRIM(COALESCE(nama_panggilan, ''))) = LOWER(TRIM(COALESCE(j.responsible_party, '')))
         OR LOWER(TRIM(COALESCE(nama_karyawan, ''))) = LOWER(TRIM(COALESCE(j.responsible_party, '')))
      LIMIT 1
    ) mt ON TRUE
  `;

  const tRef = mainWhere.todayParamRef;
  const ptRef = prevWhere.todayParamRef;

  const bucketExpr =
    f.granularity === 'monthly'
      ? `to_char(j.date, 'YYYY-MM')`
      : f.granularity === 'weekly'
        ? `to_char(date_trunc('week', j.date)::date, 'YYYY-MM-DD')`
        : `j.date::text`;

  const sortColMap: Record<PmAnalyticsFilterInput['sortKey'], string> = {
    date: 'j.date',
    equipment: 'j.equipment',
    kode_task: 'j.kode_task',
    frequency: 'j.frequency',
    responsible_party: 'j.responsible_party',
    status: 'j.status',
  };
  const orderCol = sortColMap[f.sortKey] || 'j.date';
  const orderDir = f.sortDir === 'desc' ? 'DESC' : 'ASC';

  const pdmFromYmd = resolvePdmDateStart(f.pdmPeriod, toDate, fromDate);
  const pdmPage = Math.max(1, f.pdmPage ?? 1);
  const pdmPageSize = Math.min(500, Math.max(20, f.pdmPageSize ?? 100));
  const pdmOffset = (pdmPage - 1) * pdmPageSize;
  const effectivePdmLimit = options?.forExport ? 15000 : pdmPageSize;
  const effectivePdmOffset = options?.forExport ? 0 : pdmOffset;
  const overdueRowsLimit = options?.forExport ? 15000 : 100;
  const ngRowsLimit = options?.forExport ? 15000 : 100;

  const [
    summaryRes,
    prevSummaryRes,
    seriesRes,
    equipCompRes,
    freqCompRes,
    techWorkloadRes,
    shiftDaysRes,
    overdueAgingRes,
    overdueRowsRes,
    ngRowsRes,
    ngSpkRefsRes,
    pdmMetaRes,
    pdmReadingsRes,
    pdmStatsRes,
    filterOptEquipRes,
    filterOptFreqRes,
    filterOptPicRes,
    filterOptSecRes,
  ] = await Promise.all([
    // 1. Summary KPIs
    sql.query(
      `
      SELECT
        COUNT(*)::int AS scheduled,
        COUNT(DISTINCT UPPER(TRIM(j.equipment)))::int AS machines_count,
        COUNT(*) FILTER (WHERE j.date <= ${tRef}::date)::int AS due_count,
        COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open')::int AS completed,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.date <= ${tRef}::date
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time_due,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.executed_at IS NOT NULL
            AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date > j.date
        )::int AS completed_late,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.executed_at IS NULL
        )::int AS completed_unknown_time,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date = ${tRef}::date
        )::int AS due_today,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date > ${tRef}::date
        )::int AS upcoming,
        COUNT(DISTINCT UPPER(TRIM(j.equipment))) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue_machines,
        MIN(j.date) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::text AS oldest_overdue_date,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open'
            AND NULLIF(TRIM(COALESCE(j.responsible_party, '')), '') IS NULL
        )::int AS unassigned_open,
        COUNT(*) FILTER (
          WHERE UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG'
        )::int AS ng_count,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND NOT (UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')
        )::int AS ok_count,
        COUNT(*) FILTER (WHERE COALESCE(t.is_predictive, FALSE) = TRUE)::int AS predictive_scheduled,
        COUNT(*) FILTER (WHERE j.nilai_aktual IS NOT NULL)::int AS predictive_filled,
        COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'NORMAL')::int AS eval_normal,
        COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'WARNING')::int AS eval_warning,
        COUNT(*) FILTER (WHERE UPPER(COALESCE(j.hasil_eval, '')) = 'NG')::int AS eval_ng,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0) * COALESCE(NULLIF(t.jumlah_personel, 0), 1)) / 60.0, 1)::float AS est_man_hours
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      `,
      mainWhere.params
    ),

    // 2. Previous period summary (for trend comparison when comparable)
    sql.query(
      `
      SELECT
        COUNT(*)::int AS scheduled,
        COUNT(*) FILTER (WHERE j.date <= ${ptRef}::date)::int AS due_count,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.date <= ${ptRef}::date
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time_due,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${ptRef}::date
        )::int AS overdue
      ${baseJoins}
      WHERE ${prevWhere.whereSql}
      `,
      prevWhere.params
    ),

    // 3. Schedule vs Actual / Workload Series
    sql.query(
      `
      SELECT
        ${bucketExpr} AS bucket,
        COUNT(*)::int AS scheduled,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.executed_at IS NOT NULL
            AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date > j.date
        )::int AS completed_late,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0) * COALESCE(NULLIF(t.jumlah_personel, 0), 1)) / 60.0, 1)::float AS est_man_hours
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      GROUP BY 1
      ORDER BY 1 ASC
      `,
      mainWhere.params
    ),

    // 4. Compliance by Equipment
    sql.query(
      `
      SELECT
        MAX(COALESCE(j.kode_equipment, '')) AS kode_equipment,
        UPPER(TRIM(j.equipment)) AS equipment,
        MAX(COALESCE(j.grup_equipment, '')) AS grup_equipment,
        COUNT(*)::int AS scheduled,
        COUNT(*) FILTER (WHERE j.date <= ${tRef}::date)::int AS due_count,
        COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open')::int AS completed,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.date <= ${tRef}::date
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time_due,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue,
        COUNT(*) FILTER (
          WHERE UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG'
        )::int AS ng_count,
        COUNT(*) FILTER (WHERE j.nilai_aktual IS NOT NULL)::int AS pdm_count,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0) * COALESCE(NULLIF(t.jumlah_personel, 0), 1)) / 60.0, 1)::float AS est_man_hours
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      GROUP BY UPPER(TRIM(j.equipment))
      ORDER BY equipment ASC
      `,
      mainWhere.params
    ),

    // 5. Compliance by Frequency
    sql.query(
      `
      SELECT
        COALESCE(NULLIF(TRIM(j.frequency), ''), 'Lainnya') AS frequency,
        COUNT(*)::int AS scheduled,
        COUNT(*) FILTER (WHERE j.date <= ${tRef}::date)::int AS due_count,
        COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open')::int AS completed,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.date <= ${tRef}::date
            AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
        )::int AS completed_on_time_due,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0) * COALESCE(NULLIF(t.jumlah_personel, 0), 1)) / 60.0, 1)::float AS est_man_hours
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      GROUP BY 1
      ORDER BY scheduled DESC
      `,
      mainWhere.params
    ),

    // 6. Technician Workload
    sql.query(
      `
      SELECT
        COALESCE(NULLIF(TRIM(j.responsible_party), ''), 'Belum Ditugaskan') AS technician,
        COALESCE(MAX(NULLIF(TRIM(mt.seksi_line), '')), 'Maintenance') AS section,
        MAX(mt.id_teknisi)::int AS id_teknisi,
        COUNT(*)::int AS assigned_pm,
        COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open')::int AS completed_pm,
        COUNT(*) FILTER (
          WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
        )::int AS overdue_pm,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0)) / 60.0, 1)::float AS est_duration_hours,
        ROUND(SUM(COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0) * COALESCE(NULLIF(t.jumlah_personel, 0), 1)) / 60.0, 1)::float AS est_man_hours,
        COUNT(DISTINCT UPPER(TRIM(j.equipment)))::int AS machines_count
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      GROUP BY 1
      ORDER BY est_man_hours DESC, assigned_pm DESC
      `,
      mainWhere.params
    ),

    // 7. Shift schedule items in selected date range (only approved/submitted schedules, excluding CT/IZ/OFF)
    sql`
      SELECT
        s.id_teknisi,
        COUNT(DISTINCT s.work_date) FILTER (
          WHERE UPPER(TRIM(COALESCE(s.shift_code, ''))) NOT IN ('', 'OFF', 'LIBUR', 'CUTI', 'CT', 'IZIN', 'IZ', 'SAKIT')
        )::int AS work_days,
        STRING_AGG(DISTINCT NULLIF(TRIM(s.shift_code), ''), ', ' ORDER BY NULLIF(TRIM(s.shift_code), '')) FILTER (
          WHERE UPPER(TRIM(COALESCE(s.shift_code, ''))) NOT IN ('', 'OFF', 'LIBUR', 'CUTI', 'CT', 'IZIN', 'IZ', 'SAKIT')
        ) AS shifts
      FROM shift_schedule_items s
      INNER JOIN shift_schedules ss ON ss.id = s.schedule_id
      WHERE s.work_date >= ${fromDate}::date
        AND s.work_date <= ${toDate}::date
        AND ss.status IN ('APPROVED_PLANT_MGR', 'SUBMITTED_HRD')
      GROUP BY s.id_teknisi
    `.catch(() => []),

    // 8. Overdue aging buckets (strictly active open tasks where date < today)
    sql.query(
      `
      SELECT
        COUNT(*) FILTER (WHERE (${tRef}::date - j.date) <= 1)::int AS lt_24h,
        COUNT(*) FILTER (WHERE (${tRef}::date - j.date) BETWEEN 2 AND 3)::int AS d1_3,
        COUNT(*) FILTER (WHERE (${tRef}::date - j.date) BETWEEN 4 AND 6)::int AS d3_7,
        COUNT(*) FILTER (WHERE (${tRef}::date - j.date) >= 7)::int AS gte_7d
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
        AND LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open'
        AND j.date < ${tRef}::date
      `,
      mainWhere.params
    ),

    // 9. Overdue top rows (lifted when exporting)
    sql.query(
      `
      SELECT
        j.id_jadwal, j.date::text AS date, j.kode_equipment, j.equipment, j.sub_equipment,
        j.kode_task, j.maintenance_task, j.frequency, j.responsible_party,
        COALESCE(mt.seksi_line, 'Maintenance') AS section,
        (${tRef}::date - j.date)::int AS overdue_days
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
        AND LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open'
        AND j.date < ${tRef}::date
      ORDER BY j.date ASC, j.equipment ASC
      LIMIT ${overdueRowsLimit}
      `,
      mainWhere.params
    ),

    // 10. NG Findings rows (lifted when exporting)
    sql.query(
      `
      SELECT
        j.id_jadwal, j.date::text AS date, j.kode_equipment, j.equipment, j.sub_equipment,
        j.kode_task, j.maintenance_task, j.frequency, j.responsible_party, j.status,
        j.comment, j.nilai_aktual, COALESCE(j.satuan_aktual, t.satuan_ukur) AS satuan,
        j.hasil_eval, j.executed_at, j.executed_by, t.parameter_ukur
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
        AND (UPPER(COALESCE(j.status, '')) LIKE '%NG%' OR UPPER(COALESCE(j.hasil_eval, '')) = 'NG')
      ORDER BY j.date DESC, j.id_jadwal DESC
      LIMIT ${ngRowsLimit}
      `,
      mainWhere.params
    ),

    // 11. Real SPK escalations generated by /api/pm PATCH (primary: ref_pm_key = 'PM-NG-<id_jadwal>', legacy fallback: masalah prefix)
    sql`
      SELECT no_spk, status, equipment, masalah, tanggal::text AS tanggal, ref_pm_key
      FROM spk_corrective
      WHERE ref_pm_key LIKE 'PM-NG-%'
         OR masalah LIKE '[TEMUAN NG PM %'
      ORDER BY no_spk DESC
      LIMIT 2000
    `.catch(() => []),

    // 12. All actual predictive parameter definitions from master_task_list
    sql`
      SELECT
        COALESCE(NULLIF(TRIM(parameter_ukur), ''), 'Parameter') AS parameter_ukur,
        COALESCE(NULLIF(TRIM(satuan_ukur), ''), '') AS satuan_ukur,
        COALESCE(NULLIF(TRIM(aturan_eval), ''), 'MAX_ONLY') AS aturan_eval,
        COUNT(*)::int AS task_count,
        MIN(batas_min)::float AS min_limit,
        MIN(batas_warning)::float AS warn_limit,
        MAX(batas_max)::float AS max_limit
      FROM master_task_list
      WHERE COALESCE(is_predictive, FALSE) = TRUE
      GROUP BY 1, 2, 3
      ORDER BY task_count DESC, parameter_ukur ASC
    `,

    // 13. Actual predictive readings (nullable-safe: preserves 0, excludes NULL)
    sql`
      SELECT
        j.id_jadwal,
        j.date::text AS date,
        j.executed_at,
        j.kode_equipment,
        j.equipment,
        j.sub_equipment,
        j.kode_task,
        j.maintenance_task,
        j.responsible_party,
        j.executed_by,
        j.nilai_aktual::float AS nilai_aktual,
        COALESCE(NULLIF(TRIM(j.satuan_aktual), ''), NULLIF(TRIM(t.satuan_ukur), ''), '') AS satuan,
        j.hasil_eval,
        j.comment,
        t.parameter_ukur,
        t.batas_min::float AS batas_min,
        t.batas_warning::float AS batas_warning,
        t.batas_max::float AS batas_max,
        t.aturan_eval
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE j.nilai_aktual IS NOT NULL
        AND j.date >= ${pdmFromYmd}::date
        AND j.date <= ${toDate}::date
        AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
        AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${effectivePic}))
        AND (${f.pdmEquipment} = '' OR UPPER(TRIM(j.equipment)) = UPPER(${f.pdmEquipment}))
        AND (${f.pdmSubEquipment} = '' OR UPPER(TRIM(j.sub_equipment)) = UPPER(${f.pdmSubEquipment}))
        AND (${f.pdmParameter} = '' OR LOWER(TRIM(COALESCE(t.parameter_ukur, ''))) = LOWER(${f.pdmParameter}))
      ORDER BY j.date DESC, j.executed_at DESC NULLS LAST, j.id_jadwal DESC
      LIMIT ${effectivePdmLimit} OFFSET ${effectivePdmOffset}
    `,

    // 13b. Full-period PdM summary KPIs & latest/previous values (untruncated)
    sql`
      WITH pdm_base AS (
        SELECT
          j.id_jadwal,
          j.date::text AS date,
          j.executed_at,
          j.nilai_aktual::float AS nilai_aktual,
          COALESCE(NULLIF(TRIM(j.satuan_aktual), ''), NULLIF(TRIM(t.satuan_ukur), ''), '') AS satuan,
          COALESCE(NULLIF(TRIM(t.parameter_ukur), ''), '') AS parameter_ukur,
          UPPER(COALESCE(j.hasil_eval, 'NO_STANDARD')) AS eval_status,
          t.batas_min::float AS batas_min,
          t.batas_warning::float AS batas_warning,
          t.batas_max::float AS batas_max,
          COALESCE(t.aturan_eval, 'MAX_ONLY') AS aturan_eval
        FROM jadwal_pm j
        LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
        WHERE j.nilai_aktual IS NOT NULL
          AND j.date >= ${pdmFromYmd}::date
          AND j.date <= ${toDate}::date
          AND COALESCE(UPPER(TRIM(j.kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${effectivePic}))
          AND (${f.pdmEquipment} = '' OR UPPER(TRIM(j.equipment)) = UPPER(${f.pdmEquipment}))
          AND (${f.pdmSubEquipment} = '' OR UPPER(TRIM(j.sub_equipment)) = UPPER(${f.pdmSubEquipment}))
          AND (${f.pdmParameter} = '' OR LOWER(TRIM(COALESCE(t.parameter_ukur, ''))) = LOWER(${f.pdmParameter}))
      ),
      ranked AS (
        SELECT *, ROW_NUMBER() OVER (ORDER BY date DESC, executed_at DESC NULLS LAST, id_jadwal DESC) AS rn
        FROM pdm_base
      ),
      agg AS (
        SELECT
          COUNT(*)::int AS total_count,
          AVG(nilai_aktual) AS avg_value,
          MIN(nilai_aktual) AS min_value,
          MAX(nilai_aktual) AS max_value,
          COUNT(*) FILTER (WHERE eval_status IN ('NG', 'WARNING'))::int AS out_of_spec_count,
          COUNT(DISTINCT LOWER(TRIM(satuan))) FILTER (WHERE satuan <> '')::int AS distinct_units,
          COUNT(DISTINCT LOWER(TRIM(parameter_ukur))) FILTER (WHERE parameter_ukur <> '')::int AS distinct_params
        FROM pdm_base
      )
      SELECT
        a.total_count, a.avg_value, a.min_value, a.max_value, a.out_of_spec_count,
        a.distinct_units, a.distinct_params,
        r1.nilai_aktual AS latest_value, r2.nilai_aktual AS prev_value,
        r1.satuan AS latest_unit, r1.date AS latest_date,
        r1.batas_min AS latest_batas_min, r1.batas_warning AS latest_batas_warning,
        r1.batas_max AS latest_batas_max, r1.aturan_eval AS latest_aturan_eval
      FROM agg a
      LEFT JOIN ranked r1 ON r1.rn = 1
      LEFT JOIN ranked r2 ON r2.rn = 2
    `,

    // 14-17. Filter option lists from master tables (fast, constant size)
    sql`
      SELECT DISTINCT UPPER(TRIM(equipment)) AS equipment, MAX(COALESCE(grup_equipment, '')) AS grup_equipment
      FROM master_equipment_sub
      WHERE NULLIF(TRIM(equipment), '') IS NOT NULL
        AND UPPER(TRIM(COALESCE(status_aset, 'ACTIVE'))) = 'ACTIVE'
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    sql`
      SELECT DISTINCT COALESCE(NULLIF(TRIM(frekuensi), ''), 'Lainnya') AS frequency
      FROM master_task_list
      WHERE NULLIF(TRIM(frekuensi), '') IS NOT NULL
      ORDER BY 1 ASC
    `,
    sql`
      SELECT DISTINCT nama_panggilan, COALESCE(NULLIF(TRIM(seksi_line), ''), 'Maintenance') AS section
      FROM master_teknisi
      WHERE aktif = TRUE AND NULLIF(TRIM(nama_panggilan), '') IS NOT NULL
      ORDER BY 1 ASC
    `,
    sql`
      SELECT DISTINCT COALESCE(NULLIF(TRIM(seksi_line), ''), 'Maintenance') AS section
      FROM master_teknisi
      WHERE aktif = TRUE
      ORDER BY 1 ASC
    `,
  ]);

  const sumRow = summaryRes[0] || {};
  const prevRow = prevSummaryRes[0] || {};

  const scheduled = Number(sumRow.scheduled || 0);
  const dueCount = Number(sumRow.due_count || 0);
  const completed = Number(sumRow.completed || 0);
  const completedOnTime = Number(sumRow.completed_on_time || 0);
  const completedOnTimeDue = Number(sumRow.completed_on_time_due || 0);
  const completedLate = Number(sumRow.completed_late || 0);
  const completedUnknownTime = Number(sumRow.completed_unknown_time || 0);
  const overdue = Number(sumRow.overdue || 0);
  const dueToday = Number(sumRow.due_today || 0);
  const upcoming = Number(sumRow.upcoming || 0);
  const ngCount = Number(sumRow.ng_count || 0);
  const okCount = Number(sumRow.ok_count || 0);
  const unassignedOpen = Number(sumRow.unassigned_open || 0);

  const completionRatePct = calculatePmCompletionPct(completed, scheduled);
  const compliancePct = calculatePmCompliancePct(completedOnTimeDue, dueCount);

  const prevDueCount = Number(prevRow.due_count || 0);
  const prevCompletedOnTimeDue = Number(prevRow.completed_on_time_due || 0);
  const prevCompliancePct = calculatePmCompliancePct(prevCompletedOnTimeDue, prevDueCount);

  // Nearest available schedule date when current filter range has 0 rows
  let nearestDate: string | null = null;
  if (scheduled === 0) {
    const [nextR, prevR] = await Promise.all([
      sql`
        SELECT MIN(date)::text AS d
        FROM jadwal_pm
        WHERE date > ${toDate}::date
          AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${effectivePic}))
          AND COALESCE(UPPER(TRIM(jadwal_pm.kode_equipment)), '') <> ALL(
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
          AND COALESCE(UPPER(TRIM(jadwal_pm.kode_equipment)), '') <> ALL(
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
      (nextR[0]?.d ? String(nextR[0].d).slice(0, 10) : null) ||
      (prevR[0]?.d ? String(prevR[0].d).slice(0, 10) : null);
  }

  // Server-side paginated detail rows (or full export cap)
  const limitVal = options?.forExport ? 15000 : f.pageSize;
  const offsetVal = options?.forExport ? 0 : (f.page - 1) * f.pageSize;
  const detailParams = [...mainWhere.params, limitVal, offsetVal];
  const pLim = `$${detailParams.length - 1}`;
  const pOff = `$${detailParams.length}`;

  const [detailRows, groupedSummaryRows] = await Promise.all([
    sql.query(
      `
      SELECT
        j.id_jadwal, j.date::text AS date, j.week_no, j.kode_equipment, j.equipment,
        j.grup_equipment, j.sub_equipment, j.kode_task, j.maintenance_task, j.frequency,
        j.kondisi_mesin, COALESCE(j.durasi_menit, t.durasi_estimasi_menit, 0)::int AS durasi_menit,
        COALESCE(NULLIF(t.jumlah_personel, 0), 1)::int AS jumlah_personel,
        j.responsible_party, j.status, j.comment, j.executed_at, j.executed_by,
        j.nilai_aktual::float AS nilai_aktual,
        COALESCE(NULLIF(TRIM(j.satuan_aktual), ''), NULLIF(TRIM(t.satuan_ukur), ''), '') AS satuan,
        j.hasil_eval,
        COALESCE(t.is_predictive, FALSE) AS is_predictive,
        t.parameter_ukur,
        CASE
          WHEN LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.executed_at IS NULL THEN 'COMPLETED_UNKNOWN_TIME'
          WHEN LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
            AND j.executed_at IS NOT NULL
            AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date > j.date THEN 'COMPLETED_LATE'
          WHEN LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open' THEN 'COMPLETED_ON_TIME'
          WHEN j.date < ${tRef}::date THEN 'OVERDUE'
          WHEN j.date = ${tRef}::date THEN 'DUE_TODAY'
          ELSE 'UPCOMING'
        END AS computed_status
      ${baseJoins}
      WHERE ${mainWhere.whereSql}
      ORDER BY ${orderCol} ${orderDir}, j.kode_equipment ASC, j.kode_task ASC
      LIMIT ${pLim} OFFSET ${pOff}
      `,
      detailParams
    ),
    f.groupMode === 'tasks' || options?.forExport
      ? Promise.resolve([])
      : sql.query(
          `
          SELECT
            ${
              f.groupMode === 'technician'
                ? `COALESCE(NULLIF(TRIM(j.responsible_party), ''), 'Belum Ditugaskan')`
                : f.groupMode === 'date'
                  ? `j.date::text`
                  : `UPPER(TRIM(j.equipment))`
            } AS group_key,
            MAX(COALESCE(j.responsible_party, '')) AS sample_pic,
            COUNT(*)::int AS total_tasks,
            COUNT(*) FILTER (WHERE j.date <= ${tRef}::date)::int AS due_tasks,
            COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open')::int AS completed_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) <> 'open'
                AND j.date <= ${tRef}::date
                AND (j.executed_at IS NOT NULL AND (j.executed_at AT TIME ZONE 'Asia/Jakarta')::date <= j.date)
            )::int AS completed_on_time_due,
            COUNT(*) FILTER (WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open')::int AS outstanding_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(TRIM(COALESCE(j.status, 'open'))) = 'open' AND j.date < ${tRef}::date
            )::int AS overdue_tasks
          ${baseJoins}
          WHERE ${mainWhere.whereSql}
          GROUP BY 1
          ORDER BY 1 ASC
          LIMIT 60
          `,
          mainWhere.params
        ),
  ]);

  // Format Compliance by Equipment
  const equipmentCompliance = equipCompRes.map((r) => {
    const due = Number(r.due_count || 0);
    const onTime = Number(r.completed_on_time_due || 0);
    return {
      kode_equipment: String(r.kode_equipment || ''),
      equipment: String(r.equipment || ''),
      grup_equipment: String(r.grup_equipment || ''),
      scheduled: Number(r.scheduled || 0),
      due,
      completed: Number(r.completed || 0),
      completedOnTime: onTime,
      overdue: Number(r.overdue || 0),
      ngCount: Number(r.ng_count || 0),
      pdmCount: Number(r.pdm_count || 0),
      estimatedManHours: Number(r.est_man_hours || 0),
      compliancePct: calculatePmCompliancePct(onTime, due),
    };
  });

  // Format Compliance by Frequency
  const frequencyCompliance = freqCompRes.map((r) => {
    const due = Number(r.due_count || 0);
    const onTime = Number(r.completed_on_time_due || 0);
    return {
      frequency: String(r.frequency || ''),
      scheduled: Number(r.scheduled || 0),
      due,
      completed: Number(r.completed || 0),
      completedOnTime: onTime,
      overdue: Number(r.overdue || 0),
      estimatedManHours: Number(r.est_man_hours || 0),
      compliancePct: calculatePmCompliancePct(onTime, due),
    };
  });

  // Format Technician Workload (per technician & aggregated per section)
  const shiftMap = new Map<number, { workDays: number; shifts: string }>();
  for (const s of shiftDaysRes) {
    shiftMap.set(Number(s.id_teknisi), {
      workDays: Number(s.work_days || 0),
      shifts: String(s.shifts || ''),
    });
  }

  const technicianWorkload = techWorkloadRes.map((r) => {
    const tid = r.id_teknisi ? Number(r.id_teknisi) : null;
    const sh = tid ? shiftMap.get(tid) : undefined;
    return {
      technician: String(r.technician || 'Belum Ditugaskan'),
      section: String(r.section || 'Maintenance'),
      shiftLabel: sh?.shifts || '—',
      scheduledShiftDays: sh?.workDays ?? null,
      assignedPm: Number(r.assigned_pm || 0),
      completedPm: Number(r.completed_pm || 0),
      overduePm: Number(r.overdue_pm || 0),
      estimatedDurationHours: Number(r.est_duration_hours || 0),
      estimatedManHours: Number(r.est_man_hours || 0),
      // Net Available PM Hours tidak diestimasi karena belum ada tabel alokasi waktu non-PM (corrective/project/cuti)
      availablePmHours: null as number | null,
      workloadPct: null as number | null,
      machinesCount: Number(r.machines_count || 0),
    };
  });

  const sectionMap = new Map<
    string,
    { section: string; technicians: number; assignedPm: number; completedPm: number; overduePm: number; estimatedManHours: number }
  >();
  for (const t of technicianWorkload) {
    const cur = sectionMap.get(t.section) ?? {
      section: t.section,
      technicians: 0,
      assignedPm: 0,
      completedPm: 0,
      overduePm: 0,
      estimatedManHours: 0,
    };
    cur.technicians += 1;
    cur.assignedPm += t.assignedPm;
    cur.completedPm += t.completedPm;
    cur.overduePm += t.overduePm;
    cur.estimatedManHours = Number((cur.estimatedManHours + t.estimatedManHours).toFixed(1));
    sectionMap.set(t.section, cur);
  }

  // Format NG Findings: primary match by ref_pm_key = 'PM-NG-' || id_jadwal,
  // fallback to legacy [TEMUAN NG PM <kode_task>] ONLY when ref_pm_key IS NULL and spk.tanggal >= pm.date
  const spkByRefKey = new Map<string, { no_spk: number; status: string }>();
  const legacySpksByTaskCode = new Map<string, Array<{ no_spk: number; status: string; tanggal: string }>>();
  for (const s of ngSpkRefsRes) {
    const refKey = s.ref_pm_key ? String(s.ref_pm_key).trim() : '';
    const entry = {
      no_spk: Number(s.no_spk),
      status: String(s.status || 'OPEN'),
      tanggal: String(s.tanggal || '').slice(0, 10),
    };
    if (refKey) {
      if (!spkByRefKey.has(refKey)) {
        spkByRefKey.set(refKey, { no_spk: entry.no_spk, status: entry.status });
      }
      continue;
    }
    const m = String(s.masalah || '').match(/^\[TEMUAN NG PM ([^\]]+)\]/);
    if (m && m[1]) {
      const arr = legacySpksByTaskCode.get(m[1]) || [];
      arr.push(entry);
      legacySpksByTaskCode.set(m[1], arr);
    }
  }

  const ngFindings = ngRowsRes.map((r) => {
    const idJadwal = Number(r.id_jadwal);
    const kodeTask = String(r.kode_task || '');
    const findingDate = String(r.date || '').slice(0, 10);
    let linked: { no_spk: number; status: string } | null =
      spkByRefKey.get(`PM-NG-${idJadwal}`) || null;
    if (!linked) {
      const legacyCandidates = legacySpksByTaskCode.get(kodeTask) || [];
      const legacyMatch = legacyCandidates.find(
        (sp) => !findingDate || !sp.tanggal || sp.tanggal >= findingDate
      );
      if (legacyMatch) {
        linked = { no_spk: legacyMatch.no_spk, status: legacyMatch.status };
      }
    }
    const agingDays = isValidYmd(findingDate) ? Math.max(0, diffDaysCalendar(findingDate, todayYmd)) : null;
    const followUpStatus = linked
      ? linked.status.toUpperCase() === 'CLOSED'
        ? 'VERIFIED_CLOSED'
        : 'SPK_CREATED'
      : 'OPEN_FINDING';
    return {
      id_jadwal: idJadwal,
      date: findingDate,
      kode_equipment: String(r.kode_equipment || ''),
      equipment: String(r.equipment || ''),
      sub_equipment: String(r.sub_equipment || ''),
      kode_task: kodeTask,
      maintenance_task: String(r.maintenance_task || ''),
      comment: String(r.comment || '—'),
      responsible_party: String(r.responsible_party || '—'),
      nilai_aktual: r.nilai_aktual !== null && r.nilai_aktual !== undefined ? Number(r.nilai_aktual) : null,
      satuan: String(r.satuan || ''),
      parameter_ukur: r.parameter_ukur ? String(r.parameter_ukur) : null,
      relatedSpkNo: linked?.no_spk ?? null,
      relatedSpkStatus: linked?.status ?? null,
      followUpStatus,
      agingDays,
    };
  });

  // Predictive KPI stats for current PdM filter
  const pdmList = [...pdmReadingsRes].reverse().map((r) => ({
    id_jadwal: Number(r.id_jadwal),
    date: String(r.date || '').slice(0, 10),
    executed_at: r.executed_at ? new Date(r.executed_at).toISOString() : null,
    kode_equipment: String(r.kode_equipment || ''),
    equipment: String(r.equipment || ''),
    sub_equipment: String(r.sub_equipment || ''),
    kode_task: String(r.kode_task || ''),
    maintenance_task: String(r.maintenance_task || ''),
    technician: String(r.executed_by || r.responsible_party || '—'),
    value: Number(r.nilai_aktual),
    unit: String(r.satuan || ''),
    parameter: String(r.parameter_ukur || 'Parameter'),
    evalStatus: r.hasil_eval ? String(r.hasil_eval).toUpperCase() : 'NO_STANDARD',
    batas_min: r.batas_min !== null && r.batas_min !== undefined ? Number(r.batas_min) : null,
    batas_warning: r.batas_warning !== null && r.batas_warning !== undefined ? Number(r.batas_warning) : null,
    batas_max: r.batas_max !== null && r.batas_max !== undefined ? Number(r.batas_max) : null,
    aturan_eval: String(r.aturan_eval || 'MAX_ONLY'),
    comment: r.comment ? String(r.comment) : null,
  }));

  const pdmStatsRow = pdmStatsRes[0] || {};
  const toNumOrNull = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const pdmTotalCount = Number(pdmStatsRow.total_count || 0);
  const distinctUnits = Number(pdmStatsRow.distinct_units || 0);
  const distinctParams = Number(pdmStatsRow.distinct_params || 0);
  const isMixedCrossUnit = f.pdmParameter === '' && (distinctUnits > 1 || distinctParams > 1);
  const latestPdmVal = isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.latest_value);
  const prevPdmVal = isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.prev_value);
  const avgPdmVal = isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.avg_value);
  const pdmSummary = {
    count: pdmTotalCount,
    mixedUnits: isMixedCrossUnit,
    latestValue: latestPdmVal,
    previousValue: prevPdmVal,
    delta:
      !isMixedCrossUnit && latestPdmVal !== null && prevPdmVal !== null
        ? Number((latestPdmVal - prevPdmVal).toFixed(2))
        : null,
    avgValue: avgPdmVal !== null ? Number(avgPdmVal.toFixed(2)) : null,
    minValue: isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.min_value),
    maxValue: isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.max_value),
    unit: isMixedCrossUnit ? '' : String(pdmStatsRow.latest_unit || ''),
    lastDate: pdmStatsRow.latest_date ? String(pdmStatsRow.latest_date).slice(0, 10) : null,
    batas_min: isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.latest_batas_min),
    batas_warning: isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.latest_batas_warning),
    batas_max: isMixedCrossUnit ? null : toNumOrNull(pdmStatsRow.latest_batas_max),
    aturan_eval: isMixedCrossUnit
      ? null
      : pdmStatsRow.latest_aturan_eval
        ? String(pdmStatsRow.latest_aturan_eval)
        : null,
  };

  // Dynamic deterministic Maintenance Insights (max 5)
  const insights: Array<{
    id: string;
    tone: 'danger' | 'warning' | 'info';
    textId: string;
    textEn: string;
    action: 'OVERDUE' | 'NG' | 'UNASSIGNED' | 'PDM' | 'WORKLOAD';
  }> = [];

  if (overdue > 0) {
    insights.push({
      id: 'overdue',
      tone: 'danger',
      textId: `${overdue} tugas PM terlambat pada ${Number(sumRow.overdue_machines || 0)} mesin (tertua sejak ${sumRow.oldest_overdue_date || '—'}).`,
      textEn: `${overdue} PM tasks are overdue across ${Number(sumRow.overdue_machines || 0)} machines (oldest due ${sumRow.oldest_overdue_date || '—'}).`,
      action: 'OVERDUE',
    });
  }
  const openNgCnt = ngFindings.filter((n) => n.followUpStatus === 'OPEN_FINDING').length;
  if (openNgCnt > 0) {
    insights.push({
      id: 'ng-open',
      tone: 'danger',
      textId: `${openNgCnt} temuan NG PM belum memiliki tiket SPK tindak lanjut.`,
      textEn: `${openNgCnt} NG findings have no follow-up corrective SPK yet.`,
      action: 'NG',
    });
  }
  const outOfSpecPdm = Number(pdmStatsRow.out_of_spec_count || 0);
  if (outOfSpecPdm > 0) {
    insights.push({
      id: 'pdm-alert',
      tone: 'warning',
      textId: `${outOfSpecPdm} pembacaan prediktif berada di zona Warning/NG pada periode pantau.`,
      textEn: `${outOfSpecPdm} predictive readings are in Warning/NG zones.`,
      action: 'PDM',
    });
  }
  if (unassignedOpen > 0) {
    insights.push({
      id: 'unassigned',
      tone: 'warning',
      textId: `${unassignedOpen} jadwal PM aktif belum memiliki PIC teknisi.`,
      textEn: `${unassignedOpen} active PM schedules have no assigned technician.`,
      action: 'UNASSIGNED',
    });
  }
  if (technicianWorkload[0] && scheduled > 0) {
    const topTech = technicianWorkload[0];
    insights.push({
      id: 'top-workload',
      tone: 'info',
      textId: `Beban PM terjadwal tertinggi: ${topTech.technician} (${topTech.assignedPm} tugas · estimasi ${topTech.estimatedManHours} man-hours).`,
      textEn: `Highest scheduled PM workload: ${topTech.technician} (${topTech.assignedPm} tasks · est. ${topTech.estimatedManHours} man-hours).`,
      action: 'WORKLOAD',
    });
  }

  const agingRow = overdueAgingRes[0] || {};
  const totalPages = Math.max(1, Math.ceil(scheduled / f.pageSize));

  return {
    status: 200 as const,
    data: {
      period: {
        preset: f.preset,
        from: fromDate,
        to: toDate,
        days: win.days,
        todayWib: todayYmd,
        isFuturePeriod,
      },
      summary: {
        scheduled,
        machinesCount: Number(sumRow.machines_count || 0),
        dueCount,
        completed,
        completedOnTime,
        completedOnTimeDue,
        completedLate,
        completedUnknownTime,
        overdue,
        overdueMachines: Number(sumRow.overdue_machines || 0),
        oldestOverdueDate: sumRow.oldest_overdue_date ? String(sumRow.oldest_overdue_date).slice(0, 10) : null,
        dueToday,
        upcoming,
        unassignedOpen,
        estimatedManHours: Number(sumRow.est_man_hours || 0),
        completionRatePct,
        compliancePct,
        previousCompliancePct: prevCompliancePct,
        previousDueCount: prevDueCount,
        previousOverdue: Number(prevRow.overdue || 0),
      },
      inspection: {
        totalInspected: completed,
        okCount,
        ngCount,
        pendingInspection: upcoming + dueToday + overdue,
        predictiveScheduled: Number(sumRow.predictive_scheduled || 0),
        predictiveFilled: Number(sumRow.predictive_filled || 0),
        evalNormal: Number(sumRow.eval_normal || 0),
        evalWarning: Number(sumRow.eval_warning || 0),
        evalNg: Number(sumRow.eval_ng || 0),
      },
      series: seriesRes.map((r) => ({
        bucket: String(r.bucket || ''),
        scheduled: Number(r.scheduled || 0),
        completedOnTime: Number(r.completed_on_time || 0),
        completedLate: Number(r.completed_late || 0),
        overdue: Number(r.overdue || 0),
        estimatedManHours: Number(r.est_man_hours || 0),
      })),
      equipmentCompliance,
      frequencyCompliance,
      technicianWorkload,
      sectionWorkload: [...sectionMap.values()].sort((a, b) => b.estimatedManHours - a.estimatedManHours),
      overdueAnalysis: {
        total: overdue,
        oldestDate: sumRow.oldest_overdue_date ? String(sumRow.oldest_overdue_date).slice(0, 10) : null,
        buckets: [
          { key: 'LT_24H', labelId: '< 24 jam (1 hari)', labelEn: '< 24 hours (1d)', count: Number(agingRow.lt_24h || 0) },
          { key: 'D1_3', labelId: '1 – <3 hari', labelEn: '1 – <3 days', count: Number(agingRow.d1_3 || 0) },
          { key: 'D3_7', labelId: '3 – <7 hari', labelEn: '3 – <7 days', count: Number(agingRow.d3_7 || 0) },
          { key: 'GTE_7D', labelId: '≥ 7 hari', labelEn: '≥ 7 days', count: Number(agingRow.gte_7d || 0) },
        ],
        rows: overdueRowsRes.map((r) => ({
          id_jadwal: Number(r.id_jadwal),
          date: String(r.date || '').slice(0, 10),
          kode_equipment: String(r.kode_equipment || ''),
          equipment: String(r.equipment || ''),
          sub_equipment: String(r.sub_equipment || ''),
          kode_task: String(r.kode_task || ''),
          maintenance_task: String(r.maintenance_task || ''),
          frequency: String(r.frequency || ''),
          responsible_party: String(r.responsible_party || ''),
          section: String(r.section || 'Maintenance'),
          overdueDays: Number(r.overdue_days || 0),
        })),
      },
      ngMonitoring: {
        totalNg: ngCount,
        openFindings: openNgCnt,
        spkCreated: ngFindings.filter((n) => n.followUpStatus === 'SPK_CREATED').length,
        verifiedClosed: ngFindings.filter((n) => n.followUpStatus === 'VERIFIED_CLOSED').length,
        rows: ngFindings,
      },
      predictive: {
        parameters: pdmMetaRes.map((r) => ({
          parameter: String(r.parameter_ukur || ''),
          unit: String(r.satuan_ukur || ''),
          rule: String(r.aturan_eval || 'MAX_ONLY'),
          taskCount: Number(r.task_count || 0),
          minLimit: r.min_limit !== null ? Number(r.min_limit) : null,
          warnLimit: r.warn_limit !== null ? Number(r.warn_limit) : null,
          maxLimit: r.max_limit !== null ? Number(r.max_limit) : null,
        })),
        summary: pdmSummary,
        readings: pdmList,
        pagination: {
          page: pdmPage,
          pageSize: pdmPageSize,
          totalRows: pdmTotalCount,
          totalPages: Math.max(1, Math.ceil(pdmTotalCount / pdmPageSize)),
        },
      },
      insights: insights.slice(0, 5),
      nearestDate,
      details: {
        groupMode: f.groupMode,
        groups: groupedSummaryRows.map((g) => {
          const due = Number(g.due_tasks || 0);
          const onTime = Number(g.completed_on_time_due || 0);
          return {
            key: String(g.group_key || ''),
            samplePic: String(g.sample_pic || ''),
            total: Number(g.total_tasks || 0),
            due,
            completed: Number(g.completed_tasks || 0),
            outstanding: Number(g.outstanding_tasks || 0),
            overdue: Number(g.overdue_tasks || 0),
            compliancePct: calculatePmCompliancePct(onTime, due),
          };
        }),
        rows: detailRows.map((r) => ({
          id_jadwal: Number(r.id_jadwal),
          date: String(r.date || '').slice(0, 10),
          week_no: String(r.week_no || ''),
          kode_equipment: String(r.kode_equipment || ''),
          equipment: String(r.equipment || ''),
          grup_equipment: String(r.grup_equipment || ''),
          sub_equipment: String(r.sub_equipment || ''),
          kode_task: String(r.kode_task || ''),
          maintenance_task: String(r.maintenance_task || ''),
          frequency: String(r.frequency || ''),
          kondisi_mesin: String(r.kondisi_mesin || ''),
          durasi_menit: Number(r.durasi_menit || 0),
          jumlah_personel: Number(r.jumlah_personel || 1),
          responsible_party: String(r.responsible_party || ''),
          status: String(r.status || 'Open'),
          computedStatus: String(r.computed_status || 'UPCOMING'),
          comment: r.comment ? String(r.comment) : null,
          executed_at: r.executed_at ? new Date(r.executed_at).toISOString() : null,
          executed_by: r.executed_by ? String(r.executed_by) : null,
          nilai_aktual: r.nilai_aktual !== null && r.nilai_aktual !== undefined ? Number(r.nilai_aktual) : null,
          satuan: String(r.satuan || ''),
          hasil_eval: r.hasil_eval ? String(r.hasil_eval) : null,
          is_predictive: Boolean(r.is_predictive),
          parameter_ukur: r.parameter_ukur ? String(r.parameter_ukur) : null,
        })),
        pagination: {
          page: Math.min(f.page, totalPages),
          pageSize: f.pageSize,
          totalRows: scheduled,
          totalPages,
        },
      },
      filterOptions: {
        equipments: filterOptEquipRes
          .filter(
            (r) =>
              !f.equipmentGroup ||
              String(r.grup_equipment || '').trim().toUpperCase() === f.equipmentGroup.trim().toUpperCase()
          )
          .map((r) => String(r.equipment)),
        equipmentGroups: [
          ...new Set(
            filterOptEquipRes
              .map((r) => String(r.grup_equipment || '').trim())
              .filter(Boolean)
          ),
        ].sort((a, b) => a.localeCompare(b, 'id')),
        frequencies: filterOptFreqRes.map((r) => String(r.frequency)),
        technicians: filterOptPicRes.map((r) => String(r.nama_panggilan)),
        sections: filterOptSecRes.map((r) => String(r.section)),
      },
      meta: {
        canViewAll,
      },
    },
  };
}

export async function GET(req: NextRequest) {
  try {
    const loaded = await loadPmAnalyticsPayload(req);
    if (loaded.status !== 200) {
      return NextResponse.json({ error: loaded.error }, { status: loaded.status });
    }
    return NextResponse.json(loaded.data, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat analitik PM.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
