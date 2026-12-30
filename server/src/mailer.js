/**
 * Minimal Resend mailer.
 *
 * POSTs to https://api.resend.com/emails with plain + HTML bodies. Delivery
 * failures are logged and never throw into the caller: an auth request should
 * not crash because the mail provider is down or a domain is unverified.
 *
 * When RESEND_KEY is empty, sends fall back to a "logged only" path used for
 * local/dev runs.
 *
 * Reserved, non-deliverable domains (RFC 2606: example.com/.org/.net, *.invalid,
 * *.test, localhost) are never sent to Resend — sending there only burns quota
 * and hurts sender reputation. Those mails are recorded in the DB `mail_outbox`
 * so a QA harness holding the `QA_INBOX_KEY` can read them.
 */
import crypto from 'node:crypto';
import { db } from './db.js';
import { RESEND_KEY, RESEND_FROM, RESEND_API_URL, WEB_URL } from './config.js';

export function mailConfigured() {
  return !!RESEND_KEY;
}

const RESERVED_DOMAIN_RE = /(?:^|\.)(example\.com|example\.org|example\.net|invalid|test|localhost)$/i;

export function isReservedDomain(email) {
  const at = String(email || '').lastIndexOf('@');
  if (at < 0) return true;
  return RESERVED_DOMAIN_RE.test(String(email).slice(at + 1).replace(/\.$/, ''));
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function htmlBody({ heading, intro, url, linkText, footer }) {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#121214;font-family:Inter,Arial,sans-serif;color:#e6e6ea;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#1a1a1e;border-radius:12px;padding:28px;">
      <tr><td>
        <div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;margin-bottom:6px;">Parallax</div>
        <h1 style="font-size:20px;margin:18px 0 8px;">${escapeHtml(heading)}</h1>
        <p style="font-size:14px;line-height:1.55;color:#b9b9c3;margin:0 0 18px;">${escapeHtml(intro)}</p>
        <p style="margin:0 0 22px;">
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#5865f2;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 20px;border-radius:8px;">${escapeHtml(linkText || 'Continue')}</a>
        </p>
        <p style="font-size:12px;line-height:1.5;color:#8b8b96;margin:0 0 8px;">Or open this link in your browser:</p>
        <p style="font-size:12px;line-height:1.5;word-break:break-all;margin:0 0 18px;"><a href="${escapeHtml(url)}" style="color:#7d8cff;">${escapeHtml(url)}</a></p>
        <p style="font-size:12px;line-height:1.5;color:#8b8b96;margin:0;">${escapeHtml(footer || "If you didn't request this, you can ignore this email.")}</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

function recordOutbox({ to, subject, text }) {
  try {
    const now = Date.now();
    db.prepare('INSERT INTO mail_outbox (id, to_email, subject, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      crypto.randomUUID(),
      String(to).toLowerCase(),
      subject,
      text,
      now,
      now + 24 * 60 * 60 * 1000
    );
    // Keep the outbox small (QA harness only needs recent mail).
    db.prepare('DELETE FROM mail_outbox WHERE expires_at < ?').run(now);
    const count = db.prepare('SELECT COUNT(*) AS n FROM mail_outbox').get().n;
    if (count > 200) {
      db.prepare(
        'DELETE FROM mail_outbox WHERE id IN (SELECT id FROM mail_outbox ORDER BY created_at ASC LIMIT ?)'
      ).run(count - 200);
    }
  } catch (err) {
    console.error('[parallax] mailer: could not record outbox:', err && err.message);
  }
}

/**
 * Send one email. Never throws.
 * @returns {Promise<{ok:boolean, delivery:'sent'|'suppressed'|'skipped'|'failed', id?:string, error?:string}>}
 */
export async function sendMail({ to, subject, text, html, replyTo } = {}) {
  if (!to || !subject) {
    console.error('[parallax] mailer: missing to/subject');
    return { ok: false, delivery: 'failed', error: 'missing to/subject' };
  }
  const recipient = String(to).trim();

  // Reserved domains can't receive mail: never call Resend, keep it for QA.
  if (isReservedDomain(recipient)) {
    recordOutbox({ to: recipient, subject, text: text || '' });
    console.log(`[parallax] mailer: suppressed reserved-domain mail to=${recipient} subject=${JSON.stringify(subject)}`);
    return { ok: true, delivery: 'suppressed' };
  }

  if (!RESEND_KEY) {
    // Dev/no-key path: log the payload (including the link) to the journal only.
    console.log(
      `[parallax] mailer: RESEND_KEY not set; would send to=${recipient} subject=${JSON.stringify(subject)} text=${JSON.stringify(
        String(text || '').slice(0, 800)
      )}`
    );
    return { ok: false, delivery: 'skipped', error: 'RESEND_KEY not configured' };
  }

  const payload = {
    from: RESEND_FROM,
    to: [recipient],
    subject,
    text: text || '',
    html: html || undefined,
  };
  if (replyTo) payload.reply_to = replyTo;
  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) {
      const message = (body && (body.message || body.error)) || (body && JSON.stringify(body)) || `HTTP ${res.status}`;
      console.error(`[parallax] mailer: send failed status=${res.status} to=${recipient} error=${String(message).slice(0, 300)}`);
      return { ok: false, delivery: 'failed', status: res.status, error: String(message).slice(0, 300) };
    }
    const id = body && body.id;
    console.log(`[parallax] mailer: sent id=${id} to=${recipient} subject=${JSON.stringify(subject)}`);
    return { ok: true, delivery: 'sent', id: id || null };
  } catch (err) {
    const message = String(err && err.message ? err.message : err).slice(0, 300);
    console.error(`[parallax] mailer: send error to=${recipient} error=${message}`);
    return { ok: false, delivery: 'failed', error: message };
  }
}

export function verifyEmailUrl(token) {
  return `${WEB_URL}/verify-email?token=${encodeURIComponent(token)}`;
}

export function resetPasswordUrl(token) {
  return `${WEB_URL}/reset-password?token=${encodeURIComponent(token)}`;
}

export async function sendVerificationEmail({ to, username, token }) {
  const url = verifyEmailUrl(token);
  const who = username ? `Hi ${username},` : 'Hi,';
  const text = `${who}\n\nConfirm this email address to finish setting up your Parallax account:\n\n${url}\n\nThis link expires in 24 hours. If you didn't create a Parallax account, ignore this email.\n`;
  const html = htmlBody({
    heading: 'Verify your email',
    intro: `Confirm this email address to activate your Parallax account. This link expires in 24 hours.`,
    url,
    linkText: 'Verify email',
    footer: "If you didn't create a Parallax account, you can ignore this email.",
  });
  return sendMail({ to, subject: 'Verify your Parallax email', text, html });
}

export async function sendPasswordResetEmail({ to, username, token }) {
  const url = resetPasswordUrl(token);
  const who = username ? `Hi ${username},` : 'Hi,';
  const text = `${who}\n\nWe received a request to reset your Parallax password. Open this link to choose a new one:\n\n${url}\n\nThis link expires in 30 minutes and can be used once. If you didn't request a reset, you can ignore this email.\n`;
  const html = htmlBody({
    heading: 'Reset your password',
    intro: `We received a request to reset your Parallax password. This link expires in 30 minutes and can be used once.`,
    url,
    linkText: 'Reset password',
    footer: "If you didn't request a password reset, you can ignore this email — your password will not change.",
  });
  return sendMail({ to, subject: 'Reset your Parallax password', text, html });
}

// ---------------------------------------------------------------------------
// Transactional social emails (friend requests / mentions). These respect the
// recipient's email_prefs (users.email_prefs JSON). Absent key = enabled.
// ---------------------------------------------------------------------------

const DEFAULT_EMAIL_PREFS = { communication: true, social: true, announcements: true };

export function emailPrefsOf(row) {
  const out = { ...DEFAULT_EMAIL_PREFS };
  try {
    const raw = row && row.email_prefs ? JSON.parse(row.email_prefs) : null;
    if (raw && typeof raw === 'object') {
      for (const k of ['communication', 'social', 'announcements']) {
        if (typeof raw[k] === 'boolean') out[k] = raw[k];
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

const MENTION_DIGEST_WINDOW_MS = 10 * 60 * 1000;
const MENTION_DIGEST_MIN = 3;
// userId -> { count, windowStart, sentAt }
const mentionDigest = new Map();

export function resetMentionDigest() {
  mentionDigest.clear();
}

/**
 * Called for each mention notification. Sends one digest email per 10-minute
 * window, but only once at least 3 mentions have accumulated in that window.
 * Returns the mail result when a digest was sent, else null.
 */
export async function noteMentionForEmail({ userId, authorName, channelName, content }) {
  if (!userId) return null;
  const now = Date.now();
  let entry = mentionDigest.get(String(userId));
  if (!entry || now - entry.windowStart > MENTION_DIGEST_WINDOW_MS) {
    entry = { count: 0, windowStart: now, sentAt: 0, items: [] };
    mentionDigest.set(String(userId), entry);
  }
  entry.count += 1;
  entry.items.push({ authorName: authorName || 'Someone', channelName: channelName || 'Direct Message', content: String(content || '').slice(0, 160) });
  if (entry.count < MENTION_DIGEST_MIN) return null;
  if (entry.sentAt && now - entry.sentAt < MENTION_DIGEST_WINDOW_MS) return null;
  entry.sentAt = now;
  const user = db.prepare('SELECT email, username, email_verified, deleted_at, disabled, email_prefs FROM users WHERE id = ?').get(String(userId));
  if (!user || !user.email || !user.email_verified || user.deleted_at || user.disabled) return null;
  const prefs = emailPrefsOf(user);
  if (!prefs.communication) return null;
  const lines = entry.items.slice(-10).map((it) => `- ${it.authorName} in ${it.channelName}: ${it.content}`);
  entry.items = [];
  const url = `${WEB_URL}/channels/@me`;
  return sendMail({
    to: user.email,
    subject: `You have ${entry.count} new mentions on Parallax`,
    text: `Hi ${user.username || ''},\n\nYou were mentioned ${entry.count} times in the last 10 minutes:\n\n${lines.join('\n')}\n\nOpen Parallax: ${url}\n`,
    html: htmlBody({
      heading: 'You have new mentions',
      intro: `You were mentioned ${entry.count} times in the last 10 minutes.`,
      url,
      linkText: 'Open Parallax',
      footer: 'You can turn mention emails off in Notifications → Email.',
    }),
  });
}

export async function sendFriendRequestEmail({ to, toUsername, fromUser }) {
  const name = fromUser?.displayName || fromUser?.username || 'Someone';
  const url = `${WEB_URL}/friends`;
  const text = `Hi ${toUsername || ''},\n\n${name} (@${fromUser?.username || 'user'}) sent you a friend request on Parallax.\n\nOpen your friends list: ${url}\n\nYou can turn friend request emails off in Notifications → Email.\n`;
  return sendMail({
    to,
    subject: `${name} sent you a friend request on Parallax`,
    text,
    html: htmlBody({
      heading: 'New friend request',
      intro: `${name} (@${fromUser?.username || 'user'}) sent you a friend request.`,
      url,
      linkText: 'View friend request',
      footer: 'You can turn friend request emails off in Notifications → Email.',
    }),
  });
}

export async function sendFriendAcceptedEmail({ to, toUsername, byUser }) {
  const name = byUser?.displayName || byUser?.username || 'Someone';
  const url = `${WEB_URL}/friends`;
  const text = `Hi ${toUsername || ''},\n\n${name} accepted your friend request on Parallax.\n\nOpen your friends list: ${url}\n`;
  return sendMail({
    to,
    subject: `${name} accepted your friend request on Parallax`,
    text,
    html: htmlBody({
      heading: 'Friend request accepted',
      intro: `${name} accepted your friend request.`,
      url,
      linkText: 'Open friends',
      footer: 'You are receiving this because you sent a friend request.',
    }),
  });
}


/** Send a social email if the recipient is verified and opted into social mail. */
export async function sendSocialEmailTo(userIdOrRow, send) {
  try {
    const row =
      typeof userIdOrRow === 'object' && userIdOrRow
        ? userIdOrRow
        : db.prepare('SELECT id, email, username, display_name, email_verified, deleted_at, disabled, email_prefs FROM users WHERE id = ?').get(String(userIdOrRow));
    if (!row || !row.email || !row.email_verified || row.deleted_at || row.disabled) return null;
    const prefs = emailPrefsOf(row);
    if (!prefs.social) return null;
    return send(row);
  } catch (err) {
    console.error('[parallax] mailer: social send failed:', err && err.message);
    return null;
  }
}
