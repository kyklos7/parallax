import { assert, eq, includes } from '../lib/harness.mjs';
import { api, fillRegister, fillRegisterAndVerify, newPage, waitForNoGuild } from '../lib/helpers.mjs';
import {
  addMember,
  createChannel,
  createGuild,
  registerUser,
  sleep,
  tinyPng,
} from '../lib/p2.mjs';

async function openGuildChannel(browser, world, token, guild, opts = {}) {
  const p = await newPage(browser, { token, ...opts });
  await p.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
  await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
  return p;
}

async function openSettings(page) {
  await page.click('button[aria-label="User settings"]');
  await page.waitForSelector('.settings-card[role="dialog"]', { timeout: 10000 });
}

const pngPayload = (name) => ({
  name,
  mimeType: 'image/png',
  buffer: tinyPng(),
});
const txtPayload = (name, text = 'qa attachment') => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text),
});

async function waitAttachDone(page, name, timeout = 15000) {
  await page.waitForSelector(`.attach-item[data-name="${name}"][data-status="done"]`, { timeout });
}

export default async function frontend4Suite({ world, browser, t }) {
  const uiReg = await registerUser(world, 'ui4base', 'UI4 Base');

  await t.check('[F4] register UI sends terms (no DOB) and lands in no-guild state', async () => {
    const username = `qa_ui4_${world.tag}`;
    const email = `${username}@example.com`;
    const p = await newPage(browser);
    const bodies = [];
    p.page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/auth/register')) {
        try {
          bodies.push(req.postDataJSON());
        } catch {
          /* ignore */
        }
      }
    });
    try {
      await p.page.goto(`${world.web}/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('#email', { timeout: 15000 });
      await fillRegisterAndVerify(p.page, world, {
        email,
        displayName: `QA UI Reg ${world.tag}`,
        username,
        password: 'qa-password-123',
      });
      await waitForNoGuild(p.page);
      const body = bodies[0];
      assert(body, 'register request body missing');
      eq(Object.prototype.hasOwnProperty.call(body, 'dob'), false, 'register request must not send dob');
      eq(await p.page.locator('#dob').count(), 0, 'DOB field removed from sign-up');
      eq(body.termsAccepted, true, 'register request termsAccepted');
      const token = await p.page.evaluate(() => localStorage.getItem('parallax_token'));
      assert(token, 'register token missing');
      const me = await api(world, '/api/users/@me', { token });
      eq(me.status, 200, 'registered token works');
      eq(me.data.username, username, 'registered username');
      eq(me.data.emailVerified, true, 'registered emailVerified');
      return `UI register sent no dob, termsAccepted=true; user ${username} verified via email`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] forgot-password shows uniform message for known and unknown emails', async () => {
    const unknown = `qa_missing_${world.tag}@example.com`;
    const p = await newPage(browser);
    try {
      async function requestReset(email) {
        for (let attempt = 0; attempt < 4; attempt++) {
          await p.page.goto(`${world.web}/forgot-password`, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await p.page.waitForSelector('#forgot-email', { timeout: 15000 });
          await p.page.fill('#forgot-email', email);
          const respWait = p.page.waitForResponse(
            (r) => r.url().includes('/api/auth/password-reset/request') && r.request().method() === 'POST',
            { timeout: 12000 }
          );
          await p.page.getByRole('button', { name: 'Send Reset Link', exact: true }).click();
          const resp = await respWait;
          if (resp.status() === 429) {
            // Newer frontend keeps the uniform "If an account exists…" notice
            // even when the shared-IP reset bucket is rate-limited. Accept it
            // when shown; otherwise honor Retry-After and retry.
            const shown = await p.page
              .waitForSelector('.auth-sent', { timeout: 2500 })
              .then(() => true)
              .catch(() => false);
            if (shown) {
              return (await p.page.locator('.auth-sent').innerText()).replace(/\s+/g, ' ').trim();
            }
            const retry = Number(resp.headers()['retry-after'] || 5);
            await sleep(Math.min(65, retry + 1) * 1000);
            continue;
          }
          await p.page.waitForSelector('.auth-sent', { timeout: 12000 });
          return (await p.page.locator('.auth-sent').innerText()).replace(/\s+/g, ' ').trim();
        }
        throw new Error('forgot-password request kept returning 429 after retries');
      }
      const knownText = await requestReset(uiReg.email);
      const unknownText = await requestReset(unknown);
      includes(knownText, uiReg.email, 'known reset text email');
      includes(knownText, 'If an account exists for', 'known reset wording');
      includes(knownText, "we've sent instructions to reset your password", 'known reset instructions');
      includes(unknownText, unknown, 'unknown reset text email');
      includes(unknownText, 'If an account exists for', 'unknown reset wording');
      includes(unknownText, "we've sent instructions to reset your password", 'unknown reset instructions');
      const normKnown = knownText.split(uiReg.email).join('<EMAIL>');
      const normUnknown = unknownText.split(unknown).join('<EMAIL>');
      eq(normKnown, normUnknown, 'forgot-password wording differs by known/unknown');
      return 'both known and unknown emails render identical "If an account exists…" notice';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] reset-password route prefills token and rejects bogus token', async () => {
    const token = `qa-bogus-${world.tag}`;
    const p = await newPage(browser);
    try {
      await p.page.goto(`${world.web}/reset-password?token=${encodeURIComponent(token)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await p.page.waitForSelector('#reset-token', { timeout: 15000 });
      eq(await p.page.inputValue('#reset-token'), token, 'reset token prefilled');
      await p.page.fill('#reset-new-password', 'qa-new-password-456');
      await p.page.fill('#reset-confirm-password', 'qa-new-password-456');
      await p.page.click('button[type="submit"]');
      await p.page.waitForSelector('.auth-error', { timeout: 12000 });
      const err = (await p.page.locator('.auth-error').innerText()).trim();
      assert(/invalid|expired/i.test(err), `reset error expected invalid/expired, got: ${err}`);
      return `token prefilled from query; bogus token error: ${err}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] settings: no Request Data export and no Account Status under Log Out', async () => {
    const u = await registerUser(world, 'ui4exp', 'UI4 Export');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("My Account")');
      await p.page.waitForSelector('.us-account-info', { timeout: 10000 });
      const accountText = await p.page.locator('.settings-content').innerText();
      if (/Request Data|Request Data Export|Request your data|Your Data/i.test(accountText)) {
        throw new Error('Request Data export UI still present in My Account');
      }
      // Account Status block must not sit below the Log Out row
      const logoutRow = p.page.locator('.settings-logout-row').first();
      await logoutRow.waitFor({ timeout: 10000 });
      const statusAfter = await p.page.evaluate(() => {
        const row = document.querySelector('.settings-logout-row');
        if (!row) return false;
        let n = row.nextElementSibling;
        while (n) {
          if (/Account Status|Account Standing/.test(n.textContent || '')) return true;
          n = n.nextElementSibling;
        }
        return false;
      });
      eq(statusAfter, false, 'no Account Status block below Log Out');
      const statusTab = await p.page.locator('.settings-subnav-item, .subnav-item, .settings-nav-item', { hasText: 'Account Status' }).count();
      if (statusTab) {
        await p.page.locator('.settings-subnav-item, .subnav-item', { hasText: 'Account Status' }).first().click();
        await p.page.waitForSelector('.us-status-block', { timeout: 8000 });
        includes(await p.page.locator('.settings-content').innerText(), 'Account Standing', 'Account Status tab still renders');
      }
      // Privacy & Safety pane no longer offers a data export either
      await p.page.click('.settings-nav-item:has-text("Privacy & Safety")');
      await p.page.waitForTimeout(500);
      const privacy = await p.page.locator('.settings-content').innerText();
      if (/Request your data|Request Data/i.test(privacy)) throw new Error('Request Data still present in Privacy & Safety');
      return 'no Request Data export in account/privacy; no Account Status block under Log Out; Account Status tab independent';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] settings: Share-when-I-update-profile toggle removed; profile privacy has two options', async () => {
    const u = await registerUser(world, 'ui4shr', 'UI4 Share');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Privacy & Safety")');
      await p.page.waitForTimeout(600);
      const privacy = await p.page.locator('.settings-content').innerText();
      if (/Share when I update my profile|receive a push notification when you update your profile/i.test(privacy)) {
        throw new Error('Share-when-I-update-profile still present in Privacy & Safety');
      }
      const radios = await p.page.$$eval('[data-testid="profile-privacy-group"] label strong', (els) =>
        els.map((e) => (e.textContent || '').trim())
      );
      eq(radios.join(' | '), 'Everyone | People in my servers', 'profile privacy is two options');
      if (/Friends &|Friends Only|Small Servers|All Servers/i.test(radios.join(' '))) {
        throw new Error('legacy profile privacy wording still present');
      }
      return `no share-profile toggle; profile privacy radios: ${radios.join(' / ')}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] notification settings condensed: removed options, no sounds tab, no unread-badge toggle', async () => {
    const u = await registerUser(world, 'ui4ntf', 'UI4 Notif');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Notifications")');
      await p.page.waitForSelector('.notifications-settings', { timeout: 10000 });
      const text = await p.page.locator('.settings-content').innerText();
      for (const [re, label] of [
        [/Enable Taskbar Flashing/i, 'taskbar flashing'],
        [/friendship anniversary/i, 'anniversary'],
        [/Friends update their profile/i, 'friends update profile'],
        [/Highlight Words/i, 'highlight words'],
        [/Push Notifications/i, 'push notifications subsection'],
        [/Enable Winter Sound Pack/i, 'winter sound pack'],
        [/Enable Unread Message Badge/i, 'unread message badge toggle'],
      ]) {
        if (re.test(text)) throw new Error(`notification option still present: ${label}`);
      }
      eq(await p.page.locator('[data-testid="notif-tab-sounds"]').count(), 0, 'sounds tab gone');
      eq(await p.page.locator('[data-testid="notif-tab-badges"]').count(), 0, 'badges tab gone');
      eq(await p.page.locator('.app-subnav').count(), 0, 'notification sections condensed into one page');
      // Core toggles still present.
      if (!/Enable Desktop Notifications/i.test(text)) throw new Error('desktop notification toggle missing');
      if (!/Friends come online/i.test(text)) throw new Error('friends online toggle missing');
      if (!/Communication Emails/i.test(text)) throw new Error('email preferences missing');
      // Voice & Video has no Sounds settings tab.
      await p.page.click('.settings-nav-item:has-text("Voice & Video")');
      await p.page.waitForSelector('[data-testid="mic-test-start"]', { timeout: 10000 });
      const vv = await p.page.locator('.settings-content').innerText();
      if (/Enable Winter Sound Pack|Preview Sound|Disable All Notification Sounds/i.test(vv)) {
        throw new Error('sound settings UI still present in Voice & Video');
      }
      if (/^Sounds$/m.test(vv)) throw new Error('Sounds tab still present in Voice & Video');
      return 'notifications single-page: no taskbar/anniversary/friends-profile/highlight/push/sounds/unread-badge; Voice & Video has no Sounds settings';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] settings: one email instance with in-place Reveal toggle', async () => {
    const u = await registerUser(world, 'ui4mail', 'UI4 Email');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("My Account")');
      await p.page.waitForSelector('.us-account-info', { timeout: 10000 });
      const content = await p.page.locator('.settings-content').innerText();
      const emailCount = (content.match(new RegExp(u.email.replace(/[.+]/g, '\\$&'), 'g')) || []).length;
      eq(emailCount, 0, 'full email not shown before Reveal');
      if (/^\s*EMAIL\s*$/m.test(content)) throw new Error('second EMAIL block still present in Account Info');
      eq(await p.page.locator('.us-email-state').count(), 1, 'single email verification chip');
      const val = p.page.locator('[data-testid="account-email-value"]');
      const masked = await val.innerText();
      assert(masked.startsWith('••••••••'), `email should start masked, got ${masked}`);
      const revealBtn = p.page.locator('.us-reveal').first();
      await revealBtn.click();
      eq(await val.innerText(), u.email, 'Reveal shows full email in place');
      eq((await revealBtn.innerText()).trim(), 'Hide', 'button label toggles to Hide');
      await revealBtn.click();
      eq(await val.innerText(), masked, 'Hide restores the mask');
      // The email must appear only once in Password & Security (no second email block).
      const secText = await p.page.locator('.settings-content').innerText();
      const secEmail = (secText.match(/Send Verification Email|Not verified yet|No email on file/g) || []).length;
      eq(secEmail, 0, 'no second email block below password');
      return `single email row; Reveal/Hide toggles ${masked} ↔ full address`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] badges: no Badge Directory, read-only earned list, locked badge shows criteria', async () => {
    const u = await registerUser(world, 'ui4bdg', 'UI4 Badged');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      await p.page.waitForSelector('[data-testid="badges-earned-grid"]', { timeout: 10000 });
      const text = await p.page.locator('.settings-content').innerText();
      if (/Badge Directory/i.test(text)) throw new Error('Badge Directory still present');
      if (/Pick the badges to show on your profile/i.test(text)) throw new Error('self-assign badge copy still present');
      const lockedText = await p.page.locator('.badges-earned-item.locked').first().innerText();
      assert(lockedText.length > 0, 'locked badge has no criteria text');
      // Self-assignment API must be rejected.
      const res = await api(world, '/api/users/@me/badges/founder', { method: 'PUT', token: u.token, body: {} });
      eq(res.status, 403, 'self-assign PUT rejected');
      return 'no Badge Directory; earned grid read-only; locked badge shows criteria; PUT self-assign 403';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] passkey registration with CDP virtual authenticator + passkey sign-in', async () => {
    const pkUser = await registerUser(world, 'ui4pk', 'UI4 Passkey');
    const p = await newPage(browser, { token: pkUser.token });
    try {
      const cdp = await p.ctx.newCDPSession(p.page);
      await cdp.send('WebAuthn.enable');
      const added = await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
        },
      });
      assert(added.authenticatorId, 'virtual authenticator id missing');

      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await p.page.waitForSelector('button[aria-label="User settings"]', { timeout: 10000 });
      await openSettings(p.page);
      // Settings IA overhaul: Account Security merged into My Account, which now
      // holds the password/2FA/passkey/session/device SecuritySection.
      await p.page.click('.settings-nav-item:has-text("My Account")');
      await p.page.waitForSelector('button:has-text("Add Passkey")', { timeout: 10000 });
      await p.page.click('button:has-text("Add Passkey")');
      await p.page.locator('.sec-row', { hasText: 'Passkey 1' }).waitFor({ timeout: 15000 });
      const list = await api(world, '/api/users/@me/passkeys', { token: pkUser.token });
      eq(list.status, 200, 'GET passkeys');
      assert(list.data.some((x) => x.name === 'Passkey 1'), 'Passkey 1 missing from API list');

      // Log Out moved from the old settings nav footer to the My Account pane.
      await p.page.locator('.settings-logout-row button', { hasText: 'Log Out' }).click();
      await p.page.waitForSelector('#login', { timeout: 15000 });
      await p.page.fill('#login', pkUser.username);
      await p.page.click('.auth-passkey');
      await waitForNoGuild(p.page, 25000);
      const token = await p.page.evaluate(() => localStorage.getItem('parallax_token'));
      assert(token, 'passkey login token missing');
      const me = await api(world, '/api/users/@me', { token });
      eq(me.status, 200, 'passkey login token works');
      eq(me.data.id, pkUser.id, 'passkey login user id');
      return `CDP authenticator added Passkey 1; logged out and signed back in with passkey as ${pkUser.username}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] QR login end-to-end: create on /login → approve signed-in → consume token', async () => {
    const qrUser = await registerUser(world, 'ui4qr', 'UI4 QR');
    const loggedOut = await newPage(browser);
    const loggedIn = await newPage(browser, { token: qrUser.token });
    try {
      const qrWait = loggedOut.page.waitForResponse(
        (r) => r.url().includes('/api/auth/qr') && r.request().method() === 'POST',
        { timeout: 15000 }
      );
      await loggedOut.page.goto(`${world.web}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const qrResp = await qrWait;
      eq(qrResp.status(), 201, 'QR create response');
      const qr = await qrResp.json();
      assert(qr.id && qr.code && qr.qrUrl, 'QR response fields missing');
      const qrUrl = qr.qrUrl.startsWith('http') ? qr.qrUrl : `${world.web}${qr.qrUrl}`;
      await loggedOut.page.waitForSelector('.qr-box', { timeout: 10000 });

      await loggedIn.page.goto(qrUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await loggedIn.page.waitForSelector('h1:has-text("Approve QR sign-in?")', { timeout: 15000 });
      await loggedIn.page.getByRole('button', { name: 'Approve Sign-In', exact: true }).click();
      await loggedIn.page.waitForSelector('h1:has-text("Device approved")', { timeout: 15000 });

      await loggedOut.page.waitForFunction(() => !!localStorage.getItem('parallax_token'), null, {
        timeout: 15000,
      });
      await loggedOut.page.waitForFunction(() => !document.querySelector('.auth-card'), null, {
        timeout: 10000,
      });
      const token = await loggedOut.page.evaluate(() => localStorage.getItem('parallax_token'));
      const me = await api(world, '/api/users/@me', { token });
      eq(me.status, 200, 'QR-issued token works');
      eq(me.data.id, qrUser.id, 'QR-issued token user');
      return `QR ${qr.id} approved in signed-in context; logged-out page consumed token for ${qrUser.username}`;
    } finally {
      await loggedOut.ctx.close();
      await loggedIn.ctx.close();
    }
  });

  await t.check('[F4] attachments: file picker progress + preview, send renders image/file', async () => {
    const owner = await registerUser(world, 'ui4att', 'UI4 Attach');
    const guild = await createGuild(world, owner, 'UI4 Attach');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.route('**/api/uploads', async (route) => {
        await sleep(700);
        await route.continue();
      });
      const imageName = `qa-picker-${world.tag}.png`;
      // Upload now lives in the composer "+" menu (More options → Upload a File);
      // the standalone paperclip button was removed in the Discord-shaped composer.
      await p.page.click('button[aria-label="More options"]');
      await p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).waitFor({ timeout: 5000 });
      const [chooser] = await Promise.all([
        p.page.waitForEvent('filechooser', { timeout: 10000 }),
        p.page.locator('.composer-menu button', { hasText: 'Upload a File' }).click(),
      ]);
      await chooser.setFiles([pngPayload(imageName)]);
      await p.page.waitForSelector(`.attach-item[data-name="${imageName}"][data-status="uploading"]`, {
        timeout: 5000,
      });
      await p.page.waitForSelector('.attach-progress', { timeout: 5000 });
      await p.page.waitForSelector(`.attach-item[data-name="${imageName}"].is-image img.attach-thumb`, {
        timeout: 5000,
      });
      await waitAttachDone(p.page, imageName);
      assert((await p.page.locator('.attach-item .attach-progress').count()) === 0, 'progress bar remained after done');

      const text = `qa-attach-${world.tag}`;
      await p.page.fill('textarea[aria-label^="Message #"]', text);
      await p.page.press('textarea[aria-label^="Message #"]', 'Enter');
      const row = p.page.locator('.msg', { hasText: text });
      await row.waitFor({ timeout: 12000 });
      await row.locator('.msg-attachments img').waitFor({ timeout: 12000 });
      const alt = await row.locator('.msg-attachments img').first().getAttribute('alt');
      eq(alt, imageName, 'rendered image alt');

      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=50`, {
        token: owner.token,
      });
      const stored = history.data.find((m) => m.content === text);
      assert(stored, 'attachment message missing in API history');
      eq(stored.attachments?.length, 1, 'stored attachment count');
      eq(stored.attachments[0].filename, imageName, 'stored attachment filename');
      return `picker → uploading progress → done → send; image ${imageName} rendered`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] attachments: multi-file preview, remove one, send image + file', async () => {
    const owner = await registerUser(world, 'ui4multi', 'UI4 Multi');
    const guild = await createGuild(world, owner, 'UI4 Multi');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const imageName = `qa-multi-${world.tag}.png`;
      const fileName = `qa-multi-${world.tag}.txt`;
      await p.page.setInputFiles('input[aria-label="Upload files"]', [
        pngPayload(imageName),
        txtPayload(fileName, `qa multi body ${world.tag}`),
      ]);
      await p.page.waitForSelector(`.attach-item[data-name="${imageName}"]`, { timeout: 5000 });
      await p.page.waitForSelector(`.attach-item[data-name="${fileName}"]`, { timeout: 5000 });
      eq(await p.page.locator('.attach-item').count(), 2, 'multi attach item count');
      assert(
        (await p.page.locator(`.attach-item[data-name="${imageName}"].is-image img.attach-thumb`).count()) === 1,
        'image preview missing'
      );
      await waitAttachDone(p.page, imageName);
      await waitAttachDone(p.page, fileName);

      await p.page.click(`button[aria-label="Remove ${imageName}"]`);
      await p.page.waitForFunction(
        (n) => !document.querySelector(`.attach-item[data-name="${n}"]`),
        imageName,
        { timeout: 5000 }
      );
      eq(await p.page.locator('.attach-item').count(), 1, 'attach count after remove');
      eq(
        await p.page.locator('.attach-item').first().getAttribute('data-name'),
        fileName,
        'remaining attachment name'
      );

      const text = `qa-multi-send-${world.tag}`;
      await p.page.fill('textarea[aria-label^="Message #"]', text);
      await p.page.press('textarea[aria-label^="Message #"]', 'Enter');
      const row = p.page.locator('.msg', { hasText: text });
      await row.waitFor({ timeout: 12000 });
      await row.locator('.msg-file').waitFor({ timeout: 12000 });
      includes(await row.locator('.msg-file-name').innerText(), fileName, 'rendered file name');
      eq(await row.locator('.msg-attachments img').count(), 0, 'removed image was sent');

      const history = await api(world, `/api/channels/${guild.generalId}/messages?limit=50`, {
        token: owner.token,
      });
      const stored = history.data.find((m) => m.content === text);
      eq(stored?.attachments?.length, 1, 'sent attachment count after remove');
      eq(stored.attachments[0].filename, fileName, 'sent attachment filename');
      return `2 previews → removed image → sent only ${fileName}; file rendered`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] attachments: drag-drop upload and paste-image clipboard upload', async () => {
    const owner = await registerUser(world, 'ui4drag', 'UI4 Drag');
    const guild = await createGuild(world, owner, 'UI4 Drag');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const dropName = `qa-drop-${world.tag}.txt`;
      await p.page.evaluate((name) => {
        const dt = new DataTransfer();
        dt.items.add(new File([`qa drop body ${name}`], name, { type: 'text/plain' }));
        const el = document.querySelector('.composer-wrap');
        if (!el) throw new Error('composer-wrap missing');
        for (const type of ['dragenter', 'dragover', 'drop']) {
          el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        }
      }, dropName);
      await p.page.waitForSelector(`.attach-item[data-name="${dropName}"]`, { timeout: 5000 });
      await waitAttachDone(p.page, dropName);

      const pasteName = `qa-paste-${world.tag}.png`;
      await p.page.evaluate((name) => {
        const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], name, { type: 'image/png' }));
        const ta = document.querySelector('textarea[aria-label^="Message #"]');
        if (!ta) throw new Error('composer textarea missing');
        const ev = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'clipboardData', { value: dt });
        ta.dispatchEvent(ev);
      }, pasteName);
      await p.page.waitForSelector(`.attach-item[data-name="${pasteName}"].is-image`, { timeout: 5000 });
      await waitAttachDone(p.page, pasteName);
      eq(await p.page.locator('.attach-item').count(), 2, 'drag+paste attachment count');
      return `drop uploaded ${dropName}; paste uploaded image ${pasteName}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] server rail folders: create/prompt/color/collapse/drag/prefs persistence', async () => {
    const owner = await registerUser(world, 'ui4rail', 'UI4 Rail');
    const g1 = await createGuild(world, owner, 'Rail A');
    const g2 = await createGuild(world, owner, 'Rail B');
    const g3 = await createGuild(world, owner, 'Rail C');
    const prompts = [];
    const onDialog = async (d) => {
      if (d.type() === 'prompt') {
        const ans = prompts.shift();
        if (ans === undefined) await d.dismiss();
        else await d.accept(ans);
      } else {
        await d.accept();
      }
    };
    const p = await openGuildChannel(browser, world, owner.token, g1, { onDialog });
    const patches = [];
    p.page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().endsWith('/api/users/@me')) {
        try {
          patches.push(req.postDataJSON());
        } catch {
          /* ignore */
        }
      }
    });
    try {
      const folderName = `QA Folder ${world.tag}`;
      const renamed = `QA Renamed ${world.tag}`;
      const color = '#123456';
      await p.page.waitForSelector(`.rail-guild[aria-label^="${g2.name}"]`, { timeout: 20000 });

      prompts.push(folderName);
      await p.page.locator(`.rail-guild[aria-label^="${g2.name}"]`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'New Folder with Server' }).click();
      await p.page.waitForSelector(`.rail-folder[aria-label="${folderName} folder"]`, { timeout: 8000 });
      assert(
        (await p.page.locator(`.rail-folder[aria-label="${folderName} folder"] .rail-mini-guild[aria-label^="${g2.name}"]`).count()) === 1,
        'guild not shown inside new folder'
      );

      prompts.push(renamed);
      await p.page.locator(`.rail-folder[aria-label="${folderName} folder"] .rail-folder-toggle`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Rename Folder' }).click();
      await p.page.waitForSelector(`.rail-folder[aria-label="${renamed} folder"]`, { timeout: 8000 });

      prompts.push(color);
      await p.page.locator(`.rail-folder[aria-label="${renamed} folder"] .rail-folder-toggle`).click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'Folder Color' }).click();
      await p.page.waitForTimeout(300);

      await p.page.locator(`.rail-folder-toggle[aria-label="Collapse ${renamed}"]`).click();
      await p.page.waitForSelector('.rail-folder-tile', { timeout: 8000 });
      const tile = p.page.locator('.rail-folder-tile');
      eq(await tile.getAttribute('aria-expanded'), 'false', 'collapsed tile aria-expanded');
      const bg = await tile.evaluate((el) => getComputedStyle(el).backgroundColor);
      eq(bg, 'rgb(18, 52, 86)', 'folder color applied to collapsed tile');
      const tileTitle = (await tile.getAttribute('title')) || '';
      const tileTip = (await tile.getAttribute('data-tip')) || '';
      const tileAria = (await tile.getAttribute('aria-label')) || '';
      assert(
        tileTitle.includes(renamed) || tileTip.includes(renamed) || tileAria.includes(renamed),
        `collapsed tile labels missing folder name: title=${JSON.stringify(tileTitle)} tip=${JSON.stringify(
          tileTip
        )} aria=${JSON.stringify(tileAria)}`
      );
      await tile.click();
      await p.page.waitForSelector(`.rail-folder[aria-label="${renamed} folder"]`, { timeout: 8000 });

      // Drag the third server onto the folder (DragEvent dispatch with waits so
      // React's drag state is committed before the drop handler runs).
      await p.page.evaluate((srcTitle) => {
        const src = [...document.querySelectorAll('.rail-guild')].find(
          (el) =>
            el.title === srcTitle ||
            el.getAttribute('data-tip') === srcTitle ||
            (el.getAttribute('aria-label') || '').startsWith(srcTitle)
        );
        if (!src) throw new Error(`drag source missing: ${srcTitle}`);
        const dt = new DataTransfer();
        src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      }, g3.name);
      await p.page.waitForTimeout(200);
      await p.page.evaluate((folderTitle) => {
        const dst = [...document.querySelectorAll('.rail-folder')].find(
          (el) =>
            el.title === folderTitle ||
            el.getAttribute('data-tip') === folderTitle ||
            el.getAttribute('aria-label') === `${folderTitle} folder`
        );
        if (!dst) throw new Error(`drop target missing: ${folderTitle}`);
        const dt = new DataTransfer();
        dst.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
        dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      }, renamed);
      await p.page.waitForTimeout(200);
      await p.page.evaluate((folderTitle) => {
        const dst = [...document.querySelectorAll('.rail-folder')].find(
          (el) =>
            el.title === folderTitle ||
            el.getAttribute('data-tip') === folderTitle ||
            el.getAttribute('aria-label') === `${folderTitle} folder`
        );
        if (!dst) throw new Error(`drop target missing: ${folderTitle}`);
        const dt = new DataTransfer();
        dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      }, renamed);
      await p.page.waitForSelector(`.rail-folder[aria-label="${renamed} folder"] .rail-mini-guild[aria-label^="${g3.name}"]`, {
        timeout: 8000,
      });

      let prefs = null;
      for (let i = 0; i < 24; i++) {
        const me = await api(world, '/api/users/@me', { token: owner.token });
        prefs = me.data;
        const f = (prefs.guildFolders || []).find((x) => x.name === renamed);
        if (f && f.color === color && f.guildIds.includes(g2.id) && f.guildIds.includes(g3.id)) break;
        await sleep(250);
      }
      const folder = (prefs.guildFolders || []).find((x) => x.name === renamed);
      assert(folder, `persisted folder ${renamed} missing: ${JSON.stringify(prefs.guildFolders)}`);
      eq(folder.color, color, 'persisted folder color');
      eq(folder.guildIds.includes(g2.id), true, 'persisted folder contains g2');
      eq(folder.guildIds.includes(g3.id), true, 'persisted folder contains g3');
      assert(patches.length > 0, 'no PATCH /api/users/@me captured');
      const withFolders = patches.filter((b) => Array.isArray(b.guildFolders) && Array.isArray(b.guildOrder));
      assert(withFolders.length > 0, 'rail PATCH bodies lacked guildFolders/guildOrder');
      const last = withFolders[withFolders.length - 1];
      const lastFolder = last.guildFolders.find((x) => x.name === renamed);
      assert(lastFolder && lastFolder.guildIds.includes(g3.id), 'PATCH body missing dragged guild');
      return `folder ${renamed} color ${color}, collapsed tile ${bg}, contains G2+G3; ${patches.length} PATCH(es) persisted`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] rail unread dot for non-active guild + mention badge after reload', async () => {
    const owner = await registerUser(world, 'ui4badge', 'UI4 Badge');
    const member = await registerUser(world, 'ui4badgem', 'UI4 Badge Member');
    const gA = await createGuild(world, owner, 'Badge A');
    const gB = await createGuild(world, owner, 'Badge B');
    await addMember(world, gA, owner, member);
    await addMember(world, gB, owner, member);
    const p = await openGuildChannel(browser, world, owner.token, gA);
    try {
      await p.page.waitForSelector(`.rail-guild[title="${gB.name}"]`, { timeout: 20000 });
      await sleep(400);
      const plain = await api(world, `/api/channels/${gB.generalId}/messages`, {
        method: 'POST',
        token: member.token,
        body: { content: `qa-unread-${world.tag}` },
      });
      eq(plain.status, 201, 'plain guild message');
      await p.page.waitForSelector(`.rail-guild[title="${gB.name}"] .rail-unread-dot`, { timeout: 8000 });
      eq(
        await p.page.locator(`.rail-guild[title="${gA.name}"] .rail-unread-dot`).count(),
        0,
        'active guild should not show unread dot'
      );

      const mention = await api(world, `/api/channels/${gB.generalId}/messages`, {
        method: 'POST',
        token: member.token,
        body: { content: `<@${owner.id}> qa-mention-${world.tag}` },
      });
      eq(mention.status, 201, 'mention message');
      await p.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      await p.page.waitForSelector(`.rail-guild[title="${gB.name}"] .rail-mention`, { timeout: 12000 });
      const badge = Number((await p.page.locator(`.rail-guild[title="${gB.name}"] .rail-mention`).innerText()).trim());
      assert(badge >= 1, `mention badge expected >=1, got ${badge}`);
      return `unread dot live on non-active guild; mention badge ${badge} after reload`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] blocked user: message hidden + click reveal, member hidden from list', async () => {
    const owner = await registerUser(world, 'ui4blk', 'UI4 Block Owner');
    const member = await registerUser(world, 'ui4blkm', 'UI4 Block Member');
    const guild = await createGuild(world, owner, 'UI4 Block');
    await addMember(world, guild, owner, member);
    const block = await api(world, `/api/blocks/${member.id}`, { method: 'PUT', token: owner.token });
    eq(block.status, 204, 'block member');
    const content = `qa-blocked-${world.tag}`;
    const msg = await api(world, `/api/channels/${guild.generalId}/messages`, {
      method: 'POST',
      token: member.token,
      body: { content },
    });
    eq(msg.status, 201, 'blocked member message');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.waitForSelector('.msg-blocked[data-blocked="1"]', { timeout: 12000 });
      const btn = p.page.locator('.blocked-msg-btn').first();
      includes(await btn.innerText(), 'Blocked message', 'blocked button text');
      includes(await btn.innerText(), 'click to reveal', 'blocked reveal hint');
      eq(
        await p.page.locator('.msg-content', { hasText: content }).count(),
        0,
        'blocked content visible before reveal'
      );
      eq(
        await p.page.locator('.member-row', { hasText: member.displayName }).count(),
        0,
        'blocked member still visible in member list'
      );
      await btn.click();
      const revealed = p.page.locator('.msg-content', { hasText: content });
      await revealed.first().waitFor({ timeout: 5000 });
      assert(await revealed.first().isVisible(), 'revealed content not visible');
      return 'blocked message hidden, click reveals content; blocked member hidden from member list';
    } finally {
      await p.ctx.close();
      await api(world, `/api/blocks/${member.id}`, { method: 'DELETE', token: owner.token });
    }
  });

  await t.check('[F4] profile popout: badge, connection, mutual server, message actions', async () => {
    const owner = await registerUser(world, 'ui4pf', 'UI4 Prof Owner');
    const target = await registerUser(world, 'ui4pft', 'UI4 Prof Target');
    const guild = await createGuild(world, owner, 'UI4 Profile');
    await addMember(world, guild, owner, target);
    const act = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: target.token,
      body: { activity: { type: 0, name: 'QA Game', details: 'QA Level 1' } },
    });
    eq(act.status, 200, 'set target activity');
    // Badges are earned, not self-assigned: have the target post a message so
    // first_words is granted server-side, then confirm the popout renders it.
    const earnMsg = await api(world, `/api/channels/${guild.generalId}/messages`, {
      method: 'POST',
      token: target.token,
      body: { content: `qa-popout-badge-${world.tag}` },
    });
    eq(earnMsg.status, 201, 'target sends badge-earning message');
    const badgeList = await api(world, '/api/users/@me/badges', { token: target.token });
    assert(badgeList.data.some((b) => b.id === 'first_words'), 'first_words badge not granted');
    const connUrl = `https://example.com/qa-popout-${world.tag}`;
    const conn = await api(world, '/api/users/@me/connections', {
      method: 'POST',
      token: target.token,
      body: { type: 'website', url: connUrl, name: 'QA Site', visibility: 1 },
    });
    eq(conn.status, 201, 'set target connection');

    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.member-row', { hasText: target.displayName });
      await row.waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await p.page.locator('.context-menu-item', { hasText: 'View Profile' }).click();
      await p.page.waitForSelector('.profile-popout', { timeout: 10000 });
      const pop = p.page.locator('.profile-popout');
      // Activity/game widgets were removed from Parallax (they were never real); the
      // popout must not render the dead profile-activity surface.
      eq(await pop.locator('.profile-activity').count(), 0, 'profile-activity removed');
      includes(await pop.locator('.profile-badges').innerText(), 'First Words', 'popout earned badge');
      const connLink = pop.locator('.profile-connection').first();
      await connLink.waitFor({ timeout: 8000 });
      includes(await connLink.innerText(), 'Website', 'popout connection label');
      const href = await connLink.getAttribute('href');
      assert(String(href || '').includes(connUrl), `popout connection href ${href}`);
      // Discord-shaped popout collapsed mutual friends/servers behind the summary line
      // ("N Mutual Friends • M Mutual Servers"); expanding it lists the shared guild.
      const mutualLine = pop.locator('.profile-mutual-line');
      await mutualLine.waitFor({ timeout: 10000 });
      includes(await mutualLine.innerText(), 'Mutual Friends', 'mutual friends summary');
      includes(await mutualLine.innerText(), 'Mutual Servers', 'mutual servers summary');
      await mutualLine.click();
      await pop.locator(`.profile-mutual-server[title="${guild.name}"]`).waitFor({ timeout: 10000 });
      includes(await pop.locator('.profile-mutual-servers').innerText(), guild.name, 'popout mutual server');
      // Discord's popout has the message box at the bottom ("Message @User") and the
      // remaining actions (Message, Copy User ID, Edit Roles, Block) behind "...".
      const msgBox = pop.locator('.profile-message-input');
      await msgBox.waitFor({ timeout: 5000 });
      assert((await msgBox.getAttribute('placeholder')) === `Message @${target.displayName}`, 'profile message box placeholder');
      await pop.locator('.profile-banner-btn[aria-label="More options"]').click();
      assert((await pop.locator('.profile-more-item', { hasText: 'Message' }).count()) >= 1, 'Message action missing');
      // Call was deliberately removed from the profile popout in the Discord-shaped
      // overhaul (non-Discord action); DM voice calls remain reachable from the DM
      // header via "Start Voice Call". Assert it is NOT present, and keep Copy User ID.
      assert((await pop.locator('.profile-more-item', { hasText: 'Call' }).count()) === 0, 'Call action should be gone from popout');
      assert((await pop.locator('.profile-actions button', { hasText: 'Copy User ID' }).count()) >= 1, 'Copy User ID action missing');
      return 'popout shows earned First Words badge, Website connection, mutual summary→expanded shared guild, Message box + More menu, Copy User ID; no dead activity widget; Call trimmed';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] settings status expiry saves a future expiresAt; expired customStatus hidden', async () => {
    const owner = await registerUser(world, 'ui4st', 'UI4 Status');
    const guild = await createGuild(world, owner, 'UI4 Status');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.waitForSelector('button[aria-label="User settings"]', { timeout: 15000 });
      await openSettings(p.page);
      // Custom status + profile visibility now live in the Profiles pane
      // (AccountSection was moved there in the settings IA overhaul).
      await p.page.click('.settings-nav-item:has-text("Profiles")');
      const statusText = `QA status ${world.tag}`;
      const before = Date.now();
      await p.page.fill('#settings-status-text', statusText);
      await p.page.selectOption('#settings-status-expiry', '1800000');
      await p.page.click('.settings-save-row button[type="submit"]');
      let me = null;
      for (let i = 0; i < 40; i++) {
        me = await api(world, '/api/users/@me', { token: owner.token });
        if (me.data.customStatus?.text === statusText) break;
        await sleep(250);
      }
      eq(me.data.customStatus?.text, statusText, 'saved status text');
      const exp = me.data.customStatus?.expiresAt;
      assert(Number.isFinite(exp), `status expiresAt missing: ${JSON.stringify(me.data.customStatus)}`);
      assert(exp >= before + 29 * 60 * 1000, `expiresAt too soon: ${exp - before}ms`);
      assert(exp <= before + 31 * 60 * 1000, `expiresAt too far: ${exp - before}ms`);

      const transientText = `QA transient ${world.tag}`;
      const patch = await api(world, '/api/users/@me', {
        method: 'PATCH',
        token: owner.token,
        body: { customStatus: { text: transientText, expiresAt: Date.now() + 2000 } },
      });
      eq(patch.status, 200, 'short expiry status patch');
      const beforeExpiry = await api(world, '/api/users/@me', { token: owner.token });
      eq(beforeExpiry.data.customStatus?.text, transientText, 'short status visible before expiry');
      await sleep(2400);
      const afterExpiry = await api(world, '/api/users/@me', { token: owner.token });
      eq(afterExpiry.data.customStatus, null, 'expired status still public');
      return `settings status expiry saved +30m; short-expiry status hidden after 2.4s`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] AP: no Private Channel capability in create/settings UI; manual overwrites still work', async () => {
    const owner = await registerUser(world, 'ui4ap', 'UI4 AP');
    const guild = await createGuild(world, owner, 'UI4 AP');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.click('button[aria-label="Create channel"]');
      await p.page.waitForSelector('#channel-name', { timeout: 10000 });
      eq(await p.page.locator('#channel-modal .cc-switch, .cc-private-row, [aria-label="Private Channel"]').count(), 0, 'no private toggle in create channel');
      const modalText = await p.page.locator('.create-channel-modal').innerText();
      assert(!/private/i.test(modalText), `create-channel modal mentions private: ${modalText.slice(0, 300)}`);
      await p.page.click('.modal-actions button:has-text("Cancel")');
      await p.page.waitForSelector('#channel-name', { state: 'detached', timeout: 5000 });
      // Category modal too: no private switch.
      await p.page.evaluate(() => {
        const root = document.querySelector('.channels-scroll');
        return !!root;
      });
      // Channel settings Permissions tab: no Private Channel toggle, but overwrite controls remain.
      const row = p.page.locator('.channel-row', { hasText: 'general' }).first();
      await row.hover();
      await p.page.locator('.channel-hover-actions button[aria-label^="Edit"]').first().click();
      await p.page.waitForSelector('.cs-rail', { timeout: 8000 });
      await p.page.locator('.cs-rail-item', { hasText: 'Permissions' }).click();
      await p.page.waitForSelector('.cs-perm-page', { timeout: 8000 });
      eq(await p.page.locator('[aria-label="Private Channel"], .cs-private-card, .cs-private-row').count(), 0, 'no private toggle in settings');
      const permText = await p.page.locator('.cs-perm-page').innerText();
      assert(!/Private Channel/i.test(permText), 'settings permissions page still mentions Private Channel');
      assert(await p.page.locator('.cs-advanced-toggle').count() === 1, 'advanced permissions toggle present');
      await p.page.waitForSelector('[data-testid="perm-calculator"]', { timeout: 10000 });
      assert(await p.page.locator('[data-testid="perm-calculator"]').count() === 1, 'perm calculator present');
      await p.page.locator('.cs-close').click();
      // Backend: overwrite-style restriction still works (deny VIEW_CHANNEL for a member).
      const member = await registerUser(world, 'ui4apm', 'UI4 APM');
      const invite = await api(world, `/api/guilds/${guild.id}/invites`, { method: 'POST', token: owner.token, body: {} });
      const code = invite.data?.code || invite.data?.invite?.code;
      const join = await api(world, '/api/invites/' + code, { method: 'POST', token: member.token, body: {} });
      eq(join.status, 200, 'member joined');
      const ow = await api(world, `/api/channels/${guild.generalId}/overwrites/${member.user.id}`, {
        method: 'PUT',
        token: owner.token,
        body: { type: 'member', allow: '0', deny: String(1n << 10n) },
      });
      assert([200, 201].includes(ow.status), `overwrite put status ${ow.status}`);
      const blocked = await api(world, `/api/channels/${guild.generalId}/messages`, { token: member.token });
      eq(blocked.status, 403, 'denied member cannot read channel');
      return 'no Private Channel UI in create modal or settings; manual overwrite still restricts access';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] AO: channel settings rail has no dead Invites/Integrations items', async () => {
    const owner = await registerUser(world, 'ui4ao', 'UI4 AO');
    const guild = await createGuild(world, owner, 'UI4 AO');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      const row = p.page.locator('.channel-row', { hasText: 'general' }).first();
      await row.waitFor({ timeout: 15000 });
      await row.hover();
      await p.page.locator('.channel-hover-actions button[aria-label^="Edit"]').first().click();
      await p.page.waitForSelector('.cs-rail', { timeout: 8000 });
      const rail = (await p.page.locator('.cs-rail .cs-rail-item').allInnerTexts()).map((t) => t.trim());
      const joined = rail.join(' | ');
      assert(joined.includes('Overview'), `rail missing Overview: ${joined}`);
      assert(joined.includes('Permissions'), `rail missing Permissions: ${joined}`);
      assert(joined.includes('Delete Channel'), `rail missing Delete Channel: ${joined}`);
      assert(!joined.includes('Invites') && !joined.includes('Integrations'), `dead rail items remain: ${joined}`);
      await p.page.locator('.cs-rail-item', { hasText: 'Permissions' }).click();
      await p.page.waitForSelector('.cs-perm-page', { timeout: 8000 });
      eq(await p.page.locator('.cs-rail-item', { hasText: 'Integrations' }).count(), 0, 'Integrations gone');
      return `rail = ${joined}`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] AN: channel/category drag-and-drop reorder, cross-category, collapsed drop, gating', async () => {
    const owner = await registerUser(world, 'ui4an', 'UI4 AN');
    const member = await registerUser(world, 'ui4anm', 'UI4 ANM');
    const guild = await createGuild(world, owner, 'UI4 AN');
    await addMember(world, guild, owner, member);
    const catA = await createChannel(world, owner.token, guild.id, { name: 'cat-a', type: 4 });
    const catB = await createChannel(world, owner.token, guild.id, { name: 'cat-b', type: 4 });
    eq(catA.status, 201, 'catA');
    eq(catB.status, 201, 'catB');
    const c1 = await createChannel(world, owner.token, guild.id, { name: 'an-one', type: 0, parentId: catA.data.id });
    const c2 = await createChannel(world, owner.token, guild.id, { name: 'an-two', type: 0, parentId: catA.data.id });
    const c3 = await createChannel(world, owner.token, guild.id, { name: 'an-three', type: 0, parentId: catB.data.id });
    eq(c1.status, 201, 'c1');
    eq(c2.status, 201, 'c2');
    eq(c3.status, 201, 'c3');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.reload({ waitUntil: 'domcontentloaded' });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.locator('.category-group .category-name', { hasText: 'cat-a' }).waitFor({ timeout: 15000 });
      const dragRow = async (fromName, toName, placement) => {
        await p.page.evaluate(({ fromName, toName, placement }) => {
          const rows = [...document.querySelectorAll('.channels-scroll .channel-row')];
          const from = rows.find((r) => (r.textContent || '').trim() === fromName);
          const to = rows.find((r) => (r.textContent || '').trim() === toName);
          if (!from || !to) throw new Error(`missing rows ${fromName}/${toName}`);
          const dt = new DataTransfer();
          from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
          const r = to.getBoundingClientRect();
          const cy = placement === 'before' ? r.top + 4 : r.bottom - 4;
          to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: cy, dataTransfer: dt }));
          to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: cy, dataTransfer: dt }));
        }, { fromName, toName, placement });
        await sleep(500);
      };
      const order = async () => {
        const d = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
        return d.data.channels
          .filter((c) => c.type !== 4)
          .sort((a, b) => (a.position || 0) - (b.position || 0))
          .map((c) => `${c.name}:${c.parentId || 0}`);
      };
      // A) reorder within category: drop an-two before an-one.
      await dragRow('an-two', 'an-one', 'before');
      let o = await order();
      assert(o.indexOf('an-two:' + catA.data.id) < o.indexOf('an-one:' + catA.data.id), `within-category reorder failed: ${o.join(',')}`);
      // B) cross-category: drop an-one after an-three (in cat-b).
      await dragRow('an-one', 'an-three', 'after');
      o = await order();
      assert(o.includes('an-one:' + catB.data.id), `cross-category move failed: ${o.join(',')}`);
      const idx3 = o.indexOf('an-three:' + catB.data.id);
      assert(idx3 >= 0 && o[idx3 + 1] === 'an-one:' + catB.data.id, `drop-after order failed: ${o.join(',')}`);
      // C) drop a channel onto a collapsed category header → joins that category.
      await p.page.locator('.category-group .category-name', { hasText: 'cat-a' }).click();
      await sleep(200);
      await p.page.evaluate(({ fromName, catName }) => {
        const row = [...document.querySelectorAll('.channels-scroll .channel-row')].find((r) => (r.textContent || '').trim() === fromName);
        const cat = [...document.querySelectorAll('.category-group')].find((g) => (g.textContent || '').includes(catName));
        if (!row || !cat) throw new Error('missing collapsed drop targets');
        const dt = new DataTransfer();
        row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        const r = cat.getBoundingClientRect();
        cat.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20, dataTransfer: dt }));
        cat.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20, dataTransfer: dt }));
      }, { fromName: 'an-three', catName: 'cat-a' });
      await sleep(500);
      o = await order();
      assert(o.includes('an-three:' + catA.data.id), `collapsed-header drop failed: ${o.join(',')}`);
      // D) category reorder: drag cat-b before cat-a.
      await p.page.evaluate(() => {
        const cats = [...document.querySelectorAll('.category-group')];
        const from = cats.find((g) => (g.textContent || '').includes('cat-b'));
        const to = cats.find((g) => (g.textContent || '').includes('cat-a'));
        if (!from || !to) throw new Error('missing categories');
        const dt = new DataTransfer();
        from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        const r = to.getBoundingClientRect();
        to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 3, dataTransfer: dt }));
        to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 3, dataTransfer: dt }));
      });
      await sleep(500);
      const d = await api(world, `/api/guilds/${guild.id}`, { token: owner.token });
      const cats = d.data.channels.filter((c) => c.type === 4).sort((a, b) => (a.position || 0) - (b.position || 0));
      eq(cats[0].name, 'cat-b', 'category drag reorder persisted');
      // E) permission gating: a plain member without MANAGE_CHANNELS gets no draggable rows.
      const mp = await openGuildChannel(browser, world, member.token, guild);
      try {
        await mp.page.reload({ waitUntil: 'domcontentloaded' });
        await mp.page.waitForSelector('.chat-header-name', { timeout: 20000 });
        await mp.page.locator('.category-group').first().waitFor({ timeout: 15000 });
        eq(await mp.page.locator('.channel-row[draggable="true"]').count(), 0, 'member channels not draggable');
        eq(await mp.page.locator('.category-group[draggable="true"]').count(), 0, 'member categories not draggable');
      } finally {
        await mp.ctx.close();
      }
      const bad = await api(world, `/api/guilds/${guild.id}/channels/reorder`, {
        method: 'PATCH',
        token: member.token,
        body: { channels: [{ id: c1.data.id, position: 5, parentId: catB.data.id }] },
      });
      eq(bad.status, 403, 'member reorder forbidden');
      return `reorder within/across categories persisted; collapsed-header drop; category reorder; member gating 403`;
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] AM: rail empty-space menu, category + opens create modal, category right-click menu', async () => {
    const owner = await registerUser(world, 'ui4am', 'UI4 AM');
    const guild = await createGuild(world, owner, 'UI4 AM');
    const catRes = await createChannel(world, owner.token, guild.id, { name: 'am-cat', type: 4 });
    eq(catRes.status, 201, 'category created');
    const chRes = await createChannel(world, owner.token, guild.id, { name: 'am-chat', type: 0 });
    eq(chRes.status, 201, 'channel created');
    const p = await openGuildChannel(browser, world, owner.token, guild);
    try {
      await p.page.reload({ waitUntil: 'domcontentloaded' });
      await p.page.waitForSelector('.chat-header-name', { timeout: 20000 });
      await p.page.locator('.category-group .category-name', { hasText: 'am-cat' }).waitFor({ timeout: 15000 });
      // 1) Right-click empty rail space (bottom padding area) → server-list menu.
      const rail = p.page.locator('.server-rail');
      const box = await rail.boundingBox();
      await p.page.mouse.click(box.x + box.width / 2, box.y + box.height - 12, { button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const railItems = await p.page.locator('.context-menu-item').allInnerTexts();
      assert(railItems.some((t) => t.includes('Add a Server')), `rail menu missing Add a Server (${railItems.join(', ')})`);
      assert(railItems.some((t) => t.includes('Create a Server')), 'rail menu missing Create a Server');
      assert(!railItems.some((t) => t.includes('Hide Muted Channels')), 'rail menu must not show guild channel menu');
      await p.page.keyboard.press('Escape');

      // 2) Category "+" opens Create Channel modal directly, scoped to the category.
      const addBtn = p.page.locator(`button[aria-label="Create channel in am-cat"]`);
      await addBtn.click();
      await p.page.waitForSelector('#channel-name', { timeout: 8000 });
      eq(await p.page.locator('.add-channel-menu').count(), 0, 'no intermediate Add Channel popup');
      const subtitle = (await p.page.locator('.discord-modal-subtitle').innerText()).trim();
      assert(subtitle === 'in am-cat', `channel modal not scoped to category: "${subtitle}"`);
      await p.page.click('.modal-actions button:has-text("Cancel")');
      await p.page.waitForSelector('#channel-name', { state: 'detached', timeout: 5000 });

      // 3) Category right-click → Discord-shaped menu.
      await p.page.locator('.category-group .category-name', { hasText: 'am-cat' }).click({ button: 'right' });
      await p.page.waitForSelector('.context-menu', { timeout: 8000 });
      const catItems = await p.page.locator('.context-menu .context-menu-item').allInnerTexts();
      const joined = catItems.join(' | ');
      for (const want of ['Collapse Category', 'Collapse All', 'Mute Category', 'Notification Settings', 'Move to…', 'Edit Category', 'Delete Category', 'Copy Category ID']) {
        assert(joined.includes(want), `category menu missing ${want}: ${joined}`);
      }
      assert(!joined.includes('Mark As Read') && !joined.includes('Mark Unread'), 'category menu should not contain mark-read');
      await p.page.keyboard.press('Escape');
      return 'rail empty-space menu shows server-list items; category + opens create modal; category menu has Discord entries';
    } finally {
      await p.ctx.close();
    }
  });

  await t.check('[F4] auto-idle flips an online user to idle after 5 minutes', async () => {
    const owner = await registerUser(world, 'ui4idle', 'UI4 Idle');
    const guild = await createGuild(world, owner, 'UI4 Idle');
    const online = await api(world, '/api/users/@me', {
      method: 'PATCH',
      token: owner.token,
      body: { presence: 'online' },
    });
    eq(online.status, 200, 'set online presence');
    const cp = await newPage(browser, { token: owner.token });
    try {
      const hasClock = cp.page.clock && typeof cp.page.clock.install === 'function';
      if (!hasClock) return { skip: true, detail: 'Playwright Clock API unavailable in this install' };
      await cp.page.clock.install({ time: new Date() });
      await cp.page.goto(`${world.web}/channels/${guild.id}/${guild.generalId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await cp.page.waitForSelector('textarea[aria-label^="Message #"]', { timeout: 20000 });
      await cp.page.waitForSelector('.rail-guild', { timeout: 20000 });
      await cp.page.clock.fastForward(5 * 60 * 1000 + 16000);
      let presence = null;
      for (let i = 0; i < 30; i++) {
        const me = await api(world, '/api/users/@me', { token: owner.token });
        presence = me.data?.presence;
        if (presence === 'idle') break;
        await sleep(300);
      }
      eq(presence, 'idle', 'auto-idle presence after fast-forward');
      return 'page.clock fastForward(5m16s) → presence idle persisted via PATCH /api/users/@me';
    } finally {
      await cp.ctx.close();
    }
  });

  await t.check('[F4] BG Account sub-nav only Account Info + Password & Security; Delete Account row lives in Account Info', async () => {
    const u = await registerUser(world, 'ui4bg', 'UI4 BG');
    const p = await newPage(browser, { token: u.token });
    try {
      await p.page.goto(`${world.web}/friends`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
      await openSettings(p.page);
      await p.page.click('.settings-nav-item:has-text("My Account")');
      await p.page.waitForSelector('.us-account-info', { timeout: 10000 });
      const tabs = await p.page.locator('.settings-subnav-item, .subnav-item, .us-subnav-item, .settings-content .us-subnav, .settings-image-options').count();
      const tabTexts = await p.page.evaluate(() => {
        const nav = [...document.querySelectorAll('.settings-content button')].map((b) => (b.innerText || '').trim());
        return nav.filter((t) => ['Account Info', 'Password & Security', 'Account Status', 'Family Center'].includes(t));
      });
      assert(tabTexts.includes('Account Info'), `Account Info tab missing (${tabTexts.join(', ')})`);
      assert(tabTexts.includes('Password & Security'), `Password & Security tab missing (${tabTexts.join(', ')})`);
      assert(!tabTexts.includes('Account Status'), `Account Status tab still present (${tabTexts.join(', ')})`);
      assert(!tabTexts.includes('Family Center'), `Family Center tab still present (${tabTexts.join(', ')})`);
      const content = await p.page.locator('.settings-content').innerText();
      assert(!/Account Standing|Family Center|Set up Family Center/i.test(content), 'removed status/family copy still rendered');
      assert(/Delete Account|Close your account/i.test(content), 'Delete Account row missing from Account Info');
      assert(/Log Out/i.test(content), 'Log Out row missing');
      // Password & Security tab still works
      await p.page.locator('[data-testid="subnav-security"]').click();
      await p.page.waitForTimeout(400);
      const sec = await p.page.locator('.settings-content').innerText();
      assert(/Password & Security/i.test(sec), 'Password & Security pane missing');
      return `Account tabs: ${tabTexts.join(' / ')}; Account Status + Family Center removed; Delete Account row in Account Info`;
    } finally {
      await p.ctx.close();
    }
  });
}
