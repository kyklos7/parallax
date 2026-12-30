import { assert, eq, includes } from '../lib/harness.mjs';
import { wsClient } from '../lib/p2.mjs';
import {
  api,
  fillRegisterAndVerify,
  meViaApi,
  newPage,
  registerViaApi,
  waitForMailToken,
  waitForNoGuild,
} from '../lib/helpers.mjs';

export default async function authSuite({ world, browser, t }) {
  const { ctx, page, errors } = await newPage(browser);

  try {
    await t.check('register page renders at /register', async () => {
      await page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('#email', { timeout: 15000 });
      const h1 = (await page.locator('h1').innerText()).trim();
      eq(h1, 'Create an account', 'register heading');
      assert(await page.locator('#username').isVisible(), 'username field missing');
      assert(await page.locator('#password').isVisible(), 'password field missing');
      return 'form fields #email #displayName #username #password visible';
    });

    await t.check('register new user A via UI', async () => {
      await fillRegisterAndVerify(page, world, world.A);
      await waitForNoGuild(page, 20000);
      const token = await page.evaluate(() => localStorage.getItem('parallax_token') || '');
      assert(token.length > 20, 'auth token was not stored in localStorage');
      const user = await meViaApi(world, token);
      eq(user.username, world.A.username, 'registered username');
      eq(user.displayName, world.A.displayName, 'registered displayName');
      eq(user.emailVerified, true, 'registered email verified');
      world.tokens.A = token;
      world.users.A = user;
      const path = new URL(page.url()).pathname;
      eq(path, '/', 'post-register path');
      return `user ${world.A.username} registered and email-verified, landed ${path}`;
    });

    await t.check('signed-in user visiting /login is redirected to app', async () => {
      await page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
      await waitForNoGuild(page, 15000);
      await page.waitForSelector('#login', { state: 'detached', timeout: 5000 });
      return `redirected to ${new URL(page.url()).pathname}`;
    });

    await t.check('signed-in user visiting /register is redirected to app', async () => {
      await page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
      await waitForNoGuild(page, 15000);
      return `redirected to ${new URL(page.url()).pathname}`;
    });

    await t.check('logout via UI returns to /login and clears token', async () => {
      await page.click('.no-guild .link-btn:has-text("Log Out")');
      await page.waitForURL((u) => u.pathname === '/login', { timeout: 15000 });
      await page.waitForSelector('#login', { timeout: 15000 });
      const token = await page.evaluate(() => localStorage.getItem('parallax_token') || '');
      eq(token, '', 'token after logout');
      return 'session cleared, /login rendered';
    });

    await t.check('wrong password rejected in login UI', async () => {
      await page.fill('#login', world.A.username);
      await page.fill('#password', 'definitely-not-the-password');
      await page.click('button[type="submit"]');
      await page.waitForSelector('.auth-error', { timeout: 15000 });
      const text = (await page.locator('.auth-error').innerText()).trim();
      includes(text, 'Invalid credentials', 'login error');
      eq(new URL(page.url()).pathname, '/login', 'stays on /login');
      return text;
    });

    await t.check('login with existing account via UI', async () => {
      await page.fill('#login', world.A.username);
      await page.fill('#password', world.A.password);
      await page.click('button[type="submit"]');
      await waitForNoGuild(page, 20000);
      const token = await page.evaluate(() => localStorage.getItem('parallax_token') || '');
      assert(token.length > 20, 'login did not store a token');
      world.tokens.A = token;
      const path = new URL(page.url()).pathname;
      eq(path, '/', 'post-login path');
      return `logged in as ${world.A.username}, landed ${path}`;
    });

    await t.check('XSS display-name user registered (payload stored verbatim)', async () => {
      const res = await registerViaApi(world, world.X);
      world.tokens.X = res.token;
      world.users.X = res.user;
      eq(res.user.displayName, world.X.displayName, 'stored displayName');
      return `user ${world.X.username} with payload displayName created via API`;
    });

    await t.check('unverified account is gated: login returns verification flag, app routes 403', async () => {
      const email = `qa_gate_${world.tag}@example.com`;
      const username = `qa_gate_${world.tag}`.slice(0, 32);
      const reg = await api(world, '/api/auth/register', {
        method: 'POST',
        body: { username, email, displayName: 'QA Gate', password: world.password },
      });
      eq(reg.status, 201, 'register unverified user');
      eq(reg.data.emailVerificationRequired, true, 'register flag');
      assert(!reg.data.token === false, 'register token missing');
      const blocked = await api(world, '/api/guilds', { token: reg.data.token });
      eq(blocked.status, 403, 'gated route status');
      eq(blocked.data?.code, 'EMAIL_NOT_VERIFIED', 'gated route code');
      const login = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: username, password: world.password },
      });
      eq(login.status, 200, 'login still succeeds with restricted token');
      eq(login.data.emailVerificationRequired, true, 'login verification flag');
      eq(login.data.verifyEmailPath, '/verify-email', 'login verify path');
      assert(!login.data.token === false, 'login token missing');
      const me = await api(world, '/api/users/@me', { token: login.data.token });
      eq(me.status, 200, 'unverified can read own profile');
      eq(me.data.emailVerified, false, 'profile unverified');
      const token = await waitForMailToken(world, email, 'verify-email');
      assert(token, 'no verification token in mailbox');
      const confirm = await api(world, '/api/auth/email/verify/confirm', { method: 'POST', body: { token } });
      eq(confirm.status, 200, 'verify confirm');
      const ok = await api(world, '/api/guilds', { token: login.data.token });
      eq(ok.status, 200, 'gated route allowed after verify');
      return 'register/login flag emailVerificationRequired=true; /api/guilds 403 EMAIL_NOT_VERIFIED; 200 after verify';
    });

    await t.check('BI: email verification enforced on every auth surface (only profile/resend/logout allowed while pending)', async () => {
      const email = `qa_bi_${world.tag}@example.com`;
      const username = `qa_bi_${world.tag}`.slice(0, 32);
      const pass = 'bi-password-123';
      const reg = await api(world, '/api/auth/register', {
        method: 'POST',
        body: { username, email, displayName: 'QA BI', password: pass },
      });
      eq(reg.status, 201, 'register pending user');
      const tok = reg.data.token;
      assert(tok, 'pending register has token');
      eq(reg.data.user.emailVerified, false, 'starts unverified');
      // REST gated routes: every surface below must 403 EMAIL_NOT_VERIFIED.
      // Every authenticated route below must reject the pending session.
      // (Public metadata endpoints — push config, builtin commands, app
      // directory, badge catalog — carry no session and stay open by design.)
      const gated = [
        ['GET', '/api/guilds'],
        ['GET', '/api/dms'],
        ['GET', '/api/friends'],
        ['GET', '/api/users/@me/notification-settings'],
        ['GET', '/api/apps/@me'],
        ['GET', '/api/users/@me/badges'],
        ['GET', '/api/push/subscriptions'],
        ['GET', '/api/gifs/config'],
        ['GET', '/api/stickers/builtin'],
        ['POST', '/api/guilds', { name: `qa_bi_g_${world.tag}` }],
      ];
      const holes = [];
      for (const [method, path, body] of gated) {
        const res = await api(world, path, { method, token: tok, ...(body ? { body } : {}) });
        if (!(res.status === 403 && res.data && res.data.code === 'EMAIL_NOT_VERIFIED')) {
          holes.push(`${method} ${path} -> ${res.status} ${JSON.stringify(res.data).slice(0, 80)}`);
        }
      }
      // PATCH @me must also be gated (allowed GET only).
      const patchMe = await api(world, '/api/users/@me', { method: 'PATCH', token: tok, body: { bio: 'nope' } });
      if (!(patchMe.status === 403 && patchMe.data?.code === 'EMAIL_NOT_VERIFIED')) {
        holes.push(`PATCH /api/users/@me -> ${patchMe.status} ${JSON.stringify(patchMe.data).slice(0, 80)}`);
      }
      assert(holes.length === 0, `unverified account reached gated routes: ${holes.join(' | ')}`);
      // Pending allowlist still works.
      eq((await api(world, '/api/users/@me', { token: tok })).status, 200, 'GET @me allowed while pending');
      eq((await api(world, '/api/auth/email/verify/resend', { method: 'POST', token: tok, body: {} })).status, 200, 'resend allowed while pending');
      // Uploads are gated.
      const up = await api(world, '/api/uploads', { method: 'POST', token: tok });
      assert(up.status === 403 && up.data?.code === 'EMAIL_NOT_VERIFIED', `uploads not gated: ${up.status}`);
      // WebSocket refuses unverified tokens (closes 4003 instead of READY).
      let wsClosed = null;
      try {
        const ws = await wsClient(world, tok, { ready: false, timeoutMs: 6000 });
        wsClosed = await ws.waitClose({ timeout: 6000 }).catch(() => null);
        await ws.close().catch(() => {});
      } catch (err) {
        wsClosed = { error: String(err) };
      }
      assert(
        wsClosed && (wsClosed.code === 4003 || (wsClosed.error && /4003|Email not verified|closed/i.test(wsClosed.error))),
        `unverified WebSocket was not rejected: ${JSON.stringify(wsClosed)}`
      );
      // Single-use + expiry on verification tokens.
      const first = await waitForMailToken(world, email, 'verify-email');
      assert(first, 'verify token missing');
      const c1 = await api(world, '/api/auth/email/verify/confirm', { method: 'POST', body: { token: first } });
      eq(c1.status, 200, 'first confirm succeeds');
      const c2 = await api(world, '/api/auth/email/verify/confirm', { method: 'POST', body: { token: first } });
      eq(c2.status, 400, 'verification token is single-use');
      // After verifying, the same session can use gated routes.
      const ok = await api(world, '/api/guilds', { token: tok });
      eq(ok.status, 200, 'gated route allowed after verification');
      eq((await api(world, '/api/users/@me', { token: tok })).data.emailVerified, true, 'profile now verified');
      // Google-created accounts are verified=1 (see suite 37); bots are exempt (suite tests).
      return `gated ${gated.length + 1} routes + uploads 403 EMAIL_NOT_VERIFIED; allowlist ok; WS closed=${JSON.stringify(wsClosed)}; tokens single-use`;
    });

    await t.check('no page errors on auth pages', async () => {
      const list = [...errors.page, ...errors.console];
      assert(list.length === 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      assert(errors.dialogs.length === 0, `unexpected dialogs: ${errors.dialogs.join(' | ')}`);
      return '0 page errors, 0 dialogs';
    });
  } finally {
    await ctx.close();
  }
}
