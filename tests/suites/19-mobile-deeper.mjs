import { assert, eq, includes } from '../lib/harness.mjs';
import { api, newPage, waitForMessage, waitGatewayReady, waitMemberRow } from '../lib/helpers.mjs';
import { addMember, createChannel, createGuild, registerUser, sleep } from '../lib/p2.mjs';

export default async function mobileDeeperSuite({ world, browser, t }) {
  const owner = await registerUser(world, 'mob2o', 'Mobile2 Owner');
  const member = await registerUser(world, 'mob2m', 'Mobile2 Member');
  const guild = await createGuild(world, owner, 'Mobile2');
  await addMember(world, guild, owner, member);
  const second = await createChannel(world, owner.token, guild.id, {
    name: `mob2-chan-${world.tag}`,
    type: 0,
  });
  assert(second.status === 201, `second channel create ${second.status}`);
  const secondCh = second.data;
  await api(world, `/api/channels/${guild.generalId}/messages`, {
    method: 'POST',
    token: owner.token,
    body: { content: `qa-mobile2-seed-${world.tag}` },
  });

  // ---- 360x800 ----------------------------------------------------------
  const small = await newPage(browser, { token: owner.token, width: 360, height: 800 });
  try {
    await small.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await waitForMessage(small.page, `qa-mobile2-seed-${world.tag}`, 20000);
    await small.page.waitForSelector('[data-testid="mobile-nav"]', { timeout: 10000 });

    await t.check('[I18] 360x800 shell: full-width chat, composer inside viewport, no overflow', async () => {
      const p = await small.page.evaluate(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), right: Math.round(b.right) };
        };
        return {
          isMobile: !!document.querySelector('.app.is-mobile'),
          chat: r('.chat'),
          topbar: r('[data-testid="mobile-topbar"]'),
          nav: r('[data-testid="mobile-nav"]'),
          composer: r('.composer'),
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          innerH: window.innerHeight,
        };
      });
      eq(p.isMobile, true, 'is-mobile');
      assert(p.chat && Math.abs(p.chat.w - 360) <= 2 && Math.abs(p.chat.x) <= 2, `chat rect ${JSON.stringify(p.chat)}`);
      assert(p.composer && p.composer.x >= 0 && p.composer.right <= 360, `composer horizontal ${JSON.stringify(p.composer)}`);
      assert(p.nav && p.composer.bottom <= p.nav.y + 1, `composer bottom ${p.composer?.bottom} vs nav top ${p.nav?.y}`);
      assert(p.nav && p.nav.bottom >= 796, `nav bottom ${p.nav?.bottom}`);
      assert(p.topbar && p.topbar.y === 0, 'topbar y');
      assert(p.scrollW <= 362, `horizontal overflow ${p.scrollW}`);
      return `chat ${p.chat.w}x${p.chat.h}; composer bottom ${p.composer.bottom} ≤ nav top ${p.nav.y}; scrollW ${p.scrollW}`;
    });

    await t.check('[I18] 360x800 drawer opens full-width and closes on Escape', async () => {
      await small.page.click('[data-testid="mobile-topbar"] button[aria-label="Open navigation"]');
      await small.page.waitForSelector('.drawer.open', { timeout: 5000 });
      await small.page.waitForFunction(
        () => {
          const el = document.querySelector('.drawer.open');
          return el && el.getBoundingClientRect().x >= -2;
        },
        undefined,
        { timeout: 5000 }
      );
      const box = await small.page.locator('.drawer.open').boundingBox();
      assert(Math.abs(box.width - 360) <= 2, `drawer should be full-width, got ${box.width}`);
      await small.page.keyboard.press('Escape');
      await small.page.waitForFunction(
        () => !document.querySelector('.drawer.open'),
        undefined,
        { timeout: 5000 }
      );
      return `drawer opened full-width (${Math.round(box.width)}px), Escape closed`;
    });

    await t.check('[I18] 360x800 member sheet + bottom tabs', async () => {
      await small.page.click('[data-testid="mobile-topbar"] button[aria-label="Show member list"]');
      await small.page.waitForSelector('.mobile-members-sheet[role="dialog"]', { timeout: 8000 });
      await waitMemberRow(small.page, member.displayName, 20000);
      includes(await small.page.locator('.mobile-members-sheet').innerText(), member.displayName, 'member sheet');
      await small.page.click('.mobile-members-sheet button[aria-label="Close members"]');
      await small.page.waitForSelector('.mobile-members-sheet', { state: 'detached', timeout: 5000 });

      eq(await small.page.locator('.mobile-nav-item[data-tab="notifications"]').count(), 0, 'notifications tab still present');
      await small.page.click('.mobile-nav-item[data-tab="friends"]');
      await small.page.waitForSelector('[data-testid="friends-page"]', { timeout: 8000 });
      await small.page.click('.mobile-nav-item[data-tab="messages"]');
      await small.page.waitForSelector('.composer textarea', { timeout: 8000 });
      assert(await small.page.locator('.composer textarea').isVisible(), 'composer not visible after tabs');
      return 'member sheet open/close at 360; friends→messages tabs ok (notifications tab removed)';
    });
  } finally {
    await small.ctx.close().catch(() => {});
  }

  // ---- 390x844: channel switch, send message, long-press -----------------
  const big = await newPage(browser, { token: owner.token, width: 390, height: 844 });
  try {
    await big.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await waitForMessage(big.page, `qa-mobile2-seed-${world.tag}`, 20000);
    await big.page.waitForSelector('[data-testid="mobile-nav"]', { timeout: 10000 });

    await t.check('[I18] 390x844 drawer channel switch keeps drawer closed', async () => {
      await big.page.click('[data-testid="mobile-topbar"] button[aria-label="Open navigation"]');
      await big.page.waitForSelector('.drawer.open', { timeout: 5000 });
      await big.page.locator('.channel-row', { hasText: secondCh.name }).click();
      await big.page.waitForURL((u) => u.pathname === `/channels/${guild.id}/${secondCh.id}`, {
        timeout: 10000,
      });
      await big.page.waitForFunction(
        (name) => (document.querySelector('.mobile-topbar-title')?.textContent || '').trim() === name,
        `#${secondCh.name}`,
        { timeout: 10000 }
      );
      await big.page.waitForFunction(() => !document.querySelector('.drawer.open'), undefined, {
        timeout: 5000,
      });
      return `switched to #${secondCh.name}`;
    });

    const sendText = `qa-mobile-send-${world.tag}`;
    await t.check('[I18][E1] 390x844 send message from mobile composer', async () => {
      const ta = big.page.locator('.composer textarea').first();
      await ta.click();
      await ta.fill(sendText);
      await ta.press('Enter');
      await waitForMessage(big.page, sendText, 10000);
      let list = null;
      for (let i = 0; i < 40; i++) {
        list = await api(world, `/api/channels/${secondCh.id}/messages?limit=10`, {
          token: owner.token,
        });
        if (Array.isArray(list.data) && list.data.some((m) => m.content === sendText)) break;
        await sleep(250);
      }
      assert(list.data.some((m) => m.content === sendText), 'sent message missing via API');
      const rect = await big.page.evaluate(() => {
        const taEl = document.querySelector('.composer textarea');
        const nav = document.querySelector('[data-testid="mobile-nav"]');
        const r = taEl.getBoundingClientRect();
        const n = nav.getBoundingClientRect();
        return { bottom: Math.round(r.bottom), navTop: Math.round(n.top), right: Math.round(r.right) };
      });
      assert(rect.right <= 390, `composer textarea right ${rect.right}`);
      assert(rect.bottom <= rect.navTop + 1, `composer bottom ${rect.bottom} vs nav ${rect.navTop}`);
      return `message delivered; composer bottom ${rect.bottom} ≤ nav ${rect.navTop}`;
    });

    await t.check('[I11][I18] touch long-press on message opens context menu', async () => {
      let rect = null;
      for (let i = 0; i < 20; i++) {
        rect = await big.page.evaluate((text) => {
          const row = [...document.querySelectorAll('.msg')].find((r) =>
            (r.textContent || '').includes(text)
          );
          if (!row) return null;
          const b = row.getBoundingClientRect();
          return { x: Math.round(b.x + 40), y: Math.round(b.y + Math.min(18, b.height / 2)) };
        }, sendText);
        if (rect) break;
        await big.page.waitForTimeout(100);
      }
      assert(rect, 'message row not found');
      await big.page.evaluate(({ x, y }) => {
        const row = document.elementFromPoint(x, y)?.closest('.msg') || document.querySelector('.msg');
        const opts = {
          bubbles: true,
          cancelable: true,
          pointerType: 'touch',
          pointerId: 9,
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: x,
          clientY: y,
        };
        row.dispatchEvent(new PointerEvent('pointerdown', opts));
      }, rect);
      await big.page.waitForSelector('.context-menu[role="menu"]', { timeout: 6000 });
      const menuText = await big.page.locator('.context-menu').innerText();
      includes(menuText, 'Reply', 'long-press message menu');
      await big.page.evaluate(({ x, y }) => {
        const row = document.elementFromPoint(x, y)?.closest('.msg') || document.querySelector('.msg');
        row.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            pointerType: 'touch',
            pointerId: 9,
            isPrimary: true,
            button: 0,
            clientX: x,
            clientY: y,
          })
        );
      }, rect);
      await big.page.keyboard.press('Escape');
      await big.page.waitForSelector('.context-menu', { state: 'detached', timeout: 5000 });
      return 'long-press (pointerdown 480ms) opened message menu with Reply';
    });

    await t.check('[K2] no page errors during deeper mobile checks', async () => {
      const list = [...big.errors.page, ...big.errors.console];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors';
    });
  } finally {
    await big.ctx.close().catch(() => {});
  }
}
