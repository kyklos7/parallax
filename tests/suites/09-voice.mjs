import { assert, eq, includes } from '../lib/harness.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  registerUser,
  sleep,
  wsClient,
} from '../lib/p2.mjs';

export default async function voiceSuite({ world, browser: _browser, t }) {
  const v1 = await registerUser(world, 'voc1', 'Voice One');
  const v2 = await registerUser(world, 'voc2', 'Voice Two');
  const v3 = await registerUser(world, 'voc3', 'Voice Three');
  const outsider = await registerUser(world, 'voc4', 'Voice Outsider');
  const guild = await createGuild(world, v1, 'Voice');
  await addMember(world, guild, v1, v2);
  await addMember(world, guild, v1, v3);
  const clients = [];

  try {
    const chRes = await createChannel(world, v1.token, guild.id, {
      name: `qa-voice-${world.tag}`,
      type: 2,
    });
    eq(chRes.status, 201, 'voice channel create');
    const voice = chRes.data;
    eq(voice.type, 2, 'voice channel type');

    const [c1, c2, c3, cOut] = await Promise.all([
      wsClient(world, v1.token),
      wsClient(world, v2.token),
      wsClient(world, v3.token),
      wsClient(world, outsider.token),
    ]);
    clients.push(c1, c2, c3, cOut);

    await t.check('[F1] VOICE_JOIN emits VOICE_STATE_LIST + VOICE_STATE_UPDATE', async () => {
      c1.clear();
      c2.clear();
      c1.send('VOICE_JOIN', { guildId: guild.id, channelId: voice.id });
      const list1 = await c1.waitFor((f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === voice.id, {
        timeout: 8000,
        label: 'VOICE_STATE_LIST(v1)',
      });
      assert(
        list1.data.states.some((s) => s.userId === v1.user.id && s.channelId === voice.id),
        'v1 state missing from state list'
      );
      const up1 = await c2.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === v1.user.id && f.data?.channelId === voice.id,
        { timeout: 8000, label: 'VOICE_STATE_UPDATE(v1)' }
      );
      eq(up1.data.guildId, guild.id, 'voice state guildId');
      return `v1 joined ${voice.id}; state list + update delivered`;
    });

    await t.check('[F1] second user join, VOICE_STATE_LIST has both states', async () => {
      c1.clear();
      c2.clear();
      c2.send('VOICE_JOIN', { guildId: guild.id, channelId: voice.id });
      const list2 = await c2.waitFor((f) => f.type === 'VOICE_STATE_LIST' && f.data?.channelId === voice.id, {
        timeout: 8000,
        label: 'VOICE_STATE_LIST(v2)',
      });
      const ids = list2.data.states.map((s) => s.userId);
      assert(ids.includes(v1.user.id) && ids.includes(v2.user.id), `state list ids: ${ids.join(',')}`);
      await c1.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === v2.user.id && f.data?.channelId === voice.id,
        { timeout: 8000, label: 'VOICE_STATE_UPDATE(v2)' }
      );
      return `2 states in VOICE_STATE_LIST for v2`;
    });

    await t.check('[F2] VOICE_STATE_UPDATE selfMute propagates', async () => {
      c2.clear();
      c1.send('VOICE_STATE_UPDATE', { selfMute: true });
      const upd = await c2.waitFor(
        (f) => f.type === 'VOICE_STATE_UPDATE' && f.data?.userId === v1.user.id && f.data?.selfMute === true,
        { timeout: 8000, label: 'VOICE_STATE_UPDATE(selfMute)' }
      );
      eq(upd.data.selfMute, true, 'selfMute');
      c1.send('VOICE_STATE_UPDATE', { selfMute: false });
      return 'v2 observed selfMute=true';
    });

    await t.check('[F1] VOICE_SIGNAL relayed between voice peers only', async () => {
      c1.clear();
      c3.clear();
      const payload = { type: 'offer', sdp: `qa-sdp-${world.tag}` };
      c2.send('VOICE_SIGNAL', { toUserId: v1.user.id, data: payload });
      const sig = await c1.waitFor(
        (f) => f.type === 'VOICE_SIGNAL' && f.data?.fromUserId === v2.user.id,
        { timeout: 8000, label: 'VOICE_SIGNAL' }
      );
      eq(sig.data.data?.sdp, payload.sdp, 'signal payload');
      eq(sig.data.data?.type, 'offer', 'signal type');
      await sleep(400);
      assert(
        !c3.frames.some((f) => f.type === 'VOICE_SIGNAL'),
        'non-participant v3 received VOICE_SIGNAL'
      );
      return 'offer relayed v2→v1; v3 saw 0 signals';
    });

    await t.check('[F1][K2] voice permission gating + non-participant signal error', async () => {
      cOut.clear();
      cOut.send('VOICE_JOIN', { guildId: guild.id, channelId: voice.id });
      const err = await cOut.waitFor((f) => f.type === 'ERROR', { timeout: 8000, label: 'outsider ERROR' });
      includes(String(err.data?.message || ''), 'Missing Access', 'outsider voice error');

      c3.clear();
      c3.send('VOICE_SIGNAL', { toUserId: v1.user.id, data: { type: 'offer', sdp: 'nope' } });
      const err3 = await c3.waitFor(
        (f) => f.type === 'ERROR' && String(f.data?.message || '').includes('Not in voice'),
        { timeout: 8000, label: 'not-in-voice ERROR' }
      );
      includes(String(err3.data?.message || ''), 'Not in voice', 'signal error');
      return 'non-member join → Missing Access; non-voice signal → Not in voice';
    });

    await t.check('[F1] VOICE_LEAVE + disconnect cleans up state', async () => {
      c2.clear();
      c1.send('VOICE_LEAVE', {});
      const left = await c2.waitFor(
        (f) =>
          f.type === 'VOICE_STATE_UPDATE' &&
          f.data?.userId === v1.user.id &&
          f.data?.channelId === null,
        { timeout: 8000, label: 'VOICE_LEAVE update' }
      );
      eq(left.data.channelId, null, 'left channelId');

      c1.clear();
      await c2.close();
      const gone = await c1.waitFor(
        (f) =>
          f.type === 'VOICE_STATE_UPDATE' &&
          f.data?.userId === v2.user.id &&
          f.data?.channelId === null,
        { timeout: 8000, label: 'disconnect cleanup' }
      );
      eq(gone.data.channelId, null, 'disconnect channelId');
      return 'leave broadcast null; socket close broadcast null';
    });
  } finally {
    for (const c of clients) {
      try {
        await c.close();
      } catch {
        /* ignore */
      }
    }
  }
}
