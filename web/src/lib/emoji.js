import { EMOJIS, EMOJI_CATEGORIES } from './emojiData.js';
import { storageGet, storageSetJson } from './storage.js';

export { EMOJI_CATEGORIES };

export const SKIN_TONES = [
  { id: 0, label: 'Default', color: '#ffd21e' },
  { id: 1, label: 'Light', color: '#ffc83d' },
  { id: 2, label: 'Medium Light', color: '#f1c27d' },
  { id: 3, label: 'Medium', color: '#e0ac69' },
  { id: 4, label: 'Medium Dark', color: '#c68642' },
  { id: 5, label: 'Dark', color: '#8d5524' },
];

// One icon per EMOJI_CATEGORIES entry (Smileys & People is a single tab).
export const CATEGORY_ICONS = ['😀', '🌿', '🍔', '⚽', '✈️', '💡', '❗', '🏳️'];

const byName = new Map();
const byChar = new Map();
for (const item of EMOJIS) {
  if (!byName.has(item.n)) byName.set(item.n, item);
  if (!byChar.has(item.e)) byChar.set(item.e, item);
}

export function emojiForShortcode(name) {
  const item = byName.get(String(name || '').toLowerCase());
  return item ? item.e : null;
}

export function emojiItemForChar(ch) {
  return byChar.get(ch) || null;
}

export function withSkin(item, tone) {
  if (!item) return '';
  if (!tone || !item.s) return item.e;
  return item.s[tone - 1] || item.e;
}

export function searchEmojis(query, limit = 80) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return EMOJIS.slice(0, limit);
  const words = q.split(/\s+/);
  const scored = [];
  for (const item of EMOJIS) {
    const name = item.n.replace(/_/g, ' ');
    let score = 0;
    if (name === q || item.n === q) score = 100;
    else if (item.n.startsWith(q) || name.startsWith(q)) score = 80;
    else if (name.split(' ').some((w) => w.startsWith(q))) score = 60;
    else if (fieldsMatch(item, q)) score = 40;
    if (score && words.length > 1) {
      if (!words.every((w) => fieldsMatch(item, w))) score = 0;
    }
    if (score) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

function fieldsMatch(item, q) {
  return item.k.includes(q) || item.n.includes(q);
}

export function autocompleteEmojis(query, limit = 8) {
  const q = String(query || '').toLowerCase();
  if (!q) return [];
  const prefix = [];
  const contains = [];
  for (const item of EMOJIS) {
    if (item.n.startsWith(q)) {
      prefix.push(item);
      if (prefix.length >= limit) break;
    } else if (item.k.includes(q) && contains.length < limit * 2) {
      contains.push(item);
    }
  }
  return [...prefix, ...contains].slice(0, limit);
}

export function loadRecents() {
  const raw = storageGet('emoji_recents');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? byChar.get(item) : byChar.get(item.e)))
      .filter(Boolean)
      .slice(0, 24);
  } catch {
    return [];
  }
}

export function saveRecent(item) {
  if (!item) return [];
  const current = loadRecents().filter((x) => x.e !== item.e);
  const next = [item, ...current].slice(0, 24);
  storageSetJson('emoji_recents', next.map((x) => ({ e: x.e, n: x.n })));
  return next;
}

export function emojiCategories() {
  return EMOJI_CATEGORIES.map((name, index) => ({
    name,
    index,
    items: EMOJIS.filter((e) => e.c === index),
  }));
}

export { EMOJIS };
