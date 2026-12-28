#!/usr/bin/env node
/**
 * Voice lane loopback verification.
 *
 * Builds dev/harness.jsx with esbuild (from web/node_modules), serves it from a
 * tiny localhost HTTP server, mocks the app WebSocket hub inside Node with
 * Playwright's routeWebSocket(), and runs two real browser contexts (Chromium
 * with fake media devices) through a full voice call:
 *
 *   join → audio tracks both ways → mute → deafen → camera → screen share →
 *   speaking detection → ICE restart → leave cleanup → DM strip + no-audio path.
 *
 * Screenshots land in web/src/voice/dev/screenshots/.
 *
 * Usage: node web/src/voice/dev/run-loopback.mjs
 * Playwright is resolved from PLAYWRIGHT_PATH or the host's npx cache; it is
 * NOT a dependency of web/package.json.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '../../..');
const repoDir = path.resolve(webDir, '..');
const screenshotsDir = path.join(__dirname, 'screenshots');
fs.mkdirSync(screenshotsDir, { recursive: true });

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

async function waitForNode(fn, { timeout = 12000, interval = 100, label = 'condition' } = {}) {
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Timeout waiting for ${label}`);
    await sleep(interval);
  }
}

// ---------------------------------------------------------------------------
// mock signalling hub
// ---------------------------------------------------------------------------

function createHub() {
  const sockets = new Map();
  const states = new Map();
  const stats = { joins: 0, leaves: 0, stateUpdates: 0, signals: 0, offers: 0, answers: 0, candidates: 0 };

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
        stats.joins += 1;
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
        stats.stateUpdates += 1;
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
        stats.leaves += 1;
        dropUser(uid);
        return;
      }
      if (type === 'VOICE_SIGNAL') {
        stats.signals += 1;
        const inner = data.data;
        if (inner && inner.type === 'offer') stats.offers += 1;
        if (inner && inner.type === 'answer') stats.answers += 1;
        if (inner && inner.type === 'candidate') stats.candidates += 1;
        if (data.toUserId != null) {
          sendTo(String(data.toUserId), {
            type: 'VOICE_SIGNAL',
            data: { fromUserId: uid, data: inner },
          });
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

  return { bind, stats };
}

// ---------------------------------------------------------------------------
// build + serve
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// test
// ---------------------------------------------------------------------------

const results = [];
function assert(condition, name, detail = '') {
  const ok = !!condition;
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  return ok;
}

const snap = (page) =>
  page.evaluate(() => {
    const s = window.__voice.snapshot();
    const peers = {};
    for (const [uid, p] of Object.entries(s.peers || {})) {
      peers[uid] = {
        connectionState: p.connectionState,
        hasAudio: p.hasAudio,
        hasVideo: p.hasVideo,
        hasScreen: p.hasScreen,
        screenShareAudio: p.screenShareAudio,
        audioTracks: p.audioStream
          ? p.audioStream.getAudioTracks().map((t) => ({ readyState: t.readyState, muted: t.muted, enabled: t.enabled }))
          : [],
        videoTracks: p.videoStream
          ? p.videoStream.getVideoTracks().map((t) => ({ readyState: t.readyState, muted: t.muted }))
          : [],
        screenVideoTracks: p.screenStream
          ? p.screenStream.getVideoTracks().map((t) => ({ readyState: t.readyState, muted: t.muted }))
          : [],
        screenAudioTracks: p.screenStream
          ? p.screenStream.getAudioTracks().map((t) => ({ readyState: t.readyState }))
          : [],
      };
    }
    return {
      joined: s.joined,
      connectionStatus: s.connectionStatus,
      guildId: s.guildId,
      channelId: s.channelId,
      selfMute: s.selfMute,
      selfDeaf: s.selfDeaf,
      video: s.video,
      streaming: s.streaming,
      screenShareAudio: s.screenShareAudio,
      screenShareNote: s.screenShareNote,
      screenShareError: s.screenShareError,
      error: s.error,
      members: s.members.map((m) => ({ userId: m.userId, selfMute: m.selfMute, selfDeaf: m.selfDeaf, video: m.video, streaming: m.streaming })),
      states: s.states,
      peers,
      speaking: s.speaking,
      localSpeaking: s.localSpeaking,
      localHasAudio: s.localHasAudio,
      localVideoTracks: s.localVideoStream ? s.localVideoStream.getVideoTracks().map((t) => t.readyState) : [],
      localScreenTracks: s.localScreenStream ? s.localScreenStream.getTracks().map((t) => ({ kind: t.kind, readyState: t.readyState })) : [],
      devices: {
        audioinput: s.devices.audioinput.length,
        audiooutput: s.devices.audiooutput.length,
        videoinput: s.devices.videoinput.length,
      },
      canSelectOutput: s.canSelectOutput,
      rttMs: s.rttMs,
    };
  });

async function waitSnap(page, predicate, label, timeout = 15000) {
  await page
    .waitForFunction(predicate, null, { timeout, polling: 100 })
    .catch(() => {
      throw new Error(`Timeout waiting for snapshot: ${label}`);
    });
}

async function openPage(browser, hub, baseUrl, { user, name, view = 'call', stripAudio = false, guild = 'guild-1', channel = 'voice-1' }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(['microphone', 'camera'], { origin: baseUrl });
  await context.addInitScript(() => {
    window.__trackStops = 0;
    if (typeof MediaStreamTrack !== 'undefined' && MediaStreamTrack.prototype && !MediaStreamTrack.prototype.__voicePatched) {
      const origStop = MediaStreamTrack.prototype.stop;
      MediaStreamTrack.prototype.stop = function patchedStop(...args) {
        window.__trackStops += 1;
        return origStop.apply(this, args);
      };
      MediaStreamTrack.prototype.__voicePatched = true;
    }
  });
  if (stripAudio) {
    await context.addInitScript(() => {
      const tryPatch = () => {
        const md = navigator.mediaDevices;
        if (!md || typeof md.getDisplayMedia !== 'function' || md.getDisplayMedia.__stripped) return;
        const orig = md.getDisplayMedia.bind(md);
        md.getDisplayMedia = async (opts) => {
          const stream = await orig(opts);
          for (const track of stream.getAudioTracks()) {
            stream.removeTrack(track);
            track.stop();
          }
          window.__displayStripped = true;
          return stream;
        };
        md.getDisplayMedia.__stripped = true;
      };
      if (navigator.mediaDevices) tryPatch();
      else document.addEventListener('DOMContentLoaded', tryPatch);
    });
  }
  await context.routeWebSocket(/\/ws(\?.*)?$/, (ws) => hub.bind(user, ws));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err && err.message ? err.message : err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  const peers = 'alice:Alice,bob:Bob,carol:Carol,dave:Dave';
  const url = `${baseUrl}/harness.html?user=${encodeURIComponent(user)}&name=${encodeURIComponent(name)}&view=${view}&guild=${encodeURIComponent(guild)}&channel=${encodeURIComponent(channel)}&peers=${peers}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="join-button"]', { timeout: 15000 });
  return { context, page, errors };
}

async function join(page) {
  await page.click('[data-testid="join-button"]');
  await waitSnap(page, () => window.__voice.snapshot().joined === true, 'joined');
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
      '--auto-select-desktop-capture-source=Entire screen',
      '--enable-usermedia-screen-capturing',
      '--no-sandbox',
    ],
  });

  const allErrors = [];
  let contexts = [];
  try {
    // -----------------------------------------------------------------------
    // Scenario 1: full call view (alice + bob)
    // -----------------------------------------------------------------------
    const A = await openPage(browser, hub, baseUrl, { user: 'alice', name: 'Alice', view: 'call' });
    const B = await openPage(browser, hub, baseUrl, { user: 'bob', name: 'Bob', view: 'call' });
    contexts = [A, B];

    await join(A.page);
    await join(B.page);

    await waitSnap(
      B.page,
      () =>
        window.__voice.snapshot().members.length === 2 &&
        !!window.__voice.snapshot().peers.alice &&
        window.__voice.snapshot().peers.alice.hasAudio,
      'bob sees alice + audio'
    );
    await waitSnap(
      A.page,
      () =>
        window.__voice.snapshot().members.length === 2 &&
        !!window.__voice.snapshot().peers.bob &&
        window.__voice.snapshot().peers.bob.hasAudio,
      'alice sees bob + audio'
    );

    let sa = await snap(A.page);
    let sb = await snap(B.page);

    assert(sa.joined && sb.joined, 'two peers join the same voice channel');
    assert(sa.members.length === 2 && sb.members.length === 2, 'membership shows both peers', `A=${sa.members.length} B=${sb.members.length}`);
    assert(
      sa.peers.bob &&
        sa.peers.bob.audioTracks.some((t) => t.readyState === 'live') &&
        sb.peers.alice &&
        sb.peers.alice.audioTracks.some((t) => t.readyState === 'live'),
      'audio tracks reach each other (ontrack)',
      `A<-bob ${sa.peers.bob.audioTracks.length} track(s), B<-alice ${sb.peers.alice.audioTracks.length} track(s)`
    );
    const eventsA0 = await A.page.evaluate(() => window.__voice.events());
    const eventsB0 = await B.page.evaluate(() => window.__voice.events());
    assert(
      eventsA0.some((e) => e.type === 'peer-audio' && e.userId === 'bob') &&
        eventsB0.some((e) => e.type === 'peer-audio' && e.userId === 'alice'),
      'peer-audio stream events fired on both sides'
    );
    const localTracksA = await A.page.evaluate(() => window.__voice.localTracks());
    assert(
      localTracksA.some((t) => t.role === 'audio' && t.readyState === 'live'),
      'local microphone track is live',
      localTracksA.map((t) => `${t.role}:${t.readyState}`).join(',')
    );
    assert(
      sa.devices.audioinput >= 1 && sa.devices.videoinput >= 1 && typeof sa.canSelectOutput === 'boolean',
      'device enumeration lists audio/video inputs',
      `audioin=${sa.devices.audioinput} videoin=${sa.devices.videoinput} outputs=${sa.devices.audiooutput} canSelectOutput=${sa.canSelectOutput}`
    );

    // Mute propagation
    await A.page.click('[data-testid="voice-mute"]');
    await waitSnap(
      B.page,
      () => window.__voice.snapshot().states.alice && window.__voice.snapshot().states.alice.selfMute === true,
      'bob sees alice muted'
    );
    sb = await snap(B.page);
    const muteBadgeCount = await B.page.locator('[data-voice-mute-badge="alice"]').count();
    assert(sb.states.alice.selfMute === true, 'mute state propagates to the other peer');
    assert(muteBadgeCount === 1, 'mute badge renders on the muted user tile', `count=${muteBadgeCount}`);
    assert(hub.stats.stateUpdates >= 1, 'VOICE_STATE_UPDATE sent over WS', `updates=${hub.stats.stateUpdates}`);

    // Unmute again for speaking detection later
    await A.page.click('[data-testid="voice-mute"]');
    await waitSnap(A.page, () => window.__voice.snapshot().selfMute === false, 'alice unmuted');

    // Deafen: all remote audio elements muted
    await waitForNode(
      () => A.page.evaluate(() => document.querySelectorAll('.voice-audio-sinks audio').length >= 1),
      { label: 'remote audio element' }
    );
    const audioBeforeDeaf = await A.page.evaluate(() =>
      Array.from(document.querySelectorAll('.voice-audio-sinks audio')).map((a) => a.muted)
    );
    await A.page.click('[data-testid="voice-deaf"]');
    await waitSnap(A.page, () => window.__voice.snapshot().selfDeaf === true, 'alice deafened');
    await waitForNode(
      () =>
        A.page.evaluate(() => {
          const els = Array.from(document.querySelectorAll('.voice-audio-sinks audio'));
          return els.length > 0 && els.every((a) => a.muted === true);
        }),
      { label: 'remote audio elements muted' }
    );
    const audioAfterDeaf = await A.page.evaluate(() =>
      Array.from(document.querySelectorAll('.voice-audio-sinks audio')).map((a) => a.muted)
    );
    assert(
      audioBeforeDeaf.some((m) => m === false) && audioAfterDeaf.every((m) => m === true),
      'deafen mutes every remote audio element',
      `before=${JSON.stringify(audioBeforeDeaf)} after=${JSON.stringify(audioAfterDeaf)}`
    );
    await A.page.click('[data-testid="voice-deaf"]');
    await waitSnap(A.page, () => window.__voice.snapshot().selfDeaf === false, 'alice undeafened');

    // Camera
    await A.page.click('[data-testid="voice-video"]');
    await waitSnap(A.page, () => window.__voice.snapshot().video === true, 'alice camera on');
    await waitSnap(
      B.page,
      () =>
        window.__voice.snapshot().states.alice &&
        window.__voice.snapshot().states.alice.video === true &&
        window.__voice.snapshot().peers.alice &&
        window.__voice.snapshot().peers.alice.hasVideo,
      'bob receives alice camera'
    );
    sa = await snap(A.page);
    sb = await snap(B.page);
    assert(
      sa.localVideoTracks.some((r) => r === 'live') && sb.peers.alice.videoTracks.some((t) => t.readyState === 'live'),
      'camera track reaches the other peer',
      `A local=${sa.localVideoTracks} B remote=${sb.peers.alice.videoTracks.length}`
    );
    assert(
      (await B.page.locator('[data-voice-tile="alice"] video').count()) >= 1,
      'remote tile renders a <video> element'
    );

    // Screen share (real headless capture via --auto-select-desktop-capture-source)
    await A.page.click('[data-testid="voice-screen"]');
    await waitSnap(A.page, () => window.__voice.snapshot().streaming === true, 'alice screen share started', 20000);
    await waitSnap(
      B.page,
      () =>
        window.__voice.snapshot().states.alice &&
        window.__voice.snapshot().states.alice.streaming === true &&
        window.__voice.snapshot().peers.alice &&
        window.__voice.snapshot().peers.alice.hasScreen,
      'bob receives alice screen share',
      20000
    );
    sa = await snap(A.page);
    sb = await snap(B.page);
    const aHasScreenAudio = sa.screenShareAudio === true;
    assert(
      typeof sa.screenShareAudio === 'boolean' && sa.localScreenTracks.some((t) => t.kind === 'video' && t.readyState === 'live'),
      'screen share video track is live',
      `audio=${sa.screenShareAudio} tracks=${JSON.stringify(sa.localScreenTracks)}`
    );
    assert(
      aHasScreenAudio ? sa.screenShareNote === '' : sa.screenShareNote.toLowerCase().includes('no system audio'),
      'screenShareAudio flag and note agree',
      `screenShareAudio=${sa.screenShareAudio} note=${JSON.stringify(sa.screenShareNote)}`
    );
    await waitForNode(
      () =>
        B.page.evaluate((expected) => {
          const p = window.__voice.snapshot().peers.alice;
          return !!p && p.screenShareAudio === expected;
        }, aHasScreenAudio),
      { label: 'bob screen audio classification', timeout: 10000 }
    ).catch(() => {});
    sb = await snap(B.page);
    assert(
      sb.peers.alice.screenVideoTracks.some((t) => t.readyState === 'live'),
      'screen share video track arrives at the other peer',
      `B screenVideoTracks=${sb.peers.alice.screenVideoTracks.length}, B screenShareAudio=${sb.peers.alice.screenShareAudio}`
    );
    await waitForNode(
      () => B.page.evaluate(() => document.querySelectorAll('[data-voice-screen-stage]').length === 1),
      { label: 'screen stage focus' }
    );
    assert(
      (await B.page.locator('[data-voice-screen-stage]').count()) === 1,
      'screen share takes focus in the call view'
    );
    assert((await B.page.locator('.voice-live-badge').count()) >= 1, 'LIVE badge visible');
    const watchersText = (await B.page.locator('[data-testid="voice-watchers"]').innerText()).trim();
    assert(watchersText === '1', 'watcher count shows 1', `watchers="${watchersText}"`);
    assert(
      sb.peers.alice.screenAudioTracks.length === (aHasScreenAudio ? 1 : 0),
      'screen audio track presence matches the sharer',
      `sharer audio=${aHasScreenAudio}, viewer audio tracks=${sb.peers.alice.screenAudioTracks.length}`
    );
    const noteOnB = await B.page.locator('[data-testid="voice-screen-note"]').count();
    assert(
      aHasScreenAudio ? noteOnB === 0 : noteOnB === 1,
      'viewer no-system-audio note matches capture result',
      `noteCount=${noteOnB}`
    );

    await A.page.screenshot({ path: path.join(screenshotsDir, 'call-alice-sharing.png') });
    await B.page.screenshot({ path: path.join(screenshotsDir, 'call-bob-viewing.png') });

    // Grid / focus toggles
    await B.page.click('[data-testid="voice-view-grid"]');
    await waitForNode(() => B.page.evaluate(() => document.querySelectorAll('[data-voice-screen-stage]').length === 0 && document.querySelectorAll('[data-voice-tile]').length === 2), { label: 'grid mode' });
    assert(await B.page.locator('[data-voice-tile="alice"] .voice-live-badge').count() >= 1, 'LIVE badge on grid tile');
    await B.page.click('[data-voice-tile="bob"]');
    await waitForNode(() => B.page.evaluate(() => document.querySelectorAll('.voice-focus-stage').length === 1), { label: 'focus mode' });
    assert((await B.page.locator('.voice-focus-stage').count()) === 1, 'focus mode renders a big tile');
    await B.page.click('[data-testid="voice-view-grid"]');

    // Stop screen share — remote stream flags must clear
    await A.page.click('[data-testid="voice-screen"]');
    await waitSnap(A.page, () => window.__voice.snapshot().streaming === false, 'alice screen share stopped');
    await waitSnap(
      B.page,
      () =>
        window.__voice.snapshot().states.alice &&
        window.__voice.snapshot().states.alice.streaming === false &&
        window.__voice.snapshot().peers.alice &&
        window.__voice.snapshot().peers.alice.hasScreen === false,
      'bob clears screen share flags'
    );
    assert(
      (await B.page.locator('[data-voice-screen-stage]').count()) === 0,
      'screen share stage closes after stop'
    );

    // Speaking detection (local analyser RMS; fake device beeps)
    const speakingOk = await A.page
      .waitForFunction(
        () => window.__voice.events().some((e) => e.type === 'speaking' && e.userId === 'alice' && e.value === true),
        null,
        { timeout: 15000, polling: 100 }
      )
      .then(() => true)
      .catch(() => false);
    const speakingEventsA = await A.page.evaluate(() =>
      window.__voice.events().filter((e) => e.type === 'speaking' && e.userId === 'alice').map((e) => e.value)
    );
    assert(speakingOk, 'speaking detector produces updates', `transitions=${speakingEventsA.length} [${speakingEventsA.join(',')}]`);
    const localSpeakingNow = (await snap(A.page)).localSpeaking;
    assert(typeof localSpeakingNow === 'boolean', 'localSpeaking flag is exposed', `value=${localSpeakingNow}`);
    const remoteSpeakingSeen = await B.page.evaluate(() =>
      window.__voice.events().some((e) => e.type === 'speaking' && e.userId === 'alice' && e.value === true)
    );
    console.log(`INFO  remote speaking via getSynchronizationSources observed: ${remoteSpeakingSeen}`);
    const remoteAudioDebug = await B.page.evaluate(() => {
      const c = window.__voice.client;
      const peer = c._peers.get('alice');
      if (!peer) return null;
      const out = { meta: peer.remoteMeta, remote: [] };
      for (const [id, entry] of peer.remoteTracks) {
        let levels = null;
        try {
          levels = (entry.receiver.getSynchronizationSources ? entry.receiver.getSynchronizationSources() : []).map(
            (s) => s.audioLevel
          );
        } catch (e) {
          levels = `err:${e.message}`;
        }
        out.remote.push({ id, kind: entry.track.kind, levels, hasFn: typeof entry.receiver.getSynchronizationSources });
      }
      return out;
    });
    console.log(`INFO  remote audio debug: ${JSON.stringify(remoteAudioDebug)}`);
    const rendersA = await A.page.evaluate(() => window.__voice.renders());
    console.log(`INFO  alice React renders so far: ${rendersA}`);

    // ICE restart
    const offersBefore = hub.stats.offers;
    await A.page.evaluate(() => window.__voice.client.forceIceRestart());
    await waitForNode(() => hub.stats.offers > offersBefore, { label: 'ICE restart offer', timeout: 8000 });
    await sleep(1800);
    sa = await snap(A.page);
    sb = await snap(B.page);
    assert(
      hub.stats.offers > offersBefore && hub.stats.signals > 0,
      'ICE restart triggers a fresh offer/answer exchange',
      `offers ${offersBefore}→${hub.stats.offers}, answers=${hub.stats.answers}`
    );
    assert(
      sa.peers.bob && sa.peers.bob.connectionState === 'connected' && sb.peers.alice && sb.peers.alice.connectionState === 'connected',
      'peers reconnect after ICE restart',
      `A=${sa.peers.bob && sa.peers.bob.connectionState} B=${sb.peers.alice && sb.peers.alice.connectionState}`
    );
    assert(
      sb.peers.alice.audioTracks.some((t) => t.readyState === 'live'),
      'audio track still live after ICE restart'
    );

    // Leave + cleanup
    const localBeforeLeave = await A.page.evaluate(() => window.__voice.localTracks());
    const stopsBefore = await A.page.evaluate(() => window.__voice.trackStops());
    await A.page.click('[data-testid="voice-leave"]');
    await waitSnap(A.page, () => window.__voice.snapshot().joined === false, 'alice left');
    await waitSnap(
      B.page,
      () =>
        window.__voice.snapshot().members.length === 1 &&
        !window.__voice.snapshot().states.alice &&
        !window.__voice.snapshot().peers.alice,
      'bob cleans up after alice leaves'
    );
    const stopsAfter = await A.page.evaluate(() => window.__voice.trackStops());
    sa = await snap(A.page);
    assert(localBeforeLeave.length > 0, 'had local tracks before leaving', `tracks=${localBeforeLeave.length}`);
    assert(stopsAfter > stopsBefore, 'leave stops local media tracks', `stop calls ${stopsBefore}→${stopsAfter}`);
    assert(
      sa.joined === false && Object.keys(sa.peers).length === 0 && sa.localHasAudio === false,
      'leave clears peers and local media state'
    );
    assert(hub.stats.leaves >= 1, 'VOICE_LEAVE sent over WS', `leaves=${hub.stats.leaves}`);
    assert((await B.page.locator('[data-voice-tile="alice"]').count()) === 0, 'remote peer removes the left user tile');

    // -----------------------------------------------------------------------
    // Scenario 2: DM strip + graceful missing-system-audio path (carol + dave)
    // -----------------------------------------------------------------------
    const C = await openPage(browser, hub, baseUrl, {
      user: 'carol',
      name: 'Carol',
      view: 'strip',
      stripAudio: true,
      guild: '@me',
      channel: 'dm-carol-dave',
    });
    const D = await openPage(browser, hub, baseUrl, {
      user: 'dave',
      name: 'Dave',
      view: 'strip',
      guild: '@me',
      channel: 'dm-carol-dave',
    });
    contexts = [A, B, C, D];

    await join(C.page);
    await join(D.page);
    await waitSnap(
      D.page,
      () =>
        window.__voice.snapshot().members.length === 2 &&
        !!window.__voice.snapshot().peers.carol &&
        window.__voice.snapshot().peers.carol.hasAudio,
      'dave receives carol audio in strip'
    );
    assert((await D.page.locator('[data-voice-strip]').count()) === 1, 'compact strip renders in DM view');
    assert((await D.page.locator('[data-voice-tile]').count()) === 2, 'strip shows both participant tiles');
    const stripTileVideo = await D.page.evaluate(() => {
      const s = window.__voice.snapshot();
      return !!(
        s.peers.carol &&
        s.peers.carol.audioStream &&
        s.peers.carol.audioStream.getAudioTracks().some((t) => t.readyState === 'live')
      );
    });
    assert(stripTileVideo, 'strip peers exchange audio');

    await C.page.click('[data-testid="voice-screen"]');
    await waitSnap(C.page, () => window.__voice.snapshot().streaming === true, 'carol screen share started', 20000);
    await waitSnap(
      D.page,
      () =>
        window.__voice.snapshot().states.carol &&
        window.__voice.snapshot().states.carol.streaming === true &&
        window.__voice.snapshot().peers.carol &&
        window.__voice.snapshot().peers.carol.hasScreen,
      'dave receives screen in strip',
      20000
    );
    const sc = await snap(C.page);
    const sd = await snap(D.page);
    assert(
      sc.screenShareAudio === false,
      'no-audio display capture surfaces screenShareAudio:false',
      `audio=${sc.screenShareAudio}`
    );
    assert(
      sc.screenShareNote.toLowerCase().includes('no system audio'),
      'sharer shows a note when system audio is missing',
      JSON.stringify(sc.screenShareNote)
    );
    assert(
      sd.peers.carol.screenShareAudio === false && sd.peers.carol.screenVideoTracks.some((t) => t.readyState === 'live'),
      'viewer sees video-only screen share (screenShareAudio:false)'
    );
    await waitForNode(
      () => C.page.evaluate(() => document.querySelectorAll('[data-testid="voice-strip-note"]').length === 1),
      { label: 'sharer strip note' }
    );
    await waitForNode(
      () => D.page.evaluate(() => document.querySelectorAll('[data-testid="voice-strip-note"]').length === 1),
      { label: 'viewer strip note' }
    );
    assert(await C.page.locator('[data-testid="voice-strip-note"]').count() === 1, 'strip shows no-system-audio note for sharer');
    assert(await D.page.locator('[data-testid="voice-strip-note"]').count() === 1, 'strip shows video-only note for viewer');
    assert(await D.page.locator('[data-voice-tile="carol"] .voice-live-badge').count() >= 1, 'strip tile shows LIVE badge');

    await D.page.screenshot({ path: path.join(screenshotsDir, 'dm-strip-dave-viewing.png') });

    await C.page.click('[data-testid="voice-leave"]');
    await waitSnap(D.page, () => window.__voice.snapshot().members.length === 1, 'carol leave cleans up strip');
    assert((await D.page.locator('[data-voice-tile]').count()) === 1, 'strip drops the departed participant');

    for (const ctx of contexts) allErrors.push(...ctx.errors);
  } catch (err) {
    console.error('TEST ERROR:', err && err.stack ? err.stack : err);
    results.push({ name: 'test run completed without errors', ok: false, detail: String(err && err.message ? err.message : err) });
    for (const ctx of contexts) allErrors.push(...ctx.errors);
  } finally {
    for (const ctx of contexts) {
      try {
        await ctx.context.close();
      } catch {
        /* ignore */
      }
    }
    await browser.close();
    server.close();
  }

  const realErrors = allErrors.filter((e) => !/favicon|net::ERR_ABORTED.*favicon/i.test(e));
  assert(realErrors.length === 0, 'no browser page errors', realErrors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n--- summary ---');
  console.log(`checks: ${results.length - failed.length}/${results.length} passed`);
  console.log(`hub: joins=${hub.stats.joins} leaves=${hub.stats.leaves} stateUpdates=${hub.stats.stateUpdates} signals=${hub.stats.signals} offers=${hub.stats.offers} answers=${hub.stats.answers} candidates=${hub.stats.candidates}`);
  if (failed.length) {
    console.log(`FAILED: ${failed.map((f) => f.name).join('; ')}`);
    process.exitCode = 1;
  } else {
    console.log('all loopback checks passed');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
