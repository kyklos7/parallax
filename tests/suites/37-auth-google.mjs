import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import { registerUser } from '../lib/p2.mjs';

/**
 * Google OAuth + QA mailbox surface.
 *
 * The live service has real Google credentials configured (GOOGLE_CLIENT_ID /
 * SECRET set), so we can only assert the route shapes without going through
 * Google's consent screen (no browser session with Google). Those checks cover:
 * start redirect shape, error redirects for missing/bad state, ticket single
 * use, status endpoint, link/unlink auth and guards, and 503 when unconfigured
 * (detected dynamically so the suite stays green on a dev machine without keys).
 */
export default async function authGoogleSuite({ world, browser, t }) {
  const user = await registerUser(world, 'goog', 'Google Suite');
  const originHeaders = { Origin: world.web };

  await t.check('google status shape; configured flag consistent', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    eq(st.status, 200, 'status 200');
    assert(typeof st.data.configured === 'boolean', 'configured boolean');
    eq(st.data.linked, false, 'anonymous status not linked');
    const authed = await api(world, '/api/auth/google/status', { token: user.token, headers: originHeaders });
    eq(authed.status, 200, 'authed status 200');
    eq(authed.data.configured, st.data.configured, 'consistent configured flag');
    eq(authed.data.linked, false, 'fresh email account not google-linked');
    return `configured=${st.data.configured}`;
  });

  await t.check('google start redirects to Google with state when configured; 503 otherwise', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    const res = await api(world, '/api/auth/google/start?returnTo=/channels', {
      headers: originHeaders,
      // start returns a 302; api() follows nothing (raw HTTPS helper returns the response)
      redirect: 'manual',
    });
    if (!st.data.configured) {
      eq(res.status, 503, 'unconfigured start 503');
      eq(res.data.code, 'GOOGLE_NOT_CONFIGURED', 'unconfigured code');
      return 'not configured → 503 GOOGLE_NOT_CONFIGURED';
    }
    eq(res.status, 302, 'configured start 302');
    const loc = String(res.headers.location || res.headers.Location || '');
    includes(loc, 'accounts.google.com', 'start redirects to Google');
    includes(loc, 'client_id=', 'client_id present');
    includes(loc, 'state=', 'state present');
    assert(/redirect_uri=[^&]*api%2Fauth%2Fgoogle%2Fcallback|redirect_uri=[^&]*api\/auth\/google\/callback/.test(loc),
      `redirect_uri should target API host callback: ${loc.slice(0, 200)}`);
    return `redirects to ${new URL(loc).host} with redirect_uri=.../api/auth/google/callback`;
  });

  await t.check('google callback without valid state redirects to web login with google_error', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    const res = await api(world, '/api/auth/google/callback?code=abc&state=bogus', { headers: originHeaders });
    if (!st.data.configured) {
      eq(res.status, 503, 'unconfigured callback 503');
      return 'not configured → 503';
    }
    eq(res.status, 302, 'callback bad state 302');
    const loc = String(res.headers.location || res.headers.Location || '');
    includes(loc, world.web, 'bad state redirects to web origin');
    includes(loc, 'google_error=google_state', 'google_error=google_state');
    return `redirects to web login with google_error=google_state`;
  });

  await t.check('google exchange rejects missing/unknown ticket 400', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    const res = await api(world, '/api/auth/google/exchange', {
      method: 'POST',
      body: { ticket: 'not-a-real-ticket' },
      headers: originHeaders,
    });
    if (!st.data.configured) {
      eq(res.status, 503, 'unconfigured exchange 503');
      return 'not configured → 503';
    }
    eq(res.status, 400, 'bad ticket 400');
    assert(res.data && typeof res.data.error === 'string', 'error message');
    return 'unknown ticket rejected 400';
  });

  await t.check('google link requires auth and unlink guards passwordless accounts', async () => {
    const unauth = await api(world, '/api/auth/google/link', {
      method: 'POST',
      body: { returnTo: '/' },
      headers: originHeaders,
    });
    eq(unauth.status, 401, 'link without auth 401');
    const unlink = await api(world, '/api/auth/google/unlink', {
      method: 'POST',
      token: user.token,
      body: {},
      headers: originHeaders,
    });
    // A fresh email+password account is not linked; unlink should be a no-op or
    // a clear refusal, never 500.
    assert([200, 400, 409].includes(unlink.status), `unlink unlinked account status ${unlink.status}`);
    return `unauth link 401; unlink unlinked account ${unlink.status}`;
  });

  await t.check('qa mailbox: 403 without key, reserved-domain only, 400 for real domains', async () => {
    const noKey = await api(world, '/api/qa/mailbox?to=qa@example.com', { headers: originHeaders });
    assert([403, 404].includes(noKey.status), `no key status ${noKey.status}`);
    if (world.qaInboxKey) {
      const real = await api(world, '/api/qa/mailbox?to=someone@gmail.com', {
        headers: { ...originHeaders, 'X-QA-Key': world.qaInboxKey },
      });
      eq(real.status, 400, 'real domain refused');
      const reserved = await api(world, '/api/qa/mailbox?to=nobody-here@example.com', {
        headers: { ...originHeaders, 'X-QA-Key': world.qaInboxKey },
      });
      eq(reserved.status, 200, 'reserved domain allowed');
      assert(Array.isArray(reserved.data.messages), 'messages array');
    }
    return 'mailbox guarded and reserved-only';
  });

  await t.check('UI: Google button shows only when configured; /verify-email page renders', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    const p = await newPage(browser, {});
    try {
      await p.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('#login', { timeout: 15000 });
      await p.page.waitForTimeout(1500);
      const loginBtn = await p.page.locator('.auth-google').count();
      eq(loginBtn, st.data.configured ? 1 : 0, 'login Google button matches configured');
      await p.page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('#email', { timeout: 15000 });
      await p.page.waitForTimeout(1500);
      const regBtn = await p.page.locator('.auth-google').count();
      eq(regBtn, st.data.configured ? 1 : 0, 'register Google button matches configured');
      await p.page.goto(`${world.web}/verify-email`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForTimeout(1200);
      includes(String(await p.page.locator('h1').first().innerText()), 'Verify your email', 'verify page heading');
      assert((await p.page.locator('input').count()) >= 1, 'verify page has an input');
    } finally {
      await p.ctx.close().catch(() => {});
    }
    return `configured=${st.data.configured}: login/register button ${st.data.configured ? 'shown' : 'hidden'}, /verify-email renders`;
  });

  await t.check('BH: pending Google signup — ticket → prefilled finish form → complete creates verified Google user + session', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    if (!st.data.configured) return 'not configured → skipped';
    if (!world.qaInboxKey) return 'QA_INBOX_KEY not set — mint helper unavailable, skipped';
    const qaHeaders = { ...originHeaders, 'X-QA-Key': world.qaInboxKey };
    // Unknown tickets are refused.
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: 'nope', username: 'ghostuser', displayName: 'Ghost' },
        headers: originHeaders,
      })).status,
      400,
      'bad signup ticket 400'
    );
    eq((await api(world, '/api/auth/google/signup-ticket?ticket=nope', { headers: originHeaders })).status, 400, 'bad ticket info 400');
    const email = `goog_bh_${world.tag}@example.com`;
    const minted = await api(world, '/api/qa/google-signup-ticket', {
      method: 'POST',
      headers: qaHeaders,
      body: { email, username: `gh_${world.tag}`, name: 'BH Google Person' },
    });
    eq(minted.status, 201, 'mint signup ticket');
    const ticket = minted.data.ticket;
    // Ticket info endpoint prefill data.
    const info = await api(world, `/api/auth/google/signup-ticket?ticket=${encodeURIComponent(ticket)}`, { headers: originHeaders });
    eq(info.status, 200, 'ticket info 200');
    eq(info.data.email, email, 'ticket email');
    eq(info.data.suggestedUsername, `gh_${world.tag}`, 'suggested username');
    // The guest has no user row until completion.
    const guestLogin = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: `gh_${world.tag}`, password: 'wrong-password' },
      headers: originHeaders,
    });
    assert([400, 401].includes(guestLogin.status), `pending signup should not have a user yet: ${guestLogin.status}`);
    // Validation errors.
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: ticket, username: 'x', displayName: 'Bad' },
        headers: originHeaders,
      })).status,
      400,
      'short username rejected'
    );
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: ticket, username: 'admin', displayName: 'Reserved' },
        headers: originHeaders,
      })).status,
      400,
      'reserved username rejected'
    );
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: ticket, username: `gh_${world.tag}`, displayName: 'x'.repeat(33) },
        headers: originHeaders,
      })).status,
      400,
      'display name over 32 rejected'
    );
    // Existing username collides inline with 409.
    const takenName = `gh_${world.tag}`;
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: ticket, username: user.username, displayName: 'Dup' },
        headers: originHeaders,
      })).status,
      409,
      'existing username 409'
    );
    // Complete with an edited username + display name.
    const chosen = `ghfin_${world.tag}`;
    const done = await api(world, '/api/auth/google/complete', {
      method: 'POST',
      body: { signupTicket: ticket, username: chosen, displayName: 'BH Google Person' },
      headers: originHeaders,
    });
    eq(done.status, 201, `complete signup ${done.status} ${JSON.stringify(done.data).slice(0, 160)}`);
    assert(done.data.token, 'session token issued');
    eq(done.data.user.username, chosen, 'username used');
    eq(done.data.user.displayName, 'BH Google Person', 'display name used');
    eq(done.data.user.emailVerified, true, 'Google-verified email counts as verified');
    eq(done.data.emailVerificationRequired, false, 'no email verification gate');
    // Ticket is single-use.
    eq(
      (await api(world, '/api/auth/google/complete', {
        method: 'POST',
        body: { signupTicket: ticket, username: `other_${world.tag}`, displayName: 'Other' },
        headers: originHeaders,
      })).status,
      400,
      'used ticket rejected'
    );
    // Session works and the account is Google-linked.
    const me = await api(world, '/api/users/@me', { token: done.data.token });
    eq(me.status, 200, 'session works');
    const gst = await api(world, '/api/auth/google/status', { token: done.data.token });
    eq(gst.data.linked, true, 'account is linked to Google');
    return `ticket → prefilled → complete created verified Google user ${chosen} with session; validation 400/409; single-use enforced`;
  });

  await t.check('BH: /finish-signup UI renders prefilled form, edits username/display name, completes signup', async () => {
    const st = await api(world, '/api/auth/google/status', { headers: originHeaders });
    if (!st.data.configured) return 'not configured → skipped';
    if (!world.qaInboxKey) return 'QA_INBOX_KEY not set — skipped';
    const qaHeaders = { ...originHeaders, 'X-QA-Key': world.qaInboxKey };
    // Expired/invalid ticket state still renders the route.
    const p = await newPage(browser, {});
    try {
      await p.page.goto(`${world.web}/finish-signup?ticket=bogus-ticket`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('h1', { timeout: 15000 });
      includes(String(await p.page.locator('h1').first().innerText()), 'Finish signing up', 'finish-signup heading');
      await p.page.waitForTimeout(800);
      const body = await p.page.locator('.auth-card').innerText();
      assert(/expired|ticket|again/i.test(body), `expired-ticket state should explain the problem: ${body.slice(0, 200)}`);
    } finally {
      await p.ctx.close().catch(() => {});
    }
    const email = `goog_bh_ui_${world.tag}@example.com`;
    const minted = await api(world, '/api/qa/google-signup-ticket', {
      method: 'POST',
      headers: qaHeaders,
      body: { email, username: `ghu_${world.tag}`, name: 'BH UI Google' },
    });
    eq(minted.status, 201, 'mint UI ticket');
    const p2 = await newPage(browser, {});
    try {
      await p2.page.goto(`${world.web}/finish-signup?ticket=${encodeURIComponent(minted.data.ticket)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p2.page.waitForSelector('[data-testid="finish-signup-form"]', { timeout: 15000 });
      const uname = p2.page.locator('input[aria-label="Username"]');
      const dname = p2.page.locator('input[aria-label="Display name"]');
      eq(await uname.inputValue(), `ghu_${world.tag}`, 'suggested username prefilled');
      eq(await dname.inputValue(), 'BH UI Google', 'display name prefilled');
      const avatar = p2.page.locator('.finish-signup-avatar');
      assert((await avatar.count()) === 1, 'avatar preview present');
      // Inline validation for a reserved name stays on the form.
      await uname.fill('admin');
      await p2.page.locator('[data-testid="finish-signup-submit"]').click();
      await p2.page.waitForSelector('[data-testid="finish-signup-error"]', { timeout: 8000 });
      includes(await p2.page.locator('[data-testid="finish-signup-error"]').innerText(), 'reserved', 'reserved username inline error');
      // Edit both fields and finish.
      const chosen = `ghu_${world.tag}`;
      await uname.fill(chosen);
      await dname.fill('BH UI Renamed');
      await p2.page.locator('[data-testid="finish-signup-submit"]').click();
      await p2.page.waitForFunction(() => !window.location.pathname.startsWith('/finish-signup'), null, { timeout: 15000 });
      const token = await p2.page.evaluate(() => {
        const keys = ['token', 'parallax_token', 'parallax_token_session'];
        for (const k of keys) {
          const v = window.sessionStorage.getItem(k) || window.localStorage.getItem(k);
          if (v) return v;
        }
        return '';
      });
      assert(token, 'session token not stored after finishing signup');
      const me = await api(world, '/api/users/@me', { token });
      eq(me.status, 200, 'finished signup session works');
      eq(me.data.username, chosen, 'UI username saved');
      eq(me.data.displayName, 'BH UI Renamed', 'UI display name saved');
      eq(me.data.emailVerified, true, 'UI signup verified via Google');
      return `finish-signup UI prefilled, inline 400, completed ${chosen} and stored a session`;
    } finally {
      await p2.ctx.close().catch(() => {});
    }
  });
}
