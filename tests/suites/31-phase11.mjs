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

  await t.check('[P11] friend request privacy rule: everyone/server_members only + READY', async () => {
    const target = await registerUser(world, 'p11ft', 'P11 F Target');
    const outsider = await registerUser(world, 'p11fo', 'P11 F Outsider');
    const shared = await registerUser(world, 'p11fs', 'P11 F Shared');
    const f1 = await registerUser(world, 'p11f1', 'P11 F One');
    const guild = await createGuild(world, target, 'P11 Friends');
    await addMember(world, guild, target, shared);

    const bad = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'nope' },
    });
    eq(bad.status, 400, 'invalid friendRequestRule');

    // friends_of_friends is no longer accepted.
    const fof = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'friends_of_friends' },
    });
    eq(fof.status, 400, 'friends_of_friends rejected');

    const patchServer = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'server_members' },
    });
    eq(patchServer.status, 200, 'set server_members rule');
    eq(patchServer.data.friendRequestRule, 'server_members', 'PATCH friendRequestRule');
    const ws = await wsClient(world, target.token);
    try {
      const ready = ws.frames.find((f) => f.type === 'READY');
      eq(ready?.data?.friendRequestRule, 'server_members', 'READY friendRequestRule');
    } finally {
      await ws.close();
    }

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

    // A friend who does NOT share a server is denied under server_members.
    const r1 = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: f1.token,
      body: { username: target.username },
    });
    eq(r1.status, 403, 'non-shared friend denied under server_members');

    const back = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { friendRequestRule: 'everyone' },
    });
    eq(back.status, 200, 'reset friendRequestRule everyone');
    const okBack = await api(world, '/api/friends/requests', {
      method: 'POST',
      token: outsider.token,
      body: { username: target.username },
    });
    eq(okBack.status, 201, 'everyone rule allows outsider');
    return 'server_members requires shared guild; friends_of_friends rejected 400; READY field; everyone allows all';
  });

  await t.check('[P11] priority speaker removed: voice states carry no flag and updates are ignored', async () => {
    const owner = await registerUser(world, 'p11po', 'P11 P Owner');
    const other = await registerUser(world, 'p11ph', 'P11 P Other');
    const guild = await createGuild(world, owner, 'P11 Priority');
    await addMember(world, guild, owner, other);
    const chRes = await createChannel(world, owner.token, guild.id, {
      name: `qa-prio-${world.tag}`,
      type: 2,
    });
    eq(chRes.status, 201, 'voice channel create');
    const vc = chRes.data;

    const cOwner = await wsClient(world, owner.token);
    const cOther = await wsClient(world, other.token);
    try {
      cOwner.send('VOICE_JOIN', { guildId: guild.id, channelId: vc.id });
      const ownerList = await cOwner.waitFor(
        (f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id,
        { timeout: 8000, label: 'VOICE_STATE_LIST(owner)' }
      );
      const ownerState = ownerList.data.states.find((s) => s.userId === owner.id);
      assert(ownerState, 'owner state missing');
      assert(!('prioritySpeaker' in ownerState), 'voice state must not carry prioritySpeaker');

      cOther.send('VOICE_JOIN', { guildId: guild.id, channelId: vc.id });
      await cOther.waitFor((f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === vc.id, {
        timeout: 8000,
        label: 'VOICE_STATE_LIST(other)',
      });
      cOwner.clear();
      cOwner.send('VOICE_STATE_UPDATE', { prioritySpeaker: true });
      await new Promise((r) => setTimeout(r, 400));
      assert(
        !cOther.frames.some(
          (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.prioritySpeaker === true
        ),
        'prioritySpeaker update must not broadcast'
      );
      return 'voice states omit prioritySpeaker; VOICE_STATE_UPDATE prioritySpeaker ignored';
    } finally {
      await cOwner.close();
      await cOther.close();
    }
  });
}
