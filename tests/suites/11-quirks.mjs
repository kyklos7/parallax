import { assert, eq } from '../lib/harness.mjs';
import { newPage, waitForChannelHeader, waitForMessage, waitGatewayReady, waitPresence } from '../lib/helpers.mjs';
import {
  addMember,
  createGuild,
  registerUser,
  sleep,
} from '../lib/p2.mjs';

export default async function quirksSuite({ world, browser, t }) {
  const q1 = await registerUser(world, 'qk1', 'Quirk One');
  const q2 = await registerUser(world, 'qk2', 'Quirk Two');
  const guild = await createGuild(world, q1, 'Quirks');
  await addMember(world, guild, q1, q2);

  const a = await newPage(browser, { token: q1.token });
  const b = await newPage(browser, { token: q2.token });
  const pageA = a.page;
  const pageB = b.page;

  try {
    for (const page of [pageA, pageB]) {
      await page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await waitForChannelHeader(page, 'general', 15000);
      await page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 15000 });
      await waitGatewayReady(page, 20000);
      await page.waitForSelector('.member-row', { timeout: 15000 });
    }
    await waitPresence(pageA, q2.displayName, true, 15000);

    await t.check('[E23] re-check: typing indicator right after sending', async () => {
      const taB = pageB.locator('textarea[aria-label^="Message #"]').first();
      await taB.click();
      await taB.fill(`qa-typing-send-${world.tag}`);
      await taB.press('Enter');
      await waitForMessage(pageA, `qa-typing-send-${world.tag}`, 10000);
      // Type again within the 2.5s client throttle window.
      await sleep(150);
      await taB.click();
      await pageB.keyboard.type('typing now', { delay: 25 });
      await sleep(1000);
      const typing = await pageA.locator('.typing-text').count();
      if (typing > 0) return 'typing indicator appeared';
      throw new Error(
        `expected .typing-text on A after B types within 2.5s of send; observed none ` +
          `(client throttle suppresses TYPING_START, no trailing send)`
      );
    });

    await t.check('[E23] control: typing indicator appears after throttle window', async () => {
      const taB = pageB.locator('textarea[aria-label^="Message #"]').first();
      await sleep(2800);
      await taB.fill('');
      await taB.click();
      await pageB.keyboard.type('typing later', { delay: 25 });
      await pageA.waitForSelector('.typing-text', { timeout: 10000 });
      const text = (await pageA.locator('.typing-text').innerText()).trim();
      assert(text.includes(q2.displayName), `typing text: ${text}`);
      await taB.fill('');
      return text;
    });

    await t.check('[A14] re-check: self presence on fresh load (2 runs)', async () => {
      await b.ctx.close();
      await waitPresence(pageA, q2.displayName, false, 12000);
      const results = [];
      for (let i = 0; i < 2; i++) {
        const fresh = await newPage(browser, { token: q1.token });
        try {
          await fresh.page.goto(
            `${world.web}/channels/${guild.id}/${guild.generalId}`,
            { waitUntil: 'domcontentloaded', timeout: 30000 }
          );
          await waitGatewayReady(fresh.page, 20000);
          await fresh.page.waitForSelector('.member-row', { timeout: 15000 });
          const rows = await fresh.page.evaluate(() =>
            [...document.querySelectorAll('.member-row')].map((r) => ({
              name: (r.querySelector('.member-name')?.textContent || '').trim(),
              online: !!r.querySelector('.status-online'),
            }))
          );
          const self = rows.find((r) => r.name.includes(q1.displayName));
          const other = rows.find((r) => r.name.includes(q2.displayName));
          results.push({ selfOnline: !!self?.online, otherOnline: !!other?.online });
        } finally {
          await fresh.ctx.close();
        }
      }
      assert(
        results.every((r) => r.selfOnline && !r.otherOnline),
        `presence mismatch across fresh loads: ${JSON.stringify(results)}`
      );
      return `self online + peer offline in both fresh loads: ${JSON.stringify(results)}`;
    });

    await t.check('[K2] no page errors during quirk checks', async () => {
      const list = [...a.errors.page, ...a.errors.console];
      eq(list.length, 0, `page errors: ${list.slice(0, 3).join(' | ')}`);
      return '0 page errors';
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
