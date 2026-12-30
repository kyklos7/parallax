import express from 'express';
import {
  db,
  getGuildRow,
  getChannelRow,
  getUserRow,
  getChannels,
  getRoles,
  getRoleRow,
  getMemberRoleIds,
  isMember,
  guildMemberIds,
  writeAudit,
} from '../db.js';
import { authRequired } from '../auth.js';
import { checkAndGrant } from '../badges.js';
import { associatedUserIds } from '../devices.js';
import { cleanText, clampInt, httpError, inviteCode, normalizeColor, snowflake } from '../util.js';
import {
  auditPublic,
  guildDetail,
  guildSummary,
  invitePublic,
  memberPublicById,
  rolePublic,
  userGuilds,
  userWithLivePresence,
} from '../serialize.js';
import { applyChannelViewDiffs, broadcastChannel, broadcastGuild, broadcastMessageEvent, disconnectVoiceUser, sendToUser, snapshotGuildChannelViewers } from '../hub.js';
import { insertSystemMessage, resolveSystemChannel, usernameOf } from '../system.js';
import { enforceRateLimit } from '../ratelimit.js';
import { requireGuildMember } from '../helpers.js';
import {
  PERMS,
  DEFAULT_EVERYONE_PERMS,
  canGuild,
  canGrantPermissions,
  canManageRole,
  canModerateTarget,
  guildBasePermissions,
  highestRolePosition,
  requireGuildPerm,
  roleBasePermissions,
  visibleChannelsForRole,
  toBigIntPerm,
} from '../perms.js';

const router = express.Router();

function uniqueViolation(err) {
  return err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT');
}

function validateRoleIcon(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw httpError(400, 'icon must be an uploaded image URL or emoji');
  const v = value.trim();
  if (!v) return null;
  if (/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|gif|webp)$/i.test(v)) return v;
  if (v.length <= 32 && !/[:/]/.test(v) && !/^https?$/i.test(v)) return v;
  throw httpError(400, 'icon must be an uploaded image URL or emoji (max 32 chars)');
}

function guildUpdateEmit(guildId) {
  for (const uid of guildMemberIds(guildId)) {
    sendToUser(uid, { type: 'GUILD_UPDATE', data: guildDetail(guildId, uid) });
  }
}

function emitMemberUpdate(guildId, userId) {
  const member = memberPublicById(guildId, userId);
  if (member) broadcastGuild(guildId, { type: 'GUILD_MEMBER_UPDATE', data: { guildId, member } });
  return member;
}

// ---------------------------------------------------------------------------
// Guilds
// ---------------------------------------------------------------------------

router.get('/api/guilds', authRequired, (req, res) => {
  res.json(userGuilds(req.user.id));
});

router.post('/api/guilds', authRequired, (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, { min: 2, max: 100, field: 'name' });
  let icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : null;
  if (icon && !/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|gif|webp)$/i.test(icon)) {
    throw httpError(400, 'icon must be an uploaded image URL');
  }
  const id = snowflake();
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare('INSERT INTO guilds (id, name, icon, description, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      name,
      icon,
      '',
      req.user.id,
      now
    );
    db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at, join_method, last_active_at) VALUES (?, ?, NULL, ?, ?, ?)').run(
      id,
      req.user.id,
      now,
      'Server Owner',
      now
    );
    db.prepare(
      `INSERT INTO roles (id, guild_id, name, permissions, color, hoist, mentionable, position, managed, created_at)
       VALUES (?, ?, '@everyone', ?, 0, 0, 0, 0, 0, ?)`
    ).run(id, id, DEFAULT_EVERYONE_PERMS.toString(), now);
    const generalId = snowflake();
    db.prepare(
      'INSERT INTO channels (id, guild_id, name, type, position, topic, parent_id, owner_id, thread_metadata, created_at) VALUES (?, ?, ?, 0, 0, ?, NULL, NULL, NULL, ?)'
    ).run(generalId, id, 'general', '', now);
    db.prepare('UPDATE guilds SET system_channel_id = ? WHERE id = ?').run(generalId, id);
  });
  create();
  checkAndGrant(req.user.id, 'guild_create');
  const detail = guildDetail(id, req.user.id);
  sendToUser(req.user.id, { type: 'GUILD_CREATE', data: detail });
  res.status(201).json(detail);
});

router.get('/api/guilds/:id', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(guildDetail(req.params.id, req.user.id));
});

router.patch('/api/guilds/:id', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const body = req.body || {};
  const sets = [];
  const args = [];
  const changes = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, { min: 2, max: 100, field: 'name' });
    sets.push('name = ?');
    args.push(name);
    changes.name = { before: guild.name, after: name };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    const desc = typeof body.description === 'string' ? body.description.trim().slice(0, 1024) : '';
    sets.push('description = ?');
    args.push(desc);
    changes.description = { before: guild.description || '', after: desc };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) {
    const icon = body.icon === null ? null : typeof body.icon === 'string' ? body.icon.trim().slice(0, 512) || null : null;
    sets.push('icon = ?');
    args.push(icon);
    changes.icon = { before: guild.icon || null, after: icon };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'rules')) {
    if (!body.rules || typeof body.rules !== 'object' || Array.isArray(body.rules)) throw httpError(400, 'rules must be an object');
    let enabled = guild.rules_enabled ? 1 : 0;
    let items = [];
    try {
      items = JSON.parse(guild.rules || '[]');
    } catch {
      items = [];
    }
    if (Object.prototype.hasOwnProperty.call(body.rules, 'enabled')) enabled = body.rules.enabled ? 1 : 0;
    if (Object.prototype.hasOwnProperty.call(body.rules, 'items')) {
      if (!Array.isArray(body.rules.items)) throw httpError(400, 'rules.items must be an array');
      items = body.rules.items.slice(0, 30).map((r) => String(r).trim().slice(0, 500)).filter(Boolean);
    }
    sets.push('rules_enabled = ?', 'rules = ?');
    args.push(enabled, JSON.stringify(items));
    changes.rules = { before: { enabled: !!guild.rules_enabled, items: JSON.parse(guild.rules || '[]') }, after: { enabled: !!enabled, items } };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'discoverable')) {
    const val = body.discoverable ? 1 : 0;
    sets.push('discovery = ?');
    args.push(val);
    changes.discoverable = { before: !!guild.discovery, after: !!val };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'tags')) {
    if (!Array.isArray(body.tags)) throw httpError(400, 'tags must be an array');
    const tags = [...new Set(body.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (tags.some((t) => t.length > 32)) throw httpError(400, 'tag too long (max 32)');
    sets.push('tags = ?');
    args.push(JSON.stringify(tags));
    changes.tags = { before: guild.tags, after: tags };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'category')) {
    const cat = body.category === null ? null : String(body.category).trim().toLowerCase().slice(0, 32) || null;
    sets.push('category = ?');
    args.push(cat);
    changes.category = { before: guild.category || null, after: cat };
  }
  for (const field of ['icon', 'banner', 'splash']) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      let v = body[field] === null || body[field] === '' ? null : String(body[field]).trim();
      if (v && !/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|gif|webp)$/i.test(v)) {
        throw httpError(400, `${field} must be an uploaded image URL`);
      }
      sets.push(`${field} = ?`);
      args.push(v);
      changes[field] = { before: guild[field] || null, after: v };
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'systemChannelId')) {
    let cid = body.systemChannelId === null || body.systemChannelId === '' ? null : String(body.systemChannelId);
    if (cid) {
      const ch = getChannelRow(cid);
      if (!ch || ch.guild_id !== guild.id || ![0, 5].includes(ch.type)) throw httpError(400, 'Invalid systemChannelId');
    }
    sets.push('system_channel_id = ?');
    args.push(cid);
    changes.systemChannelId = { before: guild.system_channel_id || null, after: cid };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'verificationLevel')) {
    const v = Number(body.verificationLevel);
    if (!Number.isInteger(v) || v < 0 || v > 3) throw httpError(400, 'verificationLevel must be 0-3');
    sets.push('verification_level = ?');
    args.push(v);
    changes.verificationLevel = { before: guild.verification_level || 0, after: v };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'mfaModeration')) {
    sets.push('mfa_moderation = ?');
    args.push(body.mfaModeration ? 1 : 0);
    changes.mfaModeration = { before: !!guild.mfa_moderation, after: !!body.mfaModeration };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'automodAlertChannelId')) {
    let cid = body.automodAlertChannelId === null || body.automodAlertChannelId === '' ? null : String(body.automodAlertChannelId);
    if (cid) {
      const ch = getChannelRow(cid);
      if (!ch || ch.guild_id !== guild.id) throw httpError(400, 'Invalid automodAlertChannelId');
    }
    sets.push('automod_alert_channel_id = ?');
    args.push(cid);
    changes.automodAlertChannelId = { before: guild.automod_alert_channel_id || null, after: cid };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'showMembersChannelList')) {
    sets.push('show_members_channel_list = ?');
    args.push(body.showMembersChannelList ? 1 : 0);
    changes.showMembersChannelList = { before: !!guild.show_members_channel_list, after: !!body.showMembersChannelList };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'restrictPruneAdmins')) {
    sets.push('restrict_prune_admins = ?');
    args.push(body.restrictPruneAdmins ? 1 : 0);
    changes.restrictPruneAdmins = { before: !!guild.restrict_prune_admins, after: !!body.restrictPruneAdmins };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'activityAlerts')) {
    sets.push('activity_alerts = ?');
    args.push(body.activityAlerts ? 1 : 0);
    changes.activityAlerts = { before: guild.activity_alerts !== 0, after: !!body.activityAlerts };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'vanityCode')) {
    let code = body.vanityCode === null || body.vanityCode === '' ? null : String(body.vanityCode).trim().toLowerCase();
    if (code !== null && !/^[a-z0-9-]{2,32}$/.test(code)) throw httpError(400, 'vanityCode must be 2-32 chars: lowercase letters, numbers, dashes');
    if (code) {
      const taken = db.prepare('SELECT id FROM guilds WHERE vanity_code = ? AND id != ?').get(code, guild.id);
      if (taken) throw httpError(409, 'Vanity URL already in use');
    }
    sets.push('vanity_code = ?');
    args.push(code);
    changes.vanityCode = { before: guild.vanity_code || null, after: code };
  }
  if (sets.length) {
    try {
      db.prepare(`UPDATE guilds SET ${sets.join(', ')} WHERE id = ?`).run(...args, guild.id);
    } catch (err) {
      if (uniqueViolation(err)) throw httpError(409, 'Vanity URL already in use');
      throw err;
    }
    writeAudit(guild.id, req.user.id, 'GUILD_UPDATE', guild.id, 'guild', changes, body.reason || null);
    guildUpdateEmit(guild.id);
  }
  res.json(guildDetail(guild.id, req.user.id));
});

router.delete('/api/guilds/:id', authRequired, (req, res) => {
  const guild = getGuildRow(req.params.id);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (guild.owner_id !== req.user.id) throw httpError(403, 'Only the server owner can delete this server');
  const members = [...guildMemberIds(guild.id)];
  for (const uid of members) sendToUser(uid, { type: 'GUILD_DELETE', data: { guildId: guild.id } });
  db.prepare('DELETE FROM stickers WHERE guild_id = ?').run(guild.id);
  db.prepare('DELETE FROM guilds WHERE id = ?').run(guild.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/members', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const limit = clampInt(req.query.limit, 1, 1000, 100);
  const after = typeof req.query.after === 'string' && req.query.after ? req.query.after : null;
  let sql = `SELECT u.*, gm.guild_id AS guild_id, gm.nickname AS nickname, gm.joined_at AS joined_at, gm.join_method AS join_method, gm.timeout_until AS timeout_until, gm.tag_adopted AS tag_adopted
             FROM guild_members gm JOIN users u ON u.id = gm.user_id WHERE gm.guild_id = ?`;
  const params = [req.params.id];
  if (after) {
    const cur = db
      .prepare('SELECT joined_at, user_id FROM guild_members WHERE guild_id = ? AND user_id = ?')
      .get(req.params.id, after);
    if (cur) {
      sql += ` AND (gm.joined_at > ? OR (gm.joined_at = ? AND gm.user_id > ?))`;
      params.push(cur.joined_at, cur.joined_at, cur.user_id);
    }
  }
  sql += ' ORDER BY gm.joined_at ASC, gm.user_id ASC LIMIT ?';
  params.push(limit);
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(memberPublicByIdFromRow));
});

function memberPublicByIdFromRow(row) {
  // reuse serializer memberPublic via dynamic import avoided: construct with memberPublicById
  return memberPublicById(row.guild_id, row.id);
}

router.post('/api/guilds/:id/tag/adopt', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  db.prepare('UPDATE guild_members SET tag_adopted = 1 WHERE guild_id = ? AND user_id = ?').run(req.params.id, req.user.id);
  checkAndGrant(req.user.id, 'tag_adopt');
  emitMemberUpdate(req.params.id, req.user.id);
  res.json({ adopted: true });
});

router.delete('/api/guilds/:id/tag/adopt', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  db.prepare('UPDATE guild_members SET tag_adopted = 0 WHERE guild_id = ? AND user_id = ?').run(req.params.id, req.user.id);
  emitMemberUpdate(req.params.id, req.user.id);
  res.json({ adopted: false });
});

router.patch('/api/guilds/:id/members/:userId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const targetId = req.params.userId;
  if (!isMember(guild.id, targetId)) throw httpError(404, 'Unknown Member');
  const target = getUserRow(targetId);
  if (!target) throw httpError(404, 'Unknown User');
  const actor = req.user.id;
  const body = req.body || {};
  const isSelf = actor === targetId;
  const actorPerms = guildBasePermissions(guild.id, actor);
  const viewSnapshot = snapshotGuildChannelViewers(guild.id);

  if (Object.prototype.hasOwnProperty.call(body, 'nickname')) {
    if (targetId === guild.owner_id && actor !== guild.owner_id) throw httpError(403, 'Cannot edit the server owner');
    if (isSelf) {
      if (!(actorPerms & PERMS.CHANGE_NICKNAME) && !(actorPerms & PERMS.MANAGE_NICKNAMES)) {
        throw httpError(403, 'Missing Permissions');
      }
    } else {
      if (!(actorPerms & PERMS.MANAGE_NICKNAMES)) throw httpError(403, 'Missing Permissions');
      if (!canModerateTarget(actor, guild.id, targetId)) throw httpError(403, 'Missing Permissions');
    }
    let nick = body.nickname;
    if (nick !== null) {
      if (typeof nick !== 'string') throw httpError(400, 'nickname must be a string or null');
      nick = nick.trim().slice(0, 32) || null;
    }
    db.prepare('UPDATE guild_members SET nickname = ? WHERE guild_id = ? AND user_id = ?').run(nick, guild.id, targetId);
    writeAudit(guild.id, actor, 'MEMBER_UPDATE', targetId, 'member', { nickname: { after: nick } });
  }

  if (Object.prototype.hasOwnProperty.call(body, 'roles')) {
    if (!Array.isArray(body.roles)) throw httpError(400, 'roles must be an array of role ids');
    if (!(actorPerms & PERMS.MANAGE_ROLES)) throw httpError(403, 'Missing Permissions');
    if (!canModerateTarget(actor, guild.id, targetId)) {
      throw httpError(403, actor === targetId ? 'Cannot change your own roles' : 'Cannot edit a member with an equal or higher role');
    }
    const roleIds = [...new Set(body.roles.map(String))];
    for (const rid of roleIds) {
      if (rid === guild.id) throw httpError(400, 'Cannot assign @everyone');
      const role = getRoleRow(rid);
      if (!role || role.guild_id !== guild.id) throw httpError(400, 'Invalid role id');
      if (!canManageRole(actor, guild.id, role, BigInt(role.permissions || '0'))) {
        throw httpError(403, 'Cannot assign a role at or above your highest role or grant permissions you lack');
      }
    }
    const before = getMemberRoleIds(guild.id, targetId);
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guild.id, targetId);
      const ins = db.prepare('INSERT OR IGNORE INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)');
      for (const rid of roleIds) ins.run(guild.id, targetId, rid);
    });
    tx();
    writeAudit(guild.id, actor, 'MEMBER_ROLE_UPDATE', targetId, 'member', { roles: { before, after: roleIds } });
  }

  if (Object.prototype.hasOwnProperty.call(body, 'timeoutUntil')) {
    if (!(actorPerms & PERMS.MODERATE_MEMBERS)) throw httpError(403, 'Missing Permissions');
    if (targetId === guild.owner_id) throw httpError(403, 'Cannot timeout the server owner');
    if (!canModerateTarget(actor, guild.id, targetId)) throw httpError(403, 'Missing Permissions');
    let until = body.timeoutUntil;
    if (until !== null) {
      const n = Number(until);
      if (!Number.isFinite(n) || n <= Date.now()) throw httpError(400, 'timeoutUntil must be null or a future timestamp');
      until = Math.trunc(n);
    }
    const assoc = associatedUserIds(targetId, { actorId: req.user.id });
    db.prepare('UPDATE guild_members SET timeout_until = ? WHERE guild_id = ? AND user_id = ?').run(until, guild.id, targetId);
    for (const uid of assoc.ids) {
      if (uid === targetId) continue;
      if (!isMember(guild.id, uid)) continue;
      // Never escalate: only members the actor may moderate are touched.
      if (!canModerateTarget(actor, guild.id, uid)) continue;
      db.prepare('UPDATE guild_members SET timeout_until = ? WHERE guild_id = ? AND user_id = ?').run(until, guild.id, uid);
      writeAudit(guild.id, actor, 'MEMBER_TIMEOUT', uid, 'member', { timeoutUntil: { after: until }, associatedWith: targetId });
    }
    writeAudit(guild.id, actor, 'MEMBER_TIMEOUT', targetId, 'member', {
      timeoutUntil: { after: until },
      ...(assoc.count > 1 ? { associatedAccounts: assoc.count } : {}),
    });
  }

  applyChannelViewDiffs(guild.id, viewSnapshot);
  const member = emitMemberUpdate(guild.id, targetId);
  res.json(member);
});

function changeMemberRole(req, res, assign) {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const targetId = req.params.userId;
  const roleId = req.params.roleId;
  if (!isMember(guild.id, targetId)) throw httpError(404, 'Unknown Member');
  if (roleId === guild.id) throw httpError(400, 'Cannot modify @everyone role assignment');
  const role = getRoleRow(roleId);
  if (!role || role.guild_id !== guild.id) throw httpError(404, 'Unknown Role');
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_ROLES);
  if (!canModerateTarget(req.user.id, guild.id, targetId)) {
    throw httpError(403, req.user.id === targetId ? 'Cannot change your own roles' : 'Cannot edit a member with an equal or higher role');
  }
  if (!canManageRole(req.user.id, guild.id, role, BigInt(role.permissions || '0'))) {
    throw httpError(403, 'Cannot assign a role at or above your highest role or grant permissions you lack');
  }
  const before = getMemberRoleIds(guild.id, targetId);
  const viewSnapshot = snapshotGuildChannelViewers(guild.id);
  if (assign) {
    db.prepare('INSERT OR IGNORE INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)').run(
      guild.id,
      targetId,
      roleId
    );
  } else {
    db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ? AND role_id = ?').run(
      guild.id,
      targetId,
      roleId
    );
  }
  writeAudit(guild.id, req.user.id, 'MEMBER_ROLE_UPDATE', targetId, 'member', {
    roles: { before, after: getMemberRoleIds(guild.id, targetId) },
  });
  applyChannelViewDiffs(guild.id, viewSnapshot);
  const member = emitMemberUpdate(guild.id, targetId);
  res.json(member);
}

router.put('/api/guilds/:id/members/:userId/roles/:roleId', authRequired, (req, res) => changeMemberRole(req, res, true));
router.delete('/api/guilds/:id/members/:userId/roles/:roleId', authRequired, (req, res) => changeMemberRole(req, res, false));

router.delete('/api/guilds/:id/members/:userId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const targetId = req.params.userId;
  if (!isMember(guild.id, targetId)) throw httpError(404, 'Unknown Member');
  if (targetId === guild.owner_id) throw httpError(400, 'Cannot kick the server owner');
  if (targetId === req.user.id) throw httpError(400, 'Use leave instead of kicking yourself');
  requireGuildPerm(guild.id, req.user.id, PERMS.KICK_MEMBERS);
  if (!canModerateTarget(req.user.id, guild.id, targetId)) throw httpError(403, 'Missing Permissions');
  const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 512) : null;
  // BJ: kick every associated account that shares a device, never escalating.
  const assoc = associatedUserIds(targetId, { actorId: req.user.id });
  const kicked = [targetId];
  for (const uid of assoc.ids) {
    if (uid === targetId || uid === req.user.id) continue;
    if (!isMember(guild.id, uid)) continue;
    if (uid === guild.owner_id) continue;
    if (!canModerateTarget(req.user.id, guild.id, uid)) continue;
    kicked.push(uid);
  }
  const tx = db.transaction(() => {
    for (const uid of kicked) {
      db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guild.id, uid);
      db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guild.id, uid);
    }
  });
  tx();
  for (const uid of kicked) {
    if (uid !== targetId) {
      writeAudit(guild.id, req.user.id, 'MEMBER_KICK', uid, 'member', { associatedWith: targetId }, reason);
    }
  }
  writeAudit(guild.id, req.user.id, 'MEMBER_KICK', targetId, 'member', {
    ...(kicked.length > 1 ? { associatedAccounts: kicked.length } : {}),
  }, reason);
  for (const uid of kicked) {
    broadcastGuild(guild.id, { type: 'GUILD_MEMBER_REMOVE', data: { guildId: guild.id, userId: uid } });
    sendToUser(uid, { type: 'GUILD_DELETE', data: { guildId: guild.id } });
  }
  const sc = resolveSystemChannel(guild.id);
  if (sc) {
    const sm = insertSystemMessage({
      channel: sc,
      actorId: req.user.id,
      kind: 'member_leave',
      payload: { userId: targetId, username: usernameOf(targetId), kicked: true },
    });
    if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
  }
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Bans
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/bans', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.BAN_MEMBERS);
  const rows = db
    .prepare(
      `SELECT b.*, u.*, b.user_id AS banned_user_id FROM guild_bans b JOIN users u ON u.id = b.user_id
       WHERE b.guild_id = ? ORDER BY b.created_at DESC`
    )
    .all(guild.id);
  res.json(
    rows.map((row) => ({
      user: userWithLivePresence(row),
      reason: row.reason || null,
      moderatorId: row.moderator_id,
      createdAt: row.created_at,
    }))
  );
});

router.put('/api/guilds/:id/bans/:userId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.BAN_MEMBERS);
  const targetId = req.params.userId;
  const target = getUserRow(targetId);
  if (!target) throw httpError(404, 'Unknown User');
  if (targetId === guild.owner_id) throw httpError(403, 'Cannot ban the server owner');
  if (targetId === req.user.id) throw httpError(400, 'Cannot ban yourself');
  if (!canModerateTarget(req.user.id, guild.id, targetId)) throw httpError(403, 'Missing Permissions');
  const body = req.body || {};
  const reason = typeof body.reason === 'string' ? body.reason.slice(0, 512) : null;
  const now = Date.now();
  // BJ: banning an account also bans the accounts associated with its device
  // (even non-members), without escalating past the actor's own rank.
  const assoc = associatedUserIds(targetId, { actorId: req.user.id });
  const banned = [targetId];
  for (const uid of assoc.ids) {
    if (uid === targetId || uid === req.user.id) continue;
    if (uid === guild.owner_id) continue;
    // Non-members have no rank to compare; equal/higher rank members are skipped.
    if (isMember(guild.id, uid) && !canModerateTarget(req.user.id, guild.id, uid)) continue;
    banned.push(uid);
  }
  const wasMember = new Map(banned.map((uid) => [uid, isMember(guild.id, uid)]));
  const tx = db.transaction(() => {
    const upsertBan = db.prepare(
      `INSERT INTO guild_bans (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET moderator_id = excluded.moderator_id, reason = excluded.reason, created_at = excluded.created_at`
    );
    for (const uid of banned) {
      upsertBan.run(guild.id, uid, req.user.id, reason, now);
      db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guild.id, uid);
      db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guild.id, uid);
    }
  });
  tx();
  for (const uid of banned) {
    if (uid !== targetId) {
      writeAudit(guild.id, req.user.id, 'MEMBER_BAN_ADD', uid, 'member', { associatedWith: targetId }, reason);
    }
  }
  writeAudit(guild.id, req.user.id, 'MEMBER_BAN_ADD', targetId, 'member', {
    ...(banned.length > 1 ? { associatedAccounts: banned.length } : {}),
  }, reason);
  for (const uid of banned) {
    if (wasMember.get(uid)) {
      broadcastGuild(guild.id, { type: 'GUILD_MEMBER_REMOVE', data: { guildId: guild.id, userId: uid } });
      sendToUser(uid, { type: 'GUILD_DELETE', data: { guildId: guild.id } });
    }
    broadcastGuild(guild.id, { type: 'GUILD_BAN_ADD', data: { guildId: guild.id, userId: uid } });
  }
  const scBan = resolveSystemChannel(guild.id);
  if (scBan) {
    const sm = insertSystemMessage({
      channel: scBan,
      actorId: req.user.id,
      kind: 'member_ban',
      payload: { userId: targetId, username: usernameOf(targetId) },
    });
    if (sm) broadcastMessageEvent(scBan, 'MESSAGE_CREATE', sm);
  }
  res.status(204).end();
});

router.delete('/api/guilds/:id/bans/:userId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.BAN_MEMBERS);
  const targetId = req.params.userId;
  const existing = db
    .prepare('SELECT 1 AS ok FROM guild_bans WHERE guild_id = ? AND user_id = ?')
    .get(guild.id, targetId);
  if (!existing) throw httpError(404, 'Unknown Ban');
  db.prepare('DELETE FROM guild_bans WHERE guild_id = ? AND user_id = ?').run(guild.id, targetId);
  writeAudit(guild.id, req.user.id, 'MEMBER_BAN_REMOVE', targetId, 'member', {});
  broadcastGuild(guild.id, { type: 'GUILD_BAN_REMOVE', data: { guildId: guild.id, userId: targetId } });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/roles', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(getRoles(req.params.id).map(rolePublic));
});

// View Server As Role preview: what channels a role can see + its effective
// guild permissions. Owner/admin only.
router.get('/api/guilds/:id/roles/:roleId/preview', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  const actorIsOwner = guild.owner_id === req.user.id;
  const actorAdmin = actorIsOwner || (guildBasePermissions(guild.id, req.user.id) & PERMS.ADMINISTRATOR) !== 0n;
  if (!actorAdmin) throw httpError(403, 'View Server As Role is only available to Server Owners and Admins');
  const role = getRoleRow(req.params.roleId);
  if (!role || role.guild_id !== guild.id) throw httpError(404, 'Unknown Role');
  const perms = roleBasePermissions(guild.id, role.id);
  const visible = visibleChannelsForRole(guild.id, role.id);
  res.json({
    role: rolePublic(role),
    permissions: perms.toString(),
    channels: visible.map((c) => ({ id: c.id, name: c.name, type: c.type, parentId: c.parent_id || null, position: c.position })),
  });
});

router.post('/api/guilds/:id/roles', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_ROLES);
  const body = req.body || {};
  const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
  const icon = validateRoleIcon(body.icon);
  const permsBig = body.permissions !== undefined ? toBigIntPerm(body.permissions) : 0n;
  if (!canGrantPermissions(guild.id, req.user.id, permsBig)) {
    throw httpError(403, 'Cannot grant permissions you do not hold');
  }
  const permissions = permsBig.toString();
  const color = normalizeColor(body.color, 0);
  const hoist = body.hoist ? 1 : 0;
  const mentionable = body.mentionable ? 1 : 0;
  const style = ['solid', 'gradient', 'holographic'].includes(body.style) ? body.style : 'solid';
  const maxPos = db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM roles WHERE guild_id = ?').get(guild.id).m;
  const actorIsOwner = guild.owner_id === req.user.id;
  const actorAdmin = actorIsOwner || (guildBasePermissions(guild.id, req.user.id) & PERMS.ADMINISTRATOR) !== 0n;
  const actorMax = highestRolePosition(guild.id, req.user.id);
  // Client position is ignored; the server assigns a position below the creator's own highest role for non-admins.
  const position = actorAdmin ? maxPos + 1 : Math.max(0, Math.min(maxPos + 1, actorMax - 1));
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO roles (id, guild_id, name, icon, permissions, color, hoist, mentionable, position, style, managed, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, guild.id, name, icon, permissions, color, hoist, mentionable, position, style, now);
  const role = rolePublic(getRoleRow(id));
  writeAudit(guild.id, req.user.id, 'ROLE_CREATE', id, 'role', { name: { after: name }, icon: { after: icon }, permissions: { after: permissions }, color: { after: color } });
  broadcastGuild(guild.id, { type: 'ROLE_CREATE', data: role });
  res.status(201).json(role);
});

router.patch('/api/guilds/:id/roles/:roleId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_ROLES);
  const role = getRoleRow(req.params.roleId);
  if (!role || role.guild_id !== guild.id) throw httpError(404, 'Unknown Role');
  const body = req.body || {};
  if (!canManageRole(req.user.id, guild.id, role)) {
    throw httpError(403, 'Cannot edit a role at or above your highest role');
  }
  const newPermsBig =
    Object.prototype.hasOwnProperty.call(body, 'permissions') ? toBigIntPerm(body.permissions) : BigInt(role.permissions || '0');
  if (!canGrantPermissions(guild.id, req.user.id, newPermsBig)) {
    throw httpError(403, 'Cannot grant permissions you do not hold');
  }
  const sets = [];
  const args = [];
  const changes = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    if (role.id === guild.id) throw httpError(400, 'Cannot rename @everyone');
    const name = cleanText(body.name, { min: 1, max: 100, field: 'name' });
    sets.push('name = ?');
    args.push(name);
    changes.name = { before: role.name, after: name };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'permissions')) {
    const permissions = newPermsBig.toString();
    sets.push('permissions = ?');
    args.push(permissions);
    changes.permissions = { before: role.permissions, after: permissions };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) {
    const icon = validateRoleIcon(body.icon);
    sets.push('icon = ?');
    args.push(icon);
    changes.icon = { before: role.icon || null, after: icon };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'color')) {
    const color = normalizeColor(body.color, role.color);
    sets.push('color = ?');
    args.push(color);
    changes.color = { before: role.color, after: color };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'hoist')) {
    sets.push('hoist = ?');
    args.push(body.hoist ? 1 : 0);
    changes.hoist = { after: !!body.hoist };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'style')) {
    const style = ['solid', 'gradient', 'holographic'].includes(body.style) ? body.style : 'solid';
    sets.push('style = ?');
    args.push(style);
    changes.style = { after: style };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'mentionable')) {
    sets.push('mentionable = ?');
    args.push(body.mentionable ? 1 : 0);
    changes.mentionable = { after: !!body.mentionable };
  }
  if (Object.prototype.hasOwnProperty.call(body, 'position')) {
    const pos = Math.trunc(Number(body.position));
    if (!Number.isFinite(pos) || pos < 0 || pos > 10000) throw httpError(400, 'position must be 0-10000');
    const actorIsOwnerP = guild.owner_id === req.user.id;
    const actorAdminP = actorIsOwnerP || (guildBasePermissions(guild.id, req.user.id) & PERMS.ADMINISTRATOR) !== 0n;
    if (!actorAdminP) {
      const actorMaxP = highestRolePosition(guild.id, req.user.id);
      if (pos >= actorMaxP) throw httpError(403, 'Cannot move a role at or above your highest role');
    }
    sets.push('position = ?');
    args.push(pos);
    changes.position = { before: role.position, after: pos };
  }
  if (sets.length) {
    const viewSnapshot = snapshotGuildChannelViewers(guild.id);
    db.prepare(`UPDATE roles SET ${sets.join(', ')} WHERE id = ?`).run(...args, role.id);
    writeAudit(guild.id, req.user.id, 'ROLE_UPDATE', role.id, 'role', changes);
    applyChannelViewDiffs(guild.id, viewSnapshot);
    broadcastGuild(guild.id, { type: 'ROLE_UPDATE', data: rolePublic(getRoleRow(role.id)) });
  }
  res.json(rolePublic(getRoleRow(role.id)));
});

router.delete('/api/guilds/:id/roles/:roleId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_ROLES);
  const role = getRoleRow(req.params.roleId);
  if (!role || role.guild_id !== guild.id) throw httpError(404, 'Unknown Role');
  if (role.id === guild.id) throw httpError(400, 'Cannot delete @everyone');
  if (!canManageRole(req.user.id, guild.id, role)) {
    throw httpError(403, 'Cannot delete a role at or above your highest role');
  }
  const affected = db
    .prepare('SELECT user_id FROM member_roles WHERE guild_id = ? AND role_id = ?')
    .all(guild.id, role.id)
    .map((r) => r.user_id);
  const viewSnapshot = snapshotGuildChannelViewers(guild.id);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM member_roles WHERE role_id = ?').run(role.id);
    db.prepare('DELETE FROM channel_overwrites WHERE target_id = ? AND type = ?').run(role.id, 'role');
    db.prepare('DELETE FROM roles WHERE id = ?').run(role.id);
  });
  tx();
  writeAudit(guild.id, req.user.id, 'ROLE_DELETE', role.id, 'role', { name: role.name });
  broadcastGuild(guild.id, { type: 'ROLE_DELETE', data: { guildId: guild.id, roleId: role.id } });
  applyChannelViewDiffs(guild.id, viewSnapshot);
  for (const uid of affected) emitMemberUpdate(guild.id, uid);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/invites', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (!canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD) && !canGuild(guild.id, req.user.id, PERMS.CREATE_INSTANT_INVITE)) {
    throw httpError(403, 'Missing Permissions');
  }
  const rows = db.prepare('SELECT * FROM invites WHERE guild_id = ? ORDER BY created_at DESC').all(guild.id);
  res.json(rows.map(invitePublic));
});

router.post('/api/guilds/:id/invites', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (!canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD) && !canGuild(guild.id, req.user.id, PERMS.CREATE_INSTANT_INVITE)) {
    throw httpError(403, 'Missing Permissions');
  }
  const body = req.body || {};
  // Invites are server-wide: channelId is ignored and never stored.
  const now = Date.now();
  const maxUses = Number.isFinite(Number(body.maxUses)) && Number(body.maxUses) > 0 ? Math.trunc(Number(body.maxUses)) : null;
  const expiresAt = Number.isFinite(Number(body.expiresAt)) && Number(body.expiresAt) > now ? Math.trunc(Number(body.expiresAt)) : null;
  const code = inviteCode();
  db.prepare(
    'INSERT INTO invites (code, guild_id, channel_id, inviter_id, created_at, uses, max_uses, expires_at) VALUES (?, ?, NULL, ?, ?, 0, ?, ?)'
  ).run(code, guild.id, req.user.id, now, maxUses, expiresAt);
  const invite = invitePublic(db.prepare('SELECT * FROM invites WHERE code = ?').get(code));
  writeAudit(guild.id, req.user.id, 'INVITE_CREATE', code, 'invite', { maxUses, expiresAt });
  res.status(201).json(invite);
});

router.get('/api/invites/:code', (req, res) => {
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(req.params.code);
  if (!invite) throw httpError(404, 'Unknown Invite');
  res.json(invitePublic(invite));
});

router.post('/api/invites/:code', authRequired, (req, res) => {
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(req.params.code);
  if (!invite) throw httpError(404, 'Unknown Invite');
  const now = Date.now();
  if (invite.expires_at && invite.expires_at < now) throw httpError(410, 'Invite expired');
  if (invite.max_uses && invite.uses >= invite.max_uses) throw httpError(410, 'Invite has reached its maximum uses');
  const banned = db
    .prepare('SELECT 1 AS ok FROM guild_bans WHERE guild_id = ? AND user_id = ?')
    .get(invite.guild_id, req.user.id);
  if (banned) throw httpError(403, 'You are banned from this server');
  if (!isMember(invite.guild_id, req.user.id)) {
    const join = db.transaction(() => {
      db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at, join_method, last_active_at) VALUES (?, ?, NULL, ?, ?, ?)').run(
        invite.guild_id,
        req.user.id,
        now,
        'Invite',
        now
      );
      db.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ?').run(invite.code);
    });
    join();
    checkAndGrant(req.user.id, 'member_join');
    checkAndGrant(getGuildRow(invite.guild_id)?.owner_id, 'member_join');
    const full = guildDetail(invite.guild_id, req.user.id);
    sendToUser(req.user.id, { type: 'GUILD_CREATE', data: full });
    broadcastGuild(invite.guild_id, {
      type: 'GUILD_MEMBER_ADD',
      data: { guildId: invite.guild_id, member: memberPublicById(invite.guild_id, req.user.id) },
    });
    const sc = resolveSystemChannel(invite.guild_id);
    if (sc) {
      const sm = insertSystemMessage({
        channel: sc,
        actorId: req.user.id,
        kind: 'member_join',
        payload: { userId: req.user.id, username: usernameOf(req.user.id) },
      });
      if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
    }
  }
  res.json(guildDetail(invite.guild_id, req.user.id));
});

router.delete('/api/invites/:code', authRequired, (req, res) => {
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(req.params.code);
  if (!invite) throw httpError(404, 'Unknown Invite');
  const guild = getGuildRow(invite.guild_id);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (!isMember(guild.id, req.user.id)) throw httpError(403, 'Missing Access');
  if (invite.inviter_id !== req.user.id && !canGuild(guild.id, req.user.id, PERMS.MANAGE_GUILD)) {
    throw httpError(403, 'Missing Permissions');
  }
  db.prepare('DELETE FROM invites WHERE code = ?').run(invite.code);
  writeAudit(guild.id, req.user.id, 'INVITE_DELETE', invite.code, 'invite', {});
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Leave guild (non-owner)
// ---------------------------------------------------------------------------

function leaveGuild(req, res) {
  const guild = requireGuildMember(req.params.id, req.user.id);
  if (guild.owner_id === req.user.id) {
    throw httpError(409, 'Server owner cannot leave — transfer ownership or delete the server');
  }
  const username = usernameOf(req.user.id);
  disconnectVoiceUser(guild.id, req.user.id);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guild.id, req.user.id);
    db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guild.id, req.user.id);
    db.prepare('DELETE FROM voice_moderation WHERE user_id = ? AND guild_id = ?').run(req.user.id, guild.id);
    db.prepare('DELETE FROM guild_boosts WHERE guild_id = ? AND user_id = ?').run(guild.id, req.user.id);
  });
  tx();
  writeAudit(guild.id, req.user.id, 'MEMBER_LEAVE', req.user.id, 'member', { username });
  broadcastGuild(guild.id, { type: 'GUILD_MEMBER_REMOVE', data: { guildId: guild.id, userId: req.user.id } });
  sendToUser(req.user.id, { type: 'GUILD_DELETE', data: { guildId: guild.id } });
  const sc = resolveSystemChannel(guild.id);
  if (sc) {
    const sm = insertSystemMessage({
      channel: sc,
      actorId: req.user.id,
      kind: 'member_leave',
      payload: { userId: req.user.id, username, kicked: false },
    });
    if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
  }
  res.status(204).end();
}

router.delete('/api/guilds/:id/leave', authRequired, leaveGuild);
router.post('/api/guilds/:id/leave', authRequired, leaveGuild);

// ---------------------------------------------------------------------------
// Discovery join
// ---------------------------------------------------------------------------

router.post('/api/discovery/guilds/:id/join', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'discovery-join', 10, 60000)) return;
  const guild = getGuildRow(req.params.id);
  if (!guild || !guild.discovery) throw httpError(404, 'Unknown Guild');
  const banned = db
    .prepare('SELECT 1 AS ok FROM guild_bans WHERE guild_id = ? AND user_id = ?')
    .get(guild.id, req.user.id);
  if (banned) throw httpError(403, 'You are banned from this server');
  if (!isMember(guild.id, req.user.id)) {
    const now = Date.now();
    const tx = db.transaction(() => {
      db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at, join_method, last_active_at) VALUES (?, ?, NULL, ?, ?, ?)').run(
        guild.id,
        req.user.id,
        now,
        'Discovery',
        now
      );
    });
    tx();
    checkAndGrant(req.user.id, 'member_join');
    checkAndGrant(guild.owner_id, 'member_join');
    writeAudit(guild.id, req.user.id, 'MEMBER_JOIN', req.user.id, 'member', { source: 'discovery' });
    broadcastGuild(guild.id, {
      type: 'GUILD_MEMBER_ADD',
      data: { guildId: guild.id, member: memberPublicById(guild.id, req.user.id) },
    });
    const sc = resolveSystemChannel(guild.id);
    if (sc) {
      const sm = insertSystemMessage({
        channel: sc,
        actorId: req.user.id,
        kind: 'member_join',
        payload: { userId: req.user.id, username: usernameOf(req.user.id), source: 'discovery' },
      });
      if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
    }
  }
  const detail = guildDetail(guild.id, req.user.id);
  sendToUser(req.user.id, { type: 'GUILD_CREATE', data: detail });
  res.json(detail);
});

// ---------------------------------------------------------------------------
// Ownership transfer
// ---------------------------------------------------------------------------

router.post('/api/guilds/:id/transfer-ownership', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'transfer', 5, 60000)) return;
  const guild = getGuildRow(req.params.id);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (guild.owner_id !== req.user.id) throw httpError(403, 'Only the server owner can transfer ownership');
  const targetId = String((req.body || {}).userId || '');
  if (!targetId) throw httpError(400, 'userId is required');
  if (targetId === req.user.id) throw httpError(400, 'You already own this server');
  const target = getUserRow(targetId);
  if (!target || !isMember(guild.id, targetId)) throw httpError(400, 'Target is not a member of this server');
  const viewSnapshot = snapshotGuildChannelViewers(guild.id);
  db.prepare('UPDATE guilds SET owner_id = ? WHERE id = ?').run(targetId, guild.id);
  writeAudit(guild.id, req.user.id, 'OWNERSHIP_TRANSFER', targetId, 'member', {
    ownerId: { before: req.user.id, after: targetId },
  });
  applyChannelViewDiffs(guild.id, viewSnapshot);
  guildUpdateEmit(guild.id);
  emitMemberUpdate(guild.id, req.user.id);
  emitMemberUpdate(guild.id, targetId);
  const sc = resolveSystemChannel(guild.id);
  if (sc) {
    const sm = insertSystemMessage({
      channel: sc,
      actorId: req.user.id,
      kind: 'ownership_transfer',
      payload: { username: usernameOf(req.user.id), newOwnerId: targetId, newOwnerUsername: target.username },
    });
    if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
  }
  res.json(guildDetail(guild.id, req.user.id));
});

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

router.get('/api/guilds/:id/audit-logs', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.VIEW_AUDIT_LOG);
  const limit = clampInt(req.query.limit, 1, 100, 50);
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;
  const actionType = typeof req.query.actionType === 'string' && req.query.actionType ? req.query.actionType : null;
  const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : null;
  const targetId = typeof req.query.targetId === 'string' && req.query.targetId ? req.query.targetId : null;
  const targetType = typeof req.query.targetType === 'string' && req.query.targetType ? req.query.targetType : null;
  let sql = 'SELECT * FROM audit_log WHERE guild_id = ?';
  const params = [guild.id];
  if (actionType) {
    const types = actionType.split(',').map((s) => s.trim()).filter(Boolean);
    if (types.length) {
      sql += ` AND action_type IN (${types.map(() => '?').join(',')})`;
      params.push(...types);
    }
  }
  if (userId) {
    sql += ' AND actor_id = ?';
    params.push(userId);
  }
  if (targetId) {
    sql += ' AND target_id = ?';
    params.push(targetId);
  }
  if (targetType) {
    sql += ' AND target_type = ?';
    params.push(targetType);
  }
  if (req.query.from !== undefined || req.query.to !== undefined) {
    if (req.query.from !== undefined) {
      const from = Number(req.query.from);
      if (!Number.isFinite(from)) throw httpError(400, 'Invalid from timestamp');
      sql += ' AND created_at >= ?';
      params.push(from);
    }
    if (req.query.to !== undefined) {
      const to = Number(req.query.to);
      if (!Number.isFinite(to)) throw httpError(400, 'Invalid to timestamp');
      sql += ' AND created_at <= ?';
      params.push(to);
    }
  }
  if (before) {
    const cur = db.prepare('SELECT created_at, id FROM audit_log WHERE id = ? AND guild_id = ?').get(before, guild.id);
    if (!cur) throw httpError(400, 'Invalid before cursor');
    sql += ' AND (created_at < ? OR (created_at = ? AND id < ?))';
    params.push(cur.created_at, cur.created_at, cur.id);
  }
  sql += ' ORDER BY created_at DESC, id DESC LIMIT ?';
  params.push(limit);
  res.json(db.prepare(sql).all(...params).map(auditPublic));
});

export default router;
