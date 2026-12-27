import express from 'express';
import { db, getUserRow, getFriendIds } from '../db.js';
import { authRequired, hashPassword, signToken, verifyPassword } from '../auth.js';
import { cleanText, httpError, normalizeHexColor, publicUser, customStatusPublic, snowflake } from '../util.js';
import { selfUser, userWithLivePresence } from '../serialize.js';
import { uploadImage, saveUploadedFile } from '../storage.js';
import { broadcastPresenceForUser } from '../hub.js';
import { setStatus, VALID_STATUS, getStatus, visibleStatus } from '../presence.js';

const router = express.Router();

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_USERNAMES = new Set(['me', 'everyone', 'here', 'system', 'parallax', 'admin']);

function validateRegistration(body) {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  let displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!USERNAME_RE.test(username)) {
    throw httpError(400, 'Username must be 2-32 characters: letters, numbers, dots, dashes, underscores');
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) throw httpError(400, 'That username is reserved');
  if (!EMAIL_RE.test(email) || email.length > 254) throw httpError(400, 'Invalid email address');
  if (password.length < 6 || password.length > 128) throw httpError(400, 'Password must be 6-128 characters');
  if (!displayName) displayName = username;
  if (displayName.length > 32) throw httpError(400, 'Display name must be at most 32 characters');
  return { username, email, password, displayName };
}

function uniqueViolation(err) {
  return err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT');
}

router.post('/api/auth/register', (req, res) => {
  const body = req.body || {};
  const { username, email, password, displayName } = validateRegistration(body);
  const id = snowflake();
  const now = Date.now();
  try {
    db.prepare(
      'INSERT INTO users (id, username, email, password_hash, display_name, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, username, email, hashPassword(password), displayName, null, now);
  } catch (err) {
    if (uniqueViolation(err)) {
      const msg = /username/i.test(err.message) ? 'Username is already taken' : 'Email is already registered';
      throw httpError(409, msg);
    }
    throw err;
  }
  const user = getUserRow(id);
  res.status(201).json({ token: signToken(user), user: selfUser(user) });
});

router.post('/api/auth/login', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.login || body.email || body.username || '').trim().toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!identifier || !password) throw httpError(400, 'Email/username and password are required');
  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?')
    .get(identifier, identifier);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw httpError(401, 'Invalid credentials');
  }
  res.json({ token: signToken(user), user: selfUser(user) });
});

router.get('/api/users/@me', authRequired, (req, res) => {
  res.json(selfUser(req.user));
});

router.patch('/api/users/@me', authRequired, (req, res) => {
  const body = req.body || {};
  const sets = [];
  const args = [];
  let presenceChanged = false;
  let customStatusChanged = false;

  if (Object.prototype.hasOwnProperty.call(body, 'displayName')) {
    const dn = cleanText(body.displayName, { min: 1, max: 32, field: 'displayName' });
    sets.push('display_name = ?');
    args.push(dn);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'bio')) {
    const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 190) : '';
    sets.push('bio = ?');
    args.push(bio);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'pronouns')) {
    const pronouns = typeof body.pronouns === 'string' ? body.pronouns.trim().slice(0, 40) : '';
    sets.push('pronouns = ?');
    args.push(pronouns);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'accentColor')) {
    const color = normalizeHexColor(body.accentColor);
    sets.push('accent_color = ?');
    args.push(color);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'customStatus')) {
    const cs = body.customStatus;
    customStatusChanged = true;
    if (cs === null) {
      sets.push('custom_status_text = NULL', 'custom_status_emoji = NULL', 'custom_status_expires = NULL');
    } else if (typeof cs === 'object') {
      const text = typeof cs.text === 'string' ? cs.text.trim().slice(0, 128) : '';
      const emoji = typeof cs.emoji === 'string' ? cs.emoji.trim().slice(0, 32) : null;
      const expiresRaw = cs.expiresAt;
      let expiresAt = null;
      if (expiresRaw !== null && expiresRaw !== undefined && expiresRaw !== '') {
        const n = Number(expiresRaw);
        if (!Number.isFinite(n) || n <= Date.now()) throw httpError(400, 'customStatus.expiresAt must be a future timestamp');
        expiresAt = Math.trunc(n);
      }
      if (!text && !emoji) {
        sets.push('custom_status_text = NULL', 'custom_status_emoji = NULL', 'custom_status_expires = NULL');
      } else {
        sets.push('custom_status_text = ?', 'custom_status_emoji = ?', 'custom_status_expires = ?');
        args.push(text || null, emoji || null, expiresAt);
      }
    } else {
      throw httpError(400, 'customStatus must be an object or null');
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'presence')) {
    if (!VALID_STATUS.has(body.presence)) throw httpError(400, 'Invalid presence');
    sets.push('presence = ?');
    args.push(body.presence);
    setStatus(req.user.id, body.presence);
    presenceChanged = true;
  }
  if (sets.length) {
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...args, req.user.id);
  }
  const updated = getUserRow(req.user.id);
  if (presenceChanged || customStatusChanged) {
    broadcastPresenceForUser(req.user.id, {
      status: presenceChanged ? getStatus(req.user.id) : getStatus(req.user.id),
      customStatus: customStatusChanged ? customStatusPublic(updated) : undefined,
    });
  }
  res.json(selfUser(updated));
});

router.put('/api/users/@me/avatar', authRequired, uploadImage.single('file'), (req, res) => {
  const saved = saveUploadedFile(req.file, { imagesOnly: true });
  const url = `/uploads/${saved.storedName}`;
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(url, req.user.id);
  res.json(selfUser(getUserRow(req.user.id)));
});

router.delete('/api/users/@me/avatar', authRequired, (req, res) => {
  db.prepare('UPDATE users SET avatar = NULL WHERE id = ?').run(req.user.id);
  res.json(selfUser(getUserRow(req.user.id)));
});

router.put('/api/users/@me/banner', authRequired, uploadImage.single('file'), (req, res) => {
  const saved = saveUploadedFile(req.file, { imagesOnly: true });
  const url = `/uploads/${saved.storedName}`;
  db.prepare('UPDATE users SET banner = ? WHERE id = ?').run(url, req.user.id);
  res.json(selfUser(getUserRow(req.user.id)));
});

router.delete('/api/users/@me/banner', authRequired, (req, res) => {
  db.prepare('UPDATE users SET banner = NULL WHERE id = ?').run(req.user.id);
  res.json(selfUser(getUserRow(req.user.id)));
});

router.get('/api/users/:id', authRequired, (req, res) => {
  const user = getUserRow(req.params.id);
  if (!user) throw httpError(404, 'Unknown User');
  const friend = !!db
    .prepare('SELECT 1 AS ok FROM friends WHERE user_id = ? AND friend_id = ?')
    .get(req.user.id, user.id);
  const payload = userWithLivePresence(user);
  if (friend) {
    payload.mutualFriends = 1;
  }
  res.json(payload);
});

export default router;
