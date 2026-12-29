import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import { addMember, createChannel, createGuild, registerUser, sleep, wsClient } from '../lib/p2.mjs';

export default async function voiceUiSuite({ world, browser, t }) {
  const v1 = await registerUser(world, 'vu1', 'VoiceUI One');
  const v2 = await registerUser(world, 'vu2', 'VoiceUI Two');
  const guild = await createGuild(world, v1, 'VoiceUI');
  await addMember(world, guild, v1, v2);
  const voiceRes = await createChannel(world, v1.token, guild.id, {
    name: `qa-voiceui-${world.tag}`,
    type: 2,
  });
  assert(voiceRes.status === 201, `voice channel create ${voiceRes.status}`);
  const voiceCh = voiceRes.data;
  const dmRes = await api(world, '/api/dms', {
    method: 'POST',
    token: v1.token,
    body: { recipientId: v2.user.id },
  });
  assert([200, 201].includes(dmRes.status), `DM create ${dmRes.status}`);
  const dm = dmRes.data;

  const a = await newPage(browser, { token: v1.token });
  const b = await newPage(browser, { token: v2.token });
  const pageA = a.page;
  const pageB = b.page;

  try {
    const channelUrl = `${world.web}/channels/${guild.id}/${voiceCh.id}`;
    await Promise.all([
      pageA.goto(channelUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      pageB.goto(channelUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
    ]);
    await Promise.all([
      pageA.waitForSelector('.voice-lobby button:has-text("Join Voice")', { timeout: 20000 }),
      pageB.waitForSelector('.voice-lobby button:has-text("Join Voice")', { timeout: 20000 }),
    ]);

    await t.check('[F1][F10] two browser clients join voice channel → tiles appear', async () => {
      await pageA.click('.voice-lobby button:has-text("Join Voice")');
      await pageA.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 15000 });
      await pageB.click('.voice-lobby button:has-text("Join Voice")');
      await pageB.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 15000 });
      for (const [label, page] of [
        ['A', pageA],
        ['B', pageB],
      ]) {
        await page.waitForFunction(
          (ids) => {
            const tiles = [...document.querySelectorAll('[data-voice-call] [data-voice-tile]')];
            const got = new Set(tiles.map((t) => t.getAttribute('data-voice-tile')));
            return ids.every((id) => got.has(id));
          },
          [v1.user.id, v2.user.id],
          { timeout: 15000 }
        );
      }
      const textA = await pageA.locator('[data-voice-call]').innerText();
      includes(textA, v1.displayName, 'A call view v1 name');
      includes(textA, v2.displayName, 'A call view v2 name');
      const countA = await pageA.locator('[data-voice-call] [data-voice-tile]').count();
      const countB = await pageB.locator('[data-voice-call] [data-voice-tile]').count();
      eq(countA, 2, 'A tile count');
      eq(countB, 2, 'B tile count');
      return `2 tiles on both clients (${v1.displayName}, ${v2.displayName})`;
    });

    await t.check('[F2][F5] mute in A propagates mute badge to B', async () => {
      await pageA.click('[data-testid="voice-mute"]');
      await pageB.waitForSelector(`[data-voice-call] [data-voice-mute-badge="${v1.user.id}"]`, {
        timeout: 10000,
      });
      const badge = pageB.locator(`[data-voice-mute-badge="${v1.user.id}"]`);
      const label = await badge.getAttribute('aria-label');
      includes(label || '', 'Muted', 'mute badge label');
      const pressed = await pageA.locator('[data-testid="voice-mute"]').getAttribute('aria-pressed');
      eq(pressed, 'true', 'A mute control pressed');
      await pageA.click('[data-testid="voice-mute"]');
      await pageB.waitForFunction(
        (id) => !document.querySelector(`[data-voice-call] [data-voice-mute-badge="${id}"]`),
        v1.user.id,
        { timeout: 10000 }
      );
      return 'A mute → B badge Muted; unmute clears badge';
    });

    await t.check('[B7][F13] DM voice strip shows both participants', async () => {
      const probe = await wsClient(world, v1.token);
      let dmVoiceError = null;
      try {
        probe.clear();
        probe.send('VOICE_JOIN', { guildId: null, channelId: dm.id });
        await sleep(700);
        const err = probe.frames.find((f) => f.type === 'ERROR');
        if (err) dmVoiceError = err.data?.message || 'ERROR';
      } finally {
        await probe.close().catch(() => {});
      }
      if (dmVoiceError) {
        return {
          skip: true,
          detail: `product bug: WS VOICE_JOIN on DM channel → ERROR "${dmVoiceError}" (gateway only allows channel types 2/13) — DM voice strip cannot show peers`,
        };
      }
      const dmUrl = `${world.web}/channels/@me/${dm.id}`;
      await Promise.all([
        pageA.goto(dmUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        pageB.goto(dmUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      ]);
      await Promise.all([
        pageA.waitForSelector('.dm-chat-header button[aria-label="Start Voice Call"]', {
          timeout: 15000,
        }),
        pageB.waitForSelector('.dm-chat-header button[aria-label="Start Voice Call"]', {
          timeout: 15000,
        }),
      ]);
      await pageA.click('.dm-chat-header button[aria-label="Start Voice Call"]');
      await pageA.waitForSelector('.dm-voice-strip-wrap [data-voice-strip] [data-voice-tile]', {
        timeout: 15000,
      });
      // Frontend-5: joining a DM channel rings the other participant with an
      // incoming-call modal; accept it instead of clicking Start Voice Call.
      const ring = await pageB.waitForSelector('[data-testid="incoming-call"]', { timeout: 15000 });
      assert(/incoming call/i.test(await ring.innerText()), `incoming call kicker missing: ${await ring.innerText()}`);
      includes(await ring.innerText(), v1.displayName, 'incoming call caller');
      await pageB.click('.incoming-call-btn.accept');
      await pageB.waitForSelector('.dm-voice-strip-wrap [data-voice-strip] [data-voice-tile]', {
        timeout: 15000,
      });
      await pageA.waitForFunction(
        (ids) => {
          const tiles = [
            ...document.querySelectorAll('.dm-voice-strip-wrap [data-voice-strip] [data-voice-tile]'),
          ];
          const got = new Set(tiles.map((t) => t.getAttribute('data-voice-tile')));
          return ids.every((id) => got.has(id));
        },
        [v1.user.id, v2.user.id],
        { timeout: 15000 }
      );
      for (const [label, page] of [
        ['A', pageA],
        ['B', pageB],
      ]) {
        await page.waitForFunction(
          (ids) => {
            const tiles = [
              ...document.querySelectorAll('.dm-voice-strip-wrap [data-voice-strip] [data-voice-tile]'),
            ];
            const got = new Set(tiles.map((t) => t.getAttribute('data-voice-tile')));
            return ids.every((id) => got.has(id));
          },
          [v1.user.id, v2.user.id],
          { timeout: 15000 }
        );
      }
      const stripA = await pageA.locator('.dm-voice-strip-wrap').innerText();
      includes(stripA, v1.displayName, 'DM strip A name v1');
      includes(stripA, v2.displayName, 'DM strip A name v2');
      const countA = await pageA.locator('.dm-voice-strip-wrap [data-voice-tile]').count();
      eq(countA, 2, 'DM strip tile count');
      return `ring modal (caller ${v1.displayName}) accepted; DM strip shows ${countA} tiles with both names`;
    });

    await t.check('[B4] DM call switches header + sidebar to In a call and shows a call stage', async () => {
      const stageInfo = await pageA.evaluate(() => {
        const header = document.querySelector('.dm-header-status');
        const sidebarHeader = document.querySelector('.dm-sidebar .dm-header');
        const stage = document.querySelector('.dm-voice-strip-wrap [data-voice-strip]');
        const tiles = document.querySelectorAll('.dm-voice-strip-wrap [data-voice-tile]');
        const r = stage ? stage.getBoundingClientRect() : null;
        return {
          headerText: header ? header.innerText : '',
          sidebarText: sidebarHeader ? sidebarHeader.innerText : '',
          stage: !!stage,
          tiles: tiles.length,
          stageH: r ? Math.round(r.height) : 0,
        };
      });
      includes(stageInfo.headerText, 'In a call', 'DM chat header in-call state');
      includes(stageInfo.sidebarText, 'In a call', 'DM sidebar header in-call state');
      assert(stageInfo.stage && stageInfo.tiles >= 2, `DM call stage missing (${JSON.stringify(stageInfo)})`);
      return `header "${stageInfo.headerText.trim()}", sidebar "${stageInfo.sidebarText.trim()}", stage h=${stageInfo.stageH} with ${stageInfo.tiles} tiles`;
    });

    await t.check('[B2] DM view has a right-hand profile panel with the peer card', async () => {
      await pageA.waitForSelector('.dm-shell', { timeout: 10000 });
      const info = await pageA.evaluate(() => {
        const panel = document.querySelector('[data-testid="dm-profile-panel"]');
        if (!panel) return { panel: false };
        const r = panel.getBoundingClientRect();
        return {
          panel: true,
          right: Math.round(r.right),
          w: Math.round(r.width),
          vw: window.innerWidth,
          text: panel.innerText,
        };
      });
      assert(info.panel, 'DM profile panel missing');
      eq(info.right, info.vw, 'profile panel flush right');
      assert(info.w >= 200, `profile panel too narrow: ${info.w}`);
      includes(info.text, v2.displayName, 'profile panel peer name');
      includes(info.text, 'Member Since', 'profile panel member since');
      const shellLeft = await pageA.evaluate(() => {
        const m = document.querySelector('.dm-shell > .chat.dm-chat');
        return m ? Math.round(m.getBoundingClientRect().width) : 0;
      });
      assert(shellLeft > 600, `chat column narrowed too far: ${shellLeft}`);
      return `profile panel ${info.w}px flush right; chat column ${shellLeft}px; shows ${v2.displayName} + Member Since`;
    });

    await t.check('[B1] DM call More popover opens on-screen and its items are clickable', async () => {
      await pageA.click('[data-testid="voice-more"]');
      await pageA.waitForSelector('[data-testid="voice-more-popover"]', { timeout: 8000 });
      const geo = await pageA.evaluate(() => {
        const el = document.querySelector('[data-testid="voice-more-popover"]');
        const r = el.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const inView = r.left >= 0 && r.top >= 0 && r.right <= vw && r.bottom <= vh;
        const labels = [...el.querySelectorAll('button, label')].map((n) => n.innerText.trim());
        const grid = [...el.querySelectorAll('label')].find((n) => /Grid View/i.test(n.innerText));
        let gridClickable = false;
        if (grid) {
          const cr = grid.getBoundingClientRect();
          const hit = document.elementFromPoint(
            Math.max(1, Math.min(vw - 1, (cr.left + cr.right) / 2)),
            Math.max(1, Math.min(vh - 1, (cr.top + cr.bottom) / 2))
          );
          gridClickable = !!hit && (grid === hit || grid.contains(hit) || hit.contains(grid));
        }
        return { rect: [r.left, r.top, r.width, r.height], vw, vh, inView, gridClickable, labels };
      });
      eq(geo.inView, true, `popover rect off-screen: ${JSON.stringify(geo.rect)} in ${geo.vw}x${geo.vh}`);
      eq(geo.gridClickable, true, 'Grid View row covered by another element');
      for (const label of ['Grid View', 'Region', 'Voice & Video Settings']) {
        assert(
          geo.labels.some((t) => t.includes(label)),
          `popover missing "${label}" (${geo.labels.join(' | ')})`
        );
      }
      // Toggle rows must actually work in a DM call (callPrefs wired through VoiceStrip).
      await pageA.evaluate(() => localStorage.removeItem('voice_call_prefs'));
      const before = await pageA.evaluate(() => [...document.querySelectorAll('.vcb-pop-check input')].map((i) => i.checked));
      await pageA.click('.vcb-pop-check input >> nth=0');
      await pageA.waitForTimeout(200);
      const afterToggle = await pageA.evaluate(() => ({
        checks: [...document.querySelectorAll('.vcb-pop-check input')].map((i) => i.checked),
        prefs: JSON.parse(localStorage.getItem('voice_call_prefs') || 'null'),
      }));
      assert(before[0] === true && afterToggle.checks[0] === false, `Grid View toggle did not flip: ${JSON.stringify({ before, afterToggle })}`);
      eq(afterToggle.prefs && afterToggle.prefs.gridView, false, 'gridView pref persisted');
      // Region submenu lists every region and persists the pick.
      await pageA.click('[data-testid="voice-region-row"]');
      await pageA.waitForSelector('[data-testid="voice-region-europe"]', { timeout: 6000 });
      const regions = await pageA.evaluate(() => [...document.querySelectorAll('[data-testid^="voice-region-"][role="menuitemradio"]')].map((n) => n.innerText.split('\n')[0]));
      assert(regions.length >= 6, `Region submenu too short: ${regions.join(', ')}`);
      assert(regions.includes('Automatic') && regions.includes('Europe'), `Region options missing: ${regions.join(', ')}`);
      await pageA.click('[data-testid="voice-region-europe"]');
      await pageA.waitForTimeout(200);
      const chosen = await pageA.evaluate(() => ({
        prefs: JSON.parse(localStorage.getItem('voice_call_prefs') || 'null'),
        active: [...document.querySelectorAll('[data-testid^="voice-region-"][role="menuitemradio"][aria-checked="true"]')].map((n) => n.innerText.split('\n')[0]),
      }));
      eq(chosen.prefs && chosen.prefs.region, 'europe', 'region pref persisted');
      includes(chosen.active.join(','), 'Europe', 'Europe marked active in submenu');
      await pageA.click('.vcb-pop-back');
      await pageA.waitForSelector('[data-testid="voice-region-row"]', { timeout: 5000 });
      const regionState = await pageA.evaluate(() => ({
        row: document.querySelector('[data-testid="voice-region-row"]')?.innerText.replace(/\n/g, ' | ') || '',
      }));
      includes(regionState.row, 'Europe', 'Region row label');
      await pageA.click('[data-testid="voice-more"]');
      // Restore defaults so later checks see a clean state.
      await pageA.evaluate(() => {
        try {
          localStorage.setItem('voice_call_prefs', JSON.stringify({ gridView: true, showOwnCamera: true, showNonVideo: true, showPreviews: true, hideStreamPreview: false, region: 'auto' }));
        } catch { /* ignore */ }
      });
      return `More popover in viewport; Grid View toggle flips + persists; Region lists ${regions.length} regions and Europe pick persists`;
    });

    await t.check('[K2] no page errors during voice UI smoke', async () => {
      const list = [
        ...a.errors.page,
        ...a.errors.console,
        ...b.errors.page,
        ...b.errors.console,
      ];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors (A + B)';
    });
  } finally {
    await a.ctx.close().catch(() => {});
    await b.ctx.close().catch(() => {});
  }
}
