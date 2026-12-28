import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import { enforceRateLimit } from '../ratelimit.js';
import { ROOT_DIR } from '../config.js';
import { isBlockedIp } from './linkpreview.js';

const router = express.Router();

const KLIPY_BASE = 'https://api.klipy.com/api/v1';
const GIF_CACHE_DIR = process.env.GIF_CACHE_DIR || path.join(ROOT_DIR, 'gifcache');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_FILES = 2000;
const MEDIA_MAX_BYTES = 25 * 1024 * 1024;
const PER_PAGE = 24;
const ALLOWED_MEDIA = {
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};
const EXT_TYPES = { '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };

function appKey() {
  const key = process.env.KLIPY_APP_KEY;
  if (!key) throw httpError(503, 'GIF provider is not configured');
  return key;
}

function normalizeItem(it) {
  const file = (it && it.file) || {};
  const hdGif = file.hd && file.hd.gif;
  const mdGif = file.md && file.md.gif;
  const smWebp = file.sm && file.sm.webp;
  const smGif = file.sm && file.sm.gif;
  const xsWebp = file.xs && file.xs.webp;
  const url = (hdGif && hdGif.url) || (mdGif && mdGif.url) || (smGif && smGif.url) || null;
  const previewUrl = (smWebp && smWebp.url) || (smGif && smGif.url) || (xsWebp && xsWebp.url) || url;
  const dims = (hdGif && hdGif.url ? hdGif : mdGif && mdGif.url ? mdGif : smGif || smWebp) || {};
  return {
    id: String(it.id ?? ''),
    slug: String(it.slug ?? ''),
    title: String(it.title ?? ''),
    url,
    previewUrl,
    width: Number(dims.width) || 0,
    height: Number(dims.height) || 0,
  };
}

async function klipyJson(pathname, params = '') {
  const key = appKey();
  const url = `${KLIPY_BASE}/${key}/gifs/${pathname}${params ? `?${params}` : ''}`;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
  } catch {
    throw httpError(502, 'GIF provider unavailable');
  }
  if (!res.ok) throw httpError(502, `GIF provider error (${res.status})`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw httpError(502, 'GIF provider returned invalid JSON');
  }
  return body;
}

function listResponse(body, page) {
  const d = (body && body.data) || {};
  const rawItems = Array.isArray(d.data) ? d.data : [];
  const items = rawItems.map(normalizeItem).filter((it) => it.url);
  return {
    items,
    hasNext: !!d.has_next,
    page: Number(d.current_page) || page,
  };
}

// ---------------------------------------------------------------------------
// Config (client-side app key; kept for compatibility)
// ---------------------------------------------------------------------------

router.get('/api/gifs/config', authRequired, (req, res) => {
  res.json({ provider: 'klipy', appKey: process.env.KLIPY_APP_KEY || null });
});

// ---------------------------------------------------------------------------
// Search / trending (auth, server-side proxy; never exposes the app key)
// ---------------------------------------------------------------------------

router.get('/api/gifs/search', authRequired, async (req, res, next) => {
  try {
    if (enforceRateLimit(req, res, 'gif-search', 60, 60000)) return;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) throw httpError(400, 'q is required');
    if (q.length > 100) throw httpError(400, 'q must be at most 100 characters');
    const page = Math.min(100, Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1));
    const body = await klipyJson('search', `q=${encodeURIComponent(q)}&per_page=${PER_PAGE}&page=${page}`);
    res.json(listResponse(body, page));
  } catch (err) {
    next(err);
  }
});

router.get('/api/gifs/trending', authRequired, async (req, res, next) => {
  try {
    if (enforceRateLimit(req, res, 'gif-trending', 60, 60000)) return;
    const page = Math.min(100, Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1));
    const body = await klipyJson('trending', `per_page=${PER_PAGE}&page=${page}`);
    res.json(listResponse(body, page));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Share (proxy POST to KLIPY with customer_id = userId)
// ---------------------------------------------------------------------------

router.post('/api/gifs/share', authRequired, async (req, res, next) => {
  try {
    if (enforceRateLimit(req, res, 'gif-share', 30, 60000)) return;
    const body = req.body || {};
    const slug = String(body.slug || '').trim();
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(slug)) throw httpError(400, 'slug is required');
    const q = typeof body.q === 'string' ? body.q.slice(0, 100) : '';
    const key = appKey();
    const url = `${KLIPY_BASE}/${key}/gifs/share/${encodeURIComponent(slug)}`;
    let upstream;
    try {
      upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ customer_id: req.user.id, q }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw httpError(502, 'GIF provider unavailable');
    }
    let data = null;
    try {
      data = await upstream.json();
    } catch {
      data = { result: false };
    }
    res.status(upstream.ok ? 200 : 502).json(data);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Media proxy + disk cache (PUBLIC; <img> tags cannot send auth)
// ---------------------------------------------------------------------------

function isKlipyHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  return h === 'klipy.com' || h.endsWith('.klipy.com');
}

function validateMediaUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || ''));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== '443') return null;
  if (!isKlipyHost(u.hostname)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isBlockedIp(host)) return null;
  return u;
}

async function resolvesPublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !isBlockedIp(host);
  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => !isBlockedIp(a.address));
  } catch {
    return false;
  }
}

function cachePath(hash) {
  fs.mkdirSync(GIF_CACHE_DIR, { recursive: true });
  for (const ext of Object.keys(EXT_TYPES)) {
    const p = path.join(GIF_CACHE_DIR, `${hash}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function pruneCache() {
  let entries;
  try {
    entries = fs.readdirSync(GIF_CACHE_DIR).map((f) => {
      const p = path.join(GIF_CACHE_DIR, f);
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        return null;
      }
      return { p, mtime: st.mtimeMs };
    }).filter(Boolean);
  } catch {
    return;
  }
  const now = Date.now();
  for (const e of entries) {
    if (now - e.mtime > CACHE_TTL_MS) {
      try {
        fs.unlinkSync(e.p);
      } catch {
        /* ignore */
      }
    }
  }
  if (entries.length > CACHE_MAX_FILES) {
    entries.sort((a, b) => a.mtime - b.mtime);
    const excess = entries.length - CACHE_MAX_FILES;
    for (let i = 0; i < excess && i < entries.length; i++) {
      try {
        fs.unlinkSync(entries[i].p);
      } catch {
        /* ignore */
      }
    }
  }
}

async function fetchKlipyMedia(startUrl) {
  let current = startUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const u = validateMediaUrl(current);
    if (!u) return null;
    if (!(await resolvesPublic(u.hostname))) return null;
    let res;
    try {
      res = await fetch(u, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': 'ParallaxBot/1.0 (+https://parallax.kyklos.dev)',
          Accept: 'image/gif,image/webp,image/jpeg,image/png,*/*;q=0.1',
        },
      });
    } catch {
      return null;
    }
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) {
      if (hop === 3) return null;
      try {
        current = new URL(res.headers.get('location'), u.toString()).toString();
      } catch {
        return null;
      }
      continue;
    }
    if (!res.ok) return null;
    const ct = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MEDIA[ct]) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > MEDIA_MAX_BYTES) return null;
    if (!res.body) return null;
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MEDIA_MAX_BYTES) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    if (!total) return null;
    return { buffer: Buffer.concat(chunks), contentType: ct, ext: ALLOWED_MEDIA[ct] };
  }
  return null;
}

router.get('/api/gifs/media', async (req, res, next) => {
  try {
    if (enforceRateLimit(req, res, 'gif-media', 240, 60000)) return;
    const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!raw || raw.length > 2048) throw httpError(400, 'url is required');
    const parsed = validateMediaUrl(raw);
    if (!parsed) throw httpError(400, 'Only https://*.klipy.com media URLs are allowed');
    const hash = crypto.createHash('sha256').update(parsed.toString()).digest('hex');
    const cached = cachePath(hash);
    if (cached) {
      let st;
      try {
        st = fs.statSync(cached);
      } catch {
        st = null;
      }
      if (st && Date.now() - st.mtimeMs <= CACHE_TTL_MS) {
        const ext = path.extname(cached);
        res.setHeader('Content-Type', EXT_TYPES[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Length', String(st.size));
        res.end(fs.readFileSync(cached));
        return;
      }
      if (st) {
        try {
          fs.unlinkSync(cached);
        } catch {
          /* ignore */
        }
      }
    }
    const fetched = await fetchKlipyMedia(parsed.toString());
    if (!fetched) throw httpError(404, 'GIF not available');
    fs.mkdirSync(GIF_CACHE_DIR, { recursive: true });
    const dest = path.join(GIF_CACHE_DIR, `${hash}${fetched.ext}`);
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, fetched.buffer);
    fs.renameSync(tmp, dest);
    pruneCache();
    res.setHeader('Content-Type', fetched.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(fetched.buffer.length));
    res.end(fetched.buffer);
  } catch (err) {
    next(err);
  }
});

export default router;
