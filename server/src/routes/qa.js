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

export default router;