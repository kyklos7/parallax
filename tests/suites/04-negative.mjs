import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, registerViaApi } from '../lib/helpers.mjs';

export default async function negativeSuite({ world, browser, t }) {
  let msgA = null;
  let pageC = null;
  let pageC2 = null;

  try {
    await t.check('setup: register non-member C via API', async () => {
      const cReg = await registerViaApi(world, world.C);
      world.tokens.C = cReg.token;
      world.users.C = cReg.user;
      return `user ${world.C.username} created (not a guild member)`;
    });

    await t.check('wrong password rejected by API (401)', async () => {
      const res = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: world.A.email, password: 'wrong-password-xyz' },
      });
      eq(res.status, 401, 'HTTP status');
      includes(res.data?.error || '', 'Invalid credentials', 'error body');
      const unknown = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: `nobody_${world.tag}`, password: 'whatever123' },
      });
      eq(unknown.status, 401, 'unknown user HTTP status');
      return `401 ${res.data.error}`;
    });

    await t.check('unauthenticated API access rejected (401)', async () => {
      const me = await api(world, '/api/users/@me');
      eq(me.status, 401, 'GET /api/users/@me');
      const msgs = await api(world, `/api/channels/${world.guild.channelId}/messages`);
      eq(msgs.status, 401, 'GET messages');
      const send = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        method: 'POST',
        body: { content: 'nope' },
      });
      eq(send.status, 401, 'POST message');
      return 'me/messages/send all 401 without bearer token';
    });

    await t.check('non-member denied guild/channel reads (403)', async () => {
      const g = await api(world, `/api/guilds/${world.guild.id}`, { token: world.tokens.C });
      eq(g.status, 403, 'GET /api/guilds/:id');
      const ch = await api(world, `/api/guilds/${world.guild.id}/channels`, { token: world.tokens.C });
      eq(ch.status, 403, 'GET /api/guilds/:id/channels');
      const msgs = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        token: world.tokens.C,
      });
      eq(msgs.status, 403, 'GET /api/channels/:id/messages');
      includes(msgs.data?.error || '', 'Missing Access', 'error body');
      return 'guild, channels, messages → 403 Missing Access';
    });

    await t.check('non-member denied posting messages / creating invites (403)', async () => {
      const post = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        method: 'POST',
        token: world.tokens.C,
        body: { content: 'intruder message' },
      });
      eq(post.status, 403, 'POST message as non-member');
      const inv = await api(world, `/api/guilds/${world.guild.id}/invites`, {
        method: 'POST',
        token: world.tokens.C,
        body: {},
      });
      eq(inv.status, 403, 'POST invite as non-member');
      return 'post message + create invite → 403';
    });

    await t.check('non-member cannot see guild in own guild list', async () => {
      const list = await api(world, '/api/guilds', { token: world.tokens.C });
      eq(list.status, 200, 'GET /api/guilds');
      assert(!list.data.some((g) => g.id === world.guild.id), 'C guild list unexpectedly contains QA guild');
      return `C guild count ${list.data.length}, QA guild absent`;
    });

    await t.check('prep: A posts message for authorization checks', async () => {
      const res = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        method: 'POST',
        token: world.tokens.A,
        body: { content: `qa-authz-${world.tag}` },
      });
      eq(res.status, 201, 'A post message');
      msgA = res.data;
      return `message ${msgA.id}`;
    });

    await t.check('member B cannot edit A message (403)', async () => {
      const res = await api(world, `/api/messages/${msgA.id}`, {
        method: 'PATCH',
        token: world.tokens.B,
        body: { content: 'hacked by B' },
      });
      eq(res.status, 403, 'PATCH as B');
      includes(res.data?.error || '', 'Cannot edit another user', 'error body');
      const check = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        token: world.tokens.A,
      });
      const stored = check.data.find((m) => m.id === msgA.id);
      eq(stored?.content, msgA.content, 'message content unchanged');
      return `403 ${res.data.error}; content unchanged`;
    });

    await t.check('member B cannot delete A message (403)', async () => {
      const res = await api(world, `/api/messages/${msgA.id}`, {
        method: 'DELETE',
        token: world.tokens.B,
      });
      eq(res.status, 403, 'DELETE as B');
      includes(res.data?.error || '', "Cannot delete another user", 'error body');
      const check = await api(world, `/api/channels/${world.guild.channelId}/messages`, {
        token: world.tokens.A,
      });
      assert(check.data.some((m) => m.id === msgA.id), 'message was deleted despite 403');
      return `403 ${res.data.error}; message still present`;
    });

    await t.check('non-member cannot edit/delete messages (403)', async () => {
      const patch = await api(world, `/api/messages/${msgA.id}`, {
        method: 'PATCH',
        token: world.tokens.C,
        body: { content: 'hacked by C' },
      });
      eq(patch.status, 403, 'PATCH as non-member');
      const del = await api(world, `/api/messages/${msgA.id}`, {
        method: 'DELETE',
        token: world.tokens.C,
      });
      eq(del.status, 403, 'DELETE as non-member');
      return 'PATCH + DELETE → 403';
    });

    await t.check('invalid invite rejected via API (404)', async () => {
      const badCode = `qaBAD${world.tag}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
      world.badInvite = badCode;
      const view = await api(world, `/api/invites/${badCode}`);
      eq(view.status, 404, 'GET invalid invite');
      includes(view.data?.error || '', 'Unknown Invite', 'error body');
      const join = await api(world, `/api/invites/${badCode}`, {
        method: 'POST',
        token: world.tokens.C,
        body: {},
      });
      eq(join.status, 404, 'POST invalid invite');
      const list = await api(world, '/api/guilds', { token: world.tokens.C });
      assert(!list.data.some((g) => g.id === world.guild.id), 'C joined guild through invalid invite');
      return `GET+POST /api/invites/${badCode} → 404 Unknown Invite`;
    });

    await t.check('XSS username rejected at registration (400)', async () => {
      const res = await api(world, '/api/auth/register', {
        method: 'POST',
        body: {
          username: '<script>alert(1)</script>',
          email: `xss_user_${world.tag}@example.com`,
          displayName: 'XSS Attempt',
          password: 'password123',
        },
      });
      eq(res.status, 400, 'HTTP status');
      includes(res.data?.error || '', 'Username must be', 'error body');
      return `400 ${res.data.error}`;
    });

    // UI negative checks: non-member deep link + invalid invite landing.
    pageC = await newPage(browser, { token: world.tokens.C });
    await t.check('non-member deep link to guild channel is redirected out', async () => {
      await pageC.page.goto(
        `${world.web}/channels/${world.guild.id}/${world.guild.channelId}`,
        { waitUntil: 'domcontentloaded', timeout: 30000 }
      );
      await pageC.page.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
      await pageC.page.waitForFunction(
        () => {
          const el = document.querySelector('.toast');
          return el && (el.textContent || '').includes('not available');
        },
        undefined,
        { timeout: 10000 }
      );
      eq(await pageC.page.locator('.chat-header-name').count(), 0, 'guild chat header visible');
      assert(await pageC.page.locator('.no-guild').isVisible(), 'no-guild view missing');
      return 'redirected to / with "That server is not available" toast';
    });

    await t.check('invalid invite link shows error in UI and does not join', async () => {
      pageC2 = await newPage(browser, { token: world.tokens.C });
      await pageC2.page.goto(`${world.web}/invite/${world.badInvite}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await pageC2.page.waitForFunction(
        () => {
          const el = document.querySelector('.toast');
          return el && (el.textContent || '').includes('Unknown Invite');
        },
        undefined,
        { timeout: 15000 }
      );
      const text = (await pageC2.page.locator('.toast').innerText()).trim();
      includes(text, 'Unknown Invite', 'toast text');
      const list = await api(world, '/api/guilds', { token: world.tokens.C });
      assert(!list.data.some((g) => g.id === world.guild.id), 'C joined guild via invalid invite');
      return `toast "${text}"`;
    });

    await t.check('no page errors on negative UI pages', async () => {
      const list = pageC ? [...pageC.errors.page, ...pageC.errors.console] : [];
      const list2 = pageC2 ? [...pageC2.errors.page, ...pageC2.errors.console] : [];
      // The 403/404 fetch responses are filtered as resource errors; real JS errors must be absent.
      assert(list.length === 0, `C direct-link errors: ${list.slice(0, 2).join(' | ')}`);
      assert(list2.length === 0, `C invalid-invite errors: ${list2.slice(0, 2).join(' | ')}`);
      return '0 page errors';
    });
  } finally {
    if (pageC) await pageC.ctx.close().catch(() => {});
    if (pageC2) await pageC2.ctx.close().catch(() => {});
  }
}
