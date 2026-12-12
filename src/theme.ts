// Theme chosen on the Settings page. Saved in this browser (localStorage), so each device
// can look different. index.html applies it before the page draws, so there's no flash.
import { useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';
export type Accent = 'jade' | 'ocean' | 'plum' | 'amber';
export interface Theme {
  mode: ThemeMode;
  accent: Accent;
}

export const THEME_KEY = 'lej-theme';
export const DEFAULT_THEME: Theme = { mode: 'system', accent: 'jade' };

/** Light and dark versions of each accent, for the swatches on the Settings page. */
export const ACCENTS: { id: Accent; label: string; light: string; dark: string }[] = [
  { id: 'jade', label: 'Jade', light: '#1e7a5a', dark: '#4fbf95' },
  { id: 'ocean', label: 'Ocean', light: '#2557a7', dark: '#7aa7f0' },
  { id: 'plum', label: 'Plum', light: '#7a3e8f', dark: '#c79ae0' },
  { id: 'amber', label: 'Amber', light: '#94570f', dark: '#e3a25a' },
];

export function loadTheme(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(THEME_KEY) ?? '{}');
    return {
      mode: ['system', 'light', 'dark'].includes(t.mode) ? t.mode : DEFAULT_THEME.mode,
      accent: ACCENTS.some((a) => a.id === t.accent) ? t.accent : DEFAULT_THEME.accent,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t.mode === 'system') delete root.dataset.theme;
  else root.dataset.theme = t.mode;
  if (t.accent === 'jade') delete root.dataset.accent;
  else root.dataset.accent = t.accent;
}

export function saveTheme(t: Theme) {
  applyTheme(t);
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(t));
  } catch {
    // Private windows can refuse storage; the theme still applies until the page closes.
  }
}

/** Whether the page is showing dark colors right now (follows the device in System mode). */
export function useIsDark(mode: ThemeMode) {
  const query = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const [deviceDark, setDeviceDark] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = (e: MediaQueryListEvent) => setDeviceDark(e.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query]);
  return mode === 'dark' || (mode === 'system' && deviceDark);
}
