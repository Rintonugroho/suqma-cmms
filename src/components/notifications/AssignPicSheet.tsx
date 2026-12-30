'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

export interface AssignPicTargetSpk {
  id_spk: number;
  no_spk: number;
  equipment: string;
  sub_equipment?: string;
  masalah: string;
  kondisi?: string;
  version?: string;
  teknisi?: string | null;
}

export interface FallbackTechnician {
  id_teknisi?: number;
  nama_panggilan: string;
  nama_karyawan?: string;
  jabatan_role?: string;
  seksi_line?: string;
}

interface DutyOption {
  id: string;
  name: string;
  fullName: string;
  competency: string;
  shiftLabel: string;
  isOnDutyNow: boolean;
  dutyModeLabel: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatShiftName(code?: string | null): string {
  const c = String(code || '').trim().toUpperCase();
  if (c === 'S1') return 'Shift 1';
  if (c === 'S2') return 'Shift 2';
  if (c === 'S3') return 'Shift 3';
  if (c === 'OFF' || c === 'CT' || c === 'IZ') return c;
  return c || 'Reguler';
}

function formatCompetency(groupLabel?: string | null, jabatan?: string | null, seksi?: string | null): string {
  const raw = String(groupLabel || seksi || jabatan || '').trim();
  const low = raw.toLowerCase();
  if (low.includes('elektrik') || low.includes('listrik')) return 'Elektrik';
  if (low.includes('utility') || low.includes('power')) return 'Utility';
  if (low.includes('mekanik') || low.includes('mech')) return 'Mekanik';
  if (low.includes('staff') || low.includes('super') || low.includes('spv')) return 'Supervisor';
  return raw || 'Teknisi';
}

export default function AssignPicSheet({
  open,
  spk,
  fallbackTechnicians,
  onClose,
  onAssigned,
}: {
  open: boolean;
  spk: AssignPicTargetSpk | null;
  fallbackTechnicians: FallbackTechnician[];
  onClose: () => void;
  onAssigned: (res: { id_spk: number; no_spk: number; teknisi: string; message: string }) => void;
}) {
  const { lang } = useAppPreferences();
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);

  const [search, setSearch] = useState('');
  const [selectedName, setSelectedName] = useState('');
  const [dutyOptions, setDutyOptions] = useState<DutyOption[]>([]);
  const [loadingDuty, setLoadingDuty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Muat daftar teknisi & jadwal shift aktual saat sheet dibuka
  useEffect(() => {
    if (!open || !spk) return;
    const controller = new AbortController();

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setSearch('');
      setSelectedName(spk.teknisi ? spk.teknisi.split(',')[0].trim() : '');
      setError(null);
      setConfirmStep(false);
      setLoadingDuty(true);
    });

    fetch('/api/shift-schedule/on-duty', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (controller.signal.aborted || !d) return;
        const rawList: Array<Record<string, unknown>> = [];
        // Prioritize onDutyNow so active duty flags & labels take precedence during dedup
        if (Array.isArray(d.onDutyNow)) {
          rawList.push(...(d.onDutyNow as Array<Record<string, unknown>>));
        }
        if (d.todayByShift && typeof d.todayByShift === 'object') {
          const tbs = d.todayByShift as Record<string, unknown>;
          for (const key of ['S1', 'S2', 'S3', 'OT'] as const) {
            if (Array.isArray(tbs[key])) {
              rawList.push(...(tbs[key] as Array<Record<string, unknown>>));
            }
          }
        }
        if (rawList.length === 0) {
          if (Array.isArray(d.allPersonnel)) rawList.push(...d.allPersonnel);
          else if (Array.isArray(d.personnel)) rawList.push(...d.personnel);
          else if (Array.isArray(d.people)) rawList.push(...d.people);
          else if (Array.isArray(d.onDuty)) rawList.push(...d.onDuty);
          else if (Array.isArray(d.groups)) {
            for (const g of d.groups as Array<{ members?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }>) {
              if (Array.isArray(g.members)) rawList.push(...g.members);
              if (Array.isArray(g.items)) rawList.push(...g.items);
            }
          }
        }

        const mapped: DutyOption[] = [];
        const byNick = new Map<string, DutyOption>();
        for (const p of rawList) {
          const nick = String(p.nama_panggilan || p.name || '').trim();
          if (!nick) continue;
          const key = nick.toLowerCase();
          const isOnDutyNow = Boolean(p.isOnDutyNow);
          const dutyModeLabel = String(p.dutyModeLabel || '');
          const shiftCode = String(p.shiftCode || '').trim().toUpperCase();
          const otHours = Number(p.otHours || 0);
          const shiftLabel =
            shiftCode === 'OFF' && otHours > 0 ? 'OT' : formatShiftName(shiftCode);
          const existing = byNick.get(key);
          if (existing) {
            if (isOnDutyNow && !existing.isOnDutyNow) {
              existing.isOnDutyNow = true;
              if (dutyModeLabel) existing.dutyModeLabel = dutyModeLabel;
            }
            if (otHours > 0 && !existing.dutyModeLabel.toLowerCase().includes('ot')) {
              existing.dutyModeLabel = existing.dutyModeLabel
                ? `${existing.dutyModeLabel} · OT`
                : dutyModeLabel || 'OT';
            }
            continue;
          }
          const option: DutyOption = {
            id: String(p.id_teknisi || nick),
            name: nick,
            fullName: String(p.nama_karyawan || nick),
            competency: formatCompetency(
              p.groupLabel as string,
              p.jabatan_role as string,
              p.seksi_line as string
            ),
            shiftLabel,
            isOnDutyNow,
            dutyModeLabel,
          };
          byNick.set(key, option);
          mapped.push(option);
        }
        setDutyOptions(mapped);
      })
      .catch(() => {
        // fallback ke teknisiList existing bila on-duty tidak tersedia
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDuty(false);
      });

    return () => controller.abort();
  }, [open, spk]);

  // Escape handler
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const combinedOptions = useMemo(() => {
    const map = new Map<string, DutyOption>();
    for (const d of dutyOptions) {
      map.set(d.name.toLowerCase(), d);
    }
    for (const fb of fallbackTechnicians) {
      const nick = String(fb.nama_panggilan || '').trim();
      if (!nick || map.has(nick.toLowerCase())) continue;
      map.set(nick.toLowerCase(), {
        id: String(fb.id_teknisi || nick),
        name: nick,
        fullName: String(fb.nama_karyawan || nick),
        competency: formatCompetency(null, fb.jabatan_role, fb.seksi_line),
        shiftLabel: '—',
        isOnDutyNow: false,
        dutyModeLabel: '',
      });
    }
    const list = Array.from(map.values()).sort((a, b) => {
      if (a.isOnDutyNow !== b.isOnDutyNow) return a.isOnDutyNow ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) =>
      `${item.name} ${item.fullName} ${item.competency} ${item.shiftLabel}`.toLowerCase().includes(q)
    );
  }, [dutyOptions, fallbackTechnicians, search]);

  if (!open || !spk) return null;

  const isBreakdown = String(spk.kondisi || '').toUpperCase().includes('STOP') ||
    String(spk.kondisi || '').toUpperCase().includes('BREAKDOWN');
  const isReassign = Boolean(spk.teknisi && spk.teknisi.trim() && spk.teknisi.trim().toLowerCase() !== selectedName.trim().toLowerCase());

  async function handleConfirmAssign() {
    if (!spk || !selectedName.trim()) return;
    if (isReassign && !confirmStep) {
      setConfirmStep(true);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/spk/${spk.id_spk}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action_mode: 'ASSIGN',
          teknisi_list: [selectedName.trim()],
          ...(spk.version ? { version: spk.version } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || tr('Gagal menugaskan PIC.', 'Failed to assign PIC.'));
        return;
      }
      onAssigned({
        id_spk: spk.id_spk,
        no_spk: spk.no_spk,
        teknisi: selectedName.trim(),
        message: json?.message || `SPK #${spk.no_spk} ditugaskan ke ${selectedName.trim()}.`,
      });
    } catch {
      setError(tr('Koneksi bermasalah saat menyimpan penugasan.', 'Connection error while saving assignment.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px] md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr('Tugaskan PIC', 'Assign PIC')}
      onClick={() => !saving && onClose()}
    >
      <div
        className="flex max-h-[88vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl dark:bg-slate-900 md:max-w-[440px] md:rounded-2xl"
        style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle (Mobile) */}
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 md:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h3 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#0F172A] dark:text-slate-50">
            {tr('Tugaskan PIC', 'Assign PIC')}
          </h3>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={tr('Tutup', 'Close')}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[#475569] hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path strokeLinecap="round" d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </div>

        {/* SPK Context */}
        <div className="border-b border-[#E2E8F0] px-5 pb-3.5 dark:border-slate-800">
          {spk.kondisi && (
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                isBreakdown
                  ? 'bg-rose-100 text-[#BE123C] dark:bg-rose-900/60 dark:text-rose-200'
                  : 'bg-amber-100 text-[#B45309] dark:bg-amber-900/60 dark:text-amber-200'
              }`}
            >
              {spk.kondisi}
            </span>
          )}
          <p className="mt-1.5 text-[14px] font-bold text-[#0F172A] dark:text-slate-100">
            SPK #{spk.no_spk} · {spk.equipment}
          </p>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-slate-400">
            {spk.masalah || '—'}
          </p>
        </div>

        {/* Picker Body */}
        <div className="flex min-h-0 flex-1 flex-col px-5 pt-3.5">
          <div className="flex items-center justify-between">
            <label htmlFor="notif-assign-search" className="text-[13px] font-bold text-[#0F172A] dark:text-slate-100">
              {tr('Pilih teknisi', 'Select technician')}
            </label>
            {loadingDuty && (
              <span className="text-[11px] font-medium text-[#64748B]">
                {tr('Memuat jadwal shift...', 'Loading shift info...')}
              </span>
            )}
          </div>

          <div className="relative mt-2">
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="6" />
              <path strokeLinecap="round" d="m13.5 13.5 3.5 3.5" />
            </svg>
            <input
              id="notif-assign-search"
              ref={searchRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Cari teknisi', 'Search technician')}
              className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0284C7] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {error && (
            <div role="alert" className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {error}
            </div>
          )}

          {confirmStep && isReassign && (
            <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              {tr(
                `SPK ini sebelumnya ditugaskan ke ${spk.teknisi}. Tekan Konfirmasi sekali lagi untuk mengalihkan ke ${selectedName}.`,
                `This SPK was assigned to ${spk.teknisi}. Tap Confirm again to reassign to ${selectedName}.`
              )}
            </div>
          )}

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-0.5 pb-2">
            {combinedOptions.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[#64748B]">
                {tr('Teknisi tidak ditemukan.', 'No matching technician found.')}
              </p>
            ) : (
              combinedOptions.map((tech) => {
                const isSelected = selectedName.trim().toLowerCase() === tech.name.toLowerCase();
                return (
                  <button
                    key={tech.id}
                    type="button"
                    onClick={() => {
                      setSelectedName(tech.name);
                      setConfirmStep(false);
                      setError(null);
                    }}
                    className={`flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-[#0284C7] bg-sky-50/70 ring-1 ring-[#0284C7] dark:border-sky-500 dark:bg-sky-950/40'
                        : 'border-[#E2E8F0] bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[12px] font-extrabold text-[#0369A1] dark:bg-sky-900/60 dark:text-sky-200">
                        {getInitials(tech.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-bold text-[#0F172A] dark:text-slate-100">
                            {tech.name}
                          </span>
                          {tech.isOnDutyNow && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-300">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
                              {tr('Bertugas', 'On duty')}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[12px] font-medium text-[#64748B] dark:text-slate-400">
                          {tech.competency} · {tech.shiftLabel}
                          {tech.dutyModeLabel && tech.dutyModeLabel.toLowerCase().includes('ot') ? ' · OT' : ''}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        isSelected
                          ? 'border-[#0284C7] bg-white dark:bg-slate-900'
                          : 'border-[#CBD5E1] dark:border-slate-600'
                      }`}
                      aria-hidden="true"
                    >
                      {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-[#0284C7]" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-[#E2E8F0] px-5 pt-3 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white text-[13px] font-bold text-[#0F172A] transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {tr('Batal', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving || !selectedName.trim()}
            onClick={handleConfirmAssign}
            className="min-h-[44px] rounded-xl bg-[#0284C7] text-[13px] font-bold text-white shadow-xs transition hover:bg-[#0369A1] disabled:opacity-50"
          >
            {saving
              ? tr('Menyimpan...', 'Saving...')
              : confirmStep
                ? tr('Ya, Alihkan PIC', 'Confirm Reassign')
                : tr('Konfirmasi', 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
