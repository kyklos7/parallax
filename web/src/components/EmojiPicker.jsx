import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_ICONS,
  EMOJI_CATEGORIES,
  SKIN_TONES,
  emojiCategories,
  emojiItemForChar,
  loadRecents,
  saveRecent,
  searchEmojis,
  withSkin,
} from '../lib/emoji.js';
import { CloseIcon, GIFIcon, SearchIcon, SmileIcon, StickerIcon } from '../icons.jsx';
import { storageGet, storageSet } from '../lib/storage.js';
import { gifMediaUrl, mediaUrl } from '../api.js';
import { fetchGifConfig, fetchTrendingGifs, searchGifs, shareGif } from '../lib/klipy.js';

function classifyGifError(err) {
  const status = err && err.status;
  if (status === 401 || status === 403) {
    return {
      kind: 'auth',
      message: "GIF search isn't available right now — try signing in again.",
      retry: false,
    };
  }
  if (status === 429) {
    return {
      kind: 'rate',
      message: 'GIF search is rate-limited right now. Try again later.',
      retry: false,
    };
  }
  if (status === 404 || status === 503) {
    return {
      kind: 'unavailable',
      message: "GIF search isn't set up yet — this server has no GIF provider configured.",
      retry: false,
    };
  }
  if (err && (err.network || err.timeout)) {
    return {
      kind: 'network',
      message: "Couldn't load GIFs. Check your connection and retry.",
      retry: true,
    };
  }
  return { kind: 'other', message: (err && err.message) || 'Could not load GIFs.', retry: true };
}

function GifThumb({ previewUrl, fallbackUrl, title }) {
  const primary = gifMediaUrl(previewUrl || fallbackUrl);
  const second = fallbackUrl && fallbackUrl !== previewUrl ? gifMediaUrl(fallbackUrl) : '';
  const [src, setSrc] = useState(primary);
  const [failed, setFailed] = useState(false);
  const attemptsRef = useRef(0);

  useEffect(() => {
    setSrc(primary);
    setFailed(false);
    attemptsRef.current = 0;
  }, [primary]);

  if (failed || !src) return <span className="gif-fallback">GIF</span>;

  return (
    <img
      src={src}
      alt={title || 'GIF'}
      loading="lazy"
      draggable="false"
      onError={() => {
        // Retry once through the media proxy before giving up on this thumb.
        if (attemptsRef.current === 0) {
          attemptsRef.current = 1;
          if (second && second !== src) {
            setSrc(second);
          } else {
            setSrc(`${primary}${primary.includes('?') ? '&' : '?'}retry=1`);
          }
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

export default function EmojiPicker({
  onPick,
  onPickSticker,
  onPickGif,
  onClose,
  customEmojis = [],
  stickers = [],
  builtinStickers = [],
  initialTab = null,
  initialQuery = '',
  currentUser = null,
  gifAvailable = false,
  reactionMode = false,
}) {
  const [query, setQuery] = useState(() => initialQuery || '');
  const [tab, setTab] = useState(() => {
    if (initialTab === 'stickers' || initialTab === 'gif' || initialTab === 'custom') return initialTab;
    return 0;
  });
  const [tone, setTone] = useState(() => Number(storageGet('emoji_tone')) || 0);
  const [toneOpen, setToneOpen] = useState(false);
  const [recents, setRecents] = useState(() => loadRecents());
  const [hoverItem, setHoverItem] = useState(null);
  const ref = useRef(null);

  // GIF tab state (all requests go through the Parallax API, see lib/klipy.js).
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
    setHoverItem(null);
  }, [tab, query]);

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
      const p = q ? searchGifs(q, 1) : fetchTrendingGifs(1);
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
      const r = q ? await searchGifs(q, nextPage) : await fetchTrendingGifs(nextPage);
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
    shareGif(item && item.slug, query.trim());
    onPickGif?.(url, { insertOnly: false });
  }

  const categories = useMemo(() => emojiCategories(), []);
  const results = useMemo(() => {
    if (tab === 'custom' || tab === 'stickers' || tab === 'gif') return [];
    if (query.trim()) return searchEmojis(query, 160);
    // Reaction mode reserves tab 0 for "Frequently Used"; categories start at 1.
    if (reactionMode) return tab > 0 && categories[tab - 1] ? categories[tab - 1].items : [];
    return categories[tab] ? categories[tab].items : [];
  }, [query, tab, categories, reactionMode]);

  const customResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (customEmojis || []).filter((e) => e && e.name && (!q || e.name.toLowerCase().includes(q)));
  }, [customEmojis, query]);

  // Built-in packs first (in their seeded order), then the server's own uploads.
  const stickerGroups = useMemo(() => {
    const groups = [];
    const byTitle = new Map();
    for (const s of builtinStickers || []) {
      const title = s.description || 'Stickers';
      if (!byTitle.has(title)) {
        const group = { title, items: [], builtin: true };
        byTitle.set(title, group);
        groups.push(group);
      }
      byTitle.get(title).items.push(s);
    }
    if (stickers.length) groups.push({ title: 'Server Stickers', items: stickers, builtin: false });
    return groups;
  }, [builtinStickers, stickers]);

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
          onMouseEnter={() => setHoverItem(item)}
          onFocus={() => setHoverItem(item)}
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
  const kindTab = tab === 'stickers' ? 'stickers' : tab === 'gif' ? 'gif' : 'emoji';
  const focusKindTab = (id) => {
    setQuery('');
    setToneOpen(false);
    if (id === 'emoji') setTab(0);
    else setTab(id);
  };
  const reactionResults = reactionMode && searching ? searchEmojis(query, 180) : [];
  const reactionFrequent = recents.length
    ? recents
    : ['👍', '❤️', '😂', '🎉', '😮', '😢', '🔥', '🥳']
        .map((ch) => emojiItemForChar(ch))
        .filter(Boolean);
  const reactionPreview =
    hoverItem ||
    (searching
      ? reactionResults[0] || null
      : tab === 0
        ? reactionFrequent[0] || null
        : results[0] || null);

  return (
    <div
      className={`emoji-picker ${reactionMode ? 'emoji-picker-reaction' : ''}`}
      ref={ref}
      role="dialog"
      aria-label={reactionMode ? 'Reaction picker' : 'Emoji picker'}
    >
      {!reactionMode ? (
        <div className="emoji-kind-tabs" role="tablist" aria-label="Picker content">
          {[
            ['emoji', 'Emoji'],
            ['stickers', 'Stickers'],
            ['gif', 'GIFs'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`emoji-kind-tab-${id}`}
              data-testid={`emoji-kind-tab-${id}`}
              aria-selected={kindTab === id}
              aria-controls="emoji-picker-panel"
              className={`emoji-kind-tab ${kindTab === id ? 'active' : ''}`}
              tabIndex={kindTab === id ? 0 : -1}
              onClick={() => focusKindTab(id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const ids = ['emoji', 'stickers', 'gif'];
                  const idx = ids.indexOf(id);
                  const nextId = ids[(idx + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
                  focusKindTab(nextId);
                  requestAnimationFrame(() => document.getElementById(`emoji-kind-tab-${nextId}`)?.focus());
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="emoji-picker-head">
        <div className="emoji-search">
          <SearchIcon size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'gif' ? 'Search KLIPY' : reactionMode ? 'Find the perfect reaction' : 'Search emoji'}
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

      {reactionMode ? (
        <div className="emoji-tone-bar" role="group" aria-label="Skin tone">
          {SKIN_TONES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`emoji-tone-bar-dot ${tone === t.id ? 'active' : ''}`}
              style={{ background: t.color }}
              title={t.label}
              aria-label={t.label}
              aria-pressed={tone === t.id}
              onClick={() => chooseTone(t.id)}
            />
          ))}
        </div>
      ) : null}

      <div
        className="emoji-tabs"
        role="tablist"
        aria-label="Emoji categories"
        style={reactionMode || kindTab !== 'emoji' ? { display: 'none' } : undefined}
      >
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
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z" fill="currentColor" />
          </svg>
        </button>
      </div>

      <div className={`emoji-body ${reactionMode ? 'emoji-body-reaction' : ''}`}>
        {reactionMode ? (
          <div className="emoji-rail" role="tablist" aria-label="Emoji categories">
            <button
              type="button"
              role="tab"
              aria-selected={!searching && tab === 0}
              className={`emoji-rail-btn ${!searching && tab === 0 ? 'active' : ''}`}
              title="Frequently Used"
              onClick={() => {
                setQuery('');
                setTab(0);
              }}
            >
              <span aria-hidden="true">🕘</span>
            </button>
            {CATEGORY_ICONS.map((icon, idx) => (
              <button
                key={EMOJI_CATEGORIES[idx]}
                type="button"
                role="tab"
                aria-selected={!searching && tab === idx + 1}
                className={`emoji-rail-btn ${!searching && tab === idx + 1 ? 'active' : ''}`}
                title={EMOJI_CATEGORIES[idx]}
                onClick={() => {
                  setQuery('');
                  setTab(idx + 1);
                }}
              >
                <span aria-hidden="true">{icon}</span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={!searching && tab === 'custom'}
              className={`emoji-rail-btn ${!searching && tab === 'custom' ? 'active' : ''}`}
              title="Custom emoji"
              aria-label="Custom emoji"
              onClick={() => {
                setQuery('');
                setTab('custom');
              }}
            >
              <span aria-hidden="true">＋</span>
            </button>
          </div>
        ) : null}
        <div
          className="emoji-scroll"
          id="emoji-picker-panel"
          role={reactionMode ? undefined : 'tabpanel'}
          aria-labelledby={reactionMode ? undefined : `emoji-kind-tab-${kindTab}`}
        >
        {reactionMode ? (
          searching ? (
            reactionResults.length || customResults.length ? (
              <>
                {customResults.length ? (
                  <>
                    <div className="emoji-section-title">Custom emoji</div>
                    {customGrid(customResults)}
                  </>
                ) : null}
                {reactionResults.length ? (
                  <>
                    <div className="emoji-section-title">Search results</div>
                    {grid(reactionResults)}
                  </>
                ) : null}
              </>
            ) : (
              <div className="emoji-empty">No emoji matched “{query}”.</div>
            )
          ) : tab === 'custom' ? (
            customResults.length ? (
              <>
                <div className="emoji-section-title">Custom emoji</div>
                {customGrid(customResults)}
              </>
            ) : (
              <div className="emoji-empty">No custom emoji in this server yet.</div>
            )
          ) : (
            <>
              {tab === 0 ? (
                <>
                  <div className="emoji-section-title">Frequently Used</div>
                  {grid(reactionFrequent)}
                  {categories.map((cat) => (
                    <React.Fragment key={cat.name}>
                      <div className="emoji-section-title">{cat.name}</div>
                      {grid(cat.items)}
                    </React.Fragment>
                  ))}
                </>
              ) : (
                <>
                  <div className="emoji-section-title">{EMOJI_CATEGORIES[tab - 1]}</div>
                  {grid(results)}
                </>
              )}
            </>
          )
        ) : tab === 'stickers' ? (
          builtinStickers.length || stickers.length ? (
            <>
              {stickerGroups.map((group) => (
                <React.Fragment key={group.title}>
                  <div className="emoji-section-title">{group.title}</div>
                  <div className="sticker-grid">
                    {group.items.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="sticker-cell"
                        title={s.name}
                        aria-label={s.name}
                        data-sticker={s.name}
                        data-builtin={s.builtin ? '1' : undefined}
                        onClick={() => onPickSticker?.(s)}
                      >
                        <img src={mediaUrl(s.url)} alt={s.name} draggable="false" />
                        <span>{s.name}</span>
                      </button>
                    ))}
                  </div>
                </React.Fragment>
              ))}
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
                    const preview = (item && (item.previewUrl || item.url)) || '';
                    const sendUrl = (item && item.url) || '';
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
                          <GifThumb
                            previewUrl={item && item.previewUrl}
                            fallbackUrl={item && item.url}
                            title={item && item.title}
                          />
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
            {isCategory && tab === 0 ? (
              <>
                <div className="emoji-section-title">Frequently used</div>
                {grid(reactionFrequent)}
              </>
            ) : null}
            <div className="emoji-section-title">{EMOJI_CATEGORIES[tab]}</div>
            {grid(results)}
          </>
        )}
        </div>
      </div>

      <div className={`emoji-picker-foot ${reactionMode ? 'emoji-picker-foot-reaction' : ''}`}>
        {reactionMode ? (
          <span className="emoji-foot-preview">
            {reactionPreview ? (
              <>
                <span className="emoji-foot-char">{withSkin(reactionPreview, tone)}</span>
                <span className="emoji-foot-name">:{reactionPreview.n}:</span>
              </>
            ) : (
              <span className="emoji-foot-name">Pick a reaction</span>
            )}
          </span>
        ) : null}
        {reactionMode ? (
          <button
            type="button"
            className="emoji-foot-add"
            aria-label="Add custom emoji"
            title="Custom emoji"
            onClick={() => {
              setQuery('');
              setTab('custom');
            }}
          >
            ＋
          </button>
        ) : null}
        {tab === 'gif' ? (
          <a
            className="gif-attribution"
            href="https://klipy.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            Powered by KLIPY
          </a>
        ) : null}
      </div>
    </div>
  );
}
