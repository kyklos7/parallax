import { assert, eq, includes } from '../lib/harness.mjs';
import {
  messageRow,
  newPage,
  openChannel,
  pageErrors,
  sendMessage,
  waitForMessage,
  waitGatewayReady,
  waitPresence,
} from '../lib/helpers.mjs';

export default async function realtimeSuite({ world, browser, t }) {
  const a = await newPage(browser, { token: world.tokens.A });
  const b = await newPage(browser, { token: world.tokens.B });
  const pageA = a.page;
  const pageB = b.page;

  try {
    // Open A first so its guild detail + WS are ready before B connects; this
    // makes A's view of B coming online a deterministic realtime presence event.
    await openChannel(pageA, world, { expectText: world.messages.a1 });
    await waitGatewayReady(pageA, 20000);
    await pageA.waitForSelector('.member-row', { timeout: 15000 });
    await openChannel(pageB, world, { expectText: world.messages.a1 });
    await waitGatewayReady(pageB, 20000);
    await pageB.waitForSelector('.member-row', { timeout: 15000 });

    await t.check('presence: A sees B come online in realtime', async () => {
      await waitPresence(pageA, world.users.B.displayName, true, 15000);
      const groups = await pageA.locator('.member-group').allInnerTexts();
      const online = groups.find((g) => g.startsWith('Online')) || '';
      return `B row shows status-online on A page; groups: ${online}`;
    });

    await t.check('both clients connected over wss API', async () => {
      const expectedPrefix = `${world.api.replace(/^http/, 'ws')}/ws?token=`;
      const wsA = a.errors.ws.find((u) => u.includes('/ws?token=')) || '';
      const wsB = b.errors.ws.find((u) => u.includes('/ws?token=')) || '';
      assert(wsA.startsWith(expectedPrefix), `A websocket: ${wsA.split('?')[0]}`);
      assert(wsB.startsWith(expectedPrefix), `B websocket: ${wsB.split('?')[0]}`);
      eq(wsA.startsWith('wss://'), true, 'A websocket is wss');
      eq(wsB.startsWith('wss://'), true, 'B websocket is wss');
      return `${wsA.split('?')[0]} (both)`;
    });

    await t.check('A sends message, B receives in realtime', async () => {
      world.messages.liveA = `qa-live-a-${world.tag}`;
      await sendMessage(pageA, world.messages.liveA);
      await waitForMessage(pageA, world.messages.liveA, 10000);
      await waitForMessage(pageB, world.messages.liveA, 12000);
      return world.messages.liveA;
    });

    await t.check('B sends message, A receives in realtime', async () => {
      world.messages.liveB = `qa-live-b-${world.tag}`;
      await sendMessage(pageB, world.messages.liveB);
      await waitForMessage(pageB, world.messages.liveB, 10000);
      await waitForMessage(pageA, world.messages.liveB, 12000);
      return world.messages.liveB;
    });

    await t.check('typing indicator from B shown to A', async () => {
      // The composer throttles TYPING_START to one send per 2.5s; wait out the
      // throttle from B's previous draft change so the event is emitted.
      await pageB.waitForTimeout(2700);
      const taB = pageB.locator('textarea[aria-label^="Message #"]').first();
      await taB.click();
      await pageB.keyboard.type('qa typing probe', { delay: 20 });
      await pageA.waitForSelector('.typing-text', { timeout: 10000 });
      const text = (await pageA.locator('.typing-text').innerText()).trim();
      includes(text, world.users.B.displayName, 'typing text');
      await taB.fill('');
      return text;
    });

    let editedText = '';
    await t.check('A edits own message via UI; B gets realtime MESSAGE_UPDATE', async () => {
      editedText = `${world.messages.liveA} edited`;
      const row = messageRow(pageA, world.messages.liveA);
      await row.hover();
      // Discord-shaped toolbar: edit/delete live in the message "More" menu.
      await row.locator('button[aria-label="More"]').click();
      await pageA.locator('.context-menu-item', { hasText: 'Edit Message' }).click();
      const box = row.locator('.msg-edit textarea');
      await box.waitFor({ timeout: 10000 });
      await box.fill(editedText);
      await box.press('Enter');
      await waitForMessage(pageB, editedText, 12000);
      const count = await pageB.locator('.msg', { hasText: editedText }).locator('.edited-tag').count();
      eq(count, 1, 'edited tag on B');
      return editedText;
    });

    await t.check('A deletes own message via UI; B gets realtime MESSAGE_DELETE', async () => {
      const row = messageRow(pageA, editedText);
      await row.hover();
      await row.locator('button[aria-label="More"]').click();
      await pageA.locator('.context-menu-item', { hasText: 'Delete Message' }).click();
      // Delete now asks for confirmation in a modal.
      await pageA.locator('.confirm-modal .btn-danger', { hasText: 'Delete' }).click();
      await pageB.waitForFunction(
        (text) => {
          const nodes = document.querySelectorAll('.msg-content');
          for (const node of nodes) {
            if ((node.textContent || '').includes(text)) return false;
          }
          return true;
        },
        editedText,
        { timeout: 12000 }
      );
      const stillOnA = await pageA.locator('.msg-content', { hasText: editedText }).count();
      eq(stillOnA, 0, 'deleted message count on A');
      return `removed "${editedText}"`;
    });

    const xssPayload = `<img src=x onerror=window.__xss=1><script>window.__xss=2</script>`;
    await t.check('XSS message delivered to both clients', async () => {
      await sendMessage(pageA, xssPayload);
      await waitForMessage(pageA, xssPayload, 10000);
      await waitForMessage(pageB, xssPayload, 12000);
      const text = await pageB.evaluate((payload) => {
        for (const node of document.querySelectorAll('.msg-content')) {
          const t = node.textContent || '';
          if (t.includes(payload)) return t;
        }
        return '';
      }, xssPayload);
      includes(text, xssPayload, 'B message text');
      return 'literal payload visible on A and B';
    });

    await t.check('XSS payload rendered inert (no DOM injection, no script execution)', async () => {
      for (const [label, page] of [
        ['A', pageA],
        ['B', pageB],
      ]) {
        const probe = await page.evaluate(() => ({
          xss: window.__xss,
          injectedImgs: document.querySelectorAll('.messages img[src="x"]').length,
          scripts: document.querySelectorAll('.messages script').length,
          handlers: document.querySelectorAll('.messages [onerror], .messages [onload]').length,
          literal: [...document.querySelectorAll('.msg-content')].some((n) =>
            (n.textContent || '').includes('<img src=x onerror=window.__xss=1>')
          ),
        }));
        eq(probe.xss, undefined, `${label} window.__xss`);
        eq(probe.injectedImgs, 0, `${label} injected <img src=x>`);
        eq(probe.scripts, 0, `${label} injected <script>`);
        eq(probe.handlers, 0, `${label} injected handler attrs`);
        eq(probe.literal, true, `${label} literal payload text`);
      }
      eq(a.errors.dialogs.length + b.errors.dialogs.length, 0, 'dialog count');
      return 'no img/script/event nodes, no window.__xss on either client';
    });

    await t.check('no page errors during realtime flow', async () => {
      const errsA = pageErrors(a.errors);
      const errsB = pageErrors(b.errors);
      assert(errsA.length === 0, `A errors: ${errsA.slice(0, 3).join(' | ')}`);
      assert(errsB.length === 0, `B errors: ${errsB.slice(0, 3).join(' | ')}`);
      return '0 page errors (A + B)';
    });

    await t.check('B closing moves B offline for A (realtime presence)', async () => {
      const offlineCount = async () =>
        pageA.evaluate(() => {
          const group = [...document.querySelectorAll('.member-group')].find((el) =>
            (el.textContent || '').trim().startsWith('Offline')
          );
          const m = (group && group.textContent.match(/(\d+)/)) || null;
          return m ? Number(m[1]) : 0;
        });
      const before = await offlineCount();
      await b.ctx.close();
      await waitPresence(pageA, world.users.B.displayName, false, 12000);
      const after = await offlineCount();
      eq(after, before + 1, 'offline group count delta after B leaves');
      return `B row .offline; Offline group ${before} → ${after}`;
    });
  } finally {
    try {
      await a.ctx.close();
    } catch {
      /* ignore */
    }
    try {
      await b.ctx.close();
    } catch {
      /* ignore */
    }
  }
}
