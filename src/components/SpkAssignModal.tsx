'use client';

import { useEffect, useMemo, useState } from 'react';
import { ActionButton, ModalDrawer, StatusBadge } from '@/components/ui';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

interface AssignTechContext {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  seksi_line: string;
  avatar_url: string | null;
  shift_today: string | null;
  on_duty: boolean | null;
  active_spk_count: number;
  active_spks: Array<{ no_spk: number; equipment: string; status: string }>;
}

export default function SpkAssignModal({
  open,
  spk,
  fallbackTeknisiList,
  selectedNames,
  busy,
  onToggleName,
  onClose,
  onSubmit,
}: {
  open: boolean;
  spk: { no_spk: number; equipment: string; sub_equipment: string; masalah: string; status: string; teknisi: string | null } | null;
  fallbackTeknisiList: Array<{ nama_panggilan: string }>;
  selectedNames: string[];
  busy: boolean;
  onToggleName: (name: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const { tr } = useAppPreferences();
  const [techs, setTechs] = useState<AssignTechContext[]>([]);
  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch('/api/spk/enrichment?mode=assign_context', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!controller.signal.aborted && Array.isArray(d?.technicians)) {
          setTechs(d.technicians);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open]);

  const mergedTechs: AssignTechContext[] = useMemo(() => {
    if (techs.length > 0) return techs;
    return fallbackTeknisiList.map((t, idx) => ({
      id_teknisi: idx + 1,
      nama_karyawan: t.nama_panggilan,
      nama_panggilan: t.nama_panggilan,
      seksi_line: 'Maintenance',
      avatar_url: null,
      shift_today: null,
      on_duty: null,
      active_spk_count: 0,
      active_spks: [],
    }));
  }, [techs, fallbackTeknisiList]);

  const sections = useMemo(
    () => Array.from(new Set(mergedTechs.map((t) => t.seksi_line))).sort((a, b) => a.localeCompare(b, 'id')),
    [mergedTechs]
  );

  const shifts = useMemo(
    () => Array.from(new Set(mergedTechs.map((t) => t.shift_today).filter((s): s is string => Boolean(s)))).sort(),
    [mergedTechs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedTechs.filter((t) => {
      if (sectionFilter !== 'ALL' && t.seksi_line !== sectionFilter) return false;
      if (shiftFilter === 'ON_DUTY' && t.on_duty !== true) return false;
      if (shiftFilter !== 'ALL' && shiftFilter !== 'ON_DUTY' && t.shift_today !== shiftFilter) return false;
      if (q && !t.nama_panggilan.toLowerCase().includes(q) && !t.nama_karyawan.toLowerCase().includes(q) && !t.seksi_line.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [mergedTechs, search, sectionFilter, shiftFilter]);

  return (
    <ModalDrawer
      open={open && Boolean(spk)}
      onClose={onClose}
      mode="modal"
      title={spk ? `${spk.teknisi ? tr('Ubah PIC Teknisi', 'Change Assigned Tech') : tr('Tugaskan Teknisi', 'Assign Technician')} — #SPK-${spk.no_spk}` : ''}
      subtitle={spk ? `${spk.equipment} · ${spk.sub_equipment}` : undefined}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#64748B]">
            {selectedNames.length} {tr('teknisi dipilih', 'selected')}
          </span>
          <div className="flex gap-2">
            <ActionButton variant="secondary" size="sm" disabled={busy} onClick={onClose}>
              {tr('Batal', 'Cancel')}
            </ActionButton>
            <ActionButton
              size="sm"
              loading={busy}
              onClick={(e) => onSubmit(e as unknown as React.FormEvent)}
            >
              {tr('Simpan Penugasan', 'Save Assignment')}
            </ActionButton>
          </div>
        </div>
      }
    >
      {spk && (
        <form onSubmit={onSubmit} className="space-y-3 text-xs">
          <div className="rounded-xl bg-[#F8FAFC] p-3 font-medium text-[#334155]">
            {spk.masalah}
          </div>

          {selectedNames.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#64748B]">{tr('Dipilih:', 'Selected:')}</span>
              {selectedNames.map((n) => (
                <button
                  key={`sel-${n}`}
                  type="button"
                  onClick={() => onToggleName(n)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#0284C7] px-2.5 py-0.5 text-[11px] font-bold text-white"
                >
                  <span>{n}</span>
                  <span>×</span>
                </button>
              ))}
            </div>
          )}

          {/* Filter Search / Section / Shift */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Cari teknisi...', 'Search technician...')}
              className="min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A] sm:text-xs"
            />
            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
            >
              <option value="ALL">{tr('Semua Seksi', 'All Sections')}</option>
              {sections.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A]"
            >
              <option value="ALL">{tr('Semua Shift', 'All Shifts')}</option>
              {shifts.length > 0 && <option value="ON_DUTY">On Duty Hari Ini</option>}
              {shifts.map((sh) => <option key={sh} value={sh}>Shift {sh}</option>)}
            </select>
          </div>

          <div className="max-h-[300px] divide-y divide-[#E2E8F0] overflow-y-auto rounded-xl border border-[#E2E8F0]">
            {filtered.map((t) => {
              const selected = selectedNames.includes(t.nama_panggilan);
              return (
                <button
                  key={t.id_teknisi}
                  type="button"
                  onClick={() => onToggleName(t.nama_panggilan)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition ${
                    selected ? 'bg-sky-50' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                        selected ? 'bg-[#0284C7] text-white' : 'bg-slate-200 text-[#334155]'
                      }`}
                    >
                      {t.nama_panggilan.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-extrabold text-[#0F172A]">{t.nama_panggilan}</p>
                      <p className="truncate text-[11px] text-[#64748B]">
                        {t.seksi_line}
                        {t.shift_today ? ` · Shift ${t.shift_today}` : ` · ${tr('Jadwal shift belum tersedia', 'No shift schedule')}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {t.on_duty === true && <StatusBadge label="On Duty" tone="success" />}
                    {t.on_duty === false && <StatusBadge label={t.shift_today || 'Off'} tone="neutral" />}
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-[#475569]">
                      {t.active_spk_count} aktif
                    </span>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-black ${selected ? 'border-[#0284C7] bg-[#0284C7] text-white' : 'border-slate-300 text-transparent'}`}>
                      ✓
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#64748B]">
            {tr(
              `Status SPK tetap ${spk.status} dan jam mulai perbaikan belum dicatat hingga teknisi mengeksekusi.`,
              `Work order status remains ${spk.status} until the technician starts work.`
            )}
          </p>
        </form>
      )}
    </ModalDrawer>
  );
}
