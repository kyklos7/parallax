// Canonical API host is parallax-api.kyklos.dev. The legacy parallax.kyklos.dev
// deploy keeps talking to parallax-api until the infra rename lands.
function defaultApiBase() {
  if (typeof window !== 'undefined' && window.location.hostname === 'parallax.kyklos.dev') {
    return 'https://parallax-api.kyklos.dev';
  }
  return 'https://parallax-api.kyklos.dev';
}

export const API_BASE = (import.meta.env.VITE_API_URL || defaultApiBase()).replace(/\/+$/, '');

export function wsUrl(token) {
  const base = API_BASE.replace(/^http/, 'ws');
  return `${base}/ws?token=${encodeURIComponent(token)}`;
}

export function getToken() {
  try {
    return localStorage.getItem('parallax_token') || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem('parallax_token', token);
    else localStorage.removeItem('parallax_token');
  } catch {
    /* storage unavailable */
  }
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
export const sendMessage = (channelId, content, nonce) =>
  api(`/api/channels/${channelId}/messages`, { method: 'POST', body: { content, nonce } });
export const editMessage = (messageId, content) =>
  api(`/api/messages/${messageId}`, { method: 'PATCH', body: { content } });
export const deleteMessage = (messageId) => api(`/api/messages/${messageId}`, { method: 'DELETE' });
