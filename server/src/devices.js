/**
 * Account association by device (BJ).
 *
 * The client asserts a stable random id (localStorage uuid) on auth requests
 * via the `X-Device-Id` header (or a deviceId body field). That id is
 * CLIENT-ASSERTED: it is not a security boundary on its own, but it lets
 * moderation (ban / kick / timeout) reach the other accounts that have signed
 * in from the same device.
 *
 * Stored in `user_devices (user_id, device_id, first_seen)`.
 */
import { db } from './db.js';

const MAX_DEVICE_ID_LEN = 128;
const MODERATION_CLOSURE_CAP = 20;

/** Normalize a client-supplied device id; returns null when invalid/absent. */
export function normalizeDeviceId(raw) {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v || v.length < 8 || v.length > MAX_DEVICE_ID_LEN) return null;
  if (!/^[A-Za-z0-9._:-]+$/.test(v)) return null;
  return v;
}

/** Device id from the request header or body (header wins). */
export function deviceIdOf(req) {
  const header = req && req.headers ? req.headers['x-device-id'] : '';
  return normalizeDeviceId(header) || normalizeDeviceId(req && req.body ? req.body.deviceId : '');
}

/** Record (user, device) association. Idempotent; refreshes nothing else. */
export function recordDevice(userId, deviceId) {
  if (!userId || !deviceId) return false;
  try {
    db.prepare(
      'INSERT OR IGNORE INTO user_devices (user_id, device_id, first_seen) VALUES (?, ?, ?)'
    ).run(userId, deviceId, Date.now());
    return true;
  } catch {
    return false;
  }
}

/**
 * Every user id associated with the given user through shared devices:
 * the user itself, accounts sharing any of its devices (1 hop), and accounts
 * sharing a device with those accounts (2 hops). Excludes the actor, caps the
 * result at MODERATION_CLOSURE_CAP, and always includes the original user.
 */
export function associatedUserIds(userId, { actorId = null, cap = MODERATION_CLOSURE_CAP } = {}) {
  const out = new Set();
  if (userId && userId !== actorId) out.add(userId);
  const devicesOf = db.prepare('SELECT device_id FROM user_devices WHERE user_id = ?');
  const usersOn = db.prepare('SELECT user_id FROM user_devices WHERE device_id = ?');
  const hop = (fromIds) => {
    const next = new Set();
    for (const uid of fromIds) {
      if (out.size >= cap) return next;
      for (const row of devicesOf.all(uid)) {
        for (const u2 of usersOn.all(row.device_id)) {
          if (!u2.user_id || u2.user_id === actorId) continue;
          if (out.has(u2.user_id)) continue;
          out.add(u2.user_id);
          next.add(u2.user_id);
          if (out.size >= cap) return next;
        }
      }
    }
    return next;
  };
  const first = hop(new Set([userId]));
  hop(first);
  return { ids: [...out].slice(0, cap), count: Math.min(out.size, cap) };
}
