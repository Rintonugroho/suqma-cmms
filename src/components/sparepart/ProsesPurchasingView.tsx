'use client';

import { useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { BottomSheet, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  ApprovalTimeline,
  fmtNum,
  fmtShortDate,
  PaginationBar,
  SP_TYPO,
  SparepartKpiCard,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type PillTone,
  type PoRow,
  type TimelineStep,
} from '@/components/sparepart/SparepartUiKit';

export interface ProsesPurchasingViewProps {
  poList: PoRow[];
  poCounts: Record<string, number>;
  loading: boolean;
  exporting: boolean;
  poQuery: string;
  onChangeQuery: (q: string) => void;
  poFilterStatus: string;
  onChangeFilterStatus: (st: string) => void;
  poPriorityFilter?: string;
  onChangePriorityFilter?: (p: string) => void;
  page: number;
  totalPages: number;
  onPageChange: (p: number) => void;
  allowManagePo: boolean;
  allowInv: boolean;
  onExportExcel: () => void;
  onEditPo: (po: PoRow) => void;
  onReceivePo: (po: PoRow) => void;
}

function getTodayWibIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function poStatusPresentation(
  status: string,
  tr: (id: string, en: string) => string
): { label: string; tone: PillTone } {
  switch (status) {
    case 'Siap Dibuat PO':
    case 'PO Diajukan Direksi':
      return { label: tr('Belum PO', 'Pending PO'), tone: 'amber' };
    case 'In Order':
      return { label: tr('Sudah PO', 'PO Issued'), tone: 'blue' };
    case 'Partial Received':
      return { label: tr('Parsial', 'Partial'), tone: 'purple' };
    case 'Delivered':
      return { label: tr('Selesai', 'Completed'), tone: 'green' };
    case 'Cancelled':
      return { label: tr('Dibatalkan', 'Cancelled'), tone: 'slate' };
    default:
      return { label: status || '—', tone: 'slate' };
  }
}

function isEtaOverdue(po: PoRow, todayIso: string): boolean {
  if (!po.eta_date) return false;
  if (po.current_status !== 'In Order' && po.current_status !== 'Partial Received') return false;
  const iso = String(po.eta_date).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso < todayIso;
}

function buildProcurementTimeline(po: PoRow, tr: (id: string, en: string) => string): TimelineStep[] {
  const hasPo = Boolean(po.po_no) || po.current_status === 'In Order' || po.current_status === 'Partial Received' || po.current_status === 'Delivered';
  const isDelivered = po.current_status === 'Delivered';
  const isPartial = po.current_status === 'Partial Received';
  const isCancelled = po.current_status === 'Cancelled';

  return [
    {
      key: 'pp',
      label: tr('PP Disetujui', 'PR Approved'),
      actor: po.pp_approved_by || po.pp_created_by,
      state: 'done',
    },
    {
      key: 'po',
      label: tr('PO Diterbitkan', 'PO Issued'),
      actor: po.po_no || po.pic_purchasing,
      state: isCancelled ? 'rejected' : hasPo ? 'done' : 'active',
    },
    {
      key: 'receive',
      label: isPartial ? tr('Penerimaan Parsial', 'Partial Receipt') : tr('Barang Diterima', 'Goods Received'),
      actor: po.qty_received > 0 ? `${po.qty_received}/${po.qty_ordered} ${po.unit}` : null,
      state: isCancelled ? 'pending' : isDelivered ? 'done' : isPartial ? 'active' : hasPo ? 'active' : 'pending',
    },
  ];
}

export default function ProsesPurchasingView(props: ProsesPurchasingViewProps) {
  const { lang, tr } = useAppPreferences();
  const {
    poList,
    poCounts,
    loading,
    exporting,
    poQuery,
    onChangeQuery,
    poFilterStatus,
    onChangeFilterStatus,
    poPriorityFilter,
    onChangePriorityFilter,
    page,
    totalPages,
    onPageChange,
    allowManagePo,
    allowInv,
    onExportExcel,
    onEditPo,
    onReceivePo,
  } = props;

  const [localPriorityFilter, setLocalPriorityFilter] = useState('ALL');
  const priorityFilter = poPriorityFilter ?? localPriorityFilter;
  const setPriorityFilter = onChangePriorityFilter ?? setLocalPriorityFilter;
  const [detailPo, setDetailPo] = useState<PoRow | null>(null);
  const [expandedMobileId, setExpandedMobileId] = useState<number | null>(null);
  const [mobileStatusSheetOpen, setMobileStatusSheetOpen] = useState(false);
  const [mobileFilterSheetOpen, setMobileFilterSheetOpen] = useState(false);

  const todayIso = getTodayWibIso();

  const belumPoCount = Number(poCounts.siap_po ?? 0) + Number(poCounts.diajukan_direksi ?? 0);
  const sudahPoCount = Number(poCounts.in_order ?? 0);
  const parsialCount = Number(poCounts.partial_received ?? 0);
  const selesaiCount = Number(poCounts.delivered ?? 0);
  const batalCount = Number(poCounts.cancelled ?? 0);
  const totalSemua = belumPoCount + sudahPoCount + parsialCount + selesaiCount + batalCount;

  const normalizedFilter = poFilterStatus === 'PO Diajukan Direksi' ? 'Siap Dibuat PO' : poFilterStatus;

  const visiblePo = useMemo(() => {
    if (onChangePriorityFilter) return poList;
    if (priorityFilter === 'ALL') return poList;
    return poList.filter((po) => String(po.urgency || 'Normal').toUpperCase() === priorityFilter);
  }, [poList, priorityFilter, onChangePriorityFilter]);

  const activeSectionMeta = useMemo(() => {
    switch (normalizedFilter) {
      case 'Siap Dibuat PO':
        return { title: tr('Antrean Belum PO', 'Pending PO Queue'), count: belumPoCount, tone: 'amber' as PillTone };
      case 'In Order':
        return { title: tr('Antrean Sudah PO', 'PO Issued Queue'), count: sudahPoCount, tone: 'blue' as PillTone };
      case 'Partial Received':
        return { title: tr('Penerimaan Parsial', 'Partial Receipts'), count: parsialCount, tone: 'purple' as PillTone };
      case 'Delivered':
        return { title: tr('Pengadaan Selesai', 'Completed Procurement'), count: selesaiCount, tone: 'green' as PillTone };
      case 'Cancelled':
        return { title: tr('Item Dibatalkan', 'Cancelled Items'), count: batalCount, tone: 'slate' as PillTone };
      default:
        return { title: tr('Semua Antrean Purchasing', 'All Purchasing Queue'), count: totalSemua, tone: 'blue' as PillTone };
    }
  }, [normalizedFilter, belumPoCount, sudahPoCount, parsialCount, selesaiCount, batalCount, totalSemua, tr]);

  const statusOptions = [
    { key: 'ALL', label: tr('Semua Status', 'All Statuses'), count: totalSemua, tone: 'blue' as PillTone, icon: 'layers' as const },
    { key: 'Siap Dibuat PO', label: tr('Belum PO', 'Pending PO'), count: belumPoCount, tone: 'amber' as PillTone, icon: 'cart' as const },
    { key: 'In Order', label: tr('Sudah PO', 'PO Issued'), count: sudahPoCount, tone: 'blue' as PillTone, icon: 'fileText' as const },
    { key: 'Partial Received', label: tr('Parsial', 'Partial'), count: parsialCount, tone: 'purple' as PillTone, icon: 'layers' as const },
    { key: 'Delivered', label: tr('Selesai', 'Completed'), count: selesaiCount, tone: 'green' as PillTone, icon: 'checkCircle' as const },
    { key: 'Cancelled', label: tr('Dibatalkan', 'Cancelled'), count: batalCount, tone: 'slate' as PillTone, icon: 'xCircle' as const },
  ];

  const firstMobileId = visiblePo[0]?.id_monitoring ?? null;
  const activeExpandedMobile = expandedMobileId ?? firstMobileId;

  return (
    <div className="space-y-4">
      {/* DESKTOP HEADER */}
      <div className="hidden md:block">
        <SparepartPageHeader
          title={tr('Proses Purchasing', 'Purchasing Process')}
          actions={
            <>
              {normalizedFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onChangeFilterStatus('ALL')}
                  className={SP_TYPO.btnSecondary}
                >
                  <span>{tr('Lihat Semua', 'View All')}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#334155]">
                    {fmtNum(totalSemua, lang)}
                  </span>
                </button>
              )}
              <button
                type="button"
                data-testid="btn-export-po-excel"
                disabled={exporting}
                onClick={onExportExcel}
                className={SP_TYPO.btnOutlineGreen}
              >
                <SpIcon name="excel" className="h-4 w-4" />
                <span>{exporting ? tr('Mengekspor...', 'Exporting...') : tr('Ekspor Excel', 'Export Excel')}</span>
              </button>
            </>
          }
        />
      </div>

      {/* 5 KPI STATUS CARDS (DESKTOP & TABLET — CLICKABLE FILTER) */}
      <div className="hidden gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-5">
        <SparepartKpiCard
          label={tr('Belum PO', 'Pending PO')}
          value={fmtNum(belumPoCount, lang)}
          icon="cart"
          tone="amber"
          active={normalizedFilter === 'Siap Dibuat PO'}
          onClick={() => onChangeFilterStatus(normalizedFilter === 'Siap Dibuat PO' ? 'ALL' : 'Siap Dibuat PO')}
        />
        <SparepartKpiCard
          label={tr('Sudah PO', 'PO Issued')}
          value={fmtNum(sudahPoCount, lang)}
          icon="fileText"
          tone="blue"
          active={normalizedFilter === 'In Order'}
          onClick={() => onChangeFilterStatus(normalizedFilter === 'In Order' ? 'ALL' : 'In Order')}
        />
        <SparepartKpiCard
          label={tr('Parsial', 'Partial')}
          value={fmtNum(parsialCount, lang)}
          icon="layers"
          tone="purple"
          active={normalizedFilter === 'Partial Received'}
          onClick={() => onChangeFilterStatus(normalizedFilter === 'Partial Received' ? 'ALL' : 'Partial Received')}
        />
        <SparepartKpiCard
          label={tr('Selesai', 'Completed')}
          value={fmtNum(selesaiCount, lang)}
          icon="checkCircle"
          tone="green"
          active={normalizedFilter === 'Delivered'}
          onClick={() => onChangeFilterStatus(normalizedFilter === 'Delivered' ? 'ALL' : 'Delivered')}
        />
        <SparepartKpiCard
          label={tr('Dibatalkan', 'Cancelled')}
          value={fmtNum(batalCount, lang)}
          icon="xCircle"
          tone="slate"
          active={normalizedFilter === 'Cancelled'}
          onClick={() => onChangeFilterStatus(normalizedFilter === 'Cancelled' ? 'ALL' : 'Cancelled')}
        />
      </div>

      {/* ===================================================================== */}
      {/* DESKTOP QUEUE TABLE CARD                                              */}
      {/* ===================================================================== */}
      <div className={`hidden md:block overflow-hidden ${SP_TYPO.card}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className={SP_TYPO.sectionTitle}>{activeSectionMeta.title}</h2>
            <StatusPill
              label={`${fmtNum(activeSectionMeta.count, lang)} item`}
              tone={activeSectionMeta.tone}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 lg:w-72">
              <SpIcon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
              />
              <input
                type="text"
                value={poQuery}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder={tr('Cari nomor PP, barang, atau PIC', 'Search PR, item, or PIC')}
                className={`w-full pl-9 pr-8 ${SP_TYPO.inputDesktop}`}
              />
              {poQuery && (
                <button
                  type="button"
                  onClick={() => onChangeQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#94A3B8]"
                >
                  <SpIcon name="x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label={tr('Filter prioritas', 'Filter priority')}
              className={`min-w-[155px] ${SP_TYPO.selectDesktop}`}
            >
              <option value="ALL">{tr('Semua prioritas', 'All priorities')}</option>
              <option value="BREAKDOWN">Breakdown</option>
              <option value="URGENT">Urgent</option>
              <option value="NORMAL">Normal</option>
            </select>
          </div>
        </div>

        {loading && visiblePo.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="row" count={6} />
          </div>
        ) : visiblePo.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={tr('Tidak ada antrean pada filter ini', 'No procurement items in this filter')}
              description={tr(
                'Coba ubah status filter atau kata kunci pencarian.',
                'Try switching status filter or search keywords.'
              )}
            />
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className={`border-b border-[#E2E8F0] bg-[#F8FAFC] ${SP_TYPO.tableHead}`}>
                  <th className="px-5 py-3">{tr('Barang & No. PP', 'Item & PR No.')}</th>
                  <th className="w-[105px] px-3 py-3 text-right">{tr('Jumlah', 'Qty')}</th>
                  <th className="w-[150px] px-3 py-3">{tr('Mesin', 'Equipment')}</th>
                  <th className="w-[115px] px-3 py-3">{tr('Prioritas', 'Priority')}</th>
                  <th className="hidden w-[145px] px-3 py-3 xl:table-cell">{tr('Status / ETA', 'Status / ETA')}</th>
                  <th className="w-[180px] px-5 py-3 text-right">{tr('Aksi', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {visiblePo.map((po) => {
                  const st = poStatusPresentation(po.current_status, tr);
                  const isUrgent =
                    String(po.urgency || '').toUpperCase() === 'URGENT' ||
                    String(po.urgency || '').toUpperCase() === 'BREAKDOWN';
                  const overdue = isEtaOverdue(po, todayIso);
                  const canReceive =
                    allowInv &&
                    po.qty_remaining > 0 &&
                    (po.current_status === 'In Order' || po.current_status === 'Partial Received');
                  const isBelumPo =
                    po.current_status === 'Siap Dibuat PO' || po.current_status === 'PO Diajukan Direksi';

                  return (
                    <tr key={po.id_monitoring} className="transition hover:bg-[#F8FAFC]">
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailPo(po)}
                          className="group flex items-start gap-2.5 text-left"
                        >
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] group-hover:border-[#7DD3FC] group-hover:text-[#0284C7]">
                            <SpIcon name="box" className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className={`line-clamp-2 max-w-[330px] group-hover:text-[#0284C7] ${SP_TYPO.partName}`}>
                              {po.description}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[#64748B]">
                              <span className="font-mono font-medium">{po.pp_no}</span>
                              {po.po_no && (
                                <span className="rounded bg-sky-50 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-[#0369A1]">
                                  {po.po_no}
                                </span>
                              )}
                              {po.no_spk && (
                                <span className="rounded bg-rose-50 px-1.5 py-0.2 text-[11px] font-bold text-[#DC2626]">
                                  SPK #{po.no_spk}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <p className="text-[13.5px] font-bold text-[#0F172A]">
                          {fmtNum(po.qty_ordered, lang)}{' '}
                          <span className="font-normal text-[#64748B]">{po.unit}</span>
                        </p>
                        {po.qty_received > 0 && po.qty_remaining > 0 && (
                          <p className="text-[11px] font-semibold text-[#6D28D9]">
                            {tr('Sisa', 'Rem')} {fmtNum(po.qty_remaining, lang)}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3 text-[13.5px] font-medium text-[#334155]">
                        <span className="block max-w-[145px] truncate">{po.equipment || 'GENERAL'}</span>
                      </td>

                      <td className="px-3 py-3">
                        <StatusPill
                          label={po.urgency || 'Normal'}
                          tone={isUrgent ? 'red' : 'amber'}
                        />
                      </td>

                      <td className="hidden px-3 py-3 xl:table-cell">
                        <StatusPill label={st.label} tone={st.tone} />
                        {po.eta_date && (
                          <p
                            className={`mt-0.5 text-[11.5px] tabular-nums ${
                              overdue ? 'font-bold text-[#DC2626]' : 'text-[#64748B]'
                            }`}
                          >
                            ETA {fmtShortDate(po.eta_date, lang)}
                            {overdue ? ` · ${tr('Terlambat', 'Overdue')}` : ''}
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canReceive && (
                            <button
                              type="button"
                              onClick={() => onReceivePo(po)}
                              className="inline-flex h-8 items-center rounded-lg bg-[#059669] px-2.5 text-[12px] font-semibold text-white transition hover:bg-emerald-700"
                            >
                              {tr('Terima IN', 'Receive')}
                            </button>
                          )}
                          {allowManagePo ? (
                            <button
                              type="button"
                              onClick={() => onEditPo(po)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#7DD3FC] bg-white px-3 text-[12.5px] font-semibold text-[#0284C7] transition hover:bg-[#F0F9FF]"
                            >
                              <span>{isBelumPo ? tr('Isi PO', 'Set PO') : tr('Update PO', 'Update PO')}</span>
                              <SpIcon name="chevronRight" className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailPo(po)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12.5px] font-semibold text-[#334155] hover:bg-slate-50"
                            >
                              <span>{tr('Detail', 'Detail')}</span>
                            </button>
                          )}
                        </div>
                      </td>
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
          unitLabel="item"
          onPageChange={onPageChange}
        />
      </div>

      {/* ===================================================================== */}
      {/* MOBILE PURCHASING VIEW (< 768px)                                      */}
      {/* ===================================================================== */}
      <div className="space-y-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <h1 className={SP_TYPO.pageTitleMobile}>Purchasing</h1>
          <button
            type="button"
            disabled={exporting}
            onClick={onExportExcel}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-[13px] font-semibold text-[#059669]"
          >
            <SpIcon name="excel" className="h-4 w-4" />
            <span>{exporting ? '...' : 'Excel'}</span>
          </button>
        </div>

        {/* Status Selector Pill */}
        <button
          type="button"
          onClick={() => setMobileStatusSheetOpen(true)}
          className="flex h-12 w-full items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50/75 px-4 text-left shadow-2xs"
        >
          <span className="inline-flex items-center gap-2 text-[14.5px] font-bold text-[#92400E]">
            <SpIcon name="cart" className="h-5 w-5 text-[#D97706]" />
            <span>
              {activeSectionMeta.title.replace(/^Antrean /, '')} · {fmtNum(activeSectionMeta.count, lang)} item
            </span>
          </span>
          <SpIcon name="chevronDown" className="h-4 w-4 text-[#92400E]" />
        </button>

        {/* Search + Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <SpIcon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
            />
            <input
              type="text"
              value={poQuery}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder={tr('Cari barang atau PP', 'Search item or PR')}
              className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[15px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileFilterSheetOpen(true)}
            aria-label={tr('Filter prioritas', 'Filter priority')}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              priorityFilter !== 'ALL'
                ? 'border-[#0284C7] bg-[#F0F9FF] text-[#0369A1]'
                : 'border-[#CBD5E1] bg-white text-[#475569]'
            }`}
          >
            <SpIcon name="filter" className="h-5 w-5" />
          </button>
        </div>

        {loading && visiblePo.length === 0 ? (
          <LoadingSkeleton variant="card" count={4} />
        ) : visiblePo.length === 0 ? (
          <EmptyState title={tr('Tidak ada data pengadaan', 'No procurement items found')} />
        ) : (
          <div className={`space-y-2.5 transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {visiblePo.map((po) => {
              const isOpen = activeExpandedMobile === po.id_monitoring;
              const isUrgent =
                String(po.urgency || '').toUpperCase() === 'URGENT' ||
                String(po.urgency || '').toUpperCase() === 'BREAKDOWN';
              return (
                <div
                  key={po.id_monitoring}
                  className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedMobileId(isOpen ? -1 : po.id_monitoring)}
                    className="flex w-full items-start justify-between gap-2.5 p-3.5 text-left"
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                      <SpIcon name="box" className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[14.5px] font-bold text-[#0F172A]">
                        {po.description}
                      </p>
                      <p className="mt-0.5 font-mono text-[12px] text-[#64748B]">{po.pp_no}</p>
                      {!isOpen && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[#475569]">
                          <span className="font-semibold tabular-nums">
                            {fmtNum(po.qty_ordered, lang)} {po.unit}
                          </span>
                          <span>· {po.equipment || 'GENERAL'}</span>
                          {isUrgent && <StatusPill label={po.urgency} tone="red" />}
                        </div>
                      )}
                    </div>
                    <SpIcon
                      name={isOpen ? 'chevronDown' : 'chevronRight'}
                      className="mt-1 h-4 w-4 shrink-0 text-[#94A3B8]"
                    />
                  </button>

                  {isOpen && (
                    <div className="space-y-3 border-t border-[#EEF2F6] bg-[#FAFCFE] px-3.5 py-3 text-[13px]">
                      <div className="grid grid-cols-[90px_1fr] gap-y-1.5">
                        <span className="text-[#64748B]">{tr('Jumlah', 'Quantity')}</span>
                        <span className="font-bold tabular-nums text-[#0F172A]">
                          : {fmtNum(po.qty_ordered, lang)} {po.unit}
                        </span>
                        <span className="text-[#64748B]">{tr('Mesin', 'Machine')}</span>
                        <span className="font-medium text-[#0F172A]">: {po.equipment || 'GENERAL'}</span>
                        <span className="text-[#64748B]">{tr('Prioritas', 'Priority')}</span>
                        <span className="flex items-center gap-1">
                          : <StatusPill label={po.urgency || 'Normal'} tone={isUrgent ? 'red' : 'amber'} />
                        </span>
                        <span className="text-[#64748B]">PIC</span>
                        <span className="font-medium text-[#334155]">: {po.pic_purchasing || 'Purchasing'}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailPo(po)}
                        className="flex h-11 w-full items-center justify-center rounded-xl bg-[#0284C7] text-[14px] font-bold text-white"
                      >
                        {tr('Lihat detail', 'View details')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            <div className={SP_TYPO.card}>
              <PaginationBar
                page={page}
                totalPages={totalPages}
                unitLabel="item"
                onPageChange={onPageChange}
              />
            </div>
          </div>
        )}
      </div>

      {/* MOBILE STATUS BOTTOM SHEET */}
      <BottomSheet
        open={mobileStatusSheetOpen}
        onClose={() => setMobileStatusSheetOpen(false)}
        title={tr('Pilih Status Purchasing', 'Select Purchasing Status')}
      >
        <div className="space-y-1.5 pb-4">
          {statusOptions.map((opt) => {
            const active = normalizedFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  onChangeFilterStatus(opt.key);
                  setMobileStatusSheetOpen(false);
                }}
                className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left ${
                  active
                    ? 'border-[#0284C7] bg-[#F0F9FF] text-[#0369A1]'
                    : 'border-[#E2E8F0] bg-white text-[#0F172A]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 text-[14px] font-bold">
                  <SpIcon name={opt.icon} className="h-4.5 w-4.5" />
                  <span>{opt.label}</span>
                </span>
                <StatusPill label={fmtNum(opt.count, lang)} tone={opt.tone} />
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* MOBILE PRIORITY FILTER SHEET */}
      <BottomSheet
        open={mobileFilterSheetOpen}
        onClose={() => setMobileFilterSheetOpen(false)}
        title={tr('Filter Prioritas', 'Filter Priority')}
      >
        <div className="space-y-2 pb-4">
          {[
            { key: 'ALL', label: tr('Semua prioritas', 'All priorities') },
            { key: 'BREAKDOWN', label: 'Breakdown' },
            { key: 'URGENT', label: 'Urgent' },
            { key: 'NORMAL', label: 'Normal' },
          ].map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                setPriorityFilter(p.key);
                setMobileFilterSheetOpen(false);
              }}
              className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-4 text-[14px] font-semibold ${
                priorityFilter === p.key
                  ? 'border-[#0284C7] bg-[#F0F9FF] text-[#0369A1]'
                  : 'border-[#E2E8F0] bg-white text-[#0F172A]'
              }`}
            >
              <span>{p.label}</span>
              {priorityFilter === p.key && <SpIcon name="checkCircle" className="h-4 w-4" />}
            </button>
          ))}
        </div>
      </BottomSheet>

      {/* PROCUREMENT DETAIL DRAWER */}
      <ModalDrawer
        open={Boolean(detailPo)}
        onClose={() => setDetailPo(null)}
        mode="drawer"
        title={detailPo?.description || ''}
        subtitle={detailPo ? `${detailPo.item_id} · PP ${detailPo.pp_no}` : undefined}
        footer={
          detailPo ? (
            <>
              {allowInv &&
                detailPo.qty_remaining > 0 &&
                (detailPo.current_status === 'In Order' || detailPo.current_status === 'Partial Received') && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailPo;
                      setDetailPo(null);
                      onReceivePo(target);
                    }}
                    className={SP_TYPO.btnOutlineGreen}
                  >
                    {tr('Terima Barang (IN)', 'Receive Goods (IN)')}
                  </button>
                )}
              {allowManagePo && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailPo;
                    setDetailPo(null);
                    onEditPo(target);
                  }}
                  className={SP_TYPO.btnPrimary}
                >
                  {detailPo.po_no ? tr('Update PO', 'Update PO') : tr('Isi PO', 'Set PO')}
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {detailPo && (() => {
          const st = poStatusPresentation(detailPo.current_status, tr);
          const overdue = isEtaOverdue(detailPo, todayIso);
          const pct =
            detailPo.qty_ordered > 0
              ? Math.min(100, Math.round((detailPo.qty_received / detailPo.qty_ordered) * 100))
              : 0;
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusPill label={st.label} tone={st.tone} />
                {detailPo.no_spk && <StatusPill label={`SPK #${detailPo.no_spk}`} tone="red" />}
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFCFE] p-3.5">
                <ApprovalTimeline steps={buildProcurementTimeline(detailPo, tr)} orientation="vertical" />
              </div>

              {/* Progress Penerimaan */}
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] p-3.5">
                <div className="flex items-center justify-between text-[13px] font-semibold">
                  <span className="text-[#334155]">{tr('Penerimaan Gudang', 'Warehouse Receipt')}</span>
                  <span className="tabular-nums text-[#0F172A]">{pct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#059669]" style={{ width: `${pct}%` }} />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[12px] tabular-nums">
                  <div>
                    <p className="text-[#64748B]">{tr('Dipesan', 'Ordered')}</p>
                    <p className="font-bold text-[#0F172A]">{fmtNum(detailPo.qty_ordered, lang)} {detailPo.unit}</p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">{tr('Diterima', 'Received')}</p>
                    <p className="font-bold text-[#059669]">{fmtNum(detailPo.qty_received, lang)} {detailPo.unit}</p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">{tr('Sisa', 'Remaining')}</p>
                    <p className="font-bold text-[#D97706]">{fmtNum(detailPo.qty_remaining, lang)} {detailPo.unit}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] p-3.5 text-[13px]">
                <div>
                  <p className="text-[11.5px] text-[#64748B]">No. PO</p>
                  <p className="font-mono font-bold text-[#0F172A]">{detailPo.po_no || '—'}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[#64748B]">Supplier</p>
                  <p className="font-semibold text-[#0F172A]">{detailPo.supplier || '—'}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[#64748B]">{tr('Tanggal PO', 'PO Date')}</p>
                  <p className="font-medium tabular-nums text-[#334155]">{fmtShortDate(detailPo.po_date, lang)}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[#64748B]">ETA</p>
                  <p className={`font-semibold tabular-nums ${overdue ? 'text-[#DC2626]' : 'text-[#334155]'}`}>
                    {fmtShortDate(detailPo.eta_date, lang)}
                    {overdue ? ` (${tr('Terlambat', 'Overdue')})` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[#64748B]">{tr('Mesin', 'Equipment')}</p>
                  <p className="font-medium text-[#334155]">{detailPo.equipment || 'GENERAL'}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[#64748B]">PIC Purchasing</p>
                  <p className="font-medium text-[#334155]">{detailPo.pic_purchasing || '—'}</p>
                </div>
                {detailPo.remark && (
                  <div className="col-span-2">
                    <p className="text-[11.5px] text-[#64748B]">{tr('Catatan', 'Notes')}</p>
                    <p className="text-[#334155]">{detailPo.remark}</p>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </ModalDrawer>
    </div>
  );
}