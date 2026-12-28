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
    type: row.interaction_type || 2,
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

export function validateComponents(components) {
  if (components === undefined || components === null) return [];
  if (!Array.isArray(components)) throw httpError(400, 'components must be an array');
  if (components.length > 5) throw httpError(400, 'At most 5 component rows');
  const out = components.map((row, i) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw httpError(400, `components[${i}] must be an object`);
    if (row.type === undefined) throw httpError(400, `components[${i}].type is required`);
    return row;
  });
  if (JSON.stringify(out).length > 4000) throw httpError(400, 'components payload too large');
  return out;
}

export function insertSystemishMessage({ channel, authorId, content, embeds = [], components = [], webhook = null }) {
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, embeds, components, webhook_id, webhook_name, webhook_avatar)
     VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL, ?, ?, ?, ?, ?)`
  ).run(
    id,
    channel.id,
    authorId,
    content || '',
    now,
    JSON.stringify(embeds || []),
    JSON.stringify(components || []),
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
  const components = validateComponents(data.components);
  if (!content && !embeds.length && !components.length) throw httpError(400, 'content, embeds or components is required');
  const messageRow = insertSystemishMessage({ channel, authorId: userId, content, embeds, components });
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
  if (type === 5 || type === 6) {
    const response = { type };
    db.prepare('UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?').run(
      'DEFERRED',
      JSON.stringify(response),
      now,
      interactionRow.id
    );
    return { interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id) };
  }
  if (type === 7) {
    // UPDATE_MESSAGE: update the message a component interaction originated from.
    let rawData = {};
    try {
      rawData = JSON.parse(interactionRow.data || '{}');
    } catch {
      rawData = {};
    }
    const messageId = rawData.message_id || rawData.messageId;
    const msg = messageId ? db.prepare('SELECT * FROM messages WHERE id = ?').get(String(messageId)) : null;
    if (!msg || msg.channel_id !== interactionRow.channel_id) throw httpError(404, 'Unknown Message');
    // UPDATE_MESSAGE may only rewrite the responding application's own bot message.
    const owner = botUserFor(interactionRow);
    if (msg.author_id !== owner.user.id) throw httpError(403, "Cannot edit another user's message");
    const sets = [];
    const args = [];
    const respData = { type: 7, data: { messageId: msg.id } };
    if (Object.prototype.hasOwnProperty.call(data, 'content')) {
      if (typeof data.content !== 'string') throw httpError(400, 'content must be a string');
      const content = data.content.trim();
      if (content.length > 2000) throw httpError(400, 'content must be at most 2000 characters');
      sets.push('content = ?');
      args.push(content);
      respData.data.content = content;
    }
    if (Object.prototype.hasOwnProperty.call(data, 'embeds')) {
      const embeds = validateEmbeds(data.embeds);
      sets.push('embeds = ?');
      args.push(JSON.stringify(embeds));
      respData.data.embeds = embeds;
    }
    if (Object.prototype.hasOwnProperty.call(data, 'components')) {
      const components = validateComponents(data.components);
      sets.push('components = ?');
      args.push(JSON.stringify(components));
      respData.data.components = components;
    }
    if (!sets.length) throw httpError(400, 'content, embeds or components is required');
    sets.push('edited_at = ?');
    args.push(now);
    db.prepare(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`).run(...args, msg.id);
    db.prepare('UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?').run(
      'RESPONDED',
      JSON.stringify(respData),
      now,
      interactionRow.id
    );
    const channel = getChannelRow(msg.channel_id);
    return {
      interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id),
      channel,
      messageRow: db.prepare('SELECT * FROM messages WHERE id = ?').get(msg.id),
      eventType: 'MESSAGE_UPDATE',
    };
  }
  if (type !== 4) throw httpError(400, 'Unsupported interaction response type (use 4, 5, 6 or 7)');
  const { bot, user } = botUserFor(interactionRow);
  const { channel, messageRow } = createResponseMessage(interactionRow, data, user.id);
  const response = { type: 4, data: { content: messageRow.content, embeds: JSON.parse(messageRow.embeds || '[]'), components: JSON.parse(messageRow.components || '[]'), messageId: messageRow.id } };
  db.prepare(
    'UPDATE command_interactions SET status = ?, response = ?, responded_at = ? WHERE id = ?'
  ).run('RESPONDED', JSON.stringify(response), now, interactionRow.id);
  return {
    interaction: db.prepare('SELECT * FROM command_interactions WHERE id = ?').get(interactionRow.id),
    channel,
    messageRow,
    bot,
    eventType: 'MESSAGE_CREATE',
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
