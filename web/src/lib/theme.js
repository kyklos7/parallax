import { storageGet, storageSet } from './storage.js';

export const THEMES = [
  { id: 'sync', label: 'Sync with computer' },
  { id: 'light', label: 'Light' },
  { id: 'ash', label: 'Ash' },
  { id: 'dark', label: 'Dark' },
  { id: 'onyx', label: 'Onyx' },
];

const KEY = 'parallax_theme';

export function resolveTheme(id) {
  if (id === 'sync') {
    try {
      return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
    } catch {
      return 'dark';
    }
  }
  return THEMES.some((t) => t.id === id) ? id : 'dark';
}

export function loadTheme() {
  const saved = storageGet('theme');
  return THEMES.some((t) => t.id === saved) ? saved : 'dark';
}

export function applyTheme(id) {
  const theme = THEMES.some((t) => t.id === id) ? id : 'dark';
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolveTheme(theme);
  storageSet('theme', theme);
  return theme;
}

export const MESSAGE_DISPLAY_KEY = 'parallax_message_display';

export function loadMessageDisplay() {
  return storageGet('message_display') === 'compact' ? 'compact' : 'cozy';
}

export function saveMessageDisplay(value) {
  storageSet('message_display', value === 'compact' ? 'compact' : 'cozy');
}
