/**
 * Local preferences/session storage with a one-time migration from the
 * legacy product-name prefix, so signed-in sessions survive the rename.
 */
const PREFIX = 'parallax_';
const LEGACY_PREFIX = 'parallax_';

export function storageGet(key) {
  try {
    let value = localStorage.getItem(PREFIX + key);
    if (value == null) {
      const legacyKey = LEGACY_PREFIX + key;
      const legacy = localStorage.getItem(legacyKey);
      if (legacy != null) {
        value = legacy;
        localStorage.setItem(PREFIX + key, legacy);
        localStorage.removeItem(legacyKey);
      }
    }
    return value;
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
