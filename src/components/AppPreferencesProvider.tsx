'use client';

import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

export type AppTheme = 'light' | 'dark';
export type AppLang = 'id' | 'en';

interface AppPreferencesValue {
  theme: AppTheme;
  lang: AppLang;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
  setLang: (next: AppLang) => void;
  toggleLang: () => void;
  tr: (idText: string, enText: string) => string;
}

const AppPreferencesContext = createContext<AppPreferencesValue>({
  theme: 'light',
  lang: 'id',
  setTheme: () => {},
  toggleTheme: () => {},
  setLang: () => {},
  toggleLang: () => {},
  tr: (idText) => idText,
});

const THEME_STORAGE_KEY = 'suqma_theme';
const LANG_STORAGE_KEY = 'suqma_lang';
const PREFS_EVENT = 'suqma-prefs-change';

let memoryTheme: AppTheme = 'light';
let memoryLang: AppLang = 'id';

function subscribePrefs(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(PREFS_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(PREFS_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

function getThemeSnapshot(): AppTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      memoryTheme = saved;
      return saved;
    }
  } catch {
    // fallback ke memoryTheme
  }
  return memoryTheme;
}

function getThemeServerSnapshot(): AppTheme {
  return 'light';
}

function getLangSnapshot(): AppLang {
  if (typeof window === 'undefined') return 'id';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'id') {
      memoryLang = saved;
      return saved;
    }
  } catch {
    // fallback ke memoryLang
  }
  return memoryLang;
}

function getLangServerSnapshot(): AppLang {
  return 'id';
}

function applyDomPreferences(theme: AppTheme, lang: AppLang) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.lang = lang;
}

export function AppPreferencesProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribePrefs, getThemeSnapshot, getThemeServerSnapshot);
  const lang = useSyncExternalStore(subscribePrefs, getLangSnapshot, getLangServerSnapshot);

  useEffect(() => {
    applyDomPreferences(theme, lang);
  }, [theme, lang]);

  const setTheme = useCallback((next: AppTheme) => {
    memoryTheme = next;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PREFS_EVENT));
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getThemeSnapshot();
    const next: AppTheme = current === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }, [setTheme]);

  const setLang = useCallback((next: AppLang) => {
    memoryLang = next;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PREFS_EVENT));
    }
  }, []);

  const toggleLang = useCallback(() => {
    const current = getLangSnapshot();
    const next: AppLang = current === 'en' ? 'id' : 'en';
    setLang(next);
  }, [setLang]);

  const tr = useCallback(
    (idText: string, enText: string) => (lang === 'en' ? enText : idText),
    [lang]
  );

  const value = useMemo(
    () => ({ theme, lang, setTheme, toggleTheme, setLang, toggleLang, tr }),
    [theme, lang, setTheme, toggleTheme, setLang, toggleLang, tr]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences(): AppPreferencesValue {
  return useContext(AppPreferencesContext);
}
