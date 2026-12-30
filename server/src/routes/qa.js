/**
 * QA mailbox — test-only helper for the E2E suite.
 *
 * Compulsory email verification means the suite must be able to read the
 * verification / reset link it just triggered. Mails to reserved domains
 * (example.com, *.test, *.invalid, localhost) are never sent to Resend; they are
 * recorded in `mail_outbox`. This endpoint exposes those records ONLY when
 * `QA_INBOX_KEY` is set and the caller presents it. With the env unset the
 * endpoint is a 404. It never returns mail for real domains.
 */
import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { isReservedDomain } from '../mailer.js';

const router = express.Router();

function keyMatches(given) {
  const expected = process.env.QA_INBOX_KEY || '';
  if (!expected || typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b) && given === expected;
}

router.get('/api/qa/mailbox', (req, res) => {
  if (!process.env.QA_INBOX_KEY) {
    res.status(404).json({ error: 'Not Found' });
    return;
  }
  if (!keyMatches(req.headers['x-qa-key'])) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const to = String(req.query.to || '').trim().toLowerCase();
  if (!to || !isReservedDomain(to)) {
    res.status(400).json({ error: 'to must be a reserved-domain test address' });
    return;
  }
  const rows = db
    .prepare('SELECT id, to_email, subject, body, created_at FROM mail_outbox WHERE to_email = ? ORDER BY created_at DESC LIMIT 5')
    .all(to);
  res.json({ messages: rows.map((r) => ({ id: r.id, to: r.to_email, subject: r.subject, body: r.body, createdAt: r.created_at })) });
});

// QA-only helper: mint a pending Google signup ticket so the finish-signup flow
// can be exercised without Google's consent screen. Same QA_INBOX_KEY guard as
// the mailbox; never available with the env unset.
router.post('/api/qa/google-signup-ticket', (req, res) => {
  if (!process.env.QA_INBOX_KEY) {
    res.status(404).json({ error: 'Not Found' });
    return;
  }
  if (!keyMatches(req.headers['x-qa-key'])) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const username = String(body.username || '').trim().toLowerCase();
  if (!email || !isReservedDomain(email)) {
    res.status(400).json({ error: 'email must be a reserved-domain test address' });
    return;
  }
  if (!username) {
    res.status(400).json({ error: 'username is required' });
    return;
  }
  const ticket = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const ttlMs = Number(body.ttlMs) > 0 ? Math.min(Number(body.ttlMs), 15 * 60 * 1000) : 15 * 60 * 1000;
  db.prepare('DELETE FROM google_signup_tickets WHERE expires_at < ?').run(now);
  db.prepare(
    `INSERT INTO google_signup_tickets (ticket, google_id, email, name, picture, return_to, suggested_username, created_at, expires_at, used)
     VALUES (?, ?, ?, ?, NULL, '/', ?, ?, ?, 0)`
  ).run(
    ticket,
    `qa-google-${ticket.slice(0, 12)}`,
    email,
    String(body.name || 'QA Google User').slice(0, 60),
    username,
    now,
    now + ttlMs
  );
  res.status(201).json({ ticket, email, suggestedUsername: username, expiresAt: now + ttlMs });
});

export default router;