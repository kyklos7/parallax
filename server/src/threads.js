import { db, getChannelRow, guildMemberIds } from './db.js';

export const DEFAULT_AUTO_ARCHIVE = 10080; // minutes (7d)
export const AUTO_ARCHIVE_VALUES = new Set([60, 3600, 14400, 43200, 86400, 43200, 10080]);
export const THREAD_TYPE_PUBLIC = 11;
export const THREAD_TYPE_PRIVATE = 12;

export function parseThreadMeta(row) {
  let raw = {};
  try {
    raw = row?.thread_metadata ? JSON.parse(row.thread_metadata) : {};
  } catch {
    raw = {};
  }
  const archived = !!raw.archived;
  const autoArchiveDuration = AUTO_ARCHIVE_VALUES.has(Number(raw.autoArchiveDuration))
    ? Number(raw.autoArchiveDuration)
    : DEFAULT_AUTO_ARCHIVE;
  const lastActivityAt = Number(raw.lastActivityAt) || row?.created_at || Date.now();
  const archiveTimestamp = raw.archiveTimestamp
    ? Number(raw.archiveTimestamp)
    : lastActivityAt + autoArchiveDuration * 60 * 1000;
  return {
    archived,
    locked: !!raw.locked,
    pinned: !!raw.pinned,
    autoArchiveDuration,
    archiveTimestamp,
    lastActivityAt,
    messageCount: Number(raw.messageCount) || 0,
    appliedTags: Array.isArray(raw.appliedTags) ? raw.appliedTags.map(String) : [],
    ownerId: raw.ownerId || row?.owner_id || null,
  };
}

export function writeThreadMeta(threadId, meta) {
  db.prepare('UPDATE channels SET thread_metadata = ? WHERE id = ?').run(JSON.stringify(meta), threadId);
  return getChannelRow(threadId);
}

export function updateThreadMeta(threadId, patch) {
  const row = getChannelRow(threadId);
  if (!row) return null;
  const meta = { ...parseThreadMeta(row), ...patch };
  if (patch.archived === true) meta.archiveTimestamp = Date.now();
  if (patch.archived === false) {
    meta.archiveTimestamp = Date.now() + meta.autoArchiveDuration * 60 * 1000;
  }
  return writeThreadMeta(threadId, meta);
}

export function isThreadMember(threadId, userId) {
  return !!db
    .prepare('SELECT 1 AS ok FROM thread_members WHERE channel_id = ? AND user_id = ?')
    .get(threadId, userId);
}

export function threadMemberRows(threadId) {
  return db
    .prepare('SELECT user_id, joined_at FROM thread_members WHERE channel_id = ? ORDER BY joined_at ASC')
    .all(threadId)
    .map((r) => ({ userId: r.user_id, joinedAt: r.joined_at }));
}

export function addThreadMember(threadId, userId) {
  const res = db
    .prepare('INSERT OR IGNORE INTO thread_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)')
    .run(threadId, userId, Date.now());
  return res.changes > 0;
}

export function removeThreadMember(threadId, userId) {
  const res = db.prepare('DELETE FROM thread_members WHERE channel_id = ? AND user_id = ?').run(threadId, userId);
  return res.changes > 0;
}

/** Update thread activity + message count, auto-unarchive if a message lands in an archived unlocked thread. */
export function bumpThreadActivity(threadRow) {
  if (!threadRow || ![11, 12].includes(threadRow.type)) return { row: threadRow, meta: null, unarchived: false };
  const meta = parseThreadMeta(threadRow);
  meta.lastActivityAt = Date.now();
  meta.messageCount = (meta.messageCount || 0) + 1;
  meta.archiveTimestamp = meta.lastActivityAt + meta.autoArchiveDuration * 60 * 1000;
  let unarchived = false;
  if (meta.archived && !meta.locked) {
    meta.archived = false;
    unarchived = true;
  }
  const row = writeThreadMeta(threadRow.id, meta);
  return { row, meta, unarchived };
}

export function threadCountsForGuild(guildId, viewerId, canView) {
  const rows = db.prepare("SELECT * FROM channels WHERE guild_id = ? AND type IN (11, 12)").all(guildId);
  const counts = {};
  for (const row of rows) {
    if (canView && !canView(row)) continue;
    if (parseThreadMeta(row).archived) continue;
    if (!row.parent_id) continue;
    counts[row.parent_id] = (counts[row.parent_id] || 0) + 1;
  }
  return counts;
}
