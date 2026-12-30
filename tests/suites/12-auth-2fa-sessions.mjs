import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  jwtPayload,
  registerUser,
  totpCode,
  wsAuthReject,
} from '../lib/p2.mjs';

export default async function authTotpSessionsSuite({ world, browser: _browser, t }) {
  const u2fa = await registerUser(world, 'p3fa', 'P3 TwoFA');
  const usess = await registerUser(world, 'p3ses', 'P3 Sessions');
  let secret = '';
  let totpToken = '';
  let enableStep = 0;

  await t.check('[A6] TOTP setup + enable (wrong code rejected, no backup codes)', async () => {
    const initial = await api(world, '/api/users/@me/2fa', { token: u2fa.token });
    eq(initial.status, 200, 'GET 2fa');
    eq(initial.data.enabled, false, 'initially disabled');
    const setup = await api(world, '/api/users/@me/2fa/setup', {
      method: 'POST',
      token: u2fa.token,
      body: {},
    });
    eq(setup.status, 200, '2fa setup');
    secret = setup.data.secret;
    assert(typeof secret === 'string' && /^[A-Z2-7]{16,}$/.test(secret), `secret format: ${secret}`);
    includes(setup.data.otpauthUrl || '', 'otpauth://totp/', 'otpauthUrl');

    const wrong = await api(world, '/api/users/@me/2fa/enable', {
      method: 'POST',
      token: u2fa.token,
      body: { code: '000000' },
    });
    eq(wrong.status, 401, 'enable with wrong code');

    // TOTP codes are single-step: enable consumes the current step, so the
    // login below must use the following step (audit-2 replay lock).
    enableStep = Math.floor(Date.now() / 30000);
    const enable = await api(world, '/api/users/@me/2fa/enable', {
      method: 'POST',
      token: u2fa.token,
      body: { code: totpCode(secret, enableStep * 30000) },
    });
    eq(enable.status, 200, 'enable with valid TOTP');
    eq(enable.data.enabled, true, 'enabled flag');
    assert(enable.data.backupCodes === undefined, 'enable must not return backup codes');
    const after = await api(world, '/api/users/@me/2fa', { token: u2fa.token });
    eq(after.data.enabled, true, 'GET 2fa enabled');
    assert(after.data.backupCodesRemaining === undefined, '2FA status must not expose backupCodesRemaining');
    return `secret length ${secret.length}; no backup codes issued`;
  });

  await t.check('[A6] login challenge + TOTP completion (single-use challenge)', async () => {
    const login = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: u2fa.username, password: u2fa.password },
    });
    eq(login.status, 200, 'password login');
    eq(login.data.mfaRequired, true, 'mfaRequired');
    assert(login.data.challengeId && login.data.challengeToken, 'challenge fields missing');
    const { challengeId, challengeToken } = login.data;

    const wrong = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId, challengeToken, code: '000000' },
    });
    eq(wrong.status, 401, 'wrong TOTP code');

    const nextStep = Math.floor(Date.now() / 30000) + 1;
    const nextCode = totpCode(secret, nextStep * 30000);
    const ok = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId, challengeToken, code: nextCode },
    });
    eq(ok.status, 200, 'complete 2FA login');
    assert(ok.data.token && ok.data.user?.id === u2fa.user.id, 'token/user missing');
    totpToken = ok.data.token;
    const me = await api(world, '/api/users/@me', { token: totpToken });
    eq(me.status, 200, '2FA token works');

    const reuse = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId, challengeToken, code: totpCode(secret) },
    });
    eq(reuse.status, 401, 'challenge reuse');
    return 'challenge single-use enforced; login token works';
  });

  await t.check('[A6] backup codes removed: regen endpoint gone, backupCode login rejected', async () => {
    // Fresh user so the TOTP replay window is unused.
    const nb = await registerUser(world, 'p3fb', 'P3 NoBackup');
    const setupB = await api(world, '/api/users/@me/2fa/setup', {
      method: 'POST',
      token: nb.token,
      body: {},
    });
    eq(setupB.status, 200, '2fa setup (no-backup user)');
    const secretB = setupB.data.secret;
    const stepB0 = Math.floor(Date.now() / 30000);
    const enB = await api(world, '/api/users/@me/2fa/enable', {
      method: 'POST',
      token: nb.token,
      body: { code: totpCode(secretB, stepB0 * 30000) },
    });
    eq(enB.status, 200, 'enable 2fa (no-backup user)');
    const regen = await api(world, '/api/users/@me/2fa/backup-codes', {
      method: 'POST',
      token: nb.token,
      body: { password: nb.password },
    });
    eq(regen.status, 404, 'backup codes regen endpoint is gone');

    const login = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: nb.username, password: nb.password },
    });
    eq(login.status, 200, 'password login');
    eq(login.data.mfaRequired, true, 'mfaRequired');
    const { challengeId, challengeToken } = login.data;
    const fake = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId, challengeToken, backupCode: 'AAAAA-BBBBB' },
    });
    eq(fake.status, 401, 'backupCode alone is not accepted at login');

    // TOTP still completes a challenge (fresh challenge after the failed attempt).
    const login2 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: nb.username, password: nb.password },
    });
    eq(login2.status, 200, 'password login 2');
    const ch2 = login2.data;
    const stepB1 = stepB0 + 1;
    const ok = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: {
        challengeId: ch2.challengeId,
        challengeToken: ch2.challengeToken,
        code: totpCode(secretB, stepB1 * 30000),
      },
    });
    eq(ok.status, 200, 'TOTP login still works');
    assert(ok.data.token, 'TOTP token missing');
    return 'regen 404; backupCode-only login 401; TOTP still logs in';
  });

  await t.check('[A6] disable 2FA with password restores direct login', async () => {
    const disable = await api(world, '/api/users/@me/2fa/disable', {
      method: 'POST',
      token: totpToken,
      body: { password: u2fa.password },
    });
    eq(disable.status, 200, 'disable 2fa');
    eq(disable.data.enabled, false, 'disabled flag');
    const status = await api(world, '/api/users/@me/2fa', { token: totpToken });
    eq(status.data.enabled, false, 'GET 2fa disabled');
    const login = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: u2fa.username, password: u2fa.password },
    });
    eq(login.status, 200, 'login after disable');
    assert(login.data.token && !login.data.mfaRequired, 'expected direct login token');
    return '2FA disabled; login returns token directly';
  });

  await t.check('[A3][A9] sessions list + revoke other session (REST 401 + WS rejected)', async () => {
    const login2 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: usess.username, password: usess.password },
    });
    eq(login2.status, 200, 'second session login');
    const token2 = login2.data.token;
    const sid2 = jwtPayload(token2)?.sid;
    assert(sid2, 'token2 has no sid claim');

    const list = await api(world, '/api/users/@me/sessions', { token: usess.token });
    eq(list.status, 200, 'GET sessions');
    assert(list.data.length >= 2, `session count ${list.data.length}`);
    const current = list.data.filter((s) => s.current);
    eq(current.length, 1, 'current session count');
    const other = list.data.find((s) => s.id === sid2);
    assert(other && other.current === false, 'second session missing/not marked non-current');

    const revoke = await api(world, `/api/users/@me/sessions/${sid2}`, {
      method: 'DELETE',
      token: usess.token,
    });
    eq(revoke.status, 204, 'revoke second session');
    const oldRest = await api(world, '/api/users/@me', { token: token2 });
    eq(oldRest.status, 401, 'revoked token REST');
    const wsRes = await wsAuthReject(world, token2);
    assert(wsRes.rejected, `revoked token WS accepted: ${JSON.stringify(wsRes)}`);
    assert(
      wsRes.closeCode === 4001 || String(wsRes.error || '').includes('Authentication'),
      `unexpected WS rejection: ${JSON.stringify(wsRes)}`
    );
    const still = await api(world, '/api/users/@me', { token: usess.token });
    eq(still.status, 200, 'current session still valid');
    return `revoked session ${sid2}: REST 401, WS close ${wsRes.closeCode}`;
  });

  await t.check('[A9] log out all other sessions keeps current', async () => {
    const login3 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: usess.username, password: usess.password },
    });
    eq(login3.status, 200, 'third session login');
    const token3 = login3.data.token;
    const revoke = await api(world, '/api/users/@me/sessions', {
      method: 'DELETE',
      token: usess.token,
    });
    eq(revoke.status, 204, 'revoke all other sessions');
    const killed = await api(world, '/api/users/@me', { token: token3 });
    eq(killed.status, 401, 'other session revoked');
    const kept = await api(world, '/api/users/@me', { token: usess.token });
    eq(kept.status, 200, 'current session kept');
    return 'other session 401; current session 200';
  });
}
