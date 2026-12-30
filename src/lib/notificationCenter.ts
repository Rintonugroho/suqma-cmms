import { sql } from '@/lib/db';
import { isCmmsAdmin, normalizeRole, type UserRole } from '@/lib/roles';
import {
  NOTIFICATION_PRIORITY_CONFIG,
  classifyNotificationGroup,
  type NotificationGroupKey,
  type NotificationModule,
  type NotificationPriority,
  type NotificationReferenceType,
  type NotificationTab,
} from '@/lib/notificationConfig';

export interface NotificationUserContext {
  id_teknisi: number;
  nama_panggilan: string;
  nama_karyawan: string;
  role_akses: string;
  is_system_admin?: boolean;
}

export interface NotificationMetadata {
  no_spk?: number;
  id_spk?: number;
  spk_version?: string;
  equipment?: string;
  sub_equipment?: string;
  masalah?: string;
  kondisi?: string;
  teknisi?: string | null;
  pp_no?: string;
  item_count?: number;
  po_no?: string;
  id_monitoring?: number;
  pm_date?: string;
  id_jadwal?: number;
  kode_task?: string;
  shift_week?: string;
  doc_no?: string;
  item_id?: string;
  current_stock?: number;
  min_stock?: number;
  can_assign_pic?: boolean;
  primary_action_label?: string;
  secondary_action_label?: string;
}

export interface NotificationItemDto {
  id_event: string;
  dedup_key: string;
  module: Exclude<NotificationModule, 'ALL'>;
  priority: NotificationPriority;
  event_type: string;
  title: string;
  body: string;
  reference_type: NotificationReferenceType;
  reference_id: string;
  reference_label: string;
  equipment: string | null;
  status_badge: string | null;
  metadata: NotificationMetadata;
  action_required: boolean;
  is_read: boolean;
  read_at: string | null;
  resolved_at: string | null;
  event_at: string;
  group_key: NotificationGroupKey;
}

export interface NotificationListResponse {
  generatedAt: string;
  storageMode: 'persisted' | 'fallback_live';
  migrationRequired: boolean;
  counts: {
    all: number;
    unread: number;
    actionRequired: number;
  };
  moduleCounts: Record<string, number>;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
  items: NotificationItemDto[];
}

interface EventCandidate {
  dedup_key: string;
  module: Exclude<NotificationModule, 'ALL'>;
  priority: NotificationPriority;
  event_type: string;
  title: string;
  body: string;
  neutral_body?: string;
  reference_type: NotificationReferenceType;
  reference_id: string;
  reference_label: string;
  equipment: string | null;
  status_badge: string | null;
  metadata: NotificationMetadata;
  action_required: boolean;
  target_url: string;
  neutral_target_url?: string;
  event_at: string;
}

const SPK_QUERY_LIMIT = 200;
const PM_QUERY_LIMIT = 150;
const PR_QUERY_LIMIT = 80;
const PO_QUERY_LIMIT = 80;
const SHIFT_QUERY_LIMIT = 30;
const PART_QUERY_LIMIT = 50;

function stripRoleMetadata(meta: NotificationMetadata): NotificationMetadata {
  const {
    can_assign_pic: _canAssign,
    primary_action_label: _primaryLabel,
    secondary_action_label: _secondaryLabel,
    ...neutral
  } = meta;
  void _canAssign;
  void _primaryLabel;
  void _secondaryLabel;
  return neutral;
}

function isNeutralActionableEvent(eventType: string): boolean {
  return (
    eventType !== 'SPK_CLOSED' &&
    eventType !== 'PO_PARTIAL'
  );
}

function projectRowForUser(
  eventType: string,
  storedMeta: NotificationMetadata,
  storedBody: string,
  isResolved: boolean,
  user: NotificationUserContext
): {
  body: string;
  metadata: NotificationMetadata;
  action_required: boolean;
} {
  const cleanMeta = stripRoleMetadata(storedMeta);
  if (isResolved) {
    return {
      body: storedBody,
      metadata: { ...cleanMeta, can_assign_pic: false },
      action_required: false,
    };
  }

  const role: UserRole = normalizeRole(user.role_akses);
  const admin = isCmmsAdmin(role);
  const isMgr = role === 'MGR_MAINTENANCE' || role === 'ADMIN';
  const isPm = role === 'PLANT_MANAGER';
  const isSpv = role === 'STAFF_SUPERVISOR';
  const isPurch = role === 'PURCHASING';
  const isViewer = role === 'VIEWER';
  const nick = String(user.nama_panggilan || '').trim().toLowerCase();
  const full = String(user.nama_karyawan || '').trim().toLowerCase();
  const teknisi = String(cleanMeta.teknisi || '').trim();
  const isUnassigned = !teknisi;
  const isMine = matchesUserTech(teknisi, nick, full);

  switch (eventType) {
    case 'SPK_STOP_TOTAL':
      return {
        body: storedBody,
        metadata: {
          ...cleanMeta,
          can_assign_pic: admin && isUnassigned,
          primary_action_label: admin && isUnassigned ? 'Tugaskan PIC' : 'Detail SPK',
          secondary_action_label: admin && isUnassigned ? 'Detail SPK' : undefined,
        },
        action_required: !isViewer && (isUnassigned || isMine),
      };
    case 'SPK_UNASSIGNED':
      return {
        body: storedBody,
        metadata: {
          ...cleanMeta,
          can_assign_pic: admin,
          primary_action_label: admin ? 'Tugaskan PIC' : 'Ambil / Detail SPK',
          secondary_action_label: admin ? 'Detail SPK' : undefined,
        },
        action_required: !isViewer,
      };
    case 'SPK_PART_READY':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buka SPK' },
        action_required: !isViewer && (isMgr || isSpv || isMine),
      };
    case 'SPK_ASSIGNED':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buka SPK' },
        action_required: !isViewer && isMine,
      };
    case 'SPK_CLOSED':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Detail SPK' },
        action_required: false,
      };
    case 'PM_NG_FINDING':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buka Checklist' },
        action_required: !isViewer,
      };
    case 'PM_OVERDUE':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buka PM' },
        action_required: !isViewer,
      };
    case 'PM_DUE_TODAY':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Kerjakan PM' },
        action_required: !isViewer,
      };
    case 'PP_WAITING_MGR':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: isMgr ? 'Periksa PP' : 'Lihat PP' },
        action_required: isMgr,
      };
    case 'PP_WAITING_PM':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: isPm ? 'Approve PP' : 'Lihat PP' },
        action_required: isPm,
      };
    case 'PP_REJECTED':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Periksa PP' },
        action_required: isSpv,
      };
    case 'PP_APPROVED':
      return {
        body: isPurch
          ? 'Siap diproses ke pembuatan Purchase Order.'
          : 'Pengajuan telah disetujui Plant Manager.',
        metadata: { ...cleanMeta, primary_action_label: isPurch ? 'Proses PO' : 'Lihat PP' },
        action_required: isPurch,
      };
    case 'PO_ETA_OVERDUE':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Cek PO' },
        action_required: isPurch || isMgr,
      };
    case 'PO_READY':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buat PO' },
        action_required: isPurch,
      };
    case 'PO_PARTIAL':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Monitor PO' },
        action_required: false,
      };
    case 'SHIFT_WAITING_MGR':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Periksa Jadwal' },
        action_required: isMgr,
      };
    case 'SHIFT_WAITING_PM':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: isPm ? 'Approve Jadwal' : 'Lihat Jadwal' },
        action_required: isPm,
      };
    case 'SHIFT_REVISION':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Revisi Jadwal' },
        action_required: isSpv,
      };
    case 'SHIFT_APPROVED':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Lihat Jadwal' },
        action_required: isSpv,
      };
    case 'PART_CRITICAL_LOW':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Cek Katalog' },
        action_required: !isViewer,
      };
    case 'OPNAME_DRAFT':
      return {
        body: storedBody,
        metadata: { ...cleanMeta, primary_action_label: 'Buka Opname' },
        action_required: isMgr || isPm || Boolean(user.is_system_admin),
      };
    default:
      return {
        body: storedBody,
        metadata: cleanMeta,
        action_required: false,
      };
  }
}

function isMissingRelation(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01' || code === '42703';
}

function toIso(raw: unknown): string {
  if (!raw) return new Date().toISOString();
  const d = raw instanceof Date ? raw : new Date(String(raw));
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function todayWibYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function matchesUserTech(rawTeknisi: unknown, nick: string, full: string): boolean {
  const list = String(rawTeknisi || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return false;
  return (Boolean(nick) && list.includes(nick)) || (Boolean(full) && list.includes(full));
}

function fmtShortDateId(ymd: string): string {
  const parts = ymd.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3) return ymd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/**
 * Mengumpulkan event notifikasi aktual berbasis peran pengguna (100% dari DB live,
 * tanpa duplikasi, dan memvalidasi hak akses sesuai role existing).
 */
async function collectRoleEventCandidates(
  user: NotificationUserContext
): Promise<{ candidates: EventCandidate[]; truncatedPrefixes: Set<string> }> {
  const role: UserRole = normalizeRole(user.role_akses);
  const admin = isCmmsAdmin(role);
  const isMgr = role === 'MGR_MAINTENANCE' || role === 'ADMIN';
  const isPm = role === 'PLANT_MANAGER';
  const isSpv = role === 'STAFF_SUPERVISOR';
  const isTech = role === 'TEKNISI';
  const isPurch = role === 'PURCHASING';
  const isViewer = role === 'VIEWER';

  const nick = String(user.nama_panggilan || '').trim().toLowerCase();
  const full = String(user.nama_karyawan || '').trim().toLowerCase();
  const today = todayWibYmd();
  const truncatedPrefixes = new Set<string>();

  const runLimited = async <T,>(
    prefix: string,
    limit: number,
    queryPromise: Promise<T[]>
  ): Promise<T[]> => {
    try {
      const rows = await queryPromise;
      if (rows.length >= limit) {
        truncatedPrefixes.add(prefix);
      }
      return rows;
    } catch {
      truncatedPrefixes.add(prefix);
      return [];
    }
  };

  const [
    spkRows,
    pmRows,
    prRows,
    poRows,
    shiftRows,
    partCritRows,
    opnameRows,
  ] = await Promise.all([
    runLimited(
      'spk',
      SPK_QUERY_LIMIT,
      sql`
        SELECT
          id_spk, no_spk, equipment, sub_equipment, kondisi_mesin_saat_lapor,
          masalah, teknisi, status, status_part_spk, jenis_spk,
          timestamp_input, stop_at, ready_at, closed_at, xmin::text AS version
        FROM spk_corrective
        WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          AND (
            UPPER(TRIM(status)) <> 'CLOSED'
            OR closed_at >= NOW() - interval '3 days'
          )
        ORDER BY
          CASE WHEN UPPER(TRIM(status)) <> 'CLOSED' THEN 0 ELSE 1 END,
          COALESCE(stop_at, timestamp_input, NOW()) DESC
        LIMIT ${SPK_QUERY_LIMIT}
      `
    ),

    runLimited(
      'pm',
      PM_QUERY_LIMIT,
      sql`
        SELECT
          id_jadwal, date::text AS date, kode_equipment, equipment, sub_equipment,
          kode_task, maintenance_task, responsible_party, status, hasil_eval,
          nilai_aktual, satuan_aktual, executed_at, executed_by
        FROM jadwal_pm
        WHERE (
          (LOWER(COALESCE(status, 'open')) = 'open' AND date <= ${today}::date)
          OR (UPPER(COALESCE(hasil_eval, '')) = 'NG' AND date >= (${today}::date - 7))
          OR (UPPER(COALESCE(status, '')) LIKE '%NG%' AND date >= (${today}::date - 7))
        )
        AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
              ARRAY(
                SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
                FROM master_equipment_sub me
                WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                  AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
              )
            )
        ORDER BY
          CASE WHEN UPPER(COALESCE(hasil_eval, '')) = 'NG' THEN 0 WHEN date < ${today}::date THEN 1 ELSE 2 END,
          date DESC
        LIMIT ${PM_QUERY_LIMIT}
      `
    ),

    !isTech
      ? runLimited(
          'pr',
          PR_QUERY_LIMIT,
          sql`
            SELECT
              pp_no,
              MAX(pp_date)::text AS pp_date,
              MAX(approval_status) AS approval_status,
              COUNT(*)::int AS item_count,
              MAX(COALESCE(equipment, '')) AS equipment,
              MAX(COALESCE(rejection_reason, '')) AS rejection_reason,
              MAX(COALESCE(updated_at, approved_at, checked_at, rejected_at, created_at)) AS event_ts
            FROM (
              SELECT
                pp_no, pp_date, approval_status, equipment, rejection_reason,
                created_at, checked_at, approved_at, rejected_at,
                COALESCE(rejected_at, approved_at, checked_at, created_at) AS updated_at
              FROM purchase_requests
              WHERE (
                approval_status IN ('MENUNGGU_CHECK_MGR', 'MENUNGGU_APPROVE_PM', 'REJECTED')
                OR (approval_status IN ('APPROVED', 'APPROVED_PLANT_MGR') AND approved_at >= NOW() - interval '7 days')
              )
            ) t
            GROUP BY pp_no
            ORDER BY event_ts DESC
            LIMIT ${PR_QUERY_LIMIT}
          `
        )
      : Promise.resolve([]),

    isPurch || isMgr || isPm || isViewer || user.is_system_admin
      ? runLimited(
          'po',
          PO_QUERY_LIMIT,
          sql`
            SELECT
              id_monitoring, pp_no, po_no, equipment, item_id, description,
              qty_ordered, qty_received, qty_remaining, eta_date::text AS eta_date,
              current_status, updated_at
            FROM purchase_orders_monitoring
            WHERE (
              current_status = 'Siap Dibuat PO'
              OR (eta_date IS NOT NULL AND eta_date < ${today}::date AND COALESCE(qty_remaining, 0) > 0 AND COALESCE(current_status, '') NOT IN ('Selesai', 'Diterima Lengkap', 'CLOSED', 'CANCELLED'))
              OR (COALESCE(qty_received, 0) > 0 AND COALESCE(qty_remaining, 0) > 0)
              OR (COALESCE(current_status, '') IN ('Selesai', 'Diterima Lengkap') AND updated_at >= NOW() - interval '3 days')
            )
            ORDER BY
              CASE WHEN eta_date IS NOT NULL AND eta_date < ${today}::date AND COALESCE(qty_remaining, 0) > 0 THEN 0 ELSE 1 END,
              updated_at DESC
            LIMIT ${PO_QUERY_LIMIT}
          `
        )
      : Promise.resolve([]),

    runLimited(
      'shift',
      SHIFT_QUERY_LIMIT,
      sql`
        SELECT
          s.id, s.doc_no, s.week_start::text AS week_start, s.week_end::text AS week_end,
          s.status, s.revision_no, s.rejected_at, s.rejection_note,
          COALESCE(s.approved_at, s.checked_at, s.submitted_at, s.rejected_at, s.updated_at, s.created_at) AS event_ts,
          EXISTS (
            SELECT 1 FROM shift_schedule_items si
            WHERE si.schedule_id = s.id AND si.id_teknisi = ${user.id_teknisi}
          ) AS includes_me
        FROM shift_schedules s
        WHERE (
          s.status IN ('MENUNGGU_CHECK_MGR', 'MENUNGGU_APPROVE_PM', 'APPROVED_PLANT_MGR')
          OR (s.status = 'DRAFT' AND (s.rejected_at IS NOT NULL OR s.revision_no > 0))
        )
        ORDER BY event_ts DESC
        LIMIT ${SHIFT_QUERY_LIMIT}
      `
    ),

    isMgr || isSpv || isViewer || user.is_system_admin
      ? runLimited(
          'part',
          PART_QUERY_LIMIT,
          sql`
            SELECT item_id, category, descriptions, equipment, current_stock, min_stock, updated_at
            FROM master_parts
            WHERE COALESCE(aktif, TRUE) = TRUE
              AND COALESCE(is_critical, FALSE) = TRUE
              AND COALESCE(current_stock, 0) <= COALESCE(min_stock, 0)
            ORDER BY COALESCE(current_stock, 0) ASC, updated_at DESC
            LIMIT ${PART_QUERY_LIMIT}
          `
        )
      : Promise.resolve([]),

    isMgr || isPm || user.is_system_admin
      ? sql`
          SELECT COUNT(*)::int AS draft_cnt
          FROM stock_opname_logs
          WHERE process_status = 'DRAFT'
        `.catch(() => {
          truncatedPrefixes.add('opname');
          return [];
        })
      : Promise.resolve([]),
  ]);

  const candidates: EventCandidate[] = [];

  // 1. SPK CORRECTIVE (Critical / High / Part Ready / Assigned / Completed)
  for (const r of spkRows) {
    const idSpk = Number(r.id_spk);
    const noSpk = Number(r.no_spk);
    const eq = String(r.equipment || 'Mesin').trim();
    const subEq = String(r.sub_equipment || '').trim();
    const status = String(r.status || 'OPEN').trim().toUpperCase();
    const kondisi = String(r.kondisi_mesin_saat_lapor || '').trim().toUpperCase();
    const masalah = String(r.masalah || '').trim();
    const teknisi = String(r.teknisi || '').trim();
    const partStatus = String(r.status_part_spk || '').trim().toUpperCase();
    const isBreakdown = kondisi.includes('BREAKDOWN') || kondisi.includes('STOP TOTAL');
    const isUnassigned = !teknisi;
    const isMine = matchesUserTech(teknisi, nick, full);
    const eventAt = toIso(status === 'CLOSED' ? r.closed_at : r.stop_at || r.timestamp_input);

    // Filter akses SPK untuk Purchasing (hanya relevan bila menunggu part)
    if (isPurch && status !== 'PENDING PART') continue;

    if (status !== 'CLOSED' && isBreakdown) {
      const canSee = isPm || isMgr || isSpv || isTech || isViewer;
      if (canSee) {
        candidates.push({
          dedup_key: `spk:stop:${idSpk}`,
          module: 'SPK',
          priority: 'CRITICAL',
          event_type: 'SPK_STOP_TOTAL',
          title: `${eq} berhenti`,
          body: masalah || 'Mesin mengalami stop total / breakdown kritis.',
          reference_type: 'SPK',
          reference_id: String(idSpk),
          reference_label: `SPK #${noSpk} · ${isUnassigned ? 'Belum ada PIC' : teknisi}`,
          equipment: eq,
          status_badge: 'STOP TOTAL',
          metadata: {
            id_spk: idSpk,
            no_spk: noSpk,
            spk_version: String(r.version || ''),
            equipment: eq,
            sub_equipment: subEq,
            masalah,
            kondisi: 'STOP TOTAL',
            teknisi: teknisi || null,
            can_assign_pic: admin && isUnassigned,
            primary_action_label: admin && isUnassigned ? 'Tugaskan PIC' : 'Detail SPK',
            secondary_action_label: admin && isUnassigned ? 'Detail SPK' : undefined,
          },
          action_required: !isViewer && (isUnassigned || isMine),
          target_url: `/dashboard?spk=${noSpk}`,
          event_at: eventAt,
        });
      }
      continue;
    }

    if (status === 'OPEN' && isUnassigned) {
      if (isMgr || isSpv || isTech || isViewer) {
        candidates.push({
          dedup_key: `spk:unassigned:${idSpk}`,
          module: 'SPK',
          priority: 'HIGH',
          event_type: 'SPK_UNASSIGNED',
          title: `SPK baru belum ada PIC`,
          body: masalah || `Laporan gangguan pada ${eq}.`,
          reference_type: 'SPK',
          reference_id: String(idSpk),
          reference_label: `SPK #${noSpk} · ${eq}`,
          equipment: eq,
          status_badge: 'OPEN',
          metadata: {
            id_spk: idSpk,
            no_spk: noSpk,
            spk_version: String(r.version || ''),
            equipment: eq,
            sub_equipment: subEq,
            masalah,
            kondisi: kondisi || 'ABNORMAL',
            teknisi: null,
            can_assign_pic: admin,
            primary_action_label: admin ? 'Tugaskan PIC' : 'Ambil / Detail SPK',
            secondary_action_label: admin ? 'Detail SPK' : undefined,
          },
          action_required: !isViewer,
          target_url: `/dashboard?spk=${noSpk}`,
          event_at: eventAt,
        });
      }
      continue;
    }

    if (status === 'PENDING PART' && partStatus === 'LENGKAP') {
      if (isMgr || isSpv || (isTech && isMine) || isViewer) {
        candidates.push({
          dedup_key: `spk:part-ready:${idSpk}`,
          module: 'INVENTORY',
          priority: 'SUCCESS',
          event_type: 'SPK_PART_READY',
          title: 'Sparepart tersedia',
          body: masalah || `Material untuk SPK #${noSpk} sudah lengkap.`,
          reference_type: 'SPK',
          reference_id: String(idSpk),
          reference_label: `${eq} · SPK #${noSpk}`,
          equipment: eq,
          status_badge: 'PART LENGKAP',
          metadata: {
            id_spk: idSpk,
            no_spk: noSpk,
            equipment: eq,
            sub_equipment: subEq,
            masalah,
            teknisi: teknisi || null,
            primary_action_label: 'Buka SPK',
          },
          action_required: !isViewer && (isMgr || isSpv || isMine),
          target_url: `/dashboard?spk=${noSpk}`,
          event_at: toIso(r.timestamp_input),
        });
      }
      continue;
    }

    if (status !== 'CLOSED' && isMine) {
      candidates.push({
        dedup_key: `spk:assigned:${idSpk}:${user.id_teknisi}`,
        module: 'SPK',
        priority: 'INFORMATION',
        event_type: 'SPK_ASSIGNED',
        title: `Tugas SPK: ${eq}`,
        body: masalah || 'Pekerjaan SPK ditugaskan kepada Anda.',
        reference_type: 'SPK',
        reference_id: String(idSpk),
        reference_label: `SPK #${noSpk} · ${status}`,
        equipment: eq,
        status_badge: status,
        metadata: {
          id_spk: idSpk,
          no_spk: noSpk,
          equipment: eq,
          sub_equipment: subEq,
          masalah,
          teknisi,
          primary_action_label: 'Buka SPK',
        },
        action_required: status === 'OPEN' || status === 'IN PROGRESS',
        target_url: `/dashboard?spk=${noSpk}`,
        event_at: eventAt,
      });
    } else if (status === 'CLOSED' && (isMgr || isSpv || isMine)) {
      candidates.push({
        dedup_key: `spk:closed:${idSpk}`,
        module: 'SPK',
        priority: 'SUCCESS',
        event_type: 'SPK_CLOSED',
        title: `SPK #${noSpk} selesai`,
        body: `${eq} — ${masalah || 'Perbaikan telah diselesaikan'}`,
        reference_type: 'SPK',
        reference_id: String(idSpk),
        reference_label: `SPK #${noSpk} · CLOSED`,
        equipment: eq,
        status_badge: 'SELESAI',
        metadata: {
          id_spk: idSpk,
          no_spk: noSpk,
          equipment: eq,
          primary_action_label: 'Detail SPK',
        },
        action_required: false,
        target_url: `/dashboard?spk=${noSpk}`,
        event_at: eventAt,
      });
    }
  }

  // 2. PREVENTIVE MAINTENANCE (Overdue, NG Finding, Due Today)
  for (const r of pmRows) {
    const idJadwal = Number(r.id_jadwal);
    const eq = String(r.equipment || 'Mesin').trim();
    const task = String(r.maintenance_task || 'Checklist PM').trim();
    const pmDate = String(r.date || '').slice(0, 10);
    const st = String(r.status || 'open').trim().toLowerCase();
    const evalUpper = String(r.hasil_eval || '').trim().toUpperCase();
    const isNg = evalUpper === 'NG' || st.includes('ng');
    const isPic = matchesUserTech(r.responsible_party, nick, full);
    const isOverdue = st === 'open' && pmDate < today;

    if (isNg && (isMgr || isSpv || isPic || isViewer)) {
      const valText =
        r.nilai_aktual !== null && r.nilai_aktual !== undefined
          ? ` (${r.nilai_aktual} ${String(r.satuan_aktual || '').trim()})`
          : '';
      candidates.push({
        dedup_key: `pm:ng:${idJadwal}`,
        module: 'PM',
        priority: 'CRITICAL',
        event_type: 'PM_NG_FINDING',
        title: `Temuan NG PM: ${eq}`,
        body: `${task}${valText}`,
        reference_type: 'PM',
        reference_id: String(idJadwal),
        reference_label: `PM ${pmDate} · ${String(r.kode_task || '')}`,
        equipment: eq,
        status_badge: 'NG',
        metadata: {
          id_jadwal: idJadwal,
          pm_date: pmDate,
          kode_task: String(r.kode_task || ''),
          equipment: eq,
          primary_action_label: 'Buka Checklist',
        },
        action_required: !isViewer,
        target_url: `/dashboard?pmDate=${pmDate}`,
        event_at: toIso(r.executed_at || `${pmDate}T08:00:00+07:00`),
      });
    } else if (isOverdue && (isMgr || isSpv || isPic || isViewer)) {
      candidates.push({
        dedup_key: `pm:overdue:${idJadwal}`,
        module: 'PM',
        priority: 'HIGH',
        event_type: 'PM_OVERDUE',
        title: `PM overdue: ${eq}`,
        body: task,
        reference_type: 'PM',
        reference_id: String(idJadwal),
        reference_label: `Jadwal ${fmtShortDateId(pmDate)} · ${String(r.responsible_party || '-')}`,
        equipment: eq,
        status_badge: 'OVERDUE',
        metadata: {
          id_jadwal: idJadwal,
          pm_date: pmDate,
          kode_task: String(r.kode_task || ''),
          equipment: eq,
          primary_action_label: 'Buka PM',
        },
        action_required: !isViewer,
        target_url: `/dashboard?pmDate=${pmDate}`,
        event_at: `${pmDate}T08:00:00+07:00`,
      });
    } else if (st === 'open' && pmDate === today && isPic) {
      candidates.push({
        dedup_key: `pm:due:${idJadwal}`,
        module: 'PM',
        priority: 'INFORMATION',
        event_type: 'PM_DUE_TODAY',
        title: `Jadwal PM hari ini: ${eq}`,
        body: task,
        reference_type: 'PM',
        reference_id: String(idJadwal),
        reference_label: `${pmDate} · ${String(r.kode_task || '')}`,
        equipment: eq,
        status_badge: 'HARI INI',
        metadata: {
          id_jadwal: idJadwal,
          pm_date: pmDate,
          kode_task: String(r.kode_task || ''),
          equipment: eq,
          primary_action_label: 'Kerjakan PM',
        },
        action_required: true,
        target_url: `/dashboard?pmDate=${pmDate}`,
        event_at: `${pmDate}T08:00:00+07:00`,
      });
    }
  }

  // 3. PURCHASE REQUESTS (Approval Manager / PM / Revision / Approved)
  for (const r of prRows) {
    const ppNo = String(r.pp_no || '').trim();
    if (!ppNo) continue;
    const st = String(r.approval_status || '').trim().toUpperCase();
    const count = Number(r.item_count || 1);
    const eventAt = toIso(r.event_ts);

    if (st === 'MENUNGGU_CHECK_MGR' && (isMgr || isViewer)) {
      candidates.push({
        dedup_key: `pr:wait-mgr:${ppNo}`,
        module: 'PROCUREMENT',
        priority: 'APPROVAL',
        event_type: 'PP_WAITING_MGR',
        title: 'PP menunggu pemeriksaan',
        body: String(r.equipment || 'Permintaan pembelian membutuhkan pemeriksaan Manager Maintenance.'),
        reference_type: 'PP',
        reference_id: ppNo,
        reference_label: `PP #${ppNo} · ${count} item`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'PERLU CHECK',
        metadata: {
          pp_no: ppNo,
          item_count: count,
          primary_action_label: isMgr ? 'Periksa PP' : 'Lihat PP',
        },
        action_required: isMgr,
        target_url: `/dashboard?section=sparepart&sub=PR&pp=${encodeURIComponent(ppNo)}`,
        event_at: eventAt,
      });
    } else if (st === 'MENUNGGU_APPROVE_PM' && (isPm || isMgr || isViewer)) {
      candidates.push({
        dedup_key: `pr:wait-pm:${ppNo}`,
        module: 'PROCUREMENT',
        priority: 'APPROVAL',
        event_type: 'PP_WAITING_PM',
        title: 'PP menunggu approval Plant Manager',
        body: 'Setelah disetujui, dokumen otomatis diteruskan ke Purchasing.',
        reference_type: 'PP',
        reference_id: ppNo,
        reference_label: `PP #${ppNo} · ${count} item`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'APPROVAL PM',
        metadata: {
          pp_no: ppNo,
          item_count: count,
          primary_action_label: isPm ? 'Approve PP' : 'Lihat PP',
        },
        action_required: isPm,
        target_url: `/dashboard?section=sparepart&sub=PR&pp=${encodeURIComponent(ppNo)}`,
        event_at: eventAt,
      });
    } else if (st === 'REJECTED' && (isSpv || isMgr)) {
      candidates.push({
        dedup_key: `pr:rejected:${ppNo}`,
        module: 'PROCUREMENT',
        priority: 'APPROVAL',
        event_type: 'PP_REJECTED',
        title: 'PP perlu revisi',
        body: String(r.rejection_reason || 'Cek catatan penolakan dan perbarui pengajuan.'),
        reference_type: 'PP',
        reference_id: ppNo,
        reference_label: `PP #${ppNo} · ${count} item`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'REVISI',
        metadata: {
          pp_no: ppNo,
          item_count: count,
          primary_action_label: 'Periksa PP',
        },
        action_required: isSpv,
        target_url: `/dashboard?section=sparepart&sub=PR&pp=${encodeURIComponent(ppNo)}`,
        event_at: eventAt,
      });
    } else if ((st === 'APPROVED' || st === 'APPROVED_PLANT_MGR') && (isPurch || isSpv || isMgr)) {
      candidates.push({
        dedup_key: `pr:approved:${ppNo}`,
        module: 'PROCUREMENT',
        priority: 'SUCCESS',
        event_type: 'PP_APPROVED',
        title: 'PP disetujui',
        body: isPurch ? 'Siap diproses ke pembuatan Purchase Order.' : 'Pengajuan telah disetujui Plant Manager.',
        neutral_body: 'Pengajuan telah disetujui Plant Manager.',
        reference_type: 'PP',
        reference_id: ppNo,
        reference_label: `PP #${ppNo} · ${count} item`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'APPROVED',
        metadata: {
          pp_no: ppNo,
          item_count: count,
          primary_action_label: isPurch ? 'Proses PO' : 'Lihat PP',
        },
        action_required: isPurch,
        target_url: `/dashboard?section=sparepart&sub=${isPurch ? 'PO' : 'PR'}`,
        neutral_target_url: `/dashboard?section=sparepart&sub=PR`,
        event_at: eventAt,
      });
    }
  }

  // 4. PURCHASE ORDERS MONITORING (Siap PO / ETA Overdue / Parsial / Selesai)
  for (const r of poRows) {
    const idMon = Number(r.id_monitoring);
    const poNo = String(r.po_no || r.pp_no || `MON-${idMon}`).trim();
    const st = String(r.current_status || '').trim();
    const eta = r.eta_date ? String(r.eta_date).slice(0, 10) : null;
    const qtyRem = Number(r.qty_remaining || 0);
    const qtyRec = Number(r.qty_received || 0);
    const isEtaOverdue = eta !== null && eta < today && qtyRem > 0 && !['Selesai', 'Diterima Lengkap', 'CLOSED', 'CANCELLED'].includes(st);

    if (isEtaOverdue) {
      candidates.push({
        dedup_key: `po:overdue:${idMon}`,
        module: 'PROCUREMENT',
        priority: 'HIGH',
        event_type: 'PO_ETA_OVERDUE',
        title: `ETA PO terlewat: ${String(r.item_id || poNo)}`,
        body: String(r.description || `Sisa qty ${qtyRem}, ETA ${eta}`),
        reference_type: 'PO',
        reference_id: String(idMon),
        reference_label: `PO ${poNo} · ETA ${eta}`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'OVERDUE',
        metadata: {
          id_monitoring: idMon,
          po_no: poNo,
          pp_no: r.pp_no ? String(r.pp_no) : undefined,
          primary_action_label: 'Cek PO',
        },
        action_required: isPurch || isMgr,
        target_url: '/dashboard?section=sparepart&sub=PO',
        event_at: toIso(r.updated_at || `${eta}T08:00:00+07:00`),
      });
    } else if (st === 'Siap Dibuat PO' && isPurch) {
      candidates.push({
        dedup_key: `po:ready:${idMon}`,
        module: 'PROCUREMENT',
        priority: 'INFORMATION',
        event_type: 'PO_READY',
        title: 'Item siap dibuat PO',
        body: String(r.description || `PP #${String(r.pp_no || '')}`),
        reference_type: 'PO',
        reference_id: String(idMon),
        reference_label: `PP #${String(r.pp_no || poNo)}`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'SIAP PO',
        metadata: {
          id_monitoring: idMon,
          pp_no: r.pp_no ? String(r.pp_no) : undefined,
          primary_action_label: 'Buat PO',
        },
        action_required: true,
        target_url: '/dashboard?section=sparepart&sub=PO',
        event_at: toIso(r.updated_at),
      });
    } else if (qtyRec > 0 && qtyRem > 0 && isPurch) {
      candidates.push({
        dedup_key: `po:partial:${idMon}`,
        module: 'PROCUREMENT',
        priority: 'INFORMATION',
        event_type: 'PO_PARTIAL',
        title: `Penerimaan parsial PO ${poNo}`,
        body: `Diterima ${qtyRec}, sisa ${qtyRem} · ${String(r.description || '')}`,
        reference_type: 'PO',
        reference_id: String(idMon),
        reference_label: `PO ${poNo}`,
        equipment: r.equipment ? String(r.equipment) : null,
        status_badge: 'PARSIAL',
        metadata: {
          id_monitoring: idMon,
          po_no: poNo,
          primary_action_label: 'Monitor PO',
        },
        action_required: false,
        target_url: '/dashboard?section=sparepart&sub=PO',
        event_at: toIso(r.updated_at),
      });
    }
  }

  // 5. JADWAL SHIFT (Approval / Revisi / Approved)
  for (const r of shiftRows) {
    const id = Number(r.id);
    const weekStart = String(r.week_start || '').slice(0, 10);
    const weekEnd = String(r.week_end || '').slice(0, 10);
    const rangeLabel = `${fmtShortDateId(weekStart)}–${fmtShortDateId(weekEnd)}`;
    const st = String(r.status || '').trim().toUpperCase();
    const includesMe = Boolean(r.includes_me);
    const eventAt = toIso(r.event_ts);

    if (st === 'MENUNGGU_CHECK_MGR' && (isMgr || isViewer)) {
      candidates.push({
        dedup_key: `shift:wait-mgr:${id}`,
        module: 'SHIFT',
        priority: 'APPROVAL',
        event_type: 'SHIFT_WAITING_MGR',
        title: 'Jadwal shift menunggu pemeriksaan',
        body: 'Perlu diperiksa sebelum diteruskan ke Plant Manager.',
        reference_type: 'SHIFT',
        reference_id: String(id),
        reference_label: rangeLabel,
        equipment: null,
        status_badge: 'PERLU CHECK',
        metadata: {
          shift_week: weekStart,
          doc_no: String(r.doc_no || ''),
          primary_action_label: 'Periksa Jadwal',
        },
        action_required: isMgr,
        target_url: `/dashboard?section=shift&week=${weekStart}`,
        event_at: eventAt,
      });
    } else if (st === 'MENUNGGU_APPROVE_PM' && (isPm || isMgr || isViewer)) {
      candidates.push({
        dedup_key: `shift:wait-pm:${id}`,
        module: 'SHIFT',
        priority: 'APPROVAL',
        event_type: 'SHIFT_WAITING_PM',
        title: 'Jadwal shift menunggu approval PM',
        body: 'Perlu persetujuan akhir jadwal mingguan.',
        reference_type: 'SHIFT',
        reference_id: String(id),
        reference_label: rangeLabel,
        equipment: null,
        status_badge: 'APPROVAL PM',
        metadata: {
          shift_week: weekStart,
          doc_no: String(r.doc_no || ''),
          primary_action_label: isPm ? 'Approve Jadwal' : 'Lihat Jadwal',
        },
        action_required: isPm,
        target_url: `/dashboard?section=shift&week=${weekStart}`,
        event_at: eventAt,
      });
    } else if (st === 'DRAFT' && isSpv) {
      candidates.push({
        dedup_key: `shift:revision:${id}:r${Number(r.revision_no || 0)}`,
        module: 'SHIFT',
        priority: 'APPROVAL',
        event_type: 'SHIFT_REVISION',
        title: 'Jadwal shift perlu revisi',
        body: String(r.rejection_note || 'Periksa catatan revisi lalu ajukan kembali.'),
        reference_type: 'SHIFT',
        reference_id: String(id),
        reference_label: rangeLabel,
        equipment: null,
        status_badge: 'REVISI',
        metadata: {
          shift_week: weekStart,
          doc_no: String(r.doc_no || ''),
          primary_action_label: 'Revisi Jadwal',
        },
        action_required: true,
        target_url: `/dashboard?section=shift&week=${weekStart}`,
        event_at: eventAt,
      });
    } else if (st === 'APPROVED_PLANT_MGR' && (isSpv || isMgr || isPm || (isTech && includesMe))) {
      candidates.push({
        dedup_key: `shift:approved:${id}`,
        module: 'SHIFT',
        priority: 'SUCCESS',
        event_type: 'SHIFT_APPROVED',
        title: 'Jadwal shift disetujui',
        body: rangeLabel,
        reference_type: 'SHIFT',
        reference_id: String(id),
        reference_label: String(r.doc_no || rangeLabel),
        equipment: null,
        status_badge: 'APPROVED',
        metadata: {
          shift_week: weekStart,
          doc_no: String(r.doc_no || ''),
          primary_action_label: 'Lihat Jadwal',
        },
        action_required: isSpv,
        target_url: `/dashboard?section=shift&week=${weekStart}`,
        event_at: eventAt,
      });
    }
  }

  // 6. SPAREPART KRITIS HABIS / DI BAWAH MIN STOK
  for (const r of partCritRows) {
    const itemId = String(r.item_id || '').trim();
    if (!itemId) continue;
    const stock = Number(r.current_stock || 0);
    const minStock = Number(r.min_stock || 0);
    candidates.push({
      dedup_key: `part:crit:${itemId}`,
      module: 'INVENTORY',
      priority: 'HIGH',
      event_type: 'PART_CRITICAL_LOW',
      title: stock <= 0 ? `Sparepart kritis habis` : `Sparepart kritis menipis`,
      body: String(r.descriptions || itemId),
      reference_type: 'PART',
      reference_id: itemId,
      reference_label: `${itemId} · Stok ${stock}/${minStock}`,
      equipment: r.equipment ? String(r.equipment) : null,
      status_badge: stock <= 0 ? 'HABIS' : 'MIN STOK',
      metadata: {
        item_id: itemId,
        current_stock: stock,
        min_stock: minStock,
        primary_action_label: 'Cek Katalog',
      },
      action_required: !isViewer,
      target_url: '/dashboard?section=sparepart&sub=KATALOG',
      event_at: toIso(r.updated_at),
    });
  }

  // 7. DRAFT STOCK OPNAME
  const opnameDraft = Number(opnameRows[0]?.draft_cnt || 0);
  if (opnameDraft > 0 && (isMgr || isPm || user.is_system_admin)) {
    candidates.push({
      dedup_key: `opname:draft:active`,
      module: 'INVENTORY',
      priority: 'APPROVAL',
      event_type: 'OPNAME_DRAFT',
      title: 'Draf Stock Opname menunggu posting',
      body: `${opnameDraft} sesi opname perlu review selisih sebelum penyesuaian stok.`,
      reference_type: 'OPNAME',
      reference_id: 'DRAFT',
      reference_label: `${opnameDraft} draf aktif`,
      equipment: null,
      status_badge: 'DRAFT',
      metadata: {
        primary_action_label: 'Buka Opname',
      },
      action_required: true,
      target_url: '/dashboard?section=sparepart&sub=OPNAME',
      event_at: new Date().toISOString(),
    });
  }

  return { candidates, truncatedPrefixes };
}

function sortNotifications(items: NotificationItemDto[]): NotificationItemDto[] {
  return [...items].sort((a, b) => {
    const aCrit = a.priority === 'CRITICAL' && !a.resolved_at ? 0 : 1;
    const bCrit = b.priority === 'CRITICAL' && !b.resolved_at ? 0 : 1;
    if (aCrit !== bCrit) return aCrit - bCrit;

    const timeDiff = Date.parse(b.event_at) - Date.parse(a.event_at);
    if (timeDiff !== 0) return timeDiff;

    return NOTIFICATION_PRIORITY_CONFIG[a.priority].rank - NOTIFICATION_PRIORITY_CONFIG[b.priority].rank;
  });
}

function filterAndPaginate(
  allItems: NotificationItemDto[],
  opts: { tab: NotificationTab; module: NotificationModule; page: number; pageSize: number }
): NotificationListResponse['counts'] & {
  moduleCounts: Record<string, number>;
  pagination: NotificationListResponse['pagination'];
  items: NotificationItemDto[];
} {
  const unread = allItems.filter((i) => !i.is_read && !i.resolved_at).length;
  const actionRequired = allItems.filter((i) => i.action_required && !i.resolved_at).length;

  const moduleCounts: Record<string, number> = { ALL: allItems.length };
  for (const it of allItems) {
    moduleCounts[it.module] = (moduleCounts[it.module] || 0) + 1;
  }

  let filtered = allItems;
  if (opts.module !== 'ALL') {
    filtered = filtered.filter((i) => i.module === opts.module);
  }
  if (opts.tab === 'unread') {
    filtered = filtered.filter((i) => !i.is_read && !i.resolved_at);
  } else if (opts.tab === 'action') {
    filtered = filtered.filter((i) => i.action_required && !i.resolved_at);
  }

  const sorted = sortNotifications(filtered);
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / opts.pageSize));
  const pageSafe = Math.min(opts.page, totalPages);
  const start = (pageSafe - 1) * opts.pageSize;
  const paged = sorted.slice(start, start + opts.pageSize);

  return {
    all: allItems.length,
    unread,
    actionRequired,
    moduleCounts,
    pagination: {
      page: pageSafe,
      pageSize: opts.pageSize,
      total,
      totalPages,
      hasMore: pageSafe < totalPages,
    },
    items: paged,
  };
}

export async function getNotificationsForUser(
  user: NotificationUserContext,
  opts: { tab: NotificationTab; module: NotificationModule; page: number; pageSize: number }
): Promise<NotificationListResponse> {
  const nowMs = Date.now();
  const { candidates, truncatedPrefixes } = await collectRoleEventCandidates(user);
  const candidateByKey = new Map(candidates.map((c) => [c.dedup_key, c]));

  try {
    // Bulk upsert event netral (role-agnostic) & penerima secara kondisional
    const activeKeys = Array.from(new Set(candidates.map((c) => c.dedup_key)));
    if (candidates.length > 0) {
      const candidatesJson = JSON.stringify(
        candidates.map((c) => ({
          dedup_key: c.dedup_key,
          module: c.module,
          priority: c.priority,
          event_type: c.event_type,
          title: c.title,
          body: c.neutral_body ?? c.body,
          reference_type: c.reference_type,
          reference_id: c.reference_id,
          reference_label: c.reference_label,
          equipment: c.equipment,
          status_badge: c.status_badge,
          metadata: stripRoleMetadata(c.metadata),
          action_required: isNeutralActionableEvent(c.event_type),
          target_url: c.neutral_target_url ?? c.target_url,
          event_at: c.event_at,
        }))
      );

      await sql`
        WITH incoming AS (
          SELECT DISTINCT ON (x.dedup_key)
            x.dedup_key,
            x.module,
            x.priority,
            x.event_type,
            x.title,
            x.body,
            x.reference_type,
            x.reference_id,
            x.reference_label,
            x.equipment,
            x.status_badge,
            x.metadata,
            x.action_required,
            x.target_url,
            x.event_at
          FROM jsonb_to_recordset(${candidatesJson}::jsonb) AS x(
            dedup_key TEXT,
            module TEXT,
            priority TEXT,
            event_type TEXT,
            title TEXT,
            body TEXT,
            reference_type TEXT,
            reference_id TEXT,
            reference_label TEXT,
            equipment TEXT,
            status_badge TEXT,
            metadata JSONB,
            action_required BOOLEAN,
            target_url TEXT,
            event_at TIMESTAMPTZ
          )
          ORDER BY x.dedup_key
        ),
        ins_new AS (
          INSERT INTO notification_events (
            dedup_key, module, priority, event_type, title, body,
            reference_type, reference_id, reference_label, equipment,
            status_badge, metadata, action_required, target_url, event_at, resolved_at, updated_at
          )
          SELECT
            i.dedup_key, i.module, i.priority, i.event_type, i.title, i.body,
            i.reference_type, i.reference_id, i.reference_label, i.equipment,
            i.status_badge, i.metadata, i.action_required, i.target_url,
            i.event_at, NULL, NOW()
          FROM incoming i
          ON CONFLICT (dedup_key) DO NOTHING
          RETURNING id_event
        ),
        upd_changed AS (
          UPDATE notification_events e
          SET
            title = i.title,
            body = i.body,
            reference_label = i.reference_label,
            status_badge = i.status_badge,
            metadata = i.metadata,
            action_required = i.action_required,
            priority = i.priority,
            resolved_at = NULL,
            updated_at = NOW()
          FROM incoming i
          WHERE e.dedup_key = i.dedup_key
            AND (
              e.resolved_at IS NOT NULL
              OR e.title IS DISTINCT FROM i.title
              OR e.body IS DISTINCT FROM i.body
              OR e.reference_label IS DISTINCT FROM i.reference_label
              OR e.status_badge IS DISTINCT FROM i.status_badge
              OR e.metadata IS DISTINCT FROM i.metadata
              OR e.action_required IS DISTINCT FROM i.action_required
              OR e.priority IS DISTINCT FROM i.priority
            )
          RETURNING e.id_event
        )
        SELECT 1 AS ok
      `;

      await sql`
        INSERT INTO notification_recipients (id_event, id_teknisi)
        SELECT e.id_event, ${user.id_teknisi}
        FROM notification_events e
        WHERE e.dedup_key = ANY(${activeKeys}::text[])
          AND NOT EXISTS (
            SELECT 1
            FROM notification_recipients r
            WHERE r.id_event = e.id_event
              AND r.id_teknisi = ${user.id_teknisi}
          )
        ON CONFLICT (id_event, id_teknisi) DO NOTHING
      `;
    }

    // Hapus penerima HANYA untuk user ini bila event tidak lagi relevan/aktif baginya
    // (JANGAN resolve notification_events global yang dipakai user lain, dan jangan hapus prefix yang terkena SQL LIMIT)
    const truncatedArr = Array.from(truncatedPrefixes);
    if (activeKeys.length > 0) {
      await sql`
        DELETE FROM notification_recipients r
        USING notification_events e
        WHERE r.id_event = e.id_event
          AND r.id_teknisi = ${user.id_teknisi}
          AND e.resolved_at IS NULL
          AND NOT (e.dedup_key = ANY(${activeKeys}::text[]))
          AND NOT (split_part(e.dedup_key, ':', 1) = ANY(${truncatedArr}::text[]))
      `;
    } else {
      await sql`
        DELETE FROM notification_recipients r
        USING notification_events e
        WHERE r.id_event = e.id_event
          AND r.id_teknisi = ${user.id_teknisi}
          AND e.resolved_at IS NULL
          AND NOT (split_part(e.dedup_key, ':', 1) = ANY(${truncatedArr}::text[]))
      `;
    }

    const dbRows = await sql`
      SELECT
        e.id_event::text AS id_event,
        e.dedup_key,
        e.module,
        e.priority,
        e.event_type,
        e.title,
        e.body,
        e.reference_type,
        e.reference_id,
        e.reference_label,
        e.equipment,
        e.status_badge,
        e.metadata,
        e.action_required,
        e.event_at,
        e.resolved_at,
        r.read_at
      FROM notification_recipients r
      INNER JOIN notification_events e ON e.id_event = r.id_event
      WHERE r.id_teknisi = ${user.id_teknisi}
        AND (e.resolved_at IS NULL OR e.resolved_at >= NOW() - interval '14 days')
      ORDER BY e.event_at DESC
      LIMIT 300
    `;

    const mapped: NotificationItemDto[] = dbRows.map((row) => {
      const dedupKey = String(row.dedup_key);
      const eventType = String(row.event_type || '');
      const eventAtIso = toIso(row.event_at);
      const resolvedAtIso = row.resolved_at ? toIso(row.resolved_at) : null;
      const prio = (String(row.priority || 'INFORMATION').toUpperCase() as NotificationPriority);
      const storedMeta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as NotificationMetadata;
      const storedBody = String(row.body || '');
      const cand = !resolvedAtIso ? candidateByKey.get(dedupKey) : undefined;
      const projected = cand
        ? {
            body: cand.body,
            metadata: { ...stripRoleMetadata(storedMeta), ...cand.metadata },
            action_required: cand.action_required,
          }
        : projectRowForUser(eventType, storedMeta, storedBody, Boolean(resolvedAtIso), user);

      return {
        id_event: String(row.id_event),
        dedup_key: dedupKey,
        module: String(row.module || 'SPK') as NotificationItemDto['module'],
        priority: prio in NOTIFICATION_PRIORITY_CONFIG ? prio : 'INFORMATION',
        event_type: eventType,
        title: String(row.title || ''),
        body: projected.body,
        reference_type: String(row.reference_type || 'SPK') as NotificationReferenceType,
        reference_id: String(row.reference_id || ''),
        reference_label: String(row.reference_label || ''),
        equipment: row.equipment ? String(row.equipment) : null,
        status_badge: row.status_badge ? String(row.status_badge) : null,
        metadata: projected.metadata,
        action_required: projected.action_required,
        is_read: Boolean(row.read_at),
        read_at: row.read_at ? toIso(row.read_at) : null,
        resolved_at: resolvedAtIso,
        event_at: eventAtIso,
        group_key: classifyNotificationGroup(
          { priority: prio, event_at: eventAtIso, resolved_at: resolvedAtIso },
          nowMs
        ),
      };
    });

    const sliced = filterAndPaginate(mapped, opts);
    return {
      generatedAt: new Date(nowMs).toISOString(),
      storageMode: 'persisted',
      migrationRequired: false,
      counts: { all: sliced.all, unread: sliced.unread, actionRequired: sliced.actionRequired },
      moduleCounts: sliced.moduleCounts,
      pagination: sliced.pagination,
      items: sliced.items,
    };
  } catch (err) {
    if (!isMissingRelation(err)) {
      throw err;
    }

    // Fallback aman sebelum migrasi SQL dijalankan (tidak merusak fungsi UI)
    const fallbackItems: NotificationItemDto[] = candidates.map((c) => ({
      id_event: `live:${c.dedup_key}`,
      dedup_key: c.dedup_key,
      module: c.module,
      priority: c.priority,
      event_type: c.event_type,
      title: c.title,
      body: c.body,
      reference_type: c.reference_type,
      reference_id: c.reference_id,
      reference_label: c.reference_label,
      equipment: c.equipment,
      status_badge: c.status_badge,
      metadata: c.metadata,
      action_required: c.action_required,
      is_read: false,
      read_at: null,
      resolved_at: null,
      event_at: c.event_at,
      group_key: classifyNotificationGroup(
        { priority: c.priority, event_at: c.event_at, resolved_at: null },
        nowMs
      ),
    }));

    const sliced = filterAndPaginate(fallbackItems, opts);
    return {
      generatedAt: new Date(nowMs).toISOString(),
      storageMode: 'fallback_live',
      migrationRequired: true,
      counts: { all: sliced.all, unread: sliced.unread, actionRequired: sliced.actionRequired },
      moduleCounts: sliced.moduleCounts,
      pagination: sliced.pagination,
      items: sliced.items,
    };
  }
}
