import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import { registerUser } from '../lib/p2.mjs';

export default async function authQrPasskeysResetSuite({ world, browser: _browser, t }) {
  const qrUser = await registerUser(world, 'p3qr', 'P3 QR');
  const resetUser = await registerUser(world, 'p3rst', 'P3 Reset');
  const verifyUser = await registerUser(world, 'p3vfy', 'P3 Verify');
  const passkeyUser = await registerUser(world, 'p3pk', 'P3 Passkey');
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

  await t.check('[A4] password reset request → confirm (single-use) → old fails/new works', async () => {
    const unknown = await api(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: `nobody_${world.tag}@example.com` },
    });
    eq(unknown.status, 200, 'unknown email request');
    assert(!unknown.data.token, 'unknown email leaked token');

    const req = await api(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: resetUser.email },
    });
    eq(req.status, 200, 'password reset request');
    assert(req.data.token, 'reset token missing');
    includes(req.data.resetUrl || '', req.data.token, 'resetUrl');
    eq(req.data.delivery, 'mailer-not-configured', 'delivery marker');

    const short = await api(world, '/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token: req.data.token, newPassword: '123' },
    });
    eq(short.status, 400, 'short new password');

    const newPassword = 'qa-reset-new-123456';
    const confirm = await api(world, '/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token: req.data.token, newPassword },
    });
    eq(confirm.status, 200, 'confirm reset');
    eq(confirm.data.ok, true, 'ok flag');
    const reuse = await api(world, '/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token: req.data.token, newPassword: 'another-password-123' },
    });
    eq(reuse.status, 400, 'reset token reuse');
    const oldLogin = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: resetUser.username, password: resetUser.password },
    });
    eq(oldLogin.status, 401, 'old password after reset');
    const newLogin = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: resetUser.username, password: newPassword },
    });
    eq(newLogin.status, 200, 'new password login');
    assert(newLogin.data.token, 'new password token missing');
    return 'token single-use; old 401; new 200';
  });

  await t.check('[A5] email verify request → confirm single-use', async () => {
    const req = await api(world, '/api/auth/email/verify/request', {
      method: 'POST',
      token: verifyUser.token,
      body: {},
    });
    eq(req.status, 200, 'email verify request');
    assert(req.data.token, 'verify token missing');
    includes(req.data.verifyUrl || '', req.data.token, 'verifyUrl');
    eq(req.data.delivery, 'mailer-not-configured', 'delivery marker');
    const confirm = await api(world, '/api/auth/email/verify/confirm', {
      method: 'POST',
      body: { token: req.data.token },
    });
    eq(confirm.status, 200, 'email verify confirm');
    eq(confirm.data.verified, true, 'verified flag');
    const me = await api(world, '/api/users/@me', { token: verifyUser.token });
    eq(me.data.emailVerified, true, 'user emailVerified');
    const reuse = await api(world, '/api/auth/email/verify/confirm', {
      method: 'POST',
      body: { token: req.data.token },
    });
    eq(reuse.status, 400, 'verify token reuse');
    return 'verified true; token single-use';
  });

  await t.check('[K2][A2] rate limit 429 + Retry-After from fresh XFF bucket', async () => {
    const ip = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
    const headers = { 'X-Forwarded-For': ip };
    const statuses = [];
    let first429 = null;
    for (let i = 0; i < 26; i++) {
      const res = await api(world, '/api/auth/password-reset/request', {
        method: 'POST',
        headers,
        body: { email: `qa-rl-${world.tag}-${i}@example.com` },
      });
      statuses.push(res.status);
      if (res.status === 429) {
        first429 = res;
        break;
      }
    }
    assert(first429, `no 429 in 26 requests: ${statuses.join(',')}`);
    eq(statuses.slice(0, 20).every((s) => s === 200), true, 'first 20 should pass');
    eq(statuses.filter((s) => s === 200).length, 20, 'allowed count');
    const retryAfter = Number(first429.headers?.['retry-after']);
    assert(Number.isFinite(retryAfter) && retryAfter >= 1, `Retry-After header: ${first429.headers?.['retry-after']}`);
    eq(first429.data?.error, 'Too many requests', '429 error body');
    assert(Number(first429.data?.retryAfter) >= 1, 'retryAfter body');
    const plain = await api(world, '/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: `qa-rl-plain-${world.tag}@example.com` },
    });
    eq(plain.status, 200, 'main IP bucket unaffected');
    return `20×200 then 429 (Retry-After ${retryAfter}s); main bucket still 200`;
  });
}
