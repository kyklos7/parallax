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

async function openSettings(page) {
  await page.click('button[aria-label="User settings"]');
  await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
}

async function clickMenu(page, label) {
  const item = page.locator('.context-menu-item').filter({
    has: page.locator('.context-menu-label', { hasText: label }),
  });
  await item.first().waitFor({ timeout: 8000 });
  await item.first().click();
}

async function waitToast(page, text, timeout = 12000) {
  await page.waitForSelector(`.toast:has-text("${text}")`, { timeout });
}

/**
 * Toasts auto-dismiss after 4s, so under load a post-click waitForSelector can
 * miss one that already appeared. Record any toast text from before the click
 * with a MutationObserver, then poll that log (same assertion, no sleeps).
 */
async function installToastRecorder(page) {
  await page.evaluate(() => {
    window.__qaToasts = [];
    const push = () => {
      document.querySelectorAll('.toast').forEach((el) => {
        const t = (el.textContent || '').trim();
        if (t && !window.__qaToasts.includes(t)) window.__qaToasts.push(t);
      });
    };
    push();
    const obs = new MutationObserver(push);
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.__qaToastObs = obs;
  });
}

async function waitRecordedToast(page, text, timeout = 20000) {
  await page.waitForFunction(
    (needle) => (window.__qaToasts || []).some((t) => t.includes(needle)),
    text,
    { timeout }
  );
}

export default async function frontend5UiSuite({ world, browser, t }) {
  const owner = await registerUser(world, 'f5o', 'F5 Owner');
  const member = await registerUser(world, 'f5m', 'F5 Member');
  const viewer = await registerUser(world, 'f5v', 'F5 Viewer');
  const guild = await createGuild(world, owner, 'F5 Main');
  await addMember(world, guild, owner, member);
  await addMember(world, guild, owner, viewer);
  const general = (await api(world, `/api/guilds/${guild.id}`, { token: owner.token })).data.channels.find(
    (c) => c.id === guild.generalId
  ) || { id: guild.generalId, name: 'general' };

  const forumRes = await createChannel(world, owner.token, guild.id, {
    name: `qa-forum-${world.tag}`,
    type: 15,
  });
  eq(forumRes.status, 201, 'forum channel create');
  const forum = forumRes.data;
  const tagIdeaRes = await api(world, `/api/channels/${forum.id}/tags`, {
    method: 'POST',
    token: owner.token,
    body: { name: 'Idea', emoji: '💡' },
  });
  eq(tagIdeaRes.status, 201, 'forum tag Idea');
  const tagIdea = tagIdeaRes.data;
  const tagQRes = await api(world, `/api/channels/${forum.id}/tags`, {
    method: 'POST',
    token: owner.token,
    body: { name: 'Question', emoji: '❓' },
  });
  eq(tagQRes.status, 201, 'forum tag Question');
  const tagQ = tagQRes.data;

  const annRes = await createChannel(world, owner.token, guild.id, {
    name: `qa-ann-${world.tag}`,
    type: 5,
  });
  eq(annRes.status, 201, 'announcement channel create');
  const ann = annRes.data;
  const targetRes = await createChannel(world, owner.token, guild.id, {
    name: `qa-ann-target-${world.tag}`,
    type: 0,
  });
  eq(targetRes.status, 201, 'announcement target create');
  const target = targetRes.data;

  const spoilerRes = await createChannel(world, owner.token, guild.id, {
    name: `qa-spoiler-${world.tag}`,
    type: 0,
  });
  eq(spoilerRes.status, 201, 'spoiler channel create');
  const spoiler = spoilerRes.data;

  await t.check('[F5] forums UI: create tagged post, list/filter by tag', async () => {
    const postTitle = `QA Forum Post ${world.tag}`;
    const postBody = `Forum body ${world.tag}`;
    const p = await newPage(browser, { token: owner.token });
    try {
      await p.page.goto(`${world.web}/channels/${guild.id}/${forum.id}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('[data-testid="forum-view"]', { timeout: 20000 });
      await p.page.click('[data-testid="forum-new-post"]');
      const form = p.page.locator('[data-testid="forum-create-form"]');
      await form.waitFor({ timeout: 8000 });
      await p.page.fill('#forum-post-title', postTitle);
      await p.page.fill('#forum-post-body', postBody);
      await form.locator('.forum-tag', { hasText: 'Idea' }).click();
      await installToastRecorder(p.page);
      await form.locator('button[type="submit"]').click();
      await waitRecordedToast(p.page, 'Post created');
      // The new post opens its thread panel; close it to inspect the list.
      const closeThread = p.page.locator('button[aria-label="Close thread panel"]');
      if (await closeThread.count()) await closeThread.click();
      const card = p.page.locator('.forum-post-card', { hasText: postTitle });
      await card.waitFor({ timeout: 10000 });
      includes(await card.innerText(), 'Idea', 'new post tag chip');
      includes(await card.innerText(), 'Idea', 'tag label');

      await p.page.locator('.forum-toolbar .forum-tag', { hasText: 'Question' }).click();
      await p.page.waitForSelector('.forum-empty:has-text("No posts match those filters")', { timeout: 8000 });
      await p.page.locator('.forum-toolbar .forum-tag', { hasText: 'Idea' }).click();
      await p.page.locator('.forum-post-card', { hasText: postTitle }).waitFor({ timeout: 8000 });

      const threads = await api(world, `/api/channels/${forum.id}/threads`, { token: owner.token });
      eq(threads.status, 200, 'forum threads API');
      const thread = threads.data.find((x) => x.name === postTitle);
      assert(thread, 'created forum post missing from API threads');
      const applied = thread.threadMetadata?.appliedTags || [];
      assert(applied.includes(tagIdea.id), `post missing Idea tag: ${JSON.stringify(applied)}`);
      assert(!applied.includes(tagQ.id), 'post unexpectedly has Question tag');
      return `created "${postTitle}" with tag Idea; tag filter hides/shows post; API thread has appliedTags`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] announcement UI: follow into channel + Publish crosspost rendered in target', async () => {
    const content = `qa-announce-${world.tag}`;
    const p = await openGuildChannel(browser, world, owner.token, guild, ann);
    try {
      await p.page.waitForSelector('[data-testid="announcement-open"]', { timeout: 15000 });
      await p.page.click('[data-testid="announcement-open"]');
      await p.page.waitForSelector('[data-testid="announcement-panel"]', { timeout: 8000 });
      await p.page.selectOption('#announcement-target', target.id);
      await p.page.locator('.announcement-follow-form button[type="submit"]').click();
      await p.page.locator('.announcement-followers-list .saved-row', { hasText: target.name }).waitFor({
        timeout: 10000,
      });
      const followers = await api(world, `/api/channels/${ann.id}/followers`, { token: owner.token });
      eq(followers.status, 200, 'followers API');
      assert(followers.data.some((f) => f.targetChannelId === target.id), 'follower not persisted');
      await p.page.locator('.announcement-modal button[aria-label="Close"]').click();

      await p.page.fill('textarea[aria-label^="Message #"]', content);
      await p.page.press('textarea[aria-label^="Message #"]', 'Enter');
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.click({ button: 'right' });
      await installToastRecorder(p.page);
      const publishResp = p.page.waitForResponse(
        (r) => /\/crosspost$/.test(r.url()) && r.request().method() === 'POST',
        { timeout: 20000 }
      );
      await clickMenu(p.page, /^Publish$/);
      const publishRes = await publishResp;
      eq(publishRes.status(), 201, 'crosspost API status');
      await waitRecordedToast(p.page, 'Published');

      const targetMsgs = await api(world, `/api/channels/${target.id}/messages?limit=50`, { token: owner.token });
      const copy = targetMsgs.data.find((m) => m.content === content);
      assert(copy, 'crossposted message missing from target API');
      eq(copy.forwardedFrom?.crossposted, true, 'target copy forwardedFrom.crossposted');

      await p.page.goto(`${world.web}/channels/${guild.id}/${target.id}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      await p.page.locator('.msg-content', { hasText: content }).first().waitFor({ timeout: 12000 });
      return `followed #${ann.name} into #${target.name}; Publish toast + target copy rendered`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] bookmark/reminder/schedule options removed from message + composer menus; no Saved panel', async () => {
    const content = `qa-bm-${world.tag}`;
    const msg = await postMessage(world, owner.token, guild.generalId, { content });
    eq(msg.status, 201, 'bookmark fixture message');
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const menuText = await p.page.locator('.context-menu').innerText();
      assert(!/bookmark/i.test(menuText), `Bookmark item still in message menu: ${menuText}`);
      assert(!/remind/i.test(menuText), `Reminder item still in message menu: ${menuText}`);
      await p.page.keyboard.press('Escape');

      // Composer "+" menu no longer offers Schedule Message / Send Later.
      await p.page.fill('textarea[aria-label^="Message #"]', content);
      await p.page.click('button[aria-label="More options"]');
      await p.page.waitForSelector('.composer-menu', { timeout: 8000 });
      const composerText = await p.page.locator('.composer-menu').innerText();
      assert(!/schedule/i.test(composerText), `Schedule item still in composer menu: ${composerText}`);
      assert(!/send later/i.test(composerText), `Send Later still in composer menu: ${composerText}`);
      assert((await p.page.locator('[data-testid="composer-schedule-msg"]').count()) === 0, 'schedule testid still present');
      assert((await p.page.locator('[data-testid="composer-send-later"]').count()) === 0, 'Send Later testid still present');
      await p.page.keyboard.press('Escape');

      // Friends/DM sidebar has no Saved entry or Saved link.
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      assert((await p.page.locator('[data-testid="dm-saved-link"]').count()) === 0, 'dm-saved-link still present');
      assert((await p.page.locator('[data-testid="saved-panel"]').count()) === 0, 'saved-panel still present');
      assert((await p.page.locator('.dm-tab', { hasText: 'Saved' }).count()) === 0, 'Saved DM tab still present');

      const bookmarks = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      eq(bookmarks.status, 404, 'bookmarks API gone');
      const reminders = await api(world, '/api/users/@me/reminders', { token: owner.token });
      eq(reminders.status, 404, 'reminders API gone');
      const sched = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content, scheduledAt: Date.now() + 600000 },
      });
      eq(sched.status, 404, 'scheduled API gone');
      return 'message + composer menus show no Bookmark/Remind/Schedule; no Saved panel/link/tab; APIs 404';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] inbox removed: no Inbox header button, NotificationsView gone, Threads icon intact', async () => {
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      assert((await p.page.locator('button[aria-label="Inbox"]').count()) === 0, 'Inbox header button still present');
      assert((await p.page.locator('button[aria-label="Threads"]').count()) > 0, 'Threads header button missing');
      const inbox = await api(world, '/api/users/@me/inbox', { token: owner.token });
      eq(inbox.status, 404, 'inbox API gone');
      const inboxRead = await api(world, '/api/users/@me/inbox/read', {
        method: 'POST',
        token: owner.token,
        body: {},
      });
      eq(inboxRead.status, 404, 'inbox read API gone');
      return 'no Inbox button; Threads button present; inbox APIs 404';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] pinned channel (trimmed section) + pinned DM still above Direct Messages', async () => {
    const pinOwner = await registerUser(world, 'f5po', 'F5 Pin Owner');
    const pinOther = await registerUser(world, 'f5pp', 'F5 Pin Pal');
    const pinGuild = await createGuild(world, pinOwner, 'F5 Pins');
    const secondRes = await createChannel(world, pinOwner.token, pinGuild.id, {
      name: `qa-pin-${world.tag}`,
      type: 0,
    });
    eq(secondRes.status, 201, 'pin second channel');
    const second = secondRes.data;
    const dmRes = await api(world, '/api/dms', {
      method: 'POST',
      token: pinOwner.token,
      body: { recipientId: pinOther.id },
    });
    assert([200, 201].includes(dmRes.status), `pin DM create ${dmRes.status}`);
    const dm = dmRes.data;
    const p = await openGuildChannel(browser, world, pinOwner.token, pinGuild, {
      id: pinGuild.generalId,
      name: 'general',
    });
    try {
      const row = p.page.locator('.channel-row', { hasText: second.name });
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await clickMenu(p.page, /^(Pin Channel to Top|Unpin Channel from Top)$/);
      // The pinned-channels section was removed on purpose in the Discord-shaped
      // overhaul (non-Discord). Pin Channel remains in the channel menu and still
      // persists the pref; assert the section is gone and the pref is saved.
      await p.page.waitForFunction(
        () => document.querySelectorAll('.channel-row').length > 0 && !document.querySelector('.pinned-category'),
        null,
        { timeout: 5000 }
      );
      assert((await p.page.locator('.pinned-category').count()) === 0, 'pinned-category section should be trimmed');
      let me = null;
      for (let i = 0; i < 24; i++) {
        me = await api(world, '/api/users/@me', { token: pinOwner.token });
        if (me.data.pinnedChannels.includes(second.id)) break;
        await sleep(250);
      }
      assert(me.data.pinnedChannels.includes(second.id), 'pinnedChannels not persisted');

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      const dmRow = p.page.locator(`.dm-row[title="${pinOther.displayName}"]`);
      await dmRow.waitFor({ timeout: 12000 });
      await dmRow.click({ button: 'right' });
      await clickMenu(p.page, /^Pin Conversation$/);
      await p.page.waitForSelector(`[data-testid="pinned-dms"] .dm-row[title="${pinOther.displayName}"]`, {
        timeout: 8000,
      });
      const heads = (await p.page.locator('.dm-sidebar .dm-list-head').allInnerTexts()).map((t) => t.trim());
      const pinHead = heads.indexOf('Pinned');
      const dmHead = heads.indexOf('Direct Messages');
      assert(pinHead >= 0 && dmHead >= 0 && pinHead < dmHead, `pinned DM section not above Direct Messages: ${heads.join(',')}`);
      for (let i = 0; i < 24; i++) {
        me = await api(world, '/api/users/@me', { token: pinOwner.token });
        if (me.data.pinnedDms.includes(dm.id)) break;
        await sleep(250);
      }
      assert(me.data.pinnedDms.includes(dm.id), 'pinnedDms not persisted');
      return `pinned-channels section trimmed (Pin Channel still offered + API pref persisted); pinned DM above Direct Messages; API prefs persisted`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] friend request note UI: optional note shown on pending request', async () => {
    const sender = await registerUser(world, 'f5fn', 'F5 Friend A');
    const recipient = await registerUser(world, 'f5fr', 'F5 Friend B');
    const note = `QA note ${world.tag}`;
    const p = await newPage(browser, { token: sender.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.click('[data-testid="add-friend-toggle"]');
      await p.page.fill('#add-friend-input', recipient.username);
      await p.page.fill('#add-friend-note', note);
      await p.page.click('button:has-text("Send Friend Request")');
      await p.page.waitForSelector('.friends-add-msg', { timeout: 10000 });
      await p.page.click('.friends-tab:has-text("Pending")');
      await p.page.locator('[data-testid="friend-request-note"]', { hasText: note }).waitFor({ timeout: 8000 });
      const incoming = await api(world, '/api/friends', { token: recipient.token });
      const req = incoming.data.incoming.find((r) => r.from?.id === sender.user.id);
      assert(req, 'incoming friend request missing');
      eq(req.note, note, 'persisted friend request note');
      return `note "${note}" shown in Pending request row and persisted in DTO`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] private profile UI: people-in-my-servers shows full profile to shared-server viewer', async () => {
    const target = await registerUser(world, 'f5pt', 'F5 Priv Target');
    const other = await registerUser(world, 'f5pv', 'F5 Priv Viewer');
    const outsider = await registerUser(world, 'f5px', 'F5 Priv Outsider');
    const pg = await createGuild(world, owner, 'F5 Privacy');
    await addMember(world, pg, owner, target);
    await addMember(world, pg, owner, other);
    const bio = `qa-private-bio-${world.tag}`;
    const connUrl = `https://example.com/qa-private-${world.tag}`;
    const pgGeneral = (await api(world, `/api/guilds/${pg.id}`, { token: owner.token })).data.channels.find(
      (c) => c.id === pg.generalId
    ) || { id: pg.generalId, name: 'general' };
    const bioPatch = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { bio },
    });
    eq(bioPatch.status, 200, 'set private bio');
    const conn = await api(world, '/api/users/@me/connections', {
      method: 'POST',
      token: target.token,
      body: { type: 'website', url: connUrl, name: 'Private Site', visibility: 1 },
    });
    eq(conn.status, 201, 'set private connection');

    const tp = await newPage(browser, { token: target.token });
    try {
      await tp.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await tp.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(tp.page);
      // Profile visibility + bio/status moved to the Profiles pane (settings IA overhaul).
      await tp.page.click('.settings-nav-item:has-text("Profiles")');
      const visOptions = await tp.page.$$eval('#settings-profile-visibility option', (opts) =>
        opts.map((o) => o.value)
      );
      eq(visOptions.join(','), 'everyone,small_servers', 'profile visibility options are the two-option contract');
      await tp.page.selectOption('#settings-profile-visibility', 'small_servers');
      await tp.page.click('.settings-save-row button[type="submit"]');
      let me = null;
      for (let i = 0; i < 40; i++) {
        me = await api(world, '/api/users/@me', { token: target.token });
        if (me.data.profileVisibility === 'small_servers') break;
        await sleep(250);
      }
      eq(me.data.profileVisibility, 'small_servers', 'profileVisibility saved from settings');
    } finally {
      await tp.ctx.close();
    }

    // A viewer sharing a server with the target sees the full profile in the popout.
    const vp = await openGuildChannel(browser, world, other.token, pg, pgGeneral);
    try {
      const row = vp.page.locator('.member-row', { hasText: target.displayName });
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await clickMenu(vp.page, /^View Profile$/);
      const pop = vp.page.locator('.profile-popout');
      await pop.waitFor({ timeout: 10000 });
      await vp.page.waitForFunction(
        () => {
          const el = document.querySelector('.profile-popout .profile-bio');
          return !!(el && (el.textContent || '').includes('qa-private-bio-'));
        },
        null,
        { timeout: 10000 }
      );
      // Connections load in a separate request after the profile itself.
      await pop.locator('.profile-connection').first().waitFor({ timeout: 10000 }).catch(() => {});
      const bioText = await pop.locator('.profile-bio').innerText();
      const connCount = await pop.locator('.profile-connection').count();
      const problems = [];
      if (!bioText.includes(bio)) problems.push(`bio: expected visible bio, got ${JSON.stringify(bioText.slice(0, 120))}`);
      if (connCount !== 1) problems.push(`connections: expected 1, got ${connCount}`);
      assert(problems.length === 0, `shared-server popout wrong: ${problems.join(' | ')}`);
    } finally {
      await vp.ctx.close();
    }

    // A viewer who shares no server sees the profile hidden.
    const hidden = await api(world, `/api/users/${target.id}`, { token: outsider.token });
    eq(hidden.status, 200, 'hidden profile status');
    eq(hidden.data.bioHidden, true, 'non-shared viewer sees hidden bio');
    eq(hidden.data.bio, '', 'non-shared viewer bio blank');
    return 'people-in-my-servers: two-option dropdown, shared-server popout shows bio+connection, non-shared viewer hidden';
  });

  await t.check('[F5] spoiler channel shows gate, Reveal Channel persists and reveals messages', async () => {
    const content = `qa-spoiler-msg-${world.tag}`;
    const msg = await postMessage(world, owner.token, spoiler.id, { content });
    eq(msg.status, 201, 'spoiler message seed');
    const p = await openGuildChannel(browser, world, owner.token, guild, spoiler);
    try {
      await p.page.waitForSelector('[data-testid="spoiler-gate"]', { timeout: 12000 });
      includes(await p.page.locator('[data-testid="spoiler-gate"]').innerText(), 'Spoiler channel', 'gate title');
      assert(
        !(await p.page.evaluate((id) => localStorage.getItem(`parallax_spoiler:${id}`), spoiler.id)),
        'spoiler reveal should not be stored before click'
      );
      await p.page.locator('[data-testid="spoiler-gate"] button', { hasText: 'Reveal Channel' }).click();
      await p.page.waitForSelector('[data-testid="spoiler-gate"]', { state: 'detached', timeout: 8000 });
      const stored = await p.page.evaluate((id) => localStorage.getItem(`parallax_spoiler:${id}`), spoiler.id);
      eq(stored, '1', 'spoiler reveal stored');
      await p.page.locator('.msg-content', { hasText: content }).first().waitFor({ timeout: 8000 });
      return 'spoiler gate shown; Reveal Channel sets localStorage and reveals message';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] invite landing /join/:code logged-out shows guild name + CTAs (server-wide invite), hands off to login', async () => {
    const inv = await createInvite(world, guild, owner);
    assert(inv.code, 'invite code missing');
    const p = await newPage(browser);
    try {
      await p.page.goto(`${world.web}/join/${encodeURIComponent(inv.code)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('[data-testid="invite-landing"]', { timeout: 15000 });
      await p.page.waitForSelector('.invite-landing-guild, .invite-landing-error', { timeout: 12000 });
      const landing = await p.page.locator('[data-testid="invite-landing"]').innerText();
      includes(landing, guild.name, 'invite landing guild name');
      // Invites are server-wide now: landing shows the guild and the generic
      // subtitle, never a per-channel '#name' label.
      assert(!landing.includes(`#${general.name}`), `server-wide invite landing still shows a channel label: ${landing}`);
      includes(landing, 'A new place to hang out', 'invite landing generic subtitle');
      assert((await p.page.locator('button', { hasText: 'Log In to Join' }).count()) >= 1, 'Log In to Join button missing');
      assert((await p.page.locator('button', { hasText: 'Create an account' }).count()) >= 1, 'Create account button missing');

      await p.page.locator('button', { hasText: 'Log In to Join' }).click();
      await p.page.waitForURL((u) => u.pathname === '/login', { timeout: 10000 });
      await p.page.waitForSelector('#login', { timeout: 10000 });
      eq(
        await p.page.evaluate(() => localStorage.getItem('parallax_pending_invite')),
        inv.code,
        'pending_invite stored'
      );
      return `logged-out /join displayed ${guild.name} with generic server-wide subtitle (no #channel); Log In to Join → /login with pending_invite`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] invite preview card appears on auth page after /join handoff', async () => {
    const inv = await createInvite(world, guild, owner);
    const p = await newPage(browser);
    try {
      await p.page.goto(`${world.web}/join/${encodeURIComponent(inv.code)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('[data-testid="invite-landing"]', { timeout: 15000 });
      await p.page.locator('button', { hasText: 'Log In to Join' }).click();
      await p.page.waitForURL((u) => u.pathname === '/login', { timeout: 10000 });
      await p.page.waitForSelector('#login', { timeout: 10000 });
      await p.page.waitForSelector('[data-testid="invite-peek"]', { timeout: 8000 });
      const peek = await p.page.locator('[data-testid="invite-peek"]').innerText();
      includes(peek, guild.name, 'invite peek guild name');
      return `login page shows invite preview for ${guild.name}`;
    } finally {
      await p.ctx.close();
    }
  });
}
