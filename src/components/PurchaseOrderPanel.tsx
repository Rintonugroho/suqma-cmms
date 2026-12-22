'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ConfirmDialog, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  ApprovalTimeline,
  fmtMonthYear,
  fmtNum,
  fmtShortDate,
  PaginationBar,
  SP_TYPO,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type PillTone,
  type TimelineStep,
} from '@/components/sparepart/SparepartUiKit';
import { canRejectPurchaseOrder, type UserRole } from '@/lib/roles';

const DEFAULT_DELIVERY_NAME = 'PT. Summa Makmur Persada';
const DEFAULT_DELIVERY_ADDR =
  'Jl. Raya Cikande Rangkas Bitung KM 5,2 Kawasan Buditexindo, Kel. Junti, Kec. Jawilan, Serang, Banten - 42177';

interface PoDocItem {
  id_po_item: number;
  id_po: number;
  line_no: number;
  id_monitoring: number | null;
  pp_no: string | null;
  item_id: string;
  description: string;
  qty: number;
  unit: string;
  unit_price: number;
  line_total: number;
  equipment: string | null;
  qty_received: number;
  qty_remaining: number;
  monitoring_status: string | null;
}

interface PoDocRow {
  id_po: number;
  po_no: string;
  tax_type: 'PPN' | 'NON-PPN' | string;
  po_date: string | null;
  delivery_date: string | null;
  vendor_name: string;
  vendor_address: string | null;
  vendor_contact: string | null;
  delivery_to_name: string;
  delivery_to_address: string;
  currency: string;
  payment_term: string | null;
  notes: string | null;
  subtotal: number;
  discount_amount: number;
  ppn_rate: number;
  ppn_amount: number;
  grand_total: number;
  po_status: 'ISSUED' | 'REJECTED' | 'CANCELLED' | string;
  rejection_reason: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  prepared_by: string | null;
  checked_by: string | null;
  approved_by: string | null;
  version: number;
  items: PoDocItem[];
}

interface AvailableQueueItem {
  id_monitoring: number;
  pp_no: string;
  item_id: string;
  description: string;
  qty_ordered: number;
  qty_received: number;
  qty_remaining: number;
  unit: string;
  equipment: string | null;
  urgency: string | null;
  supplier: string | null;
  no_spk: number | null;
  required_date: string | null;
  current_status: string;
}

interface VendorOption {
  vendor_name: string;
  vendor_address: string | null;
  vendor_contact: string | null;
}

interface PoFormLine {
  key: string;
  id_monitoring: number | null;
  pp_no: string;
  item_id: string;
  description: string;
  qty: string;
  unit: string;
  unit_price: string;
  equipment: string;
  qty_received: number;
}

interface PurchaseOrderPanelProps {
  userRole: UserRole;
  userName: string;
  isSystemAdmin?: boolean;
  onPoChanged?: () => void;
  externalCreateTrigger?: number;
  onFormOpenChange?: (open: boolean) => void;
}

function todayWib(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function fmtMoney(val: number): string {
  if (!Number.isFinite(val)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function poDocStatusMeta(
  status: string,
  tr: (id: string, en: string) => string
): { label: string; tone: PillTone; icon: 'checkCircle' | 'alertTriangle' | 'xCircle' } {
  if (status === 'ISSUED') return { label: tr('Sudah PO', 'PO Issued'), tone: 'green', icon: 'checkCircle' };
  if (status === 'REJECTED') return { label: tr('Perlu Revisi', 'Needs Revision'), tone: 'red', icon: 'alertTriangle' };
  return { label: tr('Dibatalkan', 'Cancelled'), tone: 'slate', icon: 'xCircle' };
}

function computePoReceivingStats(po: PoDocRow) {
  const items = po.items || [];
  const totalLines = items.length;
  const completedLines = items.filter(
    (i) => i.monitoring_status === 'Delivered' || (i.qty > 0 && Number(i.qty_remaining ?? 0) <= 0)
  ).length;
  const hasAnyReceived = items.some((i) => Number(i.qty_received ?? 0) > 0);
  const allDelivered = totalLines > 0 && completedLines === totalLines;

  const uniqueUnits = Array.from(
    new Set(items.map((i) => String(i.unit || 'pcs').trim().toLowerCase()).filter(Boolean))
  );
  const singleUnit = uniqueUnits.length === 1 ? items[0]?.unit || 'pcs' : null;
  const totalOrderedQty = items.reduce((acc, i) => acc + Number(i.qty || 0), 0);
  const totalReceivedQty = items.reduce((acc, i) => acc + Number(i.qty_received || 0), 0);
  const totalRemainingQty = Math.max(0, Math.round((totalOrderedQty - totalReceivedQty) * 10000) / 10000);

  const percent =
    singleUnit && totalOrderedQty > 0
      ? Math.min(100, Math.round((totalReceivedQty / totalOrderedQty) * 100))
      : totalLines > 0
        ? Math.min(100, Math.round((completedLines / totalLines) * 100))
        : 0;

  return {
    totalLines,
    completedLines,
    hasAnyReceived,
    allDelivered,
    singleUnit,
    totalOrderedQty,
    totalReceivedQty,
    totalRemainingQty,
    percent,
  };
}

function buildPoTimeline(po: PoDocRow, tr: (id: string, en: string) => string): TimelineStep[] {
  const stats = computePoReceivingStats(po);
  const isCancelled = po.po_status === 'CANCELLED';
  const isRejected = po.po_status === 'REJECTED';

  return [
    {
      key: 'pp',
      label: tr('PP disetujui', 'PR approved'),
      state: 'done',
    },
    {
      key: 'po',
      label: isRejected
        ? tr('Perlu revisi PO', 'PO needs revision')
        : isCancelled
          ? tr('PO dibatalkan', 'PO cancelled')
          : tr('PO diterbitkan', 'PO issued'),
      state: isRejected ? 'revision' : isCancelled ? 'rejected' : 'done',
    },
    {
      key: 'ship',
      label: tr('Pengiriman', 'Delivery'),
      state:
        isCancelled || isRejected
          ? 'pending'
          : stats.allDelivered
            ? 'done'
            : stats.hasAnyReceived
              ? 'active'
              : 'active',
    },
    {
      key: 'recv',
      label: stats.allDelivered
        ? tr('Barang diterima', 'Goods received')
        : stats.hasAnyReceived
          ? tr('Diterima parsial', 'Partially received')
          : tr('Menunggu terima', 'Awaiting receipt'),
      state:
        isCancelled || isRejected
          ? 'pending'
          : stats.allDelivered
            ? 'done'
            : stats.hasAnyReceived
              ? 'active'
              : 'pending',
    },
  ];
}

export default function PurchaseOrderPanel({
  userRole,
  userName,
  isSystemAdmin,
  onPoChanged,
  externalCreateTrigger,
  onFormOpenChange,
}: PurchaseOrderPanelProps) {
  const { lang, tr } = useAppPreferences();
  const allowReject = canRejectPurchaseOrder(userRole, isSystemAdmin);

  const [poList, setPoList] = useState<PoDocRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, issued: 0, rejected: 0, cancelled: 0 });
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [serverMonths, setServerMonths] = useState<string[]>([]);
  const [deliveryException, setDeliveryException] = useState(false);
  const [deliveryExceptionReason, setDeliveryExceptionReason] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Expanded items & menus
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [openMenuPoId, setOpenMenuPoId] = useState<number | null>(null);
  const [mobileDetailPo, setMobileDetailPo] = useState<PoDocRow | null>(null);
  const [mobileAccordions, setMobileAccordions] = useState<{ items: boolean; history: boolean }>({
    items: false,
    history: false,
  });

  // Create / Edit Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingPoId, setEditingPoId] = useState<number | null>(null);
  const [editingStatus, setEditingStatus] = useState<string>('');
  const [generatingNo, setGeneratingNo] = useState(false);

  const [header, setHeader] = useState({
    tax_type: 'PPN' as 'PPN' | 'NON-PPN',
    po_no: '',
    po_date: todayWib(),
    delivery_date: '',
    vendor_name: '',
    vendor_address: '',
    vendor_contact: '',
    delivery_to_name: DEFAULT_DELIVERY_NAME,
    delivery_to_address: DEFAULT_DELIVERY_ADDR,
    currency: 'IDR',
    payment_term: '',
    notes: '',
    discount_amount: '0',
    ppn_rate: '11',
    prepared_by: userName,
    checked_by: '',
    approved_by: '',
  });
  const [lines, setLines] = useState<PoFormLine[]>([]);

  // Dropdown antrean item dari Proses Purchasing (Belum PO)
  const [availableItems, setAvailableItems] = useState<AvailableQueueItem[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueSearch, setQueueSearch] = useState('');
  const [queueDropdownOpen, setQueueDropdownOpen] = useState(false);
  const [pickMode, setPickMode] = useState<'BY_PP' | 'BY_ITEM'>('BY_PP');
  const [selectedPpDropdown, setSelectedPpDropdown] = useState('');

  // Reject & Cancel dialogs
  const [rejectTarget, setRejectTarget] = useState<PoDocRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [cancelTarget, setCancelTarget] = useState<PoDocRow | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuPoId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        limit: '30',
      });
      if (query.trim()) qs.set('q', query.trim());
      if (monthFilter !== 'ALL') qs.set('month', monthFilter);
      const res = await fetch(`/api/sparepart/purchase-orders?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat daftar Purchase Order.' });
        return;
      }
      setPoList(Array.isArray(d.data) ? d.data : []);
      if (d.counts) setCounts(d.counts);
      if (Array.isArray(d.months)) setServerMonths(d.months);
      setTotalPages(Number(d.pagination?.totalPages ?? 1));
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server saat memuat Purchase Order.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page, query, monthFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList]);

  const loadAvailableItems = useCallback(async (includePoId?: number | null) => {
    setQueueLoading(true);
    try {
      const qs = new URLSearchParams({ mode: 'available_items' });
      if (includePoId) qs.set('include_po_id', String(includePoId));
      const res = await fetch(`/api/sparepart/purchase-orders?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setAvailableItems(Array.isArray(d.items) ? d.items : []);
        setVendors(Array.isArray(d.vendors) ? d.vendors : []);
      }
    } finally {
      setQueueLoading(false);
    }
  }, []);

  const fetchNextPoNumber = useCallback(async (taxType: 'PPN' | 'NON-PPN') => {
    setGeneratingNo(true);
    try {
      const res = await fetch(
        `/api/sparepart/purchase-orders/next-number?tax_type=${encodeURIComponent(taxType)}`,
        { cache: 'no-store' }
      );
      const d = await res.json();
      if (res.ok && d.po_no) {
        setHeader((prev) => ({ ...prev, po_no: String(d.po_no) }));
      }
    } finally {
      setGeneratingNo(false);
    }
  }, []);

  const closeForm = useCallback(() => {
    setFormOpen(false);
    setEditingPoId(null);
    setEditingStatus('');
    setDeliveryException(false);
    setDeliveryExceptionReason('');
    setLines([]);
    setQueueSearch('');
    setSelectedPpDropdown('');
    setQueueDropdownOpen(false);
  }, []);

  const openCreateForm = useCallback(() => {
    setNotice(null);
    setEditingPoId(null);
    setEditingStatus('');
    setLines([]);
    setQueueSearch('');
    setSelectedPpDropdown('');
    setPickMode('BY_PP');
    setQueueDropdownOpen(true);
    setHeader({
      tax_type: 'PPN',
      po_no: '',
      po_date: todayWib(),
      delivery_date: '',
      vendor_name: '',
      vendor_address: '',
      vendor_contact: '',
      delivery_to_name: DEFAULT_DELIVERY_NAME,
      delivery_to_address: DEFAULT_DELIVERY_ADDR,
      currency: 'IDR',
      payment_term: '',
      notes: '',
      discount_amount: '0',
      ppn_rate: '11',
      prepared_by: userName,
      checked_by: '',
      approved_by: '',
    });
    setFormOpen(true);
    void Promise.all([fetchNextPoNumber('PPN'), loadAvailableItems(null)]);
  }, [userName, fetchNextPoNumber, loadAvailableItems]);

  const lastCreateTriggerRef = useRef<number>(externalCreateTrigger ?? 0);

  useEffect(() => {
    onFormOpenChange?.(formOpen);
  }, [formOpen, onFormOpenChange]);

  useEffect(() => {
    if (!formOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        closeForm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen, busy, closeForm]);

  useEffect(() => {
    if (
      typeof externalCreateTrigger === 'number' &&
      externalCreateTrigger > 0 &&
      externalCreateTrigger !== lastCreateTriggerRef.current
    ) {
      lastCreateTriggerRef.current = externalCreateTrigger;
      const timer = window.setTimeout(() => {
        openCreateForm();
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [externalCreateTrigger, openCreateForm]);

  function openEditForm(po: PoDocRow) {
    setOpenMenuPoId(null);
    setMobileDetailPo(null);
    setNotice(null);
    setEditingPoId(po.id_po);
    setEditingStatus(po.po_status);
    setDeliveryException(false);
    setDeliveryExceptionReason('');
    const normalizedTax: 'PPN' | 'NON-PPN' =
      String(po.tax_type || '').toUpperCase() === 'NON-PPN' ? 'NON-PPN' : 'PPN';
    setHeader({
      tax_type: normalizedTax,
      po_no: po.po_no || '',
      po_date: po.po_date ? String(po.po_date).slice(0, 10) : todayWib(),
      delivery_date: po.delivery_date ? String(po.delivery_date).slice(0, 10) : '',
      vendor_name: po.vendor_name || '',
      vendor_address: po.vendor_address || '',
      vendor_contact: po.vendor_contact || '',
      delivery_to_name: po.delivery_to_name || DEFAULT_DELIVERY_NAME,
      delivery_to_address: po.delivery_to_address || DEFAULT_DELIVERY_ADDR,
      currency: po.currency || 'IDR',
      payment_term: po.payment_term || '',
      notes: po.notes || '',
      discount_amount: String(po.discount_amount ?? 0),
      ppn_rate: normalizedTax === 'PPN' ? String(po.ppn_rate ?? 11) : '0',
      prepared_by: po.prepared_by || userName,
      checked_by: po.checked_by || '',
      approved_by: po.approved_by || '',
    });
    setLines(
      (po.items || []).map((it, idx) => ({
        key: `edit-${it.id_po_item || idx}-${it.item_id}`,
        id_monitoring: it.id_monitoring,
        pp_no: it.pp_no || '',
        item_id: it.item_id,
        description: it.description,
        qty: String(it.qty),
        unit: it.unit || 'Pcs',
        unit_price: String(it.unit_price ?? 0),
        equipment: it.equipment || '',
        qty_received: Number(it.qty_received ?? 0),
      }))
    );
    setQueueSearch('');
    setSelectedPpDropdown('');
    setQueueDropdownOpen(false);
    setFormOpen(true);
    void loadAvailableItems(po.id_po);
  }

  function handleVendorNameChange(val: string) {
    const matched = vendors.find((v) => v.vendor_name.toLowerCase() === val.trim().toLowerCase());
    setHeader((prev) => ({
      ...prev,
      vendor_name: val,
      vendor_address: matched?.vendor_address || prev.vendor_address,
      vendor_contact: matched?.vendor_contact || prev.vendor_contact,
    }));
  }

  function addQueueItemToLines(item: AvailableQueueItem) {
    if (lines.some((l) => l.id_monitoring === item.id_monitoring)) return;
    setLines((prev) => [
      ...prev,
      {
        key: `mon-${item.id_monitoring}`,
        id_monitoring: item.id_monitoring,
        pp_no: item.pp_no,
        item_id: item.item_id,
        description: item.description,
        qty: String(item.qty_ordered),
        unit: item.unit || 'Pcs',
        unit_price: '0',
        equipment: item.equipment || 'GENERAL',
        qty_received: Number(item.qty_received ?? 0),
      },
    ]);
    if (!header.vendor_name.trim() && item.supplier && item.supplier.trim() !== '-') {
      handleVendorNameChange(item.supplier.trim());
    }
    if (!header.delivery_date && item.required_date) {
      setHeader((prev) => ({
        ...prev,
        delivery_date: prev.delivery_date || String(item.required_date).slice(0, 10),
      }));
    }
  }

  function addAllItemsFromPp(ppNo: string) {
    const targetPp = ppNo.trim();
    if (!targetPp) return;
    const ppItems = availableItems.filter((it) => it.pp_no.trim() === targetPp);
    if (ppItems.length === 0) return;

    const existingMonIds = new Set(
      lines.map((l) => l.id_monitoring).filter((id): id is number => id !== null)
    );
    const toAdd = ppItems.filter((it) => !existingMonIds.has(it.id_monitoring));
    if (toAdd.length === 0) {
      setNotice({
        type: 'ok',
        text: `Seluruh ${ppItems.length} item dari PP ${targetPp} sudah masuk di daftar item PO.`,
      });
      return;
    }

    setLines((prev) => [
      ...prev,
      ...toAdd.map((item) => ({
        key: `mon-${item.id_monitoring}`,
        id_monitoring: item.id_monitoring,
        pp_no: item.pp_no,
        item_id: item.item_id,
        description: item.description,
        qty: String(item.qty_ordered),
        unit: item.unit || 'Pcs',
        unit_price: '0',
        equipment: item.equipment || 'GENERAL',
        qty_received: Number(item.qty_received ?? 0),
      })),
    ]);

    const firstSupplier = toAdd.find(
      (it) => it.supplier && it.supplier.trim() && it.supplier.trim() !== '-'
    )?.supplier;
    if (!header.vendor_name.trim() && firstSupplier) {
      handleVendorNameChange(firstSupplier.trim());
    }
    const firstReqDate = toAdd.find((it) => it.required_date)?.required_date;
    if (!header.delivery_date && firstReqDate) {
      setHeader((prev) => ({
        ...prev,
        delivery_date: prev.delivery_date || String(firstReqDate).slice(0, 10),
      }));
    }

    setNotice({
      type: 'ok',
      text: `${toAdd.length} item dari PP ${targetPp} berhasil dimasukkan ke PO yang sama.`,
    });
  }

  function clearUnreceivedLines() {
    setLines((prev) => prev.filter((l) => l.qty_received > 0));
    setSelectedPpDropdown('');
  }

  function addManualLine() {
    setLines((prev) => [
      ...prev,
      {
        key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        id_monitoring: null,
        pp_no: '',
        item_id: 'NON-STOCK',
        description: '',
        qty: '1',
        unit: 'Pcs',
        unit_price: '0',
        equipment: 'GENERAL',
        qty_received: 0,
      },
    ]);
  }

  const selectedMonIds = useMemo(
    () => new Set(lines.map((l) => l.id_monitoring).filter((id): id is number => id !== null)),
    [lines]
  );

  const filteredQueueItems = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    if (!q) return availableItems;
    return availableItems.filter(
      (it) =>
        it.pp_no.toLowerCase().includes(q) ||
        it.item_id.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        (it.equipment || '').toLowerCase().includes(q) ||
        (it.supplier || '').toLowerCase().includes(q)
    );
  }, [availableItems, queueSearch]);

  const groupedQueueByPp = useMemo(() => {
    const map = new Map<
      string,
      {
        pp_no: string;
        items: AvailableQueueItem[];
        spks: number[];
        equipments: string[];
        supplier: string | null;
      }
    >();
    for (const it of availableItems) {
      const key = it.pp_no.trim() || '-';
      let grp = map.get(key);
      if (!grp) {
        grp = { pp_no: key, items: [], spks: [], equipments: [], supplier: null };
        map.set(key, grp);
      }
      grp.items.push(it);
      if (it.no_spk && !grp.spks.includes(it.no_spk)) grp.spks.push(it.no_spk);
      const eq = (it.equipment || '').trim();
      if (eq && !grp.equipments.includes(eq)) grp.equipments.push(eq);
      if (!grp.supplier && it.supplier && it.supplier.trim() && it.supplier.trim() !== '-') {
        grp.supplier = it.supplier.trim();
      }
    }
    return Array.from(map.values());
  }, [availableItems]);

  const filteredPpGroups = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    if (!q) return groupedQueueByPp;
    return groupedQueueByPp.filter(
      (g) =>
        g.pp_no.toLowerCase().includes(q) ||
        g.equipments.some((eq) => eq.toLowerCase().includes(q)) ||
        (g.supplier || '').toLowerCase().includes(q) ||
        g.items.some(
          (it) => it.item_id.toLowerCase().includes(q) || it.description.toLowerCase().includes(q)
        )
    );
  }, [groupedQueueByPp, queueSearch]);

  const totals = useMemo(() => {
    const subtotal = roundMoney(
      lines.reduce((acc, l) => {
        const q = Number(l.qty) || 0;
        const p = Number(l.unit_price) || 0;
        return acc + roundMoney(q * p);
      }, 0)
    );
    const discount = Math.max(0, roundMoney(Number(header.discount_amount) || 0));
    const dpp = Math.max(0, roundMoney(subtotal - discount));
    const rawPpn = String(header.ppn_rate ?? '').trim();
    const ppnRate = header.tax_type === 'PPN' ? (rawPpn === '' ? 11 : Math.max(0, Number.isFinite(Number(rawPpn)) ? Number(rawPpn) : 0)) : 0;
    const ppn = roundMoney((dpp * ppnRate) / 100);
    const grandTotal = roundMoney(dpp + ppn);
    return { subtotal, discount, dpp, ppnRate, ppn, grandTotal };
  }, [lines, header.discount_amount, header.tax_type, header.ppn_rate]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>(serverMonths);
    for (const po of poList) {
      const ym = String(po.po_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [poList, serverMonths]);

  const visiblePoList = poList;

  async function handleSavePo(e: React.FormEvent) {
    e.preventDefault();
    if (!header.vendor_name.trim()) {
      setNotice({ type: 'err', text: 'Nama Vendor / Supplier wajib diisi.' });
      return;
    }
    if (lines.length === 0) {
      setNotice({ type: 'err', text: 'Pilih minimal 1 item dari dropdown Proses Purchasing.' });
      return;
    }

    const rawPpnStr = String(header.ppn_rate ?? '').trim();
    const parsedPpnRate = rawPpnStr === '' ? 11 : Number(rawPpnStr);
    if (header.tax_type === 'PPN' && (!Number.isFinite(parsedPpnRate) || parsedPpnRate < 0 || parsedPpnRate > 100)) {
      setNotice({ type: 'err', text: 'Tarif PPN harus berupa angka 0% sampai 100%.' });
      return;
    }
    const deliveryBeforePo = Boolean(header.po_date && header.delivery_date && header.delivery_date < header.po_date);
    if (deliveryBeforePo && (!deliveryException || deliveryExceptionReason.trim().length < 5)) {
      setNotice({
        type: 'err',
        text: 'Delivery Date / ETA tidak boleh mendahului Tanggal PO. Centang pengecualian dan isi alasan minimal 5 karakter jika diperlukan.',
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const payload = {
        ...(editingPoId ? { id_po: editingPoId, action: 'EDIT_REISSUE' } : {}),
        ...header,
        allow_earlier_delivery: deliveryBeforePo ? deliveryException : false,
        earlier_delivery_reason: deliveryBeforePo ? deliveryExceptionReason.trim() : '',
        discount_amount: Number(header.discount_amount) || 0,
        ppn_rate: header.tax_type === 'PPN' ? parsedPpnRate : 0,
        items: lines.map((l) => ({
          id_monitoring: l.id_monitoring,
          pp_no: l.pp_no || null,
          item_id: l.item_id.trim(),
          description: l.description.trim(),
          qty: Number(l.qty),
          unit: l.unit.trim() || 'Pcs',
          unit_price: Number(l.unit_price) || 0,
          equipment: l.equipment || null,
        })),
      };

      const res = await fetch('/api/sparepart/purchase-orders', {
        method: editingPoId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan Purchase Order.' });
        return;
      }

      setNotice({ type: 'ok', text: d.message || 'Purchase Order berhasil diterbitkan.' });
      closeForm();
      await loadList();
      onPoChanged?.();
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server saat menyimpan PO.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setNotice({ type: 'err', text: 'Isi alasan reject / catatan revisi untuk Purchasing.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/purchase-orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_po: rejectTarget.id_po,
          action: 'REJECT',
          rejection_reason: rejectReason.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal me-reject PO.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'PO dikembalikan untuk revisi.' });
      setRejectTarget(null);
      setRejectReason('');
      setMobileDetailPo(null);
      await loadList();
      onPoChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function executeCancelPo(po: PoDocRow) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/purchase-orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_po: po.id_po, action: 'CANCEL' }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal membatalkan PO.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'PO dibatalkan.' });
      setCancelTarget(null);
      setMobileDetailPo(null);
      await loadList();
      onPoChanged?.();
    } finally {
      setBusy(false);
    }
  }

  const statusTabs = [
    { key: 'ALL', label: tr('Semua PO', 'All POs'), count: counts.total },
    { key: 'ISSUED', label: tr('Sudah PO', 'PO Issued'), count: counts.issued },
    { key: 'REJECTED', label: tr('Perlu revisi', 'Needs Revision'), count: counts.rejected },
    { key: 'CANCELLED', label: tr('Dibatalkan', 'Cancelled'), count: counts.cancelled },
  ];

  return (
    <div className="space-y-4">
      {/* DESKTOP HEADER */}
      <div className="hidden md:block">
        <SparepartPageHeader
          title="Purchase Order"
          actions={
            !formOpen ? (
              <button type="button" onClick={openCreateForm} className={SP_TYPO.btnPrimary}>
                <SpIcon name="plus" className="h-4 w-4" />
                <span>{tr('Buat PO', 'Create PO')}</span>
              </button>
            ) : undefined
          }
        />
      </div>

      {/* MOBILE HEADER */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <h1 className={SP_TYPO.pageTitleMobile}>Purchase Order</h1>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex h-10 items-center gap-1 rounded-xl bg-[#0284C7] px-3.5 text-[13.5px] font-semibold text-white"
        >
          <SpIcon name="plus" className="h-4 w-4" />
          <span>{tr('Buat PO', 'New PO')}</span>
        </button>
      </div>

      {/* NOTICE BANNER */}
      {notice && !formOpen && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-[13px] font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
              : 'border-rose-200 bg-rose-50 text-[#B91C1C]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 rounded p-1 opacity-75 hover:opacity-100"
          >
            <SpIcon name="x" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* STATUS UNDERLINE TABS */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0]">
        {statusTabs.map((t) => {
          const active = statusFilter === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setStatusFilter(t.key);
                setPage(1);
              }}
              className={`relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap px-3.5 py-2.5 text-[13.5px] transition ${
                active ? 'font-bold text-[#0284C7]' : 'font-medium text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  active
                    ? 'bg-[#E0F2FE] text-[#0369A1]'
                    : t.key === 'ISSUED' && t.count > 0
                      ? 'bg-emerald-50 text-[#059669]'
                      : t.key === 'REJECTED' && t.count > 0
                        ? 'bg-amber-50 text-[#B45309]'
                        : 'bg-slate-100 text-[#64748B]'
                }`}
              >
                {t.count}
              </span>
              {active && <span className="absolute inset-x-1 bottom-0 h-[2.5px] rounded-full bg-[#0284C7]" />}
            </button>
          );
        })}
      </div>

      {/* SEARCH & PERIOD BAR */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1">
          <SpIcon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={tr('Cari nomor PO, vendor, atau PP', 'Search PO number, vendor, or PR')}
            className={`w-full pl-9 pr-8 ${SP_TYPO.inputDesktop}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#94A3B8]"
            >
              <SpIcon name="x" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={monthFilter}
          onChange={(e) => {
            setMonthFilter(e.target.value);
            setPage(1);
          }}
          aria-label={tr('Periode PO', 'PO period')}
          className={`min-w-[165px] ${SP_TYPO.selectDesktop}`}
        >
          <option value="ALL">{tr('Semua periode', 'All periods')}</option>
          {monthOptions.map((ym) => (
            <option key={ym} value={ym}>
              {fmtMonthYear(ym, lang)}
            </option>
          ))}
        </select>
      </div>

      {/* DOCUMENT LIST */}
      {loading && visiblePoList.length === 0 ? (
        <LoadingSkeleton variant="card" count={3} />
      ) : visiblePoList.length === 0 ? (
        <EmptyState
          title={tr('Belum ada dokumen Purchase Order', 'No Purchase Order documents found')}
          description={tr(
            'Klik "+ Buat PO" untuk menerbitkan Purchase Order baru dari antrean Proses Purchasing.',
            'Click "+ Create PO" to issue a new Purchase Order from the Purchasing queue.'
          )}
          action={
            <button type="button" onClick={openCreateForm} className={SP_TYPO.btnPrimary}>
              <SpIcon name="plus" className="h-4 w-4" />
              <span>{tr('Buat PO', 'Create PO')}</span>
            </button>
          }
        />
      ) : (
        <>
          {/* DESKTOP EXPANDABLE DOCUMENT CARDS */}
          <div ref={menuRef} className={`hidden space-y-4 transition-opacity duration-150 md:block ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {visiblePoList.map((po) => {
              const st = poDocStatusMeta(po.po_status, tr);
              const stats = computePoReceivingStats(po);
              const ppList = [...new Set(po.items.map((i) => i.pp_no).filter(Boolean))];
              const isExpanded = Boolean(expandedIds[po.id_po]);
              const menuOpen = openMenuPoId === po.id_po;

              return (
                <div
                  key={po.id_po}
                  className={`overflow-hidden ${SP_TYPO.card} ${
                    po.po_status === 'CANCELLED' ? 'opacity-75' : ''
                  }`}
                >
                  <div className="space-y-4 p-5">
                    {/* Top Row: PO No, Status, Print A4, Overflow Menu */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]">
                          <SpIcon name="fileText" className="h-4.5 w-4.5" />
                        </span>
                        <span className="text-[19px] font-black tracking-tight tabular-nums text-[#0F172A]">
                          {po.po_no}
                        </span>
                        <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                      </div>

                      <div className="relative flex items-center gap-2">
                        <a
                          href={`/api/sparepart/purchase-orders/print?id_po=${po.id_po}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={SP_TYPO.btnSecondary}
                        >
                          <SpIcon name="printer" className="h-4 w-4 text-[#475569]" />
                          <span>{tr('Cetak A4', 'Print A4')}</span>
                        </a>

                        {po.po_status !== 'CANCELLED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setOpenMenuPoId(menuOpen ? null : po.id_po)}
                              aria-label={tr('Menu tindakan PO', 'PO actions menu')}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-[9px] border border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50 hover:text-[#0F172A]"
                            >
                              <SpIcon name="more" className="h-4 w-4" />
                            </button>

                            {menuOpen && (
                              <div className="absolute right-0 top-11 z-30 w-52 rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-left shadow-xl">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openEditForm(po)}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#0F172A] hover:bg-slate-50"
                                >
                                  <SpIcon name="edit" className="h-4 w-4 text-[#0284C7]" />
                                  <span>
                                    {po.po_status === 'REJECTED'
                                      ? tr('Revisi & Terbitkan Ulang', 'Revise & Reissue')
                                      : tr('Edit PO', 'Edit PO')}
                                  </span>
                                </button>
                                {allowReject && po.po_status === 'ISSUED' && !stats.hasAnyReceived && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setOpenMenuPoId(null);
                                      setRejectTarget(po);
                                      setRejectReason('');
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#B45309] hover:bg-amber-50"
                                  >
                                    <SpIcon name="alertTriangle" className="h-4 w-4" />
                                    <span>{tr('Minta Revisi / Reject', 'Request Revision')}</span>
                                  </button>
                                )}
                                {!stats.hasAnyReceived && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setOpenMenuPoId(null);
                                      setCancelTarget(po);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#DC2626] hover:bg-rose-50"
                                  >
                                    <SpIcon name="xCircle" className="h-4 w-4" />
                                    <span>{tr('Batalkan PO', 'Cancel PO')}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Vendor Name */}
                    <div>
                      <h3 className="text-[17px] font-black tracking-tight text-[#0F172A]">
                        {po.vendor_name}
                      </h3>

                      {/* Metadata 2-Column Layout */}
                      <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 text-[13.5px] lg:grid-cols-2">
                        <div className="grid grid-cols-[120px_1fr] gap-y-1.5">
                          <span className="text-[#64748B]">{tr('Tanggal PO', 'PO Date')}</span>
                          <span className="font-semibold tabular-nums text-[#0F172A]">
                            : {fmtShortDate(po.po_date, lang)}
                          </span>
                          <span className="text-[#64748B]">{tr('Referensi PP', 'PR Reference')}</span>
                          <span className="truncate font-mono font-semibold text-[#0F172A]">
                            : {ppList.length > 0 ? ppList.join(', ') : '—'}
                          </span>
                          {po.delivery_date && (
                            <>
                              <span className="text-[#64748B]">{tr('Target Kirim', 'Delivery Date')}</span>
                              <span className="font-medium tabular-nums text-[#334155]">
                                : {fmtShortDate(po.delivery_date, lang)}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="grid grid-cols-[120px_1fr] gap-y-1.5 lg:border-l lg:border-[#E2E8F0] lg:pl-6">
                          <span className="text-[#64748B]">PIC</span>
                          <span className="font-semibold text-[#0F172A]">: {po.prepared_by || '—'}</span>
                          <span className="text-[#64748B]">PPN</span>
                          <span className="font-semibold tabular-nums text-[#0F172A]">
                            : {po.tax_type === 'NON-PPN' ? 'Non-PPN (0%)' : `${po.ppn_rate}%`}
                          </span>
                          {po.payment_term && (
                            <>
                              <span className="text-[#64748B]">Payment Term</span>
                              <span className="font-medium text-[#334155]">: {po.payment_term}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Warehouse / Rejection Status Banner */}
                    {po.po_status === 'REJECTED' ? (
                      <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] font-semibold text-[#B91C1C]">
                        <SpIcon name="alertTriangle" className="h-4.5 w-4.5 shrink-0" />
                        <span>
                          {tr('Perlu Revisi', 'Revision Requested')} ({po.rejected_by || 'Plant Manager'}):{' '}
                          {po.rejection_reason || '—'}
                        </span>
                      </div>
                    ) : po.po_status === 'CANCELLED' ? (
                      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-100 px-4 py-2.5 text-[13px] font-semibold text-[#475569]">
                        <SpIcon name="xCircle" className="h-4.5 w-4.5 shrink-0" />
                        <span>{tr('PO dibatalkan — item dikembalikan ke antrean Belum PO', 'PO cancelled — items returned to Pending PO')}</span>
                      </div>
                    ) : stats.allDelivered ? (
                      <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13.5px] font-bold text-[#047857]">
                        <SpIcon name="box" className="h-4.5 w-4.5 shrink-0" />
                        <span>{tr('Gudang · Selesai diterima', 'Warehouse · Fully received')}</span>
                      </div>
                    ) : stats.hasAnyReceived ? (
                      <div className="flex items-center justify-between gap-2.5 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-[13.5px] font-bold text-[#6D28D9]">
                        <span className="inline-flex items-center gap-2">
                          <SpIcon name="box" className="h-4.5 w-4.5 shrink-0" />
                          <span>
                            {tr('Gudang · Penerimaan parsial', 'Warehouse · Partial receipt')} ({stats.completedLines}/{stats.totalLines} item)
                          </span>
                        </span>
                        <span className="tabular-nums">{stats.percent}%</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-4 py-2.5 text-[13px] font-semibold text-[#0369A1]">
                        <SpIcon name="clock" className="h-4.5 w-4.5 shrink-0" />
                        <span>
                          {tr('Gudang · Menunggu penerimaan barang', 'Warehouse · Awaiting delivery')} ({stats.totalLines} item)
                        </span>
                      </div>
                    )}

                    {/* Riwayat Dokumen Timeline */}
                    <div className="space-y-2">
                      <p className="text-[13px] font-bold text-[#0F172A]">
                        {tr('Riwayat dokumen', 'Document progress')}
                      </p>
                      <div className="px-2">
                        <ApprovalTimeline steps={buildPoTimeline(po, tr)} orientation="horizontal" />
                      </div>
                    </div>

                    {/* Footer Toggle Rincian & Grand Total */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [po.id_po]: !prev[po.id_po] }))
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-[#7DD3FC] bg-white px-3.5 text-[13px] font-semibold text-[#0284C7] transition hover:bg-[#F0F9FF]"
                      >
                        <span>
                          {isExpanded
                            ? tr('Sembunyikan rincian barang', 'Hide item details')
                            : tr('Lihat rincian barang', 'View item details')}
                        </span>
                        <SpIcon
                          name={isExpanded ? 'chevronDown' : 'chevronRight'}
                          className="h-4 w-4"
                        />
                      </button>

                      <div className="text-right tabular-nums">
                        <span className="text-[12px] font-medium text-[#64748B]">Grand Total: </span>
                        <span className="text-[15px] font-extrabold text-[#0F172A]">
                          {po.currency} {fmtMoney(po.grand_total)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Item Table */}
                  {isExpanded && (
                    <div className="border-t border-[#E2E8F0] bg-[#FAFCFE] px-5 py-4">
                      <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
                        <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                          <thead>
                            <tr className={`border-b border-[#E2E8F0] bg-[#F8FAFC] ${SP_TYPO.tableHead}`}>
                              <th className="px-4 py-2.5">{tr('Barang', 'Item')}</th>
                              <th className="w-[140px] px-3 py-2.5">Ref. PP</th>
                              <th className="w-[100px] px-3 py-2.5 text-right">{tr('Qty', 'Qty')}</th>
                              <th className="w-[105px] px-3 py-2.5 text-right">{tr('Diterima', 'Received')}</th>
                              <th className="w-[130px] px-3 py-2.5 text-right">{tr('Harga Satuan', 'Unit Price')}</th>
                              <th className="w-[135px] px-4 py-2.5 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EEF2F6]">
                            {po.items.map((it) => (
                              <tr key={it.id_po_item}>
                                <td className="px-4 py-2.5">
                                  <p className="font-semibold text-[#0F172A]">{it.description}</p>
                                  <p className="font-mono text-[11.5px] text-[#64748B]">{it.item_id}</p>
                                </td>
                                <td className="px-3 py-2.5 font-mono text-[12px] text-[#475569]">
                                  {it.pp_no || '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#0F172A]">
                                  {fmtNum(it.qty, lang)} {it.unit}
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#059669]">
                                  {fmtNum(it.qty_received, lang)} {it.unit}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#334155]">
                                  {fmtMoney(it.unit_price)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                                  {fmtMoney(it.line_total)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 text-[12.5px] tabular-nums text-[#475569]">
                        <span>Subtotal: <strong className="text-[#0F172A]">{po.currency} {fmtMoney(po.subtotal)}</strong></span>
                        {po.discount_amount > 0 && (
                          <span>{tr('Diskon:', 'Discount:')} <strong className="text-[#DC2626]">−{fmtMoney(po.discount_amount)}</strong></span>
                        )}
                        {po.ppn_amount > 0 && (
                          <span>PPN ({po.ppn_rate}%): <strong className="text-[#0F172A]">{fmtMoney(po.ppn_amount)}</strong></span>
                        )}
                        <span className="text-[13.5px]">
                          Grand Total: <strong className="font-extrabold text-[#0284C7]">{po.currency} {fmtMoney(po.grand_total)}</strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* MOBILE COMPACT PO CARD LIST (< 768px) */}
          <div className="space-y-2.5 md:hidden">
            {visiblePoList.map((po) => {
              const st = poDocStatusMeta(po.po_status, tr);
              const stats = computePoReceivingStats(po);
              return (
                <button
                  key={po.id_po}
                  type="button"
                  onClick={() => {
                    setMobileDetailPo(po);
                    setMobileAccordions({ items: false, history: false });
                  }}
                  className="w-full rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left shadow-xs active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[16px] font-extrabold tracking-tight tabular-nums text-[#0F172A]">
                        {po.po_no}
                      </p>
                      <p className="mt-0.5 truncate text-[13px] font-medium text-[#475569]">
                        {po.vendor_name}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                      <SpIcon name="chevronRight" className="h-4 w-4 text-[#94A3B8]" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-[#EEF2F6] pt-2 text-[12.5px] tabular-nums">
                    <span className="text-[#64748B]">
                      {fmtShortDate(po.po_date, lang)} · {stats.totalLines} item
                    </span>
                    <span className="font-bold text-[#0F172A]">
                      {po.currency} {fmtMoney(po.grand_total)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className={SP_TYPO.card}>
            <PaginationBar
              page={page}
              totalPages={totalPages}
              unitLabel="PO"
              onPageChange={setPage}
            />
          </div>
        </>
      )}

      {/* MOBILE DETAIL PO DRAWER (EXACT MOCKUP LAYOUT) */}
      <ModalDrawer
        open={Boolean(mobileDetailPo)}
        onClose={() => setMobileDetailPo(null)}
        mode="drawer"
        title={tr('Detail PO', 'PO Detail')}
        subtitle={mobileDetailPo?.po_no}
      >
        {mobileDetailPo && (() => {
          const po = mobileDetailPo;
          const st = poDocStatusMeta(po.po_status, tr);
          const stats = computePoReceivingStats(po);
          const ppList = [...new Set(po.items.map((i) => i.pp_no).filter(Boolean))];

          return (
            <div className="space-y-4">
              {/* Main Info Card */}
              <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]">
                    <SpIcon name="fileText" className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[18px] font-black tracking-tight tabular-nums text-[#0F172A]">
                      {po.po_no}
                    </p>
                    <p className="text-[13.5px] font-medium text-[#475569]">{po.vendor_name}</p>
                    <div className="mt-1.5">
                      <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-[110px_1fr] gap-y-1.5 border-t border-[#EEF2F6] pt-3 text-[13.5px]">
                  <span className="text-[#64748B]">{tr('Tanggal PO', 'PO Date')}</span>
                  <span className="font-semibold tabular-nums text-[#0F172A]">: {fmtShortDate(po.po_date, lang)}</span>
                  <span className="text-[#64748B]">{tr('Referensi PP', 'PR Reference')}</span>
                  <span className="truncate font-mono font-semibold text-[#0F172A]">: {ppList.join(', ') || '—'}</span>
                  <span className="text-[#64748B]">PIC</span>
                  <span className="font-semibold text-[#0F172A]">: {po.prepared_by || '—'}</span>
                  <span className="text-[#64748B]">PPN</span>
                  <span className="font-semibold tabular-nums text-[#0F172A]">
                    : {po.tax_type === 'NON-PPN' ? 'Non-PPN (0%)' : `${po.ppn_rate}%`}
                  </span>
                  <span className="text-[#64748B]">Grand Total</span>
                  <span className="font-extrabold tabular-nums text-[#0284C7]">
                    : {po.currency} {fmtMoney(po.grand_total)}
                  </span>
                </div>
              </div>

              {/* Penerimaan Gudang Progress Card */}
              <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[14.5px] font-bold text-[#0F172A]">
                    {tr('Penerimaan gudang', 'Warehouse receipt')}
                  </p>
                  <span className="text-[13px] font-bold tabular-nums text-[#334155]">
                    {stats.percent}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      stats.allDelivered ? 'bg-[#059669]' : 'bg-[#0284C7]'
                    }`}
                    style={{ width: `${stats.percent}%` }}
                  />
                </div>
                {stats.allDelivered ? (
                  <p className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[#059669]">
                    <SpIcon name="checkCircle" className="h-4 w-4" />
                    <span>{tr('Selesai diterima', 'Fully received')}</span>
                  </p>
                ) : stats.singleUnit ? (
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[12.5px] tabular-nums">
                    <div>
                      <p className="text-[#64748B]">{tr('Dipesan', 'Ordered')}</p>
                      <p className="font-bold text-[#0F172A]">
                        {fmtNum(stats.totalOrderedQty, lang)} {stats.singleUnit}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#64748B]">{tr('Diterima', 'Received')}</p>
                      <p className="font-bold text-[#059669]">
                        {fmtNum(stats.totalReceivedQty, lang)} {stats.singleUnit}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#64748B]">{tr('Sisa', 'Remaining')}</p>
                      <p className="font-bold text-[#D97706]">
                        {fmtNum(stats.totalRemainingQty, lang)} {stats.singleUnit}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-[13px] font-medium tabular-nums text-[#475569]">
                    {stats.completedLines} {tr('dari', 'of')} {stats.totalLines} {tr('baris item selesai diterima', 'line items fully received')}
                  </p>
                )}
              </div>

              {/* Accordion Rincian Barang */}
              <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
                <button
                  type="button"
                  onClick={() => setMobileAccordions((p) => ({ ...p, items: !p.items }))}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-[14.5px] font-bold text-[#0F172A]"
                >
                  <span>{tr('Rincian barang', 'Item breakdown')} ({po.items.length})</span>
                  <SpIcon
                    name={mobileAccordions.items ? 'chevronDown' : 'chevronRight'}
                    className="h-4 w-4 text-[#64748B]"
                  />
                </button>
                {mobileAccordions.items && (
                  <div className="divide-y divide-[#EEF2F6] border-t border-[#EEF2F6]">
                    {po.items.map((it) => (
                      <div key={it.id_po_item} className="px-4 py-3 text-[13px]">
                        <p className="font-semibold text-[#0F172A]">{it.description}</p>
                        <div className="mt-1 flex items-center justify-between tabular-nums text-[#64748B]">
                          <span>
                            {it.item_id} · {fmtNum(it.qty, lang)} {it.unit}
                          </span>
                          <span className="font-mono font-bold text-[#0F172A]">
                            {fmtMoney(it.line_total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Accordion Riwayat Pengadaan */}
              <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
                <button
                  type="button"
                  onClick={() => setMobileAccordions((p) => ({ ...p, history: !p.history }))}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-[14.5px] font-bold text-[#0F172A]"
                >
                  <span>{tr('Riwayat pengadaan', 'Procurement history')}</span>
                  <SpIcon
                    name={mobileAccordions.history ? 'chevronDown' : 'chevronRight'}
                    className="h-4 w-4 text-[#64748B]"
                  />
                </button>
                {mobileAccordions.history && (
                  <div className="border-t border-[#EEF2F6] p-4">
                    <ApprovalTimeline steps={buildPoTimeline(po, tr)} orientation="vertical" />
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="space-y-2 pt-1">
                <a
                  href={`/api/sparepart/purchase-orders/print?id_po=${po.id_po}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#7DD3FC] bg-white text-[14.5px] font-bold text-[#0284C7]"
                >
                  <SpIcon name="printer" className="h-4.5 w-4.5" />
                  <span>{tr('Cetak A4', 'Print A4')}</span>
                </a>
                {po.po_status !== 'CANCELLED' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditForm(po)}
                      className="flex h-11 items-center justify-center rounded-xl bg-[#0284C7] text-[13.5px] font-bold text-white"
                    >
                      {po.po_status === 'REJECTED' ? tr('Revisi PO', 'Revise PO') : tr('Edit PO', 'Edit PO')}
                    </button>
                    {!stats.hasAnyReceived && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setCancelTarget(po)}
                        className="flex h-11 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-[13.5px] font-bold text-[#DC2626]"
                      >
                        {tr('Batalkan', 'Cancel')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </ModalDrawer>

      {/* ===================================================================== */}
      {/* MODAL BUAT / EDIT PO (100% EXISTING BUSINESS LOGIC PRESERVED)         */}
      {/* ===================================================================== */}
      {formOpen && (
        <div
          data-testid="po-popup-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) closeForm();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
        >
          <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#0284C7]" />
                <span className="text-[14px] font-bold text-[#0F172A]">
                  {editingPoId
                    ? editingStatus === 'REJECTED'
                      ? `Revisi & Terbitkan Ulang PO — ${header.po_no}`
                      : `Edit Purchase Order — ${header.po_no}`
                    : tr('Buat Purchase Order (PO) Baru', 'Create New Purchase Order (PO)')}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={closeForm}
                aria-label="Tutup Pop-up Purchase Order"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-100 disabled:opacity-50"
              >
                <SpIcon name="x" className="h-4 w-4" />
              </button>
            </div>

            {notice && (
              <div
                className={`mx-5 mt-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-semibold ${
                  notice.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
                    : 'border-rose-200 bg-rose-50 text-[#B91C1C]'
                }`}
              >
                <span>{notice.text}</span>
                <button type="button" onClick={() => setNotice(null)} className="rounded p-1">
                  <SpIcon name="x" className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <form onSubmit={handleSavePo} className="space-y-4 bg-white p-5">
              {/* Header PO */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">Jenis Pajak *</label>
                  <select
                    value={header.tax_type}
                    onChange={(e) => {
                      const nextTax = e.target.value === 'NON-PPN' ? 'NON-PPN' : 'PPN';
                      setHeader((prev) => ({
                        ...prev,
                        tax_type: nextTax,
                        ppn_rate: nextTax === 'PPN' ? '11' : '0',
                      }));
                      if (!editingPoId) void fetchNextPoNumber(nextTax);
                    }}
                    className={`mt-1 w-full ${SP_TYPO.selectDesktop}`}
                  >
                    <option value="PPN">PPN (11%)</option>
                    <option value="NON-PPN">Non-PPN (0%)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">
                    No. PO * <span className="font-normal text-[#64748B]">(bisa edit)</span>
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      required
                      value={header.po_no}
                      onChange={(e) => setHeader({ ...header, po_no: e.target.value })}
                      placeholder="PO/PPN/0461"
                      className={`w-full flex-1 font-mono font-bold ${SP_TYPO.inputDesktop}`}
                    />
                    <button
                      type="button"
                      disabled={generatingNo}
                      onClick={() => void fetchNextPoNumber(header.tax_type)}
                      className="shrink-0 rounded-[9px] border border-[#7DD3FC] bg-[#F0F9FF] px-2.5 text-[12px] font-bold text-[#0369A1] hover:bg-sky-100 disabled:opacity-50"
                    >
                      {generatingNo ? '...' : 'Auto'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">Tanggal PO *</label>
                  <input
                    required
                    type="date"
                    value={header.po_date}
                    onChange={(e) => setHeader({ ...header, po_date: e.target.value })}
                    className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">Delivery Date / ETA</label>
                  <input
                    type="date"
                    value={header.delivery_date}
                    onChange={(e) => setHeader({ ...header, delivery_date: e.target.value })}
                    className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                  />
                </div>
                {header.po_date && header.delivery_date && header.delivery_date < header.po_date && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-900">
                    <p className="font-bold">Delivery Date / ETA lebih awal dari Tanggal PO.</p>
                    <label className="mt-1.5 flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={deliveryException}
                        onChange={(e) => setDeliveryException(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      <span>Gunakan pengecualian terdokumentasi (alasan wajib dicatat di catatan PO)</span>
                    </label>
                    {deliveryException && (
                      <input
                        value={deliveryExceptionReason}
                        onChange={(e) => setDeliveryExceptionReason(e.target.value)}
                        placeholder="Contoh: Pengiriman darurat mendahului penerbitan dokumen PO"
                        className={`mt-2 w-full bg-white ${SP_TYPO.inputDesktop}`}
                      />
                    )}
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#334155]">Vendor / Supplier *</label>
                  <input
                    required
                    list="suqma-vendor-list"
                    value={header.vendor_name}
                    onChange={(e) => handleVendorNameChange(e.target.value)}
                    placeholder="Contoh: CV ARKANA MAJU MANDIRI"
                    className={`mt-1 w-full font-semibold ${SP_TYPO.inputDesktop}`}
                  />
                  <datalist id="suqma-vendor-list">
                    {vendors.map((v) => (
                      <option key={v.vendor_name} value={v.vendor_name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">Mata Uang</label>
                  <select
                    value={header.currency}
                    onChange={(e) => setHeader({ ...header, currency: e.target.value })}
                    className={`mt-1 w-full ${SP_TYPO.selectDesktop}`}
                  >
                    <option value="IDR">IDR</option>
                    <option value="USD">USD</option>
                    <option value="SGD">SGD</option>
                    <option value="EUR">EUR</option>
                    <option value="CNY">CNY</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155]">Payment Term</label>
                  <input
                    value={header.payment_term}
                    onChange={(e) => setHeader({ ...header, payment_term: e.target.value })}
                    placeholder="30 Hari / COD / DP 30%"
                    className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#334155]">Alamat Vendor</label>
                  <textarea
                    rows={2}
                    value={header.vendor_address}
                    onChange={(e) => setHeader({ ...header, vendor_address: e.target.value })}
                    placeholder="Alamat lengkap vendor (tampil di lembar cetak PO)"
                    className="mt-1 w-full rounded-[9px] border border-[#CBD5E1] px-3 py-2 text-[13px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#334155]">Delivery To (Alamat Kirim)</label>
                  <textarea
                    rows={2}
                    value={header.delivery_to_address}
                    onChange={(e) => setHeader({ ...header, delivery_to_address: e.target.value })}
                    className="mt-1 w-full rounded-[9px] border border-[#CBD5E1] px-3 py-2 text-[13px]"
                  />
                </div>
              </div>

              {/* Sumber Item dari Proses Purchasing (Belum PO) */}
              <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-[#92400E]">
                      Pilih Sumber Item dari Proses Purchasing (Status: Belum PO)
                    </p>
                    <p className="text-[11.5px] text-amber-800">
                      {pickMode === 'BY_PP'
                        ? 'Mode Per PP: pilih 1 No. PP agar seluruh item di dalamnya langsung masuk ke PO yang sama.'
                        : 'Mode Per Item: pilih item satu per satu (bisa lintas No. PP).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setPickMode('BY_PP')}
                        className={`rounded-md px-2.5 py-1 text-[11.5px] font-bold transition ${
                          pickMode === 'BY_PP' ? 'bg-amber-600 text-white' : 'text-amber-900 hover:bg-amber-50'
                        }`}
                      >
                        Per No. PP ({groupedQueueByPp.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickMode('BY_ITEM')}
                        className={`rounded-md px-2.5 py-1 text-[11.5px] font-bold transition ${
                          pickMode === 'BY_ITEM' ? 'bg-amber-600 text-white' : 'text-amber-900 hover:bg-amber-50'
                        }`}
                      >
                        Per Item ({availableItems.length})
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQueueDropdownOpen((o) => !o)}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11.5px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      {queueDropdownOpen ? 'Sembunyikan' : 'Tampilkan Daftar'}
                    </button>
                    <button
                      type="button"
                      onClick={addManualLine}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#334155] hover:bg-slate-50"
                    >
                      + Baris Manual
                    </button>
                    {lines.some((l) => l.qty_received === 0) && (
                      <button
                        type="button"
                        onClick={clearUnreceivedLines}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11.5px] font-bold text-[#DC2626]"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                </div>

                {pickMode === 'BY_PP' && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      value={selectedPpDropdown}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedPpDropdown(val);
                        if (val) addAllItemsFromPp(val);
                      }}
                      className="h-10 w-full flex-1 rounded-lg border border-amber-300 bg-white px-3 text-[13px] font-semibold text-[#0F172A]"
                    >
                      <option value="">
                        -- Pilih No. PP untuk masukkan semua item sekaligus ({groupedQueueByPp.length} PP tersedia) --
                      </option>
                      {groupedQueueByPp.map((grp) => {
                        const unpicked = grp.items.filter((it) => !selectedMonIds.has(it.id_monitoring)).length;
                        return (
                          <option key={grp.pp_no} value={grp.pp_no}>
                            {grp.pp_no} — {grp.items.length} item
                            {unpicked === 0 ? ' (Sudah masuk)' : ` (${unpicked} belum masuk)`}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <input
                  type="text"
                  value={queueSearch}
                  onFocus={() => setQueueDropdownOpen(true)}
                  onChange={(e) => {
                    setQueueSearch(e.target.value);
                    setQueueDropdownOpen(true);
                  }}
                  placeholder="Cari No. PP, Item ID, nama barang, atau mesin..."
                  className="h-9 w-full rounded-lg border border-amber-300 bg-white px-3 text-[13px]"
                />

                {queueDropdownOpen && (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-amber-200 bg-white shadow-sm">
                    {queueLoading ? (
                      <p className="py-4 text-center text-[12.5px] text-[#64748B]">Memuat antrean item Belum PO...</p>
                    ) : pickMode === 'BY_PP' ? (
                      filteredPpGroups.length === 0 ? (
                        <p className="py-4 text-center text-[12.5px] text-[#64748B]">Tidak ada No. PP Belum PO yang cocok.</p>
                      ) : (
                        filteredPpGroups.map((grp) => {
                          const unpickedCount = grp.items.filter(
                            (it) => !selectedMonIds.has(it.id_monitoring)
                          ).length;
                          const allPicked = unpickedCount === 0;
                          return (
                            <button
                              key={grp.pp_no}
                              type="button"
                              disabled={allPicked}
                              onClick={() => {
                                setSelectedPpDropdown(grp.pp_no);
                                addAllItemsFromPp(grp.pp_no);
                              }}
                              className={`flex w-full items-start justify-between gap-2 border-b border-slate-100 px-3 py-2.5 text-left text-[12.5px] transition ${
                                allPicked ? 'bg-emerald-50/70 opacity-65' : 'hover:bg-amber-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                    {grp.pp_no}
                                  </span>
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                                    {grp.items.length} item
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {grp.items.slice(0, 4).map((it) => (
                                    <span
                                      key={it.id_monitoring}
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-[#334155]"
                                    >
                                      <strong className="font-mono">{it.item_id}</strong> — {it.description.slice(0, 26)} ({it.qty_ordered} {it.unit})
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white ${
                                  allPicked ? 'bg-[#059669]' : 'bg-[#0284C7]'
                                }`}
                              >
                                {allPicked ? '✓ Masuk' : `+ ${unpickedCount} item`}
                              </span>
                            </button>
                          );
                        })
                      )
                    ) : filteredQueueItems.length === 0 ? (
                      <p className="py-4 text-center text-[12.5px] text-[#64748B]">Tidak ada item Belum PO yang cocok.</p>
                    ) : (
                      filteredQueueItems.map((it) => {
                        const picked = selectedMonIds.has(it.id_monitoring);
                        return (
                          <button
                            key={it.id_monitoring}
                            type="button"
                            disabled={picked}
                            onClick={() => addQueueItemToLines(it)}
                            className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-[12.5px] transition ${
                              picked ? 'bg-emerald-50/70 opacity-65' : 'hover:bg-amber-50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-[#0F172A] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-white">
                                  {it.pp_no}
                                </span>
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-[#0F172A]">
                                  {it.item_id}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate font-semibold text-[#0F172A]">{it.description}</p>
                            </div>
                            <span
                              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white ${
                                picked ? 'bg-[#059669]' : 'bg-[#0284C7]'
                              }`}
                            >
                              {picked ? '✓ Dipilih' : '+ Pilih'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Tabel Item PO Terpilih */}
              <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                <table className="w-full min-w-[700px] border-collapse text-[12.5px]">
                  <thead className="bg-[#0F172A] text-[11.5px] text-white">
                    <tr>
                      <th className="w-10 px-2 py-2 text-center">No</th>
                      <th className="px-2 py-2 text-left">Item &amp; Deskripsi</th>
                      <th className="w-20 px-2 py-2 text-center">Qty</th>
                      <th className="w-20 px-2 py-2 text-center">Satuan</th>
                      <th className="w-36 px-2 py-2 text-right">Unit Price ({header.currency})</th>
                      <th className="w-36 px-2 py-2 text-right">Total ({header.currency})</th>
                      <th className="w-16 px-2 py-2 text-center">Hapus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-[13px] text-[#64748B]">
                          Belum ada item dipilih. Pilih No. PP atau item di atas.
                        </td>
                      </tr>
                    ) : (
                      lines.map((line, idx) => {
                        const lineTotal = roundMoney((Number(line.qty) || 0) * (Number(line.unit_price) || 0));
                        return (
                          <tr key={line.key} className="border-t border-[#E2E8F0] align-top">
                            <td className="px-2 py-2 text-center font-bold text-[#64748B]">{idx + 1}</td>
                            <td className="space-y-1 px-2 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {line.pp_no ? (
                                  <span className="rounded bg-[#0F172A] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-white">
                                    PP: {line.pp_no}
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10.5px] font-bold text-[#334155]">
                                    Manual
                                  </span>
                                )}
                                <input
                                  value={line.item_id}
                                  onChange={(e) =>
                                    setLines((prev) =>
                                      prev.map((r) => (r.key === line.key ? { ...r, item_id: e.target.value } : r))
                                    )
                                  }
                                  readOnly={line.id_monitoring !== null}
                                  className="w-28 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-bold"
                                />
                                {line.qty_received > 0 && (
                                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10.5px] font-bold text-[#047857]">
                                    Diterima: {line.qty_received}
                                  </span>
                                )}
                              </div>
                              <textarea
                                required
                                rows={2}
                                value={line.description}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((r) => (r.key === line.key ? { ...r, description: e.target.value } : r))
                                  )
                                }
                                placeholder="Nama barang / spesifikasi detail..."
                                className="w-full rounded border border-[#CBD5E1] px-2 py-1 text-[12.5px]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                required
                                type="number"
                                min={line.qty_received > 0 ? line.qty_received : 0.01}
                                step="any"
                                value={line.qty}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((r) => (r.key === line.key ? { ...r, qty: e.target.value } : r))
                                  )
                                }
                                className="w-full rounded border border-[#CBD5E1] px-2 py-1 text-center font-bold tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={line.unit}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((r) => (r.key === line.key ? { ...r, unit: e.target.value } : r))
                                  )
                                }
                                className="w-full rounded border border-[#CBD5E1] px-2 py-1 text-center"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                required
                                type="number"
                                min="0"
                                step="any"
                                value={line.unit_price}
                                onChange={(e) =>
                                  setLines((prev) =>
                                    prev.map((r) => (r.key === line.key ? { ...r, unit_price: e.target.value } : r))
                                  )
                                }
                                className="w-full rounded border border-[#CBD5E1] px-2 py-1 text-right font-mono font-semibold tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                              {fmtMoney(lineTotal)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                disabled={line.qty_received > 0}
                                onClick={() => setLines((prev) => prev.filter((r) => r.key !== line.key))}
                                className="rounded border border-rose-200 bg-rose-50 px-2 py-1 font-bold text-[#DC2626] hover:bg-rose-100 disabled:opacity-40"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Notes, Signatories & Totals */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="space-y-2.5 lg:col-span-7">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155]">Notes / Catatan PO</label>
                    <textarea
                      rows={2}
                      value={header.notes}
                      onChange={(e) => setHeader({ ...header, notes: e.target.value })}
                      className="mt-1 w-full rounded-[9px] border border-[#CBD5E1] px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155]">Prepared By</label>
                      <input
                        value={header.prepared_by}
                        onChange={(e) => setHeader({ ...header, prepared_by: e.target.value })}
                        className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155]">Checked By</label>
                      <input
                        value={header.checked_by}
                        onChange={(e) => setHeader({ ...header, checked_by: e.target.value })}
                        placeholder="Opsional"
                        className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155]">Approved By</label>
                      <input
                        value={header.approved_by}
                        onChange={(e) => setHeader({ ...header, approved_by: e.target.value })}
                        placeholder="Direksi / Plant Manager"
                        className={`mt-1 w-full ${SP_TYPO.inputDesktop}`}
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px] lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#64748B]">Subtotal</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                      {header.currency} {fmtMoney(totals.subtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-semibold text-[#64748B]">Discount ({header.currency})</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={header.discount_amount}
                      onChange={(e) => setHeader({ ...header, discount_amount: e.target.value })}
                      className="h-8 w-36 rounded-lg border border-[#CBD5E1] bg-white px-2 text-right font-mono font-semibold tabular-nums"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[#64748B]">PPN</span>
                      {header.tax_type === 'PPN' ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            value={header.ppn_rate}
                            onChange={(e) => setHeader({ ...header, ppn_rate: e.target.value })}
                            className="h-7 w-14 rounded border border-[#CBD5E1] bg-white px-1.5 text-center text-[12px] font-bold tabular-nums"
                          />
                          <span className="text-[12px] text-[#64748B]">%</span>
                        </div>
                      ) : (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-[#334155]">
                          Non-PPN (0%)
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                      {header.currency} {fmtMoney(totals.ppn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#CBD5E1] pt-2 text-[15px]">
                    <span className="font-extrabold text-[#0F172A]">GRAND TOTAL</span>
                    <span className="font-mono font-extrabold tabular-nums text-[#0284C7]">
                      {header.currency} {fmtMoney(totals.grandTotal)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 border-t border-[#E2E8F0] pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={closeForm}
                  className={SP_TYPO.btnSecondary}
                >
                  {tr('Batal', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || lines.length === 0}
                  className={SP_TYPO.btnPrimary}
                >
                  {busy
                    ? tr('Menyimpan...', 'Saving...')
                    : editingPoId
                      ? tr('Simpan Revisi & Terbitkan Ulang PO', 'Save Revision & Reissue PO')
                      : tr(`Simpan & Terbitkan PO (${lines.length} item)`, `Save & Issue PO (${lines.length} items)`)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REJECT PO */}
      <ModalDrawer
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!busy) setRejectTarget(null);
        }}
        title={rejectTarget ? `${tr('Minta Revisi PO', 'Request PO Revision')} — ${rejectTarget.po_no}` : ''}
        subtitle={
          rejectTarget
            ? `${rejectTarget.vendor_name} · ${rejectTarget.currency} ${fmtMoney(rejectTarget.grand_total)}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmReject} className="space-y-3">
          <div>
            <label className="block text-[13px] font-semibold text-[#334155]">
              {tr('Alasan Reject / Catatan Revisi *', 'Rejection / Revision Reason *')}
            </label>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={tr('Contoh: Negosiasi ulang harga satuan atau ganti vendor alternatif...', 'Enter revision notes for Purchasing...')}
              className="mt-1.5 w-full rounded-xl border border-[#CBD5E1] p-3 text-[13.5px] focus:border-[#0284C7] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectTarget(null)}
              className={SP_TYPO.btnSecondary}
            >
              {tr('Batal', 'Cancel')}
            </button>
            <button type="submit" disabled={busy} className={SP_TYPO.btnDanger}>
              {tr('Konfirmasi Reject', 'Confirm Reject')}
            </button>
          </div>
        </form>
      </ModalDrawer>

      {/* CONFIRM CANCEL PO */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        loading={busy}
        danger
        title={cancelTarget ? `${tr('Batalkan PO', 'Cancel PO')} ${cancelTarget.po_no}` : ''}
        message={tr(
          'Seluruh item yang belum diterima Gudang akan dikembalikan ke antrean Belum PO di Proses Purchasing.',
          'All unreceived items will be returned to the Pending PO queue.'
        )}
        confirmLabel={tr('Ya, Batalkan PO', 'Yes, Cancel PO')}
        onConfirm={() => {
          if (cancelTarget) void executeCancelPo(cancelTarget);
        }}
      />
    </div>
  );
}