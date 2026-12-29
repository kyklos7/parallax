import crypto from 'node:crypto';
import { db } from './db.js';
import { hashToken } from './auth.js';
import { snowflake } from './util.js';

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 30 * 60 * 1000;

/** Issue a single-use auth token (email_verify / password_reset), invalidating older ones. */
export function issueEmailToken(userId, type, ttlMs) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + ttlMs;
  db.prepare("UPDATE auth_tokens SET used = 1 WHERE user_id = ? AND type = ? AND used = 0").run(userId, type);
  db.prepare(
    'INSERT INTO auth_tokens (id, user_id, type, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(snowflake(), userId, type, hashToken(token), expiresAt, now);
  return { token, expiresAt };
}

export function findEmailToken(token, type) {
  if (!token) return null;
  const row = db
    .prepare('SELECT * FROM auth_tokens WHERE token_hash = ? AND type = ? AND used = 0')
    .get(hashToken(token), type);
  if (!row || row.expires_at < Date.now()) return null;
  return row;
}

export function consumeEmailToken(row) {
  db.prepare('UPDATE auth_tokens SET used = 1 WHERE id = ?').run(row.id);
}