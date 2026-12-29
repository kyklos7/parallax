/**
 * Local multi-account switcher store.
 * Holds one entry per account signed in on this device (id, username, avatar, token).
 * Tokens stay in localStorage under the Parallax prefix, like the active session.
 */
import { storageJson, storageSetJson } from './storage.js';

const KEY = 'accounts';

export function listAccounts() {
  const list = storageJson(KEY, []);
  return Array.isArray(list) ? list.filter((a) => a && a.id && a.token) : [];
}

export function saveAccount(account, token) {
  if (!account || !account.id || !token) return listAccounts();
  const list = listAccounts();
  const entry = {
    id: account.id,
    username: account.username || '',
    displayName: account.displayName || account.username || '',
    avatar: account.avatar ?? null,
    token,
    addedAt: Date.now(),
  };
  const next = [entry, ...list.filter((a) => a.id !== entry.id)];
  storageSetJson(KEY, next);
  return next;
}

export function removeAccount(id) {
  const next = listAccounts().filter((a) => a.id !== id);
  storageSetJson(KEY, next);
  return next;
}

export function touchAccountToken(id, token) {
  if (!id || !token) return;
  const list = listAccounts();
  let changed = false;
  const next = list.map((a) => {
    if (a.id !== id) return a;
    changed = true;
    return { ...a, token };
  });
  if (changed) storageSetJson(KEY, next);
}

export function getAccount(id) {
  return listAccounts().find((a) => a.id === id) || null;
}
