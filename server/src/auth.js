import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, JWT_TTL } from './config.js';
import { db } from './db.js';
import { publicUser } from './util.js';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored).split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, JWT_SECRET, { expiresIn: JWT_TTL });
}

export function verifyToken(token) {
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return typeof payload === 'object' && payload.sub ? payload : null;
  } catch {
    return null;
  }
}

export function bearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

export function botToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bot ')) return header.slice(4).trim();
  return null;
}

export function authRequired(req, res, next) {
  const btok = botToken(req);
  if (btok) {
    const hash = crypto.createHash('sha256').update(btok).digest('hex');
    const bot = db.prepare('SELECT * FROM bots WHERE token_hash = ?').get(hash);
    if (!bot) return res.status(401).json({ error: 'Unauthorized' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(bot.user_id);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.user = user;
    req.bot = bot;
    req.userPublic = publicUser(user);
    return next();
  }
  const token = bearerToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  req.user = user;
  req.userPublic = publicUser(user);
  return next();
}
