import { WebSocketServer, WebSocket } from 'ws';
import { db, guildMemberIds } from './db.js';
import { verifyToken } from './auth.js';
import { publicUser } from './util.js';

/** @type {Set<{ws: WebSocket, userId: string, status: string, alive: boolean, sessionId: string}>} */
const clients = new Set();
/** @type {Map<string, {status: string, connections: number}>} */
const presence = new Map();
const VALID_STATUS = new Set(['online', 'idle', 'dnd']);

export function getStatus(userId) {
  const p = presence.get(userId);
  return p && p.connections > 0 ? p.status : 'offline';
}

export function onlineUserIds() {
  return [...presence.entries()].filter(([, p]) => p.connections > 0).map(([id]) => id);
}

export function sendToUser(userId, payload) {
  const text = JSON.stringify(payload);
  let sent = 0;
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(text);
      sent++;
    }
  }
  return sent;
}

export function broadcastGuild(guildId, payload, { exceptUserId = null, exceptWs = null } = {}) {
  const memberIds = guildMemberIds(guildId);
  const text = JSON.stringify(payload);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (exceptWs && client.ws === exceptWs) continue;
    if (exceptUserId && client.userId === exceptUserId) continue;
    if (memberIds.has(client.userId)) client.ws.send(text);
  }
}

function userGuildIds(userId) {
  return db.prepare('SELECT guild_id FROM guild_members WHERE user_id = ?').all(userId).map((r) => r.guild_id);
}

function broadcastPresence(userId, status) {
  for (const guildId of userGuildIds(userId)) {
    broadcastGuild(guildId, { type: 'PRESENCE_UPDATE', data: { userId, status, guildId } });
  }
}

export function initHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

  wss.on('connection', (ws, req) => {
    let token = null;
    try {
      const url = new URL(req.url, 'https://localhost');
      token = url.searchParams.get('token');
    } catch {
      token = null;
    }
    const payload = token ? verifyToken(token) : null;
    const user = payload ? db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub) : null;
    if (!user) {
      try {
        ws.send(JSON.stringify({ type: 'ERROR', data: { code: 4004, message: 'Authentication failed' } }));
      } catch {
        /* ignore */
      }
      ws.close(4001, 'Invalid token');
      return;
    }

    const client = {
      ws,
      userId: user.id,
      status: presence.get(user.id)?.status && VALID_STATUS.has(presence.get(user.id).status) ? presence.get(user.id).status : 'online',
      alive: true,
      sessionId: `${user.id}:${Date.now()}`,
    };
    clients.add(client);

    const prev = presence.get(user.id);
    presence.set(user.id, { status: client.status, connections: (prev?.connections || 0) + 1 });

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.send(
      JSON.stringify({
        type: 'READY',
        data: {
          sessionId: client.sessionId,
          user: publicUser(user),
          guildIds: userGuildIds(user.id),
          onlineUserIds: onlineUserIds(),
          heartbeatInterval: 30000,
        },
      })
    );
    if (!prev || prev.connections === 0) broadcastPresence(user.id, 'online');

    ws.on('message', (raw) => {
      client.alive = true;
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      const type = String(msg.type || '').toUpperCase();
      const data = msg.data && typeof msg.data === 'object' ? msg.data : msg;

      if (type === 'PING') {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'PONG', data: { time: Date.now() } }));
        return;
      }

      if (type === 'TYPING_START') {
        const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(String(data.channelId || ''));
        if (!channel) return;
        if (!guildMemberIds(channel.guild_id).has(user.id)) return;
        broadcastGuild(
          channel.guild_id,
          {
            type: 'TYPING_START',
            data: {
              channelId: channel.id,
              guildId: channel.guild_id,
              userId: user.id,
              username: user.username,
              displayName: user.display_name || user.username,
              timestamp: Date.now(),
            },
          },
          { exceptUserId: user.id }
        );
        return;
      }

      if (type === 'PRESENCE_UPDATE') {
        const status = VALID_STATUS.has(data.status) ? data.status : null;
        if (!status) return;
        client.status = status;
        const cur = presence.get(user.id);
        if (cur) cur.status = status;
        broadcastPresence(user.id, status);
      }
    });

    ws.on('close', () => {
      clients.delete(client);
      const cur = presence.get(user.id);
      if (cur) {
        cur.connections = Math.max(0, cur.connections - 1);
        if (cur.connections === 0) {
          presence.set(user.id, { status: 'offline', connections: 0 });
          broadcastPresence(user.id, 'offline');
        }
      }
    });

    ws.on('error', () => {
      /* close handler cleans up */
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        try {
          client.ws.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, 30000);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
