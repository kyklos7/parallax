import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

export default async function audit2Suite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'a2o', 'Audit2 Owner');
  const follower = await registerUser(world, 'a2f', 'Audit2 Follower');
  const guild = await createGuild(world, owner, 'Audit2 Announce');

  await t.check('[A2] announcement VIEW re-check: non-viewer follow 403, messages 403, crosspost skips stale follower', async () => {
    await addMember(world, guild, owner, follower);
    const perms =
      (1n << 5n) | // MANAGE_GUILD
      (1n << 4n) | // MANAGE_CHANNELS
      (1n << 10n); // VIEW_CHANNEL
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-follow-role-${world.tag}`, permissions: String(perms) },
    });
    eq(roleRes.status, 201, 'create follow role');
    const role = roleRes.data;
    const pos = await api(world, `/api/guilds/${guild.id}/roles/${role.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { position: 2 },
    });
    eq(pos.status, 200, 'follow role position');
    const assign = await api(world, `/api/guilds/${guild.id}/members/${follower.id}/roles/${role.id}`, {
      method: 'PUT',
      token: owner.token,
    });
    eq(assign.status, 200, 'assign follow role');

    const sourceRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-ann-${world.tag}`,
      type: 5,
    });
    eq(sourceRes.status, 201, 'create announcement channel');
    const source = sourceRes.data;
    eq(source.type, 5, 'announcement channel type');
    const targetRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-ann-target-${world.tag}`,
      type: 0,
    });
    eq(targetRes.status, 201, 'create target channel');
    const target = targetRes.data;

    const follow = await api(world, `/api/guilds/${guild.id}/follow/${source.id}`, {
      method: 'POST',
      token: follower.token,
      body: { targetChannelId: target.id },
    });
    eq(follow.status, 201, 'follower follows announcement');
    eq(follow.data.targetChannelId, target.id, 'follow targetChannelId');

    const dup = await api(world, `/api/guilds/${guild.id}/follow/${source.id}`, {
      method: 'POST',
      token: follower.token,
      body: { targetChannelId: target.id },
    });
    eq(dup.status, 409, 'duplicate follow');

    const deny = await api(world, `/api/channels/${source.id}/overwrites/${guild.id}`, {
      method: 'PUT',
      token: owner.token,
      body: { type: 'role', allow: '0', deny: String(1n << 10n) },
    });
    eq(deny.status, 200, 'deny VIEW on source for @everyone');

    const deniedFollow = await api(world, `/api/guilds/${guild.id}/follow/${source.id}`, {
      method: 'POST',
      token: follower.token,
      body: { targetChannelId: target.id },
    });
    eq(deniedFollow.status, 403, 'follow without VIEW');
    includes(deniedFollow.data?.error || '', 'Missing Access', 'denied follow error');

    const deniedMessages = await api(world, `/api/channels/${source.id}/messages`, { token: follower.token });
    eq(deniedMessages.status, 403, 'GET source messages without VIEW');

    const content = `qa-ann-msg-${world.tag}`;
    const orig = await postMessage(world, owner.token, source.id, { content });
    eq(orig.status, 201, 'owner posts announcement');
    const skipped = await api(world, `/api/channels/${source.id}/messages/${orig.data.id}/crosspost`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    eq(skipped.status, 201, 'crosspost with stale follower');
    eq(skipped.data.crosspostedTo.length, 0, 'stale follower should be skipped');
    const beforeRestore = await api(world, `/api/channels/${target.id}/messages?limit=50`, { token: owner.token });
    assert(!beforeRestore.data.some((m) => m.content === content), 'copy delivered to non-viewer target');

    const restore = await api(world, `/api/channels/${source.id}/overwrites/${guild.id}`, {
      method: 'DELETE',
      token: owner.token,
    });
    eq(restore.status, 204, 'restore VIEW on source');
    const viewerMessages = await api(world, `/api/channels/${source.id}/messages`, { token: follower.token });
    eq(viewerMessages.status, 200, 'GET source messages after restore');

    const copied = await api(world, `/api/channels/${source.id}/messages/${orig.data.id}/crosspost`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    eq(copied.status, 201, 'crosspost after restore');
    eq(copied.data.crosspostedTo.length, 1, 'crosspost copy count');
    const copyRef = copied.data.crosspostedTo[0];
    eq(copyRef.channelId, target.id, 'copy target channel');
    const targetMsgs = await api(world, `/api/channels/${target.id}/messages?limit=50`, { token: owner.token });
    const copy = targetMsgs.data.find((m) => m.id === copyRef.messageId);
    assert(copy, 'crossposted copy missing from target history');
    eq(copy.content, content, 'copy content');
    eq(copy.forwardedFrom?.crossposted, true, 'copy forwardedFrom.crossposted');
    eq(copy.forwardedFrom?.messageId, orig.data.id, 'copy forwardedFrom.messageId');
    return 'stale follower: follow 403, GET 403, crosspost skipped; restore → copy delivered with forwardedFrom.crossposted';
  });

  await t.check('[A2] anonymous poll voters stay null before and after close; public poll exposes voters', async () => {
    const pollRes = await api(world, `/api/channels/${guild.generalId}/polls`, {
      method: 'POST',
      token: owner.token,
      body: {
        question: `qa-anon-poll-${world.tag}`,
        answers: [{ text: 'Yes' }, { text: 'No' }],
        anonymous: true,
        durationSeconds: 3600,
        content: `qa-anon-poll-content-${world.tag}`,
      },
    });
    eq(pollRes.status, 201, 'create anonymous poll');
    const anon = pollRes.data.poll;
    eq(anon.anonymous, true, 'anonymous flag');
    eq(anon.voters, null, 'anonymous voters before vote');

    const vote = await api(world, `/api/polls/${anon.id}/votes`, {
      method: 'PUT',
      token: follower.token,
      body: { answerId: '1' },
    });
    eq(vote.status, 200, 'anonymous vote');
    eq(vote.data.voters, null, 'anonymous voters after vote');
    eq(vote.data.totalVotes, 1, 'anonymous totalVotes');

    const close = await api(world, `/api/polls/${anon.id}/close`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    eq(close.status, 200, 'close anonymous poll');
    eq(close.data.voters, null, 'anonymous voters after close');
    eq(close.data.totalVotes, 1, 'anonymous totalVotes after close');
    const getClosed = await api(world, `/api/polls/${anon.id}`, { token: owner.token });
    eq(getClosed.data.voters, null, 'GET closed anonymous voters null');

    const publicRes = await api(world, `/api/channels/${guild.generalId}/polls`, {
      method: 'POST',
      token: owner.token,
      body: {
        question: `qa-public-poll-${world.tag}`,
        answers: [{ text: 'A' }, { text: 'B' }],
        anonymous: false,
        durationSeconds: 3600,
        content: `qa-public-poll-content-${world.tag}`,
      },
    });
    eq(publicRes.status, 201, 'create public poll');
    const pub = publicRes.data.poll;
    eq(pub.anonymous, false, 'public anonymous flag');
    const pv = await api(world, `/api/polls/${pub.id}/votes`, {
      method: 'PUT',
      token: follower.token,
      body: { answerId: '2' },
    });
    eq(pv.status, 200, 'public vote');
    assert(Array.isArray(pv.data.voters), 'public voters should be an array');
    eq(pv.data.voters.length, 1, 'public voter count');
    eq(pv.data.voters[0].userId, follower.id, 'public voter userId');
    eq(pv.data.voters[0].answerId, '2', 'public voter answerId');
    return 'anonymous voters null before/after close; non-anonymous voters array has voter';
  });

  await t.check('[A2] TOTP same-step replay rejected on enable/backup/login; next step accepted', async () => {
    const { totpCode } = await import('../lib/p2.mjs');
    const u = await registerUser(world, 'a2totp', 'Audit2 TOTP');
    const setup = await api(world, '/api/users/@me/2fa/setup', {
      method: 'POST',
      token: u.token,
      body: {},
    });
    eq(setup.status, 200, '2fa setup');
    const secret = setup.data.secret;
    const step0 = Math.floor(Date.now() / 30000);
    const code0 = totpCode(secret, step0 * 30000);

    const enable = await api(world, '/api/users/@me/2fa/enable', {
      method: 'POST',
      token: u.token,
      body: { code: code0 },
    });
    eq(enable.status, 200, 'enable 2fa with current step');

    const regenGone = await api(world, '/api/users/@me/2fa/backup-codes', {
      method: 'POST',
      token: u.token,
      body: { code: code0 },
    });
    eq(regenGone.status, 404, 'backup-code endpoint removed');

    const login1 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: u.username, password: u.password },
    });
    eq(login1.status, 200, 'password login challenge');
    eq(login1.data.mfaRequired, true, 'mfaRequired');
    const ch1 = login1.data;
    const sameStep = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId: ch1.challengeId, challengeToken: ch1.challengeToken, code: code0 },
    });
    eq(sameStep.status, 401, 'login with replayed same-step code');
    includes(sameStep.data?.error || '', 'Invalid code', 'replay error');

    const step1 = Math.floor(Date.now() / 30000) + 1;
    const code1 = totpCode(secret, step1 * 30000);
    const ok = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId: ch1.challengeId, challengeToken: ch1.challengeToken, code: code1 },
    });
    eq(ok.status, 200, 'login with next-step code');
    assert(ok.data.token && ok.data.user?.id === u.id, 'next-step token/user missing');

    const login2 = await api(world, '/api/auth/login', {
      method: 'POST',
      body: { login: u.email, password: u.password },
    });
    eq(login2.status, 200, 'second password challenge');
    const ch2 = login2.data;
    const replay2 = await api(world, '/api/auth/login/2fa', {
      method: 'POST',
      body: { challengeId: ch2.challengeId, challengeToken: ch2.challengeToken, code: code1 },
    });
    eq(replay2.status, 401, 'replayed code after successful login');
    return 'enable/login reject same step; backup-code endpoint 404; next-step code issues a token; second replay 401';
  });

  await t.check('[A2] webhook thread scope, attachment ownership/channel/reuse', async () => {
    const wOwner = await registerUser(world, 'a2wo', 'A2 WH Owner');
    const wMember = await registerUser(world, 'a2wm', 'A2 WH Member');
    const wg = await createGuild(world, wOwner, 'Audit2 Webhook');
    await addMember(world, wg, wOwner, wMember);
    const whChanRes = await createChannel(world, wOwner.token, wg.id, {
      name: `qa-wh-${world.tag}`,
      type: 0,
    });
    eq(whChanRes.status, 201, 'webhook channel create');
    const whChan = whChanRes.data;
    const otherRes = await createChannel(world, wOwner.token, wg.id, {
      name: `qa-wh-other-${world.tag}`,
      type: 0,
    });
    eq(otherRes.status, 201, 'other channel create');
    const other = otherRes.data;

    const whRes = await api(world, `/api/channels/${whChan.id}/webhooks`, {
      method: 'POST',
      token: wOwner.token,
      body: { name: `qa-hook-${world.tag}` },
    });
    eq(whRes.status, 201, 'webhook create');
    const wh = whRes.data;

    const pubThreadRes = await api(world, `/api/channels/${whChan.id}/threads`, {
      method: 'POST',
      token: wOwner.token,
      body: { name: `qa-pub-thread-${world.tag}`, type: 11 },
    });
    eq(pubThreadRes.status, 201, 'public thread create');
    const pubThread = pubThreadRes.data;
    eq(pubThread.type, 11, 'public thread type');

    const privThreadRes = await api(world, `/api/channels/${whChan.id}/threads`, {
      method: 'POST',
      token: wOwner.token,
      body: { name: `qa-priv-thread-${world.tag}`, type: 12 },
    });
    eq(privThreadRes.status, 201, 'private thread create');
    const privThread = privThreadRes.data;
    eq(privThread.type, 12, 'private thread type');

    const lockedThreadRes = await api(world, `/api/channels/${whChan.id}/threads`, {
      method: 'POST',
      token: wOwner.token,
      body: { name: `qa-locked-thread-${world.tag}`, type: 11 },
    });
    eq(lockedThreadRes.status, 201, 'locked thread fixture create');
    const lockedThread = lockedThreadRes.data;
    const lock = await api(world, `/api/channels/${whChan.id}/threads/${lockedThread.id}`, {
      method: 'PATCH',
      token: wOwner.token,
      body: { locked: true },
    });
    eq(lock.status, 200, 'lock thread');

    const otherThreadRes = await api(world, `/api/channels/${other.id}/threads`, {
      method: 'POST',
      token: wOwner.token,
      body: { name: `qa-other-thread-${world.tag}`, type: 11 },
    });
    eq(otherThreadRes.status, 201, 'other channel thread create');
    const otherThread = otherThreadRes.data;

    const exec = (body) =>
      api(world, `/api/webhooks/${wh.id}/${wh.token}`, { method: 'POST', body });

    const pubMsg = await exec({ content: `qa-wh-pub-${world.tag}`, threadId: pubThread.id });
    eq(pubMsg.status, 200, 'webhook post into public thread');
    eq(pubMsg.data.channelId, pubThread.id, 'public thread message channelId');

    const privMsg = await exec({ content: 'nope-private', threadId: privThread.id });
    eq(privMsg.status, 400, 'webhook private thread');
    includes(privMsg.data?.error || '', 'Invalid threadId', 'private thread error');

    const lockedMsg = await exec({ content: 'nope-locked', threadId: lockedThread.id });
    eq(lockedMsg.status, 400, 'webhook locked thread');
    includes(lockedMsg.data?.error || '', 'Thread is locked', 'locked thread error');

    const otherMsg = await exec({ content: 'nope-other', threadId: otherThread.id });
    eq(otherMsg.status, 400, 'webhook foreign-channel thread');
    includes(otherMsg.data?.error || '', 'Invalid threadId', 'foreign thread error');

    const upload = (token, fields, filename) =>
      uploadFile(world, '/api/uploads', {
        token,
        fields,
        file: {
          filename,
          contentType: 'text/plain',
          data: Buffer.from(`qa-attachment-${world.tag}`),
        },
      });

    const foreignUp = await upload(wMember.token, {}, `qa-foreign-${world.tag}.txt`);
    eq(foreignUp.status, 201, 'foreign attachment upload');
    const foreign = await exec({
      content: 'foreign attachment',
      attachmentIds: [foreignUp.data.id],
    });
    eq(foreign.status, 403, 'webhook foreign attachment');
    includes(foreign.data?.error || '', 'not owned by the webhook creator', 'foreign attachment error');

    const otherUp = await upload(wOwner.token, { channelId: other.id }, `qa-other-chan-${world.tag}.txt`);
    eq(otherUp.status, 201, 'other-channel attachment upload');
    const otherAtt = await exec({
      content: 'other channel attachment',
      attachmentIds: [otherUp.data.id],
    });
    eq(otherAtt.status, 400, 'webhook other-channel attachment');
    includes(otherAtt.data?.error || '', 'belongs to another channel', 'other-channel attachment error');

    const ownUp = await upload(wOwner.token, { channelId: whChan.id }, `qa-own-${world.tag}.txt`);
    eq(ownUp.status, 201, 'own attachment upload');
    const first = await exec({ content: 'own attachment', attachmentIds: [ownUp.data.id] });
    eq(first.status, 200, 'webhook own attachment');
    assert(first.data.attachments?.some((a) => a.id === ownUp.data.id), 'attachment missing from message');
    const reused = await exec({ content: 'reuse attachment', attachmentIds: [ownUp.data.id] });
    eq(reused.status, 400, 'webhook reused attachment');
    includes(reused.data?.error || '', 'Attachment already used', 'reused attachment error');
    return 'public thread 200; private/locked/foreign thread 400; foreign attachment 403; other-channel 400; reused 400';
  });

  await t.check('[A2] voice moderation hierarchy (403 above) + serverMute persists across rejoin/unmute', async () => {
    const vOwner = await registerUser(world, 'a2vo', 'A2 Voice Owner');
    const modLow = await registerUser(world, 'a2vm', 'A2 Voice Mod');
    const targetHigh = await registerUser(world, 'a2vh', 'A2 Voice High');
    const targetLow = await registerUser(world, 'a2vl', 'A2 Voice Low');
    const vg = await createGuild(world, vOwner, 'Audit2 Voice');
    for (const u of [modLow, targetHigh, targetLow]) await addMember(world, vg, vOwner, u);

    const modPerms =
      (1n << 22n) | // MUTE_MEMBERS
      (1n << 23n) | // DEAFEN_MEMBERS
      (1n << 24n); // MOVE_MEMBERS
    const modRoleRes = await api(world, `/api/guilds/${vg.id}/roles`, {
      method: 'POST',
      token: vOwner.token,
      body: { name: `qa-vmod-${world.tag}`, permissions: String(modPerms) },
    });
    eq(modRoleRes.status, 201, 'create voice mod role');
    const modRole = modRoleRes.data;
    const modPos = await api(world, `/api/guilds/${vg.id}/roles/${modRole.id}`, {
      method: 'PATCH',
      token: vOwner.token,
      body: { position: 2 },
    });
    eq(modPos.status, 200, 'voice mod role position');

    const highRoleRes = await api(world, `/api/guilds/${vg.id}/roles`, {
      method: 'POST',
      token: vOwner.token,
      body: { name: `qa-vhigh-${world.tag}`, permissions: '0' },
    });
    eq(highRoleRes.status, 201, 'create high target role');
    const highRole = highRoleRes.data;
    const highPos = await api(world, `/api/guilds/${vg.id}/roles/${highRole.id}`, {
      method: 'PATCH',
      token: vOwner.token,
      body: { position: 5 },
    });
    eq(highPos.status, 200, 'high role position');

    const assignMod = await api(
      world,
      `/api/guilds/${vg.id}/members/${modLow.id}/roles/${modRole.id}`,
      { method: 'PUT', token: vOwner.token }
    );
    eq(assignMod.status, 200, 'assign mod role');
    const assignHigh = await api(
      world,
      `/api/guilds/${vg.id}/members/${targetHigh.id}/roles/${highRole.id}`,
      { method: 'PUT', token: vOwner.token }
    );
    eq(assignHigh.status, 200, 'assign high role');

    const vcRes = await createChannel(world, vOwner.token, vg.id, {
      name: `qa-vmod-chan-${world.tag}`,
      type: 2,
    });
    eq(vcRes.status, 201, 'voice channel create');
    const vc = vcRes.data;

    const clients = [];
    try {
      const [cMod, cHigh, cLow] = await Promise.all([
        wsClient(world, modLow.token),
        wsClient(world, targetHigh.token),
        wsClient(world, targetLow.token),
      ]);
      clients.push(cMod, cHigh, cLow);

      cHigh.send('VOICE_JOIN', { guildId: vg.id, channelId: vc.id });
      await cHigh.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(high)' }
      );
      cLow.clear();
      cLow.send('VOICE_JOIN', { guildId: vg.id, channelId: vc.id });
      const lowJoin = await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(low)' }
      );
      const joinedIds = lowJoin.data.states.map((s) => s.userId);
      assert(joinedIds.includes(targetHigh.id) && joinedIds.includes(targetLow.id), 'voice join fixture missing states');

      const above = await api(world, `/api/guilds/${vg.id}/voice-states/${targetHigh.id}`, {
        method: 'PATCH',
        token: modLow.token,
        body: { mute: true },
      });
      eq(above.status, 403, 'moderate higher-role target');
      includes(above.data?.error || '', 'Missing Permissions', 'hierarchy error');

      cLow.clear();
      const mute = await api(world, `/api/guilds/${vg.id}/voice-states/${targetLow.id}`, {
        method: 'PATCH',
        token: modLow.token,
        body: { mute: true },
      });
      eq(mute.status, 200, 'moderate lower target');
      eq(mute.data.serverMute, true, 'moderate mute response');
      const muteEvt = await cLow.waitFor(
        (f) =>
          f.type === 'VOICE_STATE_UPDATE' &&
          f.data?.userId === targetLow.id &&
          f.data?.serverMute === true,
        { timeout: 8000, label: 'VOICE_STATE_UPDATE(serverMute)' }
      );
      eq(muteEvt.data.channelId, vc.id, 'muted state channel');

      // Leave and rejoin: server mute must persist from voice_moderation.
      cLow.clear();
      cLow.send('VOICE_LEAVE', {});
      await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === targetLow.id && f.data?.channelId === null,
        { timeout: 8000, label: 'VOICE_LEAVE(low)' }
      );
      cLow.clear();
      cLow.send('VOICE_JOIN', { guildId: vg.id, channelId: vc.id });
      const rejoinMuted = await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(rejoin muted)' }
      );
      const mutedState = rejoinMuted.data.states.find((s) => s.userId === targetLow.id);
      assert(mutedState, 'rejoined muted state missing');
      eq(mutedState.serverMute, true, 'serverMute persisted across rejoin');

      // Unmute, then leave/rejoin again: cleared mute must also persist.
      cLow.clear();
      const unmute = await api(world, `/api/guilds/${vg.id}/voice-states/${targetLow.id}`, {
        method: 'PATCH',
        token: modLow.token,
        body: { mute: false },
      });
      eq(unmute.status, 200, 'unmute lower target');
      eq(unmute.data.serverMute, false, 'unmute response');
      await cLow.waitFor(
        (f) =>
          f.type === 'VOICE_STATE_UPDATE' &&
          f.data?.userId === targetLow.id &&
          f.data?.serverMute === false,
        { timeout: 8000, label: 'VOICE_STATE_UPDATE(unmute)' }
      );
      cLow.clear();
      cLow.send('VOICE_LEAVE', {});
      await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === targetLow.id && f.data?.channelId === null,
        { timeout: 8000, label: 'VOICE_LEAVE(unmuted)' }
      );
      cLow.clear();
      cLow.send('VOICE_JOIN', { guildId: vg.id, channelId: vc.id });
      const rejoinClean = await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(rejoin unmuted)' }
      );
      const cleanState = rejoinClean.data.states.find((s) => s.userId === targetLow.id);
      assert(cleanState, 'rejoined unmuted state missing');
      eq(cleanState.serverMute, false, 'unmute persisted across rejoin');
      return 'higher role target 403; lower target 200 + serverMute WS; mute survives rejoin; unmute survives rejoin';
    } finally {
      for (const c of clients) {
        try {
          await c.close();
        } catch {
          /* ignore */
        }
      }
    }
  });

  await t.check('[A2] new-endpoint rate limits: transfer 5/min, passkey options 30/min → 429 + Retry-After', async () => {
    const rlUser = await registerUser(world, 'a2rl', 'Audit2 Limits');
    const rlg = await createGuild(world, rlUser, 'Audit2 Limits');
    for (let i = 1; i <= 5; i++) {
      const res = await api(world, `/api/guilds/${rlg.id}/transfer-ownership`, {
        method: 'POST',
        token: rlUser.token,
        body: { userId: rlUser.id },
      });
      eq(res.status, 400, `transfer attempt ${i} (self target)`);
    }
    const transfer429 = await api(world, `/api/guilds/${rlg.id}/transfer-ownership`, {
      method: 'POST',
      token: rlUser.token,
      body: { userId: rlUser.id },
    });
    eq(transfer429.status, 429, 'transfer 6th attempt');
    eq(transfer429.data?.error, 'Too many requests', 'transfer 429 body');
    assert(transfer429.headers?.['retry-after'], 'transfer 429 missing Retry-After');
    const transferRetry = Number(transfer429.headers['retry-after']);
    assert(Number.isFinite(transferRetry) && transferRetry >= 1, `transfer Retry-After ${transfer429.headers['retry-after']}`);

    const pkUser = await registerUser(world, 'a2pk', 'A2 PK Limits');
    let lastOk = null;
    for (let i = 1; i <= 30; i++) {
      lastOk = await api(world, '/api/users/@me/passkeys/options', {
        method: 'POST',
        token: pkUser.token,
        body: {},
      });
      assert(lastOk.status === 200, `passkey options attempt ${i}: expected 200, got ${lastOk.status}`);
    }
    assert(lastOk.data?.challenge, 'passkey options missing challenge');
    const pk429 = await api(world, '/api/users/@me/passkeys/options', {
      method: 'POST',
      token: pkUser.token,
      body: {},
    });
    eq(pk429.status, 429, 'passkey options 31st attempt');
    eq(pk429.data?.error, 'Too many requests', 'passkey 429 body');
    assert(pk429.headers?.['retry-after'], 'passkey 429 missing Retry-After');
    const pkRetry = Number(pk429.headers['retry-after']);
    assert(Number.isFinite(pkRetry) && pkRetry >= 1, `passkey Retry-After ${pk429.headers['retry-after']}`);
    return `transfer 6th → 429 (Retry-After ${transferRetry}s); passkey options 31st → 429 (Retry-After ${pkRetry}s)`;
  });
}
