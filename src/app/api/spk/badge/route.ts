import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isCmmsAdmin, normalizeRole, type UserRole } from '@/lib/roles';
import { getSpkBadges } from '@/lib/spkBadge';

const emptyProcurementBadge = {
  pr_waiting_mgr: 0,
  pr_waiting_pm: 0,
  pr_rejected: 0,
  po_ready: 0,
  opname_draft: 0,
};

async function getShiftBadge(role: UserRole) {
  if (!isCmmsAdmin(role)) return undefined;
  const rows = await sql`
    SELECT status, COUNT(*)::int AS total, TO_CHAR(MIN(week_start), 'YYYY-MM-DD') AS first_week
    FROM shift_schedules
    WHERE (${role}::text IN ('MGR_MAINTENANCE', 'ADMIN') AND status = 'MENUNGGU_CHECK_MGR')
       OR (${role}::text = 'PLANT_MANAGER' AND status = 'MENUNGGU_APPROVE_PM')
       OR (${role}::text = 'STAFF_SUPERVISOR' AND (
         status = 'APPROVED_PLANT_MGR'
         OR (status = 'DRAFT' AND (rejected_at IS NOT NULL OR revision_no > 0))
       ))
    GROUP BY status
  `;
  const manager = rows.find(row => row.status === 'MENUNGGU_CHECK_MGR');
  const plant = rows.find(row => row.status === 'MENUNGGU_APPROVE_PM');
  const approved = rows.find(row => row.status === 'APPROVED_PLANT_MGR');
  const revision = rows.find(row => row.status === 'DRAFT');
  return {
    waitingMgr: Number(manager?.total ?? 0),
    waitingPm: Number(plant?.total ?? 0),
    approvedPm: Number(approved?.total ?? 0),
    revision: Number(revision?.total ?? 0),
    firstWeek: {
      waitingMgr: manager?.first_week,
      waitingPm: plant?.first_week,
      approvedPm: approved?.first_week,
      revision: revision?.first_week,
    },
  };
}

function isMissingRelationOrCol(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return code === '42P01' || code === '42703';
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });

  try {

    const role = normalizeRole(user.role_akses);
    const canSeeProcurementBadge = Boolean(user.is_system_admin) || role !== 'TEKNISI';
    const nick = String(user.nama_panggilan || '').trim().toLowerCase();
    const full = String(user.nama_karyawan || '').trim().toLowerCase();

    const [badges, procRows, partReadyRows, shift] = await Promise.all([
      getSpkBadges(user.id_teknisi),
      canSeeProcurementBadge
        ? sql`
            SELECT
              (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'MENUNGGU_CHECK_MGR') AS pr_waiting_mgr,
              (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'MENUNGGU_APPROVE_PM') AS pr_waiting_pm,
              (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'REJECTED') AS pr_rejected,
              (SELECT COUNT(*)::int FROM purchase_orders_monitoring WHERE current_status = 'Siap Dibuat PO') AS po_ready,
              (SELECT COUNT(*)::int FROM stock_opname_logs WHERE process_status = 'DRAFT') AS opname_draft
          `.catch((err) => {
            if (isMissingRelationOrCol(err)) return [emptyProcurementBadge];
            throw err;
          })
        : Promise.resolve([emptyProcurementBadge]),
      (role === 'STAFF_SUPERVISOR' || role === 'MGR_MAINTENANCE' || role === 'ADMIN'
        ? sql`
            SELECT COUNT(*)::int AS spk_part_ready
            FROM spk_corrective
            WHERE UPPER(TRIM(status)) = 'PENDING PART'
              AND UPPER(COALESCE(status_part_spk, '')) = 'LENGKAP'
          `
        : role === 'TEKNISI'
          ? sql`
              SELECT COUNT(*)::int AS spk_part_ready
              FROM spk_corrective s
              WHERE UPPER(TRIM(s.status)) = 'PENDING PART'
                AND UPPER(COALESCE(s.status_part_spk, '')) = 'LENGKAP'
                AND EXISTS (
                  SELECT 1
                  FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS tech(name)
                  WHERE TRIM(tech.name) <> ''
                    AND (
                      LOWER(TRIM(tech.name)) = ${nick}
                      OR LOWER(TRIM(tech.name)) = ${full}
                    )
                )
            `
          : Promise.resolve([{ spk_part_ready: 0 }])
      ).catch((err) => {
        if (isMissingRelationOrCol(err)) return [{ spk_part_ready: 0 }];
        throw err;
      }),
      getShiftBadge(role).catch((error) => {
        if (isMissingRelationOrCol(error)) return undefined;
        throw error;
      }),
    ]);

    const badge = badges[0];
    const proc = procRows[0] ?? emptyProcurementBadge;
    const spkPartReady = Number(partReadyRows[0]?.spk_part_ready ?? 0);

    return NextResponse.json(
      {
        badge: badge
          ? {
              userId: badge.userId,
              open: badge.open,
              pending: badge.pending,
              revision: badge.revision,
              unassignedOpen: badge.unassignedOpen,
              mineOpen: badge.mineOpen,
              breakdownUnassignedOpen: badge.breakdownUnassignedOpen,
              allOpen: badge.allOpen,
              spkPartReady,
              shift,
              procurement: {
                prWaitingMgr: Number(proc.pr_waiting_mgr ?? 0),
                prWaitingPm: Number(proc.pr_waiting_pm ?? 0),
                prRejected: Number(proc.pr_rejected ?? 0),
                poReady: Number(proc.po_ready ?? 0),
                opnameDraft: Number(proc.opname_draft ?? 0),
              },
            }
          : null,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    console.error('BADGE_FETCH_FAILED:', error);
    return NextResponse.json(
      { error: 'Gagal memuat data notifikasi terbaru.', code: 'BADGE_FETCH_FAILED' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
}
