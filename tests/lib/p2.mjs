import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { api } from './helpers.mjs';
import { httpsText, makeLookup } from './net.mjs';
import { assert } from './harness.mjs';

const require = createRequire(import.meta.url);
// Reuse the server's own ws dependency (no new installs).
const WebSocket = require(fileURLToPath(new URL('../../server/node_modules/ws', import.meta.url)));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const res = await api(world, '/api/auth/register', {
    method: 'POST',
    body: { username, email, displayName, password },
  });
  assert(res.status === 201, `register ${prefix}: expected 201, got ${res.status}: ${res.text.slice(0, 160)}`);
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

  ws.on('error', (e) => errors.push(String((e && e.message) || e)));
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
  };

  if (ready) await client.waitFor('READY', { timeout: timeoutMs, label: 'READY' });
  return client;
}
