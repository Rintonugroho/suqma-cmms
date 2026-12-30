import { isCmmsAdmin } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export const maxDuration = 60;

interface IncomingRow {
  rowNum?: number;
  week_no?: string;
  date?: string;
  day?: string;
  grup_equipment?: string;
  kode_equipment?: string;
  equipment?: string;
  kode_sub_equipment?: string;
  sub_equipment?: string;
  kode_task?: string;
  maintenance_task?: string;
  frequency?: string;
  kondisi_mesin?: string;
  durasi_menit?: number | string;
  responsible_party?: string;
  comment?: string;
  status?: string;
}

interface PreparedRow {
  week_no: string;
  date: string;
  day: string;
  grup_equipment: string;
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string | null;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  kondisi_mesin: string;
  durasi_menit: number;
  responsible_party: string;
  comment: string | null;
  status: string;
}

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function getDayAndWeek(isoDate: string): { day: string; weekNo: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = DAY_NAMES_ID[dt.getUTCDay()];
  const temp = new Date(Date.UTC(y, m - 1, d));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((temp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { day, weekNo: `W${String(weekNum).padStart(2, '0')}` };
}

function isValidCalendarYmd(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

function parseIntSafe(val: unknown, fallback = 0): number {
  const safeFallback = Number.isFinite(fallback) && fallback >= 0 ? Math.round(fallback) : 0;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : safeFallback;
  }
  const raw = String(val ?? '').trim();
  if (!raw) return safeFallback;
  const normalized = raw.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return safeFallback;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : safeFallback;
}

const ALLOWED_PM_STATUS_MAP: Record<string, string> = {
  open: 'Open',
  closed: 'Closed',
  done: 'Closed',
  selesai: 'Closed',
  'ng - pending': 'NG - Pending',
  'ng - escalated': 'NG - Escalated',
  ng: 'NG - Pending',
};

function normalizePmImportStatus(raw: unknown): string {
  const key = String(raw ?? '').trim().toLowerCase();
  return ALLOWED_PM_STATUS_MAP[key] || 'Open';
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !isCmmsAdmin(user.role_akses)) {
      return NextResponse.json({ error: 'Akses khusus Admin.' }, { status: 403 });
    }

    const body = await req.json();
    const rawRows: IncomingRow[] = Array.isArray(body?.rows) ? body.rows : [];
    const skipDuplicates = body?.skipDuplicates !== false;

    if (rawRows.length === 0) {
      return NextResponse.json({ error: 'Tidak ada data baris untuk diimpor.' }, { status: 400 });
    }
    if (rawRows.length > 1000) {
      return NextResponse.json({ error: 'Maksimal 1.000 baris per batch.' }, { status: 400 });
    }

    const distinctTaskCodes = Array.from(
      new Set(
        rawRows
          .map((r) => String(r.kode_task || '').trim())
          .filter(Boolean)
      )
    );
    const distinctSubCodes = Array.from(
      new Set(
        rawRows
          .map((r) => String(r.kode_sub_equipment || '').trim())
          .filter(Boolean)
      )
    );

    const [taskRows, subRows, teknisiRows] = await Promise.all([
      distinctTaskCodes.length > 0
        ? sql`
            SELECT
              t.kode_task,
              t.kode_equipment,
              t.equipment,
              t.kode_sub_equipment,
              t.sub_equipment,
              t.frekuensi,
              t.pekerjaan_pm,
              t.kondisi_mesin,
              t.pelaksana_usulan,
              t.durasi_estimasi_menit,
              e.grup_equipment
            FROM master_task_list t
            LEFT JOIN master_equipment_sub e ON e.kode_sub_equipment = t.kode_sub_equipment
            WHERE LOWER(t.kode_task) = ANY(${distinctTaskCodes.map((c) => c.toLowerCase())}::text[])
          `
        : Promise.resolve([]),
      distinctSubCodes.length > 0
        ? sql`
            SELECT kode_sub_equipment, grup_equipment, kode_equipment, equipment, sub_equipment
            FROM master_equipment_sub
            WHERE LOWER(kode_sub_equipment) = ANY(${distinctSubCodes.map((c) => c.toLowerCase())}::text[])
          `
        : Promise.resolve([]),
      sql`SELECT nama_panggilan, nama_karyawan FROM master_teknisi`,
    ]);

    const taskMap = new Map<string, Record<string, unknown>>();
    for (const t of taskRows) {
      taskMap.set(String(t.kode_task).toLowerCase(), t);
    }

    const subMap = new Map<string, Record<string, unknown>>();
    for (const s of subRows) {
      subMap.set(String(s.kode_sub_equipment).toLowerCase(), s);
    }

    const techMap = new Map<string, string>();
    for (const tk of teknisiRows) {
      const panggilan = String(tk.nama_panggilan || '').trim();
      const karyawan = String(tk.nama_karyawan || '').trim();
      if (panggilan) techMap.set(panggilan.toLowerCase(), panggilan);
      if (karyawan && panggilan) techMap.set(karyawan.toLowerCase(), panggilan);
    }

    const prepared: PreparedRow[] = [];
    const seenKeys = new Set<string>();
    const errors: string[] = [];
    let batchDuplicates = 0;

    for (let idx = 0; idx < rawRows.length; idx++) {
      const r = rawRows[idx];
      const lineLabel = r.rowNum ? `Baris ${r.rowNum}` : `Baris #${idx + 2}`;

      const dateStr = String(r.date || '').trim();
      if (!isValidCalendarYmd(dateStr)) {
        errors.push(`${lineLabel}: Tanggal kalender tidak valid ("${r.date ?? ''}").`);
        continue;
      }

      const rawKodeTask = String(r.kode_task || '').trim();
      const taskMaster = rawKodeTask ? taskMap.get(rawKodeTask.toLowerCase()) : undefined;
      if (!taskMaster) {
        errors.push(`${lineLabel}: Kode Task "${rawKodeTask || '(kosong)'}" tidak ditemukan di master_task_list.`);
        continue;
      }

      const exactKodeTask = String(taskMaster.kode_task);
      const dupKey = `${dateStr}|${exactKodeTask}`;
      if (skipDuplicates && seenKeys.has(dupKey)) {
        batchDuplicates++;
        continue;
      }
      seenKeys.add(dupKey);

      const rawSubCode = String(r.kode_sub_equipment || '').trim();
      const subMaster = rawSubCode ? subMap.get(rawSubCode.toLowerCase()) : undefined;
      const validKodeSub = subMaster
        ? String(subMaster.kode_sub_equipment)
        : taskMaster.kode_sub_equipment
        ? String(taskMaster.kode_sub_equipment)
        : null;

      const rawPic = String(r.responsible_party || '').trim();
      const resolvedPic =
        (rawPic ? techMap.get(rawPic.toLowerCase()) : undefined) ||
        (taskMaster.pelaksana_usulan
          ? techMap.get(String(taskMaster.pelaksana_usulan).toLowerCase())
          : undefined);

      if (!resolvedPic) {
        errors.push(
          `${lineLabel}: Teknisi PIC "${rawPic || '(kosong)'}" tidak terdaftar di master_teknisi.`
        );
        continue;
      }

      const { day: autoDay, weekNo: autoWeek } = getDayAndWeek(dateStr);

      prepared.push({
        week_no: String(r.week_no || '').trim() || autoWeek,
        date: dateStr,
        day: String(r.day || '').trim() || autoDay,
        grup_equipment:
          String(r.grup_equipment || '').trim() ||
          String(subMaster?.grup_equipment || taskMaster.grup_equipment || ''),
        kode_equipment:
          String(r.kode_equipment || '').trim() ||
          String(subMaster?.kode_equipment || taskMaster.kode_equipment || ''),
        equipment:
          String(r.equipment || '').trim() ||
          String(subMaster?.equipment || taskMaster.equipment || ''),
        kode_sub_equipment: validKodeSub,
        sub_equipment:
          String(r.sub_equipment || '').trim() ||
          String(subMaster?.sub_equipment || taskMaster.sub_equipment || ''),
        kode_task: exactKodeTask,
        maintenance_task:
          String(r.maintenance_task || '').trim() || String(taskMaster.pekerjaan_pm || ''),
        frequency:
          String(r.frequency || '').trim() || String(taskMaster.frekuensi || ''),
        kondisi_mesin:
          String(r.kondisi_mesin || '').trim() || String(taskMaster.kondisi_mesin || ''),
        durasi_menit: parseIntSafe(
          r.durasi_menit,
          Number(taskMaster.durasi_estimasi_menit || 0)
        ),
        responsible_party: resolvedPic,
        comment: String(r.comment || '').trim() || null,
        status: normalizePmImportStatus(r.status),
      });
    }

    if (prepared.length === 0) {
      return NextResponse.json({
        success: true,
        inserted: 0,
        duplicates: batchDuplicates,
        failed: errors.length,
        errors: errors.slice(0, 30),
      });
    }

    const insertedRows = await sql`
      WITH incoming AS (
        SELECT *
        FROM UNNEST(
          ${prepared.map((p) => p.week_no)}::text[],
          ${prepared.map((p) => p.date)}::date[],
          ${prepared.map((p) => p.day)}::text[],
          ${prepared.map((p) => p.grup_equipment)}::text[],
          ${prepared.map((p) => p.kode_equipment)}::text[],
          ${prepared.map((p) => p.equipment)}::text[],
          ${prepared.map((p) => p.kode_sub_equipment)}::text[],
          ${prepared.map((p) => p.sub_equipment)}::text[],
          ${prepared.map((p) => p.kode_task)}::text[],
          ${prepared.map((p) => p.maintenance_task)}::text[],
          ${prepared.map((p) => p.frequency)}::text[],
          ${prepared.map((p) => p.kondisi_mesin)}::text[],
          ${prepared.map((p) => p.durasi_menit)}::int[],
          ${prepared.map((p) => p.responsible_party)}::text[],
          ${prepared.map((p) => p.comment)}::text[],
          ${prepared.map((p) => p.status)}::text[]
        ) AS t(
          week_no, date, day, grup_equipment, kode_equipment, equipment,
          kode_sub_equipment, sub_equipment, kode_task, maintenance_task,
          frequency, kondisi_mesin, durasi_menit, responsible_party, comment, status
        )
      )
      INSERT INTO jadwal_pm (
        week_no, date, day, grup_equipment, kode_equipment, equipment,
        kode_sub_equipment, sub_equipment, kode_task, maintenance_task,
        frequency, kondisi_mesin, durasi_menit, responsible_party, comment, status
      )
      SELECT
        i.week_no, i.date, i.day, i.grup_equipment, i.kode_equipment, i.equipment,
        i.kode_sub_equipment, i.sub_equipment, i.kode_task, i.maintenance_task,
        i.frequency, i.kondisi_mesin, i.durasi_menit, i.responsible_party, i.comment, i.status
      FROM incoming i
      WHERE NOT (${skipDuplicates}::boolean)
         OR NOT EXISTS (
           SELECT 1
           FROM jadwal_pm j
           WHERE j.date = i.date AND j.kode_task = i.kode_task
         )
      RETURNING id_jadwal
    `;

    const insertedCount = insertedRows.length;
    const dbDuplicates = prepared.length - insertedCount;

    return NextResponse.json({
      success: true,
      inserted: insertedCount,
      duplicates: batchDuplicates + dbDuplicates,
      failed: errors.length,
      errors: errors.slice(0, 30),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengimpor jadwal PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
