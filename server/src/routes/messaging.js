import express from 'express';
import { db, getChannelRow, getMessageRow, getGuildRow, getDmMemberIds, isDmMember, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { cleanText, httpError, snowflake } from '../util.js';
import { messagePublic, pollPublic, channelPublic } from '../serialize.js';
import { broadcastChannel, broadcastMessageEvent, broadcastUsers, sendToUser } from '../hub.js';
import { requireChannelAccess, requireChannelPerm, requireMessageWithAccess, assertRulesAccepted } from '../helpers.js';
import { PERMS, canChannel } from '../perms.js';
import { processMentions } from '../notify.js';
import { enforceRateLimit } from '../ratelimit.js';
import { addThreadMember, bumpThreadActivity, isThreadMember } from '../threads.js';

const router = express.Router();

// built-in slash command registry
const BUILTIN_COMMANDS = [
  { name: 'tts', description: 'Send a text-to-speech message', usage: '/tts <message>', builtin: true },
  { name: 'me', description: 'Italicize your message', usage: '/me <action>', builtin: true },
  { name: 'spoiler', description: 'Hide your message behind a spoiler', usage: '/spoiler <text>', builtin: true },
  { name: 'shrug', description: 'Append ¯\\_(ツ)_/¯', usage: '/shrug [text]', builtin: true },
  { name: 'tableflip', description: 'Append (╯°□°）╯︵ ┻━┻', usage: '/tableflip [text]', builtin: true },
  { name: 'unflip', description: 'Append ┬─┬ノ( º _ ºノ)', usage: '/unflip [text]', builtin: true },
  { name: 'nick', description: 'Change your nickname in this server', usage: '/nick <nickname>', builtin: true },
  { name: 'poll', description: 'Create a poll', usage: '/poll <question> | <option1> | <option2>', builtin: true },
  { name: 'gif', description: 'Search for a GIF', usage: '/gif <query>', builtin: true },
  { name: 'join', description: 'Join a voice channel', usage: '/join', builtin: true },
  { name: 'leave', description: 'Leave your voice channel', usage: '/leave', builtin: true },
  { name: 'invite', description: 'Create a server invite', usage: '/invite', builtin: true },
];

router.get('/api/commands', (req, res) => {
  const apps = db.prepare('SELECT * FROM app_commands ORDER BY created_at ASC').all();
  res.json({
    builtins: BUILTIN_COMMANDS,
    application: apps.map((c) => ({
      id: c.id,
      applicationId: c.application_id,
      guildId: c.guild_id || null,
      name: c.name,
      description: c.description || '',
      type: c.type,
    })),
  });
});

// ---------------------------------------------------------------------------
// Forward message
// ---------------------------------------------------------------------------

router.post('/api/messages/:id/forward', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'msg', 120, 60000)) return;
  const { row, channel: source } = requireMessageWithAccess(req.params.id, req.user.id);
  const targetId = String((req.body || {}).targetChannelId || '');
  if (!targetId) throw httpError(400, 'targetChannelId is required');
  const target = requireChannelAccess(targetId, req.user.id);
  if (target.guild_id) requireChannelPerm(target, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  if (target.type === 4) throw httpError(400, 'Cannot forward to a category');
  const sourceAuthor = db.prepare('SELECT * FROM users WHERE id = ?').get(row.author_id);
  const forwardedFrom = {
    messageId: row.id,
    channelId: source.id,
    guildId: source.guild_id || null,
    author: sourceAuthor
      ? { id: sourceAuthor.id, username: sourceAuthor.username, displayName: sourceAuthor.display_name || sourceAuthor.username }
      : null,
  };
  let embeds = '[]';
  try {
    embeds = JSON.stringify(JSON.parse(row.embeds || '[]'));
  } catch {
    embeds = '[]';
  }
  const id = snowflake();
  const now = Date.now();
  db.prepare(
    `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, embeds, forwarded_from)
     VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL, ?, ?)`
  ).run(id, target.id, req.user.id, row.content || '', now, embeds, JSON.stringify(forwardedFrom));
  const fresh = getMessageRow(id);
  processMentions(fresh, target);
  broadcastMessageEvent(target, 'MESSAGE_CREATE', fresh);
  res.status(201).json(messagePublic(fresh, req.user.id));
});

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

function requirePollAccess(pollId, userId) {
  const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
  if (!poll) throw httpError(404, 'Unknown Poll');
  const channel = requireChannelAccess(poll.channel_id, userId);
  return { poll, channel };
}

function emitPoll(pollRow) {
  const channel = getChannelRow(pollRow.channel_id);
  if (!channel) return;
  broadcastChannel(channel, {
    type: 'POLL_UPDATE',
    data: { poll: pollPublic(pollRow, null), messageId: pollRow.message_id, channelId: channel.id, guildId: channel.guild_id || null },
  });
}

router.post('/api/channels/:id/polls', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'poll', 30, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  assertRulesAccepted(channel, req.user);
  if (channel.guild_id) requireChannelPerm(channel, req.user.id, PERMS.SEND_MESSAGES, 'Missing Access');
  if (channel.guild_id && !canChannel(channel, req.user.id, PERMS.CREATE_POLLS)) {
    throw httpError(403, 'Missing Permissions');
  }
  const body = req.body || {};
  const question = cleanText(body.question, { min: 1, max: 300, field: 'question' });
  const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
  if (rawAnswers.length < 2 || rawAnswers.length > 10) throw httpError(400, 'Polls need 2-10 answers');
  const answers = rawAnswers.map((a, i) => {
    const text = typeof a === 'string' ? a : a && a.text;
    const clean = cleanText(text, { min: 1, max: 100, field: `answers[${i}]` });
    const emoji = a && typeof a === 'object' && typeof a.emoji === 'string' ? a.emoji.slice(0, 32) : null;
    return { id: String(i + 1), text: clean, emoji };
  });
  let durationSeconds = body.durationSeconds !== undefined ? Number(body.durationSeconds) : null;
  if (durationSeconds === null && body.durationHours !== undefined) durationSeconds = Number(body.durationHours) * 3600;
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) durationSeconds = 24 * 3600;
  if (durationSeconds < 60 || durationSeconds > 30 * 24 * 3600) {
    throw httpError(400, 'Poll duration must be between 60 seconds and 30 days');
  }
  const now = Date.now();
  const messageId = snowflake();
  const pollId = snowflake();
  const content = typeof body.content === 'string' && body.content.trim() ? body.content.trim().slice(0, 2000) : question;
  const create = db.transaction(() => {
    db.prepare(
      `INSERT INTO messages (id, channel_id, author_id, content, type, created_at, edited_at, reference_id, attachments, reply_to, nonce, embeds)
       VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, '[]', NULL, NULL, '[]')`
    ).run(messageId, channel.id, req.user.id, content, now);
    db.prepare(
      `INSERT INTO polls (id, message_id, channel_id, guild_id, question, answers, multiselect, anonymous, expires_at, ended_at, creator_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      pollId,
      messageId,
      channel.id,
      channel.guild_id || null,
      question,
      JSON.stringify(answers),
      body.multiselect ? 1 : 0,
      body.anonymous ? 1 : 0,
      now + durationSeconds * 1000,
      req.user.id,
      now
    );
  });
  create();
  const msgRow = getMessageRow(messageId);
  if ([11, 12].includes(channel.type)) {
    if (!isThreadMember(channel.id, req.user.id)) addThreadMember(channel.id, req.user.id);
    bumpThreadActivity(getChannelRow(channel.id));
  }
  processMentions(msgRow, channel);
  broadcastMessageEvent(channel, 'MESSAGE_CREATE', msgRow);
  res.status(201).json({ message: messagePublic(msgRow, req.user.id), poll: pollPublic(db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId), req.user.id) });
});

router.get('/api/polls/:pollId', authRequired, (req, res) => {
  const { poll } = requirePollAccess(req.params.pollId, req.user.id);
  res.json(pollPublic(poll, req.user.id));
});

router.put('/api/polls/:pollId/votes', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'pollvote', 120, 60000)) return;
  const { poll } = requirePollAccess(req.params.pollId, req.user.id);
  if (poll.ended_at || (poll.expires_at && poll.expires_at <= Date.now())) throw httpError(400, 'Poll has ended');
  let answers = JSON.parse(poll.answers || '[]').map((a) => String(a.id));
  const body = req.body || {};
  const ids = Array.isArray(body.answerIds) ? body.answerIds.map(String) : body.answerId !== undefined ? [String(body.answerId)] : [];
  if (!ids.length) throw httpError(400, 'answerId or answerIds is required');
  if (ids.some((id) => !answers.includes(id))) throw httpError(400, 'Invalid answer id');
  if (!poll.multiselect && new Set(ids).size > 1) throw httpError(400, 'This poll does not allow multiple selections');
  const unique = [...new Set(ids)];
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').run(poll.id, req.user.id);
    const ins = db.prepare('INSERT INTO poll_votes (poll_id, user_id, answer_id, created_at) VALUES (?, ?, ?, ?)');
    for (const id of unique) ins.run(poll.id, req.user.id, id, Date.now());
  });
  tx();
  emitPoll(poll);
  res.json(pollPublic(poll, req.user.id));
});

router.delete('/api/polls/:pollId/votes', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'pollvote', 120, 60000)) return;
  const { poll } = requirePollAccess(req.params.pollId, req.user.id);
  if (poll.ended_at || (poll.expires_at && poll.expires_at <= Date.now())) throw httpError(400, 'Poll has ended');
  db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').run(poll.id, req.user.id);
  emitPoll(poll);
  res.json(pollPublic(poll, req.user.id));
});

router.post('/api/polls/:pollId/close', authRequired, (req, res) => {
  const { poll, channel } = requirePollAccess(req.params.pollId, req.user.id);
  const allowed = poll.creator_id === req.user.id || (channel.guild_id && canChannel(channel, req.user.id, PERMS.MANAGE_MESSAGES));
  if (!allowed) throw httpError(403, 'Missing Permissions');
  if (!poll.ended_at) db.prepare('UPDATE polls SET ended_at = ? WHERE id = ?').run(Date.now(), poll.id);
  if (channel.guild_id) writeAudit(channel.guild_id, req.user.id, 'POLL_CLOSE', poll.id, 'poll', { question: poll.question });
  const fresh = db.prepare('SELECT * FROM polls WHERE id = ?').get(poll.id);
  emitPoll(fresh);
  res.json(pollPublic(fresh, req.user.id));
});

// ---------------------------------------------------------------------------
// Bookmarks / favorites
// ---------------------------------------------------------------------------

router.get('/api/users/@me/bookmarks', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT b.message_id, b.channel_id, b.created_at AS bookmarked_at, m.* FROM bookmarks b JOIN messages m ON m.id = b.message_id WHERE b.user_id = ? ORDER BY b.created_at DESC')
    .all(req.user.id);
  const out = [];
  for (const row of rows) {
    const channel = getChannelRow(row.channel_id);
    if (!channel) continue;
    try {
      if (channel.guild_id) {
        if (!canChannel(channel, req.user.id, PERMS.VIEW_CHANNEL)) continue;
      } else if (!isDmMember(channel.id, req.user.id)) continue;
      const msg = messagePublic(row, req.user.id);
      out.push({ message: msg, channelId: row.channel_id, bookmarkedAt: row.bookmarked_at });
    } catch {
      /* skip */
    }
  }
  res.json(out);
});

router.put('/api/messages/:id/bookmark', authRequired, (req, res) => {
  const { row } = requireMessageWithAccess(req.params.id, req.user.id);
  const body = req.body || {};
  const hasReminder = Object.prototype.hasOwnProperty.call(body, 'reminderAt');
  let reminderAt = null;
  if (hasReminder && body.reminderAt !== null && body.reminderAt !== '') {
    const n = Number(body.reminderAt);
    if (!Number.isFinite(n) || n <= Date.now()) throw httpError(400, 'reminderAt must be a future timestamp');
    reminderAt = Math.trunc(n);
  }
  const existing = db.prepare('SELECT * FROM bookmarks WHERE user_id = ? AND message_id = ?').get(req.user.id, row.id);
  if (existing) {
    if (hasReminder) {
      db.prepare('UPDATE bookmarks SET reminder_at = ?, reminder_fired = 0 WHERE user_id = ? AND message_id = ?').run(
        reminderAt,
        req.user.id,
        row.id
      );
    }
  } else {
    db.prepare(
      'INSERT INTO bookmarks (user_id, message_id, channel_id, created_at, reminder_at, reminder_fired) VALUES (?, ?, ?, ?, ?, 0)'
    ).run(req.user.id, row.id, row.channel_id, Date.now(), reminderAt);
  }
  res.status(204).end();
});

router.delete('/api/messages/:id/bookmark', authRequired, (req, res) => {
  requireMessageWithAccess(req.params.id, req.user.id);
  db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND message_id = ?').run(req.user.id, req.params.id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Group DM members
// ---------------------------------------------------------------------------

function requireGroupDmChannel(channel, userId) {
  if (!channel) throw httpError(404, 'Unknown Channel');
  if (channel.guild_id) {
    const member = db.prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?').get(channel.guild_id, userId);
    if (!member || !canChannel(channel, userId, PERMS.VIEW_CHANNEL)) throw httpError(403, 'Missing Access');
    throw httpError(400, 'Not a group DM');
  }
  if (!isDmMember(channel.id, userId)) throw httpError(403, 'Missing Access');
  if (channel.type !== 3) throw httpError(400, 'Not a group DM');
  return channel;
}

router.post('/api/channels/:id/members', authRequired, (req, res) => {
  const channel = requireGroupDmChannel(getChannelRow(req.params.id), req.user.id);
  if (channel.owner_id !== req.user.id) throw httpError(403, 'Only the group owner can add members');
  const targetId = String((req.body || {}).userId || '');
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!target) throw httpError(404, 'Unknown User');
  const ids = getDmMemberIds(channel.id);
  if (ids.length >= 25) throw httpError(400, 'Group DMs support up to 25 members');
  db.prepare('INSERT OR IGNORE INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(channel.id, targetId, Date.now());
  const payload = channelPublic(getChannelRow(channel.id));
  broadcastUsers([...ids, targetId], { type: 'CHANNEL_UPDATE', data: payload });
  res.status(204).end();
});

router.delete('/api/channels/:id/members/:userId', authRequired, (req, res) => {
  const channel = requireGroupDmChannel(getChannelRow(req.params.id), req.user.id);
  if (channel.owner_id !== req.user.id && req.params.userId !== req.user.id) throw httpError(403, 'Missing Permissions');
  db.prepare('DELETE FROM dm_members WHERE channel_id = ? AND user_id = ?').run(channel.id, req.params.userId);
  const payload = channelPublic(getChannelRow(channel.id));
  const remaining = getDmMemberIds(channel.id);
  broadcastUsers(remaining, { type: 'CHANNEL_UPDATE', data: payload });
  sendToUser(req.params.userId, { type: 'CHANNEL_DELETE', data: { id: channel.id, channelId: channel.id, guildId: null } });
  res.status(204).end();
});

export default router;
