import express from 'express';
import { db, getChannelRow, getMessageRow, getDmMemberIds, isDmMember } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError, snowflake } from '../util.js';
import { messagePublic } from '../serialize.js';
import { sendToUser } from '../hub.js';
import { requireChannelAccess, requireChannelPerm } from '../helpers.js';
import { PERMS, canChannel } from '../perms.js';
import { scheduledPublic } from '../scheduler.js';
import { enforceRateLimit } from '../ratelimit.js';

const router = express.Router();

const MAX_SCHEDULE_AHEAD = 365 * 24 * 60 * 60 * 1000;

router.post('/api/channels/:id/scheduled-messages', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'sched', 30, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id) requireChannelPerm(channel, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  const body = req.body || {};
  const content = body.content === undefined || body.content === null ? '' : String(body.content);
  if (typeof content !== 'string') throw httpError(400, 'content must be a string');
  const trimmed = content.trim();
  if (trimmed.length > 2000) throw httpError(400, 'content must be at most 2000 characters');
  const attachmentIds = Array.isArray(body.attachmentIds) ? [...new Set(body.attachmentIds.map(String))] : [];
  if (attachmentIds.length > 10) throw httpError(400, 'At most 10 attachments per message');
  if (!trimmed && !attachmentIds.length) throw httpError(400, 'content must be at least 1 characters');
  if (attachmentIds.length && channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.ATTACH_FILES, 'Missing Permissions');
  }
  for (const aid of attachmentIds) {
    const att = db.prepare('SELECT * FROM attachments WHERE id = ?').get(aid);
    if (!att || att.uploader_id !== req.user.id) throw httpError(400, 'Invalid attachment id');
    if (att.message_id) throw httpError(400, 'Attachment already used');
    if (att.channel_id && att.channel_id !== channel.id) throw httpError(400, 'Attachment belongs to another channel');
  }
  let replyTo = null;
  if (typeof body.replyTo === 'string' && body.replyTo) {
    const ref = getMessageRow(body.replyTo);
    if (!ref || ref.channel_id !== channel.id) throw httpError(400, 'Invalid replyTo');
    replyTo = ref.id;
  }
  const scheduledAt = Number(body.scheduledAt);
  const now = Date.now();
  if (!Number.isFinite(scheduledAt) || scheduledAt < now + 1000) {
    throw httpError(400, 'scheduledAt must be a future timestamp (epoch ms, at least 1s ahead)');
  }
  if (scheduledAt > now + MAX_SCHEDULE_AHEAD) throw httpError(400, 'scheduledAt is too far in the future (max 1 year)');
  let nonce = null;
  if (typeof body.nonce === 'string' && body.nonce.length <= 64) nonce = body.nonce;
  const id = snowflake();
  db.prepare(
    `INSERT INTO scheduled_messages (id, user_id, channel_id, guild_id, content, attachment_ids, reply_to, nonce, scheduled_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
  ).run(id, req.user.id, channel.id, channel.guild_id || null, trimmed, JSON.stringify(attachmentIds), replyTo, nonce, Math.trunc(scheduledAt), now);
  const payload = scheduledPublic(db.prepare('SELECT * FROM scheduled_messages WHERE id = ?').get(id));
  sendToUser(req.user.id, { type: 'SCHEDULED_MESSAGE_CREATE', data: payload });
  res.status(201).json(payload);
});

router.get('/api/users/@me/scheduled-messages', authRequired, (req, res) => {
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status.toUpperCase() : 'PENDING';
  const rows = db
    .prepare('SELECT * FROM scheduled_messages WHERE user_id = ? AND status = ? ORDER BY scheduled_at ASC LIMIT 200')
    .all(req.user.id, status);
  res.json(rows.map(scheduledPublic));
});

router.delete('/api/scheduled-messages/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM scheduled_messages WHERE id = ?').get(req.params.id);
  if (!row || row.user_id !== req.user.id) throw httpError(404, 'Unknown Scheduled Message');
  if (row.status !== 'PENDING') throw httpError(409, 'Scheduled message is not pending');
  db.prepare("UPDATE scheduled_messages SET status = 'CANCELED' WHERE id = ?").run(row.id);
  sendToUser(req.user.id, { type: 'SCHEDULED_MESSAGE_CANCEL', data: { id: row.id, channelId: row.channel_id } });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Reminders (bookmarks with reminderAt)
// ---------------------------------------------------------------------------

function reminderPublic(row, viewerId) {
  const msg = getMessageRow(row.message_id);
  const channel = msg ? getChannelRow(msg.channel_id) : null;
  return {
    messageId: row.message_id,
    channelId: row.channel_id,
    guildId: channel?.guild_id || null,
    reminderAt: row.reminder_at,
    fired: !!row.reminder_fired,
    createdAt: row.created_at,
    message: msg ? messagePublic(msg, viewerId) : null,
  };
}

router.get('/api/users/@me/reminders', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM bookmarks WHERE user_id = ? AND reminder_at IS NOT NULL ORDER BY reminder_at ASC LIMIT 200')
    .all(req.user.id);
  const out = [];
  for (const row of rows) {
    const msg = getMessageRow(row.message_id);
    if (!msg) continue;
    const channel = getChannelRow(msg.channel_id);
    if (!channel) continue;
    if (channel.guild_id) {
      if (!canChannel(channel, req.user.id, PERMS.VIEW_CHANNEL)) continue;
      const member = db.prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?').get(channel.guild_id, req.user.id);
      if (!member) continue;
    } else if (!isDmMember(channel.id, req.user.id)) continue;
    out.push(reminderPublic(row, req.user.id));
  }
  res.json(out);
});

router.post('/api/users/@me/reminders/:messageId/done', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM bookmarks WHERE user_id = ? AND message_id = ?').get(req.user.id, req.params.messageId);
  if (!row || row.reminder_at === null) throw httpError(404, 'Unknown Reminder');
  db.prepare('UPDATE bookmarks SET reminder_fired = 1, reminder_at = NULL WHERE user_id = ? AND message_id = ?').run(
    req.user.id,
    req.params.messageId
  );
  res.status(204).end();
});

router.delete('/api/users/@me/reminders/:messageId', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM bookmarks WHERE user_id = ? AND message_id = ?').get(req.user.id, req.params.messageId);
  if (!row) throw httpError(404, 'Unknown Reminder');
  db.prepare('UPDATE bookmarks SET reminder_at = NULL, reminder_fired = 0 WHERE user_id = ? AND message_id = ?').run(
    req.user.id,
    req.params.messageId
  );
  res.status(204).end();
});

export default router;
