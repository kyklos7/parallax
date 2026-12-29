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
  canManageNicknames = false,
  onClose,
  onSaved,
  toast,
}) {
  // Subject = the member this modal was opened for (self or another member).
  const subjectMember = member && member.user ? member : null;
  const subject = (subjectMember && subjectMember.user) || user;
  const isSelf = !!(subject && user && String(subject.id) === String(user.id));
  // Self: edit own per-server profile. Others: view; edit only with MANAGE_NICKNAMES.
  const canEdit = isSelf || !!canManageNicknames;
  const canEditCosmetics = isSelf;

  const [draft, setDraft] = useState({
    nickname: (subjectMember && subjectMember.nickname) || '',
    bio: '',
    avatar: null,
    banner: null,
    accentColor: subject.accentColor || '#5865F2',
    nameplate: subject.nameplate || '',
    avatarDecoration: subject.avatarDecoration || '',
    profileEffect: subject.profileEffect || '',
    displayNameStyle: subject.displayNameStyle || '',
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  // Once the user edits anything, a late profile fetch must not clobber their draft.
  const dirtyRef = React.useRef(false);

  useEffect(() => {
    let alive = true;
    const initial = (subjectMember && subjectMember.profile) || null;
    if (initial) {
      setDraft((prev) => ({
        ...prev,
        nickname: (subjectMember && subjectMember.nickname) || '',
        bio: initial.bio || '',
        avatar: initial.avatar || null,
        banner: initial.banner || null,
      }));
      setLoaded(true);
      return () => {
        alive = false;
      };
    }
    fetchGuildMemberProfile(guild.id, subject.id)
      .then((p) => {
        if (!alive) return;
        if (dirtyRef.current) {
          setLoaded(true);
          return;
        }
        setDraft((prev) => ({
          ...prev,
          nickname: (subjectMember && subjectMember.nickname) || '',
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
  }, [guild.id, subject.id, subjectMember]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const set = (patch) => {
    dirtyRef.current = true;
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const previewUser = useMemo(
    () => ({
      ...subject,
      avatar: draft.avatar || subject.avatar,
      displayName: draft.nickname.trim() || subject.displayName || subject.username || 'User',
      nameplate: (isSelf ? draft.nameplate : subject.nameplate) || null,
      profileEffect: (isSelf ? draft.profileEffect : subject.profileEffect) || null,
      displayNameStyle: (isSelf ? draft.displayNameStyle : subject.displayNameStyle) || null,
      avatarDecoration: (isSelf ? draft.avatarDecoration : subject.avatarDecoration) || null,
    }),
    [subject, draft, isSelf]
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
      if (!canEdit) {
        onClose?.();
        return;
      }
      const nick = draft.nickname.trim();
      const nextNick = nick || null;
      const currentNick = (subjectMember && subjectMember.nickname) || null;
      if (nextNick !== currentNick) {
        await patchMember(guild.id, subject.id, { nickname: nextNick });
      }
      await patchGuildMemberProfile(guild.id, subject.id, {
        avatar: draft.avatar || null,
        banner: draft.banner || null,
        bio: draft.bio,
      });
      // Cosmetics are account-level and only the viewer's own can be edited.
      if (canEditCosmetics) {
        const cosmeticPatch = {};
        if ((draft.nameplate || null) !== (subject.nameplate || null)) cosmeticPatch.nameplate = draft.nameplate || null;
        if ((draft.avatarDecoration || null) !== (subject.avatarDecoration || null)) {
          cosmeticPatch.avatarDecoration = draft.avatarDecoration || null;
        }
        if ((draft.profileEffect || null) !== (subject.profileEffect || null)) cosmeticPatch.profileEffect = draft.profileEffect || null;
        if ((draft.displayNameStyle || null) !== (subject.displayNameStyle || null)) {
          cosmeticPatch.displayNameStyle = draft.displayNameStyle || null;
        }
        if (Object.keys(cosmeticPatch).length) {
          const { updateProfile } = await import('../api.js');
          await updateProfile(cosmeticPatch);
        }
      }
      toast?.(isSelf ? 'Server profile saved' : 'Server profile saved', 'success');
      await onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save that server profile');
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
        aria-label={isSelf ? 'Edit Server Profile' : 'Server Profile'}
        data-testid="server-profile-dialog"
        data-subject={subject.id}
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
                    disabled={!canEditCosmetics}
                    onClick={() => set({ nameplate: n.id })}
                  >
                    <span className={`cos-np-preview ${n.id ? `np np-${n.id}` : ''}`}>
                      {draft.nickname.trim() || subject.displayName || 'Name'}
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
                    disabled={!canEditCosmetics}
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
                    disabled={!canEditCosmetics}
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
                    disabled={!canEditCosmetics}
                    onClick={() => set({ displayNameStyle: s.id })}
                  >
                    <span className={`cos-preview-name dns dns-${s.id}`}>
                      {draft.nickname.trim() || subject.displayName || 'Name'}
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
                    disabled={!canEditCosmetics}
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
                <div className="epp-username">{subject.username}</div>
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
                    {subjectMember && subjectMember.joinedAt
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
              <div className="epm-hero-title">{isSelf ? 'Edit Server Profile' : 'Server Profile'}</div>
              <div className="epm-hero-sub">
                {isSelf
                  ? `Customize how you appear in ${guild.name}. Other servers keep your global profile.`
                  : canEdit
                    ? `This is how ${subject.displayName || subject.username} appears in ${guild.name}. You can edit this member's server profile.`
                    : `This is how ${subject.displayName || subject.username} appears in ${guild.name}.`}
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Display Name</div>
              <input
                className="epm-input"
                aria-label="Server Display Name"
                maxLength={32}
                placeholder={subject.displayName || subject.username}
                value={draft.nickname}
                readOnly={!canEdit}
                disabled={!canEdit}
                onChange={(e) => set({ nickname: e.target.value })}
              />
              <div className="settings-row-hint">
                {isSelf ? 'Leave empty to use your global display name.' : 'Nickname for this member in ' + guild.name + '.'}
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Server Avatar</div>
              <div className="settings-upload-actions">
                <label className={`btn btn-ghost btn-small ${!canEdit ? 'btn-disabled' : ''}`} aria-disabled={!canEdit}>
                  {uploading === 'avatar' ? 'Uploading…' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label="Upload server avatar"
                    hidden
                    disabled={busy || !!uploading || !canEdit}
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      upload('avatar', f);
                    }}
                  />
                </label>
                {draft.avatar && canEdit ? (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => set({ avatar: null })}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
            <div className="epm-block">
              <div className="epm-block-title">Server Banner</div>
              <div className="settings-upload-actions">
                <label className={`btn btn-ghost btn-small ${!canEdit ? 'btn-disabled' : ''}`} aria-disabled={!canEdit}>
                  {uploading === 'banner' ? 'Uploading…' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label="Upload server banner"
                    hidden
                    disabled={busy || !!uploading || !canEdit}
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      upload('banner', f);
                    }}
                  />
                </label>
                {draft.banner && canEdit ? (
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
                readOnly={!canEdit}
                disabled={!canEdit}
                onChange={(e) => set({ bio: e.target.value })}
              />
            </div>
            {error ? <div className="field-error">{error}</div> : null}
          </div>

          <div className="epm-footer spm-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              {canEdit ? 'Cancel' : 'Close'}
            </button>
            {canEdit ? (
              <button
                type="submit"
                className="btn btn-primary"
                data-testid="spm-save"
                disabled={busy || !loaded || uploading}
              >
                {busy ? 'Saving…' : 'Save Changes'}
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}