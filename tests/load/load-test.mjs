#!/usr/bin/env node
/**
 * K8 load test — 100 users / 100 raw WS clients across 3 guilds + 2 channels each.
 *
 *   node tests/load/load-test.mjs
 *
 * - Registers 100 unique QA users (paced; retries 429 using Retry-After).
 * - Connects 100 WS clients; measures connect success + connect ms.
 * - Sends paced messages in every guild (12 rounds x 3 guilds = 36 sends,
 *   well under 120 msgs/min/user) and measures WS fan-out latency p50/p95/p99.
 * - Drops and reconnects 50 clients in a storm; measures reconnect success/time
 *   and a post-storm fan-out round.
 * - Writes tests/artifacts/load-report.json (client-side view only; no server RSS).
 * - Closes every socket at the end; never deletes data, never spams.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { ARTIFACTS_DIR, createWorld, resolveEndpoints } from '../lib/world.mjs';
import { detectDns, makeLookup } from '../lib/net.mjs';
import { api } from '../lib/helpers.mjs';

const require = createRequire(import.meta.url);
const WebSocket = require(path.join(import.meta.dirname, '..', '..', 'server', 'node_modules', 'ws'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return Number(s[idx].toFixed(2));
};
const mb = (n) => Number((n / 1024 / 1024).toFixed(1));

async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const endpoints = await resolveEndpoints();
const dnsInfo = await detectDns(endpoints.web, endpoints.api);
const world = createWorld({ ...endpoints, dnsMapped: !dnsInfo.dnsOk });
const tag = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
const USER_COUNT = 100;
const GUILD_COUNT = 3;
const ROUNDS = 12;
const PASSWORD = 'qa-load-pass-123';
const rssBefore = process.memoryUsage().rss;

const httpErrors = [];
const wsErrors = [];
let auth429Retries = 0;
let auth429WaitMs = 0;

console.log(`K8 load test — api=${world.api} dns=${dnsInfo.dnsOk ? 'system' : 'mapped'} tag=${tag}`);

// ---- register 100 users (paced concurrency, respect auth bucket 200/min/IP) ----
const users = await pool(
  Array.from({ length: USER_COUNT }, (_, i) => i),
  4,
  async (i) => {
    const username = `qa_ld_${tag}_${i}`;
    const email = `${username}@example.com`;
    const displayName = `Load ${i} ${tag}`.slice(0, 32);
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await api(world, '/api/auth/register', {
        method: 'POST',
        body: { username, email, displayName, password: PASSWORD },
      });
      if (res.status === 201) {
        return { index: i, username, email, displayName, token: res.data.token, userId: res.data.user.id };
      }
      if (res.status === 429) {
        auth429Retries++;
        const wait = Number(res.headers?.['retry-after'] || 5);
        auth429WaitMs += wait * 1000;
        await sleep((wait + 1) * 1000);
        continue;
      }
      httpErrors.push(`register[${i}] ${res.status} ${res.text.slice(0, 80)}`);
      throw new Error(`register ${i} failed: ${res.status} ${res.text.slice(0, 120)}`);
    }
    throw new Error(`register ${i} rate-limited after 8 attempts`);
  }
);
console.log(`registered ${users.length} users (auth 429 retries: ${auth429Retries})`);

// ---- 3 guilds, 2 text channels each, invite-join the rest ----
const guilds = [];
for (let k = 0; k < GUILD_COUNT; k++) {
  const owner = users[k];
  const created = await api(world, '/api/guilds', {
    method: 'POST',
    token: owner.token,
    body: { name: `Load Guild ${k} ${tag}` },
  });
  if (created.status !== 201) throw new Error(`create guild ${k}: ${created.status} ${created.text.slice(0, 100)}`);
  const generalId = created.data.channels.find((c) => c.name === 'general')?.id || created.data.channels[0].id;
  const second = await api(world, `/api/guilds/${created.data.id}/channels`, {
    method: 'POST',
    token: owner.token,
    body: { name: `load-${k}-${tag}`, type: 0 },
  });
  if (second.status !== 201) throw new Error(`create channel ${k}: ${second.status} ${second.text.slice(0, 100)}`);
  const invite = await api(world, `/api/guilds/${created.data.id}/invites`, {
    method: 'POST',
    token: owner.token,
    body: { channelId: generalId },
  });
  if (invite.status !== 201) throw new Error(`create invite ${k}: ${invite.status}`);
  guilds.push({
    index: k,
    id: created.data.id,
    name: created.data.name,
    owner,
    generalId,
    secondId: second.data.id,
    inviteCode: invite.data.code,
    memberIndexes: [k],
  });
}

await pool(
  users.filter((u) => u.index >= GUILD_COUNT),
  5,
  async (u) => {
    const k = u.index % GUILD_COUNT;
    const joined = await api(world, `/api/invites/${guilds[k].inviteCode}`, {
      method: 'POST',
      token: u.token,
      body: {},
    });
    if (joined.status !== 200) {
      httpErrors.push(`join[${u.index}] ${joined.status} ${joined.text.slice(0, 80)}`);
      throw new Error(`join ${u.index} -> guild ${k}: ${joined.status}`);
    }
    guilds[k].memberIndexes.push(u.index);
  }
);
for (const u of users) u.guildIndex = u.index < GUILD_COUNT ? u.index : u.index % GUILD_COUNT;
const guildSize = guilds.map((g) => g.memberIndexes.length);
console.log(`guilds: ${guilds.map((g) => `${g.id}(${g.memberIndexes.length})`).join(', ')}`);

// ---- 100 WS clients ----
const wsBase = world.api.replace(/^http/, 'ws');
const pendingFanout = new Map();
const pendingPost = new Map();
const fanoutLatency = [];
const postLatency = [];
let deliveriesFanout = 0;
let deliveriesPost = 0;
let framesTotal = 0;

function connectClient(user, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(user.token)}`, {
      lookup: makeLookup(!!world.dnsMapped),
      perMessageDeflate: false,
    });
    const client = {
      index: user.index,
      token: user.token,
      user,
      guildIndex: user.guildIndex,
      ws,
      ready: false,
      closed: false,
      connectMs: null,
      error: null,
      frames: 0,
      active: true,
    };
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(client);
    };
    const timer = setTimeout(() => {
      if (!client.ready) {
        client.error = client.error || 'READY timeout';
        wsErrors.push(`client ${user.index}: READY timeout`);
        finish();
      }
    }, timeoutMs);
    ws.on('error', (e) => {
      const msg = String((e && e.message) || e);
      client.error = client.error || msg;
      wsErrors.push(`client ${user.index}: ${msg}`);
    });
    ws.on('close', () => {
      client.closed = true;
      if (!client.ready) finish();
    });
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      client.frames++;
      framesTotal++;
      if (msg.type === 'ERROR') client.error = msg.data?.message || 'ERROR';
      if (msg.type === 'READY') {
        client.ready = true;
        client.connectMs = Date.now() - start;
        finish();
      }
      if (msg.type === 'MESSAGE_CREATE' && msg.data && typeof msg.data.content === 'string') {
        const content = msg.data.content;
        const now = Date.now();
        if (content.startsWith(`qa-load-${tag}-`)) {
          const sentAt = pendingFanout.get(content);
          if (sentAt !== undefined) {
            fanoutLatency.push(now - sentAt);
            deliveriesFanout++;
          }
        } else if (content.startsWith(`qa-loadpost-${tag}-`)) {
          const sentAt = pendingPost.get(content);
          if (sentAt !== undefined) {
            postLatency.push(now - sentAt);
            deliveriesPost++;
          }
        }
      }
    });
  });
}

const connectStart = Date.now();
const initialClients = await Promise.all(users.map((u) => connectClient(u)));
const readyInitial = initialClients.filter((c) => c.ready);
const connectWallMs = Date.now() - connectStart;
const connectMs = readyInitial.map((c) => c.connectMs);
const readyByGuild = [0, 0, 0];
for (const c of readyInitial) readyByGuild[c.guildIndex]++;
console.log(
  `connected ${readyInitial.length}/${USER_COUNT} in ${connectWallMs}ms ` +
    `(p50 ${percentile(connectMs, 50)}ms, p95 ${percentile(connectMs, 95)}ms)`
);

// ---- fan-out latency: 12 rounds x 3 guilds ----
const sendApiMs = [];
async function sendPacedMessage(guild, channelId, content, pendingMap) {
  pendingMap.set(content, Date.now());
  const t0 = Date.now();
  const res = await api(world, `/api/channels/${channelId}/messages`, {
    method: 'POST',
    token: guild.owner.token,
    body: { content },
  });
  const elapsed = Date.now() - t0;
  sendApiMs.push(elapsed);
  if (res.status !== 201) {
    httpErrors.push(`send ${content}: ${res.status} ${res.text.slice(0, 80)}`);
  }
  return res.status;
}

for (let r = 0; r < ROUNDS; r++) {
  await Promise.all(
    guilds.map((g) => {
      const channelId = r % 2 === 0 ? g.generalId : g.secondId;
      return sendPacedMessage(g, channelId, `qa-load-${tag}-${r}-${g.index}`, pendingFanout);
    })
  );
  await sleep(200); // pacing: 3 msgs per 200ms, owners far below 120/min
}
const expectedFanout = ROUNDS * readyByGuild.reduce((a, b) => a + b, 0);
const waitUntil = async (cond, timeoutMs) => {
  const start = Date.now();
  while (!cond() && Date.now() - start < timeoutMs) await sleep(100);
};
await waitUntil(() => deliveriesFanout >= expectedFanout, 8000);

// ---- reconnection storm: drop 50 clients, reconnect them together ----
const stormTargets = initialClients.slice(0, 50);
const targetIndexes = new Set(stormTargets.map((c) => c.index));
const untouched = initialClients.filter((c) => !targetIndexes.has(c.index));
for (const c of stormTargets) {
  c.active = false;
  try {
    c.ws.close();
  } catch {
    /* ignore */
  }
}
await sleep(150);
const stormUsers = stormTargets.map((c) => users[c.index]);
const stormStart = Date.now();
const stormClients = await Promise.all(stormUsers.map((u) => connectClient(u, { timeoutMs: 15000 })));
const stormReady = stormClients.filter((c) => c.ready);
const reconnectMs = stormReady.map((c) => c.connectMs);
console.log(
  `reconnect storm: ${stormReady.length}/${stormClients.length} in ${Date.now() - stormStart}ms ` +
    `(p50 ${percentile(reconnectMs, 50)}ms, p95 ${percentile(reconnectMs, 95)}ms)`
);

const activeClients = [...untouched, ...stormClients];
const activeReadyByGuild = [0, 0, 0];
for (const c of activeClients) if (c.ready && !c.closed) activeReadyByGuild[c.guildIndex]++;

// post-storm fan-out: one message per guild general
await Promise.all(
  guilds.map((g) =>
    sendPacedMessage(g, g.generalId, `qa-loadpost-${tag}-${g.index}`, pendingPost)
  )
);
const expectedPost = activeReadyByGuild.reduce((a, b) => a + b, 0);
await waitUntil(() => deliveriesPost >= expectedPost, 8000);

// ---- report ----
const rssAfter = process.memoryUsage().rss;
const maxRssMb = mb(process.resourceUsage().maxRSS * 1024);
const report = {
  generatedAt: new Date().toISOString(),
  url: { web: world.web, api: world.api },
  tag,
  scope: 'client-side view only (client Node process memory + WS/HTTP errors); no server RSS',
  users: {
    registered: users.length,
    guilds: GUILD_COUNT,
    channels: GUILD_COUNT * 2,
    guildSizes: guildSize,
    auth429Retries,
    auth429WaitMs,
  },
  connect: {
    attempted: USER_COUNT,
    success: readyInitial.length,
    failed: USER_COUNT - readyInitial.length,
    successRatePct: Number(((readyInitial.length / USER_COUNT) * 100).toFixed(1)),
    wallMs: connectWallMs,
    perClientMs: { p50: percentile(connectMs, 50), p95: percentile(connectMs, 95) },
  },
  fanout: {
    rounds: ROUNDS,
    messagesSent: ROUNDS * GUILD_COUNT,
    expectedDeliveries: expectedFanout,
    deliveries: deliveriesFanout,
    deliveryRatePct: expectedFanout ? Number(((deliveriesFanout / expectedFanout) * 100).toFixed(1)) : 0,
    latencyMs: {
      p50: percentile(fanoutLatency, 50),
      p95: percentile(fanoutLatency, 95),
      p99: percentile(fanoutLatency, 99),
      samples: fanoutLatency.length,
    },
    sendApiMs: { p50: percentile(sendApiMs, 50), p95: percentile(sendApiMs, 95) },
  },
  reconnectStorm: {
    clientsDropped: stormTargets.length,
    attempted: stormClients.length,
    success: stormReady.length,
    failed: stormClients.length - stormReady.length,
    successRatePct: Number(((stormReady.length / stormClients.length) * 100).toFixed(1)),
    wallMs: Date.now() - stormStart,
    reconnectMs: { p50: percentile(reconnectMs, 50), p95: percentile(reconnectMs, 95) },
    postStorm: {
      messages: GUILD_COUNT,
      expectedDeliveries: expectedPost,
      deliveries: deliveriesPost,
      deliveryRatePct: expectedPost ? Number(((deliveriesPost / expectedPost) * 100).toFixed(1)) : 0,
      latencyMs: {
        p50: percentile(postLatency, 50),
        p95: percentile(postLatency, 95),
        samples: postLatency.length,
      },
      activeReadyClients: activeClients.filter((c) => c.ready && !c.closed).length,
    },
  },
  client: {
    node: process.version,
    rssBeforeMb: mb(rssBefore),
    rssAfterMb: mb(rssAfter),
    maxRssMb,
    framesReceived: framesTotal,
    wsErrors: wsErrors.length,
    httpErrors: httpErrors.length,
    errorSamples: [...wsErrors, ...httpErrors].slice(0, 10),
  },
};

fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
const out = path.join(ARTIFACTS_DIR, 'load-report.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ fanout: report.fanout, storm: report.reconnectStorm, client: report.client }, null, 2));
console.log(`wrote ${out}`);

// ---- cleanup sockets ----
for (const c of [...initialClients, ...stormClients]) {
  try {
    if (c.ws.readyState !== 3) c.ws.close();
  } catch {
    /* ignore */
  }
}
await sleep(400);
process.exit(0);
