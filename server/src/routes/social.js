import express from 'express';
import { db, getUserRow, getUserByUsername, getChannelRow, isBlockedEither } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError, publicUser, snowflake, cleanText } from '../util.js';
import {
  channelPublic,
  dmChannelsForUser,
  friendRequestPublic,
  friendsPayload,
  userWithLivePresence,
} from '../serialize.js';
import { sendToUser, broadcastUsers } from '../hub.js';
import { canViewProfile } from '../serialize.js';
import { getVisibleStatus } from '../presence.js';
import { enforceRateLimit } from '../ratelimit.js';
import { checkAndGrant } from '../badges.js';
import { sendFriendRequestEmail, sendFriendAcceptedEmail, sendSocialEmailTo } from '../mailer.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Friends
// ---------------------------------------------------------------------------

function ensureDmRequest(channel, fromId, toId) {
  if (areFriends(fromId, toId)) return;
  const existing = db.prepare('SELECT 1 AS ok FROM dm_requests WHERE channel_id = ?').get(channel.id);
  if (existing) return;
  db.prepare(
    "INSERT INTO dm_requests (id, channel_id, from_user_id, to_user_id, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
  ).run(snowflake(), channel.id, fromId, toId, Date.now());
}

function validDmIcon(value) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  if (!/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|gif|webp)$/i.test(s)) {
    throw httpError(400, 'icon must be an uploaded image URL');
  }
  return s;
}

function areFriends(a, b) {
  return !!db.prepare('SELECT 1 AS ok FROM friends WHERE user_id = ? AND friend_id = ?').get(a, b);
}

function emitFriendAdd(a, b, since) {
  const userA = getUserRow(a);
  const userB = getUserRow(b);
  sendToUser(a, { type: 'FRIEND_ADD', data: { user: userWithLivePresence(userB), since } });
  sendToUser(b, { type: 'FRIEND_ADD', data: { user: userWithLivePresence(userA), since } });
}

router.get('/api/friends', authRequired, (req, res) => {
  res.json(friendsPayload(req.user.id));
});

router.post('/api/friends/requests', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'friendreq', 30, 60000)) return;
  const body = req.body || {};
  let target = null;
  if (typeof body.userId === 'string' && body.userId) target = getUserRow(body.userId);
  else if (typeof body.username === 'string' && body.username.trim()) {
    target = getUserByUsername(body.username.trim().replace(/^@/, ''));
  }
  if (!target) throw httpError(404, 'Unknown User');
  if (target.id === req.user.id) throw httpError(400, 'Cannot add yourself');
  if (isBlockedEither(req.user.id, target.id)) throw httpError(403, 'Cannot send friend request');
  if (areFriends(req.user.id, target.id)) throw httpError(409, 'Already friends');
  const rule = target.friend_request_rule || 'everyone';
  if (rule === 'server_members') {
    const shared = db
      .prepare(
        `SELECT 1 AS ok FROM guild_members a JOIN guild_members b ON a.guild_id = b.guild_id
         WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`
      )
      .get(req.user.id, target.id);
    if (!shared) throw httpError(403, 'This user only accepts friend requests from server members');
  }

  const now = Date.now();
  const incoming = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(target.id, req.user.id);
  if (incoming) {
    // inverse pending request -> auto-accept
    const accept = db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(
        req.user.id,
        target.id,
        now
      );
      db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(
        target.id,
        req.user.id,
        now
      );
      db.prepare("UPDATE friend_requests SET status = 'accepted' WHERE id = ?").run(incoming.id);
      db.prepare('DELETE FROM friend_requests WHERE id = ?').run(incoming.id);
      checkAndGrant(req.user.id, 'friend_add');
      checkAndGrant(target.id, 'friend_add');
    });
    accept();
    emitFriendAdd(req.user.id, target.id, now);
    sendToUser(req.user.id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: incoming.id } });
    sendToUser(target.id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: incoming.id } });
    // The target had already asked us: both sides are now friends.
    sendSocialEmailTo(target.id, (row) =>
      sendFriendRequestEmail({ to: row.email, toUsername: row.display_name || row.username, fromUser: getUserRow(req.user.id) })
    ).catch(() => {});
    sendSocialEmailTo(req.user.id, (row) =>
      sendFriendAcceptedEmail({ to: row.email, toUsername: row.display_name || row.username, byUser: getUserRow(target.id) })
    ).catch(() => {});
    const reqRow = { ...incoming, status: 'accepted' };
    res.status(201).json(friendRequestPublic(reqRow));
    return;
  }
  const outgoing = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(req.user.id, target.id);
  if (outgoing) throw httpError(409, 'Friend request already pending');

  let note = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') throw httpError(400, 'note must be a string');
    note = body.note.trim().slice(0, 140) || null;
  }
  const id = snowflake();
  db.prepare(
    "INSERT INTO friend_requests (id, from_id, to_id, status, created_at, note) VALUES (?, ?, ?, 'pending', ?, ?)"
  ).run(id, req.user.id, target.id, now, note);
  const row = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(id);
  const payload = friendRequestPublic(row);
  sendToUser(target.id, { type: 'FRIEND_REQUEST', data: payload });
  sendSocialEmailTo(target.id, (row) =>
    sendFriendRequestEmail({ to: row.email, toUsername: row.display_name || row.username, fromUser: getUserRow(req.user.id) })
  ).catch(() => {});
  res.status(201).json(payload);
});

router.post('/api/friends/requests/:id/accept', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Friend Request');
  if (row.to_id !== req.user.id) throw httpError(403, 'Cannot accept this request');
  if (row.status !== 'pending') throw httpError(409, 'Request is not pending');
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(
      row.from_id,
      row.to_id,
      now
    );
    db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(
      row.to_id,
      row.from_id,
      now
    );
    db.prepare('DELETE FROM friend_requests WHERE id = ?').run(row.id);
  });
  tx();
  checkAndGrant(row.from_id, 'friend_add');
  checkAndGrant(row.to_id, 'friend_add');
  emitFriendAdd(row.from_id, row.to_id, now);
  sendToUser(row.from_id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: row.id } });
  sendToUser(row.to_id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: row.id } });
  const other = getUserRow(row.from_id);
  sendSocialEmailTo(row.from_id, (targetRow) =>
    sendFriendAcceptedEmail({ to: targetRow.email, toUsername: targetRow.display_name || targetRow.username, byUser: getUserRow(req.user.id) })
  ).catch(() => {});
  res.json({ user: userWithLivePresence(other), since: now });
});

router.post('/api/friends/requests/:id/decline', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Friend Request');
  if (row.to_id !== req.user.id && row.from_id !== req.user.id) {
    throw httpError(403, 'Cannot decline this request');
  }
  db.prepare('DELETE FROM friend_requests WHERE id = ?').run(row.id);
  sendToUser(row.from_id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: row.id } });
  sendToUser(row.to_id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: row.id } });
  res.status(204).end();
});

router.delete('/api/friends/:userId', authRequired, (req, res) => {
  const otherId = req.params.userId;
  const other = getUserRow(otherId);
  if (!other) throw httpError(404, 'Unknown User');
  const del = db.transaction(() => {
    const r1 = db.prepare('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(req.user.id, otherId);
    const r2 = db.prepare('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(otherId, req.user.id);
    db.prepare(
      "DELETE FROM friend_requests WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))"
    ).run(req.user.id, otherId, otherId, req.user.id);
    return r1.changes + r2.changes;
  });
  const changed = del();
  if (changed) {
    sendToUser(otherId, { type: 'FRIEND_REMOVE', data: { userId: req.user.id } });
    sendToUser(req.user.id, { type: 'FRIEND_REMOVE', data: { userId: otherId } });
  }
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

// Mutual friends for profile popouts: friends of both caller and target.
router.get('/api/users/:id/mutual', authRequired, (req, res) => {
  const target = getUserRow(req.params.id);
  if (!target) throw httpError(404, 'Unknown User');
  if (req.params.id !== req.user.id) {
    if (!canViewProfile(req.user.id, target) || isBlockedEither(req.user.id, target.id)) {
      res.json({ friends: [] });
      return;
    }
  }
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar, u.created_at
       FROM friends f1 JOIN friends f2 ON f1.friend_id = f2.friend_id
       JOIN users u ON u.id = f1.friend_id
       WHERE f1.user_id = ? AND f2.user_id = ?
       ORDER BY u.display_name COLLATE NOCASE ASC`
    )
    .all(req.user.id, target.id);
  const friends = rows
    .filter((u) => !isBlockedEither(req.user.id, u.id) && !isBlockedEither(target.id, u.id))
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.display_name || u.username,
      avatar: u.avatar || null,
    }));
  res.json({ friends });
});

router.get('/api/blocks', authRequired, (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.*, b.created_at AS blocked_at FROM blocks b JOIN users u ON u.id = b.blocked_id
       WHERE b.user_id = ? ORDER BY b.created_at DESC`
    )
    .all(req.user.id);
  res.json(rows.map((row) => ({ user: userWithLivePresence(row), createdAt: row.blocked_at })));
});

router.put('/api/blocks/:userId', authRequired, (req, res) => {
  const target = getUserRow(req.params.userId);
  if (!target) throw httpError(404, 'Unknown User');
  if (target.id === req.user.id) throw httpError(400, 'Cannot block yourself');
  const now = Date.now();
  const wasFriend = areFriends(req.user.id, target.id);
  const pending = db
    .prepare(
      "SELECT id FROM friend_requests WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))"
    )
    .all(req.user.id, target.id, target.id, req.user.id);
  const tx = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      target.id,
      now
    );
    db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(
      req.user.id,
      target.id,
      target.id,
      req.user.id
    );
    db.prepare(
      "DELETE FROM friend_requests WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))"
    ).run(req.user.id, target.id, target.id, req.user.id);
  });
  tx();
  sendToUser(req.user.id, { type: 'BLOCK_ADD', data: { userId: target.id } });
  if (wasFriend) {
    sendToUser(target.id, { type: 'FRIEND_REMOVE', data: { userId: req.user.id } });
    sendToUser(req.user.id, { type: 'FRIEND_REMOVE', data: { userId: target.id } });
  }
  for (const p of pending) {
    sendToUser(req.user.id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: p.id } });
    sendToUser(target.id, { type: 'FRIEND_REQUEST_REMOVE', data: { id: p.id } });
  }
  res.status(204).end();
});

router.delete('/api/blocks/:userId', authRequired, (req, res) => {
  db.prepare('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').run(req.user.id, req.params.userId);
  sendToUser(req.user.id, { type: 'BLOCK_REMOVE', data: { userId: req.params.userId } });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// DMs & group DMs
// ---------------------------------------------------------------------------

router.get('/api/dms', authRequired, (req, res) => {
  res.json(dmChannelsForUser(req.user.id));
});

router.post('/api/dms', authRequired, (req, res) => {
  const recipientId = String((req.body || {}).recipientId || '');
  const target = getUserRow(recipientId);
  if (!target) throw httpError(404, 'Unknown User');
  if (target.id === req.user.id) throw httpError(400, 'Cannot DM yourself');
  if (isBlockedEither(req.user.id, target.id)) throw httpError(403, 'Cannot message this user');
  const existing = db
    .prepare(
      `SELECT c.* FROM channels c
       JOIN dm_members a ON a.channel_id = c.id AND a.user_id = ?
       JOIN dm_members b ON b.channel_id = c.id AND b.user_id = ?
       WHERE c.type = 1 AND (SELECT COUNT(*) FROM dm_members d WHERE d.channel_id = c.id) = 2
       LIMIT 1`
    )
    .get(req.user.id, target.id);
  if (existing) {
    ensureDmRequest(existing, req.user.id, target.id);
    res.json(channelPublic(existing));
    return;
  }
  const id = snowflake();
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare(
      'INSERT INTO channels (id, guild_id, name, type, position, topic, parent_id, owner_id, thread_metadata, created_at) VALUES (?, NULL, ?, 1, 0, NULL, NULL, NULL, NULL, ?)'
    ).run(id, '', now);
    db.prepare('INSERT INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, req.user.id, now);
    db.prepare('INSERT INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, target.id, now);
  });
  create();
  checkAndGrant(req.user.id, 'friend_add');
  checkAndGrant(target.id, 'friend_add');
  ensureDmRequest(db.prepare('SELECT * FROM channels WHERE id = ?').get(id), req.user.id, target.id);
  const channel = channelPublic(db.prepare('SELECT * FROM channels WHERE id = ?').get(id));
  broadcastUsers([req.user.id, target.id], { type: 'DM_CHANNEL_CREATE', data: channel });
  res.status(201).json(channel);
});

router.get('/api/message-requests', authRequired, (req, res) => {
  const rows = db
    .prepare("SELECT * FROM dm_requests WHERE (to_user_id = ? OR from_user_id = ?) AND status = 'pending' ORDER BY created_at DESC")
    .all(req.user.id, req.user.id);
  const incoming = [];
  const outgoing = [];
  for (const row of rows) {
    const channel = getChannelRow(row.channel_id);
    if (!channel) continue;
    const item = {
      id: row.id,
      channelId: row.channel_id,
      from: userWithLivePresence(getUserRow(row.from_user_id)),
      to: userWithLivePresence(getUserRow(row.to_user_id)),
      status: row.status,
      createdAt: row.created_at,
      channel: channelPublic(channel),
    };
    if (row.to_user_id === req.user.id) incoming.push(item);
    else outgoing.push(item);
  }
  res.json({ incoming, outgoing });
});

router.post('/api/message-requests/:id/accept', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM dm_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Message Request');
  if (row.to_user_id !== req.user.id) throw httpError(403, 'Cannot accept this request');
  if (row.status !== 'pending') throw httpError(409, 'Message request is not pending');
  db.prepare("UPDATE dm_requests SET status = 'accepted' WHERE id = ?").run(row.id);
  const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(row.channel_id);
  const payload = channelPublic(channel);
  sendToUser(req.user.id, { type: 'DM_CHANNEL_CREATE', data: payload });
  res.json(payload);
});

router.post('/api/message-requests/:id/ignore', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM dm_requests WHERE id = ?').get(req.params.id);
  if (!row) throw httpError(404, 'Unknown Message Request');
  if (row.to_user_id !== req.user.id) throw httpError(403, 'Cannot ignore this request');
  if (row.status === 'pending') db.prepare("UPDATE dm_requests SET status = 'ignored' WHERE id = ?").run(row.id);
  res.status(204).end();
});

router.post('/api/group-dms', authRequired, (req, res) => {
  const body = req.body || {};
  const rawIds = Array.isArray(body.recipientIds) ? body.recipientIds.map(String) : [];
  const ids = [...new Set([req.user.id, ...rawIds])].filter(Boolean);
  if (ids.length < 2) throw httpError(400, 'Add at least one recipient');
  if (ids.length > 25) throw httpError(400, 'Group DMs support up to 25 members');
  for (const uid of ids) {
    if (!getUserRow(uid)) throw httpError(404, 'Unknown User');
    if (uid !== req.user.id && isBlockedEither(req.user.id, uid)) {
      throw httpError(403, 'Cannot add blocked user to group DM');
    }
  }
  let name = '';
  if (body.name !== undefined) name = cleanText(body.name, { min: 0, max: 100, field: 'name' });
  const icon = validDmIcon(body.icon);
  const id = snowflake();
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare(
      'INSERT INTO channels (id, guild_id, name, type, position, topic, parent_id, owner_id, thread_metadata, created_at) VALUES (?, NULL, ?, 3, 0, NULL, NULL, ?, NULL, ?)'
    ).run(id, name, req.user.id, now);
    if (icon) db.prepare('UPDATE channels SET icon = ? WHERE id = ?').run(icon, id);
    for (const uid of ids) {
      db.prepare('INSERT INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, uid, now);
    }
  });
  create();
  const channel = channelPublic(db.prepare('SELECT * FROM channels WHERE id = ?').get(id));
  broadcastUsers(ids, { type: 'DM_CHANNEL_CREATE', data: channel });
  res.status(201).json(channel);
});

export default router;
