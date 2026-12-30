'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  NOTIFICATION_GROUP_LABELS,
  NOTIFICATION_MODULES,
  NOTIFICATION_PRIORITY_CONFIG,
  formatRelativeTime,
  type NotificationGroupKey,
  type NotificationModule,
  type NotificationTab,
} from '@/lib/notificationConfig';
import type { NotificationItemDto, NotificationListResponse } from '@/lib/notificationCenter';

const GROUP_ORDER: NotificationGroupKey[] = ['PRIORITY', 'TODAY', 'YESTERDAY', 'OLDER'];

function CategoryOutlineIcon({ item }: { item: NotificationItemDto }) {
  if (item.priority === 'CRITICAL') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4 2.8 19.5h18.4L12 4Zm0 6v4.2m0 2.8h.01" />
      </svg>
    );
  }
  if (item.module === 'PROCUREMENT') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path strokeLinecap="round" d="M9 4.5h6M9 10h6M9 14h4" />
      </svg>
    );
  }
  if (item.module === 'INVENTORY') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />
      </svg>
    );
  }
  if (item.module === 'SHIFT') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
        <rect x="4" y="5" width="16" height="15" rx="2" />
        <path strokeLinecap="round" d="M8 3v4M16 3v4M4 10h16" />
      </svg>
    );
  }
  if (item.module === 'PM') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
        <rect x="4" y="5" width="16" height="15" rx="2" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 3v4M16 3v4M4 10h16m-9.5 4.2 1.8 1.8 3.5-3.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.3 5.3a1.5 1.5 0 0 0 2.1 2.1l5.3-5.3a4 4 0 0 0 5.4-5.4l-2 2-2.1-2.1 2-2Z" />
    </svg>
  );
}

export default function NotificationCenterDrawer({
  open,
  onClose,
  data,
  loading,
  refreshing,
  error,
  stale,
  activeTab,
  activeModule,
  onChangeTab,
  onChangeModule,
  onRefresh,
  onLoadMore,
  onShowAllHistory,
  onMarkRead,
  onMarkAllRead,
  onOpenItem,
  onAssignPic,
  bellReturnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  data: NotificationListResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  stale: boolean;
  activeTab: NotificationTab;
  activeModule: NotificationModule;
  onChangeTab: (tab: NotificationTab) => void;
  onChangeModule: (mod: NotificationModule) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onShowAllHistory: () => void;
  onMarkRead: (item: NotificationItemDto) => void;
  onMarkAllRead: () => void;
  onOpenItem: (item: NotificationItemDto) => void;
  onAssignPic: (item: NotificationItemDto) => void;
  bellReturnFocusRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { lang } = useAppPreferences();
  const tr = (id: string, en: string) => (lang === 'en' ? en : id);

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [desktopFilterOpen, setDesktopFilterOpen] = useState(false);
  const [pullDist, setPullDist] = useState(0);
  const touchStartYRef = useRef<number | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  // Focus management + restore focus ke tombol lonceng saat ditutup
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const t = window.setTimeout(() => {
        panelRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      bellReturnFocusRef?.current?.focus();
    }
    return undefined;
  }, [open, bellReturnFocusRef]);

  // Escape key handler
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileFilterOpen) {
          setMobileFilterOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mobileFilterOpen, onClose]);

  const groupedItems = useMemo(() => {
    const items = data?.items ?? [];
    const map: Record<NotificationGroupKey, NotificationItemDto[]> = {
      PRIORITY: [],
      TODAY: [],
      YESTERDAY: [],
      OLDER: [],
    };
    for (const it of items) {
      const k = it.group_key in map ? it.group_key : 'OLDER';
      map[k].push(it);
    }
    return GROUP_ORDER.filter((k) => map[k].length > 0).map((k) => ({
      key: k,
      items: map[k],
    }));
  }, [data]);

  const unreadCount = data?.counts.unread ?? 0;
  const actionCount = data?.counts.actionRequired ?? 0;

  // Touch pull-to-refresh ringan untuk Mobile / Android APK
  function handleTouchStart(e: React.TouchEvent) {
    if (scrollBodyRef.current && scrollBodyRef.current.scrollTop <= 0) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      touchStartYRef.current = null;
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (touchStartYRef.current === null) return;
    const dy = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
    if (dy > 0) {
      setPullDist(Math.min(72, Math.round(dy * 0.45)));
    }
  }

  function handleTouchEnd() {
    if (pullDist >= 48 && !refreshing) {
      onRefresh();
    }
    setPullDist(0);
    touchStartYRef.current = null;
  }

  if (!open) return null;

  const tabs: Array<{ key: NotificationTab; labelId: string; labelEn: string; count?: number }> = [
    { key: 'all', labelId: 'Semua', labelEn: 'All' },
    { key: 'unread', labelId: 'Belum dibaca', labelEn: 'Unread', count: unreadCount },
    { key: 'action', labelId: 'Perlu tindakan', labelEn: 'Action required', count: actionCount },
  ];

  const renderEmptyState = () => {
    if (activeTab === 'unread') {
      return {
        title: tr('Semua notifikasi sudah dibaca', 'All caught up'),
        desc: tr('Tidak ada notifikasi baru yang belum dibaca saat ini.', 'You have no unread notifications right now.'),
      };
    }
    if (activeTab === 'action') {
      return {
        title: tr('Tidak ada tindakan tertunda', 'No pending actions'),
        desc: tr('Seluruh pekerjaan prioritas dan persetujuan Anda sudah tertangani.', 'All priority work items and approvals have been handled.'),
      };
    }
    return {
      title: tr('Tidak ada notifikasi', 'No notifications'),
      desc: tr('Belum ada pembaruan pada kategori dan peran Anda saat ini.', 'There are no updates for your current filter and role.'),
    };
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <style>{`@keyframes notifDrawerSlideIn { from { transform: translateX(100%); opacity: 0.92; } to { transform: translateX(0); opacity: 1; } } @media (prefers-reduced-motion: reduce) { .suqma-notif-slide { animation: none !important; } }`}</style>
      {/* Transparent overlay (Desktop only, clicking closes drawer without shifting page) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="hidden bg-slate-900/20 backdrop-blur-[1px] transition-opacity duration-200 motion-reduce:transition-none md:fixed md:inset-0 md:block"
      />

      {/* Drawer Panel (Full-screen on Mobile, Right-Side Drawer 480px below header on Desktop) */}
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Pusat Notifikasi', 'Notification Center')}
        data-header-popover="true"
        onMouseDown={(e) => e.stopPropagation()}
        className="suqma-notif-slide relative z-10 flex h-full w-full flex-col bg-white text-[#0F172A] outline-none animate-[notifDrawerSlideIn_220ms_cubic-bezier(0.16,1,0.3,1)] dark:bg-slate-900 dark:text-slate-100 md:fixed md:top-14 md:right-0 md:bottom-0 md:h-auto md:w-[500px] lg:w-[520px] md:border-l md:border-[#E2E8F0] md:shadow-[-12px_0_32px_rgba(15,23,42,0.10)] dark:md:border-slate-800"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* =============================================================== */}
        {/* STICKY HEADER — DESKTOP & MOBILE                                */}
        {/* =============================================================== */}
        <div className="shrink-0 border-b border-[#E2E8F0] bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Desktop Header */}
          <div className="hidden items-center justify-between gap-2 px-5 pt-4 pb-3 md:flex">
            <div className="flex min-w-0 items-center gap-2">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="h-5 w-5 shrink-0 text-[#0284C7] dark:text-sky-400"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z" />
              </svg>
              <h2 className="shrink-0 whitespace-nowrap text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-[#0F172A] dark:text-slate-50 lg:text-[20px]">
                {tr('Pusat Notifikasi', 'Notification Center')}
              </h2>
              {unreadCount > 0 && (
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-[11.5px] font-bold text-[#0284C7] dark:bg-sky-950/70 dark:text-sky-300">
                  {unreadCount} {tr('baru', 'new')}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={unreadCount === 0 || refreshing}
                onClick={onMarkAllRead}
                className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12.5px] font-semibold text-[#0284C7] transition hover:bg-sky-50 hover:text-[#0369A1] disabled:opacity-40 dark:text-sky-400 dark:hover:bg-slate-800"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m3.5 10.5 3.2 3.2L13 7.4M9.5 13.7l1.2 1.2L17 8.5" />
                </svg>
                <span>{tr('Tandai semua dibaca', 'Mark all read')}</span>
              </button>

              <button
                type="button"
                onClick={() => setDesktopFilterOpen((v) => !v)}
                aria-label={tr('Filter modul', 'Filter module')}
                aria-expanded={desktopFilterOpen}
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  desktopFilterOpen || activeModule !== 'ALL'
                    ? 'bg-sky-50 text-[#0284C7] dark:bg-sky-950/60 dark:text-sky-300'
                    : 'text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 5h14l-5.2 6v4.5l-3.6-1.8V11L3 5Z" />
                </svg>
                {activeModule !== 'ALL' && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#0284C7]" />
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label={tr('Tutup Pusat Notifikasi', 'Close Notification Center')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] transition hover:bg-slate-100 hover:text-[#0F172A] dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                  <path strokeLinecap="round" d="M5 5l10 10M15 5 5 15" />
                </svg>
              </button>
            </div>
          </div>

          {/* Mobile Header (sesuai referensi mobile: Back + SQ Logo + Title + Filter) */}
          <div className="px-3 pt-2.5 pb-2 md:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={tr('Kembali', 'Back')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#0F172A] active:bg-slate-100 dark:text-slate-100"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 6l-6 6 6 6" />
                  </svg>
                </button>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-[12px] font-black text-white">
                  SQ
                </span>
                <h2 className="truncate text-[20px] font-extrabold leading-tight tracking-[-0.02em] text-[#0F172A] dark:text-slate-50">
                  {tr('Pusat Notifikasi', 'Notifications')}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setMobileFilterOpen(true)}
                aria-label={tr('Filter notifikasi', 'Filter notifications')}
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#0F172A] active:bg-slate-100 dark:text-slate-100"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 5h16l-6 7v5.5l-4-2V12L4 5Z" />
                </svg>
                {activeModule !== 'ALL' && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#0284C7]" />
                )}
              </button>
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-1 text-[12px] font-bold text-[#0284C7] dark:bg-sky-950/70 dark:text-sky-300">
                {unreadCount} {tr('baru', 'new')}
              </span>
              <button
                type="button"
                disabled={unreadCount === 0 || refreshing}
                onClick={onMarkAllRead}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[13px] font-semibold text-[#0284C7] disabled:opacity-40 dark:text-sky-400"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m3.5 10.5 3.2 3.2L13 7.4M9.5 13.7l1.2 1.2L17 8.5" />
                </svg>
                <span>{tr('Tandai semua dibaca', 'Mark all read')}</span>
              </button>
            </div>
          </div>

          {/* 3 Tabs: Semua | Belum dibaca | Perlu tindakan */}
          <div className="flex items-center gap-1 px-4 md:px-5" role="tablist" aria-label={tr('Filter status notifikasi', 'Notification status tabs')}>
            {tabs.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => onChangeTab(t.key)}
                  className={`relative flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-2 text-[13px] transition-colors md:flex-initial md:px-3.5 ${
                    active
                      ? 'font-bold text-[#0284C7] dark:text-sky-400'
                      : 'font-medium text-[#64748B] hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="truncate">{tr(t.labelId, t.labelEn)}</span>
                  {typeof t.count === 'number' && t.count > 0 && t.key === 'action' && (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[11px] font-bold text-[#B45309] dark:bg-amber-900/60 dark:text-amber-200">
                      {t.count > 99 ? '99+' : t.count}
                    </span>
                  )}
                  {active && (
                    <span className="absolute right-1 bottom-0 left-1 h-[2.5px] rounded-full bg-[#0284C7] dark:bg-sky-400" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Desktop Module Filter Chips (when opened or active) */}
          {(desktopFilterOpen || activeModule !== 'ALL') && (
            <div className="hidden flex-wrap items-center gap-1.5 border-t border-[#F1F5F9] bg-[#F8FAFC] px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60 md:flex">
              {NOTIFICATION_MODULES.map((m) => {
                const selected = activeModule === m.key;
                const cnt = data?.moduleCounts?.[m.key] ?? 0;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => onChangeModule(m.key)}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition ${
                      selected
                        ? 'border-[#0284C7] bg-[#0284C7] text-white'
                        : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#0284C7] hover:text-[#0369A1] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {tr(m.labelId, m.labelEn)}
                    {cnt > 0 && m.key !== 'ALL' ? ` (${cnt})` : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* =============================================================== */}
        {/* SCROLLABLE BODY (WITH PULL-TO-REFRESH, STALE/ERROR, SKELETON)   */}
        {/* =============================================================== */}
        <div
          ref={scrollBodyRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="min-h-0 flex-1 overflow-y-auto bg-[#F8FAFC]/60 dark:bg-slate-950/40"
        >
          {/* Pull-to-refresh indicator */}
          {(pullDist > 8 || refreshing) && (
            <div className="flex items-center justify-center py-2 text-[12px] font-semibold text-[#0284C7]">
              {refreshing
                ? tr('Memperbarui notifikasi...', 'Refreshing notifications...')
                : pullDist >= 48
                  ? tr('Lepas untuk memuat ulang', 'Release to refresh')
                  : tr('Tarik untuk menyegarkan', 'Pull to refresh')}
            </div>
          )}

          {/* Stale / Connection Issue Banner (preserves last valid data) */}
          {(stale || error) && (
            <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              <span className="min-w-0 flex-1 font-medium">
                {error || tr('Koneksi bermasalah. Menampilkan data notifikasi valid terakhir.', 'Connection issue. Showing last valid notifications.')}
              </span>
              <button
                type="button"
                disabled={refreshing}
                onClick={onRefresh}
                className="min-h-[34px] shrink-0 rounded-lg border border-amber-400 bg-white px-2.5 text-[12px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                {refreshing ? tr('Memuat...', 'Retrying...') : tr('Coba lagi', 'Retry')}
              </button>
            </div>
          )}

          {/* Notice bila migrasi tabel notifikasi belum dijalankan */}
          {data?.migrationRequired && (
            <div className="border-b border-sky-200 bg-sky-50/80 px-4 py-2 text-[11.5px] text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
              {tr(
                'Mode pratinjau langsung: jalankan migrasi SQL notification_events & notification_recipients setelah disetujui untuk sinkronisasi status baca antarperangkat.',
                'Live preview mode: run SQL migration after approval to persist cross-device read status.'
              )}
            </div>
          )}

          {/* Loading Skeleton */}
          {loading && !data ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-slate-800" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                      <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/80" />
                      <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : groupedItems.length === 0 ? (
            /* Empty State */
            (() => {
              const empty = renderEmptyState();
              return (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[#64748B] dark:bg-slate-800 dark:text-slate-400">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z" />
                    </svg>
                  </span>
                  <p className="mt-3 text-[14px] font-bold text-[#0F172A] dark:text-slate-100">
                    {empty.title}
                  </p>
                  <p className="mt-1 max-w-[280px] text-[13px] text-[#64748B] dark:text-slate-400">
                    {empty.desc}
                  </p>
                  {activeModule !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => onChangeModule('ALL')}
                      className="mt-4 min-h-[40px] rounded-xl border border-[#CBD5E1] bg-white px-4 text-[13px] font-semibold text-[#0284C7] hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {tr('Tampilkan Semua Modul', 'Show All Modules')}
                    </button>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="pb-4">
              {groupedItems.map((group) => {
                const isPrioritySection = group.key === 'PRIORITY';
                return (
                  <div key={group.key} className="pt-3.5">
                    <div className="px-4 pb-2 md:px-5">
                      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-400">
                        {tr(
                          NOTIFICATION_GROUP_LABELS[group.key].id,
                          NOTIFICATION_GROUP_LABELS[group.key].en
                        )}
                      </span>
                    </div>

                    {isPrioritySection ? (
                      <div className="space-y-2.5 px-4 md:px-5">
                        {group.items.map((item) => {
                          const canAssign = Boolean(item.metadata?.can_assign_pic);
                          return (
                            <div
                              key={item.id_event}
                              className="rounded-xl border border-rose-200/80 border-l-[3.5px] border-l-[#E11D48] bg-[#FFF1F2] p-3.5 shadow-2xs dark:border-rose-900/70 dark:border-l-rose-500 dark:bg-rose-950/35"
                            >
                              <div className="flex items-start gap-3">
                                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100/90 text-[#E11D48] dark:bg-rose-900/60 dark:text-rose-300">
                                  <CategoryOutlineIcon item={item} />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-[14px] font-bold leading-snug text-[#0F172A] dark:text-slate-50">
                                        {item.title}
                                      </p>
                                      {item.status_badge && (
                                        <span className="inline-flex items-center rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#BE123C] dark:bg-rose-900/70 dark:text-rose-200">
                                          {item.status_badge}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                                      <span className="whitespace-nowrap text-[11.5px] font-medium text-[#64748B] dark:text-slate-400">
                                        {formatRelativeTime(item.event_at, lang)}
                                      </span>
                                      {!item.is_read && !item.resolved_at && (
                                        <span
                                          className="h-2 w-2 rounded-full bg-[#0284C7]"
                                          title={tr('Belum dibaca', 'Unread')}
                                        />
                                      )}
                                    </div>
                                  </div>

                                  {item.reference_label && (
                                    <p className="mt-0.5 text-[12px] font-medium text-[#64748B] dark:text-slate-300">
                                      {item.reference_label}
                                    </p>
                                  )}

                                  {item.body && (
                                    <p className="mt-1 text-[13px] leading-snug text-[#0F172A] dark:text-slate-200">
                                      {item.body}
                                    </p>
                                  )}

                                  <div className="mt-3 flex flex-wrap items-center gap-2">
                                    {canAssign ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!item.is_read) onMarkRead(item);
                                            onAssignPic(item);
                                          }}
                                          className="min-h-[40px] rounded-lg bg-[#0284C7] px-3.5 text-[13px] font-semibold text-white shadow-xs transition hover:bg-[#0369A1] md:min-h-[34px]"
                                        >
                                          {tr('Tugaskan PIC', 'Assign PIC')}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!item.is_read) onMarkRead(item);
                                            onOpenItem(item);
                                          }}
                                          className="min-h-[40px] rounded-lg px-3 text-[13px] font-semibold text-[#0284C7] transition hover:bg-rose-100/60 dark:text-sky-400 md:min-h-[34px]"
                                        >
                                          {tr('Detail SPK', 'SPK Detail')}
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!item.is_read) onMarkRead(item);
                                          onOpenItem(item);
                                        }}
                                        className="min-h-[40px] rounded-lg bg-[#0284C7] px-3.5 text-[13px] font-semibold text-white shadow-xs transition hover:bg-[#0369A1] md:min-h-[34px]"
                                      >
                                        {item.metadata?.primary_action_label || tr('Detail SPK', 'View Detail')}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0] bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                        {group.items.map((item) => {
                          const pStyle = NOTIFICATION_PRIORITY_CONFIG[item.priority] || NOTIFICATION_PRIORITY_CONFIG.INFORMATION;
                          const canAssign = Boolean(item.metadata?.can_assign_pic);
                          return (
                            <div
                              key={item.id_event}
                              className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/60 md:px-5"
                            >
                              <span
                                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${pStyle.iconBoxCls}`}
                              >
                                <CategoryOutlineIcon item={item} />
                              </span>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!item.is_read) onMarkRead(item);
                                      onOpenItem(item);
                                    }}
                                    className="min-w-0 text-left"
                                  >
                                    <p className="text-[14px] font-bold leading-snug text-[#0F172A] hover:text-[#0284C7] dark:text-slate-100">
                                      {item.title}
                                    </p>
                                  </button>

                                  <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                                    <span className="whitespace-nowrap text-[11.5px] font-medium text-[#64748B] dark:text-slate-400">
                                      {formatRelativeTime(item.event_at, lang)}
                                    </span>
                                    {!item.is_read && !item.resolved_at && (
                                      <span
                                        className="h-2 w-2 rounded-full bg-[#0284C7]"
                                        title={tr('Belum dibaca', 'Unread')}
                                      />
                                    )}
                                  </div>
                                </div>

                                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    {item.reference_label && (
                                      <p className="truncate text-[12px] font-medium text-[#64748B] dark:text-slate-400">
                                        {item.reference_label}
                                      </p>
                                    )}
                                    {item.body && item.body !== item.reference_label && (
                                      <p className="mt-0.5 line-clamp-2 text-[13px] text-[#475569] dark:text-slate-300">
                                        {item.body}
                                      </p>
                                    )}
                                  </div>

                                  {/* Contextual Action Button */}
                                  {(item.action_required || item.metadata?.primary_action_label) && (
                                    <div className="mt-1.5 flex shrink-0 items-center gap-1.5 sm:mt-0">
                                      {canAssign ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!item.is_read) onMarkRead(item);
                                            onAssignPic(item);
                                          }}
                                          className="min-h-[38px] rounded-lg border border-[#0284C7] bg-white px-3 text-[13px] font-semibold text-[#0284C7] transition hover:bg-sky-50 dark:border-sky-500 dark:bg-slate-900 dark:text-sky-400 md:min-h-[32px]"
                                        >
                                          {tr('Tugaskan PIC', 'Assign PIC')}
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!item.is_read) onMarkRead(item);
                                            onOpenItem(item);
                                          }}
                                          className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-[13px] font-semibold text-[#0284C7] transition hover:border-[#0284C7] hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-400 md:min-h-[32px]"
                                        >
                                          {item.metadata?.primary_action_label || tr('Buka', 'Open')}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Pagination Load More */}
              {data?.pagination.hasMore && (
                <div className="px-4 pt-4 md:px-5">
                  <button
                    type="button"
                    disabled={loading || refreshing}
                    onClick={onLoadMore}
                    className="min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#0284C7] transition hover:bg-sky-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-400"
                  >
                    {loading || refreshing
                      ? tr('Memuat...', 'Loading...')
                      : tr(
                          `Muat lebih banyak (${data.items.length} / ${data.pagination.total})`,
                          `Load more (${data.items.length} / ${data.pagination.total})`
                        )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* =============================================================== */}
        {/* STICKY FOOTER (DESKTOP)                                         */}
        {/* =============================================================== */}
        <div className="hidden shrink-0 border-t border-[#E2E8F0] bg-white px-5 py-3 text-center dark:border-slate-800 dark:bg-slate-900 md:block">
          <button
            type="button"
            onClick={onShowAllHistory}
            className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#0284C7] transition hover:text-[#0369A1] dark:text-sky-400"
          >
            <span>{tr('Lihat semua notifikasi', 'View all notifications')}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* MOBILE FILTER BOTTOM SHEET                                        */}
      {/* ================================================================= */}
      {mobileFilterOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end bg-slate-900/50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={tr('Filter Modul Notifikasi', 'Filter Notification Modules')}
          onClick={() => setMobileFilterOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
            style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-extrabold text-[#0F172A] dark:text-slate-50">
                {tr('Filter Kategori Modul', 'Filter by Module')}
              </h3>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748B]"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {NOTIFICATION_MODULES.map((m) => {
                const selected = activeModule === m.key;
                const cnt = data?.moduleCounts?.[m.key] ?? 0;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      onChangeModule(m.key);
                      setMobileFilterOpen(false);
                    }}
                    className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-3.5 text-[13.5px] font-semibold ${
                      selected
                        ? 'border-[#0284C7] bg-sky-50 text-[#0369A1] dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                        : 'border-[#E2E8F0] bg-white text-[#0F172A] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <span>{tr(m.labelId, m.labelEn)}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold text-[#475569] dark:bg-slate-700 dark:text-slate-200">
                      {cnt}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
