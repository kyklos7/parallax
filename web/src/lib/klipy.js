import { api } from '../api.js';

// All GIF traffic goes through the Parallax API (search/trending/media/share).
// The browser never talks to api.klipy.com or static.klipy.com directly.
export const GIF_PER_PAGE = 24;

function normalizeGifPage(body) {
  const items = body && Array.isArray(body.items) ? body.items : [];
  return {
    items,
    page: Number(body && body.page) || 1,
    hasNext: !!(body && body.hasNext),
  };
}

// Only used to know whether the provider is configured. The KLIPY app key is
// server-side now and is never used by the picker.
export async function fetchGifConfig() {
  const cfg = await api('/api/gifs/config');
  if (!cfg || cfg.provider !== 'klipy') return null;
  if (Object.prototype.hasOwnProperty.call(cfg, 'appKey') && !cfg.appKey) return null;
  return { provider: 'klipy' };
}

export async function fetchTrendingGifs(page = 1) {
  const body = await api(`/api/gifs/trending?page=${encodeURIComponent(page)}`);
  return normalizeGifPage(body);
}

export async function searchGifs(query, page = 1) {
  const q = String(query || '').trim();
  const body = await api(
    `/api/gifs/search?q=${encodeURIComponent(q)}&page=${encodeURIComponent(page)}`
  );
  return normalizeGifPage(body);
}

// Fire-and-forget share tracking (required by KLIPY for GIFs sent as messages).
export function shareGif(slug, query) {
  if (!slug) return;
  try {
    api('/api/gifs/share', { method: 'POST', body: { slug, q: query || '' } }).catch(() => {});
  } catch {
    /* ignore — attribution ping must never block sending */
  }
}
