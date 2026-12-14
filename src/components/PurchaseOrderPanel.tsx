'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

function fmtDate(val?: string | null): string {
  if (!val) return '-';
  return String(val).slice(0, 10);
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

export default function PurchaseOrderPanel({
  userRole,
  userName,
  isSystemAdmin,
  onPoChanged,
  externalCreateTrigger,
  onFormOpenChange,
}: PurchaseOrderPanelProps) {
  const allowReject = canRejectPurchaseOrder(userRole, isSystemAdmin);

  const [poList, setPoList] = useState<PoDocRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, issued: 0, rejected: 0, cancelled: 0 });
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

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

  // Reject dialog state
  const [rejectTarget, setRejectTarget] = useState<PoDocRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        limit: '30',
      });
      if (query.trim()) qs.set('q', query.trim());
      const res = await fetch(`/api/sparepart/purchase-orders?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat daftar Purchase Order.' });
        return;
      }
      setPoList(Array.isArray(d.data) ? d.data : []);
      if (d.counts) setCounts(d.counts);
      setTotalPages(Number(d.pagination?.totalPages ?? 1));
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server saat memuat Purchase Order.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page, query]);

  useEffect(() => {
    void loadList();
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

  const lastCreateTriggerRef = useRef<number>(externalCreateTrigger ?? 0);
  const openCreateRef = useRef<() => void>(() => {});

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
  }, [formOpen, busy]);

  useEffect(() => {
    if (
      typeof externalCreateTrigger === 'number' &&
      externalCreateTrigger > 0 &&
      externalCreateTrigger !== lastCreateTriggerRef.current
    ) {
      lastCreateTriggerRef.current = externalCreateTrigger;
      openCreateRef.current();
    }
  }, [externalCreateTrigger]);

  function openCreateForm() {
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
  }

  openCreateRef.current = openCreateForm;

  function openEditForm(po: PoDocRow) {
    setNotice(null);
    setEditingPoId(po.id_po);
    setEditingStatus(po.po_status);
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

  function closeForm() {
    setFormOpen(false);
    setEditingPoId(null);
    setEditingStatus('');
    setLines([]);
    setQueueSearch('');
    setSelectedPpDropdown('');
    setQueueDropdownOpen(false);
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

  function handleVendorNameChange(val: string) {
    const matched = vendors.find((v) => v.vendor_name.toLowerCase() === val.trim().toLowerCase());
    setHeader((prev) => ({
      ...prev,
      vendor_name: val,
      vendor_address: matched?.vendor_address || prev.vendor_address,
      vendor_contact: matched?.vendor_contact || prev.vendor_contact,
    }));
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
        grp = {
          pp_no: key,
          items: [],
          spks: [],
          equipments: [],
          supplier: null,
        };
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
          (it) =>
            it.item_id.toLowerCase().includes(q) ||
            it.description.toLowerCase().includes(q)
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
    const ppnRate = header.tax_type === 'PPN' ? Math.max(0, Number(header.ppn_rate) || 0) : 0;
    const ppn = roundMoney((dpp * ppnRate) / 100);
    const grandTotal = roundMoney(dpp + ppn);
    return { subtotal, discount, dpp, ppnRate, ppn, grandTotal };
  }, [lines, header.discount_amount, header.tax_type, header.ppn_rate]);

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

    setBusy(true);
    setNotice(null);
    try {
      const payload = {
        ...(editingPoId ? { id_po: editingPoId, action: 'EDIT_REISSUE' } : {}),
        ...header,
        discount_amount: Number(header.discount_amount) || 0,
        ppn_rate: header.tax_type === 'PPN' ? Number(header.ppn_rate) || 11 : 0,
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
      await loadList();
      onPoChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelPo(po: PoDocRow) {
    if (
      !window.confirm(
        `Batalkan PO ${po.po_no}? Seluruh item yang belum diterima Gudang akan dikembalikan ke antrean Belum PO di Proses Purchasing.`
      )
    ) {
      return;
    }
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
      await loadList();
      onPoChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded px-1.5 py-0.5 text-[11px] hover:bg-black/5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Ringkasan Status & Tombol Buat PO */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Dokumen Purchase Order (PO)</h2>
            <p className="text-[11px] text-slate-600">
              Khusus Purchasing, Plant Manager &amp; Admin Sistem • Pilih item dari Proses Purchasing (Belum PO) untuk menerbitkan PO resmi.
            </p>
          </div>
          {!formOpen && (
            <button
              type="button"
              onClick={openCreateForm}
              className="rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-800"
            >
              + Buat Purchase Order (PO)
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { key: 'ALL', label: 'Semua PO', count: counts.total, tone: 'slate' },
            { key: 'ISSUED', label: 'Sudah PO', count: counts.issued, tone: 'indigo' },
            { key: 'REJECTED', label: 'Perlu Revisi', count: counts.rejected, tone: 'rose' },
            { key: 'CANCELLED', label: 'Dibatalkan', count: counts.cancelled, tone: 'amber' },
          ].map((tile) => {
            const active = statusFilter === tile.key;
            return (
              <button
                key={tile.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tile.key);
                  setPage(1);
                }}
                className={`rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                    : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold">{tile.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-800 border border-slate-200'
                    }`}
                  >
                    {tile.count}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Form Buat / Edit PO */}
      {formOpen && (
        <div
          data-testid="po-popup-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) closeForm();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
        >
          <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-600" />
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                  {editingPoId
                    ? editingStatus === 'REJECTED'
                      ? `Revisi & Terbitkan Ulang PO — ${header.po_no}`
                      : `Edit Purchase Order — ${header.po_no}`
                    : 'Buat Purchase Order (PO) Baru'}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={closeForm}
                aria-label="Tutup Pop-up Purchase Order"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                ✕ Tutup
              </button>
            </div>
            {notice && (
              <div
                className={`mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  notice.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="rounded px-1.5 py-0.5 text-[11px] hover:bg-black/5"
                >
                  ✕
                </button>
              </div>
            )}
        <form
          onSubmit={handleSavePo}
          className="space-y-4 bg-white p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {editingPoId
                  ? editingStatus === 'REJECTED'
                    ? `Revisi & Terbitkan Ulang PO — ${header.po_no}`
                    : `Edit Purchase Order — ${header.po_no}`
                  : 'Buat Purchase Order (PO) Baru'}
              </h3>
              <p className="text-[11px] text-slate-600">
                Begitu disimpan, status item terpilih pada Proses Purchasing otomatis naik menjadi <strong>Sudah PO</strong> dan siap diterima Gudang.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              ✕ Tutup
            </button>
          </div>

          {/* Header PO */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Jenis Pajak *</label>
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="PPN">PPN (11%)</option>
                <option value="NON-PPN">Non-PPN (0%)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">
                No. PO * <span className="font-normal text-slate-500">(bisa edit manual)</span>
              </label>
              <div className="mt-1 flex gap-1">
                <input
                  required
                  value={header.po_no}
                  onChange={(e) => setHeader({ ...header, po_no: e.target.value })}
                  placeholder="PO/PPN/0461"
                  className="w-full flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-bold"
                />
                <button
                  type="button"
                  disabled={generatingNo}
                  onClick={() => void fetchNextPoNumber(header.tax_type)}
                  title="Generate nomor PO otomatis"
                  className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {generatingNo ? '...' : 'Auto'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Tanggal PO *</label>
              <input
                required
                type="date"
                value={header.po_date}
                onChange={(e) => setHeader({ ...header, po_date: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Delivery Date / ETA</label>
              <input
                type="date"
                value={header.delivery_date}
                onChange={(e) => setHeader({ ...header, delivery_date: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Vendor / Supplier *</label>
              <input
                required
                list="suqma-vendor-list"
                value={header.vendor_name}
                onChange={(e) => handleVendorNameChange(e.target.value)}
                placeholder="Contoh: CV ARKANA MAJU MANDIRI"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
              />
              <datalist id="suqma-vendor-list">
                {vendors.map((v) => (
                  <option key={v.vendor_name} value={v.vendor_name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Mata Uang</label>
              <select
                value={header.currency}
                onChange={(e) => setHeader({ ...header, currency: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="IDR">IDR</option>
                <option value="USD">USD</option>
                <option value="SGD">SGD</option>
                <option value="EUR">EUR</option>
                <option value="CNY">CNY</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Payment Term</label>
              <input
                value={header.payment_term}
                onChange={(e) => setHeader({ ...header, payment_term: e.target.value })}
                placeholder="Contoh: 30 Hari / COD / DP 30%"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Alamat Vendor</label>
              <textarea
                rows={2}
                value={header.vendor_address}
                onChange={(e) => setHeader({ ...header, vendor_address: e.target.value })}
                placeholder="Alamat lengkap vendor (tampil di lembar cetak PO)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Delivery To (Alamat Kirim)</label>
              <textarea
                rows={2}
                value={header.delivery_to_address}
                onChange={(e) => setHeader({ ...header, delivery_to_address: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* Dropdown Item dari Proses Purchasing (Belum PO) */}
          <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-amber-950">
                  Pilih Sumber Item dari Proses Purchasing (Status: Belum PO)
                </p>
                <p className="text-[11px] text-amber-800">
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
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      pickMode === 'BY_PP'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'text-amber-900 hover:bg-amber-50'
                    }`}
                  >
                    Per No. PP ({groupedQueueByPp.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickMode('BY_ITEM')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      pickMode === 'BY_ITEM'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'text-amber-900 hover:bg-amber-50'
                    }`}
                  >
                    Per Item ({availableItems.length})
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setQueueDropdownOpen((o) => !o)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  {queueDropdownOpen ? 'Sembunyikan Daftar' : 'Tampilkan Daftar'}
                </button>
                <button
                  type="button"
                  onClick={addManualLine}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  + Baris Manual
                </button>
                {lines.some((l) => l.qty_received === 0) && (
                  <button
                    type="button"
                    onClick={clearUnreceivedLines}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Kosongkan Item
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
                  className="w-full flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="">
                    -- Pilih No. PP untuk masukkan semua item sekaligus ({groupedQueueByPp.length} PP tersedia) --
                  </option>
                  {groupedQueueByPp.map((grp) => {
                    const unpicked = grp.items.filter((it) => !selectedMonIds.has(it.id_monitoring)).length;
                    const eqLabel =
                      grp.equipments.length > 0 ? ` • ${grp.equipments.slice(0, 2).join(', ')}` : '';
                    return (
                      <option key={grp.pp_no} value={grp.pp_no}>
                        {grp.pp_no} — {grp.items.length} item
                        {unpicked === 0 ? ' (Sudah masuk semua)' : ` (${unpicked} belum masuk)`}
                        {eqLabel}
                      </option>
                    );
                  })}
                </select>
                {selectedPpDropdown && (
                  <button
                    type="button"
                    onClick={() => addAllItemsFromPp(selectedPpDropdown)}
                    className="shrink-0 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                  >
                    + Tarik Semua Item PP Ini
                  </button>
                )}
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
              placeholder={
                pickMode === 'BY_PP'
                  ? 'Cari No. PP, nama barang di dalamnya, atau mesin...'
                  : 'Cari No. PP, Item ID, nama barang, atau mesin dari antrean Proses Purchasing...'
              }
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
            />

            {queueDropdownOpen && (
              <div className="max-h-60 overflow-y-auto rounded-lg border border-amber-200 bg-white shadow-sm">
                {queueLoading ? (
                  <p className="py-4 text-center text-xs text-slate-500">Memuat antrean item Belum PO...</p>
                ) : pickMode === 'BY_PP' ? (
                  filteredPpGroups.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      Tidak ada No. PP berstatus Belum PO yang cocok.
                    </p>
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
                          className={`flex w-full items-start justify-between gap-2 border-b border-slate-100 px-3 py-2.5 text-left text-xs transition ${
                            allPicked ? 'bg-emerald-50/70 opacity-65' : 'hover:bg-amber-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                                {grp.pp_no}
                              </span>
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                {grp.items.length} item
                              </span>
                              {grp.spks.map((spk) => (
                                <span
                                  key={`${grp.pp_no}-spk-${spk}`}
                                  className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700"
                                >
                                  SPK #{spk}
                                </span>
                              ))}
                              {grp.equipments.length > 0 && (
                                <span className="truncate text-[10px] text-slate-500">
                                  Mesin: {grp.equipments.slice(0, 2).join(', ')}
                                  {grp.equipments.length > 2 ? ` +${grp.equipments.length - 2}` : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {grp.items.slice(0, 4).map((it) => (
                                <span
                                  key={it.id_monitoring}
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700"
                                >
                                  <strong className="font-mono">{it.item_id}</strong> —{' '}
                                  {it.description.slice(0, 26)}
                                  {it.description.length > 26 ? '…' : ''} ({it.qty_ordered} {it.unit})
                                </span>
                              ))}
                              {grp.items.length > 4 && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  +{grp.items.length - 4} item lainnya
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span
                              className={`inline-block rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                                allPicked ? 'bg-emerald-600 text-white' : 'bg-indigo-700 text-white'
                              }`}
                            >
                              {allPicked
                                ? '✓ Semua Masuk'
                                : unpickedCount === grp.items.length
                                  ? `+ Semua (${grp.items.length} item)`
                                  : `+ Sisa (${unpickedCount}/${grp.items.length})`}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )
                ) : filteredQueueItems.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    Tidak ada item Belum PO yang cocok.
                  </p>
                ) : (
                  filteredQueueItems.map((it) => {
                    const picked = selectedMonIds.has(it.id_monitoring);
                    return (
                      <button
                        key={it.id_monitoring}
                        type="button"
                        disabled={picked}
                        onClick={() => addQueueItemToLines(it)}
                        className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs transition ${
                          picked ? 'bg-emerald-50/70 opacity-65' : 'hover:bg-amber-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                              {it.pp_no}
                            </span>
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-800">
                              {it.item_id}
                            </span>
                            {it.no_spk && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                SPK #{it.no_spk}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate font-semibold text-slate-900">{it.description}</p>
                          <p className="truncate text-[10px] text-slate-500">
                            Mesin: {it.equipment || 'GENERAL'} • Urgensi: {it.urgency || 'Normal'}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="block font-bold text-slate-900">
                            {it.qty_ordered} {it.unit}
                          </span>
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              picked ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white'
                            }`}
                          >
                            {picked ? '✓ Dipilih' : '+ Pilih'}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Tabel Item PO Terpilih */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[700px] border-collapse text-xs">
              <thead className="bg-slate-900 text-[11px] text-white">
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
                    <td colSpan={7} className="px-3 py-6 text-center text-xs text-slate-500">
                      Belum ada item dipilih. Klik item pada daftar <strong>Proses Purchasing (Belum PO)</strong> di atas.
                    </td>
                  </tr>
                ) : (
                  lines.map((line, idx) => {
                    const lineTotal = roundMoney((Number(line.qty) || 0) * (Number(line.unit_price) || 0));
                    return (
                      <tr key={line.key} className="border-t border-slate-200 align-top">
                        <td className="px-2 py-2 text-center font-bold text-slate-600">{idx + 1}</td>
                        <td className="px-2 py-2 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {line.pp_no ? (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                PP: {line.pp_no}
                              </span>
                            ) : (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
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
                              className="w-28 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold"
                            />
                            {line.qty_received > 0 && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                Sudah diterima: {line.qty_received}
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
                            placeholder="Nama barang / spesifikasi detail untuk vendor..."
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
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
                            className="w-full rounded border border-slate-300 px-2 py-1 text-center text-xs font-bold"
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
                            className="w-full rounded border border-slate-300 px-2 py-1 text-center text-xs"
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
                            className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs font-semibold"
                          />
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-slate-900">
                          {fmtMoney(lineTotal)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={line.qty_received > 0}
                            onClick={() => setLines((prev) => prev.filter((r) => r.key !== line.key))}
                            title={
                              line.qty_received > 0
                                ? 'Item sudah memiliki penerimaan barang di Gudang'
                                : 'Hapus item dari PO'
                            }
                            className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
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

          {/* Catatan, Penandatangan & Kalkulasi Total / Diskon / PPN */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="space-y-2.5 lg:col-span-7">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Notes / Catatan PO</label>
                <textarea
                  rows={2}
                  value={header.notes}
                  onChange={(e) => setHeader({ ...header, notes: e.target.value })}
                  placeholder="Catatan pengiriman, spesifikasi khusus, atau instruksi tagihan..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Prepared By</label>
                  <input
                    value={header.prepared_by}
                    onChange={(e) => setHeader({ ...header, prepared_by: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Checked By</label>
                  <input
                    value={header.checked_by}
                    onChange={(e) => setHeader({ ...header, checked_by: e.target.value })}
                    placeholder="Opsional"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Approved By</label>
                  <input
                    value={header.approved_by}
                    onChange={(e) => setHeader({ ...header, approved_by: e.target.value })}
                    placeholder="Direksi / Plant Manager"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs lg:col-span-5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">TOTAL (Subtotal)</span>
                <span className="font-mono font-bold text-slate-900">
                  {header.currency} {fmtMoney(totals.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-slate-600">DISCOUNT ({header.currency})</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={header.discount_amount}
                  onChange={(e) => setHeader({ ...header, discount_amount: e.target.value })}
                  className="w-36 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-semibold"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-600">PPN</span>
                  {header.tax_type === 'PPN' ? (
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        value={header.ppn_rate}
                        onChange={(e) => setHeader({ ...header, ppn_rate: e.target.value })}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center text-[11px] font-bold"
                      />
                      <span className="text-[11px] text-slate-500">%</span>
                    </div>
                  ) : (
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      Non-PPN (0%)
                    </span>
                  )}
                </div>
                <span className="font-mono font-bold text-slate-900">
                  {header.currency} {fmtMoney(totals.ppn)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-300 pt-2 text-sm">
                <span className="font-extrabold text-slate-900">GRAND TOTAL</span>
                <span className="font-mono font-extrabold text-indigo-800">
                  {header.currency} {fmtMoney(totals.grandTotal)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={closeForm}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Batal / Tutup
            </button>
            <button
              type="submit"
              disabled={busy || lines.length === 0}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {busy
                ? 'Menyimpan...'
                : editingPoId
                  ? 'Simpan Revisi & Terbitkan Ulang PO'
                  : `Simpan & Terbitkan PO (${lines.length} item)`}
            </button>
          </div>
        </form>
          </div>
        </div>
      )}

      {/* Daftar Dokumen Purchase Order */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Cari No. PO, Vendor, No. PP, atau kode/nama barang..."
            className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void loadList()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Muat Ulang
          </button>
        </div>

        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Memuat daftar Purchase Order...</p>
        ) : poList.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Belum ada dokumen Purchase Order pada filter ini. Klik <strong>+ Buat Purchase Order (PO)</strong> untuk membuat PO baru.
          </p>
        ) : (
          <div className="space-y-2.5">
            {poList.map((po) => {
              const hasAnyReceived = po.items.some((i) => Number(i.qty_received ?? 0) > 0);
              const allDelivered =
                po.items.length > 0 &&
                po.items.every((i) => i.monitoring_status === 'Delivered' || Number(i.qty_remaining ?? 0) <= 0);
              const ppList = [...new Set(po.items.map((i) => i.pp_no).filter(Boolean))];

              return (
                <div
                  key={po.id_po}
                  className={`rounded-xl border p-3.5 ${
                    po.po_status === 'REJECTED'
                      ? 'border-rose-300 bg-rose-50/40'
                      : po.po_status === 'CANCELLED'
                        ? 'border-slate-200 bg-slate-50/70 opacity-75'
                        : 'border-slate-200 bg-slate-50/30'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-indigo-700 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                          {po.po_no}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                            po.po_status === 'ISSUED'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : po.po_status === 'REJECTED'
                                ? 'border-rose-300 bg-rose-100 text-rose-800'
                                : 'border-slate-300 bg-slate-200 text-slate-700'
                          }`}
                        >
                          {po.po_status === 'ISSUED'
                            ? 'Sudah PO'
                            : po.po_status === 'REJECTED'
                              ? 'Perlu Revisi (Rejected)'
                              : 'Dibatalkan'}
                        </span>
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {po.tax_type === 'NON-PPN' ? 'Non-PPN' : `PPN ${po.ppn_rate}%`}
                        </span>
                        {po.po_status === 'ISSUED' && hasAnyReceived && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                            {allDelivered ? 'Gudang: Selesai Diterima' : 'Gudang: Parsial'}
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-bold text-slate-900">{po.vendor_name}</p>
                      <p className="text-[11px] text-slate-600">
                        Tgl PO: <strong>{fmtDate(po.po_date)}</strong> • Delivery: <strong>{fmtDate(po.delivery_date)}</strong> • Term: {po.payment_term || '-'} • PIC: {po.prepared_by || '-'}
                      </p>
                      {ppList.length > 0 && (
                        <p className="text-[11px] text-slate-600">
                          Ref. No. PP: <span className="font-mono font-semibold text-slate-800">{ppList.join(', ')}</span>
                        </p>
                      )}
                      <p className="text-xs font-extrabold text-indigo-900">
                        Grand Total: {po.currency} {fmtMoney(po.grand_total)}{' '}
                        <span className="font-normal text-[11px] text-slate-500">
                          ({po.items.length} item • Subtotal {fmtMoney(po.subtotal)}
                          {po.discount_amount > 0 ? ` • Diskon ${fmtMoney(po.discount_amount)}` : ''}
                          {po.ppn_amount > 0 ? ` • PPN ${fmtMoney(po.ppn_amount)}` : ''})
                        </span>
                      </p>

                      {po.po_status === 'REJECTED' && po.rejection_reason && (
                        <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800">
                          Catatan Reject ({po.rejected_by || 'Plant Manager'}): {po.rejection_reason}
                        </p>
                      )}

                      {po.items.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {po.items.map((it) => (
                            <span
                              key={it.id_po_item}
                              className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-700"
                            >
                              <strong className="font-mono">{it.item_id}</strong> — {it.description.slice(0, 38)}
                              {it.description.length > 38 ? '…' : ''} ({it.qty} {it.unit} @ {fmtMoney(it.unit_price)})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2 sm:shrink-0 sm:justify-end sm:border-t-0 sm:pt-0">
                      <a
                        href={`/api/sparepart/purchase-orders/print?id_po=${po.id_po}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                      >
                        Cetak PO (A4)
                      </a>
                      {po.po_status !== 'CANCELLED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEditForm(po)}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50 ${
                            po.po_status === 'REJECTED'
                              ? 'bg-amber-600 hover:bg-amber-700'
                              : 'bg-sky-600 hover:bg-sky-700'
                          }`}
                        >
                          {po.po_status === 'REJECTED' ? 'Edit & Terbitkan Ulang' : 'Edit PO'}
                        </button>
                      )}
                      {allowReject && po.po_status === 'ISSUED' && !hasAnyReceived && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRejectTarget(po);
                            setRejectReason('');
                          }}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      )}
                      {po.po_status !== 'CANCELLED' && !hasAnyReceived && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCancelPo(po)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                        >
                          Batalkan
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
          >
            ← Sebelumnya
          </button>
          <span className="text-slate-600">
            Hal {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
          >
            Berikutnya →
          </button>
        </div>
      </div>

      {/* Modal Reject PO (Plant Manager / Admin Sistem) */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Reject / Minta Revisi PO — {rejectTarget.po_no}
            </h3>
            <p className="text-xs text-slate-600">
              Vendor: <strong>{rejectTarget.vendor_name}</strong> • Total: {rejectTarget.currency}{' '}
              {fmtMoney(rejectTarget.grand_total)}. Purchasing akan dapat mengedit dan menerbitkan ulang PO ini.
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">
                Alasan Reject / Catatan Revisi *
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Negosiasi ulang harga satuan atau ganti vendor alternatif..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Konfirmasi Reject
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
