import express from 'express';
import {
  db,
  getChannelRow,
  getGuildRow,
  getUserRow,
  isMember,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, clampInt, httpError, snowflake } from '../util.js';
import { channelPublic, emojiPublic, userWithLivePresence } from '../serialize.js';
import {
  applyChannelViewDiffs,
  broadcastChannel,
  broadcastMessageEvent,
  broadcastUsers,
  channelViewers,
  sendToUser,
  snapshotGuildChannelViewers,
} from '../hub.js';
import {
  AUTO_ARCHIVE_VALUES,
  DEFAULT_AUTO_ARCHIVE,
  addThreadMember,
  isThreadMember,
  parseThreadMeta,
  removeThreadMember,
  threadMemberRows,
  updateThreadMeta,
} from '../threads.js';
import {
  requireChannelAccess,
  requireChannelPerm,
  requireGuildMember,
  assertRulesAccepted,
} from '../helpers.js';
import { PERMS, canChannel, requireGuildPerm } from '../perms.js';
import { processMentions } from '../notify.js';
import { insertSystemMessage, usernameOf } from '../system.js';

const router = express.Router();

function tagPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    channelId: row.channel_id,
    guildId: row.guild_id,
    name: row.name,
    emoji: row.emoji || null,
    moderated: !!row.moderated,
    position: row.position,
    createdAt: row.created_at,
  };
}

function getThreadInParent(parentId, threadId) {
  const thread = getChannelRow(threadId);
  if (!thread || ![11, 12].includes(thread.type) || thread.parent_id !== parentId) {
    throw httpError(404, 'Unknown Thread');
  }
  return thread;
}

function validateTags(forumChannelId, appliedTags) {
  if (appliedTags === undefined) return undefined;
  if (!Array.isArray(appliedTags)) throw httpError(400, 'appliedTags must be an array');
  const ids = [...new Set(appliedTags.map(String))].slice(0, 5);
  for (const id of ids) {
    const tag = db.prepare('SELECT 1 AS ok FROM forum_tags WHERE id = ? AND channel_id = ?').get(id, forumChannelId);
    if (!tag) throw httpError(400, 'Invalid tag id');
  }
  return ids;
}

function canEditThread(thread, userId) {
  if (thread.owner_id === userId) return true;
  return canChannel(thread, userId, PERMS.MANAGE_THREADS) || canChannel(thread, userId, PERMS.MANAGE_CHANNELS);
}

function visibleThread(row, userId) {
  return canChannel(row, userId, PERMS.VIEW_CHANNEL);
}

function sortThreads(rows, sort) {
  const withMeta = rows.map((row) => ({ row, meta: parseThreadMeta(row) }));
  if (sort === 'pinned') {
    withMeta.sort((a, b) => (Number(b.meta.pinned) - Number(a.meta.pinned)) || (b.meta.lastActivityAt - a.meta.lastActivityAt));
  } else if (sort === 'latest_activity') {
    withMeta.sort((a, b) => b.meta.lastActivityAt - a.meta.lastActivityAt);
  } else {
    withMeta.sort((a, b) => b.row.created_at - a.row.created_at);
  }
  return withMeta.map((x) => x.row);
}

// ---------------------------------------------------------------------------
// Thread creation (also forum posts)
// ---------------------------------------------------------------------------

router.post('/api/channels/:id/threads', authRequired, (req, res) => {
  const parent = requireChannelAccess(req.params.id, req.user.id);
  if (!parent.guild_id) throw httpError(400, 'Threads are only available in server channels');
  assertRulesAccepted(parent, req.user);
  if (![0, 5, 15, 16].includes(parent.type)) throw httpError(400, 'Threads are not supported in this channel type');
  requireChannelPerm(parent, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  const body = req.body || {};
  const isForum = parent.type === 15;
  const type = isForum ? 11 : body.type === 12 ? 12 : 11;
  if (type === 12 && !canChannel(parent, req.user.id, PERMS.CREATE_PRIVATE_THREADS) && !canChannel(parent, req.user.id, PERMS.MANAGE_THREADS)) {
    throw httpError(403, 'Missing Permissions');
  }
  const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
  const appliedTags = isForum ? validateTags(parent.id, body.appliedTags) || [] : [];
  let autoArchiveDuration = DEFAULT_AUTO_ARCHIVE;
  if (body.autoArchiveDuration !== undefined) {
    const n = Number(body.autoArchiveDuration);
    if (!AUTO_ARCHIVE_VALUES.has(n)) throw httpError(400, 'Invalid autoArchiveDuration');
    autoArchiveDuration = n;
  }
  const pinned = isForum && body.pinned && canChannel(parent, req.user.id, PERMS.MANAGE_THREADS) ? true : false;
  const now = Date.now();
  const id = snowflake();
  const meta = {
    archived: false,
    locked: !!body.locked && canChannel(parent, req.user.id, PERMS.MANAGE_THREADS),
    pinned,
    autoArchiveDuration,
    archiveTimestamp: now + autoArchiveDuration * 60 * 1000,
    lastActivityAt: now,
    messageCount: 0,
    appliedTags,
    ownerId: req.user.id,
  };
  const maxPos =
    db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM channels WHERE guild_id = ?').get(parent.guild_id).m + 1;
  const content = body.content === undefined ? '' : String(body.content).trim();
  if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');
  const create = db.transaction(() => {
    db.prepare(
      `INSERT INTO channels (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at)
       VALUES (?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?)`
    ).run(id, parent.guild_id, name, type, maxPos, parent.id, req.user.id, JSON.stringify(meta), now);
    addThreadMember(id, req.user.id);
    if (content) {
      meta.messageCount = 1;
      db.prepare('UPDATE channels SET thread_metadata = ? WHERE id = ?').run(JSON.stringify(meta), id);
      db.prepare(
        `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce)
         VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL)`
      ).run(snowflake(), id, req.user.id, content, now);
    }
  });
  create();
  const threadRow = getChannelRow(id);
  const payload = channelPublic(threadRow);
  broadcastChannel(threadRow, { type: 'CHANNEL_CREATE', data: payload });
  broadcastChannel(parent, { type: 'THREAD_UPDATE', data: { guildId: parent.guild_id, thread: payload } });
  if (!isForum) {
    const sysMsg = insertSystemMessage({
      channel: parent,
      actorId: req.user.id,
      kind: 'thread_created',
      payload: {
        threadId: id,
        name,
        userId: req.user.id,
        username: usernameOf(req.user.id),
        messageCount: content ? 1 : 0,
        contentType: content ? 'text' : null,
      },
    });
    if (sysMsg) broadcastMessageEvent(parent, 'MESSAGE_CREATE', sysMsg);
  }
  if (content) {
    const msgRow = db
      .prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at ASC LIMIT 1')
      .get(id);
    if (msgRow) {
      processMentions(msgRow, threadRow);
      broadcastMessageEvent(threadRow, 'MESSAGE_CREATE', msgRow);
    }
  }
  res.status(201).json(payload);
});

// ---------------------------------------------------------------------------
// Thread listing
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/threads', authRequired, (req, res) => {
  const parent = requireChannelAccess(req.params.id, req.user.id);
  if (!parent.guild_id) throw httpError(400, 'Threads are only available in server channels');
  let rows = db
    .prepare('SELECT * FROM channels WHERE parent_id = ? AND type IN (11, 12)')
    .all(parent.id)
    .filter((row) => visibleThread(row, req.user.id));
  const archivedParam = req.query.archived;
  if (archivedParam === 'true' || archivedParam === 'false') {
    const want = archivedParam === 'true';
    rows = rows.filter((row) => parseThreadMeta(row).archived === want);
  }
  const tag = typeof req.query.tag === 'string' && req.query.tag ? req.query.tag : null;
  if (tag) rows = rows.filter((row) => parseThreadMeta(row).appliedTags.includes(tag));
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'creation_date';
  res.json(sortThreads(rows, sort).map(channelPublic));
});

router.get('/api/guilds/:id/threads', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  let rows = db
    .prepare('SELECT * FROM channels WHERE guild_id = ? AND type IN (11, 12)')
    .all(req.params.id)
    .filter((row) => visibleThread(row, req.user.id));
  const archivedParam = req.query.archived;
  if (archivedParam === 'true' || archivedParam === 'false') {
    const want = archivedParam === 'true';
    rows = rows.filter((row) => parseThreadMeta(row).archived === want);
  }
  const filter = req.query.filter;
  if (filter === 'active') rows = rows.filter((row) => !parseThreadMeta(row).archived);
  else if (filter === 'archived') rows = rows.filter((row) => parseThreadMeta(row).archived);
  const tag = typeof req.query.tag === 'string' && req.query.tag ? req.query.tag : null;
  if (tag) rows = rows.filter((row) => parseThreadMeta(row).appliedTags.includes(tag));
  const parentId = typeof req.query.parentId === 'string' && req.query.parentId ? req.query.parentId : null;
  if (parentId) rows = rows.filter((row) => row.parent_id === parentId);
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'latest_activity';
  res.json(sortThreads(rows, sort).map(channelPublic));
});

// ---------------------------------------------------------------------------
// Thread update: rename / archive / unarchive / lock / pin / tags
// ---------------------------------------------------------------------------

router.patch('/api/channels/:id/threads/:threadId', authRequired, (req, res) => {
  const parent = requireChannelAccess(req.params.id, req.user.id);
  if (!parent.guild_id) throw httpError(400, 'Threads are only available in server channels');
  const thread = getThreadInParent(parent.id, req.params.threadId);
  if (!visibleThread(thread, req.user.id)) throw httpError(403, 'Missing Access');
  if (!canEditThread(thread, req.user.id)) throw httpError(403, 'Missing Permissions');
  const body = req.body || {};
  const meta = parseThreadMeta(thread);
  const changes = {};
  let name = thread.name;

  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
    sets.push('name = ?');
    args.push(name);
    changes.name = { before: thread.name, after: name };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'archived')) {
    if (typeof body.archived !== 'boolean') throw httpError(400, 'archived must be a boolean');
    changes.archived = { before: meta.archived, after: body.archived };
    meta.archived = body.archived;
    if (body.archived) meta.archiveTimestamp = Date.now();
    else meta.archiveTimestamp = Date.now() + meta.autoArchiveDuration * 60 * 1000;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'locked')) {
    if (typeof body.locked !== 'boolean') throw httpError(400, 'locked must be a boolean');
    if (body.locked && thread.owner_id !== req.user.id && !canChannel(thread, req.user.id, PERMS.MANAGE_THREADS)) {
      throw httpError(403, 'Missing Permissions');
    }
    changes.locked = { before: meta.locked, after: body.locked };
    meta.locked = body.locked;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'pinned')) {
    if (typeof body.pinned !== 'boolean') throw httpError(400, 'pinned must be a boolean');
    if (!canChannel(thread, req.user.id, PERMS.MANAGE_THREADS)) throw httpError(403, 'Missing Permissions');
    if (parent.type !== 15) throw httpError(400, 'Pinning is only available for forum posts');
    changes.pinned = { before: meta.pinned, after: body.pinned };
    meta.pinned = body.pinned;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'autoArchiveDuration')) {
    const n = Number(body.autoArchiveDuration);
    if (!AUTO_ARCHIVE_VALUES.has(n)) throw httpError(400, 'Invalid autoArchiveDuration');
    changes.autoArchiveDuration = { before: meta.autoArchiveDuration, after: n };
    meta.autoArchiveDuration = n;
    meta.archiveTimestamp = meta.lastActivityAt + n * 60 * 1000;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'appliedTags')) {
    if (parent.type !== 15) throw httpError(400, 'Tags are only available for forum posts');
    const tags = validateTags(parent.id, body.appliedTags);
    changes.appliedTags = { before: meta.appliedTags, after: tags };
    meta.appliedTags = tags;
  }
  const tx = db.transaction(() => {
    if (sets.length) db.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).run(...args, thread.id);
    db.prepare('UPDATE channels SET thread_metadata = ? WHERE id = ?').run(JSON.stringify(meta), thread.id);
  });
  tx();
  if (Object.keys(changes).length) {
    writeAudit(parent.guild_id, req.user.id, 'THREAD_UPDATE', thread.id, 'thread', changes, body.reason || null);
  }
  const fresh = getChannelRow(thread.id);
  const payload = { guildId: parent.guild_id, thread: channelPublic(fresh) };
  broadcastChannel(fresh, { type: 'THREAD_UPDATE', data: payload });
  broadcastChannel(parent, { type: 'THREAD_UPDATE', data: payload });
  res.json(channelPublic(fresh));
});

// ---------------------------------------------------------------------------
// Thread members
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/threads/:threadId/members', authRequired, (req, res) => {
  const thread = getThreadInParent(req.params.id, req.params.threadId);
  requireChannelAccess(thread.id, req.user.id);
  const members = threadMemberRows(thread.id).map((m) => {
    const user = getUserRow(m.userId);
    return { userId: m.userId, joinedAt: m.joinedAt, user: user ? userWithLivePresence(user) : null };
  });
  res.json({ threadId: thread.id, members });
});

function addMemberToThread(req, res, targetUserId) {
  const thread = getThreadInParent(req.params.id, req.params.threadId);
  requireChannelAccess(thread.id, req.user.id);
  if (!isMember(thread.guild_id, targetUserId)) throw httpError(404, 'Unknown Member');
  const self = targetUserId === req.user.id;
  if (!self && thread.owner_id !== req.user.id && !canChannel(thread, req.user.id, PERMS.MANAGE_THREADS)) {
    throw httpError(403, 'Missing Permissions');
  }
  if (!self && thread.type === 12 && !isThreadMember(thread.id, req.user.id) && !canChannel(thread, req.user.id, PERMS.MANAGE_THREADS)) {
    throw httpError(403, 'Missing Access');
  }
  const before = channelViewers(thread);
  const added = addThreadMember(thread.id, targetUserId);
  const after = channelViewers(thread);
  for (const uid of after) {
    if (!before.has(uid)) sendToUser(uid, { type: 'CHANNEL_CREATE', data: channelPublic(thread) });
  }
  if (added) {
    broadcastUsers(after, {
      type: 'THREAD_MEMBERS_UPDATE',
      data: { guildId: thread.guild_id, threadId: thread.id, added: [targetUserId], removed: [] },
    });
  }
  const row = db
    .prepare('SELECT user_id, joined_at FROM thread_members WHERE channel_id = ? AND user_id = ?')
    .get(thread.id, targetUserId);
  res.json({ threadId: thread.id, userId: targetUserId, joinedAt: row?.joined_at || null });
}

router.put('/api/channels/:id/threads/:threadId/members/:userId', authRequired, (req, res) => {
  addMemberToThread(req, res, req.params.userId);
});
router.post('/api/channels/:id/threads/:threadId/members', authRequired, (req, res) => {
  const target = String((req.body || {}).userId || req.user.id);
  addMemberToThread(req, res, target);
});

function removeMemberFromThread(req, res, targetUserId) {
  const thread = getThreadInParent(req.params.id, req.params.threadId);
  requireChannelAccess(thread.id, req.user.id);
  const self = targetUserId === req.user.id;
  if (!self && thread.owner_id !== req.user.id && !canChannel(thread, req.user.id, PERMS.MANAGE_THREADS)) {
    throw httpError(403, 'Missing Permissions');
  }
  if (thread.owner_id === targetUserId) throw httpError(400, 'Thread owner cannot leave');
  const before = channelViewers(thread);
  const removed = removeThreadMember(thread.id, targetUserId);
  const after = channelViewers(thread);
  for (const uid of before) {
    if (!after.has(uid)) {
      sendToUser(uid, {
        type: 'CHANNEL_DELETE',
        data: { id: thread.id, channelId: thread.id, guildId: thread.guild_id },
      });
    }
  }
  if (removed) {
    broadcastUsers(after, {
      type: 'THREAD_MEMBERS_UPDATE',
      data: { guildId: thread.guild_id, threadId: thread.id, added: [], removed: [targetUserId] },
    });
  }
  res.status(204).end();
}

router.delete('/api/channels/:id/threads/:threadId/members/:userId', authRequired, (req, res) => {
  removeMemberFromThread(req, res, req.params.userId);
});

// ---------------------------------------------------------------------------
// Forum tags
// ---------------------------------------------------------------------------

function requireForum(channel) {
  if (!channel.guild_id || channel.type !== 15) throw httpError(400, 'Tags are only available in forum channels');
}

router.get('/api/channels/:id/tags', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireForum(channel);
  const rows = db.prepare('SELECT * FROM forum_tags WHERE channel_id = ? ORDER BY position ASC, created_at ASC').all(channel.id);
  res.json(rows.map(tagPublic));
});

router.post('/api/channels/:id/tags', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireForum(channel);
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_CHANNELS, 'Missing Permissions');
  const body = req.body || {};
  const name = cleanText(body.name, { min: 1, max: 50, field: 'name' });
  const emoji = typeof body.emoji === 'string' ? body.emoji.trim().slice(0, 32) || null : null;
  const maxPos = db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM forum_tags WHERE channel_id = ?').get(channel.id).m;
  const position = Number.isFinite(Number(body.position)) ? Math.trunc(Number(body.position)) : maxPos + 1;
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO forum_tags (id, channel_id, guild_id, name, emoji, moderated, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, channel.id, channel.guild_id, name, emoji, body.moderated ? 1 : 0, position, now);
  res.status(201).json(tagPublic(db.prepare('SELECT * FROM forum_tags WHERE id = ?').get(id)));
});

router.patch('/api/channels/:id/tags/:tagId', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireForum(channel);
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_CHANNELS, 'Missing Permissions');
  const tag = db.prepare('SELECT * FROM forum_tags WHERE id = ? AND channel_id = ?').get(req.params.tagId, channel.id);
  if (!tag) throw httpError(404, 'Unknown Tag');
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, { min: 1, max: 50, field: 'name' });
    sets.push('name = ?');
    args.push(name);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'emoji')) {
    sets.push('emoji = ?');
    args.push(typeof body.emoji === 'string' ? body.emoji.trim().slice(0, 32) || null : null);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'moderated')) {
    sets.push('moderated = ?');
    args.push(body.moderated ? 1 : 0);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'position')) {
    const pos = Math.trunc(Number(body.position));
    if (!Number.isFinite(pos)) throw httpError(400, 'position must be a number');
    sets.push('position = ?');
    args.push(pos);
  }
  if (sets.length) db.prepare(`UPDATE forum_tags SET ${sets.join(', ')} WHERE id = ?`).run(...args, tag.id);
  res.json(tagPublic(db.prepare('SELECT * FROM forum_tags WHERE id = ?').get(tag.id)));
});

router.delete('/api/channels/:id/tags/:tagId', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireForum(channel);
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_CHANNELS, 'Missing Permissions');
  const tag = db.prepare('SELECT * FROM forum_tags WHERE id = ? AND channel_id = ?').get(req.params.tagId, channel.id);
  if (!tag) throw httpError(404, 'Unknown Tag');
  db.prepare('DELETE FROM forum_tags WHERE id = ?').run(tag.id);
  // cleanup applied tag ids in threads
  const threads = db.prepare('SELECT * FROM channels WHERE parent_id = ? AND type IN (11, 12)').all(channel.id);
  for (const th of threads) {
    const meta = parseThreadMeta(th);
    if (meta.appliedTags.includes(tag.id)) {
      meta.appliedTags = meta.appliedTags.filter((t) => t !== tag.id);
      db.prepare('UPDATE channels SET thread_metadata = ? WHERE id = ?').run(JSON.stringify(meta), th.id);
    }
  }
  res.status(204).end();
});

export default router;
