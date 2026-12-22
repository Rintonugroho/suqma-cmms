'use client';

import type { RefObject } from 'react';
import { useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ConfirmDialog, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  fmtDateTimeWib,
  fmtNum,
  fmtShortDate,
  SP_TYPO,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type OpnameRow,
  type PartRow,
  type TeknisiOption,
} from '@/components/sparepart/SparepartUiKit';

export interface OpnameFormState {
  item_id: string;
  item_label: string;
  item_unit: string;
  equipment?: string;
  system_stock: number;
  actual_stock: string;
  location: string;
  physical_condition: string;
  checked_by: string;
  captured_at: string;
  remark: string;
}

export interface OpnameImportReport {
  batch_id?: string;
  insertedCount: number;
  diffCount: number;
  skippedEmptyCount: number;
  errors: Array<{ row: number; item_id: string; reason: string }>;
}

export interface StokOpnameViewProps {
  opList: OpnameRow[];
  loading: boolean;
  busy: boolean;
  opQuery: string;
  onChangeQuery: (q: string) => void;
  opFilterStatus: string;
  onChangeFilterStatus: (st: string) => void;
  opCatFilter: string;
  onChangeCatFilter: (c: string) => void;
  opSearchPart: string;
  onChangeSearchPart: (q: string) => void;
  opPartSuggestions: PartRow[];
  onSelectPart: (part: PartRow) => void;
  opForm: OpnameFormState;
  onPatchOpForm: (patch: Partial<OpnameFormState>) => void;
  onResetOpForm: () => void;
  onSubmitOpname: (andScanNext?: boolean) => Promise<void>;
  teknisiOptions: TeknisiOption[];
  allowInv: boolean;
  allowPostOp: boolean;
  onOpenScanner: () => void;
  onSingleOpnameAction: (auditId: string, action: 'POST' | 'CANCEL') => Promise<void>;
  onBulkOpnameAction: (action: 'POST_SELECTED' | 'CANCEL_SELECTED', auditIds: string[], batchId?: string) => Promise<void>;
  // Excel Import
  opImportCat: string;
  onChangeImportCat: (c: string) => void;
  opImportCheckedBy: string;
  onChangeImportCheckedBy: (name: string) => void;
  opImportFile: File | null;
  onChangeImportFile: (f: File | null) => void;
  opImportBusy: boolean;
  opImportReport: OpnameImportReport | null;
  opFileInputRef: RefObject<HTMLInputElement | null>;
  onSubmitImportExcel: (e: React.FormEvent) => void;
}

export default function StokOpnameView(props: StokOpnameViewProps) {
  const { lang, tr } = useAppPreferences();
  const {
    opList,
    loading,
    busy,
    opQuery,
    onChangeQuery,
    opFilterStatus,
    onChangeFilterStatus,
    opCatFilter,
    onChangeCatFilter,
    opSearchPart,
    onChangeSearchPart,
    opPartSuggestions,
    onSelectPart,
    opForm,
    onPatchOpForm,
    onResetOpForm,
    onSubmitOpname,
    teknisiOptions,
    allowInv,
    allowPostOp,
    onOpenScanner,
    onSingleOpnameAction,
    onBulkOpnameAction,
    opImportCat,
    onChangeImportCat,
    opImportCheckedBy,
    onChangeImportCheckedBy,
    opImportFile,
    onChangeImportFile,
    opImportBusy,
    opImportReport,
    opFileInputRef,
    onSubmitImportExcel,
  } = props;

  const [activeSubTab, setActiveSubTab] = useState<'COUNT' | 'DRAFT' | 'HISTORY'>(
    allowInv ? 'COUNT' : 'DRAFT'
  );
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    run: () => Promise<void>;
  } | null>(null);

  const [selectedDraftIds, setSelectedDraftIds] = useState<string[]>([]);

  const draftItems = useMemo(
    () => opList.filter((o) => o.process_status === 'DRAFT'),
    [opList]
  );

  const selectedDraftSet = useMemo(() => new Set(selectedDraftIds), [selectedDraftIds]);
  const visibleSelectedDrafts = useMemo(
    () => draftItems.filter((d) => selectedDraftSet.has(d.audit_id)),
    [draftItems, selectedDraftSet]
  );
  const allVisibleDraftsSelected =
    draftItems.length > 0 && visibleSelectedDrafts.length === draftItems.length;

  const selectedDraftSummary = useMemo(() => {
    let changedCount = 0;
    let matchedCount = 0;
    let totalPlus = 0;
    let totalMinus = 0;
    let netDiff = 0;
    let postMoveCount = 0;
    for (const d of visibleSelectedDrafts) {
      const pendingMove = Number(d.pending_movement || 0);
      if (pendingMove !== 0) postMoveCount += 1;
      const estDiff = Math.round((Number(d.difference || 0) + pendingMove) * 10000) / 10000;
      if (estDiff === 0) {
        matchedCount += 1;
      } else {
        changedCount += 1;
        if (estDiff > 0) totalPlus = Math.round((totalPlus + estDiff) * 10000) / 10000;
        else totalMinus = Math.round((totalMinus + Math.abs(estDiff)) * 10000) / 10000;
      }
      netDiff = Math.round((netDiff + estDiff) * 10000) / 10000;
    }
    return { changedCount, matchedCount, totalPlus, totalMinus, netDiff, postMoveCount };
  }, [visibleSelectedDrafts]);

  function toggleDraftSelection(auditId: string) {
    setSelectedDraftIds((prev) =>
      prev.includes(auditId) ? prev.filter((id) => id !== auditId) : [...prev, auditId]
    );
  }

  function toggleAllVisibleDrafts() {
    const visibleIds = draftItems.map((d) => d.audit_id);
    if (allVisibleDraftsSelected) {
      const visSet = new Set(visibleIds);
      setSelectedDraftIds((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      setSelectedDraftIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }
  const historyItems = useMemo(
    () => opList.filter((o) => o.process_status !== 'DRAFT'),
    [opList]
  );

  // Membedakan nilai kosong ('') dengan hasil hitung 0
  const rawActual = opForm.actual_stock.trim();
  const hasActual = rawActual !== '';
  const parsedActual = hasActual ? Number(rawActual.replace(',', '.')) : NaN;
  const validActual = hasActual && Number.isFinite(parsedActual) && parsedActual >= 0;
  const diffVal =
    opForm.item_id && validActual
      ? Math.round((parsedActual - opForm.system_stock) * 10000) / 10000
      : null;

  function stepActual(delta: number) {
    if (!opForm.item_id) return;
    const base = validActual ? parsedActual : 0;
    const next = Math.max(0, Math.round((base + delta) * 10000) / 10000);
    onPatchOpForm({ actual_stock: String(next) });
  }

  function switchTab(next: 'COUNT' | 'DRAFT' | 'HISTORY') {
    setActiveSubTab(next);
    if (next === 'DRAFT' && opFilterStatus !== 'DRAFT') {
      onChangeFilterStatus('DRAFT');
    } else if (next === 'HISTORY' && opFilterStatus === 'DRAFT') {
      onChangeFilterStatus('ALL');
    }
  }

  const diffBoxCls =
    diffVal === null
      ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'
      : diffVal === 0
        ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
        : diffVal < 0
          ? 'border-amber-300 bg-amber-50 text-[#B45309]'
          : 'border-sky-200 bg-sky-50 text-[#0369A1]';

  const selectedName = opForm.item_label.includes('—')
    ? opForm.item_label.split('—').slice(1).join('—').trim()
    : opForm.item_label;

  return (
    <div className="space-y-4">
      {/* DESKTOP HEADER */}
      <div className="hidden md:block">
        <SparepartPageHeader
          title={tr('Stok Opname', 'Stock Opname')}
          actions={
            allowInv ? (
              <>
                <a
                  href={`/api/sparepart/opname/template?category=${encodeURIComponent(opImportCat)}`}
                  className={SP_TYPO.btnSecondary}
                >
                  <SpIcon name="download" className="h-4 w-4 text-[#475569]" />
                  <span>{tr('Unduh Template', 'Download Template')}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className={SP_TYPO.btnPrimary}
                >
                  <SpIcon name="upload" className="h-4 w-4" />
                  <span>{tr('Impor Excel', 'Import Excel')}</span>
                </button>
              </>
            ) : undefined
          }
        />
      </div>

      {/* MOBILE HEADER */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <h1 className={SP_TYPO.pageTitleMobile}>{tr('Stok Opname', 'Stock Opname')}</h1>
        {allowInv && (
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#334155]"
          >
            <SpIcon name="upload" className="h-4 w-4 text-[#0284C7]" />
            <span>Excel</span>
          </button>
        )}
      </div>

      {/* UNDERLINE TABS: Hitung fisik | Draf opname | Riwayat */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0]">
        {allowInv && (
          <button
            type="button"
            onClick={() => switchTab('COUNT')}
            className={`relative whitespace-nowrap px-3.5 py-2.5 text-[14px] transition ${
              activeSubTab === 'COUNT'
                ? 'font-bold text-[#0284C7]'
                : 'font-medium text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {tr('Hitung fisik', 'Physical count')}
            {activeSubTab === 'COUNT' && (
              <span className="absolute inset-x-1 bottom-0 h-[2.5px] rounded-full bg-[#0284C7]" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => switchTab('DRAFT')}
          className={`relative inline-flex items-center gap-2 whitespace-nowrap px-3.5 py-2.5 text-[14px] transition ${
            activeSubTab === 'DRAFT'
              ? 'font-bold text-[#0284C7]'
              : 'font-medium text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <span>{tr('Draf opname', 'Opname drafts')}</span>
          {draftItems.length > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#B45309]">
              {draftItems.length}
            </span>
          )}
          {activeSubTab === 'DRAFT' && (
            <span className="absolute inset-x-1 bottom-0 h-[2.5px] rounded-full bg-[#0284C7]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => switchTab('HISTORY')}
          className={`relative whitespace-nowrap px-3.5 py-2.5 text-[14px] transition ${
            activeSubTab === 'HISTORY'
              ? 'font-bold text-[#0284C7]'
              : 'font-medium text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          {tr('Riwayat', 'History')}
          {activeSubTab === 'HISTORY' && (
            <span className="absolute inset-x-1 bottom-0 h-[2.5px] rounded-full bg-[#0284C7]" />
          )}
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: HITUNG FISIK                                                   */}
      {/* ===================================================================== */}
      {activeSubTab === 'COUNT' && allowInv && (
        <>
          {/* DESKTOP PHYSICAL COUNT CARD */}
          <div className={`hidden md:block p-5 space-y-4 ${SP_TYPO.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={SP_TYPO.sectionTitle}>{tr('Pencatatan stok fisik', 'Physical stock count')}</h2>
              <span className="text-[12px] text-[#64748B]">
                {tr('Menyimpan draf tidak langsung mengubah saldo stok hingga diposting Manager.', 'Saving a draft does not alter stock until posted by Manager.')}
              </span>
            </div>

            {/* Search + Category + Scan QR */}
            <div className="relative">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[260px] flex-1">
                  <SpIcon
                    name="search"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  />
                  <input
                    type="text"
                    value={opSearchPart}
                    onChange={(e) => onChangeSearchPart(e.target.value)}
                    placeholder={tr('Cari ID atau nama part', 'Search part ID or name')}
                    className={`w-full pl-9 pr-3 ${SP_TYPO.inputDesktop}`}
                  />
                </div>
                <select
                  value={opCatFilter}
                  onChange={(e) => onChangeCatFilter(e.target.value)}
                  aria-label={tr('Kategori', 'Category')}
                  className={`min-w-[155px] ${SP_TYPO.selectDesktop}`}
                >
                  <option value="ALL">{tr('Semua Kategori', 'All Categories')}</option>
                  <option value="MECHANICAL">MECHANICAL</option>
                  <option value="ELECTRICAL">ELECTRICAL</option>
                  <option value="CONSUMABLE">CONSUMABLE</option>
                </select>
                <button type="button" onClick={onOpenScanner} className={SP_TYPO.btnSecondary}>
                  <SpIcon name="qr" className="h-4 w-4 text-[#0284C7]" />
                  <span>Scan QR</span>
                </button>
              </div>

              {opPartSuggestions.length > 0 && (
                <div className="mt-1.5 max-h-56 divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#CBD5E1] bg-white shadow-lg">
                  {opPartSuggestions
                    .filter((s) => s.category.toUpperCase() !== 'SERVICE')
                    .map((s) => (
                      <button
                        key={s.item_id}
                        type="button"
                        onClick={() => onSelectPart(s)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13.5px] hover:bg-[#F0F9FF]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#0F172A]">{s.descriptions}</p>
                          <p className="text-[12px] text-[#64748B]">
                            <span className="font-mono font-medium">{s.item_id}</span> · {s.equipment || 'GENERAL'}
                            {s.location ? ` · Rak ${s.location}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#334155]">
                          {fmtNum(s.current_stock, lang)} {s.unit}
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Selected Item Banner */}
            {opForm.item_id ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#BAE6FD] bg-[#EFF6FF] px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#0284C7] shadow-2xs">
                    <SpIcon name="box" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-[#0F172A]">{selectedName}</p>
                    <p className="text-[12.5px] font-medium text-[#475569]">
                      <span className="font-mono">{opForm.item_id}</span>
                      {opForm.equipment ? ` · ${opForm.equipment}` : ''}
                      {opForm.location ? ` · Rak ${opForm.location}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onResetOpForm}
                  className="rounded-lg px-2.5 py-1 text-[12.5px] font-semibold text-[#64748B] hover:bg-white/70 hover:text-[#0F172A]"
                >
                  {tr('Ganti part', 'Change part')}
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-5 text-center text-[13px] text-[#64748B]">
                {tr('Pilih sparepart melalui kolom pencarian atau klik Scan QR untuk memulai pencatatan stok fisik.', 'Select a sparepart via search or click Scan QR to start physical counting.')}
              </div>
            )}

            {/* 3 Comparison Fields: STOK SISTEM | HASIL HITUNG | SELISIH */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F1F5F9]/80 p-3.5">
                <p className="text-[12.5px] font-semibold text-[#64748B]">{tr('Stok sistem', 'System stock')}</p>
                <p className="mt-1.5 text-[24px] font-extrabold tabular-nums text-[#0F172A]">
                  {opForm.item_id ? `${fmtNum(opForm.system_stock, lang)} ${opForm.item_unit}` : '—'}
                </p>
              </div>

              <div className="rounded-xl border-2 border-[#0284C7] bg-[#F0F9FF]/30 p-3.5">
                <label className="block text-[12.5px] font-semibold text-[#0369A1]">
                  {tr('Hasil hitung', 'Counted stock')} *
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={!opForm.item_id}
                    value={opForm.actual_stock}
                    onChange={(e) => onPatchOpForm({ actual_stock: e.target.value })}
                    placeholder={tr('Isi hasil', 'Enter count')}
                    className="h-10 w-full rounded-lg border border-[#7DD3FC] bg-white px-3 text-[18px] font-extrabold tabular-nums text-[#0F172A] focus:border-[#0284C7] focus:outline-none disabled:bg-slate-100"
                  />
                  {opForm.item_unit && (
                    <span className="shrink-0 text-[14px] font-semibold text-[#475569]">
                      {opForm.item_unit}
                    </span>
                  )}
                </div>
              </div>

              <div className={`rounded-xl border p-3.5 ${diffBoxCls}`}>
                <p className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
                  {diffVal !== null && diffVal !== 0 && <SpIcon name="alertTriangle" className="h-4 w-4" />}
                  {diffVal === 0 && <SpIcon name="checkCircle" className="h-4 w-4" />}
                  <span>{tr('Selisih', 'Variance')}</span>
                </p>
                <p className="mt-1.5 text-[24px] font-extrabold tabular-nums">
                  {diffVal === null
                    ? '—'
                    : diffVal === 0
                      ? `0 ${opForm.item_unit}`
                      : `${diffVal > 0 ? '+' : '−'}${fmtNum(Math.abs(diffVal), lang)} ${opForm.item_unit}`}
                </p>
              </div>
            </div>

            {/* Metadata Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[13px] font-semibold text-[#334155]">{tr('Kondisi fisik', 'Physical condition')}</label>
                <select
                  value={opForm.physical_condition}
                  onChange={(e) => onPatchOpForm({ physical_condition: e.target.value })}
                  className={`mt-1 w-full ${SP_TYPO.selectDesktop}`}
                >
                  <option value="Good">{tr('Baik', 'Good')}</option>
                  <option value="Damaged">{tr('Rusak / Damaged', 'Damaged')}</option>
                  <option value="Obsolete">Obsolete</option>
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-semibold text-[#334155]">{tr('Petugas hitung', 'Counter')}</label>
                <select
                  value={opForm.checked_by}
                  onChange={(e) => onPatchOpForm({ checked_by: e.target.value })}
                  className={`mt-1 w-full ${SP_TYPO.selectDesktop}`}
                >
                  <option value="">{tr('-- Pilih Petugas --', '-- Select Counter --')}</option>
                  {opForm.checked_by &&
                    !teknisiOptions.some(
                      (t) => t.nama_karyawan.toLowerCase() === opForm.checked_by.trim().toLowerCase()
                    ) && <option value={opForm.checked_by}>{opForm.checked_by}</option>}
                  {teknisiOptions.map((t) => (
                    <option key={t.id_teknisi} value={t.nama_karyawan}>
                      {t.nama_karyawan} ({t.nama_panggilan})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-semibold text-[#334155]">
                  {tr('Waktu penghitungan (opsional)', 'Count time (optional)')}
                </label>
                <input
                  type="datetime-local"
                  value={opForm.captured_at}
                  onChange={(e) => onPatchOpForm({ captured_at: e.target.value })}
                  className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-[#334155]">{tr('Catatan', 'Notes')}</label>
              <input
                type="text"
                value={opForm.remark}
                onChange={(e) => onPatchOpForm({ remark: e.target.value })}
                placeholder={tr('Tambahkan keterangan', 'Add notes')}
                className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onResetOpForm}
                className={SP_TYPO.btnSecondary}
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={busy || !opForm.item_id || !validActual}
                onClick={() => void onSubmitOpname(false)}
                className={SP_TYPO.btnPrimary}
              >
                <SpIcon name="save" className="h-4 w-4" />
                <span>{busy ? tr('Menyimpan...', 'Saving...') : tr('Simpan Draf', 'Save Draft')}</span>
              </button>
            </div>
          </div>

          {/* MOBILE PHYSICAL COUNT VIEW (< 768px) */}
          <div className="space-y-3 md:hidden">
            <button
              type="button"
              onClick={onOpenScanner}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[#7DD3FC] bg-white text-[15px] font-bold text-[#0284C7] shadow-xs active:bg-sky-50"
            >
              <SpIcon name="qr" className="h-5 w-5" />
              <span>{tr('Pindai QR barang', 'Scan Part QR')}</span>
            </button>

            <div className="space-y-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
              {!opForm.item_id ? (
                <div className="space-y-2">
                  <div className="relative">
                    <SpIcon
                      name="search"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    />
                    <input
                      type="text"
                      value={opSearchPart}
                      onChange={(e) => onChangeSearchPart(e.target.value)}
                      placeholder={tr('Atau cari ID / nama part manual...', 'Or search part manually...')}
                      className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[16px]"
                    />
                  </div>
                  {opPartSuggestions.length > 0 && (
                    <div className="max-h-48 divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#E2E8F0]">
                      {opPartSuggestions
                        .filter((s) => s.category.toUpperCase() !== 'SERVICE')
                        .map((s) => (
                          <button
                            key={s.item_id}
                            type="button"
                            onClick={() => onSelectPart(s)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[13.5px] active:bg-sky-50"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#0F172A]">{s.descriptions}</p>
                              <p className="font-mono text-[11.5px] text-[#64748B]">{s.item_id}</p>
                            </div>
                            <span className="shrink-0 font-bold tabular-nums text-[#334155]">
                              {fmtNum(s.current_stock, lang)} {s.unit}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0F9FF] text-[#0284C7]">
                      <SpIcon name="box" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-[15px] font-bold text-[#0F172A]">{selectedName}</p>
                      <p className="truncate text-[12px] text-[#64748B]">
                        {opForm.item_id}
                        {opForm.equipment ? ` · ${opForm.equipment}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onResetOpForm}
                    aria-label={tr('Ganti barang', 'Change part')}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#64748B]"
                  >
                    <SpIcon name="x" className="h-4 w-4" />
                  </button>
                </div>
              )}

              {opForm.item_id && (
                <>
                  <div className="flex items-center justify-between border-y border-[#EEF2F6] py-2.5 text-[14px]">
                    <span className="font-medium text-[#475569]">{tr('Stok sistem', 'System stock')}</span>
                    <span className="font-extrabold tabular-nums text-[#0F172A]">
                      {fmtNum(opForm.system_stock, lang)} {opForm.item_unit}
                    </span>
                  </div>

                  {/* Stepper Hasil Hitung */}
                  <div>
                    <label className="block text-[13px] font-semibold text-[#334155]">
                      {tr('Hasil hitung', 'Counted stock')}
                    </label>
                    <div className="mt-1.5 flex h-12 items-center overflow-hidden rounded-xl border-2 border-[#0284C7] bg-white">
                      <button
                        type="button"
                        onClick={() => stepActual(-1)}
                        className="flex h-full w-12 items-center justify-center border-r border-[#E2E8F0] text-[#334155] active:bg-slate-100"
                      >
                        <SpIcon name="minus" className="h-5 w-5" />
                      </button>
                      <div className="flex flex-1 items-center justify-center gap-1.5 px-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={opForm.actual_stock}
                          onChange={(e) => onPatchOpForm({ actual_stock: e.target.value })}
                          placeholder="—"
                          className="w-20 text-center text-[19px] font-extrabold tabular-nums text-[#0F172A] focus:outline-none"
                        />
                        <span className="text-[14px] font-semibold text-[#64748B]">{opForm.item_unit}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => stepActual(1)}
                        className="flex h-full w-12 items-center justify-center border-l border-[#E2E8F0] text-[#0284C7] active:bg-sky-50"
                      >
                        <SpIcon name="plus" className="h-5 w-5" />
                      </button>
                    </div>
                  </div>

                  {/* Selisih Banner */}
                  {diffVal !== null && (
                    <div className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[14px] font-bold tabular-nums ${diffBoxCls}`}>
                      <SpIcon name={diffVal === 0 ? 'checkCircle' : 'alertTriangle'} className="h-4.5 w-4.5 shrink-0" />
                      <span>
                        {diffVal === 0
                          ? tr('Stok sesuai (0)', 'Stock matches (0)')
                          : `${tr('Selisih', 'Variance')} ${diffVal > 0 ? '+' : '−'}${fmtNum(Math.abs(diffVal), lang)} ${opForm.item_unit}`}
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[13px] font-semibold text-[#334155]">{tr('Kondisi fisik', 'Condition')}</label>
                    <select
                      value={opForm.physical_condition}
                      onChange={(e) => onPatchOpForm({ physical_condition: e.target.value })}
                      className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
                    >
                      <option value="Good">{tr('Baik', 'Good')}</option>
                      <option value="Damaged">{tr('Rusak / Damaged', 'Damaged')}</option>
                      <option value="Obsolete">Obsolete</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[13px] font-semibold text-[#334155]">{tr('Petugas', 'Counter')}</label>
                    <select
                      value={opForm.checked_by}
                      onChange={(e) => onPatchOpForm({ checked_by: e.target.value })}
                      className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
                    >
                      <option value="">{tr('-- Pilih Petugas --', '-- Select Counter --')}</option>
                      {teknisiOptions.map((t) => (
                        <option key={t.id_teknisi} value={t.nama_karyawan}>
                          {t.nama_karyawan} ({t.nama_panggilan})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[13px] font-semibold text-[#334155]">{tr('Catatan', 'Notes')}</label>
                    <input
                      type="text"
                      value={opForm.remark}
                      onChange={(e) => onPatchOpForm({ remark: e.target.value })}
                      placeholder={tr('Tambahkan catatan...', 'Add notes...')}
                      className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[16px]"
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={busy || !validActual}
                      onClick={() => void onSubmitOpname(false)}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0284C7] text-[15px] font-bold text-white disabled:opacity-50"
                    >
                      <SpIcon name="save" className="h-4.5 w-4.5" />
                      <span>{busy ? tr('Menyimpan...', 'Saving...') : tr('Simpan Draf', 'Save Draft')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || !validActual}
                      onClick={() => void onSubmitOpname(true)}
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#7DD3FC] bg-[#F0F9FF] text-[13.5px] font-bold text-[#0369A1] disabled:opacity-50"
                    >
                      <SpIcon name="qr" className="h-4 w-4" />
                      <span>{tr('Simpan & Scan Berikutnya', 'Save & Scan Next')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2 & 3: DRAF OPNAME & RIWAYAT                                      */}
      {/* ===================================================================== */}
      {(activeSubTab === 'DRAFT' || activeSubTab === 'HISTORY') && (
        <div className={`overflow-hidden ${SP_TYPO.card}`}>
          <div className="space-y-3 border-b border-[#E2E8F0] p-4 md:p-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[220px] flex-1">
                <SpIcon
                  name="search"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                />
                <input
                  type="text"
                  value={opQuery}
                  onChange={(e) => onChangeQuery(e.target.value)}
                  placeholder={tr('Cari Item ID, nama part, batch, atau petugas...', 'Search Item ID, part, batch, or counter...')}
                  className={`w-full pl-9 pr-3 ${SP_TYPO.inputDesktop}`}
                />
              </div>

              {activeSubTab === 'HISTORY' && (
                <select
                  value={opFilterStatus}
                  onChange={(e) => onChangeFilterStatus(e.target.value)}
                  className={`min-w-[155px] ${SP_TYPO.selectDesktop}`}
                >
                  <option value="ALL">{tr('Semua Status', 'All Statuses')}</option>
                  <option value="POSTED">POSTED</option>
                  <option value="LEGACY">LEGACY</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              )}
            </div>

            {activeSubTab === 'DRAFT' && draftItems.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-bold text-[#92400E]">
                      <input
                        type="checkbox"
                        checked={allVisibleDraftsSelected}
                        onChange={toggleAllVisibleDrafts}
                        className="h-4 w-4 rounded border-amber-400 text-[#0284C7] focus:ring-[#0284C7]"
                      />
                      <span>
                        {tr(`Pilih semua yang tampil (${draftItems.length})`, `Select all visible (${draftItems.length})`)}
                      </span>
                    </label>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[12px] font-bold text-[#0F172A] border border-amber-200">
                      {tr('Dipilih:', 'Selected:')} {visibleSelectedDrafts.length} / {draftItems.length}
                    </span>
                    {visibleSelectedDrafts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedDraftIds([])}
                        className="text-[12px] font-semibold text-[#92400E] underline hover:text-[#78350F]"
                      >
                        {tr('Kosongkan pilihan', 'Clear selection')}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allowPostOp && (
                      <button
                        type="button"
                        disabled={busy || visibleSelectedDrafts.length === 0}
                        onClick={() => {
                          const ids = visibleSelectedDrafts.map((d) => d.audit_id);
                          const sum = selectedDraftSummary;
                          const netLabel =
                            sum.netDiff > 0
                              ? `+${fmtNum(sum.netDiff, lang)}`
                              : fmtNum(sum.netDiff, lang);
                          setConfirmAction({
                            title: tr('Konfirmasi Posting Draf Terpilih', 'Confirm Post Selected Drafts'),
                            message: tr(
                              `Posting ${ids.length} draf Stock Opname yang dipilih secara eksplisit ke saldo stok resmi? Ringkasan selisih: ${sum.changedCount} item berselisih, ${sum.matchedCount} item sesuai | Total lebih: +${fmtNum(sum.totalPlus, lang)} | Total kurang: -${fmtNum(sum.totalMinus, lang)} | Selisih bersih: ${netLabel}${sum.postMoveCount > 0 ? ` (${sum.postMoveCount} item memiliki mutasi pasca-hitung yang akan direkonsiliasi otomatis)` : ""}. Draf yang tidak dipilih tidak akan diproses.`,
                              `Post ${ids.length} explicitly selected Stock Opname drafts? Variance summary: ${sum.changedCount} with variance, ${sum.matchedCount} matched | Surplus: +${fmtNum(sum.totalPlus, lang)} | Shortage: -${fmtNum(sum.totalMinus, lang)} | Net variance: ${netLabel}. Unselected drafts will not be affected.`
                            ),
                            confirmLabel: tr(`Posting ${ids.length} Item`, `Post ${ids.length} Items`),
                            run: async () => {
                              await onBulkOpnameAction('POST_SELECTED', ids);
                              const doneSet = new Set(ids);
                              setSelectedDraftIds((prev) => prev.filter((id) => !doneSet.has(id)));
                            },
                          });
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#059669] px-3 text-[12.5px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <SpIcon name="checkCircle" className="h-4 w-4" />
                        <span>{tr(`Posting Terpilih (${visibleSelectedDrafts.length})`, `Post Selected (${visibleSelectedDrafts.length})`)}</span>
                      </button>
                    )}
                    {allowInv && (
                      <button
                        type="button"
                        disabled={busy || visibleSelectedDrafts.length === 0}
                        onClick={() => {
                          const ids = visibleSelectedDrafts.map((d) => d.audit_id);
                          setConfirmAction({
                            title: tr('Batalkan Draf Terpilih', 'Cancel Selected Drafts'),
                            message: tr(
                              `Batalkan ${ids.length} draf Stock Opname yang dipilih secara eksplisit? Draf lain yang tidak dipilih tetap aman.`,
                              `Cancel ${ids.length} explicitly selected Stock Opname drafts? Unselected drafts remain untouched.`
                            ),
                            confirmLabel: tr(`Batalkan ${ids.length} Draf`, `Cancel ${ids.length} Drafts`),
                            danger: true,
                            run: async () => {
                              await onBulkOpnameAction('CANCEL_SELECTED', ids);
                              const doneSet = new Set(ids);
                              setSelectedDraftIds((prev) => prev.filter((id) => !doneSet.has(id)));
                            },
                          });
                        }}
                        className="inline-flex h-9 items-center rounded-lg border border-rose-200 bg-white px-3 text-[12.5px] font-bold text-[#DC2626] hover:bg-rose-50 disabled:opacity-50"
                      >
                        {tr(`Batalkan Terpilih (${visibleSelectedDrafts.length})`, `Cancel Selected (${visibleSelectedDrafts.length})`)}
                      </button>
                    )}
                  </div>
                </div>
                {visibleSelectedDrafts.length > 0 && (
                  <p className="text-[12px] font-medium text-[#78350F] tabular-nums">
                    {tr('Ringkasan terpilih:', 'Selected summary:')}{' '}
                    <strong>{selectedDraftSummary.changedCount}</strong> {tr("berselisih", "variance")} ·{" "}
                    <strong>{selectedDraftSummary.matchedCount}</strong> {tr("sesuai", "matched")} ·{" "}
                    {tr("Lebih", "Surplus")}: <strong className="text-[#0369A1]">+{fmtNum(selectedDraftSummary.totalPlus, lang)}</strong> ·{" "}
                    {tr("Kurang", "Shortage")}: <strong className="text-[#DC2626]">-{fmtNum(selectedDraftSummary.totalMinus, lang)}</strong> ·{" "}
                    {tr("Bersih", "Net")}: <strong>{selectedDraftSummary.netDiff > 0 ? `+${fmtNum(selectedDraftSummary.netDiff, lang)}` : fmtNum(selectedDraftSummary.netDiff, lang)}</strong>
                  </p>
                )}
              </div>
            )}
          </div>

          {loading && (activeSubTab === 'DRAFT' ? draftItems : historyItems).length === 0 ? (
            <div className="p-4">
              <LoadingSkeleton variant="row" count={5} />
            </div>
          ) : (activeSubTab === 'DRAFT' ? draftItems : historyItems).length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={
                  activeSubTab === 'DRAFT'
                    ? tr('Tidak ada draf stok opname', 'No opname drafts')
                    : tr('Belum ada riwayat stok opname', 'No opname history')
                }
              />
            </div>
          ) : (
            <div className={`divide-y divide-[#EEF2F6] transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
              {(activeSubTab === 'DRAFT' ? draftItems : historyItems).map((op) => {
                const pendingMove = Number(op.pending_movement || 0);
                const isDraftRow = op.process_status === 'DRAFT';
                const isChecked = isDraftRow && selectedDraftSet.has(op.audit_id);
                return (
                  <div
                    key={op.audit_id}
                    className={`flex flex-wrap items-start justify-between gap-3 p-4 hover:bg-[#F8FAFC] ${isChecked ? "bg-sky-50/50" : ""}`}
                  >
                    {isDraftRow && (
                      <div className="pt-0.5">
                        <input
                          type="checkbox"
                          aria-label={`Pilih draf ${op.item_id}`}
                          checked={isChecked}
                          onChange={() => toggleDraftSelection(op.audit_id)}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#0284C7] focus:ring-[#0284C7]"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#0F172A] px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                          {op.item_id}
                        </span>
                        <StatusPill
                          label={op.process_status}
                          tone={
                            op.process_status === 'POSTED'
                              ? 'green'
                              : op.process_status === 'DRAFT'
                                ? 'amber'
                                : 'slate'
                          }
                        />
                        <span className="text-[12px] tabular-nums text-[#64748B]">
                          {fmtShortDate(op.opname_date, lang)}
                        </span>
                        {op.batch_id && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0369A1]">
                            {op.batch_id}
                          </span>
                        )}
                      </div>

                      <p className={SP_TYPO.partName}>{op.description}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] tabular-nums text-[#475569]">
                        <span>
                          {tr('Sistem:', 'System:')} <strong className="text-[#0F172A]">{fmtNum(op.system_stock, lang)} {op.unit}</strong>
                        </span>
                        <span>
                          {tr('Fisik:', 'Actual:')} <strong className="text-[#0F172A]">{fmtNum(op.actual_stock, lang)} {op.unit}</strong>
                        </span>
                        <span>
                          {tr('Selisih:', 'Diff:')}{' '}
                          <strong
                            className={
                              op.difference === 0
                                ? 'text-[#059669]'
                                : op.difference > 0
                                  ? 'text-[#0369A1]'
                                  : 'text-[#DC2626]'
                            }
                          >
                            {op.difference > 0 ? `+${fmtNum(op.difference, lang)}` : fmtNum(op.difference, lang)} ({op.status_selisih || '—'})
                          </strong>
                        </span>
                      </div>

                      {op.process_status === 'DRAFT' && pendingMove !== 0 && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[12px] font-semibold text-[#92400E]">
                          {tr('Mutasi pasca-hitung:', 'Post-count movement:')}{' '}
                          {pendingMove > 0 ? `+${fmtNum(pendingMove, lang)}` : fmtNum(pendingMove, lang)} {op.unit} ·{' '}
                          {tr('Estimasi saldo posting:', 'Est. posted balance:')}{' '}
                          <strong>{fmtNum(Math.round((op.actual_stock + pendingMove) * 10000) / 10000, lang)} {op.unit}</strong>
                        </p>
                      )}

                      {op.process_status === 'POSTED' &&
                        op.stock_after_posting !== null &&
                        op.stock_after_posting !== undefined &&
                        op.stock_after_posting !== op.actual_stock && (
                          <p className="text-[12px] font-semibold text-[#059669]">
                            {tr('Saldo final pasca-rekonsiliasi:', 'Final reconciled balance:')}{' '}
                            {fmtNum(op.stock_after_posting, lang)} {op.unit}
                          </p>
                        )}

                      <p className="text-[12px] text-[#64748B]">
                        {tr('Petugas:', 'Counter:')} {op.checked_by || '—'}
                        {op.captured_at ? ` · ${fmtDateTimeWib(op.captured_at, lang)}` : ''}
                        {op.posted_by ? ` · Posted: ${op.posted_by} (${fmtDateTimeWib(op.posted_at, lang)})` : ''}
                      </p>
                    </div>

                    {op.process_status === 'DRAFT' && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {allowPostOp && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmAction({
                                title: tr('Posting Penyesuaian Stok', 'Post Stock Adjustment'),
                                message: tr(
                                  `Posting opname ${op.item_id} (${op.description})? Saldo stok katalog akan disesuaikan berdasarkan hitungan fisik.`,
                                  `Post opname for ${op.item_id}? Catalog stock balance will be adjusted.`
                                ),
                                confirmLabel: tr('Posting Stok', 'Post Stock'),
                                run: () => onSingleOpnameAction(op.audit_id, 'POST'),
                              })
                            }
                            className="inline-flex h-9 items-center rounded-lg bg-[#059669] px-3 text-[12.5px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {tr('Posting Stok', 'Post Stock')}
                          </button>
                        )}
                        {allowInv && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmAction({
                                title: tr('Batalkan Draf Opname', 'Cancel Opname Draft'),
                                message: tr(`Batalkan draf opname untuk ${op.item_id}?`, `Cancel draft for ${op.item_id}?`),
                                confirmLabel: tr('Batalkan', 'Cancel'),
                                danger: true,
                                run: () => onSingleOpnameAction(op.audit_id, 'CANCEL'),
                              })
                            }
                            className="inline-flex h-9 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-[12.5px] font-bold text-[#DC2626] hover:bg-rose-100 disabled:opacity-50"
                          >
                            {tr('Batal', 'Cancel')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL IMPOR EXCEL STOCK OPNAME */}
      <ModalDrawer
        open={importModalOpen}
        onClose={() => {
          if (!opImportBusy) setImportModalOpen(false);
        }}
        title={tr('Impor Massal Stock Opname (.xlsx)', 'Bulk Import Stock Opname (.xlsx)')}
        subtitle={tr('Baris dengan kolom Stok Fisik Aktual kosong otomatis dilewati.', 'Rows with empty counted stock are automatically skipped.')}
      >
        <form onSubmit={onSubmitImportExcel} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3.5">
            <div className="flex items-center gap-2">
              <select
                value={opImportCat}
                onChange={(e) => onChangeImportCat(e.target.value)}
                className="h-9 rounded-lg border border-[#7DD3FC] bg-white px-2.5 text-[13px] font-semibold text-[#0F172A]"
              >
                <option value="ALL">{tr('Template: Semua Kategori', 'Template: All Categories')}</option>
                <option value="MECHANICAL">MECHANICAL</option>
                <option value="ELECTRICAL">ELECTRICAL</option>
                <option value="CONSUMABLE">CONSUMABLE</option>
              </select>
            </div>
            <a
              href={`/api/sparepart/opname/template?category=${encodeURIComponent(opImportCat)}`}
              className={SP_TYPO.btnSecondary}
            >
              <SpIcon name="download" className="h-4 w-4" />
              <span>{tr('Unduh Template', 'Download Template')}</span>
            </a>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#334155]">
              {tr('Petugas Hitung', 'Counter')}
            </label>
            <select
              value={opImportCheckedBy}
              onChange={(e) => onChangeImportCheckedBy(e.target.value)}
              className={`mt-1 w-full ${SP_TYPO.selectDesktop}`}
            >
              <option value="">{tr('-- Pilih Petugas --', '-- Select Counter --')}</option>
              {teknisiOptions.map((t) => (
                <option key={`imp-${t.id_teknisi}`} value={t.nama_karyawan}>
                  {t.nama_karyawan} ({t.nama_panggilan})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#334155]">
              {tr('File Hasil Hitung (.xlsx / .xls / .csv) *', 'Count File (.xlsx / .xls / .csv) *')}
            </label>
            <input
              ref={opFileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => onChangeImportFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full rounded-xl border border-[#CBD5E1] bg-white p-2 text-[13px] file:mr-3 file:rounded-lg file:border-0 file:bg-[#F0F9FF] file:px-3 file:py-1.5 file:text-[13px] file:font-semibold file:text-[#0369A1]"
            />
          </div>

          {opImportReport && (
            <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-2">
                {opImportReport.batch_id && (
                  <span className="rounded bg-sky-100 px-2 py-0.5 font-mono font-bold text-[#0369A1]">
                    {opImportReport.batch_id}
                  </span>
                )}
                <span className="font-bold text-[#059669]">
                  {tr('Masuk Draf:', 'Drafts added:')} {opImportReport.insertedCount}
                </span>
                <span className="text-[#475569]">· {tr('Berselisih:', 'With diff:')} {opImportReport.diffCount}</span>
                <span className="text-[#64748B]">· {tr('Kosong dilewati:', 'Empty skipped:')} {opImportReport.skippedEmptyCount}</span>
              </div>
              {opImportReport.errors.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50 p-2 text-[12px] text-[#B91C1C]">
                  {opImportReport.errors.map((er, i) => (
                    <p key={`op-err-${i}`}>
                      Baris {er.row} ({er.item_id}): {er.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <button
              type="button"
              disabled={opImportBusy}
              onClick={() => setImportModalOpen(false)}
              className={SP_TYPO.btnSecondary}
            >
              {tr('Tutup', 'Close')}
            </button>
            <button
              type="submit"
              disabled={opImportBusy || !opImportFile}
              className={SP_TYPO.btnPrimary}
            >
              {opImportBusy ? tr('Mengimpor...', 'Importing...') : tr('Upload ke Draf Opname', 'Upload to Drafts')}
            </button>
          </div>
        </form>
      </ModalDrawer>

      {/* CONFIRMATION DIALOG */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        loading={busy}
        danger={confirmAction?.danger}
        title={confirmAction?.title || ''}
        message={confirmAction?.message || ''}
        confirmLabel={confirmAction?.confirmLabel || tr('Konfirmasi', 'Confirm')}
        onConfirm={() => {
          if (!confirmAction) return;
          void confirmAction.run().then(() => setConfirmAction(null));
        }}
      />
    </div>
  );
}