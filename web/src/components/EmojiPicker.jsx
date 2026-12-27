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
import { CloseIcon, SearchIcon, SmileIcon } from '../icons.jsx';

const TONE_KEY = 'parallax_emoji_tone';

export default function EmojiPicker({ onPick, onClose }) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState(0);
  const [tone, setTone] = useState(() => {
    try {
      return Number(localStorage.getItem(TONE_KEY)) || 0;
    } catch {
      return 0;
    }
  });
  const [toneOpen, setToneOpen] = useState(false);
  const [recents, setRecents] = useState(() => loadRecents());
  const ref = useRef(null);

  const categories = useMemo(() => emojiCategories(), []);
  const results = useMemo(() => {
    if (query.trim()) return searchEmojis(query, 160);
    return categories[tab] ? categories[tab].items : [];
  }, [query, tab, categories]);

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
    try {
      localStorage.setItem(TONE_KEY, String(id));
    } catch {
      /* ignore */
    }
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
            aria-selected={tab === idx && !query}
            className={`emoji-tab ${tab === idx && !query ? 'active' : ''}`}
            title={EMOJI_CATEGORIES[idx]}
            onClick={() => {
              setQuery('');
              setTab(idx);
            }}
          >
            {icon}
          </button>
        ))}
      </div>

      <div className="emoji-scroll">
        {query.trim() ? (
          results.length ? (
            <>
              <div className="emoji-section-title">Search results</div>
              {grid(results)}
            </>
          ) : (
            <div className="emoji-empty">No emoji matched “{query}”.</div>
          )
        ) : (
          <>
            {tab === 0 && recents.length ? (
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
