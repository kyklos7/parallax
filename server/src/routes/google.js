/**
 * Google OAuth sign-in + account linking.
 *
 * Flow:
 *   1. Browser → GET /api/auth/google/start?returnTo=/path   (or POST /api/auth/google/link for a signed-in user)
 *      → server stores a single-use `state` (10 min TTL) and 302s to Google.
 *   2. Google → GET /api/auth/google/callback?code&state
 *      → server consumes state, exchanges code, fetches userinfo (verified email required),
 *        finds/creates/links the account, stores a single-use ticket (2 min) and
 *        302s back to the web app: {WEB_URL}{returnTo}?google_ticket=...
 *   3. SPA → POST /api/auth/google/exchange {ticket} → { token, user, emailVerificationRequired }
 *
 * Routes return 503 when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set.
 * Linking never merges two accounts silently: an email that already belongs to
 * another Parallax account with a different google_id is a conflict.
 */
import express from 'express';
import crypto from 'node:crypto';
import { db, getUserRow } from '../db.js';
import { authRequired, authPayload, hashPassword, issueAuth, verifyToken } from '../auth.js';
import { httpError, snowflake, publicUser } from '../util.js';
import { selfUser } from '../serialize.js';
import { WEB_URL } from '../config.js';
import {
  googleEnabled,
  buildAuthUrl,
  exchangeCode,
  fetchUserInfo,
  deriveUsername,
  deriveDisplayName,
} from '../google.js';

const router = express.Router();

const STATE_TTL_MS = 10 * 60 * 1000;
const TICKET_TTL_MS = 2 * 60 * 1000;
const SIGNUP_TTL_MS = 15 * 60 * 1000;
const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;
const RESERVED_USERNAMES = new Set(['me', 'everyone', 'here', 'system', 'parallax', 'admin']);

function notConfigured(res) {
  res.status(503).json({ error: 'Google sign-in is not configured on this server', code: 'GOOGLE_NOT_CONFIGURED' });
}

/** Only allow same-origin relative paths as a post-OAuth return target. */
function safeReturnTo(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return '/';
  if (s.length > 300) return '/';
  return s;
}

function createState({ intent = 'login', userId = null, returnTo = '/' }) {
  const state = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM oauth_states WHERE expires_at < ?').run(now);
  db.prepare(
    'INSERT INTO oauth_states (state, intent, user_id, return_to, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(state, intent, userId, returnTo, now, now + STATE_TTL_MS);
  return state;
}

function createTicket(userId, returnTo) {
  const ticket = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM oauth_tickets WHERE expires_at < ?').run(now);
  db.prepare(
    'INSERT INTO oauth_tickets (ticket, user_id, return_to, created_at, expires_at, used) VALUES (?, ?, ?, ?, ?, 0)'
  ).run(ticket, userId, returnTo, now, now + TICKET_TTL_MS);
  return ticket;
}

function createSignupTicket({ googleId, email, name, picture, returnTo, suggestedUsername }) {
  const ticket = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM google_signup_tickets WHERE expires_at < ?').run(now);
  db.prepare(
    `INSERT INTO google_signup_tickets (ticket, google_id, email, name, picture, return_to, suggested_username, created_at, expires_at, used)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(ticket, googleId, email, name || null, picture || null, returnTo, suggestedUsername || null, now, now + SIGNUP_TTL_MS);
  return ticket;
}

function uniqueUsername(existingSet, candidate) {
  const clean = String(candidate || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 32);
  let base = clean;
  if (base.length < 2 || RESERVED_USERNAMES.has(base)) base = `user_${crypto.randomBytes(3).toString('hex')}`;
  const taken = (u) => RESERVED_USERNAMES.has(u.toLowerCase()) || (existingSet && existingSet.has(u.toLowerCase()));
  let out = base;
  let n = 0;
  while (taken(out)) {
    n += 1;
    const suffix = `_${crypto.randomInt(1000, 9999)}${n > 1 ? `_${n}` : ''}`;
    out = `${base.slice(0, 32 - suffix.length)}${suffix}`;
  }
  return out;
}

function webRedirect(res, pathname, params = {}) {
  const url = new URL(pathname, WEB_URL + '/');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  res.redirect(302, url.toString());
}

function fail(res, returnTo, code, message) {
  const base = safeReturnTo(returnTo) === '/' ? '/login' : safeReturnTo(returnTo);
  webRedirect(res, base, { google_error: code, google_error_message: message || undefined });
}

// ---- 1. Start (login/signup) ------------------------------------------------
router.get('/api/auth/google/start', (req, res) => {
  if (!googleEnabled()) return notConfigured(res);
  const returnTo = safeReturnTo(req.query.returnTo || req.query.return_to || '/');
  const state = createState({ intent: 'login', returnTo });
  res.redirect(302, buildAuthUrl({ state }));
});

// ---- 1b. Start (link to the signed-in account) ------------------------------
router.post('/api/auth/google/link', authRequired, (req, res) => {
  if (!googleEnabled()) return notConfigured(res);
  if (req.user.google_id) throw httpError(409, 'Google is already linked to this account');
  const body = req.body || {};
  const returnTo = safeReturnTo(body.returnTo || body.return_to || '/');
  const state = createState({ intent: 'link', userId: req.user.id, returnTo });
  res.json({ url: buildAuthUrl({ state, prompt: 'consent' }), state, expiresAt: Date.now() + STATE_TTL_MS });
});

// ---- 2. Callback ------------------------------------------------------------
router.get('/api/auth/google/callback', async (req, res, next) => {
  if (!googleEnabled()) return notConfigured(res);
  const { code, state, error: oauthError } = req.query || {};
  if (oauthError) return fail(res, '/', 'google_denied', 'Google sign-in was cancelled');
  if (typeof state !== 'string' || !state) return fail(res, '/', 'google_state', 'Missing OAuth state');
  if (typeof code !== 'string' || !code) return fail(res, '/', 'google_code', 'Missing authorization code');

  const st = db.prepare('SELECT * FROM oauth_states WHERE state = ?').get(state);
  db.prepare('DELETE FROM oauth_states WHERE state = ?').run(state);
  if (!st || st.expires_at < Date.now()) {
    return fail(res, '/', 'google_state', 'That sign-in link expired. Please try again');
  }
  const returnTo = safeReturnTo(st.return_to);
  try {
    const tokens = await exchangeCode(code);
    const info = await fetchUserInfo(tokens.access_token);
    const rawEmail = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
    const emailVerified = info.email_verified === true || info.email_verified === 'true';
    const googleId = String(info.sub || '');
    if (!googleId || !rawEmail) return fail(res, returnTo, 'google_email', 'Google did not return an email address');
    if (!emailVerified) {
      return fail(res, returnTo, 'google_email_unverified', 'Your Google email address is not verified');
    }

    let user = null;

    if (st.intent === 'link') {
      const current = st.user_id ? getUserRow(st.user_id) : null;
      if (!current || current.deleted_at || current.disabled) {
        return fail(res, '/login', 'google_account', 'That account is not available');
      }
      if (current.google_id) {
        return fail(res, returnTo, 'google_linked_other', 'Google is already linked to this account');
      }
      const conflict = db
        .prepare('SELECT id FROM users WHERE google_id = ? AND id != ?')
        .get(googleId, current.id);
      if (conflict) return fail(res, returnTo, 'google_conflict', 'That Google account is already linked to another Parallax account');
      // Linking a different email address is allowed but never renames the account.
      if (rawEmail !== String(current.email || '').toLowerCase()) {
        const emailOwner = db.prepare('SELECT id FROM users WHERE lower(email) = ? AND id != ?').get(rawEmail, current.id);
        if (emailOwner) {
          return fail(res, returnTo, 'google_conflict', 'That Google email belongs to another Parallax account');
        }
      }
      db.prepare('UPDATE users SET google_id = ?, google_linked_at = ?, google_email = ? WHERE id = ?').run(
        googleId,
        Date.now(),
        rawEmail,
        current.id
      );
      user = getUserRow(current.id);
    } else {
      // Login / signup: prefer the google_id match, then verified email.
      user = db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId) || null;
      if (!user) user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(rawEmail) || null;
      if (user) {
        if (user.deleted_at) return fail(res, '/login', 'google_account', 'That account is not available');
        if (user.disabled) return fail(res, '/login', 'google_account', 'That account is disabled');
        if (user.google_id && user.google_id !== googleId) {
          return fail(res, '/login', 'google_conflict', 'That email is already linked to a different Google account');
        }
        db.prepare(
          'UPDATE users SET google_id = ?, google_linked_at = COALESCE(google_linked_at, ?), google_email = ?, email_verified = 1 WHERE id = ?'
        ).run(googleId, Date.now(), rawEmail, user.id);
        user = getUserRow(user.id);
      } else {
        // Brand-new Google identity: never auto-create a user. Issue a
        // short-lived ticket and let the SPA collect username + display name.
        const existing = new Set(
          db.prepare('SELECT lower(username) AS u FROM users').all().map((r) => r.u)
        );
        const suggested = uniqueUsername(existing, deriveUsername({ email: rawEmail, name: info.name, existing }));
        const suggestedDisplay = deriveDisplayName({ name: info.name, username: suggested });
        const sticket = createSignupTicket({
          googleId,
          email: rawEmail,
          name: info.name || '',
          picture: info.picture || '',
          returnTo,
          suggestedUsername: suggested,
        });
        webRedirect(res, '/finish-signup', { ticket: sticket });
        return;
      }
    }

    if (!user) return fail(res, '/login', 'google_failed', 'Google sign-in failed');
    const ticket = createTicket(user.id, returnTo);
    webRedirect(res, returnTo, { google_ticket: ticket });
  } catch (err) {
    console.error('[parallax] google callback failed:', err && err.message);
    if (err && err.status) return fail(res, returnTo, 'google_failed', err.message || 'Google sign-in failed');
    next(err);
  }
});

// ---- 3. Exchange the short-lived ticket for a normal session ----------------
router.post('/api/auth/google/exchange', (req, res) => {
  if (!googleEnabled()) return notConfigured(res);
  const ticket = String((req.body || {}).ticket || '');
  if (!ticket) throw httpError(400, 'ticket is required');
  const row = db.prepare('SELECT * FROM oauth_tickets WHERE ticket = ?').get(ticket);
  if (!row || row.used || row.expires_at < Date.now()) {
    throw httpError(400, 'Invalid or expired Google sign-in ticket');
  }
  db.prepare('UPDATE oauth_tickets SET used = 1 WHERE ticket = ?').run(ticket);
  const user = getUserRow(row.user_id);
  if (!user || user.deleted_at) throw httpError(401, 'Account unavailable');
  if (user.disabled) throw httpError(403, 'Account disabled');
  const auth = issueAuth(user, req);
  res.json({ ...authPayload(auth, selfUser), returnTo: safeReturnTo(row.return_to) });
});

// ---- 3b. Finish a pending Google signup (pick username + display name) ------
router.post('/api/auth/google/complete', (req, res) => {
  if (!googleEnabled()) return notConfigured(res);
  const body = req.body || {};
  const ticket = String(body.signupTicket || body.ticket || '');
  if (!ticket) throw httpError(400, 'signupTicket is required');
  const row = db.prepare('SELECT * FROM google_signup_tickets WHERE ticket = ?').get(ticket);
  if (!row || row.used || row.expires_at < Date.now()) {
    throw httpError(400, 'This sign-up link expired. Please continue with Google again', { code: 'GOOGLE_SIGNUP_EXPIRED' });
  }
  const usernameRaw = String(body.username || '').trim();
  if (!USERNAME_RE.test(usernameRaw)) {
    throw httpError(400, 'Username must be 2-32 characters: letters, numbers, dots, dashes, underscores');
  }
  const username = usernameRaw.toLowerCase();
  if (RESERVED_USERNAMES.has(username)) throw httpError(400, 'That username is reserved');
  const displayName = String(body.displayName || '').trim() || username;
  if (displayName.length > 32) throw httpError(400, 'Display name must be at most 32 characters');
  // The Google identity may have been claimed by a different sign-in in the
  // meantime — never silently merge or overwrite.
  const existingByGoogle = db.prepare('SELECT id FROM users WHERE google_id = ?').get(row.google_id);
  if (existingByGoogle) {
    db.prepare('UPDATE google_signup_tickets SET used = 1 WHERE ticket = ?').run(ticket);
    throw httpError(409, 'That Google account is already linked to a Parallax account');
  }
  const existingByEmail = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(row.email);
  if (existingByEmail) {
    db.prepare('UPDATE google_signup_tickets SET used = 1 WHERE ticket = ?').run(ticket);
    throw httpError(409, 'An account with that email already exists. Sign in instead');
  }
  const taken = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username);
  if (taken) throw httpError(409, 'That username is already taken', { code: 'USERNAME_TAKEN' });
  const id = snowflake();
  const now = Date.now();
  try {
    db.prepare(
      `INSERT INTO users (id, username, email, password_hash, display_name, avatar, created_at, email_verified, google_id, google_linked_at, google_email, terms_accepted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?, ?)`
    ).run(id, username, row.email, '', displayName, now, row.google_id, now, row.email, now);
  } catch (err) {
    if (String(err && err.code).startsWith('SQLITE_CONSTRAINT')) {
      throw httpError(409, 'That username or email is already in use');
    }
    throw err;
  }
  db.prepare('UPDATE google_signup_tickets SET used = 1 WHERE ticket = ?').run(ticket);
  const user = getUserRow(id);
  const auth = issueAuth(user, req);
  res.status(201).json({ ...authPayload(auth, selfUser), returnTo: safeReturnTo(row.return_to) });
});

// GET pending ticket info so the finish-signup screen can prefill the form.
router.get('/api/auth/google/signup-ticket', (req, res) => {
  const ticket = String(req.query.ticket || '');
  if (!ticket) throw httpError(400, 'ticket is required');
  const row = db.prepare('SELECT * FROM google_signup_tickets WHERE ticket = ?').get(ticket);
  if (!row || row.used || row.expires_at < Date.now()) {
    throw httpError(400, 'This sign-up link expired. Please continue with Google again', { code: 'GOOGLE_SIGNUP_EXPIRED' });
  }
  res.json({
    email: row.email,
    name: row.name || '',
    picture: row.picture || null,
    suggestedUsername: row.suggested_username || '',
    expiresAt: row.expires_at,
  });
});

// ---- 4. Status + unlink (signed in) ----------------------------------------
router.get('/api/auth/google/status', (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = token ? verifyToken(token) : null;
  const user = payload ? getUserRow(payload.sub) : null;
  const configured = googleEnabled();
  let linked = false;
  if (user && !user.deleted_at) linked = !!user.google_id;
  res.json({
    configured,
    linked,
    googleEmail: linked ? user.google_email || null : null,
    linkedAt: linked ? user.google_linked_at || null : null,
  });
});

router.post('/api/auth/google/unlink', authRequired, (req, res) => {
  if (!req.user.google_id) throw httpError(400, 'Google is not linked to this account');
  // Unlinking must never leave the account without any way to sign in.
  // Google-only accounts (no password) and accounts with no other sign-in method are refused.
  const hasPassword = typeof req.user.password_hash === 'string' && req.user.password_hash.startsWith('scrypt$');
  const passkeyCount = db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get(req.user.id).n;
  if (!hasPassword && !passkeyCount) {
    throw httpError(400, 'Set a password before unlinking Google — otherwise you would have no way to sign in');
  }
  db.prepare('UPDATE users SET google_id = NULL, google_linked_at = NULL, google_email = NULL WHERE id = ?').run(
    req.user.id
  );
  res.json({ ok: true, linked: false });
});

export default router;