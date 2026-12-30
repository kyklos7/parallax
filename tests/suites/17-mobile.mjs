import { assert, eq, includes } from '../lib/harness.mjs';
import { newPage, waitForChannelHeader, waitForMessage, waitGatewayReady, waitMemberRow } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  postMessage,
  registerUser,
} from '../lib/p2.mjs';

const WIDTH = 390;
const HEIGHT = 844;

export default async function mobileSuite({ world, browser, t }) {
  const owner = await registerUser(world, 'mobown', 'Mobile Owner');
  const member = await registerUser(world, 'mobmem', 'Mobile Member');
  const guild = await createGuild(world, owner, 'Mobile');
  await addMember(world, guild, owner, member);
  const second = await createChannel(world, owner.token, guild.id, {
    name: `mob-chan-${world.tag}`,
    type: 0,
  });
  assert(second.status === 201, `mobile second channel ${second.status}`);
  const secondCh = second.data;
  const msgText = `qa-mobile-msg-${world.tag}`;
  await postMessage(world, owner.token, guild.generalId, { content: msgText });

  const { ctx, page, errors } = await newPage(browser, {
    token: owner.token,
    width: WIDTH,
    height: HEIGHT,
  });

  try {
    await page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await waitForChannelHeader(page, 'general', 20000);
    await waitForMessage(page, msgText, 15000);
    await page.waitForSelector('[data-testid="mobile-nav"]', { timeout: 10000 });
    await waitGatewayReady(page, 25000);

    await t.check('[I18][K5] mobile shell at 390x844: full-screen chat, topbar, bottom tabs', async () => {
      const probe = await page.evaluate(() => {
        const rect = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), display: cs.display };
        };
        return {
          isMobile: !!document.querySelector('.app.is-mobile'),
          topbar: rect('[data-testid="mobile-topbar"]'),
          nav: rect('[data-testid="mobile-nav"]'),
          chat: rect('.chat'),
          chatHeader: rect('.chat-header'),
          drawer: rect('.drawer'),
          composer: !!document.querySelector('.composer textarea'),
          topTitle: (document.querySelector('.mobile-topbar-title')?.textContent || '').trim(),
          topSub: (document.querySelector('.mobile-topbar-sub')?.textContent || '').trim(),
          tabs: [...document.querySelectorAll('.mobile-nav-item')].map((b) => ({
            tab: b.dataset.tab,
            active: b.classList.contains('active'),
          })),
          appHeight: getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          scrollW: document.documentElement.scrollWidth,
        };
      });
      eq(probe.isMobile, true, 'is-mobile class');
      assert(probe.topbar && probe.topbar.display !== 'none', 'mobile topbar missing/hidden');
      assert(probe.nav && probe.nav.display !== 'none', 'mobile bottom nav missing/hidden');
      eq(probe.topTitle, '#general', 'topbar title');
      eq(probe.topSub, guild.name, 'topbar subtitle');
      eq(probe.tabs.map((x) => x.tab).join(','), 'messages,friends,you', 'tab ids');
      assert(probe.tabs.find((x) => x.tab === 'messages')?.active, 'messages tab not active');
      assert(probe.chat && Math.abs(probe.chat.x) <= 2 && Math.abs(probe.chat.w - WIDTH) <= 2, `chat rect ${JSON.stringify(probe.chat)}`);
      assert(probe.nav && probe.nav.y + probe.nav.h >= HEIGHT - 4, `bottom nav at ${probe.nav?.y}+${probe.nav?.h}`);
      assert(probe.chatHeader && probe.chatHeader.display === 'none', 'desktop chat header not hidden');
      assert(probe.drawer && probe.drawer.x < -100, `drawer should be offscreen, got x=${probe.drawer?.x}`);
      eq(probe.composer, true, 'composer missing');
      assert(probe.scrollW <= WIDTH + 2, `horizontal overflow scrollWidth=${probe.scrollW}`);
      eq(probe.appHeight, `${HEIGHT}px`, '--app-height');
      return `chat ${probe.chat.w}x${probe.chat.h} at x=${probe.chat.x}; nav bottom=${probe.nav.y + probe.nav.h}; 4 tabs`;
    });

    await t.check('[I18] mobile drawer opens, navigates channel, closes', async () => {
      await page.click('[data-testid="mobile-topbar"] button[aria-label="Open navigation"]');
      await page.waitForSelector('.drawer.open', { timeout: 5000 });
      await page.waitForSelector('.mobile-backdrop', { timeout: 5000 });
      await page.waitForFunction(
        () => {
          const el = document.querySelector('.drawer.open');
          if (!el) return false;
          return el.getBoundingClientRect().x >= -2;
        },
        undefined,
        { timeout: 5000 }
      );
      const drawer = await page.locator('.drawer.open').boundingBox();
      assert(drawer && drawer.x >= -2 && drawer.x < 80, `open drawer x=${drawer?.x}`);
      assert(drawer.width <= 345, `drawer width ${drawer.width}`);
      await page.locator('.channel-row', { hasText: secondCh.name }).click();
      await page.waitForURL((u) => u.pathname === `/channels/${guild.id}/${secondCh.id}`, { timeout: 10000 });
      await page.waitForFunction(
        (name) => (document.querySelector('.mobile-topbar-title')?.textContent || '').trim() === name,
        `#${secondCh.name}`,
        { timeout: 10000 }
      );
      const openAfter = await page.locator('.drawer.open').count();
      eq(openAfter, 0, 'drawer should close after navigation');
      eq(await page.locator('.mobile-backdrop').count(), 0, 'backdrop after navigation');
      return `drawer opened (${Math.round(drawer.width)}px), navigated to #${secondCh.name}, closed`;
    });

    await t.check('[I18] mobile bottom tabs switch friends/you/messages (notifications tab removed)', async () => {
      const navTabs = await page.locator('.mobile-nav-item').evaluateAll((els) => els.map((el) => el.getAttribute('data-tab')));
      eq(navTabs.join(','), 'messages,friends,you', 'mobile nav tabs');
      eq(await page.locator('.mobile-nav-item[data-tab="notifications"]').count(), 0, 'notifications tab still present');
      eq(await page.locator('[data-testid="notifications-page"]').count(), 0, 'notifications view still present');

      await page.click('.mobile-nav-item[data-tab="friends"]');
      await page.waitForSelector('[data-testid="friends-page"]', { timeout: 8000 });
      assert(await page.locator('.mobile-nav-item[data-tab="friends"]').evaluate((el) => el.classList.contains('active')), 'friends tab not active');

      await page.click('.mobile-nav-item[data-tab="you"]');
      await page.waitForSelector('[data-testid="mobile-you"]', { timeout: 8000 });
      const youText = await page.locator('[data-testid="mobile-you"]').innerText();
      includes(youText, owner.displayName, 'mobile you panel');
      assert(await page.locator('.mobile-nav-item[data-tab="you"]').evaluate((el) => el.classList.contains('active')), 'you tab not active');

      await page.click('.mobile-nav-item[data-tab="messages"]');
      await page.waitForSelector('.composer textarea', { timeout: 10000 });
      assert(await page.locator('.mobile-nav-item[data-tab="messages"]').evaluate((el) => el.classList.contains('active')), 'messages tab not active');
      assert(await page.locator('.composer textarea').isVisible(), 'composer not visible after returning to messages');
      return 'friends → you → messages all render + active state; notifications tab removed';
    });

    await t.check('[I18] mobile member sheet opens and closes', async () => {
      const sheetBtn = page.locator('[data-testid="mobile-topbar"] button[aria-label="Show member list"]');
      await sheetBtn.click();
      await page.waitForSelector('.mobile-members-sheet[role="dialog"]', { timeout: 8000 });
      await waitMemberRow(page, member.displayName, 20000);
      const sheetText = await page.locator('.mobile-members-sheet').innerText();
      includes(sheetText, member.displayName, 'member sheet contents');
      await page.click('.mobile-members-sheet button[aria-label="Close members"]');
      await page.waitForSelector('.mobile-members-sheet', { state: 'detached', timeout: 5000 });
      return 'member sheet listed members and closed';
    });

    await t.check('[K2] no page errors during mobile checks', async () => {
      const list = [...errors.page, ...errors.console];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors';
    });
  } finally {
    await ctx.close();
  }
}
