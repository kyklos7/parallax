import express from 'express';
import crypto from 'node:crypto';
import { db, getChannelRow, getGuildRow, getMessageRow, getUserRow, isMember, writeAudit } from '../db.js';
import { authRequired, hashPassword, verifyToken } from '../auth.js';
import { enforceRateLimit } from '../ratelimit.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { userWithLivePresence, messagePublic } from '../serialize.js';
import { broadcastGuild, broadcastMessageEvent, sendToUser } from '../hub.js';
import {
  followupInteraction,
  interactionByToken,
  interactionPublic,
  respondInteraction,
} from '../interactions.js';
import { requireChannelAccess, requireGuildMember } from '../helpers.js';
import { PERMS, guildBasePermissions, requireGuildPerm } from '../perms.js';

const router = express.Router();

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function botPublic(row) {
  if (!row) return null;
  const user = getUserRow(row.user_id);
  return {
    id: row.id,
    applicationId: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description || '',
    icon: row.icon || null,
    category: row.category || '',
    ownerId: row.owner_id,
    createdAt: row.created_at,
    botUser: user ? userWithLivePresence(user) : null,
  };
}

function commandPublic(row) {
  if (!row) return null;
  let options = [];
  try {
    options = JSON.parse(row.options || '[]');
  } catch {
    options = [];
  }
  return {
    id: row.id,
    applicationId: row.application_id,
    guildId: row.guild_id || null,
    name: row.name,
    description: row.description || '',
    options,
    type: row.type,
    defaultMemberPermissions: row.default_member_permissions || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function ownedApp(req, appId) {
  if (req.bot) {
    if (appId && appId !== req.bot.id) throw httpError(403, 'Not your application');
    return req.bot;
  }
  const id = appId || (req.body || {}).appId || req.query.appId;
  if (id) {
    const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(String(id));
    if (!bot) throw httpError(404, 'Unknown Application');
    if (bot.owner_id !== req.user.id) throw httpError(403, 'Not your application');
    return bot;
  }
  const bot = db.prepare('SELECT * FROM bots WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1').get(req.user.id);
  if (!bot) throw httpError(404, 'No application found');
  return bot;
}

const COMMAND_NAME_RE = /^[a-z0-9_-]{1,32}$/;

function validateOptions(options) {
  if (options === undefined || options === null) return [];
  if (!Array.isArray(options)) throw httpError(400, 'options must be an array');
  if (options.length > 25) throw httpError(400, 'At most 25 options');
  const walk = (list, depth) => {
    if (depth > 2) throw httpError(400, 'Options nesting too deep');
    return list.map((o) => {
      if (!o || typeof o !== 'object') throw httpError(400, 'Invalid option');
      const name = String(o.name || '');
      if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw httpError(400, 'Invalid option name');
      const out = {
        name,
        description: String(o.description || '').slice(0, 100),
        type: Number.isInteger(Number(o.type)) ? Number(o.type) : 3,
        required: !!o.required,
      };
      if (Array.isArray(o.options)) out.options = walk(o.options, depth + 1);
      return out;
    });
  };
  return walk(options, 0);
}

// ---------------------------------------------------------------------------
// App directory + bot accounts
// ---------------------------------------------------------------------------

router.get('/api/apps', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const category = rawCategory === 'featured' || rawCategory === 'all' ? '' : rawCategory;
  const rows = db.prepare('SELECT * FROM bots ORDER BY created_at ASC').all();
  const list = rows
    .filter((b) => !q || b.name.toLowerCase().includes(q) || (b.description || '').toLowerCase().includes(q))
    .filter((b) => !category || (b.category || '').toLowerCase() === category)
    .map((b) => {
      const commands = db
        .prepare('SELECT * FROM app_commands WHERE application_id = ? ORDER BY created_at ASC')
        .all(b.id)
        .map(commandPublic);
      return { ...botPublic(b), commandsCount: commands.length, commands };
    });
  res.json(list);
});

router.post('/api/apps', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'appcreate', 20, 60000)) return;
  if (req.bot) throw httpError(403, 'Bots cannot create applications');
  const body = req.body || {};
  const name = cleanText(body.name, { min: 2, max: 50, field: 'name' });
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';
  const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 512) : null;
  const APP_CATEGORIES = ['Games', 'Entertainment', 'Moderation and Tools', 'Social', 'Utilities'];
  const appId = snowflake();
  const requestedCategory = typeof body.category === 'string' ? body.category.trim() : '';
  const category = APP_CATEGORIES.includes(requestedCategory)
    ? requestedCategory
    : APP_CATEGORIES[Math.abs(Number.parseInt(appId, 10) || 0) % APP_CATEGORIES.length];
  const userId = snowflake();
  const suffix = crypto.randomBytes(3).toString('hex');
  const slug = name.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 16) || 'app';
  const username = `bot_${slug}_${suffix}`;
  const token = `prx_${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();
  const create = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, username, email, password_hash, display_name, avatar, created_at, is_bot)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(userId, username, `bot_${appId}@bots.local`, hashPassword(crypto.randomBytes(16).toString('hex')), name, icon, now);
    db.prepare(
      `INSERT INTO bots (id, user_id, owner_id, name, description, icon, token_hash, created_at, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(appId, userId, req.user.id, name, description, icon, hashToken(token), now, category);
  });
  create();
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(appId);
  res.status(201).json({ app: botPublic(bot), token });
});

router.get('/api/apps/@me', authRequired, (req, res) => {
  if (req.bot) {
    res.json(botPublic(req.bot));
    return;
  }
  const rows = db.prepare('SELECT * FROM bots WHERE owner_id = ? ORDER BY created_at ASC').all(req.user.id);
  res.json({ apps: rows.map(botPublic) });
});

router.patch('/api/apps/@me', authRequired, (req, res) => {
  const bot = ownedApp(req, (req.body || {}).appId || req.query.appId);
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = cleanText(body.name, { min: 2, max: 50, field: 'name' });
    sets.push('name = ?');
    args.push(name);
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, bot.user_id);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    sets.push('description = ?');
    args.push(typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'icon')) {
    const icon = body.icon === null ? null : typeof body.icon === 'string' ? body.icon.trim().slice(0, 512) || null : null;
    sets.push('icon = ?');
    args.push(icon);
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(icon, bot.user_id);
  }
  if (sets.length) db.prepare(`UPDATE bots SET ${sets.join(', ')} WHERE id = ?`).run(...args, bot.id);
  res.json(botPublic(db.prepare('SELECT * FROM bots WHERE id = ?').get(bot.id)));
});

router.delete('/api/apps/@me', authRequired, (req, res) => {
  const bot = ownedApp(req, (req.body || {}).appId || req.query.appId);
  if (req.bot) throw httpError(403, 'Bots cannot delete themselves');
  db.prepare('DELETE FROM bots WHERE id = ?').run(bot.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Application commands
// ---------------------------------------------------------------------------

router.get('/api/apps/:id/commands', (req, res) => {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(req.params.id);
  if (!bot) throw httpError(404, 'Unknown Application');
  const guildId = typeof req.query.guildId === 'string' && req.query.guildId ? req.query.guildId : null;
  const rows = db
    .prepare('SELECT * FROM app_commands WHERE application_id = ? AND (guild_id IS NULL OR guild_id = ?) ORDER BY guild_id IS NULL DESC, created_at ASC')
    .all(bot.id, guildId || '');
  res.json(rows.map(commandPublic));
});

router.get('/api/apps/@me/commands', authRequired, (req, res) => {
  const bot = ownedApp(req, req.query.appId);
  const rows = db.prepare('SELECT * FROM app_commands WHERE application_id = ? ORDER BY created_at ASC').all(bot.id);
  res.json(rows.map(commandPublic));
});

router.post('/api/apps/@me/commands', authRequired, (req, res) => {
  const bot = ownedApp(req, (req.body || {}).appId);
  const body = req.body || {};
  const name = String(body.name || '').trim().toLowerCase();
  if (!COMMAND_NAME_RE.test(name)) throw httpError(400, 'Command name must be 1-32 chars: lowercase letters, numbers, _ and -');
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 100) : '';
  const options = validateOptions(body.options);
  const type = body.type === undefined ? 1 : Number(body.type);
  if (type !== 1 && type !== 2 && type !== 3) throw httpError(400, 'type must be 1, 2 or 3');
  let guildId = body.guildId === undefined || body.guildId === null || body.guildId === '' ? null : String(body.guildId);
  if (guildId) {
    const guild = getGuildRow(guildId);
    if (!guild) throw httpError(404, 'Unknown Guild');
    const installed = db
      .prepare('SELECT 1 AS ok FROM guild_app_installations WHERE guild_id = ? AND application_id = ?')
      .get(guildId, bot.id);
    if (!installed) throw httpError(403, 'Application is not installed in this guild');
  }
  let defaultMemberPermissions = null;
  if (body.defaultMemberPermissions !== undefined && body.defaultMemberPermissions !== null) {
    defaultMemberPermissions = String(body.defaultMemberPermissions);
    if (!/^\d+$/.test(defaultMemberPermissions)) throw httpError(400, 'defaultMemberPermissions must be a decimal string');
  }
  const dup = db
    .prepare('SELECT 1 AS ok FROM app_commands WHERE application_id = ? AND name = ? AND guild_id IS ?')
    .get(bot.id, name, guildId);
  if (dup) throw httpError(409, 'Command with that name already exists');
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO app_commands (id, application_id, guild_id, name, description, options, type, default_member_permissions, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, bot.id, guildId, name, description, JSON.stringify(options), type, defaultMemberPermissions, now, now);
  res.status(201).json(commandPublic(db.prepare('SELECT * FROM app_commands WHERE id = ?').get(id)));
});

router.patch('/api/apps/@me/commands/:id', authRequired, (req, res) => {
  const bot = ownedApp(req, (req.body || {}).appId || req.query.appId);
  const row = db.prepare('SELECT * FROM app_commands WHERE id = ? AND application_id = ?').get(req.params.id, bot.id);
  if (!row) throw httpError(404, 'Unknown Command');
  const body = req.body || {};
  const sets = [];
  const args = [];
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = String(body.name).trim().toLowerCase();
    if (!COMMAND_NAME_RE.test(name)) throw httpError(400, 'Invalid command name');
    sets.push('name = ?');
    args.push(name);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    sets.push('description = ?');
    args.push(typeof body.description === 'string' ? body.description.trim().slice(0, 100) : '');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'options')) {
    sets.push('options = ?');
    args.push(JSON.stringify(validateOptions(body.options)));
  }
  if (Object.prototype.hasOwnProperty.call(body, 'defaultMemberPermissions')) {
    const v = body.defaultMemberPermissions === null ? null : String(body.defaultMemberPermissions);
    if (v !== null && !/^\d+$/.test(v)) throw httpError(400, 'defaultMemberPermissions must be a decimal string');
    sets.push('default_member_permissions = ?');
    args.push(v);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    args.push(Date.now());
    db.prepare(`UPDATE app_commands SET ${sets.join(', ')} WHERE id = ?`).run(...args, row.id);
  }
  res.json(commandPublic(db.prepare('SELECT * FROM app_commands WHERE id = ?').get(row.id)));
});

router.delete('/api/apps/@me/commands/:id', authRequired, (req, res) => {
  const bot = ownedApp(req, req.query.appId || (req.body || {}).appId);
  const row = db.prepare('SELECT * FROM app_commands WHERE id = ? AND application_id = ?').get(req.params.id, bot.id);
  if (!row) throw httpError(404, 'Unknown Command');
  db.prepare('DELETE FROM app_commands WHERE id = ?').run(row.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

router.post('/api/interactions', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'interaction', 60, 60000)) return;
  if (req.bot) throw httpError(403, 'Bots cannot invoke interactions');
  const body = req.body || {};
  let guildId = body.guildId ? String(body.guildId) : null;
  const channelId = body.channelId ? String(body.channelId) : null;
  if (!guildId && channelId) {
    const ch = getChannelRow(channelId);
    if (ch && ch.guild_id) guildId = ch.guild_id;
  }
  let command = null;
  if (body.commandId) {
    command = db.prepare('SELECT * FROM app_commands WHERE id = ?').get(String(body.commandId));
    if (!command) throw httpError(404, 'Unknown Command');
    if (command.guild_id && guildId && command.guild_id !== guildId) throw httpError(400, 'Command is not available in this guild');
  } else if (body.applicationId && body.commandName) {
    const name = String(body.commandName).toLowerCase();
    command = db
      .prepare(
        `SELECT * FROM app_commands WHERE application_id = ? AND name = ?
         AND (guild_id IS NULL OR guild_id = ?) ORDER BY guild_id IS NULL ASC LIMIT 1`
      )
      .get(String(body.applicationId), name, guildId || '');
    if (!command) throw httpError(404, 'Unknown Command');
  } else {
    throw httpError(400, 'commandId or applicationId+commandName is required');
  }
  const effectiveGuild = command.guild_id || guildId;
  if (effectiveGuild) {
    if (!isMember(effectiveGuild, req.user.id)) throw httpError(403, 'Missing Access');
    const installed = db
      .prepare('SELECT 1 AS ok FROM guild_app_installations WHERE guild_id = ? AND application_id = ?')
      .get(effectiveGuild, command.application_id);
    if (!installed) throw httpError(403, 'Application is not installed in this guild');
    if (command.default_member_permissions) {
      const base = guildBasePermissions(effectiveGuild, req.user.id);
      const needed = BigInt(command.default_member_permissions);
      if ((base & needed) !== needed) throw httpError(403, 'Missing Permissions');
    }
  }
  if (channelId) {
    const channel = getChannelRow(channelId);
    if (!channel) throw httpError(404, 'Unknown Channel');
    if (effectiveGuild && channel.guild_id && channel.guild_id !== effectiveGuild) throw httpError(400, 'Channel is not in this guild');
    requireChannelAccess(channelId, req.user.id);
  }
  const id = snowflake();
  const token = `ix_${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();
  const data = body.options && typeof body.options === 'object' ? body.options : {};
  db.prepare(
    `INSERT INTO command_interactions (id, application_id, command_id, command_name, guild_id, channel_id, user_id, token, data, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
  ).run(id, command.application_id, command.id, command.name, effectiveGuild, channelId, req.user.id, token, JSON.stringify(data), now);
  const row = db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(id);
  const payload = interactionPublic(row);
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(command.application_id);
  if (bot) sendToUser(bot.user_id, { type: 'INTERACTION_CREATE', data: payload });
  // The interaction token is a bot-only secret: never return it to the invoking user.
  const safe = { ...payload };
  delete safe.token;
  res.status(201).json(safe);
});

function assertInteractionCaller(req, row) {
  const authz = req.headers.authorization || '';
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(row.application_id);
  if (authz.startsWith('Bearer ')) {
    const payload = verifyToken(authz.slice(7).trim());
    if (!payload || !bot || payload.sub !== bot.user_id) {
      throw httpError(403, 'Interaction token is bound to the application');
    }
  } else if (authz.startsWith('Bot ')) {
    const hash = hashToken(authz.slice(4).trim());
    if (!bot || bot.token_hash !== hash) throw httpError(403, 'Interaction token is bound to the application');
  }
  if (Date.now() - row.created_at > 15 * 60 * 1000) throw httpError(410, 'Interaction expired');
}

router.get('/api/interactions/:id/:token', (req, res) => {
  const row = interactionByToken(req.params.id, req.params.token);
  assertInteractionCaller(req, row);
  const payload = interactionPublic(row);
  delete payload.token;
  res.json(payload);
});

router.post('/api/interactions/:id/:token/callback', (req, res) => {
  const row = interactionByToken(req.params.id, req.params.token);
  assertInteractionCaller(req, row);
  const result = respondInteraction(row, req.body || {});
  if (result.messageRow && result.channel) {
    broadcastMessageEvent(result.channel, result.eventType || 'MESSAGE_CREATE', result.messageRow);
  }
  res.json({ interaction: interactionPublic(result.interaction), message: result.messageRow ? messagePublic(result.messageRow, null) : null });
});

router.post('/api/interactions/:id/:token/followup', (req, res) => {
  const row = interactionByToken(req.params.id, req.params.token);
  assertInteractionCaller(req, row);
  if (row.status === 'PENDING') throw httpError(409, 'Interaction must be acknowledged before followup');
  const result = followupInteraction(row, req.body || {});
  broadcastMessageEvent(result.channel, 'MESSAGE_CREATE', result.messageRow);
  res.status(201).json({ interaction: interactionPublic(result.interaction), messageId: result.messageRow.id });
});

// ---------------------------------------------------------------------------
// Component interactions (MESSAGE_COMPONENT)
// ---------------------------------------------------------------------------

router.post('/api/interactions/components', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'interaction', 60, 60000)) return;
  if (req.bot) throw httpError(403, 'Bots cannot invoke interactions');
  const body = req.body || {};
  const appId = String(body.applicationId || '');
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(appId);
  if (!bot) throw httpError(404, 'Unknown Application');
  const customId = String(body.customId || '');
  if (!customId || customId.length > 100) throw httpError(400, 'customId is required (max 100 chars)');
  let guildId = body.guildId ? String(body.guildId) : null;
  const channelId = body.channelId ? String(body.channelId) : null;
  const messageId = body.messageId ? String(body.messageId) : null;
  if (channelId) {
    const ch = getChannelRow(channelId);
    if (!ch) throw httpError(404, 'Unknown Channel');
    if (!guildId && ch.guild_id) guildId = ch.guild_id;
    if (guildId && ch.guild_id && ch.guild_id !== guildId) throw httpError(400, 'Channel is not in this guild');
    requireChannelAccess(channelId, req.user.id);
  }
  if (guildId) {
    if (!isMember(guildId, req.user.id)) throw httpError(403, 'Missing Access');
    const installed = db
      .prepare('SELECT 1 AS ok FROM guild_app_installations WHERE guild_id = ? AND application_id = ?')
      .get(guildId, bot.id);
    if (!installed) throw httpError(403, 'Application is not installed in this guild');
  }
  if (messageId) {
    const msg = getMessageRow(messageId);
    if (!msg) throw httpError(404, 'Unknown Message');
    if (channelId && msg.channel_id !== channelId) throw httpError(400, 'Message is not in this channel');
  }
  // DMs/non-guild channels have no installation: only the app's own messages may drive components there.
  if (!guildId) {
    if (!channelId) throw httpError(400, 'channelId is required');
    const msg = messageId ? getMessageRow(messageId) : null;
    if (!msg || msg.author_id !== bot.user_id) {
      throw httpError(403, 'Application is not installed for this channel');
    }
  }
  const values = Array.isArray(body.values) ? body.values.map((v) => String(v).slice(0, 100)).slice(0, 25) : [];
  const componentType = Number.isInteger(Number(body.componentType)) ? Number(body.componentType) : 2;
  const dataPayload = { custom_id: customId, component_type: componentType, values, message_id: messageId };
  const id = snowflake();
  const token = `ix_${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO command_interactions (id, application_id, command_id, command_name, guild_id, channel_id, user_id, token, data, status, created_at, interaction_type)
     VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, 'PENDING', ?, 3)`
  ).run(id, bot.id, guildId, channelId, req.user.id, token, JSON.stringify(dataPayload), now);
  const row = db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(id);
  const payload = interactionPublic(row);
  sendToUser(bot.user_id, { type: 'INTERACTION_CREATE', data: payload });
  const safe = { ...payload };
  delete safe.token;
  res.status(201).json(safe);
});

// ---------------------------------------------------------------------------
// App installation (per guild)
// ---------------------------------------------------------------------------

function installationPublic(row) {
  if (!row) return null;
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(row.application_id);
  return {
    guildId: row.guild_id,
    applicationId: row.application_id,
    installedBy: row.installed_by,
    permissions: row.permissions,
    createdAt: row.created_at,
    app: bot ? botPublic(bot) : null,
  };
}

router.get('/api/guilds/:id/apps', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const rows = db.prepare('SELECT * FROM guild_app_installations WHERE guild_id = ? ORDER BY created_at ASC').all(req.params.id);
  res.json(
    rows.map((row) => {
      const inst = installationPublic(row);
      const commands = db
        .prepare('SELECT * FROM app_commands WHERE application_id = ? AND (guild_id IS NULL OR guild_id = ?) ORDER BY created_at ASC')
        .all(row.application_id, req.params.id)
        .map(commandPublic);
      return { ...inst, commands };
    })
  );
});

router.post('/api/apps/:id/install', authRequired, (req, res) => {
  if (req.bot) throw httpError(403, 'Bots cannot install applications');
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(req.params.id);
  if (!bot) throw httpError(404, 'Unknown Application');
  const guildId = String((req.body || {}).guildId || '');
  if (!guildId) throw httpError(400, 'guildId is required');
  const guild = requireGuildMember(guildId, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const permissions = (req.body || {}).permissions !== undefined ? String((req.body || {}).permissions) : '0';
  if (!/^\d+$/.test(permissions)) throw httpError(400, 'permissions must be a decimal string');
  db.prepare(
    `INSERT INTO guild_app_installations (guild_id, application_id, installed_by, permissions, created_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, application_id) DO UPDATE SET installed_by = excluded.installed_by, permissions = excluded.permissions`
  ).run(guild.id, bot.id, req.user.id, permissions, Date.now());
  writeAudit(guild.id, req.user.id, 'APP_INSTALL', bot.id, 'application', { name: bot.name, permissions });
  const row = db.prepare('SELECT * FROM guild_app_installations WHERE guild_id = ? AND application_id = ?').get(guild.id, bot.id);
  broadcastGuild(guild.id, { type: 'GUILD_APP_INSTALL', data: installationPublic(row) });
  res.status(201).json(installationPublic(row));
});

router.delete('/api/apps/:id/install/:guildId', authRequired, (req, res) => {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(req.params.id);
  if (!bot) throw httpError(404, 'Unknown Application');
  const guild = getGuildRow(req.params.guildId);
  if (!guild) throw httpError(404, 'Unknown Guild');
  const allowed =
    req.user.id === bot.owner_id ||
    (!req.bot && isMember(guild.id, req.user.id) && !!(guildBasePermissions(guild.id, req.user.id) & PERMS.MANAGE_GUILD));
  if (!allowed) throw httpError(403, 'Missing Permissions');
  const removed = db
    .prepare('DELETE FROM guild_app_installations WHERE guild_id = ? AND application_id = ?')
    .run(guild.id, bot.id).changes;
  if (!removed) throw httpError(404, 'Application is not installed in this guild');
  writeAudit(guild.id, req.user.id, 'APP_UNINSTALL', bot.id, 'application', { name: bot.name });
  broadcastGuild(guild.id, { type: 'GUILD_APP_UNINSTALL', data: { guildId: guild.id, applicationId: bot.id } });
  res.status(204).end();
});

export default router;
