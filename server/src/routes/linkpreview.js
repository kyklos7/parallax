import express from 'express';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { authRequired } from '../auth.js';
import { httpError } from '../util.js';
import { enforceRateLimit } from '../ratelimit.js';

const router = express.Router();

const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 500;

/** @type {Map<string, {expiresAt: number, data: any}>} */
const cache = new Map();

function cacheGet(url) {
  const e = cache.get(url);
  if (!e) return null;
  if (e.expiresAt <= Date.now()) {
    cache.delete(url);
    return null;
  }
  return e.data;
}

function cacheSet(url, data) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(url, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

export function isBlockedIp(ip) {
  if (!ip) return true;
  let addr = String(ip).trim();
  if (addr.startsWith('[') && addr.endsWith(']')) addr = addr.slice(1, -1);
  const zone = addr.indexOf('%');
  if (zone !== -1) addr = addr.slice(0, zone);
  if (addr.startsWith('::ffff:')) addr = addr.slice(7);
  if (net.isIPv4(addr)) {
    const parts = addr.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10/8
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast/reserved/broadcast
    return false;
  }
  if (net.isIPv6(addr)) {
    const lower = addr.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local fc00::/7
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) return true; // link-local fe80::/10
    if (lower.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

function isSafeHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  return true;
}

function parseTargetUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || ''));
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname;
  if (!isSafeHostname(host)) return null;
  if (net.isIP(host.replace(/^\[|\]$/g, '')) && isBlockedIp(host)) return null;
  return u;
}

function validateHostAddresses(hostname) {
  return new Promise((resolve, reject) => {
    const host = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) {
      if (isBlockedIp(host)) reject(new Error('Blocked address'));
      else resolve();
      return;
    }
    dns.lookup(host, { all: true }, (err, addresses) => {
      if (err || !addresses || !addresses.length) {
        reject(err || new Error('DNS lookup failed'));
        return;
      }
      if (addresses.some((a) => isBlockedIp(a.address))) {
        reject(new Error('Blocked address'));
        return;
      }
      resolve();
    });
  });
}

function guardedLookup(hostname, options, callback) {
  const opts = { ...(options || {}) };
  dns.lookup(hostname, opts, (err, address, family) => {
    if (err) return callback(err);
    if (opts.all) {
      const list = Array.isArray(address) ? address : [];
      const safe = list.filter((a) => !isBlockedIp(a.address));
      if (!safe.length) return callback(new Error('Blocked address'));
      return callback(null, safe);
    }
    if (isBlockedIp(address)) return callback(new Error('Blocked address'));
    return callback(null, address, family);
  });
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try {
        return String.fromCodePoint(parseInt(h, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try {
        return String.fromCodePoint(Number(d));
      } catch {
        return '';
      }
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function attrMap(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

export function parseHtmlMeta(html, baseUrl) {
  const out = { title: null, description: null, siteName: null, image: null, favicon: null };
  const head = html.slice(0, 32768);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  let title = titleMatch ? decodeEntities(titleMatch[1]) : null;
  const metaTags = head.match(/<meta\b[^>]*>/gi) || [];
  let ogTitle = null;
  let ogDesc = null;
  let desc = null;
  let ogImage = null;
  let twitterImage = null;
  let siteName = null;
  for (const tag of metaTags) {
    const a = attrMap(tag);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    const content = a.content !== undefined ? decodeEntities(a.content) : '';
    if (!key || !content) continue;
    if (key === 'og:title' && !ogTitle) ogTitle = content;
    else if (key === 'og:description' && !ogDesc) ogDesc = content;
    else if (key === 'description' && !desc) desc = content;
    else if (key === 'og:image' && !ogImage) ogImage = content;
    else if ((key === 'twitter:image' || key === 'twitter:image:src') && !twitterImage) twitterImage = content;
    else if (key === 'og:site_name' && !siteName) siteName = content;
  }
  out.title = (ogTitle || title || '').slice(0, 300) || null;
  out.description = (ogDesc || desc || '').slice(0, 500) || null;
  out.siteName = (siteName || new URL(baseUrl).hostname).slice(0, 120) || null;
  const imageRaw = ogImage || twitterImage;
  out.image = imageRaw ? resolveUrl(imageRaw, baseUrl) : null;
  // favicon: prefer rel containing "icon"
  const linkTags = head.match(/<link\b[^>]*>/gi) || [];
  let iconHref = null;
  for (const tag of linkTags) {
    const a = attrMap(tag);
    const rel = (a.rel || '').toLowerCase();
    if (a.href && rel.split(/\s+/).some((r) => r === 'icon' || r === 'shortcut' || r === 'apple-touch-icon')) {
      iconHref = resolveUrl(decodeEntities(a.href), baseUrl);
      if (iconHref) break;
    }
  }
  out.favicon = iconHref;
  return out;
}

function resolveUrl(href, baseUrl) {
  try {
    const raw = String(href || '').trim();
    if (/^data:/i.test(raw)) return null;
    const u = new URL(raw, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!isSafeHostname(u.hostname)) return null;
    if (!parseTargetUrl(u.toString())) return null;
    return u.toString().slice(0, 512);
  } catch {
    return null;
  }
}

/** Validate an extracted media/favicon URL: http(s), safe hostname, and DNS addresses all public. */
export async function sanitizeMediaUrl(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  if (/^data:/i.test(raw)) return null;
  const parsed = parseTargetUrl(raw);
  if (!parsed) return null;
  try {
    await validateHostAddresses(parsed.hostname);
  } catch {
    return null;
  }
  return parsed.toString().slice(0, 512);
}

function fetchOnce(urlObj, timeoutMs) {
  return new Promise((resolve, reject) => {
    const lib = urlObj.protocol === 'https:' ? https : http;
    const req = lib.request(
      urlObj,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'ParallaxBot/1.0 (+https://parallax.kyklos.dev)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'en-US,en;q=0.5',
        },
        lookup: guardedLookup,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          resolve({ redirect: res.headers.location, status });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          resolve({ html: null, status });
          return;
        }
        const ct = String(res.headers['content-type'] || '').toLowerCase();
        if (ct && !ct.includes('text/html') && !ct.includes('application/xhtml')) {
          res.destroy();
          resolve({ html: null, status });
          return;
        }
        const chunks = [];
        let total = 0;
        let done = false;
        res.on('data', (chunk) => {
          if (done) return;
          total += chunk.length;
          if (total > MAX_BYTES) {
            done = true;
            chunks.push(chunk.subarray(0, Math.max(0, MAX_BYTES - (total - chunk.length))));
            res.destroy();
            resolve({ html: Buffer.concat(chunks).toString('utf8'), status, truncated: true });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (done) return;
          done = true;
          resolve({ html: Buffer.concat(chunks).toString('utf8'), status });
        });
        res.on('error', () => {
          if (!done) {
            done = true;
            resolve({ html: null, status });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });
    req.on('error', (err) => reject(err));
    req.end();
  });
}

async function unfurl(requestedUrl) {
  const empty = { url: requestedUrl, title: null, description: null, siteName: null, image: null, favicon: null };
  let current = parseTargetUrl(requestedUrl);
  if (!current) return empty;
  const deadline = Date.now() + TIMEOUT_MS + 1500;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remaining = deadline - Date.now();
    if (remaining <= 200) return empty;
    try {
      await validateHostAddresses(current.hostname);
      const res = await fetchOnce(current, Math.min(TIMEOUT_MS, remaining));
      if (res.redirect) {
        if (hop === MAX_REDIRECTS) return empty;
        const next = parseTargetUrl(new URL(res.redirect, current).toString());
        if (!next) return empty;
        current = next;
        continue;
      }
      if (!res.html) return empty;
      const meta = parseHtmlMeta(res.html, current.toString());
      meta.image = await sanitizeMediaUrl(meta.image);
      meta.favicon = await sanitizeMediaUrl(meta.favicon);
      return { url: requestedUrl, ...meta };
    } catch {
      return empty;
    }
  }
  return empty;
}

router.get('/api/link-preview', authRequired, async (req, res, next) => {
  try {
  if (enforceRateLimit(req, res, 'linkpreview', 20, 60000)) return;
  const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!raw || raw.length > 2048) throw httpError(400, 'url is required (max 2048 chars)');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw httpError(400, 'Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw httpError(400, 'Only http(s) URLs are supported');
  }
  const cached = cacheGet(parsed.toString());
  if (cached) {
    res.json(cached);
    return;
  }
  const safeParse = parseTargetUrl(parsed.toString());
  if (!safeParse) {
    const empty = { url: parsed.toString(), title: null, description: null, siteName: null, image: null, favicon: null };
    res.json(empty);
    return;
  }
  const data = await unfurl(parsed.toString());
  cacheSet(parsed.toString(), data);
  res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
