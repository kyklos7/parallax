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

  await t.check('[C15][C16] onboarding/community removed; server rules configure, fetch, accept', async () => {
    // Onboarding, welcome screen, community defaults and join modes are gone.
    const removed = [
      ['GET', `/api/guilds/${guild.id}/onboarding`],
      ['PATCH', `/api/guilds/${guild.id}/onboarding`],
      ['GET', `/api/guilds/${guild.id}/welcome-screen`],
      ['GET', `/api/guilds/${guild.id}/community-defaults`],
      ['POST', `/api/guilds/${guild.id}/community-defaults`],
    ];
    for (const [method, url] of removed) {
      const r = await api(world, url, { method, token: owner.token, body: method === 'GET' ? undefined : {} });
      eq(r.status, 404, `${method} ${url} removed (404)`);
    }

    const memberPatch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: member.token,
      body: { rules: { enabled: true, items: ['Nope'] } },
    });
    eq(memberPatch.status, 403, 'member cannot change rules');

    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { rules: { enabled: true, items: ['Be nice', 'No spam'] } },
    });
    eq(patch.status, 200, 'owner rules patch');
    eq(patch.data.rulesEnabled, true, 'rules enabled on guild');
    eq(patch.data.rules.length, 2, 'rules items on guild');
    const welcomeText = `qa-welcome-${world.tag}`;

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

    // Community/join-mode fields are no longer in the payload and cannot be patched back.
    const detail = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(!('community' in detail.data), 'community removed from payload');
    assert(!('joinMode' in detail.data), 'joinMode removed from payload');
    assert(!('applyFromProfile' in detail.data), 'applyFromProfile removed from payload');
    assert(!('welcome' in detail.data), 'welcome removed from payload');
    const ignored = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { community: true, joinMode: 'discoverable', applyFromProfile: true },
    });
    eq(ignored.status, 200, 'ignored legacy fields patch');
    const detail2 = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
    assert(!('community' in detail2.data) && !('joinMode' in detail2.data), 'legacy fields stay out of payload');

    return `onboarding/welcome/community-defaults 404; rules on guilds; accept persisted; legacy community/joinMode ignored (${welcomeText})`;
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

  await t.check('[C10][A21] theme, badges; per-server profiles removed', async () => {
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

    // Per-server profiles are gone: both the member-profile endpoints and the
    // members API must not carry a per-server profile override any more.
    const prof = await api(world, `/api/guilds/${guild.id}/members/${member.user.id}/profile`, {
      method: 'PATCH',
      token: member.token,
      body: { bio: `qa-member-bio-${world.tag}` },
    });
    eq(prof.status, 404, 'per-server profile endpoint removed');
    const membersList = await api(world, `/api/guilds/${guild.id}/members`, { token: owner.token });
    eq(membersList.status, 200, 'members list');
    assert(membersList.data.every((m) => !Object.prototype.hasOwnProperty.call(m, 'profile')), 'member payload has no profile field');

    const catalog = await api(world, '/api/badges');
    eq(catalog.status, 200, 'badge catalog');
    assert(Array.isArray(catalog.data) && catalog.data.length >= 10, 'badge catalog has ~10 earned badges');
    assert(catalog.data.every((b) => b.id && b.name && b.unlockedBy), 'every badge has id/name/criteria text');
    const selfAssign = await api(world, '/api/users/@me/badges/founder', {
      method: 'PUT',
      token: member.token,
      body: {},
    });
    eq(selfAssign.status, 403, 'self-assign badge rejected');
    const selfRemove = await api(world, '/api/users/@me/badges/founder', {
      method: 'DELETE',
      token: member.token,
    });
    eq(selfRemove.status, 403, 'self-remove badge rejected');
    const mine = await api(world, '/api/users/@me/badges', { token: member.token });
    assert(!mine.data.some((b) => b.id === 'founder'), 'rejected self-assign leaves no badge row');
    // Earning: send a message as the member, which should unlock first_words.
    const memberMsg = await postMessage(world, member.token, generalId, {
      content: `qa-badge-earn-${world.tag}`,
    });
    eq(memberMsg.status, 201, 'member badge-earning message');
    const earned = await api(world, '/api/users/@me/badges', { token: member.token });
    assert(earned.data.some((b) => b.id === 'first_words'), 'first message unlocks first_words');
    assert(earned.data.some((b) => b.id === 'voice' || b.id === 'first_words'), 'earned badge present');
    return 'theme accent normalized; per-server profile endpoints 404; badge self-assign 403, first message unlocks first_words';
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
    // A default-category app may randomly land in Games; pick the first
    // category that differs from Games so the exclusion assertion always holds.
    // A default-category app can land on any of the five slugs (including
    // Games), so only assert exclusion from Games when the slug differs.
    const defCat = utility.data.app.category;
    if (defCat !== 'Games') {
      assert(!filtered.data.some((a) => a.id === utility.data.app.id), 'Games filter excludes other-category app');
    }
    const other = await api(world, `/api/apps?category=${encodeURIComponent(defCat)}`);
    assert(other.data.some((a) => a.id === utility.data.app.id), 'matching tab includes app');
    if (defCat !== 'Games') {
      assert(!other.data.some((a) => a.id === games.data.app.id), 'other tab excludes games app');
    }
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
