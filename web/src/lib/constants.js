// Shared permission / channel / audit metadata for the admin surfaces.

export const PERMISSION_GROUPS = [
  {
    name: 'General Server Permissions',
    perms: [
      [10, 'View Channels'],
      [4, 'Manage Channels'],
      [28, 'Manage Roles'],
      [30, 'Manage Emojis and Stickers'],
      [7, 'View Audit Log'],
      [29, 'Manage Webhooks'],
      [5, 'Manage Server'],
      [19, 'View Server Insights'],
      [33, 'Manage Events'],
      [40, 'Moderate Members'],
    ],
  },
  {
    name: 'Membership Permissions',
    perms: [
      [0, 'Create Invite'],
      [26, 'Change Nickname'],
      [27, 'Manage Nicknames'],
      [1, 'Kick Members'],
      [2, 'Ban Members'],
    ],
  },
  {
    name: 'Text Channel Permissions',
    perms: [
      [11, 'Send Messages'],
      [38, 'Send Messages in Threads'],
      [35, 'Create Public Threads'],
      [36, 'Create Private Threads'],
      [14, 'Embed Links'],
      [15, 'Attach Files'],
      [6, 'Add Reactions'],
      [18, 'Use External Emojis'],
      [37, 'Use External Stickers'],
      [17, 'Mention Everyone'],
      [13, 'Manage Messages'],
      [16, 'Read Message History'],
      [12, 'Send TTS Messages'],
      [34, 'Manage Threads'],
      [31, 'Use Application Commands'],
      [39, 'Use Activities'],
    ],
  },
  {
    name: 'Voice Channel Permissions',
    perms: [
      [20, 'Connect'],
      [21, 'Speak'],
      [9, 'Video / Stream'],
      [22, 'Mute Members'],
      [23, 'Deafen Members'],
      [24, 'Move Members'],
      [25, 'Use Voice Activity'],
      [8, 'Priority Speaker'],
      [32, 'Request to Speak'],
    ],
  },
  {
    name: 'Advanced',
    perms: [[3, 'Administrator']],
  },
];

export const PERMISSION_NAMES = {};
PERMISSION_GROUPS.forEach((g) => g.perms.forEach(([bit, name]) => (PERMISSION_NAMES[bit] = name)));

export function hasPerm(perms, bit) {
  try {
    return (BigInt(perms || '0') & (1n << BigInt(bit))) !== 0n;
  } catch {
    return false;
  }
}

export function setPerm(perms, bit, on) {
  let v = 0n;
  try {
    v = BigInt(perms || '0');
  } catch {
    v = 0n;
  }
  const mask = 1n << BigInt(bit);
  v = on ? v | mask : v & ~mask;
  return v.toString();
}

export function isAdmin(perms) {
  return hasPerm(perms, 3);
}

// Compute base permissions for a member within a guild detail.
export function memberPermissions(guild, member) {
  if (!guild || !member) return '0';
  if (guild.ownerId && guild.ownerId === member.user?.id) return ((1n << 41n) - 1n).toString();
  const roles = guild.roles || [];
  const everyone = roles.find((r) => r.id === guild.id);
  let base = 0n;
  try {
    base = BigInt((everyone && everyone.permissions) || '0');
  } catch {
    base = 0n;
  }
  for (const rid of member.roles || []) {
    const role = roles.find((r) => r.id === rid);
    if (!role) continue;
    try {
      base |= BigInt(role.permissions || '0');
    } catch {
      /* ignore */
    }
  }
  if (base & (1n << 3n)) return ((1n << 41n) - 1n).toString();
  return base.toString();
}

export const CHANNEL_TYPES = [
  { type: 0, label: 'Text Channel', hint: 'Send messages, images and more', icon: '#' },
  { type: 2, label: 'Voice Channel', hint: 'Hang out with voice, video and screen share', icon: 'v' },
  { type: 5, label: 'Announcement Channel', hint: 'Broadcast updates to followers', icon: 'a' },
  { type: 13, label: 'Stage Channel', hint: 'Host events and conversations for a crowd', icon: 's' },
  { type: 15, label: 'Forum Channel', hint: 'Organized discussions in threads', icon: 'f' },
  { type: 16, label: 'Media Channel', hint: 'Attachment-first posts', icon: 'm' },
  { type: 4, label: 'Category', hint: 'Group channels together', icon: 'c' },
];

export const AUDIT_ACTIONS = [
  'MEMBER_KICK',
  'MEMBER_BAN_ADD',
  'MEMBER_BAN_REMOVE',
  'MEMBER_UPDATE',
  'MEMBER_ROLE_UPDATE',
  'MEMBER_TIMEOUT',
  'CHANNEL_CREATE',
  'CHANNEL_UPDATE',
  'CHANNEL_DELETE',
  'CHANNEL_OVERWRITE_UPDATE',
  'CHANNEL_OVERWRITE_DELETE',
  'ROLE_CREATE',
  'ROLE_UPDATE',
  'ROLE_DELETE',
  'INVITE_CREATE',
  'INVITE_DELETE',
  'MESSAGE_PIN',
  'MESSAGE_UNPIN',
  'MESSAGE_DELETE',
  'GUILD_UPDATE',
  'THREAD_UPDATE',
  'THREAD_DELETE',
  'EVENT_CREATE',
  'EVENT_UPDATE',
  'EVENT_DELETE',
  'AUTOMOD_ACTION',
  'AUTOMOD_RULE_CREATE',
  'AUTOMOD_RULE_UPDATE',
  'AUTOMOD_RULE_DELETE',
  'WEBHOOK_CREATE',
  'WEBHOOK_DELETE',
  'APP_INSTALL',
  'APP_UNINSTALL',
];

export function permColor(int) {
  if (!int) return '#99aab5';
  return `#${Number(int).toString(16).padStart(6, '0')}`;
}

export function hexToInt(hex) {
  const s = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return 0;
  return parseInt(s, 16);
}

export function auditActionLabel(action) {
  if (AUDIT_LABELS[action]) return AUDIT_LABELS[action];
  return String(action || '')
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

export const CONNECTION_TYPES = [
  'github',
  'steam',
  'twitch',
  'youtube',
  'x',
  'twitter',
  'spotify',
  'reddit',
  'tiktok',
  'roblox',
  'epic',
  'riot',
  'blizzard',
  'website',
  'other',
];

export const AUDIT_LABELS = {
  MEMBER_KICK: 'Member Kicked',
  MEMBER_BAN_ADD: 'Member Banned',
  MEMBER_BAN_REMOVE: 'Member Unbanned',
  MEMBER_UPDATE: 'Member Updated',
  MEMBER_ROLE_UPDATE: 'Member Roles Updated',
  MEMBER_TIMEOUT: 'Member Timed Out',
  CHANNEL_CREATE: 'Channel Created',
  CHANNEL_UPDATE: 'Channel Updated',
  CHANNEL_DELETE: 'Channel Deleted',
  CHANNEL_OVERWRITE_UPDATE: 'Channel Permissions Updated',
  CHANNEL_OVERWRITE_DELETE: 'Channel Permissions Removed',
  ROLE_CREATE: 'Role Created',
  ROLE_UPDATE: 'Role Updated',
  ROLE_DELETE: 'Role Deleted',
  INVITE_CREATE: 'Invite Created',
  INVITE_DELETE: 'Invite Deleted',
  MESSAGE_PIN: 'Message Pinned',
  MESSAGE_UNPIN: 'Message Unpinned',
  MESSAGE_DELETE: 'Message Deleted',
  GUILD_UPDATE: 'Server Updated',
  THREAD_UPDATE: 'Thread Updated',
  THREAD_DELETE: 'Thread Deleted',
  EVENT_CREATE: 'Event Created',
  EVENT_UPDATE: 'Event Updated',
  EVENT_DELETE: 'Event Deleted',
  WEBHOOK_CREATE: 'Webhook Created',
  WEBHOOK_DELETE: 'Webhook Deleted',
};
