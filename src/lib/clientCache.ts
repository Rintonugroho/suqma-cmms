'use client';

import { useEffect, useState } from 'react';

const MASTER_CACHE_KEY = 'suqma_cache_master_v1';
const PART_CATS_CACHE_KEY = 'suqma_cache_part_categories_v1';
const DEFAULT_TTL_MS = 2 * 60 * 1000; // 2 menit

interface CacheEntry<T> {
  ts: number;
  data: T;
}

let inflightMasterPromise: Promise<unknown> | null = null;

function readSessionCache<T>(key: string, ttlMs = DEFAULT_TTL_MS): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > ttlMs) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeSessionCache<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    const entry: CacheEntry<T> = { ts: Date.now(), data };
    window.sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Abaikan jika kuota sessionStorage penuh atau mode privat ketat
  }
}

export function invalidateMasterCache(): void {
  inflightMasterPromise = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(MASTER_CACHE_KEY);
    window.sessionStorage.removeItem(PART_CATS_CACHE_KEY);
  } catch {
    // noop
  }
}

export async function fetchMasterCached<T = Record<string, unknown>>(
  forceRefresh = false
): Promise<T> {
  if (!forceRefresh) {
    const cached = readSessionCache<T>(MASTER_CACHE_KEY);
    if (cached) return cached;
    if (inflightMasterPromise) {
      return inflightMasterPromise as Promise<T>;
    }
  }

  const req = fetch('/api/master', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) throw new Error('Gagal memuat master data.');
      const data = (await res.json()) as T;
      writeSessionCache(MASTER_CACHE_KEY, data);
      return data;
    })
    .finally(() => {
      if (inflightMasterPromise === req) {
        inflightMasterPromise = null;
      }
    });

  inflightMasterPromise = req;
  return req;
}

export function getCachedPartCategories<T = unknown>(): T[] | null {
  const cached = readSessionCache<T[]>(PART_CATS_CACHE_KEY);
  return Array.isArray(cached) && cached.length > 0 ? cached : null;
}

export function setCachedPartCategories<T = unknown>(rows: T[]): void {
  if (!Array.isArray(rows) || rows.length === 0) return;
  writeSessionCache(PART_CATS_CACHE_KEY, rows);
}

/**
 * Menunda perubahan nilai pencarian (default 300 ms) agar pengetikan cepat
 * tidak memicu request API beruntun. Saat dikosongkan (''), langsung diperbarui.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const effectiveDelay = typeof value === 'string' && value.trim() === '' ? 0 : delayMs;
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, effectiveDelay);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return typeof value === 'string' && value.trim() === '' ? value : debounced;
}
