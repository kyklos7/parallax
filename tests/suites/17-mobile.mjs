import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, waitForChannelHeader, waitForMessage, waitGatewayReady, waitMemberRow } from '../lib/helpers.mjs';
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
      assert(Math.abs(drawer.width - WIDTH) <= 2, `drawer should be full-width, got ${drawer.width}`);
      const railBox = await page.locator('.drawer.open .server-rail').boundingBox();
      const sideBox = await page.locator('.drawer.open .sidebar').boundingBox();
      assert(railBox && railBox.x >= -1 && railBox.x + railBox.width <= WIDTH, `rail bleeds: ${JSON.stringify(railBox)}`);
      assert(
        sideBox && sideBox.x >= railBox.x + railBox.width - 1 && sideBox.x + sideBox.width <= WIDTH + 1,
        `sidebar overlaps rail / bleeds: rail=${JSON.stringify(railBox)} side=${JSON.stringify(sideBox)}`
      );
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

    await t.check('[I18][zoom] pinch-zoom disabled via viewport meta + gesture/touch guards', async () => {
      const z = await page.evaluate(() => {
        const meta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
        const htmlCs = getComputedStyle(document.documentElement);
        const bodyCs = getComputedStyle(document.body);
        const g = new Event('gesturestart', { bubbles: true, cancelable: true });
        document.dispatchEvent(g);
        const tm = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(tm, 'touches', { value: [{}, {}] });
        document.dispatchEvent(tm);
        const single = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(single, 'touches', { value: [{}] });
        document.dispatchEvent(single);
        return {
          meta,
          htmlTouch: htmlCs.touchAction,
          bodyTouch: bodyCs.touchAction,
          textAdj: htmlCs.webkitTextSizeAdjust || htmlCs.textSizeAdjust || '',
          gesturePrevented: g.defaultPrevented,
          multiTouchPrevented: tm.defaultPrevented,
          singleTouchPrevented: single.defaultPrevented,
        };
      });
      includes(z.meta, 'maximum-scale=1.0', 'viewport maximum-scale');
      includes(z.meta, 'user-scalable=no', 'viewport user-scalable');
      includes(z.meta, 'width=device-width', 'viewport width');
      eq(z.htmlTouch, 'pan-x pan-y', 'html touch-action');
      eq(z.bodyTouch, 'pan-x pan-y', 'body touch-action');
      includes(String(z.textAdj), '100%', 'text-size-adjust');
      eq(z.gesturePrevented, true, 'gesturestart must be prevented');
      eq(z.multiTouchPrevented, true, 'multi-touch touchmove must be prevented');
      eq(z.singleTouchPrevented, false, 'single-finger touchmove must not be prevented');
      return `meta locked (${z.meta}); gesturestart prevented; multi-touch blocked; single-finger scroll left alone`;
    });

    await t.check('[I18] mobile layout: no horizontal overflow anywhere (chat/friends/you/settings)', async () => {
      const measure = () =>
        page.evaluate(() => {
          const vw = window.innerWidth;
          const bad = [];
          for (const el of document.querySelectorAll('.app-body *, .settings-card *, .mobile-nav, .mobile-topbar')) {
            const r = el.getBoundingClientRect();
            if (r.width <= 0) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none') continue;
            if (el.closest('.drawer:not(.open)') || el.closest('.friends-tabs')) continue;
            if (el.closest('.settings-nav-scroll')) continue;
            if (r.left < -1.5 || r.right > vw + 1.5) bad.push(`${el.tagName}.${String(el.className).slice(0, 40)}`);
          }
          return { sw: document.documentElement.scrollWidth, iw: vw, bad: bad.slice(0, 5) };
        });
      const chat = await measure();
      assert(chat.sw <= WIDTH + 1, `chat scrollWidth ${chat.sw}`);
      eq(chat.bad.length, 0, `overflowing chat elements: ${chat.bad.join(', ')}`);

      await page.click('.mobile-nav-item[data-tab="friends"]');
      await page.waitForSelector('[data-testid="friends-page"]', { timeout: 8000 });
      await page.waitForSelector('.friends-topbar', { timeout: 5000 });
      const friends = await measure();
      assert(friends.sw <= WIDTH + 1, `friends scrollWidth ${friends.sw}`);
      eq(friends.bad.length, 0, `overflowing friends elements: ${friends.bad.join(', ')}`);
      const ft = await page.evaluate(() => {
        const tabs = [...document.querySelectorAll('.friends-tab')].map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent.trim(), w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right) };
        });
        const bar = document.querySelector('.friends-topbar').getBoundingClientRect();
        const actions = document.querySelector('.friends-topbar-actions').getBoundingClientRect();
        const tabsRow = document.querySelector('.friends-topbar .friends-tabs').getBoundingClientRect();
        return { tabs, bar: { top: bar.top, bottom: bar.bottom, h: bar.height }, actions: { left: actions.left, right: actions.right, top: actions.top, bottom: actions.bottom }, tabsRow: { top: tabsRow.top, bottom: tabsRow.bottom, left: tabsRow.left, right: tabsRow.right, w: tabsRow.width } };
      });
      for (const label of ['Friends', 'Online', 'All', 'Pending']) {
        const tabEl = ft.tabs.find((x) => x.text === label);
        assert(tabEl && tabEl.w >= 40, `friends tab ${label} clipped: ${JSON.stringify(tabEl)}`);
        assert(tabEl.left >= -1 && tabEl.right <= WIDTH + 1, `friends tab ${label} offscreen: ${JSON.stringify(tabEl)}`);
      }
      // tabs row and the action buttons live on separate visual rows (no overlap)
      assert(
        ft.tabsRow.bottom <= ft.actions.top + 2 ||
          ft.tabsRow.top >= ft.actions.bottom - 2 ||
          ft.tabsRow.right <= ft.actions.left + 2 ||
          ft.actions.right <= ft.tabsRow.left + 2,
        `friends tabs overlap actions: tabs=${JSON.stringify(ft.tabsRow)} actions=${JSON.stringify(ft.actions)}`
      );
      assert(ft.bar.h <= 140, `friends topbar unexpectedly tall: ${ft.bar.h}`);

      await page.click('.mobile-nav-item[data-tab="you"]');
      await page.waitForSelector('[data-testid="mobile-you"]', { timeout: 8000 });
      const you = await measure();
      assert(you.sw <= WIDTH + 1, `you scrollWidth ${you.sw}`);
      eq(you.bad.length, 0, `overflowing you elements: ${you.bad.join(', ')}`);
      const youBoxes = await page.evaluate(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
        };
        return {
          banner: r('.mobile-you-banner'),
          avatar: r('.mobile-you-avatar'),
          ident: r('.mobile-you-ident'),
          name: r('.mobile-you-ident h2'),
          edit: r('.mobile-you-edit'),
        };
      });
      for (const k of ['banner', 'avatar', 'ident', 'name', 'edit']) {
        assert(youBoxes[k] && youBoxes[k].w > 0 && youBoxes[k].h > 0, `mobile-you missing/zero ${k}`);
      }
      assert(youBoxes.name.right <= WIDTH + 1 && youBoxes.name.left >= 0, `name overflow ${JSON.stringify(youBoxes.name)}`);
      assert(youBoxes.ident.top >= youBoxes.avatar.bottom - 2, `name row overlaps avatar: ident=${youBoxes.ident.top} avatarBottom=${youBoxes.avatar.bottom}`);
      assert(youBoxes.edit.top >= youBoxes.ident.bottom - 2, `edit button overlaps identity: edit=${youBoxes.edit.top} identBottom=${youBoxes.ident.bottom}`);
      assert(youBoxes.avatar.left >= -1 && youBoxes.avatar.top >= youBoxes.banner.top, 'avatar placement');
      includes(await page.locator('.mobile-you-edit').innerText(), 'Edit Profile', 'Edit Profile button');

      await page.locator('.mobile-you-row', { hasText: 'Settings' }).click();
      await page.waitForSelector('.settings-card', { timeout: 8000 });
      const settings = await measure();
      assert(settings.sw <= WIDTH + 1, `settings scrollWidth ${settings.sw}`);
      eq(settings.bad.length, 0, `overflowing settings elements: ${settings.bad.join(', ')}`);
      const st = await page.evaluate(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return { left: Math.round(b.left), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), display: cs.display };
        };
        return {
          card: r('.settings-card'),
          head: r('.settings-mobile-head'),
          close: r('.settings-mobile-close'),
          search: r('.settings-nav-search'),
          scroll: r('.settings-nav-scroll'),
          scrollW: document.querySelector('.settings-nav-scroll')?.scrollWidth || 0,
          scrollClientW: document.querySelector('.settings-nav-scroll')?.clientWidth || 0,
        };
      });
      assert(st.card && Math.abs(st.card.w - WIDTH) <= 2 && Math.abs(st.card.top) <= 2, `settings card not full-screen: ${JSON.stringify(st.card)}`);
      assert(st.head && st.head.display !== 'none' && Math.abs(st.head.w - WIDTH) <= 2, `settings mobile header missing: ${JSON.stringify(st.head)}`);
      assert(st.close && st.close.w >= 40 && st.close.h >= 40, `settings close missing: ${JSON.stringify(st.close)}`);
      assert(st.search && st.search.left >= 0 && st.search.left + st.search.w <= WIDTH, `settings search overflows: ${JSON.stringify(st.search)}`);
      assert(st.scroll && st.scroll.left >= 0 && st.scroll.left + st.scroll.w <= WIDTH + 1, `settings tabs strip overflows: ${JSON.stringify(st.scroll)}`);
      const navText = await page.locator('.settings-nav-scroll').innerText();
      for (const dead of ['Nitro', 'Shop', 'Quests', 'Sponsored', 'Devices', 'Clips']) {
        assert(!new RegExp(`\\b${dead}\\b`).test(navText), `dead settings entry ${dead} in nav`);
      }
      await page.click('.settings-mobile-close');
      await page.waitForSelector('.settings-card', { state: 'detached', timeout: 5000 });
      return 'chat/friends/you/settings: zero overflow; friends tabs intact; You profile stack clean; settings full-screen with header close + search + tab strip';
    });

    await t.check('[I18] mobile Messages header: title, search, Add Friends, new group, rows', async () => {
      const dmRes = await api(world, '/api/dms', {
        method: 'POST',
        token: owner.token,
        body: {
          recipientId: (await api(world, '/api/users/@me', { token: member.token })).data.id,
        },
      });
      assert([200, 201].includes(dmRes.status), `create DM ${dmRes.status}`);
      const dmId = dmRes.data.id;
      await page.goto(`${world.web}/channels/@me/${dmId}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('.composer textarea', { timeout: 15000 });
      await waitGatewayReady(page, 20000);
      await page.click('[data-testid="mobile-topbar"] button[aria-label="Open navigation"]');
      await page.waitForSelector('.drawer.open .dm-mobile-head', { timeout: 5000 });
      await page.waitForFunction(
        () => {
          const el = document.querySelector('.drawer.open');
          return el && el.getBoundingClientRect().x >= -2;
        },
        undefined,
        { timeout: 5000 }
      );
      const h = await page.evaluate(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
        };
        return {
          title: r('.dm-mobile-title'),
          titleText: (document.querySelector('.dm-mobile-title')?.textContent || '').trim(),
          row: r('.dm-mobile-row'),
          search: r('.dm-mobile-search'),
          add: r('.dm-mobile-addfriends'),
          addText: (document.querySelector('.dm-mobile-addfriends')?.textContent || '').trim(),
          plus: r('.dm-mobile-new'),
          rowBox: r('.dm-row'),
          sidebar: r('.drawer.open .sidebar'),
          rail: r('.drawer.open .server-rail'),
        };
      });
      eq(h.titleText, 'Messages', 'messages title');
      includes(h.addText, 'Add Friends', 'Add Friends pill text');
      assert(h.search && h.search.w >= 90, `search squished: ${JSON.stringify(h.search)}`);
      assert(h.add && h.add.w >= 90, `Add Friends squished: ${JSON.stringify(h.add)}`);
      assert(h.plus && Math.abs(h.plus.w - 40) <= 2, `new group button: ${JSON.stringify(h.plus)}`);
      assert(h.search.right <= h.add.left + 1, `search overlaps Add Friends: search=${JSON.stringify(h.search)} add=${JSON.stringify(h.add)}`);
      assert(h.add.right <= h.plus.left + 1, `Add Friends overlaps +: add=${JSON.stringify(h.add)} plus=${JSON.stringify(h.plus)}`);
      assert(h.plus.right <= WIDTH + 1 && h.title.left >= 0, 'header row overflows');
      assert(h.rowBox && h.rowBox.left >= h.rail.right - 1 && h.rowBox.right <= WIDTH + 1, `dm row misaligned: ${JSON.stringify(h.rowBox)}`);
      assert(h.rowBox.top >= h.row.bottom - 1, `dm row overlaps header: row=${h.rowBox.top} headerBottom=${h.row.bottom}`);
      // search filters the visible rows
      await page.fill('.dm-mobile-search input', 'zzzz-no-match');
      await page.waitForFunction(
        () => /No conversations match that search/i.test(document.querySelector('.dm-empty')?.textContent || ''),
        undefined,
        { timeout: 5000 }
      );
      await page.fill('.dm-mobile-search input', '');
      await page.waitForSelector('.drawer.open .dm-row', { timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.drawer.open'), undefined, { timeout: 5000 });
      return `Messages header aligned (title ${h.title.w}px, search ${h.search.w}px, Add Friends ${h.add.w}px, + 40px); rows under header; search filters; Escape closes drawer`;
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
