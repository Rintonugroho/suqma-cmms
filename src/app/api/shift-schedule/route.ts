import { isPgPermissionError } from '@/lib/ddlSafe';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canApprovePp, canCheckPp, isCmmsAdmin } from '@/lib/roles';
import {
  addDaysIso,
  buildShiftDocNo,
  getDefaultTargetMondayWib,
  getMondayOfWeek,
  getWeekDates,
  isValidIsoDate,
  normalizeShiftCode,
} from '@/lib/shiftSchedule';

let shiftTablesReady: Promise<void> | null = null;

async function ensureShiftTables(): Promise<void> {
  if (!shiftTablesReady) {
    shiftTablesReady = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS shift_schedules (
          id SERIAL PRIMARY KEY,
          doc_no VARCHAR(60) NOT NULL,
          week_start DATE NOT NULL UNIQUE,
          week_end DATE NOT NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
          revision_no INT NOT NULL DEFAULT 0,
          notes TEXT,
          created_by VARCHAR(120),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_by VARCHAR(120),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          submitted_by VARCHAR(120),
          submitted_at TIMESTAMPTZ,
          checked_by VARCHAR(120),
          checked_at TIMESTAMPTZ,
          approved_by VARCHAR(120),
          approved_at TIMESTAMPTZ,
          rejected_by VARCHAR(120),
          rejected_at TIMESTAMPTZ,
          rejection_note TEXT,
          hrd_submitted_by VARCHAR(120),
          hrd_submitted_at TIMESTAMPTZ,
          hrd_receiver_name VARCHAR(120),
          hrd_note TEXT
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS shift_schedule_items (
          id SERIAL PRIMARY KEY,
          schedule_id INT NOT NULL REFERENCES shift_schedules(id) ON DELETE CASCADE,
          id_teknisi INT NOT NULL REFERENCES master_teknisi(id_teknisi) ON DELETE CASCADE,
          work_date DATE NOT NULL,
          shift_code VARCHAR(10) NOT NULL DEFAULT 'OFF',
          ot_hours NUMERIC(4,1) NOT NULL DEFAULT 0,
          ot_start VARCHAR(10),
          ot_end VARCHAR(10),
          ot_reason VARCHAR(120),
          note TEXT,
          UNIQUE(schedule_id, id_teknisi, work_date)
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_shift_items_schedule_date
        ON shift_schedule_items (schedule_id, work_date)
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      shiftTablesReady = null;
      throw err;
    });
  }
  return shiftTablesReady;
}

function cleanStr(raw: unknown, maxLen = 200): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export async function GET(req: NextRequest) {
  try {
    await ensureShiftTables();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const rawWeek = (req.nextUrl.searchParams.get('week_start') || '').trim();
    const weekStart = isValidIsoDate(rawWeek)
      ? getMondayOfWeek(rawWeek)
      : getDefaultTargetMondayWib();
    const weekEnd = addDaysIso(weekStart, 6);
    const dates = getWeekDates(weekStart);

    const [schedRows, personnelRows, recentRows] = await Promise.all([
      sql`
        SELECT
          id,
          doc_no,
          TO_CHAR(week_start, 'YYYY-MM-DD') AS week_start,
          TO_CHAR(week_end, 'YYYY-MM-DD') AS week_end,
          status,
          revision_no,
          COALESCE(notes, '') AS notes,
          created_by,
          created_at,
          updated_by,
          updated_at,
          submitted_by,
          submitted_at,
          checked_by,
          checked_at,
          approved_by,
          approved_at,
          rejected_by,
          rejected_at,
          COALESCE(rejection_note, '') AS rejection_note,
          hrd_submitted_by,
          hrd_submitted_at,
          COALESCE(hrd_receiver_name, '') AS hrd_receiver_name,
          COALESCE(hrd_note, '') AS hrd_note
        FROM shift_schedules
        WHERE week_start = ${weekStart}::date
        LIMIT 1
      `,
      sql`
        SELECT
          id_teknisi,
          CASE WHEN ${isCmmsAdmin(user.role_akses)}::boolean
            THEN NULLIF(BTRIM(nik), '')
            ELSE NULL
          END AS shift_nik,
          nama_karyawan,
          nama_panggilan,
          COALESCE(jabatan_role, '') AS jabatan_role,
          COALESCE(seksi_line, 'Maintenance') AS seksi_line,
          COALESCE(role_akses, 'TEKNISI') AS role_akses
        FROM master_teknisi
        WHERE aktif = TRUE
          AND COALESCE(is_field_technician, TRUE) = TRUE
        ORDER BY
          CASE
            WHEN LOWER(COALESCE(jabatan_role, '')) LIKE '%staff%'
              OR LOWER(COALESCE(jabatan_role, '')) LIKE '%super%'
              OR UPPER(COALESCE(role_akses, '')) = 'STAFF_SUPERVISOR' THEN 1
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%mekan%' THEN 2
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%elektr%' THEN 3
            WHEN LOWER(COALESCE(seksi_line, '')) LIKE '%util%' THEN 4
            ELSE 5
          END,
          id_teknisi ASC
      `,
      sql`
        SELECT
          id,
          doc_no,
          TO_CHAR(week_start, 'YYYY-MM-DD') AS week_start,
          TO_CHAR(week_end, 'YYYY-MM-DD') AS week_end,
          status,
          revision_no
        FROM shift_schedules
        ORDER BY week_start DESC
        LIMIT 12
      `,
    ]);

    const schedule = schedRows[0] || null;
    let items: Array<{
      id_teknisi: number;
      work_date: string;
      shift_code: string;
      ot_hours: number;
      ot_start: string;
      ot_end: string;
      ot_reason: string;
      note: string;
    }> = [];

    if (schedule) {
      const rawItems = await sql`
        SELECT
          id_teknisi,
          TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date,
          shift_code,
          COALESCE(ot_hours, 0)::float8 AS ot_hours,
          COALESCE(ot_start, '') AS ot_start,
          COALESCE(ot_end, '') AS ot_end,
          COALESCE(ot_reason, '') AS ot_reason,
          COALESCE(note, '') AS note
        FROM shift_schedule_items
        WHERE schedule_id = ${Number(schedule.id)}
        ORDER BY id_teknisi ASC, work_date ASC
      `;
      items = rawItems.map((r) => ({
        id_teknisi: Number(r.id_teknisi),
        work_date: String(r.work_date),
        shift_code: normalizeShiftCode(r.shift_code),
        ot_hours: Number(r.ot_hours || 0),
        ot_start: String(r.ot_start || ''),
        ot_end: String(r.ot_end || ''),
        ot_reason: String(r.ot_reason || ''),
        note: String(r.note || ''),
      }));
    }

    return NextResponse.json(
      {
        week_start: weekStart,
        week_end: weekEnd,
        dates,
        suggested_doc_no: buildShiftDocNo(weekStart),
        schedule,
        personnel: personnelRows.map((p) => ({
          employeeNik: isCmmsAdmin(user.role_akses)
            ? String(p.shift_nik ?? '').trim()
            : '',
          id_teknisi: Number(p.id_teknisi),
          nama_karyawan: String(p.nama_karyawan),
          nama_panggilan: String(p.nama_panggilan),
          jabatan_role: String(p.jabatan_role),
          seksi_line: String(p.seksi_line),
          role_akses: String(p.role_akses),
        })),
        items,
        recentWeeks: recentRows.map((w) => ({
          id: Number(w.id),
          doc_no: String(w.doc_no),
          week_start: String(w.week_start),
          week_end: String(w.week_end),
          status: String(w.status),
          revision_no: Number(w.revision_no || 0),
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat jadwal shift';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureShiftTables();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!isCmmsAdmin(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor, Manager Maintenance, atau Plant Manager yang dapat menyusun jadwal shift.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const rawWeek = cleanStr(body.week_start, 20);
    if (!isValidIsoDate(rawWeek)) {
      return NextResponse.json({ error: 'Tanggal mulai minggu (week_start) tidak valid.' }, { status: 400 });
    }

    const weekStart = getMondayOfWeek(rawWeek);
    const weekEnd = addDaysIso(weekStart, 6);
    const validDates = new Set(getWeekDates(weekStart));
    const mode = cleanStr(body.mode || 'SAVE_DRAFT', 20).toUpperCase();
    const notes = cleanStr(body.notes, 1000) || null;
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'Daftar jadwal shift tidak boleh kosong.' }, { status: 400 });
    }

    // Validasi item & aturan wajib alasan untuk setiap OT > 0
    const normalizedItems: Array<{
      id_teknisi: number;
      work_date: string;
      shift_code: string;
      ot_hours: number;
      ot_start: string | null;
      ot_end: string | null;
      ot_reason: string | null;
      note: string | null;
    }> = [];

    for (const raw of rawItems) {
      const idTeknisi = Number(raw.id_teknisi);
      const workDate = cleanStr(raw.work_date, 20);
      if (!Number.isSafeInteger(idTeknisi) || idTeknisi <= 0 || !validDates.has(workDate)) {
        continue;
      }
      const isSunday = workDate === weekEnd;
      const shiftCode = isSunday ? 'OFF' : normalizeShiftCode(raw.shift_code);
      const otHoursNum = Math.max(0, Math.min(16, Math.round(Number(raw.ot_hours || 0) * 2) / 2));
      const otStart = otHoursNum > 0 ? cleanStr(raw.ot_start, 10) || null : null;
      const otEnd = otHoursNum > 0 ? cleanStr(raw.ot_end, 10) || null : null;
      const otReason = otHoursNum > 0 ? cleanStr(raw.ot_reason, 120) || null : null;
      const note = cleanStr(raw.note, 300) || null;

      if (mode === 'SUBMIT' && otHoursNum > 0 && !otReason) {
        return NextResponse.json(
          { error: `Keperluan / alasan lembur wajib diisi untuk semua jadwal OT (tanggal ${workDate}).` },
          { status: 400 }
        );
      }

      normalizedItems.push({
        id_teknisi: idTeknisi,
        work_date: workDate,
        shift_code: shiftCode,
        ot_hours: otHoursNum,
        ot_start: otStart,
        ot_end: otEnd,
        ot_reason: otReason,
        note,
      });
    }

    if (normalizedItems.length === 0) {
      return NextResponse.json({ error: 'Tidak ada baris jadwal valid untuk disimpan.' }, { status: 400 });
    }

    // Cek dokumen minggu ini
    const existingRows = await sql`
      SELECT id, doc_no, status, revision_no, created_by, submitted_by, submitted_at
      FROM shift_schedules
      WHERE week_start = ${weekStart}::date
      LIMIT 1
    `;
    const existing = existingRows[0];

    if (
      existing &&
      (existing.status === 'APPROVED_PLANT_MGR' || existing.status === 'SUBMITTED_HRD')
    ) {
      return NextResponse.json(
        {
          error:
            'Jadwal minggu ini sudah disetujui Plant Manager / diserahkan ke HRD. Klik "Buka Revisi" terlebih dahulu jika ingin melakukan perubahan.',
        },
        { status: 409 }
      );
    }

    const actorName = user.nama_karyawan;
    const docNo = existing ? String(existing.doc_no) : buildShiftDocNo(weekStart);

    // Tentukan status tujuan
    let nextStatus = existing ? String(existing.status) : 'DRAFT';
    const prevMaker = existing
      ? String(existing.submitted_by || existing.created_by || '').trim() || null
      : null;
    const prevSubmittedAtIso = (() => {
      if (!existing?.submitted_by || !existing?.submitted_at) return null;
      const dt =
        existing.submitted_at instanceof Date
          ? existing.submitted_at
          : new Date(String(existing.submitted_at));
      return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
    })();
    let submittedBy: string | null = null;
    let setSubmittedNow = false;
    let preserveSubmittedAtIso: string | null = null;
    let checkedBy: string | null = null;
    let setCheckedNow = false;
    let approvedBy: string | null = null;
    let setApprovedNow = false;

    if (mode === 'SUBMIT') {
      const isApproverOrChecker = canApprovePp(user.role_akses) || canCheckPp(user.role_akses);
      // Aturan 1: Pertahankan nama pembuat/pengaju asli saat Manager/Plant Manager submit atau revisi
      if (
        isApproverOrChecker &&
        prevMaker &&
        prevMaker.toLowerCase() !== actorName.trim().toLowerCase()
      ) {
        submittedBy = prevMaker;
        preserveSubmittedAtIso = prevSubmittedAtIso;
      } else {
        submittedBy = actorName;
      }
      setSubmittedNow = true;
      if (canApprovePp(user.role_akses)) {
        nextStatus = 'APPROVED_PLANT_MGR';
        checkedBy = actorName;
        setCheckedNow = true;
        approvedBy = actorName;
        setApprovedNow = true;
      } else if (canCheckPp(user.role_akses)) {
        nextStatus = 'MENUNGGU_APPROVE_PM';
        checkedBy = actorName;
        setCheckedNow = true;
      } else {
        nextStatus = 'MENUNGGU_CHECK_MGR';
      }
    }

    // Satu transaksi atomik (CTE tunggal): simpan header jadwal, status persetujuan, dan seluruh detail roster sekaligus
    const idArr = normalizedItems.map((i) => i.id_teknisi);
    const dateArr = normalizedItems.map((i) => i.work_date);
    const codeArr = normalizedItems.map((i) => i.shift_code);
    const otHrsArr = normalizedItems.map((i) => i.ot_hours);
    const otStartArr = normalizedItems.map((i) => i.ot_start);
    const otEndArr = normalizedItems.map((i) => i.ot_end);
    const otReasonArr = normalizedItems.map((i) => i.ot_reason);
    const noteArr = normalizedItems.map((i) => i.note);
    const submittedAtIso = setSubmittedNow ? new Date().toISOString() : null;
    const checkedAtIso = setCheckedNow ? new Date().toISOString() : null;
    const approvedAtIso = setApprovedNow ? new Date().toISOString() : null;

    const savedRows = !existing
      ? await sql`
          WITH hdr AS (
            INSERT INTO shift_schedules (
              doc_no, week_start, week_end, status, notes,
              created_by, updated_by,
              submitted_by, submitted_at,
              checked_by, checked_at,
              approved_by, approved_at
            )
            VALUES (
              ${docNo}, ${weekStart}::date, ${weekEnd}::date, ${nextStatus}, ${notes},
              ${actorName}, ${actorName},
              ${submittedBy}, ${submittedAtIso}::timestamptz,
              ${checkedBy}, ${checkedAtIso}::timestamptz,
              ${approvedBy}, ${approvedAtIso}::timestamptz
            )
            RETURNING id, doc_no, status
          ),
          upserted_items AS (
            INSERT INTO shift_schedule_items (
              schedule_id, id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note
            )
            SELECT
              hdr.id,
              v.id_teknisi,
              v.work_date::date,
              v.shift_code,
              v.ot_hours,
              v.ot_start,
              v.ot_end,
              v.ot_reason,
              v.note
            FROM hdr
            CROSS JOIN unnest(
              ${idArr}::int[],
              ${dateArr}::text[],
              ${codeArr}::text[],
              ${otHrsArr}::numeric[],
              ${otStartArr}::text[],
              ${otEndArr}::text[],
              ${otReasonArr}::text[],
              ${noteArr}::text[]
            ) AS v(id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note)
            ON CONFLICT (schedule_id, id_teknisi, work_date)
            DO UPDATE SET
              shift_code = EXCLUDED.shift_code,
              ot_hours = EXCLUDED.ot_hours,
              ot_start = EXCLUDED.ot_start,
              ot_end = EXCLUDED.ot_end,
              ot_reason = EXCLUDED.ot_reason,
              note = EXCLUDED.note
            RETURNING 1
          )
          SELECT hdr.id, hdr.doc_no, hdr.status, (SELECT COUNT(*)::int FROM upserted_items) AS item_count
          FROM hdr
        `
      : mode === 'SUBMIT'
        ? await sql`
            WITH hdr AS (
              UPDATE shift_schedules
              SET
                status = ${nextStatus},
                notes = ${notes},
                updated_by = ${actorName},
                updated_at = NOW(),
                submitted_by = ${submittedBy},
                submitted_at = COALESCE(${preserveSubmittedAtIso}::timestamptz, NOW()),
                checked_by = ${setCheckedNow ? checkedBy : null},
                checked_at = ${checkedAtIso}::timestamptz,
                approved_by = ${setApprovedNow ? approvedBy : null},
                approved_at = ${approvedAtIso}::timestamptz,
                rejected_by = NULL,
                rejected_at = NULL,
                rejection_note = NULL
              WHERE id = ${Number(existing.id)}
                AND status NOT IN ('APPROVED_PLANT_MGR', 'SUBMITTED_HRD')
              RETURNING id, doc_no, status
            ),
            upserted_items AS (
              INSERT INTO shift_schedule_items (
                schedule_id, id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note
              )
              SELECT
                hdr.id,
                v.id_teknisi,
                v.work_date::date,
                v.shift_code,
                v.ot_hours,
                v.ot_start,
                v.ot_end,
                v.ot_reason,
                v.note
              FROM hdr
              CROSS JOIN unnest(
                ${idArr}::int[],
                ${dateArr}::text[],
                ${codeArr}::text[],
                ${otHrsArr}::numeric[],
                ${otStartArr}::text[],
                ${otEndArr}::text[],
                ${otReasonArr}::text[],
                ${noteArr}::text[]
              ) AS v(id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note)
              ON CONFLICT (schedule_id, id_teknisi, work_date)
              DO UPDATE SET
                shift_code = EXCLUDED.shift_code,
                ot_hours = EXCLUDED.ot_hours,
                ot_start = EXCLUDED.ot_start,
                ot_end = EXCLUDED.ot_end,
                ot_reason = EXCLUDED.ot_reason,
                note = EXCLUDED.note
              RETURNING 1
            )
            SELECT hdr.id, hdr.doc_no, hdr.status, (SELECT COUNT(*)::int FROM upserted_items) AS item_count
            FROM hdr
          `
        : await sql`
            WITH hdr AS (
              UPDATE shift_schedules
              SET
                notes = ${notes},
                updated_by = ${actorName},
                updated_at = NOW()
              WHERE id = ${Number(existing.id)}
                AND status NOT IN ('APPROVED_PLANT_MGR', 'SUBMITTED_HRD')
              RETURNING id, doc_no, status
            ),
            upserted_items AS (
              INSERT INTO shift_schedule_items (
                schedule_id, id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note
              )
              SELECT
                hdr.id,
                v.id_teknisi,
                v.work_date::date,
                v.shift_code,
                v.ot_hours,
                v.ot_start,
                v.ot_end,
                v.ot_reason,
                v.note
              FROM hdr
              CROSS JOIN unnest(
                ${idArr}::int[],
                ${dateArr}::text[],
                ${codeArr}::text[],
                ${otHrsArr}::numeric[],
                ${otStartArr}::text[],
                ${otEndArr}::text[],
                ${otReasonArr}::text[],
                ${noteArr}::text[]
              ) AS v(id_teknisi, work_date, shift_code, ot_hours, ot_start, ot_end, ot_reason, note)
              ON CONFLICT (schedule_id, id_teknisi, work_date)
              DO UPDATE SET
                shift_code = EXCLUDED.shift_code,
                ot_hours = EXCLUDED.ot_hours,
                ot_start = EXCLUDED.ot_start,
                ot_end = EXCLUDED.ot_end,
                ot_reason = EXCLUDED.ot_reason,
                note = EXCLUDED.note
              RETURNING 1
            )
            SELECT hdr.id, hdr.doc_no, hdr.status, (SELECT COUNT(*)::int FROM upserted_items) AS item_count
            FROM hdr
          `;

    if (!savedRows[0]) {
      return NextResponse.json(
        {
          error:
            'Jadwal minggu ini sudah berubah status menjadi Disetujui / Diserahkan HRD saat Anda menyimpan. Muat ulang halaman sebelum melakukan perubahan.',
        },
        { status: 409 }
      );
    }
    const scheduleId = Number(savedRows[0].id);

    const msg =
      mode === 'SUBMIT'
        ? nextStatus === 'APPROVED_PLANT_MGR'
          ? `Jadwal ${docNo} berhasil dibuat dan disetujui (Plant Manager). Siap cetak & serahkan ke HRD.`
          : nextStatus === 'MENUNGGU_APPROVE_PM'
            ? `Jadwal ${docNo} berhasil diajukan & diteruskan ke Plant Manager.`
            : `Jadwal ${docNo} berhasil disubmit ke Manager Maintenance untuk pemeriksaan.`
        : `Draft jadwal ${docNo} berhasil disimpan.`;

    return NextResponse.json({ success: true, schedule_id: scheduleId, doc_no: docNo, status: nextStatus, message: msg });
  } catch (error: unknown) {
    const pgCode = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
    if (pgCode === '23505') {
      return NextResponse.json(
        { error: 'Jadwal untuk minggu ini baru saja dibuat oleh pengguna lain. Muat ulang halaman lalu coba lagi.' },
        { status: 409 }
      );
    }
    const message = error instanceof Error ? error.message : 'Gagal menyimpan jadwal shift';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await ensureShiftTables();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const id = Number(body.id);
    const action = cleanStr(body.action, 30).toUpperCase();
    if (!Number.isSafeInteger(id) || id <= 0) {
      return NextResponse.json({ error: 'ID jadwal tidak valid.' }, { status: 400 });
    }

    const rows = await sql`
      SELECT id, doc_no, status, revision_no
      FROM shift_schedules
      WHERE id = ${id}
      LIMIT 1
    `;
    const cur = rows[0];
    if (!cur) {
      return NextResponse.json({ error: 'Dokumen jadwal shift tidak ditemukan.' }, { status: 404 });
    }

    const actor = user.nama_karyawan;

    if (action === 'CHECK_MGR') {
      if (!canCheckPp(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Manager Maintenance yang berwenang memeriksa jadwal.' }, { status: 403 });
      }
      if (cur.status !== 'MENUNGGU_CHECK_MGR') {
        return NextResponse.json({ error: 'Status jadwal tidak berada di tahap pemeriksaan Manager.' }, { status: 409 });
      }
      const upd = await sql`
        UPDATE shift_schedules
        SET status = 'MENUNGGU_APPROVE_PM',
            checked_by = ${actor},
            checked_at = NOW(),
            updated_by = ${actor},
            updated_at = NOW()
        WHERE id = ${id}
          AND status = 'MENUNGGU_CHECK_MGR'
        RETURNING id
      `;
      if (!upd[0]) {
        return NextResponse.json({ error: 'Status jadwal telah berubah oleh pengguna lain. Muat ulang halaman.' }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: `Jadwal ${cur.doc_no} telah diperiksa (Checked by Manager Maintenance) dan diteruskan ke Plant Manager.`,
      });
    }

    if (action === 'APPROVE_PM') {
      if (!canApprovePp(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Plant Manager yang berwenang menyetujui jadwal.' }, { status: 403 });
      }
      if (cur.status !== 'MENUNGGU_APPROVE_PM' && cur.status !== 'MENUNGGU_CHECK_MGR') {
        return NextResponse.json({ error: 'Status jadwal belum diajukan untuk persetujuan.' }, { status: 409 });
      }
      const upd = await sql`
        UPDATE shift_schedules
        SET status = 'APPROVED_PLANT_MGR',
            checked_by = COALESCE(checked_by, ${actor}),
            checked_at = COALESCE(checked_at, NOW()),
            approved_by = ${actor},
            approved_at = NOW(),
            updated_by = ${actor},
            updated_at = NOW()
        WHERE id = ${id}
          AND status IN ('MENUNGGU_APPROVE_PM', 'MENUNGGU_CHECK_MGR')
        RETURNING id
      `;
      if (!upd[0]) {
        return NextResponse.json({ error: 'Status jadwal telah berubah oleh pengguna lain. Muat ulang halaman.' }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: `Jadwal ${cur.doc_no} disetujui Plant Manager. Silakan cetak / ekspor untuk diserahkan ke HRD.`,
      });
    }

    if (action === 'REJECT') {
      if (!canCheckPp(user.role_akses) && !canApprovePp(user.role_akses)) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang mengembalikan jadwal.' }, { status: 403 });
      }
      if (cur.status !== 'MENUNGGU_CHECK_MGR' && cur.status !== 'MENUNGGU_APPROVE_PM') {
        return NextResponse.json(
          {
            error:
              cur.status === 'APPROVED_PLANT_MGR' || cur.status === 'SUBMITTED_HRD'
                ? 'Jadwal yang sudah disetujui / diserahkan ke HRD tidak dapat ditolak langsung. Gunakan "Buka Revisi".'
                : 'Jadwal tidak berada dalam tahap menunggu pemeriksaan / persetujuan.',
          },
          { status: 409 }
        );
      }
      const note = cleanStr(body.rejection_note, 400);
      if (!note) {
        return NextResponse.json({ error: 'Catatan revisi wajib diisi saat mengembalikan jadwal.' }, { status: 400 });
      }
      const upd = await sql`
        UPDATE shift_schedules
        SET status = 'DRAFT',
            rejected_by = ${actor},
            rejected_at = NOW(),
            rejection_note = ${note},
            checked_by = NULL,
            checked_at = NULL,
            approved_by = NULL,
            approved_at = NULL,
            updated_by = ${actor},
            updated_at = NOW()
        WHERE id = ${id}
          AND status IN ('MENUNGGU_CHECK_MGR', 'MENUNGGU_APPROVE_PM')
        RETURNING id
      `;
      if (!upd[0]) {
        return NextResponse.json({ error: 'Status jadwal telah berubah oleh pengguna lain. Muat ulang halaman.' }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: `Jadwal ${cur.doc_no} dikembalikan ke Draft untuk revisi.`,
      });
    }

    if (action === 'MARK_HRD') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Anda tidak memiliki akses mencatat serah terima HRD.' }, { status: 403 });
      }
      if (cur.status !== 'APPROVED_PLANT_MGR') {
        return NextResponse.json(
          {
            error:
              cur.status === 'SUBMITTED_HRD'
                ? 'Jadwal ini sudah dicatat diserahkan ke HRD.'
                : 'Jadwal harus disetujui Plant Manager terlebih dahulu sebelum diserahkan ke HRD.',
          },
          { status: 409 }
        );
      }
      const receiver = cleanStr(body.hrd_receiver_name, 120) || 'HRD';
      const hrdNote = cleanStr(body.hrd_note, 300) || null;
      const upd = await sql`
        UPDATE shift_schedules
        SET status = 'SUBMITTED_HRD',
            hrd_submitted_by = ${actor},
            hrd_submitted_at = NOW(),
            hrd_receiver_name = ${receiver},
            hrd_note = ${hrdNote},
            updated_by = ${actor},
            updated_at = NOW()
        WHERE id = ${id}
          AND status = 'APPROVED_PLANT_MGR'
        RETURNING id
      `;
      if (!upd[0]) {
        return NextResponse.json({ error: 'Status jadwal telah berubah. Pastikan jadwal berstatus Approved Plant Manager.' }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: `Jadwal ${cur.doc_no} ditandai sudah diserahkan ke HRD (${receiver}).`,
      });
    }

    if (action === 'REOPEN_REVISION') {
      if (!isCmmsAdmin(user.role_akses)) {
        return NextResponse.json({ error: 'Hanya Staff/Supervisor, Manager, atau Plant Manager yang dapat membuka revisi.' }, { status: 403 });
      }
      const upd = await sql`
        UPDATE shift_schedules
        SET status = 'DRAFT',
            revision_no = COALESCE(revision_no, 0) + 1,
            checked_by = NULL,
            checked_at = NULL,
            approved_by = NULL,
            approved_at = NULL,
            hrd_submitted_by = NULL,
            hrd_submitted_at = NULL,
            updated_by = ${actor},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING revision_no
      `;
      const nextRev = Number(upd[0]?.revision_no || Number(cur.revision_no || 0) + 1);
      return NextResponse.json({
        success: true,
        message: `Jadwal ${cur.doc_no} dibuka kembali sebagai Revisi #${nextRev}. Silakan ubah lalu submit ulang.`,
      });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses status jadwal shift';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
