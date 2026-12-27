export const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'ash', label: 'Ash' },
  { id: 'dark', label: 'Dark' },
  { id: 'onyx', label: 'Onyx' },
];

const KEY = 'parallax_theme';

export function loadTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    return THEMES.some((t) => t.id === saved) ? saved : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(id) {
  const theme = THEMES.some((t) => t.id === id) ? id : 'dark';
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* ignore */
  }
  return theme;
}

export const MESSAGE_DISPLAY_KEY = 'parallax_message_display';

export function loadMessageDisplay() {
  try {
    return localStorage.getItem(MESSAGE_DISPLAY_KEY) === 'compact' ? 'compact' : 'cozy';
  } catch {
    return 'cozy';
  }
}

export function saveMessageDisplay(value) {
  try {
    localStorage.setItem(MESSAGE_DISPLAY_KEY, value === 'compact' ? 'compact' : 'cozy');
  } catch {
    /* ignore */
  }
}
