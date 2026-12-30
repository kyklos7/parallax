import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, waitForMessage, waitGatewayReady } from '../lib/helpers.mjs';
import {
  jwtPayload,
  registerUser,
  sleep,
  wsClient,
} from '../lib/p2.mjs';

async function sendViaComposer(page, text) {
  const ta = page.locator('.composer textarea').first();
  await ta.click();
  await ta.fill(text);
  await ta.press('Enter');
}

export default async function friendsDmsUiSuite({ world, browser, t }) {
  const A = await registerUser(world, 'fr1', 'Friend A');
  const B = await registerUser(world, 'fr2', 'Friend B');
  const C = await registerUser(world, 'fr3', 'Friend C');
  const D = await registerUser(world, 'fr4', 'Friend D');
  const E = await registerUser(world, 'fr5', 'Friend E');
  const F = await registerUser(world, 'fr6', 'Friend F');

  // A<->B and A<->C are friends; E has a pending incoming request to A.
  for (const other of [B, C]) {
    const req = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: A.token,
      body: { username: other.username },
    });
    assert(req.status === 201, `friend request A→${other.prefix} ${req.status}`);
    const acc = await api(world, `/api/friends/requests/${req.data.id}/accept`, {
      method: 'POST',
      token: other.token,
      body: {},
    });
    assert(acc.status === 200, `accept A↔${other.prefix} ${acc.status}`);
  }
  const eReq = await api(world, '/api/friends/requests', {
    method: 'POST',
    token: E.token,
    body: { username: A.username },
  });
  assert(eReq.status === 201, `E→A request ${eReq.status}`);

  let ctxA = null;
  let ctxB = null;
  let pageA = null;
  let pageB = null;
  let dmId = null;
  let dmMsg4 = null;
  let errorsA = null;
  let errorsB = null;

  try {
    await t.check('[B3] friends home renders tabs Online/All/Pending/Blocked', async () => {
      const a = await newPage(browser, { token: A.token });
      ctxA = a.ctx;
      pageA = a.page;
      errorsA = a.errors;
      const b = await newPage(browser, { token: B.token });
      ctxB = b.ctx;
      pageB = b.page;
      errorsB = b.errors;
      for (const page of [pageA, pageB]) {
        await page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      }
      const tabs = await pageA.locator('.friends-tab').allInnerTexts();
      for (const label of ['Friends', 'Online', 'All', 'Pending']) {
        assert(tabs.some((x) => x.trim().startsWith(label)), `missing tab ${label}: ${tabs.join('|')}`);
      }
      await pageA.click('[data-testid="friends-menu-btn"]');
      await pageA.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      assert(
        (await pageA.locator('.context-menu-item', { hasText: 'Blocked' }).count()) >= 1,
        'Blocked tab moved to the Friends kebab menu'
      );
      const menuItems = await pageA.locator('.context-menu-item').allInnerTexts();
      assert(
        !menuItems.some((x) => /Message Request/i.test(x)),
        `Message Requests still in Friends menu: ${menuItems.join(' | ')}`
      );
      eq(await pageA.locator('.friends-tab', { hasText: /Requests/i }).count(), 0, 'no requests tab');
      await pageA.keyboard.press('Escape');
      assert(await pageA.locator('.dm-sidebar').isVisible(), 'DM sidebar not visible on Friends');
      await pageA.click('.friends-tab:has-text("All")');
      await pageA.locator('.friend-row', { hasText: B.displayName }).waitFor({ timeout: 10000 });
      await pageA.locator('.friend-row', { hasText: C.displayName }).waitFor({ timeout: 10000 });
      return `tabs: ${tabs.map((s) => s.replace(/\s+/g, ' ').trim()).join(' | ')}; kebab: ${menuItems.join(', ')}`;
    });

    await t.check('[B1] add friend by username via UI (outgoing request)', async () => {
      await pageA.click('[data-testid="add-friend-toggle"]');
      await pageA.fill('#add-friend-input', D.username);
      await pageA.click('button:has-text("Send Friend Request")');
      await pageA.waitForSelector('.friends-add-msg', { timeout: 10000 });
      const msg = (await pageA.locator('.friends-add-msg').innerText()).trim();
      includes(msg, 'Friend request sent to', 'add friend message');
      await pageA.click('.friends-tab:has-text("Pending")');
      await pageA.locator('.friend-row', { hasText: D.displayName }).waitFor({ timeout: 10000 });
      const f = await api(world, '/api/friends', { token: A.token });
      assert(
        f.data.outgoing.some((r) => (r.to?.id || r.to) === D.user.id || r.to?.username === D.username),
        'outgoing request missing via API'
      );
      return msg;
    });

    await t.check('[B2] accept incoming friend request via UI', async () => {
      await pageA.click('.friends-tab:has-text("Pending")');
      const row = pageA.locator('.friend-row', { hasText: E.displayName });
      await row.waitFor({ timeout: 10000 });
      await row.locator('button:has-text("Accept")').click();
      await pageA.waitForFunction(
        (name) => {
          const rows = [...document.querySelectorAll('.friend-row')];
          return !rows.some((r) => (r.textContent || '').includes(name) && (r.textContent || '').includes('wants to be friends'));
        },
        E.displayName,
        { timeout: 12000 }
      );
      await pageA.click('.friends-tab:has-text("All")');
      await pageA.locator('.friend-row', { hasText: E.displayName }).waitFor({ timeout: 10000 });
      const f = await api(world, '/api/friends', { token: A.token });
      assert(f.data.friends.some((x) => x.user.id === E.user.id), 'E not in friends after accept');
      return 'incoming request accepted; E now in All tab';
    });

    await t.check('[B7][E3] open DM from friend row; realtime send/receive both ways', async () => {
      await pageA.click('.friends-tab:has-text("All")');
      const rowB = pageA.locator('.friend-row', { hasText: B.displayName });
      await rowB.locator(`button[aria-label="Message ${B.displayName}"]`).click();
      await pageA.waitForURL((u) => /^\/channels\/@me\/\d+$/.test(u.pathname), { timeout: 15000 });
      dmId = new URL(pageA.url()).pathname.split('/').pop();
      await pageA.waitForSelector('.dm-chat-header', { timeout: 10000 });
      await pageA.waitForFunction(
        (name) => (document.querySelector('.dm-chat-header .chat-header-name')?.textContent || '').trim() === name,
        B.displayName,
        { timeout: 10000 }
      );
      // Presence is a server-pushed fact: wait for B's gateway to be ready and
      // for the header to reflect Online rather than sampling immediately.
      await pageA.waitForFunction(
        () => {
          const el = document.querySelector('.dm-header-status');
          return !!el && /Online/i.test(el.textContent || '');
        },
        undefined,
        { timeout: 15000 }
      );
      const status = (await pageA.locator('.dm-header-status').innerText()).trim();
      includes(status, 'Online', 'DM header presence');

      const m1 = `qa-dm-a-${world.tag}`;
      await sendViaComposer(pageA, m1);
      await waitForMessage(pageA, m1, 10000);

      await pageB.goto(`${world.web}/channels/@me/${dmId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await pageB.waitForSelector('.dm-chat-header', { timeout: 15000 });
      await waitForMessage(pageB, m1, 15000);

      const m2 = `qa-dm-b-${world.tag}`;
      await sendViaComposer(pageB, m2);
      await waitForMessage(pageA, m2, 12000);

      const m3 = `qa-dm-a2-${world.tag}`;
      await sendViaComposer(pageA, m3);
      await waitForMessage(pageB, m3, 12000);
      return `DM ${dmId}; header "${status}"; A→B, B→A, A→B realtime`;
    });

    await t.check('[H10][E22] unread badge + read ack clears badge (CHANNEL_ACK)', async () => {
      await pageB.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await pageB.waitForSelector('[data-testid="friends-page"]', { timeout: 15000 });
      const dmRow = pageB.locator('.dm-row', { hasText: A.displayName });
      await dmRow.waitFor({ timeout: 15000 });
      // Wait for B's gateway READY frame so the realtime MESSAGE_CREATE is
      // guaranteed to be delivered while B is subscribed.
      await waitGatewayReady(pageB, 20000);

      dmMsg4 = `qa-dm-unread-${world.tag}`;
      await sendViaComposer(pageA, dmMsg4);
      await waitForMessage(pageA, dmMsg4, 10000);

      await pageB.waitForFunction(
        (name) => {
          const row = [...document.querySelectorAll('.dm-row')].find((r) => (r.textContent || '').includes(name));
          if (!row) return false;
          const b = row.querySelector('.dm-unread-badge');
          return !!b && b.textContent.trim() === '1';
        },
        A.displayName,
        { timeout: 12000 }
      );

      const ackPromise = pageB.waitForResponse(
        (r) =>
          r.url().includes(`/api/channels/${dmId}/read`) &&
          (r.request().method() === 'PUT' || r.request().method() === 'POST'),
        { timeout: 12000 }
      );
      await dmRow.click();
      const ackRes = await ackPromise;
      eq(ackRes.status(), 200, 'ack HTTP status');
      await pageB.waitForFunction(
        (name) => {
          const row = [...document.querySelectorAll('.dm-row')].find((r) => (r.textContent || '').includes(name));
          return row && !row.querySelector('.dm-unread-badge');
        },
        A.displayName,
        { timeout: 8000 }
      );
      const states = await api(world, '/api/users/@me/read-states', { token: B.token });
      const st = states.data.find((s) => s.channelId === dmId);
      assert(st && st.lastMessageId, 'read-state missing after UI ack');
      const lastId = st.lastMessageId;

      // CHANNEL_ACK WS event to the acking user
      const wsB = await wsClient(world, B.token);
      try {
        wsB.clear();
        const ack = await api(world, `/api/channels/${dmId}/read`, {
          method: 'PUT',
          token: B.token,
          body: { messageId: lastId },
        });
        eq(ack.status, 200, 'API ack');
        await wsB.waitFor(
          (f) => f.type === 'CHANNEL_ACK' && f.data?.channelId === dmId,
          { timeout: 8000, label: 'CHANNEL_ACK' }
        );
      } finally {
        await wsB.close().catch(() => {});
      }
      return 'badge 1 → click DM → PUT read 200 → badge cleared; CHANNEL_ACK WS delivered';
    });

    await t.check('[B8] group DM create/add/remove/rename/leave via UI', async () => {
      const groupName = `qa-group-${world.tag}`;
      const renamed = `qa-group-renamed-${world.tag}`;
      await pageA.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await pageA.waitForSelector('[data-testid="friends-page"]', { timeout: 15000 });
      await pageA.click('button[aria-label="New group DM"]');
      await pageA.waitForSelector('[role="dialog"][aria-label="Create group DM"]', { timeout: 8000 });
      await pageA.fill('#group-dm-name', groupName);
      await pageA.locator('.group-pick-row', { hasText: B.displayName }).click();
      await pageA.click('[role="dialog"] button[type="submit"]');
      await pageA.waitForURL((u) => /^\/channels\/@me\/\d+$/.test(u.pathname), { timeout: 15000 });
      const gdmId = new URL(pageA.url()).pathname.split('/').pop();
      assert(gdmId !== dmId, 'group DM reused 1:1 channel id?');
      await pageA.waitForFunction(
        (name) => (document.querySelector('.dm-chat-header .chat-header-name')?.textContent || '').trim() === name,
        groupName,
        { timeout: 10000 }
      );

      await pageA.click('.dm-chat-header button[aria-label="Group DM settings"]');
      await pageA.waitForSelector('[role="dialog"][aria-label="Group DM settings"]', { timeout: 8000 });
      const dlg = pageA.locator('[role="dialog"][aria-label="Group DM settings"]');
      includes(await dlg.innerText(), B.displayName, 'group members initial');

      // add C
      await dlg.locator('select[aria-label="Choose a friend to add"]').selectOption(C.user.id);
      await dlg.locator('button:has-text("Add")').click();
      await pageA.waitForFunction(
        (name) => (document.querySelector('.dm-settings-members')?.textContent || '').includes(name),
        C.displayName,
        { timeout: 10000 }
      );
      // remove C
      await dlg.locator(`button[aria-label="Remove ${C.displayName}"]`).click();
      await pageA.waitForFunction(
        (name) => !(document.querySelector('.dm-settings-members')?.textContent || '').includes(name),
        C.displayName,
        { timeout: 10000 }
      );
      // rename
      await pageA.fill('#dm-group-rename', renamed);
      await dlg.locator('button:has-text("Save")').click();
      await pageA.waitForFunction(
        (name) => (document.querySelector('.dm-settings-name')?.textContent || '').trim() === name,
        renamed,
        { timeout: 10000 }
      );
      // leave
      await dlg.locator('button:has-text("Leave Group")').click();
      await pageA.waitForURL((u) => u.pathname === '/friends', { timeout: 15000 });
      await pageA.waitForFunction(
        (id) => !document.querySelector(`.dm-row[title="${id}"]`),
        renamed,
        { timeout: 5000 }
      ).catch(() => {});
      const dms = await api(world, '/api/dms', { token: A.token });
      assert(!dms.data.some((c) => c.id === gdmId), 'group DM still in API list after leave');
      return `group ${gdmId} created, C added+removed, renamed, left`;
    });

    await t.check('[B5] block/unblock a friend via Friends UI', async () => {
      await pageA.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await pageA.waitForSelector('[data-testid="friends-page"]', { timeout: 15000 });
      await pageA.click('.friends-tab:has-text("All")');
      const rowC = pageA.locator('.friend-row', { hasText: C.displayName });
      await rowC.waitFor({ timeout: 10000 });
      await rowC.locator(`button[aria-label="More options for ${C.displayName}"]`).click();
      await pageA.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      await pageA.locator('.context-menu-item').filter({ hasText: /^Block$/ }).click();
      await pageA.waitForFunction(
        (name) => {
          const rows = [...document.querySelectorAll('.friend-row')];
          return !rows.some((r) => (r.textContent || '').includes(name));
        },
        C.displayName,
        { timeout: 10000 }
      );
      await pageA.click('[data-testid="friends-menu-btn"]');
      await pageA.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      await pageA.locator('.context-menu-item', { hasText: 'Blocked' }).click();
      const blockedRow = pageA.locator('.friend-row', { hasText: C.displayName });
      await blockedRow.waitFor({ timeout: 10000 });
      includes(await blockedRow.innerText(), 'blocked', 'blocked row label');
      await blockedRow.locator('button:has-text("Unblock")').click();
      await pageA.waitForFunction(
        (name) => {
          const rows = [...document.querySelectorAll('.friend-row')];
          return !rows.some((r) => (r.textContent || '').includes(name));
        },
        C.displayName,
        { timeout: 10000 }
      );
      const blocks = await api(world, '/api/blocks', { token: A.token });
      assert(!blocks.data.some((b) => b.user.id === C.user.id), 'C still blocked');
      return 'block → Blocked tab row → unblock → removed';
    });

    await t.check('[A3][H2] logout calls POST /api/auth/logout and clears/rejects token', async () => {
      const oldToken = A.token;
      await pageA.click('button[aria-label="User menu"]');
      await pageA.waitForSelector('.context-menu[role="menu"]', { timeout: 5000 });
      const reqP = pageA.waitForRequest(
        (r) => r.method() === 'POST' && r.url().endsWith('/api/auth/logout'),
        { timeout: 8000 }
      );
      const resP = pageA.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().endsWith('/api/auth/logout'),
        { timeout: 8000 }
      );
      await pageA.locator('.context-menu-item').filter({ hasText: /^Log Out$/ }).click();
      const req = await reqP;
      const res = await resP;
      eq(res.status(), 204, 'logout response');
      assert(req.method() === 'POST', 'logout method');
      await pageA.waitForURL((u) => u.pathname === '/login', { timeout: 15000 });
      await pageA.waitForSelector('.auth-card', { timeout: 10000 });
      const tok = await pageA.evaluate(() => localStorage.getItem('parallax_token'));
      eq(tok, null, 'token cleared after logout');
      const rejected = await api(world, '/api/users/@me', { token: oldToken });
      eq(rejected.status, 401, 'old token rejected after logout');
      return 'POST /api/auth/logout → 204; /login; local token cleared; old token 401';
    });

    await t.check('[K2] in-app 401 from API routes to /login and clears token', async () => {
      const login2 = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: F.username, password: F.password },
      });
      eq(login2.status, 200, 'second F session');
      const token2 = login2.data.token;
      const sid1 = jwtPayload(F.token)?.sid;
      assert(sid1, 'F token sid missing');
      const pageF = await newPage(browser, { token: F.token });
      try {
        await pageF.page.goto(`${world.web}/friends`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await pageF.page.waitForSelector('[data-testid="friends-page"]', { timeout: 15000 });
        const revoke = await api(world, `/api/users/@me/sessions/${sid1}`, {
          method: 'DELETE',
          token: token2,
        });
        eq(revoke.status, 204, 'revoke page session');
        const loginWait = pageF.page
          .waitForURL((u) => u.pathname === '/login', { timeout: 12000 })
          .then(() => true)
          .catch(() => false);
        try {
          await pageF.page.fill('#add-friend-input', `qa_ghost_${world.tag}`, { timeout: 4000 });
          await pageF.page.click('button:has-text("Send Friend Request")', { timeout: 4000 });
        } catch {
          /* session may already be invalidated by another API call */
        }
        const reachedLogin = await loginWait;
        assert(reachedLogin, 'did not route to /login after 401/revoked session');
        await pageF.page.waitForSelector('.auth-card', { timeout: 8000 });
        const tok = await pageF.page.evaluate(() => localStorage.getItem('parallax_token'));
        eq(tok, null, 'token cleared on 401');
        const stale = await api(world, '/api/users/@me', { token: F.token });
        eq(stale.status, 401, 'revoked F session rejected');
        return 'API 401 → cleared session → /login';
      } finally {
        await pageF.ctx.close().catch(() => {});
      }
    });

    await t.check('[K2] no page errors during Friends/DM UI flow', async () => {
      const list = [
        ...(errorsA ? [...errorsA.page, ...errorsA.console] : []),
        ...(errorsB ? [...errorsB.page, ...errorsB.console] : []),
      ];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors (A + B)';
    });
  } finally {
    if (ctxA) await ctxA.close().catch(() => {});
    if (ctxB) await ctxB.close().catch(() => {});
  }
}
