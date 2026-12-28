import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import { registerUser, sleep } from '../lib/p2.mjs';

/** Shared-IP auth:reset bucket can be saturated by other lanes/tests; honor Retry-After. */
async function apiResetRetry(world, pathname, opts = {}) {
  let res = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await api(world, pathname, opts);
    if (res.status !== 429) return res;
    const wait = Number(res.headers?.['retry-after'] || 5);
    await sleep(Math.min(65, wait + 1) * 1000);
  }
  return res;
}

export default async function authQrPasskeysResetSuite({ world, browser: _browser, t }) {
  const qrUser = await registerUser(world, 'p3qr', 'P3 QR');
  const resetUser = await registerUser(world, 'p3rst', 'P3 Reset');
  const verifyUser = await registerUser(world, 'p3vfy', 'P3 Verify');
  const passkeyUser = await registerUser(world, 'p3pk', 'P3 Passkey');
  const lockUser = await registerUser(world, 'p3lk', 'P3 Lockout');
  const originHeaders = { Origin: world.web };

  await t.check('[A8] QR login create → pending → approve → consume (single-use)', async () => {
    const created = await api(world, '/api/auth/qr', { method: 'POST', body: {} });
    eq(created.status, 201, 'QR create');
    const qr = created.data;
    assert(qr.id && qr.code && qr.qrUrl, 'QR response fields missing');
    eq(qr.status, 'pending', 'initial status');
    const ttl = qr.expiresAt - Date.now();
    assert(ttl > 110000 && ttl <= 121000, `QR ttl out of range: ${ttl}ms`);
    includes(qr.qrUrl, `/qr/${qr.id}`, 'qrUrl');

    const badCode = await api(world, `/api/auth/qr/${qr.id}?code=wrong-code`);
    eq(badCode.status, 403, 'poll with wrong code');
    const pending = await api(world, `/api/auth/qr/${qr.id}?code=${encodeURIComponent(qr.code)}`);
    eq(pending.status, 200, 'poll pending');
    eq(pending.data.status, 'pending', 'pending status');

    const badApprove = await api(world, `/api/auth/qr/${qr.id}/approve`, {
      method: 'POST',
      token: qrUser.token,
      body: { code: 'nope' },
    });
    eq(badApprove.status, 403, 'approve wrong code');
    const approve = await api(world, `/api/auth/qr/${qr.id}/approve`, {
      method: 'POST',
      token: qrUser.token,
      body: { code: qr.code },
    });
    eq(approve.status, 200, 'approve QR');
    eq(approve.data.status, 'approved', 'approved status');

    const consumed = await api(world, `/api/auth/qr/${qr.id}?code=${encodeURIComponent(qr.code)}`);
    eq(consumed.status, 200, 'poll after approve');
    eq(consumed.data.status, 'consumed', 'consumed status');
    assert(consumed.data.token, 'consumed response missing token');
    eq(consumed.data.user?.id, qrUser.user.id, 'QR user');
    const me = await api(world, '/api/users/@me', { token: consumed.data.token });
    eq(me.status, 200, 'QR token works');
    eq(me.data.id, qrUser.user.id, 'QR token identity');

    const secondPoll = await api(world, `/api/auth/qr/${qr.id}?code=${encodeURIComponent(qr.code)}`);
    eq(secondPoll.data.status, 'consumed', 'second poll status');
    assert(!secondPoll.data.token, 'second poll leaked token');
    const reapprove = await api(world, `/api/auth/qr/${qr.id}/approve`, {
      method: 'POST',
      token: qrUser.token,
      body: { code: qr.code },
    });
    eq(reapprove.status, 409, 'approve consumed QR');
    return `TTL ${Math.round(ttl / 1000)}s; token issued once; second poll has no token`;
  });

  await t.check('[A8] QR deny path', async () => {
    const created = await api(world, '/api/auth/qr', { method: 'POST', body: {} });
    eq(created.status, 201, 'QR create');
    const qr = created.data;
    const deny = await api(world, `/api/auth/qr/${qr.id}/deny`, {
      method: 'POST',
      token: qrUser.token,
      body: { code: qr.code },
    });
    eq(deny.status, 200, 'deny QR');
    eq(deny.data.status, 'denied', 'denied status');
    const poll = await api(world, `/api/auth/qr/${qr.id}?code=${encodeURIComponent(qr.code)}`);
    eq(poll.data.status, 'denied', 'poll after deny');
    const approve = await api(world, `/api/auth/qr/${qr.id}/approve`, {
      method: 'POST',
      token: qrUser.token,
      body: { code: qr.code },
    });
    eq(approve.status, 409, 'approve denied QR');
    return 'denied 200; poll denied; approve 409';
  });

  await t.check('[A7] passkey registration options shape; bad attestation rejected', async () => {
    const list = await api(world, '/api/users/@me/passkeys', { token: passkeyUser.token });
    eq(list.status, 200, 'GET passkeys');
    eq(list.data.length, 0, 'initial passkeys');
    const opts = await api(world, '/api/users/@me/passkeys/options', {
      method: 'POST',
      token: passkeyUser.token,
      headers: originHeaders,
      body: {},
    });
    eq(opts.status, 200, 'registration options');
    assert(typeof opts.data.challenge === 'string' && opts.data.challenge.length > 10, 'challenge missing');
    eq(opts.data.rpID, 'parallax.kyklos.dev', 'rpID');
    eq(opts.data.origin, 'https://parallax.kyklos.dev', 'origin');
    assert(opts.data.user?.name === passkeyUser.username, `options user name ${opts.data.user?.name}`);
    const bad = await api(world, '/api/users/@me/passkeys', {
      method: 'POST',
      token: passkeyUser.token,
      headers: originHeaders,
      body: {
        challenge: opts.data.challenge,
        name: 'bogus',
        response: {
          id: 'bogus',
          rawId: 'bogus',
          type: 'public-key',
          response: { clientDataJSON: 'AA==', attestationObject: 'AA==' },
        },
      },
    });
    assert([400, 401].includes(bad.status), `bad attestation status ${bad.status}: ${bad.text.slice(0, 120)}`);
    const after = await api(world, '/api/users/@me/passkeys', { token: passkeyUser.token });
    eq(after.data.length, 0, 'passkey stored despite bad attestation');
    return `options challenge ${opts.data.challenge.length} chars, rpID=${opts.data.rpID}; bad attestation ${bad.status}`;
  });

  await t.check('[A7] passkey login options challenge; bad assertion rejected', async () => {
    const opts = await api(world, '/api/auth/passkeys/options', {
      method: 'POST',
      headers: originHeaders,
      body: { username: passkeyUser.username },
    });
    eq(opts.status, 200, 'login options');
    assert(typeof opts.data.challenge === 'string' && opts.data.challenge.length > 10, 'challenge missing');
    eq(opts.data.rpID, 'parallax.kyklos.dev', 'rpID');
    const bad = await api(world, '/api/auth/passkeys/login', {
      method: 'POST',
      headers: originHeaders,
      body: {
        challenge: opts.data.challenge,
        response: {
          id: 'bogus-credential',
          rawId: 'bogus-credential',
          type: 'public-key',
          response: { clientDataJSON: 'AA==', authenticatorData: 'AA==', signature: 'AA==' },
        },
      },
    });
    assert([400, 401, 403].includes(bad.status), `bad assertion status ${bad.status}: ${bad.text.slice(0, 120)}`);
    assert(!bad.data?.token, 'bad passkey login returned token');
    return `login options challenge ok; bogus credential → ${bad.status}`;
  });

  await t.check('[A4] password reset request is enumeration-safe (no token leaked)', async () => {
    const missing = await apiResetRetry(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: {},
    });
    eq(missing.status, 400, 'missing email');
    const known = await apiResetRetry(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: resetUser.email },
    });
    eq(known.status, 200, 'known email request');
    eq(known.data?.ok, true, 'known ok flag');
    assert(!known.data.token && !known.data.resetUrl && !known.data.expiresAt, `known email leaked reset data: ${known.text.slice(0, 160)}`);
    const unknown = await apiResetRetry(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: `nobody_${world.tag}@example.com` },
    });
    eq(unknown.status, 200, 'unknown email request');
    eq(JSON.stringify(unknown.data), JSON.stringify(known.data), 'existing/unknown response identical');

    const bogus = await apiResetRetry(world, '/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token: 'not-a-real-token', newPassword: 'qa-new-password-123' },
    });
    eq(bogus.status, 400, 'bogus reset token');
    includes(bogus.data?.error || '', 'Invalid or expired reset token', 'bogus token error');
    const noToken = await apiResetRetry(world, '/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { newPassword: 'qa-new-password-123' },
    });
    eq(noToken.status, 400, 'missing reset token');
    return 'uniform {ok:true}; no token/resetUrl; bogus token 400';
  });

  await t.check('[A4][A3] password change: wrong current 401, success changes password + revokes old session', async () => {
    const login = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: resetUser.username, password: resetUser.password },
    });
    eq(login.status, 200, 'login before password change');
    const sessionToken = login.data.token;
    const wrong = await api(world, '/api/users/@me/password', {
      method: 'POST',
      token: sessionToken,
      body: { currentPassword: 'wrong-password', newPassword: 'qa-changed-123456' },
    });
    eq(wrong.status, 401, 'wrong current password');
    const changed = await api(world, '/api/users/@me/password', {
      method: 'POST',
      token: sessionToken,
      body: { currentPassword: resetUser.password, newPassword: 'qa-changed-123456' },
    });
    eq(changed.status, 200, 'password change');
    eq(changed.data.ok, true, 'change ok flag');
    const oldSession = await api(world, '/api/users/@me', { token: resetUser.token });
    eq(oldSession.status, 401, 'older session revoked');
    const current = await api(world, '/api/users/@me', { token: sessionToken });
    eq(current.status, 200, 'current session kept');
    const oldLogin = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: resetUser.username, password: resetUser.password },
    });
    eq(oldLogin.status, 401, 'old password after change');
    const newLogin = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: resetUser.username, password: 'qa-changed-123456' },
    });
    eq(newLogin.status, 200, 'new password login');
    return 'wrong 401; change 200; old session 401; old password 401/new 200';
  });

  await t.check('[A5] email verify request → confirm single-use', async () => {
    const req = await apiResetRetry(world, '/api/auth/email/verify/request', {
      method: 'POST',
      token: verifyUser.token,
      body: {},
    });
    eq(req.status, 200, 'email verify request');
    assert(req.data.token, 'verify token missing');
    includes(req.data.verifyUrl || '', req.data.token, 'verifyUrl');
    eq(req.data.delivery, 'mailer-not-configured', 'delivery marker');
    const confirm = await apiResetRetry(world, '/api/auth/email/verify/confirm', {
      method: 'POST',
      body: { token: req.data.token },
    });
    eq(confirm.status, 200, 'email verify confirm');
    eq(confirm.data.verified, true, 'verified flag');
    const me = await api(world, '/api/users/@me', { token: verifyUser.token });
    eq(me.data.emailVerified, true, 'user emailVerified');
    const reuse = await apiResetRetry(world, '/api/auth/email/verify/confirm', {
      method: 'POST',
      body: { token: req.data.token },
    });
    eq(reuse.status, 400, 'verify token reuse');
    return 'verified true; token single-use';
  });

  await t.check('[K2][A2] rate limit 429 + Retry-After (auth:reset IP bucket)', async () => {
    let statuses = [];
    let first429 = null;
    let allowed = 0;
    // If the shared IP bucket is already saturated at the start, wait out the
    // window and retry on a fresh one so the allowed-before-429 count is real.
    for (let round = 0; round < 3; round++) {
      statuses = [];
      first429 = null;
      for (let i = 0; i < 26; i++) {
        const res = await api(world, '/api/auth/password-reset/request', {
          method: 'POST',
          body: { email: `qa-rl-${world.tag}-${round}-${i}@example.com` },
        });
        statuses.push(res.status);
        if (res.status === 429) {
          first429 = res;
          break;
        }
      }
      assert(first429, `no 429 in 26 requests: ${statuses.join(',')}`);
      allowed = statuses.filter((s) => s === 200).length;
      if (allowed >= 1) break;
      const retry = Number(first429.headers?.['retry-after'] || 5);
      await sleep(Math.min(65, retry + 1) * 1000);
    }
    assert(allowed >= 1 && allowed <= 20, `allowed before 429 should be 1..20, got ${allowed}: ${statuses.join(',')}`);
    const retryAfter = Number(first429.headers?.['retry-after']);
    assert(Number.isFinite(retryAfter) && retryAfter >= 1, `Retry-After header: ${first429.headers?.['retry-after']}`);
    eq(first429.data?.error, 'Too many requests', '429 error body');
    assert(Number(first429.data?.retryAfter) >= 1, 'retryAfter body');
    const still = await api(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: `qa-rl-more-${world.tag}@example.com` },
    });
    eq(still.status, 429, 'bucket remains limited');
    // Main auth:login bucket is separate: a normal login still works.
    const login = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: verifyUser.username, password: verifyUser.password },
    });
    eq(login.status, 200, 'auth:login bucket unaffected');
    return `auth:reset ${allowed}×200 then 429 (Retry-After ${retryAfter}s); login bucket still 200`;
  });

  await t.check('[A2][K2] per-account login failure lockout (10 → 429 + Retry-After)', async () => {
    let blocked = null;
    const codes = [];
    for (let i = 0; i < 11; i++) {
      const res = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: lockUser.username, password: 'definitely-wrong-password' },
      });
      codes.push(res.status);
      if (res.status === 429) {
        blocked = res;
        break;
      }
    }
    assert(blocked, `no lockout 429: ${codes.join(',')}`);
    eq(codes.slice(0, 10).every((s) => s === 401), true, `first 10 should be 401: ${codes.join(',')}`);
    eq(blocked.data?.error, 'Too many failed attempts', 'lockout error body');
    const retryAfter = Number(blocked.headers?.['retry-after']);
    assert(Number.isFinite(retryAfter) && retryAfter >= 1, `lockout Retry-After: ${blocked.headers?.['retry-after']}`);
    return `10×401 then 429 Too many failed attempts (Retry-After ${retryAfter}s)`;
  });
}
