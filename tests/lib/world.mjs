import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TESTS_DIR = path.resolve(HERE, '..');
export const ARTIFACTS_DIR = path.join(TESTS_DIR, 'artifacts');

export const DEFAULT_WEB = 'https://parallax.kyklos.dev';
export const DEFAULT_API = 'https://parallax-api.kyklos.dev';

/**
 * Resolve live endpoints. QA_WEB_URL / QA_API_URL win; otherwise the canonical
 * Parallax hosts. There is no fallback to the retired legacy hosts.
 */
export async function resolveEndpoints() {
  const envWeb = (process.env.QA_WEB_URL || '').replace(/\/+$/, '');
  const envApi = (process.env.QA_API_URL || '').replace(/\/+$/, '');
  return {
    web: envWeb || DEFAULT_WEB,
    api: envApi || DEFAULT_API,
    source: envWeb || envApi ? 'env' : 'default',
  };
}

/**
 * Per-run fixture data. Every user/guild/channel is uniquely named so the
 * suite tolerates existing production data and can run repeatedly.
 */
export function createWorld(endpoints = {}) {
  const tag = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  const password = 'qa-password-123';
  // Key for the QA mailbox endpoint (reserved-domain mail only). Read from env,
  // or from the ops file the service uses, so the suite needs no extra setup.
  let qaInboxKey = process.env.QA_INBOX_KEY || '';
  if (!qaInboxKey) {
    try {
      qaInboxKey = fs.readFileSync('/home/ubuntu/parallax-ops/qa_inbox.key', 'utf8').trim();
    } catch {
      qaInboxKey = '';
    }
  }
  const mk = (prefix, label) => {
    const username = `qa_${prefix}_${tag}`;
    return {
      username,
      email: `${username}@example.com`,
      displayName: `QA ${label} ${tag}`,
      password,
    };
  };

  return {
    web: (endpoints.web || DEFAULT_WEB).replace(/\/+$/, ''),
    api: (endpoints.api || DEFAULT_API).replace(/\/+$/, ''),
    dnsMapped: !!endpoints.dnsMapped,
    qaInboxKey,
    tag,
    artifactsDir: ARTIFACTS_DIR,
    password,
    A: mk('a', 'Alice'),
    B: mk('b', 'Bob'),
    C: mk('c', 'Carol'),
    // Display-name XSS probe (< 32 chars limit). Kept as data, must stay inert.
    X: {
      username: `qa_x_${tag}`,
      email: `qa_x_${tag}@example.com`,
      displayName: '<img src=x onerror=alert(1)>',
      password,
    },
    tokens: {},
    users: {},
    guild: {
      id: null,
      name: `QA Guild ${tag}`,
      channelId: null,
      channelName: 'general',
      secondChannelId: null,
      secondChannelName: `qa-chan-${tag}`,
      inviteCode: null,
      inviteUrl: null,
    },
    messages: {},
    layoutReport: null,
  };
}
