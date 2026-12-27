/** Live connection presence (in-memory). @type {Map<string, {status: string, connections: number}>} */
const presence = new Map();

export const VALID_STATUS = new Set(['online', 'idle', 'dnd', 'invisible']);
export const PUBLIC_STATUS = new Set(['online', 'idle', 'dnd']);

export function getStatus(userId) {
  const p = presence.get(userId);
  return p && p.connections > 0 ? p.status : 'offline';
}

export function visibleStatus(status) {
  if (!status) return 'offline';
  return status === 'invisible' ? 'offline' : status;
}

export function getVisibleStatus(userId) {
  return visibleStatus(getStatus(userId));
}

export function onlineUserIds() {
  return [...presence.entries()]
    .filter(([, p]) => p.connections > 0 && p.status !== 'invisible')
    .map(([id]) => id);
}

export function addConnection(userId, preferredStatus) {
  const prev = presence.get(userId);
  const status =
    prev && prev.connections > 0
      ? prev.status
      : VALID_STATUS.has(preferredStatus)
        ? preferredStatus
        : 'online';
  const wasOnline = prev && prev.connections > 0;
  presence.set(userId, { status, connections: (prev?.connections || 0) + 1 });
  return { status, cameOnline: !wasOnline };
}

export function removeConnection(userId) {
  const cur = presence.get(userId);
  if (!cur) return { wentOffline: false };
  cur.connections = Math.max(0, cur.connections - 1);
  if (cur.connections === 0) {
    presence.set(userId, { status: 'offline', connections: 0 });
    return { wentOffline: true };
  }
  return { wentOffline: false };
}

export function setStatus(userId, status) {
  const cur = presence.get(userId);
  if (cur && cur.connections > 0) cur.status = status;
  else presence.set(userId, { status, connections: 0 });
}
