import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  createInvite,
  postMessage,
  registerUser,
  sleep,
  tinyPng,
  uploadFile,
} from '../lib/p2.mjs';

async function openGuildChannel(browser, world, token, guild, channel = null, opts = {}) {
  const p = await newPage(browser, { token, ...opts });
  const cid = channel ? channel.id : guild.generalId;
  await p.page.goto(`${world.web}/channels/${guild.id}/${cid}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
  return p;
}

async function openSettings(page) {
  await page.click('button[aria-label="User settings"]');
  await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
}

async function sendComposer(page, text) {
  const ta = page.locator('textarea[aria-label^="Message #"]').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

export default async function frontend8Suite({ world, browser, t }) {
  await t.check('[F8] voice message record with fake mic → send → render → play', async () => {
    const owner = await registerUser(world, 'f8vo', 'F8 Voice');
    const guild = await createGuild(world, owner, 'F8 Voice');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      // The mic button moved into the composer "+" menu in the Discord-shaped
      // composer; open the menu first.
      await p.page.click('button[aria-label="More options"]');
      await p.page.waitForSelector('[data-testid="voice-mic-btn"]', { timeout: 5000 });
      await p.page.click('[data-testid="voice-mic-btn"]');
      await p.page.waitForSelector('[data-testid="voice-recorder"]', { timeout: 8000 });
      await p.page.waitForFunction(
        () => !!document.querySelector('.voice-recorder-recording'),
        null,
        { timeout: 10000 }
      );
      await sleep(700);
      await p.page.click('[data-testid="voice-rec-stop"]');
      const sendBtn = p.page.locator('[data-testid="voice-rec-send"]');
      await sendBtn.waitFor({ timeout: 10000 });
      await p.page.waitForFunction(
        () => {
          const b = document.querySelector('[data-testid="voice-rec-send"]');
          return b && !b.disabled;
        },
        null,
        { timeout: 10000 }
      );
      await sendBtn.click();
      const bubble = p.page.locator('[data-testid="voice-message"]').first();
      await bubble.waitFor({ timeout: 15000 });
      await p.page.waitForFunction(
        () => !!document.querySelector('[data-testid="voice-message"] audio'),
        null,
        { timeout: 8000 }
      );
      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: owner.token,
      });
      const stored = history.data.find((m) => m.voiceMessage && m.voiceMessage.durationMs > 0);
      assert(stored, 'voice message missing voiceMessage in API');
      assert(Array.isArray(stored.voiceMessage.waveform), 'voice waveform missing');
      assert(stored.voiceMessage.durationMs > 0, `voice duration ${stored.voiceMessage.durationMs}`);
      assert(
        (stored.attachments || []).some((a) => String(a.contentType || '').startsWith('audio/')),
        `voice attachment type: ${JSON.stringify((stored.attachments || []).map((a) => a.contentType))}`
      );

      await p.page.evaluate(() => {
        const a = document.querySelector('[data-testid="voice-message"] audio');
        if (a) {
          a.play = () => {
            a.dispatchEvent(new Event('play'));
            return Promise.resolve();
          };
        }
      });
      await p.page.click('[data-testid="voice-msg-play"]');
      await p.page.waitForSelector('[data-testid="voice-msg-play"][aria-label="Pause voice message"]', {
        timeout: 5000,
      });
      return `recorded ${stored.voiceMessage.durationMs}ms wav voice message (${stored.attachments[0].contentType}), rendered and played`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] optimistic send: pending → ack, failed → Retry, failed → Delete', async () => {
    const owner = await registerUser(world, 'f8oo', 'F8 Optimistic');
    const guild = await createGuild(world, owner, 'F8 Optimistic');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const routePattern = '**/api/channels/*/messages';
      await p.page.route(routePattern, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await sleep(700);
        return route.continue();
      });
      const pendingText = `qa-pending-${world.tag}`;
      await sendComposer(p.page, pendingText);
      await p.page.waitForSelector(`.msg[data-pending="1"]:has-text("${pendingText}")`, { timeout: 5000 });
      includes(
        await p.page.locator(`.msg[data-pending="1"]:has-text("${pendingText}") [data-testid="msg-send-state"]`).innerText(),
        'Sending',
        'pending state text'
      );
      await p.page.waitForFunction(
        (text) =>
          ![...document.querySelectorAll('.msg[data-pending="1"]')].some((el) =>
            (el.textContent || '').includes(text)
          ),
        pendingText,
        { timeout: 12000 }
      );
      async function waitStored(text, timeout = 12000) {
        const deadline = Date.now() + timeout;
        let last = null;
        while (Date.now() < deadline) {
          last = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, {
            token: owner.token,
          });
          if (Array.isArray(last.data) && last.data.some((m) => m.content === text)) return last;
          await sleep(250);
        }
        return last;
      }
      let history = await waitStored(pendingText);
      assert(history.data.some((m) => m.content === pendingText), 'pending message never acknowledged');
      await p.page.unroute(routePattern);

      // Failed send → Retry.
      await p.page.route(routePattern, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"qa simulated failure"}' });
      });
      const retryText = `qa-retry-${world.tag}`;
      await sendComposer(p.page, retryText);
      await p.page.waitForSelector(`.msg[data-failed="1"]:has-text("${retryText}")`, { timeout: 8000 });
      const failedRow = p.page.locator(`.msg[data-failed="1"]:has-text("${retryText}")`);
      includes(await failedRow.locator('[data-testid="msg-send-state"]').innerText(), 'Failed to send', 'failed text');
      await failedRow.locator('[data-testid="msg-retry"]').waitFor({ timeout: 5000 });
      await p.page.unroute(routePattern);
      await failedRow.locator('[data-testid="msg-retry"]').click();
      await p.page.waitForFunction(
        (text) =>
          ![...document.querySelectorAll('.msg[data-failed="1"]')].some((el) =>
            (el.textContent || '').includes(text)
          ),
        retryText,
        { timeout: 12000 }
      );
      history = await waitStored(retryText);
      assert(history.data.some((m) => m.content === retryText), 'retried message missing via API');

      // Failed send → Delete local.
      await p.page.route(routePattern, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"qa simulated failure"}' });
      });
      const deleteText = `qa-delete-local-${world.tag}`;
      await sendComposer(p.page, deleteText);
      await p.page.waitForSelector(`.msg[data-failed="1"]:has-text("${deleteText}")`, { timeout: 8000 });
      await p.page
        .locator(`.msg[data-failed="1"]:has-text("${deleteText}") [data-testid="msg-delete-local"]`)
        .click();
      await p.page.waitForFunction(
        (text) =>
          ![...document.querySelectorAll('.msg')].some((el) => (el.textContent || '').includes(text)),
        deleteText,
        { timeout: 5000 }
      );
      history = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, { token: owner.token });
      assert(!history.data.some((m) => m.content === deleteText), 'deleted local failed message posted to API');
      return 'pending bubble acked; failed Retry re-sent and persisted; failed Delete removed locally only';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] 4000-char counter + @mention autocomplete inserts mention', async () => {
    const owner = await registerUser(world, 'f8co', 'F8 Composer');
    const member = await registerUser(world, 'f8cm', 'F8 Composer Mate');
    const guild = await createGuild(world, owner, 'F8 Composer');
    await addMember(world, guild, owner, member);
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const ta = p.page.locator('textarea[aria-label^="Message #"]').first();
      eq(await ta.getAttribute('maxlength'), '4000', 'composer maxlength');
      await ta.fill('x'.repeat(3500));
      await p.page.waitForSelector('[data-testid="char-counter"]', { timeout: 5000 });
      eq((await p.page.locator('[data-testid="char-counter"]').innerText()).trim(), '3500/4000', 'char counter 3500');
      await ta.fill('');
      await ta.fill('@');
      await p.page.waitForSelector('[data-testid="mention-menu"]', { timeout: 8000 });
      const items = p.page.locator('[data-testid="mention-menu"] .mention-item');
      await items.first().waitFor({ timeout: 5000 });
      const count = await items.count();
      assert(count >= 1, 'mention suggestions empty');
      await items.first().click();
      await p.page.waitForFunction(
        () => !document.querySelector('[data-testid="mention-menu"]'),
        null,
        { timeout: 5000 }
      );
      const value = await ta.inputValue();
      assert(/<@&?\d+>/.test(value), `mention not inserted into composer: ${JSON.stringify(value)}`);
      return `counter 3500/4000; @ opened ${count} suggestions and inserted ${value.trim()}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] link preview card renders (Hide button trimmed)', async () => {
    const owner = await registerUser(world, 'f8lo', 'F8 Link');
    const guild = await createGuild(world, owner, 'F8 Link');
    const content = `qa-preview-${world.tag} https://parallax.kyklos.dev/`;
    const msg = await postMessage(world, owner.token, guild.generalId, { content });
    eq(msg.status, 201, 'link preview fixture message');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.locator('.msg-content', { hasText: `qa-preview-${world.tag}` }).first().waitFor({ timeout: 12000 });
      const card = p.page.locator('[data-testid="link-preview"]').first();
      await card.waitFor({ timeout: 12000 });
      includes((await card.innerText()).toLowerCase(), 'parallax', 'link preview title');
      // The per-card "Hide link preview" button was removed in the Discord-shaped
      // overhaul (LinkPreviewCard.jsx). The card still renders; the hide control
      // is intentionally absent. (Pre-hidden state via embedHidden localStorage
      // still shows the Show link preview toggle.)
      assert(
        (await card.locator('button[aria-label="Hide link preview"]').count()) === 0,
        'Hide link preview button should be trimmed'
      );
      return 'link preview card rendered (Hide button trimmed from card)';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] Threads inbox lists thread and Joined filter', async () => {
    const owner = await registerUser(world, 'f8to', 'F8 Threads');
    const guild = await createGuild(world, owner, 'F8 Threads');
    const threadName = `qa-inbox-${world.tag}`;
    const threadRes = await api(world, `/api/channels/${guild.generalId}/threads`, {
      method: 'POST',
      token: owner.token,
      body: { name: threadName, type: 11 },
    });
    eq(threadRes.status, 201, 'thread create');
    const thread = threadRes.data;
    await api(world, `/api/channels/${guild.generalId}/threads/${thread.id}/members/${owner.id}`, {
      method: 'PUT',
      token: owner.token,
    });
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Threads"]');
      await p.page.waitForSelector('[data-testid="open-threads-inbox"]', { timeout: 10000 });
      await p.page.click('[data-testid="open-threads-inbox"]');
      await p.page.waitForSelector('[data-testid="threads-inbox"]', { timeout: 10000 });
      const row = p.page.locator('[data-testid="thread-inbox-row"]', { hasText: threadName });
      await row.waitFor({ timeout: 10000 });
      includes(await row.innerText(), guild.name, 'inbox row guild name');
      await p.page.locator('[data-testid="threads-inbox"] .friends-tab', { hasText: 'Joined' }).click();
      await p.page.locator('[data-testid="thread-inbox-row"]', { hasText: threadName }).waitFor({ timeout: 8000 });
      return `Threads inbox shows ${threadName} under Joined`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] settings: high contrast, app icon save, What\'s New trimmed', async () => {
    const owner = await registerUser(world, 'f8so', 'F8 Settings');
    const guild = await createGuild(world, owner, 'F8 Settings');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openSettings(p.page);
      eq(await p.page.locator('.settings-nav-item:has-text("Accessibility")').count(), 0, 'Accessibility nav item removed');
      await p.page.click('.settings-nav-item:has-text("Appearance")');
      // Accessibility controls now live in Appearance.
      const toggle = p.page.locator('[data-testid="a11y-high-contrast"]');
      await toggle.waitFor({ timeout: 8000 });
      await toggle.locator('input[type="checkbox"]').evaluate((el) => el.click());
      await p.page.waitForFunction(() => document.documentElement.dataset.contrast === 'high', null, {
        timeout: 5000,
      });
      await p.page.locator('.toast:has-text("High contrast enabled")').waitFor({ timeout: 5000 });
      // Accessibility toggles now live in Appearance, which persists on Save.
      await p.page.waitForSelector('.settings-unsaved', { state: 'attached', timeout: 5000 });
      await p.page.locator('.settings-unsaved-actions button', { hasText: 'Save Changes' }).click();
      await p.page.locator('.toast:has-text("Appearance saved")').waitFor({ timeout: 5000 });
      let prefs = await p.page.evaluate(() => JSON.parse(localStorage.getItem('parallax_appearance_prefs') || '{}'));
      eq(prefs.highContrast, true, 'stored highContrast');

      const appText = await p.page.locator('.settings-content').innerText();
      if (/App Icon|Colour Filters|Streamer Mode|Typing Indicator|Chat Box|Visual Density|Reduced Motion|Audio & Screen Reader/i.test(appText)) {
        throw new Error('Appearance still shows removed sections/tabs');
      }
      eq(await p.page.locator('.appearance-settings .app-subnav').count(), 0, 'Appearance tab strip removed');
      // Saving the theme still works from the single Theme page.
      const fontFamily = await p.page.locator('#appearance-font');
      await fontFamily.waitFor({ timeout: 8000 });
      await p.page.selectOption('#appearance-font', 'system');
      await p.page.waitForSelector('.settings-unsaved', { state: 'attached', timeout: 5000 });
      await p.page.locator('.settings-unsaved-actions button', { hasText: 'Save Changes' }).click();
      await p.page.locator('.toast:has-text("Appearance saved")').waitFor({ timeout: 5000 });
      prefs = await p.page.evaluate(() => JSON.parse(localStorage.getItem('parallax_appearance_prefs') || '{}'));
      eq(prefs.font, 'system', 'stored font');

      // What's New was dropped from the settings nav in the Discord-shaped IA
      // overhaul (ChangelogPanel is still imported by SettingsModal but no longer
      // rendered anywhere). Record the trim instead of failing on a removed pane.
      // AI/AJ/AL/AK: Streamer/Developer/Language nav gone; About/Hardware note gone;
      // Language & Time moved into Advanced; footer build notice removed.
      for (const gone of ['Streamer Mode', 'Developer', 'Language & Time']) {
        eq(await p.page.locator(`.settings-nav-item:has-text("${gone}")`).count(), 0, `${gone} nav removed`);
      }
      assert(!(await p.page.locator('.settings-nav-foot').innerText()).includes('Parallax web'), 'footer build notice removed');
      await p.page.click('.settings-nav-item:has-text("Advanced")');
      const advText = await p.page.locator('.settings-content').innerText();
      assert(!/Hardware Acceleration|hardware-accel/i.test(advText), 'Advanced hardware/about removed');
      includes(advText.toLowerCase(), 'language & time', 'Language & Time moved into Advanced');
      assert(await p.page.locator('[data-testid="language-select"]').isVisible(), 'language control available in Advanced');
      // AJ: no developer settings in Advanced (Developer Tools subhead, Show IDs, Debug info).
      for (const needle of ['Developer Tools', 'Show IDs', 'Debug info']) {
        assert(!advText.includes(needle), `Advanced still shows "${needle}"`);
      }
      assert(!(await p.page.locator('.settings-content').innerText()).includes('Parallax web'), 'Advanced debug app block removed');
      await p.page.click('.settings-nav-item:has-text("System")');
      await p.page.waitForTimeout(300);
      assert(!(await p.page.locator('.settings-content').innerText()).includes('Hardware Acceleration'), 'System hardware accel toggle removed');
      assert(
        (await p.page.locator('.settings-nav-item', { hasText: "What's New" }).count()) === 0,
        "What's New nav item should be trimmed"
      );
      return 'high contrast applied; Appearance clean; font saves; Streamer/Developer/Language nav gone; Language in Advanced; About/Hardware/footer removed';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] keyboard context-menu navigation + sidebar resizer', async () => {
    const owner = await registerUser(world, 'f8ko', 'F8 Keyboard');
    const guild = await createGuild(world, owner, 'F8 Keyboard');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const sidebar = p.page.locator('.sidebar').first();
      const before = await sidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      const resizer = p.page.locator('[data-testid="sidebar-resizer"]');
      const box = await resizer.boundingBox();
      assert(box, 'sidebar resizer box missing');
      await p.page.mouse.move(box.x + box.width / 2, box.y + 80);
      await p.page.mouse.down();
      await p.page.mouse.move(box.x + box.width / 2 + 42, box.y + 80, { steps: 4 });
      await p.page.mouse.up();
      const after = await sidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      assert(after > before + 20, `sidebar width did not grow: ${before} -> ${after}`);
      const stored = await p.page.evaluate(() => localStorage.getItem('parallax_sidebarWidth'));
      eq(Number(stored), after, 'sidebarWidth persisted');

      await p.page.locator('.channel-row', { hasText: 'general' }).click({ button: 'right' });
      await p.page.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      await p.page.waitForFunction(
        () => document.activeElement && document.activeElement.classList.contains('context-menu-item'),
        null,
        { timeout: 3000 }
      );
      const firstFocus = await p.page.evaluate(() => (document.activeElement.textContent || '').trim());
      await p.page.keyboard.press('ArrowDown');
      const secondFocus = await p.page.evaluate(() => (document.activeElement.textContent || '').trim());
      assert(secondFocus && secondFocus !== firstFocus, `ArrowDown focus did not move: ${firstFocus}`);
      await p.page.keyboard.press('End');
      const endFocus = await p.page.evaluate(() => (document.activeElement.textContent || '').trim());
      assert(endFocus && endFocus !== secondFocus, 'End key focus did not move');
      await p.page.keyboard.press('Escape');
      await p.page.waitForSelector('.context-menu', { state: 'detached', timeout: 3000 });
      return `resizer ${before}→${after}px persisted; keyboard menu focus ${JSON.stringify(firstFocus)}→${JSON.stringify(secondFocus)}→End; Esc closed`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] discovery + invite landing banner from public DTOs', async () => {
    const owner = await registerUser(world, 'f8bo', 'F8 Banner');
    const guild = await createGuild(world, owner, 'F8 Banner');
    const up = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      file: { filename: 'qa-f8-banner.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(up.status, 201, 'banner upload');
    const bannerUrl = up.data.url;
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { banner: bannerUrl, discoverable: true, description: `qa-f8-banner-${world.tag}` },
    });
    eq(patch.status, 200, 'set guild banner + discoverable');
    const inv = await createInvite(world, guild, owner);
    const p1 = await newPage(browser);
    const p2 = await newPage(browser);
    try {
      await p1.page.goto(`${world.web}/join/${encodeURIComponent(inv.code)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p1.page.waitForSelector('.invite-landing-guild', { timeout: 12000 });
      const inviteBanner = p1.page.locator('[data-testid="invite-landing-banner"]');
      await inviteBanner.waitFor({ timeout: 8000 });
      includes(await inviteBanner.evaluate((el) => getComputedStyle(el).backgroundImage), '/uploads/', 'invite banner bg');

      await p2.page.goto(`${world.web}/discover`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p2.page.waitForSelector('[data-testid="discovery-page"]', { timeout: 20000 });
      await sleep(800);
      const card = p2.page.locator(`[data-testid="discover-card-${guild.id}"]`);
      await card.waitFor({ timeout: 10000 });
      await card.click();
      await p2.page.waitForSelector('.discover-detail', { timeout: 10000 });
      const detailBanner = p2.page.locator('[data-testid="discover-detail-banner"]');
      await detailBanner.waitFor({ timeout: 8000 });
      includes(await detailBanner.evaluate((el) => getComputedStyle(el).backgroundImage), '/uploads/', 'discovery banner bg');
      return `invite landing and discovery detail both render banner ${bannerUrl}`;
    } finally {
      await p1.ctx.close();
      await p2.ctx.close();
    }
  });

  await t.check('[F8] move-to menu moves a channel into a category', async () => {
    const owner = await registerUser(world, 'f8mo', 'F8 Move');
    const guild = await createGuild(world, owner, 'F8 Move');
    const catRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-cat-${world.tag}`,
      type: 4,
    });
    eq(catRes.status, 201, 'category create');
    const cat = catRes.data;
    const chRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-move-${world.tag}`,
      type: 0,
    });
    eq(chRes.status, 201, 'movable channel create');
    const ch = chRes.data;
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.channel-row', { hasText: ch.name });
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      // Discord groups category moves under a `Move to...` submenu (P0-2 menu).
      const trigger = p.page.locator('.context-menu-item', { hasText: 'Move to...' });
      await trigger.waitFor({ timeout: 8000 });
      await trigger.click();
      const item = p.page.locator('.context-submenu .context-menu-item', { hasText: cat.name });
      await item.waitFor({ timeout: 8000 });
      await item.click();
      await p.page.waitForSelector(`.toast:has-text("Moved #${ch.name} to ${cat.name}")`, { timeout: 8000 });
      const detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      const moved = detail.data.channels.find((c) => c.id === ch.id);
      eq(moved.parentId, cat.id, 'channel moved into category');
      return `Move to ${cat.name} moved #${ch.name} and persisted parentId`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] avatar crop modal saves a cropped avatar', async () => {
    const owner = await registerUser(world, 'f8ao', 'F8 Avatar');
    const guild = await createGuild(world, owner, 'F8 Avatar');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openSettings(p.page);
      // Settings IA overhaul: avatar/banner upload moved into the Profiles pane.
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.locator('input[aria-label="Upload avatar"]').setInputFiles([
        { name: 'qa-avatar.png', mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await p.page.waitForSelector('[data-testid="avatar-crop-modal"]', { timeout: 8000 });
      await p.page.locator('#avatar-crop-zoom').fill('1.3');
      await p.page.click('[data-testid="avatar-crop-save"]');
      await p.page.waitForSelector('[data-testid="avatar-crop-modal"]', { state: 'detached', timeout: 12000 });
      await p.page.waitForSelector('.toast:has-text("Avatar updated")', { timeout: 12000 });
      const me = await api(world, '/api/users/@me', { token: owner.token });
      assert(/^\/uploads\/.+\.png$/.test(me.data.avatar || ''), `avatar not saved: ${me.data.avatar}`);
      return `avatar crop modal saved ${me.data.avatar}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] multi-image gallery + lightbox zoom/download', async () => {
    const owner = await registerUser(world, 'f8go', 'F8 Gallery');
    const guild = await createGuild(world, owner, 'F8 Gallery');
    const uploads = [];
    for (let i = 0; i < 2; i++) {
      const up = await uploadFile(world, '/api/uploads', {
        token: owner.token,
        file: { filename: `qa-gallery-${world.tag}-${i}.png`, contentType: 'image/png', data: tinyPng() },
      });
      eq(up.status, 201, `gallery upload ${i}`);
      uploads.push(up.data);
    }
    const content = `qa-gallery-${world.tag}`;
    const msg = await postMessage(world, owner.token, guild.generalId, {
      content,
      attachmentIds: uploads.map((u) => u.id),
    });
    eq(msg.status, 201, 'gallery message');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.locator('.msg-gallery').waitFor({ timeout: 8000 });
      eq(await row.locator('.msg-gallery .msg-image-btn').count(), 2, 'gallery image count');
      await row.locator('.msg-gallery .msg-image-btn').first().click();
      await p.page.waitForSelector('.lightbox[role="dialog"]', { timeout: 8000 });
      eq((await p.page.locator('[data-testid="lightbox-zoom-label"]').innerText()).trim(), '100%', 'lightbox zoom initial');
      await p.page.click('.lightbox button[aria-label="Zoom in"]');
      await p.page.waitForSelector('[data-testid="lightbox-zoom-label"]:has-text("125%")', { timeout: 5000 });
      const dl = p.page.locator('.lightbox a[aria-label="Download image"]');
      const href = await dl.getAttribute('href');
      includes(String(href), '/uploads/', 'lightbox download href');
      assert((await dl.getAttribute('download')) !== null, 'lightbox download attr missing');
      await p.page.click('button[aria-label="Close image"]');
      await p.page.waitForSelector('.lightbox', { state: 'detached', timeout: 5000 });
      return '2-image gallery rendered; lightbox zoom 100→125%, download link present, closed';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] event RSVP No + sidebar Upcoming Events', async () => {
    const owner = await registerUser(world, 'f8eo', 'F8 Events');
    const member = await registerUser(world, 'f8em', 'F8 Events Mate');
    const guild = await createGuild(world, owner, 'F8 Events');
    await addMember(world, guild, owner, member);
    const eventName = `qa-event-${world.tag}`;
    const start = Date.now() + 2 * 60 * 60 * 1000;
    const created = await api(world, `/api/guilds/${guild.id}/events`, {
      method: 'POST',
      token: owner.token,
      body: {
        name: eventName,
        scheduledStartTime: start,
        scheduledEndTime: start + 60 * 60 * 1000,
        entityType: 3,
        location: 'QA Room',
      },
    });
    eq(created.status, 201, 'event create');
    const ev = created.data;
    const rsvp = await api(world, `/api/guilds/${guild.id}/events/${ev.id}/interested`, {
      method: 'PUT',
      token: member.token,
      body: { status: 'interested' },
    });
    eq(rsvp.status, 200, 'member interested RSVP before page load');
    const p = await openGuildChannel(browser, world, member.token, guild);
    try {
      const side = p.page.locator('[data-testid="sidebar-upcoming-events"]');
      await side.waitFor({ timeout: 12000 });
      includes(await side.innerText(), eventName, 'upcoming events sidebar name');
      const evIconRects = await side.locator('.sidebar-events-head svg rect').count();
      eq(evIconRects, 1, 'sidebar events head uses calendar icon (not gift)');
      await p.page.locator('.sidebar-events-head').click();
      await p.page.waitForSelector('.events-modal[aria-label="Server events"]', { timeout: 8000 });
      const card = p.page.locator(`.event-card[data-event-id="${ev.id}"]`);
      await card.waitFor({ timeout: 10000 });
      includes(await card.innerText(), eventName, 'event card name');
      await card.locator('button', { hasText: /^Not Going$/ }).click();
      await card.locator('button', { hasText: 'Not Going ✓' }).waitFor({ timeout: 8000 });
      const detail = await api(world, `/api/guilds/${guild.id}/events/${ev.id}`, { token: member.token });
      eq(detail.data.userInterest, 'no', 'RSVP No stored');
      eq(detail.data.interestedCount, 0, 'No does not count as interested');
      return `upcoming events sidebar listed ${eventName}; Not Going → userInterest no`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] rules 403 gate open on blocked send + Agree & Continue unblocks', async () => {
    const owner = await registerUser(world, 'f8ro', 'F8 Rules');
    const member = await registerUser(world, 'f8rm', 'F8 Rules Member');
    const guild = await createGuild(world, owner, 'F8 Rules');
    await addMember(world, guild, owner, member);
    const p = await openGuildChannel(browser, world, member.token, guild);
    try {
      const ruleBody = await api(world, `/api/guilds/${guild.id}`, {
        method: 'PATCH',
        token: owner.token,
        body: { rules: { enabled: true, items: ['Be kind', 'No spam'] } },
      });
      eq(ruleBody.status, 200, 'enable guild rules');
      const blockedText = `qa-rules-blocked-${world.tag}`;
      await sendComposer(p.page, blockedText);
      await p.page.waitForSelector('[data-testid="rules-gate"]', { timeout: 12000 });
      const gateText = await p.page.locator('[data-testid="rules-gate"]').innerText();
      includes(gateText, 'Be kind', 'rules item rendered');
      await p.page.locator('.toast:has-text("Accept the server rules to send messages")').waitFor({ timeout: 8000 });
      const messagesAfterBlock = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, {
        token: owner.token,
      });
      assert(!messagesAfterBlock.data.some((m) => m.content === blockedText), 'blocked message was posted');
      await p.page.locator('[data-testid="rules-gate"] button', { hasText: 'Agree & Continue' }).click();
      await p.page.waitForSelector('[data-testid="rules-gate"]', { state: 'detached', timeout: 8000 });
      const accepted = await api(world, `/api/guilds/${guild.id}/rules`, { token: member.token });
      eq(accepted.data.accepted, true, 'rules accepted flag');
      await sendComposer(p.page, blockedText);
      await p.page.locator('.msg-content', { hasText: blockedText }).first().waitFor({ timeout: 12000 });
      let posted = false;
      for (let i = 0; i < 24; i++) {
        const messagesAfterAccept = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, {
          token: owner.token,
        });
        if (messagesAfterAccept.data.some((m) => m.content === blockedText)) {
          posted = true;
          break;
        }
        await sleep(250);
      }
      assert(posted, 'message missing after rules accept');
      return '403 RULES_NOT_ACCEPTED opened rules gate + toast; Agree & Continue accepted and allowed send';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] rules gate forces reading: accept disabled until scrolled; short rules enable immediately', async () => {
    const owner = await registerUser(world, 'f8sco', 'F8 SC Owner');
    const member = await registerUser(world, 'f8scm', 'F8 SC Member');
    const guild = await createGuild(world, owner, 'F8 Scroll Rules');
    await addMember(world, guild, owner, member);
    const longRules = Array.from({ length: 14 }, (_, i) => `Rule ${i + 1}: keep conversations civil and on-topic (${world.tag})`);
    const longPatch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { rules: { enabled: true, items: longRules } },
    });
    eq(longPatch.status, 200, 'enable long rules');
    const p = await openGuildChannel(browser, world, member.token, guild);
    try {
      // Rules enabled before the member's first visit → the gate is up on load.
      await p.page.waitForSelector('[data-testid="rules-gate"]', { timeout: 12000 });
      const box = p.page.locator('[data-testid="rules-scroll"]');
      await box.waitFor({ timeout: 8000 });
      const metrics = await box.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
      assert(metrics.sh > metrics.ch, `rules box should overflow for long rules: ${JSON.stringify(metrics)}`);
      const accept = p.page.locator('[data-testid="rules-accept"]');
      eq(await accept.isDisabled(), true, 'accept disabled before scrolling');
      includes(await p.page.locator('[data-testid="rules-gate"]').innerText(), 'Scroll to read all the rules', 'scroll hint');
      await box.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event('scroll'));
      });
      await p.page.waitForFunction(
        () => {
          const b = document.querySelector('[data-testid="rules-scroll"]');
          return b && b.scrollTop + b.clientHeight >= b.scrollHeight - 8;
        },
        null,
        { timeout: 5000 }
      );
      await p.page.waitForFunction(
        () => {
          const a = document.querySelector('[data-testid="rules-accept"]');
          return a && !a.disabled;
        },
        null,
        { timeout: 5000 }
      );
      await accept.click();
      await p.page.waitForSelector('[data-testid="rules-gate"]', { state: 'detached', timeout: 8000 });
      const accepted = await api(world, `/api/guilds/${guild.id}/rules`, { token: member.token });
      eq(accepted.data.accepted, true, 'accepted after scroll');

      // Short rules fit without scrolling → button enabled right away.
      const member2 = await registerUser(world, 'f8scn', 'F8 SC Short');
      await addMember(world, guild, owner, member2);
      const shortPatch = await api(world, `/api/guilds/${guild.id}`, {
        method: 'PATCH',
        token: owner.token,
        body: { rules: { enabled: true, items: ['Be kind'] } },
      });
      eq(shortPatch.status, 200, 'enable short rules');
      const p2 = await openGuildChannel(browser, world, member2.token, guild);
      try {
        await p2.page.waitForSelector('[data-testid="rules-gate"]', { timeout: 12000 });
        const box2 = p2.page.locator('[data-testid="rules-scroll"]');
        await box2.waitFor({ timeout: 8000 });
        const m2 = await box2.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
        assert(m2.sh <= m2.ch + 4, `short rules should not overflow: ${JSON.stringify(m2)}`);
        await sleep(150);
        eq(await p2.page.locator('[data-testid="rules-accept"]').isDisabled(), false, 'short rules accept enabled immediately');
      } finally {
        await p2.ctx.close();
      }
      return `long rules (${metrics.sh}px in ${metrics.ch}px) locked accept until scrolled; short rules enabled accept immediately`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F8] joining a server with rules shows the rules gate at join time (invite landing)', async () => {
    const owner = await registerUser(world, 'f8jro', 'F8 JR Owner');
    const joiner = await registerUser(world, 'f8jrm', 'F8 JR Joiner');
    const guild = await createGuild(world, owner, 'F8 Join Rules');
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { rules: { enabled: true, items: ['Be kind', 'No spam'] } },
    });
    eq(patch.status, 200, 'enable rules before join');
    const inv = await createInvite(world, guild, owner);
    const p = await newPage(browser, { token: joiner.token });
    try {
      await p.page.goto(`${world.web}/join/${encodeURIComponent(inv.code)}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.invite-landing-guild', { timeout: 12000 });
      await p.page.locator('.invite-landing-actions .btn-primary', { hasText: 'Join Server' }).click();
      await p.page.waitForSelector('[data-testid="rules-gate"]', { timeout: 20000 });
      const gate = await p.page.locator('[data-testid="rules-gate"]').innerText();
      includes(gate, 'Be kind', 'rules shown at join');
      includes(gate, 'No spam', 'second rule shown at join');
      // Nothing posted yet: member has not accepted.
      const before = await api(world, `/api/guilds/${guild.id}/rules`, { token: joiner.token });
      eq(before.data.accepted, false, 'not accepted at join time');
      // Accept (short list, no scroll needed) and land in the channel.
      await p.page.locator('[data-testid="rules-accept"]').click();
      await p.page.waitForSelector('[data-testid="rules-gate"]', { state: 'detached', timeout: 8000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      const after = await api(world, `/api/guilds/${guild.id}/rules`, { token: joiner.token });
      eq(after.data.accepted, true, 'accepted after join gate');
      // Reload: no gate again (server state says accepted).
      await p.page.reload({ waitUntil: 'domcontentloaded' });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await sleep(500);
      eq(await p.page.locator('[data-testid="rules-gate"]').count(), 0, 'gate not shown again after acceptance');
      return 'invite join with rules enabled shows the rules gate before the channel; accept persists and does not return';
    } finally {
      await p.ctx.close();
    }
  });
}
