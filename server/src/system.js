import { db, getGuildRow, getChannelRow, getUserRow } from './db.js';
import { snowflake } from './util.js';

/** Resolve the guild's system channel (configured, else first text/announcement channel). */
export function resolveSystemChannel(guildId, excludeChannelId = null) {
  const guild = getGuildRow(guildId);
  if (!guild) return null;
  if (guild.system_channel_id && guild.system_channel_id !== excludeChannelId) {
    const ch = getChannelRow(guild.system_channel_id);
    if (ch && ch.guild_id === guildId) return ch;
  }
  const row = db
    .prepare(
      `SELECT * FROM channels WHERE guild_id = ? AND type IN (0, 5) AND id != ? ORDER BY position ASC, created_at ASC LIMIT 1`
    )
    .get(guildId, excludeChannelId || '');
  return row || null;
}

const DEFAULT_TEXT = {
  member_join: (p) => `${p.username || 'Someone'} joined the server.`,
  member_leave: (p) => `${p.username || 'Someone'} left the server.`,
  member_ban: (p) => `${p.username || 'Someone'} was banned.`,
  pin: (p) => `${p.username || 'Someone'} pinned a message to this channel.`,
  thread_created: (p) => `${p.username || 'Someone'} started a thread: ${p.name || 'thread'}.`,
  thread_reply: (p) => `${p.username || 'Someone'} replied to a thread.`,
  unpin: (p) => `${p.username || 'Someone'} unpinned a message from this channel.`,
  channel_create: (p) => `Channel #${p.name || ''} was created by ${p.username || 'someone'}.`,
  channel_update: (p) => `Channel was renamed to #${p.name || ''} by ${p.username || 'someone'}.`,
  channel_delete: (p) => `Channel #${p.name || ''} was deleted by ${p.username || 'someone'}.`,
  call_started: (p) => `${p.username || 'Someone'} started a call.`,
  group_update: (p) => `${p.username || 'Someone'} changed the group ${p.field || 'info'}.`,
  ownership_transfer: (p) => `${p.username || 'Someone'} transferred server ownership.`,
};

/**
 * Persist a system message row (type=1, system payload). The caller broadcasts
 * it with broadcastMessageEvent(channel, 'MESSAGE_CREATE', row).
 */
export function insertSystemMessage({ channel, actorId, kind, payload = {}, content = null }) {
  if (!channel) return null;
  const id = snowflake();
  const now = Date.now();
  const body = content || (DEFAULT_TEXT[kind] ? DEFAULT_TEXT[kind](payload) : `${kind}`);
  const system = { kind, ...payload };
  db.prepare(
    `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, system)
     VALUES (?, ?, ?, ?, 1, ?, NULL, NULL, '[]', NULL, NULL, ?)`
  ).run(id, channel.id, actorId, body.slice(0, 2000), now, JSON.stringify(system));
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
}

export function usernameOf(userId) {
  const u = getUserRow(userId);
  return u ? u.display_name || u.username : 'Someone';
}
