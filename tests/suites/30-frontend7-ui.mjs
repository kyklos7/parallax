import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  sleep,
  tinyPng,
  wsClient,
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

async function openServerSettings(page, guildName) {
  await page.locator(`.rail-guild[title="${guildName}"]`).click({ button: 'right' });
  await page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
  await page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
}

async function waitToast(page, text, timeout = 15000) {
  await page.waitForSelector(`.toast:has-text("${text}")`, { timeout });
}

function componentPayload() {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 1, label: 'Click Me', custom_id: 'qa_btn' },
        { type: 2, style: 4, label: 'Danger', custom_id: 'qa_danger' },
      ],
    },
    {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'qa_sel',
          placeholder: 'Pick one',
          options: [
            { label: 'Alpha', value: 'alpha' },
            { label: 'Beta', value: 'beta' },
          ],
        },
      ],
    },
  ];
}

export default async function frontend7UiSuite({ world, browser, t }) {
  await t.check('[F7] /discover Join Server joins a discoverable guild and navigates into it', async () => {
    const owner = await registerUser(world, 'f7do', 'F7 Disc Owner');
    const joiner = await registerUser(world, 'f7dj', 'F7 Disc Joiner');
    const guild = await createGuild(world, owner, 'F7 Discovery');
    const description = `qa-f7-discovery-${world.tag}`;
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { discoverable: true, description, category: 'Community', tags: ['qa', world.tag] },
    });
    eq(patch.status, 200, 'make guild discoverable');

    const p = await newPage(browser, { token: joiner.token });
    try {
      await p.page.goto(`${world.web}/discover`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="discovery-page"]', { timeout: 20000 });
      await p.page.fill('input[aria-label="Search public servers"]', guild.name);
      await p.page.locator('.discover-search button[type="submit"]').click();
      const card = p.page.locator(`[data-testid="discover-card-${guild.id}"]`);
      await card.waitFor({ timeout: 10000 });
      await card.click();
      await p.page.waitForSelector('.discover-detail', { timeout: 10000 });
      const joinBtn = p.page.locator('.discover-detail .modal-actions button', { hasText: 'Join Server' });
      await joinBtn.waitFor({ timeout: 8000 });
      await joinBtn.click();
      await p.page.waitForURL((u) => u.pathname.startsWith(`/channels/${guild.id}`), { timeout: 15000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      const access = await api(world, `/api/guilds/${guild.id}`, { token: joiner.token });
      eq(access.status, 200, 'discover join membership');
      return `discover card → Join Server → navigated into ${guild.name} and joined`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] Server Settings → Server Profile uploads banner + splash and persists them', async () => {
    const owner = await registerUser(world, 'f7bo', 'F7 Brand Owner');
    const guild = await createGuild(world, owner, 'F7 Branding');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings(p.page, guild.name);
      // Discord-shaped server settings IA: banner/splash/icon live in the
      // Server Profile pane (Overview is trimmed to basic fields).
      await p.page.locator('.settings-nav-item', { hasText: 'Server Profile' }).click();
      await p.page.waitForSelector('[data-testid="gs-banner-preview"]', { timeout: 10000 });
      await p.page.locator('input[aria-label="Upload server banner"]').setInputFiles([
        { name: 'qa-banner.png', mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await waitToast(p.page, 'Server banner updated');
      const bannerBg = await p.page
        .locator('[data-testid="gs-banner-preview"]')
        .evaluate((el) => getComputedStyle(el).backgroundImage);
      includes(bannerBg, '/uploads/', 'banner preview background');
      let detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      assert(/^\/uploads\/.+\.png$/.test(detail.data.banner || ''), `stored banner ${detail.data.banner}`);

      await p.page.locator('input[aria-label="Upload server splash"]').setInputFiles([
        { name: 'qa-splash.png', mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await waitToast(p.page, 'Server splash updated');
      const splashBg = await p.page
        .locator('[data-testid="gs-splash-preview"]')
        .evaluate((el) => getComputedStyle(el).backgroundImage);
      includes(splashBg, '/uploads/', 'splash preview background');
      detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      assert(/^\/uploads\/.+\.png$/.test(detail.data.splash || ''), `stored splash ${detail.data.splash}`);
      return `banner ${detail.data.banner} + splash ${detail.data.splash} uploaded from Overview and persisted`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] server profile has no Traits section; only the Server Tag tab defines the tag', async () => {
    const owner = await registerUser(world, 'f7tr', 'F7 Traits Owner');
    const guild = await createGuild(world, owner, 'F7 Traits');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings(p.page, guild.name);
      await p.page.locator('.settings-nav-item', { hasText: 'Server Profile' }).click();
      await p.page.waitForSelector('[data-testid="server-profile-preview"]', { timeout: 10000 });
      const titles = await p.page.locator('.gs-profile-section-title').allInnerTexts();
      assert(!titles.some((t) => /trait/i.test(t)), `Traits section still present: ${JSON.stringify(titles)}`);
      assert(!/Add Trait/i.test(await p.page.locator('.settings-content').innerText()), 'Add Trait control still present');
      eq(await p.page.locator('[data-testid="gs-traits"]').count(), 0, 'gs-traits testid gone');
      eq(await p.page.locator('[data-testid="gs-trait-add"]').count(), 0, 'gs-trait-add gone');
      assert((await p.page.locator('.gs-trait-chip, .gs-trait, .gs-trait-picker').count()) === 0, 'trait chips/picker remain');

      // Server Tag is defined only in the Server Tag tab.
      await p.page.locator('.settings-nav-item', { hasText: 'Server Tag' }).click();
      await p.page.waitForSelector('#gs-tag-name', { timeout: 8000 });
      const tag = `q${world.tag}`.slice(0, 4);
      await p.page.fill('#gs-tag-name', tag);
      await p.page.locator('.gs-tag-pane button', { hasText: 'Save Changes' }).click();
      let tags = [];
      for (let i = 0; i < 20; i++) {
        const detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
        tags = detail.data.tags || [];
        if (tags[0] === tag.toLowerCase()) break;
        await sleep(250);
      }
      eq(tags.length, 1, `server tag tab should write only tags[0], got ${JSON.stringify(tags)}`);
      eq(tags[0], tag.toLowerCase(), 'saved tag');
      return `Traits section removed from Server Profile; tag tab writes only tags[0] (${JSON.stringify(tags)})`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] Server Games removed: no Games section in Server Profile; PATCH games ignored; guild payload has no games', async () => {
    const owner = await registerUser(world, 'f7gm', 'F7 Games Owner');
    const guild = await createGuild(world, owner, 'F7 Boardgame Night');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings(p.page, guild.name);
      await p.page.locator('.settings-nav-item', { hasText: 'Server Profile' }).click();
      await p.page.waitForSelector('[data-testid="server-profile-preview"]', { timeout: 10000 });
      const titles = await p.page.locator('.gs-profile-section-title').allInnerTexts();
      assert(!titles.some((t) => /^games$/i.test(t.trim())), `Games section still present: ${JSON.stringify(titles)}`);
      eq(await p.page.locator('.gs-game-chips, .gs-game-chip, .gs-game-input').count(), 0, 'game chip controls gone');
      eq(await p.page.locator('input[aria-label="Add a game"], input[placeholder*="Add a game"]').count(), 0, 'add-a-game input gone');
      const bodyText = await p.page.locator('.settings-content').innerText();
      assert(!/What games does your server play/i.test(bodyText), 'Games helper copy still present');
      // Server Splash must remain untouched.
      assert(titles.some((t) => /server splash/i.test(t)), `Server Splash section should stay: ${JSON.stringify(titles)}`);
    } finally {
      await p.ctx.close();
    }
    // PATCH games is ignored (no error, no effect, no games key in the payload).
    const before = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(before.status === 200, 'guild detail ok');
    assert(!('games' in before.data), `guild detail still exposes games: ${JSON.stringify(Object.keys(before.data))}`);
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { games: ['Minecraft', 'Chess'] },
    });
    assert(patch.status === 200 || patch.status === 400, `PATCH games should not 500 (got ${patch.status})`);
    const after = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(!('games' in after.data), `guild detail exposes games after PATCH: ${JSON.stringify(Object.keys(after.data))}`);
    const list = await api(world, '/api/guilds', { token: owner.token });
    if (list.status === 200) {
      const rows = Array.isArray(list.data) ? list.data : (list.data.guilds || []);
      const row = rows.find?.((g) => g.id === guild.id) || null;
      assert(!row || !('games' in row), 'guild list still exposes games');
    }
    return 'Server Profile has no Games section/chip controls, Server Splash intact; PATCH {games} ignored; guild payload has no games key';
  });

  await t.check('[F7] Profiles → Server Tags opt-in toggle persists (Adopt Server Tag / Unadopt)', async () => {
    const owner = await registerUser(world, 'f7tgo', 'F7 Tags Owner');
    const guild = await createGuild(world, owner, 'F7 Tags');
    const tag = `t${world.tag}`.slice(0, 6);
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { tags: [tag] },
    });
    eq(patch.status, 200, 'set server tag');
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.click('button[aria-label="User settings"]');
      await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.waitForSelector('[data-testid="server-tags-section"]', { timeout: 10000 });
      const row = p.page.locator(`[data-testid="server-tag-row-${guild.id}"]`);
      await row.waitFor({ timeout: 10000 });
      eq(await row.getAttribute('data-adopted'), 'false', 'tag row default not adopted');
      const btn = p.page.locator(`[data-testid="server-tag-adopt-${guild.id}"]`);
      includes((await btn.innerText()).trim(), 'Adopt Server Tag', 'adopt button label');
      await btn.click();
      await p.page.waitForFunction(
        (id) => document.querySelector(`[data-testid="server-tag-row-${id}"]`)?.getAttribute('data-adopted') === 'true',
        guild.id,
        { timeout: 10000 }
      );
      const detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      const me = detail.data.members.find((m) => m.user.id === owner.id);
      eq(me.tagAdopted, true, 'persisted tagAdopted after adopt');
      includes((await btn.innerText()).trim(), 'Unadopt', 'button label after adopt');
      await btn.click();
      await p.page.waitForFunction(
        (id) => document.querySelector(`[data-testid="server-tag-row-${id}"]`)?.getAttribute('data-adopted') === 'false',
        guild.id,
        { timeout: 10000 }
      );
      const detail2 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      eq(detail2.data.members.find((m) => m.user.id === owner.id).tagAdopted, false, 'persisted tagAdopted after unadopt');
      return `Server Tags section lists ${guild.name} with opt-in Adopt → Unadopt toggle; persists to tag_adopted`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] role editor is image-only icon, one preview strip with the real user name/avatar and role styling', async () => {
    const owner = await registerUser(world, 'f7ro', 'F7 Role Owner');
    const member = await registerUser(world, 'f7rm', 'F7 Role Member');
    const guild = await createGuild(world, owner, 'F7 Role Icon');
    await addMember(world, guild, owner, member);
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-icon-${world.tag}`, permissions: '0', style: 'holographic', color: 0xeb459e },
    });
    eq(roleRes.status, 201, 'role create');
    const role = roleRes.data;
    const assign = await api(
      world,
      `/api/guilds/${guild.id}/members/${member.id}/roles/${role.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assign.status, 200, 'assign icon role');

    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings(p.page, guild.name);
      await p.page.locator('.settings-nav-item', { hasText: 'Roles' }).click();
      const roleRow = p.page.locator('.gs-role-main', { hasText: role.name });
      await roleRow.waitFor({ timeout: 10000 });
      await roleRow.click();
      await p.page.waitForSelector('.gs-role-previews', { timeout: 8000 });
      eq(await p.page.locator('input[aria-label="Role icon emoji"]').count(), 0, 'no emoji/text role icon input');
      eq(await p.page.locator('.gs-role-icon-input').count(), 0, 'no emoji/text icon input element');
      eq(await p.page.locator('.gs-role-preview-strip').count(), 1, 'exactly one role preview strip');
      const prevName = await p.page.locator('.gs-role-preview-strip .rl-prev-name').innerText();
      includes(prevName, owner.displayName, 'preview shows the signed-in user name');
      assert(!prevName.includes(role.name), `preview must not show the role name as the member name: ${prevName}`);
      assert(await p.page.locator('.gs-role-preview-strip .avatar').count() >= 1, 'preview shows the real avatar');
      assert(await p.page.locator('.gs-role-preview-strip .role-style-holographic').count() >= 1, 'preview applies the role style');
      const memberRow = p.page.locator('.member-row', { hasText: member.displayName });
      await memberRow.waitFor({ timeout: 12000 });
      const styled = await memberRow.locator('.member-name.role-style-holographic').count();
      eq(styled, 1, 'member list applies sequential role style class');
      return `role editor: no emoji input, single preview with ${owner.displayName} + avatar + holographic styling; member list styled`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] invite flow: no temporary toggle or note, no channel selector, single Create Invite Link shows full URL + Copy', async () => {
    const owner = await registerUser(world, 'f7io', 'F7 Invite Owner');
    const guild = await createGuild(world, owner, 'F7 Invite Flow');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings(p.page, guild.name);
      await p.page.locator('.settings-nav-item', { hasText: 'Invites' }).click();
      await p.page.waitForSelector('.gs-invites-pane', { timeout: 10000 });
      eq(await p.page.locator('select[aria-label="Invite channel"]').count(), 0, 'no invite channel selector');
      eq(await p.page.locator('text=Temporary membership').count(), 0, 'no temporary membership toggle');
      eq(await p.page.locator('.gs-invites-pause').count(), 0, 'no Pause Invites control');
      await p.page.locator('.gs-invites-pane button', { hasText: 'Create Invite Link' }).first().click();
      await p.page.waitForSelector('[data-testid="invite-created-link"]', { timeout: 10000 });
      const link = await p.page.locator('[data-testid="invite-created-link"] input').inputValue();
      assert(/^https?:\/\/.+\/invite\/[A-Za-z0-9_-]+$/.test(link), `created link should be a full URL: ${link}`);
      await p.page.locator('[data-testid="invite-created-copy"]').click();
      await p.page.waitForFunction(
        () => (document.querySelector('[data-testid="invite-created-copy"]')?.innerText || '').includes('Copied'),
        { timeout: 5000 }
      );
      await p.page.locator('.settings-close').click();
      // Invite modal: no temporary checkbox; link lands on the server.
      await p.page.click('button[aria-label="Server menu"]');
      await p.page.locator('.guild-menu-item', { hasText: 'Invite to Server' }).click();
      await p.page.waitForSelector('.invite-modal', { timeout: 10000 });
      eq(await p.page.locator('.invite-temp-toggle').count(), 0, 'invite modal has no temporary toggle');
      const code = (await p.page.locator('#invite-code').innerText()).trim();
      const inv = await api(world, `/api/invites/${code}`);
      eq(inv.status, 200, 'invite exists');
      eq(inv.data.channelId, null, 'server-wide invite has no channel');
      const landing = await newPage(browser);
      try {
        await landing.page.goto(`${world.web}/invite/${code}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await landing.page.waitForSelector('input[type="password"]', { timeout: 15000 });
        const landingText = await landing.page.locator('body').innerText();
        assert(!/temporary/i.test(landingText), `invite path must not mention temporary membership: ${landingText.slice(0, 200)}`);
        includes(landingText, code, 'logged-out invite redirect keeps the invite code in the notice');
      } finally {
        await landing.ctx.close();
      }
      return `single Create Invite Link → full URL ${link} + Copied; no channel select/temporary/Pause; landing has no temp note`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] bot message components render; button + select clicks post component interactions and type-7 updates UI', async () => {
    const owner = await registerUser(world, 'f7co', 'F7 Comp Owner');
    const member = await registerUser(world, 'f7cm', 'F7 Comp Member');
    const guild = await createGuild(world, owner, 'F7 Components');
    await addMember(world, guild, owner, member);
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-f7app-${world.tag}`, description: 'F7 component app' },
    });
    eq(appRes.status, 201, 'create app');
    const app = appRes.data.app;
    const botToken = appRes.data.token;
    const cmdRes = await api(world, '/api/apps/@me/commands', {
      method: 'POST',
      auth: `Bot ${botToken}`,
      body: { name: `f7cmd${world.tag}`, description: 'F7 command' },
    });
    eq(cmdRes.status, 201, 'create command');
    const install = await api(world, `/api/apps/${app.id}/install`, {
      method: 'POST',
      token: owner.token,
      body: { guildId: guild.id, permissions: '0' },
    });
    eq(install.status, 201, 'install app in guild');

    const botWs = await wsClient(world, botToken);
    try {
      const interRes = await api(world, '/api/interactions', {
        method: 'POST',
        token: member.token,
        body: { commandId: cmdRes.data.id, guildId: guild.id, channelId: guild.generalId, options: {} },
      });
      eq(interRes.status, 201, 'invoke command');
      const evt = await botWs.waitFor(
        (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === interRes.data.id,
        { timeout: 8000, label: 'INTERACTION_CREATE(command)' }
      );
      const token = evt.data.token;
      const content = `qa-f7comp-${world.tag}`;
      const cb = await api(world, `/api/interactions/${interRes.data.id}/${token}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 4, data: { content, components: componentPayload() } },
      });
      eq(cb.status, 200, 'type-4 component message');
      const msgId = cb.data.message.id;
      assert(msgId, 'bot message id missing');

      const p = await openGuildChannel(browser, world, member.token, guild);
      try {
        const msgRow = p.page.locator(`.msg[data-message-id="${msgId}"]`);
        await msgRow.waitFor({ timeout: 12000 });
        includes(await msgRow.innerText(), content, 'bot message content rendered');
        const comps = msgRow.locator('[data-testid="message-components"]');
        await comps.waitFor({ timeout: 8000 });
        const btn = comps.locator('button[data-custom-id="qa_btn"]');
        await btn.waitFor({ timeout: 8000 });
        const sel = comps.locator('select[data-custom-id="qa_sel"]');
        await sel.waitFor({ timeout: 8000 });
        const options = await sel.locator('option').allInnerTexts();
        assert(options.includes('Alpha') && options.includes('Beta'), `select options ${options.join(',')}`);

        botWs.clear();
        await btn.click();
        const btnEvt = await botWs.waitFor(
          (f) => f.type === 'INTERACTION_CREATE' && f.data?.data?.custom_id === 'qa_btn',
          { timeout: 10000, label: 'INTERACTION_CREATE(button)' }
        );
        eq(btnEvt.data.type, 3, 'button component interaction type');
        const updatedContent = `qa-f7-button-${world.tag}`;
        const cb7 = await api(world, `/api/interactions/${btnEvt.data.id}/${btnEvt.data.token}/callback`, {
          method: 'POST',
          auth: `Bot ${botToken}`,
          body: { type: 7, data: { content: updatedContent, components: [componentPayload()[1]] } },
        });
        eq(cb7.status, 200, 'button type-7 update');
        await msgRow.locator('.msg-content', { hasText: updatedContent }).waitFor({ timeout: 12000 });
        await msgRow.locator('select[data-custom-id="qa_sel"]').waitFor({ timeout: 8000 });
        eq(await msgRow.locator('button[data-custom-id="qa_btn"]').count(), 0, 'button removed by update');

        botWs.clear();
        await msgRow.locator('select[data-custom-id="qa_sel"]').selectOption('alpha');
        const selEvt = await botWs.waitFor(
          (f) => f.type === 'INTERACTION_CREATE' && f.data?.data?.custom_id === 'qa_sel',
          { timeout: 10000, label: 'INTERACTION_CREATE(select)' }
        );
        eq(selEvt.data.data?.values?.join(','), 'alpha', 'select values in bot event');
        const finalContent = `qa-f7-select-${world.tag}`;
        const cbSel = await api(world, `/api/interactions/${selEvt.data.id}/${selEvt.data.token}/callback`, {
          method: 'POST',
          auth: `Bot ${botToken}`,
          body: { type: 7, data: { content: finalContent, components: [] } },
        });
        eq(cbSel.status, 200, 'select type-7 update');
        await p.page.locator('.msg-content', { hasText: finalContent }).first().waitFor({ timeout: 12000 });
        eq(await p.page.locator('.msg', { hasText: finalContent }).locator('[data-testid="message-components"]').count(), 0, 'components removed after select update');
        return 'buttons + select rendered; button click posted qa_btn and UI applied type-7 update; select posted [alpha] and final update cleared components';
      } finally {
        await p.ctx.close();
      }
    } finally {
      await botWs.close();
    }
  });

  await t.check('[F7] thread panel shows Joined badge for thread member', async () => {
    const owner = await registerUser(world, 'f7to', 'F7 Thread Owner');
    const guild = await createGuild(world, owner, 'F7 Threads');
    const threadName = `qa-thread-${world.tag}`;
    const threadRes = await api(world, `/api/channels/${guild.generalId}/threads`, {
      method: 'POST',
      token: owner.token,
      body: { name: threadName, type: 11 },
    });
    eq(threadRes.status, 201, 'thread create');
    const thread = threadRes.data;
    assert(thread.id, 'thread id missing');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Threads"]');
      const threadRow = p.page.locator('.thread-list-row', { hasText: threadName });
      await threadRow.waitFor({ timeout: 10000 });
      await threadRow.click();
      await p.page.waitForSelector('.thread-chat', { timeout: 10000 });
      // Opening a thread auto-joins it (Discord behavior); the Join Thread button
      // is only shown if the join has not landed yet.
      const badge = p.page.locator('[data-testid="thread-joined-badge"]');
      await p.page.waitForFunction(
        () =>
          !!document.querySelector('[data-testid="thread-joined-badge"]') ||
          [...document.querySelectorAll('.thread-chat button')].some((b) =>
            (b.textContent || '').includes('Join Thread')
          ),
        null,
        { timeout: 10000 }
      );
      if ((await badge.count()) === 0) {
        const joinBtn = p.page.locator('.thread-chat button', { hasText: 'Join Thread' });
        if (await joinBtn.count()) await joinBtn.click({ timeout: 4000 }).catch(() => {});
      }
      await badge.waitFor({ timeout: 10000 });
      assert(/joined/i.test(await badge.innerText()), `thread badge text ${await badge.innerText()}`);
      return `thread "${threadName}" panel shows Joined badge`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[AX] private thread members: Add Members picker, list with Remove, creation invite, right-click Add Members', async () => {
    const owner = await registerUser(world, 'f7axo', 'F7 AX Owner');
    const invitee = await registerUser(world, 'f7axm', 'F7 AX Member');
    const guild = await createGuild(world, owner, 'F7 AX Threads');
    await addMember(world, guild, owner, invitee);
    const threadName = `ax-priv-${world.tag}`;
    const threadRes = await api(world, `/api/channels/${guild.generalId}/threads`, {
      method: 'POST',
      token: owner.token,
      body: { name: threadName, type: 12 },
    });
    eq(threadRes.status, 201, 'private thread create');
    const thread = threadRes.data;
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Threads"]');
      const threadRow = p.page.locator('.thread-list-row', { hasText: threadName });
      await threadRow.waitFor({ timeout: 10000 });
      // right-click thread row → Add Members opens the members modal with the picker
      await threadRow.click({ button: 'right' });
      const addMenuItem = p.page.locator('.context-menu-item', { hasText: /^Add Members$/ });
      await addMenuItem.waitFor({ timeout: 8000 });
      await addMenuItem.click();
      await p.page.waitForSelector('[data-testid="thread-members-modal"]', { timeout: 10000 });
      await p.page.waitForSelector('[data-testid="thread-members-picker"]', { timeout: 8000 });
      // member count is a button in the thread header
      await p.page.waitForSelector('[data-testid="thread-member-count"]', { timeout: 8000 });
      // pick the invitee from the searchable picker
      const pickerInput = p.page.locator('[data-testid="thread-members-picker"] input');
      await pickerInput.fill(invitee.user.username.slice(0, 12));
      const pickRow = p.page.locator(`[data-testid="thread-picker-user-${invitee.id}"]`);
      await pickRow.waitFor({ timeout: 8000 });
      await pickRow.click();
      const memberRow = p.page.locator(`[data-testid="thread-member-row-${invitee.id}"]`);
      await memberRow.waitFor({ timeout: 8000 });
      // remove the member again
      await p.page.locator(`[data-testid="thread-member-remove-${invitee.id}"]`).click();
      await memberRow.waitFor({ state: 'detached', timeout: 8000 });
      // close modal; verify API membership matches
      await p.page.locator('[data-testid="thread-members-modal"] button[aria-label="Close members"]').click();
      let list = (await api(world, `/api/channels/${guild.generalId}/threads/${thread.id}/members`, { token: owner.token })).data?.members || [];
      assert(!list.some((m) => m.userId === invitee.id), 'removed member still in thread');
      // The right-click already opened the thread chat behind the modal; the
      // header Add Members action reopens the modal with the picker.
      await p.page.waitForSelector('.thread-chat', { timeout: 10000 });
      await p.page.locator('[data-testid="thread-add-members-action"]').click();
      await p.page.waitForSelector('[data-testid="thread-members-picker"]', { timeout: 8000 });
      await pickerInput.fill(invitee.user.username.slice(0, 12));
      await p.page.locator(`[data-testid="thread-picker-user-${invitee.id}"]`).click();
      await memberRow.waitFor({ timeout: 8000 });
      list = (await api(world, `/api/channels/${guild.generalId}/threads/${thread.id}/members`, { token: owner.token })).data?.members || [];
      assert(list.some((m) => m.userId === invitee.id), 'added member missing from API');
      await p.page.locator('[data-testid="thread-members-modal"] button[aria-label="Close members"]').click();
      // creation flow: private thread picker invites the selected member
      await p.page.locator('button[aria-label="Back to threads"]').click();
      const createdName = `ax-create-${world.tag}`;
      await p.page.locator('[data-testid="thread-create-open"]').click();
      await p.page.waitForSelector('.thread-new-panel', { timeout: 8000 });
      await p.page.locator('.thread-new-name').fill(createdName);
      await p.page.locator('.thread-new-private input[type="checkbox"]').check();
      await p.page.waitForSelector('[data-testid="thread-new-members"]', { timeout: 8000 });
      const inviteInput = p.page.locator('[data-testid="thread-new-members"] input');
      await inviteInput.fill(invitee.user.username.slice(0, 12));
      await p.page.locator(`[data-testid="thread-pick-user-${invitee.id}"]`).click();
      await p.page.locator('[data-testid="thread-new-create"]').click();
      await p.page.waitForSelector('.thread-chat', { timeout: 10000 });
      const threads = (await api(world, `/api/guilds/${guild.id}/threads`, { token: owner.token })).data;
      const made = (Array.isArray(threads) ? threads : threads.threads || []).find((t) => t.name === createdName);
      assert(made, 'created private thread missing from guild threads');
      list = (await api(world, `/api/channels/${guild.generalId}/threads/${made.id}/members`, { token: owner.token })).data?.members || [];
      assert(list.some((m) => m.userId === invitee.id), 'creation-flow invitee not added');
      return `priv thread ${threadName}: right-click Add Members, list, Remove, Add Members action; creation invited ${invitee.username}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F7] pinged channel shows scrollbar mention ping markers', async () => {
    const owner = await registerUser(world, 'f7po', 'F7 Ping Owner');
    const member = await registerUser(world, 'f7pm', 'F7 Ping Member');
    const guild = await createGuild(world, owner, 'F7 Pings');
    await addMember(world, guild, owner, member);
    const content = `<@${owner.id}> qa-ping-marker-${world.tag}`;
    const msg = await postMessage(world, member.token, guild.generalId, { content });
    eq(msg.status, 201, 'ping message create');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.locator('.msg-content', { hasText: 'qa-ping-marker' }).first().waitFor({ timeout: 12000 });
      const marker = p.page.locator('.ping-markers .ping-marker.mention').first();
      await marker.waitFor({ timeout: 12000 });
      assert(await marker.isVisible(), 'mention ping marker not visible');
      const top = await marker.evaluate((el) => el.style.top);
      assert(/%$/.test(top), `ping marker top style: ${top}`);
      return `mention ping marker present at top ${top}`;
    } finally {
      await p.ctx.close();
    }
  });
}
