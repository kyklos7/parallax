import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  registerUser,
  sleep,
  tinyPng,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

function componentPayload() {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 1, label: 'Click Me', custom_id: 'qa_btn' },
        { type: 2, style: 4, label: 'Danger', custom_id: 'qa_danger' },
      ],
    },
    {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'qa_sel',
          placeholder: 'Pick one',
          options: [
            { label: 'Alpha', value: 'alpha' },
            { label: 'Beta', value: 'beta' },
          ],
        },
      ],
    },
  ];
}

async function waitGuildAccess(world, token, guildId, expectedStatus, timeout = 6000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeout) {
    last = await api(world, `/api/guilds/${guildId}`, { token });
    if (last.status === expectedStatus) return last;
    await sleep(150);
  }
  return last;
}

export default async function phase8Suite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'p8o', 'P8 Owner');
  const joiner = await registerUser(world, 'p8j', 'P8 Joiner');
  const bannedUser = await registerUser(world, 'p8b', 'P8 Banned');
  const outsider = await registerUser(world, 'p8x', 'P8 Outsider');
  const guild = await createGuild(world, owner, 'P8 Discovery');

  await t.check('[P8] discovery join: discoverable guild joins, idempotent, private 404, banned 403', async () => {
    const description = `qa-discovery-${world.tag}`;
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: {
        discoverable: true,
        description,
        tags: ['qa-public', world.tag],
        category: 'Community',
      },
    });
    eq(patch.status, 200, 'make guild discoverable');
    eq(patch.data.discoverable, true, 'discoverable flag');
    eq(patch.data.description, description, 'description saved');

    const search = await api(world, `/api/discovery/guilds?q=${encodeURIComponent(description)}`);
    eq(search.status, 200, 'discovery search');
    assert(search.data.total >= 1, `discovery total ${search.data.total}`);
    const card = search.data.guilds.find((g) => g.id === guild.id);
    assert(card, 'discoverable guild missing from search');
    eq(card.description, description, 'discovery card description');
    assert(card.memberCount >= 1, `discovery memberCount ${card.memberCount}`);
    includes((card.tags || []).join(','), 'qa-public', 'discovery tags');

    const detail = await api(world, `/api/discovery/guilds/${guild.id}`);
    eq(detail.status, 200, 'discovery detail');
    assert(Array.isArray(detail.data.channels) && detail.data.channels.some((c) => c.id === guild.generalId), 'preview channels missing');

    const join = await api(world, `/api/discovery/guilds/${guild.id}/join`, {
      method: 'POST',
      token: joiner.token,
      body: {},
    });
    eq(join.status, 200, 'discovery join');
    eq(join.data.id, guild.id, 'joined guild detail');
    assert(join.data.members.some((m) => m.user?.id === joiner.id), 'joiner missing from detail members');
    const access = await api(world, `/api/guilds/${guild.id}`, { token: joiner.token });
    eq(access.status, 200, 'joined member can fetch guild');
    const afterJoin = await api(world, `/api/discovery/guilds?q=${encodeURIComponent(description)}`);
    const countAfterJoin = afterJoin.data.guilds.find((g) => g.id === guild.id)?.memberCount;

    const again = await api(world, `/api/discovery/guilds/${guild.id}/join`, {
      method: 'POST',
      token: joiner.token,
      body: {},
    });
    eq(again.status, 200, 'second discovery join idempotent');
    const afterAgain = await api(world, `/api/discovery/guilds?q=${encodeURIComponent(description)}`);
    const countAfterAgain = afterAgain.data.guilds.find((g) => g.id === guild.id)?.memberCount;
    eq(countAfterAgain, countAfterJoin, 'member count changed on duplicate join');

    const privateGuild = await createGuild(world, owner, 'P8 Private');
    eq((await api(world, `/api/discovery/guilds/${privateGuild.id}`)).status, 404, 'private discovery detail 404');
    const privateJoin = await api(world, `/api/discovery/guilds/${privateGuild.id}/join`, {
      method: 'POST',
      token: outsider.token,
      body: {},
    });
    eq(privateJoin.status, 404, 'non-discoverable join 404');

    const ban = await api(world, `/api/guilds/${guild.id}/bans/${bannedUser.id}`, {
      method: 'PUT',
      token: owner.token,
      body: { reason: `qa-p8-ban-${world.tag}` },
    });
    eq(ban.status, 204, 'ban before discovery join');
    const bannedJoin = await api(world, `/api/discovery/guilds/${guild.id}/join`, {
      method: 'POST',
      token: bannedUser.token,
      body: {},
    });
    eq(bannedJoin.status, 403, 'banned discovery join');
    includes(bannedJoin.data?.error || '', 'banned', 'banned join error');
    return `discoverable join ${countAfterJoin} member(s), duplicate idempotent; private 404; banned 403`;
  });

  await t.check('[P8] guild banner/splash PATCH + READY serialization + invalid URL 400', async () => {
    const upBanner = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      file: { filename: 'qa-banner.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(upBanner.status, 201, 'banner upload');
    const upSplash = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      file: { filename: 'qa-splash.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(upSplash.status, 201, 'splash upload');
    const bannerUrl = upBanner.data.url;
    const splashUrl = upSplash.data.url;
    assert(/^\/uploads\/.+\.png$/.test(bannerUrl), `banner url ${bannerUrl}`);

    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { banner: bannerUrl, splash: splashUrl },
    });
    eq(patch.status, 200, 'PATCH banner/splash');
    eq(patch.data.banner, bannerUrl, 'detail banner');
    eq(patch.data.splash, splashUrl, 'detail splash');

    const detail = await api(world, `/api/guilds/${guild.id}`, { token: joiner.token });
    eq(detail.data.banner, bannerUrl, 'member GET banner');
    eq(detail.data.splash, splashUrl, 'member GET splash');

    const ws = await wsClient(world, owner.token);
    try {
      const ready = ws.frames.find((f) => f.type === 'READY');
      assert(ready, 'READY missing');
      const g = (ready.data.guilds || []).find((x) => x.id === guild.id);
      assert(g, 'guild missing from READY');
      eq(g.banner, bannerUrl, 'READY guild banner');
      eq(g.splash, splashUrl, 'READY guild splash');
    } finally {
      await ws.close();
    }

    const badBanner = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { banner: 'https://example.com/evil.png' },
    });
    eq(badBanner.status, 400, 'invalid banner url');
    includes(badBanner.data?.error || '', 'uploaded image URL', 'banner URL error');
    const badSplash = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { splash: '/uploads/not-an-image.txt' },
    });
    eq(badSplash.status, 400, 'invalid splash url');
    return `banner ${bannerUrl} + splash ${splashUrl} serialized in GET/READY; non-upload URLs 400`;
  });

  await t.check('[P8] role icons: emoji create, uploaded-url patch, serialize, invalid 400', async () => {
    const emojiRole = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-emoji-${world.tag}`, permissions: '0', icon: '🎮' },
    });
    eq(emojiRole.status, 201, 'role create with emoji icon');
    eq(emojiRole.data.icon, '🎮', 'emoji icon stored');
    const roleId = emojiRole.data.id;

    const up = await uploadFile(world, '/api/uploads', {
      token: owner.token,
      file: { filename: 'qa-role.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(up.status, 201, 'role icon upload');
    const iconUrl = up.data.url;
    const patch = await api(world, `/api/guilds/${guild.id}/roles/${roleId}`, {
      method: 'PATCH',
      token: owner.token,
      body: { icon: iconUrl },
    });
    eq(patch.status, 200, 'role icon url patch');
    eq(patch.data.icon, iconUrl, 'patched role icon');

    const list = await api(world, `/api/guilds/${guild.id}/roles`, { token: owner.token });
    const row = list.data.find((r) => r.id === roleId);
    assert(row, 'role missing from list');
    eq(row.icon, iconUrl, 'roles list icon');

    const detail = await api(world, `/api/guilds/${guild.id}`, { token: memberOrOwner(owner) });
    const detailRole = detail.data.roles.find((r) => r.id === roleId);
    eq(detailRole?.icon, iconUrl, 'guild detail role icon');

    const ws = await wsClient(world, owner.token);
    try {
      const ready = ws.frames.find((f) => f.type === 'READY');
      const rg = (ready.data.guilds || []).find((x) => x.id === guild.id);
      const rr = rg?.roles?.find((r) => r.id === roleId);
      eq(rr?.icon, iconUrl, 'READY role icon');
    } finally {
      await ws.close();
    }

    const badHttp = await api(world, `/api/guilds/${guild.id}/roles/${roleId}`, {
      method: 'PATCH',
      token: owner.token,
      body: { icon: 'https://example.com/role.png' },
    });
    eq(badHttp.status, 400, 'role icon http URL rejected');
    const badLong = await api(world, `/api/guilds/${guild.id}/roles/${roleId}`, {
      method: 'PATCH',
      token: owner.token,
      body: { icon: 'x'.repeat(33) },
    });
    eq(badLong.status, 400, 'role icon >32 chars rejected');
    const cleared = await api(world, `/api/guilds/${guild.id}/roles/${roleId}`, {
      method: 'PATCH',
      token: owner.token,
      body: { icon: null },
    });
    eq(cleared.status, 200, 'clear role icon');
    eq(cleared.data.icon, null, 'cleared icon null');
    return 'emoji icon create → uploaded URL patch; GET/READY serialize; http/too-long 400; clear null';
  });

  await t.check('[P8] temporary invite: flag persisted, member removed on last WS close unless role held', async () => {
    const tempUser = await registerUser(world, 'p8t', 'P8 Temp');
    const roleUser = await registerUser(world, 'p8r', 'P8 RoleTemp');
    const keepRole = await api(world, `/api/guilds/${guild.id}/roles`, {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-keep-${world.tag}`, permissions: '0' },
    });
    eq(keepRole.status, 201, 'keep role create');

    const tempInvite = await api(world, `/api/guilds/${guild.id}/invites`, {
      method: 'POST',
      token: owner.token,
      body: { channelId: guild.generalId, temporary: true },
    });
    eq(tempInvite.status, 201, 'temporary invite create');
    eq(tempInvite.data.temporary, true, 'invite response temporary');
    const fetched = await api(world, `/api/invites/${tempInvite.data.code}`);
    eq(fetched.status, 200, 'GET temporary invite');
    eq(fetched.data.temporary, true, 'GET invite temporary flag');

    const joinTemp = await api(world, `/api/invites/${tempInvite.data.code}`, {
      method: 'POST',
      token: tempUser.token,
      body: {},
    });
    eq(joinTemp.status, 200, 'temp user joins');
    eq((await api(world, `/api/guilds/${guild.id}`, { token: tempUser.token })).status, 200, 'temp user initially member');

    // Connect + close the last WS: temporary member should be removed.
    const tempWs = await wsClient(world, tempUser.token);
    await tempWs.close();
    const removed = await waitGuildAccess(world, tempUser.token, guild.id, 403);
    eq(removed.status, 403, 'temporary member removed after WS close');
    const ownerDetail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(!ownerDetail.data.members.some((m) => m.user?.id === tempUser.id), 'removed temp member still listed');

    const joinRole = await api(world, `/api/invites/${tempInvite.data.code}`, {
      method: 'POST',
      token: roleUser.token,
      body: {},
    });
    eq(joinRole.status, 200, 'role temp user joins');
    const assign = await api(
      world,
      `/api/guilds/${guild.id}/members/${roleUser.id}/roles/${keepRole.data.id}`,
      { method: 'PUT', token: owner.token }
    );
    eq(assign.status, 200, 'assign role to temp user');
    const roleWs = await wsClient(world, roleUser.token);
    await roleWs.close();
    await sleep(400);
    const kept = await api(world, `/api/guilds/${guild.id}`, { token: roleUser.token });
    eq(kept.status, 200, 'temporary member with role survives disconnect');
    const detail2 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(detail2.data.members.some((m) => m.user?.id === roleUser.id), 'role-held temp member missing');
    return 'temporary flag persisted; no-role member removed on last WS close; role-held member kept';
  });

  await t.check('[P8] interaction components: bot message components, component invoke, bot-only, type-7 update persisted', async () => {
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-p8app-${world.tag}`, description: 'P8 component app' },
    });
    eq(appRes.status, 201, 'create app');
    const app = appRes.data.app;
    const botToken = appRes.data.token;
    const cmdRes = await api(world, '/api/apps/@me/commands', {
      method: 'POST',
      auth: `Bot ${botToken}`,
      body: { name: `p8cmd${world.tag}`, description: 'P8 component command' },
    });
    eq(cmdRes.status, 201, 'create bot command');
    const cmd = cmdRes.data;
    const install = await api(world, `/api/apps/${app.id}/install`, {
      method: 'POST',
      token: owner.token,
      body: { guildId: guild.id, permissions: '0' },
    });
    eq(install.status, 201, 'install app');

    const botWs = await wsClient(world, botToken);
    const memberWs = await wsClient(world, joiner.token);
    try {
      botWs.clear();
      const interRes = await api(world, '/api/interactions', {
        method: 'POST',
        token: joiner.token,
        body: { commandId: cmd.id, guildId: guild.id, channelId: guild.generalId, options: {} },
      });
      eq(interRes.status, 201, 'invoke command');
      assert(!interRes.data.token, 'command interaction token leaked');
      const evt = await botWs.waitFor(
        (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === interRes.data.id,
        { timeout: 8000, label: 'INTERACTION_CREATE(command)' }
      );
      const token = evt.data.token;
      assert(token, 'bot command interaction token missing');

      const badComp = await api(world, `/api/interactions/${interRes.data.id}/${token}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 4, data: { content: 'bad', components: 'not-an-array' } },
      });
      eq(badComp.status, 400, 'invalid components rejected');

      const comps = componentPayload();
      memberWs.clear();
      const cb = await api(world, `/api/interactions/${interRes.data.id}/${token}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 4, data: { content: `qa-comp-${world.tag}`, components: comps } },
      });
      eq(cb.status, 200, 'type-4 callback with components');
      eq(cb.data.message?.content, `qa-comp-${world.tag}`, 'bot message content');
      eq(cb.data.message?.components?.length, 2, 'bot message component rows');
      const botMsgId = cb.data.message.id;
      await memberWs.waitFor(
        (f) => f.type === 'MESSAGE_CREATE' && f.data?.id === botMsgId,
        { timeout: 8000, label: 'MESSAGE_CREATE(component message)' }
      );

      botWs.clear();
      const invoke = await api(world, '/api/interactions/components', {
        method: 'POST',
        token: joiner.token,
        body: {
          applicationId: app.id,
          customId: 'qa_btn',
          componentType: 2,
          guildId: guild.id,
          channelId: guild.generalId,
          messageId: botMsgId,
        },
      });
      eq(invoke.status, 201, 'component invoke');
      assert(!invoke.data.token, 'component interaction token leaked');
      eq(invoke.data.type, 3, 'component interaction type');
      eq(invoke.data.status, 'PENDING', 'component pending');
      eq(invoke.data.data?.custom_id, 'qa_btn', 'component custom_id');
      eq(invoke.data.data?.component_type, 2, 'component_type');
      eq(invoke.data.data?.message_id, botMsgId, 'component message_id');

      const compEvt = await botWs.waitFor(
        (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === invoke.data.id,
        { timeout: 8000, label: 'INTERACTION_CREATE(component)' }
      );
      const compToken = compEvt.data.token;
      assert(compToken, 'component bot token missing');
      eq(compEvt.data.type, 3, 'component event type');

      const botOnly = await api(world, '/api/interactions/components', {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { applicationId: app.id, customId: 'qa_btn', guildId: guild.id, channelId: guild.generalId },
      });
      eq(botOnly.status, 403, 'bot component invoke rejected');
      includes(botOnly.data?.error || '', 'Bots cannot invoke', 'bot invoke error');

      const missingId = await api(world, '/api/interactions/components', {
        method: 'POST',
        token: joiner.token,
        body: { applicationId: app.id, guildId: guild.id, channelId: guild.generalId },
      });
      eq(missingId.status, 400, 'component missing customId');

      memberWs.clear();
      const updatedContent = `qa-updated-${world.tag}`;
      const updatedComponents = [
        { type: 1, components: [{ type: 2, style: 2, label: 'Updated', custom_id: 'qa_btn2' }] },
      ];
      const cb7 = await api(world, `/api/interactions/${invoke.data.id}/${compToken}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 7, data: { content: updatedContent, components: updatedComponents } },
      });
      eq(cb7.status, 200, 'type-7 update callback');
      eq(cb7.data.message?.id, botMsgId, 'type-7 target message id');
      eq(cb7.data.message?.content, updatedContent, 'type-7 updated content');
      eq(cb7.data.message?.components?.[0]?.components?.[0]?.label, 'Updated', 'type-7 updated components');
      assert(cb7.data.message?.editedAt, 'type-7 message editedAt missing');
      eq(cb7.data.interaction?.status, 'RESPONDED', 'type-7 interaction status');
      eq(cb7.data.interaction?.response?.type, 7, 'type-7 interaction response type');

      const updateEvt = await memberWs.waitFor(
        (f) => f.type === 'MESSAGE_UPDATE' && f.data?.id === botMsgId && f.data?.content === updatedContent,
        { timeout: 8000, label: 'MESSAGE_UPDATE(type-7)' }
      );
      eq(updateEvt.data.components?.[0]?.components?.[0]?.custom_id, 'qa_btn2', 'MESSAGE_UPDATE components');

      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=50`, {
        token: owner.token,
      });
      const stored = history.data.find((m) => m.id === botMsgId);
      assert(stored, 'component message missing from history');
      eq(stored.content, updatedContent, 'persisted updated content');
      eq(stored.components?.[0]?.components?.[0]?.label, 'Updated', 'persisted updated components');
      assert(stored.editedAt, 'persisted editedAt missing');

      const twice = await api(world, `/api/interactions/${invoke.data.id}/${compToken}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 7, data: { content: 'again' } },
      });
      eq(twice.status, 409, 'second component callback');
      return 'bot message components persist; component invoke → INTERACTION_CREATE type 3; bot-only 403; type-7 updates message + MESSAGE_UPDATE + history';
    } finally {
      await botWs.close();
      await memberWs.close();
    }
  });

  await t.check('[P8] component select values pass through to bot interaction', async () => {
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-p8sel-${world.tag}`, description: 'P8 select app' },
    });
    eq(appRes.status, 201, 'create select app');
    const app = appRes.data.app;
    const botToken = appRes.data.token;
    const install = await api(world, `/api/apps/${app.id}/install`, {
      method: 'POST',
      token: owner.token,
      body: { guildId: guild.id, permissions: '0' },
    });
    eq(install.status, 201, 'install select app');
    const botWs = await wsClient(world, botToken);
    try {
      botWs.clear();
      const invoke = await api(world, '/api/interactions/components', {
        method: 'POST',
        token: joiner.token,
        body: {
          applicationId: app.id,
          customId: 'qa_sel',
          componentType: 3,
          values: ['alpha'],
          guildId: guild.id,
          channelId: guild.generalId,
        },
      });
      eq(invoke.status, 201, 'select component invoke');
      eq(invoke.data.data?.values?.join(','), 'alpha', 'select values in response');
      const evt = await botWs.waitFor(
        (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === invoke.data.id,
        { timeout: 8000, label: 'INTERACTION_CREATE(select)' }
      );
      eq(evt.data.data?.values?.join(','), 'alpha', 'select values in bot event');
      eq(evt.data.data?.component_type, 3, 'select component_type');
      return 'select component invoke carries values [alpha] in response and INTERACTION_CREATE';
    } finally {
      await botWs.close();
    }
  });
}

function memberOrOwner(owner) {
  return owner.token;
}
