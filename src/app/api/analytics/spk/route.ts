import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canViewAllCmms } from '@/lib/roles';
import {
  buildSpkAnalytics,
  type RawSpkRow,
  type RawStatusHistoryRow,
  type RawTechRow,
  type RepeatWindowDays,
  type SpkAnalyticsFilterInput,
  type SpkPeriodPreset,
  type SpkScopeKey,
  type TrendGranularity,
} from '@/lib/spkAnalytics';

export function parseSpkAnalyticsFilters(q: URLSearchParams): SpkAnalyticsFilterInput {
  const rawPeriod = (q.get('period') || 'this_month').trim().toLowerCase();
  const validPeriods: SpkPeriodPreset[] = [
    'today',
    'yesterday',
    '7d',
    '30d',
    'this_month',
    'last_month',
    'custom',
  ];
  const period: SpkPeriodPreset = validPeriods.includes(rawPeriod as SpkPeriodPreset)
    ? (rawPeriod as SpkPeriodPreset)
    : 'this_month';

  const rawScope = (q.get('scope') || 'ALL').trim().toUpperCase();
  const scope: SpkScopeKey =
    rawScope === 'PRODUCTION' || rawScope === 'UTILITY' ? rawScope : 'ALL';

  const rawGran = (q.get('granularity') || 'daily').trim().toLowerCase();
  const granularity: TrendGranularity =
    rawGran === 'weekly' || rawGran === 'monthly' ? rawGran : 'daily';

  const rawRep = Number(q.get('repeatDays') || 30);
  const repeatDays: RepeatWindowDays = rawRep === 7 ? 7 : rawRep === 90 ? 90 : 30;

  const rawAssigned = (q.get('assigned') || 'ALL').trim().toUpperCase();
  const assigned: 'ALL' | 'ASSIGNED' | 'UNASSIGNED' =
    rawAssigned === 'ASSIGNED' || rawAssigned === 'UNASSIGNED' ? rawAssigned : 'ALL';

  const rawPending = (q.get('pendingPart') || 'ALL').trim().toUpperCase();
  const pendingPart: 'ALL' | 'YES' | 'NO' =
    rawPending === 'YES' || rawPending === 'NO' ? rawPending : 'ALL';

  const rawQuick = (q.get('quickFilter') || 'ALL').trim().toUpperCase();
  const validQuick = ['ALL', 'OPEN', 'IN_PROGRESS', 'PENDING_PART', 'CLOSED', 'UNASSIGNED', 'GT_7D'] as const;
  const quickFilter = validQuick.includes(rawQuick as (typeof validQuick)[number])
    ? (rawQuick as SpkAnalyticsFilterInput['quickFilter'])
    : 'ALL';

  const rawSort = (q.get('sortKey') || 'no_spk').trim().toLowerCase();
  const validSort = ['no_spk', 'report_at', 'equipment', 'status', 'downtime', 'aging'] as const;
  const sortKey = validSort.includes(rawSort as (typeof validSort)[number])
    ? (rawSort as SpkAnalyticsFilterInput['sortKey'])
    : 'no_spk';

  const sortDir: 'asc' | 'desc' = (q.get('sortDir') || 'desc').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';

  const page = Math.max(1, Number(q.get('page') || 1) || 1);
  const rawPageSize = Number(q.get('pageSize') || 15) || 15;
  const pageSize = [15, 25, 50, 100].includes(rawPageSize) ? rawPageSize : 15;

  return {
    period,
    from: (q.get('from') || '').trim(),
    to: (q.get('to') || '').trim(),
    scope,
    machine: (q.get('machine') || '').trim(),
    status: (q.get('status') || 'ALL').trim().toUpperCase(),
    department: (q.get('department') || '').trim(),
    equipmentGroup: (q.get('equipmentGroup') || '').trim(),
    subEquipment: (q.get('subEquipment') || '').trim(),
    shift: (q.get('shift') || 'ALL').trim(),
    technician: (q.get('technician') || '').trim(),
    condition: (q.get('condition') || 'ALL').trim().toUpperCase(),
    assigned,
    pendingPart,
    quickFilter,
    search: (q.get('search') || '').trim(),
    sortKey,
    sortDir,
    page,
    pageSize,
    granularity,
    repeatDays,
  };
}

function parseCalendarDateUtcMs(ymd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

export async function loadSpkAnalyticsData(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return { status: 401 as const, error: 'Sesi login berakhir. Silakan login ulang.' };
  }

  const filter = parseSpkAnalyticsFilters(req.nextUrl.searchParams);
  const canViewAll = canViewAllCmms(user.role_akses);
  const nick = String(user.nama_panggilan || '').trim();
  const full = String(user.nama_karyawan || '').trim();

  // Batas lookback aman agar tidak menarik seluruh riwayat tabel (tetap mencakup periode pembanding, repeat window, & seluruh SPK aktif)
  const dayMs = 86400000;
  let cutoffYmd: string;
  if (filter.period === 'custom') {
    const fromMs = parseCalendarDateUtcMs(filter.from);
    const toMs = parseCalendarDateUtcMs(filter.to);
    if (fromMs === null || toMs === null || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return {
        status: 400 as const,
        error: 'Rentang tanggal kustom (from & to) tidak valid. Gunakan format YYYY-MM-DD dengan tanggal kalender yang benar.',
      };
    }
    if (toMs < fromMs) {
      return {
        status: 400 as const,
        error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.',
      };
    }
    const spanDays = Math.max(1, Math.ceil((toMs - fromMs) / dayMs));
    const lookbackDays = Math.max(filter.repeatDays + 15, spanDays + 15, 100);
    cutoffYmd = new Date(fromMs - lookbackDays * dayMs).toISOString().slice(0, 10);
  } else {
    const lookbackDays = filter.repeatDays + 95;
    cutoffYmd = new Date(Date.now() - lookbackDays * dayMs).toISOString().slice(0, 10);
  }

    const [spkRows, techRows, trackingRows, statusHistoryRows] = await Promise.all([
    sql`
      SELECT
        id_spk, no_spk, timestamp_input, departemen, shift,
        tanggal::text AS tanggal, jam_kejadian::text AS jam_kejadian,
        requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
        kondisi_mesin_saat_lapor, masalah, action,
        start_perbaikan, selesai_perbaikan, waktu_perbaikan_menit,
        teknisi, sparepart_dipakai, status, apakah_menunggu_part,
        waktu_datang_part, selesai_pasang_part, stop_at, ready_at,
        waktu_part_pertama_datang, waktu_part_lengkap, status_part_spk,
        closed_at, failure_category, root_cause
      FROM spk_corrective
      WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND (
          UPPER(TRIM(status)) <> 'CLOSED'
          OR tanggal >= ${cutoffYmd}::date
          OR closed_at >= (${cutoffYmd}::date AT TIME ZONE 'Asia/Jakarta')
          OR ready_at >= (${cutoffYmd}::date AT TIME ZONE 'Asia/Jakarta')
        )
        AND (
          ${canViewAll}
          OR NULLIF(TRIM(teknisi), '') IS NULL
          OR EXISTS (
            SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
            WHERE LOWER(TRIM(t)) = LOWER(${nick})
               OR LOWER(TRIM(t)) = LOWER(${full})
          )
        )
      ORDER BY no_spk DESC
    `,
    sql`
      SELECT
        id_teknisi, nama_karyawan, nama_panggilan,
        seksi_line, jabatan_role, role_akses, aktif
      FROM master_teknisi
      WHERE aktif = TRUE
      ORDER BY nama_panggilan ASC
    `,
    sql`SELECT started_at, CURRENT_TIMESTAMP AS as_of FROM availability_tracking WHERE singleton LIMIT 1`.catch(
      () => []
    ),
    sql`
      SELECT id, id_spk, from_status, to_status, changed_at, changed_by
      FROM spk_status_history
      WHERE changed_at >= (${cutoffYmd}::date - 7)::timestamptz
         OR id_spk IN (
           SELECT id_spk FROM spk_corrective
           WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
             AND UPPER(TRIM(status)) <> 'CLOSED'
         )
      ORDER BY changed_at ASC
    `.catch(() => []),
  ]);

  const asOfMs = trackingRows[0]?.as_of
    ? new Date(trackingRows[0].as_of).getTime()
    : Date.now();
  const startedAtMs = trackingRows[0]?.started_at
    ? new Date(trackingRows[0].started_at).getTime()
    : asOfMs;

  const result = buildSpkAnalytics({
    allRows: spkRows as unknown as RawSpkRow[],
    technicians: techRows as unknown as RawTechRow[],
    statusHistory: statusHistoryRows as unknown as RawStatusHistoryRow[],
    filter,
    now: asOfMs,
    trackingStartedAtMs: startedAtMs,
    canViewAllTechnicians: canViewAll,
    currentUserNickname: nick,
    currentUserFullName: full,
  });

  if ('error' in result) {
    return { status: 400 as const, error: result.error };
  }

  return { status: 200 as const, data: result, user };
}

export async function GET(req: NextRequest) {
  try {
    const loaded = await loadSpkAnalyticsData(req);
    if (loaded.status !== 200) {
      return NextResponse.json({ error: loaded.error }, { status: loaded.status });
    }
    // Jangan kirim allFilteredRows ke client untuk menjaga payload ringan
    const { details, ...rest } = loaded.data;
    return NextResponse.json(
      {
        ...rest,
        details: {
          rows: details.rows,
          pagination: details.pagination,
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat analitik SPK.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
