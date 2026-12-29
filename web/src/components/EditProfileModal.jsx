import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon } from '../icons.jsx';
import { mediaUrl, fetchMyBadges, fetchConnections } from '../api.js';
import {
  AVATAR_DECORATIONS,
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
  nameCosmeticClass,
} from '../lib/cosmetics.js';

// Discord's 10-swatch Banner Color row (first row of the edit-profile rail).
const BANNER_COLORS = [
  '#1E1F22', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
  '#9B59B6', '#00A8FC', '#57F287', '#3BA55D', '#5865F2',
];

function EditPreviewCard({ user, draft, badges = [], connections = [], onOpenFullSettings }) {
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
        {badges.length ? (
          <div className="epp-badges profile-badges" data-testid="epm-preview-badges">
            {badges.slice(0, 4).map((b) => (
              <span key={b.id || b.name} className="profile-badge" title={b.name}>
                <span className="profile-badge-icon">{b.icon || '🏅'}</span>
              </span>
            ))}
            {badges.length > 4 ? <span className="profile-badge profile-badge-more">+{badges.length - 4}</span> : null}
          </div>
        ) : null}
        <div className="epp-action-row">
          <button type="button" className="epp-message-btn" onClick={() => onOpenFullSettings?.()}>
            Message
          </button>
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
        {connections.length ? (
          <div className="epp-section">
            <div className="epp-section-title">Connections</div>
            <div className="epp-connections profile-connections">
              {connections.slice(0, 4).map((c) => (
                <span key={c.id || `${c.type}-${c.name}`} className="epp-connection">
                  <span className="epp-connection-glyph" aria-hidden="true">{(c.type || '?').slice(0, 2).toUpperCase()}</span>
                  <span className="epp-connection-name">{c.username || c.name || c.type}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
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

export default function EditProfileModal({ user, onClose, onSave, onOpenFullSettings }) {
  const [draft, setDraft] = useState({
    displayName: user.displayName || user.username || '',
    pronouns: user.pronouns || '',
    bio: user.bio || '',
    accentColor: user.accentColor || '#5865F2',
    nameplate: user.nameplate || '',
    avatarDecoration: user.avatarDecoration || '',
    profileEffect: user.profileEffect || '',
    displayNameStyle: user.displayNameStyle || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [badges, setBadges] = useState([]);
  const [connections, setConnections] = useState([]);

  useEffect(() => {
    let cancelled = false;
    fetchMyBadges()
      .then((rows) => {
        if (!cancelled) setBadges(Array.isArray(rows) ? rows : rows?.badges || []);
      })
      .catch(() => {});
    fetchConnections()
      .then((rows) => {
        if (!cancelled) setConnections(Array.isArray(rows) ? rows.filter((c) => c.visibility !== 0) : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user.id]);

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
    };
    setDraft(next);
  }, [user.id]);

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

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
              <button type="button" className="epm-rail-head" aria-expanded="true">
                <span>Main Profile</span>
                <span className="epm-rail-chevron" aria-hidden="true">⌄</span>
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
              <EditPreviewCard user={user} draft={draft} badges={badges} connections={connections} onOpenFullSettings={onOpenFullSettings} />
            </div>

            {/* Right column: identity fields */}
            <div className="epm-col epm-col-blocks">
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
      </div>
    </div>
  );
}
