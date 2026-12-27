import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TESTS_DIR = path.resolve(HERE, '..');
export const ARTIFACTS_DIR = path.join(TESTS_DIR, 'artifacts');

export const DEFAULT_WEB = 'https://parallax.kyklos.dev';
export const DEFAULT_API = 'https://parallax-api.kyklos.dev';
// Transitional fallback while the Parallax hosts are being cut over.
const LEGACY_WEB = 'https://parallax.kyklos.dev';
const LEGACY_API = 'https://parallax-api.kyklos.dev';

/**
 * Resolve live endpoints. QA_WEB_URL / QA_API_URL win; otherwise use the
 * canonical Parallax hosts if the API health check answers, falling back to
 * the legacy hosts during the domain transition.
 */
export async function resolveEndpoints() {
  const envWeb = (process.env.QA_WEB_URL || '').replace(/\/+$/, '');
  const envApi = (process.env.QA_API_URL || '').replace(/\/+$/, '');
  if (envWeb && envApi) return { web: envWeb, api: envApi, source: 'env' };

  let newApiOk = false;
  try {
    const res = await fetch(`${DEFAULT_API}/api/health`, { signal: AbortSignal.timeout(5000) });
    newApiOk = res.ok;
  } catch {
    newApiOk = false;
  }
  if (newApiOk) {
    return { web: envWeb || DEFAULT_WEB, api: envApi || DEFAULT_API, source: 'parallax' };
  }
  return { web: envWeb || LEGACY_WEB, api: envApi || LEGACY_API, source: 'legacy-fallback' };
}

/**
 * Per-run fixture data. Every user/guild/channel is uniquely named so the
 * suite tolerates existing production data and can run repeatedly.
 */
export function createWorld(endpoints = {}) {
  const tag = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  const password = 'qa-password-123';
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
