import { assert, eq, includes } from '../lib/harness.mjs';
import {
  api,
  fillRegisterAndVerify,
  meViaApi,
  messageRow,
  newPage,
  sendMessage,
  waitForChannelHeader,
  waitForMessage,
  waitForNoGuild,
} from '../lib/helpers.mjs';

export default async function guildInviteSuite({ world, browser, t }) {
  const a = await newPage(browser, { token: world.tokens.A });
  let b = null;

  try {
    await a.page.goto(`${world.web}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForNoGuild(a.page, 20000);

    await t.check('A creates server via UI and lands in #general', async () => {
      await a.page.click('.no-guild button:has-text("Create a server")');
      await a.page.click('[data-testid="create-server-own"]');
      await a.page.waitForSelector('#server-name', { timeout: 10000 });
      await a.page.fill('#server-name', world.guild.name);
      await a.page.click('.modal-actions button[type="submit"]');
      await a.page.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 20000 });
      await waitForChannelHeader(a.page, 'general', 15000);
      const m = new URL(a.page.url()).pathname.match(/^\/channels\/(\d+)\/(\d+)$/);
      assert(m, `unexpected channel URL ${a.page.url()}`);
      world.guild.id = m[1];
      world.guild.channelId = m[2];
      eq(await a.page.locator('.sidebar-guild-name').innerText(), world.guild.name, 'sidebar guild name');
      assert((await a.page.locator('.rail-guild').count()) >= 1, 'guild rail tile missing');
      return `guild ${world.guild.id} channel #general ${world.guild.channelId}`;
    });

    await t.check('A creates a second channel via UI', async () => {
      await a.page.click('button[aria-label="Create channel"]');
      await a.page.waitForSelector('.add-channel-menu', { timeout: 8000 });
      await a.page.locator('.add-channel-menu .guild-menu-item', { hasText: 'Create Channel' }).click();
      await a.page.waitForSelector('#channel-name', { timeout: 10000 });
      await a.page.fill('#channel-name', world.guild.secondChannelName);
      await a.page.click('.modal-actions button[type="submit"]');
      await waitForChannelHeader(a.page, world.guild.secondChannelName, 15000);
      await a.page.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 10000 });
      const m = new URL(a.page.url()).pathname.match(/^\/channels\/(\d+)\/(\d+)$/);
      assert(m, `unexpected URL after channel create: ${a.page.url()}`);
      eq(m[1], world.guild.id, 'guild id in URL');
      world.guild.secondChannelId = m[2];
      assert(
        (await a.page.locator('.channel-row', { hasText: world.guild.secondChannelName }).count()) === 1,
        'new channel row missing in sidebar'
      );
      // Return to #general so later checks run in the original channel.
      await a.page.click('.channel-row:has-text("general")');
      await waitForChannelHeader(a.page, 'general', 10000);
      await a.page.waitForURL(
        (u) => u.pathname === `/channels/${world.guild.id}/${world.guild.channelId}`,
        { timeout: 10000 }
      );
      return `#${world.guild.secondChannelName} (${world.guild.secondChannelId}) created; back in #general`;
    });

    await t.check('channel rename capability', async () => {
      const renameControls = await a.page
        .locator('button, .guild-menu-item')
        .filter({ hasText: /rename/i })
        .count();
      const ariaRename = await a.page.locator('[aria-label*="ename" i]').count();
      if (renameControls === 0 && ariaRename === 0) {
        return {
          skip: true,
          detail: 'M0 has no channel rename UI/API (no Rename control found) — availability check required by spec',
        };
      }
      return `${renameControls + ariaRename} rename control(s) found but rename flow not automated in M0 suite`;
    });

    await t.check('A posts a message that becomes join history', async () => {
      world.messages.a1 = `qa-history-${world.tag}`;
      await sendMessage(a.page, world.messages.a1);
      await waitForMessage(a.page, world.messages.a1, 10000);
      return world.messages.a1;
    });

    await t.check('A creates invite via UI (8-char code + invite URL)', async () => {
      await a.page.click('button[aria-label="Server menu"]');
      await a.page.click('.guild-menu-item:has-text("Invite to Server")');
      await a.page.waitForSelector('#invite-code', { timeout: 10000 });
      const code = (await a.page.locator('#invite-code').innerText()).trim();
      const url = await a.page.locator('#invite-url').inputValue();
      assert(/^[A-Za-z0-9]{8}$/.test(code), `invite code format: ${code}`);
      eq(url, `${world.web}/invite/${code}`, 'invite URL');
      world.guild.inviteCode = code;
      world.guild.inviteUrl = url;
      await a.page.click('.modal-close');
      await a.page.waitForSelector('#invite-code', { state: 'detached', timeout: 5000 });
      return `code ${code}, url ${url}`;
    });

    await t.check('XSS display-name member rendered inert in A member list', async () => {
      await a.page.waitForSelector('.member-row', { timeout: 10000 });
      const wsDeadline = Date.now() + 10000;
      while (!a.errors.ws.some((u) => u.includes('/ws?token=')) && Date.now() < wsDeadline) {
        await a.page.waitForTimeout(100);
      }
      await a.page.waitForTimeout(400);
      const res = await api(world, `/api/invites/${world.guild.inviteCode}`, {
        method: 'POST',
        token: world.tokens.X,
        body: {},
      });
      eq(res.status, 200, 'X invite join HTTP status');
      eq(res.data.id, world.guild.id, 'X joined guild id');
      await a.page.waitForFunction(
        (name) => {
          const rows = [...document.querySelectorAll('.member-row')];
          return rows.some((r) => (r.textContent || '').includes(name));
        },
        world.X.displayName,
        { timeout: 12000 }
      );
      const row = a.page.locator('.member-row', { hasText: world.X.displayName });
      eq(await row.count(), 1, 'X member row count');
      const name = (await row.locator('.member-name').innerText()).trim();
      eq(name, world.X.displayName, 'member name text');
      eq(await a.page.locator('.members img').count(), 0, 'injected <img> count in member list');
      eq(
        await a.page.evaluate(
          () => document.querySelectorAll('.members [onerror], .members [onload], .members script').length
        ),
        0,
        'injected event-handler/script nodes in member list'
      );
      eq(await a.page.evaluate(() => window.__xss), undefined, 'window.__xss');
      eq(a.errors.dialogs.length, 0, 'dialog count');
      return 'payload shown literally, no img/script/event nodes, no dialog';
    });

    // ---- second user joins through the invite link ------------------------
    b = await newPage(browser);
    const pageB = b.page;

    await t.check('B opens invite link logged out → /login with invite notice', async () => {
      await pageB.goto(world.guild.inviteUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await pageB.waitForSelector('.auth-card', { timeout: 20000 });
      eq(new URL(pageB.url()).pathname, '/login', 'redirected path');
      await pageB.waitForSelector('.auth-notice', { timeout: 5000 });
      const notice = (await pageB.locator('.auth-notice').innerText()).trim();
      includes(notice, world.guild.inviteCode, 'invite notice');
      return notice.slice(0, 120);
    });

    await t.check('B registers via invite link and auto-joins server', async () => {
      await pageB.click('.auth-switch a');
      await pageB.waitForSelector('#email', { timeout: 10000 });
      await fillRegisterAndVerify(pageB, world, world.B);
      await pageB.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 25000 });
      await waitForChannelHeader(pageB, 'general', 15000);
      const m = new URL(pageB.url()).pathname.match(/^\/channels\/(\d+)\/(\d+)$/);
      assert(m, `unexpected URL after invite join: ${pageB.url()}`);
      eq(m[1], world.guild.id, 'guild id in B URL');
      eq(m[2], world.guild.channelId, 'channel id in B URL');
      const token = await pageB.evaluate(() => localStorage.getItem('parallax_token') || '');
      assert(token.length > 20, 'B token not stored');
      world.tokens.B = token;
      world.users.B = await meViaApi(world, token);
      return `B ${world.B.username} joined guild ${m[1]} in #general`;
    });

    await t.check('B sees A message history after joining', async () => {
      await waitForMessage(pageB, world.messages.a1, 15000);
      const count = await pageB.locator('.msg-content', { hasText: world.messages.a1 }).count();
      eq(count, 1, 'history message count');
      return world.messages.a1;
    });

    await t.check('member list shows A and B on B page', async () => {
      const rowA = pageB.locator('.member-row', { hasText: world.users.A.displayName });
      const rowB = pageB.locator('.member-row', { hasText: world.users.B.displayName });
      eq(await rowA.count(), 1, 'A member row count');
      eq(await rowB.count(), 1, 'B member row count');
      const names = await pageB.locator('.member-row .member-name').allInnerTexts();
      includes(names.join(' | '), world.users.A.displayName, 'member names');
      includes(names.join(' | '), world.users.B.displayName, 'member names');
      return `total rows ${await pageB.locator('.member-row').count()}; A and B listed`;
    });

    await t.check('A member list updates to show B (realtime GUILD_MEMBER_ADD)', async () => {
      await a.page.waitForFunction(
        (name) => {
          const rows = [...document.querySelectorAll('.member-row')];
          return rows.some((r) => (r.textContent || '').includes(name));
        },
        world.users.B.displayName,
        { timeout: 12000 }
      );
      eq(
        await a.page.locator('.member-row', { hasText: world.users.B.displayName }).count(),
        1,
        'B row count on A page'
      );
      return world.users.B.displayName;
    });

    await t.check('B refresh keeps session, channel and history', async () => {
      await pageB.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForChannelHeader(pageB, 'general', 20000);
      await waitForMessage(pageB, world.messages.a1, 15000);
      const token = await pageB.evaluate(() => localStorage.getItem('parallax_token') || '');
      eq(token, world.tokens.B, 'token after reload');
      return `reloaded ${new URL(pageB.url()).pathname} with history intact`;
    });

    await t.check('signed-in B visiting /login redirects to first channel', async () => {
      await pageB.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await pageB.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 20000 });
      await waitForChannelHeader(pageB, 'general', 15000);
      await waitForMessage(pageB, world.messages.a1, 10000);
      const path = new URL(pageB.url()).pathname;
      eq(path, `/channels/${world.guild.id}/${world.guild.channelId}`, 'redirect target');
      return `redirected to ${path}`;
    });

    await t.check('no page errors during guild/invite flow', async () => {
      const listA = [...a.errors.page, ...a.errors.console];
      const listB = [...b.errors.page, ...b.errors.console];
      assert(listA.length === 0, `A errors: ${listA.slice(0, 2).join(' | ')}`);
      assert(listB.length === 0, `B errors: ${listB.slice(0, 2).join(' | ')}`);
      return '0 page errors (A + B)';
    });
  } finally {
    await a.ctx.close();
    if (b) await b.ctx.close();
  }
}
