'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationItemDto, NotificationListResponse } from '@/lib/notificationCenter';
import type { NotificationModule, NotificationTab } from '@/lib/notificationConfig';

const POLL_INTERVAL_MS = 60_000;
const PAGE_SIZE = 20;

export function useNotificationCenter(enabled: boolean) {
  const [data, setData] = useState<NotificationListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [activeTab, setActiveTab] = useState<NotificationTab>('all');
  const [activeModule, setActiveModule] = useState<NotificationModule>('ALL');
  const [page, setPage] = useState(1);

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const pageRef = useRef(1);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  const fetchNotifications = useCallback(
    async (opts?: {
      tab?: NotificationTab;
      mod?: NotificationModule;
      targetPage?: number;
      append?: boolean;
      silent?: boolean;
      preserveUpToPage?: number;
    }) => {
      if (!enabled) return;

      const tab = opts?.tab ?? activeTab;
      const mod = opts?.mod ?? activeModule;
      const targetPage = opts?.targetPage ?? 1;
      const append = Boolean(opts?.append);
      const silent = Boolean(opts?.silent);
      const preserveUpToPage = Math.max(1, opts?.preserveUpToPage ?? 1);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++seqRef.current;

      if (!silent) {
        if (hasLoadedOnceRef.current) setRefreshing(true);
        else setLoading(true);
      }

      try {
        if (!append && preserveUpToPage > 1) {
          const pages = Array.from({ length: preserveUpToPage }, (_, i) => i + 1);
          const responses = await Promise.all(
            pages.map(async (p) => {
              const qs = new URLSearchParams({
                tab,
                module: mod,
                page: String(p),
                pageSize: String(PAGE_SIZE),
              });
              const res = await fetch('/api/notifications?' + qs.toString(), {
                signal: controller.signal,
                cache: 'no-store',
              });
              const json = await res.json();
              if (!res.ok) {
                throw new Error(json?.error || 'Gagal memuat notifikasi terbaru.');
              }
              return json as NotificationListResponse;
            })
          );
          if (controller.signal.aborted || seq !== seqRef.current) return;

          const seen = new Set<string>();
          const mergedItems: NotificationItemDto[] = [];
          for (const resp of responses) {
            for (const it of resp.items) {
              if (!seen.has(it.id_event)) {
                seen.add(it.id_event);
                mergedItems.push(it);
              }
            }
          }
          const lastPayload = responses[responses.length - 1];
          hasLoadedOnceRef.current = true;
          setError(null);
          setStale(false);
          setPage(lastPayload.pagination.page);
          setData({ ...lastPayload, items: mergedItems });
          return;
        }

        const qs = new URLSearchParams({
          tab,
          module: mod,
          page: String(targetPage),
          pageSize: String(PAGE_SIZE),
        });
        const res = await fetch('/api/notifications?' + qs.toString(), {
          signal: controller.signal,
          cache: 'no-store',
        });
        const json = await res.json();
        if (controller.signal.aborted || seq !== seqRef.current) return;

        if (!res.ok) {
          throw new Error(json?.error || 'Gagal memuat notifikasi terbaru.');
        }

        const payload = json as NotificationListResponse;
        hasLoadedOnceRef.current = true;
        setError(null);
        setStale(false);
        setPage(payload.pagination.page);

        setData((prev) => {
          if (append && prev) {
            const seen = new Set(prev.items.map((i) => i.id_event));
            const merged = [...prev.items, ...payload.items.filter((i) => !seen.has(i.id_event))];
            return { ...payload, items: merged };
          }
          return payload;
        });
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        // Pertahankan data & badge valid terakhir — JANGAN reset unreadCount jadi 0!
        setStale(true);
        setError(
          err instanceof Error
            ? err.message
            : 'Koneksi bermasalah. Menampilkan data notifikasi valid terakhir.'
        );
      } finally {
        if (!controller.signal.aborted && seq === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [enabled, activeTab, activeModule]
  );

  // Muat awal & saat tab / modul berubah
  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => {
      void fetchNotifications({ tab: activeTab, mod: activeModule, targetPage: 1, append: false });
    }, 0);
    return () => {
      window.clearTimeout(t);
      abortRef.current?.abort();
    };
  }, [enabled, activeTab, activeModule, fetchNotifications]);

  // Smart polling (60s saat terlihat) + sinkronisasi saat kembali aktif / online / event app
  useEffect(() => {
    if (!enabled) return;

    let lastQuietAt = 0;
    const refreshQuiet = (force = false) => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastQuietAt < 12000) return;
      lastQuietAt = now;
      void fetchNotifications({
        tab: activeTab,
        mod: activeModule,
        targetPage: 1,
        append: false,
        silent: true,
        preserveUpToPage: pageRef.current,
      });
    };

    const timer = window.setInterval(() => refreshQuiet(false), POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshQuiet(false);
    };
    const onFocusOrOnline = () => refreshQuiet(false);
    const onCustomRefresh = () => refreshQuiet(true);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);
    window.addEventListener('suqma:refresh-notifications', onCustomRefresh);
    window.addEventListener('suqma:refresh-badge', onCustomRefresh);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      window.removeEventListener('suqma:refresh-notifications', onCustomRefresh);
      window.removeEventListener('suqma:refresh-badge', onCustomRefresh);
    };
  }, [enabled, activeTab, activeModule, fetchNotifications]);

  const handleChangeTab = useCallback((nextTab: NotificationTab) => {
    setActiveTab(nextTab);
    setPage(1);
  }, []);

  const handleChangeModule = useCallback((nextMod: NotificationModule) => {
    setActiveModule(nextMod);
    setPage(1);
  }, []);

  const handleRefresh = useCallback(() => {
    void fetchNotifications({ tab: activeTab, mod: activeModule, targetPage: 1, append: false });
  }, [activeTab, activeModule, fetchNotifications]);

  const handleLoadMore = useCallback(() => {
    if (!data?.pagination.hasMore || loading || refreshing) return;
    void fetchNotifications({
      tab: activeTab,
      mod: activeModule,
      targetPage: page + 1,
      append: true,
    });
  }, [data, loading, refreshing, activeTab, activeModule, page, fetchNotifications]);

  const handleShowAllHistory = useCallback(() => {
    setActiveTab('all');
    setActiveModule('ALL');
    void fetchNotifications({ tab: 'all', mod: 'ALL', targetPage: 1, append: false });
  }, [fetchNotifications]);

  const handleMarkRead = useCallback((item: NotificationItemDto) => {
    if (item.is_read) return;
    const nowIso = new Date().toISOString();

    // Optimistic update: tandai dibaca tanpa mengubah action_required / status dokumen
    setData((prev) => {
      if (!prev) return prev;
      const target = prev.items.find((it) => it.id_event === item.id_event);
      const shouldDecrementUnread = target
        ? !target.is_read && !target.resolved_at
        : !item.is_read && !item.resolved_at;
      const nextItems = prev.items.map((it) =>
        it.id_event === item.id_event ? { ...it, is_read: true, read_at: nowIso } : it
      );
      const filteredItems =
        activeTab === 'unread'
          ? nextItems.filter((it) => !it.is_read && !it.resolved_at)
          : nextItems;
      return {
        ...prev,
        counts: {
          ...prev.counts,
          unread: shouldDecrementUnread
            ? Math.max(0, prev.counts.unread - 1)
            : prev.counts.unread,
        },
        items: filteredItems,
      };
    });

    fetch('/api/notifications/read', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_event: item.id_event }),
    }).catch(() => {
      // Abaikan jika sedang offline; akan tersinkronisasi di refresh berikutnya
    });
  }, [activeTab]);

  const handleMarkAllRead = useCallback(() => {
    const nowIso = new Date().toISOString();
    setData((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.map((it) => ({
        ...it,
        is_read: true,
        read_at: it.read_at || nowIso,
      }));
      return {
        ...prev,
        counts: { ...prev.counts, unread: 0 },
        items: activeTab === 'unread' ? [] : nextItems,
      };
    });

    fetch('/api/notifications/read', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mark_all: true }),
    })
      .then(() => {
        void fetchNotifications({
          tab: activeTab,
          mod: activeModule,
          targetPage: 1,
          append: false,
          silent: true,
        });
      })
      .catch(() => {});
  }, [activeTab, activeModule, fetchNotifications]);

  return {
    data,
    loading,
    refreshing,
    error,
    stale,
    activeTab,
    activeModule,
    unreadCount: data?.counts.unread,
    actionRequiredCount: data?.counts.actionRequired ?? 0,
    setActiveTab: handleChangeTab,
    setActiveModule: handleChangeModule,
    refresh: handleRefresh,
    loadMore: handleLoadMore,
    showAllHistory: handleShowAllHistory,
    markRead: handleMarkRead,
    markAllRead: handleMarkAllRead,
  };
}
