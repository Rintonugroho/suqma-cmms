'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { canApprovePp, canCheckPp, isCmmsAdmin } from '@/lib/roles';
import { findSignatureByName, type SignatureMapEntry } from '@/lib/signature';
import {
  addDaysIso,
  DAY_NAMES_ID,
  DAY_SHORT_ID,
  formatFullDateId,
  formatShortDateId,
  getDefaultTargetMondayWib,
  getRegularTimeForDay,
  getSaturdayExtendPreset,
  getScheduleStatusMeta,
  getTodayWibIso,
  OT_REASONS,
  rotateShiftCode,
  SHIFT_CODES,
  SHIFT_META,
  SUNDAY_OT_PRESETS,
  type ShiftCode,
} from '@/lib/shiftSchedule';

interface ShiftUser {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: string;
}

interface PersonnelRow {
  employeeNik?: string;
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  role_akses: string;
}

interface ScheduleHeader {
  id: number;
  doc_no: string;
  week_start: string;
  week_end: string;
  status: string;
  revision_no: number;
  notes: string;
  created_by: string | null;
  created_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  checked_by: string | null;
  checked_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_note: string;
  hrd_submitted_by: string | null;
  hrd_submitted_at: string | null;
  hrd_receiver_name: string;
  hrd_note: string;
}

interface CellData {
  shift_code: ShiftCode;
  ot_hours: number;
  ot_start: string;
  ot_end: string;
  ot_reason: string;
  note: string;
}

interface RecentWeekRow {
  id: number;
  doc_no: string;
  week_start: string;
  week_end: string;
  status: string;
  revision_no: number;
}

interface ApiPayload {
  week_start: string;
  week_end: string;
  dates: string[];
  suggested_doc_no: string;
  schedule: ScheduleHeader | null;
  personnel: PersonnelRow[];
  items: Array<{
    id_teknisi: number;
    work_date: string;
    shift_code: ShiftCode;
    ot_hours: number;
    ot_start: string;
    ot_end: string;
    ot_reason: string;
    note: string;
  }>;
  recentWeeks: RecentWeekRow[];
}

function cellKey(idTeknisi: number, workDate: string): string {
  return `${idTeknisi}|${workDate}`;
}

function defaultCell(dayIndex: number): CellData {
  return {
    shift_code: dayIndex === 6 ? 'OFF' : 'S1',
    ot_hours: 0,
    ot_start: '',
    ot_end: '',
    ot_reason: '',
    note: '',
  };
}

function fmtWib(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    d.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shiftBadgeClass(code: ShiftCode, otHours: number): string {
  if (otHours > 0) return 'border-amber-300 bg-amber-50 text-amber-900';
  switch (code) {
    case 'S1':
      return 'border-sky-300 bg-sky-50 text-sky-900';
    case 'S2':
      return 'border-orange-300 bg-orange-50 text-orange-900';
    case 'S3':
      return 'border-indigo-300 bg-indigo-50 text-indigo-900';
    case 'CT':
      return 'border-pink-300 bg-pink-50 text-pink-800';
    case 'IZ':
      return 'border-rose-300 bg-rose-50 text-rose-800';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-600';
  }
}

function seksiBadgeClass(seksi: string, jabatan: string): string {
  const s = `${seksi} ${jabatan}`.toLowerCase();
  if (s.includes('staff') || s.includes('super')) return 'bg-indigo-100 text-indigo-800';
  if (s.includes('mekan')) return 'bg-sky-100 text-sky-800';
  if (s.includes('elektr')) return 'bg-amber-100 text-amber-800';
  if (s.includes('util')) return 'bg-emerald-100 text-emerald-800';
  return 'bg-slate-100 text-slate-700';
}

export default function ShiftScheduleView({ currentUser }: { currentUser: ShiftUser }) {
  const canEdit = isCmmsAdmin(currentUser.role_akses);
  const canCheck = canCheckPp(currentUser.role_akses);
  const canApprove = canApprovePp(currentUser.role_akses);

  const [weekStart, setWeekStart] = useState<string>(() => getDefaultTargetMondayWib());
  const [payload, setPayload] = useState<ApiPayload | null>(null);
  const [grid, setGrid] = useState<Record<string, CellData>>({});
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filter seksi pada matriks
  const [seksiFilter, setSeksiFilter] = useState('ALL');
  const [searchPerson, setSearchPerson] = useState('');

  // Modal Edit Sel / OT
  const [editingCell, setEditingCell] = useState<{
    person: PersonnelRow;
    date: string;
    dayIndex: number;
  } | null>(null);
  const [modalShift, setModalShift] = useState<ShiftCode>('S1');
  const [modalOtHours, setModalOtHours] = useState<string>('0');
  const [modalOtStart, setModalOtStart] = useState('');
  const [modalOtEnd, setModalOtEnd] = useState('');
  const [modalOtReason, setModalOtReason] = useState('');
  const [modalNote, setModalNote] = useState('');

  // Modal Tolak / Revisi
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectNote, setRejectNote] = useState('');

  // Modal Tandai Diserahkan HRD
  const [showHrdModal, setShowHrdModal] = useState(false);
  const [hrdReceiver, setHrdReceiver] = useState('HRD');
  const [hrdNote, setHrdNote] = useState('');

  const loadWeek = useCallback(async (targetMonday: string) => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/shift-schedule?week_start=${encodeURIComponent(targetMonday)}`,
        { cache: 'no-store' }
      );
      const d = (await res.json()) as ApiPayload & { error?: string };
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat jadwal shift.' });
        return;
      }

      setPayload(d);
      setWeekStart(d.week_start);
      setNotes(d.schedule?.notes || '');

      const nextGrid: Record<string, CellData> = {};
      const itemLookup = new Map(d.items.map((it) => [cellKey(it.id_teknisi, it.work_date), it]));

      for (const p of d.personnel) {
        d.dates.forEach((dt, dayIdx) => {
          const k = cellKey(p.id_teknisi, dt);
          const found = itemLookup.get(k);
          if (found) {
            nextGrid[k] = {
              shift_code: dayIdx === 6 ? 'OFF' : found.shift_code,
              ot_hours: Number(found.ot_hours || 0),
              ot_start: found.ot_start || '',
              ot_end: found.ot_end || '',
              ot_reason: found.ot_reason || '',
              note: found.note || '',
            };
          } else {
            nextGrid[k] = defaultCell(dayIdx);
          }
        });
      }

      setGrid(nextGrid);
      setDirty(false);
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWeek(weekStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const schedule = payload?.schedule ?? null;
  const dates = payload?.dates ?? [];
  const personnel = payload?.personnel ?? [];
  const status = schedule?.status || 'DRAFT';
  const isLocked = status === 'APPROVED_PLANT_MGR' || status === 'SUBMITTED_HRD';
  const isEditable = canEdit && !isLocked;
  const todayIso = getTodayWibIso();

  const seksiOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of personnel) {
      if (p.seksi_line) set.add(p.seksi_line);
    }
    return Array.from(set);
  }, [personnel]);

  const filteredPersonnel = useMemo(() => {
    const q = searchPerson.trim().toLowerCase();
    return personnel.filter((p) => {
      if (seksiFilter !== 'ALL' && p.seksi_line !== seksiFilter) return false;
      if (q && !`${p.nama_karyawan} ${p.nama_panggilan} ${p.seksi_line} ${p.jabatan_role}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [personnel, seksiFilter, searchPerson]);

  const myPerson = useMemo(
    () => personnel.find((p) => p.id_teknisi === currentUser.id_teknisi) || null,
    [personnel, currentUser.id_teknisi]
  );

  // Rekap harian & daftar OT + Validasi Coverage & Fatigue
  const analytics = useMemo(() => {
    const daily = dates.map(() => ({ S1: 0, S2: 0, S3: 0, OFF: 0, OT: 0 }));
    const otList: Array<{
      person: PersonnelRow;
      date: string;
      dayIndex: number;
      cell: CellData;
    }> = [];

    let satExtendCount = 0;
    let satExtendHours = 0;
    let sunOtCount = 0;
    let sunOtHours = 0;
    let totalOtHours = 0;
    const warnings: string[] = [];

    // 1. Hitung per personel & deteksi kelelahan
    for (const p of personnel) {
      let activeDays = 0;
      let prevShift: ShiftCode | null = null;
      let hasTurnaroundIssue = false;

      dates.forEach((dt, idx) => {
        const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
        const code: ShiftCode = idx === 6 ? 'OFF' : c.shift_code;

        if (code === 'S1') daily[idx].S1 += 1;
        else if (code === 'S2') daily[idx].S2 += 1;
        else if (code === 'S3') daily[idx].S3 += 1;
        else daily[idx].OFF += 1;

        if (code === 'S1' || code === 'S2' || code === 'S3' || c.ot_hours > 0) {
          activeDays += 1;
        }

        if (prevShift === 'S3' && code === 'S1') {
          hasTurnaroundIssue = true;
        }
        prevShift = code;

        if (c.ot_hours > 0) {
          daily[idx].OT += 1;
          totalOtHours += c.ot_hours;
          if (idx === 5) {
            satExtendCount += 1;
            satExtendHours += c.ot_hours;
          } else if (idx === 6) {
            sunOtCount += 1;
            sunOtHours += c.ot_hours;
          }
          otList.push({ person: p, date: dt, dayIndex: idx, cell: c });
        }
      });

      if (hasTurnaroundIssue) {
        warnings.push(
          `Transisi rapat: ${p.nama_panggilan} berpindah langsung dari S3 malam ke S1 pagi hari berikutnya.`
        );
      }
      if (activeDays >= 7) {
        warnings.push(
          `7 hari kerja penuh: ${p.nama_panggilan} dijadwalkan aktif Senin–Minggu tanpa hari libur.`
        );
      }
    }

    // 2. Cek cakupan Mekanik & Elektrik pada Senin–Sabtu jika jadwal sudah mulai diisi
    const mekanikList = personnel.filter((p) => p.seksi_line.toLowerCase().includes('mekan'));
    const elektrikList = personnel.filter((p) => p.seksi_line.toLowerCase().includes('elektr'));

    if (dates.length === 7 && (mekanikList.length > 0 || elektrikList.length > 0)) {
      for (let dIdx = 0; dIdx < 6; dIdx++) {
        const dt = dates[dIdx];
        for (const shift of ['S1', 'S2', 'S3'] as const) {
          if (daily[dIdx][shift] === 0) continue;
          const hasMek = mekanikList.some((p) => grid[cellKey(p.id_teknisi, dt)]?.shift_code === shift);
          const hasElk = elektrikList.some((p) => grid[cellKey(p.id_teknisi, dt)]?.shift_code === shift);
          if (mekanikList.length > 0 && !hasMek && warnings.length < 6) {
            warnings.push(`${DAY_SHORT_ID[dIdx]} ${shift}: belum ada teknisi Mekanik.`);
          }
          if (elektrikList.length > 0 && !hasElk && warnings.length < 6) {
            warnings.push(`${DAY_SHORT_ID[dIdx]} ${shift}: belum ada teknisi Elektrik.`);
          }
        }
      }
    }

    return {
      daily,
      otList,
      satExtendCount,
      satExtendHours,
      sunOtCount,
      sunOtHours,
      totalOtHours,
      warnings,
    };
  }, [dates, personnel, grid]);

  function updateCell(idTeknisi: number, workDate: string, updater: (prev: CellData) => CellData) {
    setGrid((prev) => {
      const k = cellKey(idTeknisi, workDate);
      const dayIdx = dates.indexOf(workDate);
      const cur = prev[k] || defaultCell(dayIdx >= 0 ? dayIdx : 0);
      return { ...prev, [k]: updater(cur) };
    });
    setDirty(true);
  }

  function handleQuickShiftChange(person: PersonnelRow, dt: string, dayIdx: number, nextShift: ShiftCode) {
    if (!isEditable) return;
    updateCell(person.id_teknisi, dt, (cur) => {
      // Jika Sabtu sudah punya extend OT (+3j) dan shift berubah, sesuaikan otomatis jam OT-nya
      if (dayIdx === 5 && cur.ot_hours > 0) {
        if (nextShift === 'OFF' || nextShift === 'CT' || nextShift === 'IZ') {
          return { ...cur, shift_code: nextShift, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
        }
        const preset = getSaturdayExtendPreset(nextShift);
        return { ...cur, shift_code: nextShift, ot_start: preset.start, ot_end: preset.end };
      }
      return { ...cur, shift_code: nextShift };
    });
  }

  function handleRowQuickFill(person: PersonnelRow, code: ShiftCode) {
    if (!isEditable || dates.length < 6) return;
    setGrid((prev) => {
      const next = { ...prev };
      for (let i = 0; i < 6; i++) {
        const dt = dates[i];
        const k = cellKey(person.id_teknisi, dt);
        const cur = prev[k] || defaultCell(i);
        if (i === 5 && cur.ot_hours > 0 && (code === 'S1' || code === 'S2' || code === 'S3')) {
          const preset = getSaturdayExtendPreset(code);
          next[k] = { ...cur, shift_code: code, ot_start: preset.start, ot_end: preset.end };
        } else if (code === 'OFF' || code === 'CT' || code === 'IZ') {
          next[k] = { ...cur, shift_code: code, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
        } else {
          next[k] = { ...cur, shift_code: code };
        }
      }
      return next;
    });
    setDirty(true);
  }

  function openCellModal(person: PersonnelRow, dt: string, dayIndex: number, autoExtendSat = false) {
    const cur = grid[cellKey(person.id_teknisi, dt)] || defaultCell(dayIndex);
    setEditingCell({ person, date: dt, dayIndex });
    setModalShift(dayIndex === 6 ? 'OFF' : cur.shift_code);

    if (autoExtendSat && dayIndex === 5 && cur.ot_hours === 0) {
      const code = cur.shift_code === 'S1' || cur.shift_code === 'S2' || cur.shift_code === 'S3' ? cur.shift_code : 'S1';
      const preset = getSaturdayExtendPreset(code);
      setModalShift(code);
      setModalOtHours(String(preset.hours));
      setModalOtStart(preset.start);
      setModalOtEnd(preset.end);
      setModalOtReason(cur.ot_reason || OT_REASONS[0]);
      setModalNote(cur.note || '');
    } else if (dayIndex === 6 && cur.ot_hours === 0) {
      const preset = SUNDAY_OT_PRESETS[2]; // default 8 jam
      setModalOtHours(String(preset.hours));
      setModalOtStart(preset.start);
      setModalOtEnd(preset.end);
      setModalOtReason(cur.ot_reason || OT_REASONS[0]);
      setModalNote(cur.note || '');
    } else {
      setModalOtHours(String(cur.ot_hours || 0));
      setModalOtStart(cur.ot_start || '');
      setModalOtEnd(cur.ot_end || '');
      setModalOtReason(cur.ot_reason || '');
      setModalNote(cur.note || '');
    }
  }

  function saveCellModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell) return;
    const otNum = Math.max(0, Math.min(16, Math.round(Number(modalOtHours || 0) * 2) / 2));
    if (otNum > 0 && !modalOtReason.trim()) {
      setNotice({ type: 'err', text: 'Pilih atau isi keperluan lembur (OT) terlebih dahulu.' });
      return;
    }

    updateCell(editingCell.person.id_teknisi, editingCell.date, () => ({
      shift_code: editingCell.dayIndex === 6 ? 'OFF' : modalShift,
      ot_hours: otNum,
      ot_start: otNum > 0 ? modalOtStart.trim() : '',
      ot_end: otNum > 0 ? modalOtEnd.trim() : '',
      ot_reason: otNum > 0 ? modalOtReason.trim() : '',
      note: modalNote.trim(),
    }));
    setEditingCell(null);
  }

  async function handleCopyFromPrevWeek(rotateMode: 'NONE' | 'FORWARD' | 'BACKWARD') {
    if (!isEditable || dates.length < 7) return;
    setBusy(true);
    setNotice(null);
    try {
      const prevMonday = addDaysIso(weekStart, -7);
      const res = await fetch(
        `/api/shift-schedule?week_start=${encodeURIComponent(prevMonday)}`,
        { cache: 'no-store' }
      );
      const prevData = (await res.json()) as ApiPayload & { error?: string };
      if (!res.ok || !prevData.schedule || prevData.items.length === 0) {
        if (rotateMode === 'NONE') {
          setNotice({
            type: 'err',
            text: `Belum ada jadwal tersimpan pada minggu lalu (${formatShortDateId(prevMonday)}).`,
          });
          return;
        }
        // Jika tidak ada minggu lalu tapi user klik Rotasi, putar grid saat ini
        setGrid((curGrid) => {
          const next = { ...curGrid };
          for (const p of personnel) {
            for (let i = 0; i < 6; i++) {
              const k = cellKey(p.id_teknisi, dates[i]);
              const c = curGrid[k] || defaultCell(i);
              const rotated = rotateShiftCode(c.shift_code, rotateMode);
              next[k] = { ...c, shift_code: rotated, ot_hours: 0, ot_start: '', ot_end: '', ot_reason: '' };
            }
          }
          return next;
        });
        setDirty(true);
        setNotice({
          type: 'ok',
          text: `Rotasi ${rotateMode === 'FORWARD' ? 'S1→S2→S3' : 'S1→S3→S2'} diterapkan pada jadwal saat ini.`,
        });
        return;
      }

      const prevLookup = new Map(
        prevData.items.map((it) => [cellKey(it.id_teknisi, it.work_date), it])
      );
      const prevDates = prevData.dates;

      setGrid((curGrid) => {
        const next = { ...curGrid };
        for (const p of personnel) {
          dates.forEach((dt, idx) => {
            const k = cellKey(p.id_teknisi, dt);
            if (idx === 6) {
              // Minggu selalu mulai dari OFF agar OT Minggu direncanakan sadar
              next[k] = defaultCell(6);
              return;
            }
            const src = prevLookup.get(cellKey(p.id_teknisi, prevDates[idx]));
            const baseCode: ShiftCode = src ? src.shift_code : 'S1';
            const nextCode: ShiftCode =
              rotateMode === 'NONE' ? baseCode : rotateShiftCode(baseCode, rotateMode);
            next[k] = {
              shift_code: nextCode,
              ot_hours: 0,
              ot_start: '',
              ot_end: '',
              ot_reason: '',
              note: '',
            };
          });
        }
        return next;
      });
      setDirty(true);
      setNotice({
        type: 'ok',
        text:
          rotateMode === 'NONE'
            ? `Jadwal berhasil disalin dari minggu ${formatShortDateId(prevMonday)} (OT Sabtu/Minggu direset agar diisi sesuai rencana baru).`
            : `Jadwal minggu ${formatShortDateId(prevMonday)} disalin & diputar (${rotateMode === 'FORWARD' ? 'S1→S2→S3' : 'S1→S3→S2'}).`,
      });
    } catch {
      setNotice({ type: 'err', text: 'Gagal mengambil jadwal minggu sebelumnya.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOrSubmit(mode: 'SAVE_DRAFT' | 'SUBMIT') {
    if (!isEditable || dates.length < 7) return;

    if (mode === 'SUBMIT') {
      const missingReason = analytics.otList.find((o) => !o.cell.ot_reason.trim());
      if (missingReason) {
        setNotice({
          type: 'err',
          text: `Alasan lembur untuk ${missingReason.person.nama_panggilan} (${DAY_SHORT_ID[missingReason.dayIndex]}) wajib diisi sebelum submit.`,
        });
        return;
      }
      const confirmMsg = canApprove
        ? 'Submit sekaligus setujui (Approve Plant Manager) jadwal shift minggu ini?'
        : canCheck
          ? 'Submit dan teruskan jadwal shift minggu ini ke Plant Manager?'
          : 'Submit jadwal shift minggu ini ke Manager Maintenance untuk pemeriksaan?';
      if (!confirm(confirmMsg)) return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const itemsPayload: Array<{
        id_teknisi: number;
        work_date: string;
        shift_code: ShiftCode;
        ot_hours: number;
        ot_start: string;
        ot_end: string;
        ot_reason: string;
        note: string;
      }> = [];

      for (const p of personnel) {
        dates.forEach((dt, idx) => {
          const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
          itemsPayload.push({
            id_teknisi: p.id_teknisi,
            work_date: dt,
            shift_code: idx === 6 ? 'OFF' : c.shift_code,
            ot_hours: c.ot_hours,
            ot_start: c.ot_start,
            ot_end: c.ot_end,
            ot_reason: c.ot_reason,
            note: c.note,
          });
        });
      }

      const res = await fetch('/api/shift-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_start: weekStart,
          mode,
          notes,
          items: itemsPayload,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan jadwal shift.' });
        return;
      }
      await loadWeek(weekStart);
      setNotice({ type: 'ok', text: d.message || 'Jadwal berhasil disimpan.' });
    } catch {
      setNotice({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleWorkflowAction(
    action: 'CHECK_MGR' | 'APPROVE_PM' | 'REJECT' | 'MARK_HRD' | 'REOPEN_REVISION',
    extra: Record<string, string> = {}
  ) {
    if (!schedule) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/shift-schedule', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: schedule.id, action, ...extra }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memproses status jadwal.' });
        return;
      }
      setShowRejectModal(false);
      setRejectNote('');
      setShowHrdModal(false);
      await loadWeek(weekStart);
      setNotice({ type: 'ok', text: d.message || 'Status jadwal diperbarui.' });
    } catch {
      setNotice({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/shift-schedule/export?week_start=${encodeURIComponent(weekStart)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Gagal mengekspor Excel.');
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = cd.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || `Jadwal_Shift_${weekStart}.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Gagal mengunduh Excel.' });
    } finally {
      setExporting(false);
    }
  }

  const [sigEntries, setSigEntries] = useState<SignatureMapEntry[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/signature?mode=map', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && Array.isArray(d.signatures)) {
          setSigEntries(d.signatures as SignatureMapEntry[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function handlePrintA4() {
    if (!payload) return;
    const docNo = schedule?.doc_no || payload.suggested_doc_no;
    const revTxt = schedule && schedule.revision_no > 0 ? ` (Revisi #${schedule.revision_no})` : '';
    const statusTxt = getScheduleStatusMeta(status).label;

    const matrixRowsHtml = personnel
      .map((p, idx) => {
        let personOt = 0;
        const cols = dates
          .map((dt, dIdx) => {
            const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(dIdx);
            const code = dIdx === 6 ? 'OFF' : c.shift_code;
            personOt += c.ot_hours;
            let text: string = code;
            let bg = '#f8fafc';
            let color = '#475569';

            if (dIdx === 6) {
              if (c.ot_hours > 0) {
                text = `OT ${c.ot_hours}j`;
                bg = '#fef3c7';
                color = '#92400e';
              }
            } else {
              if (c.ot_hours > 0) {
                text = `${code} +${c.ot_hours}j`;
                bg = '#fef3c7';
                color = '#92400e';
              } else if (code === 'S1') {
                bg = '#e0f2fe';
                color = '#075985';
              } else if (code === 'S2') {
                bg = '#ffedd5';
                color = '#9a3412';
              } else if (code === 'S3') {
                bg = '#e0e7ff';
                color = '#3730a3';
              } else if (code === 'CT') {
                bg = '#fce7f3';
                color = '#9d174d';
              } else if (code === 'IZ') {
                bg = '#fee2e2';
                color = '#991b1b';
              }
            }
            return `<td style="text-align:center;font-weight:700;background:${bg};color:${color};">${escHtml(text)}</td>`;
          })
          .join('');

        return `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="text-align:center;
                     font-weight:600;
                     max-width:88px;
                     overflow-wrap:anywhere;">
            ${escHtml(p.employeeNik || '-')}
          </td>
          <td style="font-weight:600;">${escHtml(p.nama_karyawan)}</td>
          <td>${escHtml(p.seksi_line)}</td>
          ${cols}
          <td style="text-align:center;font-weight:700;">${personOt > 0 ? `${personOt}j` : '-'}</td>
        </tr>`;
      })
      .join('');

    const summaryHtml = (['S1', 'S2', 'S3', 'OT'] as const)
      .map((k) => {
        const label =
          k === 'S1'
            ? 'Total Shift 1 (S1)'
            : k === 'S2'
              ? 'Total Shift 2 (S2)'
              : k === 'S3'
                ? 'Total Shift 3 (S3)'
                : 'Jumlah Personel OT';
        const bg =
          k === 'S1' ? '#e0f2fe' : k === 'S2' ? '#ffedd5' : k === 'S3' ? '#e0e7ff' : '#fef3c7';
        const tds = analytics.daily
          .map((d) => `<td style="text-align:center;font-weight:700;background:${bg};">${d[k]}</td>`)
          .join('');
        const lastVal =
          k === 'OT'
            ? `${analytics.totalOtHours}j`
            : String(analytics.daily.reduce((a, b) => a + b[k], 0));
        return `<tr>
          <td colspan="4" style="font-weight:700;background:${bg};">${label}</td>
          ${tds}
          <td style="text-align:center;font-weight:700;background:${bg};">${lastVal}</td>
        </tr>`;
      })
      .join('');

    const otTableHtml =
      analytics.otList.length === 0
        ? `<p style="font-size:10px;color:#64748b;margin:4px 0 0;">Tidak ada jadwal lembur (overtime) pada periode ini.</p>`
        : `<table class="tbl" style="margin-top:6px;">
            <thead>
              <tr>
                <th style="width:28px;">No</th>
                <th>Hari / Tanggal</th>
                <th>Nama Personel</th>
                <th>Seksi</th>
                <th>Shift Reguler</th>
                <th>Jam Lembur (OT)</th>
                <th>Durasi</th>
                <th>Keperluan / Alasan</th>
              </tr>
            </thead>
            <tbody>
              ${analytics.otList
                .map((o, i) => {
                  const base =
                    o.dayIndex === 6
                      ? 'Libur (Minggu)'
                      : `${o.cell.shift_code} (${getRegularTimeForDay(o.cell.shift_code, o.dayIndex)})`;
                  const jamOt =
                    o.cell.ot_start && o.cell.ot_end
                      ? `${o.cell.ot_start}–${o.cell.ot_end}`
                      : `${o.cell.ot_hours} jam`;
                  return `<tr>
                    <td style="text-align:center;">${i + 1}</td>
                    <td>${DAY_NAMES_ID[o.dayIndex]}, ${formatShortDateId(o.date)}</td>
                    <td style="font-weight:600;">${escHtml(o.person.nama_karyawan)}</td>
                    <td>${escHtml(o.person.seksi_line)}</td>
                    <td>${escHtml(base)}</td>
                    <td style="text-align:center;font-weight:600;">${escHtml(jamOt)}</td>
                    <td style="text-align:center;font-weight:700;">${o.cell.ot_hours} jam</td>
                    <td>${escHtml(o.cell.ot_reason || '-')}${o.cell.note ? ` — ${escHtml(o.cell.note)}` : ''}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`;

    const sigBlock = (title: string, roleLabel: string, by: string | null | undefined, at: string | null | undefined, forceWet = false, extraName = '') => {
      if (!forceWet && by) {
        const sigUrl = findSignatureByName(sigEntries, by);
        return `<td class="sig-cell">
          <div class="sig-title">${title}</div>
          <div class="sig-role">${roleLabel}</div>
          ${
            sigUrl
              ? `<div class="sig-img-wrap"><img class="sig-img" src="${escHtml(sigUrl)}" alt="TTD ${escHtml(by)}" /></div><div class="sig-stamp-mini">APPROVED DIGITAL</div>`
              : `<div class="sig-stamp">APPROVED DIGITAL</div>`
          }
          <div class="sig-name">${escHtml(by)}</div>
          <div class="sig-date">${escHtml(fmtWib(at))}</div>
        </td>`;
      }
      return `<td class="sig-cell">
        <div class="sig-title">${title}</div>
        <div class="sig-role">${roleLabel}</div>
        <div class="sig-wet"></div>
        <div class="sig-name">${extraName ? escHtml(extraName) : '( .................................... )'}</div>
        <div class="sig-date">Tgl: ........ / ........ / 20....</div>
      </td>`;
    };

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Jadwal Shift Maintenance — ${escHtml(docNo)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; font-size: 10px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0284c7; padding-bottom: 6px; margin-bottom: 8px; }
    .hdr h1 { margin: 0; font-size: 14px; color: #0f172a; letter-spacing: 0.3px; }
    .hdr p { margin: 2px 0 0; font-size: 10px; color: #334155; }
    .meta { text-align: right; font-size: 10px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #e0f2fe; color: #0369a1; font-weight: 700; font-size: 9px; border: 1px solid #7dd3fc; }
    .tbl { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    .tbl th, .tbl td { border: 1px solid #94a3b8; padding: 3.5px 5px; }
    .tbl th { background: #0284c7; color: #fff; font-weight: 700; text-align: center; }
    .legend { margin-top: 6px; padding: 5px 8px; background: #f8fafc; border: 1px solid #cbd5e1; font-size: 9px; color: #334155; }
    .sec-title { margin: 10px 0 2px; font-size: 11px; font-weight: 700; color: #0f172a; border-left: 3px solid #0284c7; padding-left: 6px; }
    .sig-tbl { width: 100%; border-collapse: collapse; margin-top: 12px; page-break-inside: avoid; }
    .sig-cell { width: 25%; border: 1px solid #94a3b8; padding: 6px; text-align: center; vertical-align: top; }
    .sig-title { font-weight: 700; font-size: 9.5px; }
    .sig-role { font-size: 8.5px; color: #475569; margin-bottom: 6px; }
    .sig-stamp { display: inline-block; margin: 10px 0 6px; padding: 3px 8px; border: 1.5px solid #059669; color: #059669; font-weight: 700; font-size: 8.5px; border-radius: 4px; }
    .sig-img-wrap { height: 34px; display: flex; align-items: center; justify-content: center; margin: 2px 0; }
    .sig-img { max-height: 32px; max-width: 100%; object-fit: contain; display: block; }
    .sig-stamp-mini { font-size: 7px; font-weight: 700; color: #059669; letter-spacing: 0.3px; margin-bottom: 2px; }
    .sig-wet { height: 38px; }
    .sig-name { font-weight: 700; font-size: 9.5px; }
    .sig-date { font-size: 8.5px; color: #475569; margin-top: 2px; }
    @media print { .no-print { display: none; } }

    .hdr {
      align-items:center;
      gap:12px;
    }

    .hdr > img {
      flex:none;
      width:146px;
      height:auto;
      object-fit:contain;
    }

    .hdr > img + div {
      flex:1;
      min-width:0;
    }

    .hdr h1 {
      font-size:13px;
      line-height:1.25;
    }

    .hdr .meta {
      flex-shrink:0;
    }

    @media print {
      .tbl th {
        color:#16334b;
        background:#edf5fb;
      }

      .hdr {
        break-inside:avoid;
      }

      .tbl tr {
        break-inside:avoid;
      }
    }

  
    .suqma-print-nav { display: flex !important; justify-content: space-between !important; align-items: center !important; gap: 8px; position: sticky; top: 0; z-index: 50; background: #e2e8f0; border-bottom: 1px solid #cbd5e1; }
    .suqma-back-btn, nav button.suqma-back-btn { padding: 7px 14px; font-weight: 700; font-size: 13px; border: 1px solid #94a3b8 !important; background: #ffffff !important; color: #0f172a !important; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .suqma-back-btn:hover, nav button.suqma-back-btn:hover { background: #f1f5f9 !important; }
    @media print { .suqma-print-nav, .suqma-back-btn { display: none !important; } }
  </style>
</head>
<body>
  <div class="no-print suqma-print-nav" style="margin-bottom:8px;text-align:right;">
    <button type="button" class="suqma-back-btn" onclick="suqmaPrintBack()">&larr; Kembali</button>
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;padding:6px 14px;border-radius:6px;font-weight:700;cursor:pointer;">Cetak / Simpan PDF</button>
  </div>

  <div class="hdr">
    <img
      src="${escHtml(window.location.origin)}/suqma-shift.svg"
      alt="SUQMA Cable"
      width="146"
      height="27"
      loading="eager"
    />
    <div>
      <h1>PT SUMMA MAKMUR PERSADA — JADWAL SHIFT &amp; OVERTIME MAINTENANCE</h1>
      <p>Periode: <strong>${escHtml(formatFullDateId(payload.week_start))}</strong> s/d <strong>${escHtml(formatFullDateId(payload.week_end))}</strong></p>
    </div>
    <div class="meta">
      <div><strong>No. Dokumen:</strong> ${escHtml(docNo)}${escHtml(revTxt)}</div>
      <div style="margin-top:3px;"><span class="badge">${escHtml(statusTxt)}</span></div>
    </div>
  </div>

  <table class="tbl">
    <thead>
      <tr>
        <th style="width:26px;">No</th>
        <th style="width:88px;">ID Karyawan</th>
        <th style="width:165px;">Nama Personel</th>
        <th style="width:100px;">Seksi</th>
        ${dates.map((d, i) => `<th>${DAY_SHORT_ID[i]}<br/>${formatShortDateId(d)}</th>`).join('')}
        <th style="width:52px;">Total OT</th>
      </tr>
    </thead>
    <tbody>
      ${matrixRowsHtml}
      ${summaryHtml}
    </tbody>
  </table>

  <div class="legend">
    <strong>Jam Kerja Senin–Jumat (8 Jam):</strong> S1 = 08:00–16:00 &nbsp;|&nbsp; S2 = 16:00–00:00 &nbsp;|&nbsp; S3 = 00:00–08:00<br/>
    <strong>Jam Kerja Sabtu (5 Jam, Bergeser Rapat):</strong> S1 = 08:00–13:00 (Extend +3j → 16:00) &nbsp;|&nbsp; S2 = 13:00–18:00 (Extend +3j → 21:00) &nbsp;|&nbsp; S3 = 18:00–23:00 (Extend +3j → 02:00) &nbsp;|&nbsp; <strong>Kode:</strong> OFF = Libur, CT = Cuti, IZ = Izin/Sakit
    ${notes.trim() ? `<br/><strong>Catatan Jadwal:</strong> ${escHtml(notes.trim())}` : ''}
  </div>

  <div class="sec-title">Lampiran Rencana Lembur (Overtime) — Total ${analytics.otList.length} Entri (${analytics.totalOtHours} Jam)</div>
  ${otTableHtml}

  <table class="sig-tbl">
    <tr>
      ${sigBlock('1. Dibuat Oleh', 'Staff / Supervisor Maintenance', schedule?.submitted_by, schedule?.submitted_at)}
      ${sigBlock('2. Diperiksa Oleh', 'Manager Maintenance', schedule?.checked_by, schedule?.checked_at)}
      ${sigBlock('3. Disetujui Oleh', 'Plant Manager', schedule?.approved_by, schedule?.approved_at)}
      ${sigBlock('4. Diketahui / Diterima', 'HRD', null, null, true, schedule?.hrd_receiver_name || '')}
    </tr>
  </table>

  <script>
    function suqmaPrintBack() {
      var fallback = '/dashboard';
      try {
        if (document.referrer && document.referrer.indexOf('http') === 0) {
          fallback = document.referrer;
        } else if (window.opener && !window.opener.closed && window.opener.location && window.opener.location.href) {
          fallback = window.opener.location.href;
        } else if (window.location && window.location.origin && window.location.origin !== 'null') {
          fallback = window.location.origin + '/dashboard';
        }
      } catch (e) {}

      if (window.opener && !window.opener.closed) {
        try { window.opener.focus(); } catch (e) {}
        try { window.close(); } catch (e) {}
      }

      setTimeout(function () {
        if (document.hidden) return;
        if (window.history.length > 1 && window.location.href !== 'about:blank' && window.location.href.indexOf('blob:') !== 0) {
          window.history.back();
          setTimeout(function () {
            if (!document.hidden) window.location.href = fallback;
          }, 350);
        } else {
          window.location.href = fallback;
        }
      }, 120);
    }
  </script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1120,height=780');
    if (!win) {
      setNotice({ type: 'err', text: 'Pop-up diblokir browser. Izinkan pop-up untuk mencetak lembar A4.' });
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
  }

  const statusMeta = getScheduleStatusMeta(status);
  const docNoDisplay = schedule?.doc_no || payload?.suggested_doc_no || '-';

  return (
    <section className="space-y-4 overflow-x-clip">
      {/* Control Panel Ala Odoo (Biru SUQMA) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
                Jadwal Shift Staff &amp; Teknisi
              </h1>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.badgeCls}`}>
                {statusMeta.label}
              </span>
              {schedule && schedule.revision_no > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                  Rev. #{schedule.revision_no}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              No. Dok: <strong className="font-mono text-slate-800">{docNoDisplay}</strong> · Periode:{' '}
              <strong className="text-slate-800">
                {payload ? `${formatFullDateId(payload.week_start)} – ${formatFullDateId(payload.week_end)}` : '...'}
              </strong>
            </p>
          </div>

          {/* Aksi Cetak & Export selalu tersedia */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintA4}
              disabled={loading || !payload}
              className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
            >
              Cetak A4 (4 TTD)
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting || loading}
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              {exporting ? 'Menyiapkan...' : 'Export Excel (2 Sheet)'}
            </button>
          </div>
        </div>

        {/* Navigasi Minggu & Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadWeek(addDaysIso(weekStart, -7))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              ← Minggu Lalu
            </button>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadWeek(getDefaultTargetMondayWib())}
              className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              Minggu Target
            </button>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadWeek(addDaysIso(weekStart, 7))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Minggu Depan →
            </button>

            {payload && payload.recentWeeks.length > 0 && (
              <select
                value={weekStart}
                onChange={(e) => void loadWeek(e.target.value)}
                aria-label="Pilih riwayat minggu"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                {!payload.recentWeeks.some((w) => w.week_start === weekStart) && (
                  <option value={weekStart}>
                    {docNoDisplay} ({formatShortDateId(weekStart)}) — Baru
                  </option>
                )}
                {payload.recentWeeks.map((w) => (
                  <option key={w.id} value={w.week_start}>
                    {w.doc_no} ({formatShortDateId(w.week_start)}) — {getScheduleStatusMeta(w.status).label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Tombol Aksi Workflow & Simpan */}
          <div className="flex flex-wrap items-center gap-2">
            {isEditable && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveOrSubmit('SAVE_DRAFT')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busy ? 'Menyimpan...' : dirty ? 'Simpan Draft *' : 'Simpan Draft'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveOrSubmit('SUBMIT')}
                  className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-50"
                >
                  {canApprove
                    ? 'Submit & Approve'
                    : canCheck
                      ? 'Submit ke Plant Mgr'
                      : 'Submit ke Manager'}
                </button>
              </>
            )}

            {schedule && status === 'MENUNGGU_CHECK_MGR' && canCheck && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleWorkflowAction('CHECK_MGR')}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  ✓ Check &amp; Teruskan (Mgr)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowRejectModal(true)}
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                >
                  Kembalikan Revisi
                </button>
              </>
            )}

            {schedule && (status === 'MENUNGGU_APPROVE_PM' || status === 'MENUNGGU_CHECK_MGR') && canApprove && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleWorkflowAction('APPROVE_PM')}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  ✓ Approve (Plant Mgr)
                </button>
                {status === 'MENUNGGU_APPROVE_PM' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowRejectModal(true)}
                    className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Kembalikan Revisi
                  </button>
                )}
              </>
            )}

            {schedule && canEdit && status !== 'DRAFT' && status !== 'SUBMITTED_HRD' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setHrdReceiver(schedule.hrd_receiver_name || 'HRD');
                  setHrdNote(schedule.hrd_note || '');
                  setShowHrdModal(true);
                }}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Tandai Diserahkan HRD
              </button>
            )}

            {schedule && canEdit && isLocked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (confirm('Buka kembali jadwal ini sebagai revisi baru? Status approval akan direset agar bisa disubmit ulang.')) {
                    void handleWorkflowAction('REOPEN_REVISION');
                  }
                }}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                Buka Revisi
              </button>
            )}
          </div>
        </div>

        {/* Akselerator Input Cepat */}
        {isEditable && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/60 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-sky-900">
              <span>Isi Cepat:</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCopyFromPrevWeek('NONE')}
                className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
              >
                Salin Minggu Lalu
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCopyFromPrevWeek('FORWARD')}
                className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
              >
                Rotasi S1→S2→S3
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCopyFromPrevWeek('BACKWARD')}
                className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
              >
                Rotasi S1→S3→S2
              </button>
            </div>
            <span className="text-[11px] text-slate-600">
              Sen–Jum 8j · Sabtu 5j bergeser rapat (klik <strong>+3j</strong> untuk Extend 8j) · Minggu klik sel untuk OT
            </span>
          </div>
        )}
      </div>

      {/* Notifikasi / Rejection Note */}
      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {schedule?.rejection_note && status === 'DRAFT' && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <strong>Dikembalikan untuk revisi</strong> oleh {schedule.rejected_by} ({fmtWib(schedule.rejected_at)}):{' '}
          {schedule.rejection_note}
        </div>
      )}

      {/* 4 Kartu KPI Ringkas */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Personel Maintenance</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{personnel.length}</p>
          <p className="text-[11px] text-slate-500">Staff &amp; Teknisi aktif</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Extend Sabtu</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-amber-700">
            {analytics.satExtendCount} <span className="text-xs font-bold">orang</span>
          </p>
          <p className="text-[11px] text-slate-500">{analytics.satExtendHours} jam OT (+3j → 8 jam)</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Overtime Minggu</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-sky-700">
            {analytics.sunOtCount} <span className="text-xs font-bold">orang</span>
          </p>
          <p className="text-[11px] text-slate-500">{analytics.sunOtHours} jam OT hari libur</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Estimasi OT</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">
            {analytics.totalOtHours} <span className="text-xs font-bold">jam</span>
          </p>
          <p className="text-[11px] text-slate-500">{analytics.otList.length} entri rencana lembur</p>
        </div>
      </div>

      {/* Kartu Jadwal Pribadi (Sangat berguna untuk Teknisi di Mobile/APK) */}
      {myPerson && dates.length === 7 && (
        <div className="rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-sky-950">
                Jadwal Saya — {myPerson.nama_karyawan} ({myPerson.seksi_line})
              </p>
              <p className="text-[11px] text-sky-700">
                {formatShortDateId(dates[0])} – {formatShortDateId(dates[6])}
              </p>
            </div>
            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusMeta.badgeCls}`}>
              {statusMeta.label}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {dates.map((dt, idx) => {
              const c = grid[cellKey(myPerson.id_teknisi, dt)] || defaultCell(idx);
              const code = idx === 6 ? 'OFF' : c.shift_code;
              const isToday = dt === todayIso;
              return (
                <div
                  key={dt}
                  className={`rounded-lg border p-2 text-center ${
                    isToday ? 'ring-2 ring-sky-500' : ''
                  } ${shiftBadgeClass(code, c.ot_hours)}`}
                >
                  <p className="text-[10px] font-bold uppercase">
                    {DAY_SHORT_ID[idx]} · {formatShortDateId(dt)}
                  </p>
                  <p className="mt-0.5 text-sm font-extrabold">
                    {idx === 6 ? (c.ot_hours > 0 ? `OT ${c.ot_hours}j` : 'OFF') : code}
                  </p>
                  <p className="text-[10px] opacity-85">
                    {idx === 6
                      ? c.ot_hours > 0
                        ? `${c.ot_start || ''}–${c.ot_end || ''}`
                        : 'Libur'
                      : getRegularTimeForDay(code, idx)}
                  </p>
                  {idx !== 6 && c.ot_hours > 0 && (
                    <p className="mt-0.5 rounded bg-amber-200/80 px-1 py-0.5 text-[10px] font-bold text-amber-950">
                      +{c.ot_hours}j OT ({c.ot_start}–{c.ot_end})
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Peringatan Coverage & Fatigue Guard */}
      {analytics.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <p className="font-bold">Catatan Cakupan &amp; Rotasi ({analytics.warnings.length}):</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {analytics.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Matriks Jadwal Mingguan */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchPerson}
              onChange={(e) => setSearchPerson(e.target.value)}
              placeholder="Cari nama personel..."
              className="w-48 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              value={seksiFilter}
              onChange={(e) => setSeksiFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">Semua Seksi ({personnel.length})</option>
              {seksiOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
            <span className="rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 font-bold text-sky-900">S1</span>
            <span className="rounded border border-orange-300 bg-orange-50 px-1.5 py-0.5 font-bold text-orange-900">S2</span>
            <span className="rounded border border-indigo-300 bg-indigo-50 px-1.5 py-0.5 font-bold text-indigo-900">S3</span>
            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-bold text-amber-900">+OT</span>
            <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-bold text-slate-600">OFF/CT/IZ</span>
          </div>
        </div>

        {loading ? (
          <p className="py-10 text-center text-xs text-slate-500">Memuat matriks jadwal shift...</p>
        ) : (
          <>
            {/* DESKTOP TABLE MATRIX */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[920px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700">
                    <th className="sticky left-0 z-10 w-56 bg-slate-50 px-3 py-2.5 text-left">
                      Personel &amp; Seksi
                    </th>
                    {dates.map((dt, idx) => (
                      <th
                        key={dt}
                        className={`px-1.5 py-2 text-center ${
                          idx === 5
                            ? 'bg-sky-50/80 text-sky-900'
                            : idx === 6
                              ? 'bg-amber-50/70 text-amber-900'
                              : ''
                        } ${dt === todayIso ? 'underline decoration-sky-600 decoration-2' : ''}`}
                      >
                        <div>{DAY_SHORT_ID[idx]}</div>
                        <div className="text-[10px] font-normal opacity-80">{formatShortDateId(dt)}</div>
                        <div className="text-[9px] font-semibold opacity-70">
                          {idx === 5 ? '5j / +3j OT' : idx === 6 ? 'OT Libur' : '8 jam'}
                        </div>
                      </th>
                    ))}
                    <th className="w-16 px-2 py-2 text-center">OT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPersonnel.map((p) => {
                    const personOt = dates.reduce(
                      (acc, dt, idx) => acc + (grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx)).ot_hours,
                      0
                    );
                    return (
                      <tr key={p.id_teknisi} className="hover:bg-slate-50/60">
                        <td className="sticky left-0 z-10 bg-white px-3 py-2 align-top">
                          <p className="font-bold text-slate-900">{p.nama_karyawan}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${seksiBadgeClass(p.seksi_line, p.jabatan_role)}`}
                            >
                              {p.seksi_line}
                            </span>
                            {isEditable && (
                              <div className="inline-flex items-center gap-0.5">
                                {(['S1', 'S2', 'S3', 'OFF'] as const).map((code) => (
                                  <button
                                    key={code}
                                    type="button"
                                    title={`Isi Sen–Sab ${code}`}
                                    onClick={() => handleRowQuickFill(p, code)}
                                    className="rounded border border-slate-200 px-1 text-[9px] font-bold text-slate-500 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800"
                                  >
                                    {code}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>

                        {dates.map((dt, idx) => {
                          const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
                          const isSat = idx === 5;
                          const isSun = idx === 6;

                          if (isSun) {
                            return (
                              <td key={dt} className="bg-amber-50/20 px-1.5 py-2 text-center align-middle">
                                <button
                                  type="button"
                                  disabled={!isEditable}
                                  onClick={() => openCellModal(p, dt, 6)}
                                  className={`w-full rounded-lg border px-1.5 py-1.5 text-[11px] font-bold transition ${
                                    c.ot_hours > 0
                                      ? 'border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                                      : 'border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800'
                                  } disabled:cursor-default`}
                                >
                                  {c.ot_hours > 0 ? (
                                    <>
                                      <div>OT {c.ot_hours}j</div>
                                      <div className="text-[9px] font-normal">
                                        {c.ot_start && c.ot_end ? `${c.ot_start}–${c.ot_end}` : 'Edit OT'}
                                      </div>
                                    </>
                                  ) : isEditable ? (
                                    '+ OT Min'
                                  ) : (
                                    'OFF'
                                  )}
                                </button>
                              </td>
                            );
                          }

                          return (
                            <td
                              key={dt}
                              className={`px-1.5 py-1.5 text-center align-middle ${isSat ? 'bg-sky-50/30' : ''}`}
                            >
                              {isEditable ? (
                                <div className="space-y-1">
                                  <select
                                    value={c.shift_code}
                                    onChange={(e) =>
                                      handleQuickShiftChange(p, dt, idx, e.target.value as ShiftCode)
                                    }
                                    className={`w-full rounded-md border px-1 py-1 text-center text-[11px] font-bold ${shiftBadgeClass(c.shift_code, c.ot_hours)}`}
                                  >
                                    {SHIFT_CODES.map((sc) => (
                                      <option key={sc} value={sc}>
                                        {sc}
                                      </option>
                                    ))}
                                  </select>
                                  {isSat && (c.shift_code === 'S1' || c.shift_code === 'S2' || c.shift_code === 'S3') && (
                                    <button
                                      type="button"
                                      onClick={() => openCellModal(p, dt, 5, c.ot_hours === 0)}
                                      className={`w-full rounded px-1 py-0.5 text-[10px] font-bold transition ${
                                        c.ot_hours > 0
                                          ? 'bg-amber-500 text-white hover:bg-amber-600'
                                          : 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-50'
                                      }`}
                                    >
                                      {c.ot_hours > 0 ? `+${c.ot_hours}j OT` : '+3j OT'}
                                    </button>
                                  )}
                                  {!isSat && c.ot_hours > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openCellModal(p, dt, idx)}
                                      className="w-full rounded bg-amber-500 px-1 py-0.5 text-[10px] font-bold text-white"
                                    >
                                      +{c.ot_hours}j OT
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div
                                  className={`rounded-md border px-1.5 py-1 text-[11px] font-bold ${shiftBadgeClass(c.shift_code, c.ot_hours)}`}
                                >
                                  <div>{c.shift_code}</div>
                                  {c.ot_hours > 0 && (
                                    <div className="text-[9px] font-bold text-amber-900">+{c.ot_hours}j OT</div>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        })}

                        <td className="px-2 py-2 text-center font-mono text-xs font-bold text-amber-800">
                          {personOt > 0 ? `${personOt}j` : '-'}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Baris Rekap Harian */}
                  {(['S1', 'S2', 'S3', 'OT'] as const).map((key) => (
                    <tr
                      key={key}
                      className={
                        key === 'S1'
                          ? 'bg-sky-50/80 font-bold text-sky-950'
                          : key === 'S2'
                            ? 'bg-orange-50/80 font-bold text-orange-950'
                            : key === 'S3'
                              ? 'bg-indigo-50/80 font-bold text-indigo-950'
                              : 'bg-amber-50/90 font-bold text-amber-950'
                      }
                    >
                      <td className="sticky left-0 z-10 bg-inherit px-3 py-1.5 text-[11px]">
                        {key === 'S1'
                          ? 'Rekap Shift 1 (S1)'
                          : key === 'S2'
                            ? 'Rekap Shift 2 (S2)'
                            : key === 'S3'
                              ? 'Rekap Shift 3 (S3)'
                              : 'Rekap Personel OT'}
                      </td>
                      {analytics.daily.map((d, i) => (
                        <td key={i} className="px-2 py-1.5 text-center tabular-nums text-[11px]">
                          {d[key]}
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-center tabular-nums text-[11px]">
                        {key === 'OT'
                          ? `${analytics.totalOtHours}j`
                          : analytics.daily.reduce((a, b) => a + b[key], 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* MOBILE CARDS MATRIX */}
            <div className="space-y-2.5 md:hidden">
              {filteredPersonnel.map((p) => (
                <div key={p.id_teknisi} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{p.nama_karyawan}</p>
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${seksiBadgeClass(p.seksi_line, p.jabatan_role)}`}
                      >
                        {p.seksi_line}
                      </span>
                    </div>
                    {isEditable && (
                      <div className="flex gap-1">
                        {(['S1', 'S2', 'S3'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => handleRowQuickFill(p, code)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {dates.map((dt, idx) => {
                      const c = grid[cellKey(p.id_teknisi, dt)] || defaultCell(idx);
                      const code = idx === 6 ? 'OFF' : c.shift_code;
                      return (
                        <button
                          key={dt}
                          type="button"
                          disabled={!isEditable}
                          onClick={() => openCellModal(p, dt, idx, idx === 5 && c.ot_hours === 0)}
                          className={`rounded-lg border px-1 py-1.5 text-center ${shiftBadgeClass(code, c.ot_hours)}`}
                        >
                          <div className="text-[9px] font-semibold">{DAY_SHORT_ID[idx]}</div>
                          <div className="text-[11px] font-extrabold">
                            {idx === 6 ? (c.ot_hours > 0 ? `${c.ot_hours}j` : '-') : code}
                          </div>
                          {idx !== 6 && c.ot_hours > 0 && (
                            <div className="text-[8px] font-bold">+{c.ot_hours}j</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Legenda & Catatan Umum */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 space-y-1">
            <p className="font-bold text-slate-800">Standar Jam Kerja SUQMA Maintenance</p>
            <p>
              <strong>Senin–Jumat (8 Jam):</strong> S1 (08:00–16:00) · S2 (16:00–00:00) · S3 (00:00–08:00)
            </p>
            <p>
              <strong>Sabtu (5 Jam, Bergeser Rapat):</strong> S1 (08:00–13:00, Extend +3j → 16:00) · S2 (13:00–18:00, Extend +3j → 21:00) · S3 (18:00–23:00, Extend +3j → 02:00)
            </p>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700">
              Catatan Jadwal Minggu Ini (Ikut Tercetak di Lembar A4)
            </label>
            <textarea
              rows={2}
              disabled={!isEditable}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setDirty(true);
              }}
              placeholder="Contoh: Fokus PM Bulanan Extruder Line A hari Sabtu & perbaikan panel utility hari Minggu..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:bg-slate-50"
            />
          </div>
        </div>
      </div>

      {/* Lampiran Rencana Lembur (OT) Sabtu & Minggu */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Lampiran Rencana Lembur / Overtime ({analytics.otList.length} Entri · {analytics.totalOtHours} Jam)
            </h2>
            <p className="text-xs text-slate-500">
              Otomatis tersusun dari Extend Sabtu (+3 jam) dan Overtime Minggu untuk persetujuan Plant Manager &amp; arsip HRD
            </p>
          </div>
        </div>

        {analytics.otList.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
            Belum ada rencana overtime pada minggu ini. Klik <strong>+3j OT</strong> di kolom Sabtu atau <strong>+ OT Min</strong> di kolom Minggu untuk menambahkan.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700">
                  <th className="px-3 py-2">Hari / Tanggal</th>
                  <th className="px-3 py-2">Personel</th>
                  <th className="px-3 py-2">Shift Reguler</th>
                  <th className="px-3 py-2">Jam OT</th>
                  <th className="px-3 py-2 text-center">Durasi</th>
                  <th className="px-3 py-2">Keperluan / Alasan</th>
                  {isEditable && <th className="px-3 py-2 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.otList.map((o) => (
                  <tr key={`${o.person.id_teknisi}-${o.date}`} className="hover:bg-amber-50/40">
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {DAY_NAMES_ID[o.dayIndex]}, {formatShortDateId(o.date)}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-bold text-slate-900">{o.person.nama_karyawan}</span>
                      <span className="ml-1.5 text-[11px] text-slate-500">({o.person.seksi_line})</span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {o.dayIndex === 6
                        ? 'Libur (Minggu)'
                        : `${o.cell.shift_code} (${getRegularTimeForDay(o.cell.shift_code, o.dayIndex)})`}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-amber-900">
                      {o.cell.ot_start && o.cell.ot_end ? `${o.cell.ot_start}–${o.cell.ot_end}` : '-'}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        {o.cell.ot_hours} jam
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      <span className="font-semibold">{o.cell.ot_reason || 'Belum diisi'}</span>
                      {o.cell.note && <span className="block text-[11px] text-slate-500">{o.cell.note}</span>}
                    </td>
                    {isEditable && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => openCellModal(o.person, o.date, o.dayIndex)}
                          className="rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                        >
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Jejak Pengesahan 4 Tahap */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            step: '1. Dibuat & Disubmit',
            role: 'Staff / Supervisor',
            done: Boolean(schedule?.submitted_by),
            by: schedule?.submitted_by,
            at: schedule?.submitted_at,
          },
          {
            step: '2. Diperiksa (Check)',
            role: 'Manager Maintenance',
            done: Boolean(schedule?.checked_by),
            by: schedule?.checked_by,
            at: schedule?.checked_at,
          },
          {
            step: '3. Disetujui (Approve)',
            role: 'Plant Manager',
            done: Boolean(schedule?.approved_by),
            by: schedule?.approved_by,
            at: schedule?.approved_at,
          },
          {
            step: '4. Serah Terima HRD',
            role: 'Cetak TTD Basah / Excel',
            done: Boolean(schedule?.hrd_submitted_at),
            by: schedule?.hrd_receiver_name
              ? `Penerima: ${schedule.hrd_receiver_name}`
              : schedule?.hrd_submitted_by,
            at: schedule?.hrd_submitted_at,
          },
        ].map((item) => (
          <div
            key={item.step}
            className={`rounded-xl border p-3 text-xs ${
              item.done ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">{item.step}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  item.done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {item.done ? 'SELESAI' : 'MENUNGGU'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">{item.role}</p>
            {item.done && (
              <p className="mt-1.5 text-[11px] font-semibold text-emerald-900">
                {item.by} · <span className="font-normal text-slate-600">{fmtWib(item.at)}</span>
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Modal Edit Sel / Overtime */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveCellModal}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Atur {editingCell.dayIndex === 6 ? 'Overtime Minggu' : 'Shift & Overtime'}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingCell.person.nama_karyawan} · {DAY_NAMES_ID[editingCell.dayIndex]},{' '}
                  {formatFullDateId(editingCell.date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600"
              >
                Tutup
              </button>
            </div>

            {editingCell.dayIndex !== 6 && (
              <label className="block text-xs font-semibold text-slate-700">
                Kode Shift ({editingCell.dayIndex === 5 ? 'Sabtu 5 Jam Rapat' : 'Sen–Jum 8 Jam'})
                <select
                  value={modalShift}
                  onChange={(e) => {
                    const next = e.target.value as ShiftCode;
                    setModalShift(next);
                    if (editingCell.dayIndex === 5 && Number(modalOtHours) > 0) {
                      if (next === 'S1' || next === 'S2' || next === 'S3') {
                        const p = getSaturdayExtendPreset(next);
                        setModalOtStart(p.start);
                        setModalOtEnd(p.end);
                      } else {
                        setModalOtHours('0');
                        setModalOtStart('');
                        setModalOtEnd('');
                        setModalOtReason('');
                      }
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  {SHIFT_CODES.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc} — {SHIFT_META[sc].label} (
                      {editingCell.dayIndex === 5 ? SHIFT_META[sc].saturdayTime : SHIFT_META[sc].weekdayTime})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Paket Cepat OT */}
            <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-950">Paket Cepat Overtime</span>
                <button
                  type="button"
                  onClick={() => {
                    setModalOtHours('0');
                    setModalOtStart('');
                    setModalOtEnd('');
                    setModalOtReason('');
                  }}
                  className="text-[11px] font-bold text-rose-700 hover:underline"
                >
                  Hapus OT (0 jam)
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {editingCell.dayIndex === 5 && (modalShift === 'S1' || modalShift === 'S2' || modalShift === 'S3') && (
                  <button
                    type="button"
                    onClick={() => {
                      const p = getSaturdayExtendPreset(modalShift);
                      setModalOtHours(String(p.hours));
                      setModalOtStart(p.start);
                      setModalOtEnd(p.end);
                      if (!modalOtReason) setModalOtReason(OT_REASONS[0]);
                    }}
                    className="rounded-lg border border-amber-400 bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-200"
                  >
                    Extend 8 Jam (+3j: {getSaturdayExtendPreset(modalShift).start}–
                    {getSaturdayExtendPreset(modalShift).end})
                  </button>
                )}
                {editingCell.dayIndex === 6 &&
                  SUNDAY_OT_PRESETS.map((p) => (
                    <button
                      key={p.hours}
                      type="button"
                      onClick={() => {
                        setModalOtHours(String(p.hours));
                        setModalOtStart(p.start);
                        setModalOtEnd(p.end);
                        if (!modalOtReason) setModalOtReason(OT_REASONS[0]);
                      }}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      {p.label}
                    </button>
                  ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Durasi OT (Jam)
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="16"
                  value={modalOtHours}
                  onChange={(e) => setModalOtHours(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Mulai OT
                <input
                  type="text"
                  placeholder="13:00"
                  value={modalOtStart}
                  onChange={(e) => setModalOtStart(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Selesai OT
                <input
                  type="text"
                  placeholder="16:00"
                  value={modalOtEnd}
                  onChange={(e) => setModalOtEnd(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>

            {Number(modalOtHours) > 0 && (
              <label className="block text-xs font-semibold text-slate-700">
                Keperluan / Alasan Lembur *
                <select
                  required
                  value={modalOtReason}
                  onChange={(e) => setModalOtReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-normal"
                >
                  <option value="">-- Pilih Keperluan OT --</option>
                  {OT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-xs font-semibold text-slate-700">
              Catatan Tambahan (Opsional)
              <input
                type="text"
                value={modalNote}
                onChange={(e) => setModalNote(e.target.value)}
                placeholder="Contoh: PM Motor Extruder 01 / Standby Line B"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
              >
                Terapkan ke Jadwal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Kembalikan Revisi */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleWorkflowAction('REJECT', { rejection_note: rejectNote });
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">Kembalikan Jadwal untuk Revisi</h3>
            <textarea
              required
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Tuliskan alasan atau penyesuaian yang diminta..."
              className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
              >
                Kembalikan ke Draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tandai Diserahkan HRD */}
      {showHrdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleWorkflowAction('MARK_HRD', {
                hrd_receiver_name: hrdReceiver,
                hrd_note: hrdNote,
              });
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">Catat Serah Terima ke HRD</h3>
            <p className="text-xs text-slate-500">
              HRD menerima salinan cetak A4 (TTD basah) dan/atau file Excel. Catat nama penerima untuk arsip.
            </p>
            <label className="block text-xs font-semibold text-slate-700">
              Nama Penerima di HRD *
              <input
                required
                type="text"
                value={hrdReceiver}
                onChange={(e) => setHrdReceiver(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Catatan (Opsional)
              <input
                type="text"
                value={hrdNote}
                onChange={(e) => setHrdNote(e.target.value)}
                placeholder="Contoh: Diserahkan hardcopy + email Excel"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowHrdModal(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Simpan Status HRD
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
