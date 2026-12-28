import express from 'express';
import { getChannelRow, getGuildRow, getUserRow, isMember, writeAudit } from '../db.js';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import { requireChannelAccess, requireChannelPerm, requireGuildMember } from '../helpers.js';
import { PERMS, canModerateTarget, guildBasePermissions, requireGuildPerm } from '../perms.js';
import { enforceRateLimit } from '../ratelimit.js';
import {
  addStageRequest,
  addStageSpeaker,
  disconnectVoiceUser,
  getActivity,
  getStageState,
  getVoiceState,
  moderateVoiceState,
  removeStageRequest,
  removeStageSpeaker,
} from '../hub.js';

const router = express.Router();

function requireStage(channel) {
  if (channel.type !== 13) throw httpError(400, 'Not a stage channel');
}

function canStageModerate(guildId, userId) {
  const base = guildBasePermissions(guildId, userId);
  return !!(base & PERMS.MUTE_MEMBERS) || !!(base & PERMS.MOVE_MEMBERS);
}

// ---------------------------------------------------------------------------
// Guild voice moderation (server mute/deafen/move/disconnect)
// ---------------------------------------------------------------------------

router.patch('/api/guilds/:gid/voice-states/:uid', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'voice-mod', 60, 60000)) return;
  const guild = requireGuildMember(req.params.gid, req.user.id);
  const targetId = req.params.uid;
  const body = req.body || {};
  const hasMute = Object.prototype.hasOwnProperty.call(body, 'mute');
  const hasDeaf = Object.prototype.hasOwnProperty.call(body, 'deaf');
  const hasMove = Object.prototype.hasOwnProperty.call(body, 'channelId');
  if (!hasMute && !hasDeaf && !hasMove) throw httpError(400, 'mute, deaf or channelId is required');
  if (hasMute) requireGuildPerm(guild.id, req.user.id, PERMS.MUTE_MEMBERS);
  if (hasDeaf) requireGuildPerm(guild.id, req.user.id, PERMS.DEAFEN_MEMBERS);
  if (hasMove) requireGuildPerm(guild.id, req.user.id, PERMS.MOVE_MEMBERS);
  const cur = getVoiceState(targetId);
  if (!cur || cur.guildId !== guild.id) throw httpError(404, 'User not in voice');
  if (!canModerateTarget(req.user.id, guild.id, targetId)) throw httpError(403, 'Missing Permissions');

  if (hasMove && body.channelId === null) {
    disconnectVoiceUser(guild.id, targetId);
    writeAudit(guild.id, req.user.id, 'VOICE_DISCONNECT', targetId, 'member', { channelId: cur.channelId });
    res.json({ userId: targetId, channelId: null });
    return;
  }
  const patch = {};
  if (hasMute) patch.mute = !!body.mute;
  if (hasDeaf) patch.deaf = !!body.deaf;
  if (hasMove) patch.channelId = String(body.channelId);
  const out = moderateVoiceState(guild.id, targetId, patch);
  if (!out) throw httpError(404, 'User not in voice');
  if (out.error) throw httpError(400, out.error);
  if (hasMute) writeAudit(guild.id, req.user.id, 'VOICE_MUTE', targetId, 'member', { mute: { after: !!body.mute } });
  if (hasDeaf) writeAudit(guild.id, req.user.id, 'VOICE_DEAF', targetId, 'member', { deaf: { after: !!body.deaf } });
  if (hasMove) writeAudit(guild.id, req.user.id, 'VOICE_MOVE', targetId, 'member', { from: cur.channelId, to: out.channelId });
  res.json(out);
});

router.delete('/api/guilds/:gid/voice-states/:uid', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'voice-mod', 60, 60000)) return;
  const guild = requireGuildMember(req.params.gid, req.user.id);
  requireGuildPerm(guild.id, req.user.id, PERMS.MOVE_MEMBERS);
  const targetId = req.params.uid;
  const cur = getVoiceState(targetId);
  if (!cur || cur.guildId !== guild.id) throw httpError(404, 'User not in voice');
  if (!canModerateTarget(req.user.id, guild.id, targetId)) throw httpError(403, 'Missing Permissions');
  disconnectVoiceUser(guild.id, targetId);
  writeAudit(guild.id, req.user.id, 'VOICE_DISCONNECT', targetId, 'member', { channelId: cur.channelId });
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Stage channels
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/stage', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  res.json(getStageState(channel.id));
});

router.post('/api/channels/:id/stage/request', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'stage', 60, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  requireChannelPerm(channel, req.user.id, PERMS.REQUEST_TO_SPEAK, 'Missing Permissions');
  const st = getVoiceState(req.user.id);
  if (!st || st.channelId !== channel.id) throw httpError(400, 'Join the stage channel first');
  if (!st.suppress) throw httpError(400, 'Already a speaker');
  res.json(addStageRequest(channel.id, req.user.id));
});

router.delete('/api/channels/:id/stage/request', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  res.json(removeStageRequest(channel.id, req.user.id));
});

router.patch('/api/channels/:id/stage/requests/:uid', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'stage', 60, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  if (!channel.guild_id) throw httpError(400, 'Stage channels are guild-only');
  if (!canStageModerate(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Permissions');
  const targetId = req.params.uid;
  if (!canModerateTarget(req.user.id, channel.guild_id, targetId)) throw httpError(403, 'Missing Permissions');
  const approve = (req.body || {}).approve !== false && (req.body || {}).approve !== 0;
  const state = getStageState(channel.id);
  if (!state.requests.some((r) => r.userId === targetId) && approve) {
    throw httpError(404, 'Unknown speak request');
  }
  if (approve) {
    const out = addStageSpeaker(channel.id, targetId);
    if (!out.ok) throw httpError(400, out.reason);
    writeAudit(channel.guild_id, req.user.id, 'STAGE_SPEAKER_ADD', targetId, 'member', { channelId: channel.id });
    res.json(out.state);
    return;
  }
  writeAudit(channel.guild_id, req.user.id, 'STAGE_REQUEST_DENY', targetId, 'member', { channelId: channel.id });
  res.json(removeStageRequest(channel.id, targetId));
});

router.post('/api/channels/:id/stage/speakers/:uid', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'stage', 60, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  if (!channel.guild_id) throw httpError(400, 'Stage channels are guild-only');
  if (!canStageModerate(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Permissions');
  if (!canModerateTarget(req.user.id, channel.guild_id, req.params.uid)) throw httpError(403, 'Missing Permissions');
  const out = addStageSpeaker(channel.id, req.params.uid);
  if (!out.ok) throw httpError(400, out.reason);
  writeAudit(channel.guild_id, req.user.id, 'STAGE_SPEAKER_ADD', req.params.uid, 'member', { channelId: channel.id });
  res.json(out.state);
});

router.delete('/api/channels/:id/stage/speakers/:uid', authRequired, (req, res) => {
  if (enforceRateLimit(req, res, 'stage', 60, 60000)) return;
  const channel = requireChannelAccess(req.params.id, req.user.id);
  requireStage(channel);
  if (!channel.guild_id) throw httpError(400, 'Stage channels are guild-only');
  if (!canStageModerate(channel.guild_id, req.user.id)) throw httpError(403, 'Missing Permissions');
  if (!canModerateTarget(req.user.id, channel.guild_id, req.params.uid)) throw httpError(403, 'Missing Permissions');
  const out = removeStageSpeaker(channel.id, req.params.uid);
  if (!out.ok) throw httpError(400, out.reason);
  writeAudit(channel.guild_id, req.user.id, 'STAGE_SPEAKER_REMOVE', req.params.uid, 'member', { channelId: channel.id });
  res.json(out.state);
});

// ---------------------------------------------------------------------------
// Activity state (REST read for sync; mutations over WS)
// ---------------------------------------------------------------------------

router.get('/api/channels/:id/activity', authRequired, (req, res) => {
  const channel = requireChannelAccess(req.params.id, req.user.id);
  res.json({ channelId: channel.id, activity: getActivity(channel.id) });
});

export default router;
