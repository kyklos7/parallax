import React, { useEffect, useMemo, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import { CloseIcon } from '../icons.jsx';
import {
  AVATAR_DECORATIONS,
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
  nameCosmeticClass,
} from '../lib/cosmetics.js';
import {
  fetchGuildMemberProfile,
  mediaUrl,
  patchGuildMemberProfile,
  patchMember,
  uploadImage,
} from '../api.js';

const BANNER_COLORS = [
  '#1E1F22', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
  '#9B59B6', '#00A8FC', '#57F287', '#3BA55D', '#5865F2',
];

/**
 * Server Profile modal (per-server member view). Discord surfaces this as the
 * "Edit Server Profile" modal from a member's profile popout in a server: a
 * left rail with the user's cosmetics for this server, a live preview card
 * using the server-specific avatar/banner/bio/nickname, and the Display Name
 * field. Nitro and game widgets from the reference are intentionally absent.
 */
export default function ServerProfileModal({
  user,
  guild,
  member,
  onClose,
  onSaved,
  toast,
}) {
  const [draft, setDraft] = useState({
    nickname: (member && member.nickname) || '',
    bio: '',
    avatar: null,
    banner: null,
    accentColor: user.accentColor || '#5865F2',
    nameplate: user.nameplate || '',
    avatarDecoration: user.avatarDecoration || '',
    profileEffect: user.profileEffect || '',
    displayNameStyle: user.displayNameStyle || '',
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchGuildMemberProfile(guild.id, user.id)
      .then((p) => {
        if (!alive) return;
        setDraft((prev) => ({
          ...prev,
          bio: (p && p.bio) || '',
          avatar: (p && p.avatar) || null,
          banner: (p && p.banner) || null,
        }));
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [guild.id, user.id]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

  const previewUser = useMemo(
    () => ({
      ...user,
      avatar: draft.avatar || user.avatar,
      displayName: draft.nickname.trim() || user.displayName || user.username || 'Your Name',
      nameplate: draft.nameplate || null,
      profileEffect: draft.profileEffect || null,
      displayNameStyle: draft.displayNameStyle || null,
      avatarDecoration: draft.avatarDecoration || null,
    }),
    [user, draft]
  );

  async function upload(kind, file) {
    if (!file || uploading || busy) return;
    setUploading(kind);
    try {
      const uploaded = await uploadImage(file);
      set({ [kind]: uploaded.url || uploaded.id });
      toast?.(`${kind === 'avatar' ? 'Server avatar' : 'Server banner'} uploaded — save to apply`, 'success');
    } catch (err) {
      toast?.(err.message || 'Could not upload that image');
    } finally {
      setUploading('');
    }
  }

  async function save(e) {
    e?.preventDefault?.();
    if (busy || !loaded) return;
    setBusy(true);
    setError('');
    try {
      const nick = draft.nickname.trim();
      const nextNick = nick || null;
      const currentNick = (member && member.nickname) || null;
      if (nextNick !== currentNick) {
        await patchMember(guild.id, user.id, { nickname: nextNick });
      }
      await patchGuildMemberProfile(guild.id, user.id, {
        avatar: draft.avatar || null,
        banner: draft.banner || null,
        bio: draft.bio,
      });
      // Cosmetics are account-level; save only the ones that changed here.
      const cosmeticPatch = {};
      if ((draft.nameplate || null) !== (user.nameplate || null)) cosmeticPatch.nameplate = draft.nameplate || null;
      if ((draft.avatarDecoration || null) !== (user.avatarDecoration || null)) {
        cosmeticPatch.avatarDecoration = draft.avatarDecoration || null;
      }
      if ((draft.profileEffect || null) !== (user.profileEffect || null)) cosmeticPatch.profileEffect = draft.profileEffect || null;
      if ((draft.displayNameStyle || null) !== (user.displayNameStyle || null)) {
        cosmeticPatch.displayNameStyle = draft.displayNameStyle || null;
      }
      if (Object.keys(cosmeticPatch).length) {
        const { updateProfile } = await import('../api.js');
        await updateProfile(cosmeticPatch);
      }
      toast?.('Server profile saved', 'success');
      await onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save your server profile');
    } finally {
      setBusy(false);
    }
  }

  const accent = draft.banner
    ? null
    : `linear-gradient(135deg, ${colorFor(guild.id)}, #5865f2)`;

  return (
    <div
      className="modal-overlay spm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        className="spm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Edit Server Profile"
        data-testid="server-profile-dialog"
      >
        <button className="modal-close" aria-label="Close" onClick={onClose} disabled={busy}>
          <CloseIcon size={18} />
        </button>
        <form className="spm-form" onSubmit={save}>
          {/* Left rail: the server-profile cosmetics (Nitro rail is N/A). */}
          <div className="spm-col spm-col-rail">
            <div className="spm-rail-head">
              <span className="spm-guild-name">{guild.name}</span>
              <span className="spm-rail-sub">Server Profile</span>
            </div>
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
                    className={`epm-rail-tile ${draft.nameplate === n.id ? 'active' : ''}`}
                    onClick={() => set({ nameplate: n.id })}
                  >
                    <span className={`cos-np-preview ${n.id ? `np np-${n.id}` : ''}`}>
                      {draft.nickname.trim() || user.displayName || 'Name'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="epm-rail-block">
              <div className="epm-rail-title">Avatar &amp; Decoration</div>
              <div className="epm-rail-swatches">
                <div className="epm-rail-avatar">
                  <Avatar user={previewUser} size={64} />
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
                    <span className={`cos-preview-name dns dns-${s.id}`}>
                      {draft.nickname.trim() || user.displayName || 'Name'}
                    </span>
                  </button>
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
                    className={`epm-rail-tile ${draft.profileEffect === f.id ? 'active' : ''}`}
                    onClick={() => set({ profileEffect: f.id })}
                  >
                    <span className={`cos-effect-preview ${f.id ? `effect-${f.id}` : 'effect-none'}`} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Middle: live server-profile preview using per-server avatar/banner/bio. */}
          <div className="spm-col spm-col-preview">
            <aside className="epm-preview-card spm-preview-card" data-testid="server-profile-preview-card">
              <div
                className="epp-banner"
                style={
                  draft.banner
                    ? { backgroundImage: `url(${mediaUrl(draft.banner)})` }
                    : { background: accent }
                }
              />
              <div className="epp-body">
                <div className="epp-avatar-row">
                  <Avatar user={previewUser} size={80} status="online" />
                </div>
                <div className="epm-name-row">
                  <span className={`epp-name ${nameCosmeticClass(previewUser)}`}>
                    {previewUser.displayName}
                  </span>
                </div>
                <div className="epp-username">{user.username}</div>
                <div className="epp-section">
                  <div className="epp-section-title">Bio</div>
                  <div className="epp-bio">
                    {String(draft.bio || '').trim() ? (
                      <span>{draft.bio}</span>
                    ) : (
                      <span className="settings-muted">Say something for this server.</span>
                    )}
                  </div>
                </div>
                <div className="epp-section">
                  <div className="epp-section-title">Member Since</div>
                  <div className="epp-meta">
                    {member && member.joinedAt
                      ? new Date(member.joinedAt).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })
                      : '—'}
                  </div>
                </div>
              </div>
            </aside>
          </div>

          {/* Right: server-profile fields. */}
          <div className="spm-col spm-col-fields">
            <div className="epm-hero">
              <div className="epm-hero-title">Edit Server Profile</div>
              <div className="epm-hero-sub">
                Customize how you appear in {guild.name}. Other servers keep your global profile.
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Display Name</div>
              <input
                className="epm-input"
                aria-label="Server Display Name"
                maxLength={32}
                placeholder={user.displayName || user.username}
                value={draft.nickname}
                onChange={(e) => set({ nickname: e.target.value })}
              />
              <div className="settings-row-hint">Leave empty to use your global display name.</div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Server Avatar</div>
              <div className="settings-upload-actions">
                <label className="btn btn-ghost btn-small">
                  {uploading === 'avatar' ? 'Uploading…' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label="Upload server avatar"
                    hidden
                    disabled={busy || !!uploading}
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      upload('avatar', f);
                    }}
                  />
                </label>
                {draft.avatar ? (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => set({ avatar: null })}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Server Banner</div>
              <div className="settings-upload-actions">
                <label className="btn btn-ghost btn-small">
                  {uploading === 'banner' ? 'Uploading…' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label="Upload server banner"
                    hidden
                    disabled={busy || !!uploading}
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      upload('banner', f);
                    }}
                  />
                </label>
                {draft.banner ? (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => set({ banner: null })}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Server Bio</div>
              <textarea
                className="epm-textarea"
                aria-label="Server Bio"
                rows={3}
                maxLength={190}
                placeholder="Say something for this server"
                value={draft.bio}
                onChange={(e) => set({ bio: e.target.value })}
              />
            </div>
            {error ? <div className="field-error">{error}</div> : null}
          </div>

          <div className="epm-footer spm-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              data-testid="spm-save"
              disabled={busy || !loaded || uploading}
            >
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}