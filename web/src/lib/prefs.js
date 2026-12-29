import { storageGet, storageSetJson } from './storage.js';

// Appearance, accessibility and advanced preferences (persisted in localStorage).

export const FONT_STACKS = [
  { id: 'inter', label: 'Inter (default)', stack: "'Inter', 'Noto Sans', 'Helvetica Neue', Helvetica, Arial, 'Noto Color Emoji', sans-serif" },
  { id: 'system', label: 'System UI', stack: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Color Emoji', sans-serif" },
  { id: 'mono', label: 'JetBrains Mono', stack: "'JetBrains Mono', 'Source Code Pro', Consolas, 'Andale Mono', 'Noto Color Emoji', monospace" },
  { id: 'georgia', label: 'Georgia (serif)', stack: "Georgia, 'Times New Roman', Times, 'Noto Color Emoji', serif" },
  { id: 'verdana', label: 'Verdana', stack: "Verdana, Geneva, Tahoma, 'Noto Color Emoji', sans-serif" },
  { id: 'trebuchet', label: 'Trebuchet MS', stack: "'Trebuchet MS', 'Lucida Grande', Tahoma, 'Noto Color Emoji', sans-serif" },
];

export const DENSITIES = [
  { id: 'compact', label: 'Compact', hint: 'Tighter rows and messages — more on screen.' },
  { id: 'default', label: 'Default', hint: 'The standard spacing.' },
  { id: 'spacious', label: 'Spacious', hint: 'Roomier rows and messages.' },
];

export const THEME_PRESETS = [
  {
    id: 'midnight',
    name: 'Midnight',
    colors: {
      accent: '#5865f2',
      frame: '#202024',
      lowest: '#121214',
      lower: '#1a1a1e',
      modal: '#242429',
      menu: '#28282d',
      composer: '#383a43',
      tile: '#242429',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    colors: {
      accent: '#2f9e6b',
      frame: '#1c2421',
      lowest: '#101613',
      lower: '#16201b',
      modal: '#1f2b25',
      menu: '#24322b',
      composer: '#33453c',
      tile: '#1f2b25',
    },
  },
  {
    id: 'sunset',
    name: 'Sunset',
    colors: {
      accent: '#f2803b',
      frame: '#251d22',
      lowest: '#151013',
      lower: '#1e161b',
      modal: '#2a2026',
      menu: '#30252c',
      composer: '#44343c',
      tile: '#2a2026',
    },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    colors: {
      accent: '#2f9df0',
      frame: '#17212b',
      lowest: '#0e151c',
      lower: '#14202a',
      modal: '#1b2935',
      menu: '#20303e',
      composer: '#2e4254',
      tile: '#1b2935',
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    colors: {
      accent: '#e85d9a',
      frame: '#261c23',
      lowest: '#151014',
      lower: '#1e151b',
      modal: '#2b1f27',
      menu: '#32242d',
      composer: '#47323f',
      tile: '#2b1f27',
    },
  },
  {
    id: 'mono',
    name: 'Mono',
    colors: {
      accent: '#8b8d96',
      frame: '#19191b',
      lowest: '#0d0d0e',
      lower: '#141416',
      modal: '#1d1d20',
      menu: '#232326',
      composer: '#303035',
      tile: '#1d1d20',
    },
  },
];

export const COLOR_KEYS = [
  { key: 'accent', label: 'Accent', cssVar: '--blurple' },
  { key: 'frame', label: 'Frame', cssVar: '--frame' },
  { key: 'lowest', label: 'Chat background', cssVar: '--lowest' },
  { key: 'lower', label: 'Sidebar & members', cssVar: '--lower' },
  { key: 'modal', label: 'Modals', cssVar: '--modal' },
  { key: 'menu', label: 'Menus', cssVar: '--menu' },
  { key: 'composer', label: 'Composer', cssVar: '--composer' },
  { key: 'tile', label: 'Tiles', cssVar: '--tile' },
];

export const DEFAULT_PREFS = {
  syncWithComputer: false,
  applyToOtherProfiles: false,
  showImagesLinks: true,
  showImagesUploads: true,
  showEmbeds: true,
  showEmojiReactions: true,
  spoilerContent: 'click',
  openThreadsSplit: true,
  showUserAvatars: true,
  showFavoritesServer: false,
  previewMarkdown: true,
  convertEmoticons: true,
  stickerAutocomplete: false,
  showSendButton: false,
  typingEmojis: [],
  typingAnimation: 'none',
  typingText: 'is typing...',
  searchDmsDefault: 'selected',
  streamerAuto: false,
  streamerHidePersonal: true,
  streamerHideInvites: true,
  streamerDisableSounds: true,
  streamerDisableNotifications: true,
  streamerHideWindow: false,
  streamerHideWidgets: 'all',
  density: 'default',
  fontScale: 100,
  chatFontSize: 16,
  underlineLinks: false,
  displayNameStyles: true,
  saturation: 100,
  contrast: 100,
  font: 'inter',
  colors: {},
  highContrast: false,
  reduceMotion: false,
  appIcon: 'default',
  streamerMode: false,
  advanced: { showIds: false },
};

export const APP_ICONS = [
  { id: 'default', label: 'Default', from: '#5B5BF0', to: '#8B5CF6' },
  { id: 'midnight', label: 'Midnight', from: '#3B4FE0', to: '#5B21B6' },
  { id: 'forest', label: 'Forest', from: '#2F9E6B', to: '#14532D' },
  { id: 'ocean', label: 'Ocean', from: '#2F9DF0', to: '#0C4A6E' },
  { id: 'ember', label: 'Ember', from: '#F2803B', to: '#B91C1C' },
  { id: 'blossom', label: 'Blossom', from: '#EB459E', to: '#9D174D' },
  { id: 'mono', label: 'Mono', from: '#8B8D96', to: '#3F3F46' },
];

export function applyAppIcon(id) {
  if (typeof document === 'undefined') return;
  const icon = APP_ICONS.find((i) => i.id === id) || APP_ICONS[0];
  let link = document.querySelector('link#app-favicon');
  if (!link) {
    link = document.querySelector('link[rel="icon"]');
    if (link) link.id = 'app-favicon';
  }
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.id = 'app-favicon';
    document.head.appendChild(link);
  }
  if (icon.id === 'default') {
    link.href = '/favicon.svg';
    link.type = 'image/svg+xml';
    return;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="pg" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop stop-color="${icon.from}"/><stop offset="1" stop-color="${icon.to}"/></linearGradient></defs><rect width="48" height="48" rx="13.5" fill="url(#pg)"/><g transform="rotate(-10 24 24)"><rect x="11.5" y="9.5" width="19.5" height="29" rx="5.5" fill="#fff" opacity="0.55"/><rect x="18.5" y="12.5" width="19.5" height="29" rx="5.5" fill="#fff"/></g></svg>`;
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  link.type = 'image/svg+xml';
}

export function loadAppearancePrefs() {
  try {
    const raw = storageGet('appearance_prefs');
    if (!raw) return { ...DEFAULT_PREFS, colors: {} };
    const parsed = JSON.parse(raw) || {};
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      colors: parsed.colors && typeof parsed.colors === 'object' ? parsed.colors : {},
      advanced: { ...DEFAULT_PREFS.advanced, ...(parsed.advanced || {}) },
    };
  } catch {
    return { ...DEFAULT_PREFS, colors: {} };
  }
}

export function saveAppearancePrefs(prefs) {
  storageSetJson('appearance_prefs', prefs);
}

function shade(hex, factor) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return hex;
  const num = (i) => parseInt(h.slice(i, i + 2), 16);
  const mix = (c) => Math.max(0, Math.min(255, Math.round(c * factor)));
  return `#${[0, 2, 4].map((i) => mix(num(i)).toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return 0.2;
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(ch[0]) + 0.7152 * lin(ch[1]) + 0.0722 * lin(ch[2]);
}

// Apply everything to :root. `theme` (light/ash/dark/onyx/sync) picks the base
// surface tokens; custom colours overlay them on top.
export function applyAppearancePrefs(prefs, theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  const resolvedTheme =
    theme === 'sync'
      ? window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;

  // Density
  root.dataset.density = DENSITIES.some((d) => d.id === p.density) ? p.density : 'default';

  // Chat text size + link underlines + display-name styles
  const chatSize = Math.max(12, Math.min(24, Number(p.chatFontSize) || 16));
  root.style.setProperty('--chat-font-size', `${chatSize}px`);
  root.dataset.underlineLinks = p.underlineLinks ? 'true' : 'false';
  root.dataset.displayNameStyles = p.displayNameStyles === false ? 'off' : 'on';

  // Font scale (page zoom keeps px-based tokens proportional)
  const scale = Math.max(80, Math.min(140, Number(p.fontScale) || 100));
  try {
    document.body.style.zoom = scale === 100 ? '' : String(scale / 100);
  } catch {
    /* zoom unsupported */
  }

  // Saturation + contrast filters
  const sat = Math.max(0, Math.min(200, Number(p.saturation) || 100));
  const con = Math.max(0, Math.min(200, Number(p.contrast) || 100));
  if (sat === 100 && con === 100) root.style.filter = '';
  else root.style.filter = `saturate(${sat}%) contrast(${con}%)`;

  // Font family
  const font = FONT_STACKS.find((f) => f.id === p.font) || FONT_STACKS[0];
  if (p.font && p.font !== 'inter') root.style.setProperty('--font', font.stack);
  else root.style.removeProperty('--font');

  // Custom colours only make sense on dark-ish base themes.
  const colors = p.colors || {};
  const applyColors = resolvedTheme !== 'light';
  for (const { key, cssVar } of COLOR_KEYS) {
    const value = applyColors ? colors[key] : null;
    if (value && /^#[0-9a-f]{6}$/i.test(value)) {
      root.style.setProperty(cssVar, value);
      if (key === 'accent') {
        root.style.setProperty('--blurple', value);
        root.style.setProperty('--blurple-hover', shade(value, 0.8));
      }
    } else if (key === 'accent') {
      root.style.removeProperty(cssVar);
      root.style.removeProperty('--blurple-hover');
    } else {
      root.style.removeProperty(cssVar);
    }
  }
  // If the user replaced every surface, keep text readable.
  if (applyColors && colors.lowest) {
    if (luminance(colors.lowest) > 0.55) {
      root.style.setProperty('--text-strong', '#111214');
      root.style.setProperty('--text', '#111214');
      root.style.setProperty('--text-normal', '#111214');
      root.style.setProperty('--muted', '#4a4b52');
      root.style.setProperty('--muted-2', '#3a3b41');
    } else {
      root.style.removeProperty('--text-strong');
      root.style.removeProperty('--text');
      root.style.removeProperty('--text-normal');
      root.style.removeProperty('--muted');
      root.style.removeProperty('--muted-2');
    }
  } else if (applyColors) {
    root.style.removeProperty('--text-strong');
    root.style.removeProperty('--text');
    root.style.removeProperty('--text-normal');
    root.style.removeProperty('--muted');
    root.style.removeProperty('--muted-2');
  }

  // Streamer mode: blur identifying bits via CSS hook.
  root.dataset.streamer = p.streamerMode ? 'true' : 'false';
  // Accessibility toggles
  root.dataset.contrast = p.highContrast ? 'high' : 'normal';
  root.dataset.reduceMotion = p.reduceMotion ? 'true' : 'false';
  applyAppIcon(p.appIcon);
  // Advanced debug hooks
  root.dataset.devIds = p.advanced && p.advanced.showIds ? 'true' : 'false';
}

export function exportTheme(prefs) {
  return JSON.stringify(
    {
      version: 1,
      colors: (prefs && prefs.colors) || {},
      font: (prefs && prefs.font) || 'inter',
      density: (prefs && prefs.density) || 'default',
      fontScale: (prefs && prefs.fontScale) || 100,
      saturation: (prefs && prefs.saturation) || 100,
      contrast: (prefs && prefs.contrast) || 100,
    },
    null,
    2
  );
}

// Accepts either a full export or scratch presets. Returns a sanitized partial.
export function importTheme(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That doesn't look like a theme file (invalid JSON).");
  }
  if (!data || typeof data !== 'object') throw new Error('That theme file is empty or malformed.');
  const next = {};
  if (data.colors && typeof data.colors === 'object') {
    const colors = {};
    for (const { key } of COLOR_KEYS) {
      const v = data.colors[key];
      if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) colors[key] = v;
    }
    next.colors = colors;
  }
  if (typeof data.font === 'string' && FONT_STACKS.some((f) => f.id === data.font)) next.font = data.font;
  if (typeof data.density === 'string' && DENSITIES.some((d) => d.id === data.density)) next.density = data.density;
  if (Number.isFinite(Number(data.fontScale))) next.fontScale = Math.max(80, Math.min(140, Number(data.fontScale)));
  if (Number.isFinite(Number(data.saturation))) next.saturation = Math.max(0, Math.min(200, Number(data.saturation)));
  if (Number.isFinite(Number(data.contrast))) next.contrast = Math.max(0, Math.min(200, Number(data.contrast)));
  if (!Object.keys(next).length) throw new Error('No recognizable theme settings in that file.');
  return next;
}
