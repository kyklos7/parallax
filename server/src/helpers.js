import {
  db,
  getChannelRow,
  getGuildRow,
  getMessageRow,
  isMember,
  isDmMember,
  dmRequestBlocks,
} from './db.js';
import { httpError } from './util.js';
import { canChannel, channelPermissions, guildBasePermissions, PERMS } from './perms.js';

export function requireGuildMember(guildId, userId, message = 'Missing Access') {
  const guild = getGuildRow(guildId);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (!isMember(guildId, userId)) throw httpError(403, message);
  return guild;
}

export function getChannelOr404(channelId) {
  const channel = getChannelRow(channelId);
  if (!channel) throw httpError(404, 'Unknown Channel');
  return channel;
}

/** Any access to the channel (guild member + VIEW_CHANNEL, or DM member). */
export function requireChannelAccess(channelId, userId) {
  const channel = getChannelOr404(channelId);
  if (channel.guild_id) {
    if (!isMember(channel.guild_id, userId)) throw httpError(403, 'Missing Access');
    if (!canChannel(channel, userId, PERMS.VIEW_CHANNEL)) throw httpError(403, 'Missing Access');
  } else if (!isDmMember(channel.id, userId) || dmRequestBlocks(channel.id, userId)) {
    throw httpError(403, 'Missing Access');
  }
  return channel;
}

export function requireChannelPerm(channel, userId, bit, message = 'Missing Access') {
  if (!channel.guild_id) {
    if (!isDmMember(channel.id, userId)) throw httpError(403, message);
    return;
  }
  if (!isMember(channel.guild_id, userId)) throw httpError(403, message);
  if (!canChannel(channel, userId, bit)) throw httpError(403, message);
}

export function requireMessageWithAccess(messageId, userId) {
  const row = getMessageRow(messageId);
  if (!row) throw httpError(404, 'Unknown Message');
  const channel = requireChannelAccess(row.channel_id, userId);
  return { row, channel };
}

export function canManageMessage(channel, userId, message) {
  if (message.author_id === userId) return true;
  if (!channel.guild_id) return false;
  return canChannel(channel, userId, PERMS.MANAGE_MESSAGES);
}

export function normalizeChannelName(raw, type) {
  let name = String(raw ?? '').trim().toLowerCase();
  if (type === 2 || type === 4) {
    name = name.replace(/\s+/g, ' ').slice(0, 100);
  } else {
    name = name
      .replace(/[^a-z0-9 _-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100);
  }
  if (!name) throw httpError(400, 'Channel name is required');
  return name;
}

/**
 * Membership screening (C16/G15): if the guild has rules enabled and the member
 * has not accepted them, block sending. Owner/admins are exempt; guilds with no
 * rules and DMs are unaffected.
 */
export function assertRulesAccepted(channel, user) {
  if (!channel || !channel.guild_id) return;
  const row = db.prepare('SELECT rules_enabled, rules FROM guild_onboarding WHERE guild_id = ?').get(channel.guild_id);
  if (!row || !row.rules_enabled) return;
  let items = [];
  try {
    items = JSON.parse(row.rules || '[]');
  } catch {
    items = [];
  }
  if (!Array.isArray(items) || !items.length) return;
  const guild = getGuildRow(channel.guild_id);
  if (guild && guild.owner_id === user.id) return;
  if (guildBasePermissions(channel.guild_id, user.id) & PERMS.ADMINISTRATOR) return;
  const accepted = db
    .prepare('SELECT 1 AS ok FROM guild_rule_acceptances WHERE guild_id = ? AND user_id = ?')
    .get(channel.guild_id, user.id);
  if (accepted) return;
  const err = httpError(403, 'You must accept the server rules before posting');
  err.code = 'RULES_NOT_ACCEPTED';
  throw err;
}

export const GUILD_CHANNEL_TYPES = new Set([0, 2, 4, 5, 13, 15, 16]);
export const THREAD_TYPES = new Set([11, 12]);
export const VOICE_CHANNEL_TYPES = new Set([2, 13]);
export const DM_CHANNEL_TYPES = new Set([1, 3]);

export { channelPermissions, PERMS };
