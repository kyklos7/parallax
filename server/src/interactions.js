import { db, getChannelRow, getUserRow } from './db.js';
import { httpError, snowflake } from './util.js';
import { processMentions } from './notify.js';

export function interactionPublic(row) {
  if (!row) return null;
  let data = {};
  let response = null;
  try {
    data = JSON.parse(row.data || '{}');
  } catch {
    data = {};
  }
  try {
    response = row.response ? JSON.parse(row.response) : null;
  } catch {
    response = null;
  }
  return {
    id: row.id,
    applicationId: row.application_id,
    commandId: row.command_id || null,
    commandName: row.command_name || null,
    guildId: row.guild_id || null,
    channelId: row.channel_id || null,
    userId: row.user_id,
    token: row.token,
    data,
    status: row.status,
    response,
    createdAt: row.created_at,
    respondedAt: row.responded_at || null,
  };
}

export function validateEmbeds(embeds) {
  if (embeds === undefined || embeds === null) return [];
  if (!Array.isArray(embeds)) throw httpError(400, 'embeds must be an array');
  if (embeds.length > 10) throw httpError(400, 'At most 10 embeds');
  const out = embeds.map((e, i) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw httpError(400, `embed ${i} must be an object`);
    const clean = {};
    for (const key of ['title', 'description', 'url', 'image', 'thumbnail', 'footer', 'author', 'fields', 'timestamp', 'color']) {
      if (e[key] !== undefined) clean[key] = e[key];
    }
    if (clean.title && String(clean.title).length > 256) throw httpError(400, 'embed title too long');
    if (clean.description && String(clean.description).length > 4096) throw httpError(400, 'embed description too long');
    return clean;
  });
  if (JSON.stringify(out).length > 6000) throw httpError(400, 'embeds payload too large');
  return out;
}

export function insertSystemishMessage({ channel, authorId, content, embeds = [], webhook = null }) {
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, embeds, webhook_id, webhook_name, webhook_avatar)
     VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL, ?, ?, ?, ?)`
  ).run(
    id,
    channel.id,
    authorId,
    content || '',
    now,
    JSON.stringify(embeds || []),
    webhook ? webhook.webhookId || null : null,
    webhook ? webhook.name || null : null,
    webhook ? webhook.avatar || null : null
  );
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
}

function getInteraction(interactionId, token) {
  const row = db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionId);
  if (!row || row.token !== token) throw httpError(404, 'Unknown Interaction');
  return row;
}

function botUserFor(interactionRow) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(interactionRow.application_id);
  if (!bot) throw httpError(404, 'Unknown Application');
  const user = getUserRow(bot.user_id);
  if (!user) throw httpError(404, 'Unknown Application User');
  return { bot, user };
}

function createResponseMessage(row, data, userId) {
  const channel = getChannelRow(row.channel_id);
  if (!channel) throw httpError(404, 'Unknown Channel');
  const content = typeof data.content === 'string' ? data.content.trim() : '';
  if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');
  const embeds = validateEmbeds(data.embeds);
  if (!content && !embeds.length) throw httpError(400, 'content or embeds is required');
  const messageRow = insertSystemishMessage({ channel, authorId: userId, content, embeds });
  processMentions(messageRow, channel);
  return { channel, messageRow };
}

/** Handle an interaction callback (HTTP or WS). Returns {interaction, channel?, messageRow?}. */
export function respondInteraction(interactionRow, body = {}) {
  if (interactionRow.status !== 'PENDING') throw httpError(409, 'Interaction already acknowledged');
  const type = Number(body.type);
  if (!Number.isFinite(type)) throw httpError(400, 'type is required');
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  const now = Date.now();
  if (type === 1) {
    const response = { type: 1 };
    db.prepare('UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?').run(
      'RESPONDED',
      JSON.stringify(response),
      now,
      interactionRow.id
    );
    return { interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id) };
  }
  if (type === 5) {
    const response = { type: 5 };
    db.prepare('UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?').run(
      'DEFERRED',
      JSON.stringify(response),
      now,
      interactionRow.id
    );
    return { interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id) };
  }
  if (type !== 4) throw httpError(400, 'Unsupported interaction response type (use 4 or 5)');
  const { bot, user } = botUserFor(interactionRow);
  const { channel, messageRow } = createResponseMessage(interactionRow, data, user.id);
  const response = { type: 4, data: { content: messageRow.content, embeds: JSON.parse(messageRow.embeds || '[]'), messageId: messageRow.id } };
  db.prepare(
    'UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?'
  ).run('RESPONDED', JSON.stringify(response), now, interactionRow.id);
  return {
    interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id),
    channel,
    messageRow,
    bot,
  };
}

/** Follow-up message for an interaction (requires token; allowed after type 4 or 5). */
export function followupInteraction(interactionRow, body = {}) {
  const { user } = botUserFor(interactionRow);
  const { channel, messageRow } = createResponseMessage(interactionRow, body, user.id);
  return {
    interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id),
    channel,
    messageRow,
  };
}

export function interactionByToken(interactionId, token) {
  return getInteraction(interactionId, token);
}
