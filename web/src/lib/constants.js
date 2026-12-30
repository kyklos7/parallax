// Shared permission / channel / audit metadata for the admin surfaces.

export const PERMISSION_GROUPS = [
  {
    name: 'General Server Permissions',
    perms: [
      [10, 'View Channels'],
      [4, 'Manage Channels'],
      [28, 'Manage Roles'],
      [30, 'Manage Expressions'],
      [7, 'View Audit Log'],
      [29, 'Manage Webhooks'],
      [5, 'Manage Server'],
      [19, 'View Server Insights'],
    ],
  },
  {
    name: 'Membership Permissions',
    perms: [
      [0, 'Create Invite'],
      [26, 'Change Nickname'],
      [27, 'Manage Nicknames'],
      [1, 'Kick, Approve, and Reject Members'],
      [2, 'Ban Members'],
      [40, 'Timeout Members'],
    ],
  },
  {
    name: 'Text Channel Permissions',
    perms: [
      [11, 'Send Messages and Create Posts'],
      [38, 'Send Messages in Threads and Posts'],
      [35, 'Create Public Threads'],
      [36, 'Create Private Threads'],
      [14, 'Embed Links'],
      [15, 'Attach Files'],
      [6, 'Add Reactions'],
      [18, 'Use External Emoji'],
      [37, 'Use External Stickers'],
      [17, 'Mention @everyone, @here, and All Roles'],
      [13, 'Manage Messages'],
      [42, 'Pin Messages'],
      [43, 'Bypass Slowmode'],
      [34, 'Manage Threads and Posts'],
      [16, 'Read Message History'],
      [44, 'Send Voice Messages'],
      [12, 'Send TTS Messages'],
      [41, 'Create Polls'],
    ],
  },
  {
    name: 'Voice Channel Permissions',
    perms: [
      [20, 'Connect'],
      [21, 'Speak'],
      [9, 'Video'],
      [45, 'Use Soundboard'],
      [46, 'Use External Sounds'],
      [25, 'Use Voice Activity'],
      [8, 'Priority Speaker'],
      [22, 'Mute Members'],
      [23, 'Deafen Members'],
      [24, 'Move Members'],
      [47, 'Set Voice Channel Status'],
      [32, 'Request to Speak'],
    ],
  },
  {
    name: 'Apps Permissions',
    perms: [
      [31, 'Use Application Commands'],
      [39, 'Use Activities'],
      [48, 'Use External Apps'],
    ],
  },
  {
    name: 'Events Permissions',
    perms: [
      [49, 'Create Events'],
      [33, 'Manage Events'],
    ],
  },
  {
    name: 'Advanced Permissions',
    perms: [[3, 'Administrator']],
  },
];

export const PERMISSION_DESCRIPTIONS = {
  10: 'Allows members to view channels by default (excluding channels restricted by overwrites).',
  4: 'Allows members to create, edit, or delete channels.',
  28: 'Allows members to create new roles and edit or delete roles lower than their highest role. Also allows members to change permissions of individual channels that they have access to.',
  50: 'Allows members to add custom emoji, stickers, and sounds in this server.',
  30: 'Allows members to edit or remove custom emoji, stickers, and sounds in this server.',
  7: 'Allows members to view a record of who made which changes in this server.',
  29: 'Allows members to create, edit, or delete webhooks, which can post messages from other apps or sites into this server.',
  5: "Allow members to change this server's name, switch regions, view all invites, add apps to this server and create and update AutoMod rules.",
  19: 'Allows members to view insights about this server.',
  0: 'Allows members to invite new people to this server.',
  26: 'Allows members to change their own nickname, a custom name for just this server.',
  27: 'Allows members to change the nicknames of other members.',
  1: 'Kick will remove other members from this server. Kicked members will be able to rejoin if they have another invite. If the server enables Member Requirements, this permission enables the ability to approve or reject members who request to join.',
  2: 'Allows members to permanently ban and delete the message history of other members from this server.',
  40: 'When you put a user in timeout they will not be able to send messages in chat, reply within threads, react to messages, or speak in voice or Stage channels.',
  11: 'Allow members to send messages in text channels and create posts in forum channels.',
  38: 'Allow members to send messages in threads and in posts on forum channels.',
  35: 'Allow members to create threads that everyone in a channel can view.',
  36: 'Allow members to create invite-only threads.',
  14: 'Allows links that members share to show embedded content in text channels.',
  15: 'Allows members to upload files or media in text channels.',
  6: 'Allows members to add new emoji reactions to a message. If this permission is disabled, members can still react using any existing reactions on a message.',
  18: 'Allows members to use emoji from other servers, if they\'re a member of this server.',
  37: 'Allows members to use stickers from other servers, if they\'re a member of this server.',
  17: 'Allows members to use @everyone (everyone in the server) or @here (only online members in that channel). They can also @mention all roles, even if the role\'s "Allow anyone to mention this role" permission is disabled.',
  13: 'Allows members to delete or remove embeds from messages by other members.',
  42: 'Allows members to pin or unpin any message.',
  43: 'Allows members to send messages without being affected by slowmode.',
  34: 'Allows members to rename, delete, close, and turn on slow mode for threads and posts. They can also view private threads.',
  16: 'Allows members to read previous messages sent in channels. If this permission is disabled, members can only see the most recent 50 messages.',
  44: 'Allows members to send voice messages.',
  12: 'Allows members to send text-to-speech messages.',
  41: 'Allows members to create polls.',
  20: 'Allows members to join voice channels and hear others.',
  21: 'Allows members to talk in voice channels. If this permission is disabled, members are default muted until somebody with the "Mute Members" permission un-mutes them.',
  9: 'Allows members to share their video, screen share, or stream in this server.',
  45: 'Allows members to send sounds from server soundboard.',
  46: 'Allows members to use sounds from other servers, if they\'re a member of this server.',
  25: 'Allows members to speak in voice channels by simply talking. If this permission is disabled, members are required to use Push-to-talk. Good for controlling background noise or noisy members.',
  8: 'Allows members to be more easily heard in voice channels. When activated, the volume of others without this permission will be automatically lowered. Priority Speaker is activated by using the Push to Talk (Priority) keybind.',
  22: 'Allows members to mute other members in voice channels for everyone.',
  23: "Allows members to deafen other members in voice channels, which means they won't be able to speak or hear others.",
  24: 'Allows members to disconnect or move other members between voice channels that the member with this permission has access to.',
  47: 'Allows members to create and edit voice channel status.',
  32: 'Allows members to request to speak in Stage channels.',
  31: 'Allows members to use commands from applications, including slash commands and context menu commands.',
  39: 'Allows members to use Activities.',
  48: 'Allows apps that members have added to their account to post messages. When disabled, the messages will be private.',
  49: 'Allows members to create events.',
  33: 'Allows members to edit and cancel events.',
  3: 'Members with this permission will have every permission and will also bypass all channel specific permissions or restrictions (for example, these members would get access to all restricted channels). This is a dangerous permission to grant.',
};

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
  if (guild.ownerId && guild.ownerId === member.user?.id) return ((1n << 51n) - 1n).toString();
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
  if (base & (1n << 3n)) return ((1n << 51n) - 1n).toString();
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
  'xbox',
  'playstation',
  'facebook',
  'google',
  'amazonmusic',
  'bluesky',
  'crunchyroll',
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
