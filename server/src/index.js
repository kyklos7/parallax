import express from 'express';
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { HOST, PORT, UPLOAD_DIR, DB_PATH, loadTls } from './config.js';
import { db, getChannelRow, getChannels, getGuildRow, getMessageRow, getUserRow, isMember, guildMemberIds } from './db.js';
import { authRequired, hashPassword, signToken, verifyPassword } from './auth.js';
import { cleanText, httpError, inviteCode, publicChannel, publicUser, snowflake } from './util.js';
import { guildDetail, guildSummary, invitePublic, messagePublic, userGuilds } from './serialize.js';
import { broadcastGuild, getStatus, initHub, sendToUser } from './hub.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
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
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.status(originAllowed(origin) || !origin ? 204 : 403).end();
    return;
  }
  next();
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_USERNAMES = new Set(['me', 'everyone', 'here', 'system', 'parallax', 'admin']);

function validateRegistration(body) {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  let displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!USERNAME_RE.test(username)) {
    throw httpError(400, 'Username must be 2-32 characters: letters, numbers, dots, dashes, underscores');
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) throw httpError(400, 'That username is reserved');
  if (!EMAIL_RE.test(email) || email.length > 254) throw httpError(400, 'Invalid email address');
  if (password.length < 6 || password.length > 128) throw httpError(400, 'Password must be 6-128 characters');
  if (!displayName) displayName = username;
  if (displayName.length > 32) throw httpError(400, 'Display name must be at most 32 characters');
  return { username, email, password, displayName };
}

function uniqueViolation(err) {
  return err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT');
}

function requireGuildMember(guildId, userId) {
  const guild = getGuildRow(guildId);
  if (!guild) throw httpError(404, 'Unknown Guild');
  if (!isMember(guildId, userId)) throw httpError(403, 'Missing Access');
  return guild;
}

function requireChannelAccess(channelId, userId) {
  const channel = getChannelRow(channelId);
  if (!channel) throw httpError(404, 'Unknown Channel');
  if (!isMember(channel.guild_id, userId)) throw httpError(403, 'Missing Access');
  return channel;
}

function normalizeChannelName(raw, type) {
  let name = String(raw ?? '').trim().toLowerCase();
  if (type === 2) {
    name = name.replace(/\s+/g, ' ').slice(0, 100);
  } else {
    name = name
      .replace(/[^a-z0-9 _-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100);
  }
  if (!name) throw httpError(400, 'Channel name is required');
  return name;
}

function broadcastGuildCreate(userId, guildId) {
  const full = guildDetail(guildId, userId);
  sendToUser(userId, { type: 'GUILD_CREATE', data: full });
}

// ---------------------------------------------------------------------------
// health
// ---------------------------------------------------------------------------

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
    version: '0.1.0',
    time: Date.now(),
    uptime: Math.round(process.uptime()),
    db: dbOk,
    users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
    guilds: db.prepare('SELECT COUNT(*) AS n FROM guilds').get().n,
    messages: db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,
  });
});

app.get('/', (req, res) => {
  res.json({ service: 'PARALLAX API', health: '/api/health', websocket: '/ws?token=JWT' });
});

// ---------------------------------------------------------------------------
// auth
// ---------------------------------------------------------------------------

app.post('/api/auth/register', (req, res) => {
  const body = req.body || {};
  const { username, email, password, displayName } = validateRegistration(body);
  const id = snowflake();
  const now = Date.now();
  try {
    db.prepare(
      'INSERT INTO users (id, username, email, password_hash, display_name, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, username, email, hashPassword(password), displayName, null, now);
  } catch (err) {
    if (uniqueViolation(err)) {
      const msg = /username/i.test(err.message) ? 'Username is already taken' : 'Email is already registered';
      throw httpError(409, msg);
    }
    throw err;
  }
  const user = getUserRow(id);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.login || body.email || body.username || '').trim().toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!identifier || !password) throw httpError(400, 'Email/username and password are required');
  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?')
    .get(identifier, identifier);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw httpError(401, 'Invalid credentials');
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

app.get('/api/users/@me', authRequired, (req, res) => {
  res.json(req.userPublic);
});

app.get('/api/users/:id', authRequired, (req, res) => {
  const user = getUserRow(req.params.id);
  if (!user) throw httpError(404, 'Unknown User');
  res.json(publicUser(user));
});

// ---------------------------------------------------------------------------
// guilds
// ---------------------------------------------------------------------------

app.get('/api/guilds', authRequired, (req, res) => {
  res.json(userGuilds(req.user.id));
});

app.post('/api/guilds', authRequired, (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, { min: 2, max: 100, field: 'name' });
  const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 512) : null;
  const id = snowflake();
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare('INSERT INTO guilds (id, name, icon, description, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      name,
      icon,
      '',
      req.user.id,
      now
    );
    db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at) VALUES (?, ?, NULL, ?)').run(
      id,
      req.user.id,
      now
    );
    db.prepare(
      'INSERT INTO channels (id, guild_id, name, type, position, topic, created_at) VALUES (?, ?, ?, 0, 0, ?, ?)'
    ).run(snowflake(), id, 'general', '', now);
  });
  create();
  broadcastGuildCreate(req.user.id, id);
  res.status(201).json(guildDetail(id, req.user.id));
});

app.get('/api/guilds/:id', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(guildDetail(req.params.id, req.user.id));
});

app.get('/api/guilds/:id/channels', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  res.json(getChannels(req.params.id).map(publicChannel));
});

app.post('/api/guilds/:id/channels', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const body = req.body || {};
  const type = [0, 2].includes(Number(body.type)) ? Number(body.type) : 0;
  const name = normalizeChannelName(body.name, type);
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 1024) : '';
  const id = snowflake();
  const now = Date.now();
  const maxPos = db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM channels WHERE guild_id = ?').get(req.params.id).m;
  db.prepare(
    'INSERT INTO channels (id, guild_id, name, type, position, topic, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, req.params.id, name, type, maxPos + 1, topic, now);
  const channel = publicChannel(getChannelRow(id));
  broadcastGuild(req.params.id, { type: 'CHANNEL_CREATE', data: channel });
  res.status(201).json(channel);
});

// ---------------------------------------------------------------------------
// invites
// ---------------------------------------------------------------------------

app.post('/api/guilds/:id/invites', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const body = req.body || {};
  let channelId = typeof body.channelId === 'string' && body.channelId ? body.channelId : null;
  if (channelId) {
    const ch = getChannelRow(channelId);
    if (!ch || ch.guild_id !== req.params.id) throw httpError(400, 'Invalid channelId');
  } else {
    const first = getChannels(req.params.id)[0];
    channelId = first ? first.id : null;
  }
  const now = Date.now();
  const maxUses = Number.isFinite(Number(body.maxUses)) && Number(body.maxUses) > 0 ? Number(body.maxUses) : null;
  const expiresAt = Number.isFinite(Number(body.expiresAt)) && Number(body.expiresAt) > now ? Number(body.expiresAt) : null;
  const code = inviteCode();
  db.prepare(
    'INSERT INTO invites (code, guild_id, channel_id, inviter_id, created_at, uses, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
  ).run(code, req.params.id, channelId, req.user.id, now, maxUses, expiresAt);
  const invite = invitePublic(db.prepare('SELECT * FROM invites WHERE code = ?').get(code));
  res.status(201).json(invite);
});

app.get('/api/invites/:code', (req, res) => {
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(req.params.code);
  if (!invite) throw httpError(404, 'Unknown Invite');
  res.json(invitePublic(invite));
});

app.post('/api/invites/:code', authRequired, (req, res) => {
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(req.params.code);
  if (!invite) throw httpError(404, 'Unknown Invite');
  const now = Date.now();
  if (invite.expires_at && invite.expires_at < now) throw httpError(410, 'Invite expired');
  if (invite.max_uses && invite.uses >= invite.max_uses) throw httpError(410, 'Invite has reached its maximum uses');
  if (!isMember(invite.guild_id, req.user.id)) {
    const join = db.transaction(() => {
      db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at) VALUES (?, ?, NULL, ?)').run(
        invite.guild_id,
        req.user.id,
        now
      );
      db.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ?').run(invite.code);
    });
    join();
    const full = guildDetail(invite.guild_id, req.user.id);
    sendToUser(req.user.id, { type: 'GUILD_CREATE', data: full });
    broadcastGuild(invite.guild_id, {
      type: 'GUILD_MEMBER_ADD',
      data: { guildId: invite.guild_id, member: full.members.find((m) => m.user.id === req.user.id) },
    });
  }
  res.json(guildDetail(invite.guild_id, req.user.id));
});

// ---------------------------------------------------------------------------
// messages
// ---------------------------------------------------------------------------

app.get('/api/channels/:id/messages', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  let limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
  if (!Number.isFinite(limit)) limit = 50;
  limit = Math.min(100, Math.max(1, limit));
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;

  let rows;
  if (before) {
    const cursor = getMessageRow(before);
    if (!cursor || cursor.channel_id !== channel.id) throw httpError(400, 'Invalid before cursor');
    rows = db
      .prepare(
        `SELECT * FROM messages WHERE channel_id = ?
         AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(channel.id, cursor.created_at, cursor.created_at, cursor.id, limit);
  } else {
    rows = db
      .prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(channel.id, limit);
  }
  res.json(rows.map(messagePublic));
});

app.post('/api/channels/:id/messages', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  const body = req.body || {};
  const content = cleanText(body.content, { min: 1, max: 2000 });
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    'INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments) VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, ?)'
  ).run(id, channel.id, req.user.id, content, now, '[]');
  const message = messagePublic(getMessageRow(id));
  if (typeof body.nonce === 'string' && body.nonce.length <= 64) message.nonce = body.nonce;
  broadcastGuild(channel.guild_id, { type: 'MESSAGE_CREATE', data: message });
  res.status(201).json(message);
});

app.patch('/api/messages/:id', authRequired, (req, res) => {
  const row = getMessageRow(req.params.id);
  if (!row) throw httpError(404, 'Unknown Message');
  const channel = getChannelRow(row.channel_id);
  if (!channel || !isMember(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Access');
  if (row.author_id !== req.user.id) throw httpError(403, 'Cannot edit another user\'s message');
  const content = cleanText((req.body || {}).content, { min: 1, max: 2000 });
  const editedAt = Date.now();
  db.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content, editedAt, row.id);
  const message = messagePublic(getMessageRow(row.id));
  broadcastGuild(channel.guild_id, { type: 'MESSAGE_UPDATE', data: message });
  res.json(message);
});

app.delete('/api/messages/:id', authRequired, (req, res) => {
  const row = getMessageRow(req.params.id);
  if (!row) throw httpError(404, 'Unknown Message');
  const channel = getChannelRow(row.channel_id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  const guild = getGuildRow(channel.guild_id);
  if (!guild || !isMember(guild.id, req.user.id)) throw httpError(403, 'Missing Access');
  if (row.author_id !== req.user.id && guild.owner_id !== req.user.id) {
    throw httpError(403, 'Cannot delete another user\'s message');
  }
  db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
  broadcastGuild(channel.guild_id, {
    type: 'MESSAGE_DELETE',
    data: { id: row.id, channelId: channel.id, guildId: channel.guild_id },
  });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// static uploads (M0 scaffold; attachment upload lands in M1)
// ---------------------------------------------------------------------------

app.use('/uploads', express.static(UPLOAD_DIR, { fallthrough: true, index: false }));

app.use((req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }
  const status = Number(err && err.status) || 500;
  if (status >= 500) console.error('[parallax] error:', err);
  res.status(status).json({ error: status >= 500 ? 'Internal Server Error' : err.message || 'Request failed' });
});

// ---------------------------------------------------------------------------
// server bootstrap
// ---------------------------------------------------------------------------

const tls = loadTls();
const server = tls ? https.createServer(tls, app) : http.createServer(app);
initHub(server);

server.listen(PORT, HOST, () => {
  console.log(
    `[parallax] ${tls ? 'https' : 'http'} server listening on ${HOST}:${PORT} · db=${DB_PATH} · uploads=${UPLOAD_DIR}`
  );
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[parallax] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server };
