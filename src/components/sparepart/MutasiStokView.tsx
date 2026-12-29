'use client';

import { useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ConfirmDialog, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  fmtDateTimeWib,
  fmtMonthYear,
  fmtNum,
  fmtShortDate,
  PaginationBar,
  SP_TYPO,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type EquipOption,
  type PartRow,
  type PoRow,
  type TeknisiOption,
  type TxRow,
} from '@/components/sparepart/SparepartUiKit';

export interface MobileTxFormState {
  tx_type: string;
  item_id: string;
  item_label: string;
  qty: string;
  no_spk: string;
  equipment: string;
  kode_equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
  item_unit: string;
  technician_name: string;
  checked_by: string;
  purpose: string;
  po_no: string;
  pp_no: string;
  supplier: string;
  location: string;
  remark: string;
  id_monitoring: string;
}

export interface MutasiStokViewProps {
  txList: TxRow[];
  loading: boolean;
  busy: boolean;
  txQuery: string;
  onChangeQuery: (q: string) => void;
  txFilterType: string;
  onChangeFilterType: (t: string) => void;
  txMonthFilter?: string;
  onChangeMonthFilter?: (m: string) => void;
  txMachineFilter?: string;
  onChangeMachineFilter?: (eq: string) => void;
  txMonthOptions?: string[];
  page: number;
  totalPages: number;
  onPageChange: (p: number) => void;
  equipOptions: EquipOption[];
  teknisiOptions: TeknisiOption[];
  allowInv: boolean;
  allowOut: boolean;
  onOpenTxModal: (mode: 'IN' | 'OUT') => void;
  onOpenDualScan: () => void;
  onOpenScanner: () => void;
  txForm: MobileTxFormState;
  onPatchTxForm: (patch: Partial<MobileTxFormState>) => void;
  txSearchPart: string;
  onSearchPartChange: (val: string) => void;
  txPartSuggestions: PartRow[];
  onSelectPart: (part: PartRow, forcedType?: 'IN' | 'OUT') => void;
  selectedPartStock: number | null;
  txLinkedPo: PoRow | null;
  txPoCandidates?: PoRow[];
  txPoLookupLoading?: boolean;
  txPoLookupNote?: string;
  txNonPoConfirmed?: boolean;
  txNonPoReason?: string;
  txHadActivePoUnlinked?: boolean;
  onSelectPoCandidate?: (po: PoRow) => void;
  onChangeNonPo?: (confirmed: boolean, reason?: string) => void;
  onUnlinkPo: () => void;
  onConfirmSubmitMobileTx: () => Promise<void>;
  isSystemAdmin?: boolean;
  showVoided?: boolean;
  onChangeShowVoided?: (v: boolean) => void;
  onVoidTx?: (tx: TxRow, reason: string) => Promise<{ ok: boolean; error?: string }>;
}

export default function MutasiStokView(props: MutasiStokViewProps) {
  const { lang, tr } = useAppPreferences();
  const {
    txList,
    loading,
    busy,
    txQuery,
    onChangeQuery,
    txFilterType,
    onChangeFilterType,
    txMonthFilter,
    onChangeMonthFilter,
    txMachineFilter,
    onChangeMachineFilter,
    txMonthOptions,
    page,
    totalPages,
    onPageChange,
    equipOptions,
    teknisiOptions,
    allowInv,
    allowOut,
    onOpenTxModal,
    onOpenDualScan,
    onOpenScanner,
    txForm,
    onPatchTxForm,
    txSearchPart,
    onSearchPartChange,
    txPartSuggestions,
    onSelectPart,
    selectedPartStock,
    txLinkedPo,
    txPoCandidates = [],
    txPoLookupLoading = false,
    txPoLookupNote = "",
    txNonPoConfirmed = false,
    txNonPoReason = "",
    txHadActivePoUnlinked = false,
    onSelectPoCandidate,
    onChangeNonPo,
    onUnlinkPo,
    onConfirmSubmitMobileTx,
    isSystemAdmin = false,
    showVoided = false,
    onChangeShowVoided,
    onVoidTx,
  } = props;

  const [localMonthFilter, setLocalMonthFilter] = useState('ALL');
  const [localMachineFilter, setLocalMachineFilter] = useState('ALL');
  const monthFilter = txMonthFilter ?? localMonthFilter;
  const setMonthFilter = onChangeMonthFilter ?? setLocalMonthFilter;
  const machineFilter = txMachineFilter ?? localMachineFilter;
  const setMachineFilter = onChangeMachineFilter ?? setLocalMachineFilter;
  const [detailTx, setDetailTx] = useState<TxRow | null>(null);
  const [mobileView, setMobileView] = useState<'FORM' | 'HISTORY'>(
    allowInv || allowOut ? 'FORM' : 'HISTORY'
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<TxRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidErr, setVoidErr] = useState<string | null>(null);

  async function handleConfirmVoid() {
    if (!voidTarget || !onVoidTx) return;
    const trimmed = voidReason.trim();
    if (trimmed.length < 3) {
      setVoidErr(tr('Alasan pembatalan minimal 3 karakter.', 'Cancellation reason must be at least 3 characters.'));
      return;
    }
    setVoidBusy(true);
    setVoidErr(null);
    try {
      const res = await onVoidTx(voidTarget, trimmed);
      if (!res.ok) {
        setVoidErr(res.error || tr('Gagal membatalkan transaksi.', 'Failed to void transaction.'));
        return;
      }
      setVoidTarget(null);
      setVoidReason('');
      setDetailTx(null);
    } finally {
      setVoidBusy(false);
    }
  }
  const needsPoSelection = txForm.tx_type === "IN" && Boolean(txForm.item_id) && !txLinkedPo && (txPoCandidates.length > 0 || txHadActivePoUnlinked);
  const blockedByPoSelection = txForm.tx_type === "IN" && Boolean(txForm.item_id) && (txPoLookupLoading || (needsPoSelection && !(txNonPoConfirmed && txNonPoReason.trim().length >= 3)));

  const monthOptions = useMemo(() => {
    const set = new Set<string>(txMonthOptions || []);
    for (const tx of txList) {
      const ym = String(tx.tx_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [txList, txMonthOptions]);

  const visibleTx = useMemo(() => {
    if (onChangeMonthFilter && onChangeMachineFilter) return txList;
    return txList.filter((tx) => {
      if (monthFilter !== 'ALL' && !String(tx.tx_date || '').startsWith(monthFilter)) return false;
      if (machineFilter !== 'ALL') {
        const eq = String(tx.equipment || 'GENERAL').trim().toUpperCase();
        const kEq = String(tx.kode_equipment || '').trim().toUpperCase();
        if (eq !== machineFilter.toUpperCase() && kEq !== machineFilter.toUpperCase()) return false;
      }
      return true;
    });
  }, [txList, monthFilter, machineFilter, onChangeMonthFilter, onChangeMachineFilter]);

  const qtyNum = Number(String(txForm.qty || '').replace(',', '.'));
  const validQty = Number.isFinite(qtyNum) && qtyNum > 0;
  const isOut = txForm.tx_type === 'OUT';
  const previewRemaining =
    selectedPartStock !== null && validQty
      ? Math.round((isOut ? selectedPartStock - qtyNum : selectedPartStock + qtyNum) * 10000) / 10000
      : null;
  const exceedsStock = isOut && previewRemaining !== null && previewRemaining < 0;
  const exceedsPo = !isOut && txLinkedPo !== null && validQty && qtyNum > txLinkedPo.qty_remaining;

  function stepQty(delta: number) {
    const cur = Number(String(txForm.qty || '0').replace(',', '.'));
    const next = Math.max(1, (Number.isFinite(cur) ? cur : 0) + delta);
    onPatchTxForm({ qty: String(next) });
  }

  return (
    <div className="space-y-4">
      {/* DESKTOP HEADER */}
      <div className="hidden md:block">
        <SparepartPageHeader
          title={tr('Barang Masuk & Keluar', 'Stock In & Out')}
          actions={
            <>
              {allowOut && (
                <button type="button" onClick={onOpenDualScan} className={SP_TYPO.btnSecondary}>
                  <SpIcon name="qr" className="h-4 w-4 text-[#0284C7]" />
                  <span>{tr('Dual-Scan QR', 'Dual-Scan QR')}</span>
                </button>
              )}
              {allowInv && (
                <button
                  type="button"
                  onClick={() => onOpenTxModal('IN')}
                  className={SP_TYPO.btnOutlineGreen}
                >
                  <SpIcon name="arrowIn" className="h-4 w-4" />
                  <span>{tr('Barang Masuk', 'Stock In')}</span>
                </button>
              )}
              {allowOut && (
                <button
                  type="button"
                  onClick={() => onOpenTxModal('OUT')}
                  className={SP_TYPO.btnPrimary}
                >
                  <SpIcon name="arrowOut" className="h-4 w-4" />
                  <span>{tr('Barang Keluar', 'Stock Out')}</span>
                </button>
              )}
            </>
          }
        />
      </div>

      {/* DESKTOP RIWAYAT MUTASI CARD */}
      <div className={`hidden md:block overflow-hidden ${SP_TYPO.card}`}>
        <div className="space-y-3 border-b border-[#E2E8F0] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={SP_TYPO.sectionTitle}>{tr('Riwayat Mutasi', 'Movement History')}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
                {[
                  { key: 'ALL', label: tr('Semua', 'All') },
                  { key: 'IN', label: tr('Masuk', 'In') },
                  { key: 'OUT', label: tr('Keluar', 'Out') },
                  { key: 'OPNAME_ADJ', label: tr('Opname', 'Opname') },
                ].map((t) => {
                  const active = txFilterType === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => onChangeFilterType(t.key)}
                      className={`h-8 rounded-lg px-3.5 text-[13px] font-semibold transition ${
                        active
                          ? 'bg-[#0284C7] text-white shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label={tr('Periode bulan', 'Month period')}
                className={`min-w-[155px] ${SP_TYPO.selectDesktop}`}
              >
                <option value="ALL">{tr('Semua periode', 'All periods')}</option>
                {monthOptions.map((ym) => (
                  <option key={ym} value={ym}>
                    {fmtMonthYear(ym, lang)}
                  </option>
                ))}
              </select>

              {onChangeShowVoided && (
                <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-white px-3 text-[12.5px] font-semibold text-[#475569] transition hover:border-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={showVoided}
                    onChange={(e) => onChangeShowVoided(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#0284C7]"
                  />
                  <span>{tr('Tampilkan Batal', 'Show Voided')}</span>
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[260px] flex-1">
              <SpIcon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
              />
              <input
                type="text"
                value={txQuery}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder={tr('Cari part, teknisi, PO/PP, atau mesin', 'Search part, technician, PO/PR, or machine')}
                className={`w-full pl-9 pr-8 ${SP_TYPO.inputDesktop}`}
              />
              {txQuery && (
                <button
                  type="button"
                  onClick={() => onChangeQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#94A3B8] hover:text-[#334155]"
                >
                  <SpIcon name="x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={machineFilter}
              onChange={(e) => setMachineFilter(e.target.value)}
              aria-label={tr('Filter mesin', 'Filter machine')}
              className={`min-w-[180px] max-w-[240px] ${SP_TYPO.selectDesktop}`}
            >
              <option value="ALL">{tr('Semua mesin', 'All machines')}</option>
              <option value="GENERAL">GENERAL</option>
              {equipOptions.map((eq) => (
                <option key={eq.kode_equipment} value={eq.equipment}>
                  {eq.equipment}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading && visibleTx.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="row" count={6} />
          </div>
        ) : visibleTx.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={tr('Belum ada riwayat mutasi', 'No movement history found')}
              description={tr(
                'Transaksi barang masuk, barang keluar, atau penyesuaian opname akan tercatat di sini.',
                'Stock in, stock out, and opname adjustment records will appear here.'
              )}
            />
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className={`border-b border-[#E2E8F0] bg-[#F8FAFC] ${SP_TYPO.tableHead}`}>
                  <th className="w-[125px] px-5 py-3">{tr('Tanggal', 'Date')}</th>
                  <th className="px-4 py-3">{tr('Sparepart', 'Sparepart')}</th>
                  <th className="w-[125px] px-4 py-3">{tr('Mutasi', 'Type')}</th>
                  <th className="w-[115px] px-4 py-3 text-right">{tr('Jumlah', 'Qty')}</th>
                  <th className="w-[90px] px-4 py-3 text-right">{tr('Saldo', 'Balance')}</th>
                  <th className="w-[155px] px-4 py-3">{tr('Teknisi / Petugas', 'Technician')}</th>
                  <th className="hidden w-[150px] px-4 py-3 xl:table-cell">{tr('Mesin', 'Machine')}</th>
                  {isSystemAdmin && onVoidTx && (
                    <th className="w-[96px] px-4 py-3 text-right">{tr('Aksi', 'Action')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {visibleTx.map((tx) => {
                  const isIn = tx.tx_type === 'IN';
                  const isOutTx = tx.tx_type === 'OUT';
                  const isRev = tx.tx_type === 'REVERSAL';
                  const isVoided = Boolean(tx.is_voided);
                  const revDelta =
                    isRev && tx.stock_after !== null && tx.stock_before !== null
                      ? tx.stock_after - tx.stock_before
                      : 0;
                  const canVoidRow = isSystemAdmin && Boolean(onVoidTx) && !isVoided && !isRev && (isIn || isOutTx);
                  const actor = tx.technician_name || tx.checked_by || tx.created_by || '—';

                  return (
                    <tr
                      key={tx.id_tx}
                      onClick={() => setDetailTx(tx)}
                      className={`cursor-pointer transition hover:bg-[#F8FAFC] ${isVoided ? 'bg-slate-50/70 opacity-70' : ''}`}
                    >
                      <td className="px-5 py-3 text-[13.5px] font-medium tabular-nums text-[#334155]">
                        {fmtShortDate(tx.tx_date, lang)}
                      </td>
                      <td className="px-4 py-3">
                        <p className={`line-clamp-1 max-w-[320px] ${SP_TYPO.partName} ${isVoided ? 'line-through text-[#64748B]' : ''}`}>
                          {tx.descriptions}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className={`font-mono ${SP_TYPO.itemId}`}>{tx.item_id}</span>
                          {isVoided && (
                            <span
                              title={tx.void_reason ? `${tx.voided_by || 'Admin'}: ${tx.void_reason}` : undefined}
                              className="rounded bg-rose-100 px-1.5 py-0.2 text-[10.5px] font-extrabold text-[#BE123C]"
                            >
                              VOID
                            </span>
                          )}
                          {tx.no_spk && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.2 text-[11px] font-semibold text-[#0369A1]">
                              SPK #{tx.no_spk}
                            </span>
                          )}
                          {tx.po_no && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-[#059669]">
                              {tx.po_no}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {isRev ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-[#B45309]">
                            ↺ {tr('Reversal', 'Reversal')}
                          </span>
                        ) : isIn ? (
                          <StatusPill label={tr('Masuk', 'Stock In')} tone="green" icon="arrowIn" />
                        ) : isOutTx ? (
                          <StatusPill label={tr('Keluar', 'Stock Out')} tone="red" icon="arrowOut" />
                        ) : (
                          <StatusPill label={tr('Opname', 'Opname')} tone="blue" icon="checkCircle" />
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right text-[14px] font-bold tabular-nums ${
                          isVoided
                            ? 'line-through text-[#94A3B8]'
                            : isRev
                              ? revDelta >= 0
                                ? 'text-[#B45309]'
                                : 'text-[#DC2626]'
                              : isIn
                                ? 'text-[#059669]'
                                : isOutTx
                                  ? 'text-[#DC2626]'
                                  : 'text-[#0369A1]'
                        }`}
                      >
                        {isRev ? (revDelta >= 0 ? '+' : '−') : isIn ? '+' : isOutTx ? '−' : '⇄'}
                        {fmtNum(tx.qty, lang)} {tx.unit}
                      </td>
                      <td className="px-4 py-3 text-right text-[13.5px] font-semibold tabular-nums text-[#0F172A]">
                        {tx.stock_after !== null ? fmtNum(tx.stock_after, lang) : '—'}
                      </td>
                      <td className="px-4 py-3 text-[13.5px] font-medium text-[#334155]">
                        <span className="block max-w-[150px] truncate">{actor}</span>
                      </td>
                      <td className="hidden px-4 py-3 text-[13px] text-[#475569] xl:table-cell">
                        <span className="block max-w-[145px] truncate">{tx.equipment || 'GENERAL'}</span>
                      </td>
                      {isSystemAdmin && onVoidTx && (
                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          {canVoidRow ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setVoidTarget(tx);
                                setVoidReason('');
                                setVoidErr(null);
                              }}
                              title={tr('Batalkan transaksi & kembalikan stok', 'Void transaction & reverse stock')}
                              className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[12px] font-bold text-[#DC2626] transition hover:bg-[#DC2626] hover:text-white disabled:opacity-50"
                            >
                              {tr('Void', 'Void')}
                            </button>
                          ) : isVoided ? (
                            <span className="text-[11px] font-semibold text-[#94A3B8]">
                              {tr('Batal', 'Voided')}
                            </span>
                          ) : isRev ? (
                            <span className="text-[11px] font-semibold text-[#B45309]">
                              {tr('Balik', 'Rev')}
                            </span>
                          ) : (
                            <span
                              title={tr('Batalkan melalui tab Stock Opname', 'Void via Stock Opname tab')}
                              className="text-[11px] text-[#94A3B8]"
                            >
                              —
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={page}
          totalPages={totalPages}
          unitLabel={tr('transaksi', 'transactions')}
          onPageChange={onPageChange}
        />
      </div>

      {/* MOBILE MUTASI STOK (< 768px) — FORM + HISTORY */}
      <div className="space-y-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <h1 className={SP_TYPO.pageTitleMobile}>{tr('Mutasi Stok', 'Stock Movement')}</h1>
          <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-white p-0.5 text-[12.5px] font-semibold">
            {(allowInv || allowOut) && (
              <button
                type="button"
                onClick={() => setMobileView('FORM')}
                className={`rounded-lg px-3 py-1.5 ${
                  mobileView === 'FORM' ? 'bg-[#0284C7] text-white' : 'text-[#475569]'
                }`}
              >
                {tr('Catat', 'Record')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileView('HISTORY')}
              className={`rounded-lg px-3 py-1.5 ${
                mobileView === 'HISTORY' ? 'bg-[#0284C7] text-white' : 'text-[#475569]'
              }`}
            >
              {tr('Riwayat', 'History')}
            </button>
          </div>
        </div>

        {mobileView === 'FORM' && (allowInv || allowOut) && (
          <div className="space-y-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
            <div className="grid grid-cols-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
              {allowInv && (
                <button
                  type="button"
                  onClick={() =>
                    onPatchTxForm({
                      tx_type: 'IN',
                      purpose: 'Stock Replenishment',
                    })
                  }
                  className={`flex min-h-[42px] items-center justify-center rounded-lg text-[14px] font-bold transition ${
                    txForm.tx_type === 'IN' ? 'bg-[#0284C7] text-white shadow-xs' : 'text-[#334155]'
                  }`}
                >
                  {tr('Masuk', 'Stock In')}
                </button>
              )}
              {allowOut && (
                <button
                  type="button"
                  onClick={() =>
                    onPatchTxForm({
                      tx_type: 'OUT',
                      id_monitoring: '',
                      purpose: txForm.purpose === 'Stock Replenishment' ? 'Repair' : txForm.purpose || 'Repair',
                    })
                  }
                  className={`flex min-h-[42px] items-center justify-center rounded-lg text-[14px] font-bold transition ${
                    txForm.tx_type === 'OUT' ? 'bg-[#0284C7] text-white shadow-xs' : 'text-[#334155]'
                  }`}
                >
                  {tr('Keluar', 'Stock Out')}
                </button>
              )}
            </div>

            {txForm.item_id ? (
              <div className="flex items-center justify-between gap-2.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#0284C7] shadow-2xs">
                    <SpIcon name="box" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-bold text-[#0F172A]">
                      {txForm.item_label.split('—')[1]?.split('(')[0]?.trim() || txForm.item_id}
                    </p>
                    <p className="truncate text-[12px] font-medium tabular-nums text-[#475569]">
                      {txForm.item_id}
                      {selectedPartStock !== null
                        ? ` · ${tr('Stok', 'Stock')} ${fmtNum(selectedPartStock, lang)} ${txForm.item_unit}`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    aria-label={tr('Scan QR', 'Scan QR')}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#BAE6FD] bg-white text-[#0284C7]"
                  >
                    <SpIcon name="qr" className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatchTxForm({ item_id: '', item_label: '', item_unit: '' })}
                    aria-label={tr('Ganti barang', 'Change item')}
                    className="flex h-10 w-9 items-center justify-center rounded-lg text-[#64748B]"
                  >
                    <SpIcon name="x" className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <SpIcon
                      name="search"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    />
                    <input
                      type="text"
                      value={txSearchPart}
                      onChange={(e) => onSearchPartChange(e.target.value)}
                      placeholder={tr('Cari kode atau nama sparepart...', 'Search part code or name...')}
                      className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[16px]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    aria-label="Scan QR"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1]"
                  >
                    <SpIcon name="qr" className="h-5 w-5" />
                  </button>
                </div>
                {txPartSuggestions.length > 0 && (
                  <div className="max-h-48 divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
                    {txPartSuggestions.map((s) => (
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
            )}

            {!isOut && txForm.item_id && txPoLookupLoading && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] font-semibold text-sky-900">
                {tr("Memeriksa daftar PO aktif untuk item ini...", "Checking active POs for this item...")}
              </div>
            )}
            {txLinkedPo && !isOut && (
              <div className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#047857]">{txLinkedPo.po_no ? `PO: ${txLinkedPo.po_no}` : `PP: ${txLinkedPo.pp_no}`}</span>
                  <button type="button" onClick={onUnlinkPo} className="font-bold text-[#DC2626]">{tr("Ganti / Non-PO", "Switch / Non-PO")}</button>
                </div>
                <p className="text-[11.5px] text-[#065F46]">
                  PP: {txLinkedPo.pp_no} · {tr("Sisa", "Rem")}: <strong>{fmtNum(txLinkedPo.qty_remaining, lang)} {txLinkedPo.unit}</strong>{txLinkedPo.supplier ? ` · ${txLinkedPo.supplier}` : ""}
                </p>
              </div>
            )}
            {!isOut && !txPoLookupLoading && needsPoSelection && (
              <div className="space-y-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
                <div className="flex items-start gap-2">
                  <SpIcon name="alertTriangle" className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-bold text-[#92400E]">{tr(`Pilih No. PO aktif (${txPoCandidates.length}) atau tandai Non-PO`, `Select active PO (${txPoCandidates.length}) or mark Non-PO`)}</p>
                    <p className="text-[11.5px] text-[#B45309]">{tr("Wajib pilih PO tujuan agar sisa PO sinkron, atau isi alasan Non-PO.", "Pick exact PO to sync remaining qty, or enter a Non-PO reason.")}</p>
                  </div>
                </div>
                {txPoCandidates.length > 0 && (
                  <div className="space-y-1.5">
                    {txPoCandidates.map((po) => (
                      <button key={po.id_monitoring} type="button" onClick={() => onSelectPoCandidate?.(po)} className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-left active:bg-emerald-50">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-bold text-[#0F172A]">{po.po_no ? `PO ${po.po_no}` : tr("Belum ada No. PO", "No PO Number")}</p>
                          <p className="truncate text-[11.5px] text-[#475569]">PP {po.pp_no}{po.supplier ? ` · ${po.supplier}` : ""}</p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-[12.5px] font-extrabold text-[#059669]">{tr("Sisa", "Rem")} {fmtNum(po.qty_remaining, lang)} {po.unit}</p>
                          <p className="text-[10.5px] text-[#64748B]">{tr("Order", "Ord")} {fmtNum(po.qty_ordered, lang)}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                <div className="space-y-2 border-t border-amber-200 pt-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-bold text-[#78350F]">
                    <input type="checkbox" checked={txNonPoConfirmed} onChange={(e) => onChangeNonPo?.(e.target.checked)} className="h-4 w-4 rounded border-amber-400 text-[#0284C7]" />
                    <span>{tr("Penerimaan Non-PO (bukan dari PO di atas)", "Non-PO receipt (not from active POs)")}</span>
                  </label>
                  {txNonPoConfirmed && (
                    <div>
                      <input type="text" value={txNonPoReason} onChange={(e) => onChangeNonPo?.(true, e.target.value)} placeholder={tr("Wajib isi alasan Non-PO (min. 3 karakter)...", "Required Non-PO reason (min. 3 chars)...")} className="h-11 w-full rounded-xl border border-amber-300 bg-white px-3 text-[14.5px] text-[#0F172A]" />
                      {txNonPoReason.trim().length > 0 && txNonPoReason.trim().length < 3 && (
                        <p className="mt-1 text-[11px] font-semibold text-[#DC2626]">{tr("Alasan minimal 3 karakter.", "Reason must be at least 3 characters.")}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {!isOut && !txPoLookupLoading && !txLinkedPo && !needsPoSelection && txForm.item_id && txPoLookupNote && (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] font-medium text-[#475569]">{txPoLookupNote}</p>
            )}

            <div>
              <label className="block text-[13px] font-semibold text-[#334155]">
                {isOut ? tr('Jumlah keluar', 'Issue quantity') : tr('Jumlah masuk', 'Receive quantity')}
              </label>
              <div className="mt-1.5 flex h-12 items-center overflow-hidden rounded-xl border border-[#CBD5E1] bg-white">
                <button
                  type="button"
                  onClick={() => stepQty(-1)}
                  aria-label={tr('Kurangi', 'Decrease')}
                  className="flex h-full w-12 items-center justify-center border-r border-[#E2E8F0] text-[#334155] active:bg-slate-100"
                >
                  <SpIcon name="minus" className="h-5 w-5" />
                </button>
                <div className="flex flex-1 items-center justify-center gap-1.5 px-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    value={txForm.qty}
                    onChange={(e) => onPatchTxForm({ qty: e.target.value })}
                    className="w-20 text-center text-[18px] font-extrabold tabular-nums text-[#0F172A] focus:outline-none"
                  />
                  {txForm.item_unit && (
                    <span className="text-[14px] font-semibold text-[#64748B]">{txForm.item_unit}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => stepQty(1)}
                  aria-label={tr('Tambah', 'Increase')}
                  className="flex h-full w-12 items-center justify-center border-l border-[#E2E8F0] text-[#0284C7] active:bg-sky-50"
                >
                  <SpIcon name="plus" className="h-5 w-5" />
                </button>
              </div>
              {previewRemaining !== null && (
                <p
                  className={`mt-1.5 text-[12.5px] font-medium tabular-nums ${
                    exceedsStock || exceedsPo ? 'font-bold text-[#DC2626]' : 'text-[#64748B]'
                  }`}
                >
                  {exceedsStock
                    ? tr(`Stok tidak mencukupi (tersedia ${fmtNum(selectedPartStock, lang)} ${txForm.item_unit})`, `Insufficient stock (${fmtNum(selectedPartStock, lang)} ${txForm.item_unit} available)`)
                    : exceedsPo
                      ? tr(`Melebihi sisa PO (${fmtNum(txLinkedPo?.qty_remaining, lang)} ${txLinkedPo?.unit || ''})`, `Exceeds PO remaining`)
                      : `${isOut ? tr('Sisa stok', 'Remaining stock') : tr('Saldo akhir', 'New balance')} ${fmtNum(previewRemaining, lang)} ${txForm.item_unit}`}
                </p>
              )}
            </div>

            {isOut ? (
              <>
                <div>
                  <label className="block text-[13px] font-semibold text-[#334155]">{tr('Mesin', 'Machine')}</label>
                  <select
                    value={txForm.kode_equipment || 'SMP-GEN'}
                    onChange={(e) => {
                      const val = e.target.value;
                      const hit = equipOptions.find((eq) => eq.kode_equipment === val);
                      onPatchTxForm({
                        kode_equipment: val,
                        equipment: hit ? hit.equipment : 'GENERAL',
                        kode_sub_equipment: '',
                        sub_equipment: '',
                      });
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
                  >
                    <option value="SMP-GEN">GENERAL</option>
                    {equipOptions.map((eq) => (
                      <option key={eq.kode_equipment} value={eq.kode_equipment}>
                        {eq.equipment}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-[#334155]">{tr('Teknisi', 'Technician')}</label>
                  <select
                    value={txForm.technician_name}
                    onChange={(e) => onPatchTxForm({ technician_name: e.target.value })}
                    className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
                  >
                    <option value="">{tr('-- Pilih Teknisi --', '-- Select Technician --')}</option>
                    {teknisiOptions.map((t) => (
                      <option key={t.id_teknisi} value={t.nama_karyawan}>
                        {t.nama_karyawan} ({t.nama_panggilan})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-[#334155]">{tr('Keperluan', 'Purpose')}</label>
                  <select
                    value={txForm.purpose}
                    onChange={(e) => onPatchTxForm({ purpose: e.target.value })}
                    className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
                  >
                    <option value="Repair">{tr('Perbaikan', 'Repair')}</option>
                    <option value="Breakdown">Breakdown</option>
                    <option value="Preventive maintenance">Preventive maintenance</option>
                    <option value="Project">Project</option>
                    <option value="Others">{tr('Lainnya', 'Others')}</option>
                  </select>
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => onOpenTxModal('IN')}
                  className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-[13.5px] font-semibold text-[#047857]"
                >
                  <SpIcon name="fileText" className="h-4 w-4" />
                  <span>{tr('Tautkan No. PO / PP Lengkap', 'Link Full PO / PR Form')}</span>
                </button>
                <div>
                  <label className="block text-[13px] font-semibold text-[#334155]">{tr('Lokasi Rak', 'Rack Location')}</label>
                  <input
                    type="text"
                    value={txForm.location}
                    onChange={(e) => onPatchTxForm({ location: e.target.value })}
                    placeholder="Contoh: R1-A2"
                    className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[16px]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[13px] font-semibold text-[#334155]">{tr('Catatan (opsional)', 'Notes (optional)')}</label>
              <input
                type="text"
                value={txForm.remark}
                onChange={(e) => onPatchTxForm({ remark: e.target.value })}
                placeholder={tr('Tambahkan keterangan...', 'Add notes...')}
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[16px]"
              />
            </div>

            <button
              type="button"
              disabled={busy || !txForm.item_id || !validQty || exceedsStock || exceedsPo || blockedByPoSelection}
              onClick={() => setConfirmOpen(true)}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-[#0284C7] text-[15px] font-bold text-white shadow-xs transition active:scale-[0.99] disabled:opacity-50"
            >
              {isOut ? tr('Tinjau Pengeluaran', 'Review Stock Out') : tr('Tinjau Penerimaan', 'Review Stock In')}
            </button>
          </div>
        )}

        {mobileView === 'HISTORY' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={txQuery}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder={tr('Cari part, teknisi, PO...', 'Search part, tech, PO...')}
                className="h-11 flex-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
              />
              <select
                value={txFilterType}
                onChange={(e) => onChangeFilterType(e.target.value)}
                className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-[13px] font-semibold"
              >
                <option value="ALL">{tr('Semua', 'All')}</option>
                <option value="IN">{tr('Masuk', 'In')}</option>
                <option value="OUT">{tr('Keluar', 'Out')}</option>
              </select>
            </div>
            {onChangeShowVoided && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-[12.5px] font-semibold text-[#475569]">
                <input
                  type="checkbox"
                  checked={showVoided}
                  onChange={(e) => onChangeShowVoided(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0284C7]"
                />
                <span>{tr('Tampilkan transaksi batal', 'Show voided transactions')}</span>
              </label>
            )}

            {loading && visibleTx.length === 0 ? (
              <LoadingSkeleton variant="card" count={4} />
            ) : visibleTx.length === 0 ? (
              <EmptyState title={tr('Belum ada riwayat transaksi', 'No transactions found')} />
            ) : (
              visibleTx.map((tx) => {
                const isIn = tx.tx_type === 'IN';
                const isOutTx = tx.tx_type === 'OUT';
                const isRev = tx.tx_type === 'REVERSAL';
                const isVoided = Boolean(tx.is_voided);
                const revDelta =
                  isRev && tx.stock_after !== null && tx.stock_before !== null
                    ? tx.stock_after - tx.stock_before
                    : 0;
                const canVoidRow = isSystemAdmin && Boolean(onVoidTx) && !isVoided && !isRev && (isIn || isOutTx);
                return (
                  <div
                    key={tx.id_tx}
                    className={`rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs ${isVoided ? 'opacity-70' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setDetailTx(tx)}
                      className="flex w-full items-start justify-between gap-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isRev ? (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-[#B45309]">
                              ↺ Reversal
                            </span>
                          ) : (
                            <StatusPill
                              label={isIn ? tr('Masuk', 'In') : isOutTx ? tr('Keluar', 'Out') : 'Opname'}
                              tone={isIn ? 'green' : isOutTx ? 'red' : 'blue'}
                            />
                          )}
                          {isVoided && (
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-[#BE123C]">
                              VOID
                            </span>
                          )}
                          <span className="text-[12px] tabular-nums text-[#64748B]">
                            {fmtShortDate(tx.tx_date, lang)}
                          </span>
                        </div>
                        <p className={`mt-1 line-clamp-1 text-[14.5px] font-bold text-[#0F172A] ${isVoided ? 'line-through text-[#64748B]' : ''}`}>
                          {tx.descriptions}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-[#64748B]">
                          {tx.item_id} · {tx.technician_name || tx.checked_by || '—'} · {tx.equipment || 'GENERAL'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p
                          className={`text-[15px] font-extrabold ${
                            isVoided
                              ? 'line-through text-[#94A3B8]'
                              : isRev
                                ? revDelta >= 0
                                  ? 'text-[#B45309]'
                                  : 'text-[#DC2626]'
                                : isIn
                                  ? 'text-[#059669]'
                                  : isOutTx
                                    ? 'text-[#DC2626]'
                                    : 'text-[#0369A1]'
                          }`}
                        >
                          {isRev ? (revDelta >= 0 ? '+' : '−') : isIn ? '+' : isOutTx ? '−' : '⇄'}
                          {fmtNum(tx.qty, lang)} {tx.unit}
                        </p>
                        {tx.stock_after !== null && (
                          <p className="text-[11.5px] text-[#64748B]">
                            {tr('Saldo', 'Bal')} {fmtNum(tx.stock_after, lang)}
                          </p>
                        )}
                      </div>
                    </button>
                    {canVoidRow && (
                      <div className="mt-2.5 flex justify-end border-t border-[#F1F5F9] pt-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setVoidTarget(tx);
                            setVoidReason('');
                            setVoidErr(null);
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[12px] font-bold text-[#DC2626] active:bg-[#DC2626] active:text-white"
                        >
                          {tr('Batalkan (Void)', 'Void Transaction')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            <div className={SP_TYPO.card}>
              <PaginationBar
                page={page}
                totalPages={totalPages}
                unitLabel={tr('transaksi', 'transactions')}
                onPageChange={onPageChange}
              />
            </div>
          </div>
        )}
      </div>

      {/* CONFIRMATION DIALOG FOR MOBILE SUBMIT */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        loading={busy}
        danger={isOut}
        title={isOut ? tr('Konfirmasi Pengeluaran Barang', 'Confirm Stock Out') : tr('Konfirmasi Penerimaan Barang', 'Confirm Stock In')}
        message={`${txForm.item_label || txForm.item_id} — ${isOut ? '−' : '+'}${txForm.qty} ${txForm.item_unit}${
          previewRemaining !== null ? ` (${tr('Saldo menjadi', 'New balance')}: ${fmtNum(previewRemaining, lang)} ${txForm.item_unit})` : ''
        }. ${isOut ? `${tr('Mesin:', 'Machine:')} ${txForm.equipment || 'GENERAL'} · ${tr('Teknisi:', 'Tech:')} ${txForm.technician_name || '-'}` : ''}`}
        confirmLabel={isOut ? tr('Simpan Pengeluaran', 'Confirm Stock Out') : tr('Simpan Penerimaan', 'Confirm Stock In')}
        onConfirm={() => {
          void onConfirmSubmitMobileTx().then(() => setConfirmOpen(false));
        }}
      />

      {/* TRANSACTION DETAIL DRAWER */}
      <ModalDrawer
        open={Boolean(detailTx)}
        onClose={() => setDetailTx(null)}
        mode="drawer"
        title={detailTx ? detailTx.descriptions : ''}
        subtitle={detailTx ? `${detailTx.tx_code} · ${fmtDateTimeWib(detailTx.created_at || detailTx.tx_date, lang)}` : undefined}
      >
        {detailTx && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-center tabular-nums">
              <div>
                <p className="text-[11px] font-semibold text-[#64748B]">{tr('Stok Sebelum', 'Before')}</p>
                <p className="mt-0.5 text-[18px] font-extrabold text-[#334155]">
                  {detailTx.stock_before !== null ? fmtNum(detailTx.stock_before, lang) : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-[#64748B]">{tr('Mutasi', 'Movement')}</p>
                <p
                  className={`mt-0.5 text-[18px] font-extrabold ${
                    detailTx.tx_type === 'IN'
                      ? 'text-[#059669]'
                      : detailTx.tx_type === 'OUT'
                        ? 'text-[#DC2626]'
                        : 'text-[#0369A1]'
                  }`}
                >
                  {detailTx.tx_type === 'IN' ? '+' : detailTx.tx_type === 'OUT' ? '−' : '⇄'}
                  {fmtNum(detailTx.qty, lang)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-[#64748B]">{tr('Stok Sesudah', 'After')}</p>
                <p className="mt-0.5 text-[18px] font-extrabold text-[#0F172A]">
                  {detailTx.stock_after !== null ? fmtNum(detailTx.stock_after, lang) : '—'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] p-3.5 text-[13px]">
              <div>
                <p className="text-[11.5px] font-medium text-[#64748B]">Item ID</p>
                <p className="font-mono font-bold text-[#0F172A]">{detailTx.item_id}</p>
              </div>
              <div>
                <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Satuan', 'Unit')}</p>
                <p className="font-semibold text-[#0F172A]">{detailTx.unit}</p>
              </div>
              <div>
                <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Teknisi / Petugas', 'Technician / Staff')}</p>
                <p className="font-semibold text-[#0F172A]">
                  {detailTx.technician_name || detailTx.checked_by || detailTx.created_by || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Mesin', 'Machine')}</p>
                <p className="font-semibold text-[#0F172A]">
                  {detailTx.equipment || 'GENERAL'}
                  {detailTx.sub_equipment ? ` → ${detailTx.sub_equipment}` : ''}
                </p>
              </div>
              {detailTx.no_spk && (
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">No. SPK</p>
                  <p className="font-mono font-bold text-[#0369A1]">#{detailTx.no_spk}</p>
                </div>
              )}
              {detailTx.po_no && (
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">No. PO</p>
                  <p className="font-mono font-bold text-[#059669]">{detailTx.po_no}</p>
                </div>
              )}
              {detailTx.pp_no && (
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">No. PP</p>
                  <p className="font-mono font-semibold text-[#334155]">{detailTx.pp_no}</p>
                </div>
              )}
              {detailTx.supplier && (
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">Supplier</p>
                  <p className="font-medium text-[#334155]">{detailTx.supplier}</p>
                </div>
              )}
              <div className="col-span-2">
                <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Keperluan', 'Purpose')}</p>
                <p className="font-medium text-[#334155]">{detailTx.purpose || '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Catatan', 'Notes')}</p>
                <p className="font-medium text-[#334155]">{detailTx.remark || '—'}</p>
              </div>
            </div>
          </div>
        )}
      </ModalDrawer>
      {voidTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl">
            <div>
              <h3 className="text-base font-extrabold text-[#0F172A]">
                {tr('Batalkan Transaksi Stok (Void)?', 'Void Stock Transaction?')}
              </h3>
              <p className="mt-1 text-xs text-[#475569]">
                {voidTarget.tx_type === 'OUT'
                  ? tr(
                      'Stok katalog akan otomatis bertambah kembali sesuai jumlah keluar dan dicatat sebagai transaksi pembalikan (Reversal) untuk jejak audit.',
                      'Catalog stock will be restored automatically and a Reversal ledger entry will be recorded for audit traceability.'
                    )
                  : tr(
                      'Stok katalog akan otomatis dikurangi kembali (hanya jika stok saat ini mencukupi) dan sisa penerimaan PO akan dikembalikan bila tertaut PO.',
                      'Catalog stock will be deducted back (only if current stock is sufficient) and linked PO receiving quantities will be rolled back.'
                    )}
              </p>
            </div>

            <div className="space-y-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
              <p>
                <strong>{tr('Kode', 'Code')}:</strong> <span className="font-mono">{voidTarget.tx_code}</span> ({voidTarget.tx_type})
              </p>
              <p>
                <strong>Part:</strong> <span className="font-mono">{voidTarget.item_id}</span> — {voidTarget.descriptions}
              </p>
              <p>
                <strong>{tr('Jumlah', 'Qty')}:</strong>{' '}
                <span className="font-bold">
                  {fmtNum(voidTarget.qty, lang)} {voidTarget.unit}
                </span>
              </p>
              {voidTarget.no_spk && (
                <p>
                  <strong>SPK:</strong> #{voidTarget.no_spk}
                </p>
              )}
              {voidTarget.po_no && (
                <p>
                  <strong>PO:</strong> {voidTarget.po_no}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#334155]">
                {tr('Alasan Pembatalan *', 'Cancellation Reason *')}
              </label>
              <textarea
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder={tr(
                  'Contoh: Salah pilih item / salah qty / data uji coba',
                  'Example: Wrong part selected / wrong qty / test data'
                )}
                className="mt-1 w-full rounded-xl border border-[#CBD5E1] p-2.5 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
              />
            </div>

            {voidErr && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                {voidErr}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={voidBusy}
                onClick={() => {
                  setVoidTarget(null);
                  setVoidErr(null);
                }}
                className="rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                {tr('Tutup', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={voidBusy || voidReason.trim().length < 3}
                onClick={() => void handleConfirmVoid()}
                className="rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {voidBusy
                  ? tr('Memproses...', 'Processing...')
                  : tr('Ya, Batalkan & Rollback Stok', 'Confirm Void & Rollback')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}