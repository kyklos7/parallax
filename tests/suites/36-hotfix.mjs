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
          'Invite to Server',
          'Server Settings',
          'Create Channel',
          'Create Category',
          'Create Event',
          'App Directory',
          '---',
          'Notification Settings',
          'Privacy Settings',
          '---',
          'Hide Muted Channels',
          '---',
          'Copy Server Info',
          '---',
          'Move to...',
          '---',
          'Report Server',
          'Delete Server',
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
      const mv = await submenu('Move to...');
      eq(JSON.stringify(mv), JSON.stringify(['Folder', 'First in List', 'Last in List']), 'Move to submenu');
      const cp = await submenu('Copy Server Info');
      eq(
        JSON.stringify(cp),
        JSON.stringify(['Copy Server ID', 'Copy Server Icon Image Link']),
        'Copy Server Info submenu'
      );
      // Server Settings now opens the settings modal directly (no submenu).
      await p.page.locator('.guild-menu-item', { hasText: 'Server Settings' }).first().click();
      await p.page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 8000 });
      const active = await p.page
        .locator('.settings-nav-item.active, .settings-nav-item[aria-current="page"]')
        .first()
        .innerText()
        .catch(() => '');
      includes(active.toLowerCase(), 'profile', 'server settings opens Server Profile');
      return 'menu order, Copy Server Info submenu, side text, right-side checkbox, settings opens';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[HF] submenu hover bridge keeps flyout open and keyboard opens/closes', async () => {
    const owner = await registerUser(world, 'hf_sub', 'HF Submenu');
    const guild = await createGuild(world, owner, 'HF Submenu');
    const p = await openGuild(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.waitForSelector('.guild-menu', { timeout: 5000 });
      const item = p.page.locator('.guild-menu-item', { hasText: 'Copy Server Info' }).first();
      await item.hover();
      await p.page.waitForSelector('.guild-menu-submenu', { timeout: 5000 });
      const ib = await item.boundingBox();
      const pb = await p.page.locator('.guild-menu-submenu-panel').first().boundingBox();
      const gap = pb.x - (ib.x + ib.width);
      assert(gap >= 0 && gap <= 1, `submenu bridge gap should be 0px, got ${gap}`);
      const child = p.page.locator('.guild-menu-submenu .guild-menu-item').first();
      const cb = await child.boundingBox();
      const sx = ib.x + ib.width - 8;
      const sy = ib.y + ib.height / 2;
      const ex = cb.x + 24;
      const ey = cb.y + cb.height / 2;
      for (let t = 0; t <= 12; t++) {
        await p.page.mouse.move(sx + (ex - sx) * (t / 12), sy + (ey - sy) * (t / 12));
        await p.page.waitForTimeout(15);
      }
      await p.page.waitForTimeout(150);
      eq(await p.page.locator('.guild-menu-submenu').count(), 1, 'submenu stays open while gliding into it');
      await child.click();
      await p.page.keyboard.press('Escape');
      await p.page.waitForTimeout(150);
      if (!(await p.page.locator('.guild-menu').count())) {
        await p.page.click('button[aria-label="Server menu"]');
        await p.page.waitForSelector('.guild-menu', { timeout: 5000 });
      }
      const mv = p.page.locator('.guild-menu-item', { hasText: 'Move to...' }).first();
      await mv.focus();
      await p.page.keyboard.press('ArrowRight');
      await p.page.waitForTimeout(200);
      eq(await p.page.locator('.guild-menu-submenu').count(), 1, 'ArrowRight opens submenu');
      includes(
        await p.page.evaluate(() => document.activeElement?.textContent || ''),
        'Folder',
        'focus moves into submenu'
      );
      await p.page.keyboard.press('ArrowRight');
      await p.page.waitForTimeout(200);
      eq(await p.page.locator('.guild-menu-submenu').count(), 2, 'nested submenu opens');
      await p.page.keyboard.press('Escape');
      await p.page.waitForTimeout(150);
      eq(await p.page.locator('.guild-menu-submenu').count(), 1, 'Escape closes only the nested submenu');
      return `zero-gap bridge (${gap}px), hover glide keeps submenu open, ArrowRight/Escape keyboard nav`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[HF] server menu Notification Settings opens guild modal, persists level, refreshes hint', async () => {
    const owner = await registerUser(world, 'hf_notif', 'HF Notif');
    const guild = await createGuild(world, owner, 'HF Notif');
    const p = await openGuild(browser, world, owner.token, guild);
    try {
      const errs = [];
      p.page.on('pageerror', (e) => errs.push(String(e)));
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.waitForSelector('.guild-menu', { timeout: 5000 });
      eq(
        await p.page.locator('.guild-menu-item', { hasText: 'Notification Settings' }).locator('.guild-menu-subtext').innerText(),
        'All Messages',
        'initial notification hint'
      );
      await p.page.locator('.guild-menu-item', { hasText: 'Notification Settings' }).click();
      const flyout = p.page.locator('.notif-flyout');
      await flyout.waitFor({ timeout: 5000 });
      await p.page.waitForTimeout(500);
      eq(await flyout.count(), 1, 'guild notification modal stays open after menu click');
      includes(await flyout.locator('.notif-flyout-sub').innerText(), guild.name, 'guild notification modal shows server name');
      eq(await flyout.locator('input[type=radio]').count(), 3, 'three notification levels');
      eq(errs.length, 0, `no page errors: ${errs[0] || ''}`);
      await flyout.locator('.notif-level', { hasText: 'Only @mentions' }).click();
      await p.page.waitForTimeout(700);
      const res = await api(world, '/api/users/@me/notification-settings', { token: owner.token });
      const g = (res.data?.guilds || []).find((x) => String(x.id) === String(guild.id));
      eq(g?.level, 'mentions', 'guild level persisted');
      await flyout.locator('.modal-close').click();
      await flyout.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      eq(await flyout.count(), 0, 'modal closes');
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.waitForSelector('.guild-menu', { timeout: 5000 });
      eq(
        await p.page.locator('.guild-menu-item', { hasText: 'Notification Settings' }).locator('.guild-menu-subtext').innerText(),
        'Only @mentions',
        'hint refreshed after save'
      );
      await p.page.locator('.guild-menu-item', { hasText: 'Notification Settings' }).click();
      await flyout.waitFor({ timeout: 5000 });
      eq(
        await flyout.locator('input[type=radio]:checked').getAttribute('value'),
        'mentions',
        'reopening shows saved level'
      );
      // channel-scoped flyout still opens from the DM menu path helper
      await flyout.locator('.modal-close').click();
      await p.page.keyboard.press('Escape');
      return 'menu Notification Settings opens guild modal, Only @mentions persists, hint and reopen agree';
    } finally {
      await p.ctx.close();
    }
  });
}
