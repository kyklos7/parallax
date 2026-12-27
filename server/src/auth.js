import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, JWT_TTL } from './config.js';
import { db } from './db.js';
import { publicUser } from './util.js';
import { snowflake } from './util.js';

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

export function signToken(user, sessionId = null) {
  return jwt.sign(
    { sub: user.id, username: user.username, sid: sessionId || undefined, tv: user.token_version || 0 },
    JWT_SECRET,
    { expiresIn: JWT_TTL }
  );
}

export function verifyToken(token) {
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return typeof payload === 'object' && payload.sub ? payload : null;
  } catch {
    return null;
  }
}

export function createSession(userId, req = null) {
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (id, user_id, created_at, last_seen_at, user_agent, ip, revoked) VALUES (?, ?, ?, ?, ?, ?, 0)'
  ).run(
    id,
    userId,
    now,
    now,
    String(req?.headers?.['user-agent'] || '').slice(0, 300) || null,
    String(req?.ip || req?.headers?.['x-forwarded-for'] || '').slice(0, 100) || null
  );
  return id;
}

export function revokeSession(userId, sessionId) {
  return db
    .prepare('UPDATE sessions SET revoked = 1 WHERE id = ? AND user_id = ?')
    .run(sessionId, userId).changes;
}

export function revokeAllSessions(userId, exceptSessionId = null) {
  if (exceptSessionId) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ? AND id != ?').run(userId, exceptSessionId);
  } else {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').run(userId);
  }
}

export function issueAuth(user, req) {
  const sessionId = createSession(user.id, req);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  return { token: signToken(fresh, sessionId), sessionId, user: fresh };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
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
  if (user.disabled) return res.status(401).json({ error: 'Account disabled' });
  if ((user.token_version || 0) !== (payload.tv || 0)) {
    return res.status(401).json({ error: 'Session expired' });
  }
  if (payload.sid) {
    const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(payload.sid, user.id);
    if (!session || session.revoked) return res.status(401).json({ error: 'Session revoked' });
    if (!session.last_seen_at || Date.now() - session.last_seen_at > 60000) {
      db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(Date.now(), session.id);
    }
    req.sessionId = payload.sid;
  }
  req.user = user;
  req.userPublic = publicUser(user);
  return next();
}
