import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import {
  AVATAR_DECORATIONS,
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
} from '../lib/cosmetics.js';
import {
  addMyBadge,
  adoptServerTag,
  fetchBadgeCatalog,
  fetchGuilds,
  fetchMyBadges,
  removeMyBadge,
  unadoptServerTag,
  updateProfile,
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

function ServerTagsSection({ toast }) {
  const [guilds, setGuilds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    fetchGuilds()
      .then((list) => setGuilds(Array.isArray(list) ? list : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const withTag = guilds.filter((g) => Array.isArray(g.tags) && g.tags[0]);

  async function toggle(guild, adopt) {
    if (busy) return;
    setBusy(guild.id);
    try {
      if (adopt) await adoptServerTag(guild.id);
      else await unadoptServerTag(guild.id);
      setGuilds((prev) => prev.map((g) => (g.id === guild.id ? { ...g, tagAdopted: adopt } : g)));
      toast?.(adopt ? `Server tag ${String(guild.tags[0]).toUpperCase()} adopted` : 'Server tag removed from your profile', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update your server tag');
    } finally {
      setBusy('');
    }
  }

  return (
    <div data-testid="server-tags-section">
      <div className="settings-subhead">Server Tags</div>
      <div className="sec-block">
        <p className="settings-muted">
          Server tags are opt-in. Adopt a tag to show it next to your name in that server&apos;s member list and in DMs
          with members of that server.
        </p>
        {loading ? <div className="settings-muted">Loading…</div> : null}
        {!loading && withTag.length === 0 ? (
          <div className="settings-muted">You are not in any server with a tag yet.</div>
        ) : null}
        <div className="server-tags-list">
          {withTag.map((g) => {
            const tag = String(g.tags[0]).toUpperCase().slice(0, 8);
            const adopted = !!g.tagAdopted;
            return (
              <div
                key={g.id}
                className={`server-tags-row ${adopted ? 'adopted' : ''}`}
                data-testid={`server-tag-row-${g.id}`}
                data-adopted={adopted ? 'true' : 'false'}
              >
                <span className="server-tags-name">{g.name}</span>
                <span className="server-tag">{tag}</span>
                <button
                  type="button"
                  className={`btn btn-small ${adopted ? 'btn-ghost' : 'btn-primary'} server-tags-toggle`}
                  data-testid={`server-tag-adopt-${g.id}`}
                  aria-pressed={adopted}
                  disabled={busy === g.id}
                  onClick={() => toggle(g, !adopted)}
                >
                  {adopted ? 'Unadopt' : 'Adopt Server Tag'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ProfilesSection({ user, toast, onRefreshUser }) {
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

  return (
    <div className="settings-section">
      <CosmeticsEditor user={user} onRefreshUser={onRefreshUser} toast={toast} />
      <ServerTagsSection toast={toast} />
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
    </div>
  );
}
