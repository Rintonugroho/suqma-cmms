'use client';
import InstantQrModal, { type InstantQrItem } from '@/components/InstantQrModal';
import { fetchMasterCached, getCachedPartCategories, setCachedPartCategories, useDebouncedValue } from '@/lib/clientCache';
import dynamic from 'next/dynamic';

import BarcodeScannerModal from '@/components/BarcodeScannerModal';
import DualScanMaterialIssueModal from '@/components/DualScanMaterialIssueModal';

import PartCategoryPicker, { type CreatedPartCategory } from '@/components/PartCategoryPicker';

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { canApprovePp, canCheckPp, canCreatePp, canExecuteMaintenance, canManageInventory, canManagePo, canAccessPurchaseOrder, canPostOpname, normalizeRole, type UserRole, canRegisterMasterPart, canEditMasterPart, canManageUsers, canAccessPurchaseRequest, canAccessPurchasingProcess, canAccessStockOpname, canAccessSparepartSubTab } from '@/lib/roles';
import PartEditModal, { type PartCategoryOption } from '@/components/PartEditModal';
import { MASTER_UNIT_GROUPS, findMasterUnit } from '@/lib/units';
import { parseUniversalQr } from '@/lib/qrParser';

const DynamicModuleLoader = () => (
  <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500 shadow-sm">
    Memuat modul...
  </div>
);
const PurchaseOrderPanel = dynamic(() => import('@/components/PurchaseOrderPanel'), { loading: DynamicModuleLoader });

import { ConfirmDialog, ToastNotification } from '@/components/ui';
import KatalogStokView from '@/components/sparepart/KatalogStokView';
import MutasiStokView from '@/components/sparepart/MutasiStokView';
import PurchaseRequestView from '@/components/sparepart/PurchaseRequestView';
import ProsesPurchasingView from '@/components/sparepart/ProsesPurchasingView';
import StokOpnameView from '@/components/sparepart/StokOpnameView';
import type { SparepartSubTab } from '@/components/sparepart/SparepartUiKit';
export type { SparepartSubTab };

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
  photo_path?: string | null;
  photo_thumb_path?: string | null;
  photo_updated_at?: string | null;
  photo_updated_by?: string | null;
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
  with_photo?: number;
  without_photo?: number;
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
  category?: string;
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
  const allowPrTab = canAccessPurchaseRequest(role, isSystemAdmin);
  const allowPoTab = canAccessPurchasingProcess(role, isSystemAdmin);
  const allowPoDoc = canAccessPurchaseOrder(role, isSystemAdmin);
  const allowOpnameTab = canAccessStockOpname(role, isSystemAdmin);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
  const [instantQr, setInstantQr] = useState<{ heading: string; items: InstantQrItem[] } | null>(null);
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
  const [selectedDetailPart, setSelectedDetailPart] = useState<PartRow | null>(null);
  const [selectedTxPartStock, setSelectedTxPartStock] = useState<number | null>(null);
  const [confirmTogglePart, setConfirmTogglePart] = useState<PartRow | null>(null);

  function openTxPopup(mode?: 'IN' | 'OUT') {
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
    const timer = window.setTimeout(() => {
      setNotice(null);
      setScanNotice(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab]);

  const txFormRef = useRef<HTMLFormElement | null>(null);
  const [dualScanOpen, setDualScanOpen] = useState(false);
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

  const [txMonthFilter, setTxMonthFilter] = useState('ALL');
  const [txMachineFilter, setTxMachineFilter] = useState('ALL');
  const [txIncludeVoid, setTxIncludeVoid] = useState(false);
  const [txMonthOptions, setTxMonthOptions] = useState<string[]>([]);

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
  const [prMonthFilter, setPrMonthFilter] = useState('ALL');
  const [prPriorityFilter, setPrPriorityFilter] = useState('ALL');
  const [prMonthOptions, setPrMonthOptions] = useState<string[]>([]);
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
  const [poPriorityFilter, setPoPriorityFilter] = useState('ALL');
  const [poExporting, setPoExporting] = useState(false);

  async function handleExportPoExcel() {
    setPoExporting(true);
    setNotice(null);
    try {
      const effectiveStatus = poFilterStatus === 'PO Diajukan Direksi' ? 'Siap Dibuat PO' : poFilterStatus;
      const qs = new URLSearchParams({
        status: effectiveStatus || 'ALL',
        ...(poQuery.trim() ? { q: poQuery.trim() } : {}),
        ...(poPriorityFilter !== 'ALL' ? { urgency: poPriorityFilter } : {}),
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
    equipment: '',
    system_stock: 0,
    actual_stock: '',
    location: '',
    physical_condition: 'Good',
    checked_by: userName,
    captured_at: '',
    remark: '',
  });

  const [poEtaException, setPoEtaException] = useState(false);
  const [poEtaExceptionReason, setPoEtaExceptionReason] = useState('');

  const partsLoadAbortRef = useRef<AbortController | null>(null);
  const partsLoadSeqRef = useRef(0);
  const quickSearchTimerRef = useRef<number | null>(null);
  const quickSearchAbortRef = useRef<AbortController | null>(null);
  const quickSearchSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      partsLoadAbortRef.current?.abort();
      quickSearchAbortRef.current?.abort();
      if (quickSearchTimerRef.current !== null) window.clearTimeout(quickSearchTimerRef.current);
    };
  }, []);

  const loadParts = useCallback(async (withMeta = false) => {
    partsLoadAbortRef.current?.abort();
    const controller = new AbortController();
    partsLoadAbortRef.current = controller;
    const seq = ++partsLoadSeqRef.current;
    setPartsLoading(true);
    try {
      const cachedCats = withMeta ? getCachedPartCategories<PartCategoryOption>() : null;
      if (cachedCats && cachedCats.length > 0) {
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
      const res = await fetch(
        `/api/sparepart/parts?${qs.toString()}${showInactive && allowEditPart ? '&includeInactive=1' : ''}`,
        { cache: 'no-store', signal: controller.signal }
      );
      const d = await res.json();
      if (controller.signal.aborted || seq !== partsLoadSeqRef.current) return;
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
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
    } finally {
      if (!controller.signal.aborted && seq === partsLoadSeqRef.current) setPartsLoading(false);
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
        ...(txMonthFilter !== 'ALL' ? { month: txMonthFilter } : {}),
        ...(txMachineFilter !== 'ALL' ? { equipment: txMachineFilter } : {}),
        ...(txIncludeVoid ? { include_void: '1' } : {}),
      });
      const res = await fetch(`/api/sparepart/transactions?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setTxList(d.data || []);
        setTxTotalPages(d.pagination?.totalPages ?? 1);
        if (Array.isArray(d.months)) setTxMonthOptions(d.months);
      }
    } finally {
      setTxLoading(false);
    }
  }, [txPage, txFilterType, debouncedTxQuery, txMonthFilter, txMachineFilter, txIncludeVoid]);

  async function handleVoidTx(
    tx: TxRow,
    reason: string
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`/api/sparepart/transactions/${tx.id_tx}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const d = await res.json();
      if (!res.ok) {
        return { ok: false, error: d.error || 'Gagal membatalkan transaksi.' };
      }
      setNotice({ type: 'ok', text: d.message || `Transaksi ${tx.tx_code} berhasil dibatalkan.` });
      void loadTransactions();
      void loadParts(false);
      if (tx.tx_type === 'IN' && (tx.po_no || tx.pp_no)) void loadPo();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Koneksi terganggu saat membatalkan transaksi.' };
    }
  }

  const loadPr = useCallback(async () => {
    setPrLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(prPage),
        limit: '40',
        status: prFilterStatus,
        ...(debouncedPrQuery.trim() ? { q: debouncedPrQuery.trim() } : {}),
        ...(prMonthFilter !== 'ALL' ? { month: prMonthFilter } : {}),
        ...(prPriorityFilter !== 'ALL' ? { urgency: prPriorityFilter } : {}),
      });
      const res = await fetch(`/api/sparepart/pr?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (res.ok) {
        setPrList(d.data || []);
        setPrCounts(d.counts || {});
        setPrTotalPages(d.pagination?.totalPages ?? 1);
        if (Array.isArray(d.months)) setPrMonthOptions(d.months);
      }
    } finally {
      setPrLoading(false);
    }
  }, [prPage, prFilterStatus, debouncedPrQuery, prMonthFilter, prPriorityFilter]);

  const loadPo = useCallback(async () => {
    setPoLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(poPage),
        limit: '40',
        status: poFilterStatus,
        ...(debouncedPoQuery.trim() ? { q: debouncedPoQuery.trim() } : {}),
        ...(poPriorityFilter !== 'ALL' ? { urgency: poPriorityFilter } : {}),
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
  }, [poPage, poFilterStatus, debouncedPoQuery, poPriorityFilter]);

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
    const timer = window.setTimeout(() => {
      if (activeTab === 'KATALOG') void loadParts(false);
      if (activeTab === 'TRANSAKSI') void loadTransactions();
      if (activeTab === 'PR' && allowPrTab) void loadPr();
      if (activeTab === 'PO' && allowPoTab) void loadPo();
      if (activeTab === 'OPNAME' && allowOpnameTab) void loadOpname();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, allowPrTab, allowPoTab, allowOpnameTab, loadParts, loadTransactions, loadPr, loadPo, loadOpname]);

  // Pencarian cepat part untuk form Transaksi / PR / Opname
  function searchPartsQuick(
    query: string,
    setter: (rows: PartRow[]) => void,
    category?: string
  ) {
    if (quickSearchTimerRef.current !== null) {
      window.clearTimeout(quickSearchTimerRef.current);
      quickSearchTimerRef.current = null;
    }
    quickSearchAbortRef.current?.abort();
    const seq = ++quickSearchSeqRef.current;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setter([]);
      return;
    }
    quickSearchTimerRef.current = window.setTimeout(async () => {
      const controller = new AbortController();
      quickSearchAbortRef.current = controller;
      try {
        const catQs = category && category !== 'ALL' ? `&category=${encodeURIComponent(category)}` : '';
        const res = await fetch(`/api/sparepart/parts?mode=picker&limit=10&q=${encodeURIComponent(trimmed)}${catQs}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== quickSearchSeqRef.current) return;
        const d = await res.json();
        if (controller.signal.aborted || seq !== quickSearchSeqRef.current) return;
        if (res.ok) setter(d.data || []);
      } catch {
        // Abaikan error abort / jaringan sementara pada autocomplete
      }
    }, 220);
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
    resetNonPo();
    setSelectedTxPartStock(Number(po.current_stock ?? 0));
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
    const prevLinked = txLinkedPo;
    setTxLinkedPo(null);
    setTxPoGroupItems([]);
    if (prevLinked) { setTxPoCandidates((p) => (p.some((x) => x.id_monitoring === prevLinked.id_monitoring) ? p : [prevLinked, ...p])); setTxHadActivePoUnlinked(true); setTxNonPoConfirmed(true); } else { setTxPoCandidates([]); }
    setTxPoLookupNote('Tautan PO dilepas — pilih PO lain atau isi alasan penerimaan Non-PO.');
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
    resetNonPo();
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

    setSelectedTxPartStock(Number(part.current_stock ?? 0));
    setTxPartUsages(resolved.usages);
    if (effectiveType === 'IN') {
      setTxLinkedPo(null);
      setTxPoGroupItems([]);
      setTxPoCandidates([]);
      setTxPoInlineMode(null);
      setTxPoInlineSuggestions([]);
      resetNonPo();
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


  const [txNonPoConfirmed, setTxNonPoConfirmed] = useState(false);
  const [txNonPoReason, setTxNonPoReason] = useState('');
  const [txHadActivePoUnlinked, setTxHadActivePoUnlinked] = useState(false);
  function resetNonPo() { setTxNonPoConfirmed(false); setTxNonPoReason(''); setTxHadActivePoUnlinked(false); }
  const scanRun = useRef(0);
  function bumpScanRun() {
    scanRun.current += 1;
  }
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

  async function handleScannedPartCode(rawText: string) {
    const isTxTab = activeTab === 'TRANSAKSI';
    if (isTxTab && typeof window !== 'undefined' && window.innerWidth >= 768) setShowTxForm(true);
    const ticket = ++scanRun.current;
    setScanNotice(null);
    setTxPartSuggestions([]);
    setTxForm(prev => ({
      ...prev,
      item_id: '',
      item_label: ''
    }));
    const trimmedRaw = rawText.trim();
    const parsedQr = parseUniversalQr(trimmedRaw);
    let candidate =
      parsedQr.valid &&
      parsedQr.code &&
      (/^SUQMA:/i.test(trimmedRaw) || parsedQr.type === 'PART' || parsedQr.type === 'EQUIPMENT')
        ? parsedQr.code
        : trimmedRaw;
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

    // Pertahankan halaman aktif untuk contextual QR action
    const machineOnly = Boolean(
      scannedMachineCode &&
      /^(?:EQ[:=]|MESIN[:=]|MACHINE[:=]|https?:|[{])/i.test(candidate)
    );

    if (machineOnly) candidate = scannedMachineCode;

    setTxSearchPart(candidate);

    try {
      const res = await fetch(`/api/sparepart/parts?mode=picker&limit=15&q=${encodeURIComponent(candidate)}`, {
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
        if (activeTab === 'KATALOG') {
          setSelectedDetailPart(exactPart);
          setNotice({ type: 'ok', text: `QR terdeteksi: ${exactPart.item_id} — ${exactPart.descriptions}` });
          return;
        }
        if (activeTab === 'PR') {
          quickStartPr(exactPart);
          setNotice({ type: 'ok', text: `${exactPart.item_id} ditambahkan ke draft PP.` });
          return;
        }
        if (activeTab === 'PO') {
          setPoQuery(exactPart.item_id);
          setPoPage(1);
          setNotice({ type: 'ok', text: `Menampilkan riwayat pengadaan untuk ${exactPart.item_id}.` });
          return;
        }
        if (activeTab === 'OPNAME') {
          if (exactPart.category.toUpperCase() === 'SERVICE') {
            setNotice({ type: 'err', text: `${exactPart.item_id} adalah item Jasa (non-stok) dan tidak dihitung di Stok Opname.` });
            return;
          }
          setOpForm((prev) => ({
            ...prev,
            item_id: exactPart.item_id,
            item_label: `${exactPart.item_id} — ${exactPart.descriptions}`,
            item_unit: exactPart.unit || 'pcs',
            equipment: exactPart.equipment || 'GENERAL',
            system_stock: Number(exactPart.current_stock ?? 0),
            actual_stock: '',
            location: exactPart.location || '',
          }));
          setNotice({ type: 'ok', text: `Part ${exactPart.item_id} dimuat ke form hitung fisik.` });
          return;
        }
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
      category: part.category,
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
    let active = true;
    let controller: AbortController | null = null;

    const fetchFromServer = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      fetch('/api/sparepart/categories', { cache: 'no-store', signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (!active || signal.aborted || !d || !Array.isArray(d.data) || d.data.length === 0) return;
          setPartCategories(d.data);
          setCachedPartCategories(d.data);
        })
        .catch(() => {
          // abaikan jika sedang offline atau dibatalkan
        });
    };

    const cached = getCachedPartCategories<PartCategoryOption>();
    if (cached && cached.length > 0) {
      queueMicrotask(() => {
        if (active) setPartCategories((prev) => (prev.length > 0 ? prev : cached));
      });
    } else {
      fetchFromServer();
    }

    const onRefreshCategories = () => {
      fetchFromServer();
    };
    window.addEventListener('suqma:refresh-part-categories', onRefreshCategories);
    return () => {
      active = false;
      controller?.abort();
      window.removeEventListener('suqma:refresh-part-categories', onRefreshCategories);
    };
  }, []);
  useEffect(() => {
    const onDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: string; query?: string }>).detail;
      const q = String(detail?.query || '').trim();
      if (!q) return;
      if (detail?.tab === 'KATALOG') { setPartQuery(q); setPartPage(1); }
      if (detail?.tab === 'PR') { setPrQuery(q); }
      if (detail?.tab === 'PO') { setPoQuery(q); }
    };
    window.addEventListener('suqma:sparepart-deeplink', onDeepLink);
    return () => window.removeEventListener('suqma:sparepart-deeplink', onDeepLink);
  }, []);

  useEffect(() => {
    if ((!showNewPart && !editingPart) || partCategories.length > 0) return;
    const controller = new AbortController();
    fetch('/api/sparepart/categories', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (controller.signal.aborted || !d || !Array.isArray(d.data) || d.data.length === 0) return;
        setPartCategories(d.data);
        setCachedPartCategories(d.data);
      })
      .catch(() => {
        // abaikan jika sedang offline atau dibatalkan
      });
    return () => controller.abort();
  }, [showNewPart, editingPart, partCategories.length]);

  const selectedNewPartUnit = useMemo(() => findMasterUnit(newPartForm.unit), [newPartForm.unit]);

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

  async function executeTogglePartActive(part: PartRow) {
    const nextAktif = part.aktif === false;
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
      setConfirmTogglePart(null);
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
      const createdPartObj = ((d as Record<string, unknown>)?.part || d || {}) as Record<string, unknown>;
      const formRec = newPartForm as unknown as Record<string, unknown>;
      const createdQrId = String(createdPartObj.item_id || formRec.item_id || '').trim().toUpperCase();
      if (createdQrId) {
        setInstantQr({
          heading: `QR Code Sparepart Baru (${createdQrId})`,
          items: [
            {
              badgeLabel: 'QR Sparepart',
              code: createdQrId,
              title: String(createdPartObj.descriptions || formRec.descriptions || createdQrId).trim(),
              subtitle: String(createdPartObj.category || formRec.category || 'SPAREPART').trim(),
              location: String(createdPartObj.location || formRec.location || '').trim(),
              qrPayload: createdQrId,
            },
          ],
        });
      }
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
    await submitTxCore();
  }

  async function submitTxCore() {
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
    if (txForm.tx_type === 'IN' && txPoLookupLoading) { setNotice({ type: 'err', text: 'Sedang memeriksa daftar PO aktif. Mohon tunggu sebentar.' }); return; }
    if (txForm.tx_type === 'IN' && !txForm.id_monitoring && (txPoCandidates.length > 0 || txHadActivePoUnlinked) && (!txNonPoConfirmed || txNonPoReason.trim().length < 3)) { setNotice({ type: 'err', text: 'Pilih nomor PO aktif yang sesuai, atau centang Penerimaan Non-PO dan isi alasan (min. 3 karakter).' }); return; }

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
      non_po_confirmed: txNonPoConfirmed,
      non_po_reason: txNonPoReason.trim(),
    });
    if (!txRequestIdRef.current || txDraftKeyRef.current !== draftKey) {
      txRequestIdRef.current = createTxRequestId();
      txDraftKeyRef.current = draftKey;
    }
    const reqId = txRequestIdRef.current;

    txSubmittingRef.current = true;
    setBusy(true);
    setNotice(null);
    let savedMsg = '';
    let prevPoKey = '';
    let prevPpKey = '';
    let hadMonitoring = false;
    try {
      const res = await fetch('/api/sparepart/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...txForm,
          unit: txForm.item_unit || undefined,
          request_id: reqId,
          id_monitoring: txForm.id_monitoring ? Number(txForm.id_monitoring) : undefined,
          non_po_confirmed: txNonPoConfirmed,
          non_po_reason: txNonPoReason.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (res.status === 409 && d.code === 'ACTIVE_PO_SELECTION_REQUIRED' && txForm.item_id) void lookupReceivablePosForItem(txForm.item_id, txForm.location);
        if (res.status >= 400 && res.status < 500) {
          txRequestIdRef.current = null;
          txDraftKeyRef.current = '';
        }
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan transaksi.' });
        return;
      }
      // Transaksi sudah pasti tersimpan di server: segera kunci agar tidak dikirim ulang
      txRequestIdRef.current = null;
      txDraftKeyRef.current = '';
      savedMsg = String(d.message || 'Transaksi berhasil dicatat.');
      prevPoKey = txLinkedPo?.po_no?.trim() || txForm.po_no.trim() || '';
      prevPpKey = txLinkedPo?.pp_no?.trim() || txForm.pp_no.trim() || '';
      hadMonitoring = Boolean(txForm.id_monitoring);
      setNotice({ type: 'ok', text: savedMsg });
      setShowTxForm(false);
      setTxPoDropdownOpen(false);
      setSpkDropdownOpen(false);
      setTxSearchPart('');
      setTxPartSuggestions([]);
      setTxLinkedPo(null);
      setTxPoLookupNote('');
      setTxPoCandidates([]);
      resetNonPo();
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
      setSelectedTxPartStock(null);
      setTxPartUsages([]);
    } catch {
      setNotice({
        type: 'err',
        text: 'Koneksi terputus sebelum konfirmasi diterima. Tekan Simpan lagi untuk mengulang dengan aman (ID transaksi tetap sama agar tidak dobel).',
      });
      txSubmittingRef.current = false;
      setBusy(false);
      return;
    }

    // Fase refresh dipisahkan dari fase simpan agar kegagalan refresh tidak memicu pesan gagal / kirim ulang
    try {
      const refreshTasks: Array<Promise<unknown>> = [
        loadTransactions(),
        loadParts(false),
        ...(hadMonitoring ? [loadPo()] : []),
      ];
      if (hadMonitoring && (prevPoKey || prevPpKey)) {
        refreshTasks.push(refreshPoGroupItems(prevPoKey, prevPpKey));
      } else {
        setTxPoGroupItems([]);
      }
      const results = await Promise.allSettled(refreshTasks);
      if (results.some((r) => r.status === 'rejected') && savedMsg) {
        setNotice({
          type: 'ok',
          text: `${savedMsg} (Catatan: gagal memuat ulang daftar terbaru — jangan kirim ulang transaksi, cukup segarkan tampilan.)`,
        });
      }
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
    target: { id_pp?: number; pp_no?: string; expected_ids?: number[] },
    rejectionReason?: string
  ) {
    const rejection_reason = action === 'REJECT' ? String(rejectionReason || '').trim() : undefined;
    if (action === 'REJECT' && !rejection_reason) return;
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
    setPoEtaException(false);
    setPoEtaExceptionReason('');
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
    const etaBeforePo = Boolean(poEditForm.po_date && poEditForm.eta_date && poEditForm.eta_date < poEditForm.po_date);
    if (etaBeforePo && (!poEtaException || poEtaExceptionReason.trim().length < 5)) {
      setNotice({
        type: 'err',
        text: 'ETA kedatangan tidak boleh mendahului Tanggal PO. Centang pengecualian dan isi alasan minimal 5 karakter jika diperlukan.',
      });
      return;
    }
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
          allow_earlier_eta: etaBeforePo ? poEtaException : false,
          earlier_eta_reason: etaBeforePo ? poEtaExceptionReason.trim() : '',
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

  async function submitOpnameCore(andScanNext = false) {
    if (!opForm.item_id || opForm.actual_stock.trim() === '') {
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
          checked_by: opForm.checked_by || undefined,
          captured_at: opForm.captured_at || undefined,
          remark: opForm.remark || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan draf Stock Opname.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Draf stok opname berhasil disimpan.' });
      setOpForm({
        item_id: '',
        item_label: '',
        item_unit: '',
        equipment: '',
        system_stock: 0,
        actual_stock: '',
        location: '',
        physical_condition: 'Good',
        checked_by: userName,
        captured_at: '',
        remark: '',
      });
      await loadOpname();
      if (andScanNext) {
        setScanNotice(null);
        scanRun.current++;
        setScannerOpen(true);
      }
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

  async function handleBulkOpnameAction(
    action: 'POST_SELECTED' | 'CANCEL_SELECTED',
    auditIds: string[],
    batchId?: string
  ) {
    const cleanIds = Array.from(new Set(auditIds.map((id) => String(id || "").trim()).filter(Boolean)));
    if (!batchId && cleanIds.length === 0) {
      setNotice({ type: 'err', text: 'Pilih minimal 1 draf Stock Opname terlebih dahulu.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/opname', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: batchId ? (action === 'POST_SELECTED' ? 'POST_BATCH' : 'CANCEL_BATCH') : action,
          ...(cleanIds.length > 0 ? { audit_ids: cleanIds } : {}),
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



  useEffect(() => {
    if (!canAccessSparepartSubTab(activeTab, role, isSystemAdmin)) {
      onChangeTab(activeTab === 'PO_DOC' && allowPoTab ? 'PO' : 'KATALOG');
    }
  }, [activeTab, role, isSystemAdmin, allowPoTab, onChangeTab]);


  return (
    <div className="space-y-4 pb-8">
      {/* MODUL 1: KATALOG & STOK */}
      {activeTab === 'KATALOG' && (
        <KatalogStokView
          parts={parts}
          summary={summary}
          loading={partsLoading}
          busy={busy}
          partQuery={partQuery}
          onChangeQuery={(q) => {
            setPartQuery(q);
            setPartPage(1);
          }}
          partCat={partCat}
          onChangeCat={(c) => {
            setPartCat(c);
            setPartPage(1);
          }}
          partStatus={partStatus}
          onChangeStatus={(s) => {
            setPartStatus(s);
            setPartPage(1);
          }}
          partEquip={partEquip}
          onChangeEquip={(e) => {
            setPartEquip(e);
            setPartPage(1);
          }}
          showInactive={showInactive}
          onChangeShowInactive={(v) => {
            setShowInactive(v);
            setPartPage(1);
          }}
          equipOptions={equipOptions}
          page={partPage}
          totalPages={partTotalPages}
          totalItems={partTotal}
          onPageChange={setPartPage}
          allowInv={allowInv}
          allowOut={allowOut}
          allowCreatePr={allowCreatePr}
          allowEditPart={allowEditPart}
          allowRegisterPart={allowRegisterPart}
          allowPartExcelAdmin={allowPartExcelAdmin}
          allowPoTab={allowPoTab}
          onOpenImportExcel={() => {
            setNotice(null);
            setPartImportReport(null);
            setPartImportFile(null);
            if (partImportFileRef.current) partImportFileRef.current.value = '';
            setShowPartImportModal(true);
          }}
          onOpenAddPart={() => {
            setNotice(null);
            setShowNewPart(true);
            void fetchNextItemId(newPartForm.category || 'MECHANICAL');
          }}
          onOpenEditPart={(p) => setEditingPart(p)}
          onTogglePartActive={(p) => setConfirmTogglePart(p)}
          onQuickTx={(p, type) => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              selectPartForTx(p, type);
              onChangeTab('TRANSAKSI');
            } else {
              quickStartTx(p, type);
            }
          }}
          onQuickPr={quickStartPr}
          onOpenScanner={() => {
            setScanNotice(null);
            bumpScanRun();
            setScannerOpen(true);
          }}
          selectedDetailPart={selectedDetailPart}
          onSelectDetailPart={setSelectedDetailPart}
          onPartPhotoChanged={(itemId, meta) => {
            setParts((prev) => prev.map((it) => (it.item_id === itemId ? { ...it, ...meta } : it)));
            setSelectedDetailPart((prev) => (prev && prev.item_id === itemId ? { ...prev, ...meta } : prev));
            void loadParts(false);
          }}
          onPhotosSynced={() => {
            void loadParts(false);
          }}
        />
      )}

      {/* MODUL 2: BARANG MASUK & KELUAR */}
      {activeTab === 'TRANSAKSI' && (
        <MutasiStokView
          txList={txList}
          loading={txLoading}
          busy={busy}
          txQuery={txQuery}
          onChangeQuery={(q) => {
            setTxQuery(q);
            setTxPage(1);
          }}
          txFilterType={txFilterType}
          onChangeFilterType={(t) => {
            setTxFilterType(t);
            setTxPage(1);
          }}
          txMonthFilter={txMonthFilter}
          onChangeMonthFilter={(m) => {
            setTxMonthFilter(m);
            setTxPage(1);
          }}
          txMachineFilter={txMachineFilter}
          onChangeMachineFilter={(eq) => {
            setTxMachineFilter(eq);
            setTxPage(1);
          }}
          txMonthOptions={txMonthOptions}
          page={txPage}
          totalPages={txTotalPages}
          onPageChange={setTxPage}
          equipOptions={equipOptions}
          teknisiOptions={teknisiOptions}
          allowInv={allowInv}
          allowOut={allowOut}
          onOpenTxModal={(mode) => openTxPopup(mode)}
          onOpenDualScan={() => setDualScanOpen(true)}
          onOpenScanner={() => {
            setScanNotice(null);
            bumpScanRun();
            setScannerOpen(true);
          }}
          txForm={txForm}
          onPatchTxForm={(patch) => {
            if (patch.tx_type === 'OUT' || patch.item_id === '') {
              setTxLinkedPo(null); setTxPoCandidates([]); setTxPoGroupItems([]); setTxPoLookupNote(""); resetNonPo();
            }
            setTxForm((prev) => ({ ...prev, ...patch, ...(patch.item_id === '' ? { id_monitoring: '', po_no: '', pp_no: '' } : {}) }));
            if (patch.tx_type === 'IN' && txForm.item_id && !txForm.id_monitoring) {
              void lookupReceivablePosForItem(txForm.item_id, txForm.location);
            }
          }}
          txSearchPart={txSearchPart}
          onSearchPartChange={(val) => {
            bumpScanRun();
            setTxSearchPart(val);
            void searchPartsQuick(val, setTxPartSuggestions);
          }}
          txPartSuggestions={txPartSuggestions}
          onSelectPart={(p, forcedType) => selectPartForTx(p, forcedType)}
          selectedPartStock={selectedTxPartStock}
          txLinkedPo={txLinkedPo}
          txPoCandidates={txPoCandidates}
          txPoLookupLoading={txPoLookupLoading}
          txPoLookupNote={txPoLookupNote}
          txNonPoConfirmed={txNonPoConfirmed}
          txNonPoReason={txNonPoReason}
          txHadActivePoUnlinked={txHadActivePoUnlinked}
          onSelectPoCandidate={(po) => applyPoToTxForm(po)}
          onChangeNonPo={(c, r) => { setTxNonPoConfirmed(c); if (r !== undefined) setTxNonPoReason(r); }}
          onUnlinkPo={() => unlinkPoFromTx(false)}
          onConfirmSubmitMobileTx={submitTxCore}
          isSystemAdmin={Boolean(isSystemAdmin)}
          showVoided={txIncludeVoid}
          onChangeShowVoided={(v) => {
            setTxIncludeVoid(v);
            setTxPage(1);
          }}
          onVoidTx={handleVoidTx}
        />
      )}

      {/* MODUL 3: PURCHASE REQUEST (PP) */}
      {activeTab === 'PR' && allowPrTab && (
        <PurchaseRequestView
          prList={prList}
          prCounts={prCounts}
          loading={prLoading}
          busy={busy}
          prQuery={prQuery}
          onChangeQuery={(q) => {
            setPrQuery(q);
            setPrPage(1);
          }}
          prFilterStatus={prFilterStatus}
          onChangeFilterStatus={(st) => {
            setPrFilterStatus(st);
            setPrPage(1);
          }}
          prMonthFilter={prMonthFilter}
          onChangeMonthFilter={(m) => {
            setPrMonthFilter(m);
            setPrPage(1);
          }}
          prPriorityFilter={prPriorityFilter}
          onChangePriorityFilter={(p) => {
            setPrPriorityFilter(p);
            setPrPage(1);
          }}
          prMonthOptions={prMonthOptions}
          page={prPage}
          totalPages={prTotalPages}
          onPageChange={setPrPage}
          isPurchasingRole={role === 'PURCHASING'}
          allowCreatePr={allowCreatePr}
          allowCheckPr={allowCheckPr}
          allowApprovePr={allowApprovePr}
          onOpenNewPr={() => {
            setNotice(null);
            setShowNewPr(true);
          }}
          onOpenScanner={() => {
            setScanNotice(null);
            bumpScanRun();
            setScannerOpen(true);
          }}
          onExecutePrAction={handlePrAction}
        />
      )}

      {/* MODUL 4: PROSES PURCHASING */}
      {activeTab === 'PO' && allowPoTab && (
        <ProsesPurchasingView
          poList={poList}
          poCounts={poCounts}
          loading={poLoading}
          exporting={poExporting}
          poQuery={poQuery}
          onChangeQuery={(q) => {
            setPoQuery(q);
            setPoPage(1);
          }}
          poFilterStatus={poFilterStatus}
          onChangeFilterStatus={(st) => {
            setPoFilterStatus(st);
            setPoPage(1);
          }}
          poPriorityFilter={poPriorityFilter}
          onChangePriorityFilter={(p) => {
            setPoPriorityFilter(p);
            setPoPage(1);
          }}
          page={poPage}
          totalPages={poTotalPages}
          onPageChange={setPoPage}
          allowManagePo={allowManagePo}
          allowInv={allowInv}
          onExportExcel={() => void handleExportPoExcel()}
          onEditPo={openEditPo}
          onReceivePo={(po) => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              applyPoToTxForm(po);
              onChangeTab('TRANSAKSI');
            } else {
              quickReceiveFromPo(po);
            }
          }}
        />
      )}

      {/* MODUL 5: PURCHASE ORDER (PO) */}
      {activeTab === 'PO_DOC' && allowPoDoc && (
        <PurchaseOrderPanel
          isSystemAdmin={isSystemAdmin}
          userName={userName}
          userRole={role}
          onPoChanged={() => {
            void loadParts(false);
            void loadPo();
          }}
        />
      )}

      {/* MODUL 6: STOK OPNAME */}
      {activeTab === 'OPNAME' && allowOpnameTab && (
        <StokOpnameView
          opList={opList}
          loading={opLoading}
          busy={busy}
          opQuery={opQuery}
          onChangeQuery={setOpQuery}
          opFilterStatus={opFilterStatus}
          onChangeFilterStatus={setOpFilterStatus}
          opCatFilter={opCatFilter}
          onChangeCatFilter={(nextCat) => {
            setOpCatFilter(nextCat);
            if (opSearchPart.trim().length >= 2) {
              void searchPartsQuick(opSearchPart, setOpPartSuggestions, nextCat);
            }
          }}
          opSearchPart={opSearchPart}
          onChangeSearchPart={(val) => {
            setOpSearchPart(val);
            void searchPartsQuick(val, setOpPartSuggestions, opCatFilter);
          }}
          opPartSuggestions={opPartSuggestions}
          onSelectPart={(s) => {
            setOpForm((f) => ({
              ...f,
              item_id: s.item_id,
              item_label: `${s.item_id} — ${s.descriptions}`,
              item_unit: s.unit || 'pcs',
              equipment: s.equipment || 'GENERAL',
              system_stock: Number(s.current_stock ?? 0),
              actual_stock: '',
              location: s.location || '',
            }));
            setOpSearchPart('');
            setOpPartSuggestions([]);
          }}
          opForm={opForm}
          onPatchOpForm={(patch) => setOpForm((prev) => ({ ...prev, ...patch }))}
          onResetOpForm={() => {
            setOpForm({
              item_id: '',
              item_label: '',
              item_unit: '',
              equipment: '',
              system_stock: 0,
              actual_stock: '',
              location: '',
              physical_condition: 'Good',
              checked_by: userName,
              captured_at: '',
              remark: '',
            });
            setOpSearchPart('');
            setOpPartSuggestions([]);
          }}
          onSubmitOpname={submitOpnameCore}
          teknisiOptions={teknisiOptions}
          allowInv={allowInv}
          allowPostOp={allowPostOp}
          onOpenScanner={() => {
            setScanNotice(null);
            bumpScanRun();
            setScannerOpen(true);
          }}
          onSingleOpnameAction={handleOpnameAction}
          onBulkOpnameAction={handleBulkOpnameAction}
          opImportCat={opImportCat}
          onChangeImportCat={setOpImportCat}
          opImportCheckedBy={opImportCheckedBy}
          onChangeImportCheckedBy={setOpImportCheckedBy}
          opImportFile={opImportFile}
          onChangeImportFile={setOpImportFile}
          opImportBusy={opImportBusy}
          opImportReport={opImportReport}
          opFileInputRef={opFileInputRef}
          onSubmitImportExcel={handleImportOpnameExcel}
        />
      )}

      {/* ================================================================= */}
      {/* PRESERVED EXISTING MODALS & DIALOGS                               */}
      {/* ================================================================= */}
      {showNewPart && allowRegisterPart && (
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
            {allowOut && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5">
              <div>
                <p className="text-xs font-bold text-[#0F172A]">Dual-Scan Pengeluaran Material (QR Part → QR Mesin)</p>
                <p className="text-[11px] text-[#475569]">Validasi stok, mesin tujuan & SPK dengan konfirmasi sebelum potong stok.</p>
              </div>
              <button
                type="button"
                onClick={() => setDualScanOpen(true)}
                className="min-h-[36px] shrink-0 rounded-lg bg-[#0369A1] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#075985]"
              >
                Dual-Scan OUT (QR)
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
                      bumpScanRun();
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

                  {!txLinkedPo && (txPoCandidates.length > 0 || txHadActivePoUnlinked) && (
                    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5">
                      <p className="text-[11px] font-bold text-amber-950">Wajib pilih PO aktif ({txPoCandidates.length}) untuk {txForm.item_id}, atau tandai Non-PO beserta alasan:</p>
                      {txPoCandidates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {txPoCandidates.map((po) => (
                            <button key={po.id_monitoring} type="button" onClick={() => applyPoToTxForm(po)} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-left text-[11px] font-semibold text-slate-800 hover:bg-amber-100">
                              <strong>{po.po_no ? `PO ${po.po_no}` : "Tanpa No. PO"}</strong> • PP {po.pp_no} • Sisa <span className="text-emerald-700">{po.qty_remaining} {po.unit}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1.5 border-t border-amber-200 pt-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-bold text-amber-950">
                          <input type="checkbox" checked={txNonPoConfirmed} onChange={(e) => setTxNonPoConfirmed(e.target.checked)} className="h-3.5 w-3.5 rounded border-amber-400 text-sky-600" />
                          <span>Catat sebagai penerimaan Non-PO (bukan dari PO aktif di atas)</span>
                        </label>
                        {txNonPoConfirmed && (
                          <input type="text" required value={txNonPoReason} onChange={(e) => setTxNonPoReason(e.target.value)} placeholder="Wajib isi alasan Non-PO (min. 3 karakter, misal: retur/pembelian tunai/stok awal)..." className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                        )}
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
                    bumpScanRun();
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
                      bumpScanRun();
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
                    const isServiceLine = String(line.category || '').trim().toUpperCase() === 'SERVICE';
                    const isUnitLocked = Boolean(line.item_id) && !isServiceLine;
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
                            onClick={() => {
                              const nextLines = prLines.filter((_, i) => i !== idx);
                              setPrLines(nextLines);
                              const hasService = nextLines.some(
                                (l) => String(l.category || '').trim().toUpperCase() === 'SERVICE'
                              );
                              if (!hasService && prHeader.kategori_pembelian === 'Jasa') {
                                setPrHeader((prev) => ({ ...prev, kategori_pembelian: 'Spare Part' }));
                              }
                            }}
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
                              Satuan *{isUnitLocked ? ' (Katalog)' : ''}
                            </label>
                            <select
                              value={lineUnit}
                              disabled={isUnitLocked}
                              title={
                                isUnitLocked
                                  ? 'Satuan dikunci mengikuti Master Part agar tidak gagal saat penerimaan PO di Gudang.'
                                  : undefined
                              }
                              onChange={(e) => {
                                if (isUnitLocked) return;
                                setPrLines((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, unit: e.target.value } : x
                                  )
                                );
                              }}
                              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-600"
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
              {poEditForm.po_date && poEditForm.eta_date && poEditForm.eta_date < poEditForm.po_date && (
                <div className="sm:col-span-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  <p className="font-bold">ETA lebih awal dari Tanggal PO.</p>
                  <label className="mt-1.5 flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={poEtaException}
                      onChange={(e) => setPoEtaException(e.target.checked)}
                      className="rounded border-amber-400"
                    />
                    <span>Gunakan pengecualian terdokumentasi (alasan wajib dicatat)</span>
                  </label>
                  {poEtaException && (
                    <input
                      value={poEtaExceptionReason}
                      onChange={(e) => setPoEtaExceptionReason(e.target.value)}
                      placeholder="Contoh: Barang dikirim darurat mendahului terbitnya nomor PO"
                      className="mt-1.5 w-full rounded border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    />
                  )}
                </div>
              )}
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

      <ConfirmDialog
        open={Boolean(confirmTogglePart)}
        onClose={() => setConfirmTogglePart(null)}
        loading={busy}
        danger={confirmTogglePart ? confirmTogglePart.aktif !== false : false}
        title={
          confirmTogglePart
            ? confirmTogglePart.aktif === false
              ? `Aktifkan Kembali ${confirmTogglePart.item_id}`
              : `Nonaktifkan ${confirmTogglePart.item_id}`
            : ''
        }
        message={
          confirmTogglePart
            ? confirmTogglePart.aktif === false
              ? `Aktifkan kembali item ${confirmTogglePart.item_id} (${confirmTogglePart.descriptions})?`
              : `Nonaktifkan item ${confirmTogglePart.item_id} (${confirmTogglePart.descriptions})? Item tidak dihapus agar histori transaksi tetap terjaga.`
            : ''
        }
        confirmLabel={confirmTogglePart?.aktif === false ? 'Aktifkan' : 'Nonaktifkan'}
        onConfirm={() => {
          if (confirmTogglePart) void executeTogglePartActive(confirmTogglePart);
        }}
      />

      <ToastNotification
        message={notice?.text || null}
        tone={notice?.type === 'err' ? 'danger' : 'success'}
        onClose={() => setNotice(null)}
      />

      <DualScanMaterialIssueModal
        open={dualScanOpen}
        onClose={() => setDualScanOpen(false)}
        userName={userName}
        onSuccess={(msg) => {
          setNotice({ type: 'ok', text: msg });
          void Promise.all([loadTransactions(), loadParts(false)]);
        }}
      />
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => void handleScannedPartCode(code)}
      />
      {instantQr && (
        <InstantQrModal
          heading={instantQr.heading}
          items={instantQr.items}
          defaultSize="70x40"
          onClose={() => setInstantQr(null)}
        />
      )}
    </div>
  );
}
