import express from 'express';
import crypto from 'node:crypto';
import { db, getUserRow } from '../db.js';
import { authRequired, authRequiredPending, authPayload, hashPassword, hashToken, issueAuth, verifyPassword } from '../auth.js';
import { issueEmailToken, findEmailToken, consumeEmailToken, VERIFY_TTL_MS, RESET_TTL_MS } from '../emailTokens.js';
import { sendVerificationEmail } from '../mailer.js';
import { cleanText, httpError, normalizeHexColor, publicUser, customStatusPublic, snowflake, asyncRoute } from '../util.js';
import { selfUser, userWithLivePresence, canViewProfile } from '../serialize.js';
import { uploadImage, saveUploadedFile } from '../storage.js';
import { broadcastPresenceForUser } from '../hub.js';
import { setStatus, VALID_STATUS, getStatus } from '../presence.js';
import { verifyTotpStep } from '../totp.js';
import { clearLoginFailures, loginFailureBlocked, recordLoginFailure } from '../ratelimit.js';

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

/**
 * Common login response. Unverified accounts still receive a restricted token so
 * the client can reach /verify-email and resend; every other route refuses it
 * with 403 EMAIL_NOT_VERIFIED until the email is confirmed.
 */
function authResponse(auth) {
  return authPayload(auth, selfUser);
}

router.post('/api/auth/register', asyncRoute(async (req, res) => {
  const body = req.body || {};
  const { username, email, password, displayName } = validateRegistration(body);
  let dob = null;
  if (body.dob !== undefined && body.dob !== null && body.dob !== '') {
    dob = String(body.dob).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw httpError(400, 'dob must be YYYY-MM-DD');
  }
  const termsAcceptedAt = body.termsAccepted || body.terms === true ? Date.now() : null;
  const id = snowflake();
  const now = Date.now();
  try {
    db.prepare(
      'INSERT INTO users (id, username, email, password_hash, display_name, avatar, created_at, dob, terms_accepted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, username, email, hashPassword(password), displayName, null, now, dob, termsAcceptedAt);
  } catch (err) {
    if (uniqueViolation(err)) {
      throw httpError(409, 'Username or email is already in use');
    }
    throw err;
  }
  // Compulsory email verification: the account starts unverified. A session is
  // issued so the client can land on /verify-email and request a resend; every
  // other authenticated route rejects with 403 EMAIL_NOT_VERIFIED until verified.
  let emailDelivery = 'not-requested';
  const { token, expiresAt } = issueEmailToken(id, 'email_verify', VERIFY_TTL_MS);
  const delivery = await sendVerificationEmail({ to: email, username, token });
  emailDelivery = delivery.delivery;
  const auth = issueAuth(getUserRow(id), req);
  res.status(201).json({
    token: auth.token,
    user: selfUser(auth.user),
    emailVerificationRequired: true,
    verificationExpiresAt: expiresAt,
    emailDelivery,
  });
}));

router.post('/api/auth/login', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.login || body.email || body.username || '').trim().toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!identifier || !password) throw httpError(400, 'Email/username and password are required');
  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?')
    .get(identifier, identifier);
  const acctKey = user ? `acct:${user.id}` : `login:${identifier}`;
  const loginKey = `login:${identifier}`;
  if (loginFailureBlocked(acctKey, res) || loginFailureBlocked(loginKey, res)) return;
  if (!user || user.deleted_at || !verifyPassword(password, user.password_hash)) {
    recordLoginFailure(acctKey);
    recordLoginFailure(loginKey);
    throw httpError(401, 'Invalid credentials');
  }
  if (user.disabled) throw httpError(403, 'Account disabled');
  clearLoginFailures(acctKey);
  clearLoginFailures(loginKey);
  if (user.totp_enabled) {
    const challengeId = snowflake();
    const challengeToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    db.prepare(
      'INSERT INTO login_challenges (id, user_id, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(challengeId, user.id, hashToken(challengeToken), now + 5 * 60 * 1000, now);
    res.json({ mfaRequired: true, challengeId, challengeToken, expiresAt: now + 5 * 60 * 1000 });
    return;
  }
  const auth = issueAuth(user, req);
  res.json(authResponse(auth));
});

router.post('/api/auth/login/2fa', (req, res) => {
  const body = req.body || {};
  const challengeId = String(body.challengeId || '');
  const challengeToken = String(body.challengeToken || '');
  if (!challengeId || !challengeToken) throw httpError(400, 'challengeId and challengeToken are required');
  const ch = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(challengeId);
  if (!ch || ch.used || ch.expires_at < Date.now() || ch.token_hash !== hashToken(challengeToken)) {
    throw httpError(401, 'Invalid or expired challenge');
  }
  const user = getUserRow(ch.user_id);
  if (!user || user.disabled || user.deleted_at) throw httpError(401, 'Invalid credentials');
  const failKey = `acct2fa:${user.id}`;
  if (loginFailureBlocked(failKey, res)) return;
  let ok = false;
  let usedStep = null;
  if (typeof body.code === 'string') {
    const step = verifyTotpStep(user.totp_secret, body.code);
    if (step !== null && step > (user.totp_last_step || 0)) {
      ok = true;
      usedStep = step;
    }
  }
  if (!ok && typeof body.backupCode === 'string' && body.backupCode.trim()) {
    const hash = hashToken(body.backupCode.trim().toUpperCase());
    const row = db
      .prepare('SELECT * FROM backup_codes WHERE user_id = ? AND code_hash = ? AND used = 0')
      .get(user.id, hash);
    if (row) {
      db.prepare('UPDATE backup_codes SET used = 1 WHERE user_id = ? AND code_hash = ?').run(user.id, hash);
      ok = true;
    }
  }
  if (!ok) {
    recordLoginFailure(failKey);
    throw httpError(401, 'Invalid code');
  }
  clearLoginFailures(failKey);
  if (usedStep !== null) db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(usedStep, user.id);
  db.prepare('UPDATE login_challenges SET used = 1 WHERE id = ?').run(ch.id);
  const auth = issueAuth(user, req);
  res.json(authResponse(auth));
});

router.get('/api/users/@me', authRequiredPending, (req, res) => {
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
    const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 300) : '';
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
  if (Object.prototype.hasOwnProperty.call(body, 'activity')) {
    if (body.activity === null) {
      sets.push('activity = NULL');
    } else if (typeof body.activity === 'object' && body.activity.name) {
      const a = {
        type: Number.isInteger(Number(body.activity.type)) ? Number(body.activity.type) : 0,
        name: String(body.activity.name).slice(0, 128),
        details: body.activity.details ? String(body.activity.details).slice(0, 128) : null,
        state: body.activity.state ? String(body.activity.state).slice(0, 128) : null,
        url: typeof body.activity.url === 'string' ? body.activity.url.slice(0, 512) : null,
        startedAt: Number(body.activity.startedAt) || Date.now(),
      };
      sets.push('activity = ?');
      args.push(JSON.stringify(a));
    } else {
      throw httpError(400, 'activity must be an object with a name or null');
    }
    presenceChanged = true;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'guildFolders')) {
    if (!Array.isArray(body.guildFolders) || body.guildFolders.length > 50) {
      throw httpError(400, 'guildFolders must be an array of up to 50 folders');
    }
    const folders = body.guildFolders.map((f, i) => {
      if (!f || typeof f !== 'object') throw httpError(400, `guildFolders[${i}] must be an object`);
      return {
        id: String(f.id || `folder-${i}`).slice(0, 64),
        name: typeof f.name === 'string' ? f.name.slice(0, 100) : '',
        color: typeof f.color === 'string' ? f.color.slice(0, 32) : null,
        guildIds: Array.isArray(f.guildIds) ? f.guildIds.map(String).slice(0, 200) : [],
      };
    });
    sets.push('guild_folders = ?');
    args.push(JSON.stringify(folders));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'guildOrder')) {
    if (!Array.isArray(body.guildOrder) || body.guildOrder.length > 1000) {
      throw httpError(400, 'guildOrder must be an array of guild ids');
    }
    sets.push('guild_order = ?');
    args.push(JSON.stringify(body.guildOrder.map(String)));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'profileVisibility')) {
    if (!['everyone', 'small_servers', 'friends'].includes(body.profileVisibility)) {
      throw httpError(400, 'profileVisibility must be everyone, small_servers or friends');
    }
    sets.push('profile_visibility = ?');
    args.push(body.profileVisibility);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'pinnedDms')) {
    if (!Array.isArray(body.pinnedDms) || body.pinnedDms.length > 200) {
      throw httpError(400, 'pinnedDms must be an array of channel ids');
    }
    sets.push('pinned_dms = ?');
    args.push(JSON.stringify([...new Set(body.pinnedDms.map(String))]));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'pinnedChannels')) {
    if (!Array.isArray(body.pinnedChannels) || body.pinnedChannels.length > 300) {
      throw httpError(400, 'pinnedChannels must be an array of channel ids');
    }
    sets.push('pinned_channels = ?');
    args.push(JSON.stringify([...new Set(body.pinnedChannels.map(String))]));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'displayNameStyle')) {
    const allowed = ['classic', 'blocks', 'mainframe', 'journal', 'gummy', 'prism'];
    if (body.displayNameStyle !== null && !allowed.includes(body.displayNameStyle)) {
      throw httpError(400, 'displayNameStyle must be classic, blocks, mainframe, journal, gummy, prism or null');
    }
    sets.push('display_name_style = ?');
    args.push(body.displayNameStyle);
  }
  for (const field of ['avatarDecoration', 'nameplate', 'profileEffect']) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      const v = body[field];
      if (v !== null && (typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.trim()))) {
        throw httpError(400, `${field} must be a preset id (letters/numbers/_/-) or null`);
      }
      const col = field === 'avatarDecoration' ? 'avatar_decoration' : field === 'nameplate' ? 'nameplate' : 'profile_effect';
      sets.push(`${col} = ?`);
      args.push(v === null ? null : v.trim());
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'profileWidgets')) {
    if (!Array.isArray(body.profileWidgets) || body.profileWidgets.length > 6) {
      throw httpError(400, 'profileWidgets must be an array of up to 6 widgets');
    }
    const types = ['text', 'activity', 'badges', 'connections'];
    const widgets = body.profileWidgets.map((w, i) => {
      if (!w || typeof w !== 'object' || Array.isArray(w)) throw httpError(400, `profileWidgets[${i}] must be an object`);
      if (!types.includes(w.type)) throw httpError(400, `profileWidgets[${i}].type must be text, activity, badges or connections`);
      if (w.type === 'text') {
        const text = typeof w.text === 'string' ? w.text.trim().slice(0, 200) : '';
        return { type: 'text', text };
      }
      return { type: w.type };
    });
    sets.push('profile_widgets = ?');
    args.push(JSON.stringify(widgets));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'gameCollection')) {
    const gc = body.gameCollection;
    if (!gc || typeof gc !== 'object' || Array.isArray(gc)) {
      throw httpError(400, 'gameCollection must be an object');
    }
    const cleanList = (v, max) =>
      Array.isArray(v) ? [...new Set(v.map((x) => String(x || '').trim().slice(0, 60)).filter(Boolean))].slice(0, max) : [];
    const normalized = {
      favorite: typeof gc.favorite === 'string' ? gc.favorite.trim().slice(0, 60) : '',
      liked: cleanList(gc.liked, 20),
      wantToPlay: cleanList(gc.wantToPlay, 20),
      rotation: cleanList(gc.rotation, 5),
    };
    sets.push('game_collection = ?');
    args.push(JSON.stringify(normalized));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'analyticsOptOut')) {
    if (typeof body.analyticsOptOut !== 'boolean') throw httpError(400, 'analyticsOptOut must be a boolean');
    sets.push('analytics_opt_out = ?');
    args.push(body.analyticsOptOut ? 1 : 0);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'friendRequestRule')) {
    if (!['everyone', 'server_members', 'friends_of_friends'].includes(body.friendRequestRule)) {
      throw httpError(400, 'friendRequestRule must be everyone, server_members or friends_of_friends');
    }
    sets.push('friend_request_rule = ?');
    args.push(body.friendRequestRule);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'friendOnlineNotify')) {
    const v = body.friendOnlineNotify;
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      throw httpError(400, 'friendOnlineNotify must be an object');
    }
    if (Object.prototype.hasOwnProperty.call(v, 'enabled') && typeof v.enabled !== 'boolean') {
      throw httpError(400, 'friendOnlineNotify.enabled must be a boolean');
    }
    if (Object.prototype.hasOwnProperty.call(v, 'fromFriends') && typeof v.fromFriends !== 'boolean') {
      throw httpError(400, 'friendOnlineNotify.fromFriends must be a boolean');
    }
    if (Object.prototype.hasOwnProperty.call(v, 'frequency') && !['all', 'friends_only', 'off'].includes(v.frequency)) {
      throw httpError(400, 'friendOnlineNotify.frequency must be all, friends_only or off');
    }
    const normalized = {
      enabled: v.enabled !== false,
      frequency: v.frequency || 'all',
      fromFriends: v.fromFriends !== false,
    };
    sets.push('friend_online_notify = ?');
    args.push(JSON.stringify(normalized));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'allowDms')) {
    if (!['everyone', 'friends', 'server_members'].includes(body.allowDms)) {
      throw httpError(400, 'allowDms must be everyone, friends or server_members');
    }
    sets.push('allow_dms = ?');
    args.push(body.allowDms);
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
  const visible = canViewProfile(req.user.id, user);
  const payload = userWithLivePresence(user);
  if (!visible) {
    payload.bio = '';
    payload.bioHidden = true;
  } else {
    payload.bioHidden = false;
  }
  const connRows = visible
    ? req.params.id === req.user.id
      ? db.prepare('SELECT * FROM connections WHERE user_id = ? ORDER BY created_at ASC').all(user.id)
      : db.prepare('SELECT * FROM connections WHERE user_id = ? AND visibility = 1 ORDER BY created_at ASC').all(user.id)
    : [];
  payload.connections = connRows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name || r.type,
    url: r.url || null,
    username: r.username || null,
    verified: !!r.verified,
    visibility: r.visibility,
    createdAt: r.created_at,
    updatedAt: r.updated_at || r.created_at,
  }));
  if (!visible) payload.connectionsHidden = true;
  if (friend) payload.mutualFriends = 1;
  res.json(payload);
});

export default router;
