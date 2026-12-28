import { fetchPushConfig, pushSubscribe, pushUnsubscribe } from '../api.js';
import { storageGet, storageSet } from './storage.js';

export function desktopSupported() {
  return typeof window !== 'undefined' && typeof window.Notification === 'function';
}

export function desktopPermission() {
  if (!desktopSupported()) return 'unsupported';
  return window.Notification.permission;
}

export async function requestDesktopPermission() {
  if (!desktopSupported()) return 'unsupported';
  try {
    if (window.Notification.permission === 'granted') return 'granted';
    return await window.Notification.requestPermission();
  } catch {
    return desktopPermission();
  }
}

export function desktopEnabledPref() {
  return storageGet('desktop_notifications') !== '0';
}

export function setDesktopEnabledPref(enabled) {
  storageSet('desktop_notifications', enabled ? '1' : '0');
}

// Returns true when a desktop notification was handed to the browser.
export async function showDesktopNotification({ title, body, tag, url }) {
  if (!desktopEnabledPref()) return false;
  if (desktopPermission() !== 'granted') return false;
  const options = {
    body: body || '',
    tag: tag || 'parallax',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: url || '/' },
  };
  try {
    const n = new window.Notification(title || 'Parallax', options);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        /* ignore */
      }
      n.close();
      if (url) {
        try {
          window.history.pushState(null, '', url);
          window.dispatchEvent(new PopStateEvent('popstate'));
        } catch {
          /* ignore */
        }
      }
    };
    try {
      setTimeout(() => n.close(), 15000);
    } catch {
      /* ignore */
    }
    return true;
  } catch {
    // Mobile browsers require the service worker for notifications.
    try {
      const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg && reg.showNotification) {
        await reg.showNotification(title || 'Parallax', options);
        return true;
      }
    } catch {
      /* ignore */
    }
    return false;
  }
}

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export async function getPushState() {
  let config = { enabled: false, publicKey: '' };
  try {
    config = (await fetchPushConfig()) || config;
  } catch {
    config = { enabled: false, publicKey: '' };
  }
  let subscription = null;
  if (pushSupported()) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.pushManager) subscription = await reg.pushManager.getSubscription();
    } catch {
      subscription = null;
    }
  }
  return { config, subscription, supported: pushSupported(), permission: desktopPermission() };
}

export async function enablePush() {
  if (!pushSupported()) throw new Error("This browser doesn't support push notifications.");
  const config = await fetchPushConfig();
  if (!config || !config.enabled || !config.publicKey) {
    throw new Error("Push notifications aren't enabled on this server yet.");
  }
  const perm = await requestDesktopPermission();
  if (perm !== 'granted') throw new Error('Allow notifications in your browser settings to turn on push.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.publicKey),
    });
  }
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : { endpoint: sub.endpoint };
  await pushSubscribe(json);
  return sub;
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : { endpoint: sub.endpoint };
  try {
    await pushUnsubscribe(json.endpoint);
  } catch {
    /* server may already have dropped it */
  }
  try {
    await sub.unsubscribe();
  } catch {
    /* ignore */
  }
}
