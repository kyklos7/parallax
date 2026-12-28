import { fetchAppDirectory } from '../api.js';

// Message components only carry `custom_id`; the interaction endpoint needs the
// application id. Bot messages are authored by the bot's user, so map
// botUserId -> applicationId from the public app directory (cached, refreshed on miss).
let map = null;
let loading = null;

function build(list) {
  const out = {};
  for (const app of list || []) {
    if (!app || !app.userId) continue;
    out[app.userId] = app.applicationId || app.id;
  }
  return out;
}

function load(force) {
  if (!force && map) return Promise.resolve(map);
  if (loading && !force) return loading;
  loading = fetchAppDirectory('')
    .then((list) => {
      map = build(list);
      return map;
    })
    .catch(() => null)
    .finally(() => {
      loading = null;
    });
  return loading;
}

export async function resolveApplicationId(botUserId) {
  if (!botUserId) return null;
  let found = await load(false);
  if (found && found[botUserId]) return found[botUserId];
  found = await load(true);
  return (found && found[botUserId]) || null;
}

export function clearBotCache() {
  map = null;
}
