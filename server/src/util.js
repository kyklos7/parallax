import crypto from 'node:crypto';
import { EPOCH } from './config.js';

export function snowflake() {
  const ms = BigInt(Date.now()) - EPOCH;
  const rand = BigInt(crypto.randomInt(0, 4096));
  return ((ms << 22n) | (1n << 12n) | rand).toString();
}

export function inviteCode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function customStatusPublic(row) {
  if (!row) return null;
  const text = row.custom_status_text || '';
  const emoji = row.custom_status_emoji || null;
  if (!text && !emoji) return null;
  const expiresAt = row.custom_status_expires || null;
  if (expiresAt && expiresAt < Date.now()) return null;
  return { text, emoji, expiresAt };
}

export function publicUser(row, { presence = null } = {}) {
  if (!row) return null;
  let activity = null;
  try {
    activity = row.activity ? JSON.parse(row.activity) : null;
  } catch {
    activity = null;
  }
  let profileWidgets = [];
  try {
    const w = row.profile_widgets ? JSON.parse(row.profile_widgets) : [];
    profileWidgets = Array.isArray(w) ? w : [];
  } catch {
    profileWidgets = [];
  }
  let gameCollection = { favorite: '', liked: [], wantToPlay: [], rotation: [] };
  try {
    const gc = row.game_collection ? JSON.parse(row.game_collection) : null;
    if (gc && typeof gc === 'object') {
      gameCollection = {
        favorite: typeof gc.favorite === 'string' ? gc.favorite : '',
        liked: Array.isArray(gc.liked) ? gc.liked.slice(0, 20).map(String) : [],
        wantToPlay: Array.isArray(gc.wantToPlay) ? gc.wantToPlay.slice(0, 20).map(String) : [],
        rotation: Array.isArray(gc.rotation) ? gc.rotation.slice(0, 5).map(String) : [],
      };
    }
  } catch {
    /* default empty collection */
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatar: row.avatar || null,
    banner: row.banner || null,
    accentColor: row.accent_color || null,
    bio: row.bio || '',
    pronouns: row.pronouns || '',
    customStatus: customStatusPublic(row),
    presence: presence || row.presence || 'offline',
    activity,
    displayNameStyle: row.display_name_style || null,
    avatarDecoration: row.avatar_decoration || null,
    nameplate: row.nameplate || null,
    profileEffect: row.profile_effect || null,
    profileWidgets,
    gameCollection,
    createdAt: row.created_at ?? null,
    bot: !!row.is_bot,
  };
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function cleanText(value, { min = 0, max = 2000, field = 'content' } = {}) {
  if (typeof value !== 'string') throw httpError(400, `${field} must be a string`);
  const text = value.trim();
  if (text.length < min) throw httpError(400, `${field} must be at least ${min} characters`);
  if (text.length > max) throw httpError(400, `${field} must be at most ${max} characters`);
  return text;
}

export function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeColor(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(0xffffff, Math.trunc(n));
}

export function normalizeHexColor(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw httpError(400, 'accentColor must be a hex color like #5865F2');
  return s.toUpperCase();
}

/**
 * Wrap an async Express 4 handler so a rejected promise reaches the error
 * middleware instead of becoming an unhandled rejection (which crashes Node).
 */
export function asyncRoute(fn) {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch(next);
  };
}
