import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  postMessage,
  registerUser,
} from '../lib/p2.mjs';

export default async function serverExtrasSuite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'exown', 'Extras Owner');
  const member = await registerUser(world, 'exmem', 'Extras Member');
  const member2 = await registerUser(world, 'exmem2', 'Extras Member2');
  const guild = await createGuild(world, owner, 'Extras');
  await addMember(world, guild, owner, member);
  await addMember(world, guild, owner, member2);
  const generalId = guild.generalId;

  await t.check('[C21] server boosting retired: GET stub, POST/DELETE 410, perks unlimited', async () => {
    // Boosting was removed from the product (Kyklos rule change): every perk it
    // used to gate is free/unlimited. The endpoints remain as harmless stubs so
    // old clients do not 404, and must not create boosts.
    const initial = await api(world, `/api/guilds/${guild.id}/boosts`, { token: owner.token });
    eq(initial.status, 200, 'GET boosts stub');
    eq(initial.data.count, 0, 'count');
    eq(initial.data.level, 0, 'level');
    eq(initial.data.retired, true, 'retired flag');
    assert(Array.isArray(initial.data.boosts) && initial.data.boosts.length === 0, 'boosts list empty');
    eq(initial.data.perks.unlimited, true, 'perks unlimited');
    eq(initial.data.perks.emojiLimit, null, 'emoji limit lifted');
    eq(initial.data.perks.stickerLimit, null, 'sticker limit lifted');

    const post = await api(world, `/api/guilds/${guild.id}/boosts`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    eq(post.status, 410, 'POST boost retired');
    const del = await api(world, `/api/guilds/${guild.id}/boosts`, {
      method: 'DELETE',
      token: owner.token,
    });
    eq(del.status, 410, 'DELETE boost retired');

    const after = await api(world, `/api/guilds/${guild.id}/boosts`, { token: owner.token });
    eq(after.data.count, 0, 'count stays 0');
    eq(after.data.level, 0, 'level stays 0');
    return 'GET stub retired:true count 0 level 0 perks unlimited; POST 410; DELETE 410';
  });

  await t.check('[C21] non-member cannot read the retired boosts stub', async () => {
    const outsider = await registerUser(world, 'exout', 'Extras Outsider');
    const denied = await api(world, `/api/guilds/${guild.id}/boosts`, { token: outsider.token });
    eq(denied.status, 403, 'non-member GET boosts');
    return 'non-member GET boosts → 403';
  });

  await t.check('[C22] insights: owner shape; member lacks VIEW_GUILD_INSIGHTS', async () => {
    const msg = await postMessage(world, owner.token, generalId, {
      content: `qa-insights-${world.tag}`,
    });
    eq(msg.status, 201, 'seed message');
    const ownerRes = await api(world, `/api/guilds/${guild.id}/insights`, { token: owner.token });
    eq(ownerRes.status, 200, 'owner insights');
    const ins = ownerRes.data;
    assert(ins.memberCount >= 3, `memberCount ${ins.memberCount}`);
    assert(ins.messagesTotal >= 1, `messagesTotal ${ins.messagesTotal}`);
    assert(ins.messagesLast7Days >= 1, `messagesLast7Days ${ins.messagesLast7Days}`);
    assert(ins.joinsLast7Days >= 3, `joinsLast7Days ${ins.joinsLast7Days}`);
    assert(Array.isArray(ins.activeChannels), 'activeChannels missing');
    assert(typeof ins.onlineCount === 'number', 'onlineCount missing');
    assert(typeof ins.createdAt === 'number', 'createdAt missing');
    const memberRes = await api(world, `/api/guilds/${guild.id}/insights`, { token: member.token });
    eq(memberRes.status, 403, 'member insights');
    includes(memberRes.data?.error || '', 'Missing Permissions', 'insights error');
    return `members=${ins.memberCount} messages=${ins.messagesTotal} joins=${ins.joinsLast7Days}; member 403`;
  });

  await t.check('[C15][C16] onboarding/welcome/rules configure, fetch, accept', async () => {
    const memberPatch = await api(world, `/api/guilds/${guild.id}/onboarding`, {
      method: 'PATCH',
      token: member.token,
      body: { enabled: true },
    });
    eq(memberPatch.status, 403, 'member onboarding patch');

    const welcomeText = `qa-welcome-${world.tag}`;
    const patch = await api(world, `/api/guilds/${guild.id}/onboarding`, {
      method: 'PATCH',
      token: owner.token,
      body: {
        enabled: true,
        mode: 'onboarding',
        defaultChannels: [generalId],
        prompts: [
          {
            title: 'Pick a channel',
            description: 'Where to start',
            required: true,
            singleSelect: true,
            options: [{ label: 'General', channelIds: [generalId] }],
          },
        ],
        welcome: { enabled: true, description: welcomeText, channels: [generalId] },
        rules: { enabled: true, items: ['Be nice', 'No spam'] },
      },
    });
    eq(patch.status, 200, 'owner onboarding patch');
    assert(patch.data.enabled === true, 'enabled');
    assert(patch.data.defaultChannels.some((c) => c.channelId === generalId), 'defaultChannels');
    eq(patch.data.welcome.enabled, true, 'welcome enabled');
    eq(patch.data.welcome.description, welcomeText, 'welcome description');
    eq(patch.data.rules.enabled, true, 'rules enabled');
    eq(patch.data.rules.items.length, 2, 'rules items');
    eq(patch.data.prompts.length, 1, 'prompts');

    const welcome = await api(world, `/api/guilds/${guild.id}/welcome-screen`, {
      token: member.token,
    });
    eq(welcome.status, 200, 'GET welcome-screen');
    eq(welcome.data.enabled, true, 'welcome-screen enabled');
    eq(welcome.data.description, welcomeText, 'welcome-screen description');

    const rules = await api(world, `/api/guilds/${guild.id}/rules`, { token: member.token });
    eq(rules.status, 200, 'GET rules');
    eq(rules.data.enabled, true, 'rules enabled');
    eq(rules.data.items.length, 2, 'rules items');
    eq(rules.data.accepted, false, 'initially not accepted');
    const accept = await api(world, `/api/guilds/${guild.id}/rules/accept`, {
      method: 'POST',
      token: member.token,
      body: {},
    });
    eq(accept.status, 200, 'accept rules');
    eq(accept.data.accepted, true, 'accept response');
    const rules2 = await api(world, `/api/guilds/${guild.id}/rules`, { token: member.token });
    eq(rules2.data.accepted, true, 'accepted persisted');
    // v27: rules/updates channel selects persist on the onboarding payload.
    const withChannels = await api(world, `/api/guilds/${guild.id}/onboarding`, {
      method: 'PATCH',
      token: owner.token,
      body: { rulesChannelId: generalId, updatesChannelId: generalId },
    });
    eq(withChannels.status, 200, 'onboarding channel patch');
    eq(withChannels.data.rules.channelId, generalId, 'rules channel persisted');
    eq(withChannels.data.updatesChannelId, generalId, 'updates channel persisted');
    const badChannel = await api(world, `/api/guilds/${guild.id}/onboarding`, {
      method: 'PATCH',
      token: owner.token,
      body: { rulesChannelId: 'not-a-channel' },
    });
    eq(badChannel.status, 400, 'invalid rules channel rejected');

    // Community "Update default settings": notifications -> mentions and risky @everyone perms stripped.
    const defaultsGet = await api(world, `/api/guilds/${guild.id}/community-defaults`, { token: member.token });
    eq(defaultsGet.status, 403, 'member cannot read community defaults');
    const defaults = await api(world, `/api/guilds/${guild.id}/community-defaults`, {
      method: 'POST',
      token: owner.token,
      body: { notificationsOnly: true, fixPermissions: true },
    });
    eq(defaults.status, 200, 'community defaults applied');
    eq(defaults.data.notifications, 'mentions', 'notifications default to mentions');
    const notif = await api(world, '/api/users/@me/notification-settings', { token: member.token });
    assert(
      notif.data.guilds.some((g) => g.guildId === guild.id && g.level === 'mentions'),
      'member server notifications set to mentions only'
    );

    return 'configured welcome/rules; member 403 on patch; accept persisted; rules/updates channels + community defaults';
  });

  await t.check('[J18] reports create/list + validation errors', async () => {
    const msg = await postMessage(world, owner.token, generalId, {
      content: `qa-report-target-${world.tag}`,
    });
    eq(msg.status, 201, 'seed target message');
    const report = await api(world, '/api/reports', {
      method: 'POST',
      token: member.token,
      body: {
        targetType: 'message',
        targetId: msg.data.id,
        reason: 'spam',
        details: `qa-report-${world.tag}`,
        guildId: guild.id,
      },
    });
    eq(report.status, 201, 'create report');
    const r = report.data;
    assert(r.id && r.targetId === msg.data.id, 'report shape');
    eq(r.targetType, 'message', 'targetType');
    eq(r.reporterId, member.user.id, 'reporterId');
    eq(r.reason, 'spam', 'reason');
    eq(r.status, 'open', 'status');
    const mine = await api(world, '/api/reports/mine', { token: member.token });
    eq(mine.status, 200, 'GET report/mine');
    assert(mine.data.some((x) => x.id === r.id), 'report missing from mine');
    const badType = await api(world, '/api/reports', {
      method: 'POST',
      token: member.token,
      body: { targetType: 'channel', targetId: generalId },
    });
    eq(badType.status, 400, 'invalid targetType');
    const missing = await api(world, '/api/reports', {
      method: 'POST',
      token: member.token,
      body: { targetType: 'message', targetId: '999999999999999999' },
    });
    eq(missing.status, 404, 'unknown target');
    return `report ${r.id} created/listed; invalid 400; missing 404`;
  });

  await t.check('[C10][A20][A21] theme, per-server profile, badges', async () => {
    const themePatch = await api(world, `/api/guilds/${guild.id}/theme`, {
      method: 'PATCH',
      token: owner.token,
      body: { accent: '#aabbcc', gradient: 'linear-gradient(90deg,#111,#222)' },
    });
    eq(themePatch.status, 200, 'patch theme');
    eq(themePatch.data.accent, '#AABBCC', 'normalized accent');
    const themeDenied = await api(world, `/api/guilds/${guild.id}/theme`, {
      method: 'PATCH',
      token: member.token,
      body: { accent: '#000000' },
    });
    eq(themeDenied.status, 403, 'member patch theme');
    const themeGet = await api(world, `/api/guilds/${guild.id}/theme`, { token: member.token });
    eq(themeGet.data.accent, '#AABBCC', 'theme fetch');

    const bio = `qa-member-bio-${world.tag}`;
    const prof = await api(world, `/api/guilds/${guild.id}/members/${member.user.id}/profile`, {
      method: 'PATCH',
      token: member.token,
      body: { bio },
    });
    eq(prof.status, 200, 'self per-server profile patch');
    eq(prof.data.bio, bio, 'profile bio');
    const profGet = await api(world, `/api/guilds/${guild.id}/members/${member.user.id}/profile`, {
      token: owner.token,
    });
    eq(profGet.data.bio, bio, 'profile fetch');
    const profOther = await api(world, `/api/guilds/${guild.id}/members/${owner.user.id}/profile`, {
      method: 'PATCH',
      token: member.token,
      body: { bio: 'hijack' },
    });
    eq(profOther.status, 403, 'edit other profile without MANAGE_NICKNAMES');

    const catalog = await api(world, '/api/badges');
    eq(catalog.status, 200, 'badge catalog');
    assert(Array.isArray(catalog.data) && catalog.data.length >= 5, 'badge catalog size');
    const grant = await api(world, '/api/users/@me/badges/early_supporter', {
      method: 'PUT',
      token: member.token,
      body: {},
    });
    eq(grant.status, 200, 'assign badge');
    assert(grant.data.badges.includes('early_supporter'), 'badge not in response');
    const mine = await api(world, '/api/users/@me/badges', { token: member.token });
    assert(mine.data.some((b) => b.id === 'early_supporter'), 'badge not listed');
    const del = await api(world, '/api/users/@me/badges/early_supporter', {
      method: 'DELETE',
      token: member.token,
    });
    eq(del.status, 204, 'remove badge');
    const mine2 = await api(world, '/api/users/@me/badges', { token: member.token });
    assert(!mine2.data.some((b) => b.id === 'early_supporter'), 'badge still listed');
    return 'theme accent normalized; profile self ok/other 403; badge assign+remove';
  });

  await t.check('[C23] app directory category tabs: category field exposed, ?category filters, create defaults', async () => {
    const games = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-cat-games-${world.tag}`, description: 'category filter app', category: 'Games' },
    });
    eq(games.status, 201, 'create games app');
    eq(games.data.app.category, 'Games', 'requested category stored');
    const utility = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-cat-util-${world.tag}`, description: 'category default app' },
    });
    eq(utility.status, 201, 'create default-category app');
    assert(
      ['Games', 'Entertainment', 'Moderation and Tools', 'Social', 'Utilities'].includes(utility.data.app.category),
      'default category is a known tab',
    );

    const all = await api(world, '/api/apps');
    eq(all.status, 200, 'directory list');
    assert(all.data.some((a) => a.id === games.data.app.id && a.category === 'Games'), 'directory exposes category');
    const filtered = await api(world, '/api/apps?category=Games');
    eq(filtered.status, 200, 'filtered directory');
    assert(filtered.data.some((a) => a.id === games.data.app.id), 'Games filter includes games app');
    assert(filtered.data.every((a) => a.category === 'Games'), 'Games filter only returns Games apps');
    assert(!filtered.data.some((a) => a.id === utility.data.app.id), 'Games filter excludes other-category app');
    const other = await api(world, `/api/apps?category=${encodeURIComponent(utility.data.app.category)}`);
    assert(other.data.some((a) => a.id === utility.data.app.id), 'matching tab includes app');
    assert(!other.data.some((a) => a.id === games.data.app.id), 'other tab excludes games app');
    const counts = {};
    for (const cat of ['Games', 'Entertainment', 'Moderation and Tools', 'Social', 'Utilities']) {
      const res = await api(world, `/api/apps?category=${encodeURIComponent(cat)}`);
      counts[cat] = res.data.length;
      assert(res.data.every((a) => a.category === cat), `${cat} filter only returns that category`);
    }
    assert(new Set(Object.values(counts)).size > 1, 'tabs return different lists');
    return `category exposed; ?category filters (${Object.entries(counts).map(([k, v]) => `${k}:${v}`).join(', ')}); create default assigned`;
  });
}
