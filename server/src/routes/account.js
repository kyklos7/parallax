import express from 'express';
import crypto from 'node:crypto';
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { db, getUserRow, getUserByUsername, getFriendIds, getReadStates } from '../db.js';
import {
  authRequired,
  authRequiredPending,
  createSession,
  hashPassword,
  hashToken,
  issueAuth,
  authPayload,
  verifyPassword,
  revokeSession,
  revokeAllSessions,
  signToken,
} from '../auth.js';
import { issueEmailToken, findEmailToken, consumeEmailToken, VERIFY_TTL_MS, RESET_TTL_MS } from '../emailTokens.js';
import { sendPasswordResetEmail, sendVerificationEmail } from '../mailer.js';
import { cleanText, httpError, publicUser, snowflake, asyncRoute } from '../util.js';
import { selfUser, userWithLivePresence, canViewProfile } from '../serialize.js';
import { generateTotpSecret, verifyTotpStep, otpauthUrl } from '../totp.js';
import { enforceRateLimit } from '../ratelimit.js';
import { getNotificationSettings, getHighlights } from '../notify.js';
import { kickSessions } from '../hub.js';

const router = express.Router();

const ALLOWED_ORIGINS = new Set(['https://parallax.kyklos.dev']);
const LOCALHOST_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function baseUrl() {
  return process.env.PARALLAX_WEB_URL || 'https://parallax.kyklos.dev';
}

function rpFromReq(req) {
  const origin = req.headers.origin && (ALLOWED_ORIGINS.has(req.headers.origin) || LOCALHOST_RE.test(req.headers.origin))
    ? req.headers.origin
    : 'https://parallax.kyklos.dev';
  return { origin, rpID: new URL(origin).hostname };
}

function base64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function fromBase64url(str) {
  return new Uint8Array(Buffer.from(String(str), 'base64url'));
}

function makeBackupCodes() {
  const codes = [];
  for (let i = 0; i < 10; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

function storeBackupCodes(userId, codes) {
  db.prepare('DELETE FROM backup_codes WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT OR IGNORE INTO backup_codes (user_id, code_hash, used, created_at) VALUES (?, ?, 0, ?)');
  const now = Date.now();
  for (const c of codes) ins.run(userId, hashToken(c), now);
}

// ---------------------------------------------------------------------------
// 2FA (TOTP + backup codes)
// ---------------------------------------------------------------------------

router.get('/api/users/@me/2fa', authRequired, (req, res) => {
  const remaining = db
    .prepare('SELECT COUNT(*) AS n FROM backup_codes WHERE user_id = ? AND used = 0')
    .get(req.user.id).n;
  res.json({ enabled: !!req.user.totp_enabled, backupCodesRemaining: remaining });
});

router.post('/api/users/@me/2fa/setup', authRequired, (req, res) => {
  if (req.user.totp_enabled) throw httpError(409, '2FA is already enabled');
  const secret = generateTotpSecret();
  db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(secret, req.user.id);
  res.json({
    secret,
    manualEntryKey: secret,
    otpauthUrl: otpauthUrl({ secret, username: req.user.username }),
  });
});

router.post('/api/users/@me/2fa/enable', authRequired, (req, res) => {
  if (req.user.totp_enabled) throw httpError(409, '2FA is already enabled');
  if (!req.user.totp_secret) throw httpError(400, 'Call /2fa/setup first');
  const step = verifyTotpStep(req.user.totp_secret, (req.body || {}).code);
  if (step === null || step <= (req.user.totp_last_step || 0)) throw httpError(401, 'Invalid code');
  db.prepare('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?').run(step, req.user.id);
  const backupCodes = makeBackupCodes();
  storeBackupCodes(req.user.id, backupCodes);
  res.json({ enabled: true, backupCodes });
});

router.post('/api/users/@me/2fa/disable', authRequired, (req, res) => {
  if (!req.user.totp_enabled) throw httpError(400, '2FA is not enabled');
  const body = req.body || {};
  let ok = false;
  let usedStep = null;
  if (typeof body.password === 'string' && verifyPassword(body.password, req.user.password_hash)) ok = true;
  if (!ok && typeof body.code === 'string') {
    const step = verifyTotpStep(req.user.totp_secret, body.code);
    if (step !== null && step > (req.user.totp_last_step || 0)) {
      ok = true;
      usedStep = step;
    }
  }
  if (!ok) throw httpError(401, 'Invalid code or password');
  if (usedStep !== null) db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(usedStep, req.user.id);
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(req.user.id);
  db.prepare('DELETE FROM backup_codes WHERE user_id = ?').run(req.user.id);
  res.json({ enabled: false });
});

router.post('/api/users/@me/2fa/backup-codes', authRequired, (req, res) => {
  if (!req.user.totp_enabled) throw httpError(400, '2FA is not enabled');
  const body = req.body || {};
  let ok = false;
  let usedStep = null;
  if (typeof body.code === 'string') {
    const step = verifyTotpStep(req.user.totp_secret, body.code);
    if (step !== null && step > (req.user.totp_last_step || 0)) {
      ok = true;
      usedStep = step;
    }
  }
  if (!ok && typeof body.password === 'string' && verifyPassword(body.password, req.user.password_hash)) ok = true;
  if (!ok) throw httpError(401, 'Invalid code or password');
  if (usedStep !== null) db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(usedStep, req.user.id);
  const backupCodes = makeBackupCodes();
  storeBackupCodes(req.user.id, backupCodes);
  res.json({ backupCodes });
});

// ---------------------------------------------------------------------------
// Sessions / devices
// ---------------------------------------------------------------------------

function sessionPublic(row, currentId) {
  return {
    id: row.id,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at || row.created_at,
    userAgent: row.user_agent || null,
    ip: row.ip || null,
    current: row.id === currentId,
  };
}

router.get('/api/users/@me/sessions', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM sessions WHERE user_id = ? AND revoked = 0 ORDER BY created_at DESC')
    .all(req.user.id);
  res.json(rows.map((r) => sessionPublic(r, req.sessionId)));
});

router.delete('/api/users/@me/sessions/:id', authRequired, (req, res) => {
  const changes = revokeSession(req.user.id, req.params.id);
  if (!changes) throw httpError(404, 'Unknown Session');
  kickSessions(req.user.id, { sessionIds: [req.params.id] });
  res.status(204).end();
});

router.delete('/api/users/@me/sessions', authRequired, (req, res) => {
  const includeCurrent = req.query.includeCurrent === 'true' || req.query.includeCurrent === '1';
  if (includeCurrent) {
    revokeAllSessions(req.user.id, null);
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.user.id);
    kickSessions(req.user.id, { all: true });
  } else {
    revokeAllSessions(req.user.id, req.sessionId);
    kickSessions(req.user.id, { exceptSessionId: req.sessionId });
  }
  res.status(204).end();
});

router.post('/api/auth/refresh', authRequired, (req, res) => {
  if (req.bot) throw httpError(403, 'Bots cannot refresh user sessions');
  let sid = req.sessionId;
  if (!sid) sid = createSession(req.user.id, req);
  const token = signToken(req.user, sid);
  res.json({ token, user: selfUser(req.user) });
});

router.post('/api/auth/logout', authRequiredPending, (req, res) => {
  if (req.sessionId) {
    revokeSession(req.user.id, req.sessionId);
    kickSessions(req.user.id, { sessionIds: [req.sessionId] });
  } else {
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.user.id);
    revokeAllSessions(req.user.id, null);
    kickSessions(req.user.id, { all: true });
  }
  res.status(204).end();
});

router.post('/api/auth/logout-all', authRequiredPending, (req, res) => {
  revokeAllSessions(req.user.id, null);
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.user.id);
  kickSessions(req.user.id, { all: true });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Password / email verification
// ---------------------------------------------------------------------------

router.post('/api/users/@me/password', authRequired, (req, res) => {
  const body = req.body || {};
  if (!verifyPassword(body.currentPassword, req.user.password_hash)) {
    throw httpError(401, 'Current password is incorrect');
  }
  const next = body.newPassword;
  if (typeof next !== 'string' || next.length < 6 || next.length > 128) {
    throw httpError(400, 'Password must be 6-128 characters');
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
  revokeAllSessions(req.user.id, req.sessionId);
  kickSessions(req.user.id, { exceptSessionId: req.sessionId });
  res.json({ ok: true });
});

router.post('/api/auth/password-reset/request', asyncRoute(async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  if (!email) throw httpError(400, 'email is required');
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
  if (user && !user.deleted_at) {
    const { token } = issueEmailToken(user.id, 'password_reset', RESET_TTL_MS);
    // Token never leaves the server except inside the email itself.
    await sendPasswordResetEmail({ to: email, username: user.username, token });
  }
  res.json({ ok: true });
}));

router.post('/api/auth/password-reset/confirm', (req, res) => {
  const body = req.body || {};
  const token = String(body.token || '');
  if (!token) throw httpError(400, 'token is required');
  const next = body.newPassword;
  if (typeof next !== 'string' || next.length < 6 || next.length > 128) {
    throw httpError(400, 'Password must be 6-128 characters');
  }
  const row = findEmailToken(token, 'password_reset');
  if (!row) throw httpError(400, 'Invalid or expired reset token');
  const user = getUserRow(row.user_id);
  if (!user || user.deleted_at) throw httpError(400, 'Invalid reset token');
  db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(
    hashPassword(next),
    user.id
  );
  consumeEmailToken(row);
  revokeAllSessions(user.id, null);
  kickSessions(user.id, { all: true });
  res.json({ ok: true });
});

router.post('/api/auth/email/verify/request', authRequiredPending, asyncRoute(async (req, res) => {
  if (req.user.email_verified) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }
  const { token, expiresAt } = issueEmailToken(req.user.id, 'email_verify', VERIFY_TTL_MS);
  // The email is the only channel that carries the token. Never return it here.
  const delivery = await sendVerificationEmail({ to: req.user.email, username: req.user.username, token });
  res.json({ ok: true, expiresAt, delivery: delivery.delivery });
}));

// Resend verification email for a signed-in-but-unverified account. Same bucket
// as the other email routes (20/min per IP) plus a per-account cooldown.
router.post('/api/auth/email/verify/resend', authRequiredPending, asyncRoute(async (req, res) => {
  if (req.user.email_verified) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }
  if (enforceRateLimit(req, res, 'auth:resend', 3, 10 * 60 * 1000, { byUserId: req.user.id })) return;
  const { token, expiresAt } = issueEmailToken(req.user.id, 'email_verify', VERIFY_TTL_MS);
  const delivery = await sendVerificationEmail({ to: req.user.email, username: req.user.username, token });
  res.json({ ok: true, expiresAt, delivery: delivery.delivery });
}));

router.post('/api/auth/email/verify/confirm', (req, res) => {
  const token = String((req.body || {}).token || '');
  if (!token) throw httpError(400, 'token is required');
  const row = findEmailToken(token, 'email_verify');
  if (!row) throw httpError(400, 'Invalid or expired verification token');
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.user_id);
  consumeEmailToken(row);
  const user = getUserRow(row.user_id);
  res.json({
    verified: true,
    user: user ? selfUser(user) : undefined,
    ...(user ? { emailVerificationRequired: false } : {}),
  });
});

// ---------------------------------------------------------------------------
// Account disable / reactivate / delete / export
// ---------------------------------------------------------------------------

router.post('/api/users/@me/disable', authRequired, (req, res) => {
  const body = req.body || {};
  if (!verifyPassword(body.password, req.user.password_hash)) throw httpError(401, 'Password is incorrect');
  db.prepare('UPDATE users SET disabled = 1, token_version = token_version + 1 WHERE id = ?').run(req.user.id);
  revokeAllSessions(req.user.id, null);
  kickSessions(req.user.id, { all: true });
  res.json({ disabled: true });
});

router.post('/api/auth/reactivate', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.login || body.email || body.username || '').trim().toLowerCase();
  const user = identifier
    ? db.prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?').get(identifier, identifier)
    : null;
  if (!user || user.deleted_at || !verifyPassword(String(body.password || ''), user.password_hash)) {
    throw httpError(401, 'Invalid credentials');
  }
  if (user.disabled) db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(user.id);
  const auth = issueAuth(getUserRow(user.id), req);
  res.json(authPayload(auth, selfUser));
});

router.delete('/api/users/@me', authRequired, (req, res) => {
  const body = req.body || {};
  if (!verifyPassword(String(body.password || ''), req.user.password_hash)) {
    throw httpError(401, 'Password is incorrect');
  }
  const id = req.user.id;
  const now = Date.now();
  const del = db.transaction(() => {
    db.prepare(
      `UPDATE users SET username = ?, email = ?, display_name = 'Deleted User', avatar = NULL, banner = NULL,
         bio = '', pronouns = '', accent_color = NULL, custom_status_text = NULL, custom_status_emoji = NULL,
         custom_status_expires = NULL, totp_enabled = 0, totp_secret = NULL, disabled = 1, deleted_at = ?,
         token_version = token_version + 1, activity = NULL, presence = 'offline' WHERE id = ?`
    ).run(`deleted_${id}`, `deleted_${id}@deleted.local`, now, id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM passkeys WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM connections WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM bookmarks WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM backup_codes WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM authorized_apps WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM qr_login_requests WHERE user_id = ?').run(id);
  });
  del();
  kickSessions(id, { all: true });
  res.json({ deleted: true });
});

router.get('/api/users/@me/export', authRequired, (req, res) => {
  const id = req.user.id;
  const user = req.user;
  const exportData = {
    exportedAt: Date.now(),
    user: selfUser(user),
    accounts: {
      totpEnabled: !!user.totp_enabled,
      passkeys: db.prepare('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ?').all(id),
      sessions: db
        .prepare('SELECT id, created_at, last_seen_at, user_agent, ip, revoked FROM sessions WHERE user_id = ?')
        .all(id),
      connections: db.prepare('SELECT * FROM connections WHERE user_id = ?').all(id),
      authorizedApps: db.prepare('SELECT * FROM authorized_apps WHERE user_id = ?').all(id),
    },
    guilds: db
      .prepare(
        `SELECT gm.guild_id, g.name, gm.nickname, gm.joined_at, gm.timeout_until FROM guild_members gm
         JOIN guilds g ON g.id = gm.guild_id WHERE gm.user_id = ?`
      )
      .all(id),
    memberRoles: db.prepare('SELECT guild_id, role_id FROM member_roles WHERE user_id = ?').all(id),
    messages: db
      .prepare('SELECT * FROM messages WHERE author_id = ? ORDER BY created_at ASC LIMIT 5000')
      .all(id),
    dmChannels: db
      .prepare(
        `SELECT c.id, c.name, c.type, c.created_at FROM channels c JOIN dm_members dm ON dm.channel_id = c.id
         WHERE dm.user_id = ? AND c.type IN (1, 3)`
      )
      .all(id),
    friendIds: getFriendIds(id),
    friendRequests: db
      .prepare("SELECT * FROM friend_requests WHERE from_id = ? OR to_id = ?")
      .all(id, id),
    blocks: db.prepare('SELECT blocked_id, created_at FROM blocks WHERE user_id = ?').all(id),
    readStates: getReadStates(id),
    notificationSettings: getNotificationSettings(id),
    highlights: getHighlights(id),
    bookmarks: db.prepare('SELECT message_id, channel_id, created_at FROM bookmarks WHERE user_id = ?').all(id),
    pollVotes: db.prepare('SELECT poll_id, answer_id, created_at FROM poll_votes WHERE user_id = ?').all(id),
    badges: db.prepare('SELECT badge_id, granted_at FROM user_badges WHERE user_id = ?').all(id),
  };
  res.setHeader('Content-Disposition', `attachment; filename="parallax-export-${id}.json"`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.json(exportData);
});

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

const CONNECTION_TYPES = new Set([
  'github', 'steam', 'twitch', 'youtube', 'x', 'twitter', 'spotify', 'reddit', 'tiktok',
  'roblox', 'epic', 'riot', 'blizzard', 'xbox', 'playstation', 'facebook', 'google',
  'amazonmusic', 'bluesky', 'crunchyroll', 'battlenet', 'bungie', 'letterboxd', 'paypal', 'ebay', 'website', 'other',
]);

function connectionPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    name: row.name || row.type,
    url: row.url || null,
    username: row.username || null,
    verified: !!row.verified,
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

router.get('/api/users/@me/connections', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM connections WHERE user_id = ? ORDER BY created_at ASC').all(req.user.id);
  res.json(rows.map(connectionPublic));
});

router.get('/api/users/:id/connections', authRequired, (req, res) => {
  const target = getUserRow(req.params.id);
  if (!target) throw httpError(404, 'Unknown User');
  if (req.params.id !== req.user.id && !canViewProfile(req.user.id, target)) {
    res.json([]);
    return;
  }
  const rows =
    req.params.id === req.user.id
      ? db.prepare('SELECT * FROM connections WHERE user_id = ? ORDER BY created_at ASC').all(req.params.id)
      : db.prepare('SELECT * FROM connections WHERE user_id = ? AND visibility = 1 ORDER BY created_at ASC').all(req.params.id);
  res.json(rows.map(connectionPublic));
});

router.post('/api/users/@me/connections', authRequired, (req, res) => {
  const body = req.body || {};
  const type = String(body.type || '').toLowerCase();
  if (!CONNECTION_TYPES.has(type)) throw httpError(400, 'Invalid connection type');
  const count = db.prepare('SELECT COUNT(*) AS n FROM connections WHERE user_id = ?').get(req.user.id).n;
  let url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().slice(0, 512) : null;
  if (url && !/^https?:\/\//i.test(url)) throw httpError(400, 'url must start with http:// or https://');
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : type;
  const username = typeof body.username === 'string' ? body.username.trim().slice(0, 80) || null : null;
  const visibility = body.visibility === 0 ? 0 : 1;
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO connections (id, user_id, type, name, url, username, verified, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)'
  ).run(id, req.user.id, type, name, url, username, visibility, now, now);
  res.status(201).json(connectionPublic(db.prepare('SELECT * FROM connections WHERE id = ?').get(id)));
});

router.patch('/api/users/@me/connections/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM connections WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Connection');
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    sets.push('name = ?');
    args.push(typeof body.name === 'string' ? body.name.trim().slice(0, 80) || row.type : row.type);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'username')) {
    sets.push('username = ?');
    args.push(typeof body.username === 'string' ? body.username.trim().slice(0, 80) || null : null);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'url')) {
    let url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().slice(0, 512) : null;
    if (url && !/^https?:\/\//i.test(url)) throw httpError(400, 'url must start with http:// or https://');
    sets.push('url = ?');
    args.push(url);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'visibility')) {
    sets.push('visibility = ?');
    args.push(body.visibility ? 1 : 0);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    args.push(Date.now());
    db.prepare(`UPDATE connections SET ${sets.join(', ')} WHERE id = ?`).run(...args, row.id);
  }
  res.json(connectionPublic(db.prepare('SELECT * FROM connections WHERE id = ?').get(row.id)));
});

router.delete('/api/users/@me/connections/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM connections WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Connection');
  db.prepare('DELETE FROM connections WHERE id = ?').run(row.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Authorized apps
// ---------------------------------------------------------------------------

function authorizedAppPublic(row) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(row.application_id);
  let scopes = [];
  try {
    scopes = JSON.parse(row.scopes || '[]');
  } catch {
    scopes = [];
  }
  return {
    id: row.id,
    applicationId: row.application_id,
    app: bot ? { id: bot.id, name: bot.name, description: bot.description || '', icon: bot.icon || null } : null,
    scopes,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
  };
}

router.get('/api/users/@me/authorized-apps', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM authorized_apps WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json(rows.map(authorizedAppPublic));
});

router.post('/api/users/@me/authorized-apps', authRequired, (req, res) => {
  const body = req.body || {};
  const appId = String(body.applicationId || '');
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(appId);
  if (!bot) throw httpError(404, 'Unknown Application');
  const scopes = Array.isArray(body.scopes) ? body.scopes.map(String).slice(0, 20) : ['identify'];
  const existing = db
    .prepare('SELECT * FROM authorized_apps WHERE user_id = ? AND application_id = ?')
    .get(req.user.id, appId);
  if (existing) {
    db.prepare('UPDATE authorized_apps SET scopes = ? WHERE id = ?').run(JSON.stringify(scopes), existing.id);
    res.json(authorizedAppPublic(db.prepare('SELECT * FROM authorized_apps WHERE id = ?').get(existing.id)));
    return;
  }
  const id = snowflake();
  db.prepare(
    'INSERT INTO authorized_apps (id, user_id, application_id, scopes, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, req.user.id, appId, JSON.stringify(scopes), Date.now());
  res.status(201).json(authorizedAppPublic(db.prepare('SELECT * FROM authorized_apps WHERE id = ?').get(id)));
});

router.delete('/api/users/@me/authorized-apps/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM authorized_apps WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Authorized App');
  db.prepare('DELETE FROM authorized_apps WHERE id = ?').run(row.id);
  res.status(204).end();
});

router.delete('/api/users/@me/authorized-apps', authRequired, (req, res) => {
  db.prepare('DELETE FROM authorized_apps WHERE user_id = ?').run(req.user.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Passkeys (WebAuthn)
// ---------------------------------------------------------------------------

function passkeyPublic(row) {
  if (!row) return null;
  let transports = null;
  try {
    transports = row.transports ? JSON.parse(row.transports) : null;
  } catch {
    transports = null;
  }
  return {
    id: row.id,
    name: row.name || 'Passkey',
    credentialId: row.credential_id,
    transports,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
  };
}

router.get('/api/users/@me/passkeys', authRequired, (req, res) => {
  const rows = db
    .prepare("SELECT * FROM passkeys WHERE user_id = ? AND credential_id != '' AND credential_id NOT LIKE '%,%' ORDER BY created_at ASC")
    .all(req.user.id);
  res.json(rows.map(passkeyPublic));
});

router.post('/api/users/@me/passkeys/options', authRequired, async (req, res, next) => {
  if (enforceRateLimit(req, res, 'passkey-options', 30, 60000)) return;
  try {
    const { origin, rpID } = rpFromReq(req);
    const existing = db.prepare('SELECT credential_id FROM passkeys WHERE user_id = ?').all(req.user.id);
    const options = await generateRegistrationOptions({
      rpName: 'Parallax',
      rpID,
      userName: req.user.username,
      userID: new Uint8Array(Buffer.from(req.user.id)),
      attestationType: 'none',
      excludeCredentials: existing.filter((e) => e.credential_id && !e.credential_id.includes(',')).map((e) => ({ id: fromBase64url(e.credential_id), type: 'public-key' })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    });
    db.prepare('DELETE FROM passkey_challenges WHERE user_id = ? AND kind = ?').run(req.user.id, 'reg');
    db.prepare('INSERT INTO passkey_challenges (challenge, kind, user_id, expires_at) VALUES (?, ?, ?, ?)').run(
      options.challenge,
      'reg',
      req.user.id,
      Date.now() + 5 * 60 * 1000
    );
    res.json({ ...options, origin, rpID });
  } catch (err) {
    next(err);
  }
});

router.post('/api/users/@me/passkeys', authRequired, async (req, res, next) => {
  try {
    const body = req.body || {};
    const challenge = String(body.challenge || '');
    if (!challenge) throw httpError(400, 'challenge is required');
    const ch = db.prepare("SELECT * FROM passkey_challenges WHERE challenge = ? AND kind = 'reg'").get(challenge);
    if (!ch || ch.user_id !== req.user.id || ch.expires_at < Date.now()) {
      throw httpError(400, 'Invalid or expired passkey challenge');
    }
    const { origin, rpID } = rpFromReq(req);
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo) throw httpError(400, 'Passkey verification failed');
    const info = verification.registrationInfo;
    const credRaw = info.credentialID ?? info.credential?.id;
    const pubRaw = info.credentialPublicKey ?? info.credential?.publicKey;
    if (!credRaw || !pubRaw) throw httpError(400, 'Passkey verification failed');
    const credentialId = typeof credRaw === 'string' ? credRaw : base64url(credRaw);
    const publicKey = typeof pubRaw === 'string' ? pubRaw : base64url(pubRaw);
    const counter = info.counter ?? info.credential?.counter ?? 0;
    const transportsRaw = info.transports || body.response?.response?.transports || [];
    const transports = Array.isArray(transportsRaw) ? transportsRaw : [];
    const id = snowflake();
    db.prepare(
      'INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      req.user.id,
      credentialId,
      publicKey,
      Number(counter) || 0,
      JSON.stringify(transports),
      typeof body.name === 'string' ? body.name.trim().slice(0, 60) || 'Passkey' : 'Passkey',
      Date.now()
    );
    db.prepare('DELETE FROM passkey_challenges WHERE challenge = ?').run(challenge);
    res.status(201).json(passkeyPublic(db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id)));
  } catch (err) {
    next(err.status ? err : httpError(400, err.message || 'Passkey verification failed'));
  }
});

router.patch('/api/users/@me/passkeys/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM passkeys WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Passkey');
  const name = typeof (req.body || {}).name === 'string' ? (req.body || {}).name.trim().slice(0, 60) || row.name : row.name;
  db.prepare('UPDATE passkeys SET name = ? WHERE id = ?').run(name, row.id);
  res.json(passkeyPublic(db.prepare('SELECT * FROM passkeys WHERE id = ?').get(row.id)));
});

router.delete('/api/users/@me/passkeys/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM passkeys WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Passkey');
  db.prepare('DELETE FROM passkeys WHERE id = ?').run(row.id);
  res.status(204).end();
});

router.post('/api/auth/passkeys/options', async (req, res, next) => {
  try {
    const username = String((req.body || {}).username || '').trim();
    const user = username ? getUserByUsername(username) : null;
    const { origin, rpID } = rpFromReq(req);
    const creds = user
      ? db.prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ? AND credential_id != '' AND credential_id NOT LIKE '%,%'").all(user.id)
      : [];
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: creds.map((c) => ({ id: fromBase64url(c.credential_id), type: 'public-key' })),
      userVerification: 'required',
    });
    db.prepare('INSERT INTO passkey_challenges (challenge, kind, user_id, expires_at) VALUES (?, ?, ?, ?)').run(
      options.challenge,
      'auth',
      user ? user.id : null,
      Date.now() + 5 * 60 * 1000
    );
    res.json({ ...options, challenge: options.challenge, origin, rpID });
  } catch (err) {
    next(err);
  }
});

router.post('/api/auth/passkeys/login', async (req, res, next) => {
  try {
    const body = req.body || {};
    const challenge = String(body.challenge || '');
    if (!challenge) throw httpError(400, 'challenge is required');
    const ch = db.prepare("SELECT * FROM passkey_challenges WHERE challenge = ? AND kind = 'auth'").get(challenge);
    if (!ch || ch.expires_at < Date.now()) throw httpError(400, 'Invalid or expired passkey challenge');
    const credentialId = String(body.response?.id || body.response?.rawId || '');
    if (!credentialId) throw httpError(400, 'Invalid passkey response');
    const pk = db.prepare('SELECT * FROM passkeys WHERE credential_id = ?').get(credentialId);
    if (!pk || (ch.user_id && pk.user_id !== ch.user_id)) throw httpError(401, 'Unknown passkey');
    const user = getUserRow(pk.user_id);
    if (!user || user.disabled || user.deleted_at) throw httpError(403, 'Account unavailable');
    const { origin, rpID } = rpFromReq(req);
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      authenticator: {
        credentialID: fromBase64url(pk.credential_id),
        credentialPublicKey: new Uint8Array(Buffer.from(pk.public_key, 'base64url')),
        counter: pk.counter || 0,
      },
      requireUserVerification: true,
    });
    if (!verification.verified) throw httpError(401, 'Passkey verification failed');
    db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(
      verification.authenticationInfo?.newCounter ?? (pk.counter || 0) + 1,
      Date.now(),
      pk.id
    );
    db.prepare('DELETE FROM passkey_challenges WHERE challenge = ?').run(challenge);
    const auth = issueAuth(user, req);
    res.json(authPayload(auth, selfUser));
  } catch (err) {
    next(err.status ? err : httpError(401, err.message || 'Passkey verification failed'));
  }
});

// ---------------------------------------------------------------------------
// QR login
// ---------------------------------------------------------------------------

const QR_TTL = 2 * 60 * 1000;

router.post('/api/auth/qr', (req, res) => {
  const id = snowflake();
  const code = crypto.randomBytes(6).toString('hex');
  const now = Date.now();
  const expiresAt = now + QR_TTL;
  db.prepare(
    "INSERT INTO qr_login_requests (id, code, status, created_at, expires_at) VALUES (?, ?, 'pending', ?, ?)"
  ).run(id, code, now, expiresAt);
  res.status(201).json({
    id,
    code,
    status: 'pending',
    qrUrl: `${baseUrl()}/qr/${id}?code=${code}`,
    expiresAt,
  });
});

router.get('/api/auth/qr/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM qr_login_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown QR request');
  const code = String(req.query.code || '');
  if (row.code !== code) throw httpError(403, 'Invalid QR code');
  const expired = row.expires_at < Date.now();
  if (row.status === 'consumed') {
    res.json({ status: 'consumed' });
    return;
  }
  if (row.status === 'denied') {
    res.json({ status: 'denied' });
    return;
  }
  // Expiry is checked BEFORE any token delivery, even for approved requests.
  if (expired) {
    db.prepare("UPDATE qr_login_requests SET status = 'expired' WHERE id = ? AND status IN ('pending','approved')").run(row.id);
    res.json({ status: 'expired' });
    return;
  }
  if (row.status === 'approved' && row.token) {
    db.prepare("UPDATE qr_login_requests SET status = 'consumed', consumed_at = ? WHERE id = ?").run(Date.now(), row.id);
    const user = getUserRow(row.user_id);
    res.json({
      status: 'consumed',
      token: row.token,
      user: user ? selfUser(user) : null,
      ...(user && !user.email_verified ? { emailVerificationRequired: true, verifyEmailPath: '/verify-email' } : {}),
    });
    return;
  }
  res.json({ status: row.status, expiresAt: row.expires_at });
});

router.post('/api/auth/qr/:id/approve', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM qr_login_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown QR request');
  if (row.code !== String((req.body || {}).code || '')) throw httpError(403, 'Invalid QR code');
  if (row.status !== 'pending') throw httpError(409, 'QR request is no longer pending');
  if (row.expires_at < Date.now()) {
    db.prepare("UPDATE qr_login_requests SET status = 'expired' WHERE id = ?").run(row.id);
    throw httpError(410, 'QR request expired');
  }
  const auth = issueAuth(getUserRow(req.user.id), req);
  db.prepare(
    "UPDATE qr_login_requests SET status = 'approved', user_id = ?, token = ?, approved_at = ? WHERE id = ?"
  ).run(req.user.id, auth.token, Date.now(), row.id);
  res.json({ status: 'approved', expiresAt: row.expires_at });
});

router.post('/api/auth/qr/:id/deny', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM qr_login_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown QR request');
  if (row.code !== String((req.body || {}).code || '')) throw httpError(403, 'Invalid QR code');
  if (row.status !== 'pending') throw httpError(409, 'QR request is no longer pending');
  db.prepare("UPDATE qr_login_requests SET status = 'denied' WHERE id = ?").run(row.id);
  res.json({ status: 'denied' });
});

export default router;
