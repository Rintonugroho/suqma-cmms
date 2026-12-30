import { isPgPermissionError } from '@/lib/ddlSafe';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { sendRolePushNotification } from '@/lib/notify';
import { canApprovePp, canCheckPp, canCreatePp, normalizeRole, canAccessPurchaseRequest } from '@/lib/roles';
import { getWibDateString, parsePositiveInt, toPositiveNumber } from '@/lib/sparepart';

interface PrLineInput {
  item_id?: string;
  qty?: number | string;
  kode_equipment?: string | null;
  equipment?: string | null;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
  unit?: string | null;
  purpose?: string;
  urgency?: string;
  local_import?: string;
  required_date?: string | null;
  kategori_pembelian?: string;
  remark?: string | null;
}


let prExtraColsReadyPromise: Promise<void> | null = null;

async function ensurePrExtraCols(): Promise<void> {
  if (!prExtraColsReadyPromise) {
    prExtraColsReadyPromise = (async () => {
      await sql`
        ALTER TABLE purchase_requests
          ADD COLUMN IF NOT EXISTS unit VARCHAR(30),
          ADD COLUMN IF NOT EXISTS kode_sub_equipment VARCHAR(40),
          ADD COLUMN IF NOT EXISTS sub_equipment VARCHAR(200)
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      prExtraColsReadyPromise = null;
      throw err;
    });
  }
  return prExtraColsReadyPromise;
}

export async function GET(req: NextRequest) {
  try {
    await ensurePrExtraCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseRequest(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: "Akun Teknisi tidak memiliki akses ke Purchase Request (PP)." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const role = normalizeRole(user.role_akses);
    const ppNoParam = (searchParams.get('pp_no') || '').trim();
    if (ppNoParam) {
      const docRows = await sql`
        SELECT
          pr.id_pp, pr.pp_no, pr.line_no, pr.pp_date, pr.no_spk,
          pr.kode_equipment, pr.equipment, pr.kode_sub_equipment, pr.sub_equipment, pr.item_id, pr.description,
          pr.qty::float8 AS qty,
          pr.stock_at_request::float8 AS stock_at_request,
          COALESCE(p.current_stock, 0)::float8 AS current_stock_now,
          COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'pcs') AS unit,
          pr.purpose, pr.urgency, pr.local_import, pr.required_date,
          pr.kategori_pembelian, pr.remark, pr.approval_status,
          pr.created_by, pr.created_at,
          pr.checked_by, pr.checked_at,
          pr.approved_by, pr.approved_at,
          pr.rejected_by, pr.rejected_at, pr.rejection_reason,
          m.id_monitoring, m.po_no, m.current_status AS po_status
        FROM purchase_requests pr
        LEFT JOIN master_parts p ON p.item_id = pr.item_id
        LEFT JOIN purchase_orders_monitoring m ON m.pp_id = pr.id_pp
        WHERE pr.pp_no = ${ppNoParam}
          AND (${role === 'PURCHASING'} = FALSE OR pr.approval_status = 'APPROVED_PLANT_MGR')
        ORDER BY pr.line_no ASC, pr.id_pp ASC
        LIMIT 500
      `;
      return NextResponse.json(
        { data: docRows, total: docRows.length, pp_no: ppNoParam },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    // Purchasing hanya melihat PP yang sudah disetujui Plant Manager
    const requestedStatus = (searchParams.get('status') || (role === 'PURCHASING' ? 'APPROVED_PLANT_MGR' : 'ALL')).trim().toUpperCase();
    const effectiveStatus = role === 'PURCHASING' ? 'APPROVED_PLANT_MGR' : requestedStatus;
    const q = (searchParams.get('q') || '').trim();
    const noSpkParam = searchParams.get('no_spk');
    const noSpk = noSpkParam && /^\d+$/.test(noSpkParam) ? Number(noSpkParam) : null;
    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 100000);
    const limit = parsePositiveInt(searchParams.get('limit'), 60, 10, 200);
    const offset = (page - 1) * limit;
    const qPattern = q ? `%${q}%` : null;
    const rawMonth = (searchParams.get('month') || 'ALL').trim();
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : null;
    const urgency = (searchParams.get('urgency') || 'ALL').trim().toUpperCase();

    const [rows, countRows, statusCounts, monthRows] = await Promise.all([
      sql`
        SELECT
          pr.id_pp, pr.pp_no, pr.line_no, pr.pp_date, pr.no_spk,
          pr.kode_equipment, pr.equipment, pr.kode_sub_equipment, pr.sub_equipment, pr.item_id, pr.description,
          pr.qty::float8 AS qty,
          pr.stock_at_request::float8 AS stock_at_request,
          COALESCE(p.current_stock, 0)::float8 AS current_stock_now,
          COALESCE(NULLIF(TRIM(pr.unit), ''), p.unit, 'pcs') AS unit,
          pr.purpose, pr.urgency, pr.local_import, pr.required_date,
          pr.kategori_pembelian, pr.remark, pr.approval_status,
          pr.created_by, pr.created_at,
          pr.checked_by, pr.checked_at,
          pr.approved_by, pr.approved_at,
          pr.rejected_by, pr.rejected_at, pr.rejection_reason,
          m.id_monitoring, m.po_no, m.current_status AS po_status
        FROM purchase_requests pr
        LEFT JOIN master_parts p ON p.item_id = pr.item_id
        LEFT JOIN purchase_orders_monitoring m ON m.pp_id = pr.id_pp
        WHERE (${effectiveStatus} = 'ALL' OR pr.approval_status = ${effectiveStatus})
          AND (${noSpk}::int IS NULL OR pr.no_spk = ${noSpk})
          AND (${month}::text IS NULL OR TO_CHAR(pr.pp_date, 'YYYY-MM') = ${month}::text)
          AND (${urgency} = 'ALL' OR UPPER(COALESCE(pr.urgency, 'Normal')) = ${urgency})
          AND (
            ${qPattern}::text IS NULL
            OR pr.pp_no ILIKE ${qPattern}
            OR pr.item_id ILIKE ${qPattern}
            OR pr.description ILIKE ${qPattern}
            OR COALESCE(pr.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.created_by, '') ILIKE ${qPattern}
            OR COALESCE(pr.remark, '') ILIKE ${qPattern}
          )
        ORDER BY
          CASE pr.approval_status
            WHEN 'MENUNGGU_CHECK_MGR' THEN 1
            WHEN 'MENUNGGU_APPROVE_PM' THEN 2
            WHEN 'APPROVED_PLANT_MGR' THEN 3
            ELSE 4
          END,
          pr.pp_date DESC,
          pr.id_pp DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      sql`
        SELECT COUNT(*)::int AS total
        FROM purchase_requests pr
        WHERE (${effectiveStatus} = 'ALL' OR pr.approval_status = ${effectiveStatus})
          AND (${noSpk}::int IS NULL OR pr.no_spk = ${noSpk})
          AND (${month}::text IS NULL OR TO_CHAR(pr.pp_date, 'YYYY-MM') = ${month}::text)
          AND (${urgency} = 'ALL' OR UPPER(COALESCE(pr.urgency, 'Normal')) = ${urgency})
          AND (
            ${qPattern}::text IS NULL
            OR pr.pp_no ILIKE ${qPattern}
            OR pr.item_id ILIKE ${qPattern}
            OR pr.description ILIKE ${qPattern}
            OR COALESCE(pr.equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.sub_equipment, '') ILIKE ${qPattern}
            OR COALESCE(pr.created_by, '') ILIKE ${qPattern}
            OR COALESCE(pr.remark, '') ILIKE ${qPattern}
          )
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_CHECK_MGR')::int AS menunggu_check_mgr,
          COUNT(*) FILTER (WHERE approval_status = 'MENUNGGU_APPROVE_PM')::int AS menunggu_approve_pm,
          COUNT(*) FILTER (WHERE approval_status = 'APPROVED_PLANT_MGR')::int AS approved_plant_mgr,
          COUNT(*) FILTER (WHERE approval_status = 'REJECTED')::int AS rejected
        FROM purchase_requests
      `,
      sql`
        SELECT DISTINCT TO_CHAR(pp_date, 'YYYY-MM') AS ym
        FROM purchase_requests
        WHERE pp_date IS NOT NULL
        ORDER BY ym DESC
        LIMIT 36
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return NextResponse.json({
      data: rows,
      counts: statusCounts[0] || {},
      months: monthRows.map((r) => String(r.ym)).filter(Boolean),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat daftar Purchase Request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensurePrExtraCols();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canCreatePp(user.role_akses)) {
      return NextResponse.json(
        { error: 'Akun Anda tidak memiliki akses membuat Purchase Request (PP).' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const rawItems: PrLineInput[] =
      Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'Minimal 1 item wajib diisi pada pengajuan PP.' }, { status: 400 });
    }

    // 1. Validasi bentuk input seluruh baris terlebih dahulu sebelum menyentuh database
    const parsedLines: Array<{
      lineIndex: number;
      itemId: string;
      qty: number;
      line: PrLineInput;
    }> = [];
    for (let i = 0; i < rawItems.length; i++) {
      const line = rawItems[i];
      const itemId = String(line?.item_id || '').trim();
      const qty = toPositiveNumber(line?.qty);
      if (!itemId || !qty) {
        return NextResponse.json(
          { error: `Baris #${i + 1} tidak valid: setiap baris PP wajib memiliki Item ID dan Qty > 0.` },
          { status: 400 }
        );
      }
      parsedLines.push({ lineIndex: i + 1, itemId, qty, line });
    }

    // 2. Ambil & validasi seluruh master_parts sekaligus (anti tersimpan sebagian)
    const uniqueIds = Array.from(new Set(parsedLines.map((p) => p.itemId)));
    const dbParts = await sql`
      SELECT
        item_id, descriptions, aktif,
        current_stock::float8 AS current_stock,
        kode_equipment, equipment, sub_equipment, unit, local_import
      FROM master_parts
      WHERE item_id = ANY(${uniqueIds}::text[])
    `;
    const partMap = new Map<string, Record<string, unknown>>();
    for (const p of dbParts) {
      partMap.set(String(p.item_id), p as Record<string, unknown>);
    }

    const missingIds = uniqueIds.filter((id) => !partMap.has(id));
    if (missingIds.length > 0) {
      return NextResponse.json(
        { error: `Item tidak ditemukan di katalog master_parts: ${missingIds.join(', ')}. Pengajuan PP dibatalkan seluruhnya.` },
        { status: 404 }
      );
    }
    const inactiveIds = uniqueIds.filter((id) => partMap.get(id)?.aktif === false);
    if (inactiveIds.length > 0) {
      return NextResponse.json(
        { error: `Item berstatus nonaktif tidak dapat diajukan PP: ${inactiveIds.join(', ')}.` },
        { status: 400 }
      );
    }

    const manualPpNo = body.pp_no ? String(body.pp_no).trim() || null : null;
    const ppDate =
      body.pp_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.pp_date))
        ? String(body.pp_date)
        : getWibDateString();
    const noSpk =
      body.no_spk && /^\d+$/.test(String(body.no_spk).trim()) ? Number(body.no_spk) : null;

    const todayWib = getWibDateString();
    const [yearStr, monthStr] = todayWib.split('-');
    const PR_ROMAN_MONTHS = [
      'I', 'II', 'III', 'IV', 'V', 'VI',
      'VII', 'VIII', 'IX', 'X', 'XI', 'XII',
    ];
    const roman = PR_ROMAN_MONTHS[Math.max(0, Math.min(11, Number(monthStr) - 1))];
    const suffixPattern = `013/%/SMP/%/${yearStr}`;
    const lockScope = `PR_CREATE:${yearStr}`;

    const lineOffsets: number[] = [];
    const kodeEqs: string[] = [];
    const eqs: string[] = [];
    const kodeSubEqs: string[] = [];
    const subEqs: string[] = [];
    const units: string[] = [];
    const itemIds: string[] = [];
    const descriptions: string[] = [];
    const qtys: number[] = [];
    const stocks: number[] = [];
    const purposes: string[] = [];
    const urgencies: string[] = [];
    const localImports: string[] = [];
    const reqDates: string[] = [];
    const kategoris: string[] = [];
    const remarks: string[] = [];

    for (const entry of parsedLines) {
      const { lineIndex, qty, line } = entry;
      const part = partMap.get(entry.itemId)!;

      const reqDate =
        line.required_date && /^\d{4}-\d{2}-\d{2}$/.test(String(line.required_date))
          ? String(line.required_date)
          : body.required_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.required_date))
            ? String(body.required_date)
            : '';

      const reqKodeEq = line.kode_equipment
        ? String(line.kode_equipment).trim()
        : body.kode_equipment
          ? String(body.kode_equipment).trim()
          : String(part.kode_equipment || '');
      const reqEq = line.equipment
        ? String(line.equipment).trim()
        : body.equipment
          ? String(body.equipment).trim()
          : String(part.equipment || 'GENERAL');
      const reqKodeSubEq = line.kode_sub_equipment
        ? String(line.kode_sub_equipment).trim()
        : body.kode_sub_equipment
          ? String(body.kode_sub_equipment).trim()
          : '';
      const reqSubEq =
        line.sub_equipment !== undefined
          ? String(line.sub_equipment || '').trim()
          : body.sub_equipment
            ? String(body.sub_equipment).trim()
            : line.equipment
              ? ''
              : String(part.sub_equipment || '').trim();
      const reqUnit =
        line.unit && String(line.unit).trim()
          ? String(line.unit).trim()
          : String(part.unit || 'pcs').trim();

      lineOffsets.push(lineIndex);
      kodeEqs.push(reqKodeEq);
      eqs.push(reqEq);
      kodeSubEqs.push(reqKodeSubEq);
      subEqs.push(reqSubEq);
      units.push(reqUnit);
      itemIds.push(String(part.item_id));
      descriptions.push(String(part.descriptions || part.item_id));
      qtys.push(qty);
      stocks.push(Number(part.current_stock ?? 0));
      purposes.push(
        String(line.purpose || body.purpose || (noSpk ? 'Breakdown' : 'Stock Replenishment')).trim()
      );
      urgencies.push(String(line.urgency || body.urgency || (noSpk ? 'Urgent' : 'Normal')).trim());
      localImports.push(
        String(line.local_import || body.local_import || part.local_import || 'Local').trim()
      );
      reqDates.push(reqDate);
      kategoris.push(
        String(line.kategori_pembelian || body.kategori_pembelian || 'Spare Part').trim()
      );
      remarks.push(
        line.remark
          ? String(line.remark).trim()
          : body.remark
            ? String(body.remark).trim()
            : ''
      );
    }

    // 3. Kunci alokasi nomor PP (pg_advisory_xact_lock) & simpan seluruh baris dalam 1 transaksi atomik
    const inserted = await sql`
      WITH tx_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtext(${lockScope})) AS locked, 1 AS ok
      ),
      manual_dup AS (
        SELECT 1 AS exists_flag
        FROM purchase_requests pr
        JOIN tx_lock tl ON tl.ok = 1
        WHERE ${manualPpNo}::text IS NOT NULL
          AND UPPER(TRIM(pr.pp_no)) = UPPER(TRIM(${manualPpNo}::text))
        LIMIT 1
      ),
      next_seq_cte AS (
        SELECT
          tl.ok,
          COALESCE(
            (
              SELECT MAX(
                CASE
                  WHEN SPLIT_PART(pr.pp_no, '/', 2) ~ '^[0-9]+$'
                  THEN SPLIT_PART(pr.pp_no, '/', 2)::int
                  ELSE 0
                END
              )
              FROM purchase_requests pr
              WHERE pr.pp_no LIKE ${suffixPattern}
                AND tl.ok = 1
            ),
            0
          )::int + 1 AS next_seq
        FROM tx_lock tl
      ),
      resolved_pp AS (
        SELECT
          ns.ok,
          CASE
            WHEN ${manualPpNo}::text IS NOT NULL THEN ${manualPpNo}::text
            ELSE '013/' ||
              CASE WHEN ns.next_seq < 10 THEN '0' || ns.next_seq::text ELSE ns.next_seq::text END ||
              '/SMP/' || ${roman} || '/' || ${yearStr}
          END AS pp_no
        FROM next_seq_cte ns
        WHERE NOT EXISTS (SELECT 1 FROM manual_dup)
      ),
      base_line AS (
        SELECT
          rp.pp_no,
          COALESCE(
            (
              SELECT MAX(pr.line_no)
              FROM purchase_requests pr
              WHERE pr.pp_no = rp.pp_no
                AND rp.ok = 1
            ),
            0
          )::int AS max_line
        FROM resolved_pp rp
      ),
      input_rows AS (
        SELECT *
        FROM UNNEST(
          ${lineOffsets}::int[],
          ${kodeEqs}::text[],
          ${eqs}::text[],
          ${kodeSubEqs}::text[],
          ${subEqs}::text[],
          ${units}::text[],
          ${itemIds}::text[],
          ${descriptions}::text[],
          ${qtys}::numeric[],
          ${stocks}::numeric[],
          ${purposes}::text[],
          ${urgencies}::text[],
          ${localImports}::text[],
          ${reqDates}::text[],
          ${kategoris}::text[],
          ${remarks}::text[]
        ) AS u(
          line_offset, kode_equipment, equipment, kode_sub_equipment, sub_equipment, unit,
          item_id, description, qty, stock_at_request,
          purpose, urgency, local_import, required_date, kategori_pembelian, remark
        )
      )
      INSERT INTO purchase_requests (
        pp_no, line_no, pp_date, no_spk, kode_equipment, equipment, kode_sub_equipment, sub_equipment, unit,
        item_id, description, qty, stock_at_request,
        purpose, urgency, local_import, required_date, kategori_pembelian,
        remark, approval_status, created_by
      )
      SELECT
        bl.pp_no,
        bl.max_line + ir.line_offset,
        ${ppDate}::date,
        ${noSpk}::int,
        NULLIF(ir.kode_equipment, ''),
        ir.equipment,
        NULLIF(ir.kode_sub_equipment, ''),
        NULLIF(ir.sub_equipment, ''),
        ir.unit,
        ir.item_id,
        ir.description,
        ir.qty,
        ir.stock_at_request,
        ir.purpose,
        ir.urgency,
        ir.local_import,
        NULLIF(ir.required_date, '')::date,
        ir.kategori_pembelian,
        NULLIF(ir.remark, ''),
        'MENUNGGU_CHECK_MGR',
        ${user.nama_karyawan}
      FROM base_line bl
      CROSS JOIN input_rows ir
      ORDER BY ir.line_offset ASC
      RETURNING *
    `;

    if (inserted.length === 0) {
      if (manualPpNo) {
        return NextResponse.json(
          { error: `Nomor PP "${manualPpNo}" sudah digunakan.` },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'Gagal menyimpan pengajuan Purchase Request.' }, { status: 500 });
    }

    const savedPpNo = String(inserted[0]?.pp_no || manualPpNo || '');
    const insertedIds = inserted
      .map((r) => Number(r.id_pp))
      .filter((n) => Number.isSafeInteger(n) && n > 0);
    const initialStatusForActor = normalizeRole(user.role_akses);
    let finalItems = inserted;

    if (initialStatusForActor === 'MGR_MAINTENANCE' && insertedIds.length > 0) {
      const checkedRows = await sql`
        UPDATE purchase_requests
        SET approval_status = 'MENUNGGU_APPROVE_PM', checked_by = ${user.nama_karyawan}, checked_at = NOW()
        WHERE id_pp = ANY(${insertedIds}::int[]) AND approval_status = 'MENUNGGU_CHECK_MGR'
        RETURNING *
      `;
      if (checkedRows.length > 0) finalItems = checkedRows;
    } else if (initialStatusForActor === 'PLANT_MANAGER' && insertedIds.length > 0) {
      const approvedRows = await sql`
        UPDATE purchase_requests
        SET
          approval_status = 'APPROVED_PLANT_MGR',
          checked_by = COALESCE(checked_by, ${user.nama_karyawan}),
          checked_at = COALESCE(checked_at, NOW()),
          approved_by = ${user.nama_karyawan},
          approved_at = NOW()
        WHERE id_pp = ANY(${insertedIds}::int[]) AND approval_status = 'MENUNGGU_CHECK_MGR'
        RETURNING *
      `;
      if (approvedRows.length > 0) finalItems = approvedRows;
    }

    if (initialStatusForActor === 'PLANT_MANAGER') {
      await sendRolePushNotification({
        roles: ['PURCHASING'],
        title: `PP Disetujui (Siap PO) — ${savedPpNo}`,
        body: `${finalItems.length} item disetujui ${user.nama_karyawan} dan masuk antrean Proses Purchasing.`,
        tag: `pp-po-${savedPpNo}`,
      }).catch(() => {});
    } else if (initialStatusForActor === 'MGR_MAINTENANCE') {
      await sendRolePushNotification({
        roles: ['PLANT_MANAGER'],
        title: `PP Menunggu Approve — ${savedPpNo}`,
        body: `${finalItems.length} item diajukan & diperiksa ${user.nama_karyawan}.`,
        tag: `pp-pm-${savedPpNo}`,
      }).catch(() => {});
    } else {
      await sendRolePushNotification({
        roles: ['MGR_MAINTENANCE', 'ADMIN'],
        title: `PP Baru Menunggu Check — ${savedPpNo}`,
        body: `${finalItems.length} item diajukan oleh ${user.nama_karyawan}.`,
        tag: `pp-mgr-${savedPpNo}`,
      }).catch(() => {});
    }

    return NextResponse.json(
      {
        success: true,
        pp_no: savedPpNo,
        items: finalItems,
        message:
          initialStatusForActor === 'PLANT_MANAGER'
            ? `PP ${savedPpNo} (${finalItems.length} item) berhasil dibuat, disetujui Plant Manager, dan otomatis masuk ke antrean Purchasing.`
            : initialStatusForActor === 'MGR_MAINTENANCE'
              ? `PP ${savedPpNo} (${finalItems.length} item) berhasil diajukan (auto-check Manager Maintenance) dan langsung diteruskan ke Plant Manager.`
              : `PP ${savedPpNo} (${finalItems.length} item) berhasil diajukan dalam satu transaksi dan menunggu pemeriksaan Manager Maintenance.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat Purchase Request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseRequest(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: "Akun Teknisi tidak memiliki akses ke Purchase Request (PP)." }, { status: 403 });
    }

    const body = await req.json();
    const action = String(body.action || '').trim().toUpperCase();
    const idPp = body.id_pp ? Number(body.id_pp) : null;
    const ppNo = body.pp_no ? String(body.pp_no).trim() : null;
    const rawExpected = Array.isArray(body.expected_ids)
      ? body.expected_ids
      : Array.isArray(body.id_pps)
        ? body.id_pps
        : null;
    const expectedIds = rawExpected
      ? Array.from(
          new Set(
            rawExpected
              .map((v: unknown) => Number(v))
              .filter((n: number) => Number.isSafeInteger(n) && n > 0)
          )
        )
      : [];

    if (!idPp && !ppNo) {
      return NextResponse.json({ error: 'Sertakan id_pp atau pp_no yang akan diproses.' }, { status: 400 });
    }

    // TAHAP 1: CHECKED BY MANAGER MAINTENANCE (Harinto)
    if (action === 'CHECK_MGR') {
      if (!canCheckPp(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Manager Maintenance yang berwenang melakukan Check PP.' }, { status: 403 });
      }

      let updated: Array<{ id_pp: number; pp_no: string; item_id: string; approval_status: string }> = [];
      if (idPp) {
        const rows = await sql`
          UPDATE purchase_requests
          SET
            approval_status = 'MENUNGGU_APPROVE_PM',
            checked_by = ${user.nama_karyawan},
            checked_at = NOW(),
            rejected_by = NULL,
            rejected_at = NULL,
            rejection_reason = NULL
          WHERE id_pp = ${idPp}
            AND approval_status = 'MENUNGGU_CHECK_MGR'
          RETURNING id_pp, pp_no, item_id, approval_status
        `;
        updated = rows as typeof updated;
      } else {
        if (expectedIds.length === 0) {
          return NextResponse.json(
            { error: 'Cakupan item (expected_ids) wajib dikirim setelah meninjau seluruh isi dokumen PP.' },
            { status: 400 }
          );
        }
        const [resRow] = await sql`
          WITH eligible AS (
            SELECT id_pp
            FROM purchase_requests
            WHERE pp_no = ${ppNo}
              AND approval_status = 'MENUNGGU_CHECK_MGR'
            FOR UPDATE
          ),
          scope_check AS (
            SELECT
              COUNT(*)::int AS db_count,
              COUNT(*) FILTER (WHERE id_pp = ANY(${expectedIds}::int[]))::int AS matched_count
            FROM eligible
          ),
          upd AS (
            UPDATE purchase_requests pr
            SET
              approval_status = 'MENUNGGU_APPROVE_PM',
              checked_by = ${user.nama_karyawan},
              checked_at = NOW(),
              rejected_by = NULL,
              rejected_at = NULL,
              rejection_reason = NULL
            FROM scope_check sc
            WHERE pr.pp_no = ${ppNo}
              AND pr.approval_status = 'MENUNGGU_CHECK_MGR'
              AND pr.id_pp = ANY(${expectedIds}::int[])
              AND sc.db_count = ${expectedIds.length}
              AND sc.matched_count = ${expectedIds.length}
            RETURNING pr.id_pp, pr.pp_no, pr.item_id, pr.approval_status
          )
          SELECT
            sc.db_count,
            sc.matched_count,
            COALESCE(json_agg(upd.*) FILTER (WHERE upd.id_pp IS NOT NULL), '[]'::json) AS rows
          FROM scope_check sc
          LEFT JOIN upd ON TRUE
          GROUP BY sc.db_count, sc.matched_count
        `;
        const dbCount = Number(resRow?.db_count ?? 0);
        const matchedCount = Number(resRow?.matched_count ?? 0);
        if (dbCount === 0) {
          return NextResponse.json({ error: 'Tidak ada baris PP berstatus Menunggu Check Manager.' }, { status: 400 });
        }
        if (dbCount !== expectedIds.length || matchedCount !== expectedIds.length) {
          return NextResponse.json(
            {
              error: `Cakupan dokumen PP ${ppNo} tidak sesuai (${expectedIds.length} ditinjau vs ${dbCount} item aktif di server). Muat ulang dan tinjau seluruh item sebelum menyetujui.`,
            },
            { status: 409 }
          );
        }
        updated = (Array.isArray(resRow?.rows) ? resRow.rows : []) as typeof updated;
      }

      if (updated.length === 0) {
        return NextResponse.json({ error: 'Tidak ada baris PP berstatus Menunggu Check Manager.' }, { status: 400 });
      }

      await sendRolePushNotification({
        roles: ['PLANT_MANAGER'],
        title: `PP Menunggu Approve — ${updated[0]?.pp_no || ppNo || ''}`,
        body: `${updated.length} item telah diperiksa ${user.nama_karyawan} dan menunggu persetujuan Plant Manager.`,
        tag: `pp-pm-${updated[0]?.pp_no || ppNo || 'batch'}`,
      }).catch(() => {});
      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP telah diperiksa (${user.nama_karyawan}) dan diteruskan ke Plant Manager (Mulyadi).`,
      });
    }

    // TAHAP 2 (FINAL): APPROVED BY PLANT MANAGER (Mulyadi) -> TRIGGER OTOMATIS KE PURCHASING
    if (action === 'APPROVE_PM') {
      if (!canApprovePp(user.role_akses)) {
        return NextResponse.json({ error: 'Persetujuan akhir PP khusus Plant Manager (Mulyadi).' }, { status: 403 });
      }

      let updated: Array<{ id_pp: number; pp_no: string; item_id: string; approval_status: string }> = [];
      if (idPp) {
        const rows = await sql`
          UPDATE purchase_requests
          SET
            approval_status = 'APPROVED_PLANT_MGR',
            approved_by = ${user.nama_karyawan},
            approved_at = NOW()
          WHERE id_pp = ${idPp}
            AND approval_status = 'MENUNGGU_APPROVE_PM'
          RETURNING id_pp, pp_no, item_id, approval_status
        `;
        updated = rows as typeof updated;
      } else {
        if (expectedIds.length === 0) {
          return NextResponse.json(
            { error: 'Cakupan item (expected_ids) wajib dikirim setelah meninjau seluruh isi dokumen PP.' },
            { status: 400 }
          );
        }
        const [resRow] = await sql`
          WITH eligible AS (
            SELECT id_pp
            FROM purchase_requests
            WHERE pp_no = ${ppNo}
              AND approval_status = 'MENUNGGU_APPROVE_PM'
            FOR UPDATE
          ),
          scope_check AS (
            SELECT
              COUNT(*)::int AS db_count,
              COUNT(*) FILTER (WHERE id_pp = ANY(${expectedIds}::int[]))::int AS matched_count
            FROM eligible
          ),
          upd AS (
            UPDATE purchase_requests pr
            SET
              approval_status = 'APPROVED_PLANT_MGR',
              approved_by = ${user.nama_karyawan},
              approved_at = NOW()
            FROM scope_check sc
            WHERE pr.pp_no = ${ppNo}
              AND pr.approval_status = 'MENUNGGU_APPROVE_PM'
              AND pr.id_pp = ANY(${expectedIds}::int[])
              AND sc.db_count = ${expectedIds.length}
              AND sc.matched_count = ${expectedIds.length}
            RETURNING pr.id_pp, pr.pp_no, pr.item_id, pr.approval_status
          )
          SELECT
            sc.db_count,
            sc.matched_count,
            COALESCE(json_agg(upd.*) FILTER (WHERE upd.id_pp IS NOT NULL), '[]'::json) AS rows
          FROM scope_check sc
          LEFT JOIN upd ON TRUE
          GROUP BY sc.db_count, sc.matched_count
        `;
        const dbCount = Number(resRow?.db_count ?? 0);
        const matchedCount = Number(resRow?.matched_count ?? 0);
        if (dbCount === 0) {
          return NextResponse.json(
            { error: 'Tidak ada baris PP berstatus Menunggu Approve Plant Manager (pastikan sudah diperiksa Manager Maintenance).' },
            { status: 400 }
          );
        }
        if (dbCount !== expectedIds.length || matchedCount !== expectedIds.length) {
          return NextResponse.json(
            {
              error: `Cakupan dokumen PP ${ppNo} tidak sesuai (${expectedIds.length} ditinjau vs ${dbCount} item menunggu persetujuan di server). Muat ulang dan tinjau seluruh item sebelum menyetujui.`,
            },
            { status: 409 }
          );
        }
        updated = (Array.isArray(resRow?.rows) ? resRow.rows : []) as typeof updated;
      }

      if (updated.length === 0) {
        return NextResponse.json(
          { error: 'Tidak ada baris PP berstatus Menunggu Approve Plant Manager (pastikan sudah diperiksa Manager Maintenance).' },
          { status: 400 }
        );
      }

      await sendRolePushNotification({
        roles: ['PURCHASING'],
        title: `PP Disetujui (Siap Dibuat PO) — ${updated[0]?.pp_no || ppNo || ''}`,
        body: `${updated.length} item disetujui Plant Manager (${user.nama_karyawan}) dan siap dibuatkan PO.`,
        tag: `pp-po-${updated[0]?.pp_no || ppNo || 'batch'}`,
      }).catch(() => {});
      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP disetujui oleh Plant Manager (${user.nama_karyawan}) dan otomatis masuk ke antrean Purchasing (Siap Dibuat PO).`,
      });
    }

    // TOLAK / MINTA REVISI
    if (action === 'REJECT') {
      const reason = String(body.rejection_reason || '').trim();
      if (!reason) {
        return NextResponse.json({ error: 'Alasan penolakan / revisi wajib diisi.' }, { status: 400 });
      }

      const allowedFrom: string[] = [];
      if (canCheckPp(user.role_akses)) allowedFrom.push('MENUNGGU_CHECK_MGR');
      if (canApprovePp(user.role_akses)) allowedFrom.push('MENUNGGU_APPROVE_PM');

      if (allowedFrom.length === 0) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang menolak PP.' }, { status: 403 });
      }

      let updated: Array<{ id_pp: number; pp_no: string }> = [];
      if (idPp) {
        const rows = await sql`
          UPDATE purchase_requests
          SET
            approval_status = 'REJECTED',
            rejected_by = ${user.nama_karyawan},
            rejected_at = NOW(),
            rejection_reason = ${reason}
          WHERE id_pp = ${idPp}
            AND approval_status = ANY(${allowedFrom}::text[])
          RETURNING id_pp, pp_no
        `;
        updated = rows as typeof updated;
      } else {
        if (expectedIds.length === 0) {
          return NextResponse.json(
            { error: 'Cakupan item (expected_ids) wajib dikirim sebelum menolak seluruh dokumen PP.' },
            { status: 400 }
          );
        }
        const [resRow] = await sql`
          WITH eligible AS (
            SELECT id_pp
            FROM purchase_requests
            WHERE pp_no = ${ppNo}
              AND approval_status = ANY(${allowedFrom}::text[])
            FOR UPDATE
          ),
          scope_check AS (
            SELECT
              COUNT(*)::int AS db_count,
              COUNT(*) FILTER (WHERE id_pp = ANY(${expectedIds}::int[]))::int AS matched_count
            FROM eligible
          ),
          upd AS (
            UPDATE purchase_requests pr
            SET
              approval_status = 'REJECTED',
              rejected_by = ${user.nama_karyawan},
              rejected_at = NOW(),
              rejection_reason = ${reason}
            FROM scope_check sc
            WHERE pr.pp_no = ${ppNo}
              AND pr.approval_status = ANY(${allowedFrom}::text[])
              AND pr.id_pp = ANY(${expectedIds}::int[])
              AND sc.db_count = ${expectedIds.length}
              AND sc.matched_count = ${expectedIds.length}
            RETURNING pr.id_pp, pr.pp_no
          )
          SELECT
            sc.db_count,
            sc.matched_count,
            COALESCE(json_agg(upd.*) FILTER (WHERE upd.id_pp IS NOT NULL), '[]'::json) AS rows
          FROM scope_check sc
          LEFT JOIN upd ON TRUE
          GROUP BY sc.db_count, sc.matched_count
        `;
        const dbCount = Number(resRow?.db_count ?? 0);
        const matchedCount = Number(resRow?.matched_count ?? 0);
        if (dbCount === 0) {
          return NextResponse.json({ error: 'Baris PP tidak dapat ditolak pada status saat ini.' }, { status: 400 });
        }
        if (dbCount !== expectedIds.length || matchedCount !== expectedIds.length) {
          return NextResponse.json(
            { error: `Cakupan dokumen PP ${ppNo} berubah (${expectedIds.length} vs ${dbCount}). Muat ulang sebelum memproses.` },
            { status: 409 }
          );
        }
        updated = (Array.isArray(resRow?.rows) ? resRow.rows : []) as typeof updated;
      }

      if (updated.length === 0) {
        return NextResponse.json({ error: 'Baris PP tidak dapat ditolak pada status saat ini.' }, { status: 400 });
      }

      await sendRolePushNotification({
        roles: ['STAFF_SUPERVISOR', 'MGR_MAINTENANCE'],
        title: `PP Perlu Revisi — ${updated[0]?.pp_no || ppNo || ''}`,
        body: `${updated.length} item ditolak oleh ${user.nama_karyawan}${reason ? ': ' + reason : ''}.`,
        tag: `pp-rej-${updated[0]?.pp_no || ppNo || 'batch'}`,
      }).catch(() => {});
      return NextResponse.json({
        success: true,
        updatedCount: updated.length,
        message: `${updated.length} item PP ditolak / dikembalikan untuk revisi.`,
      });
    }

    // AJUKAN ULANG SETELAH REVISI
    if (action === 'RESUBMIT') {
      if (!canCreatePp(user.role_akses)) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
      if (!idPp) {
        return NextResponse.json({ error: 'id_pp wajib disertakan untuk pengajuan ulang.' }, { status: 400 });
      }
      let nextQty: number | null = null;
      if (body.qty !== undefined) {
        nextQty = toPositiveNumber(body.qty);
        if (nextQty === null) {
          return NextResponse.json(
            { error: 'Qty revisi harus berupa angka valid lebih besar dari 0.' },
            { status: 400 }
          );
        }
      }
      const updated = await sql`
        UPDATE purchase_requests
        SET
          qty = COALESCE(${nextQty}::numeric, qty),
          remark = COALESCE(${body.remark !== undefined ? String(body.remark).trim() : null}::text, remark),
          approval_status = 'MENUNGGU_CHECK_MGR',
          checked_by = NULL,
          checked_at = NULL,
          approved_by = NULL,
          approved_at = NULL,
          rejected_by = NULL,
          rejected_at = NULL,
          rejection_reason = NULL
        WHERE id_pp = ${idPp}
          AND approval_status = 'REJECTED'
        RETURNING id_pp, pp_no
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: 'Hanya PP berstatus REJECTED yang dapat diajukan ulang.' }, { status: 400 });
      }
      await sendRolePushNotification({
        roles: ['MGR_MAINTENANCE', 'ADMIN'],
        title: `PP Diajukan Ulang — ${updated[0]?.pp_no || ppNo || ''}`,
        body: `Revisi PP diajukan ulang oleh ${user.nama_karyawan} dan menunggu Check Manager.`,
        tag: `pp-resub-${updated[0]?.pp_no || ppNo || 'batch'}`,
      }).catch(() => {});
      return NextResponse.json({
        success: true,
        message: 'PP berhasil diajukan ulang ke Manager Maintenance.',
      });
    }

    return NextResponse.json({ error: `Aksi "${action}" tidak dikenal.` }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses persetujuan PP';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
