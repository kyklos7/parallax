import { gifMediaUrl } from '../api.js';

const IMAGE_RE = /\.(gif|png|jpe?g|webp|avif|svg)(\?|#|$)/i;
const VIDEO_RE = /\.(mp4|webm|mov)(\?|#|$)/i;
const MEDIA_HOST_RE = /(^|\.)(klipy\.com|giphy\.com|tenor\.com)$/i;

export function isKlipyHost(hostname) {
  return /(^|\.)klipy\.com$/i.test(String(hostname || ''));
}

// Returns the URL when trim(content) is exactly one http(s) URL.
export function singleUrl(content) {
  const text = String(content || '').trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return text;
  } catch {
    return null;
  }
}

// A single URL that should attempt an inline media embed. Known GIF hosts are
// included even when the URL has no file extension; if the image fails to load
// the message falls back to rendering a normal link.
export function singleMediaEmbed(content) {
  const url = singleUrl(content);
  if (!url) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (VIDEO_RE.test(u.pathname)) {
    return { url, kind: 'video', proxy: isKlipyHost(u.hostname) };
  }
  if (IMAGE_RE.test(u.pathname) || MEDIA_HOST_RE.test(u.hostname)) {
    return { url, kind: 'image', proxy: isKlipyHost(u.hostname) };
  }
  return null;
}

export function embedSources(url, { kind = 'image', proxy = false } = {}) {
  if (!proxy) return [url];
  if (kind === 'video') {
    return [gifMediaUrl(url), url];
  }
  return [gifMediaUrl(url), url];
}
