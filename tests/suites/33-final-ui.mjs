import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, waitGatewayReady } from '../lib/helpers.mjs';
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

async function openSettings(page) {
  await page.click('button[aria-label="User settings"]');
  await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
}

async function openServerSettings33(page, guildName) {
  await page.locator(`.rail-guild[title="${guildName}"]`).click({ button: 'right' });
  await page.locator('.context-menu-item', { hasText: 'Server Settings' }).click();
  await page.waitForSelector('.settings-card[aria-label="Server settings"]', { timeout: 10000 });
}

async function sendComposer(page, text) {
  const ta = page.locator('textarea[aria-label^="Message #"]').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

async function joinVoice(page) {
  await page.locator('.voice-lobby button', { hasText: 'Join Voice' }).click();
  await page.waitForSelector('[data-voice-call] [data-voice-tile]', { timeout: 20000 });
}

export default async function finalUiSuite({ world, browser, t }) {
  await t.check('[F10] voice safety code identical for two peers, changes when third peer joins', async () => {
    const aUser = await registerUser(world, 'f10va', 'F10 Voice A');
    const bUser = await registerUser(world, 'f10vb', 'F10 Voice B');
    const cUser = await registerUser(world, 'f10vc', 'F10 Voice C');
    const guild = await createGuild(world, aUser, 'F10 Voice Safety');
    await addMember(world, guild, aUser, bUser);
    await addMember(world, guild, aUser, cUser);
    const vcRes = await createChannel(world, aUser.token, guild.id, {
      name: `qa-safety-${world.tag}`,
      type: 2,
    });
    eq(vcRes.status, 201, 'safety voice channel create');
    const vc = vcRes.data;
    const a = await newPage(browser, { token: aUser.token });
    const b = await newPage(browser, { token: bUser.token });
    const c = await newPage(browser, { token: cUser.token });
    try {
      const url = `${world.web}/channels/${guild.id}/${vc.id}`;
      await Promise.all([
        a.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        b.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        c.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      ]);
      await Promise.all([
        a.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 }),
        b.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 }),
        c.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 }),
      ]);
      await joinVoice(a.page);
      await joinVoice(b.page);
      for (const pg of [a.page, b.page]) {
        await pg.click('[data-testid="voice-safety-open"]');
        await pg.waitForSelector('[data-testid="voice-safety-popover"]', { timeout: 8000 });
      }
      const readCode = async (pg) => {
        let text = '';
        for (let i = 0; i < 40; i++) {
          text = (await pg.locator('[data-testid="voice-safety-code"]').innerText()).trim();
          if (text && text !== '—') return text;
          await sleep(250);
        }
        return text;
      };
      const codeA1 = await readCode(a.page);
      const codeB1 = await readCode(b.page);
      assert(codeA1 && codeA1 !== '—', `safety code A missing: ${codeA1}`);
      eq(codeA1, codeB1, 'two-peer safety codes differ');

      await joinVoice(c.page);
      await a.page.waitForFunction(
        (prev) => {
          const el = document.querySelector('[data-testid="voice-safety-code"]');
          const t = (el?.textContent || '').trim();
          return t && t !== '—' && t !== prev;
        },
        codeA1,
        { timeout: 15000 }
      );
      const codeA2 = (await a.page.locator('[data-testid="voice-safety-code"]').innerText()).trim();
      const codeB2 = await readCode(b.page);
      assert(codeA2 !== codeA1, 'safety code did not change after third peer joined');
      eq(codeA2, codeB2, 'three-peer safety codes differ between A and B');
      return `2-peer code ${codeA1} matched; 3-peer code changed to ${codeA2} and matched`;
    } finally {
      await a.ctx.close();
      await b.ctx.close();
      await c.ctx.close();
    }
  });

  await t.check('[F10] voice stats/Region Automatic + mic-sound test buttons present', async () => {
    const owner = await registerUser(world, 'f10so', 'F10 Stats');
    const guild = await createGuild(world, owner, 'F10 Stats');
    const vcRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-stats-${world.tag}`,
      type: 2,
    });
    eq(vcRes.status, 201, 'stats voice channel create');
    const vc = vcRes.data;
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${vc.id}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.locator('.voice-lobby button', { hasText: 'Join Voice' }).waitFor({ timeout: 20000 });
      await joinVoice(p.page);
      eq(await p.page.locator('[data-testid="voice-region"]').count(), 0, 'voice region readout removed');
      const stats = p.page.locator('[data-testid="voice-connection-stats"]');
      await stats.waitFor({ timeout: 10000 });
      includes(await stats.innerText(), 'RTT', 'voice stats text');

      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Voice & Video")');
      await p.page.waitForSelector('[data-testid="mic-test-start"]', { timeout: 10000 });
      await p.page.waitForSelector('.vv-level-meter', { timeout: 10000 });
      eq(await p.page.locator('[data-testid="vv-profile-isolation"]').count(), 0, 'Input Profile removed');
      eq(await p.page.locator('[data-testid="vv-advanced-voice-toggle"]').count(), 0, 'advanced voice block removed');
      eq(await p.page.locator('[data-testid="vv-mic-select"]').count(), 0, 'mic device select removed');
      eq(await p.page.locator('[data-testid="vv-speaker-select"]').count(), 0, 'speaker device select removed');
      // PTT row exposes a keybind control.
      await p.page.locator('[data-testid="vv-ptt-toggle"] input[type="checkbox"]').evaluate((el) => el.click());
      await p.page.waitForSelector('[data-testid="vv-ptt-keybind"]', { timeout: 8000 });
      assert(await p.page.locator('[data-testid="vv-ptt-keybind"]').isVisible(), 'PTT keybind visible when PTT on');
      return 'Region readout removed + RTT/Jitter/Loss stats shown; Mic Test + level meter; no Input Profile/device selects/advanced voice; PTT keybind shown';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] event recurrence interval/count/byWeekday/until saves and reloads in UI', async () => {
    const owner = await registerUser(world, 'f10eo', 'F10 Event Rec');
    const guild = await createGuild(world, owner, 'F10 Recurrence');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.locator(`.rail-guild[aria-label^="${guild.name}"]`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Server Events' }).click();
      await p.page.waitForSelector('.events-modal[aria-label="Server events"]', { timeout: 10000 });
      // Discord-shaped empty state: "There are no upcoming events." + Create Event opens
      // the 3-step wizard (Location → Event Info → Review).
      includes(await p.page.locator('.events-empty').innerText(), 'There are no upcoming events.', 'events empty state');
      await p.page.locator('.events-create-btn').click();
      await p.page.waitForSelector('.event-wizard[data-step="1"]', { timeout: 8000 });
      await p.page.locator('[data-testid="event-wizard-next"]').click();
      await p.page.waitForSelector('.event-wizard[data-step="2"]', { timeout: 8000 });
      const eventName = `qa-recur-${world.tag}`;
      await p.page.fill('#ev-name', eventName);
      const local = (ms) =>
        p.page.evaluate((offset) => {
          const d = new Date(Date.now() + offset);
          const pad = (n) => String(n).padStart(2, '0');
          return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }, ms);
      await p.page.fill('#ev-start', await local(3 * 60 * 60 * 1000));
      await p.page.selectOption('#ev-repeat', 'weekly');
      await p.page.waitForSelector('[data-testid="event-recurrence-fields"]', { timeout: 8000 });
      await p.page.fill('#ev-interval', '2');
      await p.page.fill('#ev-count', '3');
      await p.page.click('[data-testid="event-weekday-1"]');
      await p.page.fill('#ev-until', await local(30 * 24 * 60 * 60 * 1000));
      await p.page.locator('[data-testid="event-wizard-next"]').click();
      await p.page.waitForSelector('.event-wizard[data-step="3"]', { timeout: 8000 });
      await p.page.waitForSelector('[data-testid="event-preview-card"]', { timeout: 8000 });
      await p.page.locator('.event-form button[type="submit"]').click();
      await p.page.locator('.event-card', { hasText: eventName }).first().waitFor({ timeout: 12000 });
      const events = await api(world, `/api/guilds/${guild.id}/events?limit=50`, { token: owner.token });
      const ev = events.data.find((e) => e.name === eventName);
      assert(ev && ev.recurrence, 'event missing recurrence');
      eq(ev.recurrence.frequency, 'weekly', 'recurrence frequency');
      eq(ev.recurrence.interval, 2, 'recurrence interval');
      eq(ev.recurrence.count, 3, 'recurrence count');
      eq(ev.recurrence.byWeekday?.join(','), '1', 'recurrence byWeekday');
      assert(ev.recurrence.until > Date.now(), 'recurrence until missing');

      await p.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      await p.page.locator(`.rail-guild[aria-label^="${guild.name}"]`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Server Events' }).click();
      await p.page.waitForSelector('.events-modal[aria-label="Server events"]', { timeout: 10000 });
      const reloaded = p.page.locator(`.event-card[data-event-id="${ev.id}"]`);
      await reloaded.waitFor({ timeout: 10000 });
      const text = await reloaded.innerText();
      includes(text, 'every 2 weeks', 'reloaded recurrence text');
      includes(text, '3', 'reloaded recurrence count');
      return `saved recurrence weekly/2/count3/byWeekday[1]/until; card reload shows: ${text.replace(/\s+/g, ' ').slice(0, 140)}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] mention as-you-type mirror + title flash on mention', async () => {
    const owner = await registerUser(world, 'f10mo', 'F10 Mention');
    const member = await registerUser(world, 'f10mm', 'F10 Mention Mate');
    const guild = await createGuild(world, owner, 'F10 Mention');
    await addMember(world, guild, owner, member);
    const otherGuild = await createGuild(world, owner, 'F10 Other Guild');
    await addMember(world, otherGuild, owner, member);
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const ta = p.page.locator('textarea[aria-label^="Message #"]').first();
      await ta.fill(`@${member.username} hello`);
      await p.page.waitForSelector('.composer-mirror mark.draft-mention', { timeout: 5000 });
      includes(await p.page.locator('.composer-mirror mark.draft-mention').first().innerText(), '@', 'mirror mention text');
      await ta.fill('');
      await sleep(300);
      const msg = await postMessage(world, member.token, otherGuild.generalId, {
        content: `<@${owner.id}> qa-title-flash-${world.tag}`,
      });
      eq(msg.status, 201, 'mention message in other guild');
      await p.page.waitForFunction(() => (document.title || '').includes('New mention'), null, {
        timeout: 6000,
      });
      return 'mirror highlights typed @mention; mention in non-active guild flashes document.title';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] Online friends list shows online friend (no fake activity widgets)', async () => {
    const owner = await registerUser(world, 'f10ao', 'F10 Active');
    const friend = await registerUser(world, 'f10af', 'F10 Active Pal');
    const req = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: owner.token,
      body: { username: friend.username },
    });
    eq(req.status, 201, 'friend request');
    eq((await api(world, `/api/friends/requests/${req.data.id}/accept`, { method: 'POST', token: friend.token, body: {} })).status, 200, 'accept');
    // Live presence comes from an open gateway connection, so hold one for the
    // friend while the owner checks the Online tab.
    const friendPage = await newPage(browser, { token: friend.token });
    const p = await newPage(browser, { token: owner.token });
    try {
      await friendPage.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await friendPage.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await waitGatewayReady(friendPage.page, 25000);
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.locator('.friends-tab', { hasText: 'Online' }).click();
      const now = p.page.locator('[data-testid="friends-online-header"]');
      await now.waitFor({ timeout: 12000 });
      const card = p.page.locator('.friend-row', { hasText: friend.displayName });
      await card.waitFor({ timeout: 10000 });
      // Activity/Playing widgets were removed (never functional in Parallax).
      eq(await p.page.locator('[data-testid="friend-activity"]').count(), 0, 'fake friend-activity removed');
      includes(await card.innerText(), friend.username, 'friend row handle');
      return `Online list shows ${friend.displayName} with @username; no fake activity line`;
    } finally {
      await p.ctx.close();
      await friendPage.ctx.close();
    }
  });

  await t.check('[F10] server tag is opt-in: adopt/unadopt via API + member list, opens server info modal', async () => {
    const owner = await registerUser(world, 'f10to', 'F10 Tag');
    const member = await registerUser(world, 'f10tm', 'F10 Tag Member');
    const guild = await createGuild(world, owner, 'F10 Tag');
    await addMember(world, guild, owner, member);
    const tag = `qa${world.tag}`.slice(0, 8);
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { tags: [tag] },
    });
    eq(patch.status, 200, 'set server tag');

    // Default: nobody has adopted the tag (DB default 0), and payloads carry no serverTag.
    const detail0 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    eq(detail0.status, 200, 'guild detail');
    const row0 = detail0.data.members.find((m) => m.user.id === owner.id);
    assert(row0 && row0.tagAdopted === false, 'tagAdopted should default false');
    eq(row0.serverTag, null, 'owner serverTag should be null before adopting');
    const memberRow0 = detail0.data.members.find((m) => m.user.id === member.id);
    eq(memberRow0.serverTag, null, 'member serverTag should be null before adopting');

    // Adopt: POST returns {adopted:true}; member payload gains serverTag; non-adopters stay null.
    const adopt = await api(world, `/api/guilds/${guild.id}/tag/adopt`, { method: 'POST', token: owner.token, body: {} });
    eq(adopt.status, 200, 'adopt status');
    eq(adopt.data.adopted, true, 'adopt body');
    const detail1 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    const ownerRow1 = detail1.data.members.find((m) => m.user.id === owner.id);
    eq(ownerRow1.tagAdopted, true, 'owner tagAdopted after adopt');
    eq(String(ownerRow1.serverTag || '').toLowerCase(), tag.toLowerCase(), 'owner serverTag after adopt');
    const memberRow1 = detail1.data.members.find((m) => m.user.id === member.id);
    eq(memberRow1.serverTag, null, 'member serverTag must stay null (per-member opt-in)');
    eq(memberRow1.tagAdopted, false, 'member tagAdopted stays false');

    // DM recipient serialization only shows an adopted tag.
    const dm = await api(world, '/api/dms', { method: 'POST', token: member.token, body: { recipientId: owner.id } });
    assert([200, 201].includes(dm.status), `DM create ${dm.status}`);
    const dms0 = await api(world, '/api/dms', { token: member.token });
    const dm0 = dms0.data.find((d) => String(d.id) === String(dm.data.id));
    const ownerInDm = dm0.recipients.find((u) => u.id === owner.id);
    eq(String(ownerInDm.serverTag || '').toLowerCase(), tag.toLowerCase(), 'DM recipient serverTag after adopting');

    // Unadopt: DELETE returns {adopted:false}, payload loses serverTag.
    const unadopt = await api(world, `/api/guilds/${guild.id}/tag/adopt`, { method: 'DELETE', token: owner.token });
    eq(unadopt.status, 200, 'unadopt status');
    eq(unadopt.data.adopted, false, 'unadopt body');
    const detail2 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    const ownerRow2 = detail2.data.members.find((m) => m.user.id === owner.id);
    eq(ownerRow2.tagAdopted, false, 'owner tagAdopted after unadopt');
    eq(ownerRow2.serverTag, null, 'owner serverTag after unadopt');
    const dms1 = await api(world, '/api/dms', { token: member.token });
    const dm1 = dms1.data.find((d) => String(d.id) === String(dm.data.id));
    const ownerInDm1 = dm1.recipients.find((u) => u.id === owner.id);
    eq(ownerInDm1.serverTag, null, 'DM recipient serverTag after unadopt');

    // Non-member cannot adopt.
    const outsider = await registerUser(world, 'f10tx', 'F10 Tag Outsider');
    const denied = await api(world, `/api/guilds/${guild.id}/tag/adopt`, { method: 'POST', token: outsider.token, body: {} });
    eq(denied.status, 403, 'non-member adopt denied');

    const content = `qa-tag-msg-${world.tag}`;
    await postMessage(world, owner.token, guild.generalId, { content });
    const p = await openGuildChannel(browser, world, member.token, guild);
    try {
      // Member list: owner adopted nothing now -> no server tag chips; own row has Adopt control.
      eq(await p.page.locator('[data-testid="server-tag"]').count(), 0, 'no tag chips before adoption');
      const adoptBtn = p.page.locator('.member-row', { hasText: member.displayName }).locator('[data-testid="server-tag-adopt"]');
      await adoptBtn.waitFor({ timeout: 12000 });
      await adoptBtn.click();
      await p.page.waitForSelector('[data-testid="server-tag"]', { timeout: 8000 });
      const tagEl = p.page.locator('[data-testid="server-tag"]').first();
      includes((await tagEl.innerText()).trim().toLowerCase(), tag.toLowerCase(), 'server tag text after adopt');
      await tagEl.click();
      await p.page.waitForSelector('[data-testid="server-info-modal"]', { timeout: 8000 });
      includes(await p.page.locator('[data-testid="server-info-modal"]').innerText(), guild.name, 'server info name');
      await p.page.keyboard.press('Escape').catch(() => {});

      // Unadopt from own row removes the chip again.
      const unadoptBtn = p.page.locator('[data-testid="server-tag-unadopt"]');
      await unadoptBtn.waitFor({ timeout: 8000 });
      await unadoptBtn.click();
      await p.page.waitForFunction(() => !document.querySelector('[data-testid="server-tag"]'), null, { timeout: 8000 });
      return `tag opt-in: default off; adopt → chip + DM serverTag; unadopt → gone; ${tag} opened server info modal`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] create-server icon upload creates a blank server with #general; no template picker', async () => {
    const user = await registerUser(world, 'f10co', 'F10 Create');
    const p = await newPage(browser, { token: user.token });
    const net = [];
    p.page.on('request', (r) => {
      if (r.url().includes('/api/')) net.push(`REQ ${r.method()} ${new URL(r.url()).pathname}`);
    });
    p.page.on('requestfailed', (r) => net.push(`FAILED ${r.method()} ${r.url()} ${r.failure()?.errorText}`));
    p.page.on('response', (r) => {
      if (r.url().includes('/api/')) net.push(`RES ${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);
    });
    try {
      await p.page.goto(`${world.web}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('.no-guild button:has-text("Create a server")', { timeout: 20000 });
      await p.page.click('.no-guild button:has-text("Create a server")');
      await p.page.waitForSelector('#server-name', { timeout: 10000 });
      // No template gallery, template cards, or "Use a template" option anywhere.
      eq(await p.page.locator('[data-testid="create-server-choose"], [data-testid^="server-template-"], a[href="/templates"]').count(), 0, 'no template picker in create-server');
      const modalText = await p.page.locator('.modal[role="dialog"]').first().innerText();
      assert(!/template/i.test(modalText), `template wording still in create-server modal: ${modalText.slice(0, 200)}`);
      // "Have an invite already? / Join a Server" row is back at the bottom of the create modal.
      const inviteRow = p.page.locator('.create-server-invite-row');
      eq(await inviteRow.count(), 1, 'invite row present in create-server modal');
      includes(await inviteRow.innerText(), 'Have an invite already?', 'invite row title');
      const joinBtn = inviteRow.locator('.create-server-join');
      includes(await joinBtn.innerText(), 'Join a Server', 'Join a Server button label');
      await joinBtn.click();
      await p.page.waitForSelector('#invite-input', { timeout: 10000 });
      includes(await p.page.locator('.modal-title').first().innerText(), 'Join a server', 'Join a Server opens the join modal');
      // Back to the add-server menu, then reopen the create form for the rest of the check.
      await p.page.locator('.modal-actions button:has-text("Back")').click();
      await p.page.waitForSelector('.server-options', { timeout: 8000 });
      await p.page.locator('.server-option', { hasText: 'Create a server' }).click();
      await p.page.waitForSelector('#server-name', { timeout: 10000 });
      // "Tell us more about your server" radio cards render and toggle (cosmetic only).
      await p.page.waitForSelector('[data-testid="create-server-tell-us-more"]', { timeout: 8000 });
      const more = p.page.locator('[data-testid="create-server-tell-us-more"]');
      includes(await more.innerText(), 'For a club or community', 'community card label');
      includes(await more.innerText(), 'For me and my friends', 'friends card label');
      includes(await more.innerText(), 'Not sure? You can', 'skip hint');
      eq(await more.locator('[role="radio"]').count(), 2, 'two server-for radio cards');
      const community = p.page.locator('[data-testid="create-server-for-community"]');
      const friends = p.page.locator('[data-testid="create-server-for-friends"]');
      eq(await community.getAttribute('aria-checked'), 'false', 'community starts unchecked');
      eq(await friends.getAttribute('aria-checked'), 'false', 'friends starts unchecked');
      await community.click();
      eq(await community.getAttribute('aria-checked'), 'true', 'community checked after click');
      eq(await friends.getAttribute('aria-checked'), 'false', 'friends still unchecked');
      await friends.click();
      eq(await friends.getAttribute('aria-checked'), 'true', 'friends checked after click');
      eq(await community.getAttribute('aria-checked'), 'false', 'community unchecked after switching');
      await friends.click();
      eq(await friends.getAttribute('aria-checked'), 'false', 'friends toggles off on re-click');
      await community.click();
      eq(await community.getAttribute('aria-checked'), 'true', 'community re-checked');
      await more.locator('.link-btn', { hasText: 'skip this question for now' }).click();
      eq(await community.getAttribute('aria-checked'), 'false', 'skip link clears the choice');
      await p.page.locator('input[aria-label="Upload server icon"]').setInputFiles([
        { name: 'qa-server-icon.png', mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await p.page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="create-server-icon-preview"]');
          return el && /url\(/.test(el.style.backgroundImage || '');
        },
        null,
        { timeout: 5000 }
      );
      const guildName = `qa-blank-${world.tag}`;
      await p.page.fill('#server-name', guildName);
      await p.page.waitForTimeout(250);
      await p.page.locator('.modal-actions button[type="submit"]').click();
      await p.page.waitForURL((u) => /^\/channels\/\d+\/\d+$/.test(u.pathname), { timeout: 20000 });
      let created = null;
      let detail = null;
      for (let i = 0; i < 40; i++) {
        const guilds = await api(world, '/api/guilds', { token: user.token });
        created = guilds.data.find((g) => g.name === guildName);
        if (created) {
          detail = await api(world, `/api/guilds/${created.id}`, { token: user.token });
          if (/^\/uploads\/.+\.png$/.test(detail.data.icon || '') && detail.data.channels.length >= 1) break;
        }
        await sleep(250);
      }
      assert(created, 'created guild missing');
      if (!/^\/uploads\/.+\.png$/.test(detail.data.icon || '')) {
        const toastText = (await p.page.locator('.toast').count())
          ? await p.page.locator('.toast').first().innerText()
          : '(no toast)';
        throw new Error(`server icon not saved: list=${created.icon} detail=${detail.data.icon} toast=${JSON.stringify(toastText)} net=${JSON.stringify(net.slice(-8))} channels=${JSON.stringify(detail.data.channels.map((c) => c.name))}`);
      }
      const names = detail.data.channels.map((c) => c.name);
      assert(names.includes('general'), `blank server missing #general: ${names.join(',')}`);
      eq(names.join(','), 'general', 'blank server has only #general (no starter channels)');
      return `created ${guildName} with uploaded icon and a blank server (#general only); invite row opens Join a Server; Tell us more cards render + toggle; no template picker`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] /templates gallery and /template/:code routes are gone; template API is 404', async () => {
    const user = await registerUser(world, 'f10go', 'F10 Gallery');
    const p = await newPage(browser, { token: user.token });
    try {
      await p.page.goto(`${world.web}/templates`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForTimeout(600);
      assert(!/Starter Templates|Use Template|Browse starter templates/i.test(await p.page.locator('body').innerText()), '/templates still renders a template gallery');
      eq(await p.page.locator('[data-testid="templates-gallery"], [data-testid^="use-template-"]').count(), 0, 'no template gallery elements');
      const list = await api(world, '/api/templates/abc123');
      eq(list.status, 404, 'GET /api/templates/:code removed');
      const create = await api(world, '/api/guilds/1/templates', { method: 'POST', token: user.token, body: {} });
      eq(create.status, 404, 'POST /api/guilds/:id/templates removed');
      return '/templates renders no gallery; /api/templates/* returns 404';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] community/onboarding removed: no Enable Community/Onboarding tabs, no Server Guide page', async () => {
    const owner = await registerUser(world, 'f10ro', 'F10 Onboard');
    const guild = await createGuild(world, owner, 'F10 Access Cleanup');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openServerSettings33(p.page, guild.name);
      const nav = await p.page.locator('.settings-nav-item').allInnerTexts();
      assert(!nav.some((t) => /Enable Community/i.test(t)), `Enable Community tab present: ${JSON.stringify(nav)}`);
      assert(!nav.some((t) => /^Onboarding$/i.test(t.trim())), `Onboarding tab present: ${JSON.stringify(nav)}`);
      assert(nav.some((t) => /Server Profile/i.test(t)), 'Server Profile tab missing');
      await p.page.locator('.settings-nav-item', { hasText: 'Server Profile' }).click();
      await p.page.waitForSelector('[data-testid="server-profile-preview"]', { timeout: 10000 });
      const prof = await p.page.locator('.settings-content').innerText();
      assert(!/Enable Community/i.test(prof), 'Enable Community row still in Server Profile');
      assert(!/onboarding/i.test(prof), 'onboarding wording still in Server Profile');
      // Access page keeps Server Rules and shows no join-mode cards or application UI.
      await p.page.locator('.settings-nav-item', { hasText: 'Access' }).click();
      await p.page.waitForSelector('.access-page', { timeout: 10000 });
      eq(await p.page.locator('.sa-join-card, .sa-join-cards, .sa-apply-profile, .sa-preview-link').count(), 0, 'join-mode cards / application UI gone');
      const access = await p.page.locator('.access-page').innerText();
      includes(access, 'Server Rules', 'Server Rules kept on Access');
      assert(!/Join Application|Apply to Join|How can people join/i.test(access), 'application/join-mode copy still on Access');
      // The Server Guide page is gone.
      await p.page.goto(`${world.web}/guide/${guild.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(800);
      eq(await p.page.locator('[data-testid="server-guide-page"]').count(), 0, 'Server Guide page removed');
      return 'Enable Community/Onboarding tabs + Server Profile row removed; /guide gone; Access = Server Rules only';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] markdown bio preview + badge progress; Video Background and device selects removed', async () => {
    const owner = await registerUser(world, 'f10bo', 'F10 Bios');
    const guild = await createGuild(world, owner, 'F10 Bios');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await openSettings(p.page);
      // Settings IA overhaul: bio + badges moved into the Profiles pane.
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.fill('#settings-bio', '**QA bold bio** https://example.com');
      const preview = p.page.locator('[data-testid="bio-preview"]');
      await preview.waitFor({ timeout: 8000 });
      await preview.locator('strong', { hasText: 'QA bold bio' }).waitFor({ timeout: 5000 });
      // Badges are earned-only now: read-only earned grid, no directory/progress slots.
      await p.page.waitForSelector('[data-testid="badges-earned-grid"]', { timeout: 8000 });
      // Video Background and device selects are gone from the Voice & Video pane.
      await p.page.click('.settings-nav-item:has-text("Voice & Video")');
      await p.page.waitForSelector('[data-testid="mic-test-start"]', { timeout: 8000 });
      eq(await p.page.locator('[data-testid="video-background-settings"]').count(), 0, 'Video Background removed');
      eq(await p.page.locator('[data-testid="vv-camera-select"]').count(), 0, 'camera device select removed');
      return 'bio markdown preview rendered; earned badges grid shown; Video Background + camera select removed';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] Remember me: sessionStorage when off, localStorage when on', async () => {
    const user = await registerUser(world, 'f10rm', 'F10 Remember');
    const p1 = await newPage(browser);
    const p2 = await newPage(browser);
    try {
      await p1.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p1.page.waitForSelector('#login', { timeout: 15000 });
      await p1.page.fill('#login', user.username);
      await p1.page.fill('#password', user.password);
      await p1.page.locator('#remember').uncheck();
      await p1.page.click('button[type="submit"]');
      await p1.page.waitForSelector('.no-guild', { timeout: 20000 });
      const off = await p1.page.evaluate(() => ({
        local: localStorage.getItem('parallax_token'),
        session: sessionStorage.getItem('parallax_token'),
      }));
      assert(!off.local && off.session, `remember-off tokens local=${!!off.local} session=${!!off.session}`);
      await p1.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p1.page.waitForSelector('.no-guild', { timeout: 20000 });

      await p2.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p2.page.waitForSelector('#login', { timeout: 15000 });
      await p2.page.fill('#login', user.username);
      await p2.page.fill('#password', user.password);
      assert(await p2.page.locator('#remember').isChecked(), 'remember checkbox should default on');
      await p2.page.click('button[type="submit"]');
      await p2.page.waitForSelector('.no-guild', { timeout: 20000 });
      const on = await p2.page.evaluate(() => ({
        local: localStorage.getItem('parallax_token'),
        session: sessionStorage.getItem('parallax_token'),
      }));
      assert(on.local && !on.session, `remember-on tokens local=${!!on.local} session=${!!on.session}`);
      return 'remember off → sessionStorage + reload persists; remember on → localStorage';
    } finally {
      await p1.ctx.close();
      await p2.ctx.close();
    }
  });

  await t.check('[F10] Terms / Privacy / Support pages render', async () => {
    const p = await newPage(browser);
    try {
      for (const [path, testid, heading] of [
        ['/terms', 'legal-terms', /Terms/i],
        ['/privacy', 'legal-privacy', /Privacy/i],
        ['/support', 'legal-support', /Support/i],
      ]) {
        await p.page.goto(`${world.web}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await p.page.waitForSelector(`[data-testid="${testid}"]`, { timeout: 12000 });
        const h1 = await p.page.locator(`[data-testid="${testid}"] h1`).innerText();
        assert(heading.test(h1), `${path} heading ${h1}`);
        assert((await p.page.locator(`[data-testid="${testid}"] .legal-foot a`).count()) >= 3, `${path} footer links`);
      }
      return 'Terms, Privacy and Support legal pages render with footer links';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] apps submenu lists installed bot command', async () => {
    const owner = await registerUser(world, 'f10apo', 'F10 Apps');
    const guild = await createGuild(world, owner, 'F10 Apps');
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-f10app-${world.tag}`, description: 'F10 apps menu app' },
    });
    eq(appRes.status, 201, 'create app');
    const app = appRes.data.app;
    const cmdName = `f10cmd${world.tag}`;
    const cmdRes = await api(world, '/api/apps/@me/commands', {
      method: 'POST',
      auth: `Bot ${appRes.data.token}`,
      body: { name: cmdName, description: 'F10 command' },
    });
    eq(cmdRes.status, 201, 'create app command');
    const install = await api(world, `/api/apps/${app.id}/install`, {
      method: 'POST',
      token: owner.token,
      body: { guildId: guild.id, permissions: '0' },
    });
    eq(install.status, 201, 'install app');
    const content = `qa-apps-msg-${world.tag}`;
    await postMessage(world, owner.token, guild.generalId, { content });
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      const apps = p.page.locator('.context-menu-item', { hasText: 'Apps' });
      await apps.waitFor({ timeout: 5000 });
      await apps.hover();
      const sub = p.page.locator('.context-submenu .context-menu-item', { hasText: `/${cmdName}` });
      await sub.waitFor({ timeout: 5000 });
      return `message context Apps submenu lists /${cmdName}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] View Server As Role: owner/admin preview hides unseen channels, non-admin disabled, exit banner', async () => {
    const owner = await registerUser(world, 'f10vro', 'F10 VSR Owner');
    const plain = await registerUser(world, 'f10vrm', 'F10 VSR Member');
    const guild = await createGuild(world, owner, 'F10 VSR Guild');
    await addMember(world, guild, owner, plain);
    const pubRes = await createChannel(world, owner.token, guild.id, { name: 'vsr-public', type: 0 });
    eq(pubRes.status, 201, 'create public channel');
    const pub = pubRes.data;
    const secretRes = await createChannel(world, owner.token, guild.id, { name: 'vsr-secret', type: 0 });
    eq(secretRes.status, 201, 'create secret channel');
    const secret = secretRes.data;
    // Deny VIEW_CHANNEL (bit 10) for @everyone on the secret channel.
    const ow = await api(world, `/api/channels/${secret.id}/overwrites/${guild.id}`, {
      method: 'PUT',
      token: owner.token,
      body: { type: 'role', allow: '0', deny: String(1 << 10) },
    });
    eq(ow.status, 200, 'deny view on secret channel');
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `vsr-role-${world.tag}`, permissions: '0' },
    });
    eq(roleRes.status, 201, 'create preview role');
    const role = roleRes.data;

    // API: owner preview includes public but not secret; non-admin 403.
    const prev = await api(world, `/api/guilds/${guild.id}/roles/${role.id}/preview`, { token: owner.token });
    eq(prev.status, 200, 'owner role preview 200');
    const names = (prev.data.channels || []).map((c) => c.name);
    assert(names.includes('vsr-public'), `preview should list visible public channel: ${names.join(',')}`);
    assert(!names.includes('vsr-secret'), `preview must hide secret channel: ${names.join(',')}`);
    const denyPrev = await api(world, `/api/guilds/${guild.id}/roles/${role.id}/preview`, { token: plain.token });
    eq(denyPrev.status, 403, 'non-admin role preview 403');

    // UI: plain member can't use View Server As Role; owner can and gets the banner + hidden channel.
    const pOwner = await openGuildChannel(browser, world, owner.token, guild, pub);
    try {
      await openServerSettings33(pOwner.page, guild.name);
      await pOwner.page.locator('.settings-nav-item', { hasText: 'Roles' }).click();
      const row = pOwner.page.locator('.gs-role-main', { hasText: role.name });
      await row.waitFor({ timeout: 10000 });
      await row.click();
      await pOwner.page.waitForSelector('[data-testid="view-as-role"]', { timeout: 8000 });
      assert(!(await pOwner.page.locator('[data-testid="view-as-role"]').isDisabled()), 'owner View Server As Role enabled');
      await pOwner.page.locator('[data-testid="view-as-role"]').click();
      await pOwner.page.waitForSelector('[data-testid="role-preview-banner"]', { timeout: 10000 });
      includes(await pOwner.page.locator('[data-testid="role-preview-banner"]').innerText(), role.name, 'banner names preview role');
      const chNames = await pOwner.page.locator('.channel-name').allInnerTexts();
      assert(chNames.includes('vsr-public'), `public channel still listed: ${chNames.join(',')}`);
      assert(!chNames.includes('vsr-secret'), `secret channel hidden in preview: ${chNames.join(',')}`);
      await pOwner.page.locator('[data-testid="role-preview-exit"]').click();
      await pOwner.page.waitForSelector('[data-testid="role-preview-banner"]', { state: 'detached', timeout: 8000 });
      return `owner preview shows role banner, hides vsr-secret, exit restores; plain member preview API 403`;
    } finally {
      await pOwner.ctx.close();
    }
  });


  await t.check('[F10] hover actions: 3 quick reacts, Smile/Reply/Forward/Edit/Pin/More; no mark-read menu items', async () => {
    const owner = await registerUser(world, 'f10ha', 'F10 Hover');
    const member = await registerUser(world, 'f10hb', 'F10 Hover B');
    const guild = await createGuild(world, owner, 'F10 Hover');
    await addMember(world, guild, owner, member);
    const m = await postMessage(world, owner.token, guild.generalId, { content: `hover-${world.tag}` });
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.msg', { hasText: `hover-${world.tag}` }).first();
      await row.waitFor({ timeout: 15000 });
      await row.hover();
      await row.locator('.msg-actions').waitFor({ timeout: 5000 });
      const labels = await row.locator('.msg-actions button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const quick = labels.filter((l) => l && l.startsWith('React with '));
      eq(quick.length, 3, `quick-react count: ${labels.join(' | ')}`);
      includes(quick.join(','), 'React with 👍', 'default quick react 1');
      includes(quick.join(','), 'React with ❤️', 'default quick react 2');
      includes(quick.join(','), 'React with 😂', 'default quick react 3');
      const idx = (l) => labels.indexOf(l);
      assert(idx('Add Reaction') >= 0 && idx('Reply') >= 0 && idx('Forward') >= 0, `missing action: ${labels.join(' | ')}`);
      assert(idx('Add Reaction') > labels.lastIndexOf(quick[2]), 'quick reacts should come before Add Reaction');
      assert(idx('Reply') > idx('Add Reaction'), 'Reply after Smile');
      assert(idx('Forward') === idx('Reply') + 1, 'Forward after Reply');
      assert(idx('Edit Message') === idx('Forward') + 1, 'Edit after Forward');
      assert(idx('Pin Message') > idx('Edit Message') || idx('Unpin Message') > idx('Edit Message'), 'Pin after Edit');
      assert(idx('More') === labels.length - 1, 'More last');
      eq(await row.locator('[data-testid="msg-hover-forward"] svg').count(), 1, 'forward uses Reply glyph');
      const transform = await row.locator('[data-testid="msg-hover-forward"] .icon-mirrored').evaluate((el) => getComputedStyle(el).transform);
      assert(/matrix\(-1/.test(transform), `forward icon not mirrored: ${transform}`);
      eq(await row.locator('[data-testid="msg-hover-edit"]').count(), 1, 'own message shows hover edit');
      // Quick react click adds a reaction and persists it to emoji recents.
      await p.page.evaluate(() => localStorage.removeItem('parallax_emoji_recents'));
      await row.locator('.msg-quick-react').first().click();
      await row.locator('.reaction').first().waitFor({ timeout: 8000 });
      includes(await row.locator('.reaction').first().innerText(), '👍', 'quick react applied');
      const recents = await p.page.evaluate(() => localStorage.getItem('parallax_emoji_recents') || '');
      includes(recents, '👍', 'quick react saved to emoji recents');
      // Message context menu: no quickreact strip; Forward row uses the mirrored glyph.
      await row.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      eq(await p.page.locator('.context-menu-quickreact').count(), 0, 'quickreact strip removed from message menu');
      const menuItems = await p.page.locator('.context-menu-item').allInnerTexts();
      const menuText = menuItems.join(' | ');
      assert(!/Mark Unread|Mark as Read|Mark As Read/i.test(menuText), `message menu still has mark-read: ${menuText}`);
      assert(menuItems.some((t) => t.trim() === 'Forward'), 'Forward in message menu');
      eq(await p.page.locator('.context-menu-item > .icon-mirrored').count(), 0, 'icon-mirrored span not in menu item root');
      eq(await p.page.locator('.context-menu-item .context-menu-icon .icon-mirrored').count(), 1, 'Forward menu icon is mirrored inside the icon slot');
      await p.page.keyboard.press('Escape');
      // Another user's message: no Edit button.
      const mp = await openGuildChannel(browser, world, member.token, guild);
      try {
        const mrow = mp.page.locator('.msg', { hasText: `hover-${world.tag}` }).first();
        await mrow.waitFor({ timeout: 15000 });
        await mrow.hover();
        await mrow.locator('.msg-actions').waitFor({ timeout: 5000 });
        eq(await mrow.locator('[data-testid="msg-hover-edit"]').count(), 0, 'other user message has no hover edit');
      } finally {
        await mp.ctx.close();
      }
      // Channel/guild/DM menus: no mark-read entries; channel menu has no Mark As Read.
      const chRow = p.page.locator('.channel-row', { hasText: 'general' }).first();
      await chRow.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const chMenu = (await p.page.locator('.context-menu-item').allInnerTexts()).join(' | ');
      assert(!/Mark As Read|Mark as Read|Mark Unread/i.test(chMenu), `channel menu has mark-read: ${chMenu}`);
      await p.page.keyboard.press('Escape');
      return `hover actions ordered [${labels.join(', ')}]; 3 quick reacts; mirrored forward icon; no mark-read menu items`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] emoji picker: no GIF pack strip, no unlock bar; attachment modal has no ALT TEXT', async () => {
    const owner = await registerUser(world, 'f10gp', 'F10 Picker');
    const guild = await createGuild(world, owner, 'F10 Picker');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.locator('textarea[aria-label^="Message #"]').first().waitFor({ timeout: 15000 });
      // Open the emoji picker from the composer.
      const smile = p.page.locator('button[aria-label="Add emoji"], button[aria-label="Emoji"]').first();
      await smile.click();
      await p.page.waitForSelector('.emoji-picker', { timeout: 8000 });
      eq(await p.page.locator('[data-testid="emoji-unlock-bar"], .emoji-unlock-bar').count(), 0, 'unlock bar removed');
      assert(!(await p.page.locator('.emoji-picker').innerText()).includes('Unlock every emoji'), 'unlock copy removed');
      // Switch to the GIF tab (button label or tab text).
      const gifTab = p.page.locator('.emoji-picker [data-testid="emoji-kind-tab-gif"], .emoji-picker button').filter({ hasText: /^GIFs?$/ }).first();
      await gifTab.click();
      await p.page.waitForSelector('[data-testid="gif-tab"]', { timeout: 10000 });
      eq(await p.page.locator('[data-testid="gif-packs"], .gif-pack-strip').count(), 0, 'GIF pack strip removed');
      const overflow = await p.page.evaluate(() => {
        const el = document.querySelector('[data-testid="gif-tab"]');
        return el ? { sw: el.scrollWidth, cw: el.clientWidth } : null;
      });
      if (overflow) assert(overflow.sw <= overflow.cw + 2, `GIF tab horizontal overflow: ${JSON.stringify(overflow)}`);
      await p.page.keyboard.press('Escape');
      await sleep(200);

      // Upload + send an image via the composer, then open the attachment menu entry.
      const imgName = `bd-${world.tag}.png`;
      await p.page.setInputFiles('input[aria-label="Upload files"]', [
        { name: imgName, mimeType: 'image/png', buffer: tinyPng() },
      ]);
      await p.page.waitForSelector(`.attach-item[data-name="${imgName}"]`, { timeout: 10000 });
      // The composer ignores submit while an upload is still in flight; wait
      // for the attachment to reach status=done before sending.
      await p.page.waitForSelector(`.attach-item[data-name="${imgName}"][data-status="done"]`, { timeout: 20000 });
      await p.page.locator('textarea[aria-label^="Message #"]').first().fill(`bd-img-${world.tag}`);
      await p.page.locator('textarea[aria-label^="Message #"]').first().press('Enter');
      const row = p.page.locator('.msg', { hasText: `bd-img-${world.tag}` }).first();
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      await p.page.locator('.context-menu-item', { hasText: 'Edit Attachment Details' }).click();
      await p.page.waitForSelector('.attachment-meta-modal', { timeout: 8000 });
      const modalText = await p.page.locator('.attachment-meta-modal').innerText();
      assert(!/ALT TEXT/i.test(modalText), `ALT TEXT still in attachment modal: ${modalText}`);
      eq(await p.page.locator('.attachment-meta-modal input[type="text"], .attachment-meta-modal input:not([type])').count(), 0, 'no alt text inputs');
      includes(modalText, 'Mark as spoiler', 'spoiler checkbox stays');
      includes(modalText, 'Mark attachments as spoilers.', 'spoiler subtitle');
      await p.page.locator('.attachment-meta-modal button:has-text("Save Changes")').click();
      await p.page.waitForSelector('.attachment-meta-modal', { state: 'detached', timeout: 8000 });
      // img alt attribute still present on the rendered image.
      const alt = await row.locator('img').first().getAttribute('alt');
      assert(alt && alt.length > 0, 'img alt attribute kept');
      return `no emoji unlock bar, no GIF pack strip (overflow ${overflow ? overflow.sw : 0}/${overflow ? overflow.cw : 0}); attachment modal has no ALT TEXT and keeps img alt`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] Forward modal lists Friends / Users and forwards to a user DM', async () => {
    const owner = await registerUser(world, 'f10fw', 'F10 Fwd');
    const friend = await registerUser(world, 'f10fx', 'F10 Fwd Friend');
    const guild = await createGuild(world, owner, 'F10 Fwd');
    // Make them friends through the API so the picker lists the user.
    const req = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: owner.token,
      body: { userId: friend.id },
    });
    assert([200, 201].includes(req.status), `friend request ${req.status}`);
    const reqId = req.data?.id || req.data?.request?.id;
    const acc = await api(world, `/api/friends/requests/${reqId}/accept`, { method: 'POST', token: friend.token });
    assert([200, 204].includes(acc.status), `friend accept ${acc.status}`);
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await sendComposer(p.page, `fwd-ui-${world.tag}`);
      const row = p.page.locator('.msg', { hasText: `fwd-ui-${world.tag}` }).first();
      await row.waitFor({ timeout: 15000 });
      await row.hover();
      await row.locator('[data-testid="msg-hover-forward"]').click();
      await p.page.waitForSelector('.forward-modal', { timeout: 8000 });
      await p.page.waitForSelector('[data-testid="forward-users"]', { timeout: 8000 });
      const groups = await p.page.locator('.forward-group-title').allInnerTexts();
      assert(
        groups.some((g) => /friends\s*\/\s*users/i.test(g)),
        `Friends / Users group missing: ${groups.join(' | ')}`
      );
      await p.page.locator(`[data-testid="forward-user-${friend.id}"]`).click();
      await p.page.waitForSelector('.forward-modal', { state: 'detached', timeout: 8000 });
      let dm = null;
      for (let i = 0; i < 20; i++) {
        const res = await api(world, '/api/dms', { token: friend.token });
        dm = (Array.isArray(res.data) ? res.data : []).find((c) => c.type === 1);
        if (dm) break;
        await sleep(250);
      }
      assert(dm, 'forward created a DM for the friend');
      const hist = await api(world, `/api/channels/${dm.id}/messages?limit=10`, { token: friend.token });
      assert(
        (hist.data || []).some((m) => String(m.content || '').includes(`fwd-ui-${world.tag}`) && m.forwardedFrom),
        'forwarded message present in the DM'
      );
      return `Forward modal lists Friends / Users; forwarding to ${friend.username} created DM ${dm.id}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F10] AT: Discord-style SearchPanel — compact input, focused-empty Filters promo, scope under input, channel-grouped results', async () => {
    const owner = await registerUser(world, 'atui', 'AT Owner');
    const guild = await createGuild(world, owner, 'AT Search Guild');
    const alpha = await createChannel(world, owner.token, guild.id, { name: 'at-alpha', type: 0 });
    const beta = await createChannel(world, owner.token, guild.id, { name: 'at-beta', type: 0 });
    assert(alpha.status === 201 && beta.status === 201, 'channels created');
    const token = `atsearch${world.tag}`;
    await postMessage(world, owner.token, alpha.data.id, { content: `${token} alpha hit` });
    await postMessage(world, owner.token, beta.data.id, { content: `${token} beta hit` });
    const p = await openGuildChannel(browser, world, owner.token, guild, alpha.data);
    try {
      await p.page.locator('.chat-header button[aria-label="Search"]').first().click();
      await p.page.waitForSelector('.search-panel', { timeout: 10000 });
      const input = p.page.locator('.search-panel input[aria-label="Search messages"]');
      await input.waitFor({ timeout: 8000 });
      // compact input: the search row should be a tight, single-line control
      const inputBox = await p.page.evaluate(() => {
        const row = document.querySelector('.search-panel .search-input-row');
        const r = row.getBoundingClientRect();
        const scope = document.querySelector('.search-panel .search-scope').getBoundingClientRect();
        const input = document.querySelector('.search-panel input[aria-label="Search messages"]').getBoundingClientRect();
        return { rowH: Math.round(r.height), scopeBelow: Math.round(scope.top - input.bottom), rowW: Math.round(r.width) };
      });
      assert(inputBox.rowH <= 38, `search input row not compact: ${inputBox.rowH}px`);
      assert(inputBox.scopeBelow >= -2 && inputBox.scopeBelow <= 24, `scope not under input: ${inputBox.scopeBelow}`);
      // focusing the empty input shows the Filters promo card rows (no click needed)
      await input.focus();
      await p.page.waitForSelector('.search-panel [data-testid="search-filters-dropdown"]', { timeout: 5000 });
      const promo = await p.page.evaluate(() => {
        const card = document.querySelector('.search-filters-dropdown');
        return {
          rows: [...card.querySelectorAll('.search-filters-row')].map((r) => (r.querySelector('.search-filters-row-title')?.innerText || '').trim()),
          promo: card.classList.contains('search-filters-promo'),
          hasSub: !!card.querySelector('.search-filters-row-sub'),
        };
      });
      assert(promo.promo, 'focused-empty dropdown is not marked as a promo card');
      for (const want of ['From a specific user', 'Sent in a specific channel', 'Includes a specific type of data', 'Mentions a specific user', 'More filters']) {
        assert(promo.rows.includes(want), `promo row missing "${want}" (${promo.rows.join(' | ')})`);
      }
      assert(promo.hasSub, 'promo rows missing token hints');
      // typing hides the promo
      await input.fill(token);
      await p.page.waitForFunction(() => !document.querySelector('.search-filters-dropdown'), null, { timeout: 5000 });
      // search → results grouped by channel
      await input.press('Enter');
      await p.page.waitForSelector('.search-group', { timeout: 10000 });
      const groups = await p.page.evaluate(() =>
        [...document.querySelectorAll('.search-group')].map((g) => ({
          name: (g.querySelector('.search-group-name')?.innerText || '').trim(),
          count: (g.querySelector('.search-group-count')?.innerText || '').trim(),
          rows: g.querySelectorAll('.search-result').length,
        }))
      );
      const names = groups.map((g) => g.name);
      assert(names.some((n) => n.includes('at-alpha')), `alpha group missing: ${names.join(', ')}`);
      assert(names.some((n) => n.includes('at-beta')), `beta group missing: ${names.join(', ')}`);
      assert(groups.every((g) => g.rows === Number(g.count)), `group counts mismatch: ${JSON.stringify(groups)}`);
      return `promo rows ${promo.rows.length}; scope ${inputBox.scopeBelow}px under input; ${groups.length} channel groups (${names.join(' / ')})`;
    } finally {
      await p.ctx.close();
    }
  });
}
