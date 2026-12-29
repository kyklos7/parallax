import express from 'express';
import {
  db,
  getGuildRow,
  getChannelRow,
  getRoles,
  getChannels,
  guildMemberIds,
  isMember,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, inviteCode, snowflake } from '../util.js';
import { guildDetail, channelPublic } from '../serialize.js';
import { broadcastChannel, broadcastGuild, sendToUser } from '../hub.js';
import { requireGuildMember } from '../helpers.js';
import { PERMS, canGuild, guildBasePermissions, requireGuildPerm } from '../perms.js';
import { DEFAULT_EVERYONE_PERMS, PERMS as P } from '../perms.js';
import { uploadAny, saveUploadedFile } from '../storage.js';
import { voiceStatesInChannel } from '../hub.js';

const router = express.Router();

function memberCount(guildId) {
  return db.prepare('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?').get(guildId).n;
}

function templatePublic(row, { withSnapshot = false } = {}) {
  if (!row) return null;
  const guild = getGuildRow(row.guild_id);
  const out = {
    code: row.code,
    guildId: row.guild_id,
    name: row.name,
    description: row.description || '',
    creatorId: row.creator_id,
    uses: row.uses,
    createdAt: row.created_at,
    guild: guild ? { id: guild.id, name: guild.name, icon: guild.icon || null } : null,
  };
  if (withSnapshot) {
    try {
      out.snapshot = JSON.parse(row.snapshot);
    } catch {
      out.snapshot = null;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Server templates
// ---------------------------------------------------------------------------

router.post('/api/guilds/:id/templates', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const body = req.body || {};
  const name = cleanText(body.name || `${guild.name} template`, { min: 2, max: 100, field: 'name' });
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
  const roles = getRoles(guild.id).filter((r) => r.id !== guild.id);
  const roleIndex = new Map(roles.map((r, i) => [r.id, i]));
  const channels = getChannels(guild.id).filter((c) => ![11, 12].includes(c.type));
  const channelIndex = new Map(channels.map((c, i) => [c.id, i]));
  const snapshot = {
    name: guild.name,
    icon: guild.icon || null,
    banner: guild.banner || null,
    description: guild.description || '',
    roles: roles.map((r) => ({
      name: r.name,
      permissions: r.permissions,
      color: r.color,
      hoist: !!r.hoist,
      mentionable: !!r.mentionable,
      position: r.position,
    })),
    channels: channels.map((c) => {
      const overwrites = db
        .prepare('SELECT * FROM channel_overwrites WHERE channel_id = ?')
        .all(c.id)
        .filter((o) => o.type === 'role' && (o.target_id === guild.id || roleIndex.has(o.target_id)))
        .map((o) => ({
          roleIndex: o.target_id === guild.id ? -1 : roleIndex.get(o.target_id),
          allow: o.allow,
          deny: o.deny,
        }));
      return {
        name: c.name,
        type: c.type,
        position: c.position,
        topic: c.topic || '',
        nsfw: !!c.nsfw,
        parentIndex: c.parent_id && channelIndex.has(c.parent_id) ? channelIndex.get(c.parent_id) : null,
        overwrites,
      };
    }),
  };
  const code = inviteCode();
  const now = Date.now();
  db.prepare(
    'INSERT INTO guild_templates (code, guild_id, name, description, creator_id, snapshot, uses, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
  ).run(code, guild.id, name, description, req.user.id, JSON.stringify(snapshot), now);
  const row = db.prepare('SELECT * FROM guild_templates WHERE code = ?').get(code);
  res.status(201).json({ ...templatePublic(row), rolesCount: snapshot.roles.length, channelsCount: snapshot.channels.length });
});

router.get('/api/guilds/:id/templates', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (!canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD)) throw httpError(403, 'Missing Permissions');
  const rows = db.prepare('SELECT * FROM guild_templates WHERE guild_id = ? ORDER BY created_at DESC').all(guild.id);
  res.json(rows.map((r) => templatePublic(r)));
});

router.get('/api/templates/:code', (req, res) => {
  const row = db.prepare('SELECT * FROM guild_templates WHERE code = ?').get(req.params.code);
  if (!row) throw httpError(404, 'Unknown Template');
  res.json(templatePublic(row, { withSnapshot: true }));
});

router.delete('/api/templates/:code', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM guild_templates WHERE code = ?').get(req.params.code);
  if (!row) throw httpError(404, 'Unknown Template');
  const allowed = row.creator_id === req.user.id || (isMember(row.guild_id, req.user.id) && canGuild(row.guild_id, req.user.id, PERMS.MANAGE_GUILD));
  if (!allowed) throw httpError(403, 'Missing Permissions');
  db.prepare('DELETE FROM guild_templates WHERE code = ?').run(row.code);
  res.status(204).end();
});

router.post('/api/templates/:code', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM guild_templates WHERE code = ?').get(req.params.code);
  if (!row) throw httpError(404, 'Unknown Template');
  let snapshot;
  try {
    snapshot = JSON.parse(row.snapshot);
  } catch {
    throw httpError(400, 'Template snapshot is invalid');
  }
  const body = req.body || {};
  const guildName = cleanText(body.name || snapshot.name || 'New Server', { min: 2, max: 100, field: 'name' });
  const guildId = snowflake();
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare(
      'INSERT INTO guilds (id, name, icon, description, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(guildId, guildName, snapshot.icon || null, snapshot.description || '', req.user.id, now);
    db.prepare(
      `INSERT INTO roles (id, guild_id, name, permissions, color, hoist, mentionable, position, managed, created_at)
       VALUES (?, ?, '@everyone', ?, 0, 0, 0, 0, 0, ?)`
    ).run(guildId, guildId, (DEFAULT_EVERYONE_PERMS | 0n).toString(), now);
    db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at, join_method) VALUES (?, ?, NULL, ?, ?)').run(
      guildId,
      req.user.id,
      now,
      'Server Owner'
    );
    const roleIdByIndex = new Map();
    for (let i = 0; i < (snapshot.roles || []).length; i++) {
      const r = snapshot.roles[i];
      const rid = snowflake();
      roleIdByIndex.set(i, rid);
      db.prepare(
        `INSERT INTO roles (id, guild_id, name, permissions, color, hoist, mentionable, position, managed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        rid,
        guildId,
        String(r.name || `Role ${i + 1}`).slice(0, 100),
        String(r.permissions || '0'),
        Number(r.color) || 0,
        r.hoist ? 1 : 0,
        r.mentionable ? 1 : 0,
        Number(r.position) || i + 1,
        now
      );
    }
    const channelRows = snapshot.channels || [];
    const channelIdByIndex = new Map();
    for (let i = 0; i < channelRows.length; i++) channelIdByIndex.set(i, snowflake());
    for (let i = 0; i < channelRows.length; i++) {
      const c = channelRows[i];
      const cid = channelIdByIndex.get(i);
      const parentId = c.parentIndex !== null && c.parentIndex !== undefined ? channelIdByIndex.get(c.parentIndex) || null : null;
      db.prepare(
        `INSERT INTO channels (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      ).run(cid, guildId, String(c.name || 'channel').slice(0, 100), Number(c.type) || 0, Number(c.position) || i, c.topic || '', c.nsfw ? 1 : 0, parentId, now);
      for (const ow of c.overwrites || []) {
        const targetId = ow.roleIndex === -1 ? guildId : roleIdByIndex.get(ow.roleIndex);
        if (!targetId) continue;
        db.prepare(
          'INSERT OR REPLACE INTO channel_overwrites (channel_id, target_id, type, allow, deny) VALUES (?, ?, ?, ?, ?)'
        ).run(cid, targetId, 'role', String(ow.allow || '0'), String(ow.deny || '0'));
      }
    }
    // ensure at least one text channel
    if (!channelRows.length) {
      db.prepare(
        'INSERT INTO channels (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at) VALUES (?, ?, ?, 0, 0, ?, 0, NULL, NULL, NULL, ?)'
      ).run(snowflake(), guildId, 'general', '', now);
    }
    db.prepare('UPDATE guild_templates SET uses = uses + 1 WHERE code = ?').run(row.code);
  });
  create();
  const detail = guildDetail(guildId, req.user.id);
  sendToUser(req.user.id, { type: 'GUILD_CREATE', data: detail });
  res.status(201).json(detail);
});

// ---------------------------------------------------------------------------
// Discovery + vanity
// ---------------------------------------------------------------------------

function discoveryCard(guild) {
  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon || null,
    banner: guild.banner || null,
    description: guild.description || '',
    memberCount: memberCount(guild.id),
    onlineCount: 0,
    tags: safeTags(guild.tags),
    category: guild.category || null,
    createdAt: guild.created_at,
  };
}

function safeTags(raw) {
  try {
    const t = JSON.parse(raw || '[]');
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
}

function anonCanView(guildId, channel) {
  const everyone = db.prepare('SELECT permissions FROM roles WHERE id = ? AND guild_id = ?').get(guildId, guildId);
  let perms = BigInt(everyone ? everyone.permissions || '0' : '0');
  const ow = db
    .prepare("SELECT allow, deny FROM channel_overwrites WHERE channel_id = ? AND type = 'role' AND target_id = ?")
    .get(channel.id, guildId);
  if (ow) perms = (perms & ~BigInt(ow.deny || '0')) | BigInt(ow.allow || '0');
  return (perms & (1n << 10n)) !== 0n; // VIEW_CHANNEL
}

function previewChannels(guildId) {
  return db
    .prepare('SELECT * FROM channels WHERE guild_id = ? AND type IN (0, 2, 5, 13, 15, 16) ORDER BY position ASC')
    .all(guildId)
    .filter((c) => anonCanView(guildId, c))
    .map((c) => ({ id: c.id, name: c.name, type: c.type, position: c.position }));
}

router.get('/api/discovery/guilds', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '24'), 10) || 24));
  const offset = Math.min(5000, Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0));
  let rows = db.prepare('SELECT * FROM guilds WHERE discovery = 1 ORDER BY created_at DESC').all();
  if (q) rows = rows.filter((g) => g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q));
  if (tag) rows = rows.filter((g) => safeTags(g.tags).some((t) => String(t).toLowerCase() === tag));
  if (category) rows = rows.filter((g) => (g.category || '').toLowerCase() === category);
  const total = rows.length;
  res.json({ total, guilds: rows.slice(offset, offset + limit).map(discoveryCard) });
});

router.get('/api/discovery/guilds/:id', (req, res) => {
  const guild = getGuildRow(req.params.id);
  if (!guild || !guild.discovery) throw httpError(404, 'Unknown Guild');
  res.json({ ...discoveryCard(guild), channels: previewChannels(guild.id) });
});

router.get('/api/vanity/:code', (req, res) => {
  const guild = db.prepare('SELECT * FROM guilds WHERE vanity_code = ?').get(String(req.params.code).toLowerCase());
  if (!guild) throw httpError(404, 'Unknown Vanity URL');
  res.json({ ...discoveryCard(guild), discovery: !!guild.discovery, channels: previewChannels(guild.id) });
});

// ---------------------------------------------------------------------------
// Soundboard
// ---------------------------------------------------------------------------

function soundPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    url: row.url,
    volume: row.volume,
    relatedEmoji: row.related_emoji || null,
    uploaderId: row.uploader_id,
    createdAt: row.created_at,
  };
}

router.get('/api/guilds/:id/soundboard', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const rows = db.prepare('SELECT * FROM soundboard_sounds WHERE guild_id = ? ORDER BY created_at ASC').all(req.params.id);
  res.json(rows.map(soundPublic));
});

router.post('/api/guilds/:id/soundboard', authRequired, uploadAny.single('file'), (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (!(guildBasePermissions(guild.id, req.user.id) & P.SPEAK)) throw httpError(403, 'Missing Permissions');
  const body = req.body || {};
  const name = cleanText(body.name, { min: 1, max: 32, field: 'name' });
  const relatedEmoji = typeof body.relatedEmoji === 'string' ? body.relatedEmoji.trim().slice(0, 64) || null : null;
  let volume = body.volume === undefined ? 100 : Number(body.volume);
  if (!Number.isFinite(volume) || volume < 0 || volume > 200) throw httpError(400, 'volume must be 0-200');
  let url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().slice(0, 512) : null;
  if (req.file) {
    const saved = saveUploadedFile(req.file, { audioOnly: true });
    url = `/uploads/${saved.storedName}`;
  }
  if (url && !/^\/uploads\/[A-Za-z0-9._-]+\.(mp3|ogg|wav|webm|mp4)$/.test(url)) {
    throw httpError(400, 'Sound URL must be an uploaded audio file');
  }
  if (!url) throw httpError(400, 'Sound file is required');
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO soundboard_sounds (id, guild_id, name, url, volume, uploader_id, created_at, related_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, guild.id, name, url, Math.trunc(volume), req.user.id, now, relatedEmoji);
  res.status(201).json(soundPublic(db.prepare('SELECT * FROM soundboard_sounds WHERE id = ?').get(id)));
});

router.patch('/api/guilds/:id/soundboard/:soundId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM soundboard_sounds WHERE id = ? AND guild_id = ?').get(req.params.soundId, guild.id);
  if (!row) throw httpError(404, 'Unknown Sound');
  const allowed = row.uploader_id === req.user.id || canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  if (!allowed) throw httpError(403, 'Missing Permissions');
  const body = req.body || {};
  const name = body.name === undefined ? row.name : cleanText(body.name, { min: 1, max: 32, field: 'name' });
  let volume = body.volume === undefined ? row.volume : Number(body.volume);
  if (!Number.isFinite(volume) || volume < 0 || volume > 200) throw httpError(400, 'volume must be 0-200');
  const relatedEmoji = body.relatedEmoji === undefined ? row.related_emoji : typeof body.relatedEmoji === 'string' ? body.relatedEmoji.trim().slice(0, 64) || null : null;
  db.prepare('UPDATE soundboard_sounds SET name = ?, volume = ?, related_emoji = ? WHERE id = ?').run(name, Math.trunc(volume), relatedEmoji, row.id);
  res.json(soundPublic(db.prepare('SELECT * FROM soundboard_sounds WHERE id = ?').get(row.id)));
});

router.delete('/api/guilds/:id/soundboard/:soundId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM soundboard_sounds WHERE id = ? AND guild_id = ?').get(req.params.soundId, guild.id);
  if (!row) throw httpError(404, 'Unknown Sound');
  const allowed = row.uploader_id === req.user.id || canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  if (!allowed) throw httpError(403, 'Missing Permissions');
  db.prepare('DELETE FROM soundboard_sounds WHERE id = ?').run(row.id);
  res.status(204).end();
});

export default router;
