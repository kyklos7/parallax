import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { db } from './db.js';
import { UPLOAD_DIR, ROOT_DIR } from './config.js';
import authRoutes from './routes/auth.js';
import googleRoutes from './routes/google.js';
import qaRoutes from './routes/qa.js';
import socialRoutes from './routes/social.js';
import guildRoutes from './routes/guilds.js';
import channelRoutes from './routes/channels.js';
import messageRoutes from './routes/messages.js';
import uploadRoutes from './routes/uploads.js';
import notificationRoutes from './routes/notifications.js';
import threadRoutes from './routes/threads.js';
import searchRoutes from './routes/search.js';
import eventRoutes from './routes/events.js';
import automodRoutes from './routes/automod.js';
import appRoutes from './routes/apps.js';
import webhookRoutes from './routes/webhooks.js';
import guildmetaRoutes from './routes/guildmeta.js';
import accountRoutes from './routes/account.js';
import voiceRoutes from './routes/voice.js';
import announcementRoutes from './routes/announcements.js';
import scheduleRoutes from './routes/schedule.js';
import linkPreviewRoutes from './routes/linkpreview.js';
import gifRoutes from './routes/gifs.js';
import { runSchedulerTick } from './scheduler.js';
import messagingRoutes from './routes/messaging.js';
import pushRoutes from './routes/push.js';
import serverExtrasRoutes from './routes/serverextras.js';
import { authRateLimit } from './ratelimit.js';
import { STATIC_TYPES } from './storage.js';
import { materializeRecurringEvents } from './recurrence.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);
app.use(express.json({ limit: '2mb' }));

const LOCALHOST_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function originAllowed(origin) {
  if (!origin) return false;
  return origin === 'https://parallax.kyklos.dev' || LOCALHOST_RE.test(origin);
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (originAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.status(originAllowed(origin) || !origin ? 204 : 403).end();
    return;
  }
  next();
});

// health + root
app.use(authRateLimit);
app.get('/api/health', (req, res) => {
  let dbOk = false;
  try {
    db.prepare('SELECT 1 AS ok').get();
    dbOk = true;
  } catch {
    dbOk = false;
  }
  res.json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'parallax',
    version: '0.2.0',
    time: Date.now(),
    uptime: Math.round(process.uptime()),
    db: dbOk,
    users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
    guilds: db.prepare('SELECT COUNT(*) AS n FROM guilds').get().n,
    messages: db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,
  });
});

app.get('/', (req, res) => {
  res.json({ service: 'Parallax API', health: '/api/health', websocket: '/ws?token=JWT' });
});

// static uploads
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    fallthrough: true,
    index: false,
    setHeaders: (res, filePath) => {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = path.extname(filePath || '').toLowerCase();
      const safe = STATIC_TYPES[ext] || null;
      if (!safe) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', 'attachment');
      } else {
        res.setHeader('Content-Type', safe);
        if (!/^(image|audio|video)\//.test(safe)) res.setHeader('Content-Disposition', 'attachment');
      }
    },
  })
);

// built-in sticker art (static SVGs shipped with the web build)
const stickerDirs = [
  process.env.PARALLAX_STICKER_DIR,
  path.join(ROOT_DIR, 'docs', 'stickers'),
  path.join(ROOT_DIR, 'web', 'public', 'stickers'),
].filter(Boolean);
for (const dir of stickerDirs) {
  if (fs.existsSync(dir)) {
    app.use(
      '/stickers',
      express.static(dir, {
        fallthrough: true,
        index: false,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Type', 'image/svg+xml');
        },
      })
    );
    break;
  }
}

app.use(authRoutes);
app.use(googleRoutes);
app.use(qaRoutes);
app.use(socialRoutes);
app.use(guildRoutes);
app.use(channelRoutes);
app.use(messageRoutes);
app.use(uploadRoutes);
app.use(notificationRoutes);
app.use(threadRoutes);
app.use(searchRoutes);
app.use(eventRoutes);
app.use(automodRoutes);
app.use(appRoutes);
app.use(webhookRoutes);
app.use(guildmetaRoutes);
app.use(accountRoutes);
app.use(voiceRoutes);
app.use(announcementRoutes);
app.use(scheduleRoutes);
app.use(linkPreviewRoutes);
app.use(gifRoutes);
app.use(messagingRoutes);
app.use(pushRoutes);
app.use(serverExtrasRoutes);

// scheduled message + reminder dispatch (every 5s)
const schedulerTimer = setInterval(() => runSchedulerTick(), 5000);
if (schedulerTimer.unref) schedulerTimer.unref();
setTimeout(() => runSchedulerTick(), 1200).unref?.();

// recurring event materialization (lazy on reads, plus periodic)
const materializeTimer = setInterval(() => {
  try {
    materializeRecurringEvents();
  } catch (err) {
    console.error('[parallax] recurrence tick failed:', err.message);
  }
}, 60000);
if (materializeTimer.unref) materializeTimer.unref();
setTimeout(() => {
  try {
    materializeRecurringEvents();
  } catch {
    /* ignore */
  }
}, 1500).unref?.();

app.use((req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }
  if (err && (err.name === 'MulterError' || String(err.code || '').startsWith('LIMIT_'))) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'File too large' : err.message || 'Upload failed' });
    return;
  }
  const status = Number(err && err.status) || 500;
  if (status >= 500) console.error('[parallax] error:', err);
  const body = { error: status >= 500 ? 'Internal Server Error' : err.message || 'Request failed' };
  if (err && err.code && typeof err.code === 'string') body.code = err.code;
  res.status(status).json(body);
});

export default app;
