import { db, getChannelRow, getMessageRow, isMember, isDmMember } from './db.js';
import { snowflake } from './util.js';
import { messagePublic } from './serialize.js';
import { broadcastMessageEvent, sendToUser } from './hub.js';
import { canChannel, PERMS } from './perms.js';
import { processMentions } from './notify.js';
import { runAutomod } from './automod.js';
import { addThreadMember, bumpThreadActivity, isThreadMember, parseThreadMeta } from './threads.js';
import { sendPushToUser } from './push.js';

function scheduledPublic(row) {
  if (!row) return null;
  let attachmentIds = [];
  try {
    attachmentIds = JSON.parse(row.attachment_ids || '[]');
  } catch {
    attachmentIds = [];
  }
  return {
    id: row.id,
    channelId: row.channel_id,
    guildId: row.guild_id || null,
    userId: row.user_id,
    content: row.content || '',
    attachmentIds,
    replyTo: row.reply_to || null,
    nonce: row.nonce || null,
    scheduledAt: row.scheduled_at,
    status: row.status,
    error: row.error || null,
    sentMessageId: row.sent_message_id || null,
    createdAt: row.created_at,
    sentAt: row.sent_at || null,
  };
}

export { scheduledPublic };

export function processScheduledMessages() {
  const now = Date.now();
  const due = db
    .prepare("SELECT * FROM scheduled_messages WHERE status = 'PENDING' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 50")
    .all(now);
  let sent = 0;
  for (const row of due) {
    try {
      const result = dispatchScheduled(row, now);
      if (result === 'sent') sent++;
    } catch (err) {
      failScheduled(row, err.message || 'Dispatch failed');
    }
  }
  return sent;
}

function failScheduled(row, error) {
  db.prepare("UPDATE scheduled_messages SET status = 'FAILED', error = ? WHERE id = ?").run(String(error).slice(0, 500), row.id);
  sendToUser(row.user_id, { type: 'SCHEDULED_MESSAGE_FAILED', data: { id: row.id, channelId: row.channel_id, error } });
  return 'failed';
}

function dispatchScheduled(row, now) {
  const channel = getChannelRow(row.channel_id);
  if (!channel) return failScheduled(row, 'Channel no longer exists');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
  if (!user || user.disabled || user.deleted_at) return failScheduled(row, 'Account unavailable');
  if (channel.guild_id) {
    if (!isMember(channel.guild_id, user.id)) return failScheduled(row, 'Access lost: no longer a member');
    if (!canChannel(channel, user.id, PERMS.VIEW_CHANNEL) || !canChannel(channel, user.id, PERMS.SEND_MESSAGES)) {
      return failScheduled(row, 'Access lost: missing send permission');
    }
  } else if (!isDmMember(channel.id, user.id)) {
    return failScheduled(row, 'Access lost: no longer in this DM');
  }
  if ([11, 12].includes(channel.type) && parseThreadMeta(channel).locked) return failScheduled(row, 'Thread is locked');
  if (channel.slowmode && channel.slowmode > 0 && channel.guild_id) {
    const bypass = canChannel(channel, user.id, PERMS.MANAGE_MESSAGES) || canChannel(channel, user.id, PERMS.MANAGE_CHANNELS);
    if (!bypass) {
      const last = db
        .prepare('SELECT created_at FROM messages WHERE channel_id = ? AND author_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(channel.id, user.id);
      if (last) {
        const waitMs = channel.slowmode * 1000 - (now - last.created_at);
        if (waitMs > 0) {
          db.prepare('UPDATE scheduled_messages SET scheduled_at = ? WHERE id = ?').run(now + Math.min(waitMs + 250, 60000), row.id);
          return 'retry';
        }
      }
    }
  }
  let attachmentIds = [];
  try {
    attachmentIds = JSON.parse(row.attachment_ids || '[]');
  } catch {
    attachmentIds = [];
  }
  for (const aid of attachmentIds) {
    const att = db.prepare('SELECT * FROM attachments WHERE id = ?').get(aid);
    if (!att || att.uploader_id !== user.id) return failScheduled(row, 'Attachment unavailable');
    if (att.message_id) return failScheduled(row, 'Attachment already used');
    if (att.channel_id && att.channel_id !== channel.id) return failScheduled(row, 'Attachment belongs to another channel');
  }
  const content = row.content || '';
  if (!content && !attachmentIds.length) return failScheduled(row, 'Message is empty');
  if (attachmentIds.length && channel.guild_id && !canChannel(channel, user.id, PERMS.ATTACH_FILES)) {
    return failScheduled(row, 'Missing ATTACH_FILES permission');
  }
  let replyTo = null;
  if (row.reply_to) {
    const ref = getMessageRow(row.reply_to);
    if (ref && ref.channel_id === channel.id) replyTo = ref.id;
  }
  if (channel.guild_id) {
    const gm = db.prepare('SELECT timeout_until FROM guild_members WHERE guild_id = ? AND user_id = ?').get(channel.guild_id, user.id);
    if (gm && gm.timeout_until && gm.timeout_until > now) return failScheduled(row, 'You are timed out');
    const auto = runAutomod({ channel, user, content: content || (attachmentIds.length ? '[attachment]' : '') });
    if (auto.blocked) return failScheduled(row, auto.message || 'Message blocked by AutoMod');
  }
  const id = snowflake();
  const insert = db.transaction(() => {
    db.prepare(
      `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce)
       VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', ?, ?)`
    ).run(id, channel.id, user.id, content, now, replyTo, row.nonce || null);
    const upd = db.prepare('UPDATE attachments SET message_id = ?, channel_id = COALESCE(channel_id, ?) WHERE id = ?');
    for (const a of attachmentIds) upd.run(id, channel.id, a);
    db.prepare("UPDATE scheduled_messages SET status = 'SENT', sent_message_id = ?, sent_at = ?, error = NULL WHERE id = ?").run(id, now, row.id);
  });
  insert();
  const msgRow = getMessageRow(id);
  processMentions(msgRow, channel);
  if ([11, 12].includes(channel.type)) {
    if (!isThreadMember(channel.id, user.id)) addThreadMember(channel.id, user.id);
    bumpThreadActivity(getChannelRow(channel.id));
  }
  broadcastMessageEvent(channel, 'MESSAGE_CREATE', msgRow);
  sendToUser(user.id, {
    type: 'SCHEDULED_MESSAGE_SENT',
    data: { id: row.id, channelId: channel.id, guildId: channel.guild_id || null, messageId: id, message: messagePublic(msgRow, user.id) },
  });
  return 'sent';
}

export function processDueReminders() {
  const now = Date.now();
  const due = db
    .prepare('SELECT * FROM bookmarks WHERE reminder_at IS NOT NULL AND reminder_at <= ? AND reminder_fired = 0 LIMIT 50')
    .all(now);
  let fired = 0;
  for (const bm of due) {
    const msg = getMessageRow(bm.message_id);
    const channel = msg ? getChannelRow(msg.channel_id) : null;
    if (!msg || !channel) {
      db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND message_id = ?').run(bm.user_id, bm.message_id);
      continue;
    }
    let visible = false;
    if (channel.guild_id) {
      visible = isMember(channel.guild_id, bm.user_id) && canChannel(channel, bm.user_id, PERMS.VIEW_CHANNEL);
    } else {
      visible = isDmMember(channel.id, bm.user_id);
    }
    if (!visible) {
      db.prepare('UPDATE bookmarks SET reminder_fired = 1, reminder_at = NULL WHERE user_id = ? AND message_id = ?').run(bm.user_id, bm.message_id);
      continue;
    }
    db.prepare('UPDATE bookmarks SET reminder_fired = 1 WHERE user_id = ? AND message_id = ?').run(bm.user_id, bm.message_id);
    sendToUser(bm.user_id, {
      type: 'REMINDER_FIRE',
      data: {
        bookmark: { messageId: bm.message_id, channelId: channel.id, guildId: channel.guild_id || null, reminderAt: bm.reminder_at },
        message: messagePublic(msg, bm.user_id),
      },
    });
    const author = db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(msg.author_id);
    db.prepare(
      `INSERT INTO inbox_mentions (id, user_id, message_id, channel_id, guild_id, type, created_at)
       VALUES (?, ?, ?, ?, ?, 'reminder', ?)`
    ).run(snowflake(), bm.user_id, msg.id, channel.id, channel.guild_id || null, now);
    sendPushToUser(bm.user_id, {
      type: 'reminder',
      title: `Reminder: ${author?.display_name || author?.username || 'Message'}`,
      body: (msg.content || 'Attachment').slice(0, 120),
      channelId: channel.id,
      guildId: channel.guild_id || null,
      messageId: msg.id,
      url: channel.guild_id
        ? `https://parallax.kyklos.dev/channels/${channel.guild_id}/${channel.id}`
        : `https://parallax.kyklos.dev/channels/@me/${channel.id}`,
    });
    fired++;
  }
  return fired;
}

export function runSchedulerTick() {
  let scheduled = 0;
  let reminders = 0;
  try {
    scheduled = processScheduledMessages();
  } catch (err) {
    console.error('[parallax] scheduled dispatch failed:', err.message);
  }
  try {
    reminders = processDueReminders();
  } catch (err) {
    console.error('[parallax] reminder dispatch failed:', err.message);
  }
  return { scheduled, reminders };
}
