import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canViewAllCmms } from '@/lib/roles';

export interface SpkPartItemSummary {
  id_pp: number;
  pp_no: string;
  pp_date: string | null;
  item_id: string | null;
  description: string;
  qty_requested: number;
  unit: string;
  current_stock: number | null;
  approval_status: string;
  id_monitoring: number | null;
  po_no: string | null;
  po_date: string | null;
  supplier: string | null;
  eta_date: string | null;
  qty_ordered: number | null;
  qty_received: number | null;
  qty_remaining: number | null;
  monitoring_status: string | null;
  workflow_label: string;
  workflow_tone: 'neutral' | 'warn' | 'info' | 'success' | 'danger';
}

export interface SpkProcurementSummary {
  no_spk: number;
  total_items: number;
  received_items: number;
  partial_items: number;
  primary_pp_no: string | null;
  primary_po_no: string | null;
  primary_eta: string | null;
  primary_status: string;
  primary_tone: 'neutral' | 'warn' | 'info' | 'success' | 'danger';
  items: SpkPartItemSummary[];
}

function mapProcurementWorkflow(
  approvalStatus: string | null | undefined,
  monitoringStatus: string | null | undefined
): { label: string; tone: 'neutral' | 'warn' | 'info' | 'success' | 'danger' } {
  const mon = String(monitoringStatus || '').trim();
  const monUp = mon.toUpperCase();
  const app = String(approvalStatus || '').trim().toUpperCase();

  if (monUp === 'DELIVERED') return { label: 'Diterima', tone: 'success' };
  if (monUp === 'PARTIAL RECEIVED') return { label: 'Diterima Sebagian', tone: 'info' };
  if (monUp === 'IN ORDER') return { label: 'PO Terbit / Dalam Pengiriman', tone: 'info' };
  if (monUp === 'PO DIAJUKAN DIREKSI') return { label: 'PO Diajukan Direksi', tone: 'info' };
  if (monUp === 'SIAP DIBUAT PO') return { label: 'Proses Purchasing (Siap PO)', tone: 'warn' };
  if (monUp === 'CANCELLED') return { label: 'Dibatalkan', tone: 'danger' };

  if (app === 'APPROVED_PLANT_MGR') return { label: 'PP Disetujui', tone: 'info' };
  if (app === 'MENUNGGU_APPROVE_PM') return { label: 'Menunggu Plant Manager', tone: 'warn' };
  if (app === 'MENUNGGU_CHECK_MGR') return { label: 'Menunggu Manager Maintenance', tone: 'warn' };
  if (app === 'REJECTED') return { label: 'PP Ditolak / Revisi', tone: 'danger' };
  if (app === 'DRAFT') return { label: 'Draft PP', tone: 'neutral' };
  return { label: mon || approvalStatus || 'Belum dibuat PP', tone: 'neutral' };
}

async function fetchProcurementBySpkNumbers(spkNums: number[]): Promise<Record<number, SpkProcurementSummary>> {
  const result: Record<number, SpkProcurementSummary> = {};
  if (spkNums.length === 0) return result;

  const rows = await sql`
    SELECT
      pr.id_pp,
      pr.pp_no,
      pr.pp_date::text AS pp_date,
      pr.no_spk,
      pr.item_id,
      pr.description,
      pr.qty::float AS qty_requested,
      COALESCE(NULLIF(TRIM(pr.unit), ''), 'pcs') AS unit,
      pr.approval_status,
      mp.current_stock::float AS current_stock,
      pom.id_monitoring,
      pom.po_no,
      pom.po_date::text AS po_date,
      pom.supplier,
      pom.eta_date::text AS eta_date,
      pom.qty_ordered::float AS qty_ordered,
      pom.qty_received::float AS qty_received,
      pom.qty_remaining::float AS qty_remaining,
      pom.current_status AS monitoring_status
    FROM purchase_requests pr
    LEFT JOIN purchase_orders_monitoring pom ON pom.pp_id = pr.id_pp
    LEFT JOIN master_parts mp ON mp.item_id = pr.item_id
    WHERE pr.no_spk = ANY(${spkNums}::int[])
    ORDER BY pr.no_spk DESC, pr.id_pp DESC
  `.catch(() => []);

  const grouped = new Map<number, SpkPartItemSummary[]>();
  for (const r of rows) {
    const num = Number(r.no_spk);
    if (!Number.isFinite(num)) continue;
    const wf = mapProcurementWorkflow(r.approval_status, r.monitoring_status);
    const item: SpkPartItemSummary = {
      id_pp: Number(r.id_pp),
      pp_no: String(r.pp_no || ''),
      pp_date: r.pp_date ? String(r.pp_date).slice(0, 10) : null,
      item_id: r.item_id ? String(r.item_id) : null,
      description: String(r.description || '—'),
      qty_requested: Number(r.qty_requested || 0),
      unit: String(r.unit || 'pcs'),
      current_stock: r.current_stock !== null && r.current_stock !== undefined ? Number(r.current_stock) : null,
      approval_status: String(r.approval_status || ''),
      id_monitoring: r.id_monitoring ? Number(r.id_monitoring) : null,
      po_no: r.po_no ? String(r.po_no) : null,
      po_date: r.po_date ? String(r.po_date).slice(0, 10) : null,
      supplier: r.supplier ? String(r.supplier) : null,
      eta_date: r.eta_date ? String(r.eta_date).slice(0, 10) : null,
      qty_ordered: r.qty_ordered !== null && r.qty_ordered !== undefined ? Number(r.qty_ordered) : null,
      qty_received: r.qty_received !== null && r.qty_received !== undefined ? Number(r.qty_received) : null,
      qty_remaining: r.qty_remaining !== null && r.qty_remaining !== undefined ? Number(r.qty_remaining) : null,
      monitoring_status: r.monitoring_status ? String(r.monitoring_status) : null,
      workflow_label: wf.label,
      workflow_tone: wf.tone,
    };
    const arr = grouped.get(num) ?? [];
    arr.push(item);
    grouped.set(num, arr);
  }

  for (const num of spkNums) {
    const items = grouped.get(num) ?? [];
    if (items.length === 0) {
      result[num] = {
        no_spk: num,
        total_items: 0,
        received_items: 0,
        partial_items: 0,
        primary_pp_no: null,
        primary_po_no: null,
        primary_eta: null,
        primary_status: 'Belum dibuat PP',
        primary_tone: 'neutral',
        items: [],
      };
      continue;
    }

    const activeItems = items.filter((it) => it.monitoring_status?.toUpperCase() !== 'CANCELLED');
    const pool = activeItems.length > 0 ? activeItems : items;
    const received = pool.filter((it) => it.monitoring_status?.toUpperCase() === 'DELIVERED').length;
    const partial = pool.filter((it) => it.monitoring_status?.toUpperCase() === 'PARTIAL RECEIVED').length;
    const first = pool[0];
    const firstPo = pool.find((it) => it.po_no)?.po_no ?? null;
    const etas = pool
      .map((it) => it.eta_date)
      .filter((d): d is string => Boolean(d))
      .sort();

    let primaryStatus = first.workflow_label;
    let primaryTone = first.workflow_tone;
    if (pool.length > 1 && received > 0 && received < pool.length) {
      primaryStatus = `${received} dari ${pool.length} item diterima`;
      primaryTone = 'info';
    } else if (pool.length > 0 && received === pool.length) {
      primaryStatus = 'Semua item diterima';
      primaryTone = 'success';
    }

    result[num] = {
      no_spk: num,
      total_items: pool.length,
      received_items: received,
      partial_items: partial,
      primary_pp_no: first.pp_no || null,
      primary_po_no: firstPo,
      primary_eta: etas[0] ?? null,
      primary_status: primaryStatus,
      primary_tone: primaryTone,
      items,
    };
  }

  return result;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const mode = (q.get('mode') || '').trim().toLowerCase();
    const detailIdRaw = q.get('detail_id');
    const noSpkRaw = q.get('no_spk');
    const canViewAll = canViewAllCmms(user.role_akses);
    const nick = String(user.nama_panggilan || '').trim().toLowerCase();
    const full = String(user.nama_karyawan || '').trim().toLowerCase();

    // MODE 1: Assignment context (daftar teknisi lapangan + shift hari ini + beban SPK aktif)
    if (mode === 'assign_context') {
      const todayWib = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());

      const [techRows, shiftRows, activeSpkRows] = await Promise.all([
        sql`
          SELECT
            id_teknisi,
            nama_karyawan,
            nama_panggilan,
            COALESCE(NULLIF(TRIM(seksi_line), ''), 'Maintenance') AS seksi_line,
            avatar_url,
            role_akses
          FROM master_teknisi
          WHERE aktif = TRUE
            AND COALESCE(is_field_technician, TRUE) = TRUE
          ORDER BY nama_panggilan ASC
        `,
        sql`
          SELECT id_teknisi, shift_code, ot_hours
          FROM shift_schedule_items
          WHERE work_date = ${todayWib}::date
        `.catch(() => []),
        sql`
          SELECT no_spk, equipment, status, teknisi
          FROM spk_corrective
          WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND UPPER(TRIM(COALESCE(status, 'OPEN'))) <> 'CLOSED'
            AND NULLIF(TRIM(COALESCE(teknisi, '')), '') IS NOT NULL
        `.catch(() => []),
      ]);

      const shiftMap = new Map<number, { shiftCode: string; onDuty: boolean }>();
      for (const s of shiftRows) {
        const code = String(s.shift_code || '').trim().toUpperCase();
        const onDuty = Boolean(code) && !['OFF', 'LIBUR', 'CUTI', 'CT', 'IZ', 'IZIN', 'SAKIT'].includes(code);
        shiftMap.set(Number(s.id_teknisi), { shiftCode: code, onDuty });
      }

      const loadMap = new Map<string, Array<{ no_spk: number; equipment: string; status: string }>>();
      for (const r of activeSpkRows) {
        const names = String(r.teknisi || '')
          .split(',')
          .map((n) => n.trim().toLowerCase())
          .filter(Boolean);
        for (const n of names) {
          const arr = loadMap.get(n) ?? [];
          arr.push({
            no_spk: Number(r.no_spk),
            equipment: String(r.equipment || ''),
            status: String(r.status || 'OPEN'),
          });
          loadMap.set(n, arr);
        }
      }

      const technicians = techRows.map((t) => {
        const id = Number(t.id_teknisi);
        const sh = shiftMap.get(id) || null;
        const pKey = String(t.nama_panggilan || '').trim().toLowerCase();
        const fKey = String(t.nama_karyawan || '').trim().toLowerCase();
        const mergedTickets = new Map<number, { no_spk: number; equipment: string; status: string }>();
        for (const key of [pKey, fKey]) {
          if (!key) continue;
          for (const ticket of loadMap.get(key) ?? []) {
            if (!mergedTickets.has(ticket.no_spk)) {
              mergedTickets.set(ticket.no_spk, ticket);
            }
          }
        }
        const activeTickets = Array.from(mergedTickets.values());
        return {
          id_teknisi: id,
          nama_karyawan: String(t.nama_karyawan || t.nama_panggilan),
          nama_panggilan: String(t.nama_panggilan || ''),
          seksi_line: String(t.seksi_line || 'Maintenance'),
          avatar_url: t.avatar_url ? String(t.avatar_url) : null,
          shift_today: sh ? sh.shiftCode : null,
          on_duty: sh ? sh.onDuty : null,
          active_spk_count: activeTickets.length,
          active_spks: activeTickets.slice(0, 5),
        };
      });

      return NextResponse.json(
        { todayWib, technicians },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    // MODE 2: Detail lengkap satu SPK untuk Quick Detail Drawer
    if (detailIdRaw) {
      const idSpk = Number(detailIdRaw);
      if (!Number.isSafeInteger(idSpk) || idSpk <= 0) {
        return NextResponse.json({ error: 'ID SPK tidak valid.' }, { status: 400 });
      }

      const [spk] = await sql`
        SELECT
          xmin::text AS version,
          id_spk, no_spk, timestamp_input, departemen, shift,
          tanggal::text AS tanggal, jam_kejadian::text AS jam_kejadian,
          requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
          kondisi_mesin_saat_lapor, masalah, action, sparepart_dipakai,
          teknisi, status, apakah_menunggu_part,
          start_perbaikan, selesai_perbaikan, stop_at, ready_at,
          waktu_datang_part, selesai_pasang_part,
          (to_jsonb(spk_corrective)->>'closed_at')::timestamptz AS closed_at,
          (to_jsonb(spk_corrective)->>'failure_category') AS failure_category,
          (to_jsonb(spk_corrective)->>'root_cause') AS root_cause,
          (to_jsonb(spk_corrective)->>'status_part_spk') AS status_part_spk
        FROM spk_corrective
        WHERE id_spk = ${idSpk}
        LIMIT 1
      `;
      if (!spk) {
        return NextResponse.json({ error: 'SPK tidak ditemukan.' }, { status: 404 });
      }

      if (!canViewAll) {
        const assigned = String(spk.teknisi || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        if (assigned.length > 0 && !assigned.includes(nick) && !assigned.includes(full)) {
          return NextResponse.json({ error: 'Anda tidak memiliki akses ke SPK ini.' }, { status: 403 });
        }
      }

      const noSpk = Number(spk.no_spk);
      const [procurementMap, statusHistory, timeCorrections, transactions] = await Promise.all([
        fetchProcurementBySpkNumbers([noSpk]),
        sql`
          SELECT id, from_status, to_status, changed_at, changed_by, note
          FROM spk_status_history
          WHERE id_spk = ${idSpk}
          ORDER BY changed_at ASC
        `.catch(() => []),
        sql`
          SELECT id, corrected_at, corrected_by, reason, changes
          FROM spk_time_corrections
          WHERE id_spk = ${idSpk}
          ORDER BY corrected_at ASC
        `.catch(() => []),
        sql`
          SELECT
            id_tx, tx_code, tx_type, tx_date::text AS tx_date,
            item_id, qty::float AS qty, unit, po_no, pp_no, supplier,
            created_by, remark, created_at
          FROM part_transactions
          WHERE no_spk = ${noSpk}
          ORDER BY created_at DESC
          LIMIT 30
        `.catch(() => []),
      ]);

      return NextResponse.json(
        {
          spk,
          procurement: procurementMap[noSpk] ?? null,
          statusHistory,
          timeCorrections,
          transactions,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    // MODE 3: Batch ringkasan procurement berdasarkan daftar no_spk
    if (noSpkRaw) {
      const nums = Array.from(
        new Set(
          noSpkRaw
            .split(',')
            .map((v) => Number(v.trim()))
            .filter((n) => Number.isSafeInteger(n) && n > 0)
        )
      ).slice(0, 80);

      let targetNums = nums;
      if (!canViewAll && nums.length > 0) {
        const spkScopeRows = await sql`
          SELECT no_spk, teknisi, COALESCE(jenis_spk, 'CORRECTIVE') AS jenis_spk
          FROM spk_corrective
          WHERE no_spk = ANY(${nums}::int[])
        `;
        const allowedNums = new Set<number>();
        let hasForbidden = false;
        for (const r of spkScopeRows) {
          const assigned = String(r.teknisi || '')
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);
          const isUnassigned =
            assigned.length === 0 &&
            String(r.jenis_spk || 'CORRECTIVE').toUpperCase() !== 'PREVENTIVE';
          const isMine = assigned.some((n) => (nick && n === nick) || (full && n === full));
          if (isUnassigned || isMine) {
            allowedNums.add(Number(r.no_spk));
          } else {
            hasForbidden = true;
          }
        }
        if (hasForbidden) {
          return NextResponse.json({ error: 'Anda tidak memiliki akses ke SPK ini.' }, { status: 403 });
        }
        targetNums = nums.filter((n) => allowedNums.has(n));
      }

      const procurement = await fetchProcurementBySpkNumbers(targetNums);
      return NextResponse.json(
        { procurement },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    return NextResponse.json({ error: 'Parameter query tidak dikenali.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat data tambahan SPK.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
