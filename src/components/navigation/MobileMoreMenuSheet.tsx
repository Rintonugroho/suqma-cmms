'use client';

import Image from 'next/image';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { getRoleLabel } from '@/lib/roles';
import {
  matchesMenuSearch,
  type MoreBadgeTone,
  type MoreMenuGroupConfig,
  type MoreMenuIconKey,
  type MoreMenuItemConfig,
  type MoreMenuTone,
} from '@/lib/navigationMenu';
import type { SparepartSubTab } from '@/components/SparepartModule';
import type { AnalisisSubTab, MesinSubTab, NavSectionKey } from '@/components/AppShell';

function MenuOutlineIcon({ name }: { name: MoreMenuIconKey }) {
  const cls = 'h-[19px] w-[19px] shrink-0';
  switch (name) {
    case 'box':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
        </svg>
      );
    case 'arrowLeftRight':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 16 3 12l4-4M3 12h18M17 8l4 4-4 4" />
        </svg>
      );
    case 'layers':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
        </svg>
      );
    case 'clipboardList':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <rect x="5" y="4" width="14" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5h6M9 10h6M9 14h4M9 17.5h2" />
        </svg>
      );
    case 'shoppingCart':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h2l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.4-1L21 8H7" />
          <circle cx="9.5" cy="19.5" r="1.3" />
          <circle cx="17.5" cy="19.5" r="1.3" />
        </svg>
      );
    case 'fileText':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      );
    case 'chartColumn':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M7 16v-5m5 5V7m5 9v-3" />
        </svg>
      );
    case 'calendarCheck':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 2v4M16 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
      );
    case 'factory':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20h18M5 20V9l5 3V9l5 3V5h4v15" />
        </svg>
      );
    case 'fileChart':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 17v-3m3 3v-5m3 5v-2" />
        </svg>
      );
    case 'database':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 5.5v6.5c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V5.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12v6.5c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V12" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
  }
}

function getIconBoxClass(tone: MoreMenuTone): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'amber':
      return 'bg-amber-50 text-[#D97706] dark:bg-amber-950/60 dark:text-amber-300';
    case 'indigo':
      return 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300';
    default:
      return 'bg-sky-50 text-[#0284C7] dark:bg-sky-950/60 dark:text-sky-300';
  }
}

function getBadgeClass(tone: MoreBadgeTone): string {
  switch (tone) {
    case 'red':
      return 'bg-rose-100 text-[#E11D48] dark:bg-rose-950/70 dark:text-rose-300';
    case 'amber':
      return 'bg-amber-100 text-[#B45309] dark:bg-amber-950/70 dark:text-amber-300';
    default:
      return 'bg-sky-100 text-[#0284C7] dark:bg-sky-950/70 dark:text-sky-300';
  }
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SQ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default function MobileMoreMenuSheet({
  open,
  onClose,
  groups,
  activeSection,
  analisisSubTab,
  sparepartSubTab,
  mesinSubTab,
  userName,
  userFullName,
  userRole,
  userAvatarUrl,
  onSelectSection,
  onSelectSparepart,
  onSelectMesin,
  onLogout,
  returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  groups: MoreMenuGroupConfig[];
  activeSection: NavSectionKey;
  analisisSubTab: AnalisisSubTab;
  sparepartSubTab: SparepartSubTab;
  mesinSubTab: MesinSubTab;
  userName: string;
  userFullName?: string;
  userRole: string;
  userAvatarUrl?: string | null;
  onSelectSection: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onSelectSparepart: (sub: SparepartSubTab) => void;
  onSelectMesin: (sub: MesinSubTab) => void;
  onLogout: () => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { tr } = useAppPreferences();
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const swipeEligibleRef = useRef(false);
  const wasOpenRef = useRef(false);

  // Lock background scrolling & restore exact scroll position
  useEffect(() => {
    if (!open) return;
    const savedScrollY = window.scrollY;
    const bodyStyle = document.body.style;
    const prevOverflow = bodyStyle.overflow;
    const prevPosition = bodyStyle.position;
    const prevTop = bodyStyle.top;
    const prevWidth = bodyStyle.width;

    bodyStyle.overflow = 'hidden';
    bodyStyle.position = 'fixed';
    bodyStyle.top = `-${savedScrollY}px`;
    bodyStyle.width = '100%';

    return () => {
      bodyStyle.overflow = prevOverflow;
      bodyStyle.position = prevPosition;
      bodyStyle.top = prevTop;
      bodyStyle.width = prevWidth;
      window.scrollTo(0, savedScrollY);
    };
  }, [open]);

  // Reset transient state & focus management + restore focus on close
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const t = window.setTimeout(() => {
        setSearchQuery('');
        setLogoutConfirmOpen(false);
        setDragOffsetY(0);
        setIsDragging(false);
        setExpandedIds({
          analisis: activeSection === 'analisis',
          mesin: activeSection === 'mesin',
        });
        sheetRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(t);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }
    return undefined;
  }, [open, activeSection, returnFocusRef]);

  // Escape keyboard handler
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (logoutConfirmOpen) {
        setLogoutConfirmOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, logoutConfirmOpen, onClose]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      return groups.map((g) => ({
        ...g,
        items: g.items.map((item) => ({ item, matchedSubIds: [] as string[] })),
      }));
    }

    return groups
      .map((g) => {
        const matchedItems = g.items
          .map((item) => {
            const res = matchesMenuSearch(item, q);
            return res.matchedItem ? { item, matchedSubIds: res.matchedSubIds } : null;
          })
          .filter((x): x is { item: MoreMenuItemConfig; matchedSubIds: string[] } => x !== null);

        return { ...g, items: matchedItems };
      })
      .filter((g) => g.items.length > 0);
  }, [groups, searchQuery]);

  // Swipe down to close — ONLY active when scroll list is at scrollTop <= 0
  function handleTouchStart(e: React.TouchEvent) {
    if (logoutConfirmOpen) return;
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    const target = e.target as HTMLElement | null;
    const isInHeader = Boolean(target?.closest('[data-more-sheet-header="true"]'));
    if (isInHeader || scrollTop <= 0) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
      swipeEligibleRef.current = true;
    } else {
      touchStartYRef.current = null;
      swipeEligibleRef.current = false;
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (!swipeEligibleRef.current || touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? 0;
    const dy = currentY - touchStartYRef.current;
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    if (dy > 6 && scrollTop <= 0) {
      setIsDragging(true);
      setDragOffsetY(Math.min(260, dy));
    } else if (dy <= 0) {
      setIsDragging(false);
      setDragOffsetY(0);
    }
  }

  function handleTouchEnd() {
    if (isDragging && dragOffsetY >= 92) {
      setIsDragging(false);
      setDragOffsetY(0);
      touchStartYRef.current = null;
      swipeEligibleRef.current = false;
      onClose();
      return;
    }
    setIsDragging(false);
    setDragOffsetY(0);
    touchStartYRef.current = null;
    swipeEligibleRef.current = false;
  }

  function isItemActive(item: MoreMenuItemConfig): boolean {
    if (item.action.kind === 'sparepart') {
      return activeSection === 'sparepart' && sparepartSubTab === item.action.sub;
    }
    if (item.action.kind === 'mesin') {
      return activeSection === 'mesin';
    }
    return activeSection === item.action.section;
  }

  function handleActivateItem(item: MoreMenuItemConfig) {
    if (item.subItems && item.subItems.length > 0) {
      setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
      return;
    }
    if (item.action.kind === 'sparepart') {
      onSelectSparepart(item.action.sub);
      return;
    }
    if (item.action.kind === 'mesin') {
      onSelectMesin(item.action.sub);
      return;
    }
    onSelectSection(item.action.section, item.action.analisisSub);
  }

  if (!open) return null;

  const displayName = (userFullName && userFullName.trim()) || userName;
  const initials = computeInitials(displayName);
  const hasSearch = searchQuery.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:hidden"
      role="presentation"
    >
      <style>{`
        @keyframes suqmaMoreSheetSlideUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        @keyframes suqmaMoreFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .suqma-more-sheet-anim,
          .suqma-more-backdrop-anim {
            animation: none !important;
            transition: none !important;
          }
        }
      `}</style>

      {/* Transparent Navy Backdrop Overlay (bottom nav sits behind at z-30) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="suqma-more-backdrop-anim fixed inset-0 bg-[#0F172A]/55 backdrop-blur-[1px] animate-[suqmaMoreFadeIn_200ms_ease-out]"
      />

      {/* Bottom Sheet Panel */}
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Menu Lainnya', 'More Modules')}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
          transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
        }}
        className="suqma-more-sheet-anim relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[24px] bg-white text-[#0F172A] shadow-[0_-12px_36px_rgba(15,23,42,0.18)] outline-none animate-[suqmaMoreSheetSlideUp_220ms_cubic-bezier(0.16,1,0.3,1)] dark:bg-slate-900 dark:text-slate-100"
      >
        {/* Sticky Top Header & Search Bar */}
        <div
          data-more-sheet-header="true"
          className="shrink-0 bg-white px-4 pt-2.5 pb-3 dark:bg-slate-900 sm:px-5"
        >
          {/* Drag Handle */}
          <div className="mb-2.5 flex justify-center">
            <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          {/* Header Row */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[20px] font-extrabold leading-tight tracking-[-0.02em] text-[#0F172A] dark:text-slate-50">
              {tr('Menu Lainnya', 'More Modules')}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Tutup Menu Lainnya', 'Close More Modules')}
              className="flex h-11 w-11 -mr-1.5 items-center justify-center rounded-xl text-[#475569] transition hover:bg-slate-100 active:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                <path strokeLinecap="round" d="M5 5l10 10M15 5 5 15" />
              </svg>
            </button>
          </div>

          {/* Search Input (44px height, 16px text to avoid iOS zoom) */}
          <div className="relative mt-2.5">
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="6" />
              <path strokeLinecap="round" d="m13.5 13.5 3.5 3.5" />
            </svg>
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr('Cari menu', 'Search menu')}
              aria-label={tr('Cari menu', 'Search menu')}
              className="h-[44px] w-full rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] pl-10 pr-10 text-[16px] font-normal text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0284C7] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:bg-slate-800"
            />
            {hasSearch && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={tr('Hapus pencarian', 'Clear search')}
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-slate-200/70 dark:hover:bg-slate-700"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                  <path strokeLinecap="round" d="M6 6l8 8M14 6l-8 8" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Internal Vertical Scrolling Content */}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-[#F1F5F9] dark:border-slate-800"
        >
          {filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[#64748B] dark:bg-slate-800 dark:text-slate-400">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-6 w-6">
                  <circle cx="11" cy="11" r="7" />
                  <path strokeLinecap="round" d="m16.5 16.5 4 4" />
                </svg>
              </span>
              <p className="mt-3 text-[14px] font-bold text-[#0F172A] dark:text-slate-100">
                {tr('Menu tidak ditemukan', 'No menu found')}
              </p>
              <p className="mt-1 text-[13px] text-[#64748B] dark:text-slate-400">
                {tr('Coba kata kunci lain seperti PP, PO, Stok, Shift, atau Laporan.', 'Try another keyword such as PR, PO, Stock, Shift, or Report.')}
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-4 text-[13px] font-semibold text-[#0284C7] dark:border-slate-700 dark:bg-slate-800 dark:text-sky-400"
              >
                {tr('Hapus Pencarian', 'Clear Search')}
              </button>
            </div>
          ) : (
            <div className="pb-2">
              {filteredGroups.map((group) => (
                <section key={group.id} className="pt-3.5" aria-label={tr(group.titleId, group.titleEn)}>
                  <h3 className="px-4 pb-1.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-400 sm:px-5">
                    {tr(group.titleId, group.titleEn)}
                  </h3>

                  <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {group.items.map(({ item, matchedSubIds }) => {
                      const active = isItemActive(item);
                      const hasSubs = Boolean(item.subItems && item.subItems.length > 0);
                      const isExpanded =
                        hasSubs && (Boolean(expandedIds[item.id]) || matchedSubIds.length > 0);

                      return (
                        <div key={item.id}>
                          <button
                            type="button"
                            aria-expanded={hasSubs ? isExpanded : undefined}
                            onClick={() => handleActivateItem(item)}
                            className={`flex min-h-[54px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-slate-100/90 dark:active:bg-slate-800/80 sm:px-5 ${
                              active
                                ? 'bg-sky-50/55 dark:bg-sky-950/30'
                                : 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            {/* 36x36 Tinted Icon Container */}
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${getIconBoxClass(item.iconTone)}`}
                            >
                              <MenuOutlineIcon name={item.icon} />
                            </span>

                            {/* Full Label (never truncated, allows up to 2 lines) */}
                            <span
                              className={`min-w-0 flex-1 break-words text-[14px] font-semibold leading-snug ${
                                active
                                  ? 'text-[#0284C7] dark:text-sky-400'
                                  : 'text-[#0F172A] dark:text-slate-100'
                              }`}
                            >
                              {tr(item.labelId, item.labelEn)}
                            </span>

                            {/* Dynamic Badge (> 0 only, 99+ cap) */}
                            {item.badgeCount > 0 && (
                              <span
                                className={`inline-flex h-[22px] min-w-[24px] shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-bold tabular-nums ${getBadgeClass(item.badgeTone)}`}
                              >
                                {item.badgeCount > 99 ? '99+' : item.badgeCount}
                              </span>
                            )}

                            {/* Chevron */}
                            <svg
                              viewBox="0 0 20 20"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className={`h-4 w-4 shrink-0 text-[#94A3B8] transition-transform duration-200 ${
                                isExpanded ? 'rotate-90 text-[#0284C7]' : ''
                              }`}
                              aria-hidden="true"
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
                            </svg>
                          </button>

                          {/* Expandable Submenu Rows (Analisis & Equipment/QR) */}
                          {isExpanded && item.subItems && (
                            <div className="divide-y divide-[#E2E8F0]/70 border-t border-[#F1F5F9] bg-[#F8FAFC] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                              {item.subItems.map((sub) => {
                                const subActive =
                                  (sub.action.kind === 'analisis' &&
                                    activeSection === 'analisis' &&
                                    analisisSubTab === sub.action.sub) ||
                                  (sub.action.kind === 'mesin' &&
                                    activeSection === 'mesin' &&
                                    mesinSubTab === sub.action.sub);

                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    onClick={() => {
                                      if (sub.action.kind === 'analisis') {
                                        onSelectSection('analisis', sub.action.sub);
                                      } else {
                                        onSelectMesin(sub.action.sub);
                                      }
                                    }}
                                    className="flex min-h-[46px] w-full items-center justify-between gap-2 pl-[52px] pr-4 py-2 text-left transition-colors active:bg-slate-100 dark:active:bg-slate-800 sm:pr-5"
                                  >
                                    <span className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        aria-hidden="true"
                                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                          subActive ? 'bg-[#0284C7] dark:bg-sky-400' : 'bg-slate-400 dark:bg-slate-500'
                                        }`}
                                      />
                                      <span
                                        className={`text-[13.5px] leading-snug ${
                                          subActive
                                            ? 'font-bold text-[#0284C7] dark:text-sky-400'
                                            : 'font-medium text-[#334155] dark:text-slate-300'
                                        }`}
                                      >
                                        {tr(sub.labelId, sub.labelEn)}
                                      </span>
                                    </span>
                                    <svg
                                      viewBox="0 0 20 20"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.9"
                                      className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]"
                                      aria-hidden="true"
                                    >
                                      <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
                                    </svg>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* User Profile Card & Logout Button */}
          <div className="mt-2 border-t border-[#E2E8F0] bg-white px-4 pt-4 pb-3 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
            <button
              type="button"
              onClick={() => onSelectSection('pengaturan')}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800/70"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sky-100 text-[13px] font-extrabold text-[#0284C7] dark:bg-sky-900/60 dark:text-sky-200">
                {userAvatarUrl ? (
                  <Image
                    src={userAvatarUrl}
                    alt={displayName}
                    width={44}
                    height={44}
                    unoptimized
                    className="h-11 w-11 object-cover"
                  />
                ) : (
                  initials
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[14px] font-bold leading-snug text-[#0F172A] dark:text-slate-50">
                  {displayName}
                </span>
                <span className="block text-[12px] font-medium text-[#64748B] dark:text-slate-400">
                  {getRoleLabel(userRole)}
                </span>
              </span>
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="h-4 w-4 shrink-0 text-[#94A3B8]"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[12px] border border-rose-300 bg-white px-4 text-[14px] font-semibold text-[#E11D48] transition-colors hover:bg-rose-50 active:bg-rose-100/70 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-[18px] w-[18px]" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M11 12h10m0 0-3-3m3 3-3 3" />
              </svg>
              <span>{tr('Keluar dari akun', 'Sign out')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Custom Confirmation Dialog (No Browser Native confirm) */}
      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-[1px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="suqma-logout-title"
          aria-describedby="suqma-logout-desc"
          onClick={() => setLogoutConfirmOpen(false)}
        >
          <div
            className="w-full max-w-[340px] rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#E11D48] dark:bg-rose-950/60 dark:text-rose-300">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M11 12h10m0 0-3-3m3 3-3 3" />
                </svg>
              </span>
              <div>
                <h3 id="suqma-logout-title" className="text-[16px] font-extrabold text-[#0F172A] dark:text-slate-50">
                  {tr('Keluar dari akun?', 'Sign out?')}
                </h3>
                <p id="suqma-logout-desc" className="mt-1 text-[13px] text-[#64748B] dark:text-slate-400">
                  {tr('Anda akan keluar dari SUQMA CMMS.', 'You will be signed out of SUQMA CMMS.')}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#0F172A] transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  onClose();
                  onLogout();
                }}
                className="min-h-[44px] rounded-xl bg-[#E11D48] text-[13px] font-semibold text-white transition hover:bg-rose-700"
              >
                {tr('Keluar', 'Sign out')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
