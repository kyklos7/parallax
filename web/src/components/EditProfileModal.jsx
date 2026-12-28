import React, { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon, PlusIcon, SearchIcon, TrashIcon } from '../icons.jsx';
import { mediaUrl } from '../api.js';
import {
  AVATAR_DECORATIONS,
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
  PROFILE_WIDGET_TYPES,
  MAX_PROFILE_WIDGETS,
  nameCosmeticClass,
  normalizeWidgets,
} from '../lib/cosmetics.js';

// Discord's 10-swatch Banner Color row (first row of the edit-profile rail).
const BANNER_COLORS = [
  '#1E1F22', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
  '#9B59B6', '#00A8FC', '#57F287', '#3BA55D', '#5865F2',
];

const ACTIVITY_TYPES = [
  { id: 0, label: 'Playing' },
  { id: 1, label: 'Streaming' },
  { id: 2, label: 'Listening to' },
  { id: 3, label: 'Watching' },
  { id: 5, label: 'Competing in' },
];

// A compact built-in game catalogue for the search dropdown (art tiles are
// gradient placeholders, matching how Parallax renders game art elsewhere).
const GAME_CATALOG = [
  { name: 'Minecraft', platforms: ['pc', 'console', 'mobile'], art: '#5b8731' },
  { name: 'Roblox', platforms: ['pc', 'console', 'mobile'], art: '#c0392b' },
  { name: 'Kerbal Space Program', platforms: ['pc'], art: '#3d4a63' },
  { name: 'Red Dead Redemption 2', platforms: ['pc', 'console'], art: '#a23a2e' },
  { name: 'Rust', platforms: ['pc', 'console'], art: '#9c4a2a' },
  { name: 'Phasmophobia', platforms: ['pc'], art: '#2c3a4a' },
  { name: 'Lethal Company', platforms: ['pc'], art: '#b03a3a' },
  { name: 'Detroit: Become Human', platforms: ['pc', 'console'], art: '#5f7fa0' },
  { name: 'Geometry Dash', platforms: ['pc', 'mobile'], art: '#e0a21a' },
  { name: 'Overwatch 2', platforms: ['pc', 'console'], art: '#d1702c' },
  { name: 'Valorant', platforms: ['pc'], art: '#c94a4a' },
  { name: 'Fortnite', platforms: ['pc', 'console', 'mobile'], art: '#5b6fd0' },
  { name: 'GTA V', platforms: ['pc', 'console'], art: '#3f7a4c' },
  { name: 'Terraria', platforms: ['pc', 'console', 'mobile'], art: '#4e8b3d' },
  { name: 'Among Us', platforms: ['pc', 'console', 'mobile'], art: '#b52f2f' },
  { name: 'Cyberpunk 2077', platforms: ['pc', 'console'], art: '#d8b400' },
  { name: 'Elden Ring', platforms: ['pc', 'console'], art: '#6b5a3a' },
  { name: 'Call of Duty: Black Ops II', platforms: ['pc', 'console'], art: '#2f2f2f' },
  { name: 'Epic Game Maker', platforms: ['pc', 'mobile'], art: '#3f5f8f' },
  { name: 'SpaceEngine', platforms: ['pc'], art: '#1f3a5a' },
  { name: 'Cat Evolution', platforms: ['pc', 'mobile'], art: '#e08a3c' },
  { name: 'Extreme Car Driving Simulator', platforms: ['pc', 'mobile'], art: '#8a8f96' },
  { name: 'EarthKart', platforms: ['pc', 'console', 'mobile'], art: '#4a7a5a' },
];

function PlatformIcons({ platforms = [] }) {
  return (
    <span className="epm-platforms" aria-label={`Platforms: ${platforms.join(', ')}`}>
      {platforms.includes('pc') ? <span title="PC">🖥</span> : null}
      {platforms.includes('console') ? <span title="Console">🎮</span> : null}
      {platforms.includes('mobile') ? <span title="Mobile">📱</span> : null}
    </span>
  );
}

function GameRow({ game, chips = [], onRemoveGame, expanded = false }) {
  return (
    <div className="epm-game-row">
      <span className="epm-game-art" style={{ background: game.art || '#3b4252' }}>
        {game.name.slice(0, 2).toUpperCase()}
      </span>
      <div className="epm-game-copy">
        <div className="epm-game-name">{game.name}</div>
        <div className="epm-game-chips">
          {(expanded ? chips : chips.slice(0, 2)).map((c) => (
            <span className="epm-game-chip" key={c}>
              {c} <span aria-hidden="true">×</span>
            </span>
          ))}
          <span className="epm-game-tag">+ Tags</span>
        </div>
      </div>
      {onRemoveGame ? (
        <button
          type="button"
          className="epm-game-remove"
          aria-label={`Remove ${game.name}`}
          onClick={() => onRemoveGame(game.name)}
        >
          <TrashIcon size={14} />
        </button>
      ) : null}
    </div>
  );
}

function GamePicker({ value, onChange, placeholder = 'Search' }) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAME_CATALOG.filter((g) => !q || g.name.toLowerCase().includes(q)).slice(0, 8);
  }, [query]);
  return (
    <div className="epm-game-picker">
      <div className="epm-game-search">
        <SearchIcon size={15} />
        <input
          aria-label="Search games"
          placeholder={placeholder}
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="epm-game-results" role="listbox" aria-label="Game search results">
        {results.map((g) => (
          <button
            type="button"
            key={g.name}
            role="option"
            aria-selected={value === g.name}
            className="epm-game-result"
            onClick={() => onChange(g.name)}
          >
            <span className="epm-game-art small" style={{ background: g.art }}>
              {g.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="epm-game-name">{g.name}</span>
            <PlatformIcons platforms={g.platforms} />
          </button>
        ))}
        {!results.length ? <div className="epm-game-empty">No games match that search.</div> : null}
      </div>
    </div>
  );
}

function EditPreviewCard({ user, draft, collection }) {
  const displayName = draft.displayName || user.displayName || user.username || 'Your Name';
  const accent = draft.accentColor || user.accentColor || '#5865F2';
  const previewUser = {
    ...user,
    displayName,
    nameplate: draft.nameplate || null,
    profileEffect: draft.profileEffect || null,
    displayNameStyle: draft.displayNameStyle || user.displayNameStyle || null,
  };
  return (
    <aside className="edit-profile-preview-card epm-preview-card" data-testid="edit-profile-preview-card" aria-label="Profile preview">
      <div
        className="epp-banner"
        style={
          user.banner
            ? { backgroundImage: `url(${mediaUrl(user.banner)})` }
            : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }
        }
      />
      <div className="epp-body">
        <div className="epp-avatar-row">
          <Avatar user={previewUser} size={80} status="online" />
        </div>
        <div className="epm-name-row">
          <span className={`epp-name ${nameCosmeticClass(previewUser)}`}>
            {draft.nameplate ? <span className="epm-nameplate-glow" aria-hidden="true" /> : null}
            {displayName}
          </span>
        </div>
        <div className="epp-username">
          {user.username}
          {draft.pronouns ? <span className="epp-pronouns"> • {draft.pronouns}</span> : null}
        </div>
        <div className="epp-section">
          <div className="epp-section-title">Bio</div>
          <div className="epp-bio">
            {String(draft.bio || '').trim() ? (
              <span>{draft.bio}</span>
            ) : (
              <span className="settings-muted">Tell people a little about yourself.</span>
            )}
          </div>
        </div>
        <div className="epp-section">
          <div className="epp-section-title">Member Since</div>
          <div className="epp-meta">
            {user.createdAt
              ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
              : '—'}
          </div>
        </div>
      </div>
    </aside>
  );
}

export default function EditProfileModal({ user, onClose, onSave, onOpenFullSettings, toast }) {
  const initialActivity = user.activity || {};
  const initialCollection = {
    favorite: (user.gameCollection && user.gameCollection.favorite) || '',
    liked: (user.gameCollection && user.gameCollection.liked) || [],
    wantToPlay: (user.gameCollection && user.gameCollection.wantToPlay) || [],
    rotation: (user.gameCollection && user.gameCollection.rotation) || [],
    ...(Array.isArray(user.games) ? {} : {}),
  };
  const [draft, setDraft] = useState({
    displayName: user.displayName || user.username || '',
    pronouns: user.pronouns || '',
    bio: user.bio || '',
    accentColor: user.accentColor || '#5865F2',
    nameplate: user.nameplate || '',
    avatarDecoration: user.avatarDecoration || '',
    profileEffect: user.profileEffect || '',
    displayNameStyle: user.displayNameStyle || '',
    profileWidgets: normalizeWidgets(user.profileWidgets),
  });
  const [collection, setCollection] = useState(initialCollection);
  const [picker, setPicker] = useState(null); // 'favorite' | 'liked' | 'wantToPlay' | 'rotation'
  const [rotationExpanded, setRotationExpanded] = useState(false);
  const [actType, setActType] = useState(initialActivity.type ?? 0);
  const [actName, setActName] = useState(initialActivity.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  useEffect(() => {
    const next = {
      displayName: user.displayName || user.username || '',
      pronouns: user.pronouns || '',
      bio: user.bio || '',
      accentColor: user.accentColor || '#5865F2',
      nameplate: user.nameplate || '',
      avatarDecoration: user.avatarDecoration || '',
      profileEffect: user.profileEffect || '',
      displayNameStyle: user.displayNameStyle || '',
      profileWidgets: normalizeWidgets(user.profileWidgets),
    };
    setDraft(next);
    setCollection({
      favorite: (user.gameCollection && user.gameCollection.favorite) || '',
      liked: (user.gameCollection && user.gameCollection.liked) || [],
      wantToPlay: (user.gameCollection && user.gameCollection.wantToPlay) || [],
      rotation: (user.gameCollection && user.gameCollection.rotation) || [],
    });
    const a = user.activity || {};
    setActType(a.type ?? 0);
    setActName(a.name || '');
  }, [user.id]);

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

  function addWidget(type) {
    setDraft((prev) => {
      if (prev.profileWidgets.length >= MAX_PROFILE_WIDGETS) {
        toast?.(`You can add up to ${MAX_PROFILE_WIDGETS} widgets`, 'error');
        return prev;
      }
      return { ...prev, profileWidgets: [...prev.profileWidgets, type === 'text' ? { type: 'text', text: '' } : { type }] };
    });
  }
  function removeWidget(index) {
    setDraft((prev) => ({ ...prev, profileWidgets: prev.profileWidgets.filter((_, i) => i !== index) }));
  }
  function updateWidgetText(index, text) {
    setDraft((prev) => ({
      ...prev,
      profileWidgets: prev.profileWidgets.map((w, i) => (i === index ? { ...w, text: text.slice(0, 200) } : w)),
    }));
  }

  function addGame(slot, name) {
    if (!name) return;
    const clean = name.trim().slice(0, 60);
    setCollection((prev) => {
      if (slot === 'favorite') return { ...prev, favorite: clean };
      const list = prev[slot] || [];
      if (list.includes(clean)) return prev;
      const max = slot === 'rotation' ? 5 : 20;
      return { ...prev, [slot]: [...list, clean].slice(0, max) };
    });
    setPicker(null);
  }
  function removeGame(slot, name) {
    if (slot === 'favorite') {
      setCollection((prev) => ({ ...prev, favorite: '' }));
      return;
    }
    setCollection((prev) => ({ ...prev, [slot]: (prev[slot] || []).filter((g) => g !== name) }));
  }

  const gameFor = (name) => GAME_CATALOG.find((g) => g.name === name) || { name, art: '#3b4252', platforms: ['pc'] };

  async function save(e) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSave?.({
        displayName: draft.displayName.trim(),
        pronouns: draft.pronouns.trim(),
        bio: draft.bio,
        accentColor: draft.accentColor,
        nameplate: draft.nameplate || null,
        avatarDecoration: draft.avatarDecoration || null,
        profileEffect: draft.profileEffect || null,
        displayNameStyle: draft.displayNameStyle || null,
        profileWidgets: draft.profileWidgets,
        gameCollection: collection,
        activity: actName.trim()
          ? {
              type: Number(actType),
              name: actName.trim(),
              details:
                initialActivity.details && initialActivity.name === actName.trim() && initialActivity.type === Number(actType)
                  ? initialActivity.details
                  : undefined,
              state:
                initialActivity.state && initialActivity.name === actName.trim() && initialActivity.type === Number(actType)
                  ? initialActivity.state
                  : undefined,
            }
          : null,
      });
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save your profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-overlay epm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="epm-modal" role="dialog" aria-modal="true" aria-label="Edit Profile" data-testid="edit-profile-dialog">
        <button className="modal-close" aria-label="Close" onClick={onClose} disabled={busy}>
          <CloseIcon size={18} />
        </button>
        <form className="epm-form" onSubmit={save}>
          <div className="epm-columns">
            {/* Left rail: Nameplate, Avatar & Decoration, Banner Color, Profile
                Effect & Frame, Display Name Style. */}
            <div className="epm-col epm-col-rail">
              <button type="button" className="epm-rail-head">
                <span>Main Profile</span>
                <span aria-hidden="true">›</span>
              </button>
              <div className="epm-rail-block">
                <div className="epm-rail-title">Nameplate</div>
                <div className="epm-rail-swatches">
                  {NAMEPLATES.map((n) => (
                    <button
                      key={n.id || 'none'}
                      type="button"
                      role="radio"
                      aria-checked={draft.nameplate === n.id}
                      aria-label={`Nameplate: ${n.label}`}
                      data-testid={`epm-nameplate-${n.id || 'none'}`}
                      className={`epm-rail-tile ${draft.nameplate === n.id ? 'active' : ''}`}
                      onClick={() => set({ nameplate: n.id })}
                    >
                      <span className={`cos-np-preview ${n.id ? `np np-${n.id}` : ''}`}>{draft.displayName || 'Name'}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="epm-rail-block">
                <div className="epm-rail-title">Avatar &amp; Decoration</div>
                <div className="epm-rail-swatches">
                  <div className="epm-rail-avatar">
                    <Avatar user={user} size={64} />
                  </div>
                  {AVATAR_DECORATIONS.filter((d) => d.id).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.avatarDecoration === d.id}
                      aria-label={`Avatar decoration: ${d.label}`}
                      className={`epm-rail-tile deco ${draft.avatarDecoration === d.id ? 'active' : ''}`}
                      onClick={() => set({ avatarDecoration: d.id })}
                    >
                      <span className={`epm-deco-preview deco-${d.id}`} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="epm-rail-block">
                <div className="epm-rail-title">Banner Color</div>
                <div className="epm-rail-swatches">
                  {BANNER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={String(draft.accentColor).toLowerCase() === c.toLowerCase()}
                      aria-label={`Banner color ${c}`}
                      className={`epm-swatch ${String(draft.accentColor).toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() => set({ accentColor: c })}
                    />
                  ))}
                </div>
              </div>
              <div className="epm-rail-block">
                <div className="epm-rail-title">Profile Effect &amp; Frame</div>
                <div className="epm-rail-swatches">
                  {PROFILE_EFFECTS.map((f) => (
                    <button
                      key={f.id || 'none'}
                      type="button"
                      role="radio"
                      aria-checked={draft.profileEffect === f.id}
                      aria-label={`Profile effect: ${f.label}`}
                      data-testid={`epm-effect-${f.id || 'none'}`}
                      className={`epm-rail-tile ${draft.profileEffect === f.id ? 'active' : ''}`}
                      onClick={() => set({ profileEffect: f.id })}
                    >
                      <span className={`cos-effect-preview ${f.id ? `effect-${f.id}` : 'effect-none'}`} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="epm-rail-block">
                <div className="epm-rail-title">Display Name Style</div>
                <div className="epm-rail-swatches">
                  {DISPLAY_NAME_STYLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.displayNameStyle === s.id}
                      aria-label={`Display name style: ${s.label}`}
                      className={`epm-rail-tile wide ${draft.displayNameStyle === s.id ? 'active' : ''}`}
                      onClick={() => set({ displayNameStyle: s.id })}
                    >
                      <span className={`cos-preview-name dns dns-${s.id}`}>{draft.displayName || 'Name'}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Middle column: live preview card */}
            <div className="epm-col epm-col-preview">
              <EditPreviewCard user={user} draft={draft} collection={collection} />
            </div>

            {/* Right column: identity fields + game collection widgets */}
            <div className="epm-col epm-col-blocks">
              <div className="epm-tabs" role="tablist" aria-label="Profile sections">
                <button type="button" role="tab" aria-selected="true" className="active">
                  Board
                </button>
                <button type="button" role="tab" aria-selected="false">
                  Activity
                </button>
                <button type="button" role="tab" aria-selected="false">
                  Wishlist
                </button>
              </div>

              <div className="epm-hero">
                <div className="epm-hero-title">Edit Profile</div>
                <div className="epm-hero-sub">Change how you appear across Parallax.</div>
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Display Name</div>
                <input
                  className="epm-input"
                  aria-label="Display Name"
                  value={draft.displayName}
                  maxLength={32}
                  onChange={(e) => set({ displayName: e.target.value })}
                />
              </div>

              <div className="epm-block">
                <div className="epm-block-title">About Me</div>
                <textarea
                  className="epm-textarea"
                  aria-label="About Me"
                  rows={3}
                  maxLength={300}
                  placeholder="Tell people a little about yourself."
                  value={draft.bio}
                  onChange={(e) => set({ bio: e.target.value })}
                />
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Pronouns</div>
                <input
                  className="epm-input"
                  aria-label="Pronouns"
                  value={draft.pronouns}
                  maxLength={40}
                  placeholder="e.g. He/Him"
                  onChange={(e) => set({ pronouns: e.target.value })}
                />
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Activity</div>
                <div className="epm-activity-row">
                  <select
                    className="epm-select"
                    aria-label="Activity type"
                    value={actType}
                    onChange={(e) => setActType(Number(e.target.value))}
                  >
                    {ACTIVITY_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <input
                    className="epm-input"
                    aria-label="Activity name"
                    placeholder="What are you up to?"
                    maxLength={64}
                    value={actName}
                    onChange={(e) => setActName(e.target.value)}
                  />
                </div>
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Profile Board</div>
                {draft.profileWidgets.length ? (
                  <div className="epm-widget-list">
                    {draft.profileWidgets.map((w, i) => {
                      const meta = PROFILE_WIDGET_TYPES.find((t) => t.type === w.type);
                      return (
                        <div className="epm-widget-row" key={`${w.type}-${i}`} data-testid={`epm-widget-${w.type}`}>
                          <span className="epm-widget-kind">{meta ? meta.label : w.type}</span>
                          {w.type === 'text' ? (
                            <input
                              className="epm-input"
                              aria-label="Widget text"
                              maxLength={200}
                              placeholder="Write a short note…"
                              value={w.text || ''}
                              onChange={(e) => updateWidgetText(i, e.target.value)}
                            />
                          ) : (
                            <span className="epm-widget-hint">{meta ? meta.hint : ''}</span>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-small"
                            aria-label={`Remove ${meta ? meta.label : w.type} widget`}
                            onClick={() => removeWidget(i)}
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="settings-muted">No widgets yet. Add one below.</p>
                )}
                <div className="epm-widget-add">
                  {PROFILE_WIDGET_TYPES.map((t) => (
                    <button
                      key={t.type}
                      type="button"
                      className="btn btn-ghost btn-small"
                      data-testid={`epm-add-widget-${t.type}`}
                      disabled={draft.profileWidgets.length >= MAX_PROFILE_WIDGETS}
                      onClick={() => addWidget(t.type)}
                    >
                      + {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lower half: game collection (Favorite Game, Games in Rotation,
                  Want to Play, Games I Like). */}
              <div className="epm-game-section" data-testid="epm-game-favorite">
                <div className="epm-game-head">
                  <div>
                    <div className="epm-game-title">Favorite Game</div>
                    <div className="epm-game-sub">Choose 1 game</div>
                  </div>
                </div>
                {collection.favorite ? (
                  <GameRow
                    game={gameFor(collection.favorite)}
                    chips={['Favorite']}
                    onRemoveGame={() => removeGame('favorite', collection.favorite)}
                  />
                ) : null}
                <button type="button" className="epm-game-add" onClick={() => setPicker('favorite')}>
                  <PlusIcon size={14} /> Add Game
                </button>
              </div>

              <div className="epm-game-section" data-testid="epm-game-rotation">
                <div className="epm-game-head">
                  <div>
                    <div className="epm-game-title">Games in Rotation</div>
                    <div className="epm-game-sub">Add up to 5 games</div>
                  </div>
                  <button type="button" className="epm-game-plus" aria-label="Add game in rotation" onClick={() => setPicker('rotation')}>
                    <PlusIcon size={14} />
                  </button>
                </div>
                {(collection.rotation || []).map((name) => (
                  <GameRow
                    key={name}
                    game={gameFor(name)}
                    chips={['Love it', 'Open to play', 'Casual']}
                    expanded={rotationExpanded}
                    onRemoveGame={() => removeGame('rotation', name)}
                  />
                ))}
                {collection.rotation && collection.rotation.length ? (
                  <button type="button" className="epm-game-showmore" onClick={() => setRotationExpanded((v) => !v)}>
                    {rotationExpanded ? 'Show less' : 'Show more'}
                  </button>
                ) : null}
              </div>

              <div className="epm-game-section" data-testid="epm-game-want">
                <div className="epm-game-head">
                  <div>
                    <div className="epm-game-title">Want to Play</div>
                    <div className="epm-game-sub">Add up to 20 games</div>
                  </div>
                  <button type="button" className="epm-game-plus" aria-label="Add want to play game" onClick={() => setPicker('wantToPlay')}>
                    <PlusIcon size={14} />
                  </button>
                </div>
                <div className="epm-game-grid">
                  {(collection.wantToPlay || []).map((name) => (
                    <div className="epm-game-card" key={name}>
                      <span className="epm-game-art tall" style={{ background: gameFor(name).art }}>
                        {name.slice(0, 2).toUpperCase()}
                      </span>
                      <button
                        type="button"
                        className="epm-game-card-remove"
                        aria-label={`Remove ${name}`}
                        onClick={() => removeGame('wantToPlay', name)}
                      >
                        <TrashIcon size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="epm-game-section" data-testid="epm-game-liked">
                <div className="epm-game-head">
                  <div>
                    <div className="epm-game-title">Games I Like</div>
                    <div className="epm-game-sub">Add up to 20 games</div>
                  </div>
                  <button type="button" className="epm-game-plus" aria-label="Add liked game" onClick={() => setPicker('liked')}>
                    <PlusIcon size={14} />
                  </button>
                </div>
                <div className="epm-game-grid">
                  {(collection.liked || []).map((name) => (
                    <div className="epm-game-card" key={name}>
                      <span className="epm-game-art tall" style={{ background: gameFor(name).art }}>
                        {name.slice(0, 2).toUpperCase()}
                      </span>
                      <button
                        type="button"
                        className="epm-game-card-remove"
                        aria-label={`Remove ${name}`}
                        onClick={() => removeGame('liked', name)}
                      >
                        <TrashIcon size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {error ? <div className="field-error">{error}</div> : null}
            </div>
          </div>
          <div className="epm-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" data-testid="epm-save" disabled={busy}>
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
        {picker ? (
          <div className="epm-picker-overlay" onMouseDown={(e) => e.target === e.currentTarget && setPicker(null)}>
            <div className="epm-picker-pop">
              <GamePicker
                value={
                  picker === 'favorite'
                    ? collection.favorite
                    : (collection[picker] || []).slice(-1)[0] || ''
                }
                onChange={(name) => addGame(picker, name)}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
