import express from 'express';
import { db, getUserRow, isMember, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { userWithLivePresence } from '../serialize.js';
import { broadcastGuild } from '../hub.js';
import { requireGuildMember } from '../helpers.js';
import { PERMS, canGuild, requireGuildPerm } from '../perms.js';
import { cancelFutureOccurrences, materializeRecurringEvents } from '../recurrence.js';

const router = express.Router();

const VALID_STATUS = new Set(['SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELED']);
const VALID_ENTITY = new Set([1, 2, 3]);
const VALID_FREQ = new Set(['daily', 'weekly', 'monthly']);
const VALID_INTEREST = new Set(['interested', 'going', 'no']);

function parseRecurrence(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') throw httpError(400, 'recurrence must be an object or null');
  const frequency = String(value.frequency || '');
  if (!VALID_FREQ.has(frequency)) throw httpError(400, 'recurrence.frequency must be daily, weekly or monthly');
  const interval = value.interval === undefined ? 1 : Number(value.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 52) {
    throw httpError(400, 'recurrence.interval must be 1-52');
  }
  const out = { frequency, interval };
  if (value.count !== undefined && value.count !== null) {
    const count = Number(value.count);
    if (!Number.isInteger(count) || count < 1 || count > 100) throw httpError(400, 'recurrence.count must be 1-100');
    out.count = count;
  }
  if (value.byWeekday !== undefined && value.byWeekday !== null) {
    if (!Array.isArray(value.byWeekday)) throw httpError(400, 'recurrence.byWeekday must be an array');
    const days = [...new Set(value.byWeekday.map(Number))];
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw httpError(400, 'recurrence.byWeekday values must be 0-6');
    out.byWeekday = days;
  }
  if (value.until !== undefined && value.until !== null) {
    const until = Number(value.until);
    if (!Number.isFinite(until) || until <= 0) throw httpError(400, 'recurrence.until must be a timestamp');
    out.until = Math.trunc(until);
  }
  return out;
}

function parseMetadata(row) {
  try {
    return row.entity_metadata ? JSON.parse(row.entity_metadata) : {};
  } catch {
    return {};
  }
}

function parseRecurrenceStored(row) {
  try {
    return row.recurrence ? JSON.parse(row.recurrence) : null;
  } catch {
    return null;
  }
}

function interestStats(eventId, viewerId) {
  const interested = db
    .prepare("SELECT COUNT(*) AS n FROM event_interests WHERE event_id = ? AND status IN ('interested', 'going')")
    .get(eventId).n;
  const me = viewerId
    ? db.prepare('SELECT status FROM event_interests WHERE event_id = ? AND user_id = ?').get(eventId, viewerId)
    : null;
  return { interestedCount: interested, userInterest: me ? me.status : null };
}

function eventPublic(row, viewerId = null) {
  if (!row) return null;
  const creator = getUserRow(row.creator_id);
  const meta = parseMetadata(row);
  const stats = interestStats(row.id, viewerId);
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id || null,
    creatorId: row.creator_id,
    creator: creator ? userWithLivePresence(creator) : null,
    name: row.name,
    description: row.description || '',
    scheduledStartTime: row.scheduled_start_time,
    scheduledEndTime: row.scheduled_end_time || null,
    status: row.status,
    privacyLevel: row.privacy_level,
    entityType: row.entity_type,
    location: meta.location || null,
    recurrence: parseRecurrenceStored(row),
    parentEventId: row.parent_event_id || null,
    occurrenceIndex: row.occurrence_index || 0,
    image: row.image || null,
    interestedCount: stats.interestedCount,
    userInterest: stats.userInterest,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function validateBody(guildId, body, existing = null, userId = null) {
  const out = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name') || !existing) {
    out.name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    out.description = typeof body.description === 'string' ? body.description.trim().slice(0, 1000) : '';
  }
  if (Object.prototype.hasOwnProperty.call(body, 'channelId')) {
    let channelId = body.channelId === null ? null : String(body.channelId);
    if (channelId) {
      const ch = db.prepare('SELECT * FROM channels WHERE id = ?').get(channelId);
      if (!ch || ch.guild_id !== guildId) throw httpError(400, 'Invalid channelId');
      if (![0, 2, 13, 15].includes(ch.type)) throw httpError(400, 'Events require a text, voice, stage or forum channel');
    }
    out.channelId = channelId;
  } else if (!existing) {
    out.channelId = null;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'scheduledStartTime') || !existing) {
    const n = Number(body.scheduledStartTime);
    if (!Number.isFinite(n) || n <= 0) throw httpError(400, 'scheduledStartTime must be a timestamp');
    out.scheduledStartTime = Math.trunc(n);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'scheduledEndTime')) {
    if (body.scheduledEndTime === null || body.scheduledEndTime === '') out.scheduledEndTime = null;
    else {
      const n = Number(body.scheduledEndTime);
      if (!Number.isFinite(n) || n <= 0) throw httpError(400, 'scheduledEndTime must be a timestamp or null');
      out.scheduledEndTime = Math.trunc(n);
    }
  }
  const start = out.scheduledStartTime ?? existing?.scheduled_start_time;
  const end = out.scheduledEndTime !== undefined ? out.scheduledEndTime : existing?.scheduled_end_time;
  if (end && end < start) throw httpError(400, 'scheduledEndTime must be after scheduledStartTime');
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    const status = String(body.status || '').toUpperCase();
    if (!VALID_STATUS.has(status)) throw httpError(400, 'Invalid status');
    out.status = status;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'privacyLevel')) {
    const p = Number(body.privacyLevel);
    if (p !== 2) throw httpError(400, 'privacyLevel must be 2 (guild only)');
    out.privacyLevel = 2;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'entityType')) {
    const et = Number(body.entityType);
    if (!VALID_ENTITY.has(et)) throw httpError(400, 'entityType must be 1, 2 or 3');
    out.entityType = et;
  }
  if (!existing) {
    if (out.entityType === undefined) out.entityType = out.channelId ? 2 : 3;
  }
  const entityType = out.entityType ?? existing?.entity_type ?? 3;
  if (Object.prototype.hasOwnProperty.call(body, 'location') || !existing) {
    const location = typeof body.location === 'string' ? body.location.trim().slice(0, 200) : null;
    if (entityType === 3 && !location) throw httpError(400, 'location is required for external events');
    out.entityMetadata = { location: location || null };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'recurrence')) {
    out.recurrence = parseRecurrence(body.recurrence);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'image')) {
    out.image = typeof body.image === 'string' ? body.image.trim().slice(0, 512) || null : null;
  }
  return out;
}

const COLUMN = {
  name: 'name',
  description: 'description',
  channelId: 'channel_id',
  scheduledStartTime: 'scheduled_start_time',
  scheduledEndTime: 'scheduled_end_time',
  status: 'status',
  privacyLevel: 'privacy_level',
  entityType: 'entity_type',
  entityMetadata: 'entity_metadata',
  recurrence: 'recurrence',
  image: 'image',
};

router.get('/api/guilds/:id/events', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  materializeRecurringEvents({ guildId: req.params.id });
  const now = Date.now();
  const upcoming = req.query.upcoming === 'true' || req.query.upcoming === '1';
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status.toUpperCase() : null;
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const before = req.query.before !== undefined ? Number(req.query.before) : null;
  let sql = 'SELECT * FROM guild_events WHERE guild_id = ?';
  const params = [req.params.id];
  if (upcoming) {
    sql += " AND status IN ('SCHEDULED', 'ACTIVE') AND COALESCE(scheduled_end_time, scheduled_start_time) >= ?";
    params.push(now);
  }
  if (status) {
    if (!VALID_STATUS.has(status)) throw httpError(400, 'Invalid status');
    sql += ' AND status = ?';
    params.push(status);
  }
  if (before !== null && Number.isFinite(before)) {
    sql += ' AND scheduled_start_time < ?';
    params.push(before);
  }
  sql += ' ORDER BY scheduled_start_time ASC LIMIT ?';
  params.push(limit);
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map((r) => eventPublic(r, req.user.id)));
});

router.get('/api/users/@me/events/upcoming', authRequired, (req, res) => {
  materializeRecurringEvents();
  const now = Date.now();
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const rows = db
    .prepare(
      `SELECT e.* FROM guild_events e JOIN guild_members gm ON gm.guild_id = e.guild_id AND gm.user_id = ?
       WHERE e.status IN ('SCHEDULED', 'ACTIVE') AND COALESCE(e.scheduled_end_time, e.scheduled_start_time) >= ?
       ORDER BY e.scheduled_start_time ASC LIMIT ?`
    )
    .all(req.user.id, now, limit);
  res.json(rows.map((r) => eventPublic(r, req.user.id)));
});

router.post('/api/guilds/:id/events', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (!canGuild(guild.id, req.user.id, PERMS.CREATE_EVENTS) && !canGuild(guild.id, req.user.id, PERMS.MANAGE_EVENTS)) {
    throw httpError(403, 'Missing Permissions');
  }
  const body = req.body || {};
  const fields = validateBody(guild.id, body, null, req.user.id);
  const id = snowflake();
  const now = Date.now();
  const status = fields.status || 'SCHEDULED';
  db.prepare(
    `INSERT INTO guild_events (id, guild_id, channel_id, creator_id, name, description, scheduled_start_time, scheduled_end_time,
       status, privacy_level, entity_type, entity_metadata, recurrence, image, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    guild.id,
    fields.channelId || null,
    req.user.id,
    fields.name,
    fields.description || '',
    fields.scheduledStartTime,
    fields.scheduledEndTime ?? null,
    status,
    fields.privacyLevel ?? 2,
    fields.entityType ?? 3,
    JSON.stringify(fields.entityMetadata || {}),
    fields.recurrence ? JSON.stringify(fields.recurrence) : null,
    fields.image || null,
    now,
    now
  );
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ?').get(id);
  const payload = eventPublic(row, req.user.id);
  writeAudit(guild.id, req.user.id, 'EVENT_CREATE', id, 'event', { name: fields.name, scheduledStartTime: fields.scheduledStartTime });
  broadcastGuild(guild.id, { type: 'GUILD_SCHEDULED_EVENT_CREATE', data: payload });
  if (fields.recurrence) materializeRecurringEvents({ guildId: guild.id });
  res.status(201).json(payload);
});

router.get('/api/guilds/:id/events/:eventId', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, req.params.id);
  if (!row) throw httpError(404, 'Unknown Event');
  res.json(eventPublic(row, req.user.id));
});

router.patch('/api/guilds/:id/events/:eventId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, guild.id);
  if (!row) throw httpError(404, 'Unknown Event');
  if (row.creator_id !== req.user.id) requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EVENTS);
  const body = req.body || {};
  const fields = validateBody(guild.id, body, row, req.user.id);
  const sets = [];
  const args = [];
  const changes = {};
  for (const [key, column] of Object.entries(COLUMN)) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
    let value = fields[key];
    if (key === 'entityMetadata' || key === 'recurrence') value = value ? JSON.stringify(value) : null;
    sets.push(`${column} = ?`);
    args.push(value);
    changes[key] = { before: key === 'entityMetadata' ? parseMetadata(row) : key === 'recurrence' ? parseRecurrenceStored(row) : row[column] ?? null, after: fields[key] };
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    args.push(Date.now());
    db.prepare(`UPDATE guild_events SET ${sets.join(', ')} WHERE id = ?`).run(...args, row.id);
    writeAudit(guild.id, req.user.id, 'EVENT_UPDATE', row.id, 'event', changes, body.reason || null);
  }
  const fresh = db.prepare('SELECT * FROM guild_events WHERE id = ?').get(row.id);
  const payload = eventPublic(fresh, req.user.id);
  broadcastGuild(guild.id, { type: 'GUILD_SCHEDULED_EVENT_UPDATE', data: payload });
  if (fresh.status === 'CANCELED') cancelFutureOccurrences(fresh.id, guild.id);
  else if (fresh.recurrence && fresh.status === 'SCHEDULED' && !fresh.parent_event_id) materializeRecurringEvents({ guildId: guild.id });
  res.json(payload);
});

router.delete('/api/guilds/:id/events/:eventId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, guild.id);
  if (!row) throw httpError(404, 'Unknown Event');
  if (row.creator_id !== req.user.id) requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EVENTS);
  if (!row.parent_event_id) cancelFutureOccurrences(row.id, guild.id);
  db.prepare('DELETE FROM guild_events WHERE id = ?').run(row.id);
  writeAudit(guild.id, req.user.id, 'EVENT_DELETE', row.id, 'event', { name: row.name });
  broadcastGuild(guild.id, { type: 'GUILD_SCHEDULED_EVENT_DELETE', data: { guildId: guild.id, eventId: row.id } });
  res.status(204).end();
});

router.get('/api/guilds/:id/events/:eventId/interested', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, req.params.id);
  if (!row) throw httpError(404, 'Unknown Event');
  const rows = db
    .prepare('SELECT * FROM event_interests WHERE event_id = ? ORDER BY created_at ASC')
    .all(row.id);
  res.json(
    rows.map((r) => {
      const u = getUserRow(r.user_id);
      return { user: u ? userWithLivePresence(u) : null, status: r.status, createdAt: r.created_at };
    })
  );
});

router.put('/api/guilds/:id/events/:eventId/interested', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, guild.id);
  if (!row) throw httpError(404, 'Unknown Event');
  const status = req.body && req.body.status !== undefined ? String(req.body.status) : 'interested';
  if (!VALID_INTEREST.has(status)) throw httpError(400, 'status must be interested, going or no');
  db.prepare(
    `INSERT INTO event_interests (event_id, user_id, status, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status`
  ).run(row.id, req.user.id, status, Date.now());
  // carry RSVP to future occurrences of a recurring root event
  if (!row.parent_event_id) {
    const children = db
      .prepare("SELECT id FROM guild_events WHERE parent_event_id = ? AND status = 'SCHEDULED' AND scheduled_start_time >= ?")
      .all(row.id, Date.now());
    const ins = db.prepare(
      `INSERT INTO event_interests (event_id, user_id, status, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status`
    );
    for (const c of children) ins.run(c.id, req.user.id, status, Date.now());
  }
  const stats = interestStats(row.id, req.user.id);
  broadcastGuild(guild.id, {
    type: 'GUILD_SCHEDULED_EVENT_USER_ADD',
    data: { guildId: guild.id, eventId: row.id, userId: req.user.id, status, interestedCount: stats.interestedCount },
  });
  res.json({ eventId: row.id, userId: req.user.id, status, ...stats });
});

router.delete('/api/guilds/:id/events/:eventId/interested', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const row = db.prepare('SELECT * FROM guild_events WHERE id = ? AND guild_id = ?').get(req.params.eventId, guild.id);
  if (!row) throw httpError(404, 'Unknown Event');
  const removed = db
    .prepare('DELETE FROM event_interests WHERE event_id = ? AND user_id = ?')
    .run(row.id, req.user.id).changes;
  if (!row.parent_event_id) {
    const children = db
      .prepare("SELECT id FROM guild_events WHERE parent_event_id = ? AND status = 'SCHEDULED' AND scheduled_start_time >= ?")
      .all(row.id, Date.now());
    for (const c of children) {
      db.prepare('DELETE FROM event_interests WHERE event_id = ? AND user_id = ?').run(c.id, req.user.id);
    }
  }
  const stats = interestStats(row.id, req.user.id);
  if (removed) {
    broadcastGuild(guild.id, {
      type: 'GUILD_SCHEDULED_EVENT_USER_REMOVE',
      data: { guildId: guild.id, eventId: row.id, userId: req.user.id, interestedCount: stats.interestedCount },
    });
  }
  res.status(204).end();
});

export default router;
