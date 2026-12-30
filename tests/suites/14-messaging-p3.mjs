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
import { PERM } from '../lib/p2.mjs';

export default async function messagingP3Suite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'm3own', 'P3 Msg Owner');
  const member = await registerUser(world, 'm3mem', 'P3 Msg Member');
  const outsider = await registerUser(world, 'm3out', 'P3 Msg Outsider');
  const guild = await createGuild(world, owner, 'P3 Messaging');
  await addMember(world, guild, owner, member);
  const second = await createChannel(world, owner.token, guild.id, {
    name: `p3-chan-${world.tag}`,
    type: 0,
  });
  assert(second.status === 201, `second channel create ${second.status}`);
  const generalId = guild.generalId;
  const secondId = second.data.id;

  let wsMember = null;
  try {
    wsMember = await wsClient(world, member.token);

    await t.check('[E14][J7] built-in slash command registry', async () => {
      const res = await api(world, '/api/commands');
      eq(res.status, 200, 'GET /api/commands');
      assert(Array.isArray(res.data.builtins) && res.data.builtins.length >= 11, 'builtins missing');
      const names = res.data.builtins.map((c) => c.name);
      for (const n of ['tts', 'me', 'spoiler', 'poll']) {
        assert(names.includes(n), `builtin ${n} missing`);
      }
      assert(Array.isArray(res.data.application), 'application list missing');
      return `${names.length} builtins incl. tts/me/spoiler/poll`;
    });

    await t.check('[E4] forward message to another channel', async () => {
      const src = await postMessage(world, owner.token, generalId, {
        content: `qa-fwd-src-${world.tag}`,
      });
      eq(src.status, 201, 'source message');
      const fwd = await api(world, `/api/messages/${src.data.id}/forward`, {
        method: 'POST',
        token: member.token,
        body: { targetChannelId: secondId },
      });
      eq(fwd.status, 201, 'forward message');
      eq(fwd.data.content, src.data.content, 'forwarded content');
      eq(fwd.data.channelId, secondId, 'target channel');
      eq(fwd.data.author.id, member.user.id, 'forwarder author');
      const meta = fwd.data.forwardedFrom;
      assert(meta, 'forwardedFrom missing');
      eq(meta.messageId, src.data.id, 'forwardedFrom.messageId');
      eq(meta.channelId, generalId, 'forwardedFrom.channelId');
      eq(meta.guildId, guild.id, 'forwardedFrom.guildId');
      eq(meta.author?.id, owner.user.id, 'forwardedFrom.author');
      const list = await api(world, `/api/channels/${secondId}/messages?limit=10`, {
        token: member.token,
      });
      assert(list.data.some((m) => m.id === fwd.data.id), 'forward missing in target history');
      return `message ${src.data.id} forwarded to ${secondId} with forwardedFrom metadata`;
    });

    await t.check('[AS] forward message to a user resolves/creates a DM and forwards there', async () => {
      const fSender = await registerUser(world, 'asfs', 'P3 AS Sender');
      const fTarget = await registerUser(world, 'asft', 'P3 AS Target');
      const fGuild = await createGuild(world, fSender, 'P3 AS Forward');
      const fChan = await createChannel(world, fSender.token, fGuild.id, {
        name: `p3-as-${world.tag}`,
        type: 0,
      });
      assert(fChan.status === 201, 'AS channel create');
      const src = await postMessage(world, fSender.token, fChan.data.id, {
        content: `qa-fwd-user-${world.tag}`,
      });
      eq(src.status, 201, 'source message');
      const fwd = await api(world, `/api/messages/${src.data.id}/forward`, {
        method: 'POST',
        token: fSender.token,
        body: { targetUserId: fTarget.id },
      });
      eq(fwd.status, 201, 'forward to user');
      eq(fwd.data.author.id, fSender.user.id, 'forwarder author');
      const meta = fwd.data.forwardedFrom;
      assert(meta && meta.messageId === src.data.id, 'forwardedFrom.metadata');
      const dmId = fwd.data.channelId;
      assert(dmId, 'forwarded into a DM channel');
      const dms = await api(world, '/api/dms', { token: fTarget.token });
      const dm = (Array.isArray(dms.data) ? dms.data : []).find((c) => c.id === dmId);
      assert(dm, 'target sees the resolved DM in their DM list');
      eq(dm.type, 1, 'target channel is a DM');
      const again = await api(world, `/api/messages/${src.data.id}/forward`, {
        method: 'POST',
        token: fSender.token,
        body: { targetUserId: fTarget.id },
      });
      eq(again.status, 201, 'second forward to same user');
      eq(again.data.channelId, dmId, 'reuses the existing DM');
      const list = await api(world, `/api/channels/${dmId}/messages?limit=10`, { token: fTarget.token });
      assert(list.data.some((m) => m.id === fwd.data.id), 'forward visible in DM history');
      const self = await api(world, `/api/messages/${src.data.id}/forward`, {
        method: 'POST',
        token: fSender.token,
        body: { targetUserId: fSender.user.id },
      });
      eq(self.status, 400, 'cannot forward to self');
      return `forward to user created/reused DM ${dmId}`;
    });

    await t.check('[J4][E25] bookmarks/reminders/scheduled removed (404)', async () => {
      const msg = await postMessage(world, owner.token, generalId, {
        content: `qa-bookmark-${world.tag}`,
      });
      eq(msg.status, 201, 'seed message');
      const add = await api(world, `/api/messages/${msg.data.id}/bookmark`, {
        method: 'PUT',
        token: member.token,
        body: {},
      });
      eq(add.status, 404, 'bookmark PUT removed');
      const list = await api(world, '/api/users/@me/bookmarks', { token: member.token });
      eq(list.status, 404, 'bookmarks GET removed');
      const del = await api(world, `/api/messages/${msg.data.id}/bookmark`, {
        method: 'DELETE',
        token: member.token,
      });
      eq(del.status, 404, 'bookmark DELETE removed');
      const reminders = await api(world, '/api/users/@me/reminders', { token: member.token });
      eq(reminders.status, 404, 'reminders GET removed');
      const reminderDone = await api(world, `/api/users/@me/reminders/${msg.data.id}/done`, {
        method: 'POST',
        token: member.token,
        body: {},
      });
      eq(reminderDone.status, 404, 'reminder done removed');
      const reminderDel = await api(world, `/api/users/@me/reminders/${msg.data.id}`, {
        method: 'DELETE',
        token: member.token,
      });
      eq(reminderDel.status, 404, 'reminder delete removed');
      const sched = await api(world, `/api/channels/${generalId}/scheduled-messages`, {
        method: 'POST',
        token: member.token,
        body: { content: 'qa-sched-gone', scheduledAt: Date.now() + 60000 },
      });
      eq(sched.status, 404, 'scheduled create removed');
      const schedList = await api(world, '/api/users/@me/scheduled-messages', { token: member.token });
      eq(schedList.status, 404, 'scheduled list removed');
      const schedDel = await api(world, '/api/scheduled-messages/123456789', {
        method: 'DELETE',
        token: member.token,
      });
      eq(schedDel.status, 404, 'scheduled delete removed');
      return 'bookmarks/reminders/scheduled endpoints all 404';
    });

    await t.check('[E20] poll create multiselect, vote/replace/retract, close + WS POLL_UPDATE', async () => {
      const created = await api(world, `/api/channels/${generalId}/polls`, {
        method: 'POST',
        token: owner.token,
        body: {
          question: `qa-poll-${world.tag}`,
          answers: [{ text: 'Red', emoji: '🔴' }, 'Blue', 'Green'],
          multiselect: true,
          durationSeconds: 3600,
          content: `poll-content-${world.tag}`,
        },
      });
      eq(created.status, 201, 'create poll');
      const poll = created.data.poll;
      const msg = created.data.message;
      assert(poll?.id && msg?.id, 'poll/message missing');
      eq(poll.answers.length, 3, 'answer count');
      eq(poll.multiselect, true, 'multiselect flag');
      eq(poll.totalVotes, 0, 'initial totalVotes');
      assert(poll.expiresAt > Date.now(), 'poll should not be expired');

      wsMember.clear();
      const vote1 = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'PUT',
        token: member.token,
        body: { answerIds: ['1', '2'] },
      });
      eq(vote1.status, 200, 'multiselect vote');
      eq(vote1.data.userVotes.sort().join(','), '1,2', 'userVotes after vote');
      eq(vote1.data.totalVotes, 2, 'totalVotes after vote');
      const counts1 = vote1.data.answers.map((a) => a.voteCount);
      eq(counts1.join(','), '1,1,0', 'vote counts');
      await wsMember.waitFor(
        (f) => f.type === 'POLL_UPDATE' && f.data?.poll?.id === poll.id,
        { timeout: 8000, label: 'POLL_UPDATE(vote)' }
      );

      const replace = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'PUT',
        token: member.token,
        body: { answerId: '3' },
      });
      eq(replace.status, 200, 'replace vote');
      eq(replace.data.userVotes.join(','), '3', 'replaced userVotes');
      eq(replace.data.totalVotes, 1, 'replaced totalVotes');
      eq(replace.data.answers.map((a) => a.voteCount).join(','), '0,0,1', 'replaced counts');
      const get = await api(world, `/api/polls/${poll.id}`, { token: member.token });
      eq(get.status, 200, 'GET poll');
      eq(get.data.userVotes.join(','), '3', 'GET poll userVotes');

      const retract = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'DELETE',
        token: member.token,
      });
      eq(retract.status, 200, 'retract vote');
      eq(retract.data.totalVotes, 0, 'totalVotes after retract');
      eq(retract.data.userVotes.length, 0, 'userVotes after retract');

      const noPerm = await api(world, `/api/polls/${poll.id}/close`, {
        method: 'POST',
        token: member.token,
        body: {},
      });
      eq(noPerm.status, 403, 'close poll without permission');
      wsMember.clear();
      const closed = await api(world, `/api/polls/${poll.id}/close`, {
        method: 'POST',
        token: owner.token,
        body: {},
      });
      eq(closed.status, 200, 'creator closes poll');
      eq(closed.data.ended, true, 'ended flag');
      await wsMember.waitFor(
        (f) => f.type === 'POLL_UPDATE' && f.data?.poll?.id === poll.id && f.data?.poll?.ended === true,
        { timeout: 8000, label: 'POLL_UPDATE(close)' }
      );
      const afterClose = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'PUT',
        token: member.token,
        body: { answerId: '1' },
      });
      eq(afterClose.status, 400, 'vote after close');
      includes(afterClose.data?.error || '', 'ended', 'closed poll error');
      return `poll ${poll.id}: multiselect 2 votes → replace 1 → retract 0 → close; WS updates`;
    });

    await t.check('[E20] poll single-select rejects multiple; validation errors', async () => {
      const one = await postMessage(world, member.token, generalId, { content: `qa-poll-single-${world.tag}` });
      eq(one.status, 201, 'seed msg');
      const created = await api(world, `/api/channels/${generalId}/polls`, {
        method: 'POST',
        token: member.token,
        body: {
          question: `qa-single-${world.tag}`,
          answers: ['A', 'B'],
          multiselect: false,
          durationSeconds: 60,
        },
      });
      eq(created.status, 201, 'single-select poll');
      const poll = created.data.poll;
      const multi = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'PUT',
        token: owner.token,
        body: { answerIds: ['1', '2'] },
      });
      eq(multi.status, 400, 'single-select multiple answers');
      includes(multi.data?.error || '', 'multiple', 'single-select error');
      const oneVote = await api(world, `/api/polls/${poll.id}/votes`, {
        method: 'PUT',
        token: owner.token,
        body: { answerId: '1' },
      });
      eq(oneVote.status, 200, 'single vote');
      const bad = await api(world, `/api/channels/${generalId}/polls`, {
        method: 'POST',
        token: owner.token,
        body: { question: `qa-bad-${world.tag}`, answers: ['only-one'] },
      });
      eq(bad.status, 400, 'poll with one answer');
      const badDuration = await api(world, `/api/channels/${generalId}/polls`, {
        method: 'POST',
        token: owner.token,
        body: { question: `qa-baddur-${world.tag}`, answers: ['A', 'B'], durationSeconds: 10 },
      });
      eq(badDuration.status, 400, 'poll duration too short');
      return 'single-select 400; 1-answer poll 400; short duration 400';
    });

    await t.check('[E30] FTS guild/channel search + filters + sort=recent + hidden channel excluded', async () => {
      const needle = `qafts${world.tag}`;
      const sortTok = `qasort${world.tag}`;
      const hiddenTok = `qahidden${world.tag}`;
      const msg = await postMessage(world, owner.token, generalId, { content: `${needle} guild-hit` });
      eq(msg.status, 201, 'seed fts guild message');
      const s1 = await postMessage(world, owner.token, generalId, { content: `${sortTok} first` });
      const s2 = await postMessage(world, owner.token, generalId, { content: `${sortTok} second` });
      eq(s1.status, 201, 'seed sort first');
      eq(s2.status, 201, 'seed sort second');

      const priv = await createChannel(world, owner.token, guild.id, {
        name: `p3-search-priv-${world.tag}`,
        type: 0,
      });
      eq(priv.status, 201, 'private channel');
      const ow = await api(world, `/api/channels/${priv.data.id}/overwrites/${guild.id}`, {
        method: 'PUT',
        token: owner.token,
        body: { type: 'role', allow: '0', deny: String(PERM.VIEW_CHANNEL) },
      });
      eq(ow.status, 200, 'deny view');
      const hiddenMsg = await postMessage(world, owner.token, priv.data.id, {
        content: `${hiddenTok} secret`,
      });
      eq(hiddenMsg.status, 201, 'hidden message');

      const g = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(needle)}`,
        { token: member.token }
      );
      eq(g.status, 200, 'guild FTS search');
      assert(g.data.total >= 1, 'guild search total');
      assert(g.data.messages.some((m) => m.id === msg.data.id), 'FTS hit missing');
      const chSearch = await api(
        world,
        `/api/channels/${generalId}/search?q=${encodeURIComponent(needle)}`,
        { token: member.token }
      );
      eq(chSearch.status, 200, 'channel FTS search');
      assert(chSearch.data.messages.some((m) => m.id === msg.data.id), 'channel search hit missing');

      const recent = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(sortTok)}&sort=recent&limit=10`,
        { token: member.token }
      );
      eq(recent.status, 200, 'sort=recent search');
      assert(recent.data.messages.length >= 2, 'sort results count');
      eq(recent.data.messages[0].id, s2.data.id, 'sort=recent newest first');

      const fromOwner = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(sortTok)}&from=${owner.user.id}`,
        { token: member.token }
      );
      assert(fromOwner.data.messages.every((m) => m.author.id === owner.user.id), 'from filter');
      const fromMember = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(sortTok)}&from=${member.user.id}`,
        { token: member.token }
      );
      eq(fromMember.data.total, 0, 'from filter excludes non-author');
      const inSecond = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(sortTok)}&in=${secondId}`,
        { token: member.token }
      );
      eq(inSecond.data.total, 0, 'in filter target channel');
      const hiddenMember = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(hiddenTok)}`,
        { token: member.token }
      );
      eq(hiddenMember.data.total, 0, 'hidden channel leak');
      const hiddenOwner = await api(
        world,
        `/api/guilds/${guild.id}/search?q=${encodeURIComponent(hiddenTok)}`,
        { token: owner.token }
      );
      assert(hiddenOwner.data.total >= 1, 'owner should find hidden channel message');
      const noFilter = await api(world, `/api/guilds/${guild.id}/search`, { token: member.token });
      eq(noFilter.status, 400, 'search without q/filter');
      return `FTS hit, channel search, sort=recent newest, from/in filters, hidden excluded`;
    });

    let dm;
    await t.check('[E30][B7] FTS DM scope + privacy (dm/guilds/all)', async () => {
      const dmRes = await api(world, '/api/dms', {
        method: 'POST',
        token: owner.token,
        body: { recipientId: member.user.id },
      });
      eq(dmRes.status, 201, 'create DM');
      dm = dmRes.data;
      const token = `qafts${world.tag}`;
      const dmMsg = await postMessage(world, owner.token, dm.id, { content: `${token} dm-hit` });
      eq(dmMsg.status, 201, 'seed DM message');

      const dmScope = await api(
        world,
        `/api/users/@me/search?q=${encodeURIComponent(token)}&scope=dm`,
        { token: member.token }
      );
      eq(dmScope.status, 200, 'scope=dm search');
      assert(dmScope.data.messages.some((m) => m.id === dmMsg.data.id), 'DM hit missing');
      assert(dmScope.data.messages.every((m) => m.channelId === dm.id), 'dm scope leaked guild messages');

      const guildScope = await api(
        world,
        `/api/users/@me/search?q=${encodeURIComponent(token)}&scope=guilds`,
        { token: member.token }
      );
      eq(guildScope.status, 200, 'scope=guilds search');
      assert(guildScope.data.messages.length >= 1, 'guild hit missing');
      assert(guildScope.data.messages.every((m) => m.channelId !== dm.id), 'guild scope leaked DM');

      const allScope = await api(
        world,
        `/api/users/@me/search?q=${encodeURIComponent(token)}&scope=all`,
        { token: member.token }
      );
      eq(allScope.status, 200, 'scope=all search');
      assert(allScope.data.messages.some((m) => m.id === dmMsg.data.id), 'all scope missing DM');
      assert(allScope.data.messages.some((m) => m.channelId !== dm.id), 'all scope missing guild');

      const outsiderScope = await api(
        world,
        `/api/users/@me/search?q=${encodeURIComponent(token)}&scope=all`,
        { token: outsider.token }
      );
      eq(outsiderScope.status, 200, 'outsider search');
      eq(outsiderScope.data.total, 0, 'outsider found DM/guild messages');
      return `dm scope only DM; guilds scope only guild; all both; outsider 0`;
    });

    await t.check('[E31] slowmode throttles member but owner bypasses', async () => {
      const slowCh = await createChannel(world, owner.token, guild.id, {
        name: `p3-slow-${world.tag}`,
        type: 0,
      });
      eq(slowCh.status, 201, 'slowmode channel create');
      const slowId = slowCh.data.id;
      const patch = await api(world, `/api/channels/${slowId}`, {
        method: 'PATCH',
        token: owner.token,
        body: { slowmode: 60 },
      });
      eq(patch.status, 200, 'set slowmode');
      eq(patch.data.slowmode, 60, 'slowmode value');
      const first = await postMessage(world, member.token, slowId, {
        content: `qa-slow-1-${world.tag}`,
      });
      eq(first.status, 201, 'first message');
      const second = await postMessage(world, member.token, slowId, {
        content: `qa-slow-2-${world.tag}`,
      });
      eq(second.status, 429, 'second message within slowmode');
      includes(second.data?.error || '', 'Slowmode', 'slowmode error');
      const bypass = await postMessage(world, owner.token, slowId, {
        content: `qa-slow-owner-${world.tag}`,
      });
      eq(bypass.status, 201, 'owner bypass');
      const reset = await api(world, `/api/channels/${slowId}`, {
        method: 'PATCH',
        token: owner.token,
        body: { slowmode: 0 },
      });
      eq(reset.status, 200, 'reset slowmode');
      return 'member 429 Slowmode; owner 201; reset';
    });

    await t.check('[H7] push config + subscribe/list/test/unsubscribe', async () => {
      const cfg = await api(world, '/api/push/config');
      eq(cfg.status, 200, 'GET push config');
      eq(typeof cfg.data.enabled, 'boolean', 'enabled boolean');
      if (!cfg.data.enabled) {
        return { skip: true, detail: 'push disabled on this deployment' };
      }
      assert(typeof cfg.data.publicKey === 'string' && cfg.data.publicKey.length > 20, 'VAPID publicKey missing');
      const invalid = await api(world, '/api/push/subscribe', {
        method: 'POST',
        token: member.token,
        body: { subscription: { endpoint: `https://example.com/qa/${world.tag}` } },
      });
      eq(invalid.status, 400, 'subscribe without keys');
      const endpoint = `https://example.com/qa/${world.tag}`;
      const sub = await api(world, '/api/push/subscribe', {
        method: 'POST',
        token: member.token,
        body: {
          subscription: {
            endpoint,
            keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) },
          },
        },
      });
      eq(sub.status, 201, 'subscribe');
      assert(sub.data.id && sub.data.endpoint === endpoint, 'subscription shape');
      const list = await api(world, '/api/push/subscriptions', { token: member.token });
      eq(list.status, 200, 'list subscriptions');
      assert(list.data.some((s) => s.id === sub.data.id), 'subscription missing from list');
      const test = await api(world, '/api/push/test', { method: 'POST', token: member.token, body: {} });
      eq(test.status, 200, 'push test');
      assert(test.data.queued >= 1, `queued ${test.data.queued}`);
      const del = await api(world, '/api/push/subscribe', {
        method: 'DELETE',
        token: member.token,
        body: { endpoint },
      });
      eq(del.status, 204, 'unsubscribe');
      const list2 = await api(world, '/api/push/subscriptions', { token: member.token });
      assert(!list2.data.some((s) => s.id === sub.data.id), 'subscription not removed');
      return `enabled=true key=${cfg.data.publicKey.length} chars; sub ${sub.data.id} queued=${test.data.queued}; deleted`;
    });

    await t.check('[J8] app install/uninstall + slash-command gating', async () => {
      const appRes = await api(world, '/api/apps', {
        method: 'POST',
        token: owner.token,
        body: { name: `qa-gated-app-${world.tag}`, description: 'gating app' },
      });
      eq(appRes.status, 201, 'create app');
      const app = appRes.data.app;
      const botToken = appRes.data.token;
      const botAuth = `Bot ${botToken}`;

      const denied = await api(world, `/api/apps/${app.id}/install`, {
        method: 'POST',
        token: member.token,
        body: { guildId: guild.id },
      });
      eq(denied.status, 403, 'install without MANAGE_GUILD');
      const install = await api(world, `/api/apps/${app.id}/install`, {
        method: 'POST',
        token: owner.token,
        body: { guildId: guild.id, permissions: '0' },
      });
      eq(install.status, 201, 'install app');
      eq(install.data.applicationId, app.id, 'installation applicationId');

      const scoped = await api(world, '/api/apps/@me/commands', {
        method: 'POST',
        auth: botAuth,
        body: { name: 'qa-gated', description: 'gated command', guildId: guild.id },
      });
      eq(scoped.status, 201, 'guild-scoped command when installed');
      const apps = await api(world, `/api/guilds/${guild.id}/apps`, { token: member.token });
      eq(apps.status, 200, 'guild apps list');
      const inst = apps.data.find((x) => x.applicationId === app.id);
      assert(inst, 'installation missing from guild apps');
      assert(inst.commands.some((c) => c.name === 'qa-gated'), 'command missing in installation listing');

      const invoke = await api(world, '/api/interactions', {
        method: 'POST',
        token: member.token,
        body: { commandId: scoped.data.id, guildId: guild.id, channelId: generalId },
      });
      eq(invoke.status, 201, 'invoke while installed');

      const memberUninstall = await api(world, `/api/apps/${app.id}/install/${guild.id}`, {
        method: 'DELETE',
        token: member.token,
      });
      eq(memberUninstall.status, 403, 'uninstall without permission');
      const uninstall = await api(world, `/api/apps/${app.id}/install/${guild.id}`, {
        method: 'DELETE',
        token: owner.token,
      });
      eq(uninstall.status, 204, 'uninstall app');
      const appsAfter = await api(world, `/api/guilds/${guild.id}/apps`, { token: owner.token });
      assert(!appsAfter.data.some((x) => x.applicationId === app.id), 'installation still listed');

      const invokeAfter = await api(world, '/api/interactions', {
        method: 'POST',
        token: member.token,
        body: { commandId: scoped.data.id, guildId: guild.id, channelId: generalId },
      });
      eq(invokeAfter.status, 403, 'invoke after uninstall');
      includes(invokeAfter.data?.error || '', 'not installed', 'gating error');
      const scopedAfter = await api(world, '/api/apps/@me/commands', {
        method: 'POST',
        auth: botAuth,
        body: { name: 'qa-gated-2', description: 'gated command 2', guildId: guild.id },
      });
      eq(scopedAfter.status, 403, 'guild-scoped command after uninstall');
      includes(scopedAfter.data?.error || '', 'not installed', 'command gating error');
      return `install 201 → command 201 → invoke 201 → uninstall 204 → invoke/command 403`;
    });
  } finally {
    if (wsMember) {
      try {
        await wsMember.close();
      } catch {
        /* ignore */
      }
    }
  }
}
