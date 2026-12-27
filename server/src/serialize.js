import { db, getChannels, getGuildRow, isMember } from './db.js';
import { publicChannel, publicUser } from './util.js';
import { getStatus } from './hub.js';

export function guildSummary(guildId) {
  const g = getGuildRow(guildId);
  if (!g) return null;
  return {
    id: g.id,
    name: g.name,
    icon: g.icon || null,
    description: g.description || '',
    ownerId: g.owner_id,
    createdAt: g.created_at,
    channels: getChannels(guildId).map(publicChannel),
  };
}

export function guildDetail(guildId, viewerId) {
  const g = getGuildRow(guildId);
  if (!g) return null;
  const members = db
    .prepare(
      `SELECT u.*, gm.joined_at AS joined_at, gm.nickname AS nickname
       FROM guild_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.guild_id = ? ORDER BY gm.joined_at ASC`
    )
    .all(guildId)
    .map((row) => ({
      user: publicUser(row),
      nickname: row.nickname || null,
      roles: [],
      joinedAt: row.joined_at,
      status: row.id === viewerId ? getStatus(row.id) || 'online' : getStatus(row.id) || 'offline',
    }));
  return {
    ...guildSummary(guildId),
    members,
    roles: [{ id: g.id, name: '@everyone', color: 0, hoist: false, position: 0 }],
    memberCount: members.length,
  };
}

export function userGuilds(userId) {
  const rows = db
    .prepare(
      `SELECT g.* FROM guilds g JOIN guild_members gm ON gm.guild_id = g.id
       WHERE gm.user_id = ? ORDER BY gm.joined_at ASC`
    )
    .all(userId);
  return rows.map((g) => guildSummary(g.id));
}

export function messagePublic(row) {
  const author = db.prepare('SELECT * FROM users WHERE id = ?').get(row.author_id);
  let attachments = [];
  try {
    attachments = JSON.parse(row.attachments || '[]');
  } catch {
    attachments = [];
  }
  return {
    id: row.id,
    channelId: row.channel_id,
    guildId: (db.prepare('SELECT guild_id FROM channels WHERE id = ?').get(row.channel_id) || {}).guild_id || null,
    author: publicUser(author),
    content: row.content,
    type: row.type,
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    referencedMessage: null,
    attachments,
    mentions: [],
    pinned: false,
  };
}

export function invitePublic(row) {
  const guild = getGuildRow(row.guild_id);
  const channel = row.channel_id
    ? db.prepare('SELECT * FROM channels WHERE id = ?').get(row.channel_id)
    : null;
  const inviter = db.prepare('SELECT * FROM users WHERE id = ?').get(row.inviter_id);
  return {
    code: row.code,
    guildId: row.guild_id,
    channelId: row.channel_id || null,
    inviterId: row.inviter_id,
    createdAt: row.created_at,
    uses: row.uses,
    maxUses: row.max_uses ?? 0,
    expiresAt: row.expires_at || null,
    guild: guild ? { id: guild.id, name: guild.name, icon: guild.icon || null } : null,
    channel: channel ? { id: channel.id, name: channel.name, type: channel.type } : null,
    inviter: inviter ? publicUser(inviter) : null,
  };
}

export function isGuildMember(guildId, userId) {
  return isMember(guildId, userId);
}
