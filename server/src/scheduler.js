import { db, getChannelRow, getMessageRow, isMember, isDmMember } from './db.js';
import { snowflake } from './util.js';
import { messagePublic } from './serialize.js';
import { broadcastMessageEvent, sendToUser, sweepTemporaryMembers } from './hub.js';
import { canChannel, PERMS } from './perms.js';
import { processMentions } from './notify.js';
import { runAutomod } from './automod.js';
import { addThreadMember, bumpThreadActivity, isThreadMember, parseThreadMeta } from './threads.js';
import { sendPushToUser } from './push.js';
import { assertRulesAccepted } from './helpers.js';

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
  try {
    assertRulesAccepted(channel, user);
  } catch (err) {
    return failScheduled(row, err.message || 'Rules not accepted');
  }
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

function eventSummary(row) {
  let meta = {};
  let recurrence = null;
  try {
    meta = row.entity_metadata ? JSON.parse(row.entity_metadata) : {};
  } catch {
    meta = {};
  }
  try {
    recurrence = row.recurrence ? JSON.parse(row.recurrence) : null;
  } catch {
    recurrence = null;
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id || null,
    creatorId: row.creator_id,
    name: row.name,
    description: row.description || '',
    scheduledStartTime: row.scheduled_start_time,
    scheduledEndTime: row.scheduled_end_time || null,
    status: row.status,
    privacyLevel: row.privacy_level,
    entityType: row.entity_type,
    location: meta.location || null,
    recurrence,
    image: row.image || null,
    parentEventId: row.parent_event_id || null,
    occurrenceIndex: row.occurrence_index || 0,
    createdAt: row.created_at,
  };
}

function notifyEventUsers(row, kind) {
  const users = db
    .prepare("SELECT user_id FROM event_interests WHERE event_id = ? AND status IN ('interested', 'going')")
    .all(row.id);
  if (!users.length) return 0;
  const now = Date.now();
  const title =
    kind === 'start'
      ? `Event starting now: ${row.name}`
      : kind === 'end'
        ? `Event ended: ${row.name}`
        : `Event starting soon: ${row.name}`;
  const body =
    kind === 'start' ? 'The scheduled event has started.' : kind === 'end' ? 'The scheduled event has ended.' : 'Starts in 10 minutes.';
  const notifType = kind === 'start' ? 'EVENT_START' : kind === 'end' ? 'EVENT_END' : 'EVENT_STARTING_SOON';
  const url = row.channel_id
    ? `https://parallax.kyklos.dev/channels/${row.guild_id}/${row.channel_id}`
    : `https://parallax.kyklos.dev/events/${row.guild_id}`;
  const summary = eventSummary(row);
  const ins = db.prepare(
    'INSERT INTO user_notifications (id, user_id, type, title, body, data, created_at, read) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'
  );
  let count = 0;
  for (const u of users) {
    const nid = snowflake();
    const payload = { eventId: row.id, guildId: row.guild_id, kind, event: summary };
    ins.run(nid, u.user_id, notifType, title, body, JSON.stringify(payload), now);
    sendToUser(u.user_id, {
      type: 'GUILD_SCHEDULED_EVENT_NOTIFY',
      data: { kind, event: summary, notification: { id: nid, type: notifType, title, body, createdAt: now } },
    });
    sendPushToUser(u.user_id, {
      type: 'event',
      title,
      body,
      url,
      eventId: row.id,
      guildId: row.guild_id,
      channelId: row.channel_id || null,
    });
    count++;
  }
  return count;
}

export function processEventNotifications() {
  const now = Date.now();
  let fired = 0;
  // 10-minute pre-start notification
  const pre = db
    .prepare("SELECT * FROM guild_events WHERE status = 'SCHEDULED' AND pre_notified = 0 AND scheduled_start_time > ? AND scheduled_start_time <= ?")
    .all(now, now + 10 * 60 * 1000);
  for (const row of pre) {
    db.prepare('UPDATE guild_events SET pre_notified = 1 WHERE id = ?').run(row.id);
    fired += notifyEventUsers(row, 'pre');
  }
  // start notification (window: started within the last 10 minutes)
  const start = db
    .prepare("SELECT * FROM guild_events WHERE start_notified = 0 AND status IN ('SCHEDULED', 'ACTIVE') AND scheduled_start_time <= ? AND scheduled_start_time >= ?")
    .all(now, now - 10 * 60 * 1000);
  for (const row of start) {
    db.prepare('UPDATE guild_events SET start_notified = 1, pre_notified = 1 WHERE id = ?').run(row.id);
    fired += notifyEventUsers(row, 'start');
  }
  // end notification (window: ended within the last 10 minutes)
  const ended = db
    .prepare(
      "SELECT * FROM guild_events WHERE end_notified = 0 AND status != 'CANCELED' AND scheduled_end_time IS NOT NULL AND scheduled_end_time <= ? AND scheduled_end_time >= ?"
    )
    .all(now, now - 10 * 60 * 1000);
  for (const row of ended) {
    db.prepare('UPDATE guild_events SET end_notified = 1 WHERE id = ?').run(row.id);
    fired += notifyEventUsers(row, 'end');
  }
  return fired;
}

export function runSchedulerTick() {
  let scheduled = 0;
  let reminders = 0;
  let events = 0;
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
  try {
    events = processEventNotifications();
  } catch (err) {
    console.error('[parallax] event notification failed:', err.message);
  }
  try {
    sweepTemporaryMembers();
  } catch (err) {
    console.error('[parallax] temp member sweep failed:', err.message);
  }
  return { scheduled, reminders, events };
}
