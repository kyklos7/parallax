import express from 'express';
import { db, getChannelRow, getMessageRow, isMember, dmRequestBlocks } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import { messagePublic, visibleChannelsForUser } from '../serialize.js';
import { requireChannelAccess, requireGuildMember } from '../helpers.js';
import { PERMS, canChannel } from '../perms.js';

const router = express.Router();

function escapeLike(s) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function parseCursor(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (/^\d{10,}$/.test(String(value))) {
    const row = getMessageRow(String(value));
    if (row) return row.created_at;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw httpError(400, `Invalid ${field} cursor`);
  return Math.trunc(n);
}

function parseDuring(value) {
  const s = String(value || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return { start, end: start + 24 * 60 * 60 * 1000 };
  }
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, 1);
    const end = Date.UTC(Number(m[1]), Number(m[2]), 1);
    return { start, end };
  }
  throw httpError(400, 'during must be YYYY-MM-DD or YYYY-MM');
}

function runSearch(req, { channelIds, fixedChannelId = null }) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const terms = q ? q.split(/\s+/).filter(Boolean).slice(0, 10) : [];
  const from = typeof req.query.from === 'string' && req.query.from ? req.query.from.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const inList = typeof req.query.in === 'string' && req.query.in ? req.query.in.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const mentions = typeof req.query.mentions === 'string' && req.query.mentions ? req.query.mentions.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const has = typeof req.query.has === 'string' && req.query.has ? req.query.has.toLowerCase() : null;
  const pinned = req.query.pinned === 'true' || req.query.pinned === '1';
  const links = req.query.links === 'true' || req.query.links === '1';
  const files = req.query.files === 'true' || req.query.files === '1';
  const before = parseCursor(req.query.before, 'before');
  const after = parseCursor(req.query.after, 'after');
  const during = req.query.during ? parseDuring(req.query.during) : null;
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '25'), 10) || 25));
  const offset = Math.min(5000, Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0));
  const withContext = req.query.context !== 'false' && req.query.context !== '0';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : terms.length ? 'relevance' : 'recent';
  const scope = typeof req.query.scope === 'string' ? req.query.scope : null;

  const filtersPresent = !!(q || from.length || inList.length || mentions.length || has || pinned || links || files || during || before || after || (req.query.author_type && String(req.query.author_type).trim()));
  if (!filtersPresent) throw httpError(400, 'q or at least one filter is required');

  let allowed = channelIds;
  if (inList.length) {
    // `in:` accepts channel ids OR channel/thread names (case-insensitive substring; optional leading #).
    const matched = new Set();
    const nameTokens = [];
    for (const rawTok of inList) {
      const raw = String(rawTok || '').trim();
      if (!raw) continue;
      if (channelIds.has(raw)) matched.add(raw);
      const tok = raw.replace(/^#/, '').toLowerCase();
      if (tok && !channelIds.has(raw)) nameTokens.push(tok);
    }
    if (nameTokens.length) {
      const ids = [...channelIds];
      if (ids.length) {
        const rows = db
          .prepare(`SELECT id, name FROM channels WHERE id IN (${ids.map(() => '?').join(',')})`)
          .all(...ids);
        for (const row of rows) {
          const lname = String(row.name || '').toLowerCase();
          if (nameTokens.some((t) => lname === t || lname.includes(t))) matched.add(row.id);
        }
      }
    }
    allowed = new Set([...channelIds].filter((id) => matched.has(id)));
    if (fixedChannelId && !allowed.has(fixedChannelId)) allowed = new Set();
  }
  if (fixedChannelId) allowed = new Set([...allowed].filter((id) => id === fixedChannelId));
  if (!allowed.size) return { total: 0, messages: [], results: [] };

  const where = [];
  const params = [];
  where.push(`m.channel_id IN (${[...allowed].map(() => '?').join(',')})`);
  params.push(...allowed);
  let fromSql = 'FROM messages m';
  let useFts = false;
  let ftsQuery = null;
  if (terms.length) {
    const candidate = terms.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' AND ');
    try {
      db.prepare('SELECT 1 AS ok FROM messages_fts WHERE messages_fts MATCH ? LIMIT 1').get(candidate);
      useFts = true;
      ftsQuery = candidate;
    } catch {
      useFts = false;
    }
  }
  if (useFts) {
    fromSql = 'FROM messages m JOIN messages_fts ON messages_fts.rowid = m.rowid';
    where.push('messages_fts MATCH ?');
    params.push(ftsQuery);
  } else {
    for (const term of terms) {
      where.push("m.content LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(term)}%`);
    }
  }
  if (from.length) {
    where.push(`m.author_id IN (${from.map(() => '?').join(',')})`);
    params.push(...from);
  }
  for (const uid of mentions) {
    where.push("(m.content LIKE ? ESCAPE '\\' OR m.content LIKE ? ESCAPE '\\')");
    params.push(`%<@${escapeLike(uid)}>%`, `%<@!${escapeLike(uid)}>%`);
  }
  if (pinned) where.push('EXISTS (SELECT 1 FROM pins p WHERE p.message_id = m.id)');
  if (links) where.push("m.content LIKE '%http%'");
  if (files) {
    where.push('EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)');
  }
  if (has) {
    if (has === 'link' || has === 'embed') where.push("m.content LIKE '%http%'");
    else if (has === 'file' || has === 'attachment' || has === 'sticker') {
      where.push('EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)');
    } else if (has === 'image') {
      where.push("EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.content_type LIKE 'image/%')");
    } else if (has === 'video') {
      where.push("EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.content_type LIKE 'video/%')");
    } else if (has === 'sound' || has === 'audio') {
      where.push("EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.content_type LIKE 'audio/%')");
    } else if (has === 'mention') {
      where.push("m.content LIKE '%<@%'");
    } else if (has === 'poll') {
      where.push('EXISTS (SELECT 1 FROM polls p WHERE p.message_id = m.id)');
    } else if (has === 'forward') {
      where.push('m.forwarded_from IS NOT NULL');
    } else throw httpError(400, 'Invalid has value');
  }
  const authorType = typeof req.query.author_type === 'string' ? req.query.author_type.toLowerCase() : '';
  if (authorType === 'bot') {
    where.push('EXISTS (SELECT 1 FROM users u WHERE u.id = m.author_id AND u.is_bot = 1)');
  } else if (authorType === 'webhook') {
    where.push('m.webhook_id IS NOT NULL');
  } else if (authorType === 'user') {
    where.push("m.webhook_id IS NULL AND EXISTS (SELECT 1 FROM users u WHERE u.id = m.author_id AND COALESCE(u.is_bot, 0) = 0)");
  }
  if (before !== null) {
    where.push('m.created_at < ?');
    params.push(before);
  }
  if (after !== null) {
    where.push('m.created_at > ?');
    params.push(after);
  }
  if (during) {
    where.push('m.created_at >= ? AND m.created_at < ?');
    params.push(during.start, during.end);
  }

  const whereSql = where.join(' AND ');
  const total = db
    .prepare(`SELECT COUNT(*) AS n ${fromSql} WHERE ${whereSql}`)
    .get(...params).n;
  const orderSql =
    useFts && sort === 'relevance'
      ? 'ORDER BY bm25(messages_fts) ASC, m.created_at DESC, m.id DESC'
      : 'ORDER BY m.created_at DESC, m.id DESC';
  const rows = db
    .prepare(`SELECT m.* ${fromSql} WHERE ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  const messages = rows.map((r) => messagePublic(r, req.user.id));
  const results = rows.map((row, i) => {
    let context = null;
    if (withContext) {
      const beforeRows = db
        .prepare(
          `SELECT * FROM messages WHERE channel_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
           ORDER BY created_at DESC, id DESC LIMIT 2`
        )
        .all(row.channel_id, row.created_at, row.created_at, row.id);
      const afterRows = db
        .prepare(
          `SELECT * FROM messages WHERE channel_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
           ORDER BY created_at DESC, id DESC LIMIT 2`
        )
        .all(row.channel_id, row.created_at, row.created_at, row.id);
      context = {
        before: beforeRows.map((r) => messagePublic(r, req.user.id)),
        after: afterRows.map((r) => messagePublic(r, req.user.id)),
      };
    }
    return { message: messages[i], context };
  });
  return { total, messages, results };
}

router.get('/api/guilds/:id/search', authRequired, (req, res) => {
  requireGuildMember(req.params.id, req.user.id);
  const channelIds = new Set(
    visibleChannelsForUser(req.params.id, req.user.id)
      .filter((ch) => ![4].includes(ch.type) && canChannel(ch, req.user.id, PERMS.READ_MESSAGE_HISTORY))
      .map((ch) => ch.id)
  );
  const out = runSearch(req, { channelIds });
  res.json({ ...out, guildId: req.params.id });
});

router.get('/api/channels/:id/search', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  if (channel.guild_id && !canChannel(channel, req.user.id, PERMS.READ_MESSAGE_HISTORY)) {
    throw httpError(403, 'Missing Access');
  }
  if (channel.type === 4) throw httpError(400, 'Cannot search a category');
  const out = runSearch(req, { channelIds: new Set([channel.id]), fixedChannelId: channel.id });
  res.json({ ...out, channelId: channel.id });
});

router.get('/api/users/@me/search', authRequired, (req, res) => {
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const ids = new Set();
  if (scope !== 'guilds') {
    for (const r of db.prepare('SELECT channel_id FROM dm_members WHERE user_id = ?').all(req.user.id)) { if (!dmRequestBlocks(r.channel_id, req.user.id)) ids.add(r.channel_id); }
  }
  if (scope !== 'dm') {
    const guilds = db.prepare('SELECT guild_id FROM guild_members WHERE user_id = ?').all(req.user.id);
    for (const g of guilds) {
      for (const ch of visibleChannelsForUser(g.guild_id, req.user.id)) {
        if (ch.type !== 4 && canChannel(ch, req.user.id, PERMS.READ_MESSAGE_HISTORY)) ids.add(ch.id);
      }
    }
  }
  const out = runSearch(req, { channelIds: ids });
  res.json({ ...out, scope });
});

export default router;
