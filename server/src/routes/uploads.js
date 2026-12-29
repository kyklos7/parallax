import express from 'express';
import { db, getChannelRow, getGuildRow, writeAudit } from '../db.js';
import crypto from 'node:crypto';
import { authRequired, bearerToken, verifyToken } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { attachmentPublic, emojiPublic, stickerPublic } from '../serialize.js';
import { uploadAny, uploadImage, saveUploadedFile } from '../storage.js';
import { requireChannelAccess, requireGuildMember, requireChannelPerm } from '../helpers.js';
import { PERMS, requireGuildPerm } from '../perms.js';
import { enforceRateLimit } from '../ratelimit.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Uploads -> attachments
// ---------------------------------------------------------------------------

router.post('/api/uploads', authRequired, uploadAny.single('file'), (req, res) => {
  if (enforceRateLimit(req, res, 'upload', 60, 60000)) return;
  if (!req.file) throw httpError(400, 'file is required');
  const channelId = typeof (req.body || {}).channelId === 'string' ? req.body.channelId : null;
  if (channelId) {
    const channel = requireChannelAccess(channelId, req.user.id);
    if (channel.guild_id) requireChannelPerm(channel, req.user.id, PERMS.ATTACH_FILES, 'Missing Permissions');
  }
  const saved = saveUploadedFile(req.file);
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO attachments (id, uploader_id, channel_id, message_id, filename, stored_name, size, content_type, width, height, created_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?)`
  ).run(id, req.user.id, channelId, saved.filename, saved.storedName, saved.size, saved.contentType, now);
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  res.status(201).json(attachmentPublic(row));
});

// ---------------------------------------------------------------------------
// Voice config (STUN default; TURN when env is set)
// ---------------------------------------------------------------------------

router.get('/api/voice/config', (req, res) => {
  const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const turnUrl = process.env.TURN_URL;
  if (turnUrl) {
    const urls = String(turnUrl)
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    const secret = process.env.TURN_SECRET;
    if (secret && urls.length) {
      // coturn REST auth (use-auth-secret): username = "<unix-expiry>:<identity>", credential = base64(HMAC-SHA1(secret, username)).
      let identity = null;
      const tok = bearerToken(req);
      const payload = tok ? verifyToken(tok) : null;
      if (payload && db.prepare('SELECT 1 AS ok FROM users WHERE id = ?').get(payload.sub)) {
        identity = payload.sub;
      }
      if (!identity) identity = crypto.randomBytes(8).toString('hex');
      const expiry = Math.floor(Date.now() / 1000) + 3600;
      const username = `${expiry}:${identity}`;
      const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
      iceServers.push({ urls, username, credential });
    } else if (urls.length) {
      // Static credential fallback when no shared secret is configured.
      const entry = { urls };
      if (process.env.TURN_USERNAME) entry.username = process.env.TURN_USERNAME;
      if (process.env.TURN_PASSWORD) entry.credential = process.env.TURN_PASSWORD;
      iceServers.push(entry);
    }
  }
  res.json({ iceServers });
});

// ---------------------------------------------------------------------------
// Custom emoji & stickers
// ---------------------------------------------------------------------------

const EMOJI_NAME_RE = /^[a-zA-Z0-9_]{2,32}$/;

router.get('/api/guilds/:id/emojis', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const rows = db.prepare('SELECT * FROM custom_emojis WHERE guild_id = ? ORDER BY created_at ASC').all(req.params.id);
  res.json(rows.map(emojiPublic));
});

router.post('/api/guilds/:id/emojis', authRequired, uploadImage.single('file'), (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EMOJIS_AND_STICKERS);
  const body = req.body || {};
  const name = String(body.name || '').trim();
  if (!EMOJI_NAME_RE.test(name)) throw httpError(400, 'Emoji name must be 2-32 chars: letters, numbers, underscores');
  let url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().slice(0, 512) : null;
  if (url && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) throw httpError(400, 'Emoji URL must be an uploaded file');
  if (req.file) {
    const saved = saveUploadedFile(req.file, { imagesOnly: true });
    url = `/uploads/${saved.storedName}`;
  }
  if (!url) throw httpError(400, 'Emoji image is required');
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO custom_emojis (id, guild_id, name, url, uploader_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, guild.id, name, url, req.user.id, now);
  const row = db.prepare('SELECT * FROM custom_emojis WHERE id = ?').get(id);
  res.status(201).json(emojiPublic(row));
});

router.delete('/api/guilds/:id/emojis/:emojiId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EMOJIS_AND_STICKERS);
  const row = db.prepare('SELECT * FROM custom_emojis WHERE id = ? AND guild_id = ?').get(req.params.emojiId, guild.id);
  if (!row) throw httpError(404, 'Unknown Emoji');
  db.prepare('DELETE FROM custom_emojis WHERE id = ?').run(row.id);
  res.status(204).end();
});

router.get('/api/stickers/builtin', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM stickers WHERE builtin = 1 ORDER BY created_at ASC, id ASC')
    .all();
  res.json(rows.map(stickerPublic));
});

router.get('/api/guilds/:id/stickers', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const rows = db
    .prepare('SELECT * FROM stickers WHERE guild_id = ? AND builtin = 0 ORDER BY created_at ASC')
    .all(req.params.id);
  res.json(rows.map(stickerPublic));
});

router.post('/api/guilds/:id/stickers', authRequired, uploadImage.single('file'), (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EMOJIS_AND_STICKERS);
  const body = req.body || {};
  const name = cleanText(body.name, { min: 1, max: 32, field: 'name' });
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 100) : '';
  const relatedEmoji = typeof body.relatedEmoji === 'string' ? body.relatedEmoji.trim().slice(0, 64) || null : null;
  let url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().slice(0, 512) : null;
  if (url && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) throw httpError(400, 'Sticker URL must be an uploaded file');
  if (req.file) {
    const saved = saveUploadedFile(req.file, { imagesOnly: true });
    url = `/uploads/${saved.storedName}`;
  }
  if (!url) throw httpError(400, 'Sticker image is required');
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO stickers (id, guild_id, name, description, url, uploader_id, created_at, related_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, guild.id, name, description, url, req.user.id, now, relatedEmoji);
  const row = db.prepare('SELECT * FROM stickers WHERE id = ?').get(id);
  res.status(201).json(stickerPublic(row));
});

router.delete('/api/guilds/:id/stickers/:stickerId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_EMOJIS_AND_STICKERS);
  const row = db
    .prepare('SELECT * FROM stickers WHERE id = ? AND guild_id = ? AND builtin = 0')
    .get(req.params.stickerId, guild.id);
  if (!row) throw httpError(404, 'Unknown Sticker');
  db.prepare('DELETE FROM stickers WHERE id = ?').run(row.id);
  res.status(204).end();
});

export default router;
