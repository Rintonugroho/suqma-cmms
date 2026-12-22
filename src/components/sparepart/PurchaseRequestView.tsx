'use client';

import { useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ConfirmDialog, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  ApprovalTimeline,
  fmtDateTimeWib,
  fmtMonthYear,
  fmtNum,
  fmtShortDate,
  PaginationBar,
  SP_TYPO,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type PillTone,
  type PrRow,
  type TimelineStep,
} from '@/components/sparepart/SparepartUiKit';

export interface PurchaseRequestViewProps {
  prList: PrRow[];
  prCounts: Record<string, number>;
  loading: boolean;
  busy: boolean;
  prQuery: string;
  onChangeQuery: (q: string) => void;
  prFilterStatus: string;
  onChangeFilterStatus: (st: string) => void;
  prMonthFilter?: string;
  onChangeMonthFilter?: (m: string) => void;
  prPriorityFilter?: string;
  onChangePriorityFilter?: (p: string) => void;
  prMonthOptions?: string[];
  page: number;
  totalPages: number;
  onPageChange: (p: number) => void;
  isPurchasingRole: boolean;
  allowCreatePr: boolean;
  allowCheckPr: boolean;
  allowApprovePr: boolean;
  onOpenNewPr: () => void;
  onOpenScanner: () => void;
  onExecutePrAction: (
    action: 'CHECK_MGR' | 'APPROVE_PM' | 'REJECT' | 'RESUBMIT',
    target: { id_pp?: number; pp_no?: string; expected_ids?: number[] },
    rejectionReason?: string
  ) => Promise<void>;
}

function itemStatusMeta(status: string, tr: (id: string, en: string) => string): { label: string; tone: PillTone } {
  switch (status) {
    case 'MENUNGGU_CHECK_MGR':
      return { label: tr('Perlu Diperiksa', 'Pending Review'), tone: 'amber' };
    case 'MENUNGGU_APPROVE_PM':
      return { label: tr('Menunggu Plant Mgr', 'Pending Plant Mgr'), tone: 'blue' };
    case 'APPROVED_PLANT_MGR':
      return { label: tr('Disetujui', 'Approved'), tone: 'green' };
    case 'REJECTED':
      return { label: tr('Perlu Revisi', 'Revision Needed'), tone: 'red' };
    default:
      return { label: status || '—', tone: 'slate' };
  }
}

function urgencyTone(urgency: string): PillTone {
  const u = String(urgency || '').toUpperCase();
  if (u === 'BREAKDOWN' || u === 'URGENT') return 'red';
  return 'amber';
}

function buildPrTimeline(items: PrRow[], tr: (id: string, en: string) => string): {
  steps: TimelineStep[];
  bannerTone: 'blue' | 'amber' | 'green' | 'red';
  bannerText: string;
} {
  const head = items[0];
  const total = items.length;
  const waitingMgr = items.filter((i) => i.approval_status === 'MENUNGGU_CHECK_MGR').length;
  const waitingPm = items.filter((i) => i.approval_status === 'MENUNGGU_APPROVE_PM').length;
  const approved = items.filter((i) => i.approval_status === 'APPROVED_PLANT_MGR').length;
  const rejected = items.filter((i) => i.approval_status === 'REJECTED').length;
  const hasPo = items.some((i) => Boolean(i.po_no) || (i.po_status && i.po_status !== 'Siap Dibuat PO'));

  const checkedActor = items.find((i) => i.checked_by)?.checked_by || null;
  const approvedActor = items.find((i) => i.approved_by)?.approved_by || null;
  const allRejected = rejected === total;
  const allApproved = approved === total;

  const step1: TimelineStep = {
    key: 'submitted',
    label: tr('Diajukan', 'Submitted'),
    actor: head.created_by,
    state: 'done',
  };

  let step2State: TimelineStep['state'] = 'pending';
  if (allRejected && !checkedActor) step2State = 'rejected';
  else if (waitingMgr > 0) step2State = 'active';
  else if (checkedActor || waitingPm > 0 || approved > 0) step2State = 'done';

  const step2: TimelineStep = {
    key: 'checked',
    label: tr('Diperiksa', 'Reviewed'),
    actor: checkedActor,
    state: step2State,
  };

  let step3State: TimelineStep['state'] = 'pending';
  if (allRejected && checkedActor) step3State = 'rejected';
  else if (allApproved) step3State = 'done';
  else if (waitingPm > 0) step3State = 'active';
  else if (approved > 0 && rejected > 0) step3State = 'revision';

  const step3: TimelineStep = {
    key: 'approved',
    label: tr('Plant Manager', 'Plant Manager'),
    actor: approvedActor,
    state: step3State,
  };

  const step4: TimelineStep = {
    key: 'purchasing',
    label: 'Purchasing',
    actor: hasPo ? items.find((i) => i.po_no)?.po_no || tr('Diproses', 'In Progress') : null,
    state: allApproved ? (hasPo ? 'done' : 'active') : approved > 0 ? 'active' : 'pending',
  };

  let bannerTone: 'blue' | 'amber' | 'green' | 'red' = 'blue';
  let bannerText = '';

  if (allRejected) {
    bannerTone = 'red';
    bannerText = tr(
      `${rejected} item ditolak / perlu revisi sebelum diajukan ulang`,
      `${rejected} items rejected / require revision before resubmission`
    );
  } else if (waitingMgr > 0) {
    bannerTone = 'amber';
    bannerText = tr(
      `${waitingMgr} dari ${total} item menunggu pemeriksaan Manager Maintenance`,
      `${waitingMgr} of ${total} items pending Maintenance Manager review`
    );
  } else if (waitingPm > 0) {
    bannerTone = 'blue';
    bannerText = tr(
      `${waitingPm} item menunggu persetujuan Plant Manager`,
      `${waitingPm} items pending Plant Manager approval`
    );
  } else if (allApproved) {
    bannerTone = 'green';
    bannerText = hasPo
      ? tr('Seluruh item telah disetujui dan sedang diproses Purchasing', 'All items approved and processed by Purchasing')
      : tr('Seluruh item disetujui Plant Manager — masuk antrean Purchasing', 'All items approved by Plant Manager — queued for Purchasing');
  } else if (approved > 0) {
    bannerTone = 'amber';
    bannerText = tr(
      `Disetujui sebagian (${approved} dari ${total} item disetujui, ${rejected} perlu revisi)`,
      `Partially approved (${approved} of ${total} approved, ${rejected} need revision)`
    );
  }

  return { steps: [step1, step2, step3, step4], bannerTone, bannerText };
}

export default function PurchaseRequestView(props: PurchaseRequestViewProps) {
  const { lang, tr } = useAppPreferences();
  const {
    prList,
    prCounts,
    loading,
    busy,
    prQuery,
    onChangeQuery,
    prFilterStatus,
    onChangeFilterStatus,
    prMonthFilter,
    onChangeMonthFilter,
    prPriorityFilter,
    onChangePriorityFilter,
    prMonthOptions,
    page,
    totalPages,
    onPageChange,
    isPurchasingRole,
    allowCreatePr,
    allowCheckPr,
    allowApprovePr,
    onOpenNewPr,
    onOpenScanner,
    onExecutePrAction,
  } = props;

  const [localMonthFilter, setLocalMonthFilter] = useState('ALL');
  const [localPriorityFilter, setLocalPriorityFilter] = useState('ALL');
  const monthFilter = prMonthFilter ?? localMonthFilter;
  const setMonthFilter = onChangeMonthFilter ?? setLocalMonthFilter;
  const priorityFilter = prPriorityFilter ?? localPriorityFilter;
  const setPriorityFilter = onChangePriorityFilter ?? setLocalPriorityFilter;
  const [collapsedDocs, setCollapsedDocs] = useState<Record<string, boolean>>({});
  const [mobileDetailPpNo, setMobileDetailPpNo] = useState<string | null>(null);
  const [expandedMobileItemId, setExpandedMobileItemId] = useState<number | null>(null);

  // Clean dialogs (replacing window.confirm & window.prompt)
  const [confirmApprove, setConfirmApprove] = useState<{
    action: 'CHECK_MGR' | 'APPROVE_PM' | 'RESUBMIT';
    target: { id_pp?: number; pp_no?: string; expected_ids?: number[] };
    title: string;
    message: string;
    confirmLabel: string;
  } | null>(null);

  const [docReviewModal, setDocReviewModal] = useState<{
    action: 'CHECK_MGR' | 'APPROVE_PM';
    ppNo: string;
    visibleIds: number[];
    loading: boolean;
    error: string | null;
    allItems: PrRow[];
  } | null>(null);

  async function openDocApprovalReview(action: 'CHECK_MGR' | 'APPROVE_PM', ppNo: string, visibleItems: PrRow[]) {
    const visibleIds = visibleItems.map((it) => it.id_pp);
    setDocReviewModal({ action, ppNo, visibleIds, loading: true, error: null, allItems: [] });
    try {
      const res = await fetch(`/api/sparepart/pr?pp_no=${encodeURIComponent(ppNo)}`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(d.data)) {
        setDocReviewModal((prev) =>
          prev && prev.ppNo === ppNo
            ? {
                ...prev,
                loading: false,
                error: d.error || tr("Gagal memuat seluruh item dokumen PP.", "Failed to load full PR document items."),
              }
            : prev
        );
        return;
      }
      setDocReviewModal((prev) =>
        prev && prev.ppNo === ppNo
          ? { ...prev, loading: false, error: null, allItems: d.data as PrRow[] }
          : prev
      );
    } catch {
      setDocReviewModal((prev) =>
        prev && prev.ppNo === ppNo
          ? {
              ...prev,
              loading: false,
              error: tr("Koneksi gagal saat memuat seluruh item dokumen PP.", "Network error loading full PR document."),
            }
          : prev
      );
    }
  }

  const [rejectDialog, setRejectDialog] = useState<{
    target: { id_pp?: number; pp_no?: string };
    label: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const monthOptions = useMemo(() => {
    const set = new Set<string>(prMonthOptions || []);
    for (const row of prList) {
      const ym = String(row.pp_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [prList, prMonthOptions]);

  const prGroups = useMemo(() => {
    const map = new Map<string, PrRow[]>();
    for (const row of prList) {
      if (monthFilter !== 'ALL' && !String(row.pp_date || '').startsWith(monthFilter)) continue;
      if (priorityFilter !== 'ALL' && String(row.urgency || '').toUpperCase() !== priorityFilter) continue;
      const arr = map.get(row.pp_no) || [];
      arr.push(row);
      map.set(row.pp_no, arr);
    }
    return Array.from(map.entries());
  }, [prList, monthFilter, priorityFilter]);

  const mobileDetailGroup = useMemo(() => {
    if (!mobileDetailPpNo) return null;
    return prGroups.find(([no]) => no === mobileDetailPpNo) || null;
  }, [prGroups, mobileDetailPpNo]);

  const statusTabs = useMemo(() => {
    if (isPurchasingRole) {
      return [
        {
          key: 'APPROVED_PLANT_MGR',
          label: tr('Disetujui Plant Manager', 'Approved by Plant Manager'),
          count: prCounts.approved_plant_mgr ?? 0,
        },
      ];
    }
    return [
      { key: 'ALL', label: tr('Semua PP', 'All PRs'), count: undefined },
      { key: 'MENUNGGU_CHECK_MGR', label: tr('Perlu diperiksa', 'Needs Review'), count: prCounts.menunggu_check_mgr ?? 0 },
      { key: 'MENUNGGU_APPROVE_PM', label: tr('Menunggu Plant Manager', 'Pending Plant Manager'), count: prCounts.menunggu_approve_pm ?? 0 },
      { key: 'APPROVED_PLANT_MGR', label: tr('Disetujui', 'Approved'), count: prCounts.approved_plant_mgr ?? 0 },
      { key: 'REJECTED', label: tr('Perlu Revisi', 'Needs Revision'), count: prCounts.rejected ?? 0 },
    ];
  }, [isPurchasingRole, prCounts, tr]);

  const bannerClsMap = {
    blue: 'border-[#BAE6FD] bg-[#EFF6FF] text-[#0369A1] dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    amber: 'border-amber-200 bg-amber-50 text-[#92400E] dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    green: 'border-emerald-200 bg-emerald-50 text-[#047857] dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    red: 'border-rose-200 bg-rose-50 text-[#B91C1C] dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  };

  return (
    <div className="space-y-4">
      {/* DESKTOP HEADER */}
      <div className="hidden md:block">
        <SparepartPageHeader
          title={tr('Purchase Request (PP)', 'Purchase Request (PR)')}
          actions={
            <>
              {allowCreatePr && (
                <>
                  <button type="button" onClick={onOpenScanner} className={SP_TYPO.btnSecondary}>
                    <SpIcon name="qr" className="h-4 w-4 text-[#0284C7]" />
                    <span>{tr('Scan ke Draft PP', 'Scan to PR Draft')}</span>
                  </button>
                  <button type="button" onClick={onOpenNewPr} className={SP_TYPO.btnPrimary}>
                    <SpIcon name="plus" className="h-4 w-4" />
                    <span>{tr('Ajukan PP', 'Create PR')}</span>
                  </button>
                </>
              )}
            </>
          }
        />
      </div>

      {/* MOBILE HEADER */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <h1 className={SP_TYPO.pageTitleMobile}>{tr('Purchase Request', 'Purchase Request')}</h1>
        {allowCreatePr && (
          <button
            type="button"
            onClick={onOpenNewPr}
            className="inline-flex h-10 items-center gap-1 rounded-xl bg-[#0284C7] px-3.5 text-[13.5px] font-semibold text-white"
          >
            <SpIcon name="plus" className="h-4 w-4" />
            <span>{tr('Ajukan PP', 'New PR')}</span>
          </button>
        )}
      </div>

      {/* STATUS UNDERLINE TABS */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0]">
        {statusTabs.map((t) => {
          const active = prFilterStatus === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => onChangeFilterStatus(t.key)}
              className={`relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap px-3.5 py-2.5 text-[13.5px] transition ${
                active
                  ? 'font-bold text-[#0284C7]'
                  : 'font-medium text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.count === 'number' && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    active
                      ? 'bg-[#E0F2FE] text-[#0369A1]'
                      : 'bg-slate-100 text-[#64748B]'
                  }`}
                >
                  {t.count} {t.key === 'MENUNGGU_APPROVE_PM' || t.key === 'MENUNGGU_CHECK_MGR' ? 'item' : ''}
                </span>
              )}
              {active && <span className="absolute inset-x-1 bottom-0 h-[2.5px] rounded-full bg-[#0284C7]" />}
            </button>
          );
        })}
      </div>

      {/* SEARCH & FILTER BAR */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1">
          <SpIcon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
          />
          <input
            type="text"
            value={prQuery}
            onChange={(e) => onChangeQuery(e.target.value)}
            placeholder={tr('Cari nomor PP, barang, mesin, atau requester', 'Search PR number, item, machine, or requester')}
            className={`w-full pl-9 pr-8 ${SP_TYPO.inputDesktop}`}
          />
          {prQuery && (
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

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          aria-label={tr('Prioritas', 'Priority')}
          className={`min-w-[140px] ${SP_TYPO.selectDesktop}`}
        >
          <option value="ALL">{tr('Semua prioritas', 'All priorities')}</option>
          <option value="BREAKDOWN">Breakdown</option>
          <option value="URGENT">Urgent</option>
          <option value="NORMAL">Normal</option>
        </select>
      </div>

      {/* CONTENT */}
      {loading && prGroups.length === 0 ? (
        <LoadingSkeleton variant="card" count={3} />
      ) : prGroups.length === 0 ? (
        <EmptyState
          title={tr('Tidak ada dokumen Purchase Request', 'No Purchase Request documents found')}
          description={tr(
            'Belum ada dokumen PP pada status atau filter pencarian yang dipilih.',
            'No PR documents match the current status or search filter.'
          )}
        />
      ) : (
        <>
          {/* DESKTOP EXPANDABLE DOCUMENT CARDS */}
          <div className={`hidden space-y-4 transition-opacity duration-150 md:block ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {prGroups.map(([ppNo, items]) => {
              const head = items[0];
              const isCollapsed = Boolean(collapsedDocs[ppNo]);
              const hasWaitingMgr = items.some((i) => i.approval_status === 'MENUNGGU_CHECK_MGR');
              const hasWaitingPm = items.some((i) => i.approval_status === 'MENUNGGU_APPROVE_PM');
              const canPrintDoc = items.some((i) => i.approval_status !== 'REJECTED');
              const highestUrgency = items.some((i) => String(i.urgency).toUpperCase() === 'BREAKDOWN')
                ? 'Breakdown'
                : items.some((i) => String(i.urgency).toUpperCase() === 'URGENT')
                  ? 'Urgent'
                  : head.urgency || 'Normal';
              const { steps, bannerTone, bannerText } = buildPrTimeline(items, tr);

              return (
                <div key={ppNo} className={`overflow-hidden ${SP_TYPO.card}`}>
                  {/* Document Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedDocs((prev) => ({ ...prev, [ppNo]: !prev[ppNo] }))
                          }
                          className="inline-flex items-center gap-1.5 text-left hover:text-[#0284C7]"
                        >
                          <SpIcon
                            name={isCollapsed ? 'chevronRight' : 'chevronDown'}
                            className="h-4 w-4 text-[#64748B]"
                          />
                          <span className="text-[19px] font-black tracking-tight tabular-nums text-[#0F172A]">
                            {ppNo}
                          </span>
                        </button>
                        {head.no_spk && (
                          <StatusPill label={`SPK #${head.no_spk}`} tone="blue" />
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#64748B]">
                        <span className="font-medium text-[#334155]">{head.created_by}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {items.length} {tr('item', 'items')}
                        </span>
                        <StatusPill label={highestUrgency} tone={urgencyTone(highestUrgency)} />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-1 text-[13px] font-medium tabular-nums text-[#64748B]">
                        {fmtShortDate(head.pp_date, lang)}
                      </span>

                      {allowCheckPr && hasWaitingMgr && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void openDocApprovalReview('CHECK_MGR', ppNo, items)}
                          className={SP_TYPO.btnPrimary}
                        >
                          <SpIcon name="checkCircle" className="h-4 w-4" />
                          <span>{tr('Periksa Semua', 'Check All')}</span>
                        </button>
                      )}

                      {allowApprovePr && hasWaitingPm && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void openDocApprovalReview('APPROVE_PM', ppNo, items)}
                          className="inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] bg-[#059669] px-3.5 text-[13.5px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <SpIcon name="checkCircle" className="h-4 w-4" />
                          <span>{tr('Setujui Semua', 'Approve All')}</span>
                        </button>
                      )}

                      {canPrintDoc && (
                        <a
                          href={`/api/sparepart/pr/print?pp_no=${encodeURIComponent(ppNo)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={SP_TYPO.btnSecondary}
                        >
                          <SpIcon name="printer" className="h-4 w-4 text-[#475569]" />
                          <span>{tr('Cetak PP', 'Print PR')}</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Horizontal Approval Timeline */}
                  <div className="px-6 py-3">
                    <ApprovalTimeline steps={steps} orientation="horizontal" />
                  </div>

                  {/* Contextual Status Banner */}
                  {bannerText && (
                    <div className="px-5 pb-3">
                      <div
                        className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-semibold ${bannerClsMap[bannerTone]}`}
                      >
                        <SpIcon name="info" className="h-4 w-4 shrink-0" />
                        <span>{bannerText}</span>
                      </div>
                    </div>
                  )}

                  {/* Expandable Item Table */}
                  {!isCollapsed && (
                    <div className="border-t border-[#E2E8F0] px-5 pb-4 pt-3">
                      <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                        <table className="w-full min-w-[700px] border-collapse text-left">
                          <thead>
                            <tr className={`border-b border-[#E2E8F0] bg-[#F8FAFC] ${SP_TYPO.tableHead}`}>
                              <th className="px-4 py-2.5">{tr('Nama barang', 'Item name')}</th>
                              <th className="w-[180px] px-3 py-2.5">{tr('Mesin', 'Equipment')}</th>
                              <th className="w-[85px] px-3 py-2.5 text-center">{tr('Stok', 'Stock')}</th>
                              <th className="w-[110px] px-3 py-2.5 text-right">{tr('Diminta', 'Requested')}</th>
                              <th className="w-[145px] px-3 py-2.5">{tr('Status', 'Status')}</th>
                              {(allowCheckPr || allowApprovePr || allowCreatePr) && (
                                <th className="w-[155px] px-4 py-2.5 text-right">{tr('Aksi', 'Action')}</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EEF2F6]">
                            {items.map((it) => {
                              const stMeta = itemStatusMeta(it.approval_status, tr);
                              return (
                                <tr key={it.id_pp} className="hover:bg-[#F8FAFC]">
                                  <td className="px-4 py-2.5">
                                    <p className={SP_TYPO.partName}>{it.description}</p>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#64748B]">
                                      <span className="font-mono font-medium">{it.item_id}</span>
                                      <span>· {it.local_import}</span>
                                      {it.po_no && (
                                        <span className="rounded bg-emerald-50 px-1.5 py-0.2 font-mono font-semibold text-[#059669]">
                                          PO: {it.po_no}
                                        </span>
                                      )}
                                    </div>
                                    {it.rejection_reason && (
                                      <p className="mt-1 text-[12px] font-semibold text-[#DC2626]">
                                        {tr('Catatan revisi', 'Revision note')} ({it.rejected_by}): {it.rejection_reason}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-[13px] text-[#334155]">
                                    <span className="font-medium">{it.equipment || 'GENERAL'}</span>
                                    {it.sub_equipment && (
                                      <span className="block text-[11.5px] text-[#64748B]">{it.sub_equipment}</span>
                                    )}
                                  </td>
                                  <td
                                    className={`px-3 py-2.5 text-center text-[13.5px] font-bold tabular-nums ${
                                      it.current_stock_now <= 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'
                                    }`}
                                  >
                                    {fmtNum(it.current_stock_now, lang)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-[13.5px] font-bold tabular-nums text-[#0F172A]">
                                    {fmtNum(it.qty, lang)}{' '}
                                    <span className="font-normal text-[#64748B]">{it.unit}</span>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusPill label={stMeta.label} tone={stMeta.tone} />
                                  </td>
                                  {(allowCheckPr || allowApprovePr || allowCreatePr) && (
                                    <td className="px-4 py-2.5 text-right">
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        {allowCheckPr && it.approval_status === 'MENUNGGU_CHECK_MGR' && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() =>
                                                void onExecutePrAction('CHECK_MGR', { id_pp: it.id_pp })
                                              }
                                              className="rounded-lg bg-[#0284C7] px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-[#0369A1]"
                                            >
                                              {tr('Periksa', 'Check')}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => {
                                                setRejectReason('');
                                                setRejectDialog({
                                                  target: { id_pp: it.id_pp },
                                                  label: `${it.item_id} — ${it.description}`,
                                                });
                                              }}
                                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[12px] font-semibold text-[#DC2626] hover:bg-rose-100"
                                            >
                                              {tr('Tolak', 'Reject')}
                                            </button>
                                          </>
                                        )}
                                        {allowApprovePr && it.approval_status === 'MENUNGGU_APPROVE_PM' && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() =>
                                                setConfirmApprove({
                                                  action: 'APPROVE_PM',
                                                  target: { id_pp: it.id_pp },
                                                  title: tr('Setujui Item PP', 'Approve PR Item'),
                                                  message: tr(
                                                    `Setujui item ${it.item_id} (${it.description}, ${it.qty} ${it.unit}) untuk masuk antrean Purchasing?`,
                                                    `Approve ${it.item_id} (${it.qty} ${it.unit}) for Purchasing queue?`
                                                  ),
                                                  confirmLabel: tr('Setujui', 'Approve'),
                                                })
                                              }
                                              className="rounded-lg bg-[#059669] px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-emerald-700"
                                            >
                                              {tr('Setujui', 'Approve')}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => {
                                                setRejectReason('');
                                                setRejectDialog({
                                                  target: { id_pp: it.id_pp },
                                                  label: `${it.item_id} — ${it.description}`,
                                                });
                                              }}
                                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[12px] font-semibold text-[#DC2626] hover:bg-rose-100"
                                            >
                                              {tr('Tolak', 'Reject')}
                                            </button>
                                          </>
                                        )}
                                        {allowCreatePr && it.approval_status === 'REJECTED' && (
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                              void onExecutePrAction('RESUBMIT', { id_pp: it.id_pp })
                                            }
                                            className="rounded-lg bg-[#0284C7] px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-[#0369A1]"
                                          >
                                            {tr('Ajukan Ulang', 'Resubmit')}
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* MOBILE COMPACT DOCUMENT LIST (< 768px) */}
          <div className="space-y-2.5 md:hidden">
            {prGroups.map(([ppNo, items]) => {
              const head = items[0];
              const { bannerTone, bannerText } = buildPrTimeline(items, tr);
              const highestUrgency = items.some((i) => String(i.urgency).toUpperCase() === 'BREAKDOWN')
                ? 'Breakdown'
                : items.some((i) => String(i.urgency).toUpperCase() === 'URGENT')
                  ? 'Urgent'
                  : head.urgency || 'Normal';
              return (
                <button
                  key={ppNo}
                  type="button"
                  onClick={() => setMobileDetailPpNo(ppNo)}
                  className="w-full rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left shadow-xs active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[16px] font-extrabold tracking-tight tabular-nums text-[#0F172A]">
                        {ppNo}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-[#64748B]">
                        {head.created_by} · {fmtShortDate(head.pp_date, lang)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StatusPill label={highestUrgency} tone={urgencyTone(highestUrgency)} />
                      <SpIcon name="chevronRight" className="h-4 w-4 text-[#94A3B8]" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EEF2F6] pt-2 text-[12.5px]">
                    <span className="truncate font-medium text-[#334155]">
                      {items.length} {tr('barang', 'items')}
                    </span>
                    <StatusPill
                      label={bannerText.length > 36 ? `${bannerText.slice(0, 34)}…` : bannerText}
                      tone={bannerTone}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className={SP_TYPO.card}>
            <PaginationBar
              page={page}
              totalPages={totalPages}
              unitLabel={tr('item PP', 'PR items')}
              onPageChange={onPageChange}
            />
          </div>
        </>
      )}

      {/* MOBILE DETAIL PP DRAWER (VERTICAL APPROVAL TIMELINE) */}
      <ModalDrawer
        open={Boolean(mobileDetailGroup)}
        onClose={() => {
          setMobileDetailPpNo(null);
          setExpandedMobileItemId(null);
        }}
        mode="drawer"
        title={mobileDetailGroup ? mobileDetailGroup[0] : tr('Detail PP', 'PR Detail')}
        subtitle={
          mobileDetailGroup
            ? `${mobileDetailGroup[1][0].created_by} · ${fmtShortDate(mobileDetailGroup[1][0].pp_date, lang)}`
            : undefined
        }
      >
        {mobileDetailGroup && (() => {
          const [ppNo, items] = mobileDetailGroup;
          const { steps } = buildPrTimeline(items, tr);
          const hasWaitingMgr = items.some((i) => i.approval_status === 'MENUNGGU_CHECK_MGR');
          const hasWaitingPm = items.some((i) => i.approval_status === 'MENUNGGU_APPROVE_PM');
          const canPrintDoc = items.some((i) => i.approval_status !== 'REJECTED');

          return (
            <div className="space-y-4">
              {/* Vertical Approval Timeline */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-[#FAFCFE] p-4">
                <ApprovalTimeline steps={steps} orientation="vertical" />
              </div>

              {/* Daftar Barang */}
              <div className="space-y-2">
                <h3 className="text-[15px] font-bold text-[#0F172A]">
                  {tr('Daftar barang', 'Item list')} ({items.length})
                </h3>
                <div className="divide-y divide-[#EEF2F6] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
                  {items.map((it) => {
                    const stMeta = itemStatusMeta(it.approval_status, tr);
                    const isOpen = expandedMobileItemId === it.id_pp;
                    return (
                      <div key={it.id_pp}>
                        <button
                          type="button"
                          onClick={() => setExpandedMobileItemId(isOpen ? null : it.id_pp)}
                          className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-[#0F172A]">
                              {it.description}
                            </p>
                            <p className="text-[12px] text-[#64748B]">
                              {it.item_id} · {it.equipment || 'GENERAL'}
                            </p>
                          </div>
                          <span className="shrink-0 text-[14px] font-bold tabular-nums text-[#0F172A]">
                            {fmtNum(it.qty, lang)} {it.unit}
                          </span>
                        </button>

                        {isOpen && (
                          <div className="space-y-2.5 border-t border-[#EEF2F6] bg-[#F8FAFC] px-3.5 py-3 text-[12.5px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <StatusPill label={stMeta.label} tone={stMeta.tone} />
                              <span className="tabular-nums text-[#64748B]">
                                {tr('Stok:', 'Stock:')}{' '}
                                <strong className={it.current_stock_now <= 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'}>
                                  {fmtNum(it.current_stock_now, lang)}
                                </strong>
                              </span>
                            </div>
                            {it.remark && <p className="text-[#475569]">{it.remark}</p>}
                            {it.rejection_reason && (
                              <p className="font-semibold text-[#DC2626]">
                                {tr('Alasan revisi:', 'Revision:')} {it.rejection_reason}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2 pt-1">
                              {allowCheckPr && it.approval_status === 'MENUNGGU_CHECK_MGR' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void onExecutePrAction('CHECK_MGR', { id_pp: it.id_pp })}
                                    className="h-10 flex-1 rounded-xl bg-[#0284C7] px-3 text-[13px] font-bold text-white"
                                  >
                                    {tr('Periksa', 'Check')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setRejectReason('');
                                      setRejectDialog({
                                        target: { id_pp: it.id_pp },
                                        label: `${it.item_id} — ${it.description}`,
                                      });
                                    }}
                                    className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-3 text-[13px] font-bold text-[#DC2626]"
                                  >
                                    {tr('Tolak', 'Reject')}
                                  </button>
                                </>
                              )}
                              {allowApprovePr && it.approval_status === 'MENUNGGU_APPROVE_PM' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setConfirmApprove({
                                        action: 'APPROVE_PM',
                                        target: { id_pp: it.id_pp },
                                        title: tr('Setujui Item PP', 'Approve PR Item'),
                                        message: `${it.item_id} — ${it.description} (${it.qty} ${it.unit})`,
                                        confirmLabel: tr('Setujui', 'Approve'),
                                      })
                                    }
                                    className="h-10 flex-1 rounded-xl bg-[#059669] px-3 text-[13px] font-bold text-white"
                                  >
                                    {tr('Setujui', 'Approve')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setRejectReason('');
                                      setRejectDialog({
                                        target: { id_pp: it.id_pp },
                                        label: `${it.item_id} — ${it.description}`,
                                      });
                                    }}
                                    className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-3 text-[13px] font-bold text-[#DC2626]"
                                  >
                                    {tr('Tolak', 'Reject')}
                                  </button>
                                </>
                              )}
                              {allowCreatePr && it.approval_status === 'REJECTED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void onExecutePrAction('RESUBMIT', { id_pp: it.id_pp })}
                                  className="h-10 flex-1 rounded-xl bg-[#0284C7] px-3 text-[13px] font-bold text-white"
                                >
                                  {tr('Ajukan Ulang', 'Resubmit')}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Document-level actions */}
              <div className="space-y-2 pt-1">
                {allowCheckPr && hasWaitingMgr && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openDocApprovalReview('CHECK_MGR', ppNo, items)}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0284C7] text-[14px] font-bold text-white"
                  >
                    <SpIcon name="checkCircle" className="h-4 w-4" />
                    <span>{tr('Periksa Semua (Manager)', 'Check All (Manager)')}</span>
                  </button>
                )}

                {allowApprovePr && hasWaitingPm && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openDocApprovalReview('APPROVE_PM', ppNo, items)}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#059669] text-[14px] font-bold text-white"
                  >
                    <SpIcon name="checkCircle" className="h-4 w-4" />
                    <span>{tr('Setujui Semua (Plant Manager)', 'Approve All (Plant Manager)')}</span>
                  </button>
                )}

                {canPrintDoc && (
                  <a
                    href={`/api/sparepart/pr/print?pp_no=${encodeURIComponent(ppNo)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#CBD5E1] bg-white text-[14px] font-bold text-[#0F172A]"
                  >
                    <SpIcon name="printer" className="h-4 w-4" />
                    <span>{tr('Cetak PP', 'Print PR')}</span>
                  </a>
                )}

                <p className="text-center text-[11.5px] text-[#64748B]">
                  {tr('Dibuat:', 'Created:')} {fmtDateTimeWib(items[0].created_at, lang)}
                </p>
              </div>
            </div>
          );
        })()}
      </ModalDrawer>

      {/* CONFIRM APPROVAL DIALOG */}
      <ConfirmDialog
        open={Boolean(confirmApprove)}
        onClose={() => setConfirmApprove(null)}
        loading={busy}
        title={confirmApprove?.title || ''}
        message={confirmApprove?.message || ''}
        confirmLabel={confirmApprove?.confirmLabel || tr('Konfirmasi', 'Confirm')}
        onConfirm={() => {
          if (!confirmApprove) return;
          const { action, target } = confirmApprove;
          void onExecutePrAction(action, target).then(() => setConfirmApprove(null));
        }}
      />

      {/* FULL DOCUMENT APPROVAL REVIEW MODAL (P0 #5) */}
      {docReviewModal && (() => {
        const targetStatus = docReviewModal.action === 'CHECK_MGR' ? 'MENUNGGU_CHECK_MGR' : 'MENUNGGU_APPROVE_PM';
        const eligibleItems = docReviewModal.allItems.filter((it) => it.approval_status === targetStatus);
        const visibleSet = new Set(docReviewModal.visibleIds);
        const hiddenEligibleCount = eligibleItems.filter((it) => !visibleSet.has(it.id_pp)).length;
        const isApproveAction = docReviewModal.action === "APPROVE_PM";
        return (
          <ModalDrawer
            open={true}
            onClose={() => {
              if (!busy) setDocReviewModal(null);
            }}
            title={
              isApproveAction
                ? tr(`Tinjau & Setujui Dokumen ${docReviewModal.ppNo}`, `Review & Approve ${docReviewModal.ppNo}`)
                : tr(`Tinjau & Periksa Dokumen ${docReviewModal.ppNo}`, `Review & Check ${docReviewModal.ppNo}`)
            }
            subtitle={tr(
              "Seluruh item dalam dokumen ditampilkan sebelum persetujuan dan divalidasi ulang di server.",
              "All items in this PR document are displayed before approval and re-validated on the server."
            )}
            maxWidthClass="max-w-2xl"
            footer={
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDocReviewModal(null)}
                  className={SP_TYPO.btnSecondary}
                >
                  {tr('Batal', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy || docReviewModal.loading || Boolean(docReviewModal.error) || eligibleItems.length === 0}
                  onClick={() => {
                    const expected_ids = eligibleItems.map((it) => it.id_pp);
                    void onExecutePrAction(docReviewModal.action, {
                      pp_no: docReviewModal.ppNo,
                      expected_ids,
                    }).then(() => setDocReviewModal(null));
                  }}
                  className={
                    isApproveAction
                      ? "inline-flex h-10 items-center justify-center gap-1.5 rounded-[9px] bg-[#059669] px-4 text-[13.5px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      : SP_TYPO.btnPrimary
                  }
                >
                  <SpIcon name="checkCircle" className="h-4 w-4" />
                  <span>
                    {isApproveAction
                      ? tr(`Setujui ${eligibleItems.length} Item`, `Approve ${eligibleItems.length} Items`)
                      : tr(`Periksa & Teruskan ${eligibleItems.length} Item`, `Check & Forward ${eligibleItems.length} Items`)}
                  </span>
                </button>
              </>
            }
          >
            <div className="space-y-3">
              {docReviewModal.loading ? (
                <LoadingSkeleton variant="row" count={4} />
              ) : docReviewModal.error ? (
                <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-[13px] text-rose-900">
                  <p className="font-bold">{docReviewModal.error}</p>
                  <button
                    type="button"
                    onClick={() =>
                      void openDocApprovalReview(
                        docReviewModal.action,
                        docReviewModal.ppNo,
                        prList.filter((r) => docReviewModal.visibleIds.includes(r.id_pp))
                      )
                    }
                    className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-[12px] font-bold text-rose-800 hover:bg-rose-100"
                  >
                    {tr('Muat ulang item dokumen', 'Reload document items')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[12.5px] text-[#334155]">
                    <span>
                      {tr('Total item dalam dokumen:', 'Total items in document:')}{' '}
                      <strong>{docReviewModal.allItems.length}</strong> ·{" "}
                      {tr('Akan diproses sekarang:', 'Will be processed now:')}{' '}
                      <strong className="text-[#0284C7]">{eligibleItems.length}</strong>
                    </span>
                  </div>

                  {hiddenEligibleCount > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#92400E]">
                      <SpIcon name="alertTriangle" className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                      <span>
                        {tr(
                          `Perhatian: ${hiddenEligibleCount} dari ${eligibleItems.length} item yang akan diproses sebelumnya tidak tampil di daftar karena pencarian/filter/halaman aktif. Pastikan Anda memeriksa seluruh baris bertanda di bawah ini.`,
                          `Warning: ${hiddenEligibleCount} of ${eligibleItems.length} items to be processed were previously hidden by active search/filter/pagination. Review every item below before confirming.`
                        )}
                      </span>
                    </div>
                  )}

                  {eligibleItems.length === 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-[13px] text-slate-600">
                      {tr('Tidak ada item pada dokumen ini yang menunggu tahap persetujuan tersebut.', 'No items in this document are awaiting this approval step.')}
                    </div>
                  )}

                  <div className="max-h-[45vh] divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white">
                    {docReviewModal.allItems.map((it) => {
                      const willProcess = it.approval_status === targetStatus;
                      const wasHidden = willProcess && !visibleSet.has(it.id_pp);
                      const stMeta = itemStatusMeta(it.approval_status, tr);
                      return (
                        <div
                          key={it.id_pp}
                          className={`flex items-start justify-between gap-3 px-3.5 py-2.5 text-[12.5px] ${wasHidden ? "bg-amber-50/70" : willProcess ? "bg-white" : "bg-slate-50/70 opacity-75"}`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11.5px] font-bold text-[#0F172A]">{it.item_id}</span>
                              <StatusPill label={stMeta.label} tone={stMeta.tone} />
                              {willProcess && (
                                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">
                                  {tr('Akan diproses', 'Will process')}
                                </span>
                              )}
                              {wasHidden && (
                                <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-950">
                                  {tr('Tersembunyi oleh filter', 'Hidden by filter')}
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-[#0F172A]">{it.description}</p>
                            <p className="text-[11.5px] text-[#64748B]">
                              {it.equipment || "GENERAL"}
                              {it.sub_equipment ? ` · ${it.sub_equipment}` : ""}
                              {` · ${tr("Stok", "Stock")}: ${fmtNum(it.current_stock_now, lang)}`}
                              {it.remark ? ` · ${it.remark}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-[13.5px] font-extrabold text-[#0F172A]">
                              {fmtNum(it.qty, lang)} <span className="text-[11.5px] font-medium text-[#64748B]">{it.unit}</span>
                            </p>
                            <StatusPill label={it.urgency || "Normal"} tone={urgencyTone(it.urgency)} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </ModalDrawer>
        );
      })()}

      {/* REJECT / REVISION REASON MODAL */}
      <ModalDrawer
        open={Boolean(rejectDialog)}
        onClose={() => setRejectDialog(null)}
        title={tr('Tolak / Minta Revisi PP', 'Reject / Request Revision')}
        subtitle={rejectDialog?.label}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectDialog(null)}
              className={SP_TYPO.btnSecondary}
            >
              {tr('Batal', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy || !rejectReason.trim()}
              onClick={() => {
                if (!rejectDialog || !rejectReason.trim()) return;
                void onExecutePrAction('REJECT', rejectDialog.target, rejectReason.trim()).then(() => {
                  setRejectDialog(null);
                  setRejectReason('');
                });
              }}
              className={SP_TYPO.btnDanger}
            >
              {tr('Kirim Penolakan', 'Submit Rejection')}
            </button>
          </>
        }
      >
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-[#334155]">
            {tr('Alasan penolakan / catatan revisi *', 'Rejection / revision reason *')}
          </label>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder={tr('Tuliskan alasan penolakan atau penyesuaian qty/spesifikasi...', 'Enter reason or requested adjustment...')}
            className="w-full rounded-xl border border-[#CBD5E1] p-3 text-[14px] focus:border-[#0284C7] focus:outline-none"
          />
        </div>
      </ModalDrawer>
    </div>
  );
}