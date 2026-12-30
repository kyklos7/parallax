import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  fetchUrl,
  postMessage,
  registerUser,
  tinyPng,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

export default async function messagingSuite({ world, browser: _browser, t }) {
  const m1 = await registerUser(world, 'msg1', 'Messaging One');
  const m2 = await registerUser(world, 'msg2', 'Messaging Two');
  const m3 = await registerUser(world, 'msg3', 'Messaging Three');
  const guild = await createGuild(world, m1, 'Messaging');
  await addMember(world, guild, m1, m2);
  await addMember(world, guild, m1, m3);
  const ch = guild.generalId;
  const clients = [];

  try {
    const ws2 = await wsClient(world, m2.token);
    clients.push(ws2);

    let parent;
    await t.check('[E1][E3] send message + reply with quoted parent', async () => {
      const p = await postMessage(world, m1.token, ch, { content: `qa-parent-${world.tag}` });
      eq(p.status, 201, 'parent send');
      parent = p.data;
      const reply = await postMessage(world, m2.token, ch, {
        content: `qa-reply-${world.tag}`,
        replyTo: parent.id,
      });
      eq(reply.status, 201, 'reply send');
      eq(reply.data.replyTo?.id, parent.id, 'replyTo.id');
      eq(reply.data.replyTo?.content, parent.content, 'replyTo.content');
      const list = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m1.token });
      const found = list.data.find((m) => m.id === reply.data.id);
      assert(found && found.replyTo?.id === parent.id, 'reply missing from history');
      world.messages.reply = reply.data;
      return `parent ${parent.id} ← reply ${reply.data.id}`;
    });

    await t.check('[E10] reactions add/remove, counts, realtime REACTION_ADD', async () => {
      const emoji = '👍';
      const enc = encodeURIComponent(emoji);
      ws2.clear();
      const r1 = await api(world, `/api/messages/${parent.id}/reactions/${enc}/@me`, {
        method: 'PUT',
        token: m2.token,
      });
      eq(r1.status, 204, 'M2 adds reaction');
      const r2 = await api(world, `/api/messages/${parent.id}/reactions/${enc}/@me`, {
        method: 'PUT',
        token: m3.token,
      });
      eq(r2.status, 204, 'M3 adds reaction');
      await ws2.waitFor(
        (f) => f.type === 'REACTION_ADD' && f.data?.messageId === parent.id && f.data?.emoji === emoji,
        { timeout: 8000, label: 'REACTION_ADD' }
      );
      const get = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m1.token });
      const row = get.data.find((m) => m.id === parent.id);
      const reaction = row.reactions.find((x) => x.emoji === emoji);
      assert(reaction, 'reaction missing on message');
      eq(reaction.count, 2, 'reaction count');
      eq(reaction.users.length, 2, 'reaction users');
      eq(reaction.me, false, 'me flag for non-reactor');
      const del = await api(world, `/api/messages/${parent.id}/reactions/${enc}/@me`, {
        method: 'DELETE',
        token: m2.token,
      });
      eq(del.status, 204, 'M2 removes reaction');
      const get2 = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m2.token });
      const row2 = get2.data.find((m) => m.id === parent.id);
      eq(row2.reactions.find((x) => x.emoji === emoji).count, 1, 'count after remove');
      return '2 reactors → count 2; remove → 1; REACTION_ADD delivered';
    });

    await t.check('[E16] pin/unpin permissions and pins list', async () => {
      const pin = await api(world, `/api/channels/${ch}/pins/${parent.id}`, {
        method: 'PUT',
        token: m1.token,
        body: { reason: 'qa pin' },
      });
      eq(pin.status, 204, 'owner pins');
      const pins = await api(world, `/api/channels/${ch}/pins`, { token: m1.token });
      eq(pins.status, 200, 'GET pins');
      assert(pins.data.some((m) => m.id === parent.id), 'pinned message missing');
      const get = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m1.token });
      eq(get.data.find((m) => m.id === parent.id).pinned, true, 'pinned flag');
      const noPerm = await api(world, `/api/channels/${ch}/pins/${parent.id}`, {
        method: 'DELETE',
        token: m2.token,
      });
      eq(noPerm.status, 403, 'unpin without MANAGE_MESSAGES');
      const unpin = await api(world, `/api/channels/${ch}/pins/${parent.id}`, {
        method: 'DELETE',
        token: m1.token,
      });
      eq(unpin.status, 204, 'owner unpins');
      const pins2 = await api(world, `/api/channels/${ch}/pins`, { token: m1.token });
      assert(!pins2.data.some((m) => m.id === parent.id), 'message still pinned');
      return 'pin 204 → listed → unpin 204; non-mod unpin 403';
    });

    await t.check('[E2] edit own message; mod delete another user message', async () => {
      const replyId = world.messages.reply.id;
      const edit = await api(world, `/api/messages/${replyId}`, {
        method: 'PATCH',
        token: m2.token,
        body: { content: `qa-reply-edited-${world.tag}` },
      });
      eq(edit.status, 200, 'author edit');
      eq(edit.data.content, `qa-reply-edited-${world.tag}`, 'edited content');
      assert(typeof edit.data.editedAt === 'number', 'editedAt missing');
      const noDel = await api(world, `/api/messages/${parent.id}`, { method: 'DELETE', token: m2.token });
      eq(noDel.status, 403, 'non-author delete without MANAGE_MESSAGES');
      const modDel = await api(world, `/api/messages/${replyId}`, { method: 'DELETE', token: m1.token });
      eq(modDel.status, 204, 'owner deletes another message');
      const list = await api(world, `/api/channels/${ch}/messages?limit=20`, { token: m2.token });
      assert(!list.data.some((m) => m.id === replyId), 'deleted message still listed');
      return 'editedAt set; mod delete 204; history updated';
    });

    await t.check('[E17][E18] attachment upload, send with attachment, fetch URL', async () => {
      const up = await uploadFile(world, '/api/uploads', {
        token: m2.token,
        fields: { channelId: ch },
        file: { filename: 'pix.png', contentType: 'image/png', data: tinyPng() },
      });
      eq(up.status, 201, 'upload attachment');
      const att = up.data;
      assert(att.id && att.url, 'attachment response missing id/url');
      const fetched = await fetchUrl(world, att.url);
      eq(fetched.status, 200, 'fetch upload URL');
      const sent = await postMessage(world, m2.token, ch, { attachmentIds: [att.id] });
      eq(sent.status, 201, 'send attachment message');
      eq(sent.data.attachments.length, 1, 'attachments count');
      eq(sent.data.attachments[0].id, att.id, 'attachment id');
      const list = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m3.token });
      const found = list.data.find((m) => m.id === sent.data.id);
      assert(found && found.attachments[0]?.url === att.url, 'attachment missing on read');
      return `attachment ${att.id} at ${att.url}; sent + readable`;
    });

    await t.check('[H10][E22] read-state ack (PUT + POST alias) and read-states list', async () => {
      const ack = await api(world, `/api/channels/${ch}/read`, {
        method: 'PUT',
        token: m2.token,
        body: { messageId: parent.id },
      });
      eq(ack.status, 200, 'PUT read ack');
      eq(ack.data.lastMessageId, parent.id, 'lastMessageId');
      const states = await api(world, '/api/users/@me/read-states', { token: m2.token });
      eq(states.status, 200, 'GET read-states');
      const st = states.data.find((s) => s.channelId === ch);
      assert(st && st.lastMessageId === parent.id, 'read-state missing/incorrect');
      const alias = await api(world, `/api/channels/${ch}/ack`, {
        method: 'POST',
        token: m2.token,
        body: { messageId: parent.id },
      });
      eq(alias.status, 200, 'POST ack alias');
      eq(alias.data.lastMessageId, parent.id, 'alias lastMessageId');
      return `ack 200 lastMessageId=${parent.id}`;
    });

    await t.check('[E30] guild + channel search finds message, supports from filter', async () => {
      const needle = `qa-needle-${world.tag}`;
      const sent = await postMessage(world, m1.token, ch, { content: `${needle} searchable text` });
      eq(sent.status, 201, 'seed search message');
      const q = encodeURIComponent(needle);
      const guildSearch = await api(world, `/api/guilds/${guild.id}/search?q=${q}`, { token: m2.token });
      eq(guildSearch.status, 200, 'guild search');
      assert(guildSearch.data.total >= 1, 'guild search total');
      assert(guildSearch.data.messages.some((m) => m.id === sent.data.id), 'search missing seeded message');
      const channelSearch = await api(world, `/api/channels/${ch}/search?q=${q}`, { token: m2.token });
      eq(channelSearch.status, 200, 'channel search');
      assert(channelSearch.data.messages.some((m) => m.id === sent.data.id), 'channel search missing message');
      const fromSearch = await api(world, `/api/guilds/${guild.id}/search?q=${q}&from=${m1.user.id}`, {
        token: m2.token,
      });
      eq(fromSearch.status, 200, 'from-filter search');
      assert(fromSearch.data.messages.every((m) => m.author.id === m1.user.id), 'from filter mismatch');
      return `guild total ${guildSearch.data.total}; from filter ok`;
    });

    let thread;
    await t.check('[J1] thread create, post, auto-join, rename, lock rejection', async () => {
      const created = await api(world, `/api/channels/${ch}/threads`, {
        method: 'POST',
        token: m1.token,
        body: { name: `qa-thread-${world.tag}`, content: `qa-thread-starter-${world.tag}` },
      });
      eq(created.status, 201, 'create thread');
      thread = created.data;
      eq(thread.type, 11, 'thread type');
      eq(thread.parentId, ch, 'thread parent');
      const post = await postMessage(world, m2.token, thread.id, { content: 'thread reply from M2' });
      eq(post.status, 201, 'post in thread');
      const list = await api(world, `/api/channels/${ch}/threads`, { token: m2.token });
      eq(list.status, 200, 'list threads');
      assert(list.data.some((x) => x.id === thread.id), 'thread missing from list');
      const members = await api(world, `/api/channels/${ch}/threads/${thread.id}/members`, {
        token: m1.token,
      });
      eq(members.status, 200, 'thread members');
      assert(members.data.members.some((x) => x.userId === m2.user.id), 'M2 not auto-joined thread');
      const rename = await api(world, `/api/channels/${ch}/threads/${thread.id}`, {
        method: 'PATCH',
        token: m1.token,
        body: { name: `qa-thread-renamed-${world.tag}` },
      });
      eq(rename.status, 200, 'rename thread');
      eq(rename.data.name, `qa-thread-renamed-${world.tag}`, 'renamed thread name');
      const lock = await api(world, `/api/channels/${ch}/threads/${thread.id}`, {
        method: 'PATCH',
        token: m1.token,
        body: { locked: true },
      });
      eq(lock.status, 200, 'lock thread');
      const lockedPost = await postMessage(world, m2.token, thread.id, { content: 'blocked' });
      eq(lockedPost.status, 403, 'post in locked thread');
      includes(lockedPost.data?.error || '', 'locked', 'locked error');
      return `thread ${thread.id}; auto-join; rename; locked post 403`;
    });

    await t.check('[J1][K2] private thread visibility + membership grant', async () => {
      const created = await api(world, `/api/channels/${ch}/threads`, {
        method: 'POST',
        token: m1.token,
        body: { name: `qa-privthread-${world.tag}`, type: 12, content: 'private starter' },
      });
      eq(created.status, 201, 'create private thread');
      const pt = created.data;
      eq(pt.type, 12, 'private thread type');
      const m3Get = await api(world, `/api/channels/${pt.id}/messages`, { token: m3.token });
      eq(m3Get.status, 403, 'non-member private thread read');
      const m3List = await api(world, `/api/channels/${ch}/threads`, { token: m3.token });
      assert(!m3List.data.some((x) => x.id === pt.id), 'private thread listed to non-member');
      const add = await api(world, `/api/channels/${ch}/threads/${pt.id}/members/${m2.user.id}`, {
        method: 'PUT',
        token: m1.token,
      });
      eq(add.status, 200, 'add member to private thread');
      const m2Get = await api(world, `/api/channels/${pt.id}/messages`, { token: m2.token });
      eq(m2Get.status, 200, 'added member reads private thread');
      const m3Again = await postMessage(world, m3.token, pt.id, { content: 'intruder' });
      eq(m3Again.status, 403, 'non-member posts private thread');
      return `private thread ${pt.id}: outsider 403, added member 200`;
    });

    await t.check('[H1][H8][E6] mention counts stay in read_states; inbox removed; mute suppresses', async () => {
      const mention = await postMessage(world, m1.token, ch, {
        content: `<@${m2.user.id}> qa-mention-${world.tag}`,
      });
      eq(mention.status, 201, 'mention message');
      assert(
        mention.data.mentions.some((u) => u.id === m2.user.id),
        'parsed mentions missing M2'
      );

      // Inbox endpoints are gone (404); mention counts still live in read_states.
      const inbox = await api(world, '/api/users/@me/inbox', { token: m2.token });
      eq(inbox.status, 404, 'GET inbox removed');
      const inboxRead = await api(world, '/api/users/@me/inbox/read', {
        method: 'POST',
        token: m2.token,
        body: { channelId: ch },
      });
      eq(inboxRead.status, 404, 'POST inbox/read removed');

      const states = await api(world, '/api/users/@me/read-states', { token: m2.token });
      eq(states.status, 200, 'GET read-states');
      const before = states.data.find((r) => r.channelId === ch);
      assert(before && before.mentionCount >= 1, 'read_states mention count missing');

      const read = await api(world, `/api/channels/${ch}/read`, {
        method: 'PUT',
        token: m2.token,
        body: { messageId: mention.data.id },
      });
      eq(read.status, 200, 'ack mention');
      eq(read.data.mentionCount, 0, 'ack clears mention count');
      const states2 = await api(world, '/api/users/@me/read-states', { token: m2.token });
      const afterAck = states2.data.find((r) => r.channelId === ch);
      eq(afterAck.mentionCount, 0, 'read_states mention count cleared by ack');

      const mute = await api(world, '/api/users/@me/notification-settings', {
        method: 'PATCH',
        token: m2.token,
        body: { scope: 'channel', id: ch, level: 'none' },
      });
      eq(mute.status, 200, 'set channel level none');
      eq(mute.data.level, 'none', 'setting level');
      const mutedMention = await postMessage(world, m1.token, ch, {
        content: `<@${m2.user.id}> qa-muted-${world.tag}`,
      });
      eq(mutedMention.status, 201, 'muted mention message');
      const states3 = await api(world, '/api/users/@me/read-states', { token: m2.token });
      const mutedState = states3.data.find((r) => r.channelId === ch);
      eq(mutedState?.mentionCount ?? 0, 0, 'muted channel still incremented mention count');
      await api(world, '/api/users/@me/notification-settings', {
        method: 'PATCH',
        token: m2.token,
        body: { scope: 'channel', id: ch, level: 'all' },
      });
      return 'mention → read_states mentionCount; ack clears; level none suppresses; inbox 404';
    });

    await t.check('[J8] webhook create, permission check, execute, invalid token', async () => {
      const noPerm = await api(world, `/api/channels/${ch}/webhooks`, {
        method: 'POST',
        token: m2.token,
        body: { name: 'nope' },
      });
      eq(noPerm.status, 403, 'create webhook without MANAGE_WEBHOOKS');
      const created = await api(world, `/api/channels/${ch}/webhooks`, {
        method: 'POST',
        token: m1.token,
        body: { name: `qa-hook-${world.tag}` },
      });
      eq(created.status, 201, 'create webhook');
      const wh = created.data;
      assert(wh.id && wh.token, 'webhook missing id/token');
      const exec = await api(world, `/api/webhooks/${wh.id}/${wh.token}`, {
        method: 'POST',
        body: {
          content: `qa-hook-msg-${world.tag}`,
          username: 'QA Hook',
          embeds: [{ title: 'Hook Title', description: 'Hook description' }],
        },
      });
      eq(exec.status, 200, 'execute webhook');
      eq(exec.data.content, `qa-hook-msg-${world.tag}`, 'webhook message content');
      eq(exec.data.author?.webhook, true, 'webhook author flag');
      eq(exec.data.author?.bot, true, 'webhook author bot flag');
      eq(exec.data.embeds?.length, 1, 'embed stored');
      const bad = await api(world, `/api/webhooks/${wh.id}/not-the-token`, {
        method: 'POST',
        body: { content: 'nope' },
      });
      eq(bad.status, 404, 'invalid webhook token');
      const list = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m1.token });
      assert(list.data.some((m) => m.id === exec.data.id), 'webhook message missing from channel');
      return `webhook ${wh.id} posted; invalid token 404`;
    });

    await t.check('[J7][E15] bot app + slash command + interaction callback', async () => {
      const appRes = await api(world, '/api/apps', {
        method: 'POST',
        token: m1.token,
        body: { name: `qa-app-${world.tag}`, description: 'QA app' },
      });
      eq(appRes.status, 201, 'create app');
      const app = appRes.data.app;
      const botToken = appRes.data.token;
      assert(typeof botToken === 'string' && botToken.startsWith('prx_'), 'bot token prefix');
      const me = await api(world, '/api/apps/@me', { auth: `Bot ${botToken}` });
      eq(me.status, 200, 'GET /api/apps/@me as bot');
      eq(me.data.id, app.id, 'bot app id');
      const cmdRes = await api(world, '/api/apps/@me/commands', {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { name: 'qa-ping', description: 'Ping command' },
      });
      eq(cmdRes.status, 201, 'create command');
      const cmd = cmdRes.data;
      const pub = await api(world, `/api/apps/${app.id}/commands`);
      eq(pub.status, 200, 'public command list');
      assert(pub.data.some((c) => c.name === 'qa-ping'), 'command missing publicly');
      const install = await api(world, `/api/apps/${app.id}/install`, {
        method: 'POST',
        token: m1.token,
        body: { guildId: guild.id, permissions: '0' },
      });
      eq(install.status, 201, 'install app in guild');
      const botWs = await wsClient(world, botToken);
      try {
        botWs.clear();
        const interRes = await api(world, '/api/interactions', {
          method: 'POST',
          token: m2.token,
          body: { commandId: cmd.id, guildId: guild.id, channelId: ch, options: { text: 'hi' } },
        });
        eq(interRes.status, 201, 'invoke interaction');
        const inter = interRes.data;
        eq(inter.status, 'PENDING', 'interaction pending');
        // Audit-2: the interaction token is bot-only (never returned to the
        // invoking user); the bot receives it on INTERACTION_CREATE.
        assert(!inter.token, 'interaction token leaked to invoking user');
        const evt = await botWs.waitFor(
          (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === inter.id,
          { timeout: 8000, label: 'INTERACTION_CREATE' }
        );
        const token = evt.data.token;
        assert(typeof token === 'string' && token.length > 10, 'bot interaction token missing');

        const wrongAuth = await api(world, `/api/interactions/${inter.id}/${token}/callback`, {
          method: 'POST',
          token: m2.token,
          body: { type: 4, data: { content: 'not allowed' } },
        });
        eq(wrongAuth.status, 403, 'callback with invoking user token');

        const cb = await api(world, `/api/interactions/${inter.id}/${token}/callback`, {
          method: 'POST',
          auth: `Bot ${botToken}`,
          body: { type: 4, data: { content: `qa-pong-${world.tag}` } },
        });
        eq(cb.status, 200, 'interaction callback');
        eq(cb.data.message?.content, `qa-pong-${world.tag}`, 'callback message');
        const twice = await api(world, `/api/interactions/${inter.id}/${token}/callback`, {
          method: 'POST',
          auth: `Bot ${botToken}`,
          body: { type: 4, data: { content: 'again' } },
        });
        eq(twice.status, 409, 'second callback');
        const msgs = await api(world, `/api/channels/${ch}/messages?limit=10`, { token: m1.token });
        assert(msgs.data.some((m) => m.id === cb.data.message.id), 'bot response not in channel');
        return `app ${app.id}, command qa-ping, interaction → pong; token bot-only; user-auth callback 403; 2nd callback 409`;
      } finally {
        await botWs.close();
      }
    });
    await t.check('[AY] channel create/rename/delete system lines carry no leading # (icon supplies it)', async () => {
      const guild = await createGuild(world, m1, `AY System ${world.tag}`);
      const gen = guild.generalId;
      const ch = await api(world, `/api/guilds/${guild.id}/channels`, {
        method: 'POST',
        token: m1.token,
        body: { name: `ay-chan-${world.tag}`, type: 0 },
      });
      eq(ch.status, 201, 'channel create');
      const cid = ch.data.id;
      const hist = async () =>
        (await api(world, `/api/channels/${gen}/messages?limit=50`, { token: m1.token })).data || [];
      const findSys = async (kind, needle) => {
        for (let i = 0; i < 20; i++) {
          const rows = await hist();
          const hit = rows.find((m) => (m.system?.kind || '') === kind && String(m.content || '').includes(needle));
          if (hit) return hit;
          await new Promise((r) => setTimeout(r, 200));
        }
        return null;
      };
      const created = await findSys('channel_create', `ay-chan-${world.tag}`);
      assert(created, 'channel_create system message missing');
      assert(!/#/.test(created.content), `channel_create message has a hashtag: ${created.content}`);
      assert(created.content.startsWith(`Channel ay-chan-${world.tag} was created`), `unexpected create text: ${created.content}`);
      const renamed = await api(world, `/api/channels/${cid}`, {
        method: 'PATCH',
        token: m1.token,
        body: { name: `ay-renamed-${world.tag}` },
      });
      eq(renamed.status, 200, 'channel rename');
      const upd = await findSys('channel_update', `ay-renamed-${world.tag}`);
      assert(upd, 'channel_update system message missing');
      assert(!/#/.test(upd.content), `channel_update message has a hashtag: ${upd.content}`);
      assert(
        upd.content.startsWith(`Channel was renamed to ay-renamed-${world.tag} by `),
        `unexpected rename text: ${upd.content}`
      );
      const del = await api(world, `/api/channels/${cid}`, { method: 'DELETE', token: m1.token });
      assert([200, 204].includes(del.status), `channel delete ${del.status}`);
      const gone = await findSys('channel_delete', `ay-renamed-${world.tag}`);
      assert(gone, 'channel_delete system message missing');
      assert(!/#/.test(gone.content), `channel_delete message has a hashtag: ${gone.content}`);
      return `create/rename/delete system lines: "${created.content}" / "${upd.content}" / "${gone.content}"`;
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
