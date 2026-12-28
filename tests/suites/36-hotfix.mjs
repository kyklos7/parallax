import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import { addMember, createGuild, registerUser, uploadFile, tinyPng } from '../lib/p2.mjs';

async function openGuild(browser, world, token, guild, channelId) {
  const p = await newPage(browser, { token });
  await p.page.goto(`${world.web}/channels/${guild.id}/${channelId || guild.generalId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
  await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
  return p;
}

async function send(page, text) {
  const ta = page.locator('textarea[aria-label^="Message #"]').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

export default async function hotfixSuite({ world, browser, t }) {
  await t.check('[HF] server rail guild icon resolves through API origin and loads', async () => {
    const owner = await registerUser(world, 'hf_icon', 'HF Icon');
    const up = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      file: { filename: 'icon.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(up.status, 201, 'icon upload');
    const guild = await createGuild(world, owner, 'HF Icon');
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { icon: up.data.url },
    });
    eq(patch.status, 200, 'patch guild icon');
    const p = await openGuild(browser, world, owner.token, guild);
    try {
      await p.page.waitForSelector('.rail-guild img', { timeout: 8000 });
      const info = await p.page.evaluate(() => {
        const el = document.querySelector('.rail-guild img');
        return { src: el.getAttribute('src'), nw: el.naturalWidth, complete: el.complete };
      });
      assert(info.src.startsWith(`${world.api}/uploads/`), `rail icon src not API-origin: ${info.src}`);
      await p.page.waitForFunction(() => {
        const el = document.querySelector('.rail-guild img');
        return el && el.complete && el.naturalWidth > 0;
      }, { timeout: 8000 });
      return `rail icon src ${info.src}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[HF] message after a system line gets a fresh author header (no wrong compact group)', async () => {
    const owner = await registerUser(world, 'hf_join_o', 'HF Join Owner');
    const joiner = await registerUser(world, 'hf_join_j', 'HF Joiner');
    const guild = await createGuild(world, owner, 'HF Group');
    await addMember(world, guild, owner, joiner);
    const p = await openGuild(browser, world, owner.token, guild);
    try {
      await p.page.waitForSelector('.msg-system', { timeout: 12000 });
      const text = `hf-after-system-${world.tag}`;
      await send(p.page, text);
      const row = p.page.locator('.msg', { hasText: text }).first();
      await row.waitFor({ timeout: 12000 });
      assert(
        (await row.locator('.msg-author').count()) > 0,
        'real message after system line rendered compact (no .msg-author)'
      );
      assert((await row.locator('.avatar').count()) > 0, 'message after system line has no avatar');
      // And the next message by the same author within 7min stays compact.
      const text2 = `hf-same-author-${world.tag}`;
      await send(p.page, text2);
      const row2 = p.page.locator('.msg', { hasText: text2 }).first();
      await row2.waitFor({ timeout: 12000 });
      eq(await row2.locator('.msg-author').count(), 0, 'same-author follow-up should stay compact');
      return 'fresh header after system line; follow-up compact';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[HF] GET /api/stickers/builtin returns 16 seeded rows (auth required)', async () => {
    const u = await registerUser(world, 'hf_stk', 'HF Stickers');
    const unauth = await api(world, '/api/stickers/builtin');
    eq(unauth.status, 401, 'builtin stickers requires auth');
    const res = await api(world, '/api/stickers/builtin', { token: u.token });
    eq(res.status, 200, 'builtin stickers status');
    const list = Array.isArray(res.data) ? res.data : res.data?.stickers || [];
    eq(list.length, 16, 'builtin sticker count');
    return `${list.length} builtin stickers`;
  });

  await t.check('[HF] server dropdown matches Discord structure + submenus', async () => {
    const owner = await registerUser(world, 'hf_menu', 'HF Menu');
    const guild = await createGuild(world, owner, 'HF Menu');
    const p = await openGuild(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.waitForSelector('.guild-menu', { timeout: 5000 });
      const top = await p.page.evaluate(() =>
        [...document.querySelectorAll('.guild-menu > .guild-menu-list > *')].map((e) =>
          e.classList.contains('guild-menu-divider') ? '---' : e.querySelector('.guild-menu-text')?.textContent?.trim()
        )
      );
      eq(
        JSON.stringify(top),
        JSON.stringify([
          'Mark As Read',
          '---',
          'Invite to Server',
          '---',
          'Mute Server',
          'Notification Settings',
          'Hide Muted Channels',
          '---',
          'Server Settings',
          'Privacy Settings',
          'Edit Per-server Profile',
          '---',
          'Create Event',
          '---',
          'Move to...',
          '---',
          'Report Server',
          'Delete Server',
          '---',
          'Copy Server Info',
        ]),
        'top-level menu order'
      );
      eq(await p.page.locator('.guild-menu-item', { hasText: 'Invite to Server' }).count(), 1, 'Invite item');
      eq(
        await p.page.locator('.guild-menu-item', { hasText: 'Notification Settings' }).locator('.guild-menu-subtext').innerText(),
        'All Messages',
        'notification side text'
      );
      const checkPos = await p.page.evaluate(() => {
        const btn = [...document.querySelectorAll('.guild-menu-item')].find((b) =>
          (b.textContent || '').includes('Hide Muted Channels')
        );
        const box = btn.querySelector('.guild-menu-check-box');
        return box ? box.getBoundingClientRect().left - btn.getBoundingClientRect().left : -1;
      });
      assert(checkPos > 150, `hide-muted checkbox is not on the right: offset ${checkPos}`);
      const submenu = async (label) => {
        const item = p.page.locator('.guild-menu-item', { hasText: label }).first();
        await item.hover();
        await p.page.waitForTimeout(350);
        return p.page.evaluate(() =>
          [...document.querySelectorAll('.guild-menu-submenu')].slice(-1)[0].innerText.split('\n').map((s) => s.trim()).filter(Boolean)
        );
      };
      const mute = await submenu('Mute Server');
      eq(
        JSON.stringify(mute),
        JSON.stringify([
          'For 15 Minutes',
          'For 1 Hour',
          'For 3 Hours',
          'For 8 Hours',
          'For 24 Hours',
          'Until I turn it back on',
        ]),
        'Mute Server submenu'
      );
      const ss = await submenu('Server Settings');
      eq(
        JSON.stringify(ss),
        JSON.stringify([
          'Server Profile',
          'Engagement',
          'Boost Perks',
          'Emoji',
          'Stickers',
          'Soundboard',
          'App Directory ↗',
        ]),
        'Server Settings submenu'
      );
      const mv = await submenu('Move to...');
      eq(JSON.stringify(mv), JSON.stringify(['Folder', 'First in List', 'Last in List']), 'Move to submenu');
      const cp = await submenu('Copy Server Info');
      eq(
        JSON.stringify(cp),
        JSON.stringify(['Copy Server ID', 'Copy Server Icon Image Link']),
        'Copy Server Info submenu'
      );
      // Opening a specific settings section from the Server Settings submenu.
      await p.page.locator('.guild-menu-item', { hasText: 'Server Settings' }).first().hover();
      await p.page.waitForTimeout(300);
      await p.page.locator('.guild-menu-submenu .guild-menu-item', { hasText: 'Stickers' }).click();
      await p.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 8000 });
      const active = await p.page
        .locator('.settings-nav-item.active, .settings-nav-item[aria-current="page"]')
        .first()
        .innerText()
        .catch(() => '');
      includes(active.toLowerCase(), 'sticker', 'server settings submenu opens Stickers section');
      return 'menu order, submenus, side text, right-side checkbox, section deep link';
    } finally {
      await p.ctx.close();
    }
  });
}
