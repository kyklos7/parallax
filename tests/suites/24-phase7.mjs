import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  postMessage,
  registerUser,
  sleep,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

async function patchMe(world, user, body) {
  return api(world, '/api/users/@me', { method: 'PATCH', token: user.token, body });
}

function includesAll(list, expected, label) {
  for (const value of expected) {
    assert(list.includes(value), `${label}: expected ${JSON.stringify(value)} in ${JSON.stringify(list)}`);
  }
}

export default async function phase7Suite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'p7o', 'P7 Owner');
  const member = await registerUser(world, 'p7m', 'P7 Member');
  const guild = await createGuild(world, owner, 'P7');
  await addMember(world, guild, owner, member);
  const ws = await wsClient(world, owner.token);

  try {
    await t.check('[P7] scheduled messages removed: endpoints 404, no WS frames, channels still accept messages', async () => {
      const content = `qa-sched-${world.tag}`;
      ws.clear();
      const future = Date.now() + 2000;
      const created = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content, scheduledAt: future, nonce: `qa-sched-nonce-${world.tag}` },
      });
      eq(created.status, 404, 'scheduled create removed');
      const list = await api(world, '/api/users/@me/scheduled-messages', { token: owner.token });
      eq(list.status, 404, 'scheduled list removed');
      const del = await api(world, '/api/scheduled-messages/123456789', {
        method: 'DELETE',
        token: owner.token,
      });
      eq(del.status, 404, 'scheduled cancel removed');

      // Give the scheduler tick time: no scheduled message should ever arrive.
      await sleep(6500);
      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=50`, {
        token: owner.token,
      });
      eq(history.status, 200, 'history');
      assert(!history.data.some((m) => m.content === content), 'removed scheduled message was still delivered');
      assert(
        !ws.frames.some((f) => String(f.type || '').startsWith('SCHEDULED_MESSAGE')),
        'scheduled WS frames still emitted'
      );

      // Normal message send still works (scheduler removal did not break dispatch paths).
      const direct = await postMessage(world, owner.token, guild.generalId, {
        content: `qa-direct-${world.tag}`,
      });
      eq(direct.status, 201, 'direct send still works');
      return 'scheduled create/list/cancel 404; nothing delivered after tick; direct send 201';
    });

    await t.check('[P7] reminders removed: bookmark/reminder endpoints 404, nothing fires', async () => {
      const msg = await postMessage(world, owner.token, guild.generalId, {
        content: `qa-remind-${world.tag}`,
      });
      eq(msg.status, 201, 'reminder message create');
      const mid = msg.data.id;
      ws.clear();

      const put = await api(world, `/api/messages/${mid}/bookmark`, {
        method: 'PUT',
        token: owner.token,
        body: { reminderAt: Date.now() + 2000 },
      });
      eq(put.status, 404, 'set reminder removed');
      const reminders = await api(world, '/api/users/@me/reminders', { token: owner.token });
      eq(reminders.status, 404, 'GET reminders removed');
      const done = await api(world, `/api/users/@me/reminders/${mid}/done`, {
        method: 'POST',
        token: owner.token,
        body: {},
      });
      eq(done.status, 404, 'dismiss reminder removed');
      const del = await api(world, `/api/users/@me/reminders/${mid}`, {
        method: 'DELETE',
        token: owner.token,
      });
      eq(del.status, 404, 'delete reminder removed');
      const bookmarks = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      eq(bookmarks.status, 404, 'bookmarks removed');
      const inbox = await api(world, '/api/users/@me/inbox', { token: owner.token });
      eq(inbox.status, 404, 'inbox removed');

      await sleep(6500);
      assert(
        !ws.frames.some((f) => f.type === 'REMINDER_FIRE'),
        'REMINDER_FIRE still emitted'
      );
      return 'bookmark/reminder endpoints 404; no REMINDER_FIRE after tick';
    });


    await t.check('[P7] pinned DMs/channels roundtrip via PATCH, GET and WS READY', async () => {
      const dmRes = await api(world, '/api/dms', {
        method: 'POST',
        token: owner.token,
        body: { recipientId: member.id },
      });
      assert([200, 201].includes(dmRes.status), `DM create ${dmRes.status}`);
      const dmId = dmRes.data.id;

      const patch = await patchMe(world, owner, {
        pinnedDms: [dmId],
        pinnedChannels: [guild.generalId],
      });
      eq(patch.status, 200, 'PATCH pinned prefs');
      includesAll(patch.data.pinnedDms, [dmId], 'PATCH pinnedDms');
      includesAll(patch.data.pinnedChannels, [guild.generalId], 'PATCH pinnedChannels');

      const me = await api(world, '/api/users/@me', { token: owner.token });
      includesAll(me.data.pinnedDms, [dmId], 'GET pinnedDms');
      includesAll(me.data.pinnedChannels, [guild.generalId], 'GET pinnedChannels');

      const readyWs = await wsClient(world, owner.token);
      try {
        const ready = readyWs.frames.find((f) => f.type === 'READY');
        assert(ready, 'READY missing');
        includesAll(ready.data.pinnedDms, [dmId], 'READY pinnedDms');
        includesAll(ready.data.pinnedChannels, [guild.generalId], 'READY pinnedChannels');
      } finally {
        await readyWs.close();
      }

      const badDms = await patchMe(world, owner, { pinnedDms: 'not-an-array' });
      eq(badDms.status, 400, 'bad pinnedDms type');
      const badChans = await patchMe(world, owner, { pinnedChannels: { nope: true } });
      eq(badChans.status, 400, 'bad pinnedChannels type');
      const badVis = await patchMe(world, owner, { profileVisibility: 'nobody' });
      eq(badVis.status, 400, 'bad profileVisibility');

      const clear = await patchMe(world, owner, { pinnedDms: [], pinnedChannels: [] });
      eq(clear.status, 200, 'clear pinned prefs');
      eq(clear.data.pinnedDms.length, 0, 'pinnedDms cleared');
      eq(clear.data.pinnedChannels.length, 0, 'pinnedChannels cleared');
      return `pinned dm ${dmId} + channel ${guild.generalId}; READY carries both; invalid types 400`;
    });

    await t.check('[P7] profile visibility everyone/small_servers/friends + hidden bio/connections', async () => {
      const T = await registerUser(world, 'p7t', 'P7 Target');
      const F = await registerUser(world, 'p7f', 'P7 Friend');
      const S = await registerUser(world, 'p7s', 'P7 Shared');
      const N = await registerUser(world, 'p7n', 'P7 Neither');
      const bio = `qa-profile-bio-${world.tag}`;
      const connUrl = `https://example.com/qa-profile-${world.tag}`;

      const bioPatch = await patchMe(world, T, { bio });
      eq(bioPatch.status, 200, 'set profile bio');
      eq(bioPatch.data.bio, bio, 'bio saved');
      const conn = await api(world, '/api/users/@me/connections', {
        method: 'POST',
        token: T.token,
        body: { type: 'website', url: connUrl, name: 'QA Site', visibility: 1 },
      });
      eq(conn.status, 201, 'create profile connection');

      const req = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: F.token,
        body: { username: T.username },
      });
      eq(req.status, 201, 'friend request F→T');
      const acc = await api(world, `/api/friends/requests/${req.data.id}/accept`, {
        method: 'POST',
        token: T.token,
        body: {},
      });
      eq(acc.status, 200, 'T accepts F');

      const sharedGuild = await createGuild(world, T, 'P7 Profile Shared');
      await addMember(world, sharedGuild, T, S);

      const profileFor = (who) => api(world, `/api/users/${T.id}`, { token: who.token });
      const connectionsFor = (who) => api(world, `/api/users/${T.id}/connections`, { token: who.token });

      async function assertVisible(who, label) {
        const p = await profileFor(who);
        eq(p.status, 200, `${label} profile status`);
        eq(p.data.bio, bio, `${label} bio`);
        eq(p.data.bioHidden, false, `${label} bioHidden`);
        assert(!p.data.connectionsHidden, `${label} connectionsHidden should be absent/false`);
        assert(
          Array.isArray(p.data.connections) && p.data.connections.some((c) => c.url === connUrl),
          `${label} profile connections missing url: ${JSON.stringify(p.data.connections)}`
        );
        const c = await connectionsFor(who);
        eq(c.status, 200, `${label} connections status`);
        assert(c.data.some((x) => x.url === connUrl), `${label} connections endpoint missing url`);
      }

      async function assertHidden(who, label) {
        const p = await profileFor(who);
        eq(p.status, 200, `${label} profile status`);
        eq(p.data.bio, '', `${label} bio should be empty`);
        eq(p.data.bioHidden, true, `${label} bioHidden`);
        eq(p.data.connectionsHidden, true, `${label} connectionsHidden`);
        eq(p.data.connections?.length ?? 0, 0, `${label} connections count`);
        const c = await connectionsFor(who);
        eq(c.status, 200, `${label} connections status`);
        eq(c.data.length, 0, `${label} connections endpoint should be empty`);
      }

      // everyone: everyone + self see the full profile.
      eq((await patchMe(world, T, { profileVisibility: 'everyone' })).status, 200, 'set visibility everyone');
      await assertVisible(T, 'self@everyone');
      await assertVisible(F, 'friend@everyone');
      await assertVisible(S, 'shared@everyone');
      await assertVisible(N, 'neither@everyone');

      // small_servers: only users sharing a guild (S) + self.
      eq((await patchMe(world, T, { profileVisibility: 'small_servers' })).status, 200, 'set visibility small_servers');
      await assertVisible(T, 'self@small_servers');
      await assertVisible(S, 'shared@small_servers');
      await assertHidden(F, 'friend@small_servers');
      await assertHidden(N, 'neither@small_servers');

      // 'friends' is no longer a valid profile visibility value.
      eq((await patchMe(world, T, { profileVisibility: 'friends' })).status, 400, 'friends visibility rejected');
      // people-in-my-servers is the only restricted level; friends who do not
      // share a server still cannot see the full profile.
      await assertHidden(F, 'friend-no-shared@small_servers');

      return 'everyone=all; small_servers=shared only; friends rejected 400; self always sees; hidden bio/connections';
    });

    await t.check('[P7] friend request note trimmed, truncated to 140, in DTO and WS', async () => {
      const A = await registerUser(world, 'p7fa', 'P7 Friend A');
      const B = await registerUser(world, 'p7fb', 'P7 Friend B');
      const C = await registerUser(world, 'p7fc', 'P7 Friend C');
      const bws = await wsClient(world, B.token);
      try {
        bws.clear();
        const note = '  qa hello note  ';
        const req = await api(world, '/api/friends/requests', {
          method: 'POST',
          token: A.token,
          body: { username: B.username, note },
        });
        eq(req.status, 201, 'request with note');
        eq(req.data.note, 'qa hello note', 'note trimmed');
        const evt = await bws.waitFor(
          (f) => f.type === 'FRIEND_REQUEST' && f.data?.id === req.data.id,
          { timeout: 8000, label: 'FRIEND_REQUEST(note)' }
        );
        eq(evt.data.note, 'qa hello note', 'WS note');
        eq(evt.data.from?.id, A.id, 'WS from');

        const incoming = await api(world, '/api/friends', { token: B.token });
        const row = incoming.data.incoming.find((r) => r.id === req.data.id);
        assert(row, 'incoming request missing');
        eq(row.note, 'qa hello note', 'incoming DTO note');
        assert(row.from?.id === A.id, 'incoming from missing');
      } finally {
        await bws.close();
      }

      const long = 'q'.repeat(200);
      const req2 = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: A.token,
        body: { username: C.username, note: long },
      });
      eq(req2.status, 201, 'request with long note');
      eq(req2.data.note.length, 140, 'note length capped at 140');
      eq(req2.data.note, long.slice(0, 140), 'note prefix kept');

      return 'trimmed note in DTO + WS; 200 chars truncated to 140';
    });

    await t.check('[P7] upload cap: boost-era 20MB limit lifted (20MB+1 accepted); >100MB still rejected 413', async () => {
      // The 20MB cap was a boost-era perk gate; boosting is retired and uploads
      // are lifted to 100MB. 20MB+1 must now be accepted.
      const lifted = await uploadFile(world, '/api/uploads', {
        token: owner.token,
        file: {
          filename: `qa-21mb-${world.tag}.txt`,
          contentType: 'text/plain',
          data: Buffer.alloc(20 * 1024 * 1024 + 1, 0x61),
        },
        timeoutMs: 120000,
      });
      eq(lifted.status, 201, '20MB+1 accepted after cap lift');
      assert(lifted.data && lifted.data.id, '20MB+1 upload id missing');

      // Above the 100MB platform limit the request is rejected (edge or origin 413).
      const file = {
        filename: `qa-big-${world.tag}.bin`,
        contentType: 'application/octet-stream',
        data: Buffer.alloc(100 * 1024 * 1024 + 1, 0x61),
      };
      const res = await uploadFile(world, '/api/uploads', {
        token: owner.token,
        file,
        timeoutMs: 120000,
      });
      eq(res.status, 413, 'oversize upload status');
      return '20MB+1 → 201 (cap lifted); 100MB+1 → 413';
    });
  } finally {
    await ws.close();
  }
}
