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
    await t.check('[P7] scheduled message arrives near future + WS events + history', async () => {
      const content = `qa-sched-${world.tag}`;
      ws.clear();
      const future = Date.now() + 2000;
      const created = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content, scheduledAt: future, nonce: `qa-sched-nonce-${world.tag}` },
      });
      eq(created.status, 201, 'create scheduled message');
      const row = created.data;
      eq(row.status, 'PENDING', 'scheduled initial status');
      eq(row.content, content, 'scheduled content');
      eq(row.channelId, guild.generalId, 'scheduled channel');
      assert(row.id && row.scheduledAt === Math.trunc(future), 'scheduled id/time missing');

      const createEvt = await ws.waitFor(
        (f) => f.type === 'SCHEDULED_MESSAGE_CREATE' && f.data?.id === row.id,
        { timeout: 8000, label: 'SCHEDULED_MESSAGE_CREATE' }
      );
      eq(createEvt.data.status, 'PENDING', 'CREATE event status');

      const sent = await ws.waitFor(
        (f) => f.type === 'SCHEDULED_MESSAGE_SENT' && f.data?.id === row.id,
        { timeout: 16000, label: 'SCHEDULED_MESSAGE_SENT' }
      );
      const sentMessageId = sent.data.messageId;
      assert(sentMessageId, 'SENT event missing messageId');
      eq(sent.data.message?.content, content, 'SENT event message content');

      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=50`, {
        token: owner.token,
      });
      eq(history.status, 200, 'history after send');
      const stored = history.data.find((m) => m.id === sentMessageId);
      assert(stored, 'scheduled message missing from history');
      eq(stored.content, content, 'stored content');
      eq(stored.author?.id, owner.id, 'stored author');

      const list = await api(world, '/api/users/@me/scheduled-messages?status=SENT', { token: owner.token });
      eq(list.status, 200, 'GET SENT scheduled');
      const sentRow = list.data.find((s) => s.id === row.id);
      assert(sentRow, 'sent row missing from status=SENT');
      eq(sentRow.status, 'SENT', 'SENT row status');
      eq(sentRow.sentMessageId, sentMessageId, 'SENT row sentMessageId');

      const pending = await api(world, '/api/users/@me/scheduled-messages?status=PENDING', { token: owner.token });
      assert(!pending.data.some((s) => s.id === row.id), 'sent row still PENDING');
      return `delivered as ${sentMessageId} after ${Math.max(0, future - Date.now())}ms window`;
    });

    await t.check('[P7] scheduled message cancel works + second cancel 409', async () => {
      ws.clear();
      const created = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content: `qa-sched-cancel-${world.tag}`, scheduledAt: Date.now() + 600000 },
      });
      eq(created.status, 201, 'create far-future scheduled');
      const id = created.data.id;
      await ws.waitFor((f) => f.type === 'SCHEDULED_MESSAGE_CREATE' && f.data?.id === id, {
        timeout: 8000,
        label: 'CREATE(cancel fixture)',
      });

      const del = await api(world, `/api/scheduled-messages/${id}`, {
        method: 'DELETE',
        token: owner.token,
      });
      eq(del.status, 204, 'cancel scheduled');
      const evt = await ws.waitFor((f) => f.type === 'SCHEDULED_MESSAGE_CANCEL' && f.data?.id === id, {
        timeout: 8000,
        label: 'SCHEDULED_MESSAGE_CANCEL',
      });
      eq(evt.data.channelId, guild.generalId, 'CANCEL event channel');

      const canceled = await api(world, '/api/users/@me/scheduled-messages?status=CANCELED', {
        token: owner.token,
      });
      const row = canceled.data.find((s) => s.id === id);
      assert(row, 'canceled row missing from status=CANCELED');
      eq(row.status, 'CANCELED', 'canceled status');
      const pending = await api(world, '/api/users/@me/scheduled-messages?status=PENDING', { token: owner.token });
      assert(!pending.data.some((s) => s.id === id), 'canceled row still PENDING');

      const again = await api(world, `/api/scheduled-messages/${id}`, {
        method: 'DELETE',
        token: owner.token,
      });
      eq(again.status, 409, 'second cancel status');
      return `canceled ${id}; WS CANCEL; status CANCELED; re-cancel 409`;
    });

    await t.check('[P7] scheduled validation: too soon / empty / bad content', async () => {
      const tooSoon = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content: 'too soon', scheduledAt: Date.now() + 300 },
      });
      eq(tooSoon.status, 400, 'scheduledAt too soon');
      includes(tooSoon.data?.error || '', 'scheduledAt', 'too-soon error');

      const empty = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content: '   ', scheduledAt: Date.now() + 5000 },
      });
      eq(empty.status, 400, 'empty scheduled content');

      const tooLong = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content: 'x'.repeat(2001), scheduledAt: Date.now() + 5000 },
      });
      eq(tooLong.status, 400, 'scheduled content too long');

      const missing = await api(world, `/api/channels/${guild.generalId}/scheduled-messages`, {
        method: 'POST',
        token: owner.token,
        body: { content: 'no time' },
      });
      eq(missing.status, 400, 'scheduled missing time');
      return '400 for too-soon, empty, >2000 chars and missing scheduledAt';
    });

    await t.check('[P7] reminder fires (WS REMINDER_FIRE + inbox), dismiss keeps bookmark', async () => {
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
      eq(put.status, 204, 'set reminder');

      const reminders = await api(world, '/api/users/@me/reminders', { token: owner.token });
      eq(reminders.status, 200, 'GET reminders');
      assert(reminders.data.some((r) => r.messageId === mid), 'reminder missing from list');
      const rrow = reminders.data.find((r) => r.messageId === mid);
      eq(rrow.fired, false, 'new reminder fired flag');
      assert(rrow.reminderAt > Date.now(), 'new reminder time should be future');

      const fire = await ws.waitFor(
        (f) => f.type === 'REMINDER_FIRE' && f.data?.bookmark?.messageId === mid,
        { timeout: 16000, label: 'REMINDER_FIRE' }
      );
      eq(fire.data.bookmark.channelId, guild.generalId, 'REMINDER_FIRE channelId');
      eq(fire.data.message?.id, mid, 'REMINDER_FIRE message');

      const inbox = await api(world, '/api/users/@me/inbox', { token: owner.token });
      eq(inbox.status, 200, 'GET inbox after reminder');
      const entry = inbox.data.mentions.find((m) => m.messageId === mid);
      assert(entry, 'reminder missing from inbox mentions');
      eq(entry.type, 'reminder', 'inbox reminder type');
      eq(entry.channelId, guild.generalId, 'inbox reminder channel');

      const bookmarks = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      assert(bookmarks.data.some((b) => (b.message?.id || b.messageId) === mid), 'bookmark gone after reminder');

      const done = await api(world, `/api/users/@me/reminders/${mid}/done`, {
        method: 'POST',
        token: owner.token,
        body: {},
      });
      eq(done.status, 204, 'dismiss reminder');
      const after = await api(world, '/api/users/@me/reminders', { token: owner.token });
      assert(!after.data.some((r) => r.messageId === mid), 'dismissed reminder still listed');
      const bookmarks2 = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      assert(bookmarks2.data.some((b) => (b.message?.id || b.messageId) === mid), 'bookmark removed by dismiss');

      const doneAgain = await api(world, `/api/users/@me/reminders/${mid}/done`, {
        method: 'POST',
        token: owner.token,
        body: {},
      });
      eq(doneAgain.status, 404, 'dismiss again after fire/clear');
      return `fired ${mid} → inbox type reminder; done 204; bookmark retained`;
    });

    await t.check('[P7] reminder delete clears time but keeps bookmark', async () => {
      const msg = await postMessage(world, owner.token, guild.generalId, {
        content: `qa-remind-del-${world.tag}`,
      });
      eq(msg.status, 201, 'reminder fixture message');
      const mid = msg.data.id;
      const put = await api(world, `/api/messages/${mid}/bookmark`, {
        method: 'PUT',
        token: owner.token,
        body: { reminderAt: Date.now() + 600000 },
      });
      eq(put.status, 204, 'set far reminder');
      const listed = await api(world, '/api/users/@me/reminders', { token: owner.token });
      assert(listed.data.some((r) => r.messageId === mid), 'far reminder not listed');

      const del = await api(world, `/api/users/@me/reminders/${mid}`, {
        method: 'DELETE',
        token: owner.token,
      });
      eq(del.status, 204, 'delete reminder');
      const after = await api(world, '/api/users/@me/reminders', { token: owner.token });
      assert(!after.data.some((r) => r.messageId === mid), 'deleted reminder still listed');
      const bookmarks = await api(world, '/api/users/@me/bookmarks', { token: owner.token });
      assert(bookmarks.data.some((b) => (b.message?.id || b.messageId) === mid), 'bookmark lost after reminder delete');

      const futureOnly = await api(world, `/api/messages/${mid}/bookmark`, {
        method: 'PUT',
        token: owner.token,
        body: { reminderAt: Date.now() - 1000 },
      });
      eq(futureOnly.status, 400, 'past reminderAt rejected');
      return 'DELETE reminder 204, bookmark retained; past reminderAt 400';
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

      // friends: only accepted friends (F) + self.
      eq((await patchMe(world, T, { profileVisibility: 'friends' })).status, 200, 'set visibility friends');
      await assertVisible(T, 'self@friends');
      await assertVisible(F, 'friend@friends');
      await assertHidden(S, 'shared@friends');
      await assertHidden(N, 'neither@friends');

      return 'everyone=all; small_servers=shared only; friends=friends only; self always sees; hidden bio/connections';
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
