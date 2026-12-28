import React, { useEffect, useState } from 'react';
import { mediaUrl, fetchLinkPreview } from '../api.js';
import { storageGet, storageSet } from '../lib/storage.js';

// URLs that already have dedicated embed handling or are media files.
const SKIP_RE = /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|mp3|ogg|wav|m4a)(\?|#|$)/i;
const YT_RE = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/i;

const cache = new Map();

export function firstPreviewUrl(content) {
  const text = String(content || '');
  const matches = text.match(/https?:\/\/[^\s<>()]+/gi) || [];
  for (const raw of matches) {
    const url = raw.replace(/[.,!?;:]+$/, '');
    if (SKIP_RE.test(url)) continue;
    if (YT_RE.test(url)) continue;
    // Skip our own invite/channel links — those have their own cards.
    if (/\/invite\/[A-Za-z0-9_-]+/i.test(url)) continue;
    if (/\/channels\/\d+\/\d+/.test(url)) continue;
    return url;
  }
  return null;
}

// True when the URL appears inside a ||spoiler|| span of the message text.
export function isSpoileredUrl(content, url) {
  if (!url) return false;
  const text = String(content || '');
  const re = /\|\|([\s\S]*?)\|\|/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1].includes(url)) return true;
  }
  return false;
}

export default function LinkPreviewCard({ content, messageId }) {
  const url = firstPreviewUrl(content);
  const spoilered = isSpoileredUrl(content, url);
  const [revealed, setRevealed] = useState(false);
  const hiddenKey = messageId ? `embedHidden:${messageId}` : null;
  const [hidden, setHidden] = useState(() => (hiddenKey ? storageGet(hiddenKey) === '1' : false));
  const [data, setData] = useState(() => (url && cache.has(url) ? cache.get(url) : null));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!url || data) return undefined;
    if (cache.has(url)) {
      setData(cache.get(url));
      return undefined;
    }
    let alive = true;
    setLoading(true);
    fetchLinkPreview(url)
      .then((res) => {
        if (!alive) return;
        const safe = res && (res.title || res.description || res.image) ? res : null;
        cache.set(url, safe);
        setData(safe);
      })
      .catch(() => {
        if (alive) setData(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [url, data]);

  if (!url) return null;

  function toggleHidden() {
    const next = !hidden;
    setHidden(next);
    if (hiddenKey) {
      if (next) storageSet(hiddenKey, '1');
      else storageSet(hiddenKey, '0');
    }
  }

  if (hidden) {
    return (
      <div className="link-preview-hidden-row">
        <button type="button" className="link-preview-toggle" onClick={toggleHidden}>
          Show link preview
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="link-preview-skeleton" aria-hidden="true">
        <span className="lp-skel-line w40" />
        <span className="lp-skel-line w70" />
      </div>
    );
  }

  if (!data) return null;
  const img = data.image ? mediaUrl(data.image) : null;
  const fav = data.favicon ? mediaUrl(data.favicon) : null;
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  })();

  const hideForSpoiler = spoilered && !revealed;

  return (
    <div className={`link-preview-wrap ${spoilered ? 'is-spoiler' : ''} ${hideForSpoiler ? 'spoiler-hidden' : ''}`} data-testid="link-preview">
      {spoilered ? (
        <button
          type="button"
          className="link-preview-spoiler-cover"
          data-testid="link-preview-spoiler"
          aria-label={hideForSpoiler ? 'Spoiler link preview — click to reveal' : 'Cover link preview as spoiler'}
          aria-pressed={hideForSpoiler}
          onClick={() => setRevealed((v) => !v)}
        >
          {hideForSpoiler ? 'SPOILER — click to reveal' : 'Hide spoiler preview'}
        </button>
      ) : null}
      <a
        className={`link-preview-card rich ${img ? 'has-image' : ''}`}
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        tabIndex={hideForSpoiler ? -1 : undefined}
        aria-hidden={hideForSpoiler ? 'true' : undefined}
      >
        <span className="link-preview-body">
          {data.siteName || host ? (
            <span className="link-preview-kicker">
              {fav ? <img className="link-preview-favicon" src={fav} alt="" loading="lazy" /> : null}
              {data.siteName || host}
            </span>
          ) : null}
          <span className="link-preview-title">{data.title || host}</span>
          {data.description ? <span className="link-preview-desc">{data.description}</span> : null}
        </span>
        {img ? (
          <span className="link-preview-thumb">
            <img src={img} alt="" loading="lazy" />
          </span>
        ) : null}
      </a>
      <button
        type="button"
        className="link-preview-hide"
        title="Hide link preview"
        aria-label="Hide link preview"
        onClick={toggleHidden}
      >
        Hide
      </button>
    </div>
  );
}
