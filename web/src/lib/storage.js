/**
 * Local preferences/session storage under the Parallax key prefix.
 */
const PREFIX = 'parallax_';

export function storageGet(key) {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(PREFIX + key, String(value));
  } catch {
    /* storage unavailable */
  }
}

export function storageRemove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* storage unavailable */
  }
}

export function sessionGet(key) {
  try {
    return sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function sessionSet(key, value) {
  try {
    sessionStorage.setItem(PREFIX + key, String(value));
  } catch {
    /* storage unavailable */
  }
}

export function sessionRemove(key) {
  try {
    sessionStorage.removeItem(PREFIX + key);
  } catch {
    /* storage unavailable */
  }
}

export function storageJson(key, fallback) {
  const raw = storageGet(key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function storageSetJson(key, value) {
  storageSet(key, JSON.stringify(value));
}

/**
 * Stable, random, client-asserted device id (BJ). Sent as X-Device-Id so
 * moderation on the server can follow a device to associated accounts.
 */
export function getDeviceId() {
  let id = storageGet('device_id');
  if (!id) {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        id = crypto.randomUUID();
      }
    } catch {
      id = null;
    }
    if (!id) {
      id = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    }
    storageSet('device_id', id);
  }
  return id;
}
