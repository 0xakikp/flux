import { useEffect, useState } from 'react';
import { isTauri } from './api';

// Appearance is stored apart from the workspace layout so that resetting the layout keeps it.
export type Theme = 'system' | 'obsidian' | 'graphite' | 'light';
export const themes: { id: Theme; name: string; note: string }[] = [
  { id: 'system', name: 'System', note: 'Obsidian or Light, following macOS' },
  { id: 'obsidian', name: 'Obsidian', note: 'True black' },
  { id: 'graphite', name: 'Graphite', note: 'Neutral dark' },
  { id: 'light', name: 'Light', note: 'Paper white' },
];
export const themeKey = 'flux.theme';
const legacyThemeKeys = ['kelex.theme'];

export function storedTheme(read: (key: string) => string | null = (k) => localStorage.getItem(k)): Theme {
  for (const key of [themeKey, ...legacyThemeKeys]) {
    const value = read(key);
    if (value && themes.some((t) => t.id === value)) return value as Theme;
  }
  return 'system';
}
const media = () => window.matchMedia('(prefers-color-scheme: light)');
export const resolveTheme = (theme: Theme, prefersLight: boolean) =>
  theme === 'system' ? (prefersLight ? 'light' : 'obsidian') : theme;

export function applyTheme(theme: Theme) {
  const resolved = resolveTheme(theme, media().matches);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#000000');
  // Native window parts (traffic lights, menus, scrollbars outside the page) follow the theme too.
  if (isTauri)
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(resolved === 'light' ? 'light' : 'dark'))
      .catch(() => undefined);
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => storedTheme());
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      /* storage can be full or blocked: the choice still applies to this session */
    }
    if (theme !== 'system') return;
    const query = media();
    const follow = () => applyTheme('system');
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, [theme]);
  return [theme, setTheme] as const;
}
