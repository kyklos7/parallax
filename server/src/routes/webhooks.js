import express from 'express';
import crypto from 'node:crypto';
import { db, getChannelRow, getGuildRow, isMember, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { channelPublic, messagePublic } from '../serialize.js';
import { broadcastChannel, broadcastMessageEvent } from '../hub.js';
import { insertSystemishMessage, validateEmbeds } from '../interactions.js';
import { requireChannelAccess } from '../helpers.js';
import { bumpThreadActivity, parseThreadMeta } from '../threads.js';
import { PERMS, canChannel, guildBasePermissions } from '../perms.js';

const router = express.Router();

function webhookPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    name: row.name,
    avatar: row.avatar || null,
    type: row.type,
    token: row.token,
    creatorId: row.creator_id,
    createdAt: row.created_at,
    url: `/api/webhooks/${row.id}/${row.token}`,
  };
}

function requireManageWebhook(channel, userId) {
  if (!channel.guild_id) throw httpError(400, 'Webhooks are only available in server channels');
  if (![0, 5, 15].includes(channel.type)) throw httpError(400, 'Webhooks require a text, announcement or forum channel');
  if (!isMember(channel.guild_id, userId)) throw httpError(403, 'Missing Access');
  if (!canChannel(channel, userId, PERMS.MANAGE_WEBHOOKS)) throw httpError(403, 'Missing Permissions');
}

router.get('/api/channels/:id/webhooks', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireManageWebhook(channel, req.user.id);
  const rows = db.prepare('SELECT * FROM webhooks WHERE channel_id = ? ORDER BY created_at ASC').all(channel.id);
  res.json(rows.map(webhookPublic));
});

router.post('/api/channels/:id/webhooks', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireManageWebhook(channel, req.user.id);
  const body = req.body || {};
  const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
  const avatar = typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim().slice(0, 512) : null;
  const id = snowflake();
  const now = Date.now();
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare(
    'INSERT INTO webhooks (id, guild_id, channel_id, creator_id, name, avatar, token, type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)'
  ).run(id, channel.guild_id, channel.id, req.user.id, name, avatar, token, now);
  const row = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(id);
  writeAudit(channel.guild_id, req.user.id, 'WEBHOOK_CREATE', id, 'webhook', { name, channelId: channel.id });
  res.status(201).json(webhookPublic(row));
});

router.get('/api/guilds/:id/webhooks', authRequired, (req, res) => {
  const guild = getGuildRow(req.params.id);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (!isMember(guild.id, req.user.id)) throw httpError(403, 'Missing Access');
  if (!canGuildManageWebhooks(guild.id, req.user.id)) throw httpError(403, 'Missing Permissions');
  const rows = db.prepare('SELECT * FROM webhooks WHERE guild_id = ? ORDER BY created_at ASC').all(guild.id);
  res.json(rows.map(webhookPublic));
});

function canGuildManageWebhooks(guildId, userId) {
  return !!(guildBasePermissions(guildId, userId) & PERMS.MANAGE_WEBHOOKS);
}

router.get('/api/webhooks/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Webhook');
  if (!isMember(row.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  if (row.creator_id !== req.user.id && !canGuildManageWebhooks(row.guild_id, req.user.id)) {
    throw httpError(403, 'Missing Permissions');
  }
  res.json(webhookPublic(row));
});

router.patch('/api/webhooks/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Webhook');
  if (!isMember(row.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  if (row.creator_id !== req.user.id && !canGuildManageWebhooks(row.guild_id, req.user.id)) {
    throw httpError(403, 'Missing Permissions');
  }
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
    sets.push('name = ?');
    args.push(name);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'avatar')) {
    sets.push('avatar = ?');
    args.push(typeof body.avatar === 'string' ? body.avatar.trim().slice(0, 512) || null : null);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'channelId')) {
    const ch = getChannelRow(String(body.channelId));
    if (!ch || ch.guild_id !== row.guild_id) throw httpError(400, 'Invalid channelId');
    if (![0, 5, 15].includes(ch.type)) throw httpError(400, 'Invalid channel type for webhook');
    sets.push('channel_id = ?');
    args.push(ch.id);
  }
  if (sets.length) db.prepare(`UPDATE webhooks SET ${sets.join(', ')} WHERE id = ?`).run(...args, row.id);
  res.json(webhookPublic(db.prepare('SELECT * FROM webhooks WHERE id = ?').get(row.id)));
});

router.delete('/api/webhooks/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Webhook');
  if (!isMember(row.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  if (row.creator_id !== req.user.id && !canGuildManageWebhooks(row.guild_id, req.user.id)) {
    throw httpError(403, 'Missing Permissions');
  }
  db.prepare('DELETE FROM webhooks WHERE id = ?').run(row.id);
  writeAudit(row.guild_id, req.user.id, 'WEBHOOK_DELETE', row.id, 'webhook', { name: row.name });
  res.status(204).end();
});

// Execute (no auth; token in path)
router.post('/api/webhooks/:id/:token', (req, res) => {
  const wh = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id);
  if (!wh || wh.token !== req.params.token) throw httpError(404, 'Unknown Webhook');
  const body = req.body || {};
  const content = body.content === undefined || body.content === null ? '' : String(body.content).trim();
  if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');
  const embeds = validateEmbeds(body.embeds);
  const attachmentIds = Array.isArray(body.attachmentIds) ? body.attachmentIds.map(String) : [];
  if (!content && !embeds.length && !attachmentIds.length) throw httpError(400, 'content, embeds or attachmentIds is required');
  let channel = getChannelRow(wh.channel_id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  if (body.threadId) {
    const th = getChannelRow(String(body.threadId));
    // Webhooks may only post into public threads (type 11) of their own channel; private threads are rejected.
    if (!th || th.parent_id !== wh.channel_id || th.type !== 11) throw httpError(400, 'Invalid threadId');
    if (parseThreadMeta(th).locked) throw httpError(400, 'Thread is locked');
    channel = th;
  }
  const username = typeof body.username === 'string' ? body.username.trim().slice(0, 80) || null : null;
  const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim().slice(0, 512) || null : null;
  for (const aid of attachmentIds) {
    const att = db.prepare('SELECT * FROM attachments WHERE id = ?').get(aid);
    if (!att) throw httpError(400, 'Invalid attachment id');
    if (att.message_id) throw httpError(400, 'Attachment already used');
    if (att.uploader_id !== wh.creator_id) throw httpError(403, 'Attachment is not owned by the webhook creator');
    if (att.channel_id && att.channel_id !== channel.id && att.channel_id !== wh.channel_id) {
      throw httpError(400, 'Attachment belongs to another channel');
    }
  }
  const row = insertSystemishMessage({
    channel,
    authorId: wh.creator_id,
    content,
    embeds,
    webhook: { webhookId: wh.id, name: username, avatar: avatarUrl },
  });
  if (attachmentIds.length) {
    const upd = db.prepare('UPDATE attachments SET message_id = ?, channel_id = ? WHERE id = ?');
    for (const aid of attachmentIds) upd.run(row.id, channel.id, aid);
  }
  if ([11, 12].includes(channel.type)) {
    const { row: fresh } = bumpThreadActivity(channel);
    broadcastChannel(fresh, {
      type: 'THREAD_UPDATE',
      data: { guildId: wh.guild_id, thread: channelPublic(fresh) },
    });
  }
  broadcastMessageEvent(channel, 'MESSAGE_CREATE', row);
  res.status(200).json(messagePublic(row, null));
});

export default router;
