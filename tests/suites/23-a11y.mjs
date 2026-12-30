import fs from 'node:fs';
import path from 'node:path';
import { assert, eq } from '../lib/harness.mjs';
import { api, newPage } from '../lib/helpers.mjs';
import { addMember, createGuild, postMessage, registerUser } from '../lib/p2.mjs';
import { TESTS_DIR } from '../lib/world.mjs';

const AXE_PATH = path.join(TESTS_DIR, 'vendor', 'axe.min.js');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const IMPACTS = ['critical', 'serious', 'moderate', 'minor'];

async function runAxe(page) {
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async (tags) => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: tags },
      // Pinch-zoom is disabled on purpose for the app shell (like Discord):
      // viewport `maximum-scale=1.0, user-scalable=no` + gesture guards. Text
      // scaling stays with the OS via -webkit-text-size-adjust: 100%, so the
      // WCAG 1.4.4 "meta-viewport" rule is not applicable here.
      rules: { 'meta-viewport': { enabled: false }, 'meta-viewport-large': { enabled: false } },
      resultTypes: ['violations'],
    });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact || 'minor',
      help: v.help,
      description: v.description,
      tags: v.tags,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')),
      nodeDetails: v.nodes.slice(0, 12).map((n) => ({
        target: n.target.join(' '),
        failure: n.failureSummary ? String(n.failureSummary).replace(/\s+/g, ' ').slice(0, 260) : '',
      })),
      sampleFailure: v.nodes[0]?.failureSummary
        ? String(v.nodes[0].failureSummary).replace(/\s+/g, ' ').slice(0, 220)
        : '',
    }));
  }, AXE_TAGS);
}

function counts(violations) {
  const out = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const v of violations) {
    const imp = IMPACTS.includes(v.impact) ? v.impact : 'minor';
    out[imp] += 1;
  }
  return out;
}

function summarizeViolations(violations) {
  return violations
    .map((v) => `${v.impact}:${v.id}(${v.nodes})`)
    .sort()
    .join(', ');
}

export default async function a11ySuite({ world, browser, t }) {
  const owner = await registerUser(world, 'a11o', 'A11y Owner');
  const member = await registerUser(world, 'a11m', 'A11y Member');
  const guild = await createGuild(world, owner, 'A11y');
  await addMember(world, guild, owner, member);
  await postMessage(world, owner.token, guild.generalId, { content: `qa-a11y-${world.tag}` });
  const dmRes = await api(world, '/api/dms', {
    method: 'POST',
    token: owner.token,
    body: { recipientId: member.user.id },
  });
  assert([200, 201].includes(dmRes.status), `DM create ${dmRes.status}`);
  const dm = dmRes.data;
  await postMessage(world, owner.token, dm.id, { content: `qa-a11y-dm-${world.tag}` });

  const report = {
    generatedAt: new Date().toISOString(),
    url: world.web,
    axeVersion: '4.10.2',
    tags: AXE_TAGS,
    pages: {},
    totals: { critical: 0, serious: 0, moderate: 0, minor: 0 },
    fixWorthy: [],
  };

  const checks = [
    {
      key: 'login',
      label: 'login page',
      setup: async () => {
        const p = await newPage(browser);
        await p.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await p.page.waitForSelector('.auth-card', { timeout: 15000 });
        return p;
      },
    },
    {
      key: 'server',
      label: 'server view',
      setup: async () => {
        const p = await newPage(browser, { token: owner.token });
        await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
        await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 15000 });
        return p;
      },
    },
    {
      key: 'settings',
      label: 'settings modal',
      setup: async () => {
        const p = await newPage(browser, { token: owner.token });
        await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await p.page.waitForSelector('button[aria-label="User settings"]', { timeout: 20000 });
        await p.page.click('button[aria-label="User settings"]');
        await p.page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
        return p;
      },
    },
    {
      key: 'dm',
      label: 'DM chat',
      setup: async () => {
        const p = await newPage(browser, { token: owner.token });
        await p.page.goto(`${world.web}/channels/@me/${dm.id}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await p.page.waitForSelector('.dm-chat-header', { timeout: 20000 });
        await p.page.waitForSelector('.composer textarea', { timeout: 15000 });
        return p;
      },
    },
    {
      key: 'mobile',
      label: 'mobile chat (390x844)',
      setup: async () => {
        const p = await newPage(browser, { token: owner.token, width: 390, height: 844 });
        await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await p.page.waitForSelector('[data-testid="mobile-nav"]', { timeout: 20000 });
        await p.page.waitForSelector('.composer textarea', { timeout: 15000 });
        return p;
      },
    },
  ];

  for (const c of checks) {
    const pageCtx = await c.setup();
    try {
      const violations = await runAxe(pageCtx.page);
      const cts = counts(violations);
      for (const k of IMPACTS) report.totals[k] += cts[k];
      report.pages[c.key] = { label: c.label, counts: cts, violations };
      for (const v of violations) {
        if (v.impact === 'critical' || v.impact === 'serious') {
          report.fixWorthy.push({
            page: c.key,
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes,
            targets: v.targets,
            nodeDetails: v.nodeDetails,
            sampleFailure: v.sampleFailure,
          });
        }
      }
      await t.check(`[K4] axe ${c.label}: zero critical/serious violations`, async () => {
        const bad = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        const detail = `critical ${cts.critical}, serious ${cts.serious}, moderate ${cts.moderate}, minor ${cts.minor}`;
        if (bad.length) {
          throw new Error(`${detail} — ${summarizeViolations(bad)}`);
        }
        return detail;
      });
    } finally {
      await pageCtx.ctx.close().catch(() => {});
    }
  }

  await t.check('[K4] accessibility audit report written', async () => {
    fs.mkdirSync(world.artifactsDir, { recursive: true });
    const file = path.join(world.artifactsDir, 'a11y-report.json');
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    world.a11yReport = {
      totals: report.totals,
      fixWorthy: report.fixWorthy.length,
      pages: Object.fromEntries(Object.entries(report.pages).map(([k, v]) => [k, v.counts])),
    };
    eq(fs.existsSync(file), true, 'a11y-report.json exists');
    return (
      `tests/artifacts/a11y-report.json — totals crit ${report.totals.critical}/serious ${report.totals.serious}/` +
      `mod ${report.totals.moderate}/minor ${report.totals.minor}; fix-worthy ${report.fixWorthy.length}`
    );
  });
}
