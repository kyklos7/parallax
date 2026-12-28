import express from 'express';
import { db } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import {
  clearInboxMentions,
  getHighlights,
  getInbox,
  getNotificationSettings,
  setHighlights,
  setNotificationSetting,
} from '../notify.js';

const router = express.Router();

router.get('/api/users/@me/notification-settings', authRequired, (req, res) => {
  res.json(getNotificationSettings(req.user.id));
});

router.patch('/api/users/@me/notification-settings', authRequired, (req, res) => {
  const body = req.body || {};
  const setting = setNotificationSetting(req.user.id, body);
  res.json(setting);
});

router.get('/api/users/@me/highlights', authRequired, (req, res) => {
  res.json({ words: getHighlights(req.user.id) });
});

router.put('/api/users/@me/highlights', authRequired, (req, res) => {
  const words = setHighlights(req.user.id, (req.body || {}).words);
  res.json({ words });
});

router.post('/api/users/@me/highlights', authRequired, (req, res) => {
  const word = String((req.body || {}).word || '').trim();
  if (!word) throw httpError(400, 'word is required');
  const words = setHighlights(req.user.id, [...getHighlights(req.user.id), word]);
  res.json({ words });
});

router.get('/api/users/@me/inbox', authRequired, (req, res) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));
  res.json(getInbox(req.user.id, limit));
});

router.post('/api/users/@me/inbox/read', authRequired, (req, res) => {
  const channelId = typeof (req.body || {}).channelId === 'string' ? req.body.channelId : null;
  if (channelId) {
    clearInboxMentions(req.user.id, channelId);
    db.prepare(
      'UPDATE read_states SET mention_count = 0 WHERE user_id = ? AND channel_id = ?'
    ).run(req.user.id, channelId);
  } else {
    clearInboxMentions(req.user.id, null);
    db.prepare('UPDATE read_states SET mention_count = 0 WHERE user_id = ?').run(req.user.id);
    db.prepare('UPDATE user_notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  }
  res.status(204).end();
});

export default router;
