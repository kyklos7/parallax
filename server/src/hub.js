import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';
import {
  db,
  guildMemberIds,
  getDmMemberIds,
  getChannelRow,
  isMember,
  isDmMember,
  dmRequestBlocks,
  writeAudit,
} from './db.js';
import { verifyToken } from './auth.js';
import { publicUser, customStatusPublic } from './util.js';
import {
  addConnection,
  removeConnection,
  getStatus,
  getVisibleStatus,
  onlineUserIds as presenceOnlineUserIds,
  setStatus,
  visibleStatus,
  VALID_STATUS,
} from './presence.js';
import {
  userGuildsDetail,
  dmChannelsForUser,
  friendsPayload,
  readStatePublic,
  messagePublic,
  channelPublic,
} from './serialize.js';
import { canChannel, PERMS } from './perms.js';
import { getNotificationSettings, getHighlights } from './notify.js';
import { threadCountsForGuild } from './threads.js';
import { friendOnlineNotifyOf } from './serialize.js';
import { respondInteraction } from './interactions.js';
import { insertSystemMessage, resolveSystemChannel, usernameOf } from './system.js';

/** @type {Set<{ws: WebSocket, userId: string, status: string, alive: boolean, sessionId: string}>} */
const clients = new Set();
/** @type {Map<string, {userId: string, guildId: string|null, channelId: string, selfMute: boolean, selfDeaf: boolean, video: boolean, streaming: boolean, ws: WebSocket}>} */
const voiceStates = new Map();
const stageRequests = new Map(); // channelId -> Map<userId, requestedAt>
const activities = new Map(); // channelId -> activity state

export function getStatusForUser(userId) {
  return getStatus(userId);
}

export function onlineUserIds() {
  return presenceOnlineUserIds();
}

export function sendToUser(userId, payload) {
  const text = JSON.stringify(payload);
  let sent = 0;
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(text);
      sent++;
    }
  }
  return sent;
}

export function sendToUserRaw(userId, text) {
  let sent = 0;
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(text);
      sent++;
    }
  }
  return sent;
}

export function broadcastUsers(userIds, payload, { exceptUserId = null, exceptWs = null } = {}) {
  const set = userIds instanceof Set ? userIds : new Set(userIds);
  const text = JSON.stringify(payload);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (exceptWs && client.ws === exceptWs) continue;
    if (exceptUserId && client.userId === exceptUserId) continue;
    if (set.has(client.userId)) client.ws.send(text);
  }
}

export function broadcastGuild(guildId, payload, { exceptUserId = null, exceptWs = null } = {}) {
  const memberIds = guildMemberIds(guildId);
  broadcastUsers(memberIds, payload, { exceptUserId, exceptWs });
}

/** Set of user ids allowed to view a channel (guild perms, categories, DM members). */
export function channelViewers(channel) {
  if (!channel) return new Set();
  if (!channel.guild_id) return new Set(getDmMemberIds(channel.id));
  const members = guildMemberIds(channel.guild_id);
  if (channel.type === 4) return members; // categories are visible to all members
  const out = new Set();
  for (const uid of members) {
    if (canChannel(channel, uid, PERMS.VIEW_CHANNEL)) out.add(uid);
  }
  return out;
}

export function snapshotGuildChannelViewers(guildId) {
  const map = new Map();
  for (const ch of db.prepare('SELECT * FROM channels WHERE guild_id = ?').all(guildId)) {
    map.set(ch.id, channelViewers(ch));
  }
  return map;
}

/** After permission/membership changes, send CHANNEL_CREATE/DELETE to users who gained/lost visibility. */
export function applyChannelViewDiffs(guildId, before) {
  for (const ch of db.prepare('SELECT * FROM channels WHERE guild_id = ?').all(guildId)) {
    const beforeSet = before.get(ch.id) || new Set();
    const afterSet = channelViewers(ch);
    const payload = ch.type === 4 ? null : channelPublic(ch);
    for (const uid of afterSet) {
      if (!beforeSet.has(uid) && payload) sendToUser(uid, { type: 'CHANNEL_CREATE', data: payload });
    }
    for (const uid of beforeSet) {
      if (!afterSet.has(uid) && ch.type !== 4) {
        sendToUser(uid, { type: 'CHANNEL_DELETE', data: { id: ch.id, channelId: ch.id, guildId } });
      }
    }
  }
}

/** Broadcast a channel-scoped event: only users who can VIEW_CHANNEL for guild channels, DM recipients otherwise. */
export function broadcastChannel(channel, payload, opts = {}) {
  if (!channel) return;
  if (channel.guild_id) return broadcastUsers(channelViewers(channel), payload, opts);
  return broadcastUsers(getDmMemberIds(channel.id), payload, opts);
}

/** Message events carry per-viewer reaction `me` flags, so serialize per recipient. */
export function broadcastMessageEvent(channel, type, row, { exceptWs = null } = {}) {
  if (!channel || !row) return;
  const ids = channel.guild_id ? channelViewers(channel) : new Set(getDmMemberIds(channel.id));
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (exceptWs && client.ws === exceptWs) continue;
    if (!ids.has(client.userId)) continue;
    const msg = messagePublic(row, client.userId);
    client.ws.send(JSON.stringify({ type, data: msg }));
  }
}

function userGuildIds(userId) {
  return db.prepare('SELECT guild_id FROM guild_members WHERE user_id = ?').all(userId).map((r) => r.guild_id);
}

/** Broadcast PRESENCE_UPDATE for a user to shared guilds + friends. */
export function broadcastPresenceForUser(userId, { status = null, customStatus = undefined } = {}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) return;
  const currentRaw = status || getStatus(userId);
  const current = visibleStatus(currentRaw);
  const cs = customStatus !== undefined ? customStatus : customStatusPublic(row);
  let activity = null;
  try {
    activity = row.activity ? JSON.parse(row.activity) : null;
  } catch {
    activity = null;
  }
  const seenGuilds = new Set();
  for (const guildId of userGuildIds(userId)) {
    seenGuilds.add(guildId);
    broadcastGuild(guildId, { type: 'PRESENCE_UPDATE', data: { userId, status: current, customStatus: cs, activity, guildId } });
  }
  const friendIds = db.prepare('SELECT friend_id FROM friends WHERE user_id = ?').all(userId).map((r) => r.friend_id);
  for (const fid of friendIds) {
    sendToUser(fid, { type: 'PRESENCE_UPDATE', data: { userId, status: current, customStatus: cs, activity } });
  }
}

export function getVoiceState(userId) {
  const st = voiceStates.get(userId);
  if (!st) return null;
  return publicVoiceState(st);
}

export function voiceStatesInChannel(channelId) {
  return [...voiceStates.values()]
    .filter((s) => s.channelId === channelId)
    .map(publicVoiceState);
}

function publicVoiceState(s) {
  return {
    userId: s.userId,
    guildId: s.guildId || null,
    channelId: s.channelId,
    selfMute: !!s.selfMute,
    selfDeaf: !!s.selfDeaf,
    serverMute: !!s.serverMute,
    serverDeaf: !!s.serverDeaf,
    suppress: !!s.suppress,
    prioritySpeaker: !!s.prioritySpeaker,
    video: !!s.video,
    streaming: !!s.streaming,
    joinedAt: s.joinedAt || null,
  };
}

// ---------------------------------------------------------------------------
// Stage channels + activities helpers (exported for REST routes)
// ---------------------------------------------------------------------------

export function getStageState(channelId) {
  const reqs = stageRequests.get(channelId);
  const speakers = [];
  let audienceCount = 0;
  for (const st of voiceStates.values()) {
    if (st.channelId !== channelId) continue;
    if (st.suppress) audienceCount += 1;
    else speakers.push(st.userId);
  }
  const requests = reqs
    ? [...reqs.entries()].sort((a, b) => a[1] - b[1]).map(([userId, requestedAt]) => ({ userId, requestedAt }))
    : [];
  return { channelId, speakers, requests, audienceCount };
}

function broadcastStage(channelId) {
  const channel = getChannelRow(channelId);
  if (!channel || channel.type !== 13) return;
  broadcastChannel(channel, { type: 'STAGE_STATE_UPDATE', data: getStageState(channelId) });
}

export function addStageRequest(channelId, userId) {
  if (!stageRequests.has(channelId)) stageRequests.set(channelId, new Map());
  const reqs = stageRequests.get(channelId);
  if (!reqs.has(userId)) reqs.set(userId, Date.now());
  broadcastStage(channelId);
  return getStageState(channelId);
}

export function removeStageRequest(channelId, userId) {
  const reqs = stageRequests.get(channelId);
  if (reqs) reqs.delete(userId);
  broadcastStage(channelId);
  return getStageState(channelId);
}

export function addStageSpeaker(channelId, userId) {
  const st = voiceStates.get(userId);
  if (!st || st.channelId !== channelId) return { ok: false, reason: 'User is not in this stage' };
  st.suppress = false;
  const reqs = stageRequests.get(channelId);
  if (reqs) reqs.delete(userId);
  broadcastVoiceState(st);
  broadcastStage(channelId);
  return { ok: true, state: getStageState(channelId) };
}

export function removeStageSpeaker(channelId, userId) {
  const st = voiceStates.get(userId);
  if (!st || st.channelId !== channelId) return { ok: false, reason: 'User is not in this stage' };
  st.suppress = true;
  const reqs = stageRequests.get(channelId);
  if (reqs) reqs.delete(userId);
  broadcastVoiceState(st);
  broadcastStage(channelId);
  return { ok: true, state: getStageState(channelId) };
}

export function getActivity(channelId) {
  const a = activities.get(channelId);
  if (!a) return null;
  return { kind: a.kind, url: a.url, positionMs: a.positionMs, playing: a.playing, hostId: a.hostId, startedAt: a.startedAt, updatedAt: a.updatedAt };
}

function broadcastActivity(channelId, activity) {
  const channel = getChannelRow(channelId);
  if (!channel) return;
  broadcastChannel(channel, { type: 'ACTIVITY_STATE_UPDATE', data: { channelId, activity } });
}

function stopActivityIfHost(channelId, userId) {
  const a = activities.get(channelId);
  if (a && a.hostId === userId) {
    activities.delete(channelId);
    broadcastActivity(channelId, null);
  }
}

/** Moderator voice state changes (server mute/deaf/move). Returns public state or null. */
export function moderateVoiceState(guildId, targetUserId, patch = {}) {
  const st = voiceStates.get(targetUserId);
  if (!st || st.guildId !== guildId) return null;
  const oldChannel = st.channelId;
  if (typeof patch.mute === 'boolean') st.serverMute = patch.mute;
  if (typeof patch.deaf === 'boolean') st.serverDeaf = patch.deaf;
  if (typeof patch.mute === 'boolean' || typeof patch.deaf === 'boolean') {
    const curMod = db
      .prepare('SELECT server_mute, server_deaf FROM voice_moderation WHERE user_id = ? AND guild_id = ?')
      .get(targetUserId, guildId);
    const sm = typeof patch.mute === 'boolean' ? (patch.mute ? 1 : 0) : curMod?.server_mute || 0;
    const sd = typeof patch.deaf === 'boolean' ? (patch.deaf ? 1 : 0) : curMod?.server_deaf || 0;
    db.prepare(
      `INSERT INTO voice_moderation (user_id, guild_id, server_mute, server_deaf, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET guild_id = excluded.guild_id, server_mute = excluded.server_mute,
         server_deaf = excluded.server_deaf, updated_at = excluded.updated_at`
    ).run(targetUserId, guildId, sm, sd, Date.now());
  }
  let moved = false;
  if (patch.channelId !== undefined && patch.channelId !== null && patch.channelId !== oldChannel) {
    const dest = getChannelRow(String(patch.channelId));
    if (!dest || dest.guild_id !== guildId || ![2, 13].includes(dest.type)) return { error: 'Invalid voice channel' };
    stopActivityIfHost(oldChannel, targetUserId);
    st.channelId = dest.id;
    st.suppress = dest.type === 13;
    st.prioritySpeaker = false;
    st.joinedAt = Date.now();
    moved = true;
  }
  broadcastVoiceState(st);
  if (oldChannel && moved) {
    const oc = getChannelRow(oldChannel);
    if (oc && oc.type === 13) broadcastStage(oc.id);
  }
  if (moved) {
    const nc = getChannelRow(st.channelId);
    if (nc && nc.type === 13) broadcastStage(nc.id);
  }
  return publicVoiceState(st);
}

/** Moderator disconnect (channelId -> null). */
export function disconnectVoiceUser(guildId, targetUserId) {
  const st = voiceStates.get(targetUserId);
  if (!st || st.guildId !== guildId) return false;
  const oldChannel = getChannelRow(st.channelId);
  voiceStates.delete(targetUserId);
  stopActivityIfHost(st.channelId, targetUserId);
  broadcastVoiceState({
    userId: targetUserId,
    guildId,
    channelId: null,
    selfMute: false,
    selfDeaf: false,
    serverMute: false,
    serverDeaf: false,
    suppress: false,
    video: false,
    streaming: false,
  }, oldChannel);
  if (oldChannel && oldChannel.type === 13) broadcastStage(oldChannel.id);
  return true;
}

function visibleVoiceStates(userId) {
  const guilds = new Set(userGuildIds(userId));
  const out = [];
  for (const st of voiceStates.values()) {
    const ch = getChannelRow(st.channelId);
    if (!ch) continue;
    if (st.guildId) {
      if (!guilds.has(st.guildId)) continue;
    } else if (!isDmMember(ch.id, userId) || dmRequestBlocks(ch.id, userId)) {
      continue;
    }
    const viewers = channelViewers(ch);
    if (viewers.has(userId)) out.push(publicVoiceState(st));
  }
  return out;
}

function broadcastVoiceState(st, channel = null) {
  if (!st) return;
  const payload = { type: 'VOICE_STATE_UPDATE', data: publicVoiceState(st) };
  const ch = channel || getChannelRow(st.channelId);
  if (ch) broadcastChannel(ch, payload);
  else if (st.guildId) broadcastGuild(st.guildId, payload);
}

function clearVoice(client, { announce = true } = {}) {
  const st = voiceStates.get(client.userId);
  if (!st || st.ws !== client.ws) return;
  const oldChannel = getChannelRow(st.channelId);
  voiceStates.delete(client.userId);
  const reqs = stageRequests.get(st.channelId);
  if (reqs) reqs.delete(client.userId);
  stopActivityIfHost(st.channelId, client.userId);
  if (announce) {
    const cleared = {
      userId: st.userId,
      guildId: st.guildId,
      channelId: null,
      selfMute: false,
      selfDeaf: false,
      serverMute: false,
      serverDeaf: false,
      suppress: false,
      video: false,
      streaming: false,
    };
    broadcastVoiceState(cleared, oldChannel);
  }
  if (oldChannel && oldChannel.type === 13) broadcastStage(oldChannel.id);
}

/** Close live WS connections whose session was revoked (or all of a user's sockets). */
export function kickSessions(userId, { sessionIds = null, exceptSessionId = null, all = false } = {}) {
  const set = sessionIds ? new Set(sessionIds) : null;
  for (const client of [...clients]) {
    if (client.userId !== userId) continue;
    if (client.isBot) continue;
    let match = false;
    if (all) match = true;
    else if (set) match = !!client.sid && set.has(client.sid);
    else if (exceptSessionId) match = client.sid !== exceptSessionId;
    if (!match) continue;
    try {
      client.ws.close(4001, 'Session revoked');
    } catch {
      /* ignore */
    }
    clients.delete(client);
  }
}

function removeTemporaryMembership(guildId, userId) {
  db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  writeAudit(guildId, userId, 'MEMBER_LEAVE', userId, 'member', { temporary: true });
  broadcastGuild(guildId, { type: 'GUILD_MEMBER_REMOVE', data: { guildId, userId } });
  sendToUser(userId, { type: 'GUILD_DELETE', data: { guildId } });
  const sc = resolveSystemChannel(guildId);
  if (sc) {
    const sm = insertSystemMessage({
      channel: sc,
      actorId: userId,
      kind: 'member_leave',
      payload: { userId, username: usernameOf(userId), kicked: false, temporary: true },
    });
    if (sm) broadcastMessageEvent(sc, 'MESSAGE_CREATE', sm);
  }
}

/** Temporary-invite members with only @everyone are removed when they go offline. */
function cleanupTemporaryMembers(userId) {
  const rows = db.prepare('SELECT guild_id FROM guild_members WHERE user_id = ? AND temporary = 1').all(userId);
  for (const r of rows) {
    const hasRole = db
      .prepare('SELECT 1 AS ok FROM member_roles WHERE guild_id = ? AND user_id = ? LIMIT 1')
      .get(r.guild_id, userId);
    if (hasRole) continue;
    removeTemporaryMembership(r.guild_id, userId);
  }
}

/** Periodic sweep: temp members with no roles, no live WS, joined > maxAgeMs ago are removed. */
export function sweepTemporaryMembers(maxAgeMs = 10 * 60 * 1000) {
  const cutoff = Date.now() - maxAgeMs;
  const rows = db.prepare('SELECT guild_id, user_id FROM guild_members WHERE temporary = 1 AND joined_at <= ?').all(cutoff);
  let removed = 0;
  for (const r of rows) {
    const online = [...clients].some((c) => c.userId === r.user_id && c.ws.readyState === WebSocket.OPEN);
    if (online) continue;
    const hasRole = db
      .prepare('SELECT 1 AS ok FROM member_roles WHERE guild_id = ? AND user_id = ? LIMIT 1')
      .get(r.guild_id, r.user_id);
    if (hasRole) continue;
    removeTemporaryMembership(r.guild_id, r.user_id);
    removed++;
  }
  return removed;
}

export function initHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });

  wss.on('connection', (ws, req) => {
    let token = null;
    try {
      const url = new URL(req.url, 'https://localhost');
      token = url.searchParams.get('token');
    } catch {
      token = null;
    }
    const payload = token ? verifyToken(token) : null;
    let user = payload ? db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub) : null;
    if (user) {
      if (user.disabled || (user.token_version || 0) !== (payload.tv || 0)) user = null;
      else if (payload.sid) {
        const sess = db.prepare('SELECT revoked FROM sessions WHERE id = ? AND user_id = ?').get(payload.sid, user.id);
        if (!sess || sess.revoked) user = null;
      }
    }
    if (!user && token) {
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const bot = db.prepare('SELECT * FROM bots WHERE token_hash = ?').get(hash);
      if (bot) user = db.prepare('SELECT * FROM users WHERE id = ?').get(bot.user_id);
    }
    if (!user) {
      try {
        ws.send(JSON.stringify({ type: 'ERROR', data: { code: 4004, message: 'Authentication failed' } }));
      } catch {
        /* ignore */
      }
      ws.close(4001, 'Invalid token');
      return;
    }

    const { status, cameOnline } = addConnection(user.id, user.presence);
    const client = {
      ws,
      userId: user.id,
      status,
      alive: true,
      sessionId: `${user.id}:${Date.now()}`,
      sid: payload?.sid || null,
      tokenVersion: payload?.tv || 0,
      isBot: !payload,
    };
    clients.add(client);

    const onPong = () => {
      client.alive = true;
    };
    ws.on('pong', onPong);

    // READY
    const guilds = userGuildsDetail(user.id);
    const upcomingEvents = db
      .prepare(
        `SELECT e.*, i.status AS my_status FROM guild_events e
         JOIN event_interests i ON i.event_id = e.id
         WHERE i.user_id = ? AND i.status IN ('interested', 'going')
           AND e.status IN ('SCHEDULED', 'ACTIVE')
           AND COALESCE(e.scheduled_end_time, e.scheduled_start_time) >= ?
         ORDER BY e.scheduled_start_time ASC LIMIT 20`
      )
      .all(user.id, Date.now())
      .map((row) => {
        let meta = {};
        try {
          meta = row.entity_metadata ? JSON.parse(row.entity_metadata) : {};
        } catch {
          meta = {};
        }
        let recurrence = null;
        try {
          recurrence = row.recurrence ? JSON.parse(row.recurrence) : null;
        } catch {
          recurrence = null;
        }
        return {
          id: row.id,
          guildId: row.guild_id,
          channelId: row.channel_id || null,
          creatorId: row.creator_id,
          name: row.name,
          description: row.description || '',
          scheduledStartTime: row.scheduled_start_time,
          scheduledEndTime: row.scheduled_end_time || null,
          status: row.status,
          privacyLevel: row.privacy_level,
          entityType: row.entity_type,
          location: meta.location || null,
          recurrence,
          image: row.image || null,
          parentEventId: row.parent_event_id || null,
          occurrenceIndex: row.occurrence_index || 0,
          userInterest: row.my_status,
          createdAt: row.created_at,
        };
      });
    const threadCounts = {};
    for (const g of guilds) {
      Object.assign(
        threadCounts,
        threadCountsForGuild(g.id, user.id, (row) => canChannel(row, user.id, PERMS.VIEW_CHANNEL))
      );
    }
    ws.send(
      JSON.stringify({
        type: 'READY',
        data: {
          sessionId: client.sessionId,
          user: { ...publicUser(user, { presence: status === 'invisible' ? 'invisible' : status }), analyticsOptOut: !!user.analytics_opt_out },
          guilds,
          guildIds: guilds.map((g) => g.id),
          dms: dmChannelsForUser(user.id),
          friends: friendsPayload(user.id),
          readStates: db
            .prepare('SELECT * FROM read_states WHERE user_id = ? ORDER BY last_read_at DESC')
            .all(user.id)
            .map(readStatePublic),
          onlineUserIds: onlineUserIds(),
          voiceStates: visibleVoiceStates(user.id),
          notificationSettings: getNotificationSettings(user.id),
          highlights: getHighlights(user.id),
          threadCounts,
          guildFolders: (() => { try { const v = user.guild_folders ? JSON.parse(user.guild_folders) : []; return Array.isArray(v) ? v : []; } catch { return []; } })(),
          guildOrder: (() => { try { const v = user.guild_order ? JSON.parse(user.guild_order) : []; return Array.isArray(v) ? v : []; } catch { return []; } })(),
          pinnedDms: (() => { try { const v = user.pinned_dms ? JSON.parse(user.pinned_dms) : []; return Array.isArray(v) ? v : []; } catch { return []; } })(),
          pinnedChannels: (() => { try { const v = user.pinned_channels ? JSON.parse(user.pinned_channels) : []; return Array.isArray(v) ? v : []; } catch { return []; } })(),
          friendOnlineNotify: friendOnlineNotifyOf(user),
          friendRequestRule: user.friend_request_rule || 'everyone',
          analyticsOptOut: !!user.analytics_opt_out,
          upcomingEvents,
          heartbeatInterval: 30000,
        },
      })
    );

    if (cameOnline && status !== 'invisible') {
      broadcastPresenceForUser(user.id, { status });
    } else if (cameOnline) {
      // invisible: tell others offline, don't advertise presence
      broadcastPresenceForUser(user.id, { status: 'offline' });
    }

    ws.on('message', (raw) => {
      client.alive = true;
      if (!client.isBot) {
        const u = db.prepare('SELECT disabled, token_version FROM users WHERE id = ?').get(client.userId);
        let valid = !!u && !u.disabled && (u.token_version || 0) === (client.tokenVersion || 0);
        if (valid && client.sid) {
          const sess = db.prepare('SELECT revoked FROM sessions WHERE id = ? AND user_id = ?').get(client.sid, client.userId);
          valid = !!sess && !sess.revoked;
        }
        if (!valid) {
          try {
            ws.close(4001, 'Session revoked');
          } catch {
            /* ignore */
          }
          return;
        }
      }
      const nowMs = Date.now();
      if (!client.msgWindow || client.msgWindow.resetAt <= nowMs) client.msgWindow = { count: 0, resetAt: nowMs + 10000 };
      client.msgWindow.count += 1;
      if (client.msgWindow.count > 400) {
        try { ws.send(JSON.stringify({ type: 'ERROR', data: { code: 4029, message: 'Rate limited' } })); } catch { /* ignore */ }
        return;
      }
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      const type = String(msg.type || '').toUpperCase();
      const data = msg.data && typeof msg.data === 'object' ? msg.data : msg;

      const sendSelf = (obj) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
      };
      const sendErr = (message, code = 4000) =>
        sendSelf({ type: 'ERROR', data: { code, message } });

      if (type === 'PING') {
        sendSelf({ type: 'PONG', data: { time: Date.now() } });
        return;
      }

      if (type === 'TYPING_START') {
        const channel = getChannelRow(String(data.channelId || ''));
        if (!channel) return;
        if (channel.guild_id) {
          if (!isMember(channel.guild_id, user.id)) return;
          if (!canChannel(channel, user.id, PERMS.SEND_MESSAGES)) return;
        } else if (!isDmMember(channel.id, user.id)) {
          return;
        }
        broadcastChannel(
          channel,
          {
            type: 'TYPING_START',
            data: {
              channelId: channel.id,
              guildId: channel.guild_id || null,
              userId: user.id,
              username: user.username,
              displayName: user.display_name || user.username,
              timestamp: Date.now(),
            },
          },
          { exceptUserId: user.id }
        );
        return;
      }

      if (type === 'PRESENCE_UPDATE') {
        let changedStatus = null;
        if (typeof data.status === 'string' && VALID_STATUS.has(data.status)) {
          client.status = data.status;
          setStatus(user.id, data.status);
          db.prepare('UPDATE users SET presence = ? WHERE id = ?').run(data.status, user.id);
          changedStatus = data.status;
        }
        if (Object.prototype.hasOwnProperty.call(data, 'customStatus')) {
          const cs = data.customStatus;
          if (cs === null) {
            db.prepare(
              'UPDATE users SET custom_status_text = NULL, custom_status_emoji = NULL, custom_status_expires = NULL WHERE id = ?'
            ).run(user.id);
          } else if (cs && typeof cs === 'object') {
            const text = typeof cs.text === 'string' ? cs.text.trim().slice(0, 128) : '';
            const emoji = typeof cs.emoji === 'string' ? cs.emoji.trim().slice(0, 32) : null;
            const exp = Number.isFinite(Number(cs.expiresAt)) && Number(cs.expiresAt) > 0 ? Number(cs.expiresAt) : null;
            db.prepare(
              'UPDATE users SET custom_status_text = ?, custom_status_emoji = ?, custom_status_expires = ? WHERE id = ?'
            ).run(text || null, emoji || null, exp, user.id);
          }
        }
        broadcastPresenceForUser(user.id, { status: changedStatus || getStatus(user.id) });
        return;
      }

      if (type === 'VOICE_JOIN') {
        const channelId = String(data.channelId || '');
        const guildId = data.guildId ? String(data.guildId) : null;
        const channel = getChannelRow(channelId);
        const guildVoice = !!channel && !!channel.guild_id && [2, 13].includes(channel.type);
        const dmVoice = !!channel && !channel.guild_id && [1, 3].includes(channel.type);
        if (!guildVoice && !dmVoice) {
          sendErr('Unknown voice channel');
          return;
        }
        if (guildVoice) {
          if (guildId && channel.guild_id !== guildId) {
            sendErr('Channel does not belong to guild');
            return;
          }
          if (!isMember(channel.guild_id, user.id) || !canChannel(channel, user.id, PERMS.VIEW_CHANNEL) || !canChannel(channel, user.id, PERMS.CONNECT)) {
            sendErr('Missing Access');
            return;
          }
        } else if (!isDmMember(channel.id, user.id) || dmRequestBlocks(channel.id, user.id)) {
          sendErr('Missing Access');
          return;
        }
        // leave previous channel first
        const prev = voiceStates.get(user.id);
        if (prev && prev.channelId !== channel.id) clearVoice(client, { announce: true });
        const wasEmptyDmCall = dmVoice && ![...voiceStates.values()].some((x) => x.channelId === channel.id);
        const vmRow = channel.guild_id
          ? db.prepare('SELECT server_mute, server_deaf FROM voice_moderation WHERE user_id = ? AND guild_id = ?').get(user.id, channel.guild_id)
          : null;
        const existing = voiceStates.get(user.id);
        const state = {
          userId: user.id,
          guildId: channel.guild_id || null,
          channelId: channel.id,
          selfMute: !!data.selfMute,
          selfDeaf: !!data.selfDeaf,
          serverMute: !!(vmRow && vmRow.server_mute),
          serverDeaf: !!(vmRow && vmRow.server_deaf),
          suppress: channel.type === 13,
          prioritySpeaker: false,
          video: !!data.video,
          streaming: !!data.streaming,
          joinedAt: Date.now(),
          ws,
        };
        if (existing) {
          state.selfMute = !!data.selfMute || existing.selfMute;
          state.selfDeaf = !!data.selfDeaf || existing.selfDeaf;
        }
        voiceStates.set(user.id, state);
        sendSelf({
          type: 'VOICE_STATE_LIST',
          data: {
            guildId: state.guildId,
            channelId: state.channelId,
            states: voiceStatesInChannel(state.channelId),
            stage: channel.type === 13 ? getStageState(channel.id) : null,
            activity: getActivity(channel.id),
          },
        });
        broadcastVoiceState(state);
        if (channel.type === 13) broadcastStage(channel.id);
        if (wasEmptyDmCall) {
          const sm = insertSystemMessage({
            channel,
            actorId: user.id,
            kind: 'call_started',
            payload: { userId: user.id, username: usernameOf(user.id), channelId: channel.id },
          });
          if (sm) broadcastMessageEvent(channel, 'MESSAGE_CREATE', sm);
        }
        return;
      }

      if (type === 'VOICE_LEAVE') {
        clearVoice(client, { announce: true });
        return;
      }

      if (type === 'VOICE_STATE_UPDATE') {
        const st = voiceStates.get(user.id);
        if (!st || st.ws !== ws) return;
        if (typeof data.prioritySpeaker === 'boolean') {
          const vc = getChannelRow(st.channelId);
          if (!vc || !canChannel(vc, user.id, PERMS.PRIORITY_SPEAKER)) {
            sendErr('Missing Permissions');
            return;
          }
          st.prioritySpeaker = data.prioritySpeaker;
        }
        if (typeof data.selfMute === 'boolean') st.selfMute = data.selfMute;
        if (typeof data.selfDeaf === 'boolean') st.selfDeaf = data.selfDeaf;
        if (typeof data.video === 'boolean') st.video = data.video;
        if (typeof data.streaming === 'boolean') st.streaming = data.streaming;
        broadcastVoiceState(st);
        return;
      }

      if (type === 'VOICE_SIGNAL') {
        const targetId = String(data.toUserId || '');
        const st = voiceStates.get(user.id);
        const target = voiceStates.get(targetId);
        if (!st || st.ws !== ws) {
          sendErr('Not in voice');
          return;
        }
        if (!target || target.channelId !== st.channelId || target.guildId !== st.guildId) {
          sendErr('Target not in voice channel');
          return;
        }
        sendToUser(targetId, {
          type: 'VOICE_SIGNAL',
          data: { fromUserId: user.id, data: data.data ?? null },
        });
        return;
      }

      if (type === 'SOUNDBOARD_SEND') {
        const channelId = String(data.channelId || '');
        const soundId = String(data.soundId || '');
        const channel = getChannelRow(channelId);
        if (!channel || ![2, 13].includes(channel.type)) {
          sendErr('Unknown voice channel');
          return;
        }
        const st = voiceStates.get(user.id);
        if (!st || st.channelId !== channelId) {
          sendErr('Not in voice channel');
          return;
        }
        if (
          channel.guild_id &&
          (!isMember(channel.guild_id, user.id) ||
            !canChannel(channel, user.id, PERMS.VIEW_CHANNEL) ||
            !canChannel(channel, user.id, PERMS.CONNECT) ||
            !canChannel(channel, user.id, PERMS.USE_SOUNDBOARD))
        ) {
          sendErr('Missing Access');
          return;
        }
        const sound = db
          .prepare('SELECT * FROM soundboard_sounds WHERE id = ? AND guild_id = ?')
          .get(soundId, channel.guild_id);
        if (!sound) {
          sendErr('Unknown Sound');
          return;
        }
        broadcastChannel(channel, {
          type: 'VOICE_SOUNDBOARD_SEND',
          data: {
            guildId: channel.guild_id || null,
            channelId: channel.id,
            soundId: sound.id,
            sound: { id: sound.id, name: sound.name, url: sound.url, volume: sound.volume },
            userId: user.id,
          },
        });
        return;
      }

      if (type === 'ACTIVITY_START' || type === 'ACTIVITY_UPDATE' || type === 'ACTIVITY_STOP') {
        const nowAct = Date.now();
        if (!client.activityWindow || client.activityWindow.resetAt <= nowAct) {
          client.activityWindow = { count: 0, resetAt: nowAct + 60000 };
        }
        client.activityWindow.count += 1;
        if (client.activityWindow.count > 60) {
          sendErr('Rate limited', 4029);
          return;
        }
        const channelId = String(data.channelId || '');
        const channel = getChannelRow(channelId);
        if (!channel) {
          sendErr('Unknown Channel');
          return;
        }
        let canManage = false;
        if (channel.guild_id) {
          if (!isMember(channel.guild_id, user.id) || !canChannel(channel, user.id, PERMS.VIEW_CHANNEL)) {
            sendErr('Missing Access');
            return;
          }
          canManage = canChannel(channel, user.id, PERMS.MANAGE_CHANNELS) || canChannel(channel, user.id, PERMS.MOVE_MEMBERS);
          if (type === 'ACTIVITY_START' && !canChannel(channel, user.id, PERMS.USE_EMBEDDED_ACTIVITIES)) {
            sendErr('Missing Permissions');
            return;
          }
        } else if (!isDmMember(channel.id, user.id) || dmRequestBlocks(channel.id, user.id)) {
          sendErr('Missing Access');
          return;
        }
        const myState = voiceStates.get(user.id);
        if (!myState || myState.channelId !== channel.id) {
          sendErr('Join the voice channel first');
          return;
        }
        const cur = activities.get(channel.id);
        if (type === 'ACTIVITY_START') {
          const kind = String(data.activity || 'watch_together').slice(0, 32);
          let url = data.url === undefined || data.url === null ? null : String(data.url).trim().slice(0, 512);
          if (kind === 'watch_together') {
            if (!url || !/^https?:\/\//i.test(url)) {
              sendErr('url must be an http(s) URL');
              return;
            }
          }
          const positionMs = Number.isFinite(Number(data.positionMs)) && Number(data.positionMs) >= 0 ? Math.trunc(Number(data.positionMs)) : 0;
          const playing = data.playing === undefined ? true : !!data.playing;
          const now = Date.now();
          activities.set(channel.id, { kind, url, positionMs, playing, hostId: user.id, startedAt: now, updatedAt: now });
          broadcastActivity(channel.id, getActivity(channel.id));
          return;
        }
        if (!cur) {
          sendErr('No active activity');
          return;
        }
        if (cur.hostId !== user.id && !canManage) {
          sendErr('Only the host can update the activity');
          return;
        }
        if (type === 'ACTIVITY_STOP') {
          activities.delete(channel.id);
          broadcastActivity(channel.id, null);
          return;
        }
        if (Object.prototype.hasOwnProperty.call(data, 'playing')) cur.playing = !!data.playing;
        if (Object.prototype.hasOwnProperty.call(data, 'positionMs')) {
          const p = Number(data.positionMs);
          if (!Number.isFinite(p) || p < 0) {
            sendErr('Invalid positionMs');
            return;
          }
          cur.positionMs = Math.trunc(p);
        }
        if (Object.prototype.hasOwnProperty.call(data, 'url')) {
          const url = data.url === null ? null : String(data.url).trim().slice(0, 512);
          if (url && !/^https?:\/\//i.test(url)) {
            sendErr('url must be an http(s) URL');
            return;
          }
          cur.url = url;
        }
        cur.updatedAt = Date.now();
        broadcastActivity(channel.id, getActivity(channel.id));
        return;
      }

      if (type === 'INTERACTION_RESPONSE') {
        const interactionId = String(data.interactionId || '');
        const row = db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionId);
        if (!row) {
          sendErr('Unknown Interaction');
          return;
        }
        const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(row.application_id);
        if (!bot || bot.user_id !== user.id) {
          sendErr('Not your interaction', 4003);
          return;
        }
        if (data.token && data.token !== row.token) {
          sendErr('Invalid interaction token', 4003);
          return;
        }
        try {
          const result = respondInteraction(row, {
            type: data.type,
            data: data.data && typeof data.data === 'object' ? data.data : {},
          });
          if (result.messageRow && result.channel) {
            broadcastMessageEvent(result.channel, result.eventType || 'MESSAGE_CREATE', result.messageRow);
          }
          sendSelf({ type: 'INTERACTION_RESPONSE_OK', data: { interactionId: row.id, status: result.interaction.status } });
        } catch (err) {
          sendErr(err.message || 'Interaction response failed');
        }
        return;
      }
    });

    ws.on('close', () => {
      clients.delete(client);
      clearVoice(client, { announce: true });
      const { wentOffline } = removeConnection(user.id);
      if (wentOffline) {
        broadcastPresenceForUser(user.id, { status: 'offline' });
        cleanupTemporaryMembers(user.id);
      }
    });

    ws.on('error', () => {
      /* close handler cleans up */
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        try {
          client.ws.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, 30000);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}

export { getVisibleStatus };
