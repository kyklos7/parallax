import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { DATA_DIR } from './config.js';
import { db } from './db.js';
import { snowflake, httpError } from './util.js';

let vapid = null;

function loadVapid() {
  if (vapid) return vapid;
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    const file = path.join(DATA_DIR, 'vapid.json');
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      publicKey = saved.publicKey;
      privateKey = saved.privateKey;
    } catch {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey;
      privateKey = keys.privateKey;
      try {
        fs.writeFileSync(file, JSON.stringify({ publicKey, privateKey }), { mode: 0o600 });
      } catch {
        /* ignore */
      }
    }
  }
  vapid = {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@parallax.kyklos.dev',
  };
  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  } catch (err) {
    console.error('[parallax] web-push init failed:', err.message);
  }
  return vapid;
}

export function vapidPublicKey() {
  return loadVapid().publicKey;
}

export function pushEnabled() {
  return process.env.PUSH_DISABLED !== '1' && !!vapidPublicKey();
}

export function subscriptionPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    endpoint: row.endpoint,
    userAgent: row.user_agent || null,
    createdAt: row.created_at,
  };
}

export function saveSubscription(userId, body) {
  const sub = body && body.subscription ? body.subscription : body || {};
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const keys = sub.keys || {};
  const p256dh = keys.p256dh || body.p256dh;
  const auth = keys.auth || body.auth;
  if (!endpoint || !p256dh || !auth) throw httpError(400, 'endpoint, p256dh and auth are required');
  if (endpoint.length > 1000) throw httpError(400, 'endpoint too long');
  const existing = db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').get(endpoint);
  if (existing) {
    db.prepare('UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ? WHERE id = ?').run(
      userId,
      String(p256dh).slice(0, 200),
      String(auth).slice(0, 200),
      String(body.userAgent || '').slice(0, 300) || null,
      existing.id
    );
    return db.prepare('SELECT * FROM push_subscriptions WHERE id = ?').get(existing.id);
  }
  const id = snowflake();
  db.prepare(
    'INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    userId,
    endpoint,
    String(p256dh).slice(0, 200),
    String(auth).slice(0, 200),
    String(body.userAgent || '').slice(0, 300) || null,
    Date.now()
  );
  return db.prepare('SELECT * FROM push_subscriptions WHERE id = ?').get(id);
}

/** Fire-and-forget Web Push to all subscriptions of a user. Prunes 404/410 endpoints. */
export function sendPushToUser(userId, payload) {
  if (!pushEnabled()) return 0;
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId);
  if (!subs.length) return 0;
  const body = JSON.stringify(payload || {});
  for (const sub of subs) {
    const subscription = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    };
    webpush
      .sendNotification(subscription, body, { TTL: 300, urgency: 'normal' })
      .catch((err) => {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        }
      });
  }
  return subs.length;
}
