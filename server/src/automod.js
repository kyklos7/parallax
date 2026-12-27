import { db, getChannelRow, getRoleRow, getGuildRow, guildMemberIds, getMemberRoleIds, writeAudit } from './db.js';
import { httpError, snowflake } from './util.js';
import { channelPermissions, PERMS, canGuild } from './perms.js';
import { broadcastGuild, sendToUser } from './hub.js';
import { memberPublicById } from './serialize.js';

const TRIGGER_TYPES = new Set(['KEYWORD', 'KEYWORD_PRESET', 'MENTION_SPAM', 'SPAM', 'LINK', 'REGEX']);
const ACTION_TYPES = new Set(['BLOCK_MESSAGE', 'ALERT', 'TIMEOUT']);
const PRESET_WORDS = {
  1: ['damn', 'hell', 'crap', 'bastard'],
  2: ['porn', 'nsfw', 'xxx'],
  3: ['slur'],
};
const URL_RE = /https?:\/\/([^\s/<>"']+)/gi;
const mentionRe = /<@!?\d+>|<@&\d+>/g;

const spamTracker = new Map(); // `${userId}:${channelId}` -> timestamps[]

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

export function rulePublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    eventType: row.event_type,
    triggerType: row.trigger_type,
    triggerMetadata: parseJson(row.trigger_metadata, {}),
    actions: parseJson(row.actions, []),
    enabled: !!row.enabled,
    exemptRoles: parseJson(row.exempt_roles, []),
    exemptChannels: parseJson(row.exempt_channels, []),
    creatorId: row.creator_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

export function alertPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    ruleId: row.rule_id || null,
    messageId: row.message_id || null,
    channelId: row.channel_id || null,
    userId: row.user_id || null,
    actionType: row.action_type || null,
    matched: row.matched || null,
    createdAt: row.created_at,
  };
}

function validateMetadata(triggerType, metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw httpError(400, 'triggerMetadata must be an object');
  }
  const out = {};
  if (triggerType === 'KEYWORD') {
    if (!Array.isArray(metadata.keywords) || !metadata.keywords.length) {
      throw httpError(400, 'KEYWORD requires non-empty triggerMetadata.keywords');
    }
    out.keywords = [...new Set(metadata.keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean))].slice(0, 100);
    if (!out.keywords.length) throw httpError(400, 'KEYWORD requires at least one keyword');
    if (out.keywords.some((k) => k.length > 60)) throw httpError(400, 'Keyword too long (max 60)');
    if (metadata.allowList !== undefined) {
      if (!Array.isArray(metadata.allowList)) throw httpError(400, 'allowList must be an array');
      out.allowList = metadata.allowList.map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 100);
    }
  } else if (triggerType === 'KEYWORD_PRESET') {
    if (!Array.isArray(metadata.presets) || !metadata.presets.length) {
      throw httpError(400, 'KEYWORD_PRESET requires triggerMetadata.presets [1|2|3]');
    }
    const presets = [...new Set(metadata.presets.map(Number))];
    if (presets.some((p) => ![1, 2, 3].includes(p))) throw httpError(400, 'presets must be 1, 2 or 3');
    out.presets = presets;
  } else if (triggerType === 'MENTION_SPAM') {
    const limit = metadata.mentionTotalLimit === undefined ? 5 : Number(metadata.mentionTotalLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw httpError(400, 'mentionTotalLimit must be 1-50');
    out.mentionTotalLimit = limit;
    out.mentionRaidProtectionEnabled = !!metadata.mentionRaidProtectionEnabled;
  } else if (triggerType === 'SPAM') {
    const frequency = metadata.frequency === undefined ? 5 : Number(metadata.frequency);
    const cooldownSeconds = metadata.cooldownSeconds === undefined ? 10 : Number(metadata.cooldownSeconds);
    if (!Number.isInteger(frequency) || frequency < 1 || frequency > 100) throw httpError(400, 'frequency must be 1-100');
    if (!Number.isInteger(cooldownSeconds) || cooldownSeconds < 1 || cooldownSeconds > 3600) {
      throw httpError(400, 'cooldownSeconds must be 1-3600');
    }
    out.frequency = frequency;
    out.cooldownSeconds = cooldownSeconds;
  } else if (triggerType === 'LINK') {
    if (metadata.allowList !== undefined) {
      if (!Array.isArray(metadata.allowList)) throw httpError(400, 'allowList must be an array');
      out.allowList = metadata.allowList.map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 100);
    } else out.allowList = [];
  } else if (triggerType === 'REGEX') {
    if (!Array.isArray(metadata.patterns) || !metadata.patterns.length) {
      throw httpError(400, 'REGEX requires triggerMetadata.patterns');
    }
    if (metadata.patterns.length > 10) throw httpError(400, 'At most 10 regex patterns');
    out.patterns = metadata.patterns.map((p) => {
      const s = String(p);
      if (s.length > 200) throw httpError(400, 'Regex pattern too long (max 200)');
      try {
        new RegExp(s, 'i');
      } catch {
        throw httpError(400, `Invalid regex pattern: ${s}`);
      }
      return s;
    });
  }
  return out;
}

function validateActions(actions) {
  if (!Array.isArray(actions) || !actions.length) throw httpError(400, 'actions must be a non-empty array');
  if (actions.length > 5) throw httpError(400, 'At most 5 actions');
  return actions.map((a) => {
    if (!a || typeof a !== 'object') throw httpError(400, 'Invalid action');
    const type = String(a.type || '').toUpperCase();
    if (!ACTION_TYPES.has(type)) throw httpError(400, 'Action type must be BLOCK_MESSAGE, ALERT or TIMEOUT');
    if (type === 'TIMEOUT') {
      const durationSeconds = a.durationSeconds === undefined ? 300 : Number(a.durationSeconds);
      if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 2419200) {
        throw httpError(400, 'TIMEOUT durationSeconds must be 1-2419200');
      }
      return { type, durationSeconds };
    }
    return { type };
  });
}

export function validateRuleInput(guildId, body, existing = null) {
  const out = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name') || !existing) {
    const name = String(body.name ?? '').trim();
    if (name.length < 1 || name.length > 100) throw httpError(400, 'name must be 1-100 characters');
    out.name = name;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'eventType')) {
    const et = String(body.eventType || '').toUpperCase();
    if (et !== 'MESSAGE_SEND') throw httpError(400, 'eventType must be MESSAGE_SEND');
    out.eventType = et;
  } else if (!existing) out.eventType = 'MESSAGE_SEND';
  if (Object.prototype.hasOwnProperty.call(body, 'triggerType') || !existing) {
    const tt = String(body.triggerType || '').toUpperCase();
    if (!TRIGGER_TYPES.has(tt)) throw httpError(400, 'Invalid triggerType');
    out.triggerType = tt;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'triggerMetadata') || !existing) {
    out.triggerMetadata = validateMetadata(out.triggerType || existing.trigger_type, body.triggerMetadata);
  } else if (out.triggerType || out.triggerType !== undefined) {
    out.triggerMetadata = validateMetadata(out.triggerType, body.triggerMetadata);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'actions') || !existing) {
    out.actions = validateActions(body.actions);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'enabled')) {
    out.enabled = body.enabled ? 1 : 0;
  } else if (!existing) out.enabled = 1;
  if (Object.prototype.hasOwnProperty.call(body, 'exemptRoles')) {
    if (!Array.isArray(body.exemptRoles)) throw httpError(400, 'exemptRoles must be an array');
    const roles = [...new Set(body.exemptRoles.map(String))];
    for (const rid of roles) {
      const role = getRoleRow(rid);
      if (!role || role.guild_id !== guildId) throw httpError(400, 'Invalid exempt role id');
    }
    out.exemptRoles = roles;
  } else if (!existing) out.exemptRoles = [];
  if (Object.prototype.hasOwnProperty.call(body, 'exemptChannels')) {
    if (!Array.isArray(body.exemptChannels)) throw httpError(400, 'exemptChannels must be an array');
    const chans = [...new Set(body.exemptChannels.map(String))];
    for (const cid of chans) {
      const ch = getChannelRow(cid);
      if (!ch || ch.guild_id !== guildId) throw httpError(400, 'Invalid exempt channel id');
    }
    out.exemptChannels = chans;
  } else if (!existing) out.exemptChannels = [];
  return out;
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

function matchRule(rule, content, channel, user) {
  const meta = rule.triggerMetadata || {};
  const lower = content.toLowerCase();
  if (rule.triggerType === 'KEYWORD') {
    const keywords = meta.keywords || [];
    for (const kw of keywords) {
      if (!kw) continue;
      const re = new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i');
      if (re.test(content)) {
        if ((meta.allowList || []).some((a) => a && lower.includes(a))) return null;
        return kw;
      }
    }
    return null;
  }
  if (rule.triggerType === 'KEYWORD_PRESET') {
    const words = (meta.presets || []).flatMap((p) => PRESET_WORDS[p] || []);
    for (const w of words) {
      if (new RegExp(`(^|[^a-z0-9])${w}($|[^a-z0-9])`, 'i').test(content)) return w;
    }
    return null;
  }
  if (rule.triggerType === 'MENTION_SPAM') {
    const mentions = content.match(mentionRe) || [];
    const total = mentions.length + (/@everyone|@here/i.test(content) ? 1 : 0);
    const limit = meta.mentionTotalLimit || 5;
    return total >= limit ? `${total} mentions` : null;
  }
  if (rule.triggerType === 'SPAM') {
    const key = `${user.id}:${channel.id}`;
    const now = Date.now();
    const windowMs = (meta.cooldownSeconds || 10) * 1000;
    const arr = (spamTracker.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    spamTracker.set(key, arr);
    if (spamTracker.size > 5000) {
      for (const [k, v] of spamTracker) if (!v.length || now - v[v.length - 1] > 3600_000) spamTracker.delete(k);
    }
    const frequency = meta.frequency || 5;
    return arr.length >= frequency ? `${arr.length} messages in ${meta.cooldownSeconds || 10}s` : null;
  }
  if (rule.triggerType === 'LINK') {
    const urls = [...content.matchAll(URL_RE)];
    if (!urls.length) return null;
    const allow = meta.allowList || [];
    for (const m of urls) {
      const host = String(m[1] || '').toLowerCase();
      if (!allow.some((a) => host === a || host.endsWith(`.${a}`))) return m[0];
    }
    return null;
  }
  if (rule.triggerType === 'REGEX') {
    for (const p of meta.patterns || []) {
      try {
        const re = new RegExp(p, 'i');
        const m = re.exec(content);
        if (m) return m[0].slice(0, 120);
      } catch {
        /* ignore invalid stored pattern */
      }
    }
    return null;
  }
  return null;
}

function notifyModerators(guildId, payload) {
  for (const uid of guildMemberIds(guildId)) {
    if (canGuild(guildId, uid, PERMS.MANAGE_GUILD) || canGuild(guildId, uid, PERMS.VIEW_AUDIT_LOG)) {
      sendToUser(uid, payload);
    }
  }
}

/**
 * Evaluate AutoMod rules for a message that's about to be sent.
 * Side effects: alerts rows, timeout, audit, WS events.
 * Returns { blocked, alertIds, message, rule }.
 */
export function runAutomod({ channel, user, content }) {
  if (!channel || !channel.guild_id) return { blocked: false, alertIds: [] };
  const guild = getGuildRow(channel.guild_id);
  if (!guild) return { blocked: false, alertIds: [] };
  const perms = channelPermissions(channel, user.id);
  if (perms & PERMS.ADMINISTRATOR) return { blocked: false, alertIds: [] };
  const userRoleIds = new Set(getMemberRoleIds(guild.id, user.id));
  const parentId = channel.parent_id || null;
  const rules = db
    .prepare('SELECT * FROM automod_rules WHERE guild_id = ? AND enabled = 1 ORDER BY created_at ASC')
    .all(guild.id)
    .map(rulePublic);

  const matched = [];
  for (const rule of rules) {
    if ((rule.exemptRoles || []).some((r) => r === guild.id || userRoleIds.has(r))) continue;
    if ((rule.exemptChannels || []).some((c) => c === channel.id || (parentId && c === parentId))) continue;
    const hit = matchRule(rule, content || '', channel, user);
    if (hit !== null && hit !== undefined) matched.push({ rule, matched: String(hit) });
  }
  if (!matched.length) return { blocked: false, alertIds: [] };

  let blocked = false;
  let blockRule = null;
  const alertIds = [];
  const now = Date.now();
  let timeoutMs = 0;
  let timeoutRule = null;
  const allActions = [];

  const tx = db.transaction(() => {
    for (const { rule, matched: hit } of matched) {
      for (const action of rule.actions || []) {
        allActions.push(action.type);
        if (action.type === 'BLOCK_MESSAGE') {
          blocked = true;
          blockRule = rule;
        }
        if (action.type === 'TIMEOUT') {
          timeoutMs = Math.max(timeoutMs, (action.durationSeconds || 300) * 1000);
          timeoutRule = rule;
        }
      }
      const alertId = snowflake();
      const primary = (rule.actions || []).map((a) => a.type).join(',');
      db.prepare(
        `INSERT INTO automod_alerts (id, guild_id, rule_id, message_id, channel_id, user_id, action_type, matched, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)`
      ).run(alertId, guild.id, rule.id, channel.id, user.id, primary, hit.slice(0, 200), now);
      alertIds.push(alertId);
      writeAudit(guild.id, user.id, 'AUTOMOD_ACTION', rule.id, 'automod_rule', {
        ruleName: rule.name,
        channelId: channel.id,
        matched: hit.slice(0, 200),
        actions: (rule.actions || []).map((a) => a.type),
        blocked: (rule.actions || []).some((a) => a.type === 'BLOCK_MESSAGE'),
      });
    }
    if (timeoutMs > 0) {
      const until = now + timeoutMs;
      const cur = db
        .prepare('SELECT timeout_until FROM guild_members WHERE guild_id = ? AND user_id = ?')
        .get(guild.id, user.id);
      if (!cur?.timeout_until || cur.timeout_until < until) {
        db.prepare('UPDATE guild_members SET timeout_until = ? WHERE guild_id = ? AND user_id = ?').run(
          until,
          guild.id,
          user.id
        );
      }
    }
  });
  tx();

  if (timeoutMs > 0) {
    writeAudit(guild.id, user.id, 'MEMBER_TIMEOUT', user.id, 'member', {
      timeoutUntil: { after: now + timeoutMs },
      automodRuleId: timeoutRule?.id || null,
    });
    const member = memberPublicById(guild.id, user.id);
    if (member) broadcastGuild(guild.id, { type: 'GUILD_MEMBER_UPDATE', data: { guildId: guild.id, member } });
  }

  for (let i = 0; i < matched.length; i++) {
    const { rule, matched: hit } = matched[i];
    notifyModerators(guild.id, {
      type: 'AUTOMOD_ALERT',
      data: {
        id: alertIds[i],
        guildId: guild.id,
        ruleId: rule.id,
        ruleName: rule.name,
        channelId: channel.id,
        userId: user.id,
        actions: (rule.actions || []).map((a) => a.type),
        matched: hit.slice(0, 200),
        createdAt: now,
      },
    });
  }

  return {
    blocked,
    alertIds,
    message: blocked ? `Message blocked by AutoMod (${blockRule?.name || 'rule'})` : null,
    rule: blockRule,
    actions: allActions,
  };
}

export function attachAlertsToMessage(alertIds, messageId) {
  if (!alertIds || !alertIds.length) return;
  const upd = db.prepare('UPDATE automod_alerts SET message_id = ? WHERE id = ?');
  for (const id of alertIds) upd.run(messageId, id);
}
