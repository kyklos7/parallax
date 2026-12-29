const buckets = new Map(); // key -> {count, resetAt}
const loginFailures = new Map(); // key -> {count, resetAt}

export function clientIp(req) {
  const cf = req.headers && req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return cf.trim();
  return (req.socket && req.socket.remoteAddress) || req.ip || 'unknown';
}

export function rateLimitDisabled() {
  return process.env.RATE_LIMIT_DISABLED === '1';
}

/**
 * Fixed-window limiter. Returns true if the request should be rejected (and sends 429).
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function enforceRateLimit(req, res, bucket, max, windowMs, { byUserId = null } = {}) {
  if (rateLimitDisabled()) return false;
  const mult = Number(process.env.RATE_LIMIT_MULTIPLIER || 1) || 1;
  const limit = Math.max(1, Math.floor(max * mult));
  const who = byUserId || req.user?.id || clientIp(req);
  const key = `${bucket}:${who}`;
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (buckets.size > 20000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
  if (entry.count > limit) {
    const retry = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retry));
    res.status(429).json({ error: 'Too many requests', retryAfter: retry });
    return true;
  }
  return false;
}

const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_MS = 5 * 60 * 1000;

/** Per-account brute-force guard: 10 failures / 5 min → 429 + Retry-After. */
export function loginFailureBlocked(key, res) {
  if (rateLimitDisabled()) return false;
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    loginFailures.delete(key);
    return false;
  }
  if (entry.count >= LOGIN_FAIL_LIMIT) {
    const retry = Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000));
    res.setHeader('Retry-After', String(retry));
    res.status(429).json({ error: 'Too many failed attempts', retryAfter: retry });
    return true;
  }
  return false;
}

export function recordLoginFailure(key) {
  if (rateLimitDisabled()) return;
  const now = Date.now();
  let entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + LOGIN_FAIL_WINDOW_MS };
    loginFailures.set(key, entry);
  }
  entry.count += 1;
  if (loginFailures.size > 20000) {
    for (const [k, v] of loginFailures) if (v.resetAt <= now) loginFailures.delete(k);
  }
}

export function clearLoginFailures(key) {
  loginFailures.delete(key);
}

/** Global middleware: IP-bucketed limits for unauthenticated/auth endpoints. */
export function authRateLimit(req, res, next) {
  const path = req.path;
  if (!path.startsWith('/api/auth/')) return next();
  if (/^\/api\/auth\/passkeys\/options$/.test(path)) {
    if (enforceRateLimit(req, res, 'auth:options', 120, 60000)) return;
    return next();
  }
  if (req.method === 'GET' && /^\/api\/auth\/(qr|passkeys\/options)/.test(path)) {
    // light limit on option/poll endpoints
    if (enforceRateLimit(req, res, 'auth:options', 120, 60000)) return;
    return next();
  }
  if (req.method !== 'POST') return next();
  if (/^\/api\/auth\/(register|login|login\/2fa|reactivate|passkeys\/login|qr(\/[^/]+\/(approve|deny))?)/.test(path)) {
    if (enforceRateLimit(req, res, 'auth:login', 200, 60000)) return;
    return next();
  }
  if (/^\/api\/auth\/email\/verify\/resend$/.test(path)) {
    if (enforceRateLimit(req, res, 'auth:verify-resend', 6, 60000)) return;
    return next();
  }
  // Verification confirms carry a 64-hex single-use token; they get a generous
  // bucket so a shared-IP signup wave (QA suite) is not throttled like resets.
  if (/^\/api\/auth\/email\/verify\/confirm$/.test(path)) {
    if (enforceRateLimit(req, res, 'auth:verify-confirm', 400, 60000)) return;
    return next();
  }
  if (/^\/api\/auth\/(password-reset|email\/verify)/.test(path)) {
    if (enforceRateLimit(req, res, 'auth:reset', 20, 60000)) return;
    return next();
  }
  return next();
}
