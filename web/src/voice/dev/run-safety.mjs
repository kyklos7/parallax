#!/usr/bin/env node
/**
 * Voice safety-code verification.
 *
 * Launches real browser contexts through the dev harness + mock hub, joins
 * alice and bob, waits for their p2p safety codes and checks both sides compute
 * the same code (and the call-view popover shows it), then joins carol and
 * verifies all three peers share a NEW code after the mesh grows.
 *
 * Usage: node web/src/voice/dev/run-safety.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '../../..');

const require = createRequire(import.meta.url);
const webRequire = createRequire(path.join(webDir, 'package.json'));

function loadPlaywright() {
  const candidates = [
    'playwright',
    process.env.PLAYWRIGHT_PATH,
    '/home/ubuntu/.npm/_npx/e41f203b7505f1fb/node_modules/playwright',
    '/tmp/node_modules/playwright',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      /* try next */
    }
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_PATH to a playwright install.');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeout = 20000, interval = 150, label = 'condition' } = {}) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Timeout waiting for ${label}`);
    await sleep(interval);
  }
}

function createHub() {
  const sockets = new Map();
  const states = new Map();
  const sendTo = (uid, payload) => {
    const route = sockets.get(uid);
    if (!route) return;
    try {
      route.send(JSON.stringify(payload));
    } catch {
      /* socket gone */
    }
  };
  const broadcast = (payload, exceptUid = null) => {
    for (const [uid, route] of sockets) {
      if (uid === exceptUid) continue;
      try {
        route.send(JSON.stringify(payload));
      } catch {
        /* ignore */
      }
    }
  };
  const stateList = () => ({ type: 'VOICE_STATE_LIST', data: { states: [...states.values()] } });
  function dropUser(uid) {
    const cur = states.get(uid);
    if (!cur) return;
    states.delete(uid);
    broadcast({ type: 'VOICE_STATE_UPDATE', data: { ...cur, channelId: null } }, uid);
  }
  function bind(uid, ws) {
    sockets.set(uid, ws);
    ws.onMessage((raw) => {
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      const type = String(msg.type || '').toUpperCase();
      const data = msg.data && typeof msg.data === 'object' ? msg.data : msg;
      if (type === 'VOICE_JOIN') {
        const prev = states.get(uid);
        if (prev && (prev.guildId !== data.guildId || prev.channelId !== data.channelId)) {
          states.delete(uid);
          broadcast({ type: 'VOICE_STATE_UPDATE', data: { ...prev, channelId: null } }, uid);
        }
        const state = {
          userId: uid,
          guildId: data.guildId || '',
          channelId: data.channelId,
          selfMute: false,
          selfDeaf: false,
          video: false,
          streaming: false,
        };
        states.set(uid, state);
        sendTo(uid, stateList());
        broadcast({ type: 'VOICE_STATE_UPDATE', data: { ...state } }, uid);
        return;
      }
      if (type === 'VOICE_STATE_UPDATE') {
        const cur = states.get(uid);
        if (!cur) return;
        cur.selfMute = !!data.selfMute;
        cur.selfDeaf = !!data.selfDeaf;
        cur.video = !!data.video;
        cur.streaming = !!data.streaming;
        broadcast({ type: 'VOICE_STATE_UPDATE', data: { ...cur } }, uid);
        return;
      }
      if (type === 'VOICE_LEAVE') {
        dropUser(uid);
        return;
      }
      if (type === 'VOICE_SIGNAL') {
        const inner = data.data;
        if (data.toUserId != null) {
          sendTo(String(data.toUserId), { type: 'VOICE_SIGNAL', data: { fromUserId: uid, data: inner } });
        }
      }
    });
    ws.onClose(() => {
      if (sockets.get(uid) === ws) {
        sockets.delete(uid);
        dropUser(uid);
      }
    });
  }
  return { bind };
}

async function buildHarness() {
  const esbuild = webRequire('esbuild');
  const result = await esbuild.build({
    entryPoints: { harness: path.join(__dirname, 'harness.jsx') },
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    jsx: 'automatic',
    loader: { '.js': 'jsx' },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"VITE_API_URL":""}' },
    logLevel: 'silent',
  });
  const files = {};
  for (const out of result.outputFiles) {
    if (out.path.endsWith('.js')) files.js = out.text;
    else if (out.path.endsWith('.css')) files.css = out.text;
  }
  if (!files.js) throw new Error('esbuild produced no JS bundle');
  return files;
}

async function startServer(files) {
  const html = fs.readFileSync(path.join(__dirname, 'harness.html'), 'utf8');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/' || url.pathname.endsWith('harness.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (url.pathname.endsWith('harness.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      res.end(files.js);
      return;
    }
    if (url.pathname.endsWith('harness.css')) {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
      res.end(files.css || '');
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

const results = [];
function assert(condition, name, detail = '') {
  const ok = !!condition;
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  return ok;
}

async function openPage(browser, hub, baseUrl, user, name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(['microphone', 'camera'], { origin: baseUrl });
  await context.routeWebSocket(/\/ws(\?.*)?$/, (ws) => hub.bind(user, ws));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err && err.message ? err.message : err)));
  const url = `${baseUrl}/harness.html?user=${encodeURIComponent(user)}&name=${encodeURIComponent(name)}&view=call&guild=guild-1&channel=voice-1&peers=alice:Alice,bob:Bob,carol:Carol`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForSelector('[data-testid="join-button"]', { timeout: 15000 });
  } catch (err) {
    console.error(`harness did not render for ${user}. page errors:`, errors);
    console.error('body:', (await page.evaluate(() => document.body && document.body.innerText)).slice(0, 500));
    throw err;
  }
  return { context, page, errors };
}

async function join(page) {
  await page.click('[data-testid="join-button"]');
  await page.waitForFunction(() => window.__voice && window.__voice.snapshot().joined === true, null, {
    timeout: 15000,
    polling: 100,
  });
}

async function readSafety(page) {
  return page.evaluate(async () => {
    try {
      const c = await window.__voice.client.getSafetyCode();
      return c ? { code: c.code, emoji: c.emoji, fingerprintCount: c.fingerprintCount } : null;
    } catch {
      return null;
    }
  });
}

async function waitSafety(page, { notCode = null, label = 'safety code' } = {}) {
  return waitFor(
    async () => {
      const c = await readSafety(page);
      if (!c || !c.code) return null;
      if (notCode && c.code === notCode) return null;
      return c;
    },
    { timeout: 25000, label }
  );
}

async function main() {
  const { chromium } = loadPlaywright();
  const files = await buildHarness();
  const { server, port } = await startServer(files);
  const baseUrl = `http://127.0.0.1:${port}`;
  const hub = createHub();
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
    ],
  });

  let A;
  let B;
  let C;
  try {
    A = await openPage(browser, hub, baseUrl, 'alice', 'Alice');
    B = await openPage(browser, hub, baseUrl, 'bob', 'Bob');
    // Alones return null (incomplete).
    const alone = await readSafety(A.page).catch(() => null);
    assert(alone === null, 'no safety code while alone');

    await join(A.page);
    await join(B.page);
    await waitFor(
      () =>
        A.page.evaluate(() => {
          const p = window.__voice.snapshot().peers.bob;
          return !!p && p.connectionState === 'connected' && p.hasAudio;
        }),
      { label: 'alice peer connected' }
    );
    await waitFor(
      () =>
        B.page.evaluate(() => {
          const p = window.__voice.snapshot().peers.alice;
          return !!p && p.connectionState === 'connected' && p.hasAudio;
        }),
      { label: 'bob peer connected' }
    );

    const codeA = await waitSafety(A.page, { label: 'alice safety code' });
    const codeB = await waitSafety(B.page, { label: 'bob safety code' });
    assert(
      codeA.code === codeB.code,
      'two peers compute the same safety code',
      `${codeA.code} vs ${codeB.code}`
    );
    assert(
      JSON.stringify(codeA.emoji) === JSON.stringify(codeB.emoji),
      'two peers compute the same emoji row',
      codeA.emoji.join(' ')
    );
    assert(
      /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(codeA.code),
      'safety code has 3 groups of 4 base32 chars',
      codeA.code
    );

    // Popover UI shows the same code on Alice.
    await A.page.click('[data-testid="voice-safety-open"]');
    await A.page.waitForSelector('[data-testid="voice-safety-popover"]');
    await waitFor(
      async () => {
        const t = await A.page.locator('[data-testid="voice-safety-code"]').innerText();
        return t && t.trim() === codeA.code;
      },
      { timeout: 12000, label: 'popover shows safety code' }
    );
    const popText = await A.page.locator('[data-testid="voice-safety-popover"]').innerText();
    assert(
      /Peer-to-peer encrypted/.test(popText) && /DTLS-SRTP/.test(popText) && /no server relays media/.test(popText),
      'safety popover explains p2p DTLS-SRTP encryption'
    );
    await A.page.click('[data-testid="voice-safety-open"]');

    // Third peer joins → code must change and match on all three.
    C = await openPage(browser, hub, baseUrl, 'carol', 'Carol');
    await join(C.page);
    await waitFor(
      () =>
        A.page.evaluate(() => window.__voice.snapshot().members.length === 3 && !!window.__voice.snapshot().peers.carol),
      { timeout: 20000, label: 'alice sees carol' }
    );
    await waitFor(
      () =>
        B.page.evaluate(() => window.__voice.snapshot().members.length === 3 && !!window.__voice.snapshot().peers.carol),
      { timeout: 20000, label: 'bob sees carol' }
    );
    await waitFor(
      () =>
        C.page.evaluate(
          () =>
            window.__voice.snapshot().members.length === 3 &&
            window.__voice.snapshot().peers.alice &&
            window.__voice.snapshot().peers.bob
        ),
      { timeout: 20000, label: 'carol sees both peers' }
    );

    const codeA2 = await waitSafety(A.page, { notCode: codeA.code, label: 'alice new safety code' });
    const codeB2 = await waitSafety(B.page, { notCode: codeA.code, label: 'bob new safety code' });
    const codeC2 = await waitSafety(C.page, { notCode: codeA.code, label: 'carol safety code' });
    assert(codeA2.code !== codeA.code, 'safety code changes when a new peer joins', `${codeA.code} → ${codeA2.code}`);
    assert(
      codeA2.code === codeB2.code && codeB2.code === codeC2.code,
      'all three peers share the new safety code',
      `${codeA2.code} / ${codeB2.code} / ${codeC2.code}`
    );
    assert(
      JSON.stringify(codeA2.emoji) === JSON.stringify(codeC2.emoji),
      'all three peers share the new emoji row',
      codeA2.emoji.join(' ')
    );
    assert(
      codeA2.fingerprintCount > codeA.fingerprintCount,
      'fingerprint set grows with the mesh',
      `${codeA.fingerprintCount} → ${codeA2.fingerprintCount}`
    );
  } catch (err) {
    console.error('safety test error:', err.message);
    results.push({ name: 'safety test exception', ok: false, detail: err.message });
  } finally {
    for (const p of [A, B, C]) {
      try {
        await p?.context?.close();
      } catch {
        /* ignore */
      }
    }
    try {
      await browser.close();
    } catch {
      /* ignore */
    }
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
