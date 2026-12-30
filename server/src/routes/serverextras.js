import express from 'express';
import { db, getChannelRow, getGuildRow, getMessageRow, getUserRow, guildMemberIds, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { userWithLivePresence } from '../serialize.js';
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
// Server rules (stored on the guild row; acceptance in guild_rule_acceptances)
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/rules', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const g = getGuildRow(req.params.id);
  let items = [];
  try {
    items = JSON.parse((g && g.rules) || '[]');
  } catch {
    items = [];
  }
  const accepted = !!db
    .prepare('SELECT 1 AS ok FROM guild_rule_acceptances WHERE guild_id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  res.json({ enabled: !!(g && g.rules_enabled), items: Array.isArray(items) ? items : [], accepted });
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
