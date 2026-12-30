import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  addDaysIso,
  DAY_NAMES_ID,
  getMondayOfWeek,
  getRegularTimeForDay,
  normalizeShiftCode,
  SHIFT_META,
  type ShiftCode,
} from '@/lib/shiftSchedule';

export type DutyGroupKey =
  | 'STAFF_SUPERVISOR'
  | 'MEKANIK'
  | 'ELEKTRIK'
  | 'UTILITY_POWER'
  | 'LAINNYA';

interface DutyPerson {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  groupKey: DutyGroupKey;
  groupLabel: string;
  groupOrder: number;
  shiftCode: ShiftCode;
  regularTime: string;
  otHours: number;
  otStart: string | null;
  otEnd: string | null;
  otReason: string | null;
  isOnRegularNow: boolean;
  isOnOtNow: boolean;
  isOnDutyNow: boolean;
  dutyModeLabel: string;
}

function getWibClock() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const todayIso = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const rawHour = Number(pick('hour'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(pick('minute'));
  const nowMins = hour * 60 + minute;
  const nowTimeWib = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  const utcDay = new Date(`${todayIso}T00:00:00Z`).getUTCDay(); // 0=Min, 1=Sen .. 6=Sab
  const dayIndex = utcDay === 0 ? 6 : utcDay - 1; // 0=Sen .. 5=Sab, 6=Min

  return {
    todayIso,
    yesterdayIso: addDaysIso(todayIso, -1),
    dayIndex,
    yesterdayDayIndex: (dayIndex + 6) % 7,
    dayName: DAY_NAMES_ID[dayIndex] || 'Hari Ini',
    nowMins,
    nowTimeWib,
  };
}

function parseHmToMins(raw: unknown): number | null {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 24 || min < 0 || min > 59) {
    return null;
  }
  return (h === 24 ? 0 : h) * 60 + min;
}

function isNowInHmRange(
  nowMins: number,
  startStr: unknown,
  endStr: unknown,
  fromYesterday: boolean
): boolean {
  const s = parseHmToMins(startStr);
  const e = parseHmToMins(endStr);
  if (s === null || e === null || s === e) return false;

  if (e > s) {
    return !fromYesterday && nowMins >= s && nowMins < e;
  }
  // Rentang lintas tengah malam (mis. 23:00–02:00)
  return fromYesterday ? nowMins < e : nowMins >= s;
}

function getActiveRegularShift(
  dayIndex: number,
  nowMins: number
): { shift: 'S1' | 'S2' | 'S3' | null; hours: string } {
  if (dayIndex >= 0 && dayIndex <= 4) {
    if (nowMins < 480) return { shift: 'S3', hours: SHIFT_META.S3.weekdayTime };
    if (nowMins < 960) return { shift: 'S1', hours: SHIFT_META.S1.weekdayTime };
    return { shift: 'S2', hours: SHIFT_META.S2.weekdayTime };
  }
  if (dayIndex === 5) {
    // Sabtu bergeser rapat 5 jam
    if (nowMins >= 480 && nowMins < 780) return { shift: 'S1', hours: SHIFT_META.S1.saturdayTime };
    if (nowMins >= 780 && nowMins < 1080) return { shift: 'S2', hours: SHIFT_META.S2.saturdayTime };
    if (nowMins >= 1080 && nowMins < 1380) return { shift: 'S3', hours: SHIFT_META.S3.saturdayTime };
    return { shift: null, hours: 'Di luar jam shift reguler Sabtu' };
  }
  return { shift: null, hours: 'Hari Minggu (OFF / OT Terjadwal)' };
}

function classifyDutyGroup(
  jabatanRole: string,
  seksiLine: string,
  roleAkses: string
): { key: DutyGroupKey; label: string; order: number } {
  const jab = jabatanRole.toLowerCase();
  const sek = seksiLine.toLowerCase();
  const role = roleAkses.toUpperCase();

  if (
    jab.includes('staff') ||
    jab.includes('super') ||
    jab.includes('spv') ||
    jab.includes('leader') ||
    jab.includes('koord') ||
    jab.includes('manager') ||
    jab.includes('mgr') ||
    role === 'STAFF_SUPERVISOR' ||
    role === 'MGR_MAINTENANCE' ||
    role === 'PLANT_MANAGER'
  ) {
    return { key: 'STAFF_SUPERVISOR', label: 'Staff / Supervisor', order: 1 };
  }
  if (sek.includes('mekan') || sek.includes('mech') || jab.includes('mekan') || jab.includes('mech')) {
    return { key: 'MEKANIK', label: 'Mekanik', order: 2 };
  }
  if (
    sek.includes('elektr') ||
    sek.includes('electr') ||
    sek.includes('instrum') ||
    sek.includes('otomasi') ||
    jab.includes('elektr') ||
    jab.includes('electr')
  ) {
    return { key: 'ELEKTRIK', label: 'Elektrik', order: 3 };
  }
  if (
    sek.includes('util') ||
    sek.includes('power') ||
    sek.includes('listrik') ||
    jab.includes('util') ||
    jab.includes('power')
  ) {
    return { key: 'UTILITY_POWER', label: 'Utility & Power', order: 4 };
  }
  return {
    key: 'LAINNYA',
    label: seksiLine.trim() || jabatanRole.trim() || 'Maintenance',
    order: 5,
  };
}

function sortDutyPeople(list: DutyPerson[]): DutyPerson[] {
  return [...list].sort(
    (a, b) =>
      a.groupOrder - b.groupOrder ||
      a.nama_karyawan.localeCompare(b.nama_karyawan, 'id')
  );
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const clock = getWibClock();
    const todayMonday = getMondayOfWeek(clock.todayIso);
    const yesterdayMonday = getMondayOfWeek(clock.yesterdayIso);
    const activeReg = getActiveRegularShift(clock.dayIndex, clock.nowMins);

    let schedRows: Array<Record<string, unknown>> = [];
    let itemRows: Array<Record<string, unknown>> = [];

    try {
      const [sRows, iRows] = await Promise.all([
        sql`
          SELECT
            id,
            doc_no,
            TO_CHAR(week_start, 'YYYY-MM-DD') AS week_start,
            status
          FROM shift_schedules
          WHERE week_start = ${todayMonday}::date
             OR week_start = ${yesterdayMonday}::date
        `,
        sql`
          SELECT
            TO_CHAR(si.work_date, 'YYYY-MM-DD') AS work_date,
            si.id_teknisi,
            si.shift_code,
            COALESCE(si.ot_hours, 0)::float AS ot_hours,
            si.ot_start,
            si.ot_end,
            si.ot_reason,
            mt.nama_karyawan,
            mt.nama_panggilan,
            COALESCE(mt.jabatan_role, '') AS jabatan_role,
            COALESCE(mt.seksi_line, 'Maintenance') AS seksi_line,
            COALESCE(mt.role_akses, 'TEKNISI') AS role_akses
          FROM shift_schedule_items si
          INNER JOIN shift_schedules ss ON ss.id = si.schedule_id
          INNER JOIN master_teknisi mt ON mt.id_teknisi = si.id_teknisi
          WHERE si.work_date IN (${clock.todayIso}::date, ${clock.yesterdayIso}::date)
            AND ss.status IN ('APPROVED_PLANT_MGR', 'SUBMITTED_HRD')
            AND mt.aktif = TRUE
            AND COALESCE(mt.is_field_technician, TRUE) = TRUE
        `,
      ]);
      schedRows = sRows as Array<Record<string, unknown>>;
      itemRows = iRows as Array<Record<string, unknown>>;
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode !== '42P01') throw err;
    }

    const APPROVED_STATUSES = new Set(['APPROVED_PLANT_MGR', 'SUBMITTED_HRD']);
    const todaySchedule = schedRows.find((r) => String(r.week_start) === todayMonday) || null;
    const todayScheduleStatus = todaySchedule ? String(todaySchedule.status || '') : null;
    const isTodayScheduleApproved = Boolean(todayScheduleStatus && APPROVED_STATUSES.has(todayScheduleStatus));

    const todayByShift: Record<'S1' | 'S2' | 'S3' | 'OT', DutyPerson[]> = {
      S1: [],
      S2: [],
      S3: [],
      OT: [],
    };
    const onDutyMap = new Map<number, DutyPerson>();

    for (const row of itemRows) {
      const workDate = String(row.work_date || '');
      const isToday = workDate === clock.todayIso;
      const isYesterday = workDate === clock.yesterdayIso;
      const idTeknisi = Number(row.id_teknisi);
      const shiftCode = normalizeShiftCode(row.shift_code);
      const otHours = Number(row.ot_hours || 0);
      const dayIdxForRow = isToday ? clock.dayIndex : clock.yesterdayDayIndex;
      const regularTime = getRegularTimeForDay(shiftCode, dayIdxForRow);

      let otStart = row.ot_start ? String(row.ot_start).trim() : null;
      let otEnd = row.ot_end ? String(row.ot_end).trim() : null;
      if (otHours > 0 && (!otStart || !otEnd) && dayIdxForRow === 5 && (shiftCode === 'S1' || shiftCode === 'S2' || shiftCode === 'S3')) {
        otStart = SHIFT_META[shiftCode].extendOtStart;
        otEnd = SHIFT_META[shiftCode].extendOtEnd;
      }

      const isOnRegularNow =
        isToday && activeReg.shift !== null && shiftCode === activeReg.shift;
      const isOnOtNow =
        otHours > 0 && isNowInHmRange(clock.nowMins, otStart, otEnd, isYesterday);

      const grp = classifyDutyGroup(
        String(row.jabatan_role || ''),
        String(row.seksi_line || ''),
        String(row.role_akses || '')
      );

      const otRangeText = otStart && otEnd ? `${otStart}–${otEnd}` : `${otHours}j`;
      const dutyModeLabel = isOnRegularNow && isOnOtNow
        ? `${shiftCode} + OT (${otRangeText})`
        : isOnOtNow
          ? `OT ${otRangeText}`
          : shiftCode !== 'OFF' && shiftCode !== 'CT' && shiftCode !== 'IZ'
            ? `${shiftCode} (${regularTime})`
            : otHours > 0
              ? `OT ${otRangeText}`
              : shiftCode;

      const person: DutyPerson = {
        id_teknisi: idTeknisi,
        nama_karyawan: String(row.nama_karyawan || row.nama_panggilan || '-'),
        nama_panggilan: String(row.nama_panggilan || row.nama_karyawan || '-'),
        jabatan_role: String(row.jabatan_role || ''),
        seksi_line: String(row.seksi_line || ''),
        groupKey: grp.key,
        groupLabel: grp.label,
        groupOrder: grp.order,
        shiftCode,
        regularTime,
        otHours,
        otStart,
        otEnd,
        otReason: row.ot_reason ? String(row.ot_reason).trim() : null,
        isOnRegularNow,
        isOnOtNow,
        isOnDutyNow: isOnRegularNow || isOnOtNow,
        dutyModeLabel,
      };

      if (isToday) {
        if (shiftCode === 'S1' || shiftCode === 'S2' || shiftCode === 'S3') {
          todayByShift[shiftCode].push(person);
        }
        if (otHours > 0) {
          todayByShift.OT.push(person);
        }
      }

      if (person.isOnDutyNow) {
        const existing = onDutyMap.get(idTeknisi);
        if (!existing || (person.isOnRegularNow && !existing.isOnRegularNow)) {
          onDutyMap.set(idTeknisi, person);
        }
      }
    }

    const onDutyNow = sortDutyPeople(Array.from(onDutyMap.values()));
    todayByShift.S1 = sortDutyPeople(todayByShift.S1);
    todayByShift.S2 = sortDutyPeople(todayByShift.S2);
    todayByShift.S3 = sortDutyPeople(todayByShift.S3);
    todayByShift.OT = sortDutyPeople(todayByShift.OT);

    const currentShift = activeReg.shift ?? (onDutyNow.length > 0 ? 'OT' : 'OFF');
    const currentShiftLabel =
      activeReg.shift === 'S1'
        ? 'Shift 1'
        : activeReg.shift === 'S2'
          ? 'Shift 2'
          : activeReg.shift === 'S3'
            ? 'Shift 3'
            : onDutyNow.length > 0
              ? 'Overtime (OT)'
              : 'Di Luar Jam Shift';

    return NextResponse.json(
      {
        todayIso: clock.todayIso,
        dayName: clock.dayName,
        dayIndex: clock.dayIndex,
        nowTimeWib: clock.nowTimeWib,
        currentShift,
        currentShiftLabel,
        currentShiftHours: activeReg.hours,
        hasSchedule: isTodayScheduleApproved || onDutyNow.length > 0,
        hasUnapprovedSchedule: Boolean(todaySchedule) && !isTodayScheduleApproved,
        isApprovedSchedule: isTodayScheduleApproved,
        scheduleDocNo: todaySchedule ? String(todaySchedule.doc_no || '') : null,
        scheduleStatus: todayScheduleStatus,
        onDutyNow,
        todayByShift,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat teknisi on duty';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
