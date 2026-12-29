#!/usr/bin/env node
/**
 * Parallax spec-driven E2E runner.
 *
 *   node tests/run.mjs
 *
 * Zero npm dependencies: resolves the host's existing Playwright install and
 * drives Chromium against the live URLs (override with QA_WEB_URL / QA_API_URL).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadChromium } from './lib/playwright.mjs';
import { Harness } from './lib/harness.mjs';
import { ARTIFACTS_DIR, TESTS_DIR, createWorld, resolveEndpoints } from './lib/world.mjs';
import { api } from './lib/helpers.mjs';
import { detectDns, hostResolverArgs } from './lib/net.mjs';
import authSuite from './suites/01-auth.mjs';
import guildInviteSuite from './suites/02-guild-invite.mjs';
import realtimeSuite from './suites/03-realtime.mjs';
import negativeSuite from './suites/04-negative.mjs';
import visualSuite from './suites/05-visual.mjs';
import securitySuite from './suites/06-security.mjs';
import socialSuite from './suites/07-social.mjs';
import messagingSuite from './suites/08-messaging.mjs';
import voiceSuite from './suites/09-voice.mjs';
import uiPhase2Suite from './suites/10-ui-phase2.mjs';
import quirksSuite from './suites/11-quirks.mjs';
import authTotpSessionsSuite from './suites/12-auth-2fa-sessions.mjs';
import authQrPasskeysResetSuite from './suites/13-auth-qr-passkeys-reset.mjs';
import messagingP3Suite from './suites/14-messaging-p3.mjs';
import serverExtrasSuite from './suites/15-server-extras.mjs';
import eventsRecurrenceSuite from './suites/16-events-recurrence.mjs';
import mobileSuite from './suites/17-mobile.mjs';
import friendsDmsUiSuite from './suites/18-friends-dms-ui.mjs';
import mobileDeeperSuite from './suites/19-mobile-deeper.mjs';
import auditRegressionsSuite from './suites/20-audit-regressions.mjs';
import voiceUiSuite from './suites/21-voice-ui.mjs';
import latencySuite from './suites/22-latency.mjs';
import a11ySuite from './suites/23-a11y.mjs';
import phase7Suite from './suites/24-phase7.mjs';
import audit2Suite from './suites/25-audit2.mjs';
import frontend4Suite from './suites/26-frontend4.mjs';
import frontend5UiSuite from './suites/27-frontend5-ui.mjs';
import frontend5VoiceAdminSuite from './suites/28-frontend5-voice-admin.mjs';
import phase8Suite from './suites/29-phase8.mjs';
import frontend7UiSuite from './suites/30-frontend7-ui.mjs';
import phase11Suite from './suites/31-phase11.mjs';
import frontend8Suite from './suites/32-frontend8.mjs';
import finalUiSuite from './suites/33-final-ui.mjs';
import audit3Suite from './suites/34-audit3.mjs';
import final10Suite from './suites/35-final10.mjs';
import hotfixSuite from './suites/36-hotfix.mjs';
import authGoogleSuite from './suites/37-auth-google.mjs';

const SUITES = [
  ['01-auth', authSuite],
  ['02-guild-invite', guildInviteSuite],
  ['03-realtime', realtimeSuite],
  ['04-negative', negativeSuite],
  ['05-visual', visualSuite],
  ['06-security', securitySuite],
  ['07-social', socialSuite],
  ['08-messaging', messagingSuite],
  ['09-voice', voiceSuite],
  ['10-ui-phase2', uiPhase2Suite],
  ['11-quirks', quirksSuite],
  ['12-auth-2fa-sessions', authTotpSessionsSuite],
  ['13-auth-qr-passkeys-reset', authQrPasskeysResetSuite],
  ['14-messaging-p3', messagingP3Suite],
  ['15-server-extras', serverExtrasSuite],
  ['16-events-recurrence', eventsRecurrenceSuite],
  ['17-mobile', mobileSuite],
  ['18-friends-dms-ui', friendsDmsUiSuite],
  ['19-mobile-deeper', mobileDeeperSuite],
  ['20-audit-regressions', auditRegressionsSuite],
  ['21-voice-ui', voiceUiSuite],
  ['22-latency', latencySuite],
  ['23-a11y', a11ySuite],
  ['24-phase7', phase7Suite],
  ['25-audit2', audit2Suite],
  ['26-frontend4', frontend4Suite],
  ['27-frontend5-ui', frontend5UiSuite],
  ['28-frontend5-voice-admin', frontend5VoiceAdminSuite],
  ['29-phase8', phase8Suite],
  ['30-frontend7-ui', frontend7UiSuite],
  ['31-phase11', phase11Suite],
  ['32-frontend8', frontend8Suite],
  ['33-final-ui', finalUiSuite],
  ['34-audit3', audit3Suite],
  ['35-final10', final10Suite],
  ['36-hotfix', hotfixSuite],
  ['37-auth-google', authGoogleSuite],
];

const only = (process.env.QA_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const selectedSuites = only.length
  ? SUITES.filter(([name]) => only.some((o) => name === o || name.startsWith(o)))
  : SUITES;

const startedAt = Date.now();
const endpoints = await resolveEndpoints();
const dnsInfo = await detectDns(endpoints.web, endpoints.api);
const world = createWorld({ ...endpoints, dnsMapped: !dnsInfo.dnsOk });
const t = new Harness();

console.log(
  `Parallax QA E2E — web=${world.web} api=${world.api} endpoints=${endpoints.source} ` +
    `dns=${dnsInfo.dnsOk ? 'system' : 'host-resolver-rules'} tag=${world.tag}`
);
console.log(`viewport 1440x900 · artifacts=${ARTIFACTS_DIR}`);

const chromium = loadChromium();

// Shared-IP auth bucket can be saturated by other lanes/tests on this host;
// wait for Retry-After before starting so the suite is not polluted by them.
for (let attempt = 0; attempt < 4; attempt++) {
  const probe = await api(world, '/api/auth/login', {
    method: 'POST',
    body: { login: `qa_preflight_${world.tag}`, password: 'not-a-real-password' },
  });
  if (probe.status !== 429) break;
  const wait = Number(probe.headers?.['retry-after'] || 5);
  console.log(`auth bucket saturated; waiting ${wait + 1}s (Retry-After)`);
  await new Promise((r) => setTimeout(r, (wait + 1) * 1000));
}

const browser = await chromium.launch({
  headless: process.env.QA_HEADED !== '1',
  args: [
    ...hostResolverArgs(dnsInfo),
    // Fake media for the voice UI browser smoke tests (mic/camera permissions).
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

try {
  for (const [name, run] of selectedSuites) {
    t.setSuite(name);
    try {
      await run({ world, browser, t });
    } catch (err) {
      t.fail(`${name} aborted`, err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : String(err));
    }
  }
} finally {
  await browser.close();
}

const durationMs = Date.now() - startedAt;
const summary = t.summary();

console.log('\n════════════════════════════════════════════════════════');
for (const [suite, counts] of Object.entries(summary.suites)) {
  console.log(
    `${suite.padEnd(20)} pass ${String(counts.pass).padStart(2)}  fail ${String(counts.fail).padStart(2)}  skip ${String(counts.skip).padStart(2)}`
  );
}
console.log('────────────────────────────────────────────────────────');
console.log(
  `TOTAL  ${summary.counts.pass} passed, ${summary.counts.fail} failed, ${summary.counts.skip} skipped ` +
    `(${summary.total} checks, ${(durationMs / 1000).toFixed(1)}s)`
);
if (summary.failed.length) {
  console.log('\nFAILED:');
  for (const f of summary.failed) console.log(`  - [${f.suite}] ${f.name}: ${f.detail}`);
}
console.log(summary.counts.fail === 0 ? '\nSUMMARY: PASS' : '\nSUMMARY: FAIL');

fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
const repoRoot = path.resolve(TESTS_DIR, '..');
const resultsJson = JSON.stringify(
  {
    generatedAt: new Date().toISOString(),
    web: world.web,
    api: world.api,
    runTag: world.tag,
    durationMs,
    summary: {
      total: summary.total,
      pass: summary.counts.pass,
      fail: summary.counts.fail,
      skip: summary.counts.skip,
    },
    suites: summary.suites,
    results: t.results,
    artifacts: {
      layoutReport: world.layoutReport,
      screenshots: ['login.png', 'register.png', 'server-view.png'],
    },
  },
  null,
  2
).split(`${repoRoot}${path.sep}`).join('');
fs.writeFileSync(path.join(ARTIFACTS_DIR, 'results.json'), resultsJson);

process.exitCode = summary.counts.fail > 0 ? 1 : 0;
