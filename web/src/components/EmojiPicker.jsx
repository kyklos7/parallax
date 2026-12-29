import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_ICONS,
  EMOJI_CATEGORIES,
  emojiCategories,
  emojiItemForChar,
  loadRecents,
  saveRecent,
  searchEmojis,
} from '../lib/emoji.js';
import { CloseIcon, GIFIcon, SearchIcon, StickerIcon } from '../icons.jsx';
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

// GIF "packs" shown as the bottom strip of the GIF tab (Discord's pack row).
// KLIPY has no public pack listing here, so each pack is a saved search and
// its detail view is that search's result grid (row 31/32).
const GIF_PACKS = [
  { id: 'high-five', label: 'high five', query: 'high five' },
  { id: 'good-morning', label: 'good morning', query: 'good morning' },
  { id: 'youre-welcome', label: "you're welcome", query: "you're welcome" },
  { id: 'good-night', label: 'good night', query: 'good night' },
];

const GIF_FAV_KEY = 'parallax_gif_favorites';

function loadGifFavorites() {
  try {
    const raw = JSON.parse(localStorage.getItem(GIF_FAV_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((g) => g && (g.url || g.previewUrl)) : [];
  } catch {
    return [];
  }
}

function saveGifFavorites(list) {
  try {
    localStorage.setItem(GIF_FAV_KEY, JSON.stringify(list.slice(0, 60)));
  } catch {
    /* ignore quota / private mode */
  }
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
  const [gifPack, setGifPack] = useState(null); // active pack id or null
  const [gifFavorites, setGifFavorites] = useState(() => loadGifFavorites());
  const [gifFavoritesOpen, setGifFavoritesOpen] = useState(true);
  const [gifPackThumbs, setGifPackThumbs] = useState({});
  const gifReqRef = useRef(0);
  const gifPackObj = gifPack ? GIF_PACKS.find((p) => p.id === gifPack) || null : null;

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
    if (tab !== 'gif') setGifPack(null);
  }, [tab]);

  // Fill each pack tile with a preview GIF from that pack's search.
  useEffect(() => {
    if (tab !== 'gif' || !gifConfig) return undefined;
    let alive = true;
    (async () => {
      const next = {};
      for (const pk of GIF_PACKS) {
        try {
          const r = await searchGifs(pk.query, 1);
          const first = r.items && r.items[0];
          if (first) next[pk.id] = first.previewUrl || first.url || '';
        } catch {
          /* a missing thumb is fine */
        }
      }
      if (alive && Object.keys(next).length) setGifPackThumbs((prev) => ({ ...prev, ...next }));
    })();
    return () => {
      alive = false;
    };
  }, [tab, gifConfig]);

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
    const q = gifPackObj ? gifPackObj.query : query.trim();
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
  }, [tab, query, gifConfig, gifReload, gifPack]);

  async function loadMoreGifs() {
    if (!gifConfig || gifLoadingMore || !gifHasNext || gifStatus !== 'ready') return;
    const q = gifPackObj ? gifPackObj.query : query.trim();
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

  const isGifFav = (item) =>
    gifFavorites.some((f) => (f.id && item && f.id === item.id) || (!item?.id && f.slug && item && f.slug === item.slug));

  function toggleGifFavorite(item) {
    if (!item) return;
    setGifFavorites((prev) => {
      const key = item.id || item.slug || item.url;
      const exists = prev.some((f) => (f.id || f.slug || f.url) === key);
      const next = exists
        ? prev.filter((f) => (f.id || f.slug || f.url) !== key)
        : [
            {
              id: item.id || '',
              slug: item.slug || '',
              title: item.title || 'GIF',
              url: item.url || '',
              previewUrl: item.previewUrl || item.url || '',
              width: item.width || 0,
              height: item.height || 0,
            },
            ...prev,
          ];
      saveGifFavorites(next);
      return next;
    });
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
    // Tab 0 is always "Frequently Used"; the category tabs start at 1.
    return tab > 0 && categories[tab - 1] ? categories[tab - 1].items : [];
  }, [query, tab, categories, reactionMode]);

  const customResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (customEmojis || []).filter((e) => e && e.name && (!q || e.name.toLowerCase().includes(q)));
  }, [customEmojis, query]);

  // Built-in packs first (in their seeded order), then the server's own uploads.
  const stickerGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (s) => {
      if (!q) return true;
      const pack = String(s.pack || s.description || '');
      return `${s.name || ''} ${pack}`.toLowerCase().includes(q);
    };
    const groups = [];
    const byTitle = new Map();
    for (const s of (builtinStickers || []).filter(matches)) {
      const title = s.pack || s.description || 'Stickers';
      if (!byTitle.has(title)) {
        const group = { title, items: [], builtin: true };
        byTitle.set(title, group);
        groups.push(group);
      }
      byTitle.get(title).items.push(s);
    }
    const serverStickers = (stickers || []).filter(matches);
    if (serverStickers.length) groups.push({ title: 'Server Stickers', items: serverStickers, builtin: false });
    return groups;
  }, [builtinStickers, stickers, query]);

  const stickerCount = useMemo(
    () => stickerGroups.reduce((n, g) => n + g.items.length, 0),
    [stickerGroups]
  );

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

  function pick(item) {
    const char = item.e;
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
          {item.e}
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
            placeholder={
              tab === 'gif'
                ? 'Search KLIPY'
                : tab === 'stickers'
                  ? 'Search stickers'
                  : reactionMode
                    ? 'Find the perfect reaction'
                    : 'Search emoji'
            }
            aria-label={tab === 'gif' ? 'Search GIFs' : tab === 'stickers' ? 'Search stickers' : 'Search emoji'}
            autoFocus
          />
          {query ? (
            <button className="emoji-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              <CloseIcon size={14} />
            </button>
          ) : null}
        </div>
      </div>


      <div className={`emoji-body ${reactionMode ? 'emoji-body-reaction' : ''} ${kindTab === 'gif' || kindTab === 'stickers' ? 'emoji-body-media' : ''}`}>
        <div className="emoji-rail" role="tablist" aria-label="Picker categories">
          <button
            type="button"
            role="tab"
            aria-selected={!searching && tab === 0}
            className={`emoji-rail-btn emoji-rail-clock ${!searching && tab === 0 ? 'active' : ''}`}
            title="Frequently Used"
            aria-label="Frequently Used"
            onClick={() => {
              setQuery('');
              setTab(0);
            }}
          >
            <span aria-hidden="true">🕘</span>
          </button>
          {(kindTab === 'stickers'
            ? stickerGroups.map((g, i) => ({ key: g.title, label: g.title, icon: (g.items[0] && g.items[0].url) || null, kind: 'sticker-pack', idx: i }))
            : kindTab === 'gif'
              ? []
              : CATEGORY_ICONS.map((icon, idx) => ({ key: EMOJI_CATEGORIES[idx], label: EMOJI_CATEGORIES[idx], icon, idx }))
          ).map((entry) =>
            entry.kind === 'sticker-pack' ? (
              <button
                key={`${entry.key}-${entry.idx}`}
                type="button"
                role="tab"
                aria-selected={false}
                className="emoji-rail-btn emoji-rail-pack"
                title={entry.label}
                aria-label={entry.label}
                onClick={() => {
                  setQuery('');
                  const first = stickerGroups[entry.idx]?.items?.[0];
                  if (first) onPickSticker?.(first);
                }}
              >
                {entry.icon ? <img src={mediaUrl(entry.icon)} alt="" draggable="false" /> : <span>{entry.idx + 1}</span>}
              </button>
            ) : (
              <button
                key={entry.key}
                type="button"
                role="tab"
                aria-selected={!searching && tab === entry.idx + 1}
                className={`emoji-rail-btn ${!searching && tab === entry.idx + 1 ? 'active' : ''}`}
                title={entry.label}
                aria-label={entry.label}
                onClick={() => {
                  setQuery('');
                  setTab(entry.idx + 1);
                }}
              >
                <span aria-hidden="true">{entry.icon}</span>
              </button>
            )
          )}
          {kindTab === 'emoji' || reactionMode ? (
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
          ) : null}
        </div>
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
            stickerCount ? (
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
                        onMouseEnter={() => setHoverItem({ e: s.icon || '🙂', name: s.name, n: s.name, pack: group.title, url: s.url })}
                        onFocus={() => setHoverItem({ e: s.icon || '🙂', name: s.name, n: s.name, pack: group.title, url: s.url })}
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
              <div className="emoji-empty" data-testid="sticker-search-empty">
                No stickers matched “{query.trim()}”.
              </div>
            )
          ) : (
            <div className="emoji-empty">
              No stickers in your servers yet. Server admins can upload them in Server Settings → Expressions.
            </div>
          )
        ) : tab === 'gif' ? (
          <div className="gif-tab" data-testid="gif-tab">
            {gifPackObj ? (
              <div className="gif-pack-back-row" data-testid="gif-pack-back-row">
                <button
                  type="button"
                  className="gif-pack-back"
                  data-testid="gif-pack-back"
                  onClick={() => setGifPack(null)}
                >
                  <span aria-hidden="true">←</span> {gifPackObj.label}
                </button>
              </div>
            ) : !query.trim() ? (
              <div className="gif-favorites">
                <button
                  type="button"
                  className={`gif-strip-row gif-favorites-head ${gifFavoritesOpen ? 'open' : ''}`}
                  data-testid="gif-favorites-row"
                  aria-expanded={gifFavoritesOpen}
                  onClick={() => setGifFavoritesOpen((v) => !v)}
                >
                  <span className="gif-strip-star" aria-hidden="true">★</span>
                  <span className="gif-strip-label">Favorites</span>
                  <span className="gif-favorites-count" aria-hidden="true">
                    {gifFavorites.length ? gifFavorites.length : ''}
                  </span>
                  <span className="gif-strip-chevron" aria-hidden="true">{gifFavoritesOpen ? '▾' : '▸'}</span>
                </button>
                {gifFavoritesOpen ? (
                  gifFavorites.length ? (
                    <div className="gif-grid gif-favorites-grid" data-testid="gif-favorites-grid">
                      {gifFavorites.map((item, idx) => (
                        <div className="gif-cell-wrap" key={`${item.id || item.slug || idx}`}>
                          <button
                            type="button"
                            className="gif-cell"
                            title={item.title || 'GIF'}
                            aria-label={item.title || 'GIF'}
                            data-testid="gif-fav-item"
                            data-gif-slug={item.slug || ''}
                            onClick={(e) => handleGifClick(item, item.url, e.shiftKey)}
                          >
                            {item.previewUrl || item.url ? (
                              <GifThumb previewUrl={item.previewUrl} fallbackUrl={item.url} title={item.title} />
                            ) : (
                              <span className="gif-fallback">GIF</span>
                            )}
                          </button>
                          <span
                            role="button"
                            tabIndex={0}
                            className="gif-fav-star on"
                            aria-label={`Remove ${item.title || 'GIF'} from favorites`}
                            title="Remove from favorites"
                            data-testid="gif-fav-star"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleGifFavorite(item);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.stopPropagation();
                                toggleGifFavorite(item);
                              }
                            }}
                          >
                            ★
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="gif-favorites-panel" data-testid="gif-favorites-panel">
                      <span className="gif-favorites-empty">GIFs you favorite with ★ show up here.</span>
                    </div>
                  )
                ) : null}
              </div>
            ) : null}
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
                    const fav = isGifFav(item);
                    return (
                      <div className="gif-cell-wrap" key={`${(item && (item.id || item.slug)) || 'gif'}-${idx}`}>
                        <button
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
                        <span
                          role="button"
                          tabIndex={0}
                          className={`gif-fav-star ${fav ? 'on' : ''}`}
                          aria-label={fav ? `Remove ${(item && item.title) || 'GIF'} from favorites` : `Add ${(item && item.title) || 'GIF'} to favorites`}
                          aria-pressed={fav}
                          title={fav ? 'Remove from favorites' : 'Add to favorites'}
                          data-testid="gif-fav-star"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleGifFavorite(item);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleGifFavorite(item);
                            }
                          }}
                        >
                          {fav ? '★' : '☆'}
                        </span>
                      </div>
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
                {gifPackObj
                  ? `No GIFs in the ${gifPackObj.label} pack right now.`
                  : query.trim()
                    ? `No GIFs matched “${query.trim()}”.`
                    : 'No trending GIFs right now.'}
              </div>
            )}
            {!gifPackObj && !query.trim() ? (
              <div className="gif-pack-strip" data-testid="gif-packs" role="tablist" aria-label="GIF packs">
                {GIF_PACKS.map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    role="tab"
                    aria-selected={false}
                    className="gif-pack-tile"
                    data-testid={`gif-pack-${pk.id}`}
                    title={pk.label}
                    style={
                      gifPackThumbs[pk.id]
                        ? { backgroundImage: `url(${gifMediaUrl(gifPackThumbs[pk.id])})` }
                        : undefined
                    }
                    onClick={() => {
                      setGifPack(pk.id);
                      setGifFavoritesOpen(false);
                    }}
                  >
                    <span>{pk.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : tab === 'custom' ? (
          customResults.length ? (
            <>
              <div className="emoji-pack-head" data-testid="emoji-server-pack-head">
                <span className="emoji-pack-icon" aria-hidden="true">😀</span>
                <span className="emoji-pack-name">Server Emoji</span>
                <span className="emoji-pack-count">{customResults.length}</span>
              </div>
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
        ) : isCategory && tab === 0 ? (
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
        </div>
      </div>

      {kindTab === 'emoji' ? (
        <div className="emoji-unlock-bar" data-testid="emoji-unlock-bar">
          <span>Unlock every emoji because they&apos;re all free here</span>
          <span className="emoji-unlock-star" aria-hidden="true">☆</span>
        </div>
      ) : null}
      <div className={`emoji-picker-foot ${reactionMode ? 'emoji-picker-foot-reaction' : ''}`}>
        {reactionMode || kindTab === 'emoji' ? (
          <span className="emoji-foot-preview">
            {reactionPreview ? (
              <>
                <span className="emoji-foot-char">{reactionPreview.e}</span>
                <span className="emoji-foot-meta">
                  <span className="emoji-foot-name">:{reactionPreview.n}:</span>
                  <span className="emoji-foot-sub">
                    {reactionPreview.custom ? 'Custom emoji' : 'From Frequently Used'}
                  </span>
                </span>
              </>
            ) : (
              <span className="emoji-foot-name">Pick a reaction</span>
            )}
          </span>
        ) : null}
        {kindTab === 'stickers' && hoverItem ? (
          <span className="emoji-foot-preview sticker-foot-preview" data-testid="sticker-preview-card">
            {hoverItem.url ? (
              <img className="sticker-foot-thumb" src={mediaUrl(hoverItem.url)} alt="" draggable="false" />
            ) : (
              <span className="emoji-foot-char">{hoverItem.e || '🙂'}</span>
            )}
            <span className="emoji-foot-meta">
              <span className="emoji-foot-name">{hoverItem.name || hoverItem.n || 'Sticker'}</span>
              <span className="emoji-foot-sub">
                {hoverItem.pack ? `from ${hoverItem.pack}` : 'Sticker'}
              </span>
            </span>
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
