import { assert, eq, includes } from '../lib/harness.mjs';
import { api } from '../lib/helpers.mjs';
import { addMember, createGuild, registerUser } from '../lib/p2.mjs';

export default async function eventsRecurrenceSuite({ world, browser: _browser, t }) {
  const owner = await registerUser(world, 'evown', 'Events Owner');
  const member = await registerUser(world, 'evmem', 'Events Member');
  const guild = await createGuild(world, owner, 'Events');
  await addMember(world, guild, owner, member);

  const DAY = 24 * 60 * 60 * 1000;
  let root = null;
  let children = [];

  await t.check('[C20] recurring event create + materialization (count=3, idempotent)', async () => {
    const start = Date.now() + 60 * 60 * 1000;
    const denied = await api(world, `/api/guilds/${guild.id}/events`, {
      method: 'POST',
      token: member.token,
      body: {
        name: 'nope',
        scheduledStartTime: start,
        entityType: 3,
        location: 'QA Room',
      },
    });
    eq(denied.status, 403, 'create event without MANAGE_EVENTS');

    const created = await api(world, `/api/guilds/${guild.id}/events`, {
      method: 'POST',
      token: owner.token,
      body: {
        name: `qa-recurring-${world.tag}`,
        description: 'QA recurring event',
        scheduledStartTime: start,
        scheduledEndTime: start + 60 * 60 * 1000,
        entityType: 3,
        location: 'QA Room',
        recurrence: { frequency: 'daily', interval: 1, count: 3 },
      },
    });
    eq(created.status, 201, 'create recurring event');
    root = created.data;
    eq(root.parentEventId, null, 'root parentEventId');
    eq(root.occurrenceIndex, 0, 'root occurrenceIndex');
    eq(root.recurrence?.frequency, 'daily', 'root recurrence');

    const list1 = await api(world, `/api/guilds/${guild.id}/events?upcoming=true&limit=100`, {
      token: member.token,
    });
    eq(list1.status, 200, 'GET upcoming events');
    const list2 = await api(world, `/api/guilds/${guild.id}/events?upcoming=true&limit=100`, {
      token: member.token,
    });
    children = list2.data.filter((e) => e.parentEventId === root.id);
    eq(children.length, 2, 'materialized occurrence count (root + 2)');
    const sorted = [...children].sort((a, b) => a.occurrenceIndex - b.occurrenceIndex);
    eq(sorted.map((e) => e.occurrenceIndex).join(','), '1,2', 'occurrence indexes');
    eq(sorted[0].scheduledStartTime, start + DAY, 'occurrence 1 start = +1 day');
    eq(sorted[1].scheduledStartTime, start + 2 * DAY, 'occurrence 2 start = +2 days');
    assert(sorted.every((e) => e.status === 'SCHEDULED'), 'occurrences should be scheduled');
    eq(
      list2.data.filter((e) => e.parentEventId === root.id).length,
      2,
      'idempotent on second read'
    );
    return `root ${root.id} + 2 daily occurrences (indices 1,2); idempotent`;
  });

  await t.check('[C20] RSVP on root propagates to occurrences and removal propagates', async () => {
    const put = await api(
      world,
      `/api/guilds/${guild.id}/events/${root.id}/interested`,
      { method: 'PUT', token: member.token, body: { status: 'going' } }
    );
    eq(put.status, 200, 'RSVP root');
    eq(put.data.status, 'going', 'RSVP status');
    eq(put.data.interestedCount, 1, 'root interestedCount');
    const events = await api(world, `/api/guilds/${guild.id}/events?limit=100`, {
      token: member.token,
    });
    const occ = events.data.filter((e) => e.parentEventId === root.id);
    assert(occ.length >= 1, 'occurrences missing');
    for (const child of occ) {
      assert(child.interestedCount >= 1, `child ${child.id} missing propagated RSVP`);
    }
    const childInterested = await api(
      world,
      `/api/guilds/${guild.id}/events/${occ[0].id}/interested`,
      { token: owner.token }
    );
    eq(childInterested.status, 200, 'GET child interested');
    assert(
      childInterested.data.some((x) => x.user?.id === member.user.id && x.status === 'going'),
      'child interested list missing member'
    );
    const del = await api(
      world,
      `/api/guilds/${guild.id}/events/${root.id}/interested`,
      { method: 'DELETE', token: member.token }
    );
    eq(del.status, 204, 'remove root RSVP');
    const childInterested2 = await api(
      world,
      `/api/guilds/${guild.id}/events/${occ[0].id}/interested`,
      { token: owner.token }
    );
    assert(
      !childInterested2.data.some((x) => x.user?.id === member.user.id),
      'child RP removed'
    );
    return 'root RSVP copied to 2 children; removal cleared children';
  });

  await t.check('[C20] cancel root cancels future occurrences; member lacks permission', async () => {
    const denied = await api(world, `/api/guilds/${guild.id}/events/${root.id}`, {
      method: 'PATCH',
      token: member.token,
      body: { status: 'CANCELED' },
    });
    eq(denied.status, 403, 'member cancels root');
    const cancel = await api(world, `/api/guilds/${guild.id}/events/${root.id}`, {
      method: 'PATCH',
      token: owner.token,
      body: { status: 'CANCELED' },
    });
    eq(cancel.status, 200, 'owner cancels root');
    eq(cancel.data.status, 'CANCELED', 'root status');

    const all = await api(world, `/api/guilds/${guild.id}/events?limit=100`, {
      token: member.token,
    });
    const occ = all.data.filter((e) => e.parentEventId === root.id);
    assert(occ.length >= 1, 'occurrences disappeared');
    assert(occ.every((e) => e.status === 'CANCELED'), `occurrence statuses: ${occ.map((e) => e.status).join(',')}`);
    const upcoming = await api(world, `/api/guilds/${guild.id}/events?upcoming=true&limit=100`, {
      token: member.token,
    });
    assert(!upcoming.data.some((e) => e.id === root.id || e.parentEventId === root.id), 'canceled series still upcoming');
    return `${occ.length} occurrences set CANCELED; none upcoming`;
  });

  await t.check('[C20] delete root removes root (204), non-creator denied', async () => {
    const denied = await api(world, `/api/guilds/${guild.id}/events/${root.id}`, {
      method: 'DELETE',
      token: member.token,
    });
    eq(denied.status, 403, 'member deletes root');
    const del = await api(world, `/api/guilds/${guild.id}/events/${root.id}`, {
      method: 'DELETE',
      token: owner.token,
    });
    eq(del.status, 204, 'owner deletes root');
    const get = await api(world, `/api/guilds/${guild.id}/events/${root.id}`, { token: owner.token });
    eq(get.status, 404, 'deleted root GET');
    return '403 for member; owner delete 204; root 404';
  });
}
