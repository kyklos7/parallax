import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, SearchIcon, VolumeIcon, PlusIcon, UploadIcon } from '../icons.jsx';
import { fetchSoundboard, mediaUrl, uploadSound } from '../api.js';

const DISCORD_SOUNDS = [
  { id: 'ds-quack', name: 'quack', emoji: '🦆' },
  { id: 'ds-airhorn', name: 'airhorn', emoji: '📢' },
  { id: 'ds-cricket', name: 'cricket', emoji: '🦗' },
  { id: 'ds-golf', name: 'golf clap', emoji: '👏' },
  { id: 'ds-sadhorn', name: 'sad horn', emoji: '🎺' },
  { id: 'ds-badum', name: 'ba dum tss', emoji: '🥁' },
];

function soundEmoji(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('horn')) return '📢';
  if (n.includes('dum') || n.includes('drum')) return '🥁';
  if (n.includes('quack')) return '🦆';
  if (n.includes('cricket')) return '🦗';
  if (n.includes('clap')) return '👏';
  if (n.includes('sad')) return '🎺';
  return '🔊';
}

function relativeAge(ts) {
  if (!ts) return '';
  const diff = Date.now() - Number(ts);
  if (diff < 60000) return 'just now';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function SoundboardModal({ guildId, channelId, sendGateway, onClose, toast, guildName = '', canManage = false, onAddSound }) {
  const [sounds, setSounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('parallax_sb_recent') || '[]');
    } catch {
      return [];
    }
  });
  const [rail, setRail] = useState('all');
  const [collections, setCollections] = useState(() => {
    try {
      return { frequently: true, server: true, discord: true, extras: true };
    } catch {
      return { frequently: true, server: true, discord: true, extras: true };
    }
  });
  const [adding, setAdding] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    fetchSoundboard(guildId)
      .then((list) => setSounds(Array.isArray(list) ? list : []))
      .catch(() => setSounds([]))
      .finally(() => setLoading(false));
  }, [guildId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function play(sound) {
    try {
      sendGateway({ type: 'SOUNDBOARD_SEND', data: { channelId, soundId: sound.id } });
      setRecent((prev) => {
        const next = [sound.id, ...prev.filter((x) => x !== sound.id)].slice(0, 12);
        try {
          localStorage.setItem('parallax_sb_recent', JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    } catch {
      toast?.('Could not play that sound');
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sounds;
    return sounds.filter((s) => String(s.name || '').toLowerCase().includes(q));
  }, [sounds, query]);

  const recentSounds = recent.map((id) => sounds.find((s) => s.id === id)).filter(Boolean);
  const freqList = recentSounds.length ? recentSounds.slice(0, 6) : filtered.slice(0, 6);
  const discordSounds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DISCORD_SOUNDS.filter((s) => !q || s.name.includes(q));
  }, [query]);

  function toggleCollection(key) {
    setCollections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="sb-overlay modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="sb-panel soundboard-modal" role="dialog" aria-modal="true" aria-label="Soundboard" data-testid="soundboard-picker">
        <div className="sb-rail" aria-label="Soundboard collections">
          <button
            type="button"
            className={`sb-rail-btn ${rail === 'all' ? 'active' : ''}`}
            title="All sounds"
            aria-label="All sounds"
            onClick={() => setRail('all')}
          >
            🎵
          </button>
          <button
            type="button"
            className={`sb-rail-btn ${rail === 'recent' ? 'active' : ''}`}
            title="Frequently used"
            aria-label="Frequently used"
            onClick={() => setRail('recent')}
          >
            🕘
          </button>
          <button
            type="button"
            className={`sb-rail-btn ${rail === 'discord' ? 'active' : ''}`}
            title="Discord sounds"
            aria-label="Discord sounds"
            onClick={() => setRail('discord')}
          >
            🎮
          </button>
        </div>

        <div className="sb-body">
          <div className="sb-search-row">
            <div className="sb-search">
              <SearchIcon size={15} />
              <input
                aria-label="Find the perfect sound"
                placeholder="Find the perfect sound"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
            </div>
            <span className="sb-sound-icon" aria-hidden="true">
              <VolumeIcon size={18} />
            </span>
          </div>

          <div className="sb-scroll">
            <div className="sb-banner">
              <div className="sb-banner-copy">
                <strong>Stream Deck</strong>
                <span>Soundboard sounds are free and unlimited. Play any sound in your voice channel.</span>
              </div>
              <button type="button" className="sb-banner-x" aria-label="Dismiss" onClick={() => setCollections((p) => ({ ...p, extras: false }))}>
                <CloseIcon size={14} />
              </button>
            </div>

            {rail === 'discord' ? (
              <div className="sb-section">
                <div className="sb-section-head">
                  <span>🎮 Discord Sounds</span>
                </div>
                <div className="sb-grid">
                  {discordSounds.map((s) => (
                    <button type="button" key={s.id} className="sb-btn soundboard-btn" onClick={() => toast?.('Discord built-in sounds are not available in Parallax')}>
                      <span className="sb-btn-emoji">{s.emoji}</span>
                      <span>{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="sb-section">
                  <button type="button" className="sb-section-head sb-section-toggle" onClick={() => toggleCollection('frequently')}>
                    <span>🕘 Frequently Used</span>
                    <span className={`sb-caret ${collections.frequently ? 'open' : ''}`}>⌄</span>
                  </button>
                  {collections.frequently ? (
                    <div className="sb-grid">
                      {freqList.length ? (
                        freqList.map((s) => (
                          <button type="button" key={s.id} className="sb-btn soundboard-btn" onClick={() => play(s)}>
                            <span className="sb-btn-emoji">{soundEmoji(s.name)}</span>
                            <span>{s.name}</span>
                          </button>
                        ))
                      ) : (
                        <div className="sb-empty">No sounds yet — add one below.</div>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="sb-section">
                  <button type="button" className="sb-section-head sb-section-toggle" onClick={() => toggleCollection('server')}>
                    <span className="sb-server-head">
                      <span className="sb-server-avatar">{(guildName || 'S').slice(0, 1).toUpperCase()}</span>
                      {guildName || 'This Server'}
                    </span>
                    <span className={`sb-caret ${collections.server ? 'open' : ''}`}>⌄</span>
                  </button>
                  {collections.server ? (
                    loading ? (
                      <div className="sb-empty">Loading sounds…</div>
                    ) : (
                      <div className="sb-grid">
                        {filtered.map((s) => (
                          <button type="button" key={s.id} className="sb-btn soundboard-btn" onClick={() => play(s)}>
                            <span className="sb-btn-emoji">{soundEmoji(s.name)}</span>
                            <span>{s.name}</span>
                          </button>
                        ))}
                        {canManage || onAddSound ? (
                          <button
                            type="button"
                            className="sb-btn sb-btn-add"
                            data-testid="soundboard-add"
                            onClick={() => (onAddSound ? onAddSound() : setAdding(true))}
                          >
                            <PlusIcon size={15} />
                            <span>Add Sound</span>
                          </button>
                        ) : null}
                      </div>
                    )
                  ) : null}
                  {!filtered.length && !loading ? (
                    <div className="sb-empty">
                      {sounds.length === 0 ? 'No soundboard sounds in this server yet.' : 'No sounds match your search.'}
                    </div>
                  ) : null}
                </div>

                <div className="sb-section">
                  <button type="button" className="sb-section-head sb-section-toggle" onClick={() => toggleCollection('discord')}>
                    <span>🎮 Discord Sounds</span>
                    <span className={`sb-caret ${collections.discord ? 'open' : ''}`}>⌄</span>
                  </button>
                  {collections.discord ? (
                    <div className="sb-grid">
                      {discordSounds.map((s) => (
                        <button type="button" key={s.id} className="sb-btn soundboard-btn" onClick={() => toast?.('Discord built-in sounds are not available in Parallax')}>
                          <span className="sb-btn-emoji">{s.emoji}</span>
                          <span>{s.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>

          <div className="sb-foot">
            <span>Sounds play for everyone in voice</span>
            <span className="sb-foot-meta">{sounds.length} server sound{sounds.length === 1 ? '' : 's'}</span>
          </div>
        </div>

        <button type="button" className="sb-close" aria-label="Close soundboard" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </div>
    </div>
  );
}
