import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  PERM,
  addMember,
  createGuild,
  jwtPayload,
  registerUser,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

const MODERATE_MEMBERS = 1n << 40n;

export default async function auditRegressionsSuite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'arown', 'A Owner');
  const modLow = await registerUser(world, 'armod', 'A LowMod');
  const targetHigh = await registerUser(world, 'arhigh', 'A HighTgt');
  const targetLow = await registerUser(world, 'arlow', 'A LowTgt');
  const targetLow2 = await registerUser(world, 'arlow2', 'A LowTgt2');
  const guild = await createGuild(world, owner, 'Audit');
  for (const u of [modLow, targetHigh, targetLow, targetLow2]) {
    await addMember(world, guild, owner, u);
  }

  await t.check('[m1] duplicate username/email returns generic 409 message', async () => {
    const seed = await registerUser(world, 'ardup', 'Audit Dup');
    const sameName = await api(world, '/api/auth/register', {
      method: 'POST',
      body: {
        username: seed.username,
        email: `other_${seed.prefix}_${world.tag}@example.com`,
        displayName: 'Dup Name',
        password: 'password123',
      },
    });
    eq(sameName.status, 409, 'duplicate username status');
    const sameEmail = await api(world, '/api/auth/register', {
      method: 'POST',
      body: {
        username: `qa_other_${seed.prefix}_${world.tag}`.slice(0, 32),
        email: seed.email,
        displayName: 'Dup Email',
        password: 'password123',
      },
    });
    eq(sameEmail.status, 409, 'duplicate email status');
    const generic = 'Username or email is already in use';
    eq(sameName.data?.error, generic, 'duplicate username message');
    eq(sameEmail.data?.error, generic, 'duplicate email message');
    return `both 409 ${JSON.stringify(generic)}`;
  });

  let lowModRole;
  let highTargetRole;
  let adminRole;

  await t.check('[C2/G4] non-admin cannot grant ADMIN via role create or @everyone', async () => {
    const modPerms = (
      BigInt(PERM.KICK_MEMBERS) |
      BigInt(PERM.BAN_MEMBERS) |
      BigInt(PERM.MANAGE_ROLES) |
      (1n << 40n)
    ).toString();
    const r1 = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-lowmod-${world.tag}`, permissions: String(modPerms) },
    });
    eq(r1.status, 201, 'create low mod role');
    lowModRole = r1.data;
    const p1 = await api(world, `/api/guilds/${guild.id}/roles/${lowModRole.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { position: 2 },
    });
    eq(p1.status, 200, 'set low mod position 2');
    const r2 = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-hightarget-${world.tag}`, permissions: '0' },
    });
    eq(r2.status, 201, 'create high target role');
    highTargetRole = r2.data;
    const p2 = await api(world, `/api/guilds/${guild.id}/roles/${highTargetRole.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { position: 5 },
    });
    eq(p2.status, 200, 'set high target position 5');
    const r3 = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-admin-${world.tag}`, permissions: String(PERM.ADMINISTRATOR) },
    });
    eq(r3.status, 201, 'owner creates admin role');
    adminRole = r3.data;

    const assignLow = await api(
      world,
      `/api/guilds/${guild.id}/members/${modLow.user.id}/roles/${lowModRole.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assignLow.status, 200, 'assign low mod role');
    const assignHigh = await api(
      world,
      `/api/guilds/${guild.id}/members/${targetHigh.user.id}/roles/${highTargetRole.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assignHigh.status, 200, 'assign high target role');

    const createAdmin = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: modLow.token,
      body: { name: `qa-escalate-${world.tag}`, permissions: String(PERM.ADMINISTRATOR) },
    });
    eq(createAdmin.status, 403, 'non-admin create ADMIN role');
    includes(createAdmin.data?.error || '', 'Cannot grant permissions', 'create admin error');

    const patchEveryone = await api(world, `/api/guilds/${guild.id}/roles/${guild.id}`, {
      method: 'PATCH',
      token: modLow.token,
      body: { permissions: String(PERM.ADMINISTRATOR) },
    });
    eq(patchEveryone.status, 403, 'non-admin grant ADMIN via @everyone');
    includes(patchEveryone.data?.error || '', 'Cannot grant permissions', '@everyone grant error');

    const assignAdmin = await api(
      world,
      `/api/guilds/${guild.id}/members/${targetLow.user.id}/roles/${adminRole.id}`,
      { method: 'PUT', token: modLow.token }
    );
    eq(assignAdmin.status, 403, 'non-admin assign ADMIN role');
    includes(assignAdmin.data?.error || '', 'highest role', 'assign admin error');

    const editHigh = await api(world, `/api/guilds/${guild.id}/roles/${highTargetRole.id}`, {
      method: 'PATCH',
      token: modLow.token,
      body: { name: 'nope' },
    });
    eq(editHigh.status, 403, 'mod edit role above own rank');
    return 'ADMIN denied via create/@everyone/assign; role above rank denied';
  });

  await t.check('[C2/G9/M2] lower-role kick/ban/timeout denied; lower targets allowed', async () => {
    const kickHigh = await api(world, `/api/guilds/${guild.id}/members/${targetHigh.user.id}`, {
      method: 'DELETE',
      token: modLow.token,
    });
    eq(kickHigh.status, 403, 'kick higher-role target');
    includes(kickHigh.data?.error || '', 'Missing Permissions', 'kick hierarchy error');

    const banHigh = await api(world, `/api/guilds/${guild.id}/bans/${targetHigh.user.id}`, {
      method: 'PUT',
      token: modLow.token,
      body: { reason: 'nope' },
    });
    eq(banHigh.status, 403, 'ban higher-role target');
    includes(banHigh.data?.error || '', 'Missing Permissions', 'ban hierarchy error');

    const timeoutHigh = await api(world, `/api/guilds/${guild.id}/members/${targetHigh.user.id}`, {
      method: 'PATCH',
      token: modLow.token,
      body: { timeoutUntil: Date.now() + 60000 },
    });
    eq(timeoutHigh.status, 403, 'timeout higher-role target');

    const timeoutLow = await api(world, `/api/guilds/${guild.id}/members/${targetLow.user.id}`, {
      method: 'PATCH',
      token: modLow.token,
      body: { timeoutUntil: Date.now() + 60000 },
    });
    eq(timeoutLow.status, 200, 'timeout lower target');
    assert(timeoutLow.data.timeoutUntil > Date.now(), 'timeoutUntil not set');

    const kickLow = await api(world, `/api/guilds/${guild.id}/members/${targetLow.user.id}`, {
      method: 'DELETE',
      token: modLow.token,
    });
    eq(kickLow.status, 204, 'kick lower target');
    const banLow2 = await api(world, `/api/guilds/${guild.id}/bans/${targetLow2.user.id}`, {
      method: 'PUT',
      token: modLow.token,
      body: { reason: 'qa ban lower' },
    });
    eq(banLow2.status, 204, 'ban lower target');
    return 'higher target kick/ban/timeout 403; lower target timeout 200, kick 204, ban 204';
  });

  await t.check('[H1] upload rejects HTML/SVG content regardless of declared MIME', async () => {
    const html = '<html><body><script>alert(1)</script></body></html>';
    const cases = [
      { name: 'evil.html text/html', file: { filename: 'evil.html', contentType: 'text/html', data: html } },
      { name: 'evil.png image/png (html body)', file: { filename: 'evil.png', contentType: 'image/png', data: html } },
      { name: 'x.svg image/svg+xml', file: { filename: 'x.svg', contentType: 'image/svg+xml', data: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>' } },
    ];
    const out = [];
    for (const c of cases) {
      const res = await uploadFile(world, '/api/uploads', {
        token: owner.token,
        file: c.file,
      });
      eq(res.status, 400, c.name);
      assert(!res.data?.url, `${c.name} returned a URL`);
      out.push(`${c.name} → 400`);
    }
    return out.join('; ');
  });

  await t.check('[H2/A9] revoking a session closes its live WS with 4001', async () => {
    const user = await registerUser(world, 'arws', 'Audit WS');
    const ws = await wsClient(world, user.token);
    try {
      const login2 = await api(world, '/api/auth/login', {
        method: 'POST',
        body: { login: user.username, password: user.password },
      });
      eq(login2.status, 200, 'second session');
      const sid = jwtPayload(user.token)?.sid;
      assert(sid, 'session id missing');
      const revoke = await api(world, `/api/users/@me/sessions/${sid}`, {
        method: 'DELETE',
        token: login2.data.token,
      });
      eq(revoke.status, 204, 'revoke session');
      const closed = await ws.waitClose({ timeout: 6000 });
      eq(closed.code, 4001, 'WS close code');
      includes(closed.reason, 'Session revoked', 'WS close reason');
      const rest = await api(world, '/api/users/@me', { token: user.token });
      eq(rest.status, 401, 'revoked token REST');
      return `live WS closed ${closed.code} "${closed.reason}"; REST 401`;
    } finally {
      await ws.close().catch(() => {});
    }
  });

  await t.check('[H2/A3] POST /api/auth/logout revokes session + closes WS', async () => {
    const user = await registerUser(world, 'arlo', 'Audit Logout');
    const ws = await wsClient(world, user.token);
    try {
      const out = await api(world, '/api/auth/logout', {
        method: 'POST',
        token: user.token,
        body: {},
      });
      eq(out.status, 204, 'logout status');
      const closed = await ws.waitClose({ timeout: 6000 });
      eq(closed.code, 4001, 'logout WS close code');
      includes(closed.reason, 'Session revoked', 'logout WS reason');
      const rest = await api(world, '/api/users/@me', { token: user.token });
      eq(rest.status, 401, 'token rejected after logout');
      const again = await api(world, '/api/auth/logout', {
        method: 'POST',
        token: user.token,
        body: {},
      });
      eq(again.status, 401, 'repeat logout');
      return `logout 204; WS 4001; REST 401; repeat 401`;
    } finally {
      await ws.close().catch(() => {});
    }
  });

  await t.check('[H2/A9] POST /api/auth/logout-all revokes every session', async () => {
    const user = await registerUser(world, 'arlo2', 'Audit LogoutAll');
    const login2 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: user.username, password: user.password },
    });
    eq(login2.status, 200, 'second session');
    const token2 = login2.data.token;
    const ws = await wsClient(world, user.token);
    try {
      const out = await api(world, '/api/auth/logout-all', {
        method: 'POST',
        token: user.token,
        body: {},
      });
      eq(out.status, 204, 'logout-all status');
      const closed = await ws.waitClose({ timeout: 6000 });
      eq(closed.code, 4001, 'logout-all WS close');
      const r1 = await api(world, '/api/users/@me', { token: user.token });
      const r2 = await api(world, '/api/users/@me', { token: token2 });
      eq(r1.status, 401, 'token1 after logout-all');
      eq(r2.status, 401, 'token2 after logout-all');
      return 'logout-all 204; both tokens 401; WS 4001';
    } finally {
      await ws.close().catch(() => {});
    }
  });
}
