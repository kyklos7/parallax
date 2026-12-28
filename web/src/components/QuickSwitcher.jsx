import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HashIcon, SearchIcon, VolumeIcon } from '../icons.jsx';
import { colorFor, textColorFor } from '../Avatar.jsx';

function flatten(guilds) {
  const items = [];
  for (const g of guilds || []) {
    const chs = (g.channels || []).filter((c) => c.type === 0 || c.type === 2);
    for (const c of chs) {
      items.push({
        key: `c:${c.id}`,
        kind: 'channel',
        type: c.type,
        id: c.id,
        name: c.name,
        guildId: g.id,
        guildName: g.name,
        color: colorFor(g.id),
        to: `/channels/${g.id}/${c.id}`,
      });
    }
    if (!chs.length) {
      items.push({
        key: `g:${g.id}`,
        kind: 'guild',
        id: g.id,
        name: g.name,
        guildId: g.id,
        guildName: g.name,
        color: colorFor(g.id),
        to: `/channels/${g.id}`,
      });
    }
  }
  return items;
}

export default function QuickSwitcher({ guilds, activeGuildId, onClose, onNavigate }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  const all = useMemo(() => flatten(guilds), [guilds]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^[#@]/, '');
    let list = all;
    if (q) {
      list = all
        .map((item) => {
          const name = item.name.toLowerCase();
          const guild = item.guildName.toLowerCase();
          let score = 0;
          if (name === q) score = 100;
          else if (name.startsWith(q)) score = 80;
          else if (name.includes(q)) score = 60;
          else if (guild.includes(q)) score = 25;
          if (item.kind === 'channel' && item.guildId === activeGuildId) score += 10;
          return { item, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
    } else {
      // No query: prefer the current server, then everything else.
      list = [...all].sort((a, b) => {
        const aa = a.guildId === activeGuildId ? 0 : 1;
        const bb = b.guildId === activeGuildId ? 0 : 1;
        return aa - bb;
      });
    }
    return list.slice(0, 14);
  }, [all, query, activeGuildId]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    const onDown = (e) => {
      if (e.target && e.target.closest && e.target.closest('.quick-switcher')) return;
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  function choose(item) {
    if (!item) return;
    onClose?.();
    onNavigate?.(item.to);
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[index]);
    }
  }

  useEffect(() => {
    const el = listRef.current && listRef.current.querySelector('.qs-item.active');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [index]);

  return (
    <div className="qs-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="quick-switcher" role="dialog" aria-modal="true" aria-label="Quick switcher">
        <div className="qs-head">
          <SearchIcon size={20} />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Where would you like to go?"
            aria-label="Where would you like to go?"
          />
          <span className="qs-esc">ESC</span>
        </div>
        <div className="qs-list" ref={listRef} role="listbox">
          {results.length === 0 ? (
            <div className="qs-empty">No channels matched “{query}”.</div>
          ) : (
            results.map((item, i) => (
              <button
                key={item.key}
                role="option"
                aria-selected={i === index}
                className={`qs-item ${i === index ? 'active' : ''}`}
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(item)}
              >
                <span
                  className="qs-icon"
                  style={item.kind === 'guild' ? { background: item.color, color: textColorFor(item.color) } : undefined}
                >
                  {item.kind === 'guild' ? (
                    (item.name || '?').slice(0, 2).toUpperCase()
                  ) : item.type === 2 ? (
                    <VolumeIcon size={18} />
                  ) : (
                    <HashIcon size={18} />
                  )}
                </span>
                <span className="qs-name">{item.name}</span>
                <span className="qs-guild">{item.guildName}</span>
              </button>
            ))
          )}
        </div>
        <div className="qs-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>Enter</kbd> jump
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
