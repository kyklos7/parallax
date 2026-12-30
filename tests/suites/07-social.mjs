import { assert, eq, includes } from '../lib/harness.mjs';
import { api, qaMailbox } from '../lib/helpers.mjs';
import { postMessage, registerUser, wsClient } from '../lib/p2.mjs';

export default async function socialSuite({ world, browser: _browser, t }) {
  const s1 = await registerUser(world, 'soc1', 'Social One');
  const s2 = await registerUser(world, 'soc2', 'Social Two');
  const s3 = await registerUser(world, 'soc3', 'Social Three');
  const clients = [];

  try {
    await t.check('[B2] friend request + accept (mutual friends)', async () => {
      const req = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: s1.token,
        body: { username: s2.username },
      });
      eq(req.status, 201, 'send friend request');
      eq(req.data.status, 'pending', 'request status');
      const incoming = await api(world, '/api/friends', { token: s2.token });
      eq(incoming.status, 200, 'GET friends as recipient');
      assert(
        incoming.data.incoming.some((r) => r.id === req.data.id && r.from.id === s1.user.id),
        'request missing from incoming'
      );
      const accepted = await api(world, `/api/friends/requests/${req.data.id}/accept`, {
        method: 'POST',
        token: s2.token,
        body: {},
      });
      eq(accepted.status, 200, 'accept friend request');
      eq(accepted.data.user.id, s1.user.id, 'accepted user');
      const f1 = await api(world, '/api/friends', { token: s1.token });
      const f2 = await api(world, '/api/friends', { token: s2.token });
      assert(f1.data.friends.some((f) => f.user.id === s2.user.id), 'S1 friends missing S2');
      assert(f2.data.friends.some((f) => f.user.id === s1.user.id), 'S2 friends missing S1');
      return `request ${req.data.id} accepted; mutual friends`;
    });

    await t.check('[B2] friend request decline', async () => {
      const req = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: s2.token,
        body: { username: s3.username },
      });
      eq(req.status, 201, 'send request S2→S3');
      const dec = await api(world, `/api/friends/requests/${req.data.id}/decline`, {
        method: 'POST',
        token: s3.token,
        body: {},
      });
      eq(dec.status, 204, 'decline request');
      const list = await api(world, '/api/friends', { token: s2.token });
      assert(!list.data.outgoing.some((r) => r.id === req.data.id), 'declined request still outgoing');
      assert(!list.data.friends.some((f) => f.user.id === s3.user.id), 'unexpected friendship');
      return 'declined 204; no friendship';
    });

    await t.check('[B5] block removes friendship and blocks DMs/friend requests', async () => {
      const block = await api(world, `/api/blocks/${s2.user.id}`, { method: 'PUT', token: s1.token });
      eq(block.status, 204, 'block S2');
      const blocks = await api(world, '/api/blocks', { token: s1.token });
      assert(blocks.data.some((b) => b.user.id === s2.user.id), 'block list missing S2');
      const friends = await api(world, '/api/friends', { token: s1.token });
      assert(!friends.data.friends.some((f) => f.user.id === s2.user.id), 'friendship survived block');
      const dm = await api(world, '/api/dms', {
        method: 'POST',
        token: s2.token,
        body: { recipientId: s1.user.id },
      });
      eq(dm.status, 403, 'blocked user DM create');
      includes(dm.data?.error || '', 'Cannot message', 'DM block error');
      const fr = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: s2.token,
        body: { username: s1.username },
      });
      eq(fr.status, 403, 'blocked user friend request');
      const unblock = await api(world, `/api/blocks/${s2.user.id}`, { method: 'DELETE', token: s1.token });
      eq(unblock.status, 204, 'unblock');
      const blocksAfter = await api(world, '/api/blocks', { token: s1.token });
      assert(!blocksAfter.data.some((b) => b.user.id === s2.user.id), 'unblock failed');
      return 'block 204; blocked DM/friend-request 403; unblock 204';
    });

    let dm;
    await t.check('[B7] 1:1 DM create/send/read + realtime, third party denied', async () => {
      const dmRes = await api(world, '/api/dms', {
        method: 'POST',
        token: s1.token,
        body: { recipientId: s2.user.id },
      });
      assert([200, 201].includes(dmRes.status), `DM create status ${dmRes.status}`);
      dm = dmRes.data;
      eq(dm.type, 1, 'DM type');
      eq(dm.recipients.length, 2, 'DM recipients');
      const again = await api(world, '/api/dms', {
        method: 'POST',
        token: s2.token,
        body: { recipientId: s1.user.id },
      });
      assert([200, 201].includes(again.status), 'DM reopen status');
      eq(again.data.id, dm.id, 'DM reopen reuses channel');

      const ws2 = await wsClient(world, s2.token);
      clients.push(ws2);
      ws2.clear();
      const m1 = await postMessage(world, s1.token, dm.id, { content: `qa-dm-1-${world.tag}` });
      eq(m1.status, 201, 'S1 DM message');
      await ws2.waitFor(
        (f) => f.type === 'MESSAGE_CREATE' && f.data?.channelId === dm.id && f.data?.id === m1.data.id,
        { timeout: 8000, label: 'DM realtime message' }
      );
      const m2 = await postMessage(world, s2.token, dm.id, { content: `qa-dm-2-${world.tag}` });
      eq(m2.status, 201, 'S2 DM message');
      const list = await api(world, `/api/channels/${dm.id}/messages`, { token: s1.token });
      eq(list.status, 200, 'S1 reads DM');
      assert(list.data.some((m) => m.id === m2.data.id), 'S1 missing S2 DM message');
      const thirdGet = await api(world, `/api/channels/${dm.id}/messages`, { token: s3.token });
      eq(thirdGet.status, 403, 'third party GET DM');
      const thirdPost = await postMessage(world, s3.token, dm.id, { content: 'intruder' });
      eq(thirdPost.status, 403, 'third party POST DM');
      const thirdDms = await api(world, '/api/dms', { token: s3.token });
      assert(!thirdDms.data.some((c) => c.id === dm.id), 'third party DM list includes channel');
      return `DM ${dm.id}: realtime event, both send; third party 403`;
    });

    await t.check('[B8] group DM create, realtime DM_CHANNEL_CREATE, owner-only rename', async () => {
      const ws3 = await wsClient(world, s3.token);
      clients.push(ws3);
      ws3.clear();
      const gdmRes = await api(world, '/api/group-dms', {
        method: 'POST',
        token: s1.token,
        body: { recipientIds: [s2.user.id, s3.user.id], name: `qa-gdm-${world.tag}` },
      });
      eq(gdmRes.status, 201, 'group DM create');
      const gdm = gdmRes.data;
      eq(gdm.type, 3, 'group DM type');
      eq(gdm.recipients.length, 3, 'group DM recipients');
      await ws3.waitFor((f) => f.type === 'DM_CHANNEL_CREATE' && f.data?.id === gdm.id, {
        timeout: 8000,
        label: 'DM_CHANNEL_CREATE',
      });
      const msg = await postMessage(world, s1.token, gdm.id, {
        content: `qa-gdm-hello-${world.tag}`,
      });
      eq(msg.status, 201, 'group DM message');
      const read2 = await api(world, `/api/channels/${gdm.id}/messages`, { token: s2.token });
      const read3 = await api(world, `/api/channels/${gdm.id}/messages`, { token: s3.token });
      eq(read2.status, 200, 'S2 reads group DM');
      eq(read3.status, 200, 'S3 reads group DM');
      assert(read3.data.some((m) => m.id === msg.data.id), 'S3 missing group message');
      const renamed = await api(world, `/api/channels/${gdm.id}`, {
        method: 'PATCH',
        token: s1.token,
        body: { name: `qa-gdm-renamed-${world.tag}` },
      });
      eq(renamed.status, 200, 'owner renames group DM');
      eq(renamed.data.name, `qa-gdm-renamed-${world.tag}`, 'renamed group');
      const notOwner = await api(world, `/api/channels/${gdm.id}`, {
        method: 'PATCH',
        token: s2.token,
        body: { name: 'hijack' },
      });
      eq(notOwner.status, 403, 'non-owner group rename');
      const s3dms = await api(world, '/api/dms', { token: s3.token });
      assert(s3dms.data.some((c) => c.id === gdm.id), 'S3 DM list missing group DM');
      return `group DM ${gdm.id} (3 recipients), realtime create, rename owner-only`;
    });
    await t.check('[B2] friend request + accept send transactional emails; email_prefs opt-out respected', async () => {
      const a = await registerUser(world, 'socmail1', 'Social Mail One');
      const b = await registerUser(world, 'socmail2', 'Social Mail Two');
      const c = await registerUser(world, 'socmail3', 'Social Mail Three');

      // A asks B → B receives a "sent you a friend request" email.
      const req = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: a.token,
        body: { username: b.username },
      });
      eq(req.status, 201, 'friend request A→B');
      let mail = null;
      for (let i = 0; i < 30 && !mail; i++) {
        mail = await qaMailbox(world, b.email);
        if (!mail || !/friend request/i.test(mail.subject || '')) mail = null;
        if (!mail) await new Promise((r) => setTimeout(r, 200));
      }
      assert(mail, 'no friend request email delivered to B');
      includes(mail.subject || '', 'friend request', 'request email subject');
      includes(mail.body || '', '@' + a.username, 'request email mentions sender');

      // B accepts → A receives an "accepted your friend request" email.
      const acc = await api(world, `/api/friends/requests/${req.data.id}/accept`, {
        method: 'POST',
        token: b.token,
        body: {},
      });
      eq(acc.status, 200, 'B accepts A');
      let accMail = null;
      for (let i = 0; i < 30 && !accMail; i++) {
        const m = await qaMailbox(world, a.email);
        if (m && /accepted your friend request/i.test(m.subject || '')) accMail = m;
        if (!accMail) await new Promise((r) => setTimeout(r, 200));
      }
      assert(accMail, 'no friend accepted email delivered to A');
      includes(accMail.body || '', '@' + b.username, 'accepted email mentions accepter');

      // C opts out of social emails, so a friend request to C sends nothing.
      const me0 = await api(world, '/api/users/@me', { token: c.token });
      eq(me0.data.emailPrefs.social, true, 'emailPrefs default social true');
      const patched = await api(world, '/api/users/@me', {
        method: 'PATCH',
        token: c.token,
        body: { emailPrefs: { social: false, communication: true, announcements: false } },
      });
      eq(patched.status, 200, 'PATCH emailPrefs');
      eq(patched.data.emailPrefs.social, false, 'emailPrefs.social saved');
      const me1 = await api(world, '/api/users/@me', { token: c.token });
      eq(me1.data.emailPrefs.social, false, 'emailPrefs persisted');
      const reqC = await api(world, '/api/friends/requests', {
        method: 'POST',
        token: a.token,
        body: { username: c.username },
      });
      eq(reqC.status, 201, 'friend request A→C');
      await new Promise((r) => setTimeout(r, 900));
      const cMail = await qaMailbox(world, c.email);
      if (cMail && /friend request/i.test(cMail.subject || '')) {
        throw new Error(`opted-out C still received ${cMail.subject}`);
      }
      // Bad emailPrefs shapes are rejected.
      const badPref = await api(world, '/api/users/@me', {
        method: 'PATCH',
        token: c.token,
        body: { emailPrefs: { social: 'yes' } },
      });
      eq(badPref.status, 400, 'invalid emailPrefs rejected');
      return 'friend request email to recipient, accept email to requester, social opt-out suppresses mail, PATCH validation';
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
