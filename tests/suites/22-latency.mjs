import fs from 'node:fs';
import path from 'node:path';
import { assert, eq } from '../lib/harness.mjs';
import { api, newPage, waitForMessage, waitGatewayReady, waitPresence, waitMemberRow } from '../lib/helpers.mjs';
import { addMember, createGuild, registerUser } from '../lib/p2.mjs';

const SAMPLE_COUNT = 15;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return Number(s[idx].toFixed(2));
};

export default async function latencySuite({ world, browser, t }) {
  const owner = await registerUser(world, 'lat1', 'Latency Owner');
  const member = await registerUser(world, 'lat2', 'Latency Member');
  const guild = await createGuild(world, owner, 'Latency');
  await addMember(world, guild, owner, member);

  const a = await newPage(browser, { token: owner.token });
  const b = await newPage(browser, { token: member.token });

  // Record WebSocket MESSAGE_CREATE wall+perf receive times in B before app boots.
  await b.page.addInitScript(() => {
    window.__wsLat = {};
    const Orig = window.WebSocket;
    if (!Orig) return;
    function Wrapped(...args) {
      const ws = new Orig(...args);
      ws.addEventListener('message', (ev) => {
        try {
          const m = JSON.parse(ev.data);
          if (m && m.type === 'MESSAGE_CREATE' && m.data && typeof m.data.content === 'string') {
            const match = /qa-lat-\d+/.exec(m.data.content);
            if (match) window.__wsLat[match[0]] = { wall: Date.now(), perf: performance.now() };
          }
        } catch {
          /* ignore */
        }
      });
      return ws;
    }
    Wrapped.prototype = Orig.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) {
      try {
        Object.defineProperty(Wrapped, k, { value: Orig[k] });
      } catch {
        /* ignore */
      }
    }
    window.WebSocket = Wrapped;
  });

  try {
    const url = `${world.web}/channels/${guild.id}/${guild.generalId}`;
    await Promise.all([
      a.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
      b.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
    ]);
    await Promise.all([
      a.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 }),
      b.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 }),
    ]);
    // Deterministic presence: both gateways must have processed READY (so B's
    // cameOnline broadcast is subscribed on A) before asserting the member row.
    await Promise.all([waitGatewayReady(a.page, 25000), waitGatewayReady(b.page, 25000)]);
    await waitMemberRow(a.page, member.displayName, 25000);
    await waitPresence(a.page, member.displayName, true, 25000);

    // Install a DOM observer in B for message render completion.
    await b.page.evaluate(() => {
      window.__domLat = {};
      const scan = () => {
        document.querySelectorAll('.msg-content').forEach((el) => {
          const txt = el.textContent || '';
          const m = /qa-lat-\d+/.exec(txt);
          if (m && window.__domLat[m[0]] === undefined) window.__domLat[m[0]] = performance.now();
        });
      };
      const obs = new MutationObserver(scan);
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      scan();
    });

    await t.check('[K1] 2-client message round-trip p50/p95 + DOM render time', async () => {
      const receive = [];
      const domRender = [];
      const endToEnd = [];
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const content = `qa-lat-${i}`;
        const sentAt = Date.now();
        const res = await api(world, `/api/channels/${guild.generalId}/messages`, {
          method: 'POST',
          token: owner.token,
          body: { content },
        });
        eq(res.status, 201, `send ${i}`);
        await b.page.waitForFunction(
          (c) => window.__wsLat && window.__wsLat[c] && window.__domLat && window.__domLat[c] !== undefined,
          content,
          { timeout: 10000 }
        );
        const measured = await b.page.evaluate((c) => {
          const ws = window.__wsLat[c];
          const dom = window.__domLat[c];
          return { wall: ws.wall, wsPerf: ws.perf, domPerf: dom };
        }, content);
        const receiveMs = measured.wall - sentAt;
        const renderMs = measured.domPerf - measured.wsPerf;
        receive.push(receiveMs);
        domRender.push(renderMs);
        endToEnd.push(receiveMs + renderMs);
        await waitForMessage(a.page, content, 5000);
        await sleep(60);
      }
      const stats = {
        samples: SAMPLE_COUNT,
        receiveMs: { p50: percentile(receive, 50), p95: percentile(receive, 95) },
        domRenderMs: { p50: percentile(domRender, 50), p95: percentile(domRender, 95) },
        endToEndMs: { p50: percentile(endToEnd, 50), p95: percentile(endToEnd, 95) },
        raw: { receive, domRender },
      };
      const reportPath = path.join(world.artifactsDir, 'latency-report.json');
      fs.mkdirSync(world.artifactsDir, { recursive: true });
      fs.writeFileSync(
        reportPath,
        JSON.stringify({ generatedAt: new Date().toISOString(), url: world.web, guildId: guild.id, ...stats }, null, 2)
      );
      world.latencyReport = stats;
      assert(
        stats.receiveMs.p95 !== null && stats.receiveMs.p95 < 3000,
        `receive p95 too high: ${stats.receiveMs.p95}ms`
      );
      assert(
        stats.domRenderMs.p95 !== null && stats.domRenderMs.p95 < 2000,
        `DOM render p95 too high: ${stats.domRenderMs.p95}ms`
      );
      return (
        `receive→WS p50 ${stats.receiveMs.p50}ms / p95 ${stats.receiveMs.p95}ms; ` +
        `DOM render p50 ${stats.domRenderMs.p50}ms / p95 ${stats.domRenderMs.p95}ms; ` +
        `end-to-end p50 ${stats.endToEndMs.p50}ms / p95 ${stats.endToEndMs.p95}ms (n=${SAMPLE_COUNT})`
      );
    });

    await t.check('[K2] no page errors during latency measurement', async () => {
      const list = [
        ...a.errors.page,
        ...a.errors.console,
        ...b.errors.page,
        ...b.errors.console,
      ];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors';
    });
  } finally {
    await a.ctx.close().catch(() => {});
    await b.ctx.close().catch(() => {});
  }
}
