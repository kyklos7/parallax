import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fs = require('node:fs');
const pwCandidates = [
  process.env.PLAYWRIGHT_PATH,
  '/home/ubuntu/.npm/_npx/e41f203b7505f1fb/node_modules/playwright',
  'playwright',
].filter(Boolean);
const pwPath = pwCandidates.find((p) => p === 'playwright' || fs.existsSync(p)) || 'playwright';
const { chromium } = require(pwPath);

const CANDIDATES = [process.env.WEB_URL, 'https://parallax.kyklos.dev', 'http://localhost:5173'].filter(Boolean);
async function pickWeb() {
  for (const url of CANDIDATES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'follow' });
      if (res.ok) return url.replace(/\/+$/, '');
    } catch {
      /* try next */
    }
  }
  return CANDIDATES[0].replace(/\/+$/, '');
}
const WEB = await pickWeb();
const API = 'https://parallax-api.kyklos.dev';
const stamp = Date.now().toString(36).slice(-5);
const userA = { username: `pw_a_${stamp}`, email: `pw_a_${stamp}@example.com`, displayName: `Playwright A ${stamp}`, password: 'password123' };
const userB = { username: `pw_b_${stamp}`, email: `pw_b_${stamp}@example.com`, displayName: `Playwright B ${stamp}`, password: 'password123' };

const results = [];
function ok(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

async function register(page, u) {
  await page.fill('#email', u.email);
  await page.fill('#displayName', u.displayName);
  await page.fill('#username', u.username);
  await page.fill('#password', u.password);
  await page.click('button[type="submit"]');
}

console.log('e2e web:', WEB);
// Host DNS can lag behind the Pages/Cloudflare records; map the two live hosts
// explicitly so Chromium always resolves them (override with PW_HOST_RESOLVER).
const resolverRules =
  process.env.PW_HOST_RESOLVER ||
  'MAP parallax.kyklos.dev 185.199.108.153, MAP parallax-api.kyklos.dev 104.21.37.13';
const browser = await chromium.launch({
  headless: true,
  args: [`--host-resolver-rules=${resolverRules}`],
});

// ---------------------------------------------------------------- user A
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageA = await ctxA.newPage();
const wsUrlsA = [];
pageA.on('websocket', (ws) => wsUrlsA.push(ws.url()));
const consoleErrorsA = [];
pageA.on('pageerror', (e) => consoleErrorsA.push(String(e.message || e)));
pageA.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) consoleErrorsA.push(m.text()); });

await pageA.goto(`${WEB}/register`, { waitUntil: 'domcontentloaded' });
await pageA.waitForSelector('#email');
ok('register page renders at /register', await pageA.locator('h1').innerText() === 'Create an account');
const authStyles = await pageA.evaluate(() => {
  const cs = (el) => el && getComputedStyle(el);
  return {
    bodyFont: cs(document.body).fontFamily,
    authBg: cs(document.querySelector('.auth-page')).backgroundColor,
    cardBg: cs(document.querySelector('.auth-card')).backgroundColor,
  };
});
console.log('auth styles:', JSON.stringify(authStyles));

await register(pageA, userA);
await pageA.waitForSelector('.no-guild h2:has-text("Welcome to Parallax")', { timeout: 15000 });
ok('A lands in app after register', pageA.url() === `${WEB}/`, pageA.url());

// create server
await pageA.click('.no-guild button:has-text("Create a server")');
await pageA.waitForSelector('#server-name');
await pageA.fill('#server-name', `Playwright Guild ${stamp}`);
await pageA.click('.modal-actions button[type="submit"]');
await pageA.waitForURL(/\/channels\/\d+\/\d+$/, { timeout: 15000 });
await pageA.waitForSelector('textarea[aria-label^="Message #"]');
const guildUrl = pageA.url();
ok('A creates server + lands in #general', /\/channels\/\d+\/\d+$/.test(guildUrl), guildUrl.replace(/^https:\/\/[^/]+/, ''));
await pageA.waitForSelector('.channel-row.active');
ok('channel name is general', (await pageA.locator('.chat-header-name').innerText()) === 'general');

// post message
const msgA1 = `Hello from A ${stamp}`;
await pageA.fill('textarea[aria-label^="Message #"]', msgA1);
await pageA.press('textarea[aria-label^="Message #"]', 'Enter');
await pageA.waitForSelector(`.msg-content:has-text("${msgA1}")`, { timeout: 10000 });
ok('A posts message and it appears', true);

// create second channel via category +
await pageA.click('button[aria-label="Create channel"]');
await pageA.waitForSelector('#channel-name');
await pageA.fill('#channel-name', 'random');
await pageA.click('.modal-actions button[type="submit"]');
await pageA.waitForURL(/\/channels\/\d+\/\d+$/, { timeout: 10000 });
await pageA.waitForSelector('.chat-header-name:has-text("random")');
ok('A creates #random channel', (await pageA.locator('.chat-header-name').innerText()) === 'random');
// back to general
await pageA.click('.channel-row:has-text("general")');
await pageA.waitForSelector('.chat-header-name:has-text("general")');
await pageA.waitForSelector(`.msg-content:has-text("${msgA1}")`);

// invite
await pageA.click('button[aria-label="Server menu"]');
await pageA.click('.guild-menu-item:has-text("Invite People")');
await pageA.waitForSelector('#invite-code');
const inviteCode = (await pageA.locator('#invite-code').innerText()).trim();
const inviteUrl = await pageA.locator('#invite-url').inputValue();
ok('A creates invite', /^[A-Za-z0-9]{8}$/.test(inviteCode) && inviteUrl === `${WEB}/invite/${inviteCode}`, inviteCode);
await pageA.screenshot({ path: '/tmp/parallax-e2e-invite.png' });
await pageA.click('button[aria-label="Close"]');

// layout measurements
const layout = await pageA.evaluate(() => {
  const r = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { w: Math.round(b.width), h: Math.round(b.height), bg: cs.backgroundColor, color: cs.color, radius: cs.borderRadius, font: cs.fontFamily, fontSize: cs.fontSize, lineHeight: cs.lineHeight, padding: cs.padding };
  };
  return {
    rail: r('.server-rail'),
    sidebar: r('.sidebar'),
    chat: r('.chat'),
    header: r('.chat-header'),
    members: r('.members'),
    userPanel: r('.user-panel'),
    composer: r('.composer'),
    msgContent: r('.msg-content'),
    msgAuthor: r('.msg-author'),
    msgTime: r('.msg-time'),
    msg: r('.msg'),
    railTile: r('.rail-guild'),
  };
});
console.log('layout:', JSON.stringify(layout));
ok('rail width 76', layout.rail.w === 76);
ok('sidebar width 268', layout.sidebar.w === 268);
ok('member list width 268', layout.members.w === 268);
ok('chat header height 49', layout.header.h === 49);
ok('user panel height 44', layout.userPanel.h === 44);
ok('rail bg #121214', layout.rail.bg === 'rgb(18, 18, 20)');
ok('chat bg #121214', layout.chat.bg === 'rgb(18, 18, 20)');
ok('sidebar bg #1A1A1E', layout.sidebar.bg === 'rgb(26, 26, 30)');
ok('composer bg #383A43', layout.composer.bg === 'rgb(56, 58, 67)');
ok('message font size 16px / line-height 22px', layout.msgContent.fontSize === '16px' && layout.msgContent.lineHeight === '22px', `${layout.msgContent.fontSize}/${layout.msgContent.lineHeight}`);
ok('message row padding 2px 16px', layout.msg.padding === '2px 16px', layout.msg.padding);

await pageA.screenshot({ path: '/tmp/parallax-e2e-A-shell.png' });

// ---------------------------------------------------------------- user B (via invite link)
const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageB = await ctxB.newPage();
const wsUrlsB = [];
pageB.on('websocket', (ws) => wsUrlsB.push(ws.url()));
const consoleErrorsB = [];
pageB.on('pageerror', (e) => consoleErrorsB.push(String(e.message || e)));
pageB.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) consoleErrorsB.push(m.text()); });

await pageB.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
await pageB.waitForSelector('.auth-card', { timeout: 15000 });
ok('invite link routes unauthenticated B to login with notice', pageB.url() === `${WEB}/login` && (await pageB.locator('.auth-notice').count()) === 1);
await pageB.screenshot({ path: '/tmp/parallax-e2e-B-login.png' });
await pageB.click('.auth-switch a');
await pageB.waitForSelector('#email');
await register(pageB, userB);
await pageB.waitForURL(/\/channels\/\d+\/\d+$/, { timeout: 20000 });
await pageB.waitForSelector(`.msg-content:has-text("${msgA1}")`, { timeout: 15000 });
ok('B registers via invite link and joins A\'s server', pageB.url().startsWith(`${WEB}/channels/`), pageB.url().replace(WEB, ''));
ok('B sees A\'s message history after join', (await pageB.locator('.msg-content', { hasText: msgA1 }).count()) === 1);
ok('B channel header is general', (await pageB.locator('.chat-header-name').innerText()) === 'general');

// reload -> history persists
await pageB.reload({ waitUntil: 'domcontentloaded' });
await pageB.waitForSelector(`.msg-content:has-text("${msgA1}")`, { timeout: 15000 });
ok('B refresh keeps session + history', true);

// Chat list has channel sidebar entries
ok('B sidebar shows general + random', (await pageB.locator('.channel-row', { hasText: 'general' }).count()) >= 1 && (await pageB.locator('.channel-row', { hasText: 'random' }).count()) >= 1);

// realtime: A posts, B sees without reload
const msgA2 = `Realtime ping ${stamp}`;
await pageA.fill('textarea[aria-label^="Message #"]', msgA2);
await pageA.press('textarea[aria-label^="Message #"]', 'Enter');
await pageB.waitForSelector(`.msg-content:has-text("${msgA2}")`, { timeout: 10000 });
ok('B receives A\'s new message in realtime over WS', true);
const wsB = wsUrlsB.find((u) => u.includes('/ws?token=')) || '';
ok('B websocket is wss://parallax-api.kyklos.dev', wsB.startsWith('wss://parallax-api.kyklos.dev/ws?token='), wsB.split('?')[0]);
const wsA = wsUrlsA.find((u) => u.includes('/ws?token=')) || '';
ok('A websocket is wss://parallax-api.kyklos.dev', wsA.startsWith('wss://parallax-api.kyklos.dev/ws?token='), wsA.split('?')[0]);

// member list shows both
await pageB.waitForSelector(`.member-row:has-text("${userA.displayName}")`, { timeout: 10000 });
await pageB.waitForSelector(`.member-row:has-text("${userB.displayName}")`, { timeout: 10000 });
ok('member list shows A and B', (await pageB.locator('.member-row').count()) === 2);
ok('A\'s member list updates to show B', (await pageA.locator(`.member-row:has-text("${userB.displayName}")`).count()) === 1);

// edit from A, realtime update on B
const row2 = pageA.locator('.msg', { hasText: msgA2 });
await row2.hover();
await row2.locator('button[aria-label="More"]').click();
await pageA.locator('.context-menu-item', { hasText: 'Edit Message' }).click();
const editBox = pageA.locator('.msg-edit textarea');
await editBox.fill(`${msgA2} (edited)`);
await editBox.press('Enter');
await pageB.waitForSelector(`.msg-content:has-text("${msgA2} (edited)")`, { timeout: 10000 });
ok('B receives realtime MESSAGE_UPDATE', true);
ok('edited tag shown', (await pageB.locator(`.msg:has-text("${msgA2} (edited)") .edited-tag`).count()) === 1);

// delete from A, realtime removal on B
const row2b = pageA.locator('.msg', { hasText: msgA2 });
await row2b.hover();
await row2b.locator('button[aria-label="More"]').click();
await pageA.locator('.context-menu-item', { hasText: 'Delete Message' }).click();
await pageA.locator('.confirm-modal button.btn-danger', { hasText: 'Delete' }).click();
await pageB.waitForFunction(
  (txt) => !Array.from(document.querySelectorAll('.msg-content')).some((el) => el.textContent.includes(txt + ' (edited)')),
  msgA2,
  { timeout: 10000 }
);
ok('B receives realtime MESSAGE_DELETE', true);

// typing indicator: B types -> A sees
await pageB.click('textarea[aria-label^="Message #"]');
await pageB.keyboard.type('typing something', { delay: 20 });
await pageA.waitForSelector('.typing-text', { timeout: 8000 });
const typingText = await pageA.locator('.typing-text').innerText();
ok('A sees typing indicator', typingText.includes('Playwright B'), typingText);
await pageB.locator('textarea[aria-label^="Message #"]').fill('');

// B posts, A sees
const msgB1 = `Reply from B ${stamp}`;
await pageB.fill('textarea[aria-label^="Message #"]', msgB1);
await pageB.press('textarea[aria-label^="Message #"]', 'Enter');
await pageA.waitForSelector(`.msg-content:has-text("${msgB1}")`, { timeout: 10000 });
ok('A receives B\'s message in realtime', true);

await pageB.screenshot({ path: '/tmp/parallax-e2e-B-chat.png' });
await pageA.screenshot({ path: '/tmp/parallax-e2e-A-chat.png' });

// session persistence after logout/login on B
await pageB.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
await pageB.waitForSelector('.chat-header-name', { timeout: 15000 });
await pageB.waitForURL(/\/channels\/\d+\/\d+$/, { timeout: 10000 });
ok('logged-in user visiting /login is redirected to app', true, pageB.url().replace(WEB, ''));
await pageB.waitForSelector(`.msg-content:has-text("${msgA1}")`, { timeout: 15000 });
ok('reload at /login opens A\'s channel with history', (await pageB.locator(`.msg-content:has-text("${msgA1}")`).count()) === 1, 'expected HTTP 404 document status is the Pages SPA fallback');

console.log('console errors A:', JSON.stringify(consoleErrorsA.slice(0, 5)));
console.log('console errors B:', JSON.stringify(consoleErrorsB.slice(0, 5)));
ok('no page errors (A)', consoleErrorsA.filter((e) => !e.includes('favicon')).length === 0, consoleErrorsA.slice(0, 2).join(' | '));
ok('no page errors (B)', consoleErrorsB.filter((e) => !e.includes('favicon')).length === 0, consoleErrorsB.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\nRESULT: ${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('FAILED:', failed.map((f) => f.name).join('; '));
  process.exit(1);
}
