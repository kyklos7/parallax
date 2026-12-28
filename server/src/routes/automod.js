import express from 'express';
import { db, getGuildRow, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { clampInt, httpError, snowflake } from '../util.js';
import { alertPublic, rulePublic, validateRuleInput } from '../automod.js';
import { broadcastGuild } from '../hub.js';
import { requireGuildMember } from '../helpers.js';
import { PERMS, requireGuildPerm } from '../perms.js';

const router = express.Router();

router.get('/api/guilds/:id/automod/config', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const rules = db.prepare('SELECT enabled FROM automod_rules WHERE guild_id = ?').all(guild.id);
  res.json({
    guildId: guild.id,
    alertChannelId: guild.automod_alert_channel_id || null,
    rulesTotal: rules.length,
    rulesEnabled: rules.filter((r) => r.enabled).length,
  });
});

router.get('/api/guilds/:id/automod/rules', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const rows = db.prepare('SELECT * FROM automod_rules WHERE guild_id = ? ORDER BY created_at ASC').all(guild.id);
  res.json(rows.map(rulePublic));
});

router.post('/api/guilds/:id/automod/rules', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const count = db.prepare('SELECT COUNT(*) AS n FROM automod_rules WHERE guild_id = ?').get(guild.id).n;
  if (count >= 50) throw httpError(400, 'Maximum of 50 AutoMod rules per server');
  const body = req.body || {};
  const fields = validateRuleInput(guild.id, body, null);
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO automod_rules (id, guild_id, name, event_type, trigger_type, trigger_metadata, actions, enabled,
       exempt_roles, exempt_channels, creator_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    guild.id,
    fields.name,
    fields.eventType || 'MESSAGE_SEND',
    fields.triggerType,
    JSON.stringify(fields.triggerMetadata),
    JSON.stringify(fields.actions),
    fields.enabled ?? 1,
    JSON.stringify(fields.exemptRoles || []),
    JSON.stringify(fields.exemptChannels || []),
    req.user.id,
    now,
    now
  );
  const payload = rulePublic(db.prepare('SELECT * FROM automod_rules WHERE id = ?').get(id));
  writeAudit(guild.id, req.user.id, 'AUTOMOD_RULE_CREATE', id, 'automod_rule', { name: payload.name, triggerType: payload.triggerType });
  broadcastGuild(guild.id, { type: 'AUTOMOD_RULE_CREATE', data: payload });
  res.status(201).json(payload);
});

router.get('/api/guilds/:id/automod/rules/:ruleId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const row = db.prepare('SELECT * FROM automod_rules WHERE id = ? AND guild_id = ?').get(req.params.ruleId, guild.id);
  if (!row) throw httpError(404, 'Unknown Rule');
  res.json(rulePublic(row));
});

router.patch('/api/guilds/:id/automod/rules/:ruleId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const row = db.prepare('SELECT * FROM automod_rules WHERE id = ? AND guild_id = ?').get(req.params.ruleId, guild.id);
  if (!row) throw httpError(404, 'Unknown Rule');
  const fields = validateRuleInput(guild.id, req.body || {}, row);
  const sets = [];
  const args = [];
  const changes = {};
  const map = {
    name: 'name',
    eventType: 'event_type',
    triggerType: 'trigger_type',
    triggerMetadata: 'trigger_metadata',
    actions: 'actions',
    enabled: 'enabled',
    exemptRoles: 'exempt_roles',
    exemptChannels: 'exempt_channels',
  };
  for (const [k, col] of Object.entries(map)) {
    if (!Object.prototype.hasOwnProperty.call(fields, k)) continue;
    let value = fields[k];
    if (['triggerMetadata', 'actions', 'exemptRoles', 'exemptChannels'].includes(k)) value = JSON.stringify(value);
    sets.push(`${col} = ?`);
    args.push(value);
    changes[k] = { after: fields[k] };
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    args.push(Date.now());
    db.prepare(`UPDATE automod_rules SET ${sets.join(', ')} WHERE id = ?`).run(...args, row.id);
    writeAudit(guild.id, req.user.id, 'AUTOMOD_RULE_UPDATE', row.id, 'automod_rule', changes);
  }
  const payload = rulePublic(db.prepare('SELECT * FROM automod_rules WHERE id = ?').get(row.id));
  broadcastGuild(guild.id, { type: 'AUTOMOD_RULE_UPDATE', data: payload });
  res.json(payload);
});

router.delete('/api/guilds/:id/automod/rules/:ruleId', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const row = db.prepare('SELECT * FROM automod_rules WHERE id = ? AND guild_id = ?').get(req.params.ruleId, guild.id);
  if (!row) throw httpError(404, 'Unknown Rule');
  db.prepare('DELETE FROM automod_rules WHERE id = ?').run(row.id);
  writeAudit(guild.id, req.user.id, 'AUTOMOD_RULE_DELETE', row.id, 'automod_rule', { name: row.name });
  broadcastGuild(guild.id, { type: 'AUTOMOD_RULE_DELETE', data: { guildId: guild.id, ruleId: row.id } });
  res.status(204).end();
});

router.get('/api/guilds/:id/automod/alerts', authRequired, (req, res) => {
  const guild = requireGuildMember(req.params.id, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MANAGE_GUILD);
  const limit = clampInt(req.query.limit, 1, 100, 50);
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;
  let sql = 'SELECT * FROM automod_alerts WHERE guild_id = ?';
  const params = [guild.id];
  if (before) {
    const cur = db.prepare('SELECT created_at, id FROM automod_alerts WHERE id = ? AND guild_id = ?').get(before, guild.id);
    if (!cur) throw httpError(400, 'Invalid before cursor');
    sql += ' AND (created_at < ? OR (created_at = ? AND id < ?))';
    params.push(cur.created_at, cur.created_at, cur.id);
  }
  sql += ' ORDER BY created_at DESC, id DESC LIMIT ?';
  params.push(limit);
  res.json(db.prepare(sql).all(...params).map(alertPublic));
});

export default router;
