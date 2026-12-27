import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  PERM,
  addMember,
  createChannel,
  createGuild,
  createInvite,
  fetchUrl,
  postMessage,
  registerUser,
  sleep,
  tinyPng,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

export default async function securitySuite({ world, browser: _browser, t }) {
  let fx = null;
  const clients = [];

  try {
    await t.check('setup: security guild, roles, private channel', async () => {
      const owner = await registerUser(world, 'secown', 'Security Owner');
      const master = await registerUser(world, 'secmem', 'Security Member');
      const kickee = await registerUser(world, 'seckick', 'Kick Target');
      const banee = await registerUser(world, 'secban', 'Ban Target');
      const outsider = await registerUser(world, 'secout', 'Outsider');
      const guild = await createGuild(world, owner, 'Security');
      await addMember(world, guild, owner, master);
      await addMember(world, guild, owner, kickee);
      await addMember(world, guild, owner, banee);

      const privRes = await createChannel(world, owner.token, guild.id, {
        name: `sec-private-${world.tag}`,
        type: 0,
      });
      eq(privRes.status, 201, 'private channel create');
      const priv = privRes.data;
      const denyEveryone = await api(world, `/api/channels/${priv.id}/overwrites/${guild.id}`, {
        method: 'PUT',
        token: owner.token,
        body: { type: 'role', allow: '0', deny: String(PERM.VIEW_CHANNEL) },
      });
      eq(denyEveryone.status, 200, 'deny @everyone VIEW_CHANNEL');
      const allowMaster = await api(world, `/api/channels/${priv.id}/overwrites/${master.user.id}`, {
        method: 'PUT',
        token: owner.token,
        body: { type: 'member', allow: String(PERM.VIEW_CHANNEL), deny: '0' },
      });
      eq(allowMaster.status, 200, 'allow master VIEW_CHANNEL');

      fx = { owner, master, kickee, banee, outsider, guild, priv };
      return `guild ${guild.id}, private channel ${priv.id}, 5 users`;
    });

    if (!fx) {
      t.fail('security fixture unavailable');
      return;
    }

    const { owner, master, kickee, banee, outsider, guild, priv } = fx;

    // ---- private channel isolation (WS + REST) ---------------------------
    const [wsMaster, wsOutsider] = await Promise.all([
      wsClient(world, master.token),
      wsClient(world, outsider.token),
    ]);
    clients.push(wsMaster, wsOutsider);

    await t.check('[K2][D9] hidden channel absent from non-viewer READY/channels', async () => {
      const readyMaster = wsMaster.frames.find((f) => f.type === 'READY');
      const readyOut = wsOutsider.frames.find((f) => f.type === 'READY');
      const masterChans =
        readyMaster.data.guilds.find((g) => g.id === guild.id)?.channels.map((c) => c.id) || [];
      assert(masterChans.includes(priv.id), 'viewer READY missing private channel');
      const outGuild = readyOut.data.guilds.find((g) => g.id === guild.id);
      assert(!outGuild, 'non-member READY unexpectedly contains guild');
      const listOut = await api(world, `/api/guilds/${guild.id}/channels`, { token: outsider.token });
      eq(listOut.status, 403, 'non-member channel list');
      const listMaster = await api(world, `/api/guilds/${guild.id}/channels`, { token: master.token });
      eq(listMaster.status, 200, 'viewer channel list');
      assert(listMaster.data.some((c) => c.id === priv.id), 'viewer channel list missing private channel');
      return `viewer sees ${listMaster.data.length} channels; non-member 403`;
    });

    await t.check('[K2][D9] non-viewer denied private channel REST access', async () => {
      const get = await api(world, `/api/channels/${priv.id}/messages`, { token: outsider.token });
      eq(get.status, 403, 'GET private messages as outsider');
      includes(get.data?.error || '', 'Missing Access', 'GET error');
      const post = await postMessage(world, outsider.token, priv.id, { content: 'intruder' });
      eq(post.status, 403, 'POST private message as outsider');
      const ow = await api(world, `/api/channels/${priv.id}/overwrites`, { token: outsider.token });
      eq(ow.status, 403, 'GET overwrites as outsider');
      const viewerGet = await api(world, `/api/channels/${priv.id}/messages`, { token: master.token });
      eq(viewerGet.status, 200, 'GET private messages as viewer');
      const viewerPost = await postMessage(world, master.token, priv.id, {
        content: `sec-private-msg-${world.tag}`,
      });
      eq(viewerPost.status, 201, 'POST private message as viewer');
      return 'outsider 403 on messages/overwrites; viewer read+write OK';
    });

    await t.check('[K2][D9] non-viewer receives no private-channel WS events', async () => {
      wsMaster.clear();
      wsOutsider.clear();
      const msg = await postMessage(world, master.token, priv.id, {
        content: `sec-ws-private-${world.tag}`,
      });
      eq(msg.status, 201, 'viewer private message');
      await wsMaster.waitFor(
        (f) => f.type === 'MESSAGE_CREATE' && f.data?.channelId === priv.id,
        { timeout: 8000, label: 'MESSAGE_CREATE(private)' }
      );
      wsMaster.send('TYPING_START', { channelId: priv.id });
      await sleep(800);
      const leakedMsg = wsOutsider.frames.some(
        (f) => f.type === 'MESSAGE_CREATE' && f.data?.channelId === priv.id
      );
      const leakedTyping = wsOutsider.frames.some(
        (f) => f.type === 'TYPING_START' && f.data?.channelId === priv.id
      );
      eq(leakedMsg, false, 'non-viewer MESSAGE_CREATE leak');
      eq(leakedTyping, false, 'non-viewer TYPING_START leak');
      return 'viewer got MESSAGE_CREATE; non-viewer got 0 private events';
    });

    // ---- role / permission enforcement -----------------------------------
    const MOD_PERMS = PERM.KICK_MEMBERS | PERM.BAN_MEMBERS | PERM.MANAGE_CHANNELS | PERM.MANAGE_ROLES;
    let modRole, targetRole;

    await t.check('[G4][G6] role CRUD permission + hierarchy enforcement', async () => {
      const denied = await api(world, `/api/guilds/${guild.id}/roles`, {
        method: 'POST',
        token: master.token,
        body: { name: `qa-nope-${world.tag}` },
      });
      eq(denied.status, 403, 'create role without MANAGE_ROLES');
      const createdTarget = await api(world, `/api/guilds/${guild.id}/roles`, {
        method: 'POST',
        token: owner.token,
        body: { name: `qa-target-${world.tag}`, permissions: '0' },
      });
      eq(createdTarget.status, 201, 'create target role');
      targetRole = createdTarget.data;
      const created = await api(world, `/api/guilds/${guild.id}/roles`, {
        method: 'POST',
        token: owner.token,
        body: { name: `qa-mod-${world.tag}`, permissions: String(MOD_PERMS) },
      });
      eq(created.status, 201, 'create mod role');
      modRole = created.data;
      assert(targetRole.position < modRole.position, `role positions target=${targetRole.position} mod=${modRole.position}`);
      const assign = await api(
        world,
        `/api/guilds/${guild.id}/members/${master.user.id}/roles/${modRole.id}`,
        { method: 'PUT', token: owner.token }
      );
      eq(assign.status, 200, 'assign mod role');
      assert(assign.data.roles.includes(modRole.id), 'mod role not on member');

      const edit = await api(world, `/api/guilds/${guild.id}/roles/${targetRole.id}`, {
        method: 'PATCH',
        token: master.token,
        body: { name: `qa-target-renamed-${world.tag}` },
      });
      eq(edit.status, 200, 'mod edits lower role');
      eq(edit.data.name, `qa-target-renamed-${world.tag}`, 'renamed role');
      const above = await api(world, `/api/guilds/${guild.id}/roles/${modRole.id}`, {
        method: 'PATCH',
        token: master.token,
        body: { name: 'hacked' },
      });
      eq(above.status, 403, 'edit own highest role');
      includes(above.data?.error || '', 'highest role', 'hierarchy error');
      const helper = await api(world, `/api/guilds/${guild.id}/roles`, {
        method: 'POST',
        token: master.token,
        body: { name: `qa-helper-${world.tag}` },
      });
      eq(helper.status, 201, 'mod creates lower role');
      return `denied 403; mod edited target role, blocked above own rank`;
    });

    await t.check('[G4][D9] channel overwrite enforces SEND_MESSAGES denial', async () => {
      const chRes = await createChannel(world, master.token, guild.id, {
        name: `sec-readonly-${world.tag}`,
        type: 0,
      });
      eq(chRes.status, 201, 'mod creates channel via MANAGE_CHANNELS');
      const ch = chRes.data;
      const ow = await api(world, `/api/channels/${ch.id}/overwrites/${guild.id}`, {
        method: 'PUT',
        token: master.token,
        body: { type: 'role', allow: '0', deny: String(PERM.SEND_MESSAGES) },
      });
      eq(ow.status, 200, 'mod sets overwrite');
      const kickeeGet = await api(world, `/api/channels/${ch.id}/messages`, { token: kickee.token });
      eq(kickeeGet.status, 200, 'member can still read');
      const kickeePost = await postMessage(world, kickee.token, ch.id, { content: 'should fail' });
      eq(kickeePost.status, 403, 'member denied send by overwrite');
      const kickeeOw = await api(world, `/api/channels/${ch.id}/overwrites/${guild.id}`, {
        method: 'PUT',
        token: kickee.token,
        body: { type: 'role', allow: '0', deny: '0' },
      });
      eq(kickeeOw.status, 403, 'overwrite without MANAGE_CHANNELS');
      const ownerPost = await postMessage(world, owner.token, ch.id, { content: 'owner bypass ok' });
      eq(ownerPost.status, 201, 'owner bypasses overwrite');
      return 'overwrite deny → member 403; owner 201';
    });

    await t.check('[G9][K2] kick/ban permission checks and owner protection', async () => {
      const kNo = await api(world, `/api/guilds/${guild.id}/members/${banee.user.id}`, {
        method: 'DELETE',
        token: kickee.token,
      });
      eq(kNo.status, 403, 'kick without KICK_MEMBERS');
      const bNo = await api(world, `/api/guilds/${guild.id}/bans/${banee.user.id}`, {
        method: 'PUT',
        token: kickee.token,
        body: { reason: 'nope' },
      });
      eq(bNo.status, 403, 'ban without BAN_MEMBERS');

      const kick = await api(
        world,
        `/api/guilds/${guild.id}/members/${kickee.user.id}?reason=qa-kick`,
        { method: 'DELETE', token: master.token }
      );
      eq(kick.status, 204, 'mod kicks kickee');
      const kickedAccess = await api(world, `/api/guilds/${guild.id}`, { token: kickee.token });
      eq(kickedAccess.status, 403, 'kicked member guild access');

      const ban = await api(world, `/api/guilds/${guild.id}/bans/${banee.user.id}`, {
        method: 'PUT',
        token: master.token,
        body: { reason: `qa-ban-${world.tag}` },
      });
      eq(ban.status, 204, 'mod bans banee');
      const bans = await api(world, `/api/guilds/${guild.id}/bans`, { token: master.token });
      eq(bans.status, 200, 'list bans');
      const entry = bans.data.find((b) => b.user.id === banee.user.id);
      assert(entry, 'ban entry missing');
      eq(entry.reason, `qa-ban-${world.tag}`, 'ban reason');
      const bannedAccess = await api(world, `/api/guilds/${guild.id}`, { token: banee.token });
      eq(bannedAccess.status, 403, 'banned member guild access');
      const invite = await createInvite(world, guild, owner);
      const rejoin = await api(world, `/api/invites/${invite.code}`, {
        method: 'POST',
        token: banee.token,
        body: {},
      });
      eq(rejoin.status, 403, 'banned user invite join');
      includes(rejoin.data?.error || '', 'banned', 'ban error');

      const kickOwner = await api(world, `/api/guilds/${guild.id}/members/${owner.user.id}`, {
        method: 'DELETE',
        token: master.token,
      });
      assert([400, 403].includes(kickOwner.status), `kick owner status ${kickOwner.status}`);
      return `kick 204/ban 204; owner protection ${kickOwner.status}; banned rejoin 403`;
    });

    await t.check('[C17][K2] non-owner cannot delete server', async () => {
      const res = await api(world, `/api/guilds/${guild.id}`, { method: 'DELETE', token: master.token });
      eq(res.status, 403, 'DELETE guild as non-owner');
      includes(res.data?.error || '', 'owner', 'delete error');
      const still = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      eq(still.status, 200, 'guild still exists');
      return `403 ${res.data.error}`;
    });

    // ---- DM privacy ------------------------------------------------------
    await t.check('[B7][K2] DM privacy: third party denied REST + WS', async () => {
      const dmRes = await api(world, '/api/dms', {
        method: 'POST',
        token: owner.token,
        body: { recipientId: master.user.id },
      });
      eq(dmRes.status, 201, 'create DM');
      const dm = dmRes.data;
      eq(dm.type, 1, 'DM channel type');
      eq(dm.recipients.length, 2, 'DM recipients');
      wsMaster.clear();
      wsOutsider.clear();
      const msg = await postMessage(world, owner.token, dm.id, {
        content: `sec-dm-secret-${world.tag}`,
      });
      eq(msg.status, 201, 'DM message create');
      await wsMaster.waitFor(
        (f) => f.type === 'MESSAGE_CREATE' && f.data?.channelId === dm.id,
        { timeout: 8000, label: 'DM MESSAGE_CREATE' }
      );
      const masterGet = await api(world, `/api/channels/${dm.id}/messages`, { token: master.token });
      eq(masterGet.status, 200, 'recipient reads DM');
      assert(masterGet.data.some((m) => m.id === msg.data.id), 'DM message missing for recipient');
      const outGet = await api(world, `/api/channels/${dm.id}/messages`, { token: outsider.token });
      eq(outGet.status, 403, 'third party GET DM');
      const outPost = await postMessage(world, outsider.token, dm.id, { content: 'intruder' });
      eq(outPost.status, 403, 'third party POST DM');
      const outOw = await api(world, `/api/channels/${dm.id}/overwrites`, { token: outsider.token });
      eq(outOw.status, 403, 'third party GET DM overwrites');
      includes(outOw.data?.error || '', 'Missing Access', 'overwrites error');
      const outList = await api(world, '/api/dms', { token: outsider.token });
      assert(!outList.data.some((c) => c.id === dm.id), 'third party DM list includes channel');
      await sleep(700);
      assert(
        !wsOutsider.frames.some((f) => f.type === 'MESSAGE_CREATE' && f.data?.channelId === dm.id),
        'third party received DM MESSAGE_CREATE'
      );
      return `recipient 200; third party REST 403, list absent, 0 WS events`;
    });

    // ---- upload type / size limits --------------------------------------
    await t.check('[K2][E17] upload rejects dangerous type, accepts image', async () => {
      const bad = await uploadFile(world, '/api/uploads', {
        token: master.token,
        file: { filename: 'evil.html', contentType: 'text/html', data: '<script>alert(1)</script>' },
      });
      eq(bad.status, 400, 'text/html upload');
      includes(bad.data?.error || '', 'Unsupported file type', 'type error');

      const good = await uploadFile(world, '/api/uploads', {
        token: master.token,
        fields: { channelId: guild.generalId },
        file: { filename: 'pix.png', contentType: 'image/png', data: tinyPng() },
      });
      eq(good.status, 201, 'PNG upload');
      const att = good.data;
      assert(att && att.id && att.url, 'attachment response missing id/url');
      eq(att.contentType, 'image/png', 'attachment contentType');
      assert(att.url.startsWith('/uploads/'), `attachment url ${att.url}`);
      const fetched = await fetchUrl(world, att.url);
      eq(fetched.status, 200, 'unauthenticated upload fetch');
      includes(String(fetched.headers['content-type'] || ''), 'image/png', 'served content-type');
      return `html 400; png 201 → ${att.url} served 200`;
    });

    await t.check('[A11][K2] image-only endpoint rejects non-image + oversize (>8MB)', async () => {
      const wrongType = await uploadFile(world, '/api/users/@me/avatar', {
        method: 'PUT',
        token: master.token,
        file: { filename: 'note.txt', contentType: 'text/plain', data: 'not an image' },
      });
      eq(wrongType.status, 400, 'avatar text upload');
      includes(wrongType.data?.error || '', 'File must be', 'avatar type error');

      const big = Buffer.alloc(8 * 1024 * 1024 + 2048, 1);
      const over = await uploadFile(world, '/api/users/@me/avatar', {
        method: 'PUT',
        token: master.token,
        file: { filename: 'big.png', contentType: 'image/png', data: big },
        timeoutMs: 60000,
      });
      eq(over.status, 413, 'oversize avatar upload');
      includes(over.data?.error || '', 'File too large', 'size error');
      return 'non-image 400; 8MB+2KB → 413 File too large';
    });
  } finally {
    for (const c of clients) {
      try {
        await c.close();
      } catch {
        /* ignore */
      }
    }
  }
}
