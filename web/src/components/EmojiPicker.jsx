import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_ICONS,
  EMOJI_CATEGORIES,
  SKIN_TONES,
  emojiCategories,
  loadRecents,
  saveRecent,
  searchEmojis,
  withSkin,
} from '../lib/emoji.js';
import { CloseIcon, GIFIcon, SearchIcon, SmileIcon, StickerIcon } from '../icons.jsx';
import { storageGet, storageSet } from '../lib/storage.js';
import { mediaUrl } from '../api.js';
import { fetchGifConfig, fetchTrendingGifs, searchGifs, shareGif } from '../lib/klipy.js';

function classifyGifError(err) {
  const status = err && err.status;
  if (status === 401 || status === 403) {
    return {
      kind: 'auth',
      message: "GIF search was rejected by KLIPY — this server's GIF key isn't valid.",
      retry: false,
    };
  }
  if (status === 429) {
    return {
      kind: 'rate',
      message: 'GIF search is rate-limited right now (KLIPY testing keys allow 100 requests/hour). Try again later.',
      retry: false,
    };
  }
  if (err && (err.network || err.timeout)) {
    return {
      kind: 'network',
      message: err.timeout
        ? 'KLIPY timed out. Check your connection and retry.'
        : "Couldn't reach KLIPY. Check your connection and retry.",
      retry: true,
    };
  }
  return { kind: 'other', message: (err && err.message) || 'Could not load GIFs.', retry: true };
}

export default function EmojiPicker({
  onPick,
  onPickSticker,
  onPickGif,
  onClose,
  customEmojis = [],
  stickers = [],
  initialTab = null,
  initialQuery = '',
  currentUser = null,
  gifAvailable = false,
}) {
  const [query, setQuery] = useState(() => initialQuery || '');
  const [tab, setTab] = useState(() => {
    if (initialTab === 'stickers' || initialTab === 'gif' || initialTab === 'custom') return initialTab;
    return 0;
  });
  const [tone, setTone] = useState(() => Number(storageGet('emoji_tone')) || 0);
  const [toneOpen, setToneOpen] = useState(false);
  const [recents, setRecents] = useState(() => loadRecents());
  const ref = useRef(null);

  // GIF tab state (KLIPY — loaded directly from the browser, see lib/klipy.js).
  const [gifConfig, setGifConfig] = useState(undefined); // undefined = loading, null = no provider
  const [gifConfigError, setGifConfigError] = useState(null);
  const [gifConfigAttempt, setGifConfigAttempt] = useState(0);
  const [gifItems, setGifItems] = useState([]);
  const [gifPage, setGifPage] = useState(1);
  const [gifHasNext, setGifHasNext] = useState(false);
  const [gifStatus, setGifStatus] = useState('idle');
  const [gifError, setGifError] = useState(null);
  const [gifLoadingMore, setGifLoadingMore] = useState(false);
  const [gifReload, setGifReload] = useState(0);
  const gifReqRef = useRef(0);

  useEffect(() => {
    if (initialTab === 'stickers' || initialTab === 'gif' || initialTab === 'custom') setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialTab === 'gif') setQuery(initialQuery || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, initialQuery]);

  useEffect(() => {
    if (tab !== 'gif' || gifConfig !== undefined) return undefined;
    let cancelled = false;
    setGifConfigError(null);
    fetchGifConfig()
      .then((cfg) => {
        if (!cancelled) setGifConfig(cfg || null);
      })
      .catch((err) => {
        if (cancelled) return;
        const status = err && err.status;
        setGifConfigError({
          message:
            status === 401 || status === 403
              ? "GIF search isn't available right now — try signing in again."
              : "Couldn't load GIF settings. Check your connection and retry.",
          retry: true,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [tab, gifConfig, gifConfigAttempt]);

  useEffect(() => {
    if (tab !== 'gif' || !gifConfig) return undefined;
    const q = query.trim();
    const req = ++gifReqRef.current;
    setGifError(null);
    setGifLoadingMore(false);
    setGifStatus('loading');
    const run = () => {
      const p = q ? searchGifs(gifConfig.appKey, q, 1) : fetchTrendingGifs(gifConfig.appKey, 1);
      p.then((r) => {
        if (req !== gifReqRef.current) return;
        setGifItems(r.items);
        setGifPage(1);
        setGifHasNext(!!r.hasNext);
        setGifStatus('ready');
      }).catch((err) => {
        if (req !== gifReqRef.current) return;
        setGifItems([]);
        setGifHasNext(false);
        setGifError(classifyGifError(err));
        setGifStatus('error');
      });
    };
    const timer = setTimeout(run, q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [tab, query, gifConfig, gifReload]);

  async function loadMoreGifs() {
    if (!gifConfig || gifLoadingMore || !gifHasNext || gifStatus !== 'ready') return;
    const q = query.trim();
    const nextPage = gifPage + 1;
    const req = gifReqRef.current;
    setGifLoadingMore(true);
    try {
      const r = q
        ? await searchGifs(gifConfig.appKey, q, nextPage)
        : await fetchTrendingGifs(gifConfig.appKey, nextPage);
      if (req !== gifReqRef.current) return;
      setGifItems((prev) => [...prev, ...r.items]);
      setGifPage(nextPage);
      setGifHasNext(!!r.hasNext);
    } catch (err) {
      if (req !== gifReqRef.current) return;
      setGifError(classifyGifError(err));
    } finally {
      if (req === gifReqRef.current) setGifLoadingMore(false);
    }
  }

  function handleGifClick(item, url, shiftKey) {
    if (!url) return;
    if (shiftKey) {
      onPickGif?.(url, { insertOnly: true });
      return;
    }
    // Fire-and-forget share ping — only on send, never on insert.
    shareGif(gifConfig && gifConfig.appKey, item && item.slug, currentUser && currentUser.id, query.trim());
    onPickGif?.(url, { insertOnly: false });
  }

  const categories = useMemo(() => emojiCategories(), []);
  const results = useMemo(() => {
    if (tab === 'custom' || tab === 'stickers' || tab === 'gif') return [];
    if (query.trim()) return searchEmojis(query, 160);
    return categories[tab] ? categories[tab].items : [];
  }, [query, tab, categories]);

  const customResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (customEmojis || []).filter((e) => e && e.name && (!q || e.name.toLowerCase().includes(q)));
  }, [customEmojis, query]);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  function chooseTone(id) {
    setTone(id);
    setToneOpen(false);
    storageSet('emoji_tone', id);
  }

  function pick(item) {
    const char = withSkin(item, tone);
    setRecents(saveRecent(item));
    onPick?.(char, item);
  }

  const grid = (items) => (
    <div className="emoji-grid">
      {items.map((item) => (
        <button
          key={item.e}
          type="button"
          className="emoji-cell"
          title={`:${item.n}:`}
          aria-label={item.n}
          onClick={() => pick(item)}
        >
          {withSkin(item, tone)}
        </button>
      ))}
    </div>
  );

  const customGrid = (items) => (
    <div className="emoji-grid">
      {items.map((e) => (
        <button
          key={e.id || e.name}
          type="button"
          className="emoji-cell emoji-cell-custom"
          title={`:${e.name}:`}
          aria-label={e.name}
          data-custom-emoji={e.name}
          onClick={() => onPick?.(`:${e.name}:`, { custom: true, item: e })}
        >
          <img className="emoji-custom-img" src={mediaUrl(e.url)} alt="" draggable="false" />
        </button>
      ))}
    </div>
  );

  const searching = !!query.trim();
  const isCategory = typeof tab === 'number';

  return (
    <div className="emoji-picker" ref={ref} role="dialog" aria-label="Emoji picker">
      <div className="emoji-picker-head">
        <div className="emoji-search">
          <SearchIcon size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'gif' ? 'Search KLIPY' : 'Search emoji'}
            aria-label={tab === 'gif' ? 'Search GIFs' : 'Search emoji'}
            autoFocus
          />
          {query ? (
            <button className="emoji-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              <CloseIcon size={14} />
            </button>
          ) : null}
        </div>
        <div className="emoji-tone-wrap">
          <button
            className="emoji-tone-btn"
            aria-label="Skin tone"
            title="Skin tone"
            onClick={() => setToneOpen((v) => !v)}
            style={{ background: SKIN_TONES[tone]?.color || '#ffd21e' }}
          >
            <SmileIcon size={16} />
          </button>
          {toneOpen ? (
            <div className="emoji-tones">
              {SKIN_TONES.map((t) => (
                <button
                  key={t.id}
                  className={`emoji-tone-dot ${tone === t.id ? 'active' : ''}`}
                  style={{ background: t.color }}
                  title={t.label}
                  aria-label={t.label}
                  onClick={() => chooseTone(t.id)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="emoji-tabs" role="tablist">
        {CATEGORY_ICONS.map((icon, idx) => (
          <button
            key={EMOJI_CATEGORIES[idx]}
            role="tab"
            aria-selected={tab === idx && !searching}
            className={`emoji-tab ${tab === idx && !searching ? 'active' : ''}`}
            title={EMOJI_CATEGORIES[idx]}
            onClick={() => {
              setQuery('');
              setTab(idx);
            }}
          >
            {icon}
          </button>
        ))}
        <button
          role="tab"
          aria-selected={tab === 'custom' || (searching && customResults.length > 0)}
          className={`emoji-tab emoji-tab-label ${tab === 'custom' ? 'active' : ''}`}
          title="Custom emoji"
          aria-label="Custom emoji"
          onClick={() => {
            setQuery('');
            setTab('custom');
          }}
        >
          <span aria-hidden="true">✦</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'stickers'}
          className={`emoji-tab ${tab === 'stickers' ? 'active' : ''}`}
          title="Stickers"
          aria-label="Stickers"
          onClick={() => {
            setQuery('');
            setTab('stickers');
          }}
        >
          <StickerIcon size={18} />
        </button>
        <button
          role="tab"
          aria-selected={tab === 'gif'}
          className={`emoji-tab ${tab === 'gif' ? 'active' : ''}`}
          title="GIFs"
          aria-label="GIFs"
          onClick={() => {
            setQuery('');
            setTab('gif');
          }}
        >
          <GIFIcon size={18} />
        </button>
      </div>

      <div className="emoji-scroll">
        {tab === 'stickers' ? (
          stickers.length ? (
            <>
              <div className="emoji-section-title">Stickers</div>
              <div className="sticker-grid">
                {stickers.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="sticker-cell"
                    title={s.name}
                    aria-label={s.name}
                    data-sticker={s.name}
                    onClick={() => onPickSticker?.(s)}
                  >
                    <img src={mediaUrl(s.url)} alt={s.name} draggable="false" />
                    <span>{s.name}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="emoji-empty">
              No stickers in your servers yet. Server admins can upload them in Server Settings → Expressions.
            </div>
          )
        ) : tab === 'gif' ? (
          <div className="gif-tab" data-testid="gif-tab">
            {gifConfigError ? (
              <div className="gif-status" role="alert">
                <span>{gifConfigError.message}</span>
                {gifConfigError.retry ? (
                  <button
                    type="button"
                    className="gif-retry"
                    data-testid="gif-retry"
                    onClick={() => {
                      setGifConfigError(null);
                      setGifConfigAttempt((n) => n + 1);
                    }}
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : gifConfig === undefined ? (
              <div className="gif-status">Loading GIFs…</div>
            ) : gifConfig === null ? (
              <div className="emoji-empty">
                {gifAvailable
                  ? 'GIF search is loading…'
                  : "GIF search isn't set up yet — this server has no GIF provider configured."}
              </div>
            ) : gifStatus === 'error' ? (
              <div className="gif-status" role="alert" data-testid="gif-error">
                <span>{gifError ? gifError.message : 'Could not load GIFs.'}</span>
                {gifError && gifError.retry ? (
                  <button
                    type="button"
                    className="gif-retry"
                    data-testid="gif-retry"
                    onClick={() => setGifReload((n) => n + 1)}
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : gifStatus === 'loading' && !gifItems.length ? (
              <div className="gif-status">Loading GIFs…</div>
            ) : gifItems.length ? (
              <>
                <div className="gif-grid" data-testid="gif-grid">
                  {gifItems.map((item, idx) => {
                    const preview =
                      (item && item.file && item.file.sm && item.file.sm.webp && item.file.sm.webp.url) ||
                      (item && item.file && item.file.sm && item.file.sm.gif && item.file.sm.gif.url) ||
                      '';
                    const sendUrl =
                      (item && item.file && item.file.hd && item.file.hd.gif && item.file.hd.gif.url) ||
                      (item && item.file && item.file.md && item.file.md.gif && item.file.md.gif.url) ||
                      '';
                    return (
                      <button
                        key={`${(item && (item.id || item.slug)) || 'gif'}-${idx}`}
                        type="button"
                        className="gif-cell"
                        title={(item && item.title) || 'GIF'}
                        aria-label={(item && item.title) || 'GIF'}
                        data-testid="gif-item"
                        data-gif-slug={(item && item.slug) || ''}
                        onClick={(e) => handleGifClick(item, sendUrl, e.shiftKey)}
                      >
                        {preview ? (
                          <img src={preview} alt={(item && item.title) || 'GIF'} loading="lazy" draggable="false" />
                        ) : (
                          <span className="gif-fallback">GIF</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {gifError ? (
                  <div className="gif-inline-error" role="alert">
                    <span>{gifError.message}</span>
                    {gifError.retry ? (
                      <button type="button" className="gif-retry" onClick={loadMoreGifs}>
                        Retry
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {gifHasNext ? (
                  <button
                    type="button"
                    className="gif-load-more"
                    data-testid="gif-load-more"
                    disabled={gifLoadingMore}
                    onClick={loadMoreGifs}
                  >
                    {gifLoadingMore ? 'Loading…' : 'Load more'}
                  </button>
                ) : null}
              </>
            ) : (
              <div className="emoji-empty">
                {query.trim() ? `No GIFs matched “${query.trim()}”.` : 'No trending GIFs right now.'}
              </div>
            )}
          </div>
        ) : tab === 'custom' ? (
          customResults.length ? (
            <>
              <div className="emoji-section-title">Custom emoji</div>
              {customGrid(customResults)}
            </>
          ) : (
            <div className="emoji-empty">
              No custom emoji yet. Upload some in Server Settings → Expressions and they'll show up here.
            </div>
          )
        ) : searching ? (
          results.length || customResults.length ? (
            <>
              {customResults.length ? (
                <>
                  <div className="emoji-section-title">Custom emoji</div>
                  {customGrid(customResults)}
                </>
              ) : null}
              {results.length ? (
                <>
                  <div className="emoji-section-title">Search results</div>
                  {grid(results)}
                </>
              ) : null}
            </>
          ) : (
            <div className="emoji-empty">No emoji matched “{query}”.</div>
          )
        ) : (
          <>
            {isCategory && tab === 0 && recents.length ? (
              <>
                <div className="emoji-section-title">Frequently used</div>
                {grid(recents)}
              </>
            ) : null}
            <div className="emoji-section-title">{EMOJI_CATEGORIES[tab]}</div>
            {grid(results)}
          </>
        )}
      </div>

      <div className="emoji-picker-foot">
        {tab === 'gif' ? (
          <a
            className="gif-attribution"
            href="https://klipy.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            Powered by KLIPY
          </a>
        ) : (
          <span className="emoji-picker-hint">Type :name: in chat for quick emoji</span>
        )}
      </div>
    </div>
  );
}
