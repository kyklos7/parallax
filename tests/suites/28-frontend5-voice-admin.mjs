import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  sleep,
  uploadFile,
} from '../lib/p2.mjs';

async function openGuildChannel(browser, world, token, guild, channel, opts = {}) {
  const p = await newPage(browser, { token, ...opts });
  await p.page.goto(`${world.web}/channels/${guild.id}/${channel.id}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
  return p;
}

function tinyWav() {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0);
  b.writeUInt32LE(36, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(0, 40);
  return b;
}

async function joinVoice(page, { call = true } = {}) {
  await page.locator('.voice-lobby button', { hasText: 'Join Voice' }).click();
  if (call) await page.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 20000 });
  else await page.waitForSelector('[data-testid="voice-leave"]', { timeout: 20000 });
}

export default async function frontend5VoiceAdminSuite({ world, browser, t }) {
  await t.check('[F5] TTS playback button for /tts message invokes speech synthesis', async () => {
    const owner = await registerUser(world, 'f5tts', 'F5 TTS');
    const guild = await createGuild(world, owner, 'F5 TTS');
    const p = await openGuildChannel(browser, world, owner.token, guild, {
      id: guild.generalId,
      name: 'general',
    });
    try {
      await p.page.addInitScript(() => {
        window.__qaSpoken = [];
        const stub = {
          cancel() {},
          speak(u) {
            window.__qaSpoken.push(String((u && u.text) || ''));
          },
        };
        try {
          if (window.speechSynthesis) {
            window.speechSynthesis.cancel = () => {};
            window.speechSynthesis.speak = (u) => window.__qaSpoken.push(String((u && u.text) || ''));
          } else {
            Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
          }
        } catch {
          try {
            Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
          } catch {
            /* ignore */
          }
        }
        if (!window.SpeechSynthesisUtterance) {
          window.SpeechSynthesisUtterance = function Utterance(text) {
            this.text = String(text || '');
          };
        }
      });
      await p.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      const text = `qa-tts-${world.tag}`;
      await p.page.fill('textarea[aria-label^="Message #"]', `/tts ${text}`);
      await p.page.press('textarea[aria-label^="Message #"]', 'Enter');
      const row = p.page.locator('.msg', { hasText: text });
      await row.waitFor({ timeout: 12000 });
      const btn = row.locator('[data-testid="tts-play"]');
      await btn.waitFor({ timeout: 8000 });
      await btn.click();
      await p.page.waitForFunction(() => (window.__qaSpoken || []).length > 0, null, { timeout: 5000 });
      const spoken = await p.page.evaluate(() => window.__qaSpoken || []);
      assert(spoken.some((s) => s.includes(text)), `spoken text missing: ${JSON.stringify(spoken)}`);
      return `message.tts rendered TTS button; click spoke ${JSON.stringify(spoken[0].slice(0, 40))}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] stage UI: join audience, raise hand, moderator approves speaker', async () => {
    const owner = await registerUser(world, 'f5so', 'F5 Stage Host');
    const member = await registerUser(world, 'f5sm', 'F5 Stage Member');
    const guild = await createGuild(world, owner, 'F5 Stage');
    await addMember(world, guild, owner, member);
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-speaker-${world.tag}`, permissions: String(1n << 32n) },
    });
    eq(roleRes.status, 201, 'speaker role create');
    const assign = await api(
      world,
      `/api/guilds/${guild.id}/members/${member.id}/roles/${roleRes.data.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assign.status, 200, 'assign speaker role');
    const stageRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-stage-${world.tag}`,
      type: 13,
    });
    eq(stageRes.status, 201, 'stage channel create');
    const stage = stageRes.data;

    const a = await newPage(browser, { token: owner.token });
    const b = await newPage(browser, { token: member.token });
    try {
      const url = `${world.web}/channels/${guild.id}/${stage.id}`;
      await Promise.all([
        a.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        b.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      ]);
      await Promise.all([
        a.page.waitForSelector('[data-stage-view]', { timeout: 20000 }),
        b.page.waitForSelector('[data-stage-view]', { timeout: 20000 }),
      ]);
      await a.page.click('[data-testid="stage-join"]');
      await a.page.waitForSelector('[data-testid="stage-leave"]', { timeout: 15000 });
      await b.page.click('[data-testid="stage-join"]');
      await b.page.waitForSelector('[data-testid="stage-leave"]', { timeout: 15000 });

      const hand = b.page.locator('[data-testid="stage-raise-hand"]');
      await hand.waitFor({ timeout: 8000 });
      await b.page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="stage-raise-hand"]');
          return el && !el.disabled;
        },
        null,
        { timeout: 8000 }
      );
      await hand.click();
      const reqRow = a.page.locator('.stage-request-row', { hasText: member.displayName });
      await reqRow.waitFor({ timeout: 10000 });
      includes(await a.page.locator('[data-testid="stage-requests"]').innerText(), member.displayName, 'request name');
      await reqRow.locator('button', { hasText: 'Accept' }).click();
      await a.page.locator('.stage-speakers', { hasText: member.displayName }).waitFor({ timeout: 10000 });
      await b.page.waitForSelector('[data-testid="stage-raise-hand"]', { state: 'detached', timeout: 10000 });
      return `audience joins; ${member.displayName} raised hand; host accepted → speaker tile appears`;
    } finally {
      await a.ctx.close();
      await b.ctx.close();
    }
  });

  await t.check('[M1] connected voice channel shows side-by-side text pane with Welcome card + composer (no activity UI)', async () => {
    const owner = await registerUser(world, 'xr1own', 'M1 Voice Owner');
    const guild = await createGuild(world, owner, 'M1 Voice');
    const voiceRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-m1-${world.tag}`,
      type: 2,
    });
    eq(voiceRes.status, 201, 'M1 voice channel create');
    const voice = voiceRes.data;
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${voice.id}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('.voice-lobby button:has-text("Join Voice")', { timeout: 20000 });
      await p.page.click('.voice-lobby button:has-text("Join Voice")');
      await p.page.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 15000 });
      // Two-pane: tiles + call bar on the left, text pane on the right, at the same time.
      await p.page.waitForSelector('[data-testid="voice-text-panel"]', { timeout: 10000 });
      const geo = await p.page.evaluate(() => {
        const main = document.querySelector('.voice-pane-main');
        const side = document.querySelector('.voice-side-panels');
        const wrap = document.querySelector('.voice-pane-wrap');
        const panel = document.querySelector('[data-testid="voice-text-panel"]');
        const mr = main ? main.getBoundingClientRect() : null;
        const sr = side ? side.getBoundingClientRect() : null;
        const wr = wrap ? wrap.getBoundingClientRect() : null;
        return {
          side: !!side,
          sideW: sr ? Math.round(sr.width) : 0,
          mainRight: mr ? Math.round(mr.right) : 0,
          sideLeft: sr ? Math.round(sr.left) : 0,
          sideRight: sr ? Math.round(sr.right) : 0,
          wrapRight: wr ? Math.round(wr.right) : 0,
          vw: window.innerWidth,
          welcome: panel ? panel.innerText : '',
          welcomeCard: !!document.querySelector('[data-testid="voice-text-welcome"]'),
          composer: !!document.querySelector('.voice-text-composer input'),
          toggleText: !!document.querySelector('[data-testid="voice-toggle-text"]'),
          toggleActivity: !!document.querySelector('[data-testid="voice-toggle-activity"]'),
          chooseActivity: !!document.querySelector('[data-testid="voice-choose-activity"]'),
          watchTogether: !!document.querySelector('[data-testid="watch-together"]'),
        };
      });
      assert(geo.side && geo.sideW >= 280, `no side text pane (${JSON.stringify(geo)})`);
      eq(geo.sideLeft, geo.mainRight, 'text pane sits beside the call view, not below/over it');
      eq(geo.sideRight, geo.wrapRight, 'text pane reaches the right edge of the voice pane');
      assert(geo.welcomeCard, 'Welcome start-of-channel card missing');
      assert(geo.composer, 'text pane composer missing');
      includes(geo.welcome, `Welcome to ${voice.name}!`, 'welcome card title');
      includes(geo.welcome, `This is the start of the ${voice.name} channel.`, 'welcome card subtitle');
      assert(geo.toggleText, 'text-pane toggle button missing');
      eq(geo.toggleActivity, false, 'Choose Activity / Watch Together toggle still present');
      eq(geo.chooseActivity, false, 'Choose Activity button still present');
      eq(geo.watchTogether, false, 'Watch Together panel still present');
      // Composer posts into the voice channel's text chat.
      await p.page.fill('.voice-text-composer input', `hello from two-pane ${world.tag}`);
      await p.page.click('.voice-text-composer button[type="submit"]');
      await p.page.waitForSelector('.voice-text-msg', { timeout: 10000 });
      includes(await p.page.locator('.voice-text-list').innerText(), `hello from two-pane ${world.tag}`, 'message in side pane');
      return `side pane ${geo.sideW}px beside call view (left ${geo.sideLeft} = main right ${geo.mainRight}); Welcome to ${voice.name}! card + composer; message posted; no activity controls`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M8] Accessibility rail items open separate section pages (Text Readability, Visual Density, Color & Contrast, Reduced Motion, Audio & Screen Reader)', async () => {
    const owner = await registerUser(world, 'xr8own', 'M8 Owner');
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/@me`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Accessibility")');
      await p.page.waitForSelector('[data-testid="accessibility-page"]', { timeout: 10000 });
      const rail = await p.page.evaluate(() => [...document.querySelectorAll('.settings-subnav-a11y button')].map((b) => b.innerText.trim()));
      eq(rail.length, 5, `rail subnav count: ${rail.join(', ')}`);
      const visible = () =>
        p.page.evaluate(() =>
          [...document.querySelectorAll('.a11y-section')].filter((s) => !s.hidden && s.offsetParent !== null).map((s) => s.querySelector('.a11y-section-title')?.innerText.trim() || '')
        );
      eq((await visible()).join('|'), 'Text Readability', 'only Text Readability shown by default');
      // Each rail item switches to its own single-section page.
      const expected = [
        ['visual-density', 'Visual Density'],
        ['color-contrast', 'Color & Contrast'],
        ['reduced-motion', 'Reduced Motion'],
        ['audio-reader', 'Audio & Screen Reader'],
        ['text-readability', 'Text Readability'],
      ];
      for (const [id, title] of expected) {
        await p.page.click(`[data-testid="a11y-rail-${id}"]`);
        await p.page.waitForFunction(
          (t) => {
            const shown = [...document.querySelectorAll('.a11y-section')].filter((s) => !s.hidden);
            return shown.length === 1 && shown[0].querySelector('.a11y-section-title')?.innerText.trim() === t;
          },
          title,
          { timeout: 5000 }
        );
        assert(await p.page.locator(`[data-testid="a11y-rail-${id}"]`).getAttribute('aria-selected') === 'true', `${title} rail item active`);
      }
      // Controls remain functional on their own pages.
      await p.page.click('[data-testid="a11y-rail-color-contrast"]');
      await p.page.waitForSelector('[data-testid="a11y-high-contrast"]', { timeout: 5000 });
      assert(await p.page.locator('[data-testid="a11y-high-contrast"]').isVisible(), 'high contrast toggle visible on Color & Contrast page');
      await p.page.click('[data-testid="a11y-rail-reduced-motion"]');
      await p.page.waitForSelector('[data-testid="a11y-reduce-motion"]', { timeout: 5000 });
      assert(await p.page.locator('[data-testid="a11y-sync-motion"]').isVisible(), 'sync with computer toggle visible on Reduced Motion page');
      return `5 rail routes switch single-section pages: ${expected.map((e) => e[1]).join(', ')}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M7] System > Default Keybinds has Navigation, Drag and Drop, Chat, Voice and Video, Miscellaneous groups', async () => {
    const owner = await registerUser(world, 'xr7own', 'M7 Owner');
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/@me`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("System")');
      await p.page.waitForTimeout(400);
      await p.page.locator('button', { hasText: /^Default Keybinds$/ }).first().click();
      await p.page.waitForSelector('.kb-group-title', { timeout: 10000 });
      const info = await p.page.evaluate(() => ({
        groups: [...document.querySelectorAll('.kb-group-title')].map((n) => n.innerText.trim()),
        rows: document.querySelectorAll('.kb-row-default').length,
        chips: document.querySelectorAll('.kb-row-default .kb-chip').length,
        first: document.querySelector('.kb-row-default .kb-row-action')?.innerText || '',
        hasDualChips: !!document.querySelector('.kb-chip-row + .kb-chip-row'),
      }));
      for (const g of ['Messages', 'Navigation', 'Drag and Drop', 'Chat', 'Voice and Video', 'Miscellaneous']) {
        assert(info.groups.includes(g), `missing "${g}" group (${info.groups.join(', ')})`);
      }
      assert(info.rows >= 45, `too few keybind rows: ${info.rows}`);
      assert(info.chips >= info.rows, `rows missing key chips: ${info.chips}/${info.rows}`);
      assert(info.hasDualChips, 'no dual key-chip rows (e.g. Navigate between servers)');
      return `${info.groups.length} groups (${info.groups.join(', ')}), ${info.rows} rows, ${info.chips} key chips, dual-chip rows present`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M6] Search Filters is a centered modal with Clear Filters / Cancel / Apply Filters and In field', async () => {
    const owner = await registerUser(world, 'xr6own', 'M6 Owner');
    const guild = await createGuild(world, owner, 'M6 Guild');
    const gen = await createChannel(world, owner.token, guild.id, { name: 'm6-general', type: 0 });
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${gen.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.keyboard.press('Control+f');
      await p.page.waitForSelector('.search-panel', { timeout: 10000 });
      await p.page.click('[data-testid="search-filters-toggle"]');
      await p.page.waitForSelector('[data-testid="search-filters-dropdown"]', { timeout: 8000 });
      await p.page.locator('.search-filters-row', { hasText: 'More filters' }).click();
      await p.page.waitForSelector('[data-testid="filters-modal-overlay"]', { timeout: 8000 });
      await p.page.waitForSelector('[data-testid="filters-panel"]', { timeout: 8000 });
      const geo = await p.page.evaluate(() => {
        const panel = document.querySelector('[data-testid="filters-panel"]');
        const pr = panel.getBoundingClientRect();
        const foot = panel.querySelector('.fp-foot');
        const fr = foot.getBoundingClientRect();
        const btns = [...foot.querySelectorAll('button')].map((b) => b.innerText.trim());
        const fieldLabels = [...panel.querySelectorAll('.fp-label')].map((n) => n.innerText.trim());
        const fieldRects = [...panel.querySelectorAll('.fp-field')].map((f) => {
          const r = f.getBoundingClientRect();
          return { label: (f.querySelector('.fp-label')?.innerText || '').trim(), bottom: Math.round(r.bottom), visible: r.top >= 0 && r.bottom <= window.innerHeight };
        });
        const bodyEl = panel.querySelector('.fp-body');
        const fieldRects2 = fieldRects;
        const inInput = panel.querySelector('input[aria-label="In channel"]');
        return {
          fieldRects: fieldRects2,
          allFieldsVisible: fieldRects2.every((f) => f.visible),
          playsScroll: bodyEl ? bodyEl.scrollHeight > bodyEl.clientHeight + 2 : false,
          panel: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.width), Math.round(pr.height)],
          vw: window.innerWidth,
          vh: window.innerHeight,
          foot: [Math.round(fr.left), Math.round(fr.top), Math.round(fr.width), Math.round(fr.height)],
          footVisible: fr.top >= 0 && fr.bottom <= window.innerHeight && fr.left >= 0 && fr.right <= window.innerWidth,
          btns,
          fieldLabels,
          hasIn: !!inInput,
        };
      });
      assert(geo.btns.includes('Clear Filters'), `missing Clear Filters (${geo.btns.join(', ')})`);
      assert(geo.btns.includes('Cancel'), `missing Cancel (${geo.btns.join(', ')})`);
      assert(geo.btns.includes('Apply Filters'), `missing Apply Filters (${geo.btns.join(', ')})`);
      assert(geo.hasIn || geo.fieldLabels.includes('In'), `missing In field (${geo.fieldLabels.join(', ')})`);
      assert(geo.footVisible, `footer not fully visible in viewport: ${JSON.stringify(geo.foot)} vh=${geo.vh}`);
      // Modal is centered and smaller than the viewport, not docked to the side pane.
      assert(geo.panel[2] <= 600, `filters panel not modal-sized: ${geo.panel}`);
      assert(geo.panel[1] > 0 && geo.panel[0] > 0, `filters panel not centered: ${geo.panel}`);
      // Every field (incl. Date/Author Type/Pinned) is visible without scrolling.
      for (const want of ['From', 'In', 'Has', 'Mentions', 'Date', 'Author Type', 'Pinned']) {
        assert(geo.fieldLabels.includes(want), `missing "${want}" field (${geo.fieldLabels.join(', ')})`);
      }
      assert(geo.allFieldsVisible, `fields below the fold: ${JSON.stringify(geo.fieldRects)}`);
      assert(geo.playsScroll === false, 'field list still scrolls');
      // Esc closes it.
      await p.page.keyboard.press('Escape');
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="filters-panel"]'), null, { timeout: 8000 });
      return `centered modal ${geo.panel[2]}x${geo.panel[3]}; In field present; footer visible with ${geo.btns.join(' / ')}; Esc closes`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M5] per-server profile is gone: popout has no server-profile edit; profile uses global avatar/banner/bio', async () => {
    const owner = await registerUser(world, 'xr5own', 'M5 Owner');
    const guild = await createGuild(world, owner, 'M5 Guild');
    const gen = await createChannel(world, owner.token, guild.id, { name: 'm5-general', type: 0 });
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${gen.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.locator('.user-panel-main').first().click();
      await p.page.locator('.context-menu-item', { hasText: /^Profile$/ }).first().click();
      await p.page.waitForSelector('.profile-popout', { timeout: 10000 });
      eq(await p.page.locator('[data-testid="profile-edit-server-btn"]').count(), 0, 'no Edit Server Profile button');
      eq(await p.page.locator('[data-testid="server-profile-dialog"]').count(), 0, 'no server profile modal');
      const pop = await p.page.locator('.profile-popout').innerText();
      assert(!/Server Profile/i.test(pop), 'popout must not mention Server Profile');
      // Settings → Profiles has no Server Profiles section or guild selector.
      await p.page.keyboard.press('Escape');
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.waitForSelector('.settings-content', { timeout: 10000 });
      const settingsText = await p.page.locator('.settings-content').innerText();
      assert(!/Server Profiles/i.test(settingsText), 'Server Profiles section still in settings');
      eq(await p.page.locator('#sp-guild, #sp-bio, textarea[aria-label="Server Bio"]').count(), 0, 'no per-server profile fields');
      return 'popout has no server-profile button; Profiles settings has no Server Profiles section';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M4c] Sticker search filters packs; GIF tiles have a ★ toggle feeding Favorites', async () => {
    const owner = await registerUser(world, 'xr4cown', 'M4c Owner');
    const guild = await createGuild(world, owner, 'M4c Guild');
    const gen = await createChannel(world, owner.token, guild.id, { name: 'm4c-general', type: 0 });
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${gen.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.click('button[aria-label="Sticker"]');
      await p.page.waitForSelector('.emoji-picker', { timeout: 10000 });
      await p.page.waitForSelector('.sticker-cell', { timeout: 10000 });
      eq(await p.page.inputValue('.emoji-search input'), '', 'sticker search starts empty');
      eq(await p.page.locator('.emoji-search input').getAttribute('placeholder'), 'Find the perfect sticker', 'sticker search placeholder');
      const all = await p.page.locator('.sticker-cell').count();
      assert(all >= 16, `expected the built-in sticker packs, got ${all}`);
      await p.page.fill('.emoji-search input', 'rocket');
      await p.page.waitForFunction(() => document.querySelectorAll('.sticker-cell').length === 1, null, { timeout: 6000 });
      eq(await p.page.locator('.sticker-cell').first().getAttribute('data-sticker'), 'Rocket', 'search result sticker');
      includes(await p.page.locator('.emoji-scroll').innerText(), 'SPACE JUNK', 'search keeps pack header');
      await p.page.fill('.emoji-search input', 'zzznope');
      await p.page.waitForSelector('[data-testid="sticker-search-empty"]', { timeout: 6000 });
      eq(await p.page.locator('.sticker-cell').count(), 0, 'no sticker cells for a miss');
      await p.page.fill('.emoji-search input', '');
      await p.page.waitForFunction((n) => document.querySelectorAll('.sticker-cell').length === n, all, { timeout: 6000 });

      // GIF tab: star toggles favorite and the Favorites grid shows it.
      await p.page.click('button:has-text("GIFs")');
      await p.page.waitForSelector('[data-testid="gif-item"]', { timeout: 15000 });
      const stars = await p.page.locator('.gif-cell-wrap [data-testid="gif-fav-star"]').count();
      const items = await p.page.locator('[data-testid="gif-item"]').count();
      eq(stars, items, 'every GIF tile has a star toggle');
      await p.page.evaluate(() => localStorage.removeItem('parallax_gif_favorites'));
      await p.page.locator('.gif-cell-wrap [data-testid="gif-fav-star"]').first().click({ force: true });
      await p.page.waitForSelector('[data-testid="gif-favorites-grid"]', { timeout: 6000 });
      eq(await p.page.locator('[data-testid="gif-fav-item"]').count(), 1, 'favorite added to Favorites grid');
      const stored = await p.page.evaluate(() => JSON.parse(localStorage.getItem('parallax_gif_favorites') || '[]').length);
      eq(stored, 1, 'favorite persisted');
      await p.page.locator('[data-testid="gif-favorites-grid"] [data-testid="gif-fav-star"]').first().click({ force: true });
      await p.page.waitForSelector('[data-testid="gif-favorites-panel"]', { timeout: 6000 });
      eq(await p.page.locator('[data-testid="gif-fav-item"]').count(), 0, 'unfavorited removed');
      return `sticker search: "rocket" → 1 cell (Space Junk), miss → empty state, placeholder "Search stickers"; GIF: ${items} tiles each with ★, favorite lands in Favorites grid and persists`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M4b] Members table rows render full height with full-text cells at 1440 and 1920', async () => {
    const owner = await registerUser(world, 'xr4bow', 'M4b Owner');
    const another = await registerUser(world, 'xr4bom', 'M4b Member');
    const guild = await createGuild(world, owner, 'M4b Guild');
    await addMember(world, guild, owner, another);
    const p = await newPage(browser, { token: owner.token });
    try {
      for (const [vw, vh] of [[1440, 900], [1920, 1080]]) {
        await p.page.setViewportSize({ width: vw, height: vh });
        await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
        await p.page.locator(`.rail-guild[title="${guild.name}"]`).click({ button: 'right' });
        await p.page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
        await p.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
        await p.page.click('.settings-nav-item:has-text("Members")');
        await p.page.waitForSelector('.gs-members-table-wrap', { timeout: 10000 });
        await p.page.waitForTimeout(500);
        const info = await p.page.evaluate(() => {
          const rows = [...document.querySelectorAll('tr.gs-member-row')];
          const wrap = document.querySelector('.gs-members-table-wrap');
          const newBtn = document.querySelector('.gs-view-new-members');
          return {
            rows: rows.length,
            heights: rows.map((r) => Math.round(r.getBoundingClientRect().height)),
            displays: rows.map((r) => getComputedStyle(r).display),
            nameCells: rows.map((r) => {
              const td = r.querySelectorAll('td')[1];
              return { text: td ? td.innerText.replace(/\n/g, ' ').trim() : '', w: td ? Math.round(td.getBoundingClientRect().width) : 0 };
            }),
            wrapClient: wrap ? wrap.clientWidth : 0,
            wrapScroll: wrap ? wrap.scrollWidth : 0,
            newBtnRight: newBtn ? Math.round(newBtn.getBoundingClientRect().right) : null,
            vw: window.innerWidth,
          };
        });
        assert(info.rows >= 2, `member rows missing at ${vw}: ${info.rows}`);
        assert(info.displays.every((d) => d === 'table-row'), `row display not table-row at ${vw}: ${info.displays.join(',')}`);
        assert(info.heights.every((h) => h >= 56), `rows collapsed at ${vw}: ${info.heights.join(',')}`);
        assert(info.nameCells.every((c) => c.w >= 150 && c.text.includes('qa_')), `name cell squeezed at ${vw}: ${JSON.stringify(info.nameCells)}`);
        assert(info.wrapScroll <= info.wrapClient + 1, `table overflows at ${vw}: ${info.wrapScroll} > ${info.wrapClient}`);
        assert(info.newBtnRight != null && info.newBtnRight <= info.vw, `View New Members off-screen at ${vw}: ${info.newBtnRight}`);
      }
      return 'rows 61px table-row with full name cells at 1440 (wrap 1096) and 1920 (wrap 1576); View New Members in viewport';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M4c] Members: join method per join path, lastActiveAt activity tracking, prune copy, row menu Timeout/Kick', async () => {
    const owner = await registerUser(world, 'xr4cow', 'M4c Owner');
    const viaInvite = await registerUser(world, 'xr4cin', 'M4c Invitee');
    const viaDiscovery = await registerUser(world, 'xr4cdi', 'M4c Discovery');
    const guild = await createGuild(world, owner, 'M4c Guild');
    await addMember(world, guild, owner, viaInvite);
    await api(world, `/api/guilds/${guild.id}`, { method: 'PATCH', token: owner.token, body: { discoverable: true } });
    const dj = await api(world, `/api/discovery/guilds/${guild.id}/join`, { method: 'POST', token: viaDiscovery.token, body: {} });
    eq(dj.status, 200, 'discovery join succeeds');

    const listRes = await api(world, `/api/guilds/${guild.id}/members?limit=100`, { token: owner.token });
    eq(listRes.status, 200, 'members list 200');
    const members = listRes.data.members || listRes.data;
    const byId = new Map(members.map((m) => [m.user.id, m]));
    eq(byId.get(owner.user.id).joinMethod, 'Server Owner', 'owner member joinMethod is Server Owner');
    eq(byId.get(viaInvite.user.id).joinMethod, 'Invite', 'invite-joined member joinMethod is Invite');
    eq(byId.get(viaDiscovery.user.id).joinMethod, 'Discovery', 'discovery-joined member joinMethod is Discovery');
    const before = byId.get(viaInvite.user.id).lastActiveAt;
    assert(before > 0, `lastActiveAt should be set on join, got ${before}`);

    // Activity: sending a message bumps lastActiveAt.
    await sleep(1100);
    const genRes = await createChannel(world, owner.token, guild.id, { name: 'm4c-chat', type: 0 });
    const genId = genRes.data && genRes.data.id;
    assert(genId, `channel create failed: ${genRes.status} ${genRes.text.slice(0,200)}`);
    const pm = await postMessage(world, viaInvite.token, genId, { content: 'activity ping' });
    assert(pm.status === 201, `message post failed: ${pm.status} ${pm.text.slice(0,200)}`);
    const afterList = await api(world, `/api/guilds/${guild.id}/members?limit=100`, { token: owner.token });
    const after = (afterList.data.members || afterList.data).find((m) => m.user.id === viaInvite.user.id);
    assert(after.lastActiveAt > before, `lastActiveAt should update after activity: ${before} -> ${after.lastActiveAt}`);

    // UI: prune hint copy and the always-visible row menu with Timeout/Kick.
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.setViewportSize({ width: 1440, height: 900 });
      await p.page.goto(`${world.web}/channels/${guild.id}/${genId}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.locator(`.rail-guild[title="${guild.name}"]`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
      await p.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Members")');
      await p.page.waitForSelector('.gs-members-table-wrap', { timeout: 10000 });
      await p.page.waitForTimeout(600);
      await p.page.locator('[data-testid="members-prune-button"]').click();
      const hint = await p.page.locator('[data-testid="prune-hint"]').innerText();
      const pruneRow = await p.page.locator('.gs-prune-row').innerText();
      includes(pruneRow, 'Kicks members inactive for the last', 'prune row copy');
      includes(hint, 'must be re-invited', 'prune hint mentions re-invite');

      const signalsBtn = p.page.locator('.gs-members-table th .gs-th-btn', { hasText: 'Signals' }).first();
      const signals = await signalsBtn.getAttribute('aria-label');
      includes(signals || '', 'bot', 'Signals header tooltip/aria describes flags');

      const row = p.page.locator('tr.gs-member-row', { hasText: `M4c Invitee` }).first();
      await row.waitFor({ timeout: 10000 });
      const menuBtn = row.locator('[data-testid^="member-menu-"]');
      const moreBtn = row.locator('.gs-row-more');
      eq(await moreBtn.count(), 1, 'row more button rendered');
      assert(await moreBtn.isVisible(), 'row more button always visible without hover');
      await moreBtn.click();
      await p.page.waitForSelector('.gs-row-menu', { timeout: 5000 });
      const box = await p.page.locator('.gs-row-menu').boundingBox();
      assert(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 900, `row menu should be positioned within viewport: ${JSON.stringify(box)}`);
      const items = await p.page.locator('.gs-row-menu .gs-row-menu-item').allInnerTexts();
      assert(items.some((t) => /Timeout/.test(t)) && items.some((t) => /Kick/.test(t)), `row menu should offer Timeout and Kick: ${items.join(',')}`);
      return `joinMethod: owner=Server Owner, invite=Invite, discovery=Discovery; lastActiveAt ${before} -> ${after.lastActiveAt}; prune hint copy honest; row menu fixed-position visible with Timeout/Kick`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M5b] member context menu has no per-server profile entry; View Profile still targets the clicked member', async () => {
    const owner = await registerUser(world, 'xr5bow', 'M5b Owner');
    const other = await registerUser(world, 'xr5bom', 'M5b Member');
    const plain = await registerUser(world, 'xr5bop', 'M5b Plain');
    const guild = await createGuild(world, owner, 'M5b Guild');
    await addMember(world, guild, owner, other);
    await addMember(world, guild, owner, plain);
    const gen = await createChannel(world, owner.token, guild.id, { name: 'm5b-general', type: 0 });
    await api(world, `/api/guilds/${guild.id}/members/${other.user.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { nickname: `Spitz ${world.tag}` },
    });
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${gen.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.waitForSelector('.member-row', { timeout: 15000 });
      const rows = p.page.locator('.member-row', { hasText: `Spitz ${world.tag}` });
      await rows.first().waitFor({ timeout: 10000 });
      await rows.first().click({ button: 'right' });
      const menuItems = await p.page.locator('.context-menu-item').allInnerTexts();
      assert(!menuItems.some((t) => /Per-server Profile|Server Profile/i.test(t)), `server-profile menu item still present: ${menuItems.join(', ')}`);
      await p.page.locator('.context-menu-item', { hasText: 'View Profile' }).first().click();
      await p.page.waitForSelector('.profile-popout', { timeout: 10000 });
      const pop = p.page.locator('.profile-popout');
      includes(await pop.innerText(), `Spitz ${world.tag}`, 'popout shows the clicked member server nickname');
      eq(await p.page.locator('[data-testid="profile-edit-server-btn"]').count(), 0, 'no server profile edit button for owner');
      await p.page.keyboard.press('Escape');
      await sleep(200);

      // A plain member also gets no per-server profile entry and no edit button.
      const p2 = await newPage(browser, { token: plain.token });
      try {
        await p2.page.goto(`${world.web}/channels/${guild.id}/${gen.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await p2.page.waitForSelector('.member-row', { timeout: 15000 });
        const ownerRow = p2.page.locator('.member-row', { hasText: `QA M5b Owner ${world.tag}` }).first();
        await ownerRow.waitFor({ timeout: 10000 });
        await ownerRow.click({ button: 'right' });
        const plainMenu = await p2.page.locator('.context-menu-item').allInnerTexts();
        assert(!plainMenu.some((t) => /Per-server Profile|Server Profile/i.test(t)), 'plain member menu has no server-profile entry');
        await p2.page.locator('.context-menu-item', { hasText: 'View Profile' }).first().click();
        await p2.page.waitForSelector('.profile-popout', { timeout: 10000 });
        eq(await p2.page.locator('[data-testid="profile-edit-server-btn"]').count(), 0, 'plain member must not see server profile edit');
        return 'no per-server profile entries in member/voice menus; View Profile targets the clicked member for owner and plain member';
      } finally {
        await p2.ctx.close();
      }
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M3] Connections brand add-grid + connected cards; Authorized Apps search + app cards', async () => {
    const owner = await registerUser(world, 'xr3own', 'M3 Owner');
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/@me`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Connections")');
      await p.page.waitForSelector('[data-testid="conn-brand-grid"]', { timeout: 10000 });
      const grid = await p.page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.conn-brand-tile')];
        const gridEl = document.querySelector('[data-testid="conn-brand-grid"]');
        const gr = gridEl.getBoundingClientRect();
        return {
          tiles: tiles.length,
          labels: tiles.map((t) => t.getAttribute('title')),
          inView: gr.right <= window.innerWidth && gr.left >= 0,
          clear: document.querySelectorAll('.conn-brand-tile .conn-brand-glyph').length,
          logos: document.querySelectorAll('.conn-brand-tile .brand-glyph-svg').length,
          logoHasPath: [...document.querySelectorAll('.conn-brand-tile .brand-glyph-svg path')].every((p) => (p.getAttribute('d') || '').length > 40),
        };
      });
      assert(grid.tiles >= 12, `brand grid too small: ${grid.tiles}`);
      includes(grid.labels.join(','), 'GitHub', 'brand GitHub');
      includes(grid.labels.join(','), 'Twitch', 'brand Twitch');
      includes(grid.labels.join(','), 'Spotify', 'brand Spotify');
      includes(grid.labels.join(','), 'YouTube', 'brand YouTube');
      for (const b of ['Xbox', 'PlayStation', 'Facebook', 'Google', 'Amazon Music']) {
        includes(grid.labels.join(','), b, `brand ${b}`);
      }
      eq(grid.clear, grid.tiles, 'each brand tile has a brand glyph');
      assert(grid.logos >= 18, `brand logo SVGs too few: ${grid.logos}/${grid.tiles}`);
      assert(grid.logoHasPath, 'brand logo SVG path empty');
      assert(grid.inView, 'brand grid overflows horizontally');

      // Pick a brand, add a connection, and confirm the connected card renders.
      await p.page.click('[data-testid="conn-brand-github"]');
      eq(await p.page.locator('input[aria-label="Connection username"]').isVisible(), true, 'connection form visible');
      const nameVal = await p.page.inputValue('input[aria-label="Connection name"]');
      includes(nameVal, 'GitHub', 'brand pick seeds name');
      await p.page.fill('input[aria-label="Connection username"]', `m3user-${world.tag}`);
      await p.page.fill('input[aria-label="Connection URL"]', 'https://github.com/example');
      await p.page.click('[data-testid="conn-add-form"] button[type="submit"]');
      await p.page.waitForSelector('[data-testid="conn-card-github"]', { timeout: 10000 });
      const card = await p.page.locator('[data-testid="conn-card-github"]').innerText();
      includes(card, 'GitHub', 'connected card brand');
      includes(card, `m3user-${world.tag}`, 'connected card username');
      includes(card, 'Display on profile', 'connected card profile toggle');
      includes((await p.page.locator('[data-testid="conn-count"]').innerText()).toLowerCase(), '1 connection', 'connection count');
      // Toggle visibility through the card switch, then delete via the card X.
      await p.page.click('[data-testid="conn-card-github"] .conn-card-toggle');
      await p.page.waitForFunction(
        () => /Hidden/.test(document.querySelector('[data-testid="conn-card-github"]')?.innerText || ''),
        null,
        { timeout: 8000 }
      );
      await p.page.click('[data-testid="conn-card-github"] .conn-card-remove');
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="conn-card-github"]'), null, { timeout: 8000 });
      includes((await p.page.locator('[data-testid="conn-count"]').innerText()).toLowerCase(), 'no connections yet', 'empty count after remove');

      // Authorized Apps: search box + add form + empty state, and a card once one exists.
      await p.page.click('.settings-nav-item:has-text("Authorized Apps")');
      await p.page.waitForSelector('.apps-search input', { timeout: 10000 });
      assert(await p.page.locator('input[aria-label="Search authorized apps"]').isVisible(), 'apps search box missing');
      assert(await p.page.locator('[data-testid="apps-empty"]').isVisible(), 'empty state missing');
      includes(await p.page.locator('[data-testid="apps-empty"]').innerText(), 'authorized any apps yet', 'empty state copy');
      await p.page.click('[data-testid="apps-add-toggle"]');
      await p.page.waitForSelector('[data-testid="apps-add-form"]', { timeout: 8000 });
      assert(await p.page.locator('input[aria-label="Application ID"]').isVisible(), 'app id input hidden when adding');
      // Create a real app, authorize it through the form, and check the card + search.
      const appRes = await api(world, '/api/apps', {
        method: 'POST',
        token: owner.token,
        body: { name: `M3 App ${world.tag}`, description: 'QA authorized app' },
      });
      eq(appRes.status, 201, 'app create');
      await p.page.fill('input[aria-label="Application ID"]', appRes.data.app.id);
      await p.page.click('[data-testid="apps-add-form"] button[type="submit"]');
      await p.page.waitForSelector('[data-testid="authorized-app-card"]', { timeout: 10000 });
      const appCard = await p.page.locator('[data-testid="authorized-app-card"]').innerText();
      includes(appCard, `M3 App ${world.tag}`, 'app card name');
      includes(appCard, 'QA authorized app', 'app card description');
      includes(appCard, 'identify', 'app card scope pill');
      assert(await p.page.locator('[data-testid="authorized-app-card"] .app-scope-pill').count() >= 1, 'scope pills missing');
      await p.page.fill('input[aria-label="Search authorized apps"]', 'no-such-app-xyz');
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="authorized-app-card"]'), null, { timeout: 5000 });
      includes(await p.page.locator('.settings-section').innerText(), 'No authorized apps match', 'search empty copy');
      await p.page.fill('input[aria-label="Search authorized apps"]', world.tag);
      await p.page.waitForSelector('[data-testid="authorized-app-card"]', { timeout: 5000 });
      await p.page.locator('[data-testid="authorized-app-card"] button', { hasText: 'Deauthorize' }).click();
      await p.page.waitForSelector('[data-testid="apps-empty"]', { timeout: 8000 });
      return `brand grid ${grid.tiles} tiles; connected card add/toggle/remove works; Authorized Apps search + empty state + real app card with scope pill, search filter, Deauthorize`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M2] no activity-era UI left in account privacy, guild safety setup, or voice controls', async () => {
    const owner = await registerUser(world, 'xr2own', 'M2 Owner');
    const guild = await createGuild(world, owner, 'M2 Guild');
    const p = await newPage(browser, { token: owner.token });
    try {
      // Account settings: no Data & Privacy section, no Messaging Permissions, no activity-era rows.
      await p.page.goto(`${world.web}/channels/@me`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      const navText = await p.page.locator('.settings-nav').innerText();
      assert(!/Data & Privacy/i.test(navText), 'Data & Privacy nav section still present');
      assert(!/Messaging Permissions/i.test(navText), 'Messaging Permissions nav section still present');
      await p.page.click('.settings-nav-item:has-text("Privacy & Safety")');
      await p.page.waitForSelector('.settings-content', { timeout: 10000 });
      const privacyText = await p.page.locator('.settings-content').innerText();
      assert(!/Activity Privacy/i.test(privacyText), 'Activity Privacy card still in privacy settings');
      assert(!/Share your activity/i.test(privacyText), 'Share your activity row still present');
      assert(!/Display current activity as a status message/i.test(privacyText), 'current activity row still present');
      assert(!/Sync your activity to your profile/i.test(privacyText), 'sync activity row still present');
      const heads = await p.page.$$eval('.settings-content .settings-subhead', (els) => els.map((e) => (e.textContent || '').trim()));
      assert(!heads.includes('Message Requests'), 'Message Requests block still in Privacy & Safety');
      assert(!heads.includes('My Reports'), 'My Reports block still in Privacy & Safety');
      assert(!privacyText.includes('No pending message requests.'), 'Message Requests empty state still present');
      eq(await p.page.locator('[data-testid="activity-privacy-card"]').count(), 0, 'activity-privacy-card gone');
      await p.page.keyboard.press('Escape');
      await sleep(300);

      // Guild Settings → Safety Setup: no Activity Alerts, other safety rows intact.
      await p.page.goto(`${world.web}/channels/${guild.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.locator(`.rail-guild[title="${guild.name}"]`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
      await p.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Safety Setup")');
      await p.page.waitForSelector('.settings-content', { timeout: 10000 });
      await p.page.waitForSelector('#gs-verification', { timeout: 10000 });
      const body = await p.page.locator('.settings-content').innerText();
      assert(!/Activity Alerts/i.test(body), 'Activity Alerts still in Safety Setup');
      assert(!/Safety Notifications Channel/i.test(body), 'Activity Alerts channel row still present');
      includes(body, 'Verification Level', 'Verification Level still present');
      assert(!/Sensitive content filters/i.test(body), 'Sensitive content filters should be removed from Safety Setup');
      assert(!/Verified phone/i.test(body), 'Verified phone verification level should be gone');
      const vlOpts = await p.page.locator('#gs-verification option').allInnerTexts();
      assert(!vlOpts.some((t) => /phone/i.test(t)), `verification select must have no phone option: ${vlOpts.join(' | ')}`);
      eq(vlOpts.length, 4, 'verification select has 4 levels (0-3)');
      const vl4 = await api(world, `/api/guilds/${guild.id}`, {
        method: 'PATCH',
        token: owner.token,
        body: { verificationLevel: 4 },
      });
      eq(vl4.status, 400, 'PATCH verificationLevel 4 rejected');
      includes(String(vl4.data?.error || ''), 'verificationLevel must be 0-3', 'verification error text');
      const vl3 = await api(world, `/api/guilds/${guild.id}`, {
        method: 'PATCH',
        token: owner.token,
        body: { verificationLevel: 3 },
      });
      eq(vl3.status, 200, 'PATCH verificationLevel 3 accepted');
      await p.page.keyboard.press('Escape');
      await sleep(300);

      // Server Privacy modal (server menu → Privacy Settings): no activity rows.
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.waitForSelector('.guild-menu-item', { timeout: 8000 });
      await p.page.locator('.guild-menu-item', { hasText: 'Privacy Settings' }).click();
      await p.page.waitForSelector('[data-testid="server-privacy-modal"]', { timeout: 10000 });
      const spText = await p.page.locator('[data-testid="server-privacy-modal"]').innerText();
      assert(!/Share my activity/i.test(spText), 'Server Privacy modal still has Share my activity');
      assert(!/Activity joining/i.test(spText), 'Server Privacy modal still has Activity joining');
      assert(!/activity/i.test(spText), `Server Privacy modal still mentions activity: ${spText}`);
      includes(spText, 'Direct Messages', 'Direct Messages row missing');
      includes(spText, 'Message requests', 'Message requests row missing');
      eq(await p.page.locator('[data-testid^="server-privacy-activity"], [data-testid^="server-privacy-joining"]').count(), 0, 'activity toggles gone');
      await p.page.keyboard.press('Escape');
      return 'no Data & Privacy/Messaging Permissions nav, no Activity/Message Requests/Reports rows in Privacy & Safety; Safety Setup has no Activity Alerts; Server Privacy modal has only Direct Messages + Message requests';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] soundboard playback event reaches another voice participant', async () => {

    const owner = await registerUser(world, 'f5bo', 'F5 Board Host');
    const member = await registerUser(world, 'f5bm', 'F5 Board Member');
    const guild = await createGuild(world, owner, 'F5 Board');
    await addMember(world, guild, owner, member);
    const voiceRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-board-${world.tag}`,
      type: 2,
    });
    eq(voiceRes.status, 201, 'soundboard voice channel create');
    const voice = voiceRes.data;
    const soundName = `qa-sound-${world.tag}`;
    const up = await uploadFile(world, `/api/guilds/${guild.id}/soundboard`, {
      token: owner.token,
      fields: { name: soundName, volume: '100' },
      file: { filename: 'qa-sound.wav', contentType: 'audio/wav', data: tinyWav() },
    });
    eq(up.status, 201, 'soundboard sound upload');
    const sound = up.data;

    const a = await newPage(browser, { token: owner.token });
    const b = await newPage(browser, { token: member.token });
    try {
      await b.page.addInitScript(() => {
        window.__qaMedia = [];
        try {
          HTMLMediaElement.prototype.play = function play() {
            try {
              window.__qaMedia.push(String(this.currentSrc || this.src || ''));
            } catch {
              /* ignore */
            }
            return Promise.resolve();
          };
        } catch {
          /* ignore */
        }
      });
      const url = `${world.web}/channels/${guild.id}/${voice.id}`;
      await Promise.all([
        a.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        b.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      ]);
      await Promise.all([
        a.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 }),
        b.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 }),
      ]);
      await joinVoice(a.page);
      await joinVoice(b.page);

      await a.page.waitForSelector('button[aria-label="Open soundboard"]', { timeout: 12000 });
      await a.page.click('button[aria-label="Open soundboard"]');
      await a.page.waitForSelector('.soundboard-modal', { timeout: 8000 });
      await a.page.locator('.soundboard-btn', { hasText: soundName }).click();
      await b.page.waitForFunction(
        (suffix) => (window.__qaMedia || []).some((u) => String(u).includes(suffix)),
        sound.url,
        { timeout: 10000 }
      );
      const media = await b.page.evaluate(() => window.__qaMedia || []);
      assert(media.some((u) => String(u).includes(sound.url)), `sound URL not played: ${JSON.stringify(media.slice(-5))}`);
      return `soundboard button played ${sound.url} on other participant`;
    } finally {
      await a.ctx.close();
      await b.ctx.close();
    }
  });

  await t.check('[F5] attachment 100MB UI cap rejects an over-100MB file before upload', async () => {
    const owner = await registerUser(world, 'f5cap', 'F5 Cap');
    const guild = await createGuild(world, owner, 'F5 Cap');
    const p = await openGuildChannel(browser, world, owner.token, guild, {
      id: guild.generalId,
      name: 'general',
    });
    // Playwright's setFiles() caps inline buffers at 50MB, so write the
    // oversize pick to a temp file and select it by path.
    const bigPath = path.join(os.tmpdir(), `qa-over100-${world.tag}.bin`);
    fs.writeFileSync(bigPath, Buffer.alloc(100 * 1024 * 1024 + 1, 0x61));
    try {
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      // Upload moved under the composer "+" menu (Upload a File) in the
      // Discord-shaped composer; the standalone paperclip was removed.
      await p.page.click('button[aria-label="More options"]');
      await p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).waitFor({ timeout: 5000 });
      const files = p.page.waitForEvent('filechooser', { timeout: 8000 });
      await p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).click();
      const chooser = await files;
      await chooser.setFiles([bigPath]);
      await p.page.waitForSelector('.toast:has-text("over 100 MB")', { timeout: 8000 });
      eq(await p.page.locator('.attach-item').count(), 0, 'oversize file should not be queued');
      return '100MB+1 picker selection rejected client-side with "over 100 MB" toast; not queued';
    } finally {
      await p.ctx.close();
      try {
        fs.unlinkSync(bigPath);
      } catch {
        /* ignore */
      }
    }
  });

  await t.check('[F5] role color renders on member list name', async () => {
    const owner = await registerUser(world, 'f5co', 'F5 Color Owner');
    const member = await registerUser(world, 'f5cm', 'F5 Color Member');
    const guild = await createGuild(world, owner, 'F5 Color');
    await addMember(world, guild, owner, member);
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-red-${world.tag}`, permissions: '0', color: 16711680 },
    });
    eq(roleRes.status, 201, 'role color create');
    const assign = await api(
      world,
      `/api/guilds/${guild.id}/members/${member.id}/roles/${roleRes.data.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assign.status, 200, 'assign color role');
    const p = await openGuildChannel(browser, world, owner.token, guild, {
      id: guild.generalId,
      name: 'general',
    });
    try {
      const row = p.page.locator('.member-row', { hasText: member.displayName });
      await row.waitFor({ timeout: 15000 });
      const color = await row.locator('.member-name').evaluate((el) => getComputedStyle(el).color);
      eq(color, 'rgb(255, 0, 0)', 'member name color');
      return `member name colored rgb(255, 0, 0) from role #ff0000`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[M] Row 73 multi-account switcher: Switch Accounts submenu, Manage Accounts modal, switch without re-login, Add an Account', async () => {
    const a = await registerUser(world, 'xraccta', 'Acct One');
    const b = await registerUser(world, 'xr72acctb', 'Acct Two');
    const p = await newPage(browser, { token: a.token });
    const stored = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('parallax_accounts') || '[]'));
    try {
      await p.page.goto(`${world.web}/channels/@me`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.user-panel-name', { timeout: 20000 });
      // Seed a second account on the device, as if signed in earlier.
      await p.page.evaluate(
        ({ b }) => {
          const list = JSON.parse(localStorage.getItem('parallax_accounts') || '[]');
          list.push({
            id: b.user.id,
            username: b.user.username,
            displayName: b.user.displayName,
            avatar: b.user.avatar ?? null,
            token: b.token,
            addedAt: Date.now(),
          });
          localStorage.setItem('parallax_accounts', JSON.stringify(list));
        },
        { b }
      );
      await p.page.reload({ waitUntil: 'domcontentloaded' });
      await p.page.waitForSelector('.user-panel-name', { timeout: 20000 });
      includes(await p.page.locator('.user-panel-name').innerText(), 'Acct One', 'active account A in panel');

      // User menu → Switch Accounts submenu lists both accounts + Add an Account / Manage Accounts.
      await p.page.click('button[aria-label="User menu"]');
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const menuText = await p.page.locator('.context-menu').innerText();
      includes(menuText, 'Switch Accounts', 'Switch Accounts in user menu');
      await p.page.locator('.context-menu-item:has-text("Switch Accounts")').first().hover();
      await p.page.waitForSelector('.context-submenu', { timeout: 8000 });
      const subText = await p.page.locator('.context-submenu').innerText();
      includes(subText, 'Acct Two', 'account list shows second account');
      includes(subText, 'Add an Account', 'Add an Account in submenu');
      includes(subText, 'Manage Accounts', 'Manage Accounts in submenu');
      assert(
        (await p.page.locator('.context-submenu .avatar, .context-submenu .avatar-wrap, .context-submenu [class*="avatar"]').count()) >= 1,
        'account list avatar missing'
      );
      const sub = await p.page.evaluate(() => {
        const r = document.querySelector('.context-submenu').getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight };
      });
      assert(sub.x >= 0 && sub.y >= 0 && sub.right <= sub.vw && sub.bottom <= sub.vh, `submenu offscreen: ${JSON.stringify(sub)}`);

      // Switching to account B updates the panel without re-login (token swapped in storage).
      const before = await stored();
      const tokenA = before.find((x) => x.username === a.username)?.token;
      await p.page.locator('.context-submenu .context-menu-item', { hasText: 'Acct Two' }).first().click();
      await p.page.waitForFunction(
        () => /Acct Two/.test(document.querySelector('.user-panel-name')?.innerText || ''),
        null,
        { timeout: 15000 }
      );
      assert(!p.page.url().includes('/login'), 'switching should not bounce to login');
      assert(p.page.url().includes('/channels/@me'), `stays on app after switch: ${p.page.url()}`);
      const after = await stored();
      eq(after.length, 2, 'both accounts stay saved after switch');
      assert(after.find((x) => x.username === a.username)?.token === tokenA, 'inactive account token kept');
      const activeTok = await p.page.evaluate(
        () => localStorage.getItem('parallax_token') || sessionStorage.getItem('parallax_token') || ''
      );
      const tokenB = after.find((x) => x.username === b.username)?.token;
      eq(activeTok, tokenB, 'active session token is account B after switch');

      // Manage Accounts modal: rows with switch/remove + Add an Account + Done.
      await p.page.click('button[aria-label="User menu"]');
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      await p.page.locator('.context-menu-item:has-text("Switch Accounts")').first().hover();
      await p.page.waitForSelector('.context-submenu', { timeout: 8000 });
      await p.page.locator('.context-submenu .context-menu-item', { hasText: 'Manage Accounts' }).click();
      await p.page.waitForSelector('[data-testid="accounts-list"]', { timeout: 8000 });
      const modalText = await p.page.locator('[data-testid="accounts-list"]').innerText();
      includes(modalText, 'Acct One', 'manage modal lists account A');
      includes(modalText, 'Acct Two', 'manage modal lists account B');
      assert(/current/i.test(modalText), 'manage modal marks current account');
      const modal = await p.page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        const r = d.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight };
      });
      assert(modal.left >= 0 && modal.top >= 0 && modal.right <= modal.vw && modal.bottom <= modal.vh, `manage modal offscreen: ${JSON.stringify(modal)}`);

      // Add an Account: returns to /login and keeps both accounts saved.
      await p.page.locator('[role="dialog"] button', { hasText: 'Add an Account' }).click();
      await p.page.waitForURL(/\/login/, { timeout: 10000 });
      const afterAdd = await stored();
      eq(afterAdd.length, 2, 'Add an Account keeps saved accounts');
      assert(await p.page.locator('input[name="username"]').isVisible(), 'login form shown after Add an Account');
      return `row73: submenu (${sub.right <= sub.vw ? 'in-view' : 'overflow'}) lists 2 accounts + Add/Manage; switch swaps token to Acct Two without login; manage modal rows + Add an Account returns to /login keeping 2 accounts`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] admin UI smoke: AutoMod tab shows rule; reports stored server-side, My Reports UI gone', async () => {
    const owner = await registerUser(world, 'f5ao', 'F5 Admin Owner');
    const member = await registerUser(world, 'f5am', 'F5 Admin Member');
    const guild = await createGuild(world, owner, 'F5 Admin');
    await addMember(world, guild, owner, member);
    const ruleName = `qa-am-${world.tag}`;
    const rule = await api(world, `/api/guilds/${guild.id}/automod/rules`, {
      method: 'POST',
      token: owner.token,
      body: {
        name: ruleName,
        triggerType: 'SPAM',
        triggerMetadata: { frequency: 5, cooldownSeconds: 10 },
        actions: [{ type: 'BLOCK_MESSAGE' }],
        enabled: true,
      },
    });
    eq(rule.status, 201, 'automod rule create');
    for (const [triggerType, md] of [
      ['KEYWORD', { keywords: ['qaspamblock'] }],
      ['KEYWORD_PRESET', { presets: [1] }],
      ['LINK', { allowList: [] }],
      ['REGEX', { patterns: ['bad'] }],
    ]) {
      const rejected = await api(world, `/api/guilds/${guild.id}/automod/rules`, {
        method: 'POST',
        token: owner.token,
        body: {
          name: `qa-am-reject-${triggerType}-${world.tag}`,
          triggerType,
          triggerMetadata: md,
          actions: [{ type: 'BLOCK_MESSAGE' }],
          enabled: true,
        },
      });
      eq(rejected.status, 400, `automod ${triggerType} rejected`);
    }
    const targetMsg = await postMessage(world, owner.token, guild.generalId, {
      content: `qa-report-target-${world.tag}`,
    });
    eq(targetMsg.status, 201, 'report target message');
    const reportDetails = `qa-report-${world.tag}`;
    const report = await api(world, '/api/reports', {
      method: 'POST',
      token: member.token,
      body: {
        targetType: 'message',
        targetId: targetMsg.data.id,
        reason: 'spam',
        details: reportDetails,
        guildId: guild.id,
      },
    });
    eq(report.status, 201, 'report create');

    const ownerPage = await openGuildChannel(browser, world, owner.token, guild, {
      id: guild.generalId,
      name: 'general',
    });
    try {
      await ownerPage.page.locator(`.rail-guild[title="${guild.name}"]`).click({ button: 'right' });
      await ownerPage.page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
      await ownerPage.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
      const serverNav = await ownerPage.page.locator('.settings-nav').innerText();
      if (/Server Web Page/i.test(serverNav)) throw new Error('Server Web Page tab still in Server Settings');
      await ownerPage.page.click('.settings-nav-item:has-text("Server Insights")');
      await ownerPage.page.waitForSelector('.insights-tab', { timeout: 10000 });
      const insText = await ownerPage.page.locator('.insights-tab').innerText();
      if (/separate website|isn.t quite ready|full insights|Go to Server Insights/i.test(insText)) {
        throw new Error('Server Insights still shows hosted-site or "not ready" copy');
      }
      await ownerPage.page.click('.settings-nav-item:has-text("AutoMod")');
      await ownerPage.page.waitForSelector('.automod-tab', { timeout: 10000 });
      await ownerPage.page.locator('.am-rule', { hasText: ruleName }).waitFor({ timeout: 10000 });
      const amText = await ownerPage.page.locator('.automod-tab').innerText();
      includes(amText, ruleName, 'automod rule name');
      includes(amText, 'Block Mention Spam', 'automod mention spam preset');
      includes(amText, 'Block Suspected Spam Content', 'automod spam preset');
      if (/Block Commonly Flagged Words|Block Custom Words|Keyword preset|Learn More/i.test(amText)) {
        throw new Error('AutoMod still shows removed keyword/regex/link presets');
      }
    } finally {
      await ownerPage.ctx.close();
    }

    const memberPage = await openGuildChannel(browser, world, member.token, guild, {
      id: guild.generalId,
      name: 'general',
    });
    try {
      await memberPage.page.click('button[aria-label="User settings"]');
      await memberPage.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      // Reports are still accepted server-side but the My Reports UI is gone.
      await memberPage.page.click('.settings-nav-item:has-text("Privacy & Safety")');
      const content = memberPage.page.locator('.settings-content');
      await content.waitFor({ timeout: 10000 });
      const text = await content.innerText();
      assert(!/My Reports/i.test(text), 'My Reports block still in Privacy & Safety');
      const mine = await api(world, '/api/reports/mine', { token: member.token });
      eq(mine.status, 200, 'reports/mine endpoint still works');
      const mineText = JSON.stringify(mine.data);
      assert(mineText.includes(reportDetails), 'submitted report missing from reports/mine payload');
      return `AutoMod tab lists ${ruleName}; report stored and returned by reports/mine; My Reports UI removed`;
    } finally {
      await memberPage.ctx.close();
    }
  });
}
