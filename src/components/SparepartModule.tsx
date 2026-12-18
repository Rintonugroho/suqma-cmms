'use client';
import DraggableFabDock from '@/components/DraggableFabDock';
import { fetchMasterCached, getCachedPartCategories, invalidateMasterCache, setCachedPartCategories, useDebouncedValue } from '@/lib/clientCache';
import dynamic from 'next/dynamic';

import { useRef as useScanRef } from 'react';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';

import PartCategoryPicker, { type CreatedPartCategory } from '@/components/PartCategoryPicker';

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { canApprovePp,
  canCheckPp,
  canCreatePp,
  canExecuteMaintenance,
  canManageInventory,
  canManagePo,
  canAccessPurchaseOrder,
  canPostOpname,
  getRoleLabel,
  normalizeRole,
  type UserRole, canRegisterMasterPart, canEditMasterPart, canManageUsers } from '@/lib/roles';
import PartEditModal, { type PartCategoryOption } from '@/components/PartEditModal';
import { MASTER_UNIT_GROUPS, findMasterUnit } from '@/lib/units';

const DynamicModuleLoader = () => (
  <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500 shadow-sm">
    Memuat modul...
  </div>
);
const PurchaseOrderPanel = dynamic(() => import('@/components/PurchaseOrderPanel'), { loading: DynamicModuleLoader });

export type SparepartSubTab = 'KATALOG' | 'TRANSAKSI' | 'PR' | 'PO' | 'PO_DOC' | 'OPNAME';

interface SparepartModuleProps {
  isSystemAdmin?: boolean;
  activeTab: SparepartSubTab;
  onChangeTab: (tab: SparepartSubTab) => void;
  userRole: UserRole;
  userName: string;
}

interface PartRow {
  item_id: string;
  category: string;
  type_name: string | null;
  sub_category: string | null;
  descriptions: string;
  unit: string;
  kode_equipment: string | null;
  equipment: string | null;
  sub_equipment?: string | null;
  usages?: PartUsage[];
  location: string | null;
  min_stock: number;
  max_stock: number | null;
  lead_time_days: number;
  local_import: string;
  risk_level: string;
  default_supplier: string | null;
  current_stock: number;
  is_critical: boolean;
  aktif: boolean;
}

interface SummaryData {
  total_items?: number;
  low_stock?: number;
  out_of_stock?: number;
  critical_items?: number;
  critical_reorder?: number;
  menunggu_check_mgr?: number;
  menunggu_approve_pm?: number;
  approved_plant_mgr?: number;
  siap_po?: number;
  dalam_proses_po?: number;
}

interface TeknisiOption {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role?: string | null;
}

interface SpkOption {
  no_spk: number;
  jenis_spk: string;
  status: string;
  tanggal: string | null;
  equipment: string | null;
  sub_equipment: string | null;
  kode_sub_equipment: string | null;
  teknisi: string | null;
  masalah: string | null;
}

interface EquipOption {
  kode_equipment: string;
  equipment: string;
}

interface SubEquipOption {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
}

interface PartUsage {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
}

interface TxRow {
  id_tx: number;
  tx_code: string;
  tx_type: string;
  tx_date: string;
  item_id: string;
  descriptions: string;
  qty: number;
  stock_before: number | null;
  stock_after: number | null;
  unit: string;
  no_spk: number | null;
  equipment: string | null;
  kode_equipment?: string | null;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
  technician_name: string | null;
  purpose: string | null;
  po_no: string | null;
  pp_no: string | null;
  supplier: string | null;
  condition_status: string | null;
  checked_by: string | null;
  remark: string | null;
  created_by: string | null;
}

interface PrRow {
  id_pp: number;
  pp_no: string;
  line_no: number;
  pp_date: string;
  no_spk: number | null;
  kode_equipment: string | null;
  equipment: string | null;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
  item_id: string;
  description: string;
  qty: number;
  stock_at_request: number;
  current_stock_now: number;
  unit: string;
  purpose: string;
  urgency: string;
  local_import: string;
  required_date: string | null;
  kategori_pembelian: string;
  remark: string | null;
  approval_status: string;
  created_by: string;
  created_at: string;
  checked_by: string | null;
  checked_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  id_monitoring: number | null;
  po_no: string | null;
  po_status: string | null;
}

interface PoRow {
  id_monitoring: number;
  pp_id: number | null;
  pp_no: string;
  kode_equipment: string | null;
  equipment: string | null;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
  item_id: string;
  description: string;
  unit: string;
  current_stock: number;
  location?: string | null;
  qty_ordered: number;
  qty_received: number;
  qty_remaining: number;
  local_import: string;
  urgency: string;
  supplier: string | null;
  po_no: string | null;
  po_date: string | null;
  eta_date: string | null;
  current_status: string;
  pic_purchasing: string | null;
  remark: string | null;
  no_spk: number | null;
  pp_date: string | null;
  pp_created_by: string | null;
  pp_checked_by: string | null;
  pp_checked_at: string | null;
  pp_approved_by: string | null;
  pp_approved_at: string | null;
  version: number;
}

interface OpnameRow {
  audit_id: string;
  batch_id?: string | null;
  opname_date: string;
  item_id: string;
  description: string;
  unit: string;
  location: string | null;
  system_stock: number;
  actual_stock: number;
  difference: number;
  status_selisih: string | null;
  physical_condition: string | null;
  process_status: string;
  checked_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  remark: string | null;
  captured_at?: string | null;
  stock_before_posting?: number | null;
  stock_after_posting?: number | null;
  pending_movement?: number;
}

interface PrDraftLine {
  item_id: string;
  label: string;
  qty: string;
  equipment: string;
  kode_equipment: string;
  remark: string;
  unit?: string;
  kode_sub_equipment?: string;
  sub_equipment?: string;
  usages?: PartUsage[];
}

const SERVICE_GROUPS: Array<{ code: string; label: string; examples: string }> = [
  { code: 'SVC-MCH', label: 'Machining / Bubut', examples: 'Perbaikan shaft, bubut ulir, boring housing, grinding shaft' },
  { code: 'SVC-FAB', label: 'Fabrikasi & Welding', examples: 'Pembuatan bracket, cover mesin, frame, pengelasan komponen' },
  { code: 'SVC-MTR', label: 'Motor & Generator', examples: 'Rewinding motor, overhaul motor, pengujian insulasi' },
  { code: 'SVC-ELK', label: 'Perbaikan Elektronik', examples: 'Perbaikan inverter, PLC, HMI, power supply' },
  { code: 'SVC-OVH', label: 'Overhaul Mesin', examples: 'Overhaul bunching, gearbox, extruder, kompresor' },
  { code: 'SVC-HYP', label: 'Hidrolik & Pneumatik', examples: 'Overhaul cylinder, perbaikan hydraulic pump, pengujian kebocoran' },
  { code: 'SVC-ALB', label: 'Alignment & Balancing', examples: 'Shaft alignment, dynamic balancing rotor, pemeriksaan vibrasi' },
  { code: 'SVC-KAL', label: 'Kalibrasi & Pengujian', examples: 'Kalibrasi alat ukur, pengujian kelistrikan, pengujian material' },
  { code: 'SVC-INS', label: 'Instalasi & Relokasi', examples: 'Instalasi mesin, pembongkaran, pemindahan, pemasangan kembali' },
  { code: 'SVC-KEL', label: 'Kelistrikan & Otomasi', examples: 'Modifikasi panel, instalasi kabel, pemrograman PLC/HMI' },
  { code: 'SVC-CLN', label: 'Pembersihan Industri', examples: 'Cleaning heat exchanger, cooling tower, tangki, pipa' },
  { code: 'SVC-TNA', label: 'Tenaga Ahli & Sewa Alat', examples: 'Kunjungan engineer maker, jasa teknisi, sewa crane/forklift' },
];

const PO_STATUS_OPTIONS = [
  'Siap Dibuat PO',
  'PO Diajukan Direksi',
  'In Order',
  'Partial Received',
  'Delivered',
  'Cancelled',
];

const PO_MANUAL_STATUS_OPTIONS = [
  'Siap Dibuat PO',
  'PO Diajukan Direksi',
  'In Order',
  'Cancelled',
];

function createTxRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `WEB-${crypto.randomUUID()}`;
  }
  return `WEB-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function fmtDate(val?: string | null): string {
  if (!val) return '-';
  return String(val).slice(0, 10);
}

function fmtDateTime(val?: string | null): string {
  if (!val) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(val));
  } catch {
    return String(val).slice(0, 16);
  }
}

function ppStatusMeta(status: string): { label: string; cls: string } {
  switch (status) {
    case 'MENUNGGU_CHECK_MGR':
      return { label: 'Menunggu Check Mgr', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    case 'MENUNGGU_APPROVE_PM':
      return { label: 'Menunggu Approve Plant Mgr', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
    case 'APPROVED_PLANT_MGR':
      return { label: 'Approved Plant Mgr', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    case 'REJECTED':
      return { label: 'Ditolak / Revisi', cls: 'bg-rose-100 text-rose-800 border-rose-200' };
    default:
      return { label: status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

function poStatusCls(status: string): string {
  switch (status) {
    case 'Siap Dibuat PO':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'PO Diajukan Direksi':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    case 'In Order':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'Partial Received':
      return 'bg-orange-100 text-orange-800 border-orange-200';
    case 'Delivered':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Cancelled':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function formatPoStatusLabel(status: string): string {
  switch (status) {
    case 'Siap Dibuat PO':
    case 'PO Diajukan Direksi':
      return 'Belum PO';
    case 'In Order':
      return 'Sudah PO';
    case 'Partial Received':
      return 'Sudah PO (Parsial)';
    case 'Delivered':
      return 'Sudah PO (Selesai)';
    case 'Cancelled':
      return 'Dibatalkan';
    default:
      return status || '-';
  }
}

export default function SparepartModule({
  isSystemAdmin = false,
  activeTab,
  onChangeTab,
  userRole,
  userName,
}: SparepartModuleProps) {
  const role = normalizeRole(userRole);
  const allowInv = canManageInventory(role);
  const allowRegisterPart = canRegisterMasterPart(userRole, isSystemAdmin);
  const allowEditPart = canEditMasterPart(userRole, isSystemAdmin);
  const allowPartExcelAdmin = canManageUsers(userRole, isSystemAdmin);
  const allowOut = canExecuteMaintenance(role);
  const allowCreatePr = canCreatePp(role);
  const allowCheckPr = canCheckPp(role);
  const allowApprovePr = canApprovePp(role);
  const allowManagePo = canManagePo(role);
  const allowPostOp = canPostOpname(role);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Summary & meta
  const [summary, setSummary] = useState<SummaryData>({});
  const [equipOptions, setEquipOptions] = useState<EquipOption[]>([]);
  const [subEquipOptions, setSubEquipOptions] = useState<SubEquipOption[]>([]);
  const [newPartUsages, setNewPartUsages] = useState<PartUsage[]>([]);

  // 1. Katalog state
  const [parts, setParts] = useState<PartRow[]>([]);
  const [partsLoading, setPartsLoading] = useState(false);
  const [partQuery, setPartQuery] = useState('');
  const debouncedPartQuery = useDebouncedValue(partQuery, 300);
  const [partCat, setPartCat] = useState('ALL');
  const [partStatus, setPartStatus] = useState('ALL');
  const [partEquip, setPartEquip] = useState('ALL');
  const [partCategories, setPartCategories] = useState<PartCategoryOption[]>([]);
  const [partPage, setPartPage] = useState(1);
  const [partTotalPages, setPartTotalPages] = useState(1);
  const [partTotal, setPartTotal] = useState(0);
  const [showNewPart, setShowNewPart] = useState(false);
  const [partExportingTpl, setPartExportingTpl] = useState(false);
  const [showPartImportModal, setShowPartImportModal] = useState(false);
  const [partImportFile, setPartImportFile] = useState<File | null>(null);
  const [partImportMode, setPartImportMode] = useState<'SKIP' | 'UPDATE'>('SKIP');
  const [partImportBusy, setPartImportBusy] = useState(false);
  const [partImportReport, setPartImportReport] = useState<{
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
    errorCount: number;
    errors: Array<{ row: number; item_id: string; reason: string }>;
  } | null>(null);
  const partImportFileRef = useRef<HTMLInputElement | null>(null);

  async function handleDownloadPartTemplate() {
    setPartExportingTpl(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/parts/template', { cache: 'no-store' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Gagal mengunduh template Excel sparepart.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Template_Import_Sparepart_SUQMA_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setPartExportingTpl(false);
    }
  }

  async function handleImportPartsExcel(e: React.FormEvent) {
    e.preventDefault();
    if (!partImportFile) {
      setNotice({ type: 'err', text: 'Pilih file Excel (.xlsx) terlebih dahulu.' });
      return;
    }
    setPartImportBusy(true);
    setNotice(null);
    setPartImportReport(null);
    try {
      const fd = new FormData();
      fd.append('file', partImportFile);
      fd.append('duplicate_mode', allowEditPart ? partImportMode : 'SKIP');

      const res = await fetch('/api/sparepart/parts/import', {
        method: 'POST',
        body: fd,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal mengimpor file Excel sparepart.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Import sparepart dari Excel selesai.' });
      setPartImportReport({
        insertedCount: Number(d.insertedCount ?? 0),
        updatedCount: Number(d.updatedCount ?? 0),
        skippedCount: Number(d.skippedCount ?? 0),
        errorCount: Number(d.errorCount ?? 0),
        errors: Array.isArray(d.errors) ? d.errors : [],
      });
      setPartImportFile(null);
      if (partImportFileRef.current) partImportFileRef.current.value = '';
      await loadParts(false);
    } finally {
      setPartImportBusy(false);
    }
  }

  const [editingPart, setEditingPart] = useState<PartRow | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [generatingId, setGeneratingId] = useState(false);
  const [newPartForm, setNewPartForm] = useState({
    item_id: '',
    category: 'MECHANICAL',
    descriptions: '',
    unit: 'pcs',
    type_name: '',
    sub_category: '',
    equipment: 'GENERAL',
    kode_equipment: 'SMP-GEN',
    kode_sub_equipment: '',
    sub_equipment: '',
    location: '',
    min_stock: '1',
    current_stock: '0',
    lead_time_days: '7',
    local_import: 'Local',
    is_critical: false,
  });

  // 2. Transaksi state
  const [txList, setTxList] = useState<TxRow[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [txFilterType, setTxFilterType] = useState('ALL');
  const [txQuery, setTxQuery] = useState('');
  const debouncedTxQuery = useDebouncedValue(txQuery, 300);
  const [txPage, setTxPage] = useState(1);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [showTxForm, setShowTxForm] = useState(false);
  const [txFabMenuOpen, setTxFabMenuOpen] = useState(false);
  const [poDocFormOpen, setPoDocFormOpen] = useState(false);
  const [poCreateTrigger, setPoCreateTrigger] = useState(0);

  function openTxPopup(mode?: 'IN' | 'OUT') {
    setTxFabMenuOpen(false);
    setNotice(null);
    if (mode === 'IN') {
      setTxForm((prev) => ({
        ...prev,
        tx_type: 'IN',
        purpose: 'Stock Replenishment',
      }));
    } else if (mode === 'OUT') {
      setTxForm((prev) => ({
        ...prev,
        tx_type: 'OUT',
        id_monitoring: '',
        purpose: prev.purpose === 'Stock Replenishment' ? 'Repair' : prev.purpose || 'Repair',
      }));
    }
    setShowTxForm(true);
  }

  useEffect(() => {
    setTxFabMenuOpen(false);
  }, [activeTab]);

  const txFormRef = useRef<HTMLFormElement | null>(null);
  const [txForm, setTxForm] = useState({
    tx_type: allowInv ? 'IN' : 'OUT',
    item_id: '',
    item_label: '',
    qty: '1',
    no_spk: '',
    equipment: 'GENERAL',
    kode_equipment: 'SMP-GEN',
    kode_sub_equipment: '',
    sub_equipment: '',
    item_unit: '',
    technician_name: userName,
    checked_by: userName,
    purpose: 'Repair',
    po_no: '',
    pp_no: '',
    supplier: '',
    location: '',
    remark: '',
    id_monitoring: '',
  });
  const [txSearchPart, setTxSearchPart] = useState('');
  const txRequestIdRef = useRef<string | null>(null);
  const txDraftKeyRef = useRef<string>('');
  const txSubmittingRef = useRef(false);
  const [txPartSuggestions, setTxPartSuggestions] = useState<PartRow[]>([]);
  const [txLinkedPo, setTxLinkedPo] = useState<PoRow | null>(null);
  const [txPoLookupLoading, setTxPoLookupLoading] = useState(false);
  const [txPoLookupNote, setTxPoLookupNote] = useState('');
  const [txPoQuery, setTxPoQuery] = useState('');
  const [txPoSuggestions, setTxPoSuggestions] = useState<PoRow[]>([]);
  const [txPoDropdownOpen, setTxPoDropdownOpen] = useState(false);
  const [txPoCandidates, setTxPoCandidates] = useState<PoRow[]>([]);
  const [txPoGroupItems, setTxPoGroupItems] = useState<PoRow[]>([]);
  const [txPoInlineMode, setTxPoInlineMode] = useState<'PO' | 'PP' | null>(null);
  const [txPoInlineSuggestions, setTxPoInlineSuggestions] = useState<PoRow[]>([]);
  const txPoBlockedRef = useRef('');
  const txPoLookupSeqRef = useRef(0);
  const [txPartUsages, setTxPartUsages] = useState<PartUsage[]>([]);
  const [teknisiOptions, setTeknisiOptions] = useState<TeknisiOption[]>([]);
  const [spkOptions, setSpkOptions] = useState<SpkOption[]>([]);
  const [spkSearch, setSpkSearch] = useState('');
  const [spkDropdownOpen, setSpkDropdownOpen] = useState(false);
  const [selectedSpkInfo, setSelectedSpkInfo] = useState<SpkOption | null>(null);
  const [prSpkSearch, setPrSpkSearch] = useState('');
  const [prSpkDropdownOpen, setPrSpkDropdownOpen] = useState(false);
  const [selectedPrSpkInfo, setSelectedPrSpkInfo] = useState<SpkOption | null>(null);

  // 3. PR state
  const [prList, setPrList] = useState<PrRow[]>([]);
  const [prCounts, setPrCounts] = useState<Record<string, number>>({});
  const [prLoading, setPrLoading] = useState(false);
  const [prFilterStatus, setPrFilterStatus] = useState<string>(
    role === 'PLANT_MANAGER'
      ? 'MENUNGGU_APPROVE_PM'
      : role === 'MGR_MAINTENANCE'
        ? 'MENUNGGU_CHECK_MGR'
        : role === 'PURCHASING'
          ? 'APPROVED_PLANT_MGR'
          : 'ALL'
  );
  const [prQuery, setPrQuery] = useState('');
  const debouncedPrQuery = useDebouncedValue(prQuery, 300);
  const [prPage, setPrPage] = useState(1);
  const [prTotalPages, setPrTotalPages] = useState(1);
  const [showNewPr, setShowNewPr] = useState(false);
  const [prHeader, setPrHeader] = useState({
    no_spk: '',
    purpose: 'Stock Replenishment',
    urgency: 'Normal',
    local_import: 'Local',
    required_date: '',
    kategori_pembelian: 'Spare Part',
    remark: '',
  });
  const [prLines, setPrLines] = useState<PrDraftLine[]>([]);
  const [prSearchPart, setPrSearchPart] = useState('');
  const prSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [prPartSuggestions, setPrPartSuggestions] = useState<PartRow[]>([]);

  // 4. Purchasing Process state
  const [poList, setPoList] = useState<PoRow[]>([]);
  const [poCounts, setPoCounts] = useState<Record<string, number>>({});
  const [poLoading, setPoLoading] = useState(false);
  const [poFilterStatus, setPoFilterStatus] = useState<string>(
    role === 'PURCHASING' ? 'Siap Dibuat PO' : 'ALL'
  );
  const [poQuery, setPoQuery] = useState('');
  const debouncedPoQuery = useDebouncedValue(poQuery, 300);
  const [poPage, setPoPage] = useState(1);
  const [poTotalPages, setPoTotalPages] = useState(1);
  const [poExporting, setPoExporting] = useState(false);

  async function handleExportPoExcel() {
    setPoExporting(true);
    setNotice(null);
    try {
      const effectiveStatus = poFilterStatus === 'PO Diajukan Direksi' ? 'Siap Dibuat PO' : poFilterStatus;
      const qs = new URLSearchParams({
        status: effectiveStatus || 'ALL',
        ...(poQuery.trim() ? { q: poQuery.trim() } : {}),
      });
      const res = await fetch(`/api/sparepart/po/export?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Gagal mengekspor data Proses Purchasing ke Excel.' });
        return;
      }
      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') || '';
      const match = disp.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || `Proses_Purchasing_${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setNotice({ type: 'err', text: 'Gagal mengekspor Excel. Periksa koneksi jaringan Anda.' });
    } finally {
      setPoExporting(false);
    }
  }
  const [editingPo, setEditingPo] = useState<PoRow | null>(null);
  const [poEditForm, setPoEditForm] = useState({
    supplier: '',
    po_no: '',
    po_date: '',
    eta_date: '',
    current_status: 'Siap Dibuat PO',
    pic_purchasing: userName,
    remark: '',
  });

  // 5. Stock Opname state
  const [opList, setOpList] = useState<OpnameRow[]>([]);
  const [opLoading, setOpLoading] = useState(false);
  const [opFilterStatus, setOpFilterStatus] = useState('ALL');
  const [opQuery, setOpQuery] = useState('');
  const debouncedOpQuery = useDebouncedValue(opQuery, 300);
  const [opSearchPart, setOpSearchPart] = useState('');
  const [opCatFilter, setOpCatFilter] = useState('ALL');
  const [opImportCat, setOpImportCat] = useState('ALL');
  const [opImportCheckedBy, setOpImportCheckedBy] = useState(userName);
  const [opImportFile, setOpImportFile] = useState<File | null>(null);
  const [opImportBusy, setOpImportBusy] = useState(false);
  const [opImportReport, setOpImportReport] = useState<{
    batch_id?: string;
    insertedCount: number;
    diffCount: number;
    skippedEmptyCount: number;
    errors: Array<{ row: number; item_id: string; reason: string }>;
  } | null>(null);
  const opFileInputRef = useRef<HTMLInputElement | null>(null);
  const [opPartSuggestions, setOpPartSuggestions] = useState<PartRow[]>([]);
  const [opForm, setOpForm] = useState({
    item_id: '',
    item_label: '',
    item_unit: '',
    system_stock: 0,
    actual_stock: '',
    location: '',
    physical_condition: 'Good',
    checked_by: userName,
    captured_at: '',
    remark: '',
  });

  const loadParts = useCallback(async (withMeta = false) => {
    setPartsLoading(true);
    try {
      const cachedCats = withMeta ? getCachedPartCategories<PartCategoryOption>() : null;
      if (cachedCats && cachedCats.length > 0) {
        invalidateMasterCache();
      setPartCategories((prev) => (prev.length > 0 ? prev : cachedCats));
      }
      const needServerMeta = withMeta && !(cachedCats && cachedCats.length > 0);
      const qs = new URLSearchParams({
        page: String(partPage),
        limit: '30',
        category: partCat,
        status: partStatus,
        equipment: partEquip,
        ...(debouncedPartQuery.trim() ? { q: debouncedPartQuery.trim() } : {}),
        ...(needServerMeta ? { meta: '1' } : {}),
      });
      const res = await fetch(`/api/sparepart/parts?${qs.toString()}${showInactive && allowEditPart ? '&includeInactive=1' : ''}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setParts(d.data || []);
        setSummary(d.summary || {});
        setPartTotal(d.pagination?.total ?? 0);
        setPartTotalPages(d.pagination?.totalPages ?? 1);
        if (withMeta && Array.isArray(d.equipments) && d.equipments.length > 0) {
          setEquipOptions((prev) => (prev.length > 0 ? prev : d.equipments));
        }
        if (withMeta && Array.isArray(d.subEquipments) && d.subEquipments.length > 0) {
          setSubEquipOptions((prev) => (prev.length > 0 ? prev : d.subEquipments));
        }
        if (needServerMeta && Array.isArray(d.categories)) {
          setPartCategories(d.categories);
          setCachedPartCategories(d.categories);
        }
      }
    } finally {
      setPartsLoading(false);
    }
  }, [partPage, partCat, partStatus, partEquip, debouncedPartQuery, showInactive, allowEditPart]);

  const loadTransactions = useCallback(async () => {
    setTxLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(txPage),
        limit: '30',
        type: txFilterType,
        ...(debouncedTxQuery.trim() ? { q: debouncedTxQuery.trim() } : {}),
      });
      const res = await fetch(`/api/sparepart/transactions?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setTxList(d.data || []);
        setTxTotalPages(d.pagination?.totalPages ?? 1);
      }
    } finally {
      setTxLoading(false);
    }
  }, [txPage, txFilterType, debouncedTxQuery]);

  const loadPr = useCallback(async () => {
    setPrLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(prPage),
        limit: '40',
        status: prFilterStatus,
        ...(debouncedPrQuery.trim() ? { q: debouncedPrQuery.trim() } : {}),
      });
      const res = await fetch(`/api/sparepart/pr?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setPrList(d.data || []);
        setPrCounts(d.counts || {});
        setPrTotalPages(d.pagination?.totalPages ?? 1);
      }
    } finally {
      setPrLoading(false);
    }
  }, [prPage, prFilterStatus, debouncedPrQuery]);

  const loadPo = useCallback(async () => {
    setPoLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(poPage),
        limit: '40',
        status: poFilterStatus,
        ...(debouncedPoQuery.trim() ? { q: debouncedPoQuery.trim() } : {}),
      });
      const res = await fetch(`/api/sparepart/po?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setPoList(d.data || []);
        setPoCounts(d.counts || {});
        setPoTotalPages(d.pagination?.totalPages ?? 1);
      }
    } finally {
      setPoLoading(false);
    }
  }, [poPage, poFilterStatus, debouncedPoQuery]);

  const loadOpname = useCallback(async () => {
    setOpLoading(true);
    try {
      const qs = new URLSearchParams({
        status: opFilterStatus,
        limit: '60',
        ...(debouncedOpQuery.trim() ? { q: debouncedOpQuery.trim() } : {}),
      });
      const res = await fetch(`/api/sparepart/opname?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setOpList(d.data || []);
      }
    } finally {
      setOpLoading(false);
    }
  }, [opFilterStatus, debouncedOpQuery]);

  // Muat KPI & daftar mesin pertama kali
  useEffect(() => {
    void loadParts(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Muat referensi Mesin & Sub-Mesin langsung dari Neon master_equipment_sub (/api/master)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const d = await fetchMasterCached<{ equipmentSub?: Array<Record<string, unknown>>; teknisi?: Array<Record<string, unknown>>; departemen?: Array<Record<string, unknown>> }>(false);
        if (active && Array.isArray(d.teknisi)) {
          const techList: TeknisiOption[] = d.teknisi
            .map((t: Record<string, unknown>) => ({
              id_teknisi: Number(t.id_teknisi),
              nama_karyawan: String(t.nama_karyawan || '').trim(),
              nama_panggilan: String(t.nama_panggilan || '').trim(),
              jabatan_role: t.jabatan_role ? String(t.jabatan_role).trim() : null,
            }))
            .filter((t: TeknisiOption) => Boolean(t.nama_karyawan));
          setTeknisiOptions(techList);
        }
        const rows: Array<Record<string, unknown>> = Array.isArray(d.equipmentSub) ? d.equipmentSub : [];
        if (!active || rows.length === 0) return;

        const eqMap = new Map<string, EquipOption>();
        const subList: SubEquipOption[] = [];
        const seenSub = new Set<string>();

        for (const r of rows) {
          const kodeEq = String(r.kode_equipment || '').trim();
          const equip = String(r.equipment || '').trim();
          if (!kodeEq || !equip) continue;

          const eqKey = kodeEq.toUpperCase();
          if (!eqMap.has(eqKey)) {
            eqMap.set(eqKey, { kode_equipment: kodeEq, equipment: equip });
          }

          const subName = String(r.sub_equipment || '').trim();
          const kodeSub = String(r.kode_sub_equipment || '').trim() || subName;
          if (subName) {
            const subKey = `${eqKey}|${kodeSub.toUpperCase()}|${subName.toUpperCase()}`;
            if (!seenSub.has(subKey)) {
              seenSub.add(subKey);
              subList.push({
                kode_equipment: kodeEq,
                equipment: equip,
                kode_sub_equipment: kodeSub,
                sub_equipment: subName,
              });
            }
          }
        }

        const sortedEq = Array.from(eqMap.values()).sort((a, b) =>
          a.equipment.localeCompare(b.equipment)
        );
        if (sortedEq.length > 0) setEquipOptions(sortedEq);
        setSubEquipOptions(subList);
      } catch {
        // Fallback otomatis menggunakan meta dari /api/sparepart/parts
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Muat data sesuai tab aktif
  useEffect(() => {
    if (activeTab === 'KATALOG') void loadParts(false);
    if (activeTab === 'TRANSAKSI') void loadTransactions();
    if (activeTab === 'PR') void loadPr();
    if (activeTab === 'PO') void loadPo();
    if (activeTab === 'OPNAME') void loadOpname();
  }, [activeTab, loadParts, loadTransactions, loadPr, loadPo, loadOpname]);

  // Pencarian cepat part untuk form Transaksi / PR / Opname
  async function searchPartsQuick(
    query: string,
    setter: (rows: PartRow[]) => void,
    category?: string
  ) {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setter([]);
      return;
    }
    const catQs = category && category !== 'ALL' ? `&category=${encodeURIComponent(category)}` : '';
    const res = await fetch(`/api/sparepart/parts?limit=10&q=${encodeURIComponent(trimmed)}${catQs}`, {
      cache: 'no-store',
    });
    const d = await res.json();
    if (res.ok) setter(d.data || []);
  }

  // Aksi cepat dari Katalog -> Transaksi IN/OUT atau Ajukan PP
  // Muat daftar SPK (Corrective & Preventive) saat tab Transaksi atau PR aktif
  useEffect(() => {
    if (activeTab !== 'TRANSAKSI' && activeTab !== 'PR') return;
    let active = true;
    const activeQ = activeTab === 'PR' ? prSpkSearch : spkSearch;
    const timer = setTimeout(async () => {
      try {
        const qs = activeQ.trim()
          ? `?limit=60&q=${encodeURIComponent(activeQ.trim())}`
          : '?limit=60';
        const res = await fetch(`/api/sparepart/spk-options${qs}`, { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        if (active && Array.isArray(d.data)) {
          setSpkOptions(d.data);
        }
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeTab, spkSearch, prSpkSearch]);

  function handleSelectSpkOption(spk: SpkOption) {
    setSelectedSpkInfo(spk);
    setSpkSearch('');
    setSpkDropdownOpen(false);

    const isPm = String(spk.jenis_spk || '').toUpperCase() === 'PREVENTIVE';
    const spkEqName = String(spk.equipment || '').trim();
    const matchedEq = spkEqName
      ? equipOptions.find((eq) => eq.equipment.trim().toUpperCase() === spkEqName.toUpperCase())
      : undefined;

    let matchedSubCode = '';
    let matchedSubName = '';
    if (matchedEq) {
      const spkSubCode = String(spk.kode_sub_equipment || '').trim().toUpperCase();
      const spkSubName = String(spk.sub_equipment || '').trim().toUpperCase();
      const hitSub = subEquipOptions.find(
        (s) =>
          s.kode_equipment.trim().toUpperCase() === matchedEq.kode_equipment.trim().toUpperCase() &&
          ((spkSubCode && s.kode_sub_equipment.trim().toUpperCase() === spkSubCode) ||
            (spkSubName && s.sub_equipment.trim().toUpperCase() === spkSubName))
      );
      if (hitSub) {
        matchedSubCode = hitSub.kode_sub_equipment;
        matchedSubName = hitSub.sub_equipment;
      }
    }

    let matchedTechName = '';
    if (spk.teknisi) {
      const tokens = spk.teknisi
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      for (const tok of tokens) {
        const hitTech = teknisiOptions.find(
          (t) =>
            t.nama_panggilan.toLowerCase() === tok ||
            t.nama_karyawan.toLowerCase() === tok
        );
        if (hitTech) {
          matchedTechName = hitTech.nama_karyawan;
          break;
        }
      }
    }

    setTxForm((prev) => {
      const stillGeneral = !prev.kode_equipment || prev.kode_equipment === 'SMP-GEN';
      return {
        ...prev,
        no_spk: String(spk.no_spk),
        purpose: isPm ? 'Preventive maintenance' : prev.purpose,
        ...(stillGeneral && matchedEq
          ? {
              kode_equipment: matchedEq.kode_equipment,
              equipment: matchedEq.equipment,
              kode_sub_equipment: matchedSubCode,
              sub_equipment: matchedSubName,
            }
          : {}),
        ...(matchedTechName ? { technician_name: matchedTechName } : {}),
      };
    });
  }

  function handleClearSpkOption() {
    setSelectedSpkInfo(null);
    setSpkSearch('');
    setTxForm((prev) => ({ ...prev, no_spk: '' }));
  }

  function handleSelectPrSpkOption(spk: SpkOption) {
    setSelectedPrSpkInfo(spk);
    setPrSpkSearch('');
    setPrSpkDropdownOpen(false);
    const isPm = String(spk.jenis_spk || '').toUpperCase() === 'PREVENTIVE';
    setPrHeader((prev) => ({
      ...prev,
      no_spk: String(spk.no_spk),
      purpose: isPm ? 'Preventive maintenance' : 'Breakdown',
      urgency: prev.urgency === 'Normal' ? 'Urgent' : prev.urgency,
    }));
  }

  function handleClearPrSpkOption() {
    setSelectedPrSpkInfo(null);
    setPrSpkSearch('');
    setPrHeader((prev) => ({ ...prev, no_spk: '' }));
  }

  const filteredTxSubEquipments = useMemo(() => {
    const kode = txForm.kode_equipment.trim().toUpperCase();
    const eqName = txForm.equipment.trim().toUpperCase();
    if ((!kode || kode === 'SMP-GEN') && (!eqName || eqName === 'GENERAL')) return [];
    return subEquipOptions.filter(
      (s) =>
        (kode && kode !== 'SMP-GEN' && s.kode_equipment.trim().toUpperCase() === kode) ||
        (eqName && eqName !== 'GENERAL' && s.equipment.trim().toUpperCase() === eqName)
    );
  }, [subEquipOptions, txForm.kode_equipment, txForm.equipment]);

  function resolvePartEquipmentDefaults(part: PartRow): {
    kode_equipment: string;
    equipment: string;
    kode_sub_equipment: string;
    sub_equipment: string;
    usages: PartUsage[];
  } {
    const findSubCode = (
      kodeEq: string,
      eqName: string,
      subName: string | null | undefined,
      subCode?: string | null
    ) => {
      if (subCode && subCode.trim()) return subCode.trim();
      const targetSub = String(subName || '').trim().toUpperCase();
      if (!targetSub) return '';
      const k = kodeEq.trim().toUpperCase();
      const n = eqName.trim().toUpperCase();
      const hit = subEquipOptions.find(
        (s) =>
          ((k && s.kode_equipment.trim().toUpperCase() === k) ||
            (n && s.equipment.trim().toUpperCase() === n)) &&
          (s.sub_equipment.trim().toUpperCase() === targetSub ||
            s.kode_sub_equipment.trim().toUpperCase() === targetSub)
      );
      return hit ? hit.kode_sub_equipment : '';
    };

    const findEquipCode = (kodeEq: string | null | undefined, eqName: string | null | undefined) => {
      const k = String(kodeEq || '').trim();
      const n = String(eqName || '').trim();
      if (k && !['SMP-GEN', 'MULTI'].includes(k.toUpperCase())) {
        const hitByCode = equipOptions.find((eq) => eq.kode_equipment.trim().toUpperCase() === k.toUpperCase());
        return {
          kode: hitByCode ? hitByCode.kode_equipment : k,
          name: hitByCode ? hitByCode.equipment : (n || k),
        };
      }
      if (n && n.toUpperCase() !== 'GENERAL') {
        const hitByName = equipOptions.find((eq) => eq.equipment.trim().toUpperCase() === n.toUpperCase());
        if (hitByName) return { kode: hitByName.kode_equipment, name: hitByName.equipment };
      }
      return { kode: 'SMP-GEN', name: 'GENERAL' };
    };

    const rawUsages = Array.isArray(part.usages)
      ? part.usages.filter(
          (u) =>
            u &&
            u.kode_equipment &&
            u.kode_equipment.trim().toUpperCase() !== 'SMP-GEN' &&
            u.equipment &&
            u.equipment.trim().toUpperCase() !== 'GENERAL'
        )
      : [];

    if (rawUsages.length > 0) {
      const normalizedUsages: PartUsage[] = rawUsages.map((u) => {
        const eq = findEquipCode(u.kode_equipment, u.equipment);
        const subName = u.sub_equipment ? u.sub_equipment.trim() : null;
        const subCode = findSubCode(eq.kode, eq.name, subName, u.kode_sub_equipment) || null;
        return {
          kode_equipment: eq.kode,
          equipment: eq.name,
          kode_sub_equipment: subCode,
          sub_equipment: subName,
        };
      });
      const first = normalizedUsages[0];
      return {
        kode_equipment: first.kode_equipment,
        equipment: first.equipment,
        kode_sub_equipment: first.kode_sub_equipment || '',
        sub_equipment: first.sub_equipment || '',
        usages: normalizedUsages,
      };
    }

    const eq = findEquipCode(part.kode_equipment, part.equipment);
    if (eq.kode !== 'SMP-GEN') {
      const subName = part.sub_equipment ? part.sub_equipment.trim() : '';
      const subCode = findSubCode(eq.kode, eq.name, subName, null);
      return {
        kode_equipment: eq.kode,
        equipment: eq.name,
        kode_sub_equipment: subCode,
        sub_equipment: subName,
        usages: [
          {
            kode_equipment: eq.kode,
            equipment: eq.name,
            kode_sub_equipment: subCode || null,
            sub_equipment: subName || null,
          },
        ],
      };
    }

    return {
      kode_equipment: 'SMP-GEN',
      equipment: 'GENERAL',
      kode_sub_equipment: '',
      sub_equipment: '',
      usages: [],
    };
  }

  async function fetchReceivablePos(params: {
    q?: string;
    item_id?: string;
    po_no?: string;
    pp_no?: string;
    limit?: number;
  }): Promise<PoRow[]> {
    const qs = new URLSearchParams({
      status: 'RECEIVABLE',
      limit: String(params.limit || 25),
    });
    if (params.q?.trim()) qs.set('q', params.q.trim());
    if (params.item_id?.trim()) qs.set('item_id', params.item_id.trim());
    if (params.po_no?.trim()) qs.set('po_no', params.po_no.trim());
    if (params.pp_no?.trim()) qs.set('pp_no', params.pp_no.trim());
    const res = await fetch(`/api/sparepart/po?${qs.toString()}`, { cache: 'no-store' });
    if (!res.ok && params.item_id) {
      throw new Error('PO HTTP ' + res.status);
    }
    if (!res.ok) return [];
    const d = await res.json();
    if (
      params.item_id &&
      (
        !Array.isArray(d?.data) ||
        d.error ||
        !Number.isSafeInteger(d.pagination?.total) ||
        d.data.length !== Math.min(
          d.pagination.total,
          params.limit || 25
        )
      )
    ) {
      throw new Error('Respons PO tidak valid');
    }
    return Array.isArray(d.data) ? (d.data as PoRow[]) : [];
  }

  async function refreshPoGroupItems(poNo: string, ppNo: string) {
    const seq = txPoLookupSeqRef.current;
    const cleanPo = poNo.trim();
    const cleanPp = ppNo.trim();
    if (!cleanPo && !cleanPp) {
      setTxPoGroupItems([]);
      return;
    }
    try {
      const list = cleanPo
        ? await fetchReceivablePos({ po_no: cleanPo, limit: 40 })
        : await fetchReceivablePos({ pp_no: cleanPp, limit: 40 });
      const exact = cleanPo
        ? list.filter((r) => (r.po_no || '').trim().toUpperCase() === cleanPo.toUpperCase())
        : list.filter((r) => (r.pp_no || '').trim().toUpperCase() === cleanPp.toUpperCase());
      if (seq === txPoLookupSeqRef.current) {
        setTxPoGroupItems(exact);
      }
    } catch {
      if (seq === txPoLookupSeqRef.current) {
        setTxPoGroupItems([]);
      }
    }
  }

  function applyPoToTxForm(po: PoRow, noteText?: string, fallbackLocation?: string | null) {
    scanRun.current++;
    txPoLookupSeqRef.current++;
    setTxPoLookupLoading(false);
    txPoBlockedRef.current = '';
    setTxPoGroupItems([]);
    setTxLinkedPo(po);
    setTxPoCandidates([]);
    setTxPoDropdownOpen(false);
    setTxPoInlineMode(null);
    setTxPoInlineSuggestions([]);
    setTxPoQuery('');
    setTxSearchPart('');
    setTxPartSuggestions([]);
    setTxPartUsages([]);
    setTxPoLookupNote(
      noteText ||
        `Tertaut ke ${po.po_no ? `PO ${po.po_no}` : `PP ${po.pp_no}`} • Sisa PO: ${po.qty_remaining} ${po.unit}`
    );
    setTxForm((prev) => ({
      ...prev,
      tx_type: 'IN',
      item_id: po.item_id,
      item_label: `${po.item_id} — ${po.description} (Sisa PO: ${po.qty_remaining} ${po.unit})`,
      item_unit: po.unit || '',
      qty: String(po.qty_remaining > 0 ? po.qty_remaining : po.qty_ordered),
      no_spk: po.no_spk ? String(po.no_spk) : '',
      equipment: po.equipment || 'GENERAL',
      kode_equipment: po.kode_equipment || 'SMP-GEN',
      kode_sub_equipment: po.kode_sub_equipment || '',
      sub_equipment: po.sub_equipment || '',
      purpose: 'Stock Replenishment',
      po_no: po.po_no || '',
      pp_no: po.pp_no || '',
      supplier: po.supplier || prev.supplier || '',
      location: po.location || fallbackLocation || prev.location || '',
      remark: `Penerimaan PO ${po.po_no || po.pp_no}`,
      id_monitoring: String(po.id_monitoring),
    }));
    void refreshPoGroupItems(po.po_no || '', po.pp_no || '');
  }

  function unlinkPoFromTx(clearNumbers = false) {
    txPoLookupSeqRef.current++;
    setTxPoLookupLoading(false);
    setTxLinkedPo(null);
    setTxPoGroupItems([]);
    setTxPoCandidates([]);
    setTxPoLookupNote('Tautan PO dilepas — transaksi akan dicatat sebagai Barang Masuk Non-PO.');
    setTxForm((prev) => ({
      ...prev,
      id_monitoring: '',
      no_spk: '',
      remark: prev.remark.startsWith('Penerimaan PO ') ? '' : prev.remark,
      ...(clearNumbers ? { po_no: '', pp_no: '' } : {}),
    }));
  }

  async function searchReceivablePosForInput(query: string) {
    const seq = ++txPoLookupSeqRef.current;
    setTxPoLookupLoading(true);
    try {
      const hits = await fetchReceivablePos({ q: query, limit: 25 });
      if (seq !== txPoLookupSeqRef.current) return;
      setTxPoSuggestions(hits);
      setTxPoDropdownOpen(true);
    } finally {
      if (seq === txPoLookupSeqRef.current) setTxPoLookupLoading(false);
    }
  }

  async function searchReceivablePosInline(mode: 'PO' | 'PP', value: string) {
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setTxPoInlineMode(null);
      setTxPoInlineSuggestions([]);
      return;
    }
    const seq = ++txPoLookupSeqRef.current;
    try {
      const hits =
        mode === 'PO'
          ? await fetchReceivablePos({ po_no: trimmed, limit: 12 })
          : await fetchReceivablePos({ pp_no: trimmed, limit: 12 });
      if (seq !== txPoLookupSeqRef.current) return;
      setTxPoInlineMode(hits.length > 0 ? mode : null);
      setTxPoInlineSuggestions(hits);
    } catch {
      if (seq === txPoLookupSeqRef.current) {
        setTxPoInlineMode(null);
        setTxPoInlineSuggestions([]);
      }
    }
  }

  async function lookupReceivablePosForItem(itemId: string, fallbackLocation?: string | null) {
    const seq = ++txPoLookupSeqRef.current;
    txPoBlockedRef.current = itemId;
    setTxPoLookupLoading(true);
    setTxPoLookupNote('');
    setTxPoCandidates([]);
    try {
      const hits = await fetchReceivablePos({ item_id: itemId, limit: 20 });
      if (seq !== txPoLookupSeqRef.current) return;
      if (hits.some(p =>
        p?.item_id?.trim().toUpperCase() !== itemId.trim().toUpperCase() ||
        !(Number(p.id_monitoring) > 0) ||
        !(Number(p.qty_remaining) > 0)
      )) {
        throw new Error('Detail PO tidak valid');
      }

      txPoBlockedRef.current = '';

      if (hits.length === 1) {
        const hit = hits[0];
        applyPoToTxForm(
          hit,
          `Otomatis tertaut ke ${hit.po_no ? `PO ${hit.po_no}` : `PP ${hit.pp_no}`} (Sisa: ${hit.qty_remaining} ${hit.unit})`,
          fallbackLocation
        );
      } else if (hits.length > 1) {
        setTxPoCandidates(hits);
        setTxPoLookupNote(
          `Ditemukan ${hits.length} pesanan siap terima untuk ${itemId}. Pilih No. PO di bawah agar status PO ikut terupdate.`
        );
      } else {
        setTxPoLookupNote(
          `Tidak ada PO aktif (In Order / Partial Received) untuk ${itemId} — akan dicatat sebagai Barang Masuk Non-PO.`
        );
      }
    } catch {
      if (seq !== txPoLookupSeqRef.current) return;

      txPoBlockedRef.current = itemId;

      setTxPoLookupNote(
        'PO gagal diperiksa. Pilih ulang sparepart sebelum menyimpan.'
      );
    } finally {
      if (seq === txPoLookupSeqRef.current) setTxPoLookupLoading(false);
    }
  }

  function selectPartForTx(part: PartRow, forcedType?: 'IN' | 'OUT') {
    scanRun.current++;
    const resolved = resolvePartEquipmentDefaults(part);
    const effectiveType = forcedType || txForm.tx_type;
    if (effectiveType === 'OUT') {
      txPoLookupSeqRef.current++;
      setTxPoLookupLoading(false);
      txPoBlockedRef.current = '';
    }

    setTxPartUsages(resolved.usages);
    if (effectiveType === 'IN') {
      setTxLinkedPo(null);
      setTxPoGroupItems([]);
      setTxPoCandidates([]);
      setTxPoInlineMode(null);
      setTxPoInlineSuggestions([]);
    }
    setTxForm((prev) => ({
      ...prev,
      tx_type: effectiveType,
      item_id: part.item_id,
      item_label: `${part.item_id} — ${part.descriptions} (Stok: ${part.current_stock} ${part.unit})`,
      item_unit: part.unit || '',
      qty: forcedType ? '1' : prev.qty,
      equipment: resolved.equipment,
      kode_equipment: resolved.kode_equipment,
      kode_sub_equipment: resolved.kode_sub_equipment,
      sub_equipment: resolved.sub_equipment,
      location: part.location || prev.location,
      ...(effectiveType === 'IN' || forcedType
        ? {
            no_spk: '',
            po_no: '',
            pp_no: '',
            supplier: part.default_supplier || '',
            remark: prev.remark.startsWith('Penerimaan PO ') ? '' : prev.remark,
            id_monitoring: '',
          }
        : {
            supplier: prev.supplier || part.default_supplier || '',
          }),
    }));
    setTxSearchPart('');
    setTxPartSuggestions([]);
    if (effectiveType === 'IN') {
      void lookupReceivablePosForItem(part.item_id, part.location);
    }
  }

  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => {
    setPortalReady(true);
  }, []);
  const scanRun = useScanRef(0);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    if ((!showTxForm && !showNewPart && !showNewPr && !showPartImportModal) || scannerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !partImportBusy) {
        if (showTxForm) setShowTxForm(false);
        if (showNewPart) setShowNewPart(false);
        if (showNewPr) setShowNewPr(false);
        if (showPartImportModal) setShowPartImportModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTxForm, showNewPart, showNewPr, showPartImportModal, scannerOpen, busy, partImportBusy]);
  const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleScannedPartCode(rawText: string) {
    setShowTxForm(true);
    const ticket = ++scanRun.current;
    setScanNotice(null);
    setTxPartSuggestions([]);
    setTxForm(prev => ({
      ...prev,
      item_id: '',
      item_label: ''
    }));
    let candidate = rawText.trim();
    let scannedMachineCode = '';

    try {
      if (candidate.startsWith('{')) {
        const parsed = JSON.parse(candidate) as Record<string, unknown>;
        const foundPart = parsed.item_id || parsed.itemId || parsed.part_id || parsed.code || parsed.id;
        const foundEq = parsed.kode_equipment || parsed.equipment_code || parsed.machine_code || parsed.equipment;
        if (foundEq) scannedMachineCode = String(foundEq).trim();
        if (foundPart) candidate = String(foundPart).trim();
      } else if (/^https?:\/\//i.test(candidate)) {
        const u = new URL(candidate);
        const paramPart =
          u.searchParams.get('item_id') ||
          u.searchParams.get('item') ||
          u.searchParams.get('code') ||
          u.searchParams.get('q');
        const paramEq = u.searchParams.get('kode_equipment') || u.searchParams.get('equipment');
        if (paramEq) scannedMachineCode = paramEq.trim();
        if (paramPart) candidate = paramPart.trim();
      }
    } catch {}

    if (!scannedMachineCode && /^(EQ|MESIN|MACHINE)[:=]/i.test(candidate)) {
      scannedMachineCode = candidate.replace(/^(EQ|MESIN|MACHINE)[:=]/i, '').trim();
    }

    if (activeTab !== 'TRANSAKSI') {
      onChangeTab('TRANSAKSI');
    }
    const machineOnly = Boolean(
      scannedMachineCode &&
      /^(?:EQ[:=]|MESIN[:=]|MACHINE[:=]|https?:|[{])/i.test(candidate)
    );

    if (machineOnly) candidate = scannedMachineCode;

    setTxSearchPart(candidate);

    try {
      const res = await fetch(`/api/sparepart/parts?limit=15&q=${encodeURIComponent(candidate)}`, {
        cache: 'no-store',
      });
      if (ticket !== scanRun.current) return;

      if (!res.ok) {
        setScanNotice({
          type: 'err',
          text: 'Pencarian gagal. HTTP ' + res.status
        });
        return;
      }

      const d = await res.json();

      if (ticket !== scanRun.current) return;
      const rows: PartRow[] = res.ok && Array.isArray(d.data) ? d.data : [];

      const exactPart = rows.find(
        (p) => p.item_id.trim().toUpperCase() === candidate.toUpperCase()
      );
      if (exactPart && !machineOnly) {
        selectPartForTx(exactPart);
        if (scannedMachineCode) {
          const hitEq = equipOptions.find(
            (eq) =>
              eq.kode_equipment.trim().toUpperCase() === scannedMachineCode.toUpperCase() ||
              eq.equipment.trim().toUpperCase() === scannedMachineCode.toUpperCase()
          );
          if (hitEq) {
            setTxForm((prev) => ({
              ...prev,
              kode_equipment: hitEq.kode_equipment,
              equipment: hitEq.equipment,
            }));
          }
        }
        setScanNotice({
          type: 'ok',
          text: `Scan berhasil: ${exactPart.item_id} — ${exactPart.descriptions} (Stok: ${exactPart.current_stock} ${exactPart.unit})`,
        });
        return;
      }

      const eqTarget = scannedMachineCode || candidate;
      const matchedEq = equipOptions.find(
        (eq) =>
          eq.kode_equipment.trim().toUpperCase() === eqTarget.toUpperCase() ||
          eq.equipment.trim().toUpperCase() === eqTarget.toUpperCase()
      );
      if (matchedEq) {
        setTxForm((prev) => ({
          ...prev,
          kode_equipment: matchedEq.kode_equipment,
          equipment: matchedEq.equipment,
        }));
        const eqParts = rows.filter(
          (p) =>
            String(p.kode_equipment || '').trim().toUpperCase() === matchedEq.kode_equipment.trim().toUpperCase() ||
            String(p.equipment || '').trim().toUpperCase() === matchedEq.equipment.trim().toUpperCase()
        );

        setTxPartSuggestions(eqParts);

        setScanNotice({
          type: 'ok',
          text: 'Mesin terpilih. Pilih sparepart yang sesuai.'
        });

        return;
      }

      if (!machineOnly && rows.length > 0) {
        setTxPartSuggestions(rows);
        setScanNotice({
          type: 'ok',
          text: `Kode "${candidate}" cocok dengan ${rows.length} item. Ketuk item di bawah untuk mengisi otomatis.`,
        });
        return;
      }

      setTxPartSuggestions([]);
      setScanNotice({
        type: 'err',
        text: `Kode "${candidate}" tidak ditemukan pada katalog sparepart maupun ID mesin.`,
      });
    } catch {
      if (ticket !== scanRun.current) return;
      setScanNotice({
        type: 'err',
        text: `Gagal memproses kode hasil scan "${candidate}". Periksa koneksi internet.`,
      });
    }
  }

  function quickStartTx(part: PartRow, txType: 'IN' | 'OUT') {
    setShowTxForm(true);
    selectPartForTx(part, txType);
    onChangeTab('TRANSAKSI');
  }

  function buildPrDraftLine(part: PartRow, useSuggestedQty: boolean): PrDraftLine {
    const isSvc = part.category.toUpperCase() === 'SERVICE';
    const resolved = resolvePartEquipmentDefaults(part);
    const suggestedQty = useSuggestedQty
      ? isSvc
        ? 1
        : Math.max(1, Math.ceil((part.min_stock || 1) - (part.current_stock || 0)))
      : 1;
    const partUnit = String(part.unit || (isSvc ? 'lot' : 'pcs')).trim();
    return {
      item_id: part.item_id,
      label: isSvc
        ? `${part.item_id} — ${part.descriptions} (Jasa • ${partUnit})`
        : `${part.item_id} — ${part.descriptions} (Stok: ${part.current_stock} ${partUnit})`,
      qty: String(suggestedQty),
      unit: partUnit,
      equipment: resolved.equipment,
      kode_equipment: resolved.kode_equipment,
      kode_sub_equipment: resolved.kode_sub_equipment,
      sub_equipment: resolved.sub_equipment,
      usages: resolved.usages,
      remark: '',
    };
  }

  function quickStartPr(part: PartRow) {
    const isSvc = part.category.toUpperCase() === 'SERVICE';
    setPrLines((prev) => {
      if (prev.some((l) => l.item_id === part.item_id)) return prev;
      return [...prev, buildPrDraftLine(part, true)];
    });
    setPrHeader((prev) => ({
      ...prev,
      kategori_pembelian: isSvc ? 'Jasa' : prev.kategori_pembelian,
    }));
    setShowNewPr(true);
    onChangeTab('PR');
  }

  function quickReceiveFromPo(po: PoRow) {
    setShowTxForm(true);
    applyPoToTxForm(po);
    onChangeTab('TRANSAKSI');
  }

  async function fetchNextItemId(category: string) {
    if (!category) return;
    setGeneratingId(true);
    try {
      const res = await fetch(`/api/sparepart/parts/next-id?category=${encodeURIComponent(category)}`, {
        cache: 'no-store',
      });
      const d = await res.json();
      if (res.ok && d.item_id) {
        setNewPartForm((prev) => ({ ...prev, category, item_id: d.item_id }));
      } else {
        setNotice({ type: 'err', text: d.error || 'Gagal membuat Item ID otomatis.' });
      }
    } finally {
      setGeneratingId(false);
    }
  }

  const handlePartCategoryCreated = useCallback((item: CreatedPartCategory) => {
    setPartCategories((prev) => {
      const exists = prev.some(
        (c) =>
          (item.sub_cat_code && c.sub_cat_code === item.sub_cat_code) ||
          (String(c.category || '').trim().toUpperCase() === item.category.trim().toUpperCase() &&
            String(c.sub_category || '').trim().toLowerCase() === item.sub_category.trim().toLowerCase())
      );
      if (exists) return prev;
      return [...prev, item];
    });
  }, []);

  useEffect(() => {
    const onRefreshCategories = async () => {
      try {
        const res = await fetch('/api/sparepart/categories', { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        if (Array.isArray(d.data)) {
          setPartCategories(d.data);
        }
      } catch {
        // abaikan jika sedang offline
      }
    };
    window.addEventListener('suqma:refresh-part-categories', onRefreshCategories);
    return () => window.removeEventListener('suqma:refresh-part-categories', onRefreshCategories);
  }, []);

  const selectedNewPartUnit = useMemo(() => findMasterUnit(newPartForm.unit), [newPartForm.unit]);

  const newPartCategoryRows = useMemo(() => {
    const catUpper = newPartForm.category.trim().toUpperCase();
    return partCategories.filter(
      (c) => String(c.category || '').trim().toUpperCase() === catUpper
    );
  }, [partCategories, newPartForm.category]);

  const newPartCategoryTypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of newPartCategoryRows) {
      const t = String(r.type_name || '').trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [newPartCategoryRows]);

  const newPartSubCategories = useMemo(() => {
    const tUpper = newPartForm.type_name.trim().toUpperCase();
    const scoped = tUpper
      ? newPartCategoryRows.filter(
          (r) => String(r.type_name || '').trim().toUpperCase() === tUpper
        )
      : newPartCategoryRows;
    const sourceRows = scoped.length > 0 ? scoped : newPartCategoryRows;
    const set = new Set<string>();
    for (const r of sourceRows) {
      const sc = String(r.sub_category || '').trim();
      if (sc) set.add(sc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [newPartCategoryRows, newPartForm.type_name]);

    const selectedServiceGroup = useMemo(
    () => SERVICE_GROUPS.find((g) => g.label === newPartForm.sub_category) || null,
    [newPartForm.sub_category]
  );

  const filteredSubEquipments = useMemo(() => {
    const kode = newPartForm.kode_equipment.trim().toUpperCase();
    const eqName = newPartForm.equipment.trim().toUpperCase();
    if ((!kode || kode === 'SMP-GEN') && (!eqName || eqName === 'GENERAL')) return [];
    return subEquipOptions.filter(
      (s) =>
        (kode && kode !== 'SMP-GEN' && s.kode_equipment.trim().toUpperCase() === kode) ||
        (eqName && eqName !== 'GENERAL' && s.equipment.trim().toUpperCase() === eqName)
    );
  }, [subEquipOptions, newPartForm.kode_equipment, newPartForm.equipment]);

  function handleAddPartUsage() {
    if (!newPartForm.kode_equipment || newPartForm.kode_equipment === 'SMP-GEN') {
      setNotice({ type: 'err', text: 'Pilih mesin spesifik terlebih dahulu sebelum menekan + Tambah.' });
      return;
    }
    const nextItem: PartUsage = {
      kode_equipment: newPartForm.kode_equipment.trim(),
      equipment: newPartForm.equipment.trim(),
      kode_sub_equipment: newPartForm.kode_sub_equipment ? newPartForm.kode_sub_equipment.trim() : null,
      sub_equipment: newPartForm.sub_equipment ? newPartForm.sub_equipment.trim() : null,
    };
    setNewPartUsages((prev) => {
      const exists = prev.some(
        (u) =>
          u.kode_equipment === nextItem.kode_equipment &&
          (u.kode_sub_equipment || '') === (nextItem.kode_sub_equipment || '') &&
          (u.sub_equipment || '') === (nextItem.sub_equipment || '')
      );
      return exists ? prev : [...prev, nextItem];
    });
    setNewPartForm((prev) => ({
      ...prev,
      kode_equipment: 'SMP-GEN',
      equipment: 'GENERAL',
      kode_sub_equipment: '',
      sub_equipment: '',
    }));
  }

  async function handleTogglePartActive(part: PartRow) {
    const nextAktif = part.aktif === false;
    const msg = nextAktif
      ? `Aktifkan kembali item ${part.item_id} (${part.descriptions})?`
      : `Nonaktifkan item ${part.item_id} (${part.descriptions})? Item tidak dihapus agar histori transaksi tetap terjaga.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/parts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: part.item_id, mode: 'TOGGLE_ACTIVE', aktif: nextAktif }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memperbarui status item.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Status item diperbarui.' });
      await loadParts(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNewPart(e: React.FormEvent) {
    e.preventDefault();
    if (newPartForm.category === 'SERVICE' && !newPartForm.sub_category) {
      setNotice({ type: 'err', text: 'Pilih Kelompok Jasa terlebih dahulu.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/parts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newPartForm,
          auto_generated: true,
          usages: (() => {
            const list = [...newPartUsages];
            if (newPartForm.kode_equipment && newPartForm.kode_equipment !== 'SMP-GEN') {
              const cur: PartUsage = {
                kode_equipment: newPartForm.kode_equipment,
                equipment: newPartForm.equipment,
                kode_sub_equipment: newPartForm.kode_sub_equipment || null,
                sub_equipment: newPartForm.sub_equipment || null,
              };
              const dup = list.some(
                (u) =>
                  u.kode_equipment === cur.kode_equipment &&
                  (u.kode_sub_equipment || '') === (cur.kode_sub_equipment || '') &&
                  (u.sub_equipment || '') === (cur.sub_equipment || '')
              );
              if (!dup) list.push(cur);
            }
            return list;
          })(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan item baru.' });
        return;
      }
      setNotice({ type: 'ok', text: `Item ${d.part?.item_id} berhasil ditambahkan ke katalog.` });
      setShowNewPart(false);
      setNewPartUsages([]);
      setNewPartForm({
        item_id: '',
        category: 'MECHANICAL',
        descriptions: '',
        unit: 'pcs',
        type_name: '',
        sub_category: '',
        equipment: 'GENERAL',
        kode_equipment: 'SMP-GEN',
        kode_sub_equipment: '',
        sub_equipment: '',
        location: '',
        min_stock: '1',
        current_stock: '0',
        lead_time_days: '7',
        local_import: 'Local',
        is_critical: false,
      });
      await loadParts(false);
    } finally {
      setBusy(false);
    }
  }

  function handleCancelNewPart() {
    setNewPartForm({
      item_id: '',
      category: 'MECHANICAL',
      descriptions: '',
      unit: 'pcs',
      type_name: '',
      sub_category: '',
      equipment: 'GENERAL',
      kode_equipment: 'SMP-GEN',
      kode_sub_equipment: '',
      sub_equipment: '',
      location: '',
      min_stock: '1',
      current_stock: '0',
      lead_time_days: '7',
      local_import: 'Local',
      is_critical: false,
    });
    setNewPartUsages([]);
    setShowNewPart(false);
    setNotice(null);
  }

  function handleCancelTx() {
    setShowTxForm(false);
    scanRun.current++;
    txPoLookupSeqRef.current++;
    setTxPoLookupLoading(false);
    txPoBlockedRef.current = '';
    txRequestIdRef.current = null;
    txDraftKeyRef.current = '';
    setTxLinkedPo(null);
    setTxPoLookupNote('');
    setTxPoQuery('');
    setTxPoSuggestions([]);
    setTxPoDropdownOpen(false);
    setTxPoCandidates([]);
    setTxPoGroupItems([]);
    setTxPoInlineMode(null);
    setTxPoInlineSuggestions([]);
    setTxSearchPart('');
    setTxPartSuggestions([]);
    setTxPartUsages([]);
    setSpkSearch('');
    setSpkDropdownOpen(false);
    setSelectedSpkInfo(null);
    setScanNotice(null);
    setNotice(null);
    setTxForm((prev) => ({
      ...prev,
      item_id: '',
      item_label: '',
      item_unit: '',
      qty: '1',
      no_spk: '',
      equipment: 'GENERAL',
      kode_equipment: 'SMP-GEN',
      kode_sub_equipment: '',
      sub_equipment: '',
      purpose: prev.tx_type === 'IN' ? 'Stock Replenishment' : 'Repair',
      po_no: '',
      pp_no: '',
      supplier: '',
      location: '',
      remark: '',
      id_monitoring: '',
    }));
  }

  function handleCancelPr() {
    setPrHeader({
      no_spk: '',
      purpose: 'Stock Replenishment',
      urgency: 'Normal',
      local_import: 'Local',
      required_date: '',
      kategori_pembelian: 'Spare Part',
      remark: '',
    });
    setPrLines([]);
    setPrSearchPart('');
    setPrPartSuggestions([]);
    setPrSpkSearch('');
    setPrSpkDropdownOpen(false);
    setSelectedPrSpkInfo(null);
    setShowNewPr(false);
    setNotice(null);
  }

  async function handleSubmitTx(e: React.FormEvent) {
    e.preventDefault();
    if (txSubmittingRef.current) return;
    if (!txForm.item_id) {
      setNotice({ type: 'err', text: 'Pilih sparepart terlebih dahulu.' });
      return;
    }
    if (
      txForm.tx_type === 'IN' &&
      txPoBlockedRef.current === txForm.item_id
    ) {
      setNotice({
        type: 'err',
        text: 'PO belum terverifikasi. Tunggu atau pilih ulang sparepart.',
      });
      return;
    }

    const draftKey = JSON.stringify({
      tx_type: txForm.tx_type,
      item_id: txForm.item_id,
      item_unit: txForm.item_unit,
      qty: txForm.qty,
      no_spk: txForm.no_spk,
      id_monitoring: txForm.id_monitoring,
      po_no: txForm.po_no,
      pp_no: txForm.pp_no,
      supplier: txForm.supplier,
      equipment: txForm.equipment,
      sub_equipment: txForm.sub_equipment,
      technician_name: txForm.technician_name,
      checked_by: txForm.checked_by,
      location: txForm.location,
      remark: txForm.remark,
    });
    if (!txRequestIdRef.current || txDraftKeyRef.current !== draftKey) {
      txRequestIdRef.current = createTxRequestId();
      txDraftKeyRef.current = draftKey;
    }
    const reqId = txRequestIdRef.current;

    txSubmittingRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...txForm,
          unit: txForm.item_unit || undefined,
          request_id: reqId,
          id_monitoring: txForm.id_monitoring ? Number(txForm.id_monitoring) : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (res.status >= 400 && res.status < 500) {
          txRequestIdRef.current = null;
          txDraftKeyRef.current = '';
        }
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan transaksi.' });
        return;
      }
      txRequestIdRef.current = null;
      txDraftKeyRef.current = '';
      setNotice({ type: 'ok', text: d.message || 'Transaksi berhasil dicatat.' });
      const prevPoKey = txLinkedPo?.po_no?.trim() || txForm.po_no.trim() || '';
      const prevPpKey = txLinkedPo?.pp_no?.trim() || txForm.pp_no.trim() || '';
      const hadMonitoring = Boolean(txForm.id_monitoring);
      setTxLinkedPo(null);
      setTxPoLookupNote('');
      setTxPoCandidates([]);
      if (hadMonitoring && (prevPoKey || prevPpKey)) {
        void refreshPoGroupItems(prevPoKey, prevPpKey);
      } else {
        setTxPoGroupItems([]);
      }
      setTxForm((prev) => ({
        ...prev,
        item_id: '',
        item_label: '',
        item_unit: '',
        equipment: 'GENERAL',
        kode_equipment: 'SMP-GEN',
        kode_sub_equipment: '',
        sub_equipment: '',
        qty: '1',
        no_spk: '',
        po_no: '',
        pp_no: '',
        supplier: '',
        remark: '',
        id_monitoring: '',
      }));
      setTxPartUsages([]);
      await Promise.all([
        loadTransactions(),
        loadParts(false),
        ...(hadMonitoring ? [loadPo()] : []),
      ]);
    } catch {
      setNotice({
        type: 'err',
        text: 'Koneksi terputus sebelum konfirmasi diterima. Tekan Simpan lagi untuk mengulang dengan aman (ID transaksi tetap sama agar tidak dobel).',
      });
    } finally {
      txSubmittingRef.current = false;
      setBusy(false);
    }
  }

  async function handleSubmitPr(e: React.FormEvent) {
    e.preventDefault();
    if (prLines.length === 0) {
      setNotice({ type: 'err', text: 'Tambahkan minimal 1 item barang pada pengajuan PP.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/pr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...prHeader,
          items: prLines.map((l) => ({
            item_id: l.item_id,
            qty: l.qty,
            unit: l.unit || undefined,
            equipment: l.equipment || 'GENERAL',
            kode_equipment: l.kode_equipment || null,
            kode_sub_equipment: l.kode_sub_equipment || null,
            sub_equipment: l.sub_equipment || null,
            remark: l.remark || prHeader.remark || null,
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal mengajukan Purchase Request.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Purchase Request berhasil diajukan.' });
      setPrLines([]);
      setSelectedPrSpkInfo(null);
      setPrSpkSearch('');
      setPrHeader((prev) => ({ ...prev, no_spk: '' }));
      setShowNewPr(false);
      await Promise.all([loadPr(), loadParts(false)]);
    } finally {
      setBusy(false);
    }
  }

  async function handlePrAction(
    action: 'CHECK_MGR' | 'APPROVE_PM' | 'REJECT' | 'RESUBMIT',
    target: { id_pp?: number; pp_no?: string }
  ) {
    let rejection_reason: string | undefined;
    if (action === 'REJECT') {
      const input = window.prompt('Masukkan alasan penolakan / catatan revisi PP:');
      if (!input || !input.trim()) return;
      rejection_reason = input.trim();
    } else if (action === 'APPROVE_PM') {
      const label = target.pp_no ? `seluruh item pada PP ${target.pp_no}` : `item PP #${target.id_pp}`;
      if (!window.confirm(`Setujui ${label}? Setelah disetujui Plant Manager, item otomatis masuk ke antrean Purchasing (Siap Dibuat PO).`)) {
        return;
      }
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/pr', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...target, rejection_reason }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memproses persetujuan PP.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Status PP diperbarui.' });
      await Promise.all([loadPr(), loadParts(false)]);
    } finally {
      setBusy(false);
    }
  }

  function openEditPo(po: PoRow) {
    setEditingPo(po);
    setPoEditForm({
      supplier: po.supplier || '',
      po_no: po.po_no || '',
      po_date: fmtDate(po.po_date) === '-' ? '' : fmtDate(po.po_date),
      eta_date: fmtDate(po.eta_date) === '-' ? '' : fmtDate(po.eta_date),
      current_status: po.current_status || 'Siap Dibuat PO',
      pic_purchasing: po.pic_purchasing || userName,
      remark: po.remark || '',
    });
  }

  async function handleSavePo(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPo) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/po', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_monitoring: editingPo.id_monitoring,
          version: editingPo.version,
          ...poEditForm,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setEditingPo(null);
          void loadPo();
        }
        setNotice({ type: 'err', text: d.error || 'Gagal memperbarui PO.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Data PO diperbarui.' });
      setEditingPo(null);
      await Promise.all([loadPo(), loadParts(false)]);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitOpname(e: React.FormEvent) {
    e.preventDefault();
    if (!opForm.item_id || opForm.actual_stock === '') {
      setNotice({ type: 'err', text: 'Pilih item dan isi stok fisik aktual.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/opname', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_id: opForm.item_id,
          actual_stock: opForm.actual_stock,
          location: opForm.location || undefined,
          physical_condition: opForm.physical_condition,
          remark: opForm.remark || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan draf Stock Opname.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Draf Stock Opname tersimpan.' });
      setOpForm({
        item_id: '',
        item_label: '',
    item_unit: '',
        system_stock: 0,
        actual_stock: '',
        location: '',
        physical_condition: 'Good',
    checked_by: userName,
        captured_at: '',
    remark: '',
      });
      await loadOpname();
    } finally {
      setBusy(false);
    }
  }

  async function handleImportOpnameExcel(e: React.FormEvent) {
    e.preventDefault();
    if (!opImportFile) {
      setNotice({ type: 'err', text: 'Pilih file Excel (.xlsx / .xls / .csv) terlebih dahulu.' });
      return;
    }
    setOpImportBusy(true);
    setNotice(null);
    setOpImportReport(null);
    try {
      const fd = new FormData();
      fd.append('file', opImportFile);
      if (opImportCheckedBy.trim()) {
        fd.append('checked_by', opImportCheckedBy.trim());
      }
      const res = await fetch('/api/sparepart/opname/import', {
        method: 'POST',
        body: fd,
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal mengimpor file Excel Stock Opname.' });
        if (Array.isArray(d.errors)) {
          setOpImportReport({
            insertedCount: 0,
            diffCount: 0,
            skippedEmptyCount: Number(d.skippedEmptyCount || 0),
            errors: d.errors,
          });
        }
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Impor Excel Stock Opname berhasil.' });
      setOpImportReport({
        batch_id: d.batch_id,
        insertedCount: Number(d.insertedCount || 0),
        diffCount: Number(d.diffCount || 0),
        skippedEmptyCount: Number(d.skippedEmptyCount || 0),
        errors: Array.isArray(d.errors) ? d.errors : [],
      });
      setOpImportFile(null);
      if (opFileInputRef.current) opFileInputRef.current.value = '';
      setOpFilterStatus('DRAFT');
      await loadOpname();
    } finally {
      setOpImportBusy(false);
    }
  }

  async function handleBulkOpnameAction(action: 'POST_ALL_DRAFT' | 'CANCEL_ALL_DRAFT', batchId?: string) {
    const msg =
      action === 'POST_ALL_DRAFT'
        ? batchId
          ? `Posting semua draf pada batch ${batchId} ke saldo stok resmi?`
          : 'Posting SEMUA draf Stock Opname (DRAFT) ke saldo stok resmi?'
        : batchId
          ? `Batalkan semua draf pada batch ${batchId}?`
          : 'Batalkan SEMUA draf Stock Opname yang berstatus DRAFT?';
    if (!window.confirm(msg)) return;

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/opname', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: batchId ? (action === 'POST_ALL_DRAFT' ? 'POST_BATCH' : 'CANCEL_BATCH') : action,
          ...(batchId ? { batch_id: batchId } : {}),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memproses aksi massal Stock Opname.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Aksi massal Stock Opname berhasil.' });
      await Promise.all([loadOpname(), loadParts(false)]);
    } finally {
      setBusy(false);
    }
  }

  async function handleOpnameAction(auditId: string, action: 'POST' | 'CANCEL') {
    if (
      action === 'POST' &&
      !window.confirm('Posting penyesuaian Stock Opname ini? Saldo stok pada katalog akan langsung diubah sesuai hitungan fisik.')
    ) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/opname', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audit_id: auditId, action }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memproses Stock Opname.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Stock Opname diperbarui.' });
      await Promise.all([loadOpname(), loadParts(false)]);
    } finally {
      setBusy(false);
    }
  }

  // Kelompokkan PR berdasarkan pp_no agar bisa Check/Approve 1 nomor PP sekaligus
  const prGroups = useMemo(() => {
    const map = new Map<string, PrRow[]>();
    for (const row of prList) {
      const arr = map.get(row.pp_no) || [];
      arr.push(row);
      map.set(row.pp_no, arr);
    }
    return Array.from(map.entries());
  }, [prList]);

  const allowPoDoc = canAccessPurchaseOrder(role, isSystemAdmin);

  useEffect(() => {
    if (activeTab === 'PO_DOC' && !allowPoDoc) {
      onChangeTab('PO');
    }
  }, [activeTab, allowPoDoc, onChangeTab]);

  const tabs: Array<{ key: SparepartSubTab; label: string; badge?: number }> = [
    { key: 'KATALOG', label: 'Katalog & Stok' },
    { key: 'TRANSAKSI', label: 'Masuk / Keluar' },
    {
      key: 'PR',
      label: 'Purchase Request (PP)',
      badge:
        role === 'PLANT_MANAGER'
          ? summary.menunggu_approve_pm
          : role === 'MGR_MAINTENANCE'
            ? summary.menunggu_check_mgr
            : (summary.menunggu_check_mgr || 0) + (summary.menunggu_approve_pm || 0),
    },
    { key: 'PO', label: 'Proses Purchasing', badge: summary.siap_po },
    ...(allowPoDoc ? [{ key: 'PO_DOC' as SparepartSubTab, label: 'Purchase Order' }] : []),
    { key: 'OPNAME', label: 'Stock Opname' },
  ];

  return (
    <div className="space-y-4 pb-28">
      {/* Header Modul */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
            Sparepart &amp; Procurement Control
          </h1>
          <p className="text-xs text-slate-600">
            Alur PP Digital: Staff/Supervisor → Check Manager Maintenance → Approve Plant Manager → Otomatis ke Purchasing ({getRoleLabel(role)})
          </p>
        </div>
      </div>

      {/* 4 Kartu KPI */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setPartStatus('ALL');
            setPartPage(1);
            onChangeTab('KATALOG');
          }}
          className="rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition hover:border-sky-300"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Item Aktif</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{summary.total_items ?? '-'}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Kritis: {summary.critical_items ?? 0} item</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPartStatus('LOW');
            setPartPage(1);
            onChangeTab('KATALOG');
          }}
          className="rounded-xl border border-amber-200 bg-white p-3.5 text-left shadow-sm transition hover:border-amber-400"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Stok Menipis / Habis</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{summary.low_stock ?? '-'}</p>
          <p className="mt-0.5 text-[11px] text-rose-600">Stok 0: {summary.out_of_stock ?? 0} item</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPrFilterStatus(
              role === 'PLANT_MANAGER'
                ? 'MENUNGGU_APPROVE_PM'
                : role === 'MGR_MAINTENANCE'
                  ? 'MENUNGGU_CHECK_MGR'
                  : 'ALL'
            );
            setPrPage(1);
            onChangeTab('PR');
          }}
          className="rounded-xl border border-sky-200 bg-white p-3.5 text-left shadow-sm transition hover:border-sky-400"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">Antrean Approval PP</p>
          <p className="mt-1 text-2xl font-bold text-sky-700">
            {(summary.menunggu_check_mgr ?? 0) + (summary.menunggu_approve_pm ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Check Mgr: {summary.menunggu_check_mgr ?? 0} • Plant Mgr: {summary.menunggu_approve_pm ?? 0}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setPoFilterStatus('Siap Dibuat PO');
            setPoPage(1);
            onChangeTab('PO');
          }}
          className="rounded-xl border border-emerald-200 bg-white p-3.5 text-left shadow-sm transition hover:border-emerald-400"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Siap Dibuat PO</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.siap_po ?? '-'}</p>
          <p className="mt-0.5 text-[11px] text-slate-600">Dalam proses PO: {summary.dalam_proses_po ?? 0}</p>
        </button>
      </div>

      {/* Tab Navigasi Sub-Modul */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {tabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => onChangeTab(t.key)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Notifikasi Aksi */}
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded px-2 py-0.5 font-bold hover:bg-black/5"
          >
            ✕
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: KATALOG & STOK                                                 */}
      {/* ===================================================================== */}
      {activeTab === 'KATALOG' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-1 flex-wrap gap-2">
              <input
                type="text"
                value={partQuery}
                onChange={(e) => {
                  setPartQuery(e.target.value);
                  setPartPage(1);
                }}
                placeholder="Cari Item ID, deskripsi, mesin, atau lokasi rak..."
                className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
              <select
                value={partCat}
                onChange={(e) => {
                  setPartCat(e.target.value);
                  setPartPage(1);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ALL">Semua Kategori</option>
                <option value="MECHANICAL">MECHANICAL</option>
                <option value="ELECTRICAL">ELECTRICAL</option>
                <option value="CONSUMABLE">CONSUMABLE</option>
                <option value="SERVICE">JASA / SERVICE</option>
              </select>
              <select
                value={partStatus}
                onChange={(e) => {
                  setPartStatus(e.target.value);
                  setPartPage(1);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ALL">Semua Status Stok</option>
                <option value="CRITICAL">Sparepart Kritis</option>
                <option value="LOW">Stok &le; Minimum</option>
                <option value="OUT">Stok Habis (0)</option>
              </select>
              <select
                value={partEquip}
                onChange={(e) => {
                  setPartEquip(e.target.value);
                  setPartPage(1);
                }}
                className="max-w-56 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ALL">Semua Mesin</option>
                <option value="SMP-GEN">GENERAL (Umum)</option>
                {equipOptions.map((eq) => (
                  <option key={`cat-eq-${eq.kode_equipment}`} value={eq.kode_equipment}>
                    {eq.equipment} ({eq.kode_equipment})
                  </option>
                ))}
              </select>
            </div>
            {allowEditPart && (
                <label className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={showInactive}
                    onChange={(e) => {
                      setShowInactive(e.target.checked);
                      setPartPage(1);
                    }}
                  />
                  Nonaktif
                </label>
              )}
              {allowPartExcelAdmin && (
                <>
                  <button
                    type="button"
                    data-testid="btn-import-part-excel"
                    onClick={() => {
                      setNotice(null);
                      setPartImportReport(null);
                      setPartImportFile(null);
                      if (partImportFileRef.current) partImportFileRef.current.value = '';
                      setShowPartImportModal(true);
                    }}
                    className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                  >
                    Import Excel
                  </button>
                </>
              )}
              {allowRegisterPart && (
              <button
                type="button"
                onClick={() => {
                  const next = !showNewPart;
                  setShowNewPart(next);
                  if (next) void fetchNextItemId(newPartForm.category);
                }}
                className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                {showNewPart ? 'Tutup Form' : '+ Tambah Part Baru'}
              </button>
            )}
          </div>

          {showNewPart && allowInv && (
            <div
              data-testid="newpart-popup-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget && !busy) setShowNewPart(false);
              }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
            >
              <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-600" />
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                      Tambah Sparepart / Jasa Baru
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowNewPart(false)}
                    aria-label="Tutup Pop-up Tambah Sparepart / Jasa Baru"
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
              onSubmit={handleSaveNewPart}
              className="grid grid-cols-1 gap-2.5 rounded-xl border border-sky-200 bg-sky-50/50 p-3 sm:grid-cols-3"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kategori *</label>
                <select
                  value={newPartForm.category}
                  onChange={(e) => {
                    const cat = e.target.value;
                    const isSvc = cat === 'SERVICE';
                    setNewPartForm((prev) => ({
                      ...prev,
                      category: cat,
                      type_name: isSvc ? 'Jasa / Service' : '',
                      sub_category: isSvc ? (prev.sub_category || SERVICE_GROUPS[0].label) : '',
                      unit: isSvc ? (prev.unit === 'pcs' ? 'lot' : prev.unit) : (prev.unit === 'lot' ? 'pcs' : prev.unit),
                      min_stock: isSvc ? '0' : (prev.min_stock === '0' ? '1' : prev.min_stock),
                      current_stock: isSvc ? '0' : prev.current_stock,
                      is_critical: isSvc ? false : prev.is_critical,
                    }));
                    void fetchNextItemId(cat);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="MECHANICAL">MECHANICAL (M-...)</option>
                  <option value="ELECTRICAL">ELECTRICAL (E-...)</option>
                  <option value="CONSUMABLE">CONSUMABLE (C-...)</option>
                  <option value="SERVICE">JASA / SERVICE (S-...)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Item ID (Otomatis)</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    readOnly
                    value={newPartForm.item_id}
                    placeholder={generatingId ? 'Membuat Item ID...' : 'Otomatis terisi sesuai kategori'}
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-800"
                  />
                  <button
                    type="button"
                    disabled={generatingId}
                    onClick={() => void fetchNextItemId(newPartForm.category)}
                    className="rounded-lg border border-sky-300 bg-sky-100 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-200 disabled:opacity-50"
                  >
                    {generatingId ? '...' : 'Generate'}
                  </button>
                </div>
              </div>
              {newPartForm.category === 'SERVICE' && (
                <div className="sm:col-span-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                  <label className="block text-[11px] font-bold text-indigo-950">Kelompok Jasa *</label>
                  <select
                    required
                    value={newPartForm.sub_category}
                    onChange={(e) => setNewPartForm({ ...newPartForm, sub_category: e.target.value, type_name: 'Jasa / Service' })}
                    className="mt-1 w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Pilih Kelompok Jasa --</option>
                    {SERVICE_GROUPS.map((g) => (
                      <option key={g.code} value={g.label}>
                        {g.label} — ({g.examples})
                      </option>
                    ))}
                  </select>
                  {selectedServiceGroup && (
                    <p className="mt-1 text-[11px] text-indigo-800">
                      Contoh lingkup pekerjaan: <strong>{selectedServiceGroup.examples}</strong>
                    </p>
                  )}
                </div>
              )}
              {newPartForm.category !== 'SERVICE' && (
                <PartCategoryPicker
                  category={newPartForm.category}
                  typeName={newPartForm.type_name}
                  subCategory={newPartForm.sub_category}
                  categories={partCategories}
                  canAddSub={allowRegisterPart}
                  canAddFamily={allowEditPart}
                  required
                  className="sm:col-span-3 rounded-xl border border-slate-200 bg-white/90 p-3"
                  onChange={(nextType, nextSub) =>
                    setNewPartForm((prev) => ({
                      ...prev,
                      type_name: nextType,
                      sub_category: nextSub,
                    }))
                  }
                  onCategoryCreated={handlePartCategoryCreated}
                />
              )}
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700">
                  {newPartForm.category === 'SERVICE' ? 'Deskripsi Pekerjaan Jasa *' : 'Deskripsi Barang *'}
                </label>
                <input
                  required
                  value={newPartForm.descriptions}
                  onChange={(e) => setNewPartForm({ ...newPartForm, descriptions: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  placeholder={
                    newPartForm.category === 'SERVICE'
                      ? (selectedServiceGroup ? `Contoh: ${selectedServiceGroup.examples}` : 'Contoh: Rewinding motor 3 phase 15 kW')
                      : 'Contoh: Bearing SKF 6207-2Z/C3'
                  }
                />
              </div>
              <div className="sm:col-span-3 rounded-xl border border-sky-200 bg-white/90 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-slate-800">
                    Pemakaian Mesin &amp; Sub-Mesin (Mendukung Multi-Mesin)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Kosongkan untuk GENERAL • Klik &ldquo;+ Tambah&rdquo; jika dipakai lebih dari 1 mesin
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-700">Mesin / Equipment</label>
                    <select
                      value={newPartForm.kode_equipment}
                      onChange={(e) => {
                        const val = e.target.value;
                        const found = equipOptions.find((eq) => eq.kode_equipment.trim() === val.trim());
                        setNewPartForm({
                          ...newPartForm,
                          kode_equipment: val,
                          equipment: found ? found.equipment : 'GENERAL',
                          kode_sub_equipment: '',
                          sub_equipment: '',
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="SMP-GEN">GENERAL (Semua Mesin / Umum)</option>
                      {equipOptions.map((eq) => (
                        <option key={eq.kode_equipment} value={eq.kode_equipment}>
                          {eq.equipment} ({eq.kode_equipment})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-700">Sub Mesin / Sub-Equipment</label>
                    <select
                      disabled={newPartForm.kode_equipment === 'SMP-GEN'}
                      value={newPartForm.kode_sub_equipment}
                      onChange={(e) => {
                        const val = e.target.value;
                        const found = filteredSubEquipments.find((s) => s.kode_sub_equipment === val);
                        setNewPartForm({
                          ...newPartForm,
                          kode_sub_equipment: val,
                          sub_equipment: found ? found.sub_equipment : '',
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="">
                        {newPartForm.kode_equipment === 'SMP-GEN'
                          ? '-- Pilih mesin terlebih dahulu --'
                          : filteredSubEquipments.length === 0
                            ? '-- Tidak ada sub-mesin terdaftar --'
                            : '-- Umum / Seluruh Bagian Mesin Ini --'}
                      </option>
                      {filteredSubEquipments.map((sub) => (
                        <option key={sub.kode_sub_equipment} value={sub.kode_sub_equipment}>
                          {sub.sub_equipment} ({sub.kode_sub_equipment})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="button"
                      disabled={newPartForm.kode_equipment === 'SMP-GEN'}
                      onClick={handleAddPartUsage}
                      className="w-full rounded-lg border border-sky-300 bg-sky-100 px-2.5 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-200 disabled:opacity-40"
                    >
                      + Tambah
                    </button>
                  </div>
                </div>

                {newPartUsages.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
                    {newPartUsages.map((u, idx) => (
                      <span
                        key={`${u.kode_equipment}-${u.kode_sub_equipment || 'all'}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900"
                      >
                        <span>
                          {u.equipment}
                          {u.sub_equipment ? ` → ${u.sub_equipment}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setNewPartUsages((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded-full px-1 text-rose-600 hover:bg-rose-100"
                          title="Hapus dari daftar"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Satuan *</label>
                <select
                  value={newPartForm.unit}
                  onChange={(e) => setNewPartForm({ ...newPartForm, unit: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {newPartForm.unit.trim() && !selectedNewPartUnit && (
                    <option value={newPartForm.unit}>{newPartForm.unit}</option>
                  )}
                  {MASTER_UNIT_GROUPS.map((grp) => (
                    <optgroup key={grp.group} label={grp.group}>
                      {grp.units.map((u) => (
                        <option key={u.code} value={u.code}>
                          {u.code} — {u.keterangan}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {selectedNewPartUnit && (
                  <p className="mt-1 text-[10px] leading-snug text-slate-500">
                    <strong>{selectedNewPartUnit.keterangan}:</strong> {selectedNewPartUnit.contoh}
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Lokasi Rak</label>
                <input
                  value={newPartForm.location}
                  onChange={(e) => setNewPartForm({ ...newPartForm, location: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  placeholder="Contoh: R1 / L2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Stok Minimum {newPartForm.category === 'SERVICE' ? '(Non-stok)' : ''}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={newPartForm.category === 'SERVICE'}
                  value={newPartForm.category === 'SERVICE' ? '0' : newPartForm.min_stock}
                  onChange={(e) => setNewPartForm({ ...newPartForm, min_stock: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Stok Awal {newPartForm.category === 'SERVICE' ? '(Non-stok)' : ''}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={newPartForm.category === 'SERVICE'}
                  value={newPartForm.category === 'SERVICE' ? '0' : newPartForm.current_stock}
                  onChange={(e) => setNewPartForm({ ...newPartForm, current_stock: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              <div className="flex items-end justify-between gap-2">
                {newPartForm.category === 'SERVICE' ? (
                  <span className="rounded-md bg-indigo-100 px-2 py-1 text-[11px] font-bold text-indigo-800">
                    Item Jasa (BAST)
                  </span>
                ) : (
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={newPartForm.is_critical}
                      onChange={(e) => setNewPartForm({ ...newPartForm, is_critical: e.target.checked })}
                    />
                    Part Kritis
                  </label>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCancelNewPart}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Batal / Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {newPartForm.category === 'SERVICE' ? 'Simpan Jasa' : 'Simpan Part'}
                  </button>
                </div>
              </div>
            </form>
              </div>
            </div>
          )}

          <div className="text-[11px] text-slate-500">
            Menampilkan {parts.length} dari {partTotal} item (Halaman {partPage} / {partTotalPages})
          </div>

          {partsLoading ? (
            <p className="py-8 text-center text-xs text-slate-500">Memuat katalog sparepart...</p>
          ) : parts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Tidak ada item yang cocok dengan filter.</p>
          ) : (
            <div className="space-y-2">
              {parts.map((p) => {
                const isService = p.category.toUpperCase() === 'SERVICE';
                const isInactive = p.aktif === false;
                const isLow = !isService && !isInactive && p.min_stock > 0 && p.current_stock <= p.min_stock;
                return (
                  <div
                    key={p.item_id}
                    className={`rounded-xl border p-3 ${
                      isInactive
                        ? 'border-slate-300 bg-slate-100/80 opacity-75'
                        : isService
                          ? 'border-indigo-200 bg-indigo-50/30'
                          : isLow
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                            {p.item_id}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              isService
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {isService ? 'JASA / SERVICE' : p.category}
                          </span>
                          {isInactive && (
                            <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                              NONAKTIF
                            </span>
                          )}
                          {!isService && p.is_critical && (
                            <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              KRITIS ({p.lead_time_days}h • {p.local_import})
                            </span>
                          )}
                          {isLow && (
                            <span className="rounded bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              REORDER NEEDED
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-900">{p.descriptions}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Mesin: <strong>{p.equipment || 'GENERAL'}</strong>
                          {p.sub_equipment && (!p.usages || p.usages.length <= 1) ? ` → ${p.sub_equipment}` : ''}
                          {p.location ? ` • ${isService ? 'Area/Vendor' : 'Rak'}: ${p.location}` : ''}
                          {p.sub_category ? ` • ${isService ? 'Kelompok' : 'Sub'}: ${p.sub_category}` : ''}
                        </p>
                        {p.usages && p.usages.length > 1 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {p.usages.map((u, uIdx) => (
                              <span
                                key={`${p.item_id}-${u.kode_equipment}-${u.kode_sub_equipment || uIdx}`}
                                className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900"
                              >
                                {u.equipment}{u.sub_equipment ? ` • ${u.sub_equipment}` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1.5">
                        {isService ? (
                          <div className="text-right">
                            <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                              NON-STOK
                            </span>
                            <div className="mt-0.5 text-[10px] text-slate-500">
                              Satuan: {p.unit} • BAST
                            </div>
                          </div>
                        ) : (
                          <div className="text-right">
                            <span
                              className={`text-lg font-extrabold ${
                                p.current_stock <= 0
                                  ? 'text-rose-600'
                                  : isLow
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {p.current_stock}
                            </span>{' '}
                            <span className="text-xs font-medium text-slate-600">{p.unit}</span>
                            <div className="text-[10px] text-slate-500">Min: {p.min_stock}</div>
                          </div>
                        )}
                        <div className="flex flex-wrap justify-end gap-1">
                          {allowEditPart && (
                            <button
                              type="button"
                              onClick={() => setEditingPart(p)}
                              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                            >
                              Edit
                            </button>
                          )}
                          {allowEditPart && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTogglePartActive(p)}
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                isInactive
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-slate-200 text-slate-700 hover:bg-rose-100 hover:text-rose-800'
                              }`}
                            >
                              {isInactive ? 'Aktifkan' : 'Nonaktifkan'}
                            </button>
                          )}
                          {!isInactive && !isService && allowOut && (
                            <button
                              type="button"
                              onClick={() => quickStartTx(p, 'OUT')}
                              className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                            >
                              Keluar
                            </button>
                          )}
                          {!isInactive && !isService && allowInv && (
                            <button
                              type="button"
                              onClick={() => quickStartTx(p, 'IN')}
                              className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              Masuk
                            </button>
                          )}
                          {!isInactive && allowCreatePr && (
                            <button
                              type="button"
                              onClick={() => quickStartPr(p)}
                              className={`rounded-md px-2 py-1 text-[11px] font-bold text-white ${
                                isService ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-sky-600 hover:bg-sky-700'
                              }`}
                            >
                              {isService ? '+ PP Jasa' : '+ PP'}
                            </button>
                          )}
                        </div>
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
              disabled={partPage <= 1}
              onClick={() => setPartPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              ← Sebelumnya
            </button>
            <span className="text-slate-600">Hal {partPage} / {partTotalPages}</span>
            <button
              type="button"
              disabled={partPage >= partTotalPages}
              onClick={() => setPartPage((p) => Math.min(partTotalPages, p + 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Berikutnya →
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: BARANG MASUK & KELUAR                                          */}
      {/* ===================================================================== */}
      {activeTab === 'TRANSAKSI' && (
        <div className="space-y-4">
          {showTxForm && (allowInv || allowOut) && (
            <div
              data-testid="tx-popup-backdrop"
              style={{ display: scannerOpen ? 'none' : undefined }}
              onClick={(e) => {
                if (e.target === e.currentTarget && !busy) setShowTxForm(false);
              }}
              className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
            >
              <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-full ${
                        txForm.tx_type === 'IN' ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    />
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                      {txForm.tx_type === 'IN'
                        ? 'Transaksi Barang Masuk (IN)'
                        : 'Transaksi Barang Keluar (OUT)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowTxForm(false)}
                    aria-label="Tutup Pop-up Transaksi Barang"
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
            <form ref={txFormRef}
              onSubmit={handleSubmitTx}
              className="space-y-3 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">Catat Transaksi Barang</h2>
                  <button
                    type="button"
                    data-testid="btn-scan-header"
                    onClick={() => {
                      setScanNotice(null);
                      scanRun.current++;
                      setScannerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-sky-700 active:scale-95"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
                      <path strokeLinecap="round" d="M7 12h10" />
                    </svg>
                    <span>Scan QR / Barcode</span>
                  </button>
                </div>
                <div className="flex gap-1.5">
                  {allowOut && (
                    <button
                      type="button"
                      onClick={() => {
                        setTxLinkedPo(null);
                        setTxPoCandidates([]);
                        setTxPoGroupItems([]);
                        setTxPoLookupNote('');
                        setTxPoDropdownOpen(false);
                        setTxPoInlineMode(null);
                        setTxForm((f) => ({ ...f, tx_type: 'OUT', id_monitoring: '' }));
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        txForm.tx_type === 'OUT'
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Barang Keluar (OUT)
                    </button>
                  )}
                  {allowInv && (
                    <button
                      type="button"
                      onClick={() => {
                        setTxForm((f) => ({ ...f, tx_type: 'IN' }));
                        if (txForm.item_id && !txForm.id_monitoring) {
                          void lookupReceivablePosForItem(txForm.item_id, txForm.location);
                        }
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        txForm.tx_type === 'IN'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Barang Masuk (IN)
                    </button>
                  )}
                </div>
              </div>

              {txForm.tx_type === 'IN' && (
                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-emerald-900">
                      Prioritas 1: Cari &amp; Tautkan No. PO / No. PP (Siap Terima)
                    </label>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Status: In Order / Partial Received
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={txPoQuery}
                      onFocus={() => {
                        if (!txPoDropdownOpen) void searchReceivablePosForInput(txPoQuery);
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTxPoQuery(val);
                        void searchReceivablePosForInput(val);
                      }}
                      placeholder="Ketik No. PO (prioritas), No. PP, supplier, atau klik untuk lihat daftar PO siap terima..."
                      className="w-full flex-1 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (txPoDropdownOpen) {
                          setTxPoDropdownOpen(false);
                        } else {
                          void searchReceivablePosForInput(txPoQuery);
                        }
                      }}
                      className="shrink-0 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      {txPoLookupLoading
                        ? 'Mencari...'
                        : txPoDropdownOpen
                          ? 'Tutup Daftar'
                          : 'Daftar PO Aktif'}
                    </button>
                  </div>

                  {txPoDropdownOpen && (
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-emerald-200 bg-white shadow">
                      {txPoSuggestions.length === 0 ? (
                        <p className="px-3 py-3 text-center text-xs text-slate-500">
                          {txPoLookupLoading
                            ? 'Memuat daftar PO siap terima...'
                            : 'Tidak ada PO berstatus In Order / Partial Received yang cocok.'}
                        </p>
                      ) : (
                        txPoSuggestions.map((po) => (
                          <button
                            key={po.id_monitoring}
                            type="button"
                            onClick={() => applyPoToTxForm(po)}
                            className="flex w-full items-start justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-emerald-50"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-emerald-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                  {po.po_no ? `PO: ${po.po_no}` : 'Belum ada No. PO'}
                                </span>
                                <span className="font-mono text-[10px] font-semibold text-slate-600">
                                  PP: {po.pp_no}
                                </span>
                                {po.no_spk && (
                                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                    SPK #{po.no_spk}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate font-semibold text-slate-900">
                                {po.item_id} — {po.description}
                              </p>
                              <p className="truncate text-[10px] text-slate-500">
                                Supplier: {po.supplier || '-'} • {po.equipment || 'GENERAL'}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="block font-bold text-emerald-700">
                                Sisa {po.qty_remaining} {po.unit}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                dari {po.qty_ordered} {po.unit}
                              </span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  {txLinkedPo && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            TERTAUT PO
                          </span>
                          <strong className="font-mono text-slate-900">
                            {txLinkedPo.po_no || '(Tanpa No. PO)'}
                          </strong>
                          <span className="text-slate-500">• PP {txLinkedPo.pp_no}</span>
                          {txLinkedPo.no_spk && (
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              Ref SPK #{txLinkedPo.no_spk}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Dipesan: <strong>{txLinkedPo.qty_ordered}</strong> • Sudah datang:{' '}
                          <strong>{txLinkedPo.qty_received}</strong> • Sisa:{' '}
                          <strong className="text-emerald-700">
                            {txLinkedPo.qty_remaining} {txLinkedPo.unit}
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => unlinkPoFromTx(false)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        ✕ Lepas Link (Non-PO)
                      </button>
                    </div>
                  )}

                  {txPoGroupItems.length > 0 && (txPoGroupItems.length > 1 || !txLinkedPo) && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-emerald-900">
                        Item sisa dalam {txPoGroupItems[0].po_no ? `PO ${txPoGroupItems[0].po_no}` : `PP ${txPoGroupItems[0].pp_no}`} ({txPoGroupItems.length} item — klik untuk terima):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {txPoGroupItems.map((it) => {
                          const active = txLinkedPo?.id_monitoring === it.id_monitoring;
                          return (
                            <button
                              key={it.id_monitoring}
                              type="button"
                              onClick={() => applyPoToTxForm(it)}
                              className={`rounded-lg border px-2.5 py-1 text-left text-[11px] font-semibold transition ${
                                active
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-emerald-200 bg-white text-slate-800 hover:bg-emerald-100'
                              }`}
                            >
                              <span className="font-mono font-bold">{it.item_id}</span> — {it.description.slice(0, 32)}
                              {it.description.length > 32 ? '…' : ''} ({it.qty_remaining} {it.unit})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {!txLinkedPo && txPoCandidates.length > 0 && (
                    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                      <p className="text-[11px] font-bold text-amber-900">
                        Ditemukan {txPoCandidates.length} PO/PP siap terima untuk {txForm.item_id} — klik salah satu untuk menautkan:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {txPoCandidates.map((po) => (
                          <button
                            key={po.id_monitoring}
                            type="button"
                            onClick={() => applyPoToTxForm(po)}
                            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-left text-[11px] font-semibold text-slate-800 hover:bg-amber-100"
                          >
                            <strong>{po.po_no ? `PO ${po.po_no}` : 'Tanpa No. PO'}</strong> • PP {po.pp_no} • Sisa{' '}
                            <span className="text-emerald-700">
                              {po.qty_remaining} {po.unit}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!txLinkedPo && txPoCandidates.length === 0 && txPoLookupNote && (
                    <p className="text-[11px] font-medium text-slate-600">{txPoLookupNote}</p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Cari &amp; Pilih Sparepart *</label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  <input
                  type="text"
                  value={txSearchPart}
                  onChange={(e) => {
                    scanRun.current++;
                    setTxSearchPart(e.target.value);
                    void searchPartsQuick(e.target.value, setTxPartSuggestions);
                  }}
                  placeholder="Ketik minimal 2 huruf (Item ID atau nama barang)..."
                  className="w-full flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                  <button
                    type="button"
                    data-testid="btn-scan-tx"
                    onClick={() => {
                      setScanNotice(null);
                      scanRun.current++;
                      setScannerOpen(true);
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700 active:scale-95 active:bg-sky-800"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
                      <path strokeLinecap="round" d="M7 12h10" />
                    </svg>
                    <span>Scan Barcode / QR</span>
                  </button>
                </div>
                {txPartSuggestions.length > 0 && (
                  <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow">
                    {txPartSuggestions.map((s) => (
                      <button
                        key={s.item_id}
                        type="button"
                        onClick={() => selectPartForTx(s)}
                        className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-sky-50"
                      >
                        <span className="truncate">
                          <strong>{s.item_id}</strong> — {s.descriptions}
                        </span>
                        <span className="ml-2 shrink-0 font-bold text-slate-700">
                          {s.current_stock} {s.unit}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {scanNotice && (
                  <p
                    className={`mt-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      scanNotice.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {scanNotice.text}
                  </p>
                )}
                {txForm.item_id && (
                  <p className="mt-1 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900">
                    Dipilih: {txForm.item_label || txForm.item_id}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Jumlah (Qty) *{txForm.item_unit && (
                    <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-800">
                      {txForm.item_unit}
                    </span>
                  )}</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    value={txForm.qty}
                    onChange={(e) => setTxForm({ ...txForm, qty: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  {txForm.tx_type === 'IN' && txLinkedPo && Number(txForm.qty) > txLinkedPo.qty_remaining && (
                    <p className="mt-1 text-[10px] font-bold text-rose-600">
                      Melebihi sisa PO ({txLinkedPo.qty_remaining} {txLinkedPo.unit})
                    </p>
                  )}
                </div>

                {txForm.tx_type === 'OUT' ? (
                  <>
                    <div className="relative">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    No. SPK — Corrective / Preventive (Opsional)
                  </label>
                  {txForm.no_spk ? (
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs">
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-bold text-slate-900">#{txForm.no_spk}</span>
                        {selectedSpkInfo && (
                          <>
                            <span
                              className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                String(selectedSpkInfo.jenis_spk).toUpperCase() === 'PREVENTIVE'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {String(selectedSpkInfo.jenis_spk).toUpperCase() === 'PREVENTIVE' ? 'PM' : 'CM'}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-700">
                              {selectedSpkInfo.equipment || '-'}
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleClearSpkOption}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                        title="Hapus pilihan SPK"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={spkSearch}
                        onFocus={() => setSpkDropdownOpen(true)}
                        onBlur={() => setTimeout(() => setSpkDropdownOpen(false), 180)}
                        onChange={(e) => {
                          setSpkSearch(e.target.value);
                          setSpkDropdownOpen(true);
                        }}
                        placeholder="Pilih / cari No. SPK, mesin, atau PM..."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {spkDropdownOpen && (
                        <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-lg">
                          {spkOptions.length === 0 ? (
                            <p className="px-3 py-2 text-[11px] text-slate-500">
                              Tidak ada SPK yang cocok.
                            </p>
                          ) : (
                            spkOptions.map((spk) => {
                              const isPm = String(spk.jenis_spk || '').toUpperCase() === 'PREVENTIVE';
                              const st = String(spk.status || 'OPEN').toUpperCase();
                              return (
                                <button
                                  key={spk.no_spk}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectSpkOption(spk);
                                  }}
                                  className="block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-sky-50 last:border-b-0"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-bold text-slate-900">
                                      #{spk.no_spk}
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        isPm
                                          ? 'bg-indigo-100 text-indigo-800'
                                          : 'bg-amber-100 text-amber-900'
                                      }`}
                                    >
                                      {isPm ? 'PREVENTIVE' : 'CORRECTIVE'}
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        st === 'CLOSED'
                                          ? 'bg-slate-200 text-slate-600'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {st}
                                    </span>
                                    {spk.tanggal && (
                                      <span className="text-[10px] text-slate-400">
                                        {spk.tanggal.slice(0, 10)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-800">
                                    {spk.equipment || 'GENERAL'}
                                    {spk.sub_equipment ? ` → ${spk.sub_equipment}` : ''}
                                  </p>
                                  {spk.masalah && (
                                    <p className="truncate text-[10px] text-slate-500">
                                      {spk.masalah}
                                    </p>
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Keperluan</label>
                      <select
                        value={txForm.purpose}
                        onChange={(e) => setTxForm({ ...txForm, purpose: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="Breakdown">Breakdown</option>
                        <option value="Repair">Repair</option>
                        <option value="Preventive maintenance">Preventive maintenance</option>
                        <option value="Project">Project</option>
                        <option value="Others">Others</option>
                      </select>
                    </div>
                    <div className="col-span-full rounded-xl border border-sky-200 bg-sky-50/40 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-slate-800">
                      Tujuan Mesin &amp; Sub-Mesin
                    </span>
                    <span className="text-[10px] font-medium text-slate-600">
                      {!txForm.item_id
                        ? 'Pilih sparepart untuk mengisi otomatis dari Master'
                        : txPartUsages.length > 1
                          ? `Dipakai di ${txPartUsages.length} mesin di Master — klik pilihan di bawah atau ubah manual`
                          : txPartUsages.length === 1
                            ? 'Otomatis terisi dari Master (tetap bisa diubah jika dipasang di mesin lain)'
                            : 'Belum dipetakan di Master — silakan pilih Mesin & Sub-Mesin'}
                    </span>
                  </div>

                  {txPartUsages.length > 1 && (
                    <div className="mb-2.5 flex flex-wrap gap-1.5">
                      {txPartUsages.map((u, idx) => {
                        const isSelected =
                          txForm.kode_equipment.trim().toUpperCase() === u.kode_equipment.trim().toUpperCase() &&
                          (txForm.sub_equipment || '').trim().toUpperCase() === (u.sub_equipment || '').trim().toUpperCase();
                        return (
                          <button
                            key={`tx-u-${u.kode_equipment}-${u.kode_sub_equipment || idx}`}
                            type="button"
                            onClick={() =>
                              setTxForm((prev) => ({
                                ...prev,
                                kode_equipment: u.kode_equipment,
                                equipment: u.equipment,
                                kode_sub_equipment: u.kode_sub_equipment || '',
                                sub_equipment: u.sub_equipment || '',
                              }))
                            }
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                              isSelected
                                ? 'border-sky-600 bg-sky-600 text-white'
                                : 'border-sky-300 bg-white text-sky-900 hover:bg-sky-100'
                            }`}
                          >
                            {u.equipment}
                            {u.sub_equipment ? ` → ${u.sub_equipment}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Mesin / Equipment</label>
                      <select
                        value={txForm.kode_equipment || 'SMP-GEN'}
                        onChange={(e) => {
                          const val = e.target.value;
                          const found = equipOptions.find((eq) => eq.kode_equipment.trim() === val.trim());
                          setTxForm((prev) => ({
                            ...prev,
                            kode_equipment: val,
                            equipment: found ? found.equipment : 'GENERAL',
                            kode_sub_equipment: '',
                            sub_equipment: '',
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="SMP-GEN">GENERAL (Umum / Tanpa Mesin Spesifik)</option>
                        {equipOptions.map((eq) => (
                          <option key={eq.kode_equipment} value={eq.kode_equipment}>
                            {eq.equipment} ({eq.kode_equipment})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Sub Mesin / Sub-Equipment</label>
                      <select
                        disabled={!txForm.kode_equipment || txForm.kode_equipment === 'SMP-GEN'}
                        value={
                          txForm.kode_sub_equipment
                            ? txForm.kode_sub_equipment
                            : txForm.sub_equipment
                              ? '__MASTER_TEXT__'
                              : ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__MASTER_TEXT__') return;
                          const found = filteredTxSubEquipments.find((s) => s.kode_sub_equipment === val);
                          setTxForm((prev) => ({
                            ...prev,
                            kode_sub_equipment: val,
                            sub_equipment: found ? found.sub_equipment : '',
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        <option value="">
                          {!txForm.kode_equipment || txForm.kode_equipment === 'SMP-GEN'
                            ? '-- Pilih mesin terlebih dahulu --'
                            : filteredTxSubEquipments.length === 0
                              ? '-- Tidak ada sub-mesin terdaftar --'
                              : '-- Umum / Seluruh Bagian Mesin Ini --'}
                        </option>
                        {!txForm.kode_sub_equipment && txForm.sub_equipment && (
                          <option value="__MASTER_TEXT__">
                            {txForm.sub_equipment} (dari Master)
                          </option>
                        )}
                        {filteredTxSubEquipments.map((sub) => (
                          <option key={sub.kode_sub_equipment} value={sub.kode_sub_equipment}>
                            {sub.sub_equipment} ({sub.kode_sub_equipment})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
                    <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Teknisi Pengambil</label>
                  <select
                    value={txForm.technician_name}
                    onChange={(e) => setTxForm((prev) => ({ ...prev, technician_name: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Pilih Teknisi (Master Teknisi) --</option>
                    {txForm.technician_name &&
                      !teknisiOptions.some(
                        (t) =>
                          t.nama_karyawan.toLowerCase() === txForm.technician_name.trim().toLowerCase()
                      ) && (
                        <option value={txForm.technician_name}>
                          {txForm.technician_name}
                        </option>
                      )}
                    {teknisiOptions.map((t) => (
                      <option key={t.id_teknisi} value={t.nama_karyawan}>
                        {t.nama_karyawan} ({t.nama_panggilan})
                      </option>
                    ))}
                  </select>
                </div>
                  </>
                ) : (
                  <>
                    <div className="relative">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        No. PO {txLinkedPo && <span className="ml-1 text-[10px] font-bold text-emerald-700">(Tertaut)</span>}
                      </label>
                      <input
                        value={txForm.po_no}
                        onChange={(e) => {
                          const val = e.target.value;
                          const stillLinked =
                            txLinkedPo && (txLinkedPo.po_no || '').trim() === val.trim();
                          if (!stillLinked && txLinkedPo) {
                            setTxLinkedPo(null);
                            setTxPoGroupItems([]);
                          }
                          setTxForm({
                            ...txForm,
                            po_no: val,
                            id_monitoring: stillLinked ? txForm.id_monitoring : '',
                          });
                          void searchReceivablePosInline('PO', val);
                        }}
                        placeholder="Ketik No. PO untuk tautkan otomatis..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      {txPoInlineMode === 'PO' && txPoInlineSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 z-20 mt-1 max-h-44 overflow-y-auto rounded-lg border border-emerald-200 bg-white shadow-lg">
                          {txPoInlineSuggestions.map((po) => (
                            <button
                              key={`inpo-${po.id_monitoring}`}
                              type="button"
                              onClick={() => applyPoToTxForm(po)}
                              className="block w-full border-b border-slate-100 px-2.5 py-1.5 text-left text-[11px] hover:bg-emerald-50"
                            >
                              <div className="font-mono font-bold text-emerald-800">
                                {po.po_no || '(Tanpa No. PO)'} • {po.item_id}
                              </div>
                              <div className="truncate text-[10px] text-slate-600">
                                {po.description} (Sisa {po.qty_remaining} {po.unit})
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="relative">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        No. PP {txLinkedPo && <span className="ml-1 text-[10px] font-bold text-emerald-700">(Tertaut)</span>}
                      </label>
                      <input
                        value={txForm.pp_no}
                        onChange={(e) => {
                          const val = e.target.value;
                          const stillLinked =
                            txLinkedPo && (txLinkedPo.pp_no || '').trim() === val.trim();
                          if (!stillLinked && txLinkedPo) {
                            setTxLinkedPo(null);
                            setTxPoGroupItems([]);
                          }
                          setTxForm({
                            ...txForm,
                            pp_no: val,
                            id_monitoring: stillLinked ? txForm.id_monitoring : '',
                          });
                          void searchReceivablePosInline('PP', val);
                        }}
                        placeholder="Ketik No. PP untuk tautkan otomatis..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      {txPoInlineMode === 'PP' && txPoInlineSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 z-20 mt-1 max-h-44 overflow-y-auto rounded-lg border border-emerald-200 bg-white shadow-lg">
                          {txPoInlineSuggestions.map((po) => (
                            <button
                              key={`inpp-${po.id_monitoring}`}
                              type="button"
                              onClick={() => applyPoToTxForm(po)}
                              className="block w-full border-b border-slate-100 px-2.5 py-1.5 text-left text-[11px] hover:bg-emerald-50"
                            >
                              <div className="font-mono font-bold text-emerald-800">
                                {po.pp_no} • {po.po_no || 'Tanpa PO'}
                              </div>
                              <div className="truncate text-[10px] text-slate-600">
                                {po.item_id} — {po.description} (Sisa {po.qty_remaining} {po.unit})
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Supplier</label>
                      <input
                        value={txForm.supplier}
                        onChange={(e) => setTxForm({ ...txForm, supplier: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Lokasi Rak</label>
                      <input
                        value={txForm.location}
                        onChange={(e) => setTxForm({ ...txForm, location: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Pemeriksa / Penerima (Master Teknisi)
                      </label>
                      <select
                        value={txForm.checked_by}
                        onChange={(e) => setTxForm({ ...txForm, checked_by: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">-- Pilih Pemeriksa (Master Teknisi) --</option>
                        {txForm.checked_by &&
                          !teknisiOptions.some(
                            (t) =>
                              t.nama_karyawan.toLowerCase() === txForm.checked_by.trim().toLowerCase()
                          ) && (
                            <option value={txForm.checked_by}>{txForm.checked_by}</option>
                          )}
                        {teknisiOptions.map((t) => (
                          <option key={`in-chk-${t.id_teknisi}`} value={t.nama_karyawan}>
                            {t.nama_karyawan} ({t.nama_panggilan})
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-700">Catatan</label>
                  <input
                    value={txForm.remark}
                    onChange={(e) => setTxForm({ ...txForm, remark: e.target.value })}
                    placeholder="Keterangan tambahan (opsional)"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelTx}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Batal / Tutup
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={`rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                    txForm.tx_type === 'IN'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {txForm.tx_type === 'IN' ? 'Simpan Barang Masuk (+)' : 'Simpan Barang Keluar (-)'}
                </button>
              </div>
            </form>
              </div>
            </div>
          )}

          {/* Riwayat Mutasi */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={txQuery}
                onChange={(e) => {
                  setTxQuery(e.target.value);
                  setTxPage(1);
                }}
                placeholder="Cari riwayat Item ID, PO, PP, teknisi, atau mesin..."
                className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={txFilterType}
                onChange={(e) => {
                  setTxFilterType(e.target.value);
                  setTxPage(1);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ALL">Semua Mutasi</option>
                <option value="IN">Barang Masuk (IN)</option>
                <option value="OUT">Barang Keluar (OUT)</option>
                <option value="OPNAME_ADJ">Penyesuaian Opname</option>
              </select>
            </div>

            {txLoading ? (
              <p className="py-6 text-center text-xs text-slate-500">Memuat riwayat transaksi...</p>
            ) : (
              <div className="space-y-2">
                {txList.map((tx) => (
                  <div key={tx.id_tx} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              tx.tx_type === 'IN'
                                ? 'bg-emerald-100 text-emerald-800'
                                : tx.tx_type === 'OUT'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {tx.tx_type}
                          </span>
                          <span className="text-[11px] font-bold text-slate-700">{fmtDate(tx.tx_date)}</span>
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                            {tx.item_id}
                          </span>
                          {tx.no_spk && (
                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                              SPK #{tx.no_spk}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-semibold text-slate-900">{tx.descriptions}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {tx.tx_type === 'IN'
                            ? `PO: ${tx.po_no || '-'} • PP: ${tx.pp_no || '-'} • Supplier: ${tx.supplier || '-'}`
                            : `Mesin: ${tx.equipment || 'GENERAL'}${tx.sub_equipment ? ' → ' + tx.sub_equipment : ''} • Teknisi: ${tx.technician_name || '-'} • ${tx.purpose || '-'}`}
                          {tx.remark ? ` • ${tx.remark}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-sm font-extrabold ${
                            tx.tx_type === 'IN' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {tx.tx_type === 'IN' ? '+' : '-'}
                          {tx.qty} {tx.unit}
                        </p>
                        {tx.stock_after !== null && (
                          <p className="text-[10px] text-slate-500">Saldo: {tx.stock_after}</p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                disabled={txPage <= 1}
                onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                ← Sebelumnya
              </button>
              <span className="text-slate-600">Hal {txPage} / {txTotalPages}</span>
              <button
                type="button"
                disabled={txPage >= txTotalPages}
                onClick={() => setTxPage((p) => Math.min(txTotalPages, p + 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Berikutnya →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PURCHASE REQUEST (PP) & DIGITAL APPROVAL BERJENJANG            */}
      {/* ===================================================================== */}
      {activeTab === 'PR' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-1 flex-wrap gap-2">
              <input
                type="text"
                value={prQuery}
                onChange={(e) => {
                  setPrQuery(e.target.value);
                  setPrPage(1);
                }}
                placeholder="Cari No. PP, Item ID, nama barang, atau mesin..."
                className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              {role !== 'PURCHASING' && (
                <select
                  value={prFilterStatus}
                  onChange={(e) => {
                    setPrFilterStatus(e.target.value);
                    setPrPage(1);
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="ALL">Semua Status PP</option>
                  <option value="MENUNGGU_CHECK_MGR">
                    Menunggu Check Manager ({prCounts.menunggu_check_mgr ?? 0})
                  </option>
                  <option value="MENUNGGU_APPROVE_PM">
                    Menunggu Approve Plant Mgr ({prCounts.menunggu_approve_pm ?? 0})
                  </option>
                  <option value="APPROVED_PLANT_MGR">
                    Approved Plant Mgr ({prCounts.approved_plant_mgr ?? 0})
                  </option>
                  <option value="REJECTED">Ditolak / Revisi ({prCounts.rejected ?? 0})</option>
                </select>
              )}
            </div>
            {allowCreatePr && (
              <button
                type="button"
                onClick={() => setShowNewPr((v) => !v)}
                className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                {showNewPr ? 'Tutup Form PP' : '+ Ajukan PP Baru'}
              </button>
            )}
          </div>

          {showNewPr && allowCreatePr && (
            <div
              data-testid="newpr-popup-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget && !busy) setShowNewPr(false);
              }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
            >
              <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" />
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                      Buat Purchase Request (PP) Baru
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowNewPr(false)}
                    aria-label="Tutup Pop-up Buat Purchase Request (PP) Baru"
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
              onSubmit={handleSubmitPr}
              className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3.5"
            >
              <p className="text-xs font-bold text-sky-950">
                Pengajuan Purchase Request (PP) Baru — Nomor PP Otomatis
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
<div className="relative">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Ref. No. SPK — CM / PM (Opsional)
                  </label>
                  {prHeader.no_spk ? (
                    <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs">
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-bold text-slate-900">#{prHeader.no_spk}</span>
                        {selectedPrSpkInfo && (
                          <>
                            <span
                              className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                String(selectedPrSpkInfo.jenis_spk).toUpperCase() === 'PREVENTIVE'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {String(selectedPrSpkInfo.jenis_spk).toUpperCase() === 'PREVENTIVE' ? 'PM' : 'CM'}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-700">
                              {selectedPrSpkInfo.equipment || '-'}
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleClearPrSpkOption}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                        title="Hapus pilihan SPK"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={prSpkSearch}
                        onFocus={() => setPrSpkDropdownOpen(true)}
                        onBlur={() => setTimeout(() => setPrSpkDropdownOpen(false), 180)}
                        onChange={(e) => {
                          setPrSpkSearch(e.target.value);
                          setPrSpkDropdownOpen(true);
                        }}
                        placeholder="Pilih / cari No. SPK, mesin, atau PM (kosongkan jika rutin)"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {prSpkDropdownOpen && (
                        <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-lg">
                          {spkOptions.length === 0 ? (
                            <p className="px-3 py-2 text-[11px] text-slate-500">
                              Tidak ada SPK yang cocok.
                            </p>
                          ) : (
                            spkOptions.map((spk) => {
                              const isPm = String(spk.jenis_spk || '').toUpperCase() === 'PREVENTIVE';
                              const st = String(spk.status || 'OPEN').toUpperCase();
                              return (
                                <button
                                  key={`pr-spk-${spk.no_spk}`}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectPrSpkOption(spk);
                                  }}
                                  className="block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-sky-50 last:border-b-0"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-bold text-slate-900">
                                      #{spk.no_spk}
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        isPm
                                          ? 'bg-indigo-100 text-indigo-800'
                                          : 'bg-amber-100 text-amber-900'
                                      }`}
                                    >
                                      {isPm ? 'PREVENTIVE' : 'CORRECTIVE'}
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        st === 'CLOSED'
                                          ? 'bg-slate-200 text-slate-600'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {st}
                                    </span>
                                    {spk.tanggal && (
                                      <span className="text-[10px] text-slate-400">
                                        {spk.tanggal.slice(0, 10)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-800">
                                    {spk.equipment || 'GENERAL'}
                                    {spk.sub_equipment ? ` → ${spk.sub_equipment}` : ''}
                                  </p>
                                  {spk.masalah && (
                                    <p className="truncate text-[10px] text-slate-500">
                                      {spk.masalah}
                                    </p>
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Urgensi</label>
                  <select
                    value={prHeader.urgency}
                    onChange={(e) => setPrHeader({ ...prHeader, urgency: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="Normal">Normal</option>
                    <option value="Urgent">Urgent</option>
                    <option value="Breakdown">Breakdown</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Tanggal Dibutuhkan</label>
                  <input
                    type="date"
                    value={prHeader.required_date}
                    onChange={(e) => setPrHeader({ ...prHeader, required_date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Tujuan</label>
                  <select
                    value={prHeader.purpose}
                    onChange={(e) => setPrHeader({ ...prHeader, purpose: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="Stock Replenishment">Stock Replenishment</option>
                    <option value="Breakdown">Breakdown</option>
                    <option value="Repair">Repair</option>
                    <option value="Preventive maintenance">Preventive maintenance</option>
                    <option value="Project">Project</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Sumber</label>
                  <select
                    value={prHeader.local_import}
                    onChange={(e) => setPrHeader({ ...prHeader, local_import: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="Local">Local</option>
                    <option value="Import">Import</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Catatan Umum</label>
                  <input
                    value={prHeader.remark}
                    onChange={(e) => setPrHeader({ ...prHeader, remark: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Tambah Item ke PP <span className="font-normal text-slate-500">(bisa tambah beberapa item sekaligus dalam 1 nomor PP)</span></label>
                <input
                  ref={prSearchInputRef}
                  type="text"
                  value={prSearchPart}
                  onChange={(e) => {
                    setPrSearchPart(e.target.value);
                    void searchPartsQuick(e.target.value, setPrPartSuggestions);
                  }}
                  placeholder="Ketik Item ID atau nama sparepart untuk menambahkan ke daftar..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                {prPartSuggestions.length > 0 && (
                  <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow">
                    {prPartSuggestions.map((s) => (
                      <button
                        key={s.item_id}
                        type="button"
                        onClick={() => {
                          setPrLines((prev) => [...prev, buildPrDraftLine(s, false)]);
                          if (s.category.toUpperCase() === 'SERVICE') {
                            setPrHeader((prev) => ({ ...prev, kategori_pembelian: 'Jasa' }));
                          }
                          setPrSearchPart('');
                          setPrPartSuggestions([]);
                        }}
                        className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-sky-50"
                      >
                        <span className="truncate">
                          <strong>{s.item_id}</strong> — {s.descriptions}
                        </span>
                        <span className="ml-2 shrink-0 text-slate-600">
                          Stok: {s.current_stock} {s.unit} <span className="ml-1.5 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white">+ Tambah</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {prLines.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">
                      Daftar Item dalam PP Ini ({prLines.length} item)
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Semua item di bawah akan terbit dalam 1 nomor PP
                    </span>
                  </div>
                  {prLines.map((line, idx) => {
                    const lineKodeEq = (line.kode_equipment || 'SMP-GEN').trim();
                    const lineEqName = (line.equipment || 'GENERAL').trim();
                    const lineSubs =
                      (!lineKodeEq || lineKodeEq.toUpperCase() === 'SMP-GEN') &&
                      (!lineEqName || lineEqName.toUpperCase() === 'GENERAL')
                        ? []
                        : subEquipOptions.filter(
                            (s) =>
                              (lineKodeEq &&
                                lineKodeEq.toUpperCase() !== 'SMP-GEN' &&
                                s.kode_equipment.trim().toUpperCase() === lineKodeEq.toUpperCase()) ||
                              (lineEqName &&
                                lineEqName.toUpperCase() !== 'GENERAL' &&
                                s.equipment.trim().toUpperCase() === lineEqName.toUpperCase())
                          );
                    const lineUnit = (line.unit || 'pcs').trim();
                    const isStdUnit = Boolean(findMasterUnit(lineUnit));
                    const lineUsages = Array.isArray(line.usages) ? line.usages : [];

                    return (
                      <div
                        key={`${line.item_id}-${idx}`}
                        className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 text-xs font-semibold text-slate-900">
                            <span className="mr-1.5 inline-block rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                              #{idx + 1}
                            </span>
                            {line.label}
                          </div>
                          <button
                            type="button"
                            onClick={() => setPrLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="shrink-0 rounded bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-200"
                          >
                            Hapus
                          </button>
                        </div>

                        {lineUsages.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold text-slate-500">
                              Pilihan mesin di Master:
                            </span>
                            {lineUsages.map((u, uIdx) => {
                              const isPicked =
                                lineKodeEq.toUpperCase() === u.kode_equipment.trim().toUpperCase() &&
                                (line.sub_equipment || '').trim().toUpperCase() ===
                                  (u.sub_equipment || '').trim().toUpperCase();
                              return (
                                <button
                                  key={`pr-u-${idx}-${u.kode_equipment}-${u.kode_sub_equipment || uIdx}`}
                                  type="button"
                                  onClick={() =>
                                    setPrLines((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              kode_equipment: u.kode_equipment,
                                              equipment: u.equipment,
                                              kode_sub_equipment: u.kode_sub_equipment || '',
                                              sub_equipment: u.sub_equipment || '',
                                            }
                                          : x
                                      )
                                    )
                                  }
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                                    isPicked
                                      ? 'border-sky-600 bg-sky-600 text-white'
                                      : 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                                  }`}
                                >
                                  {u.equipment}
                                  {u.sub_equipment ? ` → ${u.sub_equipment}` : ''}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-600">
                              Qty *
                            </label>
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              value={line.qty}
                              onChange={(e) =>
                                setPrLines((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x))
                                )
                              }
                              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                              placeholder="Qty"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-semibold text-slate-600">
                              Satuan *
                            </label>
                            <select
                              value={lineUnit}
                              onChange={(e) =>
                                setPrLines((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, unit: e.target.value } : x
                                  )
                                )
                              }
                              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                            >
                              {lineUnit && !isStdUnit && (
                                <option value={lineUnit}>{lineUnit} (Satuan lama)</option>
                              )}
                              {MASTER_UNIT_GROUPS.map((grp) => (
                                <optgroup key={grp.group} label={grp.group}>
                                  {grp.units.map((u) => (
                                    <option key={u.code} value={u.code}>
                                      {u.code} — {u.keterangan}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-semibold text-slate-600">
                              Mesin / Equipment
                            </label>
                            <select
                              value={lineKodeEq || 'SMP-GEN'}
                              onChange={(e) => {
                                const val = e.target.value;
                                const found = equipOptions.find(
                                  (eq) => eq.kode_equipment.trim() === val.trim()
                                );
                                setPrLines((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          kode_equipment: val,
                                          equipment: found ? found.equipment : 'GENERAL',
                                          kode_sub_equipment: '',
                                          sub_equipment: '',
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                            >
                              <option value="SMP-GEN">GENERAL (Umum)</option>
                              {equipOptions.map((eq) => (
                                <option key={eq.kode_equipment} value={eq.kode_equipment}>
                                  {eq.equipment} ({eq.kode_equipment})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block text-[10px] font-semibold text-slate-600">
                              Sub Mesin / Sub-Equipment
                            </label>
                            <select
                              disabled={!lineKodeEq || lineKodeEq.toUpperCase() === 'SMP-GEN'}
                              value={
                                line.kode_sub_equipment
                                  ? line.kode_sub_equipment
                                  : line.sub_equipment
                                    ? '__MASTER_TEXT__'
                                    : ''
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__MASTER_TEXT__') return;
                                const found = lineSubs.find((s) => s.kode_sub_equipment === val);
                                setPrLines((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          kode_sub_equipment: val,
                                          sub_equipment: found ? found.sub_equipment : '',
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              <option value="">
                                {!lineKodeEq || lineKodeEq.toUpperCase() === 'SMP-GEN'
                                  ? '-- Pilih mesin terlebih dahulu --'
                                  : lineSubs.length === 0
                                    ? '-- Tidak ada sub-mesin terdaftar --'
                                    : '-- Umum / Seluruh Bagian Mesin Ini --'}
                              </option>
                              {!line.kode_sub_equipment && line.sub_equipment && (
                                <option value="__MASTER_TEXT__">
                                  {line.sub_equipment} (dari Master)
                                </option>
                              )}
                              {lineSubs.map((sub) => (
                                <option key={sub.kode_sub_equipment} value={sub.kode_sub_equipment}>
                                  {sub.sub_equipment} ({sub.kode_sub_equipment})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    prSearchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    prSearchInputRef.current?.focus();
                  }}
                  className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
                >
                  + Tambah Item Lain
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCancelPr}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Batal / Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={busy || prLines.length === 0}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    Kirim PP ke Manager Maintenance ({prLines.length} item)
                  </button>
                </div>
              </div>
            </form>
              </div>
            </div>
          )}

          {prLoading ? (
            <p className="py-8 text-center text-xs text-slate-500">Memuat daftar Purchase Request...</p>
          ) : prGroups.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Tidak ada Purchase Request pada filter ini.</p>
          ) : (
            <div className="space-y-3">
              {prGroups.map(([ppNo, items]) => {
                const head = items[0];
                const hasWaitingMgr = items.some((i) => i.approval_status === 'MENUNGGU_CHECK_MGR');
                const hasWaitingPm = items.some((i) => i.approval_status === 'MENUNGGU_APPROVE_PM');
                const hasApproved = items.some((i) => i.approval_status === 'APPROVED_PLANT_MGR');

                return (
                  <div key={ppNo} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{ppNo}</span>
                          <span className="text-[11px] text-slate-500">
                            {fmtDate(head.pp_date)} • {items.length} item
                          </span>
                          {head.no_spk && (
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                              SPK #{head.no_spk}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Dibuat: <strong>{head.created_by}</strong>
                          {head.checked_by ? ` • Checked: ${head.checked_by}` : ''}
                          {head.approved_by ? ` • Approved: ${head.approved_by}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {allowCheckPr && hasWaitingMgr && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePrAction('CHECK_MGR', { pp_no: ppNo })}
                            className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                          >
                            ✓ Check Semua (Mgr)
                          </button>
                        )}
                        {allowApprovePr && hasWaitingPm && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePrAction('APPROVE_PM', { pp_no: ppNo })}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            ✓ Approve Semua (Plant Mgr)
                          </button>
                        )}
                        {items.some((it) => it.approval_status !== 'REJECTED') && (
                          <a
                            href={`/api/sparepart/pr/print?pp_no=${encodeURIComponent(ppNo)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={
                              hasApproved
                                ? 'Cetak Lembar PP Resmi A4 (SUQMA Cable)'
                                : 'Cetak Lembar PP Resmi A4 (opsi tanda tangan basah)'
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            Cetak Lembar PP
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {items.map((it) => {
                        const meta = ppStatusMeta(it.approval_status);
                        return (
                          <div key={it.id_pp} className="flex flex-wrap items-start justify-between gap-2 p-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  {it.item_id}
                                </span>
                                <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                                  {meta.label}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">
                                  {it.urgency} • {it.local_import}
                                </span>
                                {it.po_status && (
                                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${poStatusCls(it.po_status)}`}>
                                    PO: {it.po_no || it.po_status}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs font-semibold text-slate-900">{it.description}</p>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                Qty: <strong>{it.qty} {it.unit}</strong> • Stok Kini: {it.current_stock_now} • Mesin: {it.equipment || 'GENERAL'}{it.sub_equipment ? ` → ${it.sub_equipment}` : ''}
                                {it.remark ? ` • ${it.remark}` : ''}
                              </p>
                              {it.rejection_reason && (
                                <p className="mt-1 text-[11px] font-semibold text-rose-700">
                                  Alasan ditolak ({it.rejected_by}): {it.rejection_reason}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1">
                              {allowCheckPr && it.approval_status === 'MENUNGGU_CHECK_MGR' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePrAction('CHECK_MGR', { id_pp: it.id_pp })}
                                    className="rounded bg-amber-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                                  >
                                    Check
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePrAction('REJECT', { id_pp: it.id_pp })}
                                    className="rounded bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-200"
                                  >
                                    Tolak
                                  </button>
                                </>
                              )}
                              {allowApprovePr && it.approval_status === 'MENUNGGU_APPROVE_PM' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePrAction('APPROVE_PM', { id_pp: it.id_pp })}
                                    className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePrAction('REJECT', { id_pp: it.id_pp })}
                                    className="rounded bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-200"
                                  >
                                    Tolak
                                  </button>
                                </>
                              )}
                              {allowCreatePr && it.approval_status === 'REJECTED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handlePrAction('RESUBMIT', { id_pp: it.id_pp })}
                                  className="rounded bg-sky-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-sky-700"
                                >
                                  Ajukan Ulang
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              disabled={prPage <= 1}
              onClick={() => setPrPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              ← Sebelumnya
            </button>
            <span className="text-slate-600">Hal {prPage} / {prTotalPages}</span>
            <button
              type="button"
              disabled={prPage >= prTotalPages}
              onClick={() => setPrPage((p) => Math.min(prTotalPages, p + 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Berikutnya →
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: Proses Purchasing (PURCHASING)                                     */}
      {/* ===================================================================== */}
      {activeTab === 'PO' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          {(() => {
            const belumPoCount =
              Number(poCounts.siap_po ?? 0) + Number(poCounts.diajukan_direksi ?? 0);
            const sudahPoCount = Number(poCounts.in_order ?? 0);
            const parsialCount = Number(poCounts.partial_received ?? 0);
            const selesaiCount = Number(poCounts.delivered ?? 0);
            const batalCount = Number(poCounts.cancelled ?? 0);
            const totalSudahPo = sudahPoCount + parsialCount + selesaiCount;
            const totalSemua = belumPoCount + totalSudahPo + batalCount;

            return (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Filter cakupan antrean Purchasing:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="btn-export-po-excel"
                      disabled={poExporting}
                      onClick={() => void handleExportPoExcel()}
                      title="Export seluruh data Proses Purchasing sesuai filter & pencarian aktif ke Excel (.xlsx)"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                      </svg>
                      <span>{poExporting ? 'Mengekspor...' : 'Export Excel'}</span>
                    </button>
                    <button
                    type="button"
                    onClick={() => {
                      setPoFilterStatus('ALL');
                      setPoPage(1);
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                      poFilterStatus === 'ALL'
                        ? 'border-slate-800 bg-slate-800 text-white shadow-sm'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-100'
                    }`}
                  >
                    <span>Semua</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                        poFilterStatus === 'ALL'
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {totalSemua}
                    </span>
                  </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                {/* Blok 1: Belum PO */}
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 lg:col-span-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-amber-900">
                        1. Belum PO (Antrean PP)
                      </p>
                      <p className="text-[10px] text-amber-800/80">
                        PP disetujui Plant Manager • belum terbit No. PO
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
                      {belumPoCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPoFilterStatus('Siap Dibuat PO');
                        setPoPage(1);
                      }}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        poFilterStatus === 'Siap Dibuat PO'
                          ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
                          : 'border-amber-200 bg-white text-slate-800 hover:border-amber-400 hover:bg-amber-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold">Belum PO</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                            poFilterStatus === 'Siap Dibuat PO'
                              ? 'bg-white/20 text-white'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {belumPoCount}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Blok 2: Sudah PO & Pengiriman */}
                <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 lg:col-span-8">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-950">
                        2. Sudah PO &amp; Pengiriman
                      </p>
                      <p className="text-[10px] text-indigo-800/80">
                        Sudah memiliki No. PO • siap diterima Gudang (IN) hingga selesai
                      </p>
                    </div>
                    <span className="rounded-full bg-indigo-200 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-950">
                      {totalSudahPo} PO
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      { value: 'In Order', label: 'Sudah PO', count: sudahPoCount },
                      { value: 'Partial Received', label: 'Parsial', count: parsialCount },
                      { value: 'Delivered', label: 'Selesai', count: selesaiCount },
                      { value: 'Cancelled', label: 'Dibatalkan', count: batalCount },
                    ].map((tile) => {
                      const active = poFilterStatus === tile.value;
                      return (
                        <button
                          key={tile.value}
                          type="button"
                          onClick={() => {
                            setPoFilterStatus(tile.value);
                            setPoPage(1);
                          }}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            active
                              ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                              : 'border-indigo-200 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[11px] font-bold">{tile.label}</span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                                active ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-900'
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
              </div>
                </div>
            );
          })()}

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={poQuery}
              onChange={(e) => {
                setPoQuery(e.target.value);
                setPoPage(1);
              }}
              placeholder="Cari No. PP, No. PO, Supplier, Item ID, atau PIC Purchasing..."
              className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={poFilterStatus === 'PO Diajukan Direksi' ? 'Siap Dibuat PO' : poFilterStatus}
              onChange={(e) => {
                setPoFilterStatus(e.target.value);
                setPoPage(1);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="ALL">Semua Status</option>
              <option value="Siap Dibuat PO">
                Belum PO ({Number(poCounts.siap_po ?? 0) + Number(poCounts.diajukan_direksi ?? 0)})
              </option>
              <option value="In Order">Sudah PO ({poCounts.in_order ?? 0})</option>
              <option value="Partial Received">Sudah PO — Parsial ({poCounts.partial_received ?? 0})</option>
              <option value="Delivered">Sudah PO — Selesai ({poCounts.delivered ?? 0})</option>
              <option value="Cancelled">Dibatalkan ({poCounts.cancelled ?? 0})</option>
            </select>
          </div>

          {poLoading ? (
            <p className="py-8 text-center text-xs text-slate-500">Memuat antrean Proses Purchasing...</p>
          ) : poList.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Tidak ada data PO pada filter ini.</p>
          ) : (
            <div className="space-y-2">
              {poList.map((po) => (
                <div key={po.id_monitoring} className="rounded-xl border border-slate-200 bg-slate-50/40 p-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="w-full min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="whitespace-nowrap rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                          {po.pp_no}
                        </span>
                        <span className="whitespace-nowrap rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                          {po.item_id}
                        </span>
                        {po.po_no ? (
                          <span className="whitespace-nowrap rounded bg-indigo-700 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                            No. PO: {po.po_no}
                          </span>
                        ) : (
                          <span className="whitespace-nowrap rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                            Belum Ada No. PO
                          </span>
                        )}
                        <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-bold ${poStatusCls(po.current_status)}`}>
                          {formatPoStatusLabel(po.current_status)}
                        </span>
                        {po.no_spk && (
                          <span className="whitespace-nowrap rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                            SPK #{po.no_spk}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs font-semibold leading-snug text-slate-900">{po.description}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        Order: <strong>{po.qty_ordered} {po.unit}</strong> • Diterima: <strong>{po.qty_received}</strong> • Sisa: <strong>{po.qty_remaining}</strong> • Mesin: {po.equipment || 'GENERAL'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                        PO: <strong>{po.po_no || '-'}</strong> • Supplier: <strong>{po.supplier || '-'}</strong> • Tgl PO: {fmtDate(po.po_date)} • ETA: {fmtDate(po.eta_date)}
                        {po.pic_purchasing ? ` • PIC: ${po.pic_purchasing}` : ''}
                      </p>
                      {po.pp_approved_by && (
                        <p className="mt-0.5 text-[10px] text-emerald-700">
                          ✓ Checked: {po.pp_checked_by || '-'} • Approved Plant Mgr: {po.pp_approved_by}
                        </p>
                      )}
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2.5 sm:w-auto sm:shrink-0 sm:justify-end sm:border-t-0 sm:pt-0">
                      {allowManagePo && (
                        <button
                          type="button"
                          onClick={() => openEditPo(po)}
                          className="rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700"
                        >
                          Update PO
                        </button>
                      )}
                      {allowInv &&
                        po.qty_remaining > 0 &&
                        (po.current_status === 'In Order' || po.current_status === 'Partial Received') && (
                          <button
                            type="button"
                            onClick={() => quickReceiveFromPo(po)}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            Terima Barang (IN)
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              disabled={poPage <= 1}
              onClick={() => setPoPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              ← Sebelumnya
            </button>
            <span className="text-slate-600">Hal {poPage} / {poTotalPages}</span>
            <button
              type="button"
              disabled={poPage >= poTotalPages}
              onClick={() => setPoPage((p) => Math.min(poTotalPages, p + 1))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              Berikutnya →
            </button>
          </div>
        </div>
      )}

      {/* Modal Edit PO (Purchasing) */}
      {editingPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3">
          <form
            onSubmit={handleSavePo}
            className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Update PO — {editingPo.pp_no}
                </h3>
                <p className="text-xs text-slate-600">
                  {editingPo.item_id} • {editingPo.description} ({editingPo.qty_ordered} {editingPo.unit})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPo(null)}
                className="rounded-md px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Status PO</label>
                <select
                  value={
                    poEditForm.current_status === 'PO Diajukan Direksi'
                      ? 'Siap Dibuat PO'
                      : poEditForm.current_status
                  }
                  disabled={
                    editingPo?.current_status === 'Partial Received' ||
                    editingPo?.current_status === 'Delivered'
                  }
                  onChange={(e) => setPoEditForm({ ...poEditForm, current_status: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {(editingPo?.current_status === 'Partial Received' ||
                    editingPo?.current_status === 'Delivered') && (
                    <option value={editingPo.current_status}>
                      {formatPoStatusLabel(editingPo.current_status)} (Otomatis dari Gudang)
                    </option>
                  )}
                  {(['Siap Dibuat PO', 'In Order', 'Cancelled'] as const)
                    .filter((st) => !(st === 'Cancelled' && (editingPo?.qty_received ?? 0) > 0))
                    .map((st) => (
                      <option key={st} value={st}>
                        {formatPoStatusLabel(st)}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">No. PO</label>
                <input
                  value={poEditForm.po_no}
                  onChange={(e) => {
                    const val = e.target.value;
                    const locked =
                      editingPo?.current_status === 'Partial Received' ||
                      editingPo?.current_status === 'Delivered';
                    setPoEditForm((prev) => {
                      let nextSt = prev.current_status;
                      if (!locked && prev.current_status !== 'Cancelled') {
                        if (val.trim()) {
                          nextSt = 'In Order';
                        } else if ((editingPo?.qty_received ?? 0) === 0) {
                          nextSt = 'Siap Dibuat PO';
                        }
                      }
                      return { ...prev, po_no: val, current_status: nextSt };
                    });
                  }}
                  placeholder="Contoh: PO/PPN/0421"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Mengisi No. PO otomatis mengubah status menjadi <strong>Sudah PO</strong>.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Supplier</label>
                <input
                  value={poEditForm.supplier}
                  onChange={(e) => setPoEditForm({ ...poEditForm, supplier: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Tanggal PO</label>
                <input
                  type="date"
                  value={poEditForm.po_date}
                  onChange={(e) => setPoEditForm({ ...poEditForm, po_date: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">ETA Kedatangan</label>
                <input
                  type="date"
                  value={poEditForm.eta_date}
                  onChange={(e) => setPoEditForm({ ...poEditForm, eta_date: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">PIC Purchasing</label>
                <input
                  value={poEditForm.pic_purchasing}
                  onChange={(e) => setPoEditForm({ ...poEditForm, pic_purchasing: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Catatan</label>
                <input
                  value={poEditForm.remark}
                  onChange={(e) => setPoEditForm({ ...poEditForm, remark: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPo(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                Simpan Update PO
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: STOCK OPNAME & AUDIT TRAIL                                     */}
      {/* ===================================================================== */}
      {activeTab === 'PO_DOC' && allowPoDoc && (
        <PurchaseOrderPanel
          isSystemAdmin={isSystemAdmin}
          userName={userName}
          userRole={role}
          onPoChanged={() => {
            void loadParts(false);
            void loadPo();
          }}
                  externalCreateTrigger={poCreateTrigger}
          onFormOpenChange={setPoDocFormOpen}
        />
      )}

      {activeTab === 'OPNAME' && (
        <div className="space-y-4">
          {allowInv && (
            <form
              onSubmit={handleSubmitOpname}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <h2 className="text-sm font-bold text-slate-900">Buat Draf Stock Opname Fisik</h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Filter Kategori Part
                  </label>
                  <select
                    value={opCatFilter}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setOpCatFilter(nextCat);
                      if (opSearchPart.trim().length >= 2) {
                        void searchPartsQuick(opSearchPart, setOpPartSuggestions, nextCat);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="ALL">Semua Kategori</option>
                    <option value="MECHANICAL">MECHANICAL</option>
                    <option value="ELECTRICAL">ELECTRICAL</option>
                    <option value="CONSUMABLE">CONSUMABLE</option>
                  </select>
                </div>

                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-semibold text-slate-700">Cari Sparepart *</label>
                  <input
                    type="text"
                    value={opSearchPart}
                    onChange={(e) => {
                      setOpSearchPart(e.target.value);
                      void searchPartsQuick(e.target.value, setOpPartSuggestions, opCatFilter);
                    }}
                    placeholder="Ketik Item ID atau nama barang..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  {opPartSuggestions.length > 0 && (
                    <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow">
                      {opPartSuggestions
                        .filter((s) => s.category.toUpperCase() !== 'SERVICE')
                        .map((s) => (
                          <button
                            key={s.item_id}
                            type="button"
                            onClick={() => {
                              setOpForm((f) => ({
                                ...f,
                                item_id: s.item_id,
                                item_label: `${s.item_id} — ${s.descriptions}`,
                                item_unit: s.unit || '',
                                system_stock: s.current_stock,
                                actual_stock: String(s.current_stock),
                                location: s.location || '',
                              }));
                              setOpSearchPart('');
                              setOpPartSuggestions([]);
                            }}
                            className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-sky-50"
                          >
                            <span className="truncate">
                              <strong>{s.item_id}</strong> — {s.descriptions}
                              <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {s.category}
                              </span>
                            </span>
                            <span className="ml-2 shrink-0 font-bold">
                              Sistem: {s.current_stock} {s.unit}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {opForm.item_id && (
                <p className="rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900">
                  {opForm.item_label} • Stok Sistem Saat Ini:{' '}
                  <strong>
                    {opForm.system_stock} {opForm.item_unit}
                  </strong>
                </p>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Stok Fisik Aktual *
                    {opForm.item_unit && (
                      <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-800">
                        {opForm.item_unit}
                      </span>
                    )}
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    value={opForm.actual_stock}
                    onChange={(e) => setOpForm({ ...opForm, actual_stock: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Kondisi Fisik</label>
                  <select
                    value={opForm.physical_condition}
                    onChange={(e) => setOpForm({ ...opForm, physical_condition: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="Good">Good</option>
                    <option value="Damaged">Damaged / Rusak</option>
                    <option value="Obsolete">Obsolete</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Petugas Hitung (Master Teknisi)
                  </label>
                  <select
                    value={opForm.checked_by}
                    onChange={(e) => setOpForm({ ...opForm, checked_by: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Pilih Petugas (Master Teknisi) --</option>
                    {opForm.checked_by &&
                      !teknisiOptions.some(
                        (t) =>
                          t.nama_karyawan.toLowerCase() === opForm.checked_by.trim().toLowerCase()
                      ) && <option value={opForm.checked_by}>{opForm.checked_by}</option>}
                    {teknisiOptions.map((t) => (
                      <option key={`op-chk-${t.id_teknisi}`} value={t.nama_karyawan}>
                        {t.nama_karyawan} ({t.nama_panggilan})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Waktu Hitung Fisik (Opsional)
                  </label>
                  <input
                    type="datetime-local"
                    value={opForm.captured_at}
                    onChange={(e) => setOpForm({ ...opForm, captured_at: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Catatan</label>
                  <input
                    value={opForm.remark}
                    onChange={(e) => setOpForm({ ...opForm, remark: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  Simpan Draf Opname
                </button>
              </div>
            </form>
          )}

          {allowInv && (
            <form
              onSubmit={handleImportOpnameExcel}
              className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Impor Massal Stock Opname dari Excel (.xlsx)
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Unduh template berisi daftar sparepart aktif, isi kolom <strong>Stok Fisik Aktual</strong>, lalu unggah untuk membuat draf massal (baris kosong otomatis dilewati).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={opImportCat}
                    onChange={(e) => setOpImportCat(e.target.value)}
                    className="rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">Template: Semua Kategori</option>
                    <option value="MECHANICAL">Template: MECHANICAL</option>
                    <option value="ELECTRICAL">Template: ELECTRICAL</option>
                    <option value="CONSUMABLE">Template: CONSUMABLE</option>
                  </select>
                  <a
                    href={`/api/sparepart/opname/template?category=${encodeURIComponent(opImportCat)}`}
                    className="rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-50"
                  >
                    Unduh Template Excel
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Petugas Hitung (Master Teknisi)
                  </label>
                  <select
                    value={opImportCheckedBy}
                    onChange={(e) => setOpImportCheckedBy(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Pilih Petugas --</option>
                    {opImportCheckedBy &&
                      !teknisiOptions.some(
                        (t) =>
                          t.nama_karyawan.toLowerCase() === opImportCheckedBy.trim().toLowerCase()
                      ) && <option value={opImportCheckedBy}>{opImportCheckedBy}</option>}
                    {teknisiOptions.map((t) => (
                      <option key={`op-imp-chk-${t.id_teknisi}`} value={t.nama_karyawan}>
                        {t.nama_karyawan} ({t.nama_panggilan})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    File Hasil Hitung (.xlsx / .xls / .csv) *
                  </label>
                  <input
                    ref={opFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setOpImportFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs file:mr-2 file:rounded file:border-0 file:bg-teal-100 file:px-2.5 file:py-1 file:text-xs file:font-bold file:text-teal-900"
                  />
                </div>

                <div className="flex items-end sm:col-span-3">
                  <button
                    type="submit"
                    disabled={opImportBusy || !opImportFile}
                    className="w-full rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {opImportBusy ? 'Mengimpor...' : 'Upload ke Draf Opname'}
                  </button>
                </div>
              </div>

              {opImportReport && (
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {opImportReport.batch_id && (
                      <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                        {opImportReport.batch_id}
                      </span>
                    )}
                    <span className="font-semibold text-emerald-700">
                      Masuk Draf: {opImportReport.insertedCount} item
                    </span>
                    <span className="text-slate-600">• Berselisih: {opImportReport.diffCount}</span>
                    <span className="text-slate-500">
                      • Kosong dilewati: {opImportReport.skippedEmptyCount}
                    </span>
                  </div>
                  {opImportReport.errors.length > 0 && (
                    <div className="mt-2 max-h-32 overflow-y-auto rounded bg-rose-50 p-2 text-[11px] text-rose-800">
                      <p className="font-bold">Baris gagal validasi ({opImportReport.errors.length}):</p>
                      {opImportReport.errors.map((er, i) => (
                        <p key={`err-${i}`}>
                          Baris {er.row} ({er.item_id}): {er.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={opQuery}
                onChange={(e) => setOpQuery(e.target.value)}
                placeholder="Cari Item ID, deskripsi, atau petugas opname..."
                className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={opFilterStatus}
                onChange={(e) => setOpFilterStatus(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ALL">Semua Status</option>
                <option value="DRAFT">DRAFT (Menunggu Posting)</option>
                <option value="POSTED">POSTED</option>
                <option value="LEGACY">LEGACY</option>
              </select>
            </div>

            {opList.some((o) => o.process_status === 'DRAFT') && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <span className="text-xs font-semibold text-amber-900">
                  {opList.filter((o) => o.process_status === 'DRAFT').length} draf Stock Opname menunggu posting
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {allowPostOp && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBulkOpnameAction('POST_ALL_DRAFT')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      ✓ Posting Semua Draf ({opList.filter((o) => o.process_status === 'DRAFT').length})
                    </button>
                  )}
                  {allowInv && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBulkOpnameAction('CANCEL_ALL_DRAFT')}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      Batalkan Semua Draf
                    </button>
                  )}
                </div>
              </div>
            )}

            {opLoading ? (
              <p className="py-6 text-center text-xs text-slate-500">Memuat riwayat Stock Opname...</p>
            ) : (
              <div className="space-y-2">
                {opList.map((op) => (
                  <div key={op.audit_id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {op.item_id}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              op.process_status === 'DRAFT'
                                ? 'bg-amber-100 text-amber-800'
                                : op.process_status === 'POSTED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {op.process_status}
                          </span>
                          <span className="text-[11px] text-slate-500">{fmtDate(op.opname_date)}</span>
                          {op.batch_id && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                              {op.batch_id}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-semibold text-slate-900">{op.description}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Sistem: <strong>{op.system_stock} {op.unit}</strong> • Fisik: <strong>{op.actual_stock} {op.unit}</strong> • Selisih:{' '}
                          <strong className={op.difference === 0 ? 'text-slate-700' : op.difference > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {op.difference > 0 ? `+${op.difference}` : op.difference} ({op.status_selisih || '-'})
                          </strong>
                        </p>
                        {op.process_status === 'DRAFT' && Number(op.pending_movement || 0) !== 0 && (
                          <p className="mt-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900">
                            Mutasi pasca-hitung: {Number(op.pending_movement) > 0 ? `+${op.pending_movement}` : op.pending_movement} {op.unit} • Estimasi saldo saat posting:{' '}
                            <strong>{Math.round((op.actual_stock + Number(op.pending_movement || 0)) * 10000) / 10000} {op.unit}</strong>
                          </p>
                        )}
                        {op.process_status === 'POSTED' &&
                          op.stock_after_posting !== null &&
                          op.stock_after_posting !== undefined &&
                          op.stock_after_posting !== op.actual_stock && (
                            <p className="mt-0.5 text-[11px] font-semibold text-teal-800">
                              Saldo final setelah rekonsiliasi mutasi susulan: <strong>{op.stock_after_posting} {op.unit}</strong>
                            </p>
                          )}
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          Dicek: {op.checked_by || '-'}
                          {op.captured_at ? ` • Waktu hitung: ${fmtDateTime(op.captured_at)}` : ''}
                          {op.posted_by ? ` • Diposting: ${op.posted_by} (${fmtDateTime(op.posted_at)})` : ''}
                        </p>
                      </div>

                      {op.process_status === 'DRAFT' && (
                        <div className="flex gap-1.5">
                          {allowPostOp && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleOpnameAction(op.audit_id, 'POST')}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              Posting Stok
                            </button>
                          )}
                          {allowInv && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleOpnameAction(op.audit_id, 'CANCEL')}
                              className="rounded-lg bg-rose-100 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-200"
                            >
                              Batal
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    
      {showPartImportModal && allowPartExcelAdmin && (
        <div
          data-testid="part-import-popup-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !partImportBusy) setShowPartImportModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-600" />
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                  Import Sparepart dari Excel (.xlsx)
                </span>
              </div>
              <button
                type="button"
                disabled={partImportBusy}
                onClick={() => setShowPartImportModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                ✕ Tutup
              </button>
            </div>

            <form onSubmit={handleImportPartsExcel} className="space-y-4 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="space-y-0.5">
                  <p className="font-bold text-emerald-950">Langkah 1: Gunakan Template Resmi</p>
                  <p className="text-[11px] text-emerald-800">
                    Template sudah memuat dropdown Kategori, referensi Kode Mesin/Sub-Mesin, dan Master Kategori.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={partExportingTpl}
                  onClick={() => void handleDownloadPartTemplate()}
                  className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {partExportingTpl ? 'Mengunduh...' : 'Unduh Template (.xlsx)'}
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">
                  Langkah 2: Pilih File Excel (.xlsx) *
                </label>
                <input
                  ref={partImportFileRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => setPartImportFile(e.target.files?.[0] || null)}
                  className="block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-indigo-700 hover:file:bg-indigo-100"
                />
                <p className="text-[11px] text-slate-500">
                  Kolom <strong>Item ID</strong> boleh dikosongkan agar sistem menomori otomatis (M/E/C/S-xxxx).
                </p>
              </div>

              {allowEditPart && (
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <label className="block font-bold text-slate-700">
                    Jika Item ID Sudah Terdaftar di Katalog:
                  </label>
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-4">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                      <input
                        type="radio"
                        name="part_import_mode"
                        checked={partImportMode === 'SKIP'}
                        onChange={() => setPartImportMode('SKIP')}
                      />
                      Lewati (Aman — hanya tambah part baru)
                    </label>
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                      <input
                        type="radio"
                        name="part_import_mode"
                        checked={partImportMode === 'UPDATE'}
                        onChange={() => setPartImportMode('UPDATE')}
                      />
                      Perbarui metadata (tanpa ubah stok)
                    </label>
                  </div>
                </div>
              )}

              {partImportReport && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                      Ditambah: {partImportReport.insertedCount}
                    </span>
                    {partImportReport.updatedCount > 0 && (
                      <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-sky-800">
                        Diperbarui: {partImportReport.updatedCount}
                      </span>
                    )}
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-slate-700">
                      Dilewati: {partImportReport.skippedCount}
                    </span>
                    {partImportReport.errorCount > 0 && (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                        Gagal: {partImportReport.errorCount}
                      </span>
                    )}
                  </div>
                  {partImportReport.errors.length > 0 && (
                    <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-rose-200 bg-white p-2 text-[11px] text-rose-800">
                      {partImportReport.errors.map((err, idx) => (
                        <p key={`${err.row}-${idx}`}>
                          <strong>Baris {err.row}</strong> ({err.item_id}): {err.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  disabled={partImportBusy}
                  onClick={() => setShowPartImportModal(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={partImportBusy || !partImportFile}
                  className="rounded-lg bg-indigo-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {partImportBusy ? 'Memproses Import...' : 'Proses Import Excel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PartEditModal
        part={editingPart}
        equipOptions={equipOptions}
        subEquipOptions={subEquipOptions}
        partCategories={partCategories}
        canAddSub={allowRegisterPart}
        canAddFamily={allowEditPart}
        onCategoryCreated={handlePartCategoryCreated}
        onClose={() => setEditingPart(null)}
        onSaved={(msg) => {
          setEditingPart(null);
          setNotice({ type: 'ok', text: msg });
          void loadParts(false);
        }}
      />

      {portalReady &&
        createPortal(
          <>
            {txFabMenuOpen && !showTxForm && !scannerOpen && (
              <div
                onClick={() => setTxFabMenuOpen(false)}
                className="fixed inset-0 z-[58] bg-slate-950/20"
              />
            )}
            <DraggableFabDock storageKey="suqma_sparepart_fab_pos"
              style={{
                display:
                  scannerOpen ||
                  (activeTab === 'TRANSAKSI' && showTxForm) ||
                  (activeTab === 'KATALOG' && (showNewPart || showPartImportModal)) ||
                  (activeTab === 'PR' && showNewPr) ||
                  (activeTab === 'PO_DOC' && poDocFormOpen)
                    ? 'none'
                    : undefined,
              }}
              className="fixed z-[60] flex flex-col gap-2.5"
            >
              {/* FAB + untuk Tab Katalog & Stok (Tambah Part Baru) */}
              {activeTab === 'KATALOG' && allowRegisterPart && (
                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setShowNewPart(true);
                    if (!newPartForm.item_id) {
                      void fetchNextItemId(newPartForm.category || 'MECHANICAL');
                    }
                  }}
                  title="Tambah Sparepart / Jasa Baru"
                  aria-label="Tambah Sparepart atau Jasa Baru"
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-600 text-white shadow-2xl ring-4 ring-white/90 transition hover:bg-sky-700 active:scale-95"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="h-6 w-6" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                </button>
              )}

              {/* FAB + untuk Tab Masuk / Keluar (Pilihan Cepat IN / OUT) */}
              {activeTab === 'TRANSAKSI' && (allowInv || allowOut) && (
                <>
                  {txFabMenuOpen && (
                    <div className="mb-1 flex flex-col items-end gap-2">
                      {allowInv && (
                        <button
                          type="button"
                          onClick={() => openTxPopup('IN')}
                          className="flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xl ring-2 ring-white transition hover:bg-emerald-700 active:scale-95"
                        >
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-sm leading-none">
                            +
                          </span>
                          <span>Barang Masuk (IN)</span>
                        </button>
                      )}
                      {allowOut && (
                        <button
                          type="button"
                          onClick={() => openTxPopup('OUT')}
                          className="flex items-center gap-2 rounded-full bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xl ring-2 ring-white transition hover:bg-rose-700 active:scale-95"
                        >
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-sm leading-none">
                            −
                          </span>
                          <span>Barang Keluar (OUT)</span>
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (allowInv && allowOut) {
                        setTxFabMenuOpen((prev) => !prev);
                      } else {
                        openTxPopup(allowInv ? 'IN' : 'OUT');
                      }
                    }}
                    title={
                      txFabMenuOpen
                        ? 'Tutup Pilihan Transaksi'
                        : 'Catat Transaksi Barang (Masuk / Keluar)'
                    }
                    aria-label="Catat Transaksi Barang Masuk atau Keluar"
                    className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-2xl ring-4 ring-white/90 transition active:scale-95 ${
                      txFabMenuOpen
                        ? 'bg-slate-700 hover:bg-slate-800'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      className={`h-6 w-6 transition-transform duration-200 ${
                        txFabMenuOpen ? 'rotate-45' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                    </svg>
                  </button>
                </>
              )}

              {/* FAB + untuk Tab Purchase Request (Buat PP Baru) */}
              {activeTab === 'PR' && allowCreatePr && (
                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setShowNewPr(true);
                  }}
                  title="Buat Purchase Request (PP) Baru"
                  aria-label="Buat Purchase Request PP Baru"
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-600 text-white shadow-2xl ring-4 ring-white/90 transition hover:bg-amber-700 active:scale-95"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="h-6 w-6" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                </button>
              )}

              {/* FAB + untuk Tab Purchase Order (Buat PO Baru) */}
              {activeTab === 'PO_DOC' && allowPoDoc && (
                <button
                  type="button"
                  onClick={() => setPoCreateTrigger((n) => n + 1)}
                  title="Buat Purchase Order (PO) Baru"
                  aria-label="Buat Purchase Order PO Baru"
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-700 text-white shadow-2xl ring-4 ring-white/90 transition hover:bg-indigo-800 active:scale-95"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="h-6 w-6" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setTxFabMenuOpen(false);
                  setScanNotice(null);
                  scanRun.current++;
                  setScannerOpen(true);
                }}
                aria-label="Scan QR Code atau Barcode Sparepart"
                className="flex items-center gap-2 rounded-full bg-sky-600 px-4 py-3 text-xs font-extrabold text-white shadow-2xl ring-4 ring-white/90 transition hover:bg-sky-700 active:scale-95 active:bg-sky-800"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
                  <path strokeLinecap="round" d="M7 12h10" />
                </svg>
                <span>Scan QR / Barcode</span>
              </button>
            </DraggableFabDock>
          </>,
          document.body
        )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => void handleScannedPartCode(code)}
      />
    </div>
  );
}
