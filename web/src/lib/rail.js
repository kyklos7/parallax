import { storageGet, storageSetJson } from './storage.js';

export const FOLDER_COLORS = ['#5865f2', '#3ba55c', '#faa81a', '#ed4245', '#eb459e', '#00a8fc', '#9b59b6', '#1abc9c'];

const KEY = 'rail_prefs';

export function emptyRailPrefs() {
  return { folders: [], order: [] };
}

export function loadRailPrefs() {
  try {
    const raw = storageGet(KEY);
    if (!raw) return emptyRailPrefs();
    const parsed = JSON.parse(raw);
    return {
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      order: Array.isArray(parsed.order) ? parsed.order.map(String) : [],
    };
  } catch {
    return emptyRailPrefs();
  }
}

export function saveRailPrefs(prefs) {
  storageSetJson(KEY, { folders: prefs.folders || [], order: prefs.order || [] });
}

export function folderOfGuild(prefs, guildId) {
  return (prefs.folders || []).find((f) => (f.guildIds || []).includes(guildId)) || null;
}

function ensureFolderEntry(order, folderId) {
  const token = `f:${folderId}`;
  if (order.includes(token)) return order;
  return [...order, token];
}

// Drop unknown/stale ids and append guilds that aren't placed yet.
export function normalizeRailPrefs(prefs, guilds) {
  const valid = new Set((guilds || []).map((g) => g.id));
  const taken = new Set();
  const folders = [];
  for (const f of prefs.folders || []) {
    if (!f || !f.id) continue;
    const guildIds = [];
    for (const gid of f.guildIds || []) {
      if (valid.has(gid) && !taken.has(gid)) {
        taken.add(gid);
        guildIds.push(gid);
      }
    }
    if (!guildIds.length) continue;
    folders.push({
      id: String(f.id),
      name: f.name || 'Folder',
      color: f.color || FOLDER_COLORS[0],
      guildIds,
    });
  }
  let order = [];
  const seen = new Set();
  for (const token of prefs.order || []) {
    const t = String(token);
    if (t.startsWith('f:')) {
      const fid = t.slice(2);
      const f = folders.find((x) => x.id === fid);
      if (f && !seen.has(t)) {
        seen.add(t);
        order.push(t);
      }
    } else {
      const gid = t.startsWith('g:') ? t.slice(2) : t;
      if (valid.has(gid) && !taken.has(gid) && !seen.has(gid)) {
        seen.add(gid);
        order.push(gid);
      }
    }
  }
  // Folders that exist but aren't in the order yet.
  for (const f of folders) {
    const token = `f:${f.id}`;
    if (!order.includes(token)) order.push(token);
  }
  // Guilds missing from the order.
  for (const g of guilds || []) {
    if (seen.has(g.id) || taken.has(g.id)) continue;
    seen.add(g.id);
    order.push(g.id);
  }
  // A guild inside a folder must only appear there.
  order = order.filter((t) => !(t.startsWith('g:') && taken.has(t.slice(2))));
  return { folders, order };
}

// Flatten to plain guild ids in visual order (server `guildOrder` shape).
export function flatGuildOrder(prefs) {
  const out = [];
  const seen = new Set();
  for (const token of prefs.order || []) {
    if (token.startsWith('f:')) {
      const f = (prefs.folders || []).find((x) => x.id === token.slice(2));
      if (!f) continue;
      for (const gid of f.guildIds || []) {
        if (!seen.has(gid)) {
          seen.add(gid);
          out.push(gid);
        }
      }
    } else {
      const gid = token.startsWith('g:') ? token.slice(2) : token;
      if (!seen.has(gid)) {
        seen.add(gid);
        out.push(gid);
      }
    }
  }
  return out;
}

export function railPrefsFromServer(serverFolders, serverOrder) {
  const folders = Array.isArray(serverFolders)
    ? serverFolders
        .filter((f) => f && f.id)
        .map((f) => ({
          id: String(f.id),
          name: f.name || 'Folder',
          color: f.color || FOLDER_COLORS[0],
          guildIds: Array.isArray(f.guildIds) ? f.guildIds.map(String) : [],
        }))
    : [];
  const order = [];
  const seenFolders = new Set();
  for (const raw of serverOrder || []) {
    const gid = String(raw);
    const f = folders.find((x) => x.guildIds.includes(gid));
    if (f) {
      if (!seenFolders.has(f.id)) {
        seenFolders.add(f.id);
        order.push(`f:${f.id}`);
      }
    } else {
      order.push(gid);
    }
  }
  for (const f of folders) {
    if (!seenFolders.has(f.id)) order.push(`f:${f.id}`);
  }
  return { folders, order };
}

export function createFolder(prefs, { name, color, guildIds = [] }) {
  const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const folder = { id, name: name || 'Folder', color: color || FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)], guildIds: [] };
  let order = [];
  const moving = new Set(guildIds);
  // Pull each guild out of its current place, inserting the folder where the
  // first member was.
  let inserted = false;
  for (const token of prefs.order || []) {
    if (token.startsWith('f:')) {
      const f = prefs.folders.find((x) => x.id === token.slice(2));
      const remaining = (f ? f.guildIds : []).filter((g) => !moving.has(g));
      const moved = (f ? f.guildIds : []).filter((g) => moving.has(g));
      if (moved.length && !inserted) {
        folder.guildIds.push(...moved);
        inserted = true;
        order.push(`f:${id}`);
      }
      if (remaining.length) {
        if (remaining.length === (f ? f.guildIds.length : 0)) order.push(token);
        else order.push(token); // folder object is rewritten below
      }
    } else {
      const gid = token.startsWith('g:') ? token.slice(2) : token;
      if (moving.has(gid)) {
        if (!inserted) {
          folder.guildIds.push(gid);
          inserted = true;
          order.push(`f:${id}`);
        }
      } else {
        order.push(token);
      }
    }
  }
  for (const gid of guildIds) {
    if (!folder.guildIds.includes(gid)) folder.guildIds.push(gid);
  }
  if (!inserted) order.push(`f:${id}`);
  // Remove moved guilds from any other folder.
  const folders = [];
  for (const f of prefs.folders || []) {
    if (f.id === id) continue;
    const remaining = f.guildIds.filter((g) => !moving.has(g));
    if (!remaining.length) {
      order = order.filter((t) => t !== `f:${f.id}`);
      continue;
    }
    folders.push({ ...f, guildIds: remaining });
  }
  folders.push(folder);
  return normalizeLoose({ folders, order });
}

function normalizeLoose(prefs) {
  // Folders may be empty only if they were just created; keep the shape simple.
  const order = (prefs.order || []).filter((t) => {
    if (!t.startsWith('f:')) return true;
    return prefs.folders.some((f) => f.id === t.slice(2));
  });
  return { folders: prefs.folders, order };
}

export function deleteFolder(prefs, folderId) {
  const f = (prefs.folders || []).find((x) => x.id === folderId);
  if (!f) return prefs;
  const order = [];
  for (const token of prefs.order || []) {
    if (token === `f:${folderId}`) {
      for (const gid of f.guildIds || []) order.push(gid);
    } else {
      order.push(token);
    }
  }
  return normalizeLoose({ folders: prefs.folders.filter((x) => x.id !== folderId), order });
}

export function renameFolder(prefs, folderId, name) {
  return {
    ...prefs,
    folders: prefs.folders.map((f) => (f.id === folderId ? { ...f, name: name || f.name } : f)),
  };
}

export function recolorFolder(prefs, folderId, color) {
  return {
    ...prefs,
    folders: prefs.folders.map((f) => (f.id === folderId ? { ...f, color: color || f.color } : f)),
  };
}

export function removeFromFolder(prefs, guildId, index = null) {
  const f = folderOfGuild(prefs, guildId);
  if (!f) return prefs;
  const remaining = f.guildIds.filter((g) => g !== guildId);
  let order = prefs.order.slice();
  const folderToken = `f:${f.id}`;
  if (!remaining.length) {
    order = order.filter((t) => t !== folderToken);
  }
  const folders = prefs.folders
    .map((x) => (x.id === f.id ? { ...x, guildIds: remaining } : x))
    .filter((x) => x.guildIds.length > 0);
  const pos = order.indexOf(folderToken);
  if (index === null || index < 0) order.push(guildId);
  else order.splice(pos >= 0 ? pos : order.length, 0, guildId);
  return normalizeLoose({ folders, order });
}

export function moveGuildInOrder(prefs, guildId, targetId, position = 'before') {
  const list = prefs.order.slice();
  const fromFolder = folderOfGuild(prefs, guildId);
  const toFolder = folderOfGuild(prefs, targetId);
  if (fromFolder && (fromFolder.id === (toFolder && toFolder.id))) {
    // Same folder: just reorder inside it.
    const folders = prefs.folders.map((f) => {
      if (f.id !== fromFolder.id) return f;
      const ids = f.guildIds.filter((g) => g !== guildId);
      const ti = ids.indexOf(targetId);
      ids.splice(position === 'before' ? ti : ti + 1, 0, guildId);
      return { ...f, guildIds: ids };
    });
    return normalizeLoose({ folders, order: list });
  }
  // Detach the guild first.
  let next = prefs;
  if (fromFolder) next = removeFromFolder(prefs, guildId);
  if (toFolder) {
    // Move into the target's folder next to the target.
    const folders = next.folders.map((f) => {
      if (f.id !== toFolder.id) return f;
      const ids = f.guildIds.filter((g) => g !== guildId);
      const ti = ids.indexOf(targetId);
      ids.splice(position === 'before' ? Math.max(0, ti) : ti + 1, 0, guildId);
      return { ...f, guildIds: ids };
    });
    const order = next.order.filter((t) => t !== guildId);
    return normalizeLoose({ folders, order });
  }
  // Standalone target: reorder at the top level.
  const order = next.order.filter((t) => t !== guildId);
  const ti = order.indexOf(targetId);
  if (ti === -1) order.push(guildId);
  else order.splice(position === 'before' ? ti : ti + 1, 0, guildId);
  return normalizeLoose({ folders: next.folders, order });
}

export function addGuildToFolder(prefs, guildId, folderId) {
  const from = folderOfGuild(prefs, guildId);
  if (from && from.id === folderId) return prefs;
  let next = from ? removeFromFolder(prefs, guildId) : prefs;
  if (!from) next = { ...next, order: next.order.filter((t) => t !== guildId) };
  const folders = next.folders.map((f) => (f.id === folderId ? { ...f, guildIds: [...f.guildIds, guildId] } : f));
  return normalizeLoose({ folders, order: next.order });
}

export function placeGuildAtStart(prefs, guildId) {
  const from = folderOfGuild(prefs, guildId);
  const next = from ? removeFromFolder(prefs, guildId) : prefs;
  const order = [guildId, ...next.order.filter((t) => t !== guildId)];
  return normalizeLoose({ folders: next.folders, order });
}

export function placeGuildAtEnd(prefs, guildId) {
  const from = folderOfGuild(prefs, guildId);
  let next = from ? removeFromFolder(prefs, guildId) : prefs;
  const order = next.order.filter((t) => t !== guildId);
  order.push(guildId);
  return normalizeLoose({ folders: next.folders, order });
}

// Build the visual rail list: standalone guilds + folders in order.
export function buildRailItems(prefs, guilds) {
  const byId = new Map((guilds || []).map((g) => [g.id, g]));
  const items = [];
  const seenFolders = new Set();
  const seenGuilds = new Set();
  for (const token of prefs.order || []) {
    if (token.startsWith('f:')) {
      const fid = token.slice(2);
      if (seenFolders.has(fid)) continue;
      const f = (prefs.folders || []).find((x) => x.id === fid);
      if (!f) continue;
      seenFolders.add(fid);
      const members = (f.guildIds || []).filter((gid) => byId.has(gid)).map((gid) => byId.get(gid));
      if (!members.length) continue;
      items.push({ kind: 'folder', id: f.id, folder: f, guilds: members });
    } else {
      const gid = token.startsWith('g:') ? token.slice(2) : token;
      if (seenGuilds.has(gid)) continue;
      const f = (prefs.folders || []).find((x) => (x.guildIds || []).includes(gid));
      if (f) {
        if (seenFolders.has(f.id)) continue;
        seenFolders.add(f.id);
        const members = f.guildIds.filter((id) => byId.has(id)).map((id) => byId.get(id));
        if (members.length) items.push({ kind: 'folder', id: f.id, folder: f, guilds: members });
        continue;
      }
      const g = byId.get(gid);
      if (!g) continue;
      seenGuilds.add(gid);
      items.push({ kind: 'guild', id: gid, guild: g });
    }
  }
  for (const g of guilds || []) {
    if (seenGuilds.has(g.id)) continue;
    const f = (prefs.folders || []).find((x) => (x.guildIds || []).includes(g.id));
    if (f) {
      if (!seenFolders.has(f.id)) {
        seenFolders.add(f.id);
        const members = f.guildIds.filter((id) => byId.has(id)).map((id) => byId.get(id));
        if (members.length) items.push({ kind: 'folder', id: f.id, folder: f, guilds: members });
      }
      continue;
    }
    seenGuilds.add(g.id);
    items.push({ kind: 'guild', id: g.id, guild: g });
  }
  return items;
}
