import express from 'express';
import { authRequired } from '../auth.js';

const router = express.Router();

// GIF provider config: the KLIPY app key is a client-side app key by design; the
// frontend calls api.klipy.com directly. No server-side proxying or search.
router.get('/api/gifs/config', authRequired, (req, res) => {
  res.json({ provider: 'klipy', appKey: process.env.KLIPY_APP_KEY || null });
});

export default router;
