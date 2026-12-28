#!/usr/bin/env node
/**
 * Parallax UI tour capture (before/after screenshots).
 *
 *   node tests/ui-tour.mjs [OUT_DIR]
 *   UI_TOUR_OUT=/path/to/out node tests/ui-tour.mjs
 *
 * Registers two throwaway users, seeds a guild with text + voice channels and
 * rich message content, then captures a deterministic 1440x900 + 390x844 tour
 * (including the message More menu, settings, pins drawer and emoji picker)
 * and writes manifest.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadChromium } from './lib/playwright.mjs';
import { api, newPage } from './lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  sleep,
  uploadFile,
} from './lib/p2.mjs';
import { detectDns, hostResolverArgs, httpsText } from './lib/net.mjs';
import { TESTS_DIR, createWorld, resolveEndpoints } from './lib/world.mjs';

const outArg =
  process.argv.find((a) => a.startsWith('--out='))?.slice('--out='.length) ||
  process.argv[2] ||
  process.env.UI_TOUR_OUT ||
  path.join(TESTS_DIR, 'artifacts', 'ui-tour');
const OUT = path.resolve(outArg);
fs.mkdirSync(OUT, { recursive: true });

// --- tiny PNG generator (no dependencies) ---------------------------------
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(width, height, fn) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fn(x, y, width, height);
      const i = row + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
function gradientPng(width, height, c1, c2, accent = null) {
  return makePng(width, height, (x, y, w, h) => {
    const t = (x / w + y / h) / 2;
    let r = c1[0] + (c2[0] - c1[0]) * t;
    let g = c1[1] + (c2[1] - c1[1]) * t;
    let b = c1[2] + (c2[2] - c1[2]) * t;
    if (accent) {
      const cx = w * 0.72;
      const cy = h * 0.3;
      const d = Math.hypot(x - cx, y - cy);
      if (d < h * 0.22) {
        const a = 0.85 * (1 - d / (h * 0.22));
        r = r + (accent[0] - r) * a;
        g = g + (accent[1] - g) * a;
        b = b + (accent[2] - b) * a;
      }
      const bx = w * 0.22;
      const by = h * 0.72;
      if (Math.abs(x - bx) < w * 0.12 && Math.abs(y - by) < h * 0.08) {
        r = r * 0.65 + 255 * 0.35;
        g = g * 0.65 + 255 * 0.35;
        b = b * 0.65 + 255 * 0.35;
      }
    }
    return [clamp(r), clamp(g), clamp(b)];
  });
}

// --- capture helpers ------------------------------------------------------
const manifest = [];
let shotIndex = 0;
async function shot(page, file, description, { animations = 'disabled', fullPage = false } = {}) {
  const target = path.join(OUT, file);
  try {
    await page.screenshot({ path: target, fullPage, animations, caret: 'hide', timeout: 20000 });
    manifest.push({ file, description, status: 'ok' });
    shotIndex++;
    console.log(`SHOT ${String(shotIndex).padStart(2, '0')} ${file} — ${description}`);
    return true;
  } catch (err) {
    manifest.push({ file, description, status: 'failed', error: String(err?.message || err).slice(0, 220) });
    console.log(`SHOT FAIL ${file} — ${String(err?.message || err).slice(0, 180)}`);
    return false;
  }
}
async function settle(page, ms = 300) {
  await page.evaluate(async () => {
    try {
      if (document.fonts?.ready) await document.fonts.ready;
    } catch {
      /* ignore */
    }
  }).catch(() => {});
  await sleep(ms);
}
async function waitMessage(page, text, timeout = 15000) {
  await page.waitForFunction(
    (needle) => [...document.querySelectorAll('.msg-content')].some((n) => (n.textContent || '').includes(needle)),
    text,
    { timeout }
  );
}
async function closeOverlay(page, selectors = []) {
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(120);
  for (const sel of selectors) {
    const el = page.locator(sel).first();
    if (await el.count().catch(() => 0)) {
      await el.click({ timeout: 2000 }).catch(() => {});
      await sleep(120);
    }
  }
}
async function failShot(file, description, err) {
  manifest.push({
    file,
    description,
    status: 'failed',
    error: String(err?.message || err).slice(0, 220),
  });
  console.log(`SHOT FAIL ${file} — ${String(err?.message || err).slice(0, 180)}`);
}
async function requireSel(page, selector, timeout = 4000) {
  try {
    await page.waitForSelector(selector, { timeout });
  } catch {
    throw new Error(`selector not found within ${timeout}ms: ${selector}`);
  }
}
async function clickNav(page, label, selector = '.settings-nav-item', timeout = 4000) {
  const loc = page.locator(selector, { hasText: label }).first();
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await loc.count().catch(() => 0)) {
      try {
        await loc.click({ timeout: 4000 });
        return;
      } catch (err) {
        throw new Error(`could not click ${selector} "${label}": ${String(err?.message || err).slice(0, 120)}`);
      }
    }
    await sleep(100);
  }
  throw new Error(`no ${selector} labelled "${label}" within ${timeout}ms`);
}
async function gotoServerView(page, world, guild, channel) {
  await page.goto(`${world.web}/channels/${guild.id}/${channel}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForSelector('.chat-header-name', { timeout: 20000 });
  await page.waitForSelector('.sidebar-header', { timeout: 10000 });
  await settle(page, 300);
}

async function main() {
  const endpoints = await resolveEndpoints();
  const dnsInfo = await detectDns(endpoints.web, endpoints.api);
  const world = createWorld({ ...endpoints, dnsMapped: !dnsInfo.dnsOk });
  let bundle = '(unknown)';
  try {
    const home = await httpsText(`${world.web}/`, { useMap: world.dnsMapped, timeoutMs: 20000 });
    const m = String(home.text || '').match(/assets\/index-[^"']+\.js/);
    if (m) bundle = m[0];
  } catch {
    /* ignore */
  }
  const chromium = loadChromium();
  const browser = await chromium.launch({
    headless: process.env.QA_HEADED !== '1',
    args: [
      ...hostResolverArgs(dnsInfo),
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const startedAt = new Date().toISOString();
  console.log(`UI tour out=${OUT} tag=${world.tag} bundle=${bundle}`);

  let p = null;
  let pb = null;
  let pm = null;
  try {
    // 01 / 02 — unauthenticated auth pages.
    {
      const auth = await newPage(browser);
      try {
        await auth.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await auth.page.waitForSelector('.auth-card', { timeout: 15000 });
        await settle(auth.page, 400);
        await shot(auth.page, '01-login.png', 'Login page (1440×900)');
        await auth.page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await auth.page.waitForSelector('.auth-card', { timeout: 15000 });
        await settle(auth.page, 400);
        await shot(auth.page, '02-register.png', 'Register page (1440×900)');
      } finally {
        await auth.ctx.close();
      }
    }

    // --- seed data --------------------------------------------------------
    console.log('Seeding tour data…');
    const owner = await registerUser(world, 'uit_a', 'UI Tour Alice');
    const member = await registerUser(world, 'uit_b', 'UI Tour Bob');
    const guild = await createGuild(world, owner, 'UI Tour');
    await addMember(world, guild, owner, member);
    const voiceRes = await createChannel(world, owner.token, guild.id, {
      name: 'voice-lounge',
      type: 2,
    });
    if (voiceRes.status !== 201) throw new Error(`voice channel create ${voiceRes.status}`);
    const voice = voiceRes.data;
    const quietRes = await createChannel(world, owner.token, guild.id, {
      name: 'quiet-room',
      type: 0,
    });
    if (quietRes.status !== 201) throw new Error(`quiet channel create ${quietRes.status}`);
    const quiet = quietRes.data;

    // Friendship + DM.
    const req = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: owner.token,
      body: { username: member.username },
    });
    if (req.status === 201) {
      await api(world, `/api/friends/requests/${req.data.id}/accept`, {
        method: 'POST',
        token: member.token,
        body: {},
      });
    }
    const dmRes = await api(world, '/api/dms', {
      method: 'POST',
      token: owner.token,
      body: { recipientId: member.user.id },
    });
    if (![200, 201].includes(dmRes.status)) throw new Error(`DM create ${dmRes.status}`);
    const dm = dmRes.data;

    // Avatars/banners + cosmetics for the profile popout.
    const avatarA = gradientPng(160, 160, [88, 101, 242], [235, 69, 158], [255, 214, 102]);
    const avatarB = gradientPng(160, 160, [34, 197, 94], [14, 165, 233], [250, 204, 21]);
    const bannerB = gradientPng(720, 240, [88, 101, 242], [168, 85, 247], [34, 211, 238]);
    await uploadFile(world, '/api/users/@me/avatar', {
      method: 'PUT',
      token: owner.token,
      file: { filename: 'tour-alice.png', contentType: 'image/png', data: avatarA },
    });
    await uploadFile(world, '/api/users/@me/avatar', {
      method: 'PUT',
      token: member.token,
      file: { filename: 'tour-bob.png', contentType: 'image/png', data: avatarB },
    });
    await uploadFile(world, '/api/users/@me/banner', {
      method: 'PUT',
      token: member.token,
      file: { filename: 'tour-bob-banner.png', contentType: 'image/png', data: bannerB },
    });
    await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: owner.token,
      body: { customStatus: { text: 'Reviewing the UI tour', emoji: '📸' } },
    });
    await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: member.token,
      body: {
        bio: '**UI Tour** friend — building the before/after screenshot set.',
        displayNameStyle: 'prism',
        nameplate: 'aurora',
        profileEffect: 'glow',
        profileWidgets: [
          { type: 'text', text: 'Profile Board: capturing the before state ✨' },
          { type: 'activity' },
        ],
        activity: {
          type: 0,
          name: 'Parallax UI Tour',
          details: 'Before screenshots',
          state: 'Seeding live data',
        },
        customStatus: { text: 'Capturing before UI', emoji: '📸' },
      },
    });

    // Messages + attachments.
    const general = guild.generalId;
    const m1 = await postMessage(world, owner.token, general, {
      content: 'Welcome to the Parallax UI tour — this server is seeded with real content for before/after screenshots.',
    });
    const m2 = await postMessage(world, owner.token, general, {
      content: 'Grouped follow-up: composer, reactions, threads, polls and voice are all live.',
    });
    const m3 = await postMessage(world, member.token, general, {
      content: 'Morning! Replying to the welcome note with a quick confirmation.',
      replyTo: m1.data.id,
    });
    await postMessage(world, member.token, general, {
      content:
        'Markdown check: **bold**, *italic*, `inline code`, and a fenced block:\n```js\nconst tour = "before";\nconsole.log(tour);\n```',
    });

    const imgNormal = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      fields: { channelId: general },
      file: {
        filename: 'tour-normal-image.png',
        contentType: 'image/png',
        data: gradientPng(480, 270, [37, 99, 235], [124, 58, 237], [244, 114, 182]),
      },
    });
    const mImage = await postMessage(world, owner.token, general, {
      content: 'Normal image attachment',
      attachmentIds: [imgNormal.data.id],
    });

    const imgSpoiler = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      fields: { channelId: general },
      file: {
        filename: 'tour-spoiler-image.png',
        contentType: 'image/png',
        data: gradientPng(480, 270, [15, 23, 42], [190, 24, 93], [251, 191, 36]),
      },
    });
    const mSpoiler = await postMessage(world, owner.token, general, {
      content: 'Spoiler image attachment',
      attachmentIds: [imgSpoiler.data.id],
    });
    await api(world, `/api/messages/${mSpoiler.data.id}/attachments/${imgSpoiler.data.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { spoiler: true },
    });

    const fileUp = await uploadFile(world, '/api/uploads', {
      token: member.token,
      fields: { channelId: general },
      file: {
        filename: 'ui-tour-checklist.txt',
        contentType: 'text/plain',
        data: Buffer.from('Parallax UI tour checklist\n- before\n- after\n- compare\n'),
      },
    });
    await postMessage(world, member.token, general, {
      content: 'Tour checklist file attachment',
      attachmentIds: [fileUp.data.id],
    });

    const pollRes = await api(world, `/api/channels/${general}/polls`, {
      method: 'POST',
      token: owner.token,
      body: {
        question: 'Which UI area should we polish first?',
        answers: [{ text: 'Layout', emoji: '🧱' }, 'Composer', 'Voice', 'Profile'],
        multiselect: false,
        durationSeconds: 3600,
        content: 'Poll: pick the first polish target',
      },
    });
    if (pollRes.status === 201 && pollRes.data.poll) {
      const poll = pollRes.data.poll;
      const ids = (poll.answers || []).map((a) => String(a.id ?? a.answerId ?? a));
      if (ids[0]) {
        await api(world, `/api/polls/${poll.id}/votes`, {
          method: 'PUT',
          token: owner.token,
          body: { answerIds: [ids[0]] },
        });
      }
      if (ids[1]) {
        await api(world, `/api/polls/${poll.id}/votes`, {
          method: 'PUT',
          token: member.token,
          body: { answerIds: [ids[1]] },
        });
      }
    } else {
      console.log(`poll seed skipped: ${pollRes.status} ${pollRes.text?.slice(0, 120)}`);
    }

    const pinned = await postMessage(world, owner.token, general, {
      content: 'Pinned: release checklist is in #general — check the thread for notes.',
    });
    await api(world, `/api/channels/${general}/pins/${pinned.data.id}`, {
      method: 'PUT',
      token: owner.token,
      body: { reason: 'UI tour pin' },
    });

    // Reactions.
    const react = (mid, emoji, token) =>
      api(world, `/api/messages/${mid}/reactions/${encodeURIComponent(emoji)}/@me`, {
        method: 'PUT',
        token,
        body: {},
      });
    await react(m1.data.id, '👍', owner.token);
    await react(m1.data.id, '🔥', member.token);
    await react(m1.data.id, '✨', owner.token);
    await react(m3.data.id, '🎉', owner.token);

    // Thread.
    const threadRes = await api(world, `/api/channels/${general}/threads`, {
      method: 'POST',
      token: owner.token,
      body: { name: `UI Tour Thread ${world.tag}`, type: 11 },
    });
    if (threadRes.status === 201 && threadRes.data.id) {
      await postMessage(world, owner.token, threadRes.data.id, {
        content: 'Thread note: the before/after compare is built from this tour.',
      });
    }

    // DM conversation.
    await postMessage(world, owner.token, dm.id, {
      content: 'Hey Bob — ready for the UI overhaul screenshots?',
    });
    await postMessage(world, member.token, dm.id, {
      content: 'Ready! The tour data is all seeded.',
    });
    await postMessage(world, owner.token, dm.id, {
      content: 'Great, capturing the before set now.',
    });

    // --- browser pages ----------------------------------------------------
    p = await newPage(browser, { token: owner.token });
    pb = await newPage(browser, { token: member.token });
    await pb.page.goto(`${world.web}/channels/${guild.id}/${general}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await pb.page.waitForSelector('.chat-header-name', { timeout: 20000 });

    const page = p.page;

    // 03 friends.
    await page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
    await page.locator('.friends-tab', { hasText: 'Online' }).first().click().catch(() => {});
    await sleep(600);
    await shot(page, '03-friends.png', 'Friends page with friend list / Active Now');

    // 04 DM chat.
    await page.goto(`${world.web}/channels/@me/${dm.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.chat-header-name', { timeout: 20000 });
    await waitMessage(page, 'Ready! The tour data is all seeded.');
    await settle(page, 400);
    await shot(page, '04-dm-chat.png', 'Direct-message chat with seeded conversation');

    // 05 server view.
    await page.goto(`${world.web}/channels/${guild.id}/${general}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('.chat-header-name', { timeout: 20000 });
    await waitMessage(page, 'Welcome to the Parallax UI tour');
    await page.waitForSelector('[data-testid="attachment-image"]', { timeout: 15000 }).catch(() => {});
    await page.waitForSelector('.msg-poll, .poll-card, [data-testid="poll-card"]', { timeout: 8000 }).catch(() => {});
    await settle(page, 600);
    await page.evaluate(() => {
      const el = document.querySelector('.messages');
      if (el) el.scrollTop = 0;
    });
    await settle(page, 300);
    await shot(page, '05-server-view.png', 'Server view: text channel with seeded messages, attachments, poll and members');

    // 06 hover toolbar.
    const hoverRow = page.locator('.msg', { hasText: 'Markdown check' }).first();
    await hoverRow.scrollIntoViewIfNeeded().catch(() => {});
    await hoverRow.hover();
    await sleep(350);
    await shot(page, '06-hover-toolbar.png', 'Message hover toolbar on a markdown message');

    // 07 composer plus menu.
    await page.click('button[aria-label="More options"]');
    await page.waitForSelector('.composer-menu', { timeout: 8000 });
    await sleep(200);
    await shot(page, '07-composer-plus-menu.png', 'Composer + menu (Create Poll, Send Later, Browse Threads)');
    await closeOverlay(page, ['button[aria-label="More options"]']);

    // 08 emoji picker.
    await page.click('button[aria-label="Emoji"]');
    await page.waitForSelector('.emoji-picker', { timeout: 10000 });
    await page.waitForSelector('.emoji-grid, .emoji-cell', { timeout: 8000 }).catch(() => {});
    await sleep(350);
    await shot(page, '08-emoji-picker.png', 'Emoji picker open');
    await closeOverlay(page, ['button[aria-label="Emoji"]']);

    // 09 GIF picker.
    await page.click('button[aria-label="GIF"]');
    await page.waitForSelector('.emoji-picker', { timeout: 10000 });
    await page.waitForSelector('[data-testid="gif-grid"], .gif-grid, .gif-status, [data-testid="gif-error"]', { timeout: 10000 }).catch(() => {});
    await sleep(900);
    await shot(page, '09-gif-picker.png', 'GIF picker open (KLIPY via API proxy)');
    await closeOverlay(page, ['button[aria-label="GIF"]']);

    // 10 member list.
    // Make sure no picker/overlay is left covering the member list.
    await page.evaluate(() => {
      const el = document.querySelector('.messages');
      if (el) el.scrollTop = 0;
    }).catch(() => {});
    if (await page.locator('.emoji-picker').count().catch(() => 0)) {
      await page.keyboard.press('Escape').catch(() => {});
      await sleep(250);
      if (await page.locator('.emoji-picker').count().catch(() => 0)) {
        await page.evaluate(() => document.querySelector('.emoji-picker')?.closest('[role="dialog"]')?.remove()).catch(() => {});
      }
      await sleep(200);
    }
    await page.waitForSelector('.members-scroll', { timeout: 10000 });
    await sleep(400);
    await shot(page, '10-member-list.png', 'Member list visible alongside the server view');

    // 11 user panel status menu.
    await page.click('button[aria-label="User menu"]');
    await page.waitForSelector('.context-menu', { timeout: 8000 });
    await sleep(250);
    await shot(page, '11-user-panel-status.png', 'User panel status menu open');
    await closeOverlay(page, []);

    // 12 user settings sections.
    await page.click('button[aria-label="User settings"]');
    await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
    await sleep(350);
    await shot(page, '12-user-settings-account.png', 'User settings — My Account');
    const userSections = [
      ['Appearance', '12-user-settings-appearance.png', 'User settings — Appearance'],
      ['Notifications', '12-user-settings-notifications.png', 'User settings — Notifications'],
      ['Voice & Video', '12-user-settings-voice-video.png', 'User settings — Voice & Video'],
      ['Privacy', '12-user-settings-privacy.png', 'User settings — Privacy & Safety'],
    ];
    for (const [label, file, desc] of userSections) {
      await page.locator('.settings-nav-item', { hasText: label }).first().click();
      await sleep(400);
      await shot(page, file, desc);
    }
    await page.click('button[aria-label="Close settings"]');
    await page.waitForSelector('.settings-card[role="dialog"]', { state: 'detached', timeout: 8000 }).catch(() => {});
    await sleep(200);

    // 13 server settings sections.
    await page.click('button[aria-label="Server menu"]');
    await page.locator('.guild-menu-item', { hasText: 'Server Settings' }).first().click();
    await page.waitForSelector('.settings-card[role="dialog"][aria-label="Server settings"]', { timeout: 10000 });
    await sleep(400);
    await shot(page, '13-server-settings-profile.png', 'Server settings — Server Profile (landing tab)');
    for (const [label, file, desc] of [
      ['Members', '13-server-settings-members.png', 'Server settings — Members'],
    ]) {
      await page.locator('.settings-nav-item', { hasText: label }).first().click();
      await sleep(450);
      await shot(page, file, desc);
    }
    await page.click('button[aria-label="Close server settings"]');
    await page.waitForSelector('.settings-card[role="dialog"][aria-label="Server settings"]', { state: 'detached', timeout: 8000 }).catch(() => {});
    await sleep(250);

    // 14 profile popout (click member row for Bob).
    await page.locator('.member-row', { hasText: member.displayName }).first().click();
    await page.waitForSelector('.profile-popout', { timeout: 10000 });
    await sleep(450);
    await shot(page, '14-profile-popout.png', 'Member profile popout with avatar, banner, cosmetics and Profile Board');
    await closeOverlay(page, []);
    await page.mouse.click(700, 300).catch(() => {});
    await sleep(200);

    // 15 threads panel.
    await page.click('button[aria-label="Threads"]');
    await page.waitForSelector('.thread-panel', { timeout: 10000 });
    await page.waitForSelector('.thread-list-row', { timeout: 10000 }).catch(() => {});
    await sleep(350);
    await shot(page, '15-threads-panel.png', 'Threads panel with seeded thread');
    await page.click('button[aria-label="Close threads"]').catch(() => {});
    await sleep(250);

    // 16 search panel.
    await page.click('button[aria-label="Search"]');
    await page.waitForSelector('.search-panel', { timeout: 10000 });
    await page.fill('input[aria-label="Search messages"]', 'Parallax');
    await page.press('input[aria-label="Search messages"]', 'Enter');
    await page.waitForSelector('.search-result', { timeout: 12000 }).catch(() => {});
    await sleep(350);
    await shot(page, '16-search-panel.png', 'Search panel with query results');
    await page.click('button[aria-label="Close search"]').catch(() => {});
    await sleep(250);

    // 17 pins panel.
    await page.goto(`${world.web}/channels/${guild.id}/${quiet.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.chat-header-name', { timeout: 20000 });
    await sleep(500);
    await page.click('button[aria-label="Pinned messages"]');
    await page.waitForSelector('.pins-modal, [role="dialog"][aria-label="Pinned messages"]', { timeout: 10000 });
    await sleep(400);
    await shot(page, '17-pins-empty.png', 'Pinned messages drawer — empty state');
    await page.locator('.pins-modal .modal-close, [aria-label="Pinned messages"] .modal-close').first().click().catch(() => {});
    await closeOverlay(page, []);
    await sleep(250);
    await page.goto(`${world.web}/channels/${guild.id}/${general}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.chat-header-name', { timeout: 20000 });
    await sleep(400);

    // 18 voice call with two clients + fake media.
    try {
      const voiceUrl = `${world.web}/channels/${guild.id}/${voice.id}`;
      await Promise.all([
        page.goto(voiceUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        pb.page.goto(voiceUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      ]);
      await Promise.all([
        page.waitForSelector('.voice-lobby button:has-text("Join Voice")', { timeout: 20000 }),
        pb.page.waitForSelector('.voice-lobby button:has-text("Join Voice")', { timeout: 20000 }),
      ]);
      await page.locator('.voice-lobby button', { hasText: 'Join Voice' }).click();
      await page.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 15000 });
      await pb.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-voice-call] [data-voice-tile]').length >= 2,
        null,
        { timeout: 15000 }
      );
      await settle(page, 700);
      await shot(page, '18-voice-call.png', 'Voice call with fake media: two participant tiles');
      // 18b voice participant right-click menu on the other user's tile.
      try {
        const otherTile = page.locator('[data-voice-call] [data-voice-tile]').nth(1);
        await otherTile.click({ button: 'right', timeout: 4000 });
        await requireSel(page, '.context-menu', 4000);
        await sleep(250);
        await shot(page, '18b-voice-user-menu.png', 'Voice participant right-click menu');
        await page.keyboard.press('Escape');
        await sleep(200);
        await closeOverlay(page, []);
      } catch (err) {
        await failShot('18b-voice-user-menu.png', 'Voice participant right-click menu', err);
        await closeOverlay(page, []);
      }
    } catch (err) {
      manifest.push({
        file: '18-voice-call.png',
        description: 'Voice call with fake media: two participant tiles',
        status: 'failed',
        error: String(err?.message || err).slice(0, 220),
      });
      console.log(`SHOT FAIL 18-voice-call.png — ${String(err?.message || err).slice(0, 180)}`);
    }

    // 19 / 20 mobile.
    pm = await newPage(browser, { token: owner.token, width: 390, height: 844 });
    await pm.page.goto(`${world.web}/channels/${guild.id}/${general}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await pm.page.waitForSelector('[data-testid="mobile-topbar"]', { timeout: 20000 });
    await waitMessage(pm.page, 'Welcome to the Parallax UI tour');
    await settle(pm.page, 500);
    await shot(pm.page, '19-mobile-chat.png', 'Mobile 390×844 chat view');
    await pm.page.click('[data-testid="mobile-topbar"] button[aria-label="Open navigation"]');
    await pm.page.waitForSelector('.drawer.open', { timeout: 8000 });
    await settle(pm.page, 400);
    await shot(pm.page, '20-mobile-drawer-tabs.png', 'Mobile 390×844 navigation drawer + bottom tabs');
    await pm.ctx.close();
    pm = null;

    // 21 message More menu (best-effort).
    try {
      await page.goto(`${world.web}/channels/${guild.id}/${general}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await waitMessage(page, 'Markdown check');
      const row = page.locator('.msg', { hasText: 'Markdown check' }).first();
      await row.scrollIntoViewIfNeeded();
      await row.hover();
      await sleep(250);
      await row.locator('.msg-actions button[aria-label="More"]').click();
      await page.waitForSelector('.context-menu', { timeout: 8000 });
      await sleep(200);
      await shot(page, '21-message-more-menu.png', 'Message More menu open on a normal message');
      await closeOverlay(page, []);
      await sleep(200);
    } catch (err) {
      manifest.push({
        file: '21-message-more-menu.png',
        description: 'Message More menu open on a normal message',
        status: 'failed',
        error: String(err?.message || err).slice(0, 220),
      });
      console.log(`SHOT FAIL 21-message-more-menu.png — ${String(err?.message || err).slice(0, 180)}`);
    }

    // 22 user settings (fullscreen) — Account.
    try {
      await page.click('button[aria-label="User settings"]');
      await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await page.locator('.settings-nav-item', { hasText: 'My Account' }).first().click().catch(() => {});
      await sleep(400);
      await shot(page, '22-settings-fullscreen-account.png', 'User settings fullscreen — Account');
      await page.click('button[aria-label="Close settings"]');
      await page.waitForSelector('.settings-card[role="dialog"]', { state: 'detached', timeout: 8000 }).catch(() => {});
      await sleep(250);
    } catch (err) {
      manifest.push({
        file: '22-settings-fullscreen-account.png',
        description: 'User settings fullscreen — Account',
        status: 'failed',
        error: String(err?.message || err).slice(0, 220),
      });
      console.log(`SHOT FAIL 22-settings-fullscreen-account.png — ${String(err?.message || err).slice(0, 180)}`);
      await closeOverlay(page, ['button[aria-label="Close settings"]']);
    }

    // 23 pins drawer.
    try {
      await page.click('button[aria-label="Pinned messages"]');
      await page.waitForSelector('[data-testid="pins-drawer"], .pins-drawer', { timeout: 10000 });
      await page.waitForSelector('.pins-drawer .pin-row', { timeout: 8000 }).catch(() => {});
      await sleep(350);
      await shot(page, '23-pins-drawer.png', 'Pinned messages drawer with the seeded pin');
      await page.locator('.pins-drawer .pins-close, .pins-drawer .modal-close').first().click().catch(() => {});
      await closeOverlay(page, []);
      await sleep(250);
    } catch (err) {
      manifest.push({
        file: '23-pins-drawer.png',
        description: 'Pinned messages drawer with the seeded pin',
        status: 'failed',
        error: String(err?.message || err).slice(0, 220),
      });
      console.log(`SHOT FAIL 23-pins-drawer.png — ${String(err?.message || err).slice(0, 180)}`);
      await closeOverlay(page, []);
    }

    // 24 emoji picker, Emoji tab.
    try {
      await page.click('button[aria-label="Emoji"]');
      await page.waitForSelector('.emoji-picker', { timeout: 10000 });
      await page.locator('.emoji-tab').first().click().catch(() => {});
      await page.waitForSelector('.emoji-grid .emoji-cell', { timeout: 8000 });
      await sleep(350);
      await shot(page, '24-emoji-picker-fresh.png', 'Composer emoji picker open on the Emoji tab with colour emoji');
      await closeOverlay(page, ['button[aria-label="Emoji"]']);
      await sleep(200);
    } catch (err) {
      manifest.push({
        file: '24-emoji-picker-fresh.png',
        description: 'Composer emoji picker open on the Emoji tab with colour emoji',
        status: 'failed',
        error: String(err?.message || err).slice(0, 220),
      });
      console.log(`SHOT FAIL 24-emoji-picker-fresh.png — ${String(err?.message || err).slice(0, 180)}`);
      await closeOverlay(page, ['button[aria-label="Emoji"]']);
    }

    // ---------------------------------------------------------------------
    // Extended Discord-parity audit coverage (shots 25+).
    // Each shot is isolated in try/catch and records a manifest 'failed' entry.
    // ---------------------------------------------------------------------
    await gotoServerView(page, world, guild, general);

    // 25-33 server settings tabs.
    const srvTabs = [
      ['Server Profile', '25-gs-server-profile.png', 'Server settings — Server Profile'],
      ['Roles', '26-gs-roles.png', 'Server settings — Roles'],
      ['Emoji', '27-gs-emoji.png', 'Server settings — Emoji'],
      ['Stickers', '27b-gs-stickers.png', 'Server settings — Stickers'],
      ['Soundboard', '27c-gs-soundboard.png', 'Server settings — Soundboard'],
      ['Members', '28-gs-members.png', 'Server settings — Members'],
      ['Invites', '29-gs-invites.png', 'Server settings — Invites'],
      ['Safety Setup', '30-gs-safety.png', 'Server settings — Safety Setup'],
      ['Server Tags', '31-gs-servertag.png', 'Server settings — Server Tags'],
      ['Boosts', '32-gs-boosts.png', 'Server settings — Boosts'],
      ['Integrations', '33-gs-integrations.png', 'Server settings — Integrations', true],
    ];
    let srvSettingsOpen = false;
    try {
      await page.click('button[aria-label="Server menu"]', { timeout: 4000 });
      await page.locator('.guild-menu-item', { hasText: 'Server Settings' }).first().click({ timeout: 4000 });
      await requireSel(page, '.settings-card[role="dialog"][aria-label="Server settings"]', 4000);
      srvSettingsOpen = true;
    } catch (err) {
      for (const [, file, desc] of srvTabs) await failShot(file, desc, err);
      await closeOverlay(page, []);
    }
    if (srvSettingsOpen) {
      for (const [label, file, desc, optional] of srvTabs) {
        try {
          await clickNav(page, label);
          await settle(page, 400);
          await shot(page, file, desc);
        } catch (err) {
          if (optional && /no \.settings-nav-item/.test(String(err?.message || err))) {
            console.log(`SKIP ${file} — optional tab "${label}" not present`);
          } else {
            await failShot(file, desc, err);
          }
        }
      }
      await page.click('button[aria-label="Close server settings"]', { timeout: 4000 }).catch(() => {});
      await page
        .waitForSelector('.settings-card[role="dialog"][aria-label="Server settings"]', {
          state: 'detached',
          timeout: 4000,
        })
        .catch(() => {});
      await closeOverlay(page, []);
      await sleep(200);
    }

    // 34-39 user settings subpages.
    const userTabs = [
      ['Accessibility', '34-us-accessibility.png', 'User settings — Accessibility'],
      ['Keybinds', '35-us-keybinds.png', 'User settings — Keybinds'],
      ['Language', '36-us-language.png', 'User settings — Language', true],
      ['Advanced', '37-us-advanced.png', 'User settings — Advanced'],
      ['Devices', '38-us-devices.png', 'User settings — Devices', true],
      ['Profiles', '39-us-profiles.png', 'User settings — Profiles'],
    ];
    let userSettingsOpen = false;
    try {
      await page.click('button[aria-label="User settings"]', { timeout: 4000 });
      await requireSel(page, '.settings-card[role="dialog"]', 4000);
      userSettingsOpen = true;
    } catch (err) {
      for (const [, file, desc] of userTabs) await failShot(file, desc, err);
      await closeOverlay(page, ['button[aria-label="Close settings"]']);
    }
    if (userSettingsOpen) {
      for (const [label, file, desc, optional] of userTabs) {
        try {
          await clickNav(page, label);
          await settle(page, 400);
          await shot(page, file, desc);
        } catch (err) {
          if (optional && /no \.settings-nav-item/.test(String(err?.message || err))) {
            console.log(`SKIP ${file} — optional tab "${label}" not present`);
          } else {
            await failShot(file, desc, err);
          }
        }
      }
      await page.click('button[aria-label="Close settings"]', { timeout: 4000 }).catch(() => {});
      await page.waitForSelector('.settings-card[role="dialog"]', { state: 'detached', timeout: 4000 }).catch(() => {});
      await closeOverlay(page, []);
      await sleep(250);
    }

    // 40 server header menu.
    try {
      await page.click('.sidebar-header', { timeout: 4000 });
      await requireSel(page, '.guild-menu', 4000);
      await sleep(250);
      await shot(page, '40-server-header-menu.png', 'Server name dropdown menu in the channel sidebar header');
      await page.mouse.click(900, 80).catch(() => {});
      await sleep(200);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('40-server-header-menu.png', 'Server name dropdown menu in the channel sidebar header', err);
      await closeOverlay(page, []);
    }

    // 41 channel context menu (#general).
    try {
      const row = page.locator('.channel-row', { hasText: 'general' }).first();
      await row.click({ button: 'right', timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await sleep(250);
      await shot(page, '41-channel-context-menu.png', 'Channel context menu on #general');
      await page.keyboard.press('Escape');
      await sleep(200);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('41-channel-context-menu.png', 'Channel context menu on #general', err);
      await closeOverlay(page, []);
    }

    // 42 voice channel context menu.
    try {
      const row = page.locator('.channel-row', { hasText: 'voice-lounge' }).first();
      await row.click({ button: 'right', timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await sleep(250);
      await shot(page, '42-voice-channel-context-menu.png', 'Voice channel context menu on voice-lounge');
      await page.keyboard.press('Escape');
      await sleep(200);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('42-voice-channel-context-menu.png', 'Voice channel context menu on voice-lounge', err);
      await closeOverlay(page, []);
    }

    // 43 message context menu.
    try {
      const row = page.locator('.msg', { hasText: 'Markdown check' }).first();
      await row.scrollIntoViewIfNeeded().catch(() => {});
      await row.click({ button: 'right', timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await sleep(250);
      await shot(page, '43-message-context-menu.png', 'Message context menu on another user\'s message');
      await page.keyboard.press('Escape');
      await sleep(200);
      await closeOverlay(page, []);

      // 43b own-message menu: Edit / Delete state.
      const mine = page.locator('.msg', { hasText: 'Welcome to the Parallax UI tour' }).first();
      await mine.scrollIntoViewIfNeeded().catch(() => {});
      await mine.click({ button: 'right', timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await sleep(250);
      await shot(page, '43b-message-context-menu-own.png', 'Message context menu on own message (Edit / Delete)');
      await page.keyboard.press('Escape');
      await sleep(200);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('43-message-context-menu.png', 'Message context menu on a seeded message', err);
      await closeOverlay(page, []);
    }

    // 44 reaction picker (quick reaction bar from the hover toolbar).
    try {
      const row = page.locator('.msg', { hasText: 'Markdown check' }).first();
      await row.scrollIntoViewIfNeeded().catch(() => {});
      await row.hover({ timeout: 4000 });
      await sleep(250);
      await row.locator('.msg-actions button[aria-label="Add Reaction"]').click({ timeout: 4000 });
      await requireSel(page, '.reaction-quickbar', 4000);
      await sleep(250);
      await shot(page, '44-reaction-picker.png', 'Message reaction picker (quick reaction bar) open');
      await page.mouse.click(900, 80).catch(() => {});
      await sleep(250);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('44-reaction-picker.png', 'Message reaction picker (quick reaction bar) open', err);
      await page.mouse.click(900, 80).catch(() => {});
      await sleep(200);
    }

    // 45 inbox.
    try {
      await page.click('button[aria-label="Inbox"]', { timeout: 4000 });
      await requireSel(page, '[role="dialog"][aria-label="Notifications"]', 4000);
      await sleep(400);
      await shot(page, '45-inbox.png', 'Inbox / Notifications modal from the top bar');
      await page.click('button[aria-label="Close notifications"]', { timeout: 4000 }).catch(() => {});
      await page
        .waitForSelector('[role="dialog"][aria-label="Notifications"]', { state: 'detached', timeout: 4000 })
        .catch(() => {});
      await closeOverlay(page, []);
      await sleep(200);
    } catch (err) {
      await failShot('45-inbox.png', 'Inbox / Notifications modal from the top bar', err);
      await page.click('button[aria-label="Close notifications"]', { timeout: 2000 }).catch(() => {});
      await closeOverlay(page, []);
    }

    // 46 channel notification settings flyout/modal.
    try {
      const row = page.locator('.channel-row', { hasText: 'general' }).first();
      await row.click({ button: 'right', timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await page.locator('.context-menu-item', { hasText: 'Notification Settings' }).first().click({ timeout: 4000 });
      await requireSel(page, '.notif-modal', 4000);
      await sleep(400);
      await shot(page, '46-channel-notify-flyout.png', 'Channel notification settings modal');
      await page.locator('.notif-modal .modal-close').first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForSelector('.notif-modal', { state: 'detached', timeout: 4000 }).catch(() => {});
      await closeOverlay(page, []);
      await sleep(200);
    } catch (err) {
      await failShot('46-channel-notify-flyout.png', 'Channel notification settings modal', err);
      await page.locator('.notif-modal .modal-close').first().click({ timeout: 2000 }).catch(() => {});
      await closeOverlay(page, []);
    }

    // 47 voice/user panel device menu (attempt; record failure if absent).
    try {
      const btn = page.locator('.user-panel button[aria-label="Mute"]').first();
      if (!(await btn.count().catch(() => 0))) throw new Error('selector not found: .user-panel button[aria-label="Mute"]');
      await btn.click({ timeout: 4000 });
      await requireSel(page, '.device-menu, .voice-device-menu, .audio-device-menu, .context-menu', 4000);
      await sleep(300);
      await shot(page, '47-voice-user-panel-menu.png', 'User panel mic/headphones device menu');
      await page.keyboard.press('Escape');
      await sleep(200);
      await closeOverlay(page, []);
    } catch (err) {
      await failShot('47-voice-user-panel-menu.png', 'User panel mic/headphones device menu', err);
      await closeOverlay(page, []);
    }

    // 48 Edit Profile — Discord's centered modal (preview card + block column).
    try {
      await page.click('button[aria-label="User menu"]', { timeout: 4000 });
      await requireSel(page, '.context-menu', 4000);
      await page.locator('.context-menu-item', { hasText: 'Edit Profile' }).first().click({ timeout: 4000 });
      await requireSel(page, '[data-testid="edit-profile-dialog"]', 4000);
      await settle(page, 450);
      await shot(page, '48-edit-profile-modal.png', 'Edit Profile — centered modal (preview + blocks)');
      await page.click('[data-testid="edit-profile-dialog"] button[aria-label="Close"]', { timeout: 4000 }).catch(() => {});
      await page.waitForSelector('[data-testid="edit-profile-dialog"]', { state: 'detached', timeout: 4000 }).catch(() => {});
      await closeOverlay(page, []);
      await sleep(200);
    } catch (err) {
      await failShot('48-edit-profile-modal.png', 'Edit Profile — centered modal (preview + blocks)', err);
      await closeOverlay(page, []);
    }

    // 49 Discover page.
    try {
      await page.goto(`${world.web}/discover`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await requireSel(page, '[data-testid="discovery-page"]', 8000);
      await settle(page, 800);
      await shot(page, '49-discover.png', 'Discover / Explore public servers page');
    } catch (err) {
      await failShot('49-discover.png', 'Discover / Explore public servers page', err);
    }

    // 50 create server modal (rail + → Add a server → Create a server).
    try {
      await gotoServerView(page, world, guild, general);
      await page.click('.rail-add', { timeout: 4000 });
      await requireSel(page, '.modal[role="dialog"]', 4000);
      await page.locator('.server-option', { hasText: 'Create a server' }).first().click({ timeout: 4000 });
      await page.locator('.modal-title', { hasText: 'Create Your Server' }).first().waitFor({ timeout: 4000 });
      await settle(page, 400);
      await shot(page, '50-create-server-modal.png', 'Create Your Server modal from the server rail + button');
      await page.locator('.modal .modal-close').first().click({ timeout: 4000 }).catch(() => {});
      await closeOverlay(page, []);
      await sleep(200);
    } catch (err) {
      await failShot('50-create-server-modal.png', 'Create a Server modal from the server rail + button', err);
      await page.locator('.modal .modal-close').first().click({ timeout: 2000 }).catch(() => {});
      await closeOverlay(page, []);
    }

    // Write manifest.
    const lines = [
      '# Parallax UI tour — before/after capture manifest',
      '',
      `- Captured: ${startedAt}`,
      `- Live web: ${world.web}`,
      `- Live API: ${world.api}`,
      `- Bundle: \`${bundle}\``,
      `- Fixture tag: \`${world.tag}\``,
      `- Users: \`${owner.username}\` (Alice), \`${member.username}\` (Bob) — kept for comparison`,
      `- Viewport: desktop 1440×900; mobile 390×844`,
      `- Output: \`${OUT}\``,
      '',
      '| File | Status | Description |',
      '| --- | --- | --- |',
      ...manifest.map(
        (m) =>
          `| \`${m.file}\` | ${m.status === 'ok' ? 'ok' : `FAILED: ${String(m.error || '').replace(/\|/g, '\\|')}`} | ${m.description.replace(/\|/g, '\\|')} |`
      ),
      '',
      'Notes: fixtures are unique throwaway users/guilds; data is kept so the same seeded state can be re-captured after the UI overhaul.',
      '',
    ];
    fs.writeFileSync(path.join(OUT, 'manifest.md'), lines.join('\n'));
    console.log(`Manifest: ${path.join(OUT, 'manifest.md')}`);
    const failed = manifest.filter((m) => m.status !== 'ok');
    console.log(`Done: ${manifest.length - failed.length}/${manifest.length} shots ok; failed=${failed.length}`);
    if (failed.length) console.log(failed.map((f) => f.file).join(', '));
  } finally {
    if (pm) await pm.ctx.close().catch(() => {});
    if (pb) await pb.ctx.close().catch(() => {});
    if (p) await p.ctx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
