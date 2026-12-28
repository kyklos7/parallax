import express from 'express';
import {
  db,
  getChannelRow,
  getGuildRow,
  getChannels,
  getMessageRow,
  getRoleRow,
  getDmMemberIds,
  isMember,
  isDmMember,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { clampInt, cleanText, httpError, normalizeColor, snowflake } from '../util.js';
import { channelPublic, overwritePublic, readStatePublic, visibleChannelsForUser } from '../serialize.js';
import {
  applyChannelViewDiffs,
  broadcastChannel,
  broadcastGuild,
  channelViewers,
  getVoiceState,
  sendToUser,
  snapshotGuildChannelViewers,
} from '../hub.js';
import {
  DM_CHANNEL_TYPES,
  GUILD_CHANNEL_TYPES,
  normalizeChannelName,
  requireChannelAccess,
  requireChannelPerm,
  requireGuildMember,
} from '../helpers.js';
import { PERMS, canChannel, requireGuildPerm, toBigIntPerm } from '../perms.js';
import { clearInboxMentions } from '../notify.js';
import { insertSystemMessage, resolveSystemChannel, usernameOf } from '../system.js';
import { broadcastMessageEvent } from '../hub.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Guild channel listing / creation / reorder
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/channels', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(visibleChannelsForUser(req.params.id, req.user.id).map(channelPublic));
});

function validateParent(guildId, parentId, selfId = null) {
  if (parentId === null || parentId === undefined || parentId === '') return null;
  const parent = getChannelRow(String(parentId));
  if (!parent || parent.guild_id !== guildId || parent.type !== 4) {
    throw httpError(400, 'parentId must be a category channel in this server');
  }
  if (selfId && parent.id === selfId) throw httpError(400, 'Channel cannot be its own parent');
  return parent.id;
}

router.post('/api/guilds/:id/channels', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_CHANNELS);
  const body = req.body || {};
  const type = body.type === undefined ? 0 : Number(body.type);
  if (!GUILD_CHANNEL_TYPES.has(type)) throw httpError(400, 'Invalid channel type');
  const name = normalizeChannelName(body.name, type);
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 1024) : '';
  const parentId = type === 4 ? null : validateParent(guild.id, body.parentId);
  const nsfw = body.nsfw ? 1 : 0;
  const id = snowflake();
  const now = Date.now();
  let position;
  if (body.position !== undefined && Number.isFinite(Number(body.position))) {
    position = Math.max(0, Math.trunc(Number(body.position)));
  } else {
    position =
      db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM channels WHERE guild_id = ?').get(guild.id).m + 1;
  }
  db.prepare(
    `INSERT INTO channels (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
  ).run(id, guild.id, name, type, position, topic, nsfw, parentId, now);
  const channel = channelPublic(getChannelRow(id));
  writeAudit(guild.id, req.user.id, 'CHANNEL_CREATE', id, 'channel', { name: { after: name }, type: { after: type } });
  broadcastChannel(getChannelRow(id), { type: 'CHANNEL_CREATE', data: channel });
  const sysCh = resolveSystemChannel(guild.id, id);
  if (sysCh) {
    const sm = insertSystemMessage({
      channel: sysCh,
      actorId: req.user.id,
      kind: 'channel_create',
      payload: { channelId: id, name, channelType: type, username: usernameOf(req.user.id) },
    });
    if (sm) broadcastMessageEvent(sysCh, 'MESSAGE_CREATE', sm);
  }
  res.status(201).json(channel);
});

router.patch('/api/guilds/:id/channels/reorder', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_CHANNELS);
  const list = (req.body || {}).channels;
  if (!Array.isArray(list)) throw httpError(400, 'channels must be an array');
  if (list.length > 500) throw httpError(400, 'Too many channels');
  const updates = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') throw httpError(400, 'Invalid channel entry');
    const channel = getChannelRow(String(item.id || ''));
    if (!channel || channel.guild_id !== guild.id) throw httpError(400, 'Invalid channel id');
    const position =
      item.position !== undefined && Number.isFinite(Number(item.position))
        ? Math.max(0, Math.trunc(Number(item.position)))
        : channel.position;
    let parentId = channel.parent_id;
    if (Object.prototype.hasOwnProperty.call(item, 'parentId')) {
      if (channel.type === 4) parentId = null;
      else parentId = validateParent(guild.id, item.parentId, channel.id);
    }
    if (position !== channel.position || parentId !== (channel.parent_id || null)) {
      updates.push({ id: channel.id, position, parentId });
    }
  }
  const tx = db.transaction(() => {
    const upd = db.prepare('UPDATE channels SET position = ?, parent_id = ? WHERE id = ? AND guild_id = ?');
    for (const u of updates) upd.run(u.position, u.parentId, u.id, guild.id);
  });
  tx();
  for (const u of updates) {
    const row = getChannelRow(u.id);
    broadcastChannel(row, { type: 'CHANNEL_UPDATE', data: channelPublic(row) });
  }
  res.json(visibleChannelsForUser(guild.id, req.user.id).map(channelPublic));
});

// ---------------------------------------------------------------------------
// Channel PATCH / DELETE (guild channels + DMs)
// ---------------------------------------------------------------------------

router.patch('/api/channels/:id', authRequired, (req, res) => {
  const channel = getChannelRow(req.params.id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  const body = req.body || {};

  if (!channel.guild_id) {
    if (!isDmMember(channel.id, req.user.id)) throw httpError(403, 'Missing Access');
    if (channel.type === 1) throw httpError(400, 'DM channels cannot be edited');
    if (channel.owner_id !== req.user.id) throw httpError(403, 'Only the group owner can edit this channel');
    const sets = [];
    const args = [];
    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      const name = cleanText(body.name, { min: 0, max: 100, field: 'name' });
      sets.push('name = ?');
      args.push(name);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'icon')) {
      let icon = null;
      if (body.icon !== null && body.icon !== '' && body.icon !== undefined) {
        icon = String(body.icon).trim();
        if (!/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|gif|webp)$/i.test(icon)) {
          throw httpError(400, 'icon must be an uploaded image URL');
        }
      }
      sets.push('icon = ?');
      args.push(icon);
    }
    if (sets.length) {
      db.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).run(...args, channel.id);
      const payload = channelPublic(getChannelRow(channel.id));
      broadcastUsersOrChannel(channel, { type: 'CHANNEL_UPDATE', data: payload });
      const field = Object.prototype.hasOwnProperty.call(body, 'icon') ? 'icon' : 'name';
      const sysMsg = insertSystemMessage({
        channel: getChannelRow(channel.id),
        actorId: req.user.id,
        kind: 'group_update',
        payload: { field, username: usernameOf(req.user.id), value: field === 'icon' ? payload.icon : payload.name },
      });
      if (sysMsg) broadcastMessageEvent(getChannelRow(channel.id), 'MESSAGE_CREATE', sysMsg);
      res.json(payload);
      return;
    }
    res.json(channelPublic(channel));
    return;
  }

  if (!isMember(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  const bodyKeys = Object.keys(body || {}).filter((k) => k !== 'reason');
  const onlyStatus = bodyKeys.length === 1 && bodyKeys[0] === 'status';
  const voiceLike = [2, 13].includes(channel.type);
  const connected = voiceLike && getVoiceState(req.user.id)?.channelId === channel.id;
  const canManageChannels = canChannel(channel, req.user.id, PERMS.MANAGE_CHANNELS);
  if (!canManageChannels && !(onlyStatus && connected)) throw httpError(403, 'Missing Permissions');
  const sets = [];
  const args = [];
  const changes = {};
  const viewSnapshot = snapshotGuildChannelViewers(channel.guild_id);
  const nextType = Object.prototype.hasOwnProperty.call(body, 'type') ? Number(body.type) : channel.type;
  if (Object.prototype.hasOwnProperty.call(body, 'type')) {
    if (!GUILD_CHANNEL_TYPES.has(nextType)) throw httpError(400, 'Invalid channel type');
    sets.push('type = ?');
    args.push(nextType);
    changes.type = { before: channel.type, after: nextType };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = normalizeChannelName(body.name, nextType);
    sets.push('name = ?');
    args.push(name);
    changes.name = { before: channel.name, after: name };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'topic')) {
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 1024) : '';
    sets.push('topic = ?');
    args.push(topic);
    changes.topic = { before: channel.topic || '', after: topic };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'nsfw')) {
    sets.push('nsfw = ?');
    args.push(body.nsfw ? 1 : 0);
    changes.nsfw = { after: !!body.nsfw };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'accent')) {
    let accent = body.accent === null || body.accent === '' ? null : String(body.accent).trim();
    if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) throw httpError(400, 'accent must be a hex color like #5865F2 or null');
    if (accent) accent = accent.toUpperCase();
    sets.push('accent = ?');
    args.push(accent);
    changes.accent = { before: channel.accent || null, after: accent };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    if (![2, 13].includes(channel.type)) throw httpError(400, 'status is only supported on voice/stage channels');
    let statusVal = body.status === null || body.status === '' ? null : String(body.status).trim().slice(0, 200) || null;
    sets.push('status = ?');
    args.push(statusVal);
    changes.status = { before: channel.status || null, after: statusVal };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'slowmode')) {
    const sm = Number(body.slowmode);
    if (!Number.isInteger(sm) || sm < 0 || sm > 21600) throw httpError(400, 'slowmode must be 0-21600 seconds');
    sets.push('slowmode = ?');
    args.push(sm);
    changes.slowmode = { before: channel.slowmode || 0, after: sm };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'position')) {
    const pos = Math.trunc(Number(body.position));
    if (!Number.isFinite(pos)) throw httpError(400, 'position must be a number');
    sets.push('position = ?');
    args.push(Math.max(0, pos));
    changes.position = { before: channel.position, after: Math.max(0, pos) };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'parentId')) {
    const parentId = nextType === 4 ? null : validateParent(channel.guild_id, body.parentId, channel.id);
    sets.push('parent_id = ?');
    args.push(parentId);
    changes.parentId = { before: channel.parent_id || null, after: parentId };
  } else if (nextType === 4) {
    sets.push('parent_id = NULL');
  }
  if (sets.length) {
    db.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).run(...args, channel.id);
    writeAudit(channel.guild_id, req.user.id, 'CHANNEL_UPDATE', channel.id, 'channel', changes);
    applyChannelViewDiffs(channel.guild_id, viewSnapshot);
    const fresh = getChannelRow(channel.id);
    const payload = channelPublic(fresh);
    broadcastChannel(fresh, { type: 'CHANNEL_UPDATE', data: payload });
    if (changes.name) {
      const sysCh = resolveSystemChannel(channel.guild_id, fresh.id);
      if (sysCh) {
        const sm = insertSystemMessage({
          channel: sysCh,
          actorId: req.user.id,
          kind: 'channel_update',
          payload: { channelId: fresh.id, name: fresh.name, username: usernameOf(req.user.id) },
        });
        if (sm) broadcastMessageEvent(sysCh, 'MESSAGE_CREATE', sm);
      }
    }
    res.json(payload);
    return;
  }
  res.json(channelPublic(channel));
});

function broadcastUsersOrChannel(channel, payload) {
  if (channel.guild_id) broadcastGuild(channel.guild_id, payload);
  else broadcastChannel(channel, payload);
}

router.delete('/api/channels/:id', authRequired, (req, res) => {
  const channel = getChannelRow(req.params.id);
  if (!channel) throw httpError(404, 'Unknown Channel');

  if (!channel.guild_id) {
    if (!isDmMember(channel.id, req.user.id)) throw httpError(403, 'Missing Access');
    const memberIds = getDmMemberIds(channel.id);
    if (channel.type === 1) {
      broadcastChannel(channel, {
        type: 'CHANNEL_DELETE',
        data: { id: channel.id, channelId: channel.id, guildId: null },
      });
      db.prepare('DELETE FROM channels WHERE id = ?').run(channel.id);
      res.status(204).end();
      return;
    }
    // group DM: leave or delete
    const remaining = memberIds.filter((id) => id !== req.user.id);
    const deleteChannel = remaining.length === 0;
    const tx = db.transaction(() => {
      if (deleteChannel) {
        db.prepare('DELETE FROM channels WHERE id = ?').run(channel.id);
      } else {
        db.prepare('DELETE FROM dm_members WHERE channel_id = ? AND user_id = ?').run(channel.id, req.user.id);
        if (channel.owner_id === req.user.id) {
          db.prepare('UPDATE channels SET owner_id = ? WHERE id = ?').run(remaining[0], channel.id);
        }
      }
    });
    tx();
    broadcastChannel(channel, {
      type: 'CHANNEL_DELETE',
      data: { id: channel.id, channelId: channel.id, guildId: null },
    });
    sendToUser(req.user.id, {
      type: 'CHANNEL_DELETE',
      data: { id: channel.id, channelId: channel.id, guildId: null },
    });
    if (!deleteChannel) {
      const payload = channelPublic(getChannelRow(channel.id));
      for (const uid of remaining) sendToUser(uid, { type: 'CHANNEL_UPDATE', data: payload });
    }
    res.status(204).end();
    return;
  }

  if (!isMember(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  const isThread = [11, 12].includes(channel.type);
  const allowedDelete = isThread
    ? channel.owner_id === req.user.id ||
      canChannel(channel, req.user.id, PERMS.MANAGE_THREADS) ||
      canChannel(channel, req.user.id, PERMS.MANAGE_CHANNELS)
    : canChannel(channel, req.user.id, PERMS.MANAGE_CHANNELS);
  if (!allowedDelete) throw httpError(403, 'Missing Permissions');
  const children = db
    .prepare('SELECT id FROM channels WHERE parent_id = ? AND guild_id = ?')
    .all(channel.id, channel.guild_id);
  const nestedThreads = db
    .prepare('SELECT * FROM channels WHERE parent_id = ? AND guild_id = ? AND type IN (11, 12)')
    .all(channel.id, channel.guild_id);
  for (const th of nestedThreads) {
    broadcastChannel(th, { type: 'CHANNEL_DELETE', data: { id: th.id, channelId: th.id, guildId: th.guild_id } });
    broadcastChannel(th, { type: 'THREAD_DELETE', data: { guildId: th.guild_id, threadId: th.id, parentId: th.parent_id } });
    db.prepare('DELETE FROM channels WHERE id = ?').run(th.id);
  }
  const tx = db.transaction(() => {
    db.prepare("UPDATE channels SET parent_id = NULL WHERE parent_id = ? AND guild_id = ? AND type NOT IN (11, 12)").run(
      channel.id,
      channel.guild_id
    );
    db.prepare('DELETE FROM channels WHERE id = ?').run(channel.id);
  });
  tx();
  for (const child of children) {
    const row = getChannelRow(child.id);
    if (!row) continue;
    broadcastChannel(row, { type: 'CHANNEL_UPDATE', data: channelPublic(row) });
  }
  writeAudit(channel.guild_id, req.user.id, isThread ? 'THREAD_DELETE' : 'CHANNEL_DELETE', channel.id, isThread ? 'thread' : 'channel', { name: channel.name });
  broadcastChannel(channel, {
    type: 'CHANNEL_DELETE',
    data: { id: channel.id, channelId: channel.id, guildId: channel.guild_id },
  });
  if (isThread) {
    broadcastChannel(channel, {
      type: 'THREAD_DELETE',
      data: { guildId: channel.guild_id, threadId: channel.id, parentId: channel.parent_id },
    });
  }
  const sysChDel = resolveSystemChannel(channel.guild_id, channel.id);
  if (sysChDel) {
    const sm = insertSystemMessage({
      channel: sysChDel,
      actorId: req.user.id,
      kind: 'channel_delete',
      payload: { channelId: channel.id, name: channel.name, username: usernameOf(req.user.id) },
    });
    if (sm) broadcastMessageEvent(sysChDel, 'MESSAGE_CREATE', sm);
  }
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Channel overwrites
// ---------------------------------------------------------------------------

function requireOverwriteChannel(channel, userId) {
  if (!channel.guild_id) {
    if (!isDmMember(channel.id, userId)) throw httpError(403, 'Missing Access');
    throw httpError(400, 'Overwrites only apply to server channels');
  }
  if (!isMember(channel.guild_id, userId)) throw httpError(403, 'Missing Access');
}

router.get('/api/channels/:id/overwrites', authRequired, (req, res) => {
  const channel = getChannelRow(req.params.id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  requireOverwriteChannel(channel, req.user.id);
  requireChannelPerm(channel, req.user.id, PERMS.VIEW_CHANNEL);
  const rows = db.prepare('SELECT * FROM channel_overwrites WHERE channel_id = ?').all(channel.id);
  res.json(rows.map(overwritePublic));
});

router.put('/api/channels/:id/overwrites/:targetId', authRequired, (req, res) => {
  const channel = getChannelRow(req.params.id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  requireOverwriteChannel(channel, req.user.id);
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_CHANNELS);
  const body = req.body || {};
  const type = body.type === 'member' ? 'member' : body.type === 'role' ? 'role' : null;
  if (!type) throw httpError(400, 'type must be "role" or "member"');
  const targetId = req.params.targetId;
  if (type === 'role') {
    if (targetId !== channel.guild_id) {
      const role = getRoleRow(targetId);
      if (!role || role.guild_id !== channel.guild_id) throw httpError(404, 'Unknown Role');
    }
  } else {
    const member = db
      .prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?')
      .get(channel.guild_id, targetId);
    if (!member) throw httpError(404, 'Unknown Member');
  }
  const existing = db
    .prepare('SELECT * FROM channel_overwrites WHERE channel_id = ? AND target_id = ?')
    .get(channel.id, targetId);
  const viewSnapshot = snapshotGuildChannelViewers(channel.guild_id);
  const allow = Object.prototype.hasOwnProperty.call(body, 'allow')
    ? toBigIntPerm(body.allow).toString()
    : existing?.allow || '0';
  const deny = Object.prototype.hasOwnProperty.call(body, 'deny')
    ? toBigIntPerm(body.deny).toString()
    : existing?.deny || '0';
  db.prepare(
    `INSERT INTO channel_overwrites (channel_id, target_id, type, allow, deny) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(channel_id, target_id) DO UPDATE SET type = excluded.type, allow = excluded.allow, deny = excluded.deny`
  ).run(channel.id, targetId, type, allow, deny);
  const payload = overwritePublic(
    db.prepare('SELECT * FROM channel_overwrites WHERE channel_id = ? AND target_id = ?').get(channel.id, targetId)
  );
  writeAudit(channel.guild_id, req.user.id, 'CHANNEL_OVERWRITE_UPDATE', channel.id, 'channel', {
    targetId,
    type,
    allow,
    deny,
  }, body.reason || null);
  applyChannelViewDiffs(channel.guild_id, viewSnapshot);
  broadcastChannel(channel, { type: 'CHANNEL_OVERWRITE_UPDATE', data: payload });
  res.json(payload);
});

router.delete('/api/channels/:id/overwrites/:targetId', authRequired, (req, res) => {
  const channel = getChannelRow(req.params.id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  requireOverwriteChannel(channel, req.user.id);
  requireChannelPerm(channel, req.user.id, PERMS.MANAGE_CHANNELS);
  const existing = db
    .prepare('SELECT * FROM channel_overwrites WHERE channel_id = ? AND target_id = ?')
    .get(channel.id, req.params.targetId);
  if (!existing) throw httpError(404, 'Unknown Overwrite');
  if (req.query.type && req.query.type !== existing.type) throw httpError(400, 'Overwrite type mismatch');
  const viewSnapshot = snapshotGuildChannelViewers(channel.guild_id);
  db.prepare('DELETE FROM channel_overwrites WHERE channel_id = ? AND target_id = ?').run(channel.id, req.params.targetId);
  writeAudit(channel.guild_id, req.user.id, 'CHANNEL_OVERWRITE_DELETE', channel.id, 'channel', {
    targetId: existing.target_id,
    type: existing.type,
  });
  applyChannelViewDiffs(channel.guild_id, viewSnapshot);
  broadcastChannel(channel, {
    type: 'CHANNEL_OVERWRITE_DELETE',
    data: { channelId: channel.id, guildId: channel.guild_id, targetId: existing.target_id, type: existing.type },
  });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Read state / ack
// ---------------------------------------------------------------------------

router.get('/api/users/@me/read-states', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM read_states WHERE user_id = ? ORDER BY last_read_at DESC').all(req.user.id);
  res.json(rows.map(readStatePublic));
});

function ackChannel(req, res) {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  const body = req.body || {};
  let lastMessageId = null;
  if (typeof body.messageId === 'string' && body.messageId) {
    const msg = getMessageRow(body.messageId);
    if (!msg || msg.channel_id !== channel.id) throw httpError(400, 'Invalid messageId');
    lastMessageId = msg.id;
  } else {
    const latest = db
      .prepare('SELECT id FROM messages WHERE channel_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(channel.id);
    lastMessageId = latest ? latest.id : null;
  }
  const now = Date.now();
  db.prepare(
    `INSERT INTO read_states (user_id, channel_id, last_message_id, last_read_at, mention_count)
     VALUES (?, ?, ?, ?, 0)
     ON CONFLICT(user_id, channel_id) DO UPDATE SET last_message_id = excluded.last_message_id, last_read_at = excluded.last_read_at, mention_count = 0`
  ).run(req.user.id, channel.id, lastMessageId, now);
  clearInboxMentions(req.user.id, channel.id, lastMessageId);
  const state = readStatePublic(
    db.prepare('SELECT * FROM read_states WHERE user_id = ? AND channel_id = ?').get(req.user.id, channel.id)
  );
  sendToUser(req.user.id, { type: 'CHANNEL_ACK', data: { ...state, userId: req.user.id } });
  res.json(state);
}

router.put('/api/channels/:id/read', authRequired, ackChannel);
router.post('/api/channels/:id/ack', authRequired, ackChannel);

export default router;
