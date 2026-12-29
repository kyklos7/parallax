/**
 * Google OAuth 2.0 (Authorization Code) helpers.
 *
 * Routes activate only when GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET are set;
 * otherwise they answer 503 and the client hides the button.
 *
 * Endpoints are overridable via env (GOOGLE_AUTH_URL, GOOGLE_TOKEN_URL,
 * GOOGLE_USERINFO_URL) so tests can point at a local mock.
 */
import crypto from 'node:crypto';
import {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  GOOGLE_AUTH_URL,
  GOOGLE_TOKEN_URL,
  GOOGLE_USERINFO_URL,
  googleConfigured,
} from './config.js';

export function googleEnabled() {
  return googleConfigured();
}

export function buildAuthUrl({ state, prompt = 'select_account' } = {}) {
  const qs = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt,
    access_type: 'online',
  });
  return `${GOOGLE_AUTH_URL}?${qs.toString()}`;
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function exchangeCode(code) {
  const body = new URLSearchParams({
    code,
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    redirect_uri: GOOGLE_REDIRECT_URI,
    grant_type: 'authorization_code',
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = await readJson(res);
  if (!res.ok || !data || !data.access_token) {
    const err = new Error((data && (data.error_description || data.error)) || `Google token exchange failed (${res.status})`);
    err.status = 502;
    err.code = 'GOOGLE_TOKEN_FAILED';
    throw err;
  }
  return data;
}

export async function fetchUserInfo(accessToken) {
  const res = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  const data = await readJson(res);
  if (!res.ok || !data || !data.sub) {
    const err = new Error('Google userinfo failed');
    err.status = 502;
    err.code = 'GOOGLE_USERINFO_FAILED';
    throw err;
  }
  return data;
}

const RESERVED = new Set(['me', 'everyone', 'here', 'system', 'parallax', 'admin']);

/** Derive a valid, unused username from a Google profile. */
export function deriveUsername({ email, name, existing }) {
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '.')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 24);
  const localPart = String(email || '').split('@')[0] || '';
  let base = clean(localPart) || clean(name) || '';
  if (base.length < 2 || RESERVED.has(base)) base = `user_${crypto.randomBytes(3).toString('hex')}`;
  const taken = (u) => {
    if (RESERVED.has(u.toLowerCase())) return true;
    if (existing && existing.has(u.toLowerCase())) return true;
    return false;
  };
  let candidate = base;
  let n = 0;
  while (taken(candidate)) {
    n += 1;
    const suffix = `_${crypto.randomInt(1000, 9999)}${n > 1 ? `_${n}` : ''}`;
    candidate = `${base.slice(0, 32 - suffix.length)}${suffix}`;
  }
  return candidate;
}

/** Display name from Google profile, trimmed to our 32-char limit. */
export function deriveDisplayName({ name, username }) {
  const n = String(name || '').trim();
  if (!n) return String(username || '').slice(0, 32);
  return n.slice(0, 32);
}