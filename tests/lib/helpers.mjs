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
  return { token: res.data.token, user: res.data.user };
}

export async function meViaApi(world, token) {
  const res = await api(world, '/api/users/@me', { token });
  assert(res.status === 200, `GET /api/users/@me expected 200, got ${res.status}`);
  return res.data;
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
  if (await page.locator('#dob').count()) await page.fill('#dob', '2000-01-01');
  if (await page.locator('#terms').count()) await page.check('#terms');
  await page.click('button[type="submit"]');
}

export async function waitForNoGuild(page, timeout = 20000) {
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
