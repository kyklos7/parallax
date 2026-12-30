import { assert } from './harness.mjs';
import { httpsText } from './net.mjs';

export async function api(world, pathname, { method = 'GET', token, body, auth, headers: extraHeaders } = {}) {
  const headers = { Accept: 'application/json', ...(extraHeaders || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) headers.Authorization = auth;
  else if (token) headers.Authorization = `Bearer ${token}`;

  const res = await httpsText(`${world.api}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    useMap: !!world.dnsMapped,
  });
  const text = res.text;
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data, text, headers: res.headers };
}

export async function registerViaApi(world, user) {
  const res = await api(world, '/api/auth/register', {
    method: 'POST',
    body: {
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      password: user.password,
    },
  });
  assert(res.status === 201, `API register expected 201, got ${res.status}: ${res.text.slice(0, 200)}`);
  // Compulsory email verification: confirm the address via the QA mailbox so the
  // returned token is usable on the rest of the suite.
  const token = await waitForMailToken(world, user.email, 'verify-email');
  assert(token, `no verification token in QA mailbox for ${user.email}`);
  const confirm = await api(world, '/api/auth/email/verify/confirm', { method: 'POST', body: { token } });
  assert(confirm.status === 200, `verify confirm for ${user.email}: ${confirm.status} ${confirm.text.slice(0, 160)}`);
  return { token: res.data.token, user: confirm.data?.user || res.data.user, delivery: res.data.emailDelivery };
}

export async function meViaApi(world, token) {
  const res = await api(world, '/api/users/@me', { token });
  assert(res.status === 200, `GET /api/users/@me expected 200, got ${res.status}`);
  return res.data;
}

/**
 * Read the most recent QA mail (reserved-domain recipients only) and pull the
 * verification/reset link out of it. Requires the service env QA_INBOX_KEY.
 */
export async function qaMailbox(world, to) {
  const res = await api(world, `/api/qa/mailbox?to=${encodeURIComponent(String(to).toLowerCase())}`, {
    headers: { 'X-QA-Key': world.qaInboxKey || process.env.QA_INBOX_KEY || '' },
  });
  if (res.status !== 200) return null;
  const list = (res.data && res.data.messages) || [];
  return list[0] || null;
}

export function extractMailToken(message, kind = 'verify-email') {
  if (!message || !message.body) return '';
  const re = new RegExp(`/${kind}\\?token=([a-f0-9]+)`);
  const m = String(message.body).match(re);
  return m ? m[1] : '';
}

/** Poll the QA mailbox until a token for that kind of mail shows up. */
export async function waitForMailToken(world, email, kind = 'verify-email') {
  let token = '';
  for (let attempt = 0; attempt < 25 && !token; attempt++) {
    const msg = await qaMailbox(world, email);
    token = extractMailToken(msg, kind);
    if (!token) await new Promise((r) => setTimeout(r, 200));
  }
  return token;
}

/**
 * After a UI registration the app shows /verify-email for the pending account.
 * Read the token from the QA mailbox, confirm it, and return to the app.
 */
export async function verifyUiRegistration(page, world, email, { expectPath = '/' } = {}) {
  await page.waitForSelector('h1:has-text("Verify your email")', { timeout: 20000 });
  const token = await waitForMailToken(world, email, 'verify-email');
  assert(token, `no verification token in QA mailbox for ${email}`);
  await page.goto(`${world.web}/verify-email?token=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForSelector('.auth-notice.auth-sent', { timeout: 20000 });
  const cont = page.locator('button:has-text("Continue")').first();
  if (await cont.count()) await cont.click();
  await page.waitForURL((u) => u.pathname === expectPath, { timeout: 20000 });
  return token;
}

/**
 * Finish email verification for a freshly registered QA user by reading the mail
 * from the QA mailbox. Reserved-domain mail never leaves the server, so this is
 * deterministic and does not require a live send.
 */
export async function verifyEmailViaMailbox(world, email) {
  let token = '';
  for (let attempt = 0; attempt < 20 && !token; attempt++) {
    const msg = await qaMailbox(world, email);
    token = extractMailToken(msg, 'verify-email');
    if (!token) await new Promise((r) => setTimeout(r, 200));
  }
  assert(token, `no verification token in QA mailbox for ${email} (is QA_INBOX_KEY set on the server?)`);
  const res = await api(world, '/api/auth/email/verify/confirm', { method: 'POST', body: { token } });
  assert(res.status === 200, `verify confirm for ${email} expected 200, got ${res.status}: ${res.text.slice(0, 160)}`);
  return true;
}

/** Open a browser context/page with optional pre-seeded auth token. */
export async function newPage(browser, { token, width = 1440, height = 900, onDialog } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  if (token) {
    await ctx.addInitScript((t) => {
      try {
        localStorage.setItem('parallax_token', t);
      } catch {
        /* ignore */
      }
    }, token);
  }
  const page = await ctx.newPage();
  const errors = { page: [], console: [], dialogs: [], ws: [] };
  page.on('pageerror', (e) => errors.page.push(String((e && e.message) || e)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    // GitHub Pages serves deep links via 404.html; the browser logs the 404 document.
    if (/Failed to load resource/i.test(text)) return;
    errors.console.push(text);
  });
  page.on('dialog', async (d) => {
    errors.dialogs.push(d.message());
    if (onDialog) await onDialog(d);
    else await d.dismiss().catch(() => {});
  });
  page.on('websocket', (ws) => errors.ws.push(ws.url()));
  return { ctx, page, errors };
}

export async function fillRegister(page, user) {
  await page.fill('#email', user.email);
  await page.fill('#displayName', user.displayName);
  await page.fill('#username', user.username);
  await page.fill('#password', user.password);
  assert((await page.locator('#dob').count()) === 0, 'sign-up must not have a date-of-birth field');
  if (await page.locator('#terms').count()) await page.check('#terms');
  await page.click('button[type="submit"]');
}

/**
 * Register through the UI and finish the compulsory email verification step.
 * The app lands on /verify-email; the link comes from the QA mailbox.
 */
export async function fillRegisterAndVerify(page, world, user) {
  await fillRegister(page, user);
  await page.waitForSelector('h1:has-text("Verify your email")', { timeout: 20000 });
  const token = await waitForMailToken(world, user.email, 'verify-email');
  assert(token, `no verification token in QA mailbox for ${user.email}`);
  await page.goto(`${world.web}/verify-email?token=${encodeURIComponent(token)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForSelector('.auth-notice.auth-sent', { timeout: 20000 });
  const cont = page.locator('button:has-text("Continue")').first();
  if (await cont.count()) await cont.click();
  await page.waitForURL((u) => u.pathname === '/', { timeout: 20000 });
  return token;
}

export async function waitForNoGuild(page, timeout = 40000) {
  // Branding-neutral: the no-guild empty state renders when booted.
  await page.waitForSelector('.no-guild button:has-text("Create a server")', { timeout });
  await page.waitForSelector('.no-guild h2', { timeout });
}

export async function waitForChannelHeader(page, name, timeout = 20000) {
  await page.waitForFunction(
    (expected) => {
      const el = document.querySelector('.chat-header-name');
      return el && el.textContent.trim() === expected;
    },
    name,
    { timeout }
  );
}

export async function openChannel(page, world, { expectText, timeout = 20000 } = {}) {
  await page.goto(`${world.web}/channels/${world.guild.id}/${world.guild.channelId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await waitForChannelHeader(page, world.guild.channelName, timeout);
  await page.waitForSelector('textarea[aria-label^="Message #"]', { timeout });
  if (expectText) await waitForMessage(page, expectText, timeout);
}

export async function waitForMessage(page, text, timeout = 12000) {
  await page.waitForFunction(
    (needle) => {
      const nodes = document.querySelectorAll('.msg-content');
      for (const node of nodes) {
        if ((node.textContent || '').includes(needle)) return true;
      }
      return false;
    },
    text,
    { timeout }
  );
}

export function messageRow(page, text) {
  return page.locator('.msg', { hasText: text });
}

export async function sendMessage(page, text) {
  const ta = page.locator('textarea[aria-label^="Message #"]').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

export async function memberRow(page, displayName) {
  return page.locator('.member-row', { hasText: displayName });
}

export async function waitPresence(page, displayName, online, timeout = 12000) {
  await page.waitForFunction(
    ({ name, expectOnline }) => {
      const rows = [...document.querySelectorAll('.member-row')];
      const row = rows.find((r) => (r.textContent || '').includes(name));
      if (!row) return false;
      if (expectOnline) return !!row.querySelector('.status-online');
      return row.classList.contains('offline');
    },
    { name: displayName, expectOnline: online },
    { timeout }
  );
}

/**
 * Gateway readiness is marked on the app root once the WS READY frame has been
 * processed (`data-ws-ready="1"`). Waiting on this instead of a banner probe
 * or fixed sleep makes presence/unread assertions deterministic.
 */
export async function waitGatewayReady(page, timeout = 20000) {
  await page.waitForFunction(
    () => {
      const app = document.querySelector('.app');
      return !!app && app.dataset.wsStatus === 'connected' && app.dataset.wsReady === '1';
    },
    undefined,
    { timeout }
  );
}

/** Wait for the guild member list to contain a member row, then optionally a group header. */
export async function waitMemberRow(page, displayName, timeout = 20000) {
  await page.waitForFunction(
    (name) => {
      const rows = [...document.querySelectorAll('.member-row')];
      return rows.some((r) => (r.textContent || '').includes(name));
    },
    displayName,
    { timeout }
  );
}

/** Poll a predicate against the DOM until true (bounded, no fixed sleeps). */
export async function waitForCondition(page, fn, arg, { timeout = 20000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    last = await page.evaluate(fn, arg);
    if (last) return last;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error(`waitForCondition timed out after ${timeout}ms (last=${JSON.stringify(last)})`);
}

export async function waitForFonts(page) {
  await page.evaluate(async () => {
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch {
      /* ignore */
    }
  });
}

export function pageErrors(errors) {
  return [...errors.page, ...errors.console];
}
