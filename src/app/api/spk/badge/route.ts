import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { normalizeRole } from '@/lib/roles';
import { getSpkBadges } from '@/lib/spkBadge';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });

  const role = normalizeRole(user.role_akses);
  const nick = String(user.nama_panggilan || '').trim().toLowerCase();
  const full = String(user.nama_karyawan || '').trim().toLowerCase();

  const [badges, procRows, partReadyRows] = await Promise.all([
    getSpkBadges(user.id_teknisi),
    sql`
      SELECT
        (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'MENUNGGU_CHECK_MGR') AS pr_waiting_mgr,
        (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'MENUNGGU_APPROVE_PM') AS pr_waiting_pm,
        (SELECT COUNT(DISTINCT pp_no)::int FROM purchase_requests WHERE approval_status = 'REJECTED') AS pr_rejected,
        (SELECT COUNT(*)::int FROM purchase_orders_monitoring WHERE current_status = 'Siap Dibuat PO') AS po_ready,
        (SELECT COUNT(*)::int FROM stock_opname_logs WHERE process_status = 'DRAFT') AS opname_draft
    `.catch(() => [
      { pr_waiting_mgr: 0, pr_waiting_pm: 0, pr_rejected: 0, po_ready: 0, opname_draft: 0 },
    ]),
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
    ).catch(() => [{ spk_part_ready: 0 }]),
  ]);

  const badge = badges[0];
  const proc = procRows[0] || {};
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
}
