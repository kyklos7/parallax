import { api } from '../api.js';

// KLIPY client-side API. The app key is a client-side key by design; KLIPY's
// terms require calls to originate from the browser, so we never proxy through
// the Parallax API (the backend only hands us the key via /api/gifs/config).
export const KLIPY_BASE = 'https://api.klipy.com/api/v1';
export const KLIPY_PER_PAGE = 24;
const TRENDING_TTL_MS = 120 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

const trendingCache = new Map(); // appKey -> { at, items, hasNext, page }

export async function fetchGifConfig() {
  const cfg = await api('/api/gifs/config');
  if (!cfg || cfg.provider !== 'klipy' || !cfg.appKey) return null;
  return { provider: 'klipy', appKey: cfg.appKey };
}

async function klipyFetch(url, options = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    const e = new Error(err && err.name === 'AbortError' ? 'KLIPY request timed out' : 'Could not reach KLIPY');
    e.network = true;
    e.timeout = !!(err && err.name === 'AbortError');
    throw e;
  }
  if (timer) clearTimeout(timer);
  if (!res.ok) {
    const e = new Error(`KLIPY request failed (${res.status})`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

function parseGifPayload(body) {
  const data = body && body.data;
  const items = data && Array.isArray(data.data) ? data.data : [];
  return {
    items,
    page: Number(data && data.current_page) || 1,
    hasNext: !!(data && data.has_next),
  };
}

export async function fetchTrendingGifs(appKey, page = 1) {
  const now = Date.now();
  if (page === 1) {
    const cached = trendingCache.get(appKey);
    if (cached && now - cached.at < TRENDING_TTL_MS) return { ...cached, cached: true };
  }
  const body = await klipyFetch(
    `${KLIPY_BASE}/${encodeURIComponent(appKey)}/gifs/trending?page=${page}&per_page=${KLIPY_PER_PAGE}`
  );
  const parsed = parseGifPayload(body);
  if (page === 1) trendingCache.set(appKey, { at: Date.now(), ...parsed });
  return parsed;
}

export async function searchGifs(appKey, query, page = 1) {
  const q = String(query || '').trim();
  const body = await klipyFetch(
    `${KLIPY_BASE}/${encodeURIComponent(appKey)}/gifs/search?q=${encodeURIComponent(q)}&page=${page}&per_page=${KLIPY_PER_PAGE}`
  );
  return parseGifPayload(body);
}

// Fire-and-forget share tracking (required by KLIPY for GIFs sent as messages).
// Only the opaque customer id and the current query are sent — no personal data.
export function shareGif(appKey, slug, customerId, query) {
  if (!appKey || !slug) return;
  const payload = { customer_id: customerId == null ? '' : String(customerId), q: query || '' };
  try {
    fetch(`${KLIPY_BASE}/${encodeURIComponent(appKey)}/gifs/share/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore — attribution ping must never block sending */
  }
}

export function clearTrendingCache() {
  trendingCache.clear();
}
