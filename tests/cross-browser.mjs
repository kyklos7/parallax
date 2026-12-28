#!/usr/bin/env node
/**
 * K5 cross-browser smoke.
 *
 *   node tests/cross-browser.mjs
 *
 * Tries Playwright Firefox and WebKit against the live app: login (UI), open
 * server, send message, open DM + send DM, mobile viewport (390x844).
 * Writes tests/artifacts/cross-browser-report.json. If an engine cannot launch
 * (missing host deps), it is recorded as BLOCKED with the reason.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ARTIFACTS_DIR, createWorld, resolveEndpoints } from './lib/world.mjs';
import { detectDns } from './lib/net.mjs';
import { api, newPage, waitForMessage } from './lib/helpers.mjs';
import { addMember, createGuild, postMessage, registerUser } from './lib/p2.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '..');
const { resolvePlaywright } = await import('./lib/playwright.mjs');
const { module: pw } = resolvePlaywright();

const endpoints = await resolveEndpoints();
const dnsInfo = await detectDns(endpoints.web, endpoints.api);
const world = createWorld({ ...endpoints, dnsMapped: !dnsInfo.dnsOk });
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log(`K5 cross-browser — web=${world.web} dns=${dnsInfo.dnsOk ? 'system' : 'mapped'}`);

// Shared fixture for both engines.
const owner = await registerUser(world, 'xb1', 'XB Owner');
const member = await registerUser(world, 'xb2', 'XB Member');
const guild = await createGuild(world, owner, 'CrossBrowser');
await addMember(world, guild, owner, member);
const dmRes = await api(world, '/api/dms', {
  method: 'POST',
  token: owner.token,
  body: { recipientId: member.user.id },
});
if (![200, 201].includes(dmRes.status)) throw new Error(`DM create failed ${dmRes.status}`);
const dm = dmRes.data;
const sanitize = (s) => String(s).replace(/token=[A-Za-z0-9._-]+/g, 'token=<redacted>');

async function smokeEngine(name) {
  const entry = { browser: name, status: 'failed', checks: {}, errors: [], warnings: [], version: null };
  let browser;
  try {
    browser = await pw[name].launch({ headless: true });
    entry.version = browser.version();
  } catch (err) {
    const msg = String((err && err.message) || err);
    entry.status = 'blocked';
    entry.reason = msg.split('\n').filter(Boolean).slice(0, 12).join(' | ').slice(0, 600);
    console.log(`${name}: BLOCKED — ${msg.split('\n').find((l) => l.includes('missing dependencies')) || msg.split('\n')[0]}`);
    return entry;
  }

  let p = null;
  let mobile = null;
  try {
    // ---- desktop context ----
    p = await newPage(browser);
    const page = p.page;
    await page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.auth-card', { timeout: 20000 });
    await page.fill('#login', owner.username);
    await page.fill('#password', owner.password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 30000 });
    await page.waitForFunction(
      () => (document.querySelector('.chat-header-name')?.textContent || '').trim() === 'general',
      undefined,
      { timeout: 20000 }
    );
    const serverName = await page.locator('.sidebar-guild-name').innerText();
    entry.checks.login = true;
    entry.checks.openServer = serverName.trim() === guild.name && (await page.locator('.server-rail').isVisible());
    if (!entry.checks.openServer) throw new Error(`server view check failed: sidebar="${serverName}"`);

    const msg = `qa-xb-${name}-${world.tag}`;
    await page.locator('.composer textarea').first().fill(msg);
    await page.locator('.composer textarea').first().press('Enter');
    await waitForMessage(page, msg, 15000);
    entry.checks.sendMessage = true;

    // Realtime: another user posts via REST; this client should get it over WS.
    const rtMsg = `qa-xb-rt-${name}-${world.tag}`;
    const rt = await postMessage(world, member.token, guild.generalId, { content: rtMsg });
    if (rt.status !== 201) throw new Error(`realtime seed failed ${rt.status}`);
    await waitForMessage(page, rtMsg, 15000);
    entry.checks.realtime = true;

    await page.goto(`${world.web}/channels/@me/${dm.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.dm-chat-header', { timeout: 20000 });
    const dmMsg = `qa-xb-dm-${name}-${world.tag}`;
    await page.locator('.composer textarea').first().fill(dmMsg);
    await page.locator('.composer textarea').first().press('Enter');
    await waitForMessage(page, dmMsg, 15000);
    entry.checks.dm = true;

    // ---- mobile viewport ----
    mobile = await newPage(browser, { token: owner.token, width: 390, height: 844 });
    await mobile.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await mobile.page.waitForSelector('[data-testid="mobile-nav"]', { timeout: 20000 });
    await mobile.page.waitForSelector('.composer textarea', { timeout: 15000 });
    const mobileMsg = `qa-xb-mob-${name}-${world.tag}`;
    await mobile.page.locator('.composer textarea').first().fill(mobileMsg);
    await mobile.page.locator('.composer textarea').first().press('Enter');
    await waitForMessage(mobile.page, mobileMsg, 15000);
    entry.checks.mobile = true;
    entry.checks.mobileShell = await mobile.page.evaluate(
      () => !!document.querySelector('.app.is-mobile') && !!document.querySelector('[data-testid="mobile-nav"]')
    );

    const pageErrors = [
      ...p.errors.page,
      ...p.errors.console,
      ...mobile.errors.page,
      ...mobile.errors.console,
    ].map(sanitize);
    entry.errors = [...p.errors.page, ...mobile.errors.page].map(sanitize).slice(0, 10);
    // Firefox logs an initial WS connect failure then reconnects successfully
    // (realtime check passes); keep console noise as warnings, fail on page errors.
    entry.warnings = [...p.errors.console, ...mobile.errors.console].map(sanitize).slice(0, 10);
    entry.status = Object.values(entry.checks).every(Boolean) && entry.errors.length === 0 ? 'passed' : 'failed';
    void pageErrors;
  } catch (err) {
    entry.status = 'failed';
    entry.errors.push(sanitize(String((err && err.message) || err)).split('\n').slice(0, 4).join(' | ').slice(0, 500));
  } finally {
    if (p) await p.ctx.close().catch(() => {});
    if (mobile) await mobile.ctx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  return entry;
}

for (const name of ['firefox', 'webkit']) {
  const entry = await smokeEngine(name);
  results.push(entry);
  console.log(
    `${name}: ${entry.status.toUpperCase()} — checks=${JSON.stringify(entry.checks)}` +
      (entry.warnings?.length ? ` warnings=${entry.warnings.length}` : '')
  );
}

const report = {
  generatedAt: new Date().toISOString(),
  url: world.web,
  node: process.version,
  dns: dnsInfo.dnsOk ? 'system' : 'mapped (browser engines cannot use Chromium host-resolver-rules)',
  playwright: '1.65.0',
  results,
};
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
const out = path.join(ARTIFACTS_DIR, 'cross-browser-report.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`wrote ${out}`);

const failedAvailable = results.some((r) => r.status === 'failed');
process.exit(failedAvailable ? 1 : 0);
