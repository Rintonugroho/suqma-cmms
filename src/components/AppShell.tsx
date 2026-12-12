'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { getRoleLabel } from '@/lib/roles';
import type { SparepartSubTab } from '@/components/SparepartModule';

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
  label: string;
  analisisSubItems?: Array<{ key: AnalisisSubTab; label: string }>;
  sparepartSubItems?: Array<{ key: SparepartSubTab; label: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'beranda', label: 'Beranda' },
  {
    key: 'analisis',
    label: 'Analisis Maintenance',
    analisisSubItems: [
      { key: 'AVAILABILITY', label: 'Availability' },
      { key: 'SPK', label: 'SPK' },
      { key: 'PM', label: 'PM' },
    ],
  },
  { key: 'spk', label: 'Manajemen SPK' },
  { key: 'pm', label: 'Preventive Maintenance' },
  { key: 'shift', label: 'Jadwal Shift' },
  {
    key: 'sparepart',
    label: 'Sparepart & Procurement',
    sparepartSubItems: [
      { key: 'KATALOG', label: 'Katalog & Stok' },
      { key: 'TRANSAKSI', label: 'Masuk / Keluar' },
      { key: 'PR', label: 'Purchase Request (PP)' },
      { key: 'PO', label: 'Monitoring PO' },
      { key: 'OPNAME', label: 'Stock Opname' },
    ],
  },
  { key: 'mesin', label: 'Data Mesin' },
  { key: 'master', label: 'Master Data' },
  { key: 'laporan', label: 'Laporan' },
  { key: 'pengaturan', label: 'Pengaturan' },
];

function NavIcon({ name, active }: { name: NavSectionKey; active: boolean }) {
  const cls = `h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-sky-200/80'}`;
  switch (name) {
    case 'beranda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
        </svg>
      );
    case 'analisis':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 19h18M5 15l4.5-5 4 3.5L19 7" />
          <circle cx="5" cy="15" r="1.2" fill="currentColor" />
          <circle cx="9.5" cy="10" r="1.2" fill="currentColor" />
          <circle cx="13.5" cy="13.5" r="1.2" fill="currentColor" />
          <circle cx="19" cy="7" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'spk':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.3 2.3-2.8-2.8 2.3-2.3Z"
          />
        </svg>
      );
    case 'pm':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
      );
    case 'shift':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
        </svg>
      );
    case 'sparepart':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 8.5 12 14l9-5.5M12 14v7" />
        </svg>
      );
    case 'mesin':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20V9l6 3V9l6 3V5h6v15H3Z" />
          <path strokeLinecap="round" d="M7 16h2M12 16h2M17 16h1" />
        </svg>
      );
    case 'master':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 3 8l9 5 9-5-9-5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 13l9 5 9-5M3 18l9 5 9-5" />
        </svg>
      );
    case 'laporan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v6h6M8 17v-3M12 17v-5M16 17v-2" />
        </svg>
      );
    case 'pengaturan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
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
  badgeCount: number;
  sparepartBadgeCount?: number;
  notifications?: AppNotificationItem[];
  notifToast: string | null;
  onClearNotifToast: () => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
  rightHeaderSlot?: ReactNode;
  children: ReactNode;
}

export default function AppShell({
  activeSection,
  analisisSubTab,
  sparepartSubTab = 'KATALOG',
  onSelectSection,
  onSelectSparepartSubTab,
  userName,
  userRole,
  badgeCount,
  sparepartBadgeCount = 0,
  notifications,
  notifToast,
  onClearNotifToast,
  onOpenNotifications,
  onLogout,
  rightHeaderSlot,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [analisisExpanded, setAnalisisExpanded] = useState(false);
  const [sparepartExpanded, setSparepartExpanded] = useState(false);

  function chooseMenu(key: NavSectionKey, subTab?: AnalisisSubTab) {
    if (key === 'analisis') setAnalisisExpanded(true);
    if (key === 'sparepart') setSparepartExpanded(true);
    onSelectSection(key, subTab);
    setDrawerOpen(false);
  }

  function chooseSparepartSub(sub: SparepartSubTab) {
    setSparepartExpanded(true);
    onSelectSection('sparepart');
    onSelectSparepartSubTab?.(sub);
    setDrawerOpen(false);
  }

  const sidebarContent = (
    <nav aria-label="Menu Utama" className="flex flex-col gap-1 px-2.5 py-3 text-sm">
      {NAV_ITEMS.map((item) => {
        const isActive = activeSection === item.key;
        const hasAnalisisSub = Boolean(item.analisisSubItems?.length);
        const hasSparepartSub = Boolean(item.sparepartSubItems?.length);
        const hasSub = hasAnalisisSub || hasSparepartSub;
        const expanded = hasAnalisisSub
          ? analisisExpanded
          : hasSparepartSub
            ? sparepartExpanded
            : false;

        function toggleSub() {
          if (hasAnalisisSub) setAnalisisExpanded((prev) => !prev);
          if (hasSparepartSub) setSparepartExpanded((prev) => !prev);
        }

        return (
          <div key={item.key}>
            <div
              className={`flex w-full items-center rounded-lg transition ${
                isActive
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-sky-100/90 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (hasSub) {
                    if (isActive) {
                      toggleSub();
                    } else {
                      if (hasAnalisisSub) {
                        setAnalisisExpanded(true);
                        onSelectSection('analisis', analisisSubTab);
                      } else if (hasSparepartSub) {
                        setSparepartExpanded(true);
                        onSelectSection('sparepart');
                      }
                      setDrawerOpen(false);
                    }
                  } else {
                    chooseMenu(item.key);
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left font-medium"
              >
                <NavIcon name={item.key} active={isActive} />
                <span className="truncate">{item.label}</span>
              </button>

              {item.key === 'spk' && badgeCount > 0 && (
                <span className="mr-2.5 shrink-0 rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
                  {badgeCount}
                </span>
              )}

              {hasSub && (
                <button
                  type="button"
                  aria-label={`${expanded ? 'Tutup' : 'Buka'} submenu ${item.label}`}
                  aria-expanded={expanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSub();
                  }}
                  className={`mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
                    isActive
                      ? 'text-white hover:bg-sky-500/70'
                      : 'text-sky-200 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              )}
            </div>

            {hasAnalisisSub && expanded && (
              <div className="mt-1 ml-6 flex flex-col gap-1 border-l border-slate-700 pl-2.5">
                {item.analisisSubItems!.map((sub) => {
                  const subActive = activeSection === 'analisis' && analisisSubTab === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => chooseMenu('analisis', sub.key)}
                      className={`rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        subActive
                          ? 'bg-sky-600/90 text-white'
                          : 'text-sky-200/80 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            )}

            {hasSparepartSub && expanded && (
              <div className="mt-1 ml-6 flex flex-col gap-1 border-l border-slate-700 pl-2.5">
                {item.sparepartSubItems!.map((sub) => {
                  const subActive = activeSection === 'sparepart' && sparepartSubTab === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => chooseSparepartSub(sub.key)}
                      className={`rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        subActive
                          ? 'bg-sky-600/90 text-white'
                          : 'text-sky-200/80 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white shadow-sm">
        <div className="flex min-h-14 items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-white hover:bg-slate-800 lg:hidden"
            >
              <span className="text-base leading-none">☰</span>
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white">
              <NavIcon name="pengaturan" active={true} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold tracking-wide text-white sm:text-sm">
                SUQMA CMMS — MAINTENANCE CONTROL
              </p>
              <p className="truncate text-[11px] text-sky-200/80">
                Cable Manufacturing Plant
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {rightHeaderSlot}
            <div className="relative">
              <button
                type="button"
                aria-label="Notifikasi & Antrean Tugas"
                aria-expanded={notifMenuOpen}
                onClick={() => {
                  if (notifications) {
                    setNotifMenuOpen((prev) => !prev);
                  } else {
                    onOpenNotifications();
                  }
                }}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-sky-100 hover:bg-slate-800"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z"
                  />
                </svg>
                {badgeCount + sparepartBadgeCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {badgeCount + sparepartBadgeCount > 99 ? '99+' : badgeCount + sparepartBadgeCount}
                  </span>
                )}
              </button>

              {notifMenuOpen && notifications && (
                <>
                  <button
                    type="button"
                    aria-label="Tutup panel notifikasi"
                    onClick={() => setNotifMenuOpen(false)}
                    className="fixed inset-0 z-40 cursor-default"
                  />
                  <div className="fixed right-3 top-14 z-50 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:absolute sm:right-0 sm:top-11 sm:w-80">
                    <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                      <div>
                        <p className="text-xs font-bold text-slate-900">Notifikasi &amp; Antrean Tugas</p>
                        <p className="text-[10px] text-slate-500">{getRoleLabel(userRole)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNotifMenuOpen(false)}
                        className="rounded px-1.5 py-0.5 text-xs font-bold text-slate-500 hover:bg-slate-200"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="px-3.5 py-6 text-center text-xs text-slate-500">
                          Tidak ada antrean yang membutuhkan tindakan saat ini.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifMenuOpen(false);
                              n.onClick();
                            }}
                            className="flex w-full items-start justify-between gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-sky-50"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                              {n.subtitle && (
                                <p className="mt-0.5 text-[11px] text-slate-500">{n.subtitle}</p>
                              )}
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                n.tone === 'danger'
                                  ? 'bg-rose-100 text-rose-700'
                                  : n.tone === 'warn'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {n.count}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="hidden items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 sm:flex">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                {userName.slice(0, 1).toUpperCase()}
              </div>
              <div className="leading-tight">
                <p className="max-w-32 truncate text-xs font-semibold text-white">{userName}</p>
                <p className="text-[10px] text-sky-300">{getRoleLabel(userRole)}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-rose-600 hover:border-rose-600 hover:text-white"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      {notifToast && (
        <div className="mt-2 w-full px-3 sm:px-5">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-950 shadow-sm">
            <span>{notifToast}</span>
            <button
              type="button"
              onClick={onClearNotifToast}
              className="rounded px-2 py-0.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-slate-950/60"
          />
          <aside className="relative z-10 flex h-full w-64 max-w-[82vw] flex-col overflow-y-auto bg-slate-900 text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div>
                <p className="text-xs font-bold text-white">{userName}</p>
                <p className="text-[11px] text-sky-300">{getRoleLabel(userRole)}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-md bg-slate-800 px-2 py-1 text-xs font-bold text-sky-100"
              >
                ✕
              </button>
            </div>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-h-[calc(100vh-3.5rem)] w-full overflow-x-clip">
        <aside className="hidden w-64 shrink-0 border-r border-slate-800 bg-slate-900 text-white lg:block">
          <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto">
            {sidebarContent}
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-x-clip p-3 sm:p-5 lg:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
