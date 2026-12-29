'use client';

import type { ReactNode } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

/* ========================================================================== */
/* SHARED INTERFACES (EXACT MATCH TO EXISTING API CONTRACTS)                  */
/* ========================================================================== */

export type SparepartSubTab = 'KATALOG' | 'TRANSAKSI' | 'PR' | 'PO' | 'PO_DOC' | 'OPNAME';

export interface PartUsage {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
}

export interface PartRow {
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

export interface SummaryData {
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

export interface TeknisiOption {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role?: string | null;
}

export interface SpkOption {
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

export interface EquipOption {
  kode_equipment: string;
  equipment: string;
}

export interface SubEquipOption {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
}

export interface TxRow {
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
  location?: string | null;
  remark: string | null;
  created_by: string | null;
  created_at?: string | null;
  is_voided?: boolean;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  reversal_tx_id?: number | null;
  reversed_from_id?: number | null;
}

export interface PrRow {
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

export interface PoRow {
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

export interface OpnameRow {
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

/* ========================================================================== */
/* SHARED TYPOGRAPHY & SURFACE TOKENS (LOCKED TO SPK / PM / SHIFT)            */
/* ========================================================================== */

export const SP_TYPO = {
  pageTitle: 'text-[26px] font-black leading-tight tracking-[-0.03em] text-[#0F172A] md:text-[28px]',
  pageTitleMobile: 'text-[22px] font-extrabold leading-tight tracking-[-0.025em] text-[#0F172A]',
  pageSubtitle: 'mt-0.5 text-xs font-medium text-[#64748B]',
  sectionTitle: 'text-[17px] font-bold tracking-[-0.02em] text-[#0F172A] md:text-[18px]',
  kpiValue: 'text-[26px] font-extrabold leading-[1.15] tracking-tight tabular-nums md:text-[28px]',
  kpiLabel: 'text-[12.5px] font-semibold text-[#64748B]',
  tableHead: 'text-[12.5px] font-bold text-[#334155]',
  tableCell: 'text-[13.5px] font-normal text-[#334155]',
  partName: 'text-[14px] font-semibold leading-snug text-[#0F172A]',
  itemId: 'text-[12px] font-medium tabular-nums text-[#64748B]',
  docNo: 'text-[15px] font-bold tracking-tight tabular-nums text-[#0F172A] md:text-[16px]',
  inputDesktop:
    'h-10 rounded-[9px] border border-[#CBD5E1] bg-white px-3 text-[14px] font-normal text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20',
  selectDesktop:
    'h-10 rounded-[9px] border border-[#CBD5E1] bg-white px-3 text-[14px] font-medium text-[#334155] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20',
  btnPrimary:
    'inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] bg-[#0284C7] px-3.5 text-[13.5px] font-semibold text-white shadow-xs transition hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50',
  btnSecondary:
    'inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-[13.5px] font-semibold text-[#0F172A] shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50',
  btnOutlineBlue:
    'inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] border border-[#7DD3FC] bg-[#F0F9FF] px-3.5 text-[13.5px] font-semibold text-[#0369A1] transition hover:bg-sky-100/80 disabled:cursor-not-allowed disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  btnOutlineGreen:
    'inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] border border-emerald-300 bg-white px-3.5 text-[13.5px] font-semibold text-[#059669] transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  btnDanger:
    'inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-[9px] bg-[#DC2626] px-3.5 text-[13.5px] font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50',
  card: 'rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
} as const;

/* ========================================================================== */
/* DATE & NUMBER FORMATTERS                                                   */
/* ========================================================================== */

const MONTHS_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;
const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_FULL_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;
const MONTHS_FULL_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function fmtShortDate(val?: string | null, lang: 'id' | 'en' = 'id'): string {
  if (!val) return '—';
  const iso = String(val).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const mon = (lang === 'en' ? MONTHS_SHORT_EN : MONTHS_SHORT_ID)[m - 1] || String(m);
  return `${d} ${mon} ${y}`;
}

export function fmtMonthYear(ym: string, lang: 'id' | 'en' = 'id'): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  const mon = (lang === 'en' ? MONTHS_FULL_EN : MONTHS_FULL_ID)[m - 1] || String(m);
  return `${mon} ${y}`;
}

export function fmtDateTimeWib(val?: string | null, lang: 'id' | 'en' = 'id'): string {
  if (!val) return '—';
  try {
    const dt = new Date(val);
    if (Number.isNaN(dt.getTime())) return String(val).slice(0, 16);
    const dStr = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(dt);
    const tStr = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    })
      .format(dt)
      .replace('.', ':');
    return `${dStr} · ${tStr} WIB`;
  } catch {
    return String(val).slice(0, 16);
  }
}

export function fmtNum(n?: number | null, lang: 'id' | 'en' = 'id'): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    maximumFractionDigits: 2,
  }).format(n);
}

/* ========================================================================== */
/* LUCIDE-STYLE SVG ICON LIBRARY                                              */
/* ========================================================================== */

export type SpIconName =
  | 'layers'
  | 'box'
  | 'alertTriangle'
  | 'xCircle'
  | 'settings'
  | 'search'
  | 'filter'
  | 'plus'
  | 'minus'
  | 'upload'
  | 'download'
  | 'arrowIn'
  | 'arrowOut'
  | 'printer'
  | 'excel'
  | 'qr'
  | 'more'
  | 'chevronRight'
  | 'chevronLeft'
  | 'chevronDown'
  | 'checkCircle'
  | 'clock'
  | 'cart'
  | 'fileText'
  | 'calendar'
  | 'save'
  | 'edit'
  | 'eye'
  | 'x'
  | 'info';

export function SpIcon({ name, className = 'h-4 w-4' }: { name: SpIconName; className?: string }) {
  const p = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (name) {
    case 'layers':
      return (
        <svg {...p}>
          <path d="m12 2 9 4.5-9 4.5-9-4.5Z" />
          <path d="m3 12 9 4.5 9-4.5" />
          <path d="m3 17.5 9 4.5 9-4.5" />
        </svg>
      );
    case 'box':
      return (
        <svg {...p}>
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'alertTriangle':
      return (
        <svg {...p}>
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      );
    case 'xCircle':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="m15 9-6 6" />
          <path d="m9 9 6 6" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
    case 'search':
      return (
        <svg {...p}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case 'filter':
      return (
        <svg {...p}>
          <path d="M3 5h18l-7 8v5l-4 2v-7L3 5Z" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...p}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'minus':
      return (
        <svg {...p}>
          <path d="M5 12h14" />
        </svg>
      );
    case 'upload':
      return (
        <svg {...p}>
          <path d="M12 3v12" />
          <path d="m7 8 5-5 5 5" />
          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </svg>
      );
    case 'download':
      return (
        <svg {...p}>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </svg>
      );
    case 'arrowIn':
      return (
        <svg {...p}>
          <path d="M17 7 7 17" />
          <path d="M16 17H7V8" />
        </svg>
      );
    case 'arrowOut':
      return (
        <svg {...p}>
          <path d="M7 17 17 7" />
          <path d="M8 7h9v9" />
        </svg>
      );
    case 'printer':
      return (
        <svg {...p}>
          <path d="M6 9V2h12v7" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" rx="1" />
        </svg>
      );
    case 'excel':
      return (
        <svg {...p}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="m9.5 12.5 5 5" />
          <path d="m14.5 12.5-5 5" />
        </svg>
      );
    case 'qr':
      return (
        <svg {...p}>
          <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
          <path d="M7 12h10" />
        </svg>
      );
    case 'more':
      return (
        <svg {...p}>
          <circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'chevronRight':
      return (
        <svg {...p}>
          <path d="m9 18 6-6-6-6" />
        </svg>
      );
    case 'chevronLeft':
      return (
        <svg {...p}>
          <path d="m15 18-6-6 6-6" />
        </svg>
      );
    case 'chevronDown':
      return (
        <svg {...p}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    case 'checkCircle':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'cart':
      return (
        <svg {...p}>
          <circle cx="8" cy="20" r="1.5" />
          <circle cx="18" cy="20" r="1.5" />
          <path d="M2 3h3l2.4 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21 7H6" />
        </svg>
      );
    case 'fileText':
      return (
        <svg {...p}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M16 13H8M16 17H8M10 9H8" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...p}>
          <path d="M8 2v4M16 2v4" />
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M3 10h18" />
        </svg>
      );
    case 'save':
      return (
        <svg {...p}>
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
          <path d="M17 21v-8H7v8M7 3v5h8" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...p}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...p}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'info':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
  }
}

/* ========================================================================== */
/* SHARED PAGE HEADER, STATUS PILL, KPI TILE, PAGINATION, TIMELINE            */
/* ========================================================================== */

export function SparepartPageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className={SP_TYPO.pageTitle}>{title}</h1>
        {subtitle && <p className={SP_TYPO.pageSubtitle}>{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type PillTone = 'green' | 'red' | 'amber' | 'blue' | 'purple' | 'slate';

const PILL_TONE_CLS: Record<PillTone, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-[#059669] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  red: 'border-rose-200 bg-rose-50 text-[#DC2626] dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  amber: 'border-amber-200 bg-amber-50 text-[#B45309] dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  blue: 'border-sky-200 bg-sky-50 text-[#0369A1] dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  purple: 'border-violet-200 bg-violet-50 text-[#6D28D9] dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  slate: 'border-slate-200 bg-slate-100 text-[#475569] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function StatusPill({
  label,
  tone = 'slate',
  icon,
  className = '',
}: {
  label: string;
  tone?: PillTone;
  icon?: SpIconName;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-5 ${PILL_TONE_CLS[tone]} ${className}`}
    >
      {icon && <SpIcon name={icon} className="h-3.5 w-3.5 shrink-0" />}
      <span>{label}</span>
    </span>
  );
}

const KPI_ICON_CLS: Record<PillTone, string> = {
  blue: 'bg-sky-50 text-[#0284C7] dark:bg-sky-950/60 dark:text-sky-300',
  amber: 'bg-amber-50 text-[#D97706] dark:bg-amber-950/60 dark:text-amber-300',
  red: 'bg-rose-50 text-[#DC2626] dark:bg-rose-950/60 dark:text-rose-300',
  green: 'bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-300',
  purple: 'bg-violet-50 text-[#7C3AED] dark:bg-violet-950/60 dark:text-violet-300',
  slate: 'bg-slate-100 text-[#475569] dark:bg-slate-800 dark:text-slate-300',
};

const KPI_ACTIVE_CLS: Record<PillTone, string> = {
  blue: 'border-[#0284C7] ring-2 ring-[#0284C7]/15 bg-[#F0F9FF]/45',
  amber: 'border-[#D97706] ring-2 ring-[#D97706]/15 bg-amber-50/45',
  red: 'border-[#DC2626] ring-2 ring-[#DC2626]/15 bg-rose-50/45',
  green: 'border-[#059669] ring-2 ring-[#059669]/15 bg-emerald-50/45',
  purple: 'border-[#7C3AED] ring-2 ring-[#7C3AED]/15 bg-violet-50/45',
  slate: 'border-[#475569] ring-2 ring-slate-400/20 bg-slate-50',
};

export function SparepartKpiCard({
  label,
  value,
  sublabel,
  icon,
  tone = 'blue',
  active = false,
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: SpIconName;
  tone?: PillTone;
  active?: boolean;
  onClick?: () => void;
}) {
  const interactive = Boolean(onClick);
  const Tag = interactive ? 'button' : 'div';
  return (
    <Tag
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      className={`flex w-full items-center gap-3.5 rounded-2xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${
        active
          ? KPI_ACTIVE_CLS[tone]
          : 'border-[#E2E8F0] hover:border-[#CBD5E1] hover:shadow-xs'
      } ${interactive ? 'cursor-pointer active:scale-[0.99]' : ''}`}
    >
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${KPI_ICON_CLS[tone]}`}>
        <SpIcon name={icon} className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate ${SP_TYPO.kpiLabel}`}>{label}</p>
        <p className={`mt-0.5 text-[#0F172A] ${SP_TYPO.kpiValue}`}>{value}</p>
        {sublabel && <p className="mt-0.5 truncate text-[11.5px] text-[#64748B]">{sublabel}</p>}
      </div>
    </Tag>
  );
}

export interface TimelineStep {
  key: string;
  label: string;
  actor?: string | null;
  state: 'done' | 'active' | 'pending' | 'rejected' | 'revision';
}

export function ApprovalTimeline({
  steps,
  orientation = 'horizontal',
}: {
  steps: TimelineStep[];
  orientation?: 'horizontal' | 'vertical';
}) {
  const dotCls = (state: TimelineStep['state']) => {
    switch (state) {
      case 'done':
        return 'bg-[#059669] text-white border-[#059669]';
      case 'active':
        return 'bg-[#0284C7] text-white border-[#0284C7] ring-4 ring-sky-100 dark:ring-sky-950';
      case 'rejected':
        return 'bg-[#DC2626] text-white border-[#DC2626]';
      case 'revision':
        return 'bg-[#D97706] text-white border-[#D97706]';
      default:
        return 'bg-white text-[#94A3B8] border-[#CBD5E1] dark:bg-slate-900 dark:border-slate-600';
    }
  };

  const labelCls = (state: TimelineStep['state']) => {
    switch (state) {
      case 'done':
        return 'font-semibold text-[#0F172A]';
      case 'active':
        return 'font-bold text-[#0284C7]';
      case 'rejected':
        return 'font-bold text-[#DC2626]';
      case 'revision':
        return 'font-bold text-[#B45309]';
      default:
        return 'font-medium text-[#64748B]';
    }
  };

  if (orientation === 'vertical') {
    return (
      <div className="space-y-0">
        {steps.map((s, idx) => {
          const isLast = idx === steps.length - 1;
          return (
            <div key={s.key} className="flex items-start gap-3">
              <div className="flex flex-col items-center">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${dotCls(s.state)}`}>
                  {s.state === 'done' ? (
                    <SpIcon name="checkCircle" className="h-3.5 w-3.5" />
                  ) : s.state === 'active' ? (
                    <SpIcon name="clock" className="h-3.5 w-3.5" />
                  ) : s.state === 'rejected' ? (
                    <SpIcon name="x" className="h-3.5 w-3.5" />
                  ) : s.state === 'revision' ? (
                    <SpIcon name="alertTriangle" className="h-3.5 w-3.5" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-current opacity-50" />
                  )}
                </span>
                {!isLast && (
                  <span
                    className={`my-0.5 h-6 w-0.5 ${
                      s.state === 'done' ? 'bg-[#059669]' : 'bg-[#E2E8F0]'
                    }`}
                  />
                )}
              </div>
              <div className={`min-w-0 pt-0.5 ${isLast ? '' : 'pb-2'}`}>
                <p className={`text-[13.5px] leading-snug ${labelCls(s.state)}`}>
                  {s.label}
                  {s.actor ? (
                    <span className="font-normal text-[#64748B]"> · {s.actor}</span>
                  ) : null}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex items-start justify-between">
      {steps.map((s, idx) => {
        const isLast = idx === steps.length - 1;
        return (
          <div key={s.key} className={`flex ${isLast ? 'flex-none' : 'flex-1'} items-start`}>
            <div className="flex flex-col items-center text-center">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full border ${dotCls(s.state)}`}>
                {s.state === 'done' ? (
                  <SpIcon name="checkCircle" className="h-4 w-4" />
                ) : s.state === 'active' ? (
                  <SpIcon name="clock" className="h-4 w-4" />
                ) : s.state === 'rejected' ? (
                  <SpIcon name="x" className="h-4 w-4" />
                ) : s.state === 'revision' ? (
                  <SpIcon name="alertTriangle" className="h-4 w-4" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-current opacity-50" />
                )}
              </span>
              <span className={`mt-1.5 max-w-[116px] text-[12px] leading-tight ${labelCls(s.state)}`}>
                {s.label}
              </span>
              {s.actor && (
                <span className="mt-0.5 max-w-[116px] truncate text-[11px] text-[#64748B]">
                  {s.actor}
                </span>
              )}
            </div>
            {!isLast && (
              <div className="mx-2 mt-3.5 h-0.5 flex-1 rounded-full bg-[#E2E8F0]">
                <div
                  className={`h-full rounded-full transition-all ${
                    s.state === 'done' ? 'w-full bg-[#059669]' : 'w-0'
                  }`}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  currentCount,
  unitLabel = 'item',
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems?: number;
  pageSize?: number;
  currentCount?: number;
  unitLabel?: string;
  onPageChange: (nextPage: number) => void;
}) {
  const { lang, tr } = useAppPreferences();

  const pages: Array<number | 'ellipsis'> = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 3) pages.push('ellipsis');
    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (page < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
  }

  const startIdx = totalItems && pageSize ? (totalItems === 0 ? 0 : (page - 1) * pageSize + 1) : null;
  const endIdx =
    startIdx !== null && totalItems && currentCount !== undefined
      ? Math.min(totalItems, startIdx + currentCount - 1)
      : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-3 text-[12.5px] text-[#64748B]">
      <span className="tabular-nums">
        {startIdx !== null && endIdx !== null && totalItems !== undefined
          ? tr(
              `Menampilkan ${fmtNum(startIdx, lang)}–${fmtNum(endIdx, lang)} dari ${fmtNum(totalItems, lang)} ${unitLabel}`,
              `Showing ${fmtNum(startIdx, lang)}–${fmtNum(endIdx, lang)} of ${fmtNum(totalItems, lang)} ${unitLabel}`
            )
          : tr(`Halaman ${page} dari ${totalPages}`, `Page ${page} of ${totalPages}`)}
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          aria-label={tr('Halaman sebelumnya', 'Previous page')}
          className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12.5px] font-semibold text-[#334155] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <SpIcon name="chevronLeft" className="h-4 w-4" />
        </button>

        {pages.map((p, i) =>
          p === 'ellipsis' ? (
            <span key={`el-${i}`} className="px-1.5 text-[#94A3B8]">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-[12.5px] font-bold tabular-nums transition ${
                p === page
                  ? 'border-[#0284C7] bg-[#0284C7] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-slate-50'
              }`}
            >
              {p}
            </button>
          )
        )}

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          aria-label={tr('Halaman berikutnya', 'Next page')}
          className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12.5px] font-semibold text-[#334155] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <SpIcon name="chevronRight" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}