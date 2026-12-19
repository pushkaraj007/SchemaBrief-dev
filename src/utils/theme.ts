import { useCallback, useEffect, useState } from 'react';

const THEME_STORAGE_KEY = 'schemabrief-theme';

export type ThemePreference = 'light' | 'dark' | 'system';

function resolveIsDark(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export function useEditorialTheme() {
  const [preference, setPreference] = useState<ThemePreference>(() => readStoredThemePreference());
  const [dark, setDark] = useState<boolean>(() => resolveIsDark(readStoredThemePreference()));

  useEffect(() => {
    const apply = (isDark: boolean) => {
      const root = document.documentElement;
      root.classList.add('theme-transition');
      root.classList.toggle('dark', isDark);
      setDark(isDark);
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#111211' : '#0F766E');
      }
      window.setTimeout(() => {
        root.classList.remove('theme-transition');
      }, 220);
    };

    apply(resolveIsDark(preference));

    try {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Ignore storage errors
    }

    if (preference !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [preference]);

  const toggleTheme = useCallback(() => {
    setPreference((prev) => (resolveIsDark(prev) ? 'light' : 'dark'));
  }, []);

  const setThemePreference = useCallback((next: ThemePreference) => {
    setPreference(next);
  }, []);

  return { dark, preference, toggleTheme, setThemePreference };
}
