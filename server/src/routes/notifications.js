import express from 'express';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import {
  getHighlights,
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

export default router;
