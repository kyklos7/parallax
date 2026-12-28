import {
  db,
  guildMemberIds,
  getChannelRow,
  getGuildRow,
  getMessageRow,
} from './db.js';
import { httpError, snowflake, publicUser } from './util.js';
import { channelPermissions, PERMS } from './perms.js';
import { sendPushToUser } from './push.js';
import { getStatus } from './presence.js';

const VALID_LEVELS = new Set(['all', 'mentions', 'none']);
const MENTION_RE = /<@!?(\d+)>/g;
const ROLE_MENTION_RE = /<@&(\d+)>/g;

function rowToSetting(row) {
  if (!row) return null;
  return {
    scope: row.scope_type,
    id: row.scope_id,
    level: row.level,
    mutedUntil: row.muted_until || null,
    muted: !!(row.muted_until && row.muted_until > Date.now()),
    suppressEveryone: !!row.suppress_everyone,
    suppressRoles: !!row.suppress_roles,
    updatedAt: row.updated_at,
  };
}

export function getNotificationSettings(userId) {
  const rows = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').all(userId);
  const guilds = [];
  const channels = [];
  for (const row of rows) {
    const setting = rowToSetting(row);
    if (row.scope_type === 'guild') guilds.push({ guildId: row.scope_id, ...setting });
    else channels.push({ channelId: row.scope_id, ...setting });
  }
  return { guilds, channels };
}

export function getSettingRow(userId, scope, id) {
  return db
    .prepare('SELECT * FROM notification_settings WHERE user_id = ? AND scope_type = ? AND scope_id = ?')
    .get(userId, scope, id);
}

export function setNotificationSetting(userId, opts = {}) {
  const { scope, id, level, mutedUntil, suppressEveryone, suppressRoles, muteSeconds } = opts;
  const scopeType = scope === 'guild' ? 'guild' : scope === 'channel' ? 'channel' : null;
  if (!scopeType) throw httpError(400, 'scope must be "guild" or "channel"');
  const scopeId = String(id || '');
  if (!scopeId) throw httpError(400, 'id is required');
  if (scopeType === 'guild') {
    const guild = getGuildRow(scopeId);
    if (!guild) throw httpError(404, 'Unknown Guild');
    const isMember = db.prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?').get(scopeId, userId);
    if (!isMember) throw httpError(403, 'Missing Access');
  } else {
    const channel = getChannelRow(scopeId);
    if (!channel) throw httpError(404, 'Unknown Channel');
    if (channel.guild_id) {
      const isMember = db.prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?').get(channel.guild_id, userId);
      if (!isMember) throw httpError(403, 'Missing Access');
      if (!(channelPermissions(channel, userId) & PERMS.VIEW_CHANNEL)) throw httpError(403, 'Missing Access');
    } else {
      const isDm = db.prepare('SELECT 1 AS ok FROM dm_members WHERE channel_id = ? AND user_id = ?').get(channel.id, userId);
      if (!isDm) throw httpError(403, 'Missing Access');
    }
  }
  const existing = getSettingRow(userId, scopeType, scopeId);
  const nextLevel = level !== undefined ? String(level) : existing?.level || 'all';
  if (!VALID_LEVELS.has(nextLevel)) throw httpError(400, 'level must be all, mentions or none');
  let nextMutedUntil = existing?.muted_until ?? null;
  if (mutedUntil !== undefined) {
    if (mutedUntil === null || mutedUntil === 0 || mutedUntil === false) nextMutedUntil = null;
    else {
      const n = Number(mutedUntil);
      if (!Number.isFinite(n) || n <= 0) throw httpError(400, 'mutedUntil must be a timestamp or null');
      nextMutedUntil = Math.trunc(n);
    }
  } else if (typeof muteSeconds === 'number') {
    nextMutedUntil = Date.now() + Math.max(0, muteSeconds) * 1000;
  }
  const nextSuppressEveryone =
    suppressEveryone !== undefined ? (suppressEveryone ? 1 : 0) : existing?.suppress_everyone || 0;
  const nextSuppressRoles = suppressRoles !== undefined ? (suppressRoles ? 1 : 0) : existing?.suppress_roles || 0;
  db.prepare(
    `INSERT INTO notification_settings (user_id, scope_type, scope_id, level, muted_until, suppress_everyone, suppress_roles, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, scope_type, scope_id) DO UPDATE SET
       level = excluded.level, muted_until = excluded.muted_until,
       suppress_everyone = excluded.suppress_everyone, suppress_roles = excluded.suppress_roles, updated_at = excluded.updated_at`
  ).run(userId, scopeType, scopeId, nextLevel, nextMutedUntil, nextSuppressEveryone, nextSuppressRoles, Date.now());
  return rowToSetting(getSettingRow(userId, scopeType, scopeId));
}

export function getHighlights(userId) {
  return db
    .prepare('SELECT word FROM highlights WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId)
    .map((r) => r.word);
}

export function setHighlights(userId, words) {
  if (!Array.isArray(words)) throw httpError(400, 'words must be an array');
  const clean = [...new Set(words.map((w) => String(w).trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  for (const w of clean) if (w.length > 60) throw httpError(400, 'Highlight word too long (max 60)');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM highlights WHERE user_id = ?').run(userId);
    const ins = db.prepare('INSERT OR IGNORE INTO highlights (user_id, word, created_at) VALUES (?, ?, ?)');
    const now = Date.now();
    for (const w of clean) ins.run(userId, w, now);
  });
  tx();
  return clean;
}

/** Effective notification decision for a user in a channel. */
export function effectiveNotification(userId, channel) {
  const channelSetting = channel.guild_id ? getSettingRow(userId, 'channel', channel.id) : null;
  const guildSetting = channel.guild_id ? getSettingRow(userId, 'guild', channel.guild_id) : null;
  const setting = channelSetting || guildSetting || null;
  const level = setting?.level || 'all';
  const mutedUntil = setting?.muted_until || null;
  const muted = !!(mutedUntil && mutedUntil > Date.now());
  return {
    level,
    muted,
    mutedUntil,
    suppressEveryone: !!(setting?.suppress_everyone || (channelSetting && guildSetting ? guildSetting.suppress_everyone : 0)),
    suppressRoles: !!(setting?.suppress_roles || (channelSetting && guildSetting ? guildSetting.suppress_roles : 0)),
    source: channelSetting ? 'channel' : guildSetting ? 'guild' : 'default',
  };
}

function viewersFor(channel) {
  if (!channel.guild_id) {
    return new Set(db.prepare('SELECT user_id FROM dm_members WHERE channel_id = ?').all(channel.id).map((r) => r.user_id));
  }
  const out = new Set();
  for (const uid of guildMemberIds(channel.guild_id)) {
    if (channelPermissions(channel, uid) & PERMS.VIEW_CHANNEL) out.add(uid);
  }
  return out;
}

/**
 * Record mentions + increment mention counts for a newly created message.
 * Types: mention (direct <@id> / reply), everyone (@everyone/@here), role (<@&id>), highlight (keyword).
 */
export function processMentions(messageRow, channel) {
  if (!messageRow || !channel) return;
  const authorId = messageRow.author_id;
  const content = messageRow.content || '';
  const viewers = viewersFor(channel);
  const targets = new Map(); // userId -> type (highest priority first)
  const setTarget = (uid, type) => {
    if (!uid || uid === authorId || !viewers.has(uid)) return;
    if (!targets.has(uid)) targets.set(uid, type);
  };

  // direct mentions
  let m;
  MENTION_RE.lastIndex = 0;
  while ((m = MENTION_RE.exec(content))) setTarget(m[1], 'mention');
  // role mentions
  const authorPerms = channel.guild_id ? channelPermissions(channel, authorId) : null;
  const canMentionEveryone = !channel.guild_id || !!(authorPerms & PERMS.MENTION_EVERYONE);
  ROLE_MENTION_RE.lastIndex = 0;
  const roleTargets = [];
  while ((m = ROLE_MENTION_RE.exec(content))) roleTargets.push(m[1]);
  for (const roleId of roleTargets) {
    if (roleId === channel.guild_id) {
      if (canMentionEveryone) {
        for (const uid of viewers) setTarget(uid, 'everyone');
      }
      continue;
    }
    const rows = db.prepare('SELECT user_id FROM member_roles WHERE guild_id = ? AND role_id = ?').all(channel.guild_id, roleId);
    for (const r of rows) setTarget(r.user_id, 'role');
  }
  if (channel.guild_id && canMentionEveryone && (/@everyone\b/.test(content) || /@here\b/.test(content))) {
    for (const uid of viewers) setTarget(uid, 'everyone');
  }
  // reply target counts as mention
  if (messageRow.reply_to) {
    const ref = getMessageRow(messageRow.reply_to);
    if (ref) setTarget(ref.author_id, 'mention');
  }

  // highlights (keyword)
  if (content && channel.guild_id) {
    const lower = content.toLowerCase();
    const highlighted = db
      .prepare('SELECT user_id, word FROM highlights')
      .all()
      .filter((h) => viewers.has(h.user_id) && h.user_id !== authorId && lower.includes(h.word));
    for (const h of highlighted) {
      if (!targets.has(h.user_id)) targets.set(h.user_id, 'highlight');
    }
  }

  const now = messageRow.created_at || Date.now();
  const insMention = db.prepare(
    `INSERT INTO inbox_mentions (id, user_id, message_id, channel_id, guild_id, type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const bump = db.prepare(
    `INSERT INTO read_states (user_id, channel_id, last_message_id, last_read_at, mention_count)
     VALUES (?, ?, NULL, 0, 1)
     ON CONFLICT(user_id, channel_id) DO UPDATE SET mention_count = mention_count + 1`
  );
  const tx = db.transaction(() => {
    for (const [uid, type] of targets) {
      if (type === 'highlight' && !channel.guild_id) continue;
      const eff = effectiveNotification(uid, channel);
      if (eff.muted || eff.level === 'none') continue;
      if (type === 'everyone' && eff.suppressEveryone) continue;
      if (type === 'role' && eff.suppressRoles) continue;
      if (type === 'highlight' && eff.level === 'mentions') {
        // highlights still count per Discord semantics
      }
      insMention.run(snowflake(), uid, messageRow.id, channel.id, channel.guild_id || null, type, now);
      bump.run(uid, channel.id);
      if (channel.guild_id && getStatus(uid) === 'offline') {
        const author = db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(authorId);
        const channelName = channel.name ? `#${channel.name}` : 'Direct Message';
        sendPushToUser(uid, {
          type: 'mention',
          title: `${author?.display_name || author?.username || 'Someone'} mentioned you`,
          body: `${channelName}: ${content.slice(0, 120)}`,
          guildId: channel.guild_id,
          channelId: channel.id,
          messageId: messageRow.id,
          url: `https://parallax.kyklos.dev/channels/${channel.guild_id}/${channel.id}`,
        });
      }
    }
  });
  tx();
}

export function getInbox(userId, limit = 50) {
  const rows = db
    .prepare(
      `SELECT im.*, m.content AS content, m.author_id AS author_id, c.name AS channel_name
       FROM inbox_mentions im
       JOIN messages m ON m.id = im.message_id
       JOIN channels c ON c.id = im.channel_id
       WHERE im.user_id = ?
       ORDER BY im.created_at DESC, im.id DESC LIMIT ?`
    )
    .all(userId, limit);
  const mentions = rows.map((row) => {
    const author = db.prepare('SELECT * FROM users WHERE id = ?').get(row.author_id);
    return {
      id: row.id,
      messageId: row.message_id,
      channelId: row.channel_id,
      channelName: row.channel_name || '',
      guildId: row.guild_id || null,
      type: row.type,
      author: publicUser(author),
      content: row.content,
      createdAt: row.created_at,
    };
  });
  const unread = db
    .prepare('SELECT * FROM read_states WHERE user_id = ? AND mention_count > 0 ORDER BY mention_count DESC')
    .all(userId)
    .map((r) => ({
      channelId: r.channel_id,
      mentionCount: r.mention_count,
      lastMessageId: r.last_message_id || null,
      lastReadAt: r.last_read_at,
    }));
  const notifications = db
    .prepare('SELECT * FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(userId)
    .map((n) => {
      let data = {};
      try {
        data = JSON.parse(n.data || '{}');
      } catch {
        data = {};
      }
      return { id: n.id, type: n.type, title: n.title, body: n.body || '', data, read: !!n.read, createdAt: n.created_at };
    });
  return { mentions, unread, totalMentions: mentions.length, notifications };
}

export function clearInboxMentions(userId, channelId, upToMessageId = null) {
  if (!channelId) {
    db.prepare('DELETE FROM inbox_mentions WHERE user_id = ?').run(userId);
    return;
  }
  if (upToMessageId) {
    const msg = getMessageRow(String(upToMessageId));
    if (msg) {
      db.prepare(
        'DELETE FROM inbox_mentions WHERE user_id = ? AND channel_id = ? AND created_at <= ?'
      ).run(userId, channelId, msg.created_at);
      return;
    }
  }
  db.prepare('DELETE FROM inbox_mentions WHERE user_id = ? AND channel_id = ?').run(userId, channelId);
}
