import {
  db,
  getChannels,
  getDmMemberIds,
  getGuildRow,
  isMember,
  getRoles,
  getMemberRoleIds,
} from './db.js';
import { publicUser, customStatusPublic } from './util.js';
import { getVisibleStatus, getStatus, visibleStatus } from './presence.js';
import { dmRequestBlocks } from './db.js';
import { channelPermissions, guildBasePermissions, PERMS } from './perms.js';

/** Channels a user may see (categories always, others need VIEW_CHANNEL; admins/owners see all). */
export function visibleChannelsForUser(guildId, userId) {
  const all = getChannels(guildId);
  const base = guildBasePermissions(guildId, userId);
  if (base & PERMS.ADMINISTRATOR) return all;
  return all.filter((ch) => ch.type === 4 || (channelPermissions(ch, userId) & PERMS.VIEW_CHANNEL));
}

/** Users see their own stored preference when not connected via WS. */
function parseJsonArray(raw) {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function canViewProfile(viewerId, targetRow) {
  if (!targetRow) return false;
  if (viewerId === targetRow.id) return true;
  const vis = targetRow.profile_visibility || 'everyone';
  if (vis === 'everyone') return true;
  if (vis === 'friends') {
    return !!db.prepare('SELECT 1 AS ok FROM friends WHERE user_id = ? AND friend_id = ?').get(viewerId, targetRow.id);
  }
  if (vis === 'small_servers') {
    return !!db
      .prepare(
        `SELECT 1 AS ok FROM guild_members a JOIN guild_members b ON a.guild_id = b.guild_id
         WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`
      )
      .get(viewerId, targetRow.id);
  }
  return true;
}

export function selfUser(row) {
  if (!row) return null;
  const live = getStatus(row.id);
  const presence = live !== 'offline' ? visibleStatus(live) : visibleStatus(row.presence || 'offline');
  return {
    ...publicUser(row, { presence }),
    email: row.email,
    emailVerified: !!row.email_verified,
    googleLinked: !!row.google_id,
    googleEmail: row.google_email || null,
    googleLinkedAt: row.google_linked_at || null,
    totpEnabled: !!row.totp_enabled,
    allowDms: row.allow_dms || 'everyone',
    profileVisibility: row.profile_visibility || 'everyone',
    guildFolders: parseJsonArray(row.guild_folders),
    guildOrder: parseJsonArray(row.guild_order),
    pinnedDms: parseJsonArray(row.pinned_dms),
    pinnedChannels: parseJsonArray(row.pinned_channels),
    friendOnlineNotify: friendOnlineNotifyOf(row),
    friendRequestRule: row.friend_request_rule || 'everyone',
    analyticsOptOut: !!row.analytics_opt_out,
  };
}

export function friendOnlineNotifyOf(row) {
  const defaults = { enabled: true, frequency: 'all', fromFriends: true };
  try {
    const v = row && row.friend_online_notify ? JSON.parse(row.friend_online_notify) : null;
    if (!v || typeof v !== 'object') return defaults;
    return {
      enabled: v.enabled !== false,
      frequency: ['all', 'friends_only', 'off'].includes(v.frequency) ? v.frequency : defaults.frequency,
      fromFriends: v.fromFriends !== false,
    };
  } catch {
    return defaults;
  }
}

// ---------------------------------------------------------------------------
// Users / members
// ---------------------------------------------------------------------------

export function userWithLivePresence(row, { fallbackPreference = false } = {}) {
  if (!row) return null;
  let live = getVisibleStatus(row.id);
  if (live === 'offline' && fallbackPreference && row.presence && row.presence !== 'invisible') {
    live = row.presence;
  }
  return publicUser(row, { presence: live });
}

export function memberPublic(row) {
  if (!row) return null;
  const profile = db
    .prepare('SELECT avatar, banner, bio FROM guild_member_profiles WHERE guild_id = ? AND user_id = ?')
    .get(row.guild_id, row.id);
  return {
    user: userWithLivePresence(row),
    nickname: row.nickname || null,
    roles: getMemberRoleIds(row.guild_id, row.id),
    joinedAt: row.joined_at,
    joinMethod: row.join_method || null,
    timeoutUntil: row.timeout_until || null,
    status: getVisibleStatus(row.id),
    profile: profile ? { avatar: profile.avatar || null, banner: profile.banner || null, bio: profile.bio || '' } : null,
  };
}

export function memberPublicById(guildId, userId) {
  const row = db
    .prepare(
      `SELECT u.*, gm.guild_id AS guild_id, gm.nickname AS nickname, gm.joined_at AS joined_at, gm.join_method AS join_method, gm.timeout_until AS timeout_until
       FROM guild_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.guild_id = ? AND gm.user_id = ?`
    )
    .get(guildId, userId);
  return memberPublic(row);
}

// ---------------------------------------------------------------------------
// Roles / channels
// ---------------------------------------------------------------------------

export function rolePublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    icon: row.icon || null,
    permissions: String(row.permissions ?? '0'),
    color: row.color ?? 0,
    hoist: !!row.hoist,
    mentionable: !!row.mentionable,
    position: row.position ?? 0,
    style: row.style || 'solid',
    managed: !!row.managed,
    createdAt: row.created_at ?? null,
  };
}

export function overwritePublic(row) {
  if (!row) return null;
  return {
    channelId: row.channel_id,
    targetId: row.target_id,
    type: row.type,
    allow: String(row.allow ?? '0'),
    deny: String(row.deny ?? '0'),
  };
}

export function channelPublic(row) {
  if (!row) return null;
  const type = row.type;
  const isDm = type === 1 || type === 3;
  const isThread = type === 11 || type === 12;
  let recipients = null;
  if (isDm) {
    recipients = getDmMemberIds(row.id)
      .map((uid) => db.prepare('SELECT * FROM users WHERE id = ?').get(uid))
      .filter(Boolean)
      .map((u) => userWithLivePresence(u));
  }
  let threadMetadata = null;
  if (isThread) {
    let raw = {};
    try {
      raw = row.thread_metadata ? JSON.parse(row.thread_metadata) : {};
    } catch {
      raw = {};
    }
    const autoArchiveDuration = Number(raw.autoArchiveDuration) || 10080;
    const lastActivityAt = Number(raw.lastActivityAt) || row.created_at;
    threadMetadata = {
      archived: !!raw.archived,
      locked: !!raw.locked,
      pinned: !!raw.pinned,
      autoArchiveDuration,
      archiveTimestamp: Number(raw.archiveTimestamp) || lastActivityAt + autoArchiveDuration * 60 * 1000,
      lastActivityAt,
      messageCount: Number(raw.messageCount) || 0,
      appliedTags: Array.isArray(raw.appliedTags) ? raw.appliedTags.map(String) : [],
      ownerId: raw.ownerId || row.owner_id || null,
    };
  }
  return {
    id: row.id,
    guildId: row.guild_id || null,
    name: row.name,
    icon: row.icon || null,
    type,
    position: row.position,
    parentId: row.parent_id || null,
    topic: row.topic || '',
    nsfw: !!row.nsfw,
    slowmode: row.slowmode || 0,
    status: row.status || null,
    accent: row.accent || null,
    createdAt: row.created_at ?? null,
    recipients,
    ownerId: isDm ? row.owner_id || null : null,
    threadMetadata,
  };
}

// ---------------------------------------------------------------------------
// Guilds
// ---------------------------------------------------------------------------

export function gamesList(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((g) => String(g || '').trim()).filter(Boolean).slice(0, 8);
  } catch {
    return [];
  }
}

export function guildSummary(guildId) {
  const g = getGuildRow(guildId);
  if (!g) return null;
  let tags = [];
  try {
    tags = JSON.parse(g.tags || '[]');
  } catch {
    tags = [];
  }
  return {
    id: g.id,
    name: g.name,
    icon: g.icon || null,
    description: g.description || '',
    ownerId: g.owner_id,
    createdAt: g.created_at,
    banner: g.banner || null,
    splash: g.splash || null,
    systemChannelId: g.system_channel_id || null,
    discoverable: !!g.discovery,
    joinMode: g.join_mode || 'invite',
    applyFromProfile: !!g.apply_from_profile,
    community: !!g.community,
    tags: Array.isArray(tags) ? tags : [],
    category: g.category || null,
    vanityCode: g.vanity_code || null,
    voiceRegion: g.voice_region || 'auto',
    verificationLevel: g.verification_level || 0,
    explicitContentFilter: g.explicit_content_filter || 0,
    mfaModeration: !!g.mfa_moderation,
    automodAlertChannelId: g.automod_alert_channel_id || null,
    showMembersChannelList: !!g.show_members_channel_list,
    restrictPruneAdmins: !!g.restrict_prune_admins,
    activityAlerts: g.activity_alerts !== 0,
    games: gamesList(g.games),
    channels: getChannels(guildId).map(channelPublic),
  };
}

export function guildDetail(guildId, viewerId) {
  const g = getGuildRow(guildId);
  if (!g) return null;
  const members = db
    .prepare(
      `SELECT u.*, gm.guild_id AS guild_id, gm.nickname AS nickname, gm.joined_at AS joined_at, gm.timeout_until AS timeout_until
       FROM guild_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.guild_id = ? ORDER BY gm.joined_at ASC`
    )
    .all(guildId)
    .map(memberPublic);
  const roles = getRoles(guildId).map(rolePublic);
  const channels = (viewerId ? visibleChannelsForUser(guildId, viewerId) : getChannels(guildId)).map(channelPublic);
  return {
    ...guildSummary(guildId),
    channels,
    members,
    roles,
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
  return rows.map((g) => {
    const detail = guildSummary(g.id);
    detail.channels = visibleChannelsForUser(g.id, userId).map(channelPublic);
    return detail;
  });
}

export function userGuildsDetail(userId) {
  const rows = db
    .prepare(
      `SELECT g.* FROM guilds g JOIN guild_members gm ON gm.guild_id = g.id
       WHERE gm.user_id = ? ORDER BY gm.joined_at ASC`
    )
    .all(userId);
  return rows.map((g) => guildDetail(g.id, userId));
}

// ---------------------------------------------------------------------------
// DMs / friends / read states
// ---------------------------------------------------------------------------

/** Discord-style server tag on DM recipients: the tag of a shared server, else the top role name. */
export function dmServerTagFor(viewerId, otherId) {
  if (!viewerId || !otherId) return null;
  const shared = db
    .prepare(
      `SELECT g.id, g.tags, g.owner_id FROM guilds g
       JOIN guild_members a ON a.guild_id = g.id AND a.user_id = ?
       JOIN guild_members b ON b.guild_id = g.id AND b.user_id = ?
       ORDER BY a.joined_at ASC LIMIT 1`
    )
    .get(viewerId, otherId);
  if (!shared) return null;
  let tags = [];
  try {
    tags = JSON.parse(shared.tags || '[]');
  } catch {
    tags = [];
  }
  if (Array.isArray(tags) && tags[0]) return String(tags[0]).replace(/^#/, '').slice(0, 8);
  const role = db
    .prepare(
      `SELECT r.name, r.position FROM member_roles mr JOIN roles r ON r.id = mr.role_id
       WHERE mr.guild_id = ? AND mr.user_id = ? AND r.id != ?
       ORDER BY r.position DESC LIMIT 1`
    )
    .get(shared.id, otherId, shared.id);
  return role && role.name ? String(role.name).replace(/^@/, '').slice(0, 8) : null;
}

function withDmTags(channel, viewerId) {
  if (!channel || !Array.isArray(channel.recipients)) return channel;
  channel.recipients = channel.recipients.map((u) => {
    if (String(u.id) === String(viewerId)) return u;
    return { ...u, serverTag: dmServerTagFor(viewerId, u.id) };
  });
  return channel;
}

export function dmChannelsForUser(userId) {
  const rows = db
    .prepare(
      `SELECT c.* FROM channels c JOIN dm_members dm ON dm.channel_id = c.id
       WHERE dm.user_id = ? AND c.type IN (1, 3)
       ORDER BY COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.channel_id = c.id), c.created_at) DESC`
    )
    .all(userId)
    .filter((row) => !dmRequestBlocks(row.id, userId));
  return rows.map((row) => withDmTags(channelPublic(row), userId));
}

export function friendRequestPublic(row) {
  if (!row) return null;
  const from = db.prepare('SELECT * FROM users WHERE id = ?').get(row.from_id);
  const to = db.prepare('SELECT * FROM users WHERE id = ?').get(row.to_id);
  return {
    id: row.id,
    from: userWithLivePresence(from),
    to: userWithLivePresence(to),
    status: row.status,
    note: row.note || null,
    createdAt: row.created_at,
  };
}

export function friendsPayload(userId) {
  const friends = db
    .prepare(
      `SELECT u.*, f.created_at AS since FROM friends f JOIN users u ON u.id = f.friend_id
       WHERE f.user_id = ? ORDER BY f.created_at ASC`
    )
    .all(userId)
    .map((row) => ({
      user: userWithLivePresence(row),
      since: row.since,
      status: getVisibleStatus(row.id),
    }));
  const outgoing = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND status = 'pending' ORDER BY created_at DESC")
    .all(userId)
    .map(friendRequestPublic);
  const incoming = db
    .prepare("SELECT * FROM friend_requests WHERE to_id = ? AND status = 'pending' ORDER BY created_at DESC")
    .all(userId)
    .map(friendRequestPublic);
  return { friends, incoming, outgoing };
}

export function readStatePublic(row) {
  if (!row) return null;
  return {
    channelId: row.channel_id,
    lastMessageId: row.last_message_id || null,
    lastReadAt: row.last_read_at,
    mentionCount: row.mention_count || 0,
  };
}

// ---------------------------------------------------------------------------
// Messages / attachments
// ---------------------------------------------------------------------------

export function attachmentPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    filename: row.filename,
    size: row.size,
    contentType: row.content_type,
    url: `/uploads/${row.stored_name}`,
    width: row.width ?? null,
    height: row.height ?? null,
    altText: row.alt_text || null,
    spoiler: !!row.spoiler,
    createdAt: row.created_at,
  };
}

const USER_MENTION_RE = /<@!?(\d+)>/g;

export function parseMentionIds(content) {
  const ids = new Set();
  let m;
  USER_MENTION_RE.lastIndex = 0;
  while ((m = USER_MENTION_RE.exec(content || ''))) ids.add(m[1]);
  return [...ids];
}

export function pollPublic(row, viewerId = null) {
  if (!row) return null;
  let answers = [];
  try {
    answers = JSON.parse(row.answers || '[]');
  } catch {
    answers = [];
  }
  const votes = db.prepare('SELECT answer_id, user_id FROM poll_votes WHERE poll_id = ?').all(row.id);
  const counts = new Map();
  for (const v of votes) counts.set(v.answer_id, (counts.get(v.answer_id) || 0) + 1);
  const myVotes = viewerId ? votes.filter((v) => v.user_id === viewerId).map((v) => v.answer_id) : [];
  const now = Date.now();
  const expired = !!row.expires_at && row.expires_at <= now;
  const ended = !!row.ended_at || expired;
  const answerList = answers.map((a) => ({
    answerId: String(a.id),
    text: a.text,
    emoji: a.emoji || null,
    voteCount: counts.get(String(a.id)) || 0,
  }));
  return {
    id: row.id,
    messageId: row.message_id || null,
    question: row.question,
    answers: answerList,
    multiselect: !!row.multiselect,
    anonymous: !!row.anonymous,
    expiresAt: row.expires_at || null,
    endedAt: row.ended_at || null,
    expired,
    ended,
    creatorId: row.creator_id,
    totalVotes: votes.length,
    userVotes: myVotes,
    voters: row.anonymous ? null : votes.map((v) => ({ userId: v.user_id, answerId: v.answer_id })),
    createdAt: row.created_at,
  };
}

export function messagePublic(row, viewerId = null) {
  if (!row) return null;
  const author = db.prepare('SELECT * FROM users WHERE id = ?').get(row.author_id);
  const channel = db.prepare('SELECT guild_id FROM channels WHERE id = ?').get(row.channel_id);
  let attachments = db
    .prepare('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at ASC')
    .all(row.id)
    .map(attachmentPublic);
  if (!attachments.length) {
    try {
      const legacy = JSON.parse(row.attachments || '[]');
      if (Array.isArray(legacy) && legacy.length) attachments = legacy;
    } catch {
      /* ignore */
    }
  }
  const reactionRows = db
    .prepare(
      `SELECT emoji, COUNT(*) AS count, COALESCE(SUM(super), 0) AS super_count, MIN(created_at) AS first_at FROM reactions
       WHERE message_id = ? GROUP BY emoji ORDER BY first_at ASC`
    )
    .all(row.id);
  const reactions = reactionRows.map((r) => {
    const rows = db
      .prepare('SELECT user_id, super FROM reactions WHERE message_id = ? AND emoji = ? ORDER BY created_at ASC')
      .all(row.id, r.emoji);
    const users = rows.map((u) => u.user_id);
    const superUsers = rows.filter((u) => u.super).map((u) => u.user_id);
    const mine = viewerId ? rows.find((u) => u.user_id === viewerId) : null;
    return {
      emoji: r.emoji,
      count: r.count,
      superCount: Number(r.super_count) || 0,
      me: !!mine,
      meSuper: !!(mine && mine.super),
      users,
      superUsers,
    };
  });

  let replyTo = null;
  if (row.reply_to) {
    const ref = db.prepare('SELECT * FROM messages WHERE id = ?').get(row.reply_to);
    if (ref) {
      const refAuthor = db.prepare('SELECT * FROM users WHERE id = ?').get(ref.author_id);
      replyTo = {
        id: ref.id,
        channelId: ref.channel_id,
        author: userWithLivePresence(refAuthor),
        content: ref.content,
      };
    }
  }
  const mentions = parseMentionIds(row.content)
    .map((id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id))
    .filter(Boolean)
    .map((u) => userWithLivePresence(u));
  const pinned = !!db.prepare('SELECT 1 AS ok FROM pins WHERE message_id = ?').get(row.id);
  let embeds = [];
  try {
    embeds = JSON.parse(row.embeds || '[]');
  } catch {
    embeds = [];
  }
  let components = [];
  try {
    const c = row.components ? JSON.parse(row.components) : [];
    components = Array.isArray(c) ? c : [];
  } catch {
    components = [];
  }
  let system = null;
  try {
    system = row.system ? JSON.parse(row.system) : null;
  } catch {
    system = null;
  }
  let voiceMessage = null;
  if (row.voice_duration_ms !== null && row.voice_duration_ms !== undefined) {
    let waveform = null;
    try {
      waveform = row.voice_waveform ? JSON.parse(row.voice_waveform) : null;
    } catch {
      waveform = null;
    }
    voiceMessage = { durationMs: row.voice_duration_ms, waveform };
  }
  let authorPublic = publicUser(author, { presence: getVisibleStatus(author?.id || '') });
  if (row.webhook_id) {
    const wh = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(row.webhook_id);
    const whName = row.webhook_name || wh?.name || 'Webhook';
    authorPublic = {
      id: row.webhook_id,
      username: whName,
      displayName: whName,
      avatar: row.webhook_avatar || wh?.avatar || null,
      banner: null,
      accentColor: null,
      bio: '',
      pronouns: '',
      customStatus: null,
      presence: 'online',
      createdAt: wh?.created_at ?? null,
      bot: true,
      webhook: true,
    };
  }

  let forwardedFrom = null;
  try {
    forwardedFrom = row.forwarded_from ? JSON.parse(row.forwarded_from) : null;
  } catch {
    forwardedFrom = null;
  }
  const pollRow = db.prepare('SELECT * FROM polls WHERE message_id = ?').get(row.id);
  const stickerRow = row.sticker_id
    ? db.prepare('SELECT * FROM stickers WHERE id = ?').get(row.sticker_id)
    : null;

  // Read receipt for the viewer's own DM messages: have all other members read up to it?
  let readReceipt = null;
  if (viewerId && String(row.author_id) === String(viewerId)) {
    const chType = db.prepare('SELECT type FROM channels WHERE id = ?').get(row.channel_id);
    if (chType && (chType.type === 1 || chType.type === 3)) {
      const others = db
        .prepare(
          `SELECT rs.last_message_id AS last FROM dm_members dm
           LEFT JOIN read_states rs ON rs.channel_id = dm.channel_id AND rs.user_id = dm.user_id
           WHERE dm.channel_id = ? AND dm.user_id != ?`
        )
        .all(row.channel_id, viewerId);
      if (others.length) {
        const readCount = others.filter((o) => o.last && String(o.last) >= String(row.id)).length;
        readReceipt = readCount >= others.length ? 'read' : readCount > 0 ? 'partial' : 'sent';
      }
    }
  }

  const message = {
    id: row.id,
    channelId: row.channel_id,
    guildId: channel?.guild_id || null,
    author: authorPublic,
    content: row.content,
    type: row.type,
    system,
    voiceMessage,
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    replyTo,
    referencedMessage: replyTo,
    attachments,
    embeds,
    components,
    tts: !!row.tts,
    forwardedFrom,
    poll: pollPublic(pollRow, viewerId),
    sticker: stickerRow
      ? { id: stickerRow.id, name: stickerRow.name, url: stickerRow.url, description: stickerRow.description || '' }
      : null,
    reactions,
    mentions,
    pinned,
    readReceipt,
  };
  if (row.nonce) message.nonce = row.nonce;
  return message;
}

// ---------------------------------------------------------------------------
// Invites / audit / emoji
// ---------------------------------------------------------------------------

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
    temporary: !!row.temporary,
    maxUses: row.max_uses ?? 0,
    expiresAt: row.expires_at || null,
    banner: guild ? guild.banner || null : null,
    icon: guild ? guild.icon || null : null,
    description: guild ? guild.description || '' : '',
    guild: guild ? { id: guild.id, name: guild.name, icon: guild.icon || null, banner: guild.banner || null, description: guild.description || '' } : null,
    channel: channel ? { id: channel.id, name: channel.name, type: channel.type } : null,
    inviter: inviter ? userWithLivePresence(inviter) : null,
  };
}

export function auditPublic(row) {
  if (!row) return null;
  let changes = {};
  try {
    changes = JSON.parse(row.changes || '{}');
  } catch {
    changes = {};
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    actorId: row.actor_id,
    actionType: row.action_type,
    targetId: row.target_id || null,
    targetType: row.target_type || null,
    changes,
    reason: row.reason || null,
    createdAt: row.created_at,
  };
}

export function emojiPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    url: row.url,
    uploaderId: row.uploader_id,
    createdAt: row.created_at,
  };
}

export function stickerPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description || '',
    relatedEmoji: row.related_emoji || null,
    url: row.url,
    uploaderId: row.uploader_id,
    builtin: !!row.builtin,
    createdAt: row.created_at,
  };
}

export function isGuildMember(guildId, userId) {
  return isMember(guildId, userId);
}
