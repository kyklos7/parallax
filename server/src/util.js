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

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatar: row.avatar || null,
    createdAt: row.created_at ?? null,
    bot: false,
  };
}

export function publicChannel(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    type: row.type,
    position: row.position,
    topic: row.topic || '',
    createdAt: row.created_at ?? null,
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
