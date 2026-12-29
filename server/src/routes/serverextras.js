import express from 'express';
import { db, getChannelRow, getGuildRow, getMessageRow, getUserRow, isMember, guildMemberIds, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { memberPublicById, userWithLivePresence } from '../serialize.js';
import { broadcastGuild, broadcastMessageEvent } from '../hub.js';
import { insertSystemMessage, resolveSystemChannel, usernameOf } from '../system.js';
import { requireGuildMember } from '../helpers.js';
import { PERMS, canChannel, requireGuildPerm } from '../perms.js';
import { enforceRateLimit } from '../ratelimit.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Boosts: retired. Boosting is gone from the product and every perk it used to
// gate is now on for all servers, so the endpoints are kept as harmless stubs
// so old clients do not 404 (the UI no longer calls them).
// ---------------------------------------------------------------------------

const UNLIMITED_PERKS = {
  emojiLimit: null,
  stickerLimit: null,
  soundboardLimit: null,
  uploadLimitMb: null,
  audioQualityKbps: null,
  unlimited: true,
};

router.get('/api/guilds/:id/boosts', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json({
    guildId: req.params.id,
    count: 0,
    level: 0,
    nextLevelAt: null,
    boosts: [],
    perks: UNLIMITED_PERKS,
    retired: true,
  });
});

router.post('/api/guilds/:id/boosts', authRequired, () => {
  throw httpError(410, 'Server boosting has been retired');
});

router.delete('/api/guilds/:id/boosts', authRequired, () => {
  throw httpError(410, 'Server boosting has been retired');
});

// ---------------------------------------------------------------------------
// Server insights
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/insights', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.VIEW_GUILD_INSIGHTS);
  const members = [...guildMemberIds(guild.id)];
  const online = members.filter((uid) => {
    const row = db.prepare('SELECT presence FROM users WHERE id = ?').get(uid);
    return row && ['online', 'idle', 'dnd'].includes(row.presence);
  }).length;
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const messagesTotal = db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.guild_id = ?`
    )
    .get(guild.id).n;
  const messagesWeek = db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.guild_id = ? AND m.created_at >= ?`
    )
    .get(guild.id, weekAgo).n;
  const joinsWeek = db
    .prepare('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ? AND joined_at >= ?')
    .get(guild.id, weekAgo).n;
  const activeChannels = db
    .prepare(
      `SELECT c.id AS channel_id, c.name, COUNT(m.id) AS count FROM channels c
       LEFT JOIN messages m ON m.channel_id = c.id AND m.created_at >= ?
       WHERE c.guild_id = ? AND c.type IN (0, 5, 11, 15) GROUP BY c.id ORDER BY count DESC LIMIT 10`
    )
    .all(weekAgo, guild.id)
    .map((r) => ({ channelId: r.channel_id, name: r.name, count: r.count }));
  res.json({
    guildId: guild.id,
    memberCount: members.length,
    onlineCount: online,
    messagesTotal,
    messagesLast7Days: messagesWeek,
    joinsLast7Days: joinsWeek,
    activeChannels,
    createdAt: guild.created_at,
  });
});

// ---------------------------------------------------------------------------
// Onboarding / welcome screen / membership screening
// ---------------------------------------------------------------------------

function onboardingRow(guildId) {
  return db.prepare('SELECT * FROM guild_onboarding WHERE guild_id = ?').get(guildId);
}

function onboardingPublic(guildId) {
  const row = onboardingRow(guildId);
  const parse = (v, d) => {
    try {
      const x = JSON.parse(v || 'null');
      return x === null ? d : x;
    } catch {
      return d;
    }
  };
  return {
    guildId,
    enabled: !!(row && row.enabled),
    mode: (row && row.mode) || 'onboarding',
    defaultChannels: parse(row?.default_channels, []),
    prompts: parse(row?.prompts, []),
    welcome: {
      enabled: !!(row && row.welcome_enabled),
      description: (row && row.welcome_description) || '',
      channels: parse(row?.welcome_channels, []),
    },
    rules: {
      enabled: !!(row && row.rules_enabled),
      items: parse(row?.rules, []),
      channelId: (row && row.rules_channel_id) || null,
    },
    updatesChannelId: (row && row.updates_channel_id) || null,
  };
}

function validateChannelList(guildId, list, field) {
  if (!Array.isArray(list)) throw httpError(400, `${field} must be an array`);
  return list.map((c) => {
    const id = typeof c === 'string' ? c : c && (c.channelId || c.id);
    const ch = getChannelRow(String(id || ''));
    if (!ch || ch.guild_id !== guildId) throw httpError(400, `Invalid channel in ${field}`);
    const out = { channelId: ch.id };
    if (c && typeof c === 'object') {
      if (typeof c.description === 'string') out.description = c.description.slice(0, 200);
      if (typeof c.emoji === 'string') out.emoji = c.emoji.slice(0, 32);
    }
    return out;
  });
}

router.get('/api/guilds/:id/onboarding', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(onboardingPublic(req.params.id));
});

router.patch('/api/guilds/:id/onboarding', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const body = req.body || {};
  const cur = onboardingPublic(guild.id);
  let enabled = cur.enabled;
  let mode = cur.mode;
  let defaultChannels = cur.defaultChannels;
  let prompts = cur.prompts;
  let welcome = { ...cur.welcome };
  let rules = { ...cur.rules };
  if (Object.prototype.hasOwnProperty.call(body, 'enabled')) enabled = !!body.enabled;
  if (Object.prototype.hasOwnProperty.call(body, 'mode')) {
    if (!['onboarding', 'default'].includes(body.mode)) throw httpError(400, 'mode must be onboarding or default');
    mode = body.mode;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'defaultChannels')) {
    defaultChannels = validateChannelList(guild.id, body.defaultChannels, 'defaultChannels');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'prompts')) {
    if (!Array.isArray(body.prompts)) throw httpError(400, 'prompts must be an array');
    prompts = body.prompts.slice(0, 5).map((p, i) => {
      if (!p || typeof p !== 'object') throw httpError(400, `prompts[${i}] must be an object`);
      const title = cleanText(p.title || `Prompt ${i + 1}`, { min: 1, max: 100, field: 'prompt.title' });
      const options = Array.isArray(p.options) ? p.options.slice(0, 15).map((o) => ({
        label: String((o && o.label) || '').slice(0, 50),
        description: String((o && o.description) || '').slice(0, 100),
        channelIds: Array.isArray(o && o.channelIds) ? o.channelIds.map(String).filter((cid) => {
          const ch = getChannelRow(cid);
          return ch && ch.guild_id === guild.id;
        }) : [],
        roleIds: Array.isArray(o && o.roleIds) ? o.roleIds.map(String) : [],
      })) : [];
      return { title, description: String(p.description || '').slice(0, 200), required: !!p.required, singleSelect: p.singleSelect !== false, options };
    });
  }
  if (body.welcome && typeof body.welcome === 'object') {
    if (Object.prototype.hasOwnProperty.call(body.welcome, 'enabled')) welcome.enabled = !!body.welcome.enabled;
    if (Object.prototype.hasOwnProperty.call(body.welcome, 'description')) welcome.description = String(body.welcome.description || '').slice(0, 300);
    if (Object.prototype.hasOwnProperty.call(body.welcome, 'channels')) {
      welcome.channels = validateChannelList(guild.id, body.welcome.channels, 'welcome.channels');
    }
  }
  let rulesChannelId = (onboardingRow(guild.id) && onboardingRow(guild.id).rules_channel_id) || null;
  let updatesChannelId = (onboardingRow(guild.id) && onboardingRow(guild.id).updates_channel_id) || null;
  const channelRef = (val, field) => {
    if (val === null || val === '' || val === undefined) return null;
    const ch = getChannelRow(String(val));
    if (!ch || ch.guild_id !== guild.id) throw httpError(400, `Invalid channel in ${field}`);
    return ch.id;
  };
  if (Object.prototype.hasOwnProperty.call(body, 'rulesChannelId')) {
    rulesChannelId = channelRef(body.rulesChannelId, 'rulesChannelId');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'updatesChannelId')) {
    updatesChannelId = channelRef(body.updatesChannelId, 'updatesChannelId');
  }
  if (body.rules && typeof body.rules === 'object') {
    if (Object.prototype.hasOwnProperty.call(body.rules, 'enabled')) rules.enabled = !!body.rules.enabled;
    if (Object.prototype.hasOwnProperty.call(body.rules, 'channelId')) {
      rulesChannelId = channelRef(body.rules.channelId, 'rules.channelId');
    }
    if (Object.prototype.hasOwnProperty.call(body.rules, 'items')) {
      if (!Array.isArray(body.rules.items)) throw httpError(400, 'rules.items must be an array');
      rules.items = body.rules.items.slice(0, 30).map((r) => String(r).trim().slice(0, 500)).filter(Boolean);
    }
  }
  db.prepare(
    `INSERT INTO guild_onboarding (guild_id, enabled, mode, default_channels, prompts, welcome_enabled, welcome_description,
       welcome_channels, rules_enabled, rules, rules_channel_id, updates_channel_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET enabled = excluded.enabled, mode = excluded.mode,
       default_channels = excluded.default_channels, prompts = excluded.prompts,
       welcome_enabled = excluded.welcome_enabled, welcome_description = excluded.welcome_description,
       welcome_channels = excluded.welcome_channels, rules_enabled = excluded.rules_enabled,
       rules = excluded.rules, rules_channel_id = excluded.rules_channel_id,
       updates_channel_id = excluded.updates_channel_id, updated_at = excluded.updated_at`
  ).run(
    guild.id,
    enabled ? 1 : 0,
    mode,
    JSON.stringify(defaultChannels),
    JSON.stringify(prompts),
    welcome.enabled ? 1 : 0,
    welcome.description,
    JSON.stringify(welcome.channels),
    rules.enabled ? 1 : 0,
    JSON.stringify(rules.items),
    rulesChannelId,
    updatesChannelId,
    Date.now()
  );
  res.json(onboardingPublic(guild.id));
});

// Community setup: "Update default settings" — apply community-safe defaults.
// Mirrors the reference wizard's step: default members' server notifications to
// Mentions Only and strip risky permissions from @everyone, returning the
// resulting state so the wizard can show what was disabled.
const RISKY_EVERYONE_BITS = [
  ['Administrator', 3],
  ['Manage Server', 5],
  ['Manage Channels', 4],
  ['Manage Roles', 28],
  ['Kick Members', 1],
  ['Ban Members', 2],
  ['Manage Messages', 13],
  ['Mention @everyone', 17],
  ['Create Emoji', 30],
  ['Create Events', 49],
];

router.get('/api/guilds/:id/community-defaults', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const everyone = getGuildRow(guild.id);
  const role = db.prepare('SELECT * FROM roles WHERE guild_id = ? AND id = ?').get(guild.id, guild.id);
  res.json({
    notifications: 'mentions',
    riskyDisabled: RISKY_EVERYONE_BITS.map(([label]) => label),
    currentlyDisabled: ['Administrator', 'Ban Members', 'Manage Channels', 'Manage Messages', 'Manage Events', 'Manage Official Messages', 'Kick Members', 'Manage Server', 'Manage Roles', 'Manage Emoji', 'Moderate Members'],
    everyoneRoleId: role ? role.id : guild.id,
    canApply: !!everyone,
  });
});

router.post('/api/guilds/:id/community-defaults', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const role = db.prepare('SELECT * FROM roles WHERE guild_id = ? AND id = ?').get(guild.id, guild.id);
  const body = req.body || {};
  const disabled = [];
  if (role) {
    let bits = BigInt(role.permissions || '0');
    const before = bits.toString();
    for (const [label, bitIndex] of RISKY_EVERYONE_BITS) {
      if (body.notificationsOnly && bitIndex === 30) {
        /* still stripped when fixPermissions is on */
      }
      const mask = 1n << BigInt(bitIndex);
      if (bits & mask) {
        bits &= ~mask;
        disabled.push(label);
      }
    }
    if (bits.toString() !== before) {
      db.prepare('UPDATE roles SET permissions = ? WHERE id = ?').run(bits.toString(), role.id);
      broadcastGuild(guild.id, { type: 'GUILD_ROLE_UPDATE', guildId: guild.id, roleId: role.id });
    }
  }
  if (body.notificationsOnly) {
    const now = Date.now();
    const ins = db.prepare(
      `INSERT INTO notification_settings (user_id, scope_type, scope_id, level, updated_at)
       VALUES (?, 'guild', ?, 'mentions', ?)
       ON CONFLICT(user_id, scope_type, scope_id) DO UPDATE SET level = 'mentions', updated_at = excluded.updated_at`
    );
    for (const uid of guildMemberIds(guild.id)) ins.run(uid, guild.id, now);
  }
  res.json({
    notifications: body.notificationsOnly ? 'mentions' : 'unchanged',
    disabled: [...new Set(disabled)],
  });
});

router.get('/api/guilds/:id/welcome-screen', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(onboardingPublic(req.params.id).welcome);
});

router.get('/api/guilds/:id/rules', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const o = onboardingPublic(req.params.id);
  const accepted = !!db
    .prepare('SELECT 1 AS ok FROM guild_rule_acceptances WHERE guild_id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  res.json({ enabled: o.rules.enabled, items: o.rules.items, accepted });
});

router.post('/api/guilds/:id/rules/accept', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  db.prepare(
    'INSERT OR IGNORE INTO guild_rule_acceptances (guild_id, user_id, accepted_at) VALUES (?, ?, ?)'
  ).run(req.params.id, req.user.id, Date.now());
  res.json({ accepted: true });
});

// ---------------------------------------------------------------------------
// Reports / flags
// ---------------------------------------------------------------------------

function reportPublic(row) {
  return {
    id: row.id,
    reporterId: row.reporter_id,
    targetType: row.target_type,
    targetId: row.target_id,
    guildId: row.guild_id || null,
    reason: row.reason || null,
    details: row.details || null,
    status: row.status,
    createdAt: row.created_at,
  };
}

router.post('/api/reports', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'report', 20, 60000)) return;
  const body = req.body || {};
  const targetType = String(body.targetType || '');
  if (!['user', 'message', 'guild'].includes(targetType)) {
    throw httpError(400, 'targetType must be user, message or guild');
  }
  const targetId = String(body.targetId || '');
  if (!targetId) throw httpError(400, 'targetId is required');
  if (targetType === 'user' && !getUserRow(targetId)) throw httpError(404, 'Unknown User');
  if (targetType === 'message' && !getMessageRow(targetId)) throw httpError(404, 'Unknown Message');
  if (targetType === 'guild' && !getGuildRow(targetId)) throw httpError(404, 'Unknown Guild');
  const reason = String(body.reason || 'other').slice(0, 100);
  const details = typeof body.details === 'string' ? body.details.slice(0, 1000) : '';
  const guildId = body.guildId ? String(body.guildId) : null;
  const id = snowflake();
  db.prepare(
    'INSERT INTO reports (id, reporter_id, target_type, target_id, guild_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, req.user.id, targetType, targetId, guildId, reason, details, 'open', Date.now());
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  res.status(201).json(reportPublic(row));
});

router.get('/api/reports/mine', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM reports WHERE reporter_id = ? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  res.json(rows.map(reportPublic));
});

// ---------------------------------------------------------------------------
// Server themes
// ---------------------------------------------------------------------------

function themePublic(guildId) {
  const row = db.prepare('SELECT * FROM guild_themes WHERE guild_id = ?').get(guildId);
  return { guildId, accent: (row && row.accent) || null, gradient: (row && row.gradient) || null, updatedAt: (row && row.updated_at) || null };
}

router.get('/api/guilds/:id/theme', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(themePublic(req.params.id));
});

router.patch('/api/guilds/:id/theme', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const body = req.body || {};
  const cur = themePublic(guild.id);
  let accent = cur.accent;
  let gradient = cur.gradient;
  if (Object.prototype.hasOwnProperty.call(body, 'accent')) {
    accent = body.accent === null ? null : String(body.accent).trim();
    if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) throw httpError(400, 'accent must be a hex color');
    if (accent) accent = accent.toUpperCase();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'gradient')) {
    gradient = body.gradient === null ? null : String(body.gradient).trim().slice(0, 200);
  }
  db.prepare(
    `INSERT INTO guild_themes (guild_id, accent, gradient, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET accent = excluded.accent, gradient = excluded.gradient, updated_at = excluded.updated_at`
  ).run(guild.id, accent, gradient, Date.now());
  const payload = themePublic(guild.id);
  broadcastGuild(guild.id, { type: 'GUILD_THEME_UPDATE', data: payload });
  res.json(payload);
});

// ---------------------------------------------------------------------------
// Per-server member profiles (A20)
// ---------------------------------------------------------------------------

function memberProfilePublic(guildId, userId) {
  if (!isMember(guildId, userId)) throw httpError(404, 'Unknown Member');
  const row = db.prepare('SELECT * FROM guild_member_profiles WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  return {
    guildId,
    userId,
    avatar: (row && row.avatar) || null,
    banner: (row && row.banner) || null,
    bio: (row && row.bio) || '',
  };
}

router.get('/api/guilds/:id/members/:userId/profile', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(memberProfilePublic(req.params.id, req.params.userId));
});

router.patch('/api/guilds/:id/members/:userId/profile', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (req.params.userId !== req.user.id) requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_NICKNAMES);
  if (!isMember(guild.id, req.params.userId)) throw httpError(404, 'Unknown Member');
  const cur = memberProfilePublic(guild.id, req.params.userId);
  const body = req.body || {};
  const avatar = Object.prototype.hasOwnProperty.call(body, 'avatar')
    ? (typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim().slice(0, 512) : null)
    : cur.avatar;
  const banner = Object.prototype.hasOwnProperty.call(body, 'banner')
    ? (typeof body.banner === 'string' && body.banner.trim() ? body.banner.trim().slice(0, 512) : null)
    : cur.banner;
  const bio = Object.prototype.hasOwnProperty.call(body, 'bio') ? String(body.bio || '').trim().slice(0, 190) : cur.bio;
  db.prepare(
    `INSERT INTO guild_member_profiles (guild_id, user_id, avatar, banner, bio) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, user_id) DO UPDATE SET avatar = excluded.avatar, banner = excluded.banner, bio = excluded.bio`
  ).run(guild.id, req.params.userId, avatar, banner, bio);
  const payload = memberProfilePublic(guild.id, req.params.userId);
  const member = memberPublicById(guild.id, req.params.userId);
  if (member) broadcastGuild(guild.id, { type: 'GUILD_MEMBER_UPDATE', data: { guildId: guild.id, member } });
  res.json(payload);
});

// ---------------------------------------------------------------------------
// Badges (cosmetic, free)
// ---------------------------------------------------------------------------

const BADGE_CATALOG = [
  { id: 'early_supporter', name: 'Early Supporter', description: 'Joined during the launch window', icon: '🌟' },
  { id: 'bug_hunter', name: 'Bug Hunter', description: 'Reported a real bug', icon: '🐛' },
  { id: 'developer', name: 'Developer', description: 'Built an app or bot', icon: '🛠️' },
  { id: 'artist', name: 'Artist', description: 'Contributed artwork', icon: '🎨' },
  { id: 'helper', name: 'Helper', description: 'Helped the community', icon: '🤝' },
];

router.get('/api/badges', (req, res) => {
  res.json(BADGE_CATALOG);
});

router.get('/api/users/@me/badges', authRequired, (req, res) => {
  const rows = db.prepare('SELECT badge_id, granted_at FROM user_badges WHERE user_id = ?').all(req.user.id);
  res.json(rows.map((r) => ({ ...BADGE_CATALOG.find((b) => b.id === r.badge_id), id: r.badge_id, grantedAt: r.granted_at })));
});

router.get('/api/users/:id/badges', authRequired, (req, res) => {
  const rows = db.prepare('SELECT badge_id, granted_at FROM user_badges WHERE user_id = ?').all(req.params.id);
  res.json(rows.map((r) => ({ ...BADGE_CATALOG.find((b) => b.id === r.badge_id), id: r.badge_id, grantedAt: r.granted_at })));
});

router.put('/api/users/@me/badges/:badgeId', authRequired, (req, res) => {
  if (!BADGE_CATALOG.some((b) => b.id === req.params.badgeId)) throw httpError(404, 'Unknown Badge');
  const count = db.prepare('SELECT COUNT(*) AS n FROM user_badges WHERE user_id = ?').get(req.user.id).n;
  const existing = db
    .prepare('SELECT 1 AS ok FROM user_badges WHERE user_id = ? AND badge_id = ?')
    .get(req.user.id, req.params.badgeId);
  db.prepare('INSERT OR IGNORE INTO user_badges (user_id, badge_id, granted_at) VALUES (?, ?, ?)').run(
    req.user.id,
    req.params.badgeId,
    Date.now()
  );
  res.json({ badges: db.prepare('SELECT badge_id FROM user_badges WHERE user_id = ?').all(req.user.id).map((r) => r.badge_id) });
});

router.delete('/api/users/@me/badges/:badgeId', authRequired, (req, res) => {
  db.prepare('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?').run(req.user.id, req.params.badgeId);
  res.status(204).end();
});

export default router;
