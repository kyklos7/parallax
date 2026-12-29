import {
  storageGet,
  storageSet,
  storageRemove,
  sessionGet,
  sessionSet,
  sessionRemove,
} from './lib/storage.js';

export const API_BASE = (import.meta.env.VITE_API_URL || 'https://parallax-api.kyklos.dev').replace(/\/+$/, '');

export function wsUrl(token) {
  const base = API_BASE.replace(/^http/, 'ws');
  return `${base}/ws?token=${encodeURIComponent(token)}`;
}

export function getToken() {
  return storageGet('token') || sessionGet('token') || '';
}

export function setToken(token, { remember = true } = {}) {
  if (token) {
    if (remember) {
      storageSet('token', token);
      sessionRemove('token');
    } else {
      sessionSet('token', token);
      storageRemove('token');
    }
  } else {
    storageRemove('token');
    sessionRemove('token');
  }
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code || null;
  }
}

export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  const auth = token === undefined ? getToken() : token;
  if (auth) headers.Authorization = `Bearer ${auth}`;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach Parallax. Check your connection and try again.", 0);
  }
  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 401 && auth && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new Event('parallax:unauthorized'));
      } catch {
        /* ignore */
      }
    }
    if (data && data.code === 'RULES_NOT_ACCEPTED' && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('parallax:rules-blocked'));
      } catch {
        /* ignore */
      }
    }
    throw new ApiError(
      (data && (data.error || data.message)) || `Request failed (${res.status})`,
      res.status,
      data && data.code
    );
  }
  return data;
}

export const apiHealth = () => api('/api/health', { token: '' });

export const registerUser = (payload) => api('/api/auth/register', { method: 'POST', body: payload, token: '' });
export const loginUser = (payload) => api('/api/auth/login', { method: 'POST', body: payload, token: '' });
export const fetchMe = () => api('/api/users/@me');
export const logoutSession = () => api('/api/auth/logout', { method: 'POST' });
export const logoutAllSessions = () => api('/api/auth/logout-all', { method: 'POST' });

export const updateProfile = (payload) => api('/api/users/@me', { method: 'PATCH', body: payload });

export const fetchGuilds = () => api('/api/guilds');
export const createGuild = (name) => api('/api/guilds', { method: 'POST', body: { name } });
export const fetchGuild = (id) => api(`/api/guilds/${id}`);
export const fetchChannels = (guildId) => api(`/api/guilds/${guildId}/channels`);
export const createChannel = (guildId, name, type = 0) =>
  api(`/api/guilds/${guildId}/channels`, { method: 'POST', body: { name, type } });

export const createInvite = (guildId, opts) => {
  const body = typeof opts === 'string' ? { channelId: opts } : { ...(opts || {}) };
  if (body.channelId === undefined) delete body.channelId;
  return api(`/api/guilds/${guildId}/invites`, { method: 'POST', body });
};
export const fetchInvite = (code) => api(`/api/invites/${encodeURIComponent(code)}`, { token: '' });
export const joinInvite = (code) => api(`/api/invites/${encodeURIComponent(code)}`, { method: 'POST', body: {} });

export const fetchMessages = (channelId, { limit = 50, before, after, around } = {}) => {
  const qs = new URLSearchParams();
  qs.set('limit', String(limit));
  if (before) qs.set('before', before);
  if (after) qs.set('after', after);
  if (around) qs.set('around', around);
  return api(`/api/channels/${channelId}/messages?${qs.toString()}`);
};

export function mediaUrl(url) {
  if (!url) return '';
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

// Public, cached proxy for KLIPY media. Browsers only ever need to reach
// parallax-api.kyklos.dev, even when api.klipy.com / static.klipy.com are blocked.
export function gifMediaUrl(url) {
  if (!url) return '';
  return `${API_BASE}/api/gifs/media?url=${encodeURIComponent(url)}`;
}
export const sendMessage = (channelId, content, nonce, replyTo) =>
  api(`/api/channels/${channelId}/messages`, {
    method: 'POST',
    body: { content, nonce, ...(replyTo ? { replyTo } : {}) },
  });

export const addReaction = (messageId, emoji, opts = {}) =>
  api(`/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`, {
    method: 'PUT',
    body: opts && opts.super ? { super: true } : {},
  });
export const removeReaction = (messageId, emoji) =>
  api(`/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`, { method: 'DELETE' });
export const pinMessage = (channelId, messageId) =>
  api(`/api/channels/${channelId}/pins/${messageId}`, { method: 'PUT', body: {} });
export const unpinMessage = (channelId, messageId) =>
  api(`/api/channels/${channelId}/pins/${messageId}`, { method: 'DELETE' });
export const fetchPins = (channelId) => api(`/api/channels/${channelId}/pins?limit=50`);
export const editMessage = (messageId, content) =>
  api(`/api/messages/${messageId}`, { method: 'PATCH', body: { content } });
export const deleteMessage = (messageId) => api(`/api/messages/${messageId}`, { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Friends, blocks, DMs
// ---------------------------------------------------------------------------

export const fetchFriends = () => api('/api/friends');
export const sendFriendRequest = (username) =>
  api('/api/friends/requests', { method: 'POST', body: { username } });
export const acceptFriendRequest = (id) =>
  api(`/api/friends/requests/${id}/accept`, { method: 'POST', body: {} });
export const declineFriendRequest = (id) =>
  api(`/api/friends/requests/${id}/decline`, { method: 'POST', body: {} });
export const removeFriend = (userId) => api(`/api/friends/${userId}`, { method: 'DELETE' });
export const fetchBlocks = () => api('/api/blocks');
export const blockUser = (userId) => api(`/api/blocks/${userId}`, { method: 'PUT', body: {} });
export const unblockUser = (userId) => api(`/api/blocks/${userId}`, { method: 'DELETE' });

export const fetchDms = () => api('/api/dms');
export const createDm = (recipientId) => api('/api/dms', { method: 'POST', body: { recipientId } });
export const createGroupDm = (recipientIds, name) =>
  api('/api/group-dms', { method: 'POST', body: { recipientIds, ...(name ? { name } : {}) } });
export const updateChannel = (channelId, payload) =>
  api(`/api/channels/${channelId}`, { method: 'PATCH', body: payload });
export const deleteChannel = (channelId) => api(`/api/channels/${channelId}`, { method: 'DELETE' });
export const addGroupDmMember = (channelId, userId) =>
  api(`/api/channels/${channelId}/members`, { method: 'POST', body: { userId } });
export const removeGroupDmMember = (channelId, userId) =>
  api(`/api/channels/${channelId}/members/${userId}`, { method: 'DELETE' });

export const fetchReadStates = () => api('/api/users/@me/read-states');
export const ackChannel = (channelId, messageId) =>
  api(`/api/channels/${channelId}/read`, {
    method: 'PUT',
    body: messageId ? { messageId } : {},
  });

export const fetchInbox = () => api('/api/users/@me/inbox');
export const markInboxRead = (channelId) =>
  api('/api/users/@me/inbox/read', { method: 'POST', body: channelId ? { channelId } : {} });
export const fetchNotificationSettings = () => api('/api/users/@me/notification-settings');
export const patchNotificationSettings = (payload) =>
  api('/api/users/@me/notification-settings', { method: 'PATCH', body: payload });

export const uploadFile = (file, { channelId } = {}) => {
  const form = new FormData();
  form.append('file', file);
  if (channelId) form.append('channelId', channelId);
  return api('/api/uploads', { method: 'POST', body: form });
};

export const uploadMyAvatar = (file) => {
  const form = new FormData();
  form.append('file', file);
  return api('/api/users/@me/avatar', { method: 'PUT', body: form });
};
export const deleteMyAvatar = () => api('/api/users/@me/avatar', { method: 'DELETE' });
export const uploadMyBanner = (file) => {
  const form = new FormData();
  form.append('file', file);
  return api('/api/users/@me/banner', { method: 'PUT', body: form });
};
export const deleteMyBanner = () => api('/api/users/@me/banner', { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Guild / server settings (phase 1-3)
// ---------------------------------------------------------------------------

export const patchGuild = (guildId, payload) =>
  api(`/api/guilds/${guildId}`, { method: 'PATCH', body: payload });
export const transferOwnership = (guildId, userId) =>
  api(`/api/guilds/${guildId}/transfer-ownership`, { method: 'POST', body: { userId } });

export const deleteGuild = (guildId) => api(`/api/guilds/${guildId}`, { method: 'DELETE' });
// Leave uses a dedicated route when the server offers one; older servers only
// let the owner remove the guild, so fall back to that.
export const leaveGuild = async (guildId, userId) => {
  try {
    return await api(`/api/guilds/${guildId}/leave`, { method: 'DELETE' });
  } catch (err) {
    if (err.status !== 404) throw err;
    return api(`/api/guilds/${guildId}/members/${userId}`, { method: 'DELETE' });
  }
};
export const updateGuildTheme = (guildId, payload) =>
  api(`/api/guilds/${guildId}/theme`, { method: 'PATCH', body: payload });

export const uploadImage = (file) => uploadFile(file);

export const fetchRoles = (guildId) => api(`/api/guilds/${guildId}/roles`);
export const createRole = (guildId, payload) =>
  api(`/api/guilds/${guildId}/roles`, { method: 'POST', body: payload });
export const patchRole = (guildId, roleId, payload) =>
  api(`/api/guilds/${guildId}/roles/${roleId}`, { method: 'PATCH', body: payload });
export const deleteRole = (guildId, roleId) =>
  api(`/api/guilds/${guildId}/roles/${roleId}`, { method: 'DELETE' });
export const addMemberRole = (guildId, userId, roleId) =>
  api(`/api/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'PUT' });
export const removeMemberRole = (guildId, userId, roleId) =>
  api(`/api/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'DELETE' });

export const fetchMembers = (guildId) => api(`/api/guilds/${guildId}/members?limit=100`);
export const patchMember = (guildId, userId, payload) =>
  api(`/api/guilds/${guildId}/members/${userId}`, { method: 'PATCH', body: payload });
export const kickMember = (guildId, userId, reason) =>
  api(`/api/guilds/${guildId}/members/${userId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, {
    method: 'DELETE',
  });
export const fetchBans = (guildId) => api(`/api/guilds/${guildId}/bans`);
export const banMember = (guildId, userId, payload = {}) =>
  api(`/api/guilds/${guildId}/bans/${userId}`, { method: 'PUT', body: payload });
export const unbanMember = (guildId, userId) =>
  api(`/api/guilds/${guildId}/bans/${userId}`, { method: 'DELETE' });

export const fetchGuildInvites = (guildId) => api(`/api/guilds/${guildId}/invites`);
export const createGuildInvite = (guildId, payload) =>
  api(`/api/guilds/${guildId}/invites`, { method: 'POST', body: payload });
export const deleteInvite = (code) => api(`/api/invites/${encodeURIComponent(code)}`, { method: 'DELETE' });

export const fetchAuditLogs = (guildId, params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  const s = qs.toString();
  return api(`/api/guilds/${guildId}/audit-logs${s ? `?${s}` : ''}`);
};

export const fetchGuildEmojis = (guildId) => api(`/api/guilds/${guildId}/emojis`);
export const uploadGuildEmoji = (guildId, name, file) => {
  const form = new FormData();
  form.append('name', name);
  form.append('file', file);
  return api(`/api/guilds/${guildId}/emojis`, { method: 'POST', body: form });
};
export const deleteGuildEmoji = (guildId, emojiId) =>
  api(`/api/guilds/${guildId}/emojis/${emojiId}`, { method: 'DELETE' });

export const fetchBuiltinStickers = () => api('/api/stickers/builtin');
export const fetchGuildStickers = (guildId) => api(`/api/guilds/${guildId}/stickers`);
export const uploadGuildSticker = (guildId, name, description, file) => {
  const form = new FormData();
  form.append('name', name);
  if (description) form.append('description', description);
  form.append('file', file);
  return api(`/api/guilds/${guildId}/stickers`, { method: 'POST', body: form });
};
export const deleteGuildSticker = (guildId, stickerId) =>
  api(`/api/guilds/${guildId}/stickers/${stickerId}`, { method: 'DELETE' });

export const fetchSoundboard = (guildId) => api(`/api/guilds/${guildId}/soundboard`);
export const uploadSound = (guildId, name, volume, file) => {
  const form = new FormData();
  form.append('name', name);
  form.append('volume', String(volume ?? 100));
  form.append('file', file);
  return api(`/api/guilds/${guildId}/soundboard`, { method: 'POST', body: form });
};
export const patchSound = (guildId, soundId, payload) =>
  api(`/api/guilds/${guildId}/soundboard/${soundId}`, { method: 'PATCH', body: payload });
export const deleteSound = (guildId, soundId) =>
  api(`/api/guilds/${guildId}/soundboard/${soundId}`, { method: 'DELETE' });

export const fetchBoosts = (guildId) => api(`/api/guilds/${guildId}/boosts`);
export const addBoost = (guildId) => api(`/api/guilds/${guildId}/boosts`, { method: 'POST', body: {} });
export const removeBoost = (guildId) => api(`/api/guilds/${guildId}/boosts`, { method: 'DELETE' });
export const fetchInsights = (guildId) => api(`/api/guilds/${guildId}/insights`);

export const fetchOnboarding = (guildId) => api(`/api/guilds/${guildId}/onboarding`);
export const patchOnboarding = (guildId, payload) =>
  api(`/api/guilds/${guildId}/onboarding`, { method: 'PATCH', body: payload });
export const fetchCommunityDefaults = (guildId) => api(`/api/guilds/${guildId}/community-defaults`);
export const applyCommunityDefaults = (guildId, payload) =>
  api(`/api/guilds/${guildId}/community-defaults`, { method: 'POST', body: payload });
export const fetchRules = (guildId) => api(`/api/guilds/${guildId}/rules`);
export const acceptRules = (guildId) => api(`/api/guilds/${guildId}/rules/accept`, { method: 'POST', body: {} });

export const fetchTemplates = (guildId) => api(`/api/guilds/${guildId}/templates`);
export const createTemplate = (guildId, payload) =>
  api(`/api/guilds/${guildId}/templates`, { method: 'POST', body: payload });
export const deleteTemplate = (code) => api(`/api/templates/${encodeURIComponent(code)}`, { method: 'DELETE' });
export const fetchTemplate = (code) => api(`/api/templates/${encodeURIComponent(code)}`, { token: '' });
export const applyTemplate = (code, name) =>
  api(`/api/templates/${encodeURIComponent(code)}`, { method: 'POST', body: name ? { name } : {}, });

// ---------------------------------------------------------------------------
// Channels, overwrites, reorder, threads
// ---------------------------------------------------------------------------

export const createGuildChannel = (guildId, payload) =>
  api(`/api/guilds/${guildId}/channels`, { method: 'POST', body: payload });
export const patchChannel = (channelId, payload) =>
  api(`/api/channels/${channelId}`, { method: 'PATCH', body: payload });
export const removeChannel = (channelId) => api(`/api/channels/${channelId}`, { method: 'DELETE' });
export const reorderChannels = (guildId, channels) =>
  api(`/api/guilds/${guildId}/channels/reorder`, { method: 'PATCH', body: { channels } });
export const fetchOverwrites = (channelId) => api(`/api/channels/${channelId}/overwrites`);
export const putOverwrite = (channelId, targetId, payload) =>
  api(`/api/channels/${channelId}/overwrites/${targetId}`, { method: 'PUT', body: payload });
export const deleteOverwrite = (channelId, targetId, type) =>
  api(`/api/channels/${channelId}/overwrites/${targetId}?type=${type}`, { method: 'DELETE' });

export const createThread = (channelId, payload) =>
  api(`/api/channels/${channelId}/threads`, { method: 'POST', body: payload });
export const fetchChannelThreads = (channelId, params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && qs.set(k, String(v)));
  const s = qs.toString();
  return api(`/api/channels/${channelId}/threads${s ? `?${s}` : ''}`);
};
export const fetchGuildThreads = (guildId, params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && qs.set(k, String(v)));
  const s = qs.toString();
  return api(`/api/guilds/${guildId}/threads${s ? `?${s}` : ''}`);
};
export const patchThread = (channelId, threadId, payload) =>
  api(`/api/channels/${channelId}/threads/${threadId}`, { method: 'PATCH', body: payload });
export const fetchThreadMembers = (channelId, threadId) =>
  api(`/api/channels/${channelId}/threads/${threadId}/members`);
export const joinThread = (channelId, threadId, userId) =>
  userId
    ? api(`/api/channels/${channelId}/threads/${threadId}/members/${userId}`, { method: 'PUT', body: {} })
    : api(`/api/channels/${channelId}/threads/${threadId}/members`, { method: 'POST', body: {} });
export const leaveThread = (channelId, threadId, userId) =>
  api(`/api/channels/${channelId}/threads/${threadId}/members/${userId}`, { method: 'DELETE' });

export const sendMessageFull = (channelId, payload) =>
  api(`/api/channels/${channelId}/messages`, { method: 'POST', body: payload });

// ---------------------------------------------------------------------------
// Search, polls, forwarding, events, commands, bookmarks
// ---------------------------------------------------------------------------

export const searchGuild = (guildId, params) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  return api(`/api/guilds/${guildId}/search?${qs.toString()}`);
};
export const searchChannel = (channelId, params) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  return api(`/api/channels/${channelId}/search?${qs.toString()}`);
};
export const searchAll = (params) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  return api(`/api/users/@me/search?${qs.toString()}`);
};

export const forwardMessage = (messageId, targetChannelId) =>
  api(`/api/messages/${messageId}/forward`, { method: 'POST', body: { targetChannelId } });

export const createPoll = (channelId, payload) =>
  api(`/api/channels/${channelId}/polls`, { method: 'POST', body: payload });
export const fetchPoll = (pollId) => api(`/api/polls/${pollId}`);
export const votePoll = (pollId, payload) =>
  api(`/api/polls/${pollId}/votes`, { method: 'PUT', body: payload });
export const retractPollVote = (pollId) => api(`/api/polls/${pollId}/votes`, { method: 'DELETE' });
export const closePoll = (pollId) => api(`/api/polls/${pollId}/close`, { method: 'POST', body: {} });

export const fetchEvents = (guildId, params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  const s = qs.toString();
  return api(`/api/guilds/${guildId}/events${s ? `?${s}` : ''}`);
};
export const createEvent = (guildId, payload) =>
  api(`/api/guilds/${guildId}/events`, { method: 'POST', body: payload });
export const patchEvent = (guildId, eventId, payload) =>
  api(`/api/guilds/${guildId}/events/${eventId}`, { method: 'PATCH', body: payload });
export const deleteEvent = (guildId, eventId) =>
  api(`/api/guilds/${guildId}/events/${eventId}`, { method: 'DELETE' });
export const rsvpEvent = (guildId, eventId, status = 'interested') =>
  api(`/api/guilds/${guildId}/events/${eventId}/interested`, { method: 'PUT', body: { status } });
export const unrsvpEvent = (guildId, eventId) =>
  api(`/api/guilds/${guildId}/events/${eventId}/interested`, { method: 'DELETE' });
export const fetchEventInterested = (guildId, eventId) =>
  api(`/api/guilds/${guildId}/events/${eventId}/interested`);

export const fetchCommands = () => api('/api/commands');

// ---------------------------------------------------------------------------
// User account, privacy, connections, apps (phase 3)
// ---------------------------------------------------------------------------

export const changePassword = (currentPassword, newPassword) =>
  api('/api/users/@me/password', { method: 'POST', body: { currentPassword, newPassword } });
export const fetch2fa = () => api('/api/users/@me/2fa');
export const setup2fa = () => api('/api/users/@me/2fa/setup', { method: 'POST', body: {} });
export const enable2fa = (code) => api('/api/users/@me/2fa/enable', { method: 'POST', body: { code } });
export const disable2fa = (payload) => api('/api/users/@me/2fa/disable', { method: 'POST', body: payload });
export const regenerateBackupCodes = (payload) =>
  api('/api/users/@me/2fa/backup-codes', { method: 'POST', body: payload });
export const fetchPasskeys = () => api('/api/users/@me/passkeys');
export const passkeyRegistrationOptions = () => api('/api/users/@me/passkeys/options', { method: 'POST', body: {} });
export const registerPasskey = (payload) => api('/api/users/@me/passkeys', { method: 'POST', body: payload });
export const deletePasskey = (id) => api(`/api/users/@me/passkeys/${id}`, { method: 'DELETE' });
export const fetchSessions = () => api('/api/users/@me/sessions');
export const revokeSession = (id) => api(`/api/users/@me/sessions/${id}`, { method: 'DELETE' });
export const revokeOtherSessions = () => api('/api/users/@me/sessions?includeCurrent=true', { method: 'DELETE' });
export const exportAccount = () => api('/api/users/@me/export');
export const disableAccount = (password) => api('/api/users/@me/disable', { method: 'POST', body: { password } });
export const deleteAccount = (password) => api('/api/users/@me', { method: 'DELETE', body: { password } });
export const requestPasswordReset = (email) =>
  api('/api/auth/password-reset/request', { method: 'POST', body: { email }, token: '' });
export const confirmPasswordReset = (token, newPassword) =>
  api('/api/auth/password-reset/confirm', { method: 'POST', body: { token, newPassword }, token: '' });
export const requestEmailVerification = () =>
  api('/api/auth/email/verify/request', { method: 'POST', body: {} });
export const resendEmailVerification = () =>
  api('/api/auth/email/verify/resend', { method: 'POST', body: {} });
export const confirmEmailVerification = (token) =>
  api('/api/auth/email/verify/confirm', { method: 'POST', body: { token }, token: '' });
export const googleStatus = () => api('/api/auth/google/status', { token: '' });
export const googleLinkStart = (returnTo = '/') =>
  api('/api/auth/google/link', { method: 'POST', body: { returnTo } });
export const googleUnlink = () => api('/api/auth/google/unlink', { method: 'POST', body: {} });
export const exchangeGoogleTicket = (ticket) =>
  api('/api/auth/google/exchange', { method: 'POST', body: { ticket }, token: '' });
export const passkeyLoginOptions = (username) =>
  api('/api/auth/passkeys/options', { method: 'POST', body: username ? { username } : {}, token: '' });
export const passkeyLogin = (challenge, response) =>
  api('/api/auth/passkeys/login', { method: 'POST', body: { challenge, response }, token: '' });
export const createQrLogin = () => api('/api/auth/qr', { method: 'POST', body: {}, token: '' });
export const pollQrLogin = (id, code) =>
  api(`/api/auth/qr/${encodeURIComponent(id)}?code=${encodeURIComponent(code)}`, { token: '' });
export const approveQrLogin = (id, code) =>
  api(`/api/auth/qr/${encodeURIComponent(id)}/approve`, { method: 'POST', body: { code } });
export const denyQrLogin = (id, code) =>
  api(`/api/auth/qr/${encodeURIComponent(id)}/deny`, { method: 'POST', body: { code } });

export const fetchConnections = () => api('/api/users/@me/connections');
export const addConnection = (payload) => api('/api/users/@me/connections', { method: 'POST', body: payload });
export const patchConnection = (id, payload) =>
  api(`/api/users/@me/connections/${id}`, { method: 'PATCH', body: payload });
export const deleteConnection = (id) => api(`/api/users/@me/connections/${id}`, { method: 'DELETE' });

export const fetchAuthorizedApps = () => api('/api/users/@me/authorized-apps');
export const addAuthorizedApp = (applicationId, scopes) =>
  api('/api/users/@me/authorized-apps', { method: 'POST', body: { applicationId, scopes } });
export const revokeAuthorizedApp = (id) => api(`/api/users/@me/authorized-apps/${id}`, { method: 'DELETE' });
export const revokeAllAuthorizedApps = () => api('/api/users/@me/authorized-apps', { method: 'DELETE' });

// Message requests
export const fetchMessageRequests = () => api('/api/message-requests');
export const acceptMessageRequest = (id) => api(`/api/message-requests/${id}/accept`, { method: 'POST', body: {} });
export const ignoreMessageRequest = (id) => api(`/api/message-requests/${id}/ignore`, { method: 'POST', body: {} });

// Bookmarks
export const fetchBookmarks = () => api('/api/users/@me/bookmarks');
export const bookmarkMessage = (id) => api(`/api/messages/${id}/bookmark`, { method: 'PUT', body: {} });
export const unbookmarkMessage = (id) => api(`/api/messages/${id}/bookmark`, { method: 'DELETE' });
export const fetchGuildTheme = (guildId) => api(`/api/guilds/${guildId}/theme`);

// Profiles, badges, highlights, push
export const fetchUserConnections = (userId) => api(`/api/users/${userId}/connections`);
export const fetchUser = (userId) => api(`/api/users/${encodeURIComponent(userId)}`);
export const fetchBadgeCatalog = () => api('/api/badges', { token: '' });
export const fetchMyBadges = () => api('/api/users/@me/badges');
export const fetchUserBadges = (userId) => api(`/api/users/${userId}/badges`);
export const addMyBadge = (badgeId) => api(`/api/users/@me/badges/${encodeURIComponent(badgeId)}`, { method: 'PUT', body: {} });
export const removeMyBadge = (badgeId) => api(`/api/users/@me/badges/${encodeURIComponent(badgeId)}`, { method: 'DELETE' });
export const fetchGuildMemberProfile = (guildId, userId) =>
  api(`/api/guilds/${guildId}/members/${userId}/profile`);
export const patchGuildMemberProfile = (guildId, userId, payload) =>
  api(`/api/guilds/${guildId}/members/${userId}/profile`, { method: 'PATCH', body: payload });

export const fetchHighlights = () => api('/api/users/@me/highlights');
export const saveHighlights = (words) => api('/api/users/@me/highlights', { method: 'PUT', body: { words } });

export const fetchPushConfig = () => api('/api/push/config', { token: '' });
export const fetchPushSubscriptions = () => api('/api/push/subscriptions');
export const pushSubscribe = (subscription) =>
  api('/api/push/subscribe', { method: 'POST', body: { subscription } });
export const pushUnsubscribe = (endpoint) =>
  api('/api/push/subscribe', { method: 'DELETE', body: { endpoint } });
export const pushTest = () => api('/api/push/test', { method: 'POST', body: {} });

// ---------------------------------------------------------------------------
// Voice moderation, stages, activities, announcements, bookmarks, scheduling
// ---------------------------------------------------------------------------
export const fetchMutual = (userId) => api(`/api/users/${userId}/mutual`);
export const patchVoiceState = (guildId, userId, payload) =>
  api(`/api/guilds/${guildId}/voice-states/${userId}`, { method: 'PATCH', body: payload });
export const disconnectVoiceUser = (guildId, userId) =>
  api(`/api/guilds/${guildId}/voice-states/${userId}`, { method: 'DELETE' });
export const fetchStage = (channelId) => api(`/api/channels/${channelId}/stage`);
export const requestStageSpeak = (channelId) =>
  api(`/api/channels/${channelId}/stage/request`, { method: 'POST', body: {} });
export const cancelStageSpeak = (channelId) =>
  api(`/api/channels/${channelId}/stage/request`, { method: 'DELETE' });
export const approveStageRequest = (channelId, userId, approve = true) =>
  api(`/api/channels/${channelId}/stage/requests/${userId}`, { method: 'PATCH', body: { approve } });
export const promoteStageSpeaker = (channelId, userId) =>
  api(`/api/channels/${channelId}/stage/speakers/${userId}`, { method: 'POST', body: {} });
export const demoteStageSpeaker = (channelId, userId) =>
  api(`/api/channels/${channelId}/stage/speakers/${userId}`, { method: 'DELETE' });
export const fetchActivity = (channelId) => api(`/api/channels/${channelId}/activity`);

export const fetchFollowers = (channelId) => api(`/api/channels/${channelId}/followers`);
export const followAnnouncement = (guildId, channelId, targetChannelId) =>
  api(`/api/guilds/${guildId}/follow/${channelId}`, { method: 'POST', body: { targetChannelId } });
export const unfollowAnnouncement = (guildId, channelId, targetChannelId) =>
  api(`/api/guilds/${guildId}/follow/${channelId}`, { method: 'DELETE', body: { targetChannelId } });
export const deleteFollower = (channelId, followerId) =>
  api(`/api/channels/${channelId}/followers/${followerId}`, { method: 'DELETE' });
export const crosspostMessage = (channelId, messageId) =>
  api(`/api/channels/${channelId}/messages/${messageId}/crosspost`, { method: 'POST', body: {} });

export const bookmarkMessageWithReminder = (id, reminderAt) =>
  api(`/api/messages/${id}/bookmark`, { method: 'PUT', body: reminderAt ? { reminderAt } : {} });
export const fetchReminders = () => api('/api/users/@me/reminders');
export const completeReminder = (messageId) =>
  api(`/api/users/@me/reminders/${messageId}/done`, { method: 'POST', body: {} });
export const deleteReminder = (messageId) =>
  api(`/api/users/@me/reminders/${messageId}`, { method: 'DELETE' });

export const fetchScheduledMessages = (status = 'PENDING') =>
  api(`/api/users/@me/scheduled-messages?status=${encodeURIComponent(status)}`);
export const createScheduledMessage = (channelId, payload) =>
  api(`/api/channels/${channelId}/scheduled-messages`, { method: 'POST', body: payload });
export const cancelScheduledMessage = (id) =>
  api(`/api/scheduled-messages/${id}`, { method: 'DELETE' });

export const sendFriendRequestWithNote = (username, note) =>
  api('/api/friends/requests', { method: 'POST', body: { username, ...(note ? { note } : {}) } });

export const fetchForumTags = (channelId) => api(`/api/channels/${channelId}/tags`);
export const createForumTag = (channelId, payload) =>
  api(`/api/channels/${channelId}/tags`, { method: 'POST', body: payload });
export const deleteForumTag = (channelId, tagId) =>
  api(`/api/channels/${channelId}/tags/${tagId}`, { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Discovery, vanity, templates
// ---------------------------------------------------------------------------

export const searchDiscovery = (params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  const s = qs.toString();
  return api(`/api/discovery/guilds${s ? `?${s}` : ''}`, { token: '' });
};
export const fetchDiscoveryGuild = (id) => api(`/api/discovery/guilds/${encodeURIComponent(id)}`, { token: '' });
export const fetchVanity = (code) => api(`/api/vanity/${encodeURIComponent(code)}`, { token: '' });
export const joinDiscoveredGuild = (id) =>
  api(`/api/discovery/guilds/${encodeURIComponent(id)}/join`, { method: 'POST', body: {} });

// ---------------------------------------------------------------------------
// Welcome screen, rules
// ---------------------------------------------------------------------------

export const fetchWelcomeScreen = (guildId) => api(`/api/guilds/${guildId}/welcome-screen`);

// ---------------------------------------------------------------------------
// AutoMod
// ---------------------------------------------------------------------------

export const fetchAutomodConfig = (guildId) => api(`/api/guilds/${guildId}/automod/config`);
export const fetchAutomodRules = (guildId) => api(`/api/guilds/${guildId}/automod/rules`);
export const createAutomodRule = (guildId, payload) =>
  api(`/api/guilds/${guildId}/automod/rules`, { method: 'POST', body: payload });
export const patchAutomodRule = (guildId, ruleId, payload) =>
  api(`/api/guilds/${guildId}/automod/rules/${ruleId}`, { method: 'PATCH', body: payload });
export const deleteAutomodRule = (guildId, ruleId) =>
  api(`/api/guilds/${guildId}/automod/rules/${ruleId}`, { method: 'DELETE' });
export const fetchAutomodAlerts = (guildId, params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && qs.set(k, String(v)));
  const s = qs.toString();
  return api(`/api/guilds/${guildId}/automod/alerts${s ? `?${s}` : ''}`);
};

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export const createReport = (payload) => api('/api/reports', { method: 'POST', body: payload });
export const fetchMyReports = () => api('/api/reports/mine');

// ---------------------------------------------------------------------------
// Apps, installations, webhooks, interactions
// ---------------------------------------------------------------------------

export const fetchAppDirectory = (q, category) => {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  const qs = params.toString();
  return api(`/api/apps${qs ? `?${qs}` : ''}`, { token: '' });
};
export const createApp = (payload) => api('/api/apps', { method: 'POST', body: payload });
export const fetchMyApps = () => api('/api/apps/@me');
export const fetchGuildApps = (guildId) => api(`/api/guilds/${guildId}/apps`);
export const installApp = (appId, guildId) =>
  api(`/api/apps/${appId}/install`, { method: 'POST', body: { guildId } });
export const uninstallApp = (appId, guildId) =>
  api(`/api/apps/${appId}/install/${guildId}`, { method: 'DELETE' });
export const fetchAppCommands = (appId, guildId) =>
  api(`/api/apps/${appId}/commands${guildId ? `?guildId=${encodeURIComponent(guildId)}` : ''}`, { token: '' });
export const fetchGuildWebhooks = (guildId) => api(`/api/guilds/${guildId}/webhooks`);
export const fetchChannelWebhooks = (channelId) => api(`/api/channels/${channelId}/webhooks`);
export const createWebhook = (channelId, payload) =>
  api(`/api/channels/${channelId}/webhooks`, { method: 'POST', body: payload });
export const patchWebhook = (id, payload) => api(`/api/webhooks/${id}`, { method: 'PATCH', body: payload });
export const deleteWebhook = (id) => api(`/api/webhooks/${id}`, { method: 'DELETE' });
export const invokeInteraction = (payload) => api('/api/interactions', { method: 'POST', body: payload });
export const interactionCallback = (id, token, payload) =>
  api(`/api/interactions/${id}/${encodeURIComponent(token)}/callback`, { method: 'POST', body: payload, token: '' });
// Clicking a message component (button / select). The token is never returned;
// the bot's UPDATE_MESSAGE response arrives over the gateway as MESSAGE_UPDATE.
export const invokeComponent = (payload) =>
  api('/api/interactions/components', { method: 'POST', body: payload });

// ---------------------------------------------------------------------------
// Attachment metadata
// ---------------------------------------------------------------------------

export const fetchLinkPreview = (url) => api(`/api/link-preview?url=${encodeURIComponent(url)}`);

export const patchAttachmentMeta = (messageId, attachmentId, payload) =>
  api(`/api/messages/${messageId}/attachments/${attachmentId}`, { method: 'PATCH', body: payload });
