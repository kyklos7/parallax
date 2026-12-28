import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
  wsClient,
} from '../lib/p2.mjs';

export default async function phase11Suite({ world, browser: _browser, t }) {
  await t.check('[P11] super reactions: normal add, super upgrade, fields, WS super flag, remove', async () => {
    const owner = await registerUser(world, 'p11ro', 'P11 R Owner');
    const member = await registerUser(world, 'p11rm', 'P11 R Member');
    const guild = await createGuild(world, owner, 'P11 Reactions');
    await addMember(world, guild, owner, member);
    const msg = await postMessage(world, owner.token, guild.generalId, {
      content: `qa-p11-react-${world.tag}`,
    });
    eq(msg.status, 201, 'reaction fixture message');
    const mid = msg.data.id;
    const emoji = '🔥';
    const enc = encodeURIComponent(emoji);
    const ws = await wsClient(world, owner.token);
    try {
      ws.clear();
      const normal = await api(world, `/api/messages/${mid}/reactions/${enc}/@me`, {
        method: 'PUT',
        token: member.token,
        body: {},
      });
      eq(normal.status, 204, 'normal reaction add');
      const addEvt = await ws.waitFor(
        (f) => f.type === 'REACTION_ADD' && f.data?.messageId === mid && f.data?.userId === member.id,
        { timeout: 8000, label: 'REACTION_ADD(normal)' }
      );
      eq(addEvt.data.super, false, 'normal reaction WS super flag');
      await ws.waitFor(
        (f) =>
          f.type === 'MESSAGE_REACTION_ADD' &&
          f.data?.messageId === mid &&
          f.data?.userId === member.id &&
          f.data?.super === false,
        { timeout: 8000, label: 'MESSAGE_REACTION_ADD(normal)' }
      );

      let list = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: member.token,
      });
      let row = list.data.find((m) => m.id === mid);
      let react = row.reactions.find((r) => r.emoji === emoji);
      eq(react.count, 1, 'normal count');
      eq(react.superCount, 0, 'normal superCount');
      eq(react.me, true, 'normal me');
      eq(react.meSuper, false, 'normal meSuper');
      assert(Array.isArray(react.superUsers) && react.superUsers.length === 0, 'normal superUsers non-empty');

      ws.clear();
      const superAdd = await api(world, `/api/messages/${mid}/reactions/${enc}/@me?super=true`, {
        method: 'PUT',
        token: member.token,
        body: {},
      });
      eq(superAdd.status, 204, 'super upgrade');
      const superEvt = await ws.waitFor(
        (f) =>
          f.type === 'REACTION_ADD' &&
          f.data?.messageId === mid &&
          f.data?.userId === member.id &&
          f.data?.super === true,
        { timeout: 8000, label: 'REACTION_ADD(super)' }
      );
      eq(superEvt.data.super, true, 'super WS flag');
      await ws.waitFor(
        (f) => f.type === 'MESSAGE_REACTION_ADD' && f.data?.messageId === mid && f.data?.super === true,
        { timeout: 8000, label: 'MESSAGE_REACTION_ADD(super)' }
      );

      list = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: member.token,
      });
      row = list.data.find((m) => m.id === mid);
      react = row.reactions.find((r) => r.emoji === emoji);
      eq(react.count, 1, 'upgraded count');
      eq(react.superCount, 1, 'upgraded superCount');
      eq(react.meSuper, true, 'upgraded meSuper');
      assert(react.superUsers.includes(member.id), 'superUsers missing member');
      const ownerView = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: owner.token,
      });
      const ownerReact = ownerView.data.find((m) => m.id === mid).reactions.find((r) => r.emoji === emoji);
      eq(ownerReact.me, false, 'owner me flag');
      eq(ownerReact.meSuper, false, 'owner meSuper flag');
      eq(ownerReact.superCount, 1, 'owner superCount');

      // Adding a normal reaction later must not downgrade the existing super.
      const downgrade = await api(world, `/api/messages/${mid}/reactions/${enc}/@me`, {
        method: 'PUT',
        token: member.token,
        body: { super: false },
      });
      eq(downgrade.status, 204, 'normal re-add');
      list = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: member.token,
      });
      react = list.data.find((m) => m.id === mid).reactions.find((r) => r.emoji === emoji);
      eq(react.superCount, 1, 'normal re-add did not downgrade');
      eq(react.meSuper, true, 'meSuper stayed true');

      const rm = await api(world, `/api/messages/${mid}/reactions/${enc}/@me?super=true`, {
        method: 'DELETE',
        token: member.token,
      });
      eq(rm.status, 204, 'remove super reaction');
      list = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: member.token,
      });
      row = list.data.find((m) => m.id === mid);
      assert(!row.reactions.some((r) => r.emoji === emoji), 'reaction still present after DELETE');

      const directSuper = await api(world, `/api/messages/${mid}/reactions/${enc}/@me`, {
        method: 'PUT',
        token: member.token,
        body: { super: true },
      });
      eq(directSuper.status, 204, 'direct super add via body');
      list = await api(world, `/api/channels/${guild.generalId}/messages?limit=10`, {
        token: member.token,
      });
      react = list.data.find((m) => m.id === mid).reactions.find((r) => r.emoji === emoji);
      eq(react.superCount, 1, 'direct super superCount');
      eq(react.meSuper, true, 'direct super meSuper');
      return 'normal → super upgrade → fields/superUsers; normal re-add no downgrade; DELETE clears; body super add';
    } finally {
      await ws.close();
    }
  });

  await t.check('[P11] friend request privacy rule: everyone/server_members/friends_of_friends + READY', async () => {
    const target = await registerUser(world, 'p11ft', 'P11 F Target');
    const outsider = await registerUser(world, 'p11fo', 'P11 F Outsider');
    const shared = await registerUser(world, 'p11fs', 'P11 F Shared');
    const f1 = await registerUser(world, 'p11f1', 'P11 F One');
    const f2 = await registerUser(world, 'p11f2', 'P11 F Two');
    const f3 = await registerUser(world, 'p11f3', 'P11 F Three');
    const guild = await createGuild(world, target, 'P11 Friends');
    await addMember(world, guild, target, shared);

    // Build target↔f1 friendship and f2↔f1 friendship while rule is everyone.
    const r1 = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: f1.token,
      body: { username: target.username },
    });
    eq(r1.status, 201, 'f1→target request');
    eq((await api(world, `/api/friends/requests/${r1.data.id}/accept`, { method: 'POST', token: target.token, body: {} })).status, 200, 'target accepts f1');
    const r2 = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: f2.token,
      body: { username: f1.username },
    });
    eq(r2.status, 201, 'f2→f1 request');
    eq((await api(world, `/api/friends/requests/${r2.data.id}/accept`, { method: 'POST', token: f1.token, body: {} })).status, 200, 'f1 accepts f2');

    const bad = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'nope' },
    });
    eq(bad.status, 400, 'invalid friendRequestRule');

    const patchServer = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'server_members' },
    });
    eq(patchServer.status, 200, 'set server_members rule');
    eq(patchServer.data.friendRequestRule, 'server_members', 'PATCH friendRequestRule');

    const den = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: outsider.token,
      body: { username: target.username },
    });
    eq(den.status, 403, 'outsider request under server_members');
    includes(den.data?.error || '', 'server members', 'server_members error');
    const okShared = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: shared.token,
      body: { username: target.username },
    });
    eq(okShared.status, 201, 'shared-guild member allowed');

    const patchFof = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'friends_of_friends' },
    });
    eq(patchFof.status, 200, 'set friends_of_friends rule');
    const ws = await wsClient(world, target.token);
    try {
      const ready = ws.frames.find((f) => f.type === 'READY');
      eq(ready?.data?.friendRequestRule, 'friends_of_friends', 'READY friendRequestRule');
    } finally {
      await ws.close();
    }

    const okFof = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: f2.token,
      body: { username: target.username },
    });
    eq(okFof.status, 201, 'friend-of-friend allowed');
    const deniedFof = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: f3.token,
      body: { username: target.username },
    });
    eq(deniedFof.status, 403, 'non-friends-of-friends denied');
    includes(deniedFof.data?.error || '', 'friends of friends', 'friends_of_friends error');
    const sharedDenied = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: shared.token,
      body: { username: target.username },
    });
    eq(sharedDenied.status, 403, 'shared guild no mutual denied under friends_of_friends');
    const back = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'everyone' },
    });
    eq(back.status, 200, 'reset friendRequestRule everyone');
    return 'server_members requires shared guild; friends_of_friends requires mutual; READY field; invalid 400';
  });

  await t.check('[P11] priority speaker: permission-gated self toggle, broadcast, reset on leave/rejoin', async () => {
    const owner = await registerUser(world, 'p11po', 'P11 P Owner');
    const high = await registerUser(world, 'p11ph', 'P11 P High');
    const low = await registerUser(world, 'p11pl', 'P11 P Low');
    const guild = await createGuild(world, owner, 'P11 Priority');
    await addMember(world, guild, owner, high);
    await addMember(world, guild, owner, low);
    const roleRes = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-prio-${world.tag}`, permissions: String(1n << 8n) },
    });
    eq(roleRes.status, 201, 'priority role create');
    const assign = await api(
      world,
      `/api/guilds/${guild.id}/members/${high.id}/roles/${roleRes.data.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assign.status, 200, 'assign priority role');
    const chRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-prio-${world.tag}`,
      type: 2,
    });
    eq(chRes.status, 201, 'priority voice channel create');
    const vc = chRes.data;

    const cHigh = await wsClient(world, high.token);
    const cLow = await wsClient(world, low.token);
    try {
      cHigh.send('VOICE_JOIN', { guildId: guild.id, channelId: vc.id });
      await cHigh.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(high)' }
      );
      cLow.send('VOICE_JOIN', { guildId: guild.id, channelId: vc.id });
      const lowList = await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(low)' }
      );
      const highState0 = lowList.data.states.find((s) => s.userId === high.id);
      assert(highState0, 'high state missing from list');
      eq(highState0.prioritySpeaker, false, 'default prioritySpeaker false');

      cLow.clear();
      cHigh.send('VOICE_STATE_UPDATE', { prioritySpeaker: true });
      const upd = await cLow.waitFor(
        (f) =>
          f.type === 'VOICE_STATE_UPDATE' &&
          f.data?.userId === high.id &&
          f.data?.prioritySpeaker === true,
        { timeout: 8000, label: 'prioritySpeaker update' }
      );
      eq(upd.data.channelId, vc.id, 'priority speaker update channel');

      cLow.clear();
      cHigh.clear();
      cLow.send('VOICE_STATE_UPDATE', { prioritySpeaker: true });
      const err = await cLow.waitFor(
        (f) => f.type === 'ERROR' && /Missing Permissions/i.test(f.data?.message || ''),
        { timeout: 8000, label: 'prioritySpeaker ERROR' }
      );
      assert(err, 'low prioritySpeaker denial missing');
      // Low must not get a broadcast claiming priority speaker.
      await new Promise((r) => setTimeout(r, 350));
      assert(
        !cHigh.frames.some(
          (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === low.id && f.data?.prioritySpeaker === true
        ),
        'low priority speaker broadcast despite denial'
      );

      cHigh.clear();
      cHigh.send('VOICE_LEAVE', {});
      await cLow.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === high.id && f.data?.channelId === null,
        { timeout: 8000, label: 'VOICE_LEAVE(high)' }
      );
      cHigh.clear();
      cHigh.send('VOICE_JOIN', { guildId: guild.id, channelId: vc.id });
      const rejoinList = await cHigh.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(rejoin)' }
      );
      const highRejoin = rejoinList.data.states.find((s) => s.userId === high.id);
      assert(highRejoin, 'high rejoin state missing');
      eq(highRejoin.prioritySpeaker, false, 'prioritySpeaker reset on leave/rejoin');
      return 'holder toggle broadcast; non-holder ERROR Missing Permissions; flag reset on leave/rejoin';
    } finally {
      await cHigh.close();
      await cLow.close();
    }
  });
}
