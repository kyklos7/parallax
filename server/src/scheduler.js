import { db } from './db.js';
import { snowflake } from './util.js';
import { sendToUser, sweepTemporaryMembers } from './hub.js';
import { sendPushToUser } from './push.js';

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
  let count = 0;
  for (const u of users) {
    const nid = snowflake();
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
  let events = 0;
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
  return { events };
}
