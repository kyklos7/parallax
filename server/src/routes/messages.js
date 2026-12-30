import express from 'express';
import {
  db,
  getChannelRow,
  getMessageRow,
  touchMemberActivity,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { clampInt, cleanText, httpError, snowflake } from '../util.js';
import { attachmentPublic, channelPublic, messagePublic } from '../serialize.js';
import { broadcastChannel, broadcastGuild, broadcastMessageEvent } from '../hub.js';
import {
  requireChannelAccess,
  requireChannelPerm,
  requireMessageWithAccess,
  assertRulesAccepted,
} from '../helpers.js';
import { PERMS, canChannel } from '../perms.js';
import { processMentions } from '../notify.js';
import { attachAlertsToMessage, runAutomod } from '../automod.js';
import { addThreadMember, bumpThreadActivity, isThreadMember, parseThreadMeta } from '../threads.js';
import { sendPushToUser } from '../push.js';
import { enforceRateLimit } from '../ratelimit.js';
import { insertSystemMessage, usernameOf } from '../system.js';
import { checkAndGrant } from '../badges.js';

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
  if (enforceRateLimit(req, res, 'msg', 120, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  }
  if ([11, 12].includes(channel.type) && parseThreadMeta(channel).locked) {
    throw httpError(403, 'Thread is locked');
  }
  assertRulesAccepted(channel, req.user);
  const body = req.body || {};
  if (channel.slowmode && channel.slowmode > 0 && channel.guild_id) {
    const bypass =
      canChannel(channel, req.user.id, PERMS.BYPASS_SLOWMODE) ||
      canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES) ||
      canChannel(channel, req.user.id, PERMS.MANAGE_CHANNELS);
    if (!bypass) {
      const last = db
        .prepare('SELECT created_at FROM messages WHERE channel_id = ? AND author_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(channel.id, req.user.id);
      if (last) {
        const waitMs = channel.slowmode * 1000 - (Date.now() - last.created_at);
        if (waitMs > 0) throw httpError(429, `Slowmode: wait ${Math.ceil(waitMs / 1000)}s`);
      }
    }
  }
  const rawContent = body.content === undefined || body.content === null ? '' : body.content;
  if (typeof rawContent !== 'string') throw httpError(400, 'content must be a string');
  let content = rawContent.trim();
  if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');

  const attachmentIds = Array.isArray(body.attachmentIds) ? [...new Set(body.attachmentIds.map(String))] : [];
  let stickerId = null;
  if (body.stickerId) {
    const sticker = db.prepare('SELECT * FROM stickers WHERE id = ?').get(String(body.stickerId));
    if (!sticker || (!sticker.builtin && sticker.guild_id !== channel.guild_id)) throw httpError(400, 'Invalid sticker id');
    stickerId = sticker.id;
  }
  if (!content && !attachmentIds.length && !stickerId) throw httpError(400, 'content must be at least 1 characters');
  if (attachmentIds.length && channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.ATTACH_FILES, 'Missing Permissions');
  }
  const attachmentRows = [];
  for (const aid of attachmentIds) {
    const att = db.prepare('SELECT * FROM attachments WHERE id = ?').get(aid);
    if (!att || att.uploader_id !== req.user.id) throw httpError(400, 'Invalid attachment id');
    if (att.message_id) throw httpError(400, 'Attachment already used');
    if (att.channel_id && att.channel_id !== channel.id) throw httpError(400, 'Attachment belongs to another channel');
    attachmentRows.push(att);
  }
  let voiceDurationMs = null;
  let voiceWaveform = null;
  if (body.voiceDurationMs !== undefined && body.voiceDurationMs !== null) {
    const d = Number(body.voiceDurationMs);
    if (!Number.isInteger(d) || d < 1 || d > 3600000) throw httpError(400, 'voiceDurationMs must be 1-3600000 ms');
    if (attachmentIds.length !== 1) throw httpError(400, 'Voice message requires exactly one audio attachment');
    if (!String(attachmentRows[0].content_type || '').startsWith('audio/')) {
      throw httpError(400, 'Voice message attachment must be an audio file');
    }
    voiceDurationMs = d;
    if (body.waveform !== undefined && body.waveform !== null) {
      if (!Array.isArray(body.waveform) || body.waveform.length > 200) {
        throw httpError(400, 'waveform must be an array of up to 200 numbers');
      }
      const wf = body.waveform.map(Number);
      if (wf.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) throw httpError(400, 'waveform values must be 0-255');
      voiceWaveform = JSON.stringify(wf);
    }
  }

  let replyTo = null;
  if (typeof body.replyTo === 'string' && body.replyTo) {
    const ref = getMessageRow(body.replyTo);
    if (!ref || ref.channel_id !== channel.id) throw httpError(400, 'Invalid replyTo');
    replyTo = ref.id;
  }
  let nonce = null;
  if (typeof body.nonce === 'string' && body.nonce.length <= 64) nonce = body.nonce;

  let automodAlertIds = [];
  if (channel.guild_id) {
    const gm = db
      .prepare('SELECT timeout_until FROM guild_members WHERE guild_id = ? AND user_id = ?')
      .get(channel.guild_id, req.user.id);
    if (gm && gm.timeout_until && gm.timeout_until > Date.now()) {
      throw httpError(403, 'You are timed out');
    }
    const automod = runAutomod({
      channel,
      user: req.user,
      content: content || (attachmentIds.length ? '[attachment]' : ''),
    });
    if (automod.blocked) throw httpError(403, automod.message || 'Message blocked by AutoMod');
    automodAlertIds = automod.alertIds || [];
  }

  const id = snowflake();
  const now = Date.now();
  const insert = db.transaction(() => {
    db.prepare(
      `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, tts, sticker_id, voice_duration_ms, voice_waveform)
       VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', ?, ?, ?, ?, ?, ?)`
    ).run(id, channel.id, req.user.id, content, now, replyTo, nonce, body.tts ? 1 : 0, stickerId, voiceDurationMs, voiceWaveform);
    const upd = db.prepare('UPDATE attachments SET message_id = ?, channel_id = COALESCE(channel_id, ?) WHERE id = ?');
    for (const aid of attachmentIds) upd.run(id, channel.id, aid);
  });
  insert();
  if (!channel.guild_id) {
    db.prepare(
      "UPDATE dm_requests SET status = 'accepted' WHERE channel_id = ? AND to_user_id = ? AND status IN ('pending', 'ignored')"
    ).run(channel.id, req.user.id);
  }
  const row = getMessageRow(id);
  attachAlertsToMessage(automodAlertIds, id);
  if (channel.guild_id) touchMemberActivity(req.user.id, channel.guild_id);
  processMentions(row, channel);
  if ([11, 12].includes(channel.type)) {
    if (!isThreadMember(channel.id, req.user.id)) {
      addThreadMember(channel.id, req.user.id);
      broadcastChannel(channel, {
        type: 'THREAD_MEMBERS_UPDATE',
        data: { guildId: channel.guild_id, threadId: channel.id, added: [req.user.id], removed: [] },
      });
    }
    const { row: fresh, unarchived } = bumpThreadActivity(getChannelRow(channel.id));
    const payload = { guildId: channel.guild_id, thread: channelPublic(fresh) };
    broadcastChannel(fresh, { type: 'THREAD_UPDATE', data: payload });
    const parent = fresh.parent_id ? getChannelRow(fresh.parent_id) : null;
    if (parent && (parent.type === 15 || unarchived)) broadcastChannel(parent, { type: 'THREAD_UPDATE', data: payload });
  }
  broadcastMessageEvent(channel, 'MESSAGE_CREATE', row);
  checkAndGrant(req.user.id, 'message_create');
  if (!channel.guild_id) {
    const authorName = req.user.display_name || req.user.username;
    for (const uid of db.prepare('SELECT user_id FROM dm_members WHERE channel_id = ?').all(channel.id)) {
      if (uid.user_id === req.user.id) continue;
      sendPushToUser(uid.user_id, {
        type: 'dm',
        title: authorName,
        body: content.slice(0, 120) || 'Sent an attachment',
        channelId: channel.id,
        messageId: id,
        url: `https://parallax.kyklos.dev/channels/@me/${channel.id}`,
      });
    }
  }
  res.status(201).json(messagePublic(row, req.user.id));
});

router.patch('/api/messages/:id/attachments/:attachmentId', authRequired, (req, res) => {
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  if (row.author_id !== req.user.id) throw httpError(403, "Cannot edit another user's attachments");
  const att = db.prepare('SELECT * FROM attachments WHERE id = ? AND message_id = ?').get(req.params.attachmentId, row.id);
  if (!att) throw httpError(404, 'Unknown Attachment');
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'altText')) {
    let alt = body.altText;
    if (alt !== null) {
      if (typeof alt !== 'string') throw httpError(400, 'altText must be a string or null');
      alt = alt.trim();
      if (alt.length > 1000) throw httpError(400, 'altText must be at most 1000 characters');
      if (!alt) alt = null;
    }
    sets.push('alt_text = ?');
    args.push(alt);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'spoiler')) {
    if (typeof body.spoiler !== 'boolean') throw httpError(400, 'spoiler must be a boolean');
    sets.push('spoiler = ?');
    args.push(body.spoiler ? 1 : 0);
  }
  if (!sets.length) throw httpError(400, 'altText or spoiler is required');
  db.prepare(`UPDATE attachments SET ${sets.join(', ')} WHERE id = ?`).run(...args, att.id);
  const updated = db.prepare('SELECT * FROM attachments WHERE id = ?').get(att.id);
  broadcastMessageEvent(channel, 'MESSAGE_UPDATE', getMessageRow(row.id));
  res.json(attachmentPublic(updated));
});

router.patch('/api/messages/:id', authRequired, (req, res) => {
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  if (row.type === 1) throw httpError(403, 'System messages cannot be edited');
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
  const allowed =
    row.type === 1
      ? !!(channel.guild_id && canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES))
      : row.author_id === req.user.id || (channel.guild_id && canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES));
  if (!allowed) throw httpError(403, row.type === 1 ? 'Cannot delete system messages' : "Cannot delete another user's message");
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
  if (enforceRateLimit(req, res, 'react', 180, 60000)) return;
  const { row, channel } = requireMessageWithAccess(req.params.id, req.user.id);
  const emoji = String(req.params.emoji || '').trim();
  if (!emoji || emoji.length > 64) throw httpError(400, 'Invalid emoji');
  if (channel.guild_id) {
    requireChannelPerm(channel, req.user.id, PERMS.ADD_REACTIONS, 'Missing Permissions');
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const superFlag =
    req.query.super === 'true' || req.query.super === '1' || body.super === true || body.super === 'true' || body.super === 1;
  let changed = 0;
  let finalSuper = !!superFlag;
  const existing = db
    .prepare('SELECT * FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(row.id, req.user.id, emoji);
  if (add) {
    if (!existing) {
      db.prepare('INSERT INTO reactions (message_id, user_id, emoji, created_at, super) VALUES (?, ?, ?, ?, ?)').run(
        row.id,
        req.user.id,
        emoji,
        Date.now(),
        superFlag ? 1 : 0
      );
      changed = 1;
      finalSuper = !!superFlag;
    } else if (superFlag && !existing.super) {
      db.prepare('UPDATE reactions SET super = 1 WHERE message_id = ? AND user_id = ? AND emoji = ?').run(row.id, req.user.id, emoji);
      changed = 1;
      finalSuper = true;
    } else {
      finalSuper = !!existing.super;
    }
  } else if (existing) {
    finalSuper = !!existing.super;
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
      super: !!finalSuper,
    };
    const base = add ? 'REACTION_ADD' : 'REACTION_REMOVE';
    broadcastChannel(channel, { type: base, data: payload });
    broadcastChannel(channel, { type: add ? 'MESSAGE_REACTION_ADD' : 'MESSAGE_REACTION_REMOVE', data: payload });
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
  if (!canChannel(channel, req.user.id, PERMS.PIN_MESSAGES) && !canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES)) {
    throw httpError(403, 'Missing Permissions');
  }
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
    const sysMsg = insertSystemMessage({
      channel,
      actorId: req.user.id,
      kind: pin ? 'pin' : 'unpin',
      payload: { messageId: row.id, userId: req.user.id, username: usernameOf(req.user.id) },
    });
    if (sysMsg) broadcastMessageEvent(channel, 'MESSAGE_CREATE', sysMsg);
  }
  res.status(204).end();
}

router.put('/api/channels/:id/pins/:messageId', authRequired, (req, res) => pinToggle(req, res, true));
router.delete('/api/channels/:id/pins/:messageId', authRequired, (req, res) => pinToggle(req, res, false));

export default router;
