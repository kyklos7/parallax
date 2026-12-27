import express from 'express';
import { db } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import {
  pushEnabled,
  saveSubscription,
  sendPushToUser,
  subscriptionPublic,
  vapidPublicKey,
} from '../push.js';

const router = express.Router();

router.get('/api/push/config', (req, res) => {
  res.json({ enabled: pushEnabled(), publicKey: vapidPublicKey(), optional: true });
});

router.get('/api/push/subscriptions', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json(rows.map(subscriptionPublic));
});

router.post('/api/push/subscribe', authRequired, (req, res) => {
  const row = saveSubscription(req.user.id, req.body || {});
  res.status(201).json(subscriptionPublic(row));
});

router.delete('/api/push/subscribe', authRequired, (req, res) => {
  const endpoint = String((req.body || {}).endpoint || req.query.endpoint || '');
  if (endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.user.id, endpoint);
  } else {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(req.user.id);
  }
  res.status(204).end();
});

router.delete('/api/push/subscriptions/:id', authRequired, (req, res) => {
  const row = db.prepare('SELECT * FROM push_subscriptions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) throw httpError(404, 'Unknown Subscription');
  db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
  res.status(204).end();
});

router.post('/api/push/test', authRequired, (req, res) => {
  const count = db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').get(req.user.id).n;
  if (!count) throw httpError(400, 'No push subscriptions registered');
  const sent = sendPushToUser(req.user.id, {
    type: 'test',
    title: 'Parallax',
    body: 'Push notifications are working.',
    url: 'https://parallax.kyklos.dev/',
  });
  res.json({ queued: sent, enabled: pushEnabled() });
});

export default router;
