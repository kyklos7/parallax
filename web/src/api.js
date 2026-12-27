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
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const auth = token === undefined ? getToken() : token;
  if (auth) headers.Authorization = `Bearer ${auth}`;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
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
    throw new ApiError((data && (data.error || data.message)) || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const apiHealth = () => api('/api/health', { token: '' });

export const registerUser = (payload) => api('/api/auth/register', { method: 'POST', body: payload, token: '' });
export const loginUser = (payload) => api('/api/auth/login', { method: 'POST', body: payload, token: '' });
export const fetchMe = () => api('/api/users/@me');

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
