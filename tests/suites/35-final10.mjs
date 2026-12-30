import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, waitGatewayReady } from '../lib/helpers.mjs';
import { createChannel, createGuild, jwtPayload, registerUser, sleep, tinyPng, uploadFile, wsClient } from '../lib/p2.mjs';

const TINY_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

async function openGuildChannel(browser, world, token, guild, opts = {}) {
  const p = await newPage(browser, { token, ...opts });
  await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
  await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
  return p;
}

async function sendComposer(page, text) {
  const ta = page.locator('textarea[aria-label^="Message #"]').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

async function openSettings(page) {
  await page.click('button[aria-label="User settings"]');
  await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
}

export default async function final10Suite({ world, browser, t }) {
  await t.check('[F10b] spoiler attachment toggle → spoiler=true + blurred cover and reveal', async () => {
    const owner = await registerUser(world, 'f10b_s', 'F10b Spoiler');
    const guild = await createGuild(world, owner, 'F10b Spoiler');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const imageName = `qa-spoiler-${world.tag}.png`;
      // Upload moved under the composer "+" menu (Upload a File).
      await p.page.click('button[aria-label="More options"]');
      await p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).waitFor({ timeout: 5000 });
      const [chooser] = await Promise.all([
        p.page.waitForEvent('filechooser', { timeout: 10000 }),
        p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).click(),
      ]);
      await chooser.setFiles([{ name: imageName, mimeType: 'image/png', buffer: tinyPng() }]);
      await p.page.waitForSelector(`.attach-item[data-name="${imageName}"][data-status="done"]`, {
        timeout: 15000,
      });
      const item = p.page.locator(`.attach-item[data-name="${imageName}"]`);
      const toggle = item.locator('[data-testid="attach-spoiler-toggle"]');
      eq(await toggle.getAttribute('aria-pressed'), 'false', 'spoiler toggle initial state');
      await toggle.click();
      await p.page.waitForSelector(`.attach-item[data-name="${imageName}"].is-spoiler .attach-spoiler-cover`, {
        timeout: 5000,
      });
      eq(await toggle.getAttribute('aria-pressed'), 'true', 'spoiler toggle pressed');

      const text = `qa-spoiler-msg-${world.tag}`;
      await sendComposer(p.page, text);
      const row = p.page.locator('.msg', { hasText: text });
      await row.waitFor({ timeout: 12000 });
      await row.locator('[data-testid="attachment-image"]').waitFor({ timeout: 12000 });
      await p.page.waitForFunction(
        (needle) => {
          const r = [...document.querySelectorAll('.msg')].find((el) =>
            (el.textContent || '').includes(needle)
          );
          const b = r && r.querySelector('[data-testid="attachment-image"]');
          return (
            b &&
            b.getAttribute('data-spoiler') === '1' &&
            b.classList.contains('spoiler') &&
            !!b.querySelector('.attachment-spoiler-cover')
          );
        },
        text,
        { timeout: 12000 }
      );
      includes(
        await row.locator('[data-testid="attachment-image"] .attachment-spoiler-cover').innerText(),
        'SPOILER',
        'rendered spoiler cover'
      );

      let stored = null;
      let history = null;
      for (let i = 0; i < 40; i++) {
        history = await api(world, `/api/channels/${guild.generalId}/messages?limit=30`, {
          token: owner.token,
        });
        stored = (history.data || []).find((m) => m.content === text);
        if (stored && stored.attachments?.[0]?.spoiler === true) break;
        await sleep(250);
      }
      assert(stored, 'spoiler message missing in API history');
      eq(stored.attachments?.length, 1, 'stored attachment count');
      eq(stored.attachments[0].spoiler, true, 'stored attachment spoiler flag');

      await row.locator('[data-testid="attachment-image"]').click();
      await p.page.waitForFunction(
        (needle) => {
          const r = [...document.querySelectorAll('.msg')].find((el) =>
            (el.textContent || '').includes(needle)
          );
          const b = r && r.querySelector('[data-testid="attachment-image"]');
          return b && !b.classList.contains('spoiler') && !b.querySelector('.attachment-spoiler-cover');
        },
        text,
        { timeout: 5000 }
      );
      return `uploaded ${imageName}, toggled spoiler, sent; API spoiler=true; cover rendered and click revealed image`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] single GIF URL renders proxy embed with raw URL + link-preview hidden', async () => {
    const owner = await registerUser(world, 'f10b_g', 'F10b GIF');
    const guild = await createGuild(world, owner, 'F10b GIF');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const mediaRequests = [];
      await p.page.route(/\/api\/gifs\/media\?/, async (route) => {
        mediaRequests.push(route.request().url());
        await route.fulfill({ status: 200, contentType: 'image/gif', body: TINY_GIF });
      });
      const gifUrl = `https://klipy.com/gifs/qa-${world.tag}`;
      await sendComposer(p.page, gifUrl);
      const embedBtn = p.page.locator('.msg-image-btn.embed').first();
      await embedBtn.waitFor({ timeout: 12000 });
      await p.page.waitForFunction(
        () => {
          const img = document.querySelector('.msg-image-btn.embed img');
          return img && img.complete && img.naturalWidth > 0;
        },
        null,
        { timeout: 10000 }
      );
      const row = p.page.locator('.msg').last();
      const text = (await row.innerText()).replace(/\s+/g, ' ').trim();
      assert(!/klipy\.com/i.test(text), `raw GIF URL text still visible: ${text}`);
      assert(!/https?:\/\//i.test(text), `raw http URL text still visible: ${text}`);
      const contentText = (await row.locator('.msg-content').innerText()).trim();
      assert(
        !/klipy\.com|https?:\/\//i.test(contentText),
        `raw URL still inside msg-content: ${contentText}`
      );
      eq(await row.locator('.msg-content .md').count(), 0, 'raw markdown should be hidden for single embed');
      await sleep(500);
      eq(await row.locator('[data-testid="link-preview"]').count(), 0, 'link-preview card rendered for GIF');
      assert(mediaRequests.length > 0, 'no /api/gifs/media request observed');
      assert(
        mediaRequests[0].includes('/api/gifs/media?url=') &&
          mediaRequests[0].includes(encodeURIComponent(gifUrl)),
        `unexpected proxy request: ${mediaRequests[0]}`
      );
      const src = await embedBtn.locator('img').getAttribute('src');
      assert(src && src.includes('/api/gifs/media?url='), `embed img not proxied: ${src}`);
      const bad = await api(
        world,
        `/api/gifs/media?url=${encodeURIComponent('https://evil.example/qa.gif')}`
      );
      eq(bad.status, 400, 'non-klipy GIF proxy URL should be rejected');
      return `GIF URL rendered via ${mediaRequests[0].split('?')[0]} (img proxied, raw URL hidden, no link preview); non-klipy proxy URL 400`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] display-name style + profile cosmetics/board applied in messages and popout', async () => {
    const owner = await registerUser(world, 'f10b_c', 'F10b Cosmetics');
    const guild = await createGuild(world, owner, 'F10b Cosmetics');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.waitForSelector('[data-testid="cosmetics-editor"]', { timeout: 10000 });
      await p.page.click('[data-testid="dns-option-prism"]');
      let me = null;
      for (let i = 0; i < 30; i++) {
        me = await api(world, '/api/users/@me', { token: owner.token });
        if (me.data && me.data.displayNameStyle === 'prism') break;
        await sleep(250);
      }
      eq(me.data.displayNameStyle, 'prism', 'displayNameStyle not saved from settings');
      await p.page.click('button[aria-label="Close settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { state: 'detached', timeout: 5000 });

      const patch = await api(world, '/api/users/@me', {
        method: 'PATCH',
        token: owner.token,
        body: {
          nameplate: 'aurora',
          profileEffect: 'glow',
          profileWidgets: [{ type: 'text', text: 'QA profile board note' }],
        },
      });
      eq(patch.status, 200, 'profile cosmetics patch');
      await p.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });

      const text = `qa-cosmetics-${world.tag}`;
      await sendComposer(p.page, text);
      const row = p.page.locator('.msg', { hasText: text });
      await row.waitFor({ timeout: 12000 });
      const authorClass = await row.locator('.msg-author').first().getAttribute('class');
      assert(/dns-prism/.test(authorClass || ''), `message author missing dns-prism: ${authorClass}`);
      assert(/np-aurora/.test(authorClass || ''), `message author missing np-aurora: ${authorClass}`);

      await p.page.locator('.member-row', { hasText: owner.displayName }).first().click();
      const pop = p.page.locator('.profile-popout');
      await pop.waitFor({ timeout: 8000 });
      const nameClass = await pop.locator('.profile-display-name').getAttribute('class');
      assert(/dns-prism/.test(nameClass || ''), `popout display name missing dns-prism: ${nameClass}`);
      assert(/np-aurora/.test(nameClass || ''), `popout display name missing np-aurora: ${nameClass}`);
      eq(await pop.getAttribute('data-effect'), 'glow', 'popout profile effect');
      eq(await pop.locator('.profile-effect-layer').count(), 1, 'profile effect layer count');
      // Profile Board widgets were removed (fake surface); the popout must not render them.
      eq(await pop.locator('[data-testid="profile-board"]').count(), 0, 'profile board removed');
      return `settings saved prism; message + popout show dns-prism/np-aurora, data-effect=glow with layer; no dead Profile Board widget`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] offline gateway queue: message queued → flushes on reconnect', async () => {
    const owner = await registerUser(world, 'f10b_q', 'F10b Queue');
    const guild = await createGuild(world, owner, 'F10b Queue');
    const p = await newPage(browser, { token: owner.token });
    await p.ctx.addInitScript(() => {
      const Real = window.WebSocket;
      class TrackedWS extends Real {
        constructor(...args) {
          if (window.__qaBlockSockets) throw new Error('qa gateway offline');
          super(...args);
          (window.__qaSockets = window.__qaSockets || []).push(this);
        }
      }
      window.WebSocket = TrackedWS;
      window.__qaCloseSockets = () => {
        for (const ws of window.__qaSockets || []) {
          try {
            ws.close();
          } catch {
            /* ignore */
          }
        }
      };
    });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      await waitGatewayReady(p.page, 25000);
      await p.page.evaluate(() => {
        window.__qaBlockSockets = true;
        window.__qaCloseSockets();
      });
      await p.page.waitForSelector('.ws-banner', { timeout: 8000 });
      includes(await p.page.locator('.ws-banner').innerText(), 'Gateway disconnected', 'offline banner');

      const text = `qa-offline-queue-${world.tag}`;
      await sendComposer(p.page, text);
      const queued = p.page.locator(
        `.msg:has-text("${text}") [data-testid="msg-send-state"][data-queued="1"]`
      );
      await queued.waitFor({ timeout: 8000 });
      includes(await queued.innerText(), 'Queued — sends when you reconnect', 'queued state text');

      await p.page.evaluate(() => {
        window.__qaBlockSockets = false;
      });
      await p.page.waitForSelector('.ws-banner', { state: 'detached', timeout: 25000 });
      await waitGatewayReady(p.page, 25000);
      await p.page.waitForFunction(
        (needle) =>
          ![...document.querySelectorAll('[data-testid="msg-send-state"]')].some((el) =>
            (el.closest('.msg')?.textContent || '').includes(needle)
          ),
        text,
        { timeout: 15000 }
      );
      let stored = null;
      let history = null;
      for (let i = 0; i < 40; i++) {
        history = await api(world, `/api/channels/${guild.generalId}/messages?limit=30`, {
          token: owner.token,
        });
        const matches = (history.data || []).filter((m) => m.content === text);
        stored = matches[0] || null;
        if (stored) break;
        await sleep(250);
      }
      assert(stored, 'queued message was not flushed to API after reconnect');
      const matches = (history.data || []).filter((m) => m.content === text);
      eq(matches.length, 1, 'flushed message duplicated');
      await p.page.locator('.msg', { hasText: text }).waitFor({ timeout: 8000 });
      return `offline gateway queued "${text}" with queued state, reconnect flushed once to API and UI`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] event end notification: WS end frame + inbox removed', async () => {
    const owner = await registerUser(world, 'f10b_e', 'F10b Event');
    const guild = await createGuild(world, owner, 'F10b Event');
    const ws = await wsClient(world, owner.token);
    try {
      const now = Date.now();
      const create = await api(world, `/api/guilds/${guild.id}/events`, {
        method: 'POST',
        token: owner.token,
        body: {
          name: `qa-event-end-${world.tag}`,
          channelId: guild.generalId,
          scheduledStartTime: now - 30000,
          scheduledEndTime: now + 3000,
        },
      });
      eq(create.status, 201, 'create event');
      const ev = create.data;
      const rsvp = await api(world, `/api/guilds/${guild.id}/events/${ev.id}/interested`, {
        method: 'PUT',
        token: owner.token,
        body: { status: 'going' },
      });
      eq(rsvp.status, 200, 'rsvp going');
      const frame = await ws.waitFor(
        (f) =>
          f.type === 'GUILD_SCHEDULED_EVENT_NOTIFY' &&
          f.data &&
          f.data.kind === 'end' &&
          f.data.event &&
          f.data.event.id === ev.id,
        { timeout: 22000, label: 'EVENT_END WS' }
      );
      eq(frame.data.notification.type, 'EVENT_END', 'WS notification type');
      includes(frame.data.notification.title, 'Event ended', 'WS notification title');
      eq(frame.data.event.id, ev.id, 'WS event id');

      // The inbox (and its EVENT_END notification list) was removed.
      const inbox = await api(world, '/api/users/@me/inbox', { token: owner.token });
      eq(inbox.status, 404, 'inbox removed');
      return `event ended → WS GUILD_SCHEDULED_EVENT_NOTIFY kind=end "${frame.data.notification.title}"; inbox 404`;
    } finally {
      await ws.close();
    }
  });

  await t.check('[F10b] AZ composer spoiler mode wraps next message in ||..|| once and resets', async () => {
    const owner = await registerUser(world, 'f10az', 'F10b AZ');
    const guild = await createGuild(world, owner, 'F10b AZ');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      // Open the composer menu and toggle Spoiler on.
      await p.page.click('button[aria-label="More options"]');
      const spoil = p.page.locator('[data-testid="composer-menu-spoiler"]');
      await spoil.waitFor({ timeout: 5000 });
      await spoil.click();
      await p.page.waitForSelector('[data-testid="composer-spoiler-bar"]', { timeout: 5000 });
      // Menu shows the active state when reopened.
      await p.page.click('button[aria-label="More options"]');
      eq(await spoil.getAttribute('aria-pressed'), 'true', 'spoiler item pressed state');
      await p.page.click('button[aria-label="More options"]');
      // Typing text must NOT inject the placeholder.
      const ta = p.page.locator('textarea[aria-label^="Message #"]').first();
      const bodyText = `az-spoil-${world.tag}`;
      await ta.fill(bodyText);
      eq(await ta.inputValue(), bodyText, 'spoiler mode must not paste ||spoiler|| placeholder');
      await ta.press('Enter');
      const row = p.page.locator('.msg', { hasText: bodyText }).first();
      await row.waitFor({ timeout: 12000 });
      // The composer renders optimistically; poll the history until the server
      // has persisted the message instead of sampling once right after render.
      let sent = null;
      for (let i = 0; i < 80 && !sent; i++) {
        const hist = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, { token: owner.token });
        sent = (hist.data || []).find((m) => String(m.content).includes(bodyText));
        if (!sent) await sleep(250);
      }
      assert(sent, 'spoiler message missing from history');
      eq(sent.content, `||${bodyText}||`, 'sent content wrapped once');
      // Mode is one-shot: indicator gone and the follow-up is plain.
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="composer-spoiler-bar"]'), null, { timeout: 5000 });
      const plain = `az-plain-${world.tag}`;
      await sendComposer(p.page, plain);
      await p.page.locator('.msg', { hasText: plain }).first().waitFor({ timeout: 12000 });
      let sent2 = null;
      for (let i = 0; i < 80 && !sent2; i++) {
        const hist2 = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, { token: owner.token });
        sent2 = (hist2.data || []).find((m) => String(m.content).includes(plain));
        if (!sent2) await sleep(250);
      }
      assert(sent2, 'plain follow-up message missing from history');
      eq(sent2.content, plain, 'message after spoiler mode sent without spoiler wrap');
      // /spoiler slash command still works.
      await sendComposer(p.page, `/spoiler azslash-${world.tag}`);
      let slashSent = null;
      for (let i = 0; i < 80 && !slashSent; i++) {
        const hist3 = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, { token: owner.token });
        slashSent = (hist3.data || []).some((m) => m.content === `||azslash-${world.tag}||`);
        if (!slashSent) await sleep(250);
      }
      assert(
        slashSent,
        '/spoiler slash command broken'
      );
      return `composer spoiler mode wrapped "${sent.content}" once and reset; placeholder not pasted; /spoiler still works`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] AZ multi-line spoiler send: each line wrapped so the block renders hidden', async () => {
    const owner = await registerUser(world, 'f10az2', 'F10b AZ2');
    const guild = await createGuild(world, owner, 'F10b AZ2');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const a = `azline1-${world.tag}`;
      const b = `azline2-${world.tag}`;
      await p.page.click('button[aria-label="More options"]');
      await p.page.locator('[data-testid="composer-menu-spoiler"]').click();
      const ta = p.page.locator('textarea[aria-label^="Message #"]').first();
      await ta.fill(`${a}\n${b}`);
      await ta.press('Enter');
      await p.page.waitForSelector('.msg-spoiler, .spoiler-text', { timeout: 12000 }).catch(() => {});
      const hist = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, { token: owner.token });
      const sent = (hist.data || []).find((m) => String(m.content).includes(a));
      assert(sent, 'multi-line spoiler message missing');
      eq(sent.content, `||${a}||\n||${b}||`, 'each spoiler line wrapped separately');
      return `multi-line spoiler content: ${JSON.stringify(sent.content)}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] AZ spoiler mode attachment gets spoilers opts and resets after send', async () => {
    const owner = await registerUser(world, 'f10az3', 'F10b AZ3');
    const guild = await createGuild(world, owner, 'F10b AZ3');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.setInputFiles('input[aria-label="Upload files"]', [
        { name: `az-spoil-${world.tag}.png`, mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await p.page.waitForSelector(`.attach-item[data-status="done"]`, { timeout: 15000 });
      await p.page.click('button[aria-label="More options"]');
      await p.page.locator('[data-testid="composer-menu-spoiler"]').click();
      await p.page.waitForSelector('[data-testid="composer-spoiler-bar"]', { timeout: 5000 });
      await p.page.waitForSelector('.attach-item.is-spoiler', { timeout: 5000 });
      await sendComposer(p.page, `azatt-${world.tag}`);
      const row = p.page.locator('.msg', { hasText: `azatt-${world.tag}` }).first();
      await row.waitFor({ timeout: 12000 });
      await row.locator('[data-testid="attachment-image"][data-spoiler="1"]').waitFor({ timeout: 8000 });
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="composer-spoiler-bar"]'), null, { timeout: 5000 });
      return 'spoiler mode marked the attachment as a spoiler and reset after sending';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] BA lightbox from already-revealed spoiler image opens unblurred', async () => {
    const owner = await registerUser(world, 'f10ba', 'F10b BA');
    const guild = await createGuild(world, owner, 'F10b BA');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.setInputFiles('input[aria-label="Upload files"]', [
        { name: `ba-${world.tag}.png`, mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await p.page.waitForSelector('.attach-item[data-status="done"]', { timeout: 15000 });
      await p.page.locator('[data-testid="attach-spoiler-toggle"]').click();
      await p.page.waitForSelector('.attach-item.is-spoiler', { timeout: 5000 });
      await sendComposer(p.page, `ba-${world.tag}`);
      const row = p.page.locator('.msg', { hasText: `ba-${world.tag}` }).first();
      await row.waitFor({ timeout: 12000 });
      const btn = row.locator('[data-testid="attachment-image"]').first();
      await btn.waitFor({ timeout: 10000 });
      eq(await btn.getAttribute('data-spoiler'), '1', 'spoiler flag on attachment');
      // first click reveals inline
      await btn.click();
      await p.page.waitForSelector('.attachment-spoiler-cover', { state: 'detached', timeout: 5000 }).catch(() => {});
      eq(await row.locator('[data-testid="attachment-image"][data-spoiler="0"]').count(), 1, 'inline reveal cleared spoiler');
      // second click opens lightbox without a spoiler cover
      await row.locator('[data-testid="attachment-image"][data-spoiler="0"]').click();
      await p.page.waitForSelector('.lightbox', { timeout: 8000 });
      eq(await p.page.locator('[data-testid="lightbox-spoiler"]').count(), 0, 'lightbox re-blurred a revealed image');
      await p.page.keyboard.press('Escape');
      return 'revealed inline spoiler image opens lightbox unblurred';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] BF nameplates are thin outlines (no fill, no animation) and Profiles is two-column', async () => {
    const owner = await registerUser(world, 'f10bf', 'F10b BF');
    const guild = await createGuild(world, owner, 'F10b BF');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const patch = await api(world, '/api/users/@me', {
        method: 'PATCH',
        token: owner.token,
        body: { nameplate: 'aurora' },
      });
      eq(patch.status, 200, 'nameplate patch');
      await p.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await sendComposer(p.page, `bf-${world.tag}`);
      const row = p.page.locator('.msg', { hasText: `bf-${world.tag}` }).first();
      await row.waitFor({ timeout: 12000 });
      const np = await p.page.evaluate(() => {
        const el = document.querySelector('.msg-author.np-aurora');
        if (!el) return null;
        const cs = getComputedStyle(el);
        const before = getComputedStyle(el, '::before');
        return {
          padding: cs.padding,
          radius: cs.borderRadius,
          bgImage: cs.backgroundImage,
          bgColor: cs.backgroundColor,
          animation: cs.animationName,
          color: cs.color,
          ringBg: before.backgroundImage,
          ringInset: before.inset,
          mask: before.webkitMaskImage || before.maskImage,
        };
      });
      assert(np, 'nameplate element not found');
      eq(np.radius, '6px', `nameplate radius ${np.radius}`);
      eq(np.padding, '1px 8px', `nameplate padding ${np.padding}`);
      eq(np.animation, 'none', `nameplate still animates: ${np.animation}`);
      assert(/linear-gradient/.test(np.bgImage), `expected subtle gradient tint: ${np.bgImage}`);
      // tint layer is translucent rgba (8-12% alpha), not an opaque fill
      assert(/rgba\(.*0\.1|rgba\(.*0\.12/.test(np.bgImage), `tint not 8-12%: ${np.bgImage}`);
      assert(/linear-gradient/.test(np.ringBg), `ring not gradient: ${np.ringBg}`);
      assert(np.mask && np.mask !== 'none', 'no border mask for the gradient ring');
      // no forced white text colour from the nameplate itself
      const textColor = await p.page.evaluate(() => {
        const el = document.querySelector('.msg-author.np-aurora');
        const s = document.createElement('span');
        s.className = 'np np-aurora';
        s.textContent = 'x';
        document.body.appendChild(s);
        const c = getComputedStyle(s).color;
        s.remove();
        return c;
      });
      assert(!/rgb\(255, 255, 255\)/.test(textColor), `nameplate forces white text: ${textColor}`);
      // Profiles section is two columns with preview beside fields; widgets span full width
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.waitForSelector('[data-testid="edit-profile-fields"]', { timeout: 10000 });
      const cols = await p.page.evaluate(() => {
        const wrap = document.querySelector('.edit-profile-columns');
        const wrapRect = wrap.getBoundingClientRect();
        const fields = document.querySelector('[data-testid="edit-profile-fields"]').getBoundingClientRect();
        const preview = document.querySelector('[data-testid="edit-profile-preview"]').getBoundingClientRect();
        const widgets = document.querySelector('[data-testid="edit-profile-widgets"]').getBoundingClientRect();
        return {
          template: getComputedStyle(wrap).gridTemplateColumns.split(' ').length,
          previewRight: preview.left >= fields.right - 2,
          widgetsSpan: widgets.left <= fields.left + 2 && Math.abs(widgets.width - wrapRect.width) < 4,
        };
      });
      eq(cols.template, 2, `profiles columns: ${cols.template}`);
      assert(cols.previewRight, 'preview is not beside the fields');
      assert(cols.widgetsSpan, 'widgets do not span under the fields');
      return `nameplate 1px gradient ring, 6px radius, 1px 8px padding, no fill/animation, no forced colour; Profiles ${cols.template} cols with widgets full width`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] BJ: device-associated accounts are moderated together (ban/kick/timeout), never escalated, actor skipped', async () => {
    // Helper: register a user on a given client-asserted device id.
    const account = async (prefix, deviceId) => {
      const username = `qa_${prefix}_${world.tag}`.slice(0, 32);
      const email = `${prefix}_${world.tag}@example.com`.toLowerCase();
      const res = await api(world, '/api/auth/register', {
        method: 'POST',
        body: { username, email, displayName: `QA ${prefix} ${world.tag}`, password: 'qa-password-123' },
        headers: deviceId ? { 'X-Device-Id': deviceId } : {},
      });
      assert([201, 409].includes(res.status), `register ${prefix}: ${res.status} ${res.text.slice(0, 120)}`);
      return { username, email, password: 'qa-password-123', token: null, id: null };
    };
    const loginOnDevice = async (user, deviceId) => {
      const res = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: user.email, password: user.password },
        headers: deviceId ? { 'X-Device-Id': deviceId } : {},
      });
      eq(res.status, 200, `login ${user.username}: ${res.status}`);
      user.token = res.data.token;
      user.id = res.data.user.id;
      return user;
    };
    const verify = async (user) => {
      // verify via QA mailbox (same helper the test lib uses)
      const { verifyEmailViaMailbox } = await import('../lib/helpers.mjs');
      await verifyEmailViaMailbox(world, user.email);
    };
    const deviceA = `bj-device-a-${world.tag}`;
    const deviceB = `bj-device-b-${world.tag}`;

    // Target + three accounts on the same device; one account only on a
    // shared second device (2-hop closure); one unrelated control account.
    const owner = await registerUser(world, 'f10bj_own', 'F10b BJ Owner');
    const targetReg = await account('f10bj_t', deviceA);
    await verify(targetReg);
    const target = await loginOnDevice(targetReg, deviceA);
    const alt1Reg = await account('f10bj_a', deviceA);
    await verify(alt1Reg);
    const alt1 = await loginOnDevice(alt1Reg, deviceA);
    const alt2Reg = await account('f10bj_b', deviceA);
    await verify(alt2Reg);
    const alt2 = await loginOnDevice(alt2Reg, deviceA);
    // alt2 also carried deviceB, so alt3 (deviceB only) joins through 2 hops.
    const alt3Reg = await account('f10bj_c', deviceB);
    await verify(alt3Reg);
    const alt3 = await loginOnDevice(alt3Reg, deviceB);
    const alt3relog = await loginOnDevice(alt3Reg, deviceB); // ensures deviceB recorded
    void alt3relog;
    const relink = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: alt2.email, password: alt2.password },
      headers: { 'X-Device-Id': deviceB },
    });
    eq(relink.status, 200, 'alt2 login on deviceB');
    const control = await registerUser(world, 'f10bj_x', 'F10b BJ Control');

    const guild = await createGuild(world, owner, 'F10b BJ');
    const invite = await api(world, `/api/guilds/${guild.id}/invites`, {
      method: 'POST', token: owner.token, body: { channelId: guild.generalId },
    });
    eq(invite.status, 201, 'invite');
    const join = async (u) => {
      const r = await api(world, `/api/invites/${invite.data.code}`, { method: 'POST', token: u.token, body: {} });
      eq(r.status, 200, `join ${u.username}: ${r.status}`);
    };
    for (const u of [target, alt1, alt2, alt3, control]) await join(u);

    // 1) timeout on target also times out associated members (2-hop) and leaves control alone.
    const until = Date.now() + 120000;
    const tmo = await api(world, `/api/guilds/${guild.id}/members/${target.id}`, {
      method: 'PATCH', token: owner.token, body: { timeoutUntil: until },
    });
    eq(tmo.status, 200, `timeout status ${tmo.status}`);
    const members = await api(world, `/api/guilds/${guild.id}/members`, { token: owner.token });
    const byId = new Map((members.data || []).map((m) => [m.user.id, m]));
    const timed = (u) => byId.get(u.id) && byId.get(u.id).timeoutUntil > Date.now();
    assert(timed(target), 'target not timed out');
    assert(timed(alt1) && timed(alt2), 'same-device accounts not timed out');
    assert(timed(alt3), '2-hop associated account not timed out');
    assert(!timed(control), 'control account was timed out');

    // 2) kick target also kicks associated members, never the control account.
    const kick = await api(world, `/api/guilds/${guild.id}/members/${target.id}`, {
      method: 'DELETE', token: owner.token,
    });
    eq(kick.status, 204, `kick status ${kick.status}`);
    const afterKick = await api(world, `/api/guilds/${guild.id}/members`, { token: owner.token });
    const ids = new Set((afterKick.data || []).map((m) => m.user.id));
    assert(!ids.has(target.id) && !ids.has(alt1.id) && !ids.has(alt2.id) && !ids.has(alt3.id), 'associated accounts still members after kick');
    assert(ids.has(control.id), 'control account was kicked');

    // 3) audit trail carries associatedAccounts on the primary entry.
    const audit = await api(world, `/api/guilds/${guild.id}/audit-logs?limit=100`, { token: owner.token });
    const actionOf = (e) => e.action || e.actionType || '';
    const targetOf = (e) => e.targetId || e.target_id || null;
    const kickEntries = (audit.data || []).filter((e) => actionOf(e) === 'MEMBER_KICK' && targetOf(e) === target.id);
    assert(kickEntries.length >= 1, `no MEMBER_KICK audit entry for target: ${JSON.stringify((audit.data || []).map(actionOf).slice(0, 20))}`);
    const primary = kickEntries.find((e) => (e.changes && e.changes.associatedAccounts >= 4) || (e.changes && e.changes.associatedAccounts));
    assert(primary, `audit missing associatedAccounts: ${JSON.stringify(kickEntries).slice(0, 300)}`);

    // 4) ban reaches associated accounts and non-members too; actor never banned.
    const guestReg = await account('f10bj_g', deviceA);
    await verify(guestReg);
    const guest = await loginOnDevice(guestReg, deviceA);
    const ban = await api(world, `/api/guilds/${guild.id}/bans/${target.id}`, {
      method: 'PUT', token: owner.token, body: { reason: `bj-${world.tag}` },
    });
    eq(ban.status, 204, `ban status ${ban.status}`);
    const banList = await api(world, `/api/guilds/${guild.id}/bans`, { token: owner.token });
    const bannedIds = new Set((banList.data || []).map((b) => b.user.id));
    assert(bannedIds.has(target.id) && bannedIds.has(alt1.id) && bannedIds.has(alt2.id) && bannedIds.has(alt3.id), 'associated accounts not banned');
    assert(bannedIds.has(guest.id), 'associated non-member was not banned');
    assert(!bannedIds.has(control.id), 'control account banned');
    assert(!bannedIds.has(owner.user.id), 'actor banned itself');
    return `device closure: target ${target.id} → ${bannedIds.size} banned (incl. 2-hop + non-member), control/actor untouched, audit associatedAccounts present (closure cap 20 in server/src/devices.js)`;
  });

  await t.check('[F10b] POST /api/auth/refresh returns fresh token with same sid; old token stays valid; bot 403', async () => {
    const user = await registerUser(world, 'f10b_r', 'F10b Refresh');
    const oldClaims = jwtPayload(user.token);
    assert(oldClaims && oldClaims.sid, 'initial token missing sid');
    // JWTs are deterministic within one second (same iat/exp); wait for the
    // next second so the refreshed 30-day expiry is observably fresh.
    await sleep(1200);
    const res = await api(world, '/api/auth/refresh', { method: 'POST', token: user.token });
    eq(res.status, 200, 'refresh status');
    assert(res.data && res.data.token, 'refresh token missing');
    assert(res.data.token !== user.token, 'refresh returned identical token');
    const newClaims = jwtPayload(res.data.token);
    assert(newClaims, 'refresh token not a JWT');
    eq(newClaims.sid, oldClaims.sid, 'session sid changed on refresh');
    eq(newClaims.sub, oldClaims.sub, 'user sub changed on refresh');
    assert(newClaims.exp > oldClaims.exp, 'refresh did not extend token expiry');
    eq(res.data.user && res.data.user.id, user.id, 'refresh user payload');
    const meNew = await api(world, '/api/users/@me', { token: res.data.token });
    eq(meNew.status, 200, 'new token auth');
    const meOld = await api(world, '/api/users/@me', { token: user.token });
    eq(meOld.status, 200, 'old token should remain valid until expiry');
    const bad = await api(world, '/api/auth/refresh', { method: 'POST', token: 'qa-bad-token' });
    eq(bad.status, 401, 'bad token refresh status');
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: user.token,
      body: { name: `qa-refresh-bot-${world.tag}` },
    });
    eq(appRes.status, 201, 'create bot app');
    const botRefresh = await api(world, '/api/auth/refresh', {
      method: 'POST',
      auth: `Bot ${appRes.data.token}`,
    });
    eq(botRefresh.status, 403, 'bot refresh should be forbidden');
    return `refresh issued fresh JWT same sid ${newClaims.sid}; new+old tokens work; bad token 401; bot 403`;
  });

  await t.check('[F10b] emoji picker defaults to server emojis only; unicode appears via search (composer + reaction)', async () => {
    const owner = await registerUser(world, 'f10b_em', 'F10b Emoji');
    const guild = await createGuild(world, owner, 'F10b Emoji');
    const emojiName = `qa_${world.tag.replace(/[^a-z0-9]/gi, '').slice(0, 12)}`.slice(0, 32);
    const up = await uploadFile(world, `/api/guilds/${guild.id}/emojis`, {
      token: owner.token,
      fields: { name: emojiName },
      file: { field: 'file', filename: 'emoji.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(up.status, 201, `custom emoji upload ${up.status} ${String(up.text || '').slice(0, 160)}`);
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.locator('button[aria-label="Add emoji"], button[aria-label="Emoji"]').first().click();
      await p.page.waitForSelector('.emoji-picker', { timeout: 8000 });
      // Default view: server emojis only, no unicode catalogs / category rail.
      await p.page.waitForSelector('[data-testid="emoji-server-pack-head"]', { timeout: 8000 });
      eq(await p.page.locator('.emoji-rail').count(), 0, 'unicode category rail hidden in default view');
      eq(await p.page.locator('.emoji-picker .emoji-cell:not(.emoji-cell-custom)').count(), 0, 'no unicode emoji cells in default view');
      eq(await p.page.locator('.emoji-picker [data-custom-emoji]').count(), 1, 'server emoji shown in default view');
      const defText = await p.page.locator('.emoji-picker').innerText();
      assert(!/Frequently Used/.test(defText), 'default view still shows Frequently Used');
      // Typing a query finds unicode emoji.
      await p.page.fill('.emoji-search input', 'smile');
      await p.page.waitForFunction(() => document.querySelectorAll('.emoji-picker .emoji-cell:not(.emoji-cell-custom)').length > 0, null, { timeout: 6000 });
      const smileCount = await p.page.locator('.emoji-picker .emoji-cell:not(.emoji-cell-custom)').count();
      assert(smileCount > 0, `unicode search returned no results: ${smileCount}`);
      await p.page.fill('.emoji-search input', '');
      await p.page.waitForSelector('[data-testid="emoji-server-pack-head"]', { timeout: 6000 });
      await p.page.keyboard.press('Escape');
      await sleep(200);
      // Reaction picker: same contract.
      await sendComposer(p.page, `emoji-check-${world.tag}`);
      const row = p.page.locator('.msg', { hasText: `emoji-check-${world.tag}` }).first();
      await row.waitFor({ timeout: 12000 });
      await row.hover();
      await row.locator('.msg-actions button[aria-label="Add Reaction"]').waitFor({ timeout: 5000 });
      await row.locator('.msg-actions button[aria-label="Add Reaction"]').click();
      await p.page.waitForSelector('.reaction-popout .emoji-picker', { timeout: 8000 });
      eq(await p.page.locator('.reaction-popout .emoji-rail').count(), 0, 'reaction picker has no unicode rail');
      eq(await p.page.locator('.reaction-popout .emoji-cell:not(.emoji-cell-custom)').count(), 0, 'reaction picker default has no unicode cells');
      eq(await p.page.locator('.reaction-popout [data-custom-emoji]').count(), 1, 'reaction picker shows server emoji by default');
      await p.page.fill('.reaction-popout .emoji-search input', 'smile');
      await p.page.waitForFunction(() => document.querySelectorAll('.reaction-popout .emoji-cell:not(.emoji-cell-custom)').length > 0, null, { timeout: 6000 });
      return `default: 1 server emoji, 0 unicode cells, no rail; search "smile" → ${smileCount} unicode; reaction picker same`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10b] channel menu: no favorites / Set Channel Status; no voice status line; status API dropped', async () => {
    const owner = await registerUser(world, 'f10b_cf', 'F10b Channel');
    const guild = await createGuild(world, owner, 'F10b Channel');
    const vc = await createChannel(world, owner.token, guild.id, { name: `vc-${world.tag}`, type: 2 });
    eq(vc.status, 201, `voice channel create ${vc.status}`);
    eq(vc.data && Object.prototype.hasOwnProperty.call(vc.data, 'status'), false, 'voice channel payload has no status field');
    const patch = await api(world, `/api/channels/${vc.data.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { status: 'old status' },
    });
    eq(patch.status, 200, `status patch ${patch.status}`);
    eq(Object.prototype.hasOwnProperty.call(patch.data || {}, 'status'), false, 'channel PATCH no longer exposes status');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const chRow = p.page.locator('.channel-row', { hasText: 'general' }).first();
      await chRow.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const menu = (await p.page.locator('.context-menu-item').allInnerTexts()).join(' | ');
      assert(!/Favorites|Favourites/i.test(menu), `channel menu still has favorites: ${menu}`);
      assert(!/Set Channel Status/i.test(menu), `channel menu still has Set Channel Status: ${menu}`);
      assert(/Pin Channel to Top|Unpin Channel/.test(menu), `channel menu lost pin item: ${menu}`);
      await p.page.keyboard.press('Escape');
      // Voice channel: no status line in the pane.
      await p.page.goto(`${world.web}/channels/${guild.id}/${vc.data.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.voice-lobby, .voice-pane-main', { timeout: 15000 });
      eq(await p.page.locator('[data-testid="voice-status-line"], .voice-status-line').count(), 0, 'voice status line removed');
      const vText = await p.page.locator('.chat').innerText();
      assert(!/Set a status/i.test(vText), 'voice pane still has status copy');
      // Channel settings Permissions no longer lists Set Voice Channel Status.
      await p.page.locator('.channel-row', { hasText: `vc-${world.tag}` }).first().click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      await p.page.locator('.context-menu-item', { hasText: 'Edit Channel' }).click();
      await p.page.waitForSelector('.cs-rail', { timeout: 8000 });
      await p.page.locator('.cs-rail-item', { hasText: 'Permissions' }).click();
      await p.page.waitForSelector('.cs-perm-page', { timeout: 8000 });
      const permText = await p.page.locator('.cs-perm-page').innerText();
      assert(!/Set Voice Channel Status/i.test(permText), 'permission list still has Set Voice Channel Status');
      return `channel menu [${menu}] no favorites/status; no voice status line; PATCH status field dropped; perm label gone`;
    } finally {
      await p.ctx.close();
    }
  });
}
