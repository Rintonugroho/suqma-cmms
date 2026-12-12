'use client';

import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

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

function applyDomPreferences(theme: AppTheme, lang: AppLang) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.lang = lang;
}

export function AppPreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>('light');
  const [lang, setLangState] = useState<AppLang>('id');

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      const savedLang = localStorage.getItem(LANG_STORAGE_KEY);
      const initialTheme: AppTheme = savedTheme === 'dark' ? 'dark' : 'light';
      const initialLang: AppLang = savedLang === 'en' ? 'en' : 'id';
      setThemeState(initialTheme);
      setLangState(initialLang);
      applyDomPreferences(initialTheme, initialLang);
    } catch {
      applyDomPreferences('light', 'id');
    }
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AppTheme = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = next;
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return next;
    });
  }, []);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLang = prev === 'en' ? 'id' : 'en';
      try {
        localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch {}
      if (typeof document !== 'undefined') {
        document.documentElement.lang = next;
      }
      return next;
    });
  }, []);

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
