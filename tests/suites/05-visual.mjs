import fs from 'node:fs';
import path from 'node:path';
import { eq } from '../lib/harness.mjs';
import { newPage, openChannel, waitForFonts } from '../lib/helpers.mjs';

const VIEWPORT = { width: 1440, height: 900 };

export default async function visualSuite({ world, browser, t }) {
  fs.mkdirSync(world.artifactsDir, { recursive: true });
  const repoRoot = path.resolve(world.artifactsDir, '..', '..');
  const relPath = (file) => path.relative(repoRoot, file);

  // ---- baseline screenshots (dark theme, 1440x900) -----------------------
  const login = await newPage(browser, VIEWPORT);
  const register = await newPage(browser, VIEWPORT);

  let server = null;

  await t.check('screenshot: login (1440x900 dark)', async () => {
    await login.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await login.page.waitForSelector('#login', { timeout: 15000 });
    await waitForFonts(login.page);
    const h1 = (await login.page.locator('h1').innerText()).trim();
    eq(h1, 'Welcome back!', 'login heading');
    const file = path.join(world.artifactsDir, 'login.png');
    await login.page.screenshot({ path: file, animations: 'disabled' });
    const size = fs.statSync(file).size;
    return `${relPath(file)} (${size} bytes)`;
  });

  await t.check('screenshot: register (1440x900 dark)', async () => {
    await register.page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await register.page.waitForSelector('#email', { timeout: 15000 });
    await waitForFonts(register.page);
    const h1 = (await register.page.locator('h1').innerText()).trim();
    eq(h1, 'Create an account', 'register heading');
    const file = path.join(world.artifactsDir, 'register.png');
    await register.page.screenshot({ path: file, animations: 'disabled' });
    const size = fs.statSync(file).size;
    return `${relPath(file)} (${size} bytes)`;
  });

  await t.check('screenshot: server view (1440x900 dark)', async () => {
    server = await newPage(browser, { token: world.tokens.A, ...VIEWPORT });
    await openChannel(server.page, world, { expectText: world.messages.a1, timeout: 25000 });
    await waitForFonts(server.page);
    const file = path.join(world.artifactsDir, 'server-view.png');
    await server.page.screenshot({ path: file, animations: 'disabled' });
    const size = fs.statSync(file).size;
    return `${relPath(file)} (${size} bytes)`;
  });

  await t.check('server view renders at 1440x900 viewport', async () => {
    const vp = await server.page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    eq(vp.w, VIEWPORT.width, 'innerWidth');
    eq(vp.h, VIEWPORT.height, 'innerHeight');
    return `${vp.w}x${vp.h}`;
  });

  // ---- layout token assertions + drift report ----------------------------
  const measured = await server.page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        width: Math.round(b.width),
        height: Math.round(b.height),
        bg: cs.backgroundColor,
        color: cs.color,
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        padding: cs.padding,
      };
    };
    return {
      rail: r('.server-rail'),
      sidebar: r('.sidebar'),
      chat: r('.chat'),
      header: r('.chat-header'),
      members: r('.members'),
      userPanel: r('.user-panel'),
      composer: r('.composer'),
      frame: r('.app'),
    };
  });

  const tokens = [
    { key: 'railWidth', label: 'server rail width', actual: measured.rail?.width, expected: 76, unit: 'px' },
    { key: 'sidebarWidth', label: 'channel sidebar width', actual: measured.sidebar?.width, expected: 268, unit: 'px' },
    { key: 'membersWidth', label: 'member list width', actual: measured.members?.width, expected: 268, unit: 'px' },
    { key: 'headerHeight', label: 'chat header height', actual: measured.header?.height, expected: 49, unit: 'px' },
    { key: 'userPanelHeight', label: 'user panel height', actual: measured.userPanel?.height, expected: 44, unit: 'px' },
    {
      key: 'chatBg',
      label: 'chat background',
      actual: measured.chat?.bg,
      expected: 'rgb(18, 18, 20)',
      hex: '#121214',
    },
    {
      key: 'sidebarBg',
      label: 'sidebar background',
      actual: measured.sidebar?.bg,
      expected: 'rgb(26, 26, 30)',
      hex: '#1A1A1E',
    },
    {
      key: 'membersBg',
      label: 'member list background',
      actual: measured.members?.bg,
      expected: 'rgb(26, 26, 30)',
      hex: '#1A1A1E',
    },
    {
      key: 'composerBg',
      label: 'composer background',
      actual: measured.composer?.bg,
      expected: 'rgb(56, 58, 67)',
      hex: '#383A43',
    },
  ];

  const report = {
    generatedAt: new Date().toISOString(),
    runTag: world.tag,
    url: `${world.web}/channels/${world.guild.id}/${world.guild.channelId}`,
    viewport: VIEWPORT,
    theme: 'dark (default)',
    screenshots: ['login.png', 'register.png', 'server-view.png'],
    tokens: {},
    raw: measured,
  };

  for (const tok of tokens) {
    await t.check(`layout: ${tok.label} = ${tok.expected}${tok.unit || ''}`, async () => {
      const drift =
        typeof tok.expected === 'number'
          ? `${tok.actual - tok.expected}px`
          : tok.actual === tok.expected
            ? '0'
            : 'color mismatch';
      report.tokens[tok.key] = {
        label: tok.label,
        expected: tok.expected,
        actual: tok.actual,
        drift,
        ...(tok.hex ? { hex: tok.hex } : {}),
      };
      if (tok.actual !== tok.expected) {
        throw new Error(
          `${tok.label}: expected ${tok.expected}, measured ${tok.actual}` +
            (tok.unit ? ` (drift ${drift})` : '') +
            (tok.hex ? ` [${tok.hex}]` : '')
        );
      }
      return `measured ${tok.actual}${tok.unit || ''}${tok.unit ? ` (drift ${drift})` : ''}`;
    });
  }

  world.layoutReport = report;
  fs.writeFileSync(path.join(world.artifactsDir, 'layout-report.json'), JSON.stringify(report, null, 2));

  await t.check('visual baseline report written', async () => {
    const file = path.join(world.artifactsDir, 'layout-report.json');
    const exists = fs.existsSync(file);
    eq(exists, true, 'layout-report.json exists');
    return `${relPath(file)} (${Object.keys(report.tokens).length} tokens)`;
  });

  await t.check('no page errors on visual pages', async () => {
    const all = [
      ...login.errors.page,
      ...login.errors.console,
      ...register.errors.page,
      ...register.errors.console,
      ...server.errors.page,
      ...server.errors.console,
    ];
    eq(all.length, 0, `page errors: ${all.slice(0, 3).join(' | ')}`);
    return '0 page errors across login/register/server view';
  });

  await login.ctx.close();
  await register.ctx.close();
  if (server) await server.ctx.close();
}
