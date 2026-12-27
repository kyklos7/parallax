import express from 'express';
import {
  db,
  getChannelRow,
  getMessageRow,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { clampInt, cleanText, httpError, snowflake } from '../util.js';
import { channelPublic, messagePublic } from '../serialize.js';
import { broadcastChannel, broadcastGuild, broadcastMessageEvent } from '../hub.js';
import {
  requireChannelAccess,
  requireChannelPerm,
  requireMessageWithAccess,
} from '../helpers.js';
import { PERMS, canChannel } from '../perms.js';
import { processMentions } from '../notify.js';

const router = express.Router();

function messageCursor(channelId, cursorId) {
  const cursor = getMessageRow(String(cursorId));
  if (!cursor || cursor.channel_id !== channelId) throw httpError(400, 'Invalid message cursor');
  return cursor;
}

// ---------------------------------------------------------------------------
// Message list (before / after / around)
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/messages', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.READ_MESSAGE_HISTORY, 'Missing Access');
  }
  const limit = clampInt(req.query.limit, 1, 100, 50);
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;
  const after = typeof req.query.after === 'string' && req.query.after ? req.query.after : null;
  const around = typeof req.query.around === 'string' && req.query.around ? req.query.around : null;

  let rows;
  if (around) {
    const cursor = messageCursor(channel.id, around);
    const half = Math.max(1, Math.floor(limit / 2));
    const older = db
      .prepare(
        `SELECT * FROM messages WHERE channel_id = ?
         AND (created_at < ? OR (created_at = ? AND id <= ?))
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(channel.id, cursor.created_at, cursor.created_at, cursor.id, half + 1);
    const newer = db
      .prepare(
        `SELECT * FROM messages WHERE channel_id = ?
         AND (created_at > ? OR (created_at = ? AND id > ?))
         ORDER BY created_at ASC, id ASC LIMIT ?`
      )
      .all(channel.id, cursor.created_at, cursor.created_at, cursor.id, half);
    rows = [...older, ...newer].sort((a, b) =>
      b.created_at !== a.created_at ? b.created_at - a.created_at : b.id < a.id ? -1 : 1
    );
    if (rows.length > limit) rows = rows.slice(0, limit);
  } else if (after) {
    const cursor = messageCursor(channel.id, after);
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE channel_id = ?
         AND (created_at > ? OR (created_at = ? AND id > ?))
         ORDER BY created_at ASC, id ASC LIMIT ?`
      )
      .all(channel.id, cursor.created_at, cursor.created_at, cursor.id, limit)
      .reverse();
  } else if (before) {
    const cursor = messageCursor(channel.id, before);
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE channel_id = ?
         AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(channel.id, cursor.created_at, cursor.created_at, cursor.id, limit);
  } else {
    rows = db
      .prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(channel.id, limit);
  }
  res.json(rows.map((row) => messagePublic(row, req.user.id)));
});

// ---------------------------------------------------------------------------
// Send / edit / delete
// ---------------------------------------------------------------------------

router.post('/api/channels/:id/messages', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  }
  const body = req.body || {};
  const rawContent = body.content === undefined || body.content === null ? '' : body.content;
  if (typeof rawContent !== 'string') throw httpError(400, 'content must be a string');
  let content = rawContent.trim();
  if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');

  const attachmentIds = Array.isArray(body.attachmentIds) ? [...new Set(body.attachmentIds.map(String))] : [];
  if (attachmentIds.length > 10) throw httpError(400, 'At most 10 attachments per message');
  if (!content && !attachmentIds.length) throw httpError(400, 'content must be at least 1 characters');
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
  let nonce = null;
  if (typeof body.nonce === 'string' && body.nonce.length <= 64) nonce = body.nonce;

  const id = snowflake();
  const now = Date.now();
  const insert = db.transaction(() => {
    db.prepare(
      `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce)
       VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', ?, ?)`
    ).run(id, channel.id, req.user.id, content, now, replyTo, nonce);
    const upd = db.prepare('UPDATE attachments SET message_id = ?, channel_id = COALESCE(channel_id, ?) WHERE id = ?');
    for (const aid of attachmentIds) upd.run(id, channel.id, aid);
  });
  insert();
  const row = getMessageRow(id);
  processMentions(row, channel);
  broadcastMessageEvent(channel, 'MESSAGE_CREATE', row);
  res.status(201).json(messagePublic(row, req.user.id));
});

router.patch('/api/messages/:id', authRequired, (req, res) => {
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  if (row.author_id !== req.user.id) throw httpError(403, "Cannot edit another user's message");
  const content = cleanText((req.body || {}).content, { min: 1, max: 2000 });
  const editedAt = Date.now();
  db.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content, editedAt, row.id);
  const updated = getMessageRow(row.id);
  broadcastMessageEvent(channel, 'MESSAGE_UPDATE', updated);
  res.json(messagePublic(updated, req.user.id));
});

router.delete('/api/messages/:id', authRequired, (req, res) => {
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  const allowed = row.author_id === req.user.id || (channel.guild_id && canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES));
  if (!allowed) throw httpError(403, "Cannot delete another user's message");
  db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
  if (channel.guild_id && row.author_id !== req.user.id) {
    writeAudit(channel.guild_id, req.user.id, 'MESSAGE_DELETE', row.id, 'message', {
      channelId: channel.id,
      authorId: row.author_id,
    });
  }
  const payload = { id: row.id, channelId: channel.id, guildId: channel.guild_id || null };
  broadcastChannel(channel, { type: 'MESSAGE_DELETE', data: payload });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

function react(req, res, add) {
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  const emoji = String(req.params.emoji || '').trim();
  if (!emoji || emoji.length > 64) throw httpError(400, 'Invalid emoji');
  if (channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.ADD_REACTIONS, 'Missing Permissions');
  }
  let changed = 0;
  if (add) {
    changed = db
      .prepare('INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
      .run(row.id, req.user.id, emoji, Date.now()).changes;
  } else {
    changed = db
      .prepare('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .run(row.id, req.user.id, emoji).changes;
  }
  if (changed > 0) {
    const payload = {
      messageId: row.id,
      channelId: channel.id,
      guildId: channel.guild_id || null,
      userId: req.user.id,
      emoji,
    };
    const type = add ? 'REACTION_ADD' : 'REACTION_REMOVE';
    broadcastChannel(channel, { type, data: payload });
  }
  res.status(204).end();
}

router.put('/api/messages/:id/reactions/:emoji/@me', authRequired, (req, res) => react(req, res, true));
router.delete('/api/messages/:id/reactions/:emoji/@me', authRequired, (req, res) => react(req, res, false));

// ---------------------------------------------------------------------------
// Pins
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/pins', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id) requireChannelPerm(channel, req.user.id, PERMS.READ_MESSAGE_HISTORY, 'Missing Access');
  const limit = clampInt(req.query.limit, 1, 100, 50);
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;
  let sql = `SELECT m.* FROM pins p JOIN messages m ON m.id = p.message_id WHERE p.channel_id = ?`;
  const params = [channel.id];
  if (before) {
    const cur = db.prepare('SELECT created_at, id FROM pins WHERE channel_id = ? AND message_id = ?').get(channel.id, before);
    if (!cur) throw httpError(400, 'Invalid before cursor');
    sql += ' AND (p.created_at < ? OR (p.created_at = ? AND p.message_id < ?))';
    params.push(cur.created_at, cur.created_at, cur.id);
  }
  sql += ' ORDER BY p.created_at DESC, p.message_id DESC LIMIT ?';
  params.push(limit);
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map((row) => messagePublic(row, req.user.id)));
});

function pinToggle(req, res, pin) {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (!channel.guild_id) throw httpError(400, 'Pins are only available in server channels');
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_MESSAGES, 'Missing Permissions');
  const row = getMessageRow(req.params.messageId);
  if (!row || row.channel_id !== channel.id) throw httpError(404, 'Unknown Message');
  let changed = 0;
  if (pin) {
    changed = db
      .prepare('INSERT OR IGNORE INTO pins (channel_id, message_id, pinned_by, created_at) VALUES (?, ?, ?, ?)')
      .run(channel.id, row.id, req.user.id, Date.now()).changes;
    if (changed) {
      writeAudit(channel.guild_id, req.user.id, 'MESSAGE_PIN', row.id, 'message', { channelId: channel.id });
    }
  } else {
    changed = db.prepare('DELETE FROM pins WHERE channel_id = ? AND message_id = ?').run(channel.id, row.id).changes;
    if (changed) {
      writeAudit(channel.guild_id, req.user.id, 'MESSAGE_UNPIN', row.id, 'message', { channelId: channel.id });
    }
  }
  if (changed) {
    const fresh = getMessageRow(row.id);
    if (fresh) broadcastMessageEvent(channel, 'MESSAGE_UPDATE', fresh);
  }
  res.status(204).end();
}

router.put('/api/channels/:id/pins/:messageId', authRequired, (req, res) => pinToggle(req, res, true));
router.delete('/api/channels/:id/pins/:messageId', authRequired, (req, res) => pinToggle(req, res, false));

// ---------------------------------------------------------------------------
// Threads (minimal)
// ---------------------------------------------------------------------------

router.post('/api/channels/:id/threads', authRequired, (req, res) => {
  const parent = requireChannelAccess(req.params.id, req.user.id);
  if (!parent.guild_id) throw httpError(400, 'Threads are only available in server channels');
  requireChannelPerm(parent, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  const body = req.body || {};
  const type = body.type === 12 ? 12 : 11;
  if (type === 12 && !canChannel(parent, req.user.id, PERMS.CREATE_PRIVATE_THREADS) && !canChannel(parent, req.user.id, PERMS.MANAGE_THREADS)) {
    throw httpError(403, 'Missing Permissions');
  }
  const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
  const id = snowflake();
  const now = Date.now();
  const maxPos =
    db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM channels WHERE guild_id = ?').get(parent.guild_id).m + 1;
  db.prepare(
    `INSERT INTO channels (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at)
     VALUES (?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?)`
  ).run(id, parent.guild_id, name, type, maxPos, parent.id, req.user.id, JSON.stringify({ archived: false }), now);
  const channel = channelPublic(getChannelRow(id));
  broadcastChannel(getChannelRow(id), { type: 'CHANNEL_CREATE', data: channel });
  res.status(201).json(channel);
});

router.get('/api/channels/:id/threads', authRequired, (req, res) => {
  requireChannelAccess(req.params.id, req.user.id);
  const rows = db
    .prepare('SELECT * FROM channels WHERE parent_id = ? AND type IN (11, 12) ORDER BY position ASC, created_at ASC')
    .all(req.params.id);
  res.json(rows.map(channelPublic));
});

export default router;
