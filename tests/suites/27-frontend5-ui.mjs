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

async function localDatetime(page, offsetMs) {
  return page.evaluate((ms) => {
    const d = new Date(Date.now() + ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, offsetMs);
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
      await form.locator('button[type="submit"]').click();
      await waitToast(p.page, 'Post created');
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
      await clickMenu(p.page, /^Publish$/);
      await waitToast(p.page, 'Published');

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

  await t.check('[F5] bookmarks UI + Saved panel shows bookmarked message', async () => {
    const content = `qa-bm-${world.tag}`;
    const msg = await postMessage(world, owner.token, guild.generalId, { content });
    eq(msg.status, 201, 'bookmark fixture message');
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.click({ button: 'right' });
      await clickMenu(p.page, /^Bookmark$/);
      await waitToast(p.page, 'Message bookmarked');
      const bookmarks = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      assert(bookmarks.data.some((b) => (b.message?.id || b.messageId) === msg.data.id), 'bookmark not persisted');

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.click('[data-testid="dm-saved-link"]');
      await p.page.waitForSelector('[data-testid="saved-panel"]', { timeout: 10000 });
      const savedRow = p.page.locator('[data-testid="saved-panel"] .saved-row', { hasText: content });
      await savedRow.waitFor({ timeout: 10000 });
      includes(await savedRow.innerText(), content, 'saved bookmark row content');
      return 'right-click Bookmark toast + bookmark persisted; Saved Messages panel lists message';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] reminder modal sets a reminder + Saved panel lists it', async () => {
    const content = `qa-rem-${world.tag}`;
    const msg = await postMessage(world, owner.token, guild.generalId, { content });
    eq(msg.status, 201, 'reminder fixture message');
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      const row = p.page.locator('.msg', { hasText: content });
      await row.waitFor({ timeout: 12000 });
      await row.click({ button: 'right' });
      await p.page.locator('.context-menu-item:has-text("Bookmark with Reminder")').click();
      await p.page.waitForSelector('[data-testid="reminder-modal"]', { timeout: 8000 });
      const when = await localDatetime(p.page, 5 * 60 * 1000);
      await p.page.fill('#reminder-when', when);
      await p.page.locator('[data-testid="reminder-modal"] button[type="submit"]').click();
      await p.page.waitForSelector('[data-testid="reminder-modal"]', { state: 'detached', timeout: 8000 });
      await waitToast(p.page, 'Bookmark and reminder saved');
      const reminders = await api(world, '/api/users/@me/reminders', { token: owner.token });
      const rem = reminders.data.find((r) => r.messageId === msg.data.id);
      assert(rem, 'reminder not persisted from UI');
      assert(rem.reminderAt > Date.now(), 'reminderAt should be in the future');

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.click('[data-testid="dm-saved-link"]');
      await p.page.waitForSelector('[data-testid="saved-panel"]', { timeout: 10000 });
      await p.page.locator('[data-testid="saved-panel"] .saved-tab', { hasText: 'Reminders' }).click();
      await p.page.locator('[data-testid="saved-panel"] .saved-row', { hasText: content }).waitFor({
        timeout: 8000,
      });
      return `reminder modal saved ${new Date(rem.reminderAt).toISOString()}; listed in Saved → Reminders`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] reminder fires in UI toast + Saved panel shows Fired', async () => {
    const content = `qa-fire-${world.tag}`;
    const msg = await postMessage(world, member.token, guild.generalId, { content });
    eq(msg.status, 201, 'reminder fire message');
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      await sleep(400);
      const put = await api(world, `/api/messages/${msg.data.id}/bookmark`, {
        method: 'PUT',
        token: owner.token,
        body: { reminderAt: Date.now() + 1500 },
      });
      eq(put.status, 204, 'set near reminder');
      await p.page.waitForSelector(`.toast:has-text("Reminder: ${content}")`, { timeout: 15000 });

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.click('[data-testid="dm-saved-link"]');
      await p.page.waitForSelector('[data-testid="saved-panel"]', { timeout: 10000 });
      await p.page.locator('[data-testid="saved-panel"] .saved-tab', { hasText: 'Reminders' }).click();
      const row = p.page.locator('[data-testid="saved-panel"] .saved-row', { hasText: content });
      await row.waitFor({ timeout: 8000 });
      includes(await row.innerText(), 'Fired', 'fired reminder row label');
      return 'REMINDER_FIRE produced "Reminder: …" toast; Saved panel shows Fired row';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F5] scheduled messages: Send Later trimmed from composer menu; Saved panel Cancel still works', async () => {
    // Send Later was deliberately trimmed from the composer "+" menu in the
    // Discord-shaped overhaul. Assert it is gone, then exercise the surviving
    // Saved → Scheduled cancel path (message created via API) so the feature's
    // remaining UI surface is still covered.
    const content = `qa-sched-ui-${world.tag}`;
    const p = await openGuildChannel(browser, world, owner.token, guild, general);
    try {
      await p.page.fill('textarea[aria-label^="Message #"]', content);
      await p.page.click('button[aria-label="More options"]');
      await p.page.waitForSelector('.composer-menu', { timeout: 8000 });
      const menuText = await p.page.locator('.composer-menu').innerText();
      assert(!/send later/i.test(menuText), `Send Later still in composer menu: ${menuText}`);
      assert((await p.page.locator('[data-testid="composer-send-later"]').count()) === 0, 'Send Later testid still present');
      await p.page.keyboard.press('Escape');

      const when = Date.now() + 2 * 60 * 1000;
      const created = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content, scheduledAt: when },
      });
      eq(created.status, 201, 'create scheduled message fixture');
      const sched = created.data;

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.click('[data-testid="dm-saved-link"]');
      await p.page.waitForSelector('[data-testid="saved-panel"]', { timeout: 10000 });
      await p.page.locator('[data-testid="saved-panel"] .saved-tab', { hasText: 'Scheduled' }).click();
      const row = p.page.locator('[data-testid="saved-panel"] .saved-row', { hasText: content });
      await row.waitFor({ timeout: 10000 });
      const pending = await api(world, '/api/users/@me/scheduled-messages?status=PENDING', { token: owner.token });
      assert(pending.data.find((s) => s.content === content), 'scheduled message not listed PENDING');

      await row.locator('button', { hasText: 'Cancel' }).click();
      await waitToast(p.page, 'Scheduled message cancelled');
      await p.page.waitForFunction(
        (text) => ![...document.querySelectorAll('[data-testid="saved-panel"] .saved-row')].some((el) =>
          (el.textContent || '').includes(text)
        ),
        content,
        { timeout: 8000 }
      );
      const canceled = await api(world, '/api/users/@me/scheduled-messages?status=CANCELED', { token: owner.token });
      assert(canceled.data.some((s) => s.id === sched.id), 'scheduled row not CANCELED');
      const stillPending = await api(world, '/api/users/@me/scheduled-messages?status=PENDING', { token: owner.token });
      assert(!stillPending.data.some((s) => s.id === sched.id), 'canceled row still pending');
      return `Send Later UI trimmed from composer menu (confirmed absent); Saved panel Cancel → toast + CANCELED for ${sched.id}`;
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

  await t.check('[F5] private profile UI: friends-only hides bio/connections in profile popout', async () => {
    const target = await registerUser(world, 'f5pt', 'F5 Priv Target');
    const other = await registerUser(world, 'f5pv', 'F5 Priv Viewer');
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
      await tp.page.selectOption('#settings-profile-visibility', 'friends');
      await tp.page.click('.settings-save-row button[type="submit"]');
      let me = null;
      for (let i = 0; i < 40; i++) {
        me = await api(world, '/api/users/@me', { token: target.token });
        if (me.data.profileVisibility === 'friends') break;
        await sleep(250);
      }
      eq(me.data.profileVisibility, 'friends', 'profileVisibility saved from settings');
    } finally {
      await tp.ctx.close();
    }

    const vp = await openGuildChannel(browser, world, other.token, pg, pgGeneral);
    try {
      const row = vp.page.locator('.member-row', { hasText: target.displayName });
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await clickMenu(vp.page, /^View Profile$/);
      const pop = vp.page.locator('.profile-popout');
      await pop.waitFor({ timeout: 10000 });
      // ProfilePopout resolves the privacy-aware full user asynchronously;
      // wait for the hidden-bio notice / profile fetch to settle.
      await vp.page.waitForFunction(
        () => {
          const el = document.querySelector('.profile-popout .profile-bio');
          return !!(el && (el.textContent || '').includes('This person keeps their bio private.'));
        },
        null,
        { timeout: 10000 }
      );
      const bioText = await pop.locator('.profile-bio').innerText().catch(() => '');
      const connCount = await pop.locator('.profile-connection').count();
      const problems = [];
      if (!bioText.includes('This person keeps their bio private.') || bioText.includes(bio)) {
        problems.push(`bio: expected hidden notice, got ${JSON.stringify(bioText.slice(0, 160))}`);
      }
      if (connCount !== 0) problems.push(`connections: expected 0, got ${connCount}`);
      assert(problems.length === 0, `friends-only popout leaked/omitted notices: ${problems.join(' | ')}`);
      return 'friends-only visibility hides bio behind notice and connections from non-friend viewer';
    } finally {
      await vp.ctx.close();
    }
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

  await t.check('[F5] invite landing /join/:code logged-out shows guild/channel, hands off to login', async () => {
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
      includes(landing, `#${general.name}`, 'invite landing channel name');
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
      return `logged-out /join displayed ${guild.name} / #${general.name}; Log In to Join → /login with pending_invite`;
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
