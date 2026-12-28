import React, { useEffect, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import {
  AVATAR_DECORATIONS,
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
} from '../lib/cosmetics.js';
import {
  addMyBadge,
  fetchBadgeCatalog,
  fetchGuildMemberProfile,
  fetchMyBadges,
  mediaUrl,
  patchGuildMemberProfile,
  removeMyBadge,
  updateProfile,
  uploadImage,
} from '../api.js';

function CosmeticsEditor({ user, onRefreshUser, toast }) {
  const [busy, setBusy] = useState('');
  const [style, setStyle] = useState(user.displayNameStyle || null);
  const [decoration, setDecoration] = useState(user.avatarDecoration || '');
  const [nameplate, setNameplate] = useState(user.nameplate || '');
  const [effect, setEffect] = useState(user.profileEffect || '');
  const name = user.displayName || user.username || 'Your Name';

  useEffect(() => {
    setStyle(user.displayNameStyle || null);
    setDecoration(user.avatarDecoration || '');
    setNameplate(user.nameplate || '');
    setEffect(user.profileEffect || '');
  }, [user.displayNameStyle, user.avatarDecoration, user.nameplate, user.profileEffect]);

  async function save(field, value) {
    setBusy(field);
    try {
      await updateProfile({ [field]: value === '' || value === null ? null : value });
      await onRefreshUser?.();
      toast?.('Profile cosmetics updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not save that cosmetic');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="cosmetics-editor" data-testid="cosmetics-editor">
      <div className="settings-subhead">Display Name Style</div>
      <div className="sec-block">
        <p className="settings-muted">Changes how your name looks in messages, member lists and profiles.</p>
        <div className="cos-style-grid">
          {DISPLAY_NAME_STYLES.map((s) => {
            const active = style === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`cos-option ${active ? 'active' : ''}`}
                aria-pressed={active}
                data-testid={`dns-option-${s.id}`}
                title={s.hint}
                onClick={() => {
                  setStyle(s.id);
                  save('displayNameStyle', s.id);
                }}
              >
                <span className={`cos-preview-name dns dns-${s.id}`}>{name}</span>
                <span className="cos-option-label">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Avatar Decoration</div>
      <div className="sec-block">
        <p className="settings-muted">Adds a ring or charm around your avatar everywhere it appears.</p>
        <div className="cos-swatch-grid">
          {AVATAR_DECORATIONS.map((d) => {
            const active = decoration === d.id;
            return (
              <button
                key={d.id || 'none'}
                type="button"
                className={`cos-swatch ${active ? 'active' : ''}`}
                aria-pressed={active}
                aria-label={`Avatar decoration: ${d.label}`}
                data-testid={`deco-option-${d.id || 'none'}`}
                onClick={() => {
                  setDecoration(d.id);
                  save('avatarDecoration', d.id || null);
                }}
              >
                <Avatar user={{ ...user, avatarDecoration: d.id || null }} size={40} />
                <span className="cos-option-label">{d.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Nameplate</div>
      <div className="sec-block">
        <p className="settings-muted">A background plate that sits behind your name.</p>
        <div className="cos-swatch-grid nameplate-grid">
          {NAMEPLATES.map((n) => {
            const active = nameplate === n.id;
            return (
              <button
                key={n.id || 'none'}
                type="button"
                className={`cos-swatch cos-np-swatch ${active ? 'active' : ''}`}
                aria-pressed={active}
                aria-label={`Nameplate: ${n.label}`}
                data-testid={`np-option-${n.id || 'none'}`}
                onClick={() => {
                  setNameplate(n.id);
                  save('nameplate', n.id || null);
                }}
              >
                <span className={`cos-np-preview ${n.id ? `np np-${n.id}` : ''}`}>{name}</span>
                <span className="cos-option-label">{n.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Profile Effect</div>
      <div className="sec-block">
        <p className="settings-muted">An animated effect that plays when someone opens your profile.</p>
        <div className="cos-swatch-grid nameplate-grid">
          {PROFILE_EFFECTS.map((f) => {
            const active = effect === f.id;
            return (
              <button
                key={f.id || 'none'}
                type="button"
                className={`cos-swatch cos-effect-swatch ${active ? 'active' : ''}`}
                aria-pressed={active}
                aria-label={`Profile effect: ${f.label}`}
                data-testid={`effect-option-${f.id || 'none'}`}
                onClick={() => {
                  setEffect(f.id);
                  save('profileEffect', f.id || null);
                }}
              >
                <span className={`cos-effect-preview ${f.id ? `effect-${f.id}` : 'effect-none'}`} aria-hidden="true" />
                <span className="cos-option-label">{f.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ProfilesSection({ user, guilds = [], toast, onRefreshUser }) {
  // --- badges ---------------------------------------------------------
  const [catalog, setCatalog] = useState([]);
  const [mine, setMine] = useState([]);
  const [badgeBusy, setBadgeBusy] = useState('');
  useEffect(() => {
    fetchBadgeCatalog()
      .then((list) => setCatalog(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchMyBadges()
      .then((list) => setMine((Array.isArray(list) ? list : []).map((b) => b.id)))
      .catch(() => {});
  }, []);

  async function toggleBadge(id) {
    if (badgeBusy) return;
    setBadgeBusy(id);
    try {
      if (mine.includes(id)) {
        await removeMyBadge(id);
        setMine((prev) => prev.filter((x) => x !== id));
      } else {
        await addMyBadge(id);
        setMine((prev) => [...prev, id]);
      }
      await onRefreshUser?.();
    } catch (err) {
      toast?.(err.message || 'Could not update your badges');
    } finally {
      setBadgeBusy('');
    }
  }

  // --- per-server profile ---------------------------------------------
  const [guildId, setGuildId] = useState(() => (guilds[0] && guilds[0].id) || '');
  const [sp, setSp] = useState({ avatar: null, banner: null, bio: '' });
  const [spBusy, setSpBusy] = useState(false);
  const [spLoaded, setSpLoaded] = useState(false);

  useEffect(() => {
    if (!guildId) return undefined;
    let alive = true;
    setSpLoaded(false);
    fetchGuildMemberProfile(guildId, user.id)
      .then((p) => {
        if (!alive) return;
        setSp({ avatar: (p && p.avatar) || null, banner: (p && p.banner) || null, bio: (p && p.bio) || '' });
        setSpLoaded(true);
      })
      .catch(() => {
        if (alive) setSpLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [guildId, user.id]);

  async function uploadSpImage(kind, file) {
    if (!file || spBusy) return;
    setSpBusy(true);
    try {
      const uploaded = await uploadImage(file);
      setSp((prev) => ({ ...prev, [kind]: uploaded.url || uploaded.id }));
      toast?.(`${kind === 'avatar' ? 'Server avatar' : 'Server banner'} uploaded — save to apply`, 'success');
    } catch (err) {
      toast?.(err.message || 'Could not upload that image');
    } finally {
      setSpBusy(false);
    }
  }

  async function saveServerProfile(e) {
    e.preventDefault();
    if (!guildId || spBusy) return;
    setSpBusy(true);
    try {
      const saved = await patchGuildMemberProfile(guildId, user.id, {
        avatar: sp.avatar || null,
        banner: sp.banner || null,
        bio: sp.bio || '',
      });
      setSp({ avatar: (saved && saved.avatar) || null, banner: (saved && saved.banner) || null, bio: (saved && saved.bio) || '' });
      toast?.('Server profile saved', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not save your server profile');
    } finally {
      setSpBusy(false);
    }
  }

  const currentGuild = guilds.find((g) => g.id === guildId);

  return (
    <div className="settings-section">
      <CosmeticsEditor user={user} onRefreshUser={onRefreshUser} toast={toast} />
      <div className="settings-subhead">Badges</div>
      <div className="sec-block">
        <p className="settings-muted">
          Pick the badges to show on your profile. {mine.length} selected.
        </p>
        <div className="badge-grid">
          {catalog.map((b) => {
            const active = mine.includes(b.id);
            return (
              <button
                type="button"
                key={b.id}
                className={`badge-card ${active ? 'active' : ''}`}
                aria-pressed={active}
                disabled={badgeBusy === b.id}
                onClick={() => toggleBadge(b.id)}
                title={b.description}
              >
                <span className="badge-card-icon">{b.icon || '🏅'}</span>
                <span className="badge-card-copy">
                  <span className="badge-card-name">{b.name}</span>
                  <span className="badge-card-desc">{b.description}</span>
                </span>
                <span className={`badge-card-check ${active ? 'on' : ''}`}>{active ? '✓' : '+'}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Server Profiles</div>
      <div className="sec-block">
        <p className="settings-muted">
          Give one server its own avatar, banner and bio. Other servers keep your global profile.
        </p>
        {guilds.length === 0 ? (
          <p className="settings-muted">Join a server to set up a per-server profile.</p>
        ) : (
          <form onSubmit={saveServerProfile}>
            <div className="field">
              <label htmlFor="sp-guild">SERVER</label>
              <select id="sp-guild" value={guildId} onChange={(e) => setGuildId(e.target.value)}>
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            {currentGuild ? (
              <div className="sp-preview">
                <div
                  className="sp-preview-banner"
                  style={
                    sp.banner
                      ? { backgroundImage: `url(${mediaUrl(sp.banner)})` }
                      : { background: `linear-gradient(135deg, ${colorFor(currentGuild.id)}, #5865f2)` }
                  }
                />
                <div className="sp-preview-body">
                  <Avatar
                    user={{ id: user.id, displayName: user.displayName || user.username, avatar: sp.avatar || user.avatar }}
                    size={64}
                  />
                  <div>
                    <div className="sp-preview-name">{currentGuild.name}</div>
                    <div className="settings-muted">
                      {sp.bio ? sp.bio.slice(0, 90) : 'No server bio yet.'}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
            <div className="settings-upload-grid">
              <div className="settings-upload-card">
                <div className="settings-upload-label">SERVER AVATAR</div>
                <div className="settings-upload-actions">
                  <label className="btn btn-ghost btn-small">
                    Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      aria-label="Upload server avatar"
                      hidden
                      disabled={spBusy || !spLoaded}
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = '';
                        uploadSpImage('avatar', f);
                      }}
                    />
                  </label>
                  {sp.avatar ? (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setSp((p) => ({ ...p, avatar: null }))}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="settings-upload-card">
                <div className="settings-upload-label">SERVER BANNER</div>
                <div className="settings-upload-actions">
                  <label className="btn btn-ghost btn-small">
                    Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      aria-label="Upload server banner"
                      hidden
                      disabled={spBusy || !spLoaded}
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = '';
                        uploadSpImage('banner', f);
                      }}
                    />
                  </label>
                  {sp.banner ? (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setSp((p) => ({ ...p, banner: null }))}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="field">
              <label htmlFor="sp-bio">SERVER BIO</label>
              <textarea
                id="sp-bio"
                rows={3}
                maxLength={190}
                value={sp.bio}
                onChange={(e) => setSp((p) => ({ ...p, bio: e.target.value }))}
                placeholder="Say something for this server"
              />
            </div>
            <button type="submit" className="btn btn-primary btn-small" disabled={spBusy || !guildId}>
              {spBusy ? 'Saving…' : 'Save Server Profile'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
