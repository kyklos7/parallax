import { db, getRoles, getMemberRoleIds, getGuildRow, isMember, getChannelRow, getChannels } from './db.js';
import { httpError } from './util.js';

export const PERMS = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  SEND_TTS_MESSAGES: 1n << 12n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  VIEW_GUILD_INSIGHTS: 1n << 19n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_EMOJIS_AND_STICKERS: 1n << 30n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  REQUEST_TO_SPEAK: 1n << 32n,
  MANAGE_EVENTS: 1n << 33n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
  USE_EMBEDDED_ACTIVITIES: 1n << 39n,
  MODERATE_MEMBERS: 1n << 40n,
  CREATE_POLLS: 1n << 41n,
  PIN_MESSAGES: 1n << 42n,
  BYPASS_SLOWMODE: 1n << 43n,
  SEND_VOICE_MESSAGES: 1n << 44n,
  USE_SOUNDBOARD: 1n << 45n,
  USE_EXTERNAL_SOUNDS: 1n << 46n,
  SET_VOICE_CHANNEL_STATUS: 1n << 47n,
  USE_EXTERNAL_APPS: 1n << 48n,
  CREATE_EVENTS: 1n << 49n,
  MANAGE_DISPLAY: 1n << 50n,
};

export const ALL_PERMS = (1n << 51n) - 1n;

export const DEFAULT_EVERYONE_PERMS =
  PERMS.CREATE_INSTANT_INVITE |
  PERMS.ADD_REACTIONS |
  PERMS.STREAM |
  PERMS.VIEW_CHANNEL |
  PERMS.SEND_MESSAGES |
  PERMS.EMBED_LINKS |
  PERMS.ATTACH_FILES |
  PERMS.READ_MESSAGE_HISTORY |
  PERMS.USE_EXTERNAL_EMOJIS |
  PERMS.CONNECT |
  PERMS.SPEAK |
  PERMS.USE_VAD |
  PERMS.CHANGE_NICKNAME |
  PERMS.USE_APPLICATION_COMMANDS |
  PERMS.SEND_MESSAGES_IN_THREADS |
  PERMS.CREATE_POLLS |
  PERMS.SEND_VOICE_MESSAGES |
  PERMS.USE_SOUNDBOARD |
  PERMS.USE_EXTERNAL_SOUNDS |
  PERMS.USE_EXTERNAL_APPS |
  PERMS.USE_EMBEDDED_ACTIVITIES;

export function toBigIntPerm(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return BigInt(value.trim());
  throw httpError(400, 'permissions must be a non-negative integer or decimal string');
}

function overwriteTargets(channel) {
  const target = channel;
  return target;
}

/** Base guild permissions for a member (owner + @everyone + roles; admin => ALL). */
export function guildBasePermissions(guildId, userId) {
  const guild = getGuildRow(guildId);
  if (!guild) return 0n;
  if (guild.owner_id === userId) return ALL_PERMS;
  if (!isMember(guildId, userId)) return 0n;
  let perms = 0n;
  const roles = getRoles(guildId);
  const roleIds = new Set(getMemberRoleIds(guildId, userId));
  for (const role of roles) {
    if (role.id === guildId || roleIds.has(role.id)) perms |= BigInt(role.permissions || '0');
  }
  if (perms & PERMS.ADMINISTRATOR) return ALL_PERMS;
  return perms;
}

/**
 * Channel permissions for a guild channel (categories/threads inherit as needed).
 * For DM/GROUP_DM channels: members get ALL_PERMS.
 */
export function channelPermissions(channel, userId) {
  if (!channel) return 0n;
  if (!channel.guild_id) {
    const isDm = db.prepare('SELECT 1 AS ok FROM dm_members WHERE channel_id = ? AND user_id = ?').get(channel.id, userId);
    return isDm ? ALL_PERMS : 0n;
  }
  let perms = guildBasePermissions(channel.guild_id, userId);
  if (perms === ALL_PERMS) return ALL_PERMS;

  // threads inherit overwrites from their parent channel
  let overwriteChannel = channel;
  if ((channel.type === 11 || channel.type === 12) && channel.parent_id) {
    const parent = getChannelRow(channel.parent_id);
    if (parent) overwriteChannel = parent;
  }
  const overwrites = db.prepare('SELECT * FROM channel_overwrites WHERE channel_id = ?').all(overwriteChannel.id);

  const roleIds = new Set(getMemberRoleIds(channel.guild_id, userId));
  const guildId = channel.guild_id;

  // @everyone overwrite
  const everyone = overwrites.find((o) => o.type === 'role' && o.target_id === guildId);
  if (everyone) {
    perms = (perms & ~BigInt(everyone.deny || '0')) | BigInt(everyone.allow || '0');
  }
  // role overwrites (union allow/deny)
  let roleAllow = 0n;
  let roleDeny = 0n;
  for (const o of overwrites) {
    if (o.type === 'role' && o.target_id !== guildId && roleIds.has(o.target_id)) {
      roleAllow |= BigInt(o.allow || '0');
      roleDeny |= BigInt(o.deny || '0');
    }
  }
  if (roleAllow || roleDeny) perms = (perms & ~roleDeny) | roleAllow;
  // member overwrite
  const memberOw = overwrites.find((o) => o.type === 'member' && o.target_id === userId);
  if (memberOw) {
    perms = (perms & ~BigInt(memberOw.deny || '0')) | BigInt(memberOw.allow || '0');
  }
  // private threads: only members (or users with MANAGE_THREADS) can view
  if (channel.type === 12) {
    if (!(perms & PERMS.MANAGE_THREADS)) {
      const isMember = db
        .prepare('SELECT 1 AS ok FROM thread_members WHERE channel_id = ? AND user_id = ?')
        .get(channel.id, userId);
      if (!isMember) return 0n;
    }
  }
  return perms;
}

/** Base guild permissions for a role (everyone + that role; admin => ALL). */
export function roleBasePermissions(guildId, roleId) {
  const guild = getGuildRow(guildId);
  if (!guild) return 0n;
  const roles = getRoles(guildId);
  const role = roles.find((r) => r.id === roleId);
  if (!role) return 0n;
  let perms = 0n;
  const everyone = roles.find((r) => r.id === guildId);
  if (everyone) perms |= BigInt(everyone.permissions || '0');
  if (roleId !== guildId) perms |= BigInt(role.permissions || '0');
  if (perms & PERMS.ADMINISTRATOR) return ALL_PERMS;
  return perms;
}

/** Channel permissions for a role (mirrors channelPermissions for a member). */
export function roleChannelPermissions(channel, guildId, roleId) {
  if (!channel) return 0n;
  let perms = roleBasePermissions(guildId, roleId);
  if (perms === ALL_PERMS) return ALL_PERMS;
  let overwriteChannel = channel;
  if ((channel.type === 11 || channel.type === 12) && channel.parent_id) {
    const parent = getChannelRow(channel.parent_id);
    if (parent) overwriteChannel = parent;
  }
  const overwrites = db.prepare('SELECT * FROM channel_overwrites WHERE channel_id = ?').all(overwriteChannel.id);
  const everyone = overwrites.find((o) => o.type === 'role' && o.target_id === guildId);
  if (everyone) perms = (perms & ~BigInt(everyone.deny || '0')) | BigInt(everyone.allow || '0');
  const roleOw = overwrites.find((o) => o.type === 'role' && o.target_id === roleId);
  if (roleOw) perms = (perms & ~BigInt(roleOw.deny || '0')) | BigInt(roleOw.allow || '0');
  if (channel.type === 12) {
    if (!(perms & PERMS.MANAGE_THREADS)) {
      // Private threads: previewing as a role cannot see them unless the role can manage threads.
      return 0n;
    }
  }
  return perms;
}

/** Channels a role can see (categories always listed, like visibleChannelsForUser). */
export function visibleChannelsForRole(guildId, roleId) {
  const all = getChannels(guildId);
  const base = roleBasePermissions(guildId, roleId);
  if (base & PERMS.ADMINISTRATOR) return all;
  return all.filter((ch) => ch.type === 4 || (roleChannelPermissions(ch, guildId, roleId) & PERMS.VIEW_CHANNEL));
}

export function canGuild(guildId, userId, bit) {
  return (guildBasePermissions(guildId, userId) & bit) === bit;
}

export function canChannel(channel, userId, bit) {
  return (channelPermissions(channel, userId) & bit) === bit;
}

export function requireGuildPerm(guildId, userId, bit, message = 'Missing Permissions') {
  if (!canGuild(guildId, userId, bit)) throw httpError(403, message);
}

export function requireChannelPerm(channel, userId, bit, message = 'Missing Access') {
  if (!canChannel(channel, userId, bit)) throw httpError(403, message);
}

/** True when the actor may grant every permission bit in `perms` (owner/admin bypass; non-admins: subset only). */
export function canGrantPermissions(guildId, actorId, perms) {
  const guild = getGuildRow(guildId);
  if (!guild) return false;
  if (guild.owner_id === actorId) return true;
  const base = guildBasePermissions(guildId, actorId);
  if ((perms & PERMS.ADMINISTRATOR) !== 0n) return (base & PERMS.ADMINISTRATOR) !== 0n;
  return (perms & ~base) === 0n;
}

/** Role hierarchy: @everyone is position 0; non-owners cannot manage roles at/above their highest role. */
export function canManageRole(actorId, guildId, role, newPermissions = null) {
  const guild = getGuildRow(guildId);
  if (!guild) return false;
  if (guild.owner_id === actorId) return true;
  const actorMax = highestRolePosition(guildId, actorId);
  const rolePos = role.id === guildId ? 0 : role.position || 0;
  if (rolePos >= actorMax) return false;
  if (newPermissions !== null && !canGrantPermissions(guildId, actorId, newPermissions)) return false;
  return true;
}

/** Moderation hierarchy: actor's highest position must be strictly above the target's (owner exempt; self-protected). */
export function canModerateTarget(actorId, guildId, targetId) {
  const guild = getGuildRow(guildId);
  if (!guild) return false;
  if (guild.owner_id === actorId) return true;
  if (actorId === targetId) return false;
  return highestRolePosition(guildId, actorId) > highestRolePosition(guildId, targetId);
}

/** Highest role position for a member (owner = Infinity). */
export function highestRolePosition(guildId, userId) {
  const guild = getGuildRow(guildId);
  if (guild && guild.owner_id === userId) return Number.MAX_SAFE_INTEGER;
  const roles = getRoles(guildId);
  const ids = new Set(getMemberRoleIds(guildId, userId));
  let max = 0;
  for (const r of roles) if (ids.has(r.id)) max = Math.max(max, r.position);
  return max;
}

export { overwriteTargets };
