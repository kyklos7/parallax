import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { api, verifyEmailViaMailbox } from './helpers.mjs';
import { httpsText, makeLookup } from './net.mjs';
import { assert } from './harness.mjs';

const require = createRequire(import.meta.url);
// Reuse the server's own ws dependency (no new installs).
const WebSocket = require(fileURLToPath(new URL('../../server/node_modules/ws', import.meta.url)));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(input) {
  const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238 TOTP (SHA1, 6 digits, 30s step) matching the server. */
export function totpCode(secret, forTime = Date.now()) {
  const key = base32Decode(secret);
  const counter = Math.floor(forTime / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 1000000).padStart(6, '0');
}

export function jwtPayload(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Open a WS with a token that should be rejected; resolves with close/error evidence. */
export async function wsAuthReject(world, token, { timeoutMs = 6000 } = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${world.api.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(token)}`, {
      lookup: makeLookup(!!world.dnsMapped),
      perMessageDeflate: false,
    });
    const frames = [];
    let settled = false;
    let errorMessage = null;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
      resolve(result);
    };
    const timer = setTimeout(() => done({ rejected: false, timeout: true, frames }), timeoutMs);
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      frames.push(msg);
      if (msg.type === 'ERROR') errorMessage = msg.data?.message || 'ERROR';
      if (msg.type === 'READY') done({ rejected: false, readied: true, frames });
    });
    ws.on('close', (code) => done({ rejected: true, closeCode: code, error: errorMessage, frames }));
    ws.on('error', (e) => {
      if (errorMessage || frames.length) return;
      done({ rejected: true, closeCode: null, error: String((e && e.message) || e), frames });
    });
  });
}

export const PERM = {
  KICK_MEMBERS: 2,
  BAN_MEMBERS: 4,
  ADMINISTRATOR: 8,
  MANAGE_CHANNELS: 16,
  MANAGE_GUILD: 32,
  VIEW_CHANNEL: 1024,
  SEND_MESSAGES: 2048,
  MANAGE_MESSAGES: 8192,
  MANAGE_ROLES: 268435456,
  MANAGE_WEBHOOKS: 536870912,
};

let userCounter = 0;

/** Register a unique user via the live API. */
export async function registerUser(world, prefix, label) {
  userCounter += 1;
  const username = `qa_${prefix}_${world.tag}`.slice(0, 32);
  const email = `${prefix}_${world.tag}_${userCounter}@example.com`.toLowerCase();
  const displayName = `QA ${label} ${world.tag}`;
  const password = 'qa-password-123';
  let res = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await api(world, '/api/auth/register', {
      method: 'POST',
      body: { username, email, displayName, password },
    });
    if (res.status !== 429) break;
    const wait = Number(res.headers?.['retry-after'] || 5);
    await new Promise((r) => setTimeout(r, (wait + 1) * 1000));
  }
  assert(res.status === 201, `register ${prefix}: expected 201, got ${res.status}: ${res.text.slice(0, 160)}`);
  // Compulsory email verification: read the link from the QA mailbox and verify
  // before returning. authRequired reads email_verified from the DB, so the
  // session token issued at registration becomes usable as soon as it is set.
  await verifyEmailViaMailbox(world, email);
  return {
    prefix,
    username,
    email,
    displayName,
    password,
    token: res.data.token,
    user: res.data.user,
    id: res.data.user.id,
  };
}

export async function createGuild(world, owner, label) {
  const name = `QA ${label} ${world.tag}`;
  const res = await api(world, '/api/guilds', { method: 'POST', token: owner.token, body: { name } });
  assert(res.status === 201, `create guild: expected 201, got ${res.status}: ${res.text.slice(0, 160)}`);
  const channels = res.data.channels || [];
  const general = channels.find((c) => c.name === 'general') || channels[0];
  assert(general, 'created guild has no text channel');
  return { id: res.data.id, name, generalId: general.id, detail: res.data, owner };
}

export async function createInvite(world, guild, owner) {
  const res = await api(world, `/api/guilds/${guild.id}/invites`, {
    method: 'POST',
    token: owner.token,
    body: { channelId: guild.generalId },
  });
  assert(res.status === 201, `create invite: expected 201, got ${res.status}: ${res.text.slice(0, 160)}`);
  return res.data;
}

export async function addMember(world, guild, owner, member) {
  const invite = await createInvite(world, guild, owner);
  const res = await api(world, `/api/invites/${invite.code}`, {
    method: 'POST',
    token: member.token,
    body: {},
  });
  assert(res.status === 200, `join invite: expected 200, got ${res.status}: ${res.text.slice(0, 160)}`);
  return res.data;
}

export async function makeGuildWithMembers(world, owner, label, members = []) {
  const guild = await createGuild(world, owner, label);
  for (const m of members) await addMember(world, guild, owner, m);
  return guild;
}

export async function createChannel(world, token, guildId, body) {
  return api(world, `/api/guilds/${guildId}/channels`, { method: 'POST', token, body });
}

export async function postMessage(world, token, channelId, body) {
  return api(world, `/api/channels/${channelId}/messages`, { method: 'POST', token, body });
}

export function multipartBody(fields = {}, file = null) {
  const boundary = `----qa${Date.now()}${Math.random().toString(16).slice(2)}`;
  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field || 'file'}"; filename="${
          file.filename
        }"\r\nContent-Type: ${file.contentType}\r\n\r\n`
      )
    );
    parts.push(Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data));
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), boundary };
}

export async function uploadFile(world, pathname, { method = 'POST', token, fields, file, timeoutMs = 60000 } = {}) {
  const { body, boundary } = multipartBody(fields, file);
  const headers = {
    Accept: 'application/json',
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await httpsText(`${world.api}${pathname}`, {
    method,
    headers,
    body,
    useMap: !!world.dnsMapped,
    timeoutMs,
  });
  let data = null;
  try {
    data = res.text ? JSON.parse(res.text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data, text: res.text, headers: res.headers };
}

export async function fetchUrl(world, pathname, { token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  return httpsText(`${world.api}${pathname}`, { headers, useMap: !!world.dnsMapped, timeoutMs: 30000 });
}

export const PN = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=';
export function tinyPng() {
  return Buffer.from(PN, 'base64');
}

/** Minimal WS gateway client with mapped DNS + event waiting. */
export async function wsClient(world, token, { ready = true, timeoutMs = 12000 } = {}) {
  const url = `${world.api.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(token)}`;
  const ws = new WebSocket(url, { lookup: makeLookup(!!world.dnsMapped), perMessageDeflate: false });
  const frames = [];
  const waiters = [];
  const errors = [];
  const closeWaiters = [];
  const closeInfo = { code: null, reason: '' };

  ws.on('error', (e) => errors.push(String((e && e.message) || e)));
  ws.on('close', (code, reason) => {
    closeInfo.code = code;
    closeInfo.reason = String(reason || '');
    for (const w of closeWaiters.splice(0)) w(closeInfo);
  });
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    frames.push(msg);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(msg)) {
        const w = waiters[i];
        waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      }
    }
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS open timed out')), timeoutMs);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.once('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`WS connection error: ${(e && e.message) || e}`));
    });
  });

  const client = {
    ws,
    frames,
    errors,
    send(type, data) {
      ws.send(JSON.stringify(data === undefined ? { type } : { type, data }));
    },
    clear() {
      frames.length = 0;
    },
    waitFor(pred, { timeout = 10000, label = 'frame' } = {}) {
      const predicate = typeof pred === 'string' ? (f) => f.type === pred : pred;
      const existing = frames.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const waiter = { pred: predicate, resolve };
        waiter.timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          const seen = [...new Set(frames.map((f) => f.type))].slice(-10).join(', ');
          reject(new Error(`WS waitFor ${label} timed out after ${timeout}ms (seen: ${seen})`));
        }, timeout);
        waiters.push(waiter);
      });
    },
    async close() {
      if (ws.readyState === 3) return;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1000);
        ws.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
    closeState: closeInfo,
    waitClose({ timeout = 6000 } = {}) {
      if (closeInfo.code !== null || ws.readyState === 3) return Promise.resolve(closeInfo);
      return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error(`WS did not close within ${timeout}ms`));
        }, timeout);
        closeWaiters.push((info) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(info);
        });
      });
    },
  };

  if (ready) await client.waitFor('READY', { timeout: timeoutMs, label: 'READY' });
  return client;
}
