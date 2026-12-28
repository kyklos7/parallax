import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  createInvite,
  postMessage,
  registerUser,
  tinyPng,
  uploadFile,
  wsClient,
} from '../lib/p2.mjs';

export default async function audit3Suite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'a3o', 'A3 Owner');
  const member = await registerUser(world, 'a3m', 'A3 Member');

  await t.check('[A3] link-preview: safe URL returns fields; private/loopback URL returns null fields', async () => {
    const safe = await api(world, `/api/link-preview?url=${encodeURIComponent('https://parallax.kyklos.dev/')}`, {
      token: owner.token,
    });
    eq(safe.status, 200, 'safe link preview');
    assert(safe.data && typeof safe.data === 'object', 'safe preview body');
    includes(String(safe.data.title || '').toLowerCase(), 'parallax', 'safe preview title');
    assert(safe.data.siteName, 'safe preview siteName missing');
    assert(/^https?:\/\//i.test(String(safe.data.favicon || safe.data.image || 'https://x')), 'safe preview media URL invalid');

    for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/']) {
      const res = await api(world, `/api/link-preview?url=${encodeURIComponent(url)}`, { token: owner.token });
      eq(res.status, 200, `blocked URL ${url} should return 200 empty`);
      eq(res.data.title, null, `blocked URL ${url} title`);
      eq(res.data.description, null, `blocked URL ${url} description`);
      eq(res.data.image, null, `blocked URL ${url} image`);
      eq(res.data.favicon, null, `blocked URL ${url} favicon`);
    }
    const badProto = await api(world, `/api/link-preview?url=${encodeURIComponent('file:///etc/passwd')}`, {
      token: owner.token,
    });
    eq(badProto.status, 400, 'non-http link preview rejected');
    return `safe https preview title "${safe.data.title}"; 127.0.0.1/169.254.169.254/10.0.0.1 return null fields; file:// 400`;
  });

  await t.check('[A3] public invite/discovery banner fields are visible anonymously', async () => {
    const bannerOwner = await registerUser(world, 'a3bo', 'A3 Banner');
    const guild = await createGuild(world, bannerOwner, 'A3 Banner');
    const up = await uploadFile(world, '/api/uploads', {
      token: bannerOwner.token,
      file: { filename: 'qa-a3-banner.png', contentType: 'image/png', data: tinyPng() },
    });
    eq(up.status, 201, 'banner upload');
    const banner = up.data.url;
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: bannerOwner.token,
      body: {
        banner,
        discoverable: true,
        description: `qa-a3-public-${world.tag}`,
        tags: ['qa'],
        category: 'Community',
      },
    });
    eq(patch.status, 200, 'publish banner + discovery');
    const inv = await createInvite(world, guild, bannerOwner);

    const invitePublic = await api(world, `/api/invites/${inv.code}`);
    eq(invitePublic.status, 200, 'anonymous GET invite');
    eq(invitePublic.data.banner, banner, 'invite top-level banner');
    eq(invitePublic.data.guild?.banner, banner, 'invite guild.banner');
    includes(String(invitePublic.data.description || ''), `qa-a3-public-${world.tag}`, 'invite description');

    const discoveryDetail = await api(world, `/api/discovery/guilds/${guild.id}`);
    eq(discoveryDetail.status, 200, 'anonymous discovery detail');
    eq(discoveryDetail.data.banner, banner, 'discovery detail banner');
    includes(String(discoveryDetail.data.description || ''), `qa-a3-public-${world.tag}`, 'discovery description');

    const list = await api(world, `/api/discovery/guilds?q=${encodeURIComponent(`qa-a3-public-${world.tag}`)}`);
    eq(list.status, 200, 'anonymous discovery list');
    const card = list.data.guilds.find((g) => g.id === guild.id);
    assert(card, 'discovery card missing');
    eq(card.banner, banner, 'discovery card banner');
    return `anonymous invite, discovery card and detail expose banner ${banner}`;
  });

  await t.check('[A3][F1] type-7 interaction cannot edit another user message (403)', async () => {
    const guild = await createGuild(world, owner, 'A3 Type7');
    await addMember(world, guild, owner, member);
    const msg = await postMessage(world, member.token, guild.generalId, {
      content: `qa-a3-usermsg-${world.tag}`,
    });
    eq(msg.status, 201, 'user message fixture');
    const appRes = await api(world, '/api/apps', {
      method: 'POST',
      token: owner.token,
      body: { name: `qa-a3app-${world.tag}`, description: 'A3 type7 app' },
    });
    eq(appRes.status, 201, 'create app');
    const app = appRes.data.app;
    const botToken = appRes.data.token;
    const cmdRes = await api(world, '/api/apps/@me/commands', {
      method: 'POST',
      auth: `Bot ${botToken}`,
      body: { name: `a3cmd${world.tag}`, description: 'A3 command' },
    });
    eq(cmdRes.status, 201, 'create command');
    const install = await api(world, `/api/apps/${app.id}/install`, {
      method: 'POST',
      token: owner.token,
      body: { guildId: guild.id, permissions: '0' },
    });
    eq(install.status, 201, 'install app');
    const botWs = await wsClient(world, botToken);
    try {
      botWs.clear();
      const invoke = await api(world, '/api/interactions/components', {
        method: 'POST',
        token: owner.token,
        body: {
          applicationId: app.id,
          customId: 'qa_a3_cross',
          componentType: 2,
          guildId: guild.id,
          channelId: guild.generalId,
          messageId: msg.data.id,
        },
      });
      eq(invoke.status, 201, 'component invoke on user message');
      const evt = await botWs.waitFor(
        (f) => f.type === 'INTERACTION_CREATE' && f.data?.id === invoke.data.id,
        { timeout: 8000, label: 'INTERACTION_CREATE(type7 cross-user)' }
      );
      const token = evt.data.token;
      assert(token, 'bot interaction token missing');
      const cb = await api(world, `/api/interactions/${invoke.data.id}/${token}/callback`, {
        method: 'POST',
        auth: `Bot ${botToken}`,
        body: { type: 7, data: { content: 'hijacked' } },
      });
      eq(cb.status, 403, 'type-7 cross-user edit status');
      includes(cb.data?.error || '', "Cannot edit another user's message", 'type-7 ownership error');
      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=20`, {
        token: owner.token,
      });
      const stored = history.data.find((m) => m.id === msg.data.id);
      eq(stored?.content, `qa-a3-usermsg-${world.tag}`, 'user message content changed');
      return 'type-7 UPDATE_MESSAGE on a user-owned message returns 403 and leaves content intact';
    } finally {
      await botWs.close();
    }
  });

  await t.check('[A3] discovery join rate limit: 10/min → 11th 429 + Retry-After', async () => {
    const rlOwner = await registerUser(world, 'a3rlo', 'A3 RL Owner');
    const rlUser = await registerUser(world, 'a3rlu', 'A3 RL User');
    const guild = await createGuild(world, rlOwner, 'A3 RL Guild');
    const patch = await api(world, `/api/guilds/${guild.id}`, {
      method: 'PATCH',
      token: rlOwner.token,
      body: { discoverable: true, description: `qa-a3-rl-${world.tag}` },
    });
    eq(patch.status, 200, 'make RL guild discoverable');
    for (let i = 1; i <= 10; i++) {
      const res = await api(world, `/api/discovery/guilds/${guild.id}/join`, {
        method: 'POST',
        token: rlUser.token,
        body: {},
      });
      eq(res.status, 200, `discovery join attempt ${i}`);
    }
    const limited = await api(world, `/api/discovery/guilds/${guild.id}/join`, {
      method: 'POST',
      token: rlUser.token,
      body: {},
    });
    eq(limited.status, 429, '11th discovery join');
    eq(limited.data?.error, 'Too many requests', 'discovery 429 body');
    const retry = Number(limited.headers?.['retry-after']);
    assert(Number.isFinite(retry) && retry >= 1, `discovery Retry-After ${limited.headers?.['retry-after']}`);
    return `10 discovery joins 200; 11th 429 with Retry-After ${retry}s`;
  });
}
