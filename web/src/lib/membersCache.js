import { api } from '../api.js';

// Short-lived cache of guild member id sets so profile popouts can work out
// which servers you share with someone without hammering the members endpoint.
const cache = new Map();
const TTL = 60 * 1000;

export function fetchGuildMemberIds(guildId) {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.ids);
  return api(`/api/guilds/${guildId}/members?limit=1000`).then((list) => {
    const ids = new Set((Array.isArray(list) ? list : []).map((m) => (m && m.user ? m.user.id : m && m.id)).filter(Boolean));
    cache.set(guildId, { at: Date.now(), ids });
    return ids;
  });
}

export function invalidateGuildMembers(guildId) {
  if (guildId) cache.delete(guildId);
  else cache.clear();
}
