import { deviceIdOf, recordDevice } from './devices.js';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, JWT_TTL } from './config.js';
import { db, getUserRow, touchMemberActivity } from './db.js';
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
  // BJ: remember which device this account just signed in from so moderation
  // can follow the device to associated accounts.
  try {
    const deviceId = deviceIdOf(req);
    if (deviceId) recordDevice(fresh.id, deviceId);
  } catch {
    /* device association must never block sign-in */
  }
  return { token: signToken(fresh, sessionId), sessionId, user: fresh };
}

/** Standard auth response: token + user + whether the account still must verify its email. */
export function authPayload(auth, serializeUser) {
  const verified = !!auth.user.email_verified;
  return {
    token: auth.token,
    user: serializeUser(auth.user),
    emailVerificationRequired: !verified,
    ...(verified ? {} : { verifyEmailPath: '/verify-email' }),
  };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Compulsory email verification: an account is unusable until its email is verified.
 * Bots are exempt. Existing accounts were backfilled to verified=1 by migration v26.
 */
export function needsEmailVerification(user) {
  if (!user) return false;
  if (user.is_bot) return false;
  return !user.email_verified;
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

function authenticate(req) {
  const btok = botToken(req);
  if (btok) {
    const hash = crypto.createHash('sha256').update(btok).digest('hex');
    const bot = db.prepare('SELECT * FROM bots WHERE token_hash = ?').get(hash);
    if (!bot) return { error: 'Unauthorized' };
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(bot.user_id);
    if (!user) return { error: 'Unauthorized' };
    return { user, bot };
  }
  const token = bearerToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload) return { error: 'Unauthorized' };
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user) return { error: 'Unauthorized' };
  if (user.disabled) return { error: 'Account disabled' };
  if ((user.token_version || 0) !== (payload.tv || 0)) {
    return { error: 'Session expired' };
  }
  let session = null;
  if (payload.sid) {
    session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(payload.sid, user.id);
    if (!session || session.revoked) return { error: 'Session revoked' };
  }
  return { user, payload, session };
}

function attach(req, auth) {
  const { user, bot, payload, session } = auth;
  if (session && (!session.last_seen_at || Date.now() - session.last_seen_at > 60000)) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(Date.now(), session.id);
    // Activity for the Members screen (last_active_at) at most once a minute per session.
    const gm = /^\/api\/guilds\/([^/]+)/.exec(req.path || '');
    touchMemberActivity(user.id, gm ? decodeURIComponent(gm[1]) : null);
  }
  if (payload?.sid) req.sessionId = payload.sid;
  if (bot) req.bot = bot;
  req.user = user;
  req.userPublic = publicUser(user);
}

export function authRequired(req, res, next) {
  const auth = authenticate(req);
  if (auth.error) return res.status(401).json({ error: auth.error });
  if (needsEmailVerification(auth.user)) {
    return res.status(403).json({ error: 'Email not verified', code: 'EMAIL_NOT_VERIFIED' });
  }
  attach(req, auth);
  return next();
}

/**
 * Authenticates the bearer/bot token but allows a pending (unverified) account.
 * Only use on routes an unverified session must reach: reading its own user,
 * requesting/resending the verification email, and logging out.
 */
export function authRequiredPending(req, res, next) {
  const auth = authenticate(req);
  if (auth.error) return res.status(401).json({ error: auth.error });
  attach(req, auth);
  return next();
}
