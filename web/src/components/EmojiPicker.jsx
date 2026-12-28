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

export default function EmojiPicker({
  onPick,
  onPickSticker,
  onClose,
  customEmojis = [],
  stickers = [],
  initialTab = null,
  gifAvailable = false,
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState(() => {
    if (initialTab === 'stickers' || initialTab === 'gif' || initialTab === 'custom') return initialTab;
    return 0;
  });
  const [tone, setTone] = useState(() => Number(storageGet('emoji_tone')) || 0);
  const [toneOpen, setToneOpen] = useState(false);
  const [recents, setRecents] = useState(() => loadRecents());
  const ref = useRef(null);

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
            placeholder="Search emoji"
            aria-label="Search emoji"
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
          <div className="emoji-empty">
            {gifAvailable
              ? 'GIF search is loading…'
              : "GIF search isn't set up yet — this server has no GIF provider configured."}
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
        <span className="emoji-picker-hint">Type :name: in chat for quick emoji</span>
      </div>
    </div>
  );
}
