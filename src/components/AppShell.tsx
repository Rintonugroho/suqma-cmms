'use client';

import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { getRoleLabel , canAccessPurchaseOrder } from '@/lib/roles';
import type { SparepartSubTab } from '@/components/SparepartModule';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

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

interface NavItem {
  key: NavSectionKey;
  labelId: string;
  labelEn: string;
  shortId: string;
  shortEn: string;
  descId: string;
  descEn: string;
  tileTone: string;
  analisisSubItems?: Array<{ key: AnalisisSubTab; labelId: string; labelEn: string }>;
  sparepartSubItems?: Array<{ key: SparepartSubTab; labelId: string; labelEn: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'beranda',
    labelId: 'Beranda',
    labelEn: 'Home',
    shortId: 'Beranda',
    shortEn: 'Home',
    descId: 'Ringkasan harian & status pabrik',
    descEn: 'Daily summary & real-time plant status',
    tileTone: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    key: 'analisis',
    labelId: 'Analisis Maintenance',
    labelEn: 'Maintenance Analytics',
    shortId: 'Analisis',
    shortEn: 'Analytics',
    descId: 'Availability, MTTR/MTBF, SPK & PM',
    descEn: 'Availability, MTTR/MTBF, WO & PM',
    tileTone: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    analisisSubItems: [
      { key: 'AVAILABILITY', labelId: 'Availability', labelEn: 'Availability' },
      { key: 'SPK', labelId: 'SPK', labelEn: 'Work Orders (SPK)' },
      { key: 'PM', labelId: 'PM', labelEn: 'Preventive (PM)' },
    ],
  },
  {
    key: 'spk',
    labelId: 'Manajemen SPK',
    labelEn: 'Work Orders (SPK)',
    shortId: 'SPK',
    shortEn: 'SPK',
    descId: 'Work Order corrective & eksekusi',
    descEn: 'Corrective work orders & execution',
    tileTone: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  {
    key: 'pm',
    labelId: 'Preventive Maintenance',
    labelEn: 'Preventive Maintenance',
    shortId: 'PM',
    shortEn: 'PM',
    descId: 'Jadwal berkala & checklist inspeksi',
    descEn: 'Scheduled maintenance & checklists',
    tileTone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    key: 'shift',
    labelId: 'Jadwal Shift',
    labelEn: 'Shift Schedule',
    shortId: 'Shift',
    shortEn: 'Shift',
    descId: 'Roster mingguan & rencana lembur OT',
    descEn: 'Weekly roster & overtime planning',
    tileTone: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    key: 'sparepart',
    labelId: 'Sparepart & Procurement',
    labelEn: 'Spareparts & Procurement',
    shortId: 'Sparepart',
    shortEn: 'Parts',
    descId: 'Katalog stok, transaksi, PP, PO & opname',
    descEn: 'Inventory, IN/OUT, PR, PO & stocktake',
    tileTone: 'bg-amber-50 text-amber-700 border-amber-200',
    sparepartSubItems: [
      { key: 'KATALOG', labelId: 'Katalog & Stok', labelEn: 'Catalog & Stock' },
      { key: 'TRANSAKSI', labelId: 'Masuk / Keluar', labelEn: 'Stock IN / OUT' },
      { key: 'PR', labelId: 'Purchase Request (PP)', labelEn: 'Purchase Request (PR)' },
      { key: 'PO', labelId: 'Proses Purchasing', labelEn: 'Purchasing Process' },
      { key: 'PO_DOC', labelId: 'Purchase Order', labelEn: 'Purchase Order' },
      { key: 'OPNAME', labelId: 'Stock Opname', labelEn: 'Stock Opname' },
    ],
  },
  {
    key: 'mesin',
    labelId: 'Data Mesin',
    labelEn: 'Equipment',
    shortId: 'Mesin',
    shortEn: 'Assets',
    descId: 'Hierarki aset & kesehatan mesin',
    descEn: 'Asset hierarchy & machine health',
    tileTone: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    key: 'master',
    labelId: 'Master Data',
    labelEn: 'Master Data',
    shortId: 'Master',
    shortEn: 'Master',
    descId: 'Struktur aset, teknisi & template PM',
    descEn: 'Assets, personnel & PM templates',
    tileTone: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    key: 'laporan',
    labelId: 'Laporan',
    labelEn: 'Reports',
    shortId: 'Laporan',
    shortEn: 'Reports',
    descId: 'Serah terima shift & ekspor Excel',
    descEn: 'Shift handover & Excel exports',
    tileTone: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  {
    key: 'pengaturan',
    labelId: 'Pengaturan',
    labelEn: 'Settings',
    shortId: 'Pengaturan',
    shortEn: 'Settings',
    descId: 'Akun, kata sandi & perangkat push',
    descEn: 'Account, password & push devices',
    tileTone: 'bg-slate-100 text-slate-700 border-slate-200',
  },
];

const PRIMARY_DESKTOP_KEYS: NavSectionKey[] = [
  'beranda',
  'analisis',
  'spk',
  'pm',
  'shift',
  'sparepart',
];

const SECONDARY_DESKTOP_KEYS: NavSectionKey[] = ['mesin', 'master', 'laporan', 'pengaturan'];

function NavIcon({
  name,
  className = 'h-4 w-4 shrink-0',
}: {
  name: NavSectionKey;
  className?: string;
}) {
  switch (name) {
    case 'beranda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
        </svg>
      );
    case 'analisis':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 19h18M5 15l4.5-5 4 3.5L19 7" />
          <circle cx="5" cy="15" r="1.2" fill="currentColor" />
          <circle cx="9.5" cy="10" r="1.2" fill="currentColor" />
          <circle cx="13.5" cy="13.5" r="1.2" fill="currentColor" />
          <circle cx="19" cy="7" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'spk':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.3 2.3-2.8-2.8 2.3-2.3Z"
          />
        </svg>
      );
    case 'pm':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
      );
    case 'shift':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
        </svg>
      );
    case 'sparepart':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 8.5 12 14l9-5.5M12 14v7" />
        </svg>
      );
    case 'mesin':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20V9l6 3V9l6 3V5h6v15H3Z" />
          <path strokeLinecap="round" d="M7 16h2M12 16h2M17 16h1" />
        </svg>
      );
    case 'master':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 3 8l9 5 9-5-9-5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 13l9 5 9-5M3 18l9 5 9-5" />
        </svg>
      );
    case 'laporan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v6h6M8 17v-3M12 17v-5M16 17v-2" />
        </svg>
      );
    case 'pengaturan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
          />
        </svg>
      );
  }
}

export interface AppNotificationItem {
  id: string;
  title: string;
  subtitle?: string;
  count: number;
  tone: 'danger' | 'warn' | 'info';
  onClick: () => void;
}

interface AppShellProps {
  activeSection: NavSectionKey;
  analisisSubTab: AnalisisSubTab;
  sparepartSubTab?: SparepartSubTab;
  onSelectSection: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onSelectSparepartSubTab?: (sub: SparepartSubTab) => void;
  userName: string;
  userRole: string;
  isSystemAdmin?: boolean;
  userAvatarUrl?: string | null;
  badgeCount: number;
  sparepartBadgeCount?: number;
  sparepartSubBadges?: Partial<Record<SparepartSubTab, number>>;
  notifications?: AppNotificationItem[];
  notifToast: string | null;
  onClearNotifToast: () => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
  rightHeaderSlot?: ReactNode;
  children: ReactNode;
}

type OpenMenuKey = null | 'apps' | 'analisis' | 'sparepart' | 'more' | 'notif' | 'user' | 'mobile_menu';

export default function AppShell({
  activeSection,
  analisisSubTab,
  sparepartSubTab = 'KATALOG',
  onSelectSection,
  onSelectSparepartSubTab,
  userName,
  userRole,
  isSystemAdmin,
  userAvatarUrl,
  badgeCount,
  sparepartBadgeCount = 0,
  sparepartSubBadges,
  notifications,
  notifToast,
  onClearNotifToast,
  onOpenNotifications,
  onLogout,
  rightHeaderSlot,
  children,
}: AppShellProps) {
  const { theme, toggleTheme, lang, toggleLang, tr } = useAppPreferences();
  const [openMenu, setOpenMenu] = useState<OpenMenuKey>(null);
  const prefersReducedMotion = useReducedMotion();
  const [switcherOrigin, setSwitcherOrigin] = useState<{
    x: number;
    y: number;
    source: 'top_dots' | 'bottom_menu';
  }>({ x: 28, y: 24, source: 'top_dots' });
  const morphSpring = prefersReducedMotion
    ? { duration: 0.12 }
    : { type: 'spring' as const, stiffness: 420, damping: 36, mass: 0.72 };
  const [isFullscreen, setIsFullscreen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  const macSpring = { type: 'spring' as const, stiffness: 420, damping: 26, mass: 0.7 };
  const macPopover = {
    initial: prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 },
    animate: prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 },
    exit: prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 },
    transition: morphSpring,
  };
  const macPageSpring = { type: 'spring' as const, stiffness: 360, damping: 30, mass: 0.8 };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (openMenu && openMenu !== 'mobile_menu' && headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [openMenu]);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {}
  }

  function chooseMenu(key: NavSectionKey, subTab?: AnalisisSubTab) {
    onSelectSection(key, subTab);
    setOpenMenu(null);
  }

  function chooseSparepartSub(sub: SparepartSubTab) {
    onSelectSection('sparepart');
    onSelectSparepartSubTab?.(sub);
    setOpenMenu(null);
  }

  const activeNav = NAV_ITEMS.find((i) => i.key === activeSection) || NAV_ITEMS[0];
  const secondaryActive = SECONDARY_DESKTOP_KEYS.includes(activeSection);

  const bellActionCount = notifications
    ? notifications.filter((n) => n.tone === 'danger').reduce((acc, n) => acc + n.count, 0)
    : badgeCount + sparepartBadgeCount;
  const totalBadgePill = bellActionCount > 0 ? bellActionCount : badgeCount + sparepartBadgeCount;

    const sparepartTotalBadge =
    sparepartBadgeCount > 0
      ? sparepartBadgeCount
      : Object.values(sparepartSubBadges || {}).reduce((sum, n) => sum + (n || 0), 0);

  function itemBadge(key: NavSectionKey): number {
    if (key === 'spk') return badgeCount;
    if (key === 'sparepart') return sparepartTotalBadge;
    return 0;
  }

  const initials = (userName || 'U').trim().slice(0, 1).toUpperCase();

  function renderDesktopNavItem(item: NavItem) {
    const isActive = activeSection === item.key;
    const count = itemBadge(item.key);
    const hasSub = Boolean(item.analisisSubItems?.length || item.sparepartSubItems?.length);
    const subKey: OpenMenuKey =
      item.key === 'analisis' ? 'analisis' : item.key === 'sparepart' ? 'sparepart' : null;
    const isSubOpen = Boolean(subKey && openMenu === subKey);

    return (
      <div key={item.key} className="relative">
        <motion.button
          type="button"
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.96 }}
          transition={macSpring}
          onClick={() => {
            if (hasSub && subKey) {
              setOpenMenu((prev) => (prev === subKey ? null : subKey));
            } else {
              chooseMenu(item.key);
            }
          }}
          className={`relative flex h-12 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] transition-colors ${
            isActive
              ? 'font-bold text-sky-700 after:absolute after:inset-x-1.5 after:bottom-0 after:h-[2.5px] after:rounded-t-full after:bg-sky-600'
              : 'font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
          }`}
        >
          <span>{tr(item.shortId, item.shortEn)}</span>
          {count > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
              {count > 99 ? '99+' : count}
            </span>
          )}
          {hasSub && (
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className={`h-3.5 w-3.5 opacity-60 transition-transform ${isSubOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </motion.button>

        <AnimatePresence>
          {item.analisisSubItems && isSubOpen && (
            <motion.div
              key="analisis-sub"
                    data-suqma-popup="true"
              style={{ transformOrigin: '28px -18px' }}
              {...macPopover}
              className="absolute left-0 top-full z-40 mt-1 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl backdrop-blur-xl will-change-transform"
            >
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Analisis Maintenance', 'Maintenance Analytics')}
              </p>
              {item.analisisSubItems.map((sub) => {
                const subActive = activeSection === 'analisis' && analisisSubTab === sub.key;
                return (
                  <motion.button
                    key={sub.key}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={macSpring}
                    onClick={() => chooseMenu('analisis', sub.key)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      subActive
                        ? 'bg-sky-50 font-bold text-sky-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{tr(sub.labelId, sub.labelEn)}</span>
                    {subActive && <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />}
                  </motion.button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {item.sparepartSubItems && isSubOpen && (
            <motion.div
              key="sparepart-sub"
                    data-suqma-popup="true"
              style={{ transformOrigin: '28px -18px' }}
              {...macPopover}
              className="absolute left-0 top-full z-40 mt-1 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl backdrop-blur-xl will-change-transform"
            >
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Sparepart & Procurement', 'Spareparts & Procurement')}
              </p>
              {item.sparepartSubItems.filter((sub) => sub.key !== 'PO_DOC' || canAccessPurchaseOrder(userRole, isSystemAdmin)).map((sub) => {
                const subActive = activeSection === 'sparepart' && sparepartSubTab === sub.key;
                const subBadge = sparepartSubBadges?.[sub.key] ?? 0;
                return (
                  <motion.button
                    key={sub.key}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={macSpring}
                    onClick={() => chooseSparepartSub(sub.key)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      subActive
                        ? 'bg-sky-50 font-bold text-sky-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">{tr(sub.labelId, sub.labelEn)}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {subBadge > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                          {subBadge > 99 ? '99+' : subBadge}
                        </span>
                      )}
                      {subActive && <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />}
                    </span>
                  </motion.button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F8F9FA] text-slate-900">
      {/* ODOO-STYLE TOP NAVBAR (LIGHT & DARK MODE READY) */}
      <header
        ref={headerRef}
        className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur"
      >
        <div className="flex h-12 items-center justify-between gap-2 px-3 sm:px-4 lg:px-5">
          {/* LEFT: 9-Dot App Switcher + Brand + Horizontal Desktop Menu */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <div className="relative">
              <motion.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.92 }}
                transition={macSpring}
                aria-label={tr('Buka App Switcher', 'Open App Switcher')}
                aria-expanded={openMenu === 'apps' || openMenu === 'mobile_menu'}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setSwitcherOrigin({
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2,
                    source: 'top_dots',
                  });
                  setOpenMenu((prev) =>
                    prev === 'apps' || prev === 'mobile_menu'
                      ? null
                      : typeof window !== 'undefined' && window.innerWidth < 1024
                        ? 'mobile_menu'
                        : 'apps'
                  );
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  openMenu === 'apps' || openMenu === 'mobile_menu'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                <motion.svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-4 w-4"
                  aria-hidden="true"
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : { rotate: openMenu === 'apps' || openMenu === 'mobile_menu' ? 90 : 0 }
                  }
                  transition={morphSpring}
                >
                  <circle cx="4" cy="4" r="1.7" />
                  <circle cx="10" cy="4" r="1.7" />
                  <circle cx="16" cy="4" r="1.7" />
                  <circle cx="4" cy="10" r="1.7" />
                  <circle cx="10" cy="10" r="1.7" />
                  <circle cx="16" cy="10" r="1.7" />
                  <circle cx="4" cy="16" r="1.7" />
                  <circle cx="10" cy="16" r="1.7" />
                  <circle cx="16" cy="16" r="1.7" />
                </motion.svg>
              </motion.button>

              <AnimatePresence>
                {openMenu === 'apps' && (
                  <motion.div
                    key="apps-panel"
                    data-suqma-popup="true"
                    style={{ transformOrigin: '16px -24px' }}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 }}
                    animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 }}
                    transition={morphSpring}
                    className="absolute left-0 top-full z-50 mt-2 hidden w-[540px] max-w-[92vw] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl backdrop-blur-xl will-change-transform lg:block"
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {tr('SUQMA CMMS — Semua Modul', 'SUQMA CMMS — All Modules')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          PT Summa Makmur Persada · Cable Manufacturing Plant
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenMenu(null)}
                        className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                      >
                        Esc
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {NAV_ITEMS.map((item, idx) => {
                        const isActive = activeSection === item.key;
                        const count = itemBadge(item.key);
                        return (
                          <motion.button
                            key={item.key}
                            type="button"
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                            animate={{
                              opacity: 1,
                              y: 0,
                              transition: prefersReducedMotion
                                ? { duration: 0.1 }
                                : { duration: 0.18, delay: 0.03 + Math.min(idx * 0.015, 0.15), ease: [0.22, 1, 0.36, 1] },
                            }}
                            whileTap={{ scale: 0.96 }}
                            transition={macSpring}
                            onClick={() => chooseMenu(item.key)}
                            className={`group relative flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                              isActive
                                ? 'border-sky-500 bg-sky-50/80 ring-1 ring-sky-500/30'
                                : 'border-slate-200/80 bg-white hover:border-sky-300 hover:bg-slate-50 hover:shadow-md'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span
                                className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                                  isActive ? 'border-sky-600 bg-sky-600 text-white' : item.tileTone
                                }`}
                              >
                                <NavIcon name={item.key} className="h-4 w-4" />
                              </span>
                              {count > 0 && (
                                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  {count > 99 ? '99+' : count}
                                </span>
                              )}
                            </div>
                            <div>
                              <p className={`text-xs font-bold ${isActive ? 'text-sky-900' : 'text-slate-900'}`}>
                                {tr(item.labelId, item.labelEn)}
                              </p>
                              <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500">
                                {tr(item.descId, item.descEn)}
                              </p>
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.96 }}
              transition={macSpring}
              onClick={() => chooseMenu('beranda')}
              className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-slate-50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-xs font-black tracking-tighter text-white shadow-sm">
                SQ
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[13px] font-extrabold tracking-tight text-slate-900">
                  SUQMA CMMS
                </p>
                <p className="truncate text-[10px] font-medium text-sky-700 lg:hidden">
                  {tr(activeNav.labelId, activeNav.labelEn)}
                </p>
              </div>
            </motion.button>

            <span className="mx-1 hidden h-5 w-px bg-slate-200 lg:block" aria-hidden="true" />

            {/* Desktop Horizontal Menu */}
            <nav aria-label={tr('Navigasi Utama', 'Main Navigation')} className="hidden items-center gap-0.5 lg:flex">
              {NAV_ITEMS.filter((i) => PRIMARY_DESKTOP_KEYS.includes(i.key)).map((item) =>
                renderDesktopNavItem(item)
              )}

              <div className="hidden items-center gap-0.5 xl:flex">
                {NAV_ITEMS.filter((i) => SECONDARY_DESKTOP_KEYS.includes(i.key)).map((item) =>
                  renderDesktopNavItem(item)
                )}
              </div>

              <div className="relative xl:hidden">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.96 }}
                  transition={macSpring}
                  onClick={() => setOpenMenu((prev) => (prev === 'more' ? null : 'more'))}
                  className={`relative flex h-12 items-center gap-1 whitespace-nowrap px-2.5 text-[13px] transition-colors ${
                    secondaryActive
                      ? 'font-bold text-sky-700 after:absolute after:inset-x-1.5 after:bottom-0 after:h-[2.5px] after:rounded-t-full after:bg-sky-600'
                      : 'font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <span>
                    {secondaryActive ? tr(activeNav.shortId, activeNav.shortEn) : tr('Lainnya', 'More')}
                  </span>
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 opacity-60" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </motion.button>
                <AnimatePresence>
                  {openMenu === 'more' && (
                    <motion.div
                      key="more-panel"
                    data-suqma-popup="true"
                      style={{ transformOrigin: '28px -18px' }}
                      {...macPopover}
                      className="absolute left-0 top-full z-40 mt-1 w-48 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl backdrop-blur-xl will-change-transform"
                    >
                      {NAV_ITEMS.filter((i) => SECONDARY_DESKTOP_KEYS.includes(i.key)).map((item) => {
                        const isActive = activeSection === item.key;
                        return (
                          <motion.button
                            key={item.key}
                            type="button"
                            whileTap={{ scale: 0.97 }}
                            transition={macSpring}
                            onClick={() => chooseMenu(item.key)}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium ${
                              isActive
                                ? 'bg-sky-50 font-bold text-sky-700'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <NavIcon name={item.key} className="h-3.5 w-3.5" />
                            <span>{tr(item.labelId, item.labelEn)}</span>
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </nav>
          </div>

          {/* RIGHT SYSTRAY: LiveClock + Lang ID/EN + Theme Light/Dark + Fullscreen + Bell + User */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {rightHeaderSlot && (
              <div className="hidden items-center pr-1 2xl:flex">{rightHeaderSlot}</div>
            )}

            {/* Toggle Bahasa ID / EN */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.94 }}
              transition={macSpring}
              onClick={toggleLang}
              title={tr('Ubah bahasa ke English', 'Switch language to Bahasa Indonesia')}
              aria-label={tr('Ganti Bahasa', 'Switch Language')}
              className="flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-extrabold tracking-wide text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
            >
              {lang.toUpperCase()}
            </motion.button>

            {/* Toggle Light Mode / Dark Mode */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.94 }}
              transition={macSpring}
              onClick={toggleTheme}
              title={
                theme === 'dark'
                  ? tr('Aktifkan Light Mode', 'Switch to Light Mode')
                  : tr('Aktifkan Dark Mode', 'Switch to Dark Mode')
              }
              aria-label={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 text-amber-400" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path strokeLinecap="round" d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
                </svg>
              )}
            </motion.button>

            {/* Tombol Fullscreen Desktop */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.94 }}
              transition={macSpring}
              onClick={() => void toggleFullscreen()}
              title={
                isFullscreen
                  ? tr('Keluar Layar Penuh', 'Exit Fullscreen')
                  : tr('Mode Layar Penuh', 'Fullscreen Mode')
              }
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 md:flex"
            >
              {isFullscreen ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 9H4V4M15 9h5V4M9 15H4v5M15 15h5v5" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </svg>
              )}
            </motion.button>

            {/* Lonceng Notifikasi */}
            <div className="relative">
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.94 }}
                transition={macSpring}
                aria-label={tr('Notifikasi', 'Notifications')}
                aria-expanded={openMenu === 'notif'}
                onClick={() => {
                  if (notifications) {
                    setOpenMenu((prev) => (prev === 'notif' ? null : 'notif'));
                  } else {
                    onOpenNotifications();
                  }
                }}
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                  openMenu === 'notif'
                    ? 'border-sky-500 bg-sky-50 text-sky-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z"
                  />
                </svg>
                {totalBadgePill > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {totalBadgePill > 99 ? '99+' : totalBadgePill}
                  </span>
                )}
              </motion.button>

              <AnimatePresence>
                {notifications && openMenu === 'notif' && (
                  <motion.div
                    key="notif-panel"
                    data-suqma-popup="true"
                    style={{ transformOrigin: 'calc(100% - 20px) -22px' }}
                    {...macPopover}
                    className="fixed inset-x-3 top-14 z-50 rounded-2xl border border-slate-200 bg-white shadow-2xl backdrop-blur-xl will-change-transform sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-88"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {tr('Pusat Notifikasi', 'Notification Center')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {totalBadgePill > 0
                            ? tr(
                                `${totalBadgePill} tugas perlu segera ditindaklanjuti`,
                                `${totalBadgePill} tasks require immediate action`
                              )
                            : tr('Tidak ada alarm aktif saat ini', 'No active alerts right now')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenMenu(null)}
                        className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                      >
                        {tr('Tutup', 'Close')}
                      </button>
                    </div>

                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto p-1.5">
                      {notifications.length === 0 ? (
                        <p className="px-3 py-6 text-center text-xs text-slate-500">
                          {tr('Semua antrean SPK & pengadaan aman.', 'All work orders & procurement queues are clear.')}
                        </p>
                      ) : (
                        notifications.map((item) => (
                          <motion.button
                            key={item.id}
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            transition={macSpring}
                            onClick={() => {
                              setOpenMenu(null);
                              item.onClick();
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-sky-50/70"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900">{item.title}</p>
                              {item.subtitle && (
                                <p className="mt-0.5 text-[11px] text-slate-500">{item.subtitle}</p>
                              )}
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold ${
                                item.tone === 'danger'
                                  ? 'bg-rose-100 text-rose-700'
                                  : item.tone === 'warn'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-sky-100 text-sky-700'
                              }`}
                            >
                              {item.count}
                            </span>
                          </motion.button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profil Pengguna + Dropdown */}
            <div className="relative">
              <motion.button
                type="button"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.96 }}
                transition={macSpring}
                aria-label={tr('Menu Pengguna', 'User Menu')}
                aria-expanded={openMenu === 'user'}
                onClick={() => setOpenMenu((prev) => (prev === 'user' ? null : 'user'))}
                className={`flex items-center gap-2 rounded-lg border px-1.5 py-1 transition-colors sm:px-2 ${
                  openMenu === 'user'
                    ? 'border-sky-500 bg-sky-50'
                    : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                }`}
              >
                {userAvatarUrl ? (
                  <img
                    src={userAvatarUrl}
                    alt={userName}
                    className="h-6 w-6 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                  />
                ) : (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[11px] font-bold text-white">
                    {initials}
                  </span>
                )}
                <div className="hidden text-left leading-tight sm:block">
                  <p className="max-w-28 truncate text-xs font-bold text-slate-900">{userName}</p>
                  <p className="max-w-28 truncate text-[10px] font-medium text-slate-500">
                    {getRoleLabel(userRole)}
                  </p>
                </div>
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="hidden h-3.5 w-3.5 text-slate-400 sm:block"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                    clipRule="evenodd"
                  />
                </svg>
              </motion.button>

              <AnimatePresence>
                {openMenu === 'user' && (
                  <motion.div
                    key="user-panel"
                    data-suqma-popup="true"
                    style={{ transformOrigin: 'calc(100% - 24px) -22px' }}
                    {...macPopover}
                    className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl backdrop-blur-xl will-change-transform"
                  >
                    <div className="border-b border-slate-100 px-2.5 py-2">
                      <p className="truncate text-xs font-bold text-slate-900">{userName}</p>
                      <p className="text-[11px] font-medium text-sky-700">{getRoleLabel(userRole)}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">SUQMA CMMS · Cable Plant</p>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        transition={macSpring}
                        onClick={() => chooseMenu('shift')}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <NavIcon name="shift" className="h-3.5 w-3.5 text-sky-600" />
                        <span>{tr('Jadwal Shift Saya', 'My Shift Schedule')}</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        transition={macSpring}
                        onClick={() => chooseMenu('pengaturan')}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <NavIcon name="pengaturan" className="h-3.5 w-3.5 text-slate-500" />
                        <span>{tr('Pengaturan & Kata Sandi', 'Settings & Password')}</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        transition={macSpring}
                        onClick={() => {
                          setOpenMenu(null);
                          onLogout();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3.5 w-3.5" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />
                        </svg>
                        <span>{tr('Keluar', 'Sign Out')}</span>
                      </motion.button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>

      {/* Notif Toast */}
      <AnimatePresence>
        {notifToast && (
          <motion.div
            key="notif-toast"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={macSpring}
            className="w-full px-3 pt-2.5 sm:px-5 lg:px-6"
          >
            <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-950 shadow-sm">
              <span>{notifToast}</span>
              <button
                type="button"
                onClick={onClearNotifToast}
                className="rounded px-2 py-0.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
              >
                {tr('Tutup', 'Close')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MAIN WORKSPACE */}
      <main className="min-h-[calc(100vh-3rem)] w-full overflow-x-clip px-3 py-3 pb-20 sm:px-5 sm:py-4 lg:px-6 lg:pb-6">
        <motion.div
          key={activeSection}
          initial={{ opacity: 0, scale: 0.975, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={macPageSpring}
        >
          {children}
        </motion.div>
      </main>

      {/* MOBILE MENU SHEET */}
      <AnimatePresence>
        {openMenu === 'mobile_menu' && (
          <div
            key="mobile-menu-wrap"
                    data-suqma-popup="true"
            data-origin-expand-skip="true"
            className="fixed inset-0 z-50 flex flex-col lg:hidden"
          >
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              aria-label={tr('Tutup menu modul', 'Close modules menu')}
              onClick={() => setOpenMenu(null)}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            />
            <motion.div
              style={{
                transformOrigin: `${Math.round(switcherOrigin.x)}px ${Math.round(switcherOrigin.y)}px`,
              }}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.08 }}
              transition={morphSpring}
              className="relative z-10 flex h-[100dvh] w-full flex-col overflow-y-auto bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+0.75rem)] shadow-2xl will-change-transform"
            >
              <div className="sticky top-0 z-20 -mx-4 mb-3 flex items-center justify-between border-b border-slate-100 bg-white/95 px-4 pb-3 pt-1 backdrop-blur">
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {tr('Semua Modul SUQMA', 'All SUQMA Modules')}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {userName} · {getRoleLabel(userRole)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600"
                >
                  {tr('Tutup', 'Close')}
                </button>
              </div>

              {/* Quick Preferences Bar in Mobile Sheet */}
              <div className="mb-3 grid grid-cols-2 gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={macSpring}
                  onClick={toggleLang}
                  className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-bold text-slate-800"
                >
                  <span>🌐</span>
                  <span>{lang === 'id' ? 'Bahasa: Indonesia' : 'Language: English'}</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={macSpring}
                  onClick={toggleTheme}
                  className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-bold text-slate-800"
                >
                  <span>{theme === 'dark' ? '☀️' : '🌙'}</span>
                  <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                </motion.button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {NAV_ITEMS.map((item, idx) => {
                  const isActive = activeSection === item.key;
                  const count = itemBadge(item.key);
                  return (
                    <motion.button
                      key={item.key}
                      type="button"
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: prefersReducedMotion
                          ? { duration: 0.1 }
                          : { duration: 0.18, delay: 0.03 + Math.min(idx * 0.015, 0.15), ease: [0.22, 1, 0.36, 1] },
                      }}
                      whileTap={{ scale: 0.95 }}
                      transition={macSpring}
                      onClick={() => chooseMenu(item.key)}
                      className={`relative flex items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left transition-colors ${
                        isActive
                          ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500/25'
                          : 'border-slate-200 bg-white active:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          isActive ? 'border-sky-600 bg-sky-600 text-white' : item.tileTone
                        }`}
                      >
                        <NavIcon name={item.key} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`leading-tight break-words text-xs font-bold ${isActive ? 'text-sky-900' : 'text-slate-900'}`}>
                          {tr(item.labelId, item.labelEn)}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          {tr(item.shortId, item.shortEn)}
                        </p>
                      </div>
                      {count > 0 && (
                        <span className="ml-auto shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tr('Sub-Menu Analisis', 'Analytics Sub-Menu')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {NAV_ITEMS.find((i) => i.key === 'analisis')?.analisisSubItems?.map((sub) => (
                      <motion.button
                        key={sub.key}
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        transition={macSpring}
                        onClick={() => chooseMenu('analisis', sub.key)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                          activeSection === 'analisis' && analisisSubTab === sub.key
                            ? 'border-sky-600 bg-sky-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        {tr(sub.labelId, sub.labelEn)}
                      </motion.button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tr('Sub-Menu Sparepart & Procurement', 'Spareparts & Procurement Sub-Menu')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {NAV_ITEMS.find((i) => i.key === 'sparepart')?.sparepartSubItems?.filter((sub) => sub.key !== 'PO_DOC' || canAccessPurchaseOrder(userRole, isSystemAdmin)).map((sub) => {
                      const subBadge = sparepartSubBadges?.[sub.key] ?? 0;
                      const subActive = activeSection === 'sparepart' && sparepartSubTab === sub.key;
                      return (
                        <motion.button
                          key={sub.key}
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          transition={macSpring}
                          onClick={() => chooseSparepartSub(sub.key)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                            subActive
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span>{tr(sub.labelId, sub.labelEn)}</span>
                          {subBadge > 0 && (
                            <span
                              className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                                subActive ? 'bg-white text-rose-600' : 'bg-rose-600 text-white'
                              }`}
                            >
                              {subBadge > 99 ? '99+' : subBadge}
                            </span>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  transition={macSpring}
                  onClick={() => {
                    setOpenMenu(null);
                    onLogout();
                  }}
                  className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 active:bg-rose-100"
                >
                  {tr(`Keluar dari Akun (${userName})`, `Sign Out (${userName})`)}
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label={tr('Navigasi Mobile', 'Mobile Navigation')}
        className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
      >
        <div className="grid grid-cols-5 items-center">
          {(
            [
              { key: 'beranda', labelId: 'Beranda', labelEn: 'Home' },
              { key: 'spk', labelId: 'SPK', labelEn: 'SPK' },
              { key: 'pm', labelId: 'PM', labelEn: 'PM' },
              { key: 'sparepart', labelId: 'Sparepart', labelEn: 'Parts' },
            ] as const
          ).map((tab) => {
            const isActive = activeSection === tab.key && openMenu !== 'mobile_menu';
            const count = itemBadge(tab.key);
            return (
              <motion.button
                key={tab.key}
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={macSpring}
                onClick={() => chooseMenu(tab.key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-sky-700' : 'text-slate-500 active:text-slate-800'
                }`}
              >
                {isActive && (
                  <span className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-sky-600" />
                )}
                <span className="relative">
                  <NavIcon name={tab.key} className="h-5 w-5" />
                  {count > 0 && (
                    <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white ring-2 ring-white">
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </span>
                <span className={isActive ? 'font-bold' : ''}>{tr(tab.labelId, tab.labelEn)}</span>
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            transition={macSpring}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setSwitcherOrigin({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
                source: 'bottom_menu',
              });
              setOpenMenu((prev) => (prev === 'mobile_menu' ? null : 'mobile_menu'));
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors ${
              openMenu === 'mobile_menu' ||
              !['beranda', 'spk', 'pm', 'sparepart'].includes(activeSection)
                ? 'text-sky-700'
                : 'text-slate-500 active:text-slate-800'
            }`}
          >
            {!['beranda', 'spk', 'pm', 'sparepart'].includes(activeSection) && (
              <span className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-sky-600" />
            )}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>{tr('Menu', 'Menu')}</span>
          </motion.button>
        </div>
      </nav>
    </div>
  );
}
