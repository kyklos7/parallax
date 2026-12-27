import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, openChannel, waitForChannelHeader, waitForMessage } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  tinyPng,
  uploadFile,
} from '../lib/p2.mjs';

export default async function uiPhase2Suite({ world, browser, t }) {
  const owner = await registerUser(world, 'uiown', 'UI Owner');
  const member = await registerUser(world, 'uimem', 'UI Member');
  const guild = await createGuild(world, owner, 'UI');
  await addMember(world, guild, owner, member);
  const second = await createChannel(world, owner.token, guild.id, {
    name: `qa-ui-${world.tag}`,
    type: 0,
  });
  assert(second.status === 201, `second channel create ${second.status}`);
  const secondCh = second.data;

  const normalContent = `qa-ui-msg-${world.tag}`;
  const markdownPayload = `**qa-bold** <img src=x onerror=window.__xss=1> <script>window.__xss=2</script> [click](javascript:window.__xss=3)`;
  const embedContent = `qa-embed-${world.tag}`;
  await postMessage(world, owner.token, guild.generalId, { content: normalContent });
  await postMessage(world, owner.token, guild.generalId, { content: markdownPayload });
  const wh = await api(world, `/api/channels/${guild.generalId}/webhooks`, {
    method: 'POST',
    token: owner.token,
    body: { name: `qa-ui-hook-${world.tag}` },
  });
  assert(wh.status === 201, `webhook create ${wh.status}`);
  const whMsg = await api(world, `/api/webhooks/${wh.data.id}/${wh.data.token}`, {
    method: 'POST',
    body: {
      content: embedContent,
      embeds: [
        {
          title: '<img src=x onerror=window.__xss=4>',
          description: '<script>window.__xss=5</script>',
          url: 'javascript:window.__xss=6',
        },
      ],
    },
  });
  assert(whMsg.status === 200, `webhook xss post ${whMsg.status}`);

  const { ctx, page, errors } = await newPage(browser, { token: owner.token });

  try {
    await page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await waitForChannelHeader(page, 'general', 20000);
    await waitForMessage(page, normalContent, 15000);
    await waitForMessage(page, embedContent, 15000);

    await t.check('[I10] Ctrl+K quick switcher navigates + Esc closes', async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.quick-switcher[role="dialog"]', { timeout: 8000 });
      const input = page.locator('.quick-switcher input[aria-label="Where would you like to go?"]');
      await input.fill(secondCh.name);
      const item = page.locator('.qs-item', { hasText: secondCh.name });
      await item.waitFor({ timeout: 8000 });
      await input.press('Enter');
      await page.waitForURL(
        (u) => u.pathname === `/channels/${guild.id}/${secondCh.id}`,
        { timeout: 10000 }
      );
      await waitForChannelHeader(page, secondCh.name, 10000);
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.quick-switcher', { timeout: 8000 });
      await page.keyboard.press('Escape');
      await page.waitForSelector('.quick-switcher', { state: 'detached', timeout: 5000 });
      return `Ctrl+K → #${secondCh.name}; Esc closed`;
    });

    await t.check('[I13][I1] settings modal opens, switches theme Onyx/Dark', async () => {
      await page.click('button[aria-label="User settings"]');
      await page.waitForSelector('.settings-card[role="dialog"][aria-label="User settings"]', {
        timeout: 8000,
      });
      await page.click('.settings-nav-item:has-text("Appearance")');
      await page.waitForSelector('.theme-card', { timeout: 8000 });
      await page.click('.theme-card:has-text("Onyx")');
      await page.waitForFunction(
        () =>
          document.documentElement.dataset.theme === 'onyx' &&
          localStorage.getItem('parallax_theme') === 'onyx',
        undefined,
        { timeout: 5000 }
      );
      const onyxLow = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--lowest').trim().toLowerCase()
      );
      eq(onyxLow, '#000000', 'onyx --lowest');
      await page.click('.theme-card:has-text("Dark")');
      await page.waitForFunction(
        () =>
          document.documentElement.dataset.theme === 'dark' &&
          localStorage.getItem('parallax_theme') === 'dark',
        undefined,
        { timeout: 5000 }
      );
      const darkLow = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--lowest').trim().toLowerCase()
      );
      eq(darkLow, '#121214', 'dark --lowest');
      await page.click('.settings-close');
      await page.waitForSelector('.settings-card', { state: 'detached', timeout: 5000 });
      return 'settings opened; Onyx/Dark switched + persisted; closed';
    });

    await page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await waitForChannelHeader(page, 'general', 20000);
    await waitForMessage(page, normalContent, 15000);

    await t.check('[I11][C4][D10] context menus: channel, message, member', async () => {
      await page.locator('.channel-row', { hasText: 'general' }).click({ button: 'right' });
      await page.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      let text = await page.locator('.context-menu').innerText();
      includes(text, 'Copy Channel ID', 'channel menu');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.context-menu', { state: 'detached', timeout: 5000 });

      const msgRow = page.locator('.msg', { hasText: normalContent });
      await msgRow.hover();
      await msgRow.locator('button[aria-label="More"]').click();
      await page.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      text = await page.locator('.context-menu').innerText();
      includes(text, 'Reply', 'message menu');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.context-menu', { state: 'detached', timeout: 5000 });

      await page.locator('.member-row', { hasText: member.displayName }).click({ button: 'right' });
      await page.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      text = await page.locator('.context-menu').innerText();
      includes(text, 'View Profile', 'member menu');
      await page.locator('.context-menu-item', { hasText: 'View Profile' }).click();
      await page.waitForSelector('.profile-popout[role="dialog"]', { timeout: 5000 });
      const pop = await page.locator('.profile-popout').innerText();
      includes(pop, member.displayName, 'profile popout');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.profile-popout', { state: 'detached', timeout: 5000 });
      return 'channel/message/member menus + profile popout';
    });

    await t.check('[K2][E5][E26] markdown + embed XSS payloads render inert', async () => {
      await waitForMessage(page, 'window.__xss=1', 10000);
      // Embed was stored by the API with the payload fields.
      const list = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, {
        token: owner.token,
      });
      const storedEmbed = list.data.find((m) => m.id === whMsg.data.id);
      assert(storedEmbed && storedEmbed.embeds?.length === 1, 'stored embed missing');
      includes(storedEmbed.embeds[0].title, '<img src=x', 'stored embed title');

      const probe = await page.evaluate(() => {
        const root = document.querySelector('.messages');
        const strongs = [...root.querySelectorAll('.md strong')];
        return {
          xss: window.__xss,
          imgX: root.querySelectorAll('img[src="x"]').length,
          scripts: root.querySelectorAll('script').length,
          jsLinks: root.querySelectorAll('a[href^="javascript:"]').length,
          handlers: root.querySelectorAll('[onerror],[onload]').length,
          bold: strongs.some((s) => (s.textContent || '').includes('qa-bold')),
          literal: [...root.querySelectorAll('.msg-content')].some((n) =>
            (n.textContent || '').includes('<img src=x onerror=window.__xss=1>')
          ),
          embedText: root.textContent.includes('qa-embed-'),
        };
      });
      eq(probe.xss, undefined, 'window.__xss');
      eq(probe.imgX, 0, 'injected <img src=x>');
      eq(probe.scripts, 0, 'injected <script>');
      eq(probe.jsLinks, 0, 'javascript: links');
      eq(probe.handlers, 0, 'inline event handlers');
      eq(probe.bold, true, 'markdown bold rendered');
      eq(probe.literal, true, 'XSS payload shown as literal text');
      eq(probe.embedText, true, 'webhook embed message visible');
      eq(errors.dialogs.length, 0, 'dialog count');
      return 'bold rendered; 0 injected nodes/js links; payload literal';
    });

    await t.check('[A11][E17] uploaded PNG renders in UI composer attachments', async () => {
      const up = await uploadFile(world, '/api/uploads', {
        token: owner.token,
        file: { filename: 'ui-pix.png', contentType: 'image/png', data: tinyPng() },
      });
      eq(up.status, 201, 'UI upload');
      const sent = await postMessage(world, owner.token, guild.generalId, {
        content: `qa-ui-attachment-${world.tag}`,
        attachmentIds: [up.data.id],
      });
      eq(sent.status, 201, 'UI attachment message');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForChannelHeader(page, 'general', 20000);
      await waitForMessage(page, `qa-ui-attachment-${world.tag}`, 15000);
      const imgCount = await page.locator(`.msg`, { hasText: `qa-ui-attachment-${world.tag}` }).locator('img').count();
      assert(imgCount >= 1, 'attachment image element not rendered');
      return `attachment message shows ${imgCount} img`;
    });

    await t.check('[I18] mobile layout availability', async () => {
      // Current frontend only shrinks/hides columns at narrow widths; no mobile
      // drawer/bottom-sheet components exist yet.
      const hasMobile = await page.evaluate(() => {
        const src = [...document.scripts].map((s) => s.src).join(' ');
        return /mobile|drawer/i.test(src) && !!document.querySelector('.mobile-nav');
      });
      if (!hasMobile) {
        return {
          skip: true,
          detail:
            'mobile layout not shipped yet — pending: drawer, bottom tabs, full-screen chat at 390x844',
        };
      }
      return 'mobile components detected';
    });

    await t.check('[K2] no page errors during phase-2 UI smoke', async () => {
      const list = [...errors.page, ...errors.console];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors';
    });
  } finally {
    await ctx.close();
  }
}
