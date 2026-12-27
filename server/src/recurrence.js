import { db } from './db.js';
import { broadcastGuild } from './hub.js';

function parseMeta(row) {
  try {
    return row.entity_metadata ? JSON.parse(row.entity_metadata) : {};
  } catch {
    return {};
  }
}

function parseRec(row) {
  try {
    return row.recurrence ? JSON.parse(row.recurrence) : null;
  } catch {
    return null;
  }
}

function eventRowPublic(row) {
  let rec = null;
  try {
    rec = row.recurrence ? JSON.parse(row.recurrence) : null;
  } catch {
    rec = null;
  }
  const meta = parseMeta(row);
  const count = db.prepare('SELECT COUNT(*) AS n FROM event_interests WHERE event_id = ?').get(row.id).n;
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
    recurrence: rec,
    parentEventId: row.parent_event_id || null,
    occurrenceIndex: row.occurrence_index || 0,
    image: row.image || null,
    interestedCount: count,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

const MAX_OCCURRENCES = 10; // future occurrences materialized per recurring series

function nextStart(prevStart, rec, occurrenceIndex) {
  const interval = rec.interval || 1;
  if (rec.frequency === 'daily') {
    return prevStart + interval * 24 * 60 * 60 * 1000;
  }
  if (rec.frequency === 'weekly') {
    const days = Array.isArray(rec.byWeekday) && rec.byWeekday.length ? rec.byWeekday.slice().sort((a, b) => a - b) : null;
    if (!days || days.length === 1) {
      return prevStart + interval * 7 * 24 * 60 * 60 * 1000;
    }
    // find next weekday in the list after prevStart
    const cur = new Date(prevStart);
    const curDay = cur.getUTCDay();
    const next = days.find((d) => d > curDay);
    if (next !== undefined) return prevStart + (next - curDay) * 24 * 60 * 60 * 1000;
    return prevStart + ((7 - curDay + days[0]) + (interval - 1) * 7) * 24 * 60 * 60 * 1000;
  }
  if (rec.frequency === 'monthly') {
    const d = new Date(prevStart);
    const targetMonth = d.getUTCMonth() + interval;
    const out = new Date(Date.UTC(d.getUTCFullYear(), targetMonth, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
    const day = Math.min(d.getUTCDate(), new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate());
    out.setUTCDate(day);
    return out.getTime();
  }
  return null;
}

/**
 * Materialize upcoming occurrences for recurring root events (no parent_event_id).
 * Children carry RSVP interest from the root; stops at recurrence.count / recurrence.until.
 */
export function materializeRecurringEvents({ guildId = null } = {}) {
  const roots = guildId
    ? db.prepare("SELECT * FROM guild_events WHERE parent_event_id IS NULL AND recurrence IS NOT NULL AND status = 'SCHEDULED' AND guild_id = ?").all(guildId)
    : db.prepare("SELECT * FROM guild_events WHERE parent_event_id IS NULL AND recurrence IS NOT NULL AND status = 'SCHEDULED'").all();
  let created = 0;
  for (const root of roots) {
    const rec = parseRec(root);
    if (!rec) continue;
    const maxCount = rec.count || null;
    const until = rec.until || null;
    const existing = db
      .prepare('SELECT * FROM guild_events WHERE parent_event_id = ? ORDER BY scheduled_start_time ASC')
      .all(root.id);
    const futureCount = existing.filter((e) => e.status === 'SCHEDULED').length;
    if (futureCount >= MAX_OCCURRENCES) continue;
    let lastStart = existing.length ? existing[existing.length - 1].scheduled_start_time : root.scheduled_start_time;
    if (lastStart < Date.now() - 24 * 60 * 60 * 1000 && existing.length) lastStart = Math.max(lastStart, Date.now());
    const duration = root.scheduled_end_time ? root.scheduled_end_time - root.scheduled_start_time : null;
    let lastIndex = existing.length ? existing[existing.length - 1].occurrence_index : (root.occurrence_index || 0);
    let guard = 0;
    while (futureCount + created < MAX_OCCURRENCES && guard < 100) {
      guard++;
      const occIndex = (lastIndex || 0) + 1;
      if (maxCount && occIndex >= maxCount) break;
      const next = nextStart(lastStart, rec, occIndex);
      if (!next) break;
      lastStart = next;
      lastIndex = occIndex;
      if (until && next > until) break;
      if (next <= Date.now() - 60 * 1000) continue; // skip past occurrences until near-now
      const id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`.padStart(20, '0');
      try {
        db.prepare(
          `INSERT INTO guild_events (id, guild_id, channel_id, creator_id, name, description, scheduled_start_time, scheduled_end_time,
             status, privacy_level, entity_type, entity_metadata, recurrence, image, created_at, updated_at, parent_event_id, occurrence_index)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
        ).run(
          id,
          root.id ? root.guild_id : root.guild_id,
          root.channel_id,
          root.creator_id,
          root.name,
          root.description || '',
          next,
          duration ? next + duration : null,
          root.privacy_level,
          root.entity_type,
          root.entity_metadata || '{}',
          root.image || null,
          Date.now(),
          Date.now(),
          root.id,
          occIndex
        );
        // carry RSVPs from root
        const interests = db.prepare('SELECT user_id, status, created_at FROM event_interests WHERE event_id = ?').all(root.id);
        const ins = db.prepare('INSERT OR IGNORE INTO event_interests (event_id, user_id, status, created_at) VALUES (?, ?, ?, ?)');
        for (const it of interests) ins.run(id, it.user_id, it.status, it.created_at);
        created++;
        const child = db.prepare('SELECT * FROM guild_events WHERE id = ?').get(id);
        broadcastGuild(root.guild_id, { type: 'GUILD_SCHEDULED_EVENT_CREATE', data: eventRowPublic(child) });
      } catch (err) {
        if (!/UNIQUE/i.test(String(err.message))) console.error('[parallax] recurrence insert failed:', err.message);
      }
    }
  }
  return created;
}

/** Cancel future scheduled occurrences when a root event is canceled/deleted. */
export function cancelFutureOccurrences(rootId, guildId) {
  const children = db
    .prepare("SELECT * FROM guild_events WHERE parent_event_id = ? AND status = 'SCHEDULED' AND scheduled_start_time >= ?")
    .all(rootId, Date.now());
  for (const child of children) {
    db.prepare('UPDATE guild_events SET status = ?, updated_at = ? WHERE id = ?').run('CANCELED', Date.now(), child.id);
    const fresh = db.prepare('SELECT * FROM guild_events WHERE id = ?').get(child.id);
    broadcastGuild(guildId, { type: 'GUILD_SCHEDULED_EVENT_UPDATE', data: eventRowPublic(fresh) });
  }
  return children.length;
}
