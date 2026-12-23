'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore , type RefObject } from 'react';
import { canAccessSparepartSubTab, canManageInventory, getRoleLabel, isCmmsAdmin } from '@/lib/roles';
import type { SparepartSubTab } from '@/components/SparepartModule';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import UniversalQrScannerModal from '@/components/UniversalQrScannerModal';
import type { QrResolvePayload } from '@/app/api/qr/resolve/route';

export type NavSectionKey =
  | 'beranda'
  | 'analisis'
  | 'spk'
  | 'pm'
  | 'shift'
  | 'sparepart'
  | 'mesin'
  | 'master'
  | 'laporan'
  | 'pengaturan';

export type AnalisisSubTab = 'AVAILABILITY' | 'SPK' | 'PM';
export type MesinSubTab = 'ASSETS' | 'HISTORY' | 'QR_LABELS';

export interface AppNotificationItem {
  id: string;
  title: string;
  subtitle?: string;
  count: number;
  tone: 'danger' | 'warn' | 'info';
  onClick: () => void;
}

export interface AppShellProps {
  activeSection: NavSectionKey;
  analisisSubTab: AnalisisSubTab;
  sparepartSubTab?: SparepartSubTab;
  mesinSubTab?: MesinSubTab;
  onSelectSection: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onSelectSparepartSubTab?: (sub: SparepartSubTab) => void;
  onSelectMesinSubTab?: (sub: MesinSubTab) => void;
  userName: string;
  userRole: string;
  isSystemAdmin?: boolean;
  userAvatarUrl?: string | null;
  badgeCount: number;
  sparepartBadgeCount?: number;
  sparepartSubBadges?: Partial<Record<SparepartSubTab, number>>;
  shiftBadgeCount?: number;
  notifications?: AppNotificationItem[];
  bellUnreadCount?: number;
  notificationCenterOpen?: boolean;
  onToggleNotificationCenter?: (open?: boolean) => void;
  bellButtonRef?: RefObject<HTMLButtonElement | null>;
  notificationCenterSlot?: ReactNode;
  notifStale?: boolean;
  notifRetrying?: boolean;
  onRetryNotifications?: () => void;
  notifToast: string | null;
  onClearNotifToast: () => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
  onOpenQrScanner?: () => void;
  onQrAction?: (payload: QrResolvePayload, actionId: string) => void;
  rightHeaderSlot?: ReactNode;
  children: ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'suqma_sidebar_collapsed';
const SIDEBAR_EVENT = 'suqma-sidebar-pref-change';

function subscribeSidebarPref(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(SIDEBAR_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

function getSidebarPrefSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
    return window.innerWidth >= 1024 && window.innerWidth < 1280;
  } catch {
    return false;
  }
}

function getSidebarPrefServerSnapshot(): boolean {
  return false;
}

function setSidebarPref(next: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  } catch {
    // Abaikan jika storage penuh
  }
}

function NavIcon({ name, className = 'h-[21px] w-[21px] shrink-0' }: { name: string; className?: string }) {
  switch (name) {
    case 'beranda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
        </svg>
      );
    case 'analisis':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M7 16v-5m5 5V8m5 8v-3" />
        </svg>
      );
    case 'spk':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.3 2.3-2.8-2.8 2.3-2.3Z" />
        </svg>
      );
    case 'pm':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 2v4M16 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
      );
    case 'shift':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 2v4M16 2v4M3 10h18M8 14h3M13 14h3M8 18h3" />
        </svg>
      );
    case 'sparepart':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
        </svg>
      );
    case 'pengadaan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h2l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.4-1L21 8H7" />
          <circle cx="9.5" cy="19.5" r="1.3" />
          <circle cx="17.5" cy="19.5" r="1.3" />
        </svg>
      );
    case 'opname':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
        </svg>
      );
    case 'mesin':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20h18M5 20V9l5 3V9l5 3V5h4v15" />
        </svg>
      );
    case 'master':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 5.5v6.5c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V5.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12v6.5c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V12" />
        </svg>
      );
    case 'laporan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 19V9m5 10V5m5 14v-7m5 7v-4" />
        </svg>
      );
    case 'pengaturan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
    case 'qr':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
          <rect x="7.5" y="7.5" width="3.5" height="3.5" rx="0.5" />
          <rect x="13" y="7.5" width="3.5" height="3.5" rx="0.5" />
          <rect x="7.5" y="13" width="3.5" height="3.5" rx="0.5" />
          <path strokeLinecap="round" d="M13 13h1.5v1.5M16.5 13v3.5H13" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" className={className} aria-hidden="true">
          <circle cx="5" cy="12" r="1.5" fill="currentColor" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" />
          <circle cx="19" cy="12" r="1.5" fill="currentColor" />
        </svg>
      );
  }
}

export default function AppShell({
  activeSection,
  analisisSubTab,
  sparepartSubTab = 'KATALOG',
  mesinSubTab = 'ASSETS',
  onSelectSection,
  onSelectSparepartSubTab,
  onSelectMesinSubTab,
  userName,
  userRole,
  isSystemAdmin,
  userAvatarUrl,
  badgeCount,
  sparepartBadgeCount = 0,
  sparepartSubBadges,
  shiftBadgeCount = 0,
  notifications,
  bellUnreadCount,
  notificationCenterOpen,
  onToggleNotificationCenter,
  bellButtonRef,
  notificationCenterSlot,
  notifStale = false,
  notifRetrying = false,
  onRetryNotifications,
  notifToast,
  onClearNotifToast,
  onOpenNotifications,
  onLogout,
  onOpenQrScanner,
  onQrAction,
  rightHeaderSlot,
  children,
}: AppShellProps) {
  const { theme, lang, toggleTheme, toggleLang, tr } = useAppPreferences();

  const collapsed = useSyncExternalStore(
    subscribeSidebarPref,
    getSidebarPrefSnapshot,
    getSidebarPrefServerSnapshot
  );

  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<{
    analisis: boolean;
    sparepart: boolean;
    pengadaan: boolean;
  }>(() => ({
    analisis: activeSection === 'analisis',
    sparepart: activeSection === 'sparepart' && (sparepartSubTab === 'KATALOG' || sparepartSubTab === 'TRANSAKSI'),
    pengadaan: true,
  }));

  const headerPopoverRef = useRef<HTMLDivElement | null>(null);

  // Hak akses sub-modul Sparepart & Procurement
  const allowPr = canAccessSparepartSubTab('PR', userRole, isSystemAdmin);
  const allowPo = canAccessSparepartSubTab('PO', userRole, isSystemAdmin);
  const allowPoDoc = canAccessSparepartSubTab('PO_DOC', userRole, isSystemAdmin);
  const allowOpname = canAccessSparepartSubTab('OPNAME', userRole, isSystemAdmin);
  const allowQrLabel = Boolean(isSystemAdmin) || isCmmsAdmin(userRole) || canManageInventory(userRole);

  const pengadaanSubs = useMemo(() => {
    const list: Array<{ key: SparepartSubTab; labelId: string; labelEn: string }> = [];
    if (allowPr) list.push({ key: 'PR', labelId: 'Purchase Request (PP)', labelEn: 'Purchase Request (PR)' });
    if (allowPo) list.push({ key: 'PO', labelId: 'Proses Purchasing', labelEn: 'Purchasing Process' });
    if (allowPoDoc) list.push({ key: 'PO_DOC', labelId: 'Purchase Order', labelEn: 'Purchase Order' });
    return list;
  }, [allowPr, allowPo, allowPoDoc]);

  const sparepartSubs: Array<{ key: SparepartSubTab; labelId: string; labelEn: string }> = useMemo(
    () => [
      { key: 'KATALOG', labelId: 'Katalog & Stok', labelEn: 'Catalog & Stock' },
      { key: 'TRANSAKSI', labelId: 'Masuk / Keluar', labelEn: 'In / Out Transactions' },
    ],
    []
  );

  const analisisSubs: Array<{ key: AnalisisSubTab; labelId: string; labelEn: string }> = useMemo(
    () => [
      { key: 'AVAILABILITY', labelId: 'Availability', labelEn: 'Availability' },
      { key: 'SPK', labelId: 'SPK', labelEn: 'Work Orders (SPK)' },
      { key: 'PM', labelId: 'Preventive (PM)', labelEn: 'Preventive (PM)' },
    ],
    []
  );

  const pengadaanBadge =
    (sparepartSubBadges?.PR ?? 0) +
    (sparepartSubBadges?.PO ?? 0) +
    (sparepartSubBadges?.PO_DOC ?? 0);
  const opnameBadge = sparepartSubBadges?.OPNAME ?? 0;
  const sparepartCoreBadge =
    (sparepartSubBadges?.KATALOG ?? 0) + (sparepartSubBadges?.TRANSAKSI ?? 0);

  const totalNotifCount = useMemo(() => {
    if (notifications && notifications.length > 0) {
      const danger = notifications
        .filter((n) => n.tone === 'danger')
        .reduce((acc, n) => acc + n.count, 0);
      if (danger > 0) return danger;
      return notifications.reduce((acc, n) => acc + n.count, 0);
    }
    return badgeCount + sparepartBadgeCount + shiftBadgeCount;
  }, [notifications, badgeCount, sparepartBadgeCount, shiftBadgeCount]);

  const effectiveBellCount = typeof bellUnreadCount === "number" ? bellUnreadCount : totalNotifCount;
  const isNotifPanelOpen = typeof notificationCenterOpen === "boolean" ? notificationCenterOpen : notifOpen;
  const onToggleNotifRef = useRef(onToggleNotificationCenter);
  useEffect(() => {
    onToggleNotifRef.current = onToggleNotificationCenter;
  }, [onToggleNotificationCenter]);
  const setNotifPanelOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      if (onToggleNotificationCenter) {
        const resolved = typeof next === "function" ? next(Boolean(notificationCenterOpen)) : next;
        onToggleNotificationCenter(resolved);
      } else {
        setNotifOpen(next);
      }
    },
    [onToggleNotificationCenter, notificationCenterOpen]
  );

  // Tutup popover saat klik luar
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-header-popover="true"]')) return;
      if (
        headerPopoverRef.current &&
        !headerPopoverRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  // Android Back Button untuk Drawer / Bottom Sheet / Notification Panel
  const anyOverlayOpen = tabletDrawerOpen || moreSheetOpen || isNotifPanelOpen || userMenuOpen;
  useEffect(() => {
    if (!anyOverlayOpen) return;
    let pushed = false;
    try {
      window.history.pushState({ suqmaShellOverlay: true }, '');
      pushed = true;
    } catch {
      pushed = false;
    }
    const onPop = () => {
      pushed = false;
      setTabletDrawerOpen(false);
      setMoreSheetOpen(false);
      setNotifOpen(false);
      onToggleNotifRef.current?.(false);
      setUserMenuOpen(false);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (pushed && window.history.state?.suqmaShellOverlay) {
        try {
          window.history.back();
        } catch {
          // Abaikan
        }
      }
    };
  }, [anyOverlayOpen]);

  const chooseSection = useCallback(
    (section: NavSectionKey, sub?: AnalisisSubTab) => {
      onSelectSection(section, sub);
      setTabletDrawerOpen(false);
      setMoreSheetOpen(false);
      setNotifOpen(false);
      setUserMenuOpen(false);
    },
    [onSelectSection]
  );

  const chooseMesinSub = useCallback(
    (sub: MesinSubTab) => {
      if (sub === 'QR_LABELS' && !allowQrLabel) return;
      onSelectSection('mesin');
      onSelectMesinSubTab?.(sub);
      setTabletDrawerOpen(false);
      setMoreSheetOpen(false);
      setNotifOpen(false);
    },
    [allowQrLabel, onSelectMesinSubTab, onSelectSection]
  );
  const chooseSparepart = useCallback(
    (sub: SparepartSubTab) => {
      if (!canAccessSparepartSubTab(sub, userRole, isSystemAdmin)) return;
      onSelectSection('sparepart');
      onSelectSparepartSubTab?.(sub);
      setTabletDrawerOpen(false);
      setMoreSheetOpen(false);
      setNotifOpen(false);
    },
    [isSystemAdmin, onSelectSection, onSelectSparepartSubTab, userRole]
  );

  const openScanner = useCallback(() => {
    setTabletDrawerOpen(false);
    setMoreSheetOpen(false);
    setNotifOpen(false);
    setUserMenuOpen(false);
    if (onOpenQrScanner) {
      onOpenQrScanner();
    } else {
      setQrOpen(true);
    }
  }, [onOpenQrScanner]);

  const handleDefaultQrAction = useCallback(
    (payload: QrResolvePayload, actionId: string) => {
      if (onQrAction) {
        onQrAction(payload, actionId);
        return;
      }
      switch (actionId) {
        case 'OPEN_EQUIPMENT':
          chooseSection('mesin');
          break;
        case 'CREATE_SPK_EQ':
        case 'OPEN_SPK':
          chooseSection('spk');
          break;
        case 'OPEN_PM_EQ':
        case 'OPEN_PM_POINT':
          chooseSection('pm');
          break;
        case 'PART_ISSUE':
        case 'PART_RECEIVE':
          chooseSparepart('TRANSAKSI');
          break;
        case 'PART_OPNAME':
        case 'OPEN_OPNAME':
          chooseSparepart('OPNAME');
          break;
        case 'PART_CREATE_PP':
        case 'OPEN_PR_DOC':
          chooseSparepart('PR');
          break;
        case 'OPEN_PO_MONITORING':
          chooseSparepart('PO');
          break;
        case 'OPEN_PO_DOC':
          chooseSparepart('PO_DOC');
          break;
        default:
          chooseSparepart('KATALOG');
          break;
      }
    },
    [chooseSection, chooseSparepart, onQrAction]
  );

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Abaikan bila WebView tidak mendukung fullscreen API
    }
  }

  const breadcrumbTrail = useMemo(() => {
    const map: Record<NavSectionKey, { id: string; en: string }> = {
      beranda: { id: 'Beranda', en: 'Home' },
      analisis: { id: 'Analisis', en: 'Analytics' },
      spk: { id: 'SPK', en: 'Work Orders (SPK)' },
      pm: { id: 'Preventive Maintenance', en: 'Preventive Maintenance' },
      shift: { id: 'Jadwal Shift', en: 'Shift Schedule' },
      sparepart: { id: 'Persediaan', en: 'Inventory & Procurement' },
      mesin: { id: 'Equipment & Assets', en: 'Equipment & Assets' },
      master: { id: 'Master Data', en: 'Master Data' },
      laporan: { id: 'Laporan Maintenance', en: 'Maintenance Report' },
      pengaturan: { id: 'Pengaturan', en: 'Settings' },
    };

    const items = [tr(map[activeSection].id, map[activeSection].en)];
    if (activeSection === 'analisis') {
      const found = analisisSubs.find((s) => s.key === analisisSubTab);
      if (found) items.push(tr(found.labelId, found.labelEn));
    } else if (activeSection === 'sparepart') {
      const subMap: Record<SparepartSubTab, { id: string; en: string }> = {
        KATALOG: { id: 'Katalog & Stok', en: 'Catalog & Stock' },
        TRANSAKSI: { id: 'Masuk / Keluar', en: 'In / Out' },
        PR: { id: 'Purchase Request (PP)', en: 'Purchase Request (PR)' },
        PO: { id: 'Proses Purchasing', en: 'Purchasing Process' },
        PO_DOC: { id: 'Purchase Order', en: 'Purchase Order' },
        OPNAME: { id: 'Stock Opname', en: 'Stock Opname' },
      };
      items.push(tr(subMap[sparepartSubTab].id, subMap[sparepartSubTab].en));
    }
    return items;
  }, [activeSection, analisisSubTab, analisisSubs, sparepartSubTab, tr]);

  const initials = useMemo(() => {
    const parts = (userName || 'U').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (userName || 'U').trim().slice(0, 2).toUpperCase();
  }, [userName]);

  const isSparepartMainActive =
    activeSection === 'sparepart' && (sparepartSubTab === 'KATALOG' || sparepartSubTab === 'TRANSAKSI');
  const isPengadaanActive =
    activeSection === 'sparepart' &&
    (sparepartSubTab === 'PR' || sparepartSubTab === 'PO' || sparepartSubTab === 'PO_DOC');
  const isOpnameActive = activeSection === 'sparepart' && sparepartSubTab === 'OPNAME';

  function renderSidebarContent(isCompact: boolean) {
    const sectionHeaderCls = isCompact
      ? 'sr-only'
      : 'px-3 pt-3.5 pb-1 text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-slate-400';

    const itemBase = (active: boolean) =>
      `group flex w-full items-center ${
        isCompact ? 'justify-center px-2' : 'justify-between px-3'
      } min-h-[35px] rounded-lg text-[13.5px] tracking-tight transition-colors duration-150 ${
        active
          ? 'bg-[#0284C7] font-bold text-white shadow-xs'
          : 'font-semibold text-slate-200/95 hover:bg-slate-800/80 hover:text-white'
      }`;

    return (
      <div className="flex h-full flex-col">
        {/* Brand Row */}
        <div
          className={`flex h-[52px] shrink-0 items-center border-b border-slate-800/90 ${
            isCompact ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => chooseSection('beranda')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none"
            title="SUQMA CMMS"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-xs font-extrabold tracking-tight text-white shadow-xs">
              SQ
            </span>
            {!isCompact && (
              <span className="truncate text-[15px] font-extrabold tracking-tight text-white">
                SUQMA CMMS
              </span>
            )}
          </button>

          {!isCompact && (
            <button
              type="button"
              onClick={() => setSidebarPref(true)}
              aria-label={tr('Ciutkan sidebar', 'Collapse sidebar')}
              title={tr('Ciutkan sidebar', 'Collapse sidebar')}
              className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-white lg:inline-flex"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="m12.5 5-5 5 5 5M16.5 5l-5 5 5 5" />
              </svg>
            </button>
          )}
        </div>

        {/* Scrollable Navigation Groups */}
        <nav
          aria-label={tr('Navigasi Utama', 'Main Navigation')}
          className="flex-1 overflow-y-auto px-2.5 py-2"
        >
          {/* UTAMA */}
          <p className={sectionHeaderCls}>{tr('Utama', 'Main')}</p>
          <div className="space-y-0.5">
            <button
              type="button"
              title={tr('Beranda', 'Home')}
              onClick={() => chooseSection('beranda')}
              className={itemBase(activeSection === 'beranda')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="beranda" />
                {!isCompact && <span className="truncate">{tr('Beranda', 'Home')}</span>}
              </span>
            </button>

            <div>
              <button
                type="button"
                title={tr('Analisis Maintenance', 'Maintenance Analytics')}
                onClick={() => {
                  if (isCompact) {
                    chooseSection('analisis', analisisSubTab);
                  } else if (activeSection !== 'analisis') {
                    setExpandedGroup((p) => ({ ...p, analisis: true }));
                    chooseSection('analisis', analisisSubTab);
                  } else {
                    setExpandedGroup((p) => ({ ...p, analisis: !p.analisis }));
                  }
                }}
                className={itemBase(activeSection === 'analisis')}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavIcon name="analisis" />
                  {!isCompact && <span className="truncate">{tr('Analisis', 'Analytics')}</span>}
                </span>
                {!isCompact && (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className={`h-[18px] w-[18px] shrink-0 transition-transform ${
                      expandedGroup.analisis ? 'rotate-180' : ''
                    }`}
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </button>
              {!isCompact && expandedGroup.analisis && (
                <div className="mt-0.5 space-y-0.5 pl-9">
                  {analisisSubs.map((sub) => {
                    const active = activeSection === 'analisis' && analisisSubTab === sub.key;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => chooseSection('analisis', sub.key)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition ${
                          active
                            ? 'bg-slate-800 font-bold text-sky-300'
                            : 'font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white'
                        }`}
                      >
                        <span className="truncate">{tr(sub.labelId, sub.labelEn)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* MAINTENANCE */}
          <p className={sectionHeaderCls}>MAINTENANCE</p>
          <div className="space-y-0.5">
            <button
              type="button"
              title="SPK"
              onClick={() => chooseSection('spk')}
              className={`relative ${itemBase(activeSection === 'spk')}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="spk" />
                {!isCompact && <span className="truncate">SPK</span>}
              </span>
              {badgeCount > 0 && (
                <span
                  className={`${
                    isCompact ? 'absolute right-1.5 top-1' : ''
                  } inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white`}
                >
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              title="Preventive Maintenance"
              onClick={() => chooseSection('pm')}
              className={itemBase(activeSection === 'pm')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="pm" />
                {!isCompact && <span className="truncate">Preventive Maintenance</span>}
              </span>
            </button>

            <button
              type="button"
              title={tr('Jadwal Shift', 'Shift Schedule')}
              onClick={() => chooseSection('shift')}
              className={`relative ${itemBase(activeSection === 'shift')}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="shift" />
                {!isCompact && <span className="truncate">{tr('Jadwal Shift', 'Shift Schedule')}</span>}
              </span>
              {shiftBadgeCount > 0 && (
                <span
                  className={`${
                    isCompact ? 'absolute right-1.5 top-1' : ''
                  } inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white`}
                >
                  {shiftBadgeCount > 99 ? '99+' : shiftBadgeCount}
                </span>
              )}
            </button>
          </div>

          {/* PERSEDIAAN */}
          <p className={sectionHeaderCls}>{tr('Persediaan', 'Inventory')}</p>
          <div className="space-y-0.5">
            <div>
              <button
                type="button"
                title={tr('Sparepart', 'Spareparts')}
                onClick={() => {
                  if (isCompact) {
                    chooseSparepart('KATALOG');
                  } else if (!isSparepartMainActive) {
                    setExpandedGroup((p) => ({ ...p, sparepart: true }));
                    chooseSparepart('KATALOG');
                  } else {
                    setExpandedGroup((p) => ({ ...p, sparepart: !p.sparepart }));
                  }
                }}
                className={`relative ${itemBase(isSparepartMainActive)}`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavIcon name="sparepart" />
                  {!isCompact && <span className="truncate">{tr('Sparepart', 'Spareparts')}</span>}
                </span>
                {!isCompact && (
                  <span className="flex items-center gap-1.5">
                    {sparepartCoreBadge > 0 && (
                      <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                        {sparepartCoreBadge > 99 ? '99+' : sparepartCoreBadge}
                      </span>
                    )}
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className={`h-[18px] w-[18px] shrink-0 transition-transform ${
                        expandedGroup.sparepart ? 'rotate-180' : ''
                      }`}
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </span>
                )}
              </button>
              {!isCompact && expandedGroup.sparepart && (
                <div className="mt-0.5 space-y-0.5 pl-9">
                  {sparepartSubs.map((sub) => {
                    const active = activeSection === 'sparepart' && sparepartSubTab === sub.key;
                    const subCount = sparepartSubBadges?.[sub.key] ?? 0;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => chooseSparepart(sub.key)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition ${
                          active
                            ? 'bg-slate-800 font-bold text-sky-300'
                            : 'font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white'
                        }`}
                      >
                        <span className="truncate">{tr(sub.labelId, sub.labelEn)}</span>
                        {subCount > 0 && (
                          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                            {subCount > 99 ? '99+' : subCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {pengadaanSubs.length > 0 && (
              <div>
                <button
                  type="button"
                  title={tr('Pengadaan', 'Procurement')}
                  onClick={() => {
                    if (isCompact) {
                      chooseSparepart(pengadaanSubs[0].key);
                    } else {
                      setExpandedGroup((p) => ({ ...p, pengadaan: !p.pengadaan }));
                    }
                  }}
                  className={`relative ${itemBase(isPengadaanActive)}`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <NavIcon name="pengadaan" />
                    {!isCompact && <span className="truncate">{tr('Pengadaan', 'Procurement')}</span>}
                  </span>
                  {isCompact ? (
                    pengadaanBadge > 0 && (
                      <span className="absolute right-1.5 top-1 inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                        {pengadaanBadge > 99 ? '99+' : pengadaanBadge}
                      </span>
                    )
                  ) : (
                    <span className="flex items-center gap-1.5">
                      {pengadaanBadge > 0 && (
                        <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                          {pengadaanBadge > 99 ? '99+' : pengadaanBadge}
                        </span>
                      )}
                      <svg
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        className={`h-[18px] w-[18px] shrink-0 transition-transform ${
                          expandedGroup.pengadaan ? 'rotate-180' : ''
                        }`}
                      >
                        <path
                          fillRule="evenodd"
                          d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </span>
                  )}
                </button>
                {!isCompact && expandedGroup.pengadaan && (
                  <div className="mt-0.5 space-y-0.5 pl-9">
                    {pengadaanSubs.map((sub) => {
                      const active = activeSection === 'sparepart' && sparepartSubTab === sub.key;
                      const subCount = sparepartSubBadges?.[sub.key] ?? 0;
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          onClick={() => chooseSparepart(sub.key)}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition ${
                            active
                              ? 'bg-slate-800 font-semibold text-sky-300'
                              : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                          }`}
                        >
                          <span className="truncate">{tr(sub.labelId, sub.labelEn)}</span>
                          {subCount > 0 && (
                            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                              {subCount > 99 ? '99+' : subCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {allowOpname && (
              <button
                type="button"
                title="Stock Opname"
                onClick={() => chooseSparepart('OPNAME')}
                className={`relative ${itemBase(isOpnameActive)}`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavIcon name="opname" />
                  {!isCompact && <span className="truncate">Stock Opname</span>}
                </span>
                {opnameBadge > 0 && (
                  <span
                    className={`${
                      isCompact ? 'absolute right-1.5 top-1' : ''
                    } inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white`}
                  >
                    {opnameBadge > 99 ? '99+' : opnameBadge}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* MANAJEMEN ASET */}
          <p className={sectionHeaderCls}>{tr('Manajemen Aset', 'Asset Management')}</p>
          <div className="space-y-0.5">
            <button
              type="button"
              title={tr('Equipment & Assets', 'Equipment & Assets')}
              onClick={() => chooseMesinSub('ASSETS')}
              className={itemBase(activeSection === 'mesin' && mesinSubTab === 'ASSETS')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="mesin" />
                {!isCompact && <span className="truncate">{tr('Equipment & Assets', 'Equipment & Assets')}</span>}
              </span>
            </button>
            <button
              type="button"
              title={tr('Equipment History', 'Equipment History')}
              onClick={() => chooseMesinSub('HISTORY')}
              className={itemBase(activeSection === 'mesin' && mesinSubTab === 'HISTORY')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="analisis" />
                {!isCompact && <span className="truncate">{tr('Equipment History', 'Equipment History')}</span>}
              </span>
            </button>
            {allowQrLabel && (
              <button
                type="button"
                title={tr('QR Label Management', 'QR Label Management')}
                onClick={() => chooseMesinSub('QR_LABELS')}
                className={itemBase(activeSection === 'mesin' && mesinSubTab === 'QR_LABELS')}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavIcon name="qr" />
                  {!isCompact && <span className="truncate">QR Label Management</span>}
                </span>
              </button>
            )}
          </div>

          {/* MANAJEMEN */}
          <p className={sectionHeaderCls}>{tr('Manajemen', 'Management')}</p>
          <div className="space-y-0.5">
            <button
              type="button"
              title="Master Data"
              onClick={() => chooseSection('master')}
              className={itemBase(activeSection === 'master')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="master" />
                {!isCompact && <span className="truncate">Master Data</span>}
              </span>
            </button>

            <button
              type="button"
              title={tr('Laporan Maintenance', 'Maintenance Report')}
              onClick={() => chooseSection('laporan')}
              className={itemBase(activeSection === 'laporan')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavIcon name="laporan" />
                {!isCompact && <span className="truncate">{tr('Laporan Maintenance', 'Maintenance Report')}</span>}
              </span>
            </button>
          </div>
        </nav>

        {/* Bottom Sidebar: Pengaturan */}
        <div className="shrink-0 border-t border-slate-800/90 p-2.5">
          <button
            type="button"
            title={tr('Pengaturan', 'Settings')}
            onClick={() => chooseSection('pengaturan')}
            className={itemBase(activeSection === 'pengaturan')}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <NavIcon name="pengaturan" />
              {!isCompact && <span className="truncate">{tr('Pengaturan', 'Settings')}</span>}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[#F5F7FA] text-[#0F172A]">
      {/* DESKTOP COLLAPSIBLE NAVY SIDEBAR (>= 1024px) */}
      <aside
        className={`suqma-navy-surface sticky top-0 hidden h-screen shrink-0 border-r border-slate-800 bg-[#0F172A] text-white transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* TABLET DRAWER SIDEBAR (768px - 1023px) */}
      {tabletDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/55 lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTabletDrawerOpen(false);
          }}
        >
          <aside className="suqma-navy-surface h-full w-[260px] bg-[#0F172A] text-white shadow-2xl">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* MAIN COLUMN */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* MOBILE STICKY NAVY HEADER (< 768px) */}
        <header className="suqma-navy-surface sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-800 bg-[#0F172A] px-3.5 text-white md:hidden">
          <button
            type="button"
            onClick={() => chooseSection('beranda')}
            className="flex items-center gap-2.5"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0284C7] text-xs font-extrabold text-white">
              SQ
            </span>
            <span className="text-[15px] font-extrabold tracking-tight text-white">
              SUQMA CMMS
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifPanelOpen((p) => !p)}
              aria-label={tr('Notifikasi', 'Notifications')}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z" />
              </svg>
              {effectiveBellCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold text-white">
                  {effectiveBellCount > 99 ? '99+' : effectiveBellCount}
                </span>
              )}
            </button>

            <button
              type="button"
              data-header-popover="true" onClick={() => setUserMenuOpen((p) => !p)}
              aria-label={tr('Profil pengguna', 'User profile')}
              className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-slate-600 text-xs font-bold text-white ring-1 ring-slate-500"
            >
              {userAvatarUrl ? (
                <Image
                  src={userAvatarUrl}
                  alt={userName}
                  width={32}
                  height={32}
                  unoptimized
                  className="h-8 w-8 object-cover"
                />
              ) : (
                initials
              )}
            </button>
          </div>
        </header>

        {/* DESKTOP & TABLET WHITE TOP HEADER (>= 768px) */}
        <header className="sticky top-0 z-30 hidden h-[52px] items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 md:flex lg:px-5">
          <div className="flex min-w-0 items-center gap-3">
            {/* Sidebar Toggle */}
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setTabletDrawerOpen((p) => !p);
                } else {
                  setSidebarPref(!collapsed);
                }
              }}
              aria-label={tr('Buka atau ciutkan sidebar', 'Toggle sidebar')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            {/* Breadcrumb */}
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13.5px] tracking-tight">
              <button
                type="button"
                onClick={() => chooseSection('beranda')}
                className="font-semibold text-[#475569] hover:text-[#0369A1]"
              >
                SUQMA
              </button>
              {breadcrumbTrail.map((crumb, idx) => (
                <span key={`${crumb}-${idx}`} className="flex min-w-0 items-center gap-1.5">
                  <span className="text-slate-400">/</span>
                  <span
                    className={`truncate ${
                      idx === breadcrumbTrail.length - 1
                        ? 'font-bold text-[#0F172A]'
                        : 'font-semibold text-[#475569]'
                    }`}
                  >
                    {crumb}
                  </span>
                </span>
              ))}
            </nav>
          </div>

          {/* Right Utilities */}
          <div ref={headerPopoverRef} className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
            {rightHeaderSlot && <div className="hidden xl:block">{rightHeaderSlot}</div>}

            {/* Universal QR Scanner Button */}
            <button
              type="button"
              onClick={openScanner}
              title={tr('Pindai QR / Barcode', 'Scan QR / Barcode')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-[#0369A1] transition hover:bg-sky-100"
            >
              <NavIcon name="qr" className="h-4 w-4" />
              <span className="hidden xl:inline">{tr('Scan QR', 'Scan QR')}</span>
            </button>

            {/* Language Selector */}
            <button
              type="button"
              onClick={toggleLang}
              title={tr('Ubah bahasa (ID / EN)', 'Switch language (ID / EN)')}
              className="flex h-9 min-w-9 items-center justify-center rounded-lg border border-transparent px-2 text-xs font-bold text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A]"
            >
              {lang.toUpperCase()}
            </button>

            {/* Dark Mode */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={tr('Ubah mode gelap/terang', 'Toggle dark/light mode')}
              title={theme === 'dark' ? tr('Mode terang', 'Light mode') : tr('Mode gelap', 'Dark mode')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A]"
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-[18px] w-[18px]">
                  <circle cx="12" cy="12" r="4" />
                  <path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-[18px] w-[18px]">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
                </svg>
              )}
            </button>

            {/* Fullscreen */}
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={tr('Layar penuh', 'Fullscreen')}
              title={tr('Layar penuh', 'Fullscreen')}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A] lg:flex"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-[18px] w-[18px]">
                {isFullscreen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 9H5V5m10 4h4V5M9 15H5v4m10-4h4v4" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                )}
              </svg>
            </button>

            {/* Notification Bell */}
            <button
              ref={bellButtonRef}
              type="button"
              aria-expanded={isNotifPanelOpen}
              onClick={() => {
                setUserMenuOpen(false);
                if (notificationCenterSlot || onToggleNotificationCenter) {
                  setNotifPanelOpen((p) => !p);
                } else if (notifications) {
                  setNotifOpen((p) => !p);
                } else {
                  onOpenNotifications();
                }
              }}
              aria-label={tr('Pusat Notifikasi', 'Notification Center')}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A]"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-[18px] w-[18px]">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z" />
              </svg>
              {effectiveBellCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                  {effectiveBellCount > 99 ? '99+' : effectiveBellCount}
                </span>
              )}
            </button>

            <span className="mx-0.5 h-6 w-px bg-[#E2E8F0]" aria-hidden="true" />

            {/* User Profile Pill */}
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setUserMenuOpen((p) => !p);
              }}
              className="flex items-center gap-2 rounded-lg px-2 py-1 text-left transition hover:bg-slate-100"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#475569] text-xs font-bold text-white">
                {userAvatarUrl ? (
                  <Image
                    src={userAvatarUrl}
                    alt={userName}
                    width={32}
                    height={32}
                    unoptimized
                    className="h-8 w-8 object-cover"
                  />
                ) : (
                  initials
                )}
              </span>
              <span className="hidden leading-tight sm:block">
                <span className="block max-w-[120px] truncate text-xs font-bold text-[#0F172A]">
                  {userName}
                </span>
                <span className="block max-w-[140px] truncate text-[11px] text-[#64748B]">
                  {getRoleLabel(userRole)}
                </span>
              </span>
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-slate-400">
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        </header>

        {/* REDESIGNED NOTIFICATION CENTER DRAWER / FULL-SCREEN SLOT */}
        {notificationCenterSlot}

        {/* LEGACY POPOVER FALLBACK (hanya bila slot baru tidak diberikan) */}
        {!notificationCenterSlot && notifOpen && (
          <div data-header-popover="true" className="fixed right-3 top-14 z-50 w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-[#E2E8F0] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
              <div>
                <p className="text-xs font-bold text-[#0F172A]">
                  {tr('Pusat Notifikasi', 'Notification Center')}
                </p>
                <p className="text-[11px] text-[#64748B]">
                  {tr('Tindakan prioritas sesuai peran Anda', 'Priority actions for your role')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            {notifStale && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-900">
                <span>
                  {tr('Data notifikasi belum diperbarui (menampilkan data valid terakhir).', 'Notifications failed to refresh (showing last valid data).')}
                </span>
                {onRetryNotifications && (
                  <button
                    type="button"
                    disabled={notifRetrying}
                    onClick={onRetryNotifications}
                    className="shrink-0 rounded-md border border-amber-400 bg-white px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    {notifRetrying ? tr('Memuat...', 'Retrying...') : tr('Coba Lagi', 'Retry')}
                  </button>
                )}
              </div>
            )}
            <div className="max-h-[60vh] divide-y divide-[#E2E8F0] overflow-y-auto">
              {!notifications || notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#64748B]">
                  {tr('Tidak ada notifikasi tertunda saat ini.', 'No pending notifications right now.')}
                </div>
              ) : (
                notifications.map((item) => {
                  const badgeCls =
                    item.tone === 'danger'
                      ? 'bg-rose-600 text-white'
                      : item.tone === 'warn'
                        ? 'bg-amber-500 text-white'
                        : 'bg-[#0369A1] text-white';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        item.onClick();
                      }}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F172A]">{item.title}</p>
                        {item.subtitle && (
                          <p className="mt-0.5 text-[11px] text-[#64748B]">{item.subtitle}</p>
                        )}
                      </div>
                      <span
                        className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${badgeCls}`}
                      >
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* USER ACCOUNT POPOVER (Desktop & Mobile) */}
        {userMenuOpen && (
          <div data-header-popover="true" className="fixed right-3 top-14 z-50 w-64 rounded-xl border border-[#E2E8F0] bg-white p-2 shadow-xl">
            <div className="border-b border-[#E2E8F0] px-2.5 py-2">
              <p className="truncate text-xs font-bold text-[#0F172A]">{userName}</p>
              <p className="truncate text-[11px] text-[#64748B]">{getRoleLabel(userRole)}</p>
            </div>
            <div className="mt-1 space-y-0.5">
              <button
                type="button"
                onClick={() => chooseSection('pengaturan')}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
              >
                <span>{tr('Pengaturan & Profil', 'Settings & Profile')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-slate-100 md:hidden"
              >
                <span>{tr('Mode Tampilan', 'Appearance')}</span>
                <span className="text-[11px] font-semibold text-[#0369A1]">
                  {theme === 'dark' ? tr('Gelap', 'Dark') : tr('Terang', 'Light')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleLang();
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-slate-100 md:hidden"
              >
                <span>{tr('Bahasa', 'Language')}</span>
                <span className="text-[11px] font-semibold text-[#0369A1]">{lang.toUpperCase()}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center rounded-lg px-2.5 py-2 text-xs font-semibold text-[#DC2626] hover:bg-rose-50"
              >
                {tr('Keluar', 'Sign Out')}
              </button>
            </div>
          </div>
        )}

        {/* TOAST BANNER (IF PROVIDED) */}
        {notifToast && (
          <div className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 lg:mx-5">
            <span>{notifToast}</span>
            <button
              type="button"
              onClick={onClearNotifToast}
              className="rounded px-1.5 py-0.5 text-sky-700 hover:bg-sky-100"
            >
              ✕
            </button>
          </div>
        )}

        {/* PAGE CONTENT */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 pb-24 pt-3 sm:px-4 md:pb-6 lg:px-5 lg:pt-4">
          {children}
        </main>
      </div>

      {/* MOBILE BOTTOM SHEET: MENU LAINNYA */}
      {moreSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr('Menu Lainnya', 'More Menu')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreSheetOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end bg-slate-950/55 md:hidden"
        >
          <div className="safe-pb flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex flex-col items-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-2.5">
              <p className="text-sm font-bold text-[#0F172A]">{tr('Menu Lainnya', 'More Modules')}</p>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {/* Persediaan & Pengadaan */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  {tr('Persediaan & Pengadaan', 'Inventory & Procurement')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => chooseSparepart('KATALOG')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="sparepart" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span className="truncate">{tr('Katalog & Stok', 'Catalog & Stock')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSparepart('TRANSAKSI')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="sparepart" className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span className="truncate">{tr('Masuk / Keluar', 'In / Out')}</span>
                  </button>
                  {pengadaanSubs.map((sub) => {
                    const cnt = sparepartSubBadges?.[sub.key] ?? 0;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => chooseSparepart(sub.key)}
                        className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                      >
                        <span className="truncate">{tr(sub.labelId, sub.labelEn)}</span>
                        {cnt > 0 && (
                          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                            {cnt > 99 ? '99+' : cnt}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {allowOpname && (
                    <button
                      type="button"
                      onClick={() => chooseSparepart('OPNAME')}
                      className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                    >
                      <span className="truncate">Stock Opname</span>
                      {opnameBadge > 0 && (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                          {opnameBadge > 99 ? '99+' : opnameBadge}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Modul Lain */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  {tr('Operasional & Manajemen', 'Operations & Management')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => chooseSection('analisis', 'AVAILABILITY')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="analisis" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span>{tr('Analisis', 'Analytics')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSection('shift')}
                    className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <NavIcon name="shift" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                      <span className="truncate">{tr('Jadwal Shift', 'Shift Schedule')}</span>
                    </span>
                    {shiftBadgeCount > 0 && (
                      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10px] font-bold text-white">
                        {shiftBadgeCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSection('mesin')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="mesin" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span className="truncate">{tr('Equipment & Assets', 'Equipment')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSection('master')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="master" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span>Master Data</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSection('laporan')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="laporan" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span>{tr('Laporan Maintenance', 'Maintenance Report')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseSection('pengaturan')}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#0F172A]"
                  >
                    <NavIcon name="pengaturan" className="h-4 w-4 shrink-0 text-[#0369A1]" />
                    <span>{tr('Pengaturan', 'Settings')}</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  onLogout();
                }}
                className="min-h-[44px] w-full rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-[#DC2626]"
              >
                {tr(`Keluar (${userName})`, `Sign Out (${userName})`)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MOBILE FIXED BOTTOM NAVIGATION (< 768px): Beranda | SPK | [SCAN QR] | PM | Lainnya */}
      <nav
        aria-label={tr('Navigasi Mobile', 'Mobile Navigation')}
        className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white/98 shadow-[0_-2px_10px_rgba(15,23,42,0.06)] backdrop-blur md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
          {/* 1. Beranda */}
          <button
            type="button"
            onClick={() => chooseSection('beranda')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
              activeSection === 'beranda' && !moreSheetOpen
                ? 'bg-sky-50 text-[#0369A1]'
                : 'text-[#64748B]'
            }`}
          >
            <NavIcon name="beranda" className="h-5 w-5" />
            <span>{tr('Beranda', 'Home')}</span>
          </button>

          {/* 2. SPK */}
          <button
            type="button"
            onClick={() => chooseSection('spk')}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
              activeSection === 'spk' && !moreSheetOpen
                ? 'bg-sky-50 text-[#0369A1]'
                : 'text-[#64748B]'
            }`}
          >
            <NavIcon name="spk" className="h-5 w-5" />
            <span>SPK</span>
            {badgeCount > 0 && (
              <span className="absolute right-2.5 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold text-white">
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
          </button>

          {/* 3. PRIMARY CENTER FLOATING ACTION: SCAN QR (58px circular corporate blue) */}
          <div className="flex flex-col items-center justify-center">
            <button
              type="button"
              onClick={openScanner}
              aria-label={tr('Pindai QR Code', 'Scan QR Code')}
              className="-mt-6 flex h-[58px] w-[58px] items-center justify-center rounded-full bg-[#0369A1] text-white shadow-[0_6px_16px_rgba(3,105,161,0.38)] ring-4 ring-white transition active:scale-95 hover:bg-[#075985]"
            >
              <NavIcon name="qr" className="h-7 w-7" />
            </button>
            <span className="mt-0.5 text-[10px] font-bold text-[#0369A1]">Scan QR</span>
          </div>

          {/* 4. PM */}
          <button
            type="button"
            onClick={() => chooseSection('pm')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
              activeSection === 'pm' && !moreSheetOpen
                ? 'bg-sky-50 text-[#0369A1]'
                : 'text-[#64748B]'
            }`}
          >
            <NavIcon name="pm" className="h-5 w-5" />
            <span>PM</span>
          </button>

          {/* 5. Lainnya */}
          <button
            type="button"
            onClick={() => setMoreSheetOpen((p) => !p)}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
              moreSheetOpen || !['beranda', 'spk', 'pm'].includes(activeSection)
                ? 'bg-sky-50 text-[#0369A1]'
                : 'text-[#64748B]'
            }`}
          >
            <NavIcon name="more" className="h-5 w-5" />
            <span>{tr('Lainnya', 'More')}</span>
            {sparepartBadgeCount + shiftBadgeCount > 0 && (
              <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-[#DC2626]" />
            )}
          </button>
        </div>
      </nav>

      {/* UNIVERSAL QR SCANNER MODAL */}
      <UniversalQrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onResolvedAction={handleDefaultQrAction}
      />
    </div>
  );
}
