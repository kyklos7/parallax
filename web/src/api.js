import { storageGet, storageSet, storageRemove } from './lib/storage.js';

export const API_BASE = (import.meta.env.VITE_API_URL || 'https://parallax-api.kyklos.dev').replace(/\/+$/, '');

export function wsUrl(token) {
  const base = API_BASE.replace(/^http/, 'ws');
  return `${base}/ws?token=${encodeURIComponent(token)}`;
}

export function getToken() {
  return storageGet('token') || '';
}

export function setToken(token) {
  if (token) storageSet('token', token);
  else storageRemove('token');
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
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
    throw new ApiError((data && (data.error || data.message)) || `Request failed (${res.status})`, res.status);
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

export const createInvite = (guildId, channelId) =>
  api(`/api/guilds/${guildId}/invites`, { method: 'POST', body: { channelId } });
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
  if (/^https?:\/\//i.test(url)) return url;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}
export const sendMessage = (channelId, content, nonce, replyTo) =>
  api(`/api/channels/${channelId}/messages`, {
    method: 'POST',
    body: { content, nonce, ...(replyTo ? { replyTo } : {}) },
  });

export const addReaction = (messageId, emoji) =>
  api(`/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`, { method: 'PUT', body: {} });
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
