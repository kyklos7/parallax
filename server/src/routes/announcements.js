import express from 'express';
import {
  db,
  getChannelRow,
  getMessageRow,
  getGuildRow,
  getUserRow,
  isMember,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { httpError, snowflake } from '../util.js';
import { messagePublic } from '../serialize.js';
import { broadcastChannel, broadcastGuild, broadcastMessageEvent } from '../hub.js';
import { requireChannelAccess, requireChannelPerm, requireGuildMember } from '../helpers.js';
import { PERMS, canChannel, canGuild, guildBasePermissions, requireGuildPerm } from '../perms.js';
import { getChannelOr404 } from '../helpers.js';
import { enforceRateLimit } from '../ratelimit.js';

const router = express.Router();

function followerPublic(row) {
  if (!row) return null;
  const targetChannel = getChannelRow(row.target_channel_id);
  const targetGuild = getGuildRow(row.target_guild_id);
  return {
    id: row.id,
    channelId: row.source_channel_id,
    targetChannelId: row.target_channel_id,
    guildId: row.guild_id,
    targetGuildId: row.target_guild_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    targetChannel: targetChannel ? { id: targetChannel.id, name: targetChannel.name, type: targetChannel.type } : null,
    targetGuild: targetGuild ? { id: targetGuild.id, name: targetGuild.name, icon: targetGuild.icon || null } : null,
  };
}

function canManageTarget(userId, target) {
  if (!target.guild_id) return true;
  if (!isMember(target.guild_id, userId)) return false;
  return canChannel(target, userId, PERMS.MANAGE_WEBHOOKS) || canChannel(target, userId, PERMS.MANAGE_CHANNELS);
}

// ---------------------------------------------------------------------------
// Channel followers (announcement channels -> target channel)
// ---------------------------------------------------------------------------

router.post('/api/guilds/:gid/follow/:channelId', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'follow', 30, 60000)) return;
  const guild = requireGuildMember(req.params.gid, req.user.id);
  const source = getChannelOr404(req.params.channelId);
  if (source.guild_id !== guild.id) throw httpError(404, 'Unknown Channel');
  if (source.type !== 5) throw httpError(400, 'Only announcement channels can be followed');
  // Viewers-only: cannot follow (or add followers for) a channel you cannot see.
  requireChannelPerm(source, req.user.id, PERMS.VIEW_CHANNEL, 'Missing Access');
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const targetId = String((req.body || {}).targetChannelId || '');
  if (!targetId) throw httpError(400, 'targetChannelId is required');
  if (targetId === source.id) throw httpError(400, 'Cannot follow a channel to itself');
  const target = getChannelRow(targetId);
  if (!target) throw httpError(404, 'Unknown target channel');
  if (![0, 5].includes(target.type)) throw httpError(400, 'Target must be a text or announcement channel');
  if (!canManageTarget(req.user.id, target)) throw httpError(403, 'Missing Permissions in target channel');
  const existing = db
    .prepare('SELECT * FROM channel_followers WHERE source_channel_id = ? AND target_channel_id = ?')
    .get(source.id, target.id);
  if (existing) throw httpError(409, 'Channel is already following this target');
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO channel_followers (id, source_channel_id, target_channel_id, guild_id, target_guild_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, source.id, target.id, guild.id, target.guild_id || guild.id, req.user.id, now);
  const row = db.prepare('SELECT * FROM channel_followers WHERE id = ?').get(id);
  const payload = followerPublic(row);
  writeAudit(guild.id, req.user.id, 'FOLLOWER_ADD', source.id, 'channel', { targetChannelId: target.id, targetGuildId: target.guild_id });
  broadcastGuild(guild.id, { type: 'CHANNEL_FOLLOW_ADD', data: payload });
  if (target.guild_id && target.guild_id !== guild.id) {
    broadcastGuild(target.guild_id, { type: 'CHANNEL_FOLLOW_ADD', data: payload });
  }
  res.status(201).json(payload);
});

router.get('/api/channels/:id/followers', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (!channel.guild_id) throw httpError(400, 'Not a server channel');
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_MESSAGES, 'Missing Permissions');
  const rows = db
    .prepare('SELECT * FROM channel_followers WHERE source_channel_id = ? ORDER BY created_at ASC')
    .all(channel.id);
  res.json(rows.map(followerPublic));
});

function removeFollower(req, res, filter) {
  const row = db.prepare('SELECT * FROM channel_followers WHERE id = ?').get(filter.id);
  if (!row) throw httpError(404, 'Unknown Follower');
  const source = getChannelRow(row.source_channel_id);
  const target = getChannelRow(row.target_channel_id);
  if (!source) throw httpError(404, 'Unknown Channel');
  const srcView = isMember(row.guild_id, req.user.id) && canChannel(source, req.user.id, PERMS.VIEW_CHANNEL);
  if (!srcView || !canGuild(row.guild_id, req.user.id, PERMS.MANAGE_GUILD)) {
    if (!target || !canManageTarget(req.user.id, target)) throw httpError(403, 'Missing Permissions');
  }
  db.prepare('DELETE FROM channel_followers WHERE id = ?').run(row.id);
  writeAudit(row.guild_id, req.user.id, 'FOLLOWER_REMOVE', row.source_channel_id, 'channel', {
    targetChannelId: row.target_channel_id,
    targetGuildId: row.target_guild_id,
  });
  const payload = { sourceChannelId: row.source_channel_id, targetChannelId: row.target_channel_id, guildId: row.guild_id };
  broadcastGuild(row.guild_id, { type: 'CHANNEL_FOLLOW_REMOVE', data: payload });
  if (row.target_guild_id && row.target_guild_id !== row.guild_id) {
    broadcastGuild(row.target_guild_id, { type: 'CHANNEL_FOLLOW_REMOVE', data: payload });
  }
  res.status(204).end();
}

router.delete('/api/guilds/:gid/follow/:channelId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.gid, req.user.id);
  const source = getChannelOr404(req.params.channelId);
  if (source.guild_id !== guild.id) throw httpError(404, 'Unknown Channel');
  const targetId = String((req.body || {}).targetChannelId || req.query.targetChannelId || '');
  if (!targetId) throw httpError(400, 'targetChannelId is required');
  const row = db
    .prepare('SELECT * FROM channel_followers WHERE source_channel_id = ? AND target_channel_id = ?')
    .get(source.id, targetId);
  if (!row) throw httpError(404, 'Unknown Follower');
  removeFollower(req, res, { id: row.id });
});

router.delete('/api/channels/:id/followers/:followerId', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM channel_followers WHERE id = ? AND source_channel_id = ?').get(req.params.followerId, req.params.id);
  if (!row) throw httpError(404, 'Unknown Follower');
  const source = getChannelRow(row.source_channel_id);
  if (!source) throw httpError(404, 'Unknown Channel');
  if (!source.guild_id) throw httpError(400, 'Not a server channel');
  requireChannelAccess(source.id, req.user.id);
  removeFollower(req, res, { id: row.id });
});

// ---------------------------------------------------------------------------
// Crosspost announcement message to followers
// ---------------------------------------------------------------------------

router.post('/api/channels/:id/messages/:mid/crosspost', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'crosspost', 30, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.type !== 5) throw httpError(400, 'Only announcement channels can crosspost');
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_MESSAGES, 'Missing Permissions');
  const msg = getMessageRow(req.params.mid);
  if (!msg || msg.channel_id !== channel.id) throw httpError(404, 'Unknown Message');
  if (msg.type === 1) throw httpError(400, 'Cannot crosspost system messages');
  const links = db.prepare('SELECT * FROM channel_followers WHERE source_channel_id = ?').all(channel.id);
  const originalAttachments = db.prepare('SELECT * FROM attachments WHERE message_id = ?').all(msg.id);
  const author = getUserRow(msg.author_id);
  const forwarded = JSON.stringify({
    messageId: msg.id,
    channelId: channel.id,
    guildId: channel.guild_id,
    crossposted: true,
    author: author ? { id: author.id, username: author.username, displayName: author.display_name || author.username } : null,
  });
  const copies = [];
  for (const link of links) {
    const target = getChannelRow(link.target_channel_id);
    if (!target) continue;
    // Re-check at crosspost time: never deliver to a follower who can no longer view the source channel.
    if (!isMember(channel.guild_id, link.created_by) || !canChannel(channel, link.created_by, PERMS.VIEW_CHANNEL)) continue;
    const id = snowflake();
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, embeds, forwarded_from)
         VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL, ?, ?)`
      ).run(id, target.id, msg.author_id, msg.content || '', now, msg.embeds || '[]', forwarded);
      for (const att of originalAttachments) {
        db.prepare(
          `INSERT INTO attachments (id, uploader_id, channel_id, message_id, filename, stored_name, size, content_type, width, height, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(snowflake(), att.uploader_id, target.id, id, att.filename, att.stored_name, att.size, att.content_type, att.width, att.height, now);
      }
    });
    tx();
    const row = getMessageRow(id);
    broadcastMessageEvent(target, 'MESSAGE_CREATE', row);
    copies.push({ channelId: target.id, guildId: target.guild_id, messageId: id, message: messagePublic(row, null) });
  }
  broadcastChannel(channel, {
    type: 'MESSAGE_CROSSPOST',
    data: {
      messageId: msg.id,
      sourceChannelId: channel.id,
      guildId: channel.guild_id,
      crosspostedTo: copies.map((c) => ({ channelId: c.channelId, guildId: c.guildId, messageId: c.messageId })),
    },
  });
  writeAudit(channel.guild_id, req.user.id, 'MESSAGE_CROSSPOST', msg.id, 'message', {
    channelId: channel.id,
    followers: copies.length,
  });
  res.status(201).json({
    messageId: msg.id,
    sourceChannelId: channel.id,
    crosspostedTo: copies.map((c) => ({ channelId: c.channelId, guildId: c.guildId, messageId: c.messageId })),
    messages: copies,
  });
});

export default router;
