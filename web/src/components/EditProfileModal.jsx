import React, { useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon } from '../icons.jsx';
import { mediaUrl } from '../api.js';
import {
  DISPLAY_NAME_STYLES,
  NAMEPLATES,
  PROFILE_EFFECTS,
  PROFILE_WIDGET_TYPES,
  MAX_PROFILE_WIDGETS,
  nameCosmeticClass,
  normalizeWidgets,
} from '../lib/cosmetics.js';

const BANNER_COLORS = [
  '#5865F2', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
  '#9B59B6', '#3BA55D', '#57F287', '#00A8FC', '#1E1F22',
];

const ACTIVITY_TYPES = [
  { id: 0, label: 'Playing' },
  { id: 1, label: 'Streaming' },
  { id: 2, label: 'Listening to' },
  { id: 3, label: 'Watching' },
  { id: 5, label: 'Competing in' },
];

function EditPreviewCard({ user, draft }) {
  const displayName = draft.displayName || user.displayName || user.username || 'Your Name';
  const accent = draft.accentColor || user.accentColor || '#5865F2';
  const previewUser = {
    ...user,
    displayName,
    nameplate: draft.nameplate || null,
    profileEffect: draft.profileEffect || null,
    displayNameStyle: draft.displayNameStyle || user.displayNameStyle || null,
  };
  const activity = draft.activity;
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
          @{user.username}
          {draft.pronouns ? <span className="epp-pronouns"> · {draft.pronouns}</span> : null}
        </div>
        {draft.profileEffect ? (
          <div className={`epm-effect-chip effect-${draft.profileEffect}`}>
            {PROFILE_EFFECTS.find((f) => f.id === draft.profileEffect)?.label || draft.profileEffect}
          </div>
        ) : null}
        {activity && activity.name ? (
          <div className="epp-status">
            <span>{ACTIVITY_TYPES.find((a) => a.id === Number(activity.type))?.label || 'Playing'}</span>
            <span>{activity.name}</span>
          </div>
        ) : null}
        <div className="epp-section">
          <div className="epp-section-title">About Me</div>
          <div className="epp-bio">
            {String(draft.bio || '').trim() ? (
              <span>{draft.bio}</span>
            ) : (
              <span className="settings-muted">Tell people a little about yourself.</span>
            )}
          </div>
        </div>
        {draft.profileWidgets && draft.profileWidgets.length ? (
          <div className="epp-section">
            <div className="epp-section-title">Profile Board</div>
            <div className="epm-preview-widgets">
              {draft.profileWidgets.map((w, i) => {
                const meta = PROFILE_WIDGET_TYPES.find((t) => t.type === w.type);
                return (
                  <div className="epm-preview-widget" key={`${w.type}-${i}`}>
                    <span className="epm-widget-kind">{meta ? meta.label : w.type}</span>
                    {w.type === 'text' ? <span className="epm-widget-text">{w.text || '…'}</span> : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className="epp-section">
          <div className="epp-section-title">Member Since</div>
          <div className="epp-meta">
            {user.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
          </div>
        </div>
      </div>
    </aside>
  );
}

export default function EditProfileModal({ user, onClose, onSave, onOpenFullSettings, toast }) {
  const initialActivity = user.activity || {};
  const [draft, setDraft] = useState({
    displayName: user.displayName || user.username || '',
    pronouns: user.pronouns || '',
    bio: user.bio || '',
    accentColor: user.accentColor || '#5865F2',
    nameplate: user.nameplate || '',
    profileEffect: user.profileEffect || '',
    displayNameStyle: user.displayNameStyle || '',
    profileWidgets: normalizeWidgets(user.profileWidgets),
  });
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

  // Prefill from the user whenever the modal opens for a different user object.
  useEffect(() => {
    const next = {
      displayName: user.displayName || user.username || '',
      pronouns: user.pronouns || '',
      bio: user.bio || '',
      accentColor: user.accentColor || '#5865F2',
      nameplate: user.nameplate || '',
      profileEffect: user.profileEffect || '',
      displayNameStyle: user.displayNameStyle || '',
      profileWidgets: normalizeWidgets(user.profileWidgets),
    };
    setDraft(next);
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

  const previewDraft = useMemo(
    () => ({ ...draft, activity: actName.trim() ? { type: Number(actType), name: actName.trim() } : null }),
    [draft, actType, actName]
  );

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
        profileEffect: draft.profileEffect || null,
        displayNameStyle: draft.displayNameStyle || null,
        profileWidgets: draft.profileWidgets,
        activity: actName.trim()
          ? {
              type: Number(actType),
              name: actName.trim(),
              details: (initialActivity.details && initialActivity.name === actName.trim() && initialActivity.type === Number(actType)) ? initialActivity.details : undefined,
              state: (initialActivity.state && initialActivity.name === actName.trim() && initialActivity.type === Number(actType)) ? initialActivity.state : undefined,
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
            <div className="epm-col epm-col-preview">
              <EditPreviewCard user={user} draft={previewDraft} />
              <button
                type="button"
                className="btn btn-ghost btn-small epm-full-settings"
                data-testid="edit-profile-full-settings"
                onClick={() => {
                  onClose?.();
                  onOpenFullSettings?.();
                }}
              >
                Open full settings
              </button>
            </div>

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
                <div className="epm-block-title">Nameplate</div>
                <div className="epm-chip-row" role="radiogroup" aria-label="Nameplate">
                  {NAMEPLATES.map((n) => (
                    <button
                      key={n.id || 'none'}
                      type="button"
                      role="radio"
                      aria-checked={draft.nameplate === n.id}
                      aria-label={`Nameplate: ${n.label}`}
                      data-testid={`epm-nameplate-${n.id || 'none'}`}
                      className={`epm-chip ${draft.nameplate === n.id ? 'active' : ''}`}
                      onClick={() => set({ nameplate: n.id })}
                    >
                      <span className={`cos-np-preview ${n.id ? `np np-${n.id}` : ''}`}>{draft.displayName || 'Name'}</span>
                      <span className="epm-chip-label">{n.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Profile Effect</div>
                <div className="epm-chip-row" role="radiogroup" aria-label="Profile Effect">
                  {PROFILE_EFFECTS.map((f) => (
                    <button
                      key={f.id || 'none'}
                      type="button"
                      role="radio"
                      aria-checked={draft.profileEffect === f.id}
                      aria-label={`Profile effect: ${f.label}`}
                      data-testid={`epm-effect-${f.id || 'none'}`}
                      className={`epm-chip epm-chip-effect ${draft.profileEffect === f.id ? 'active' : ''}`}
                      onClick={() => set({ profileEffect: f.id })}
                    >
                      <span className={`cos-effect-preview ${f.id ? `effect-${f.id}` : 'effect-none'}`} aria-hidden="true" />
                      <span className="epm-chip-label">{f.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="epm-block">
                <div className="epm-block-title">Banner Color</div>
                <div className="epm-swatch-row" role="radiogroup" aria-label="Banner Color">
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

              <div className="epm-block">
                <div className="epm-block-title">Display Name Style</div>
                <div className="epm-chip-row" role="radiogroup" aria-label="Display Name Style">
                  {DISPLAY_NAME_STYLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.displayNameStyle === s.id}
                      aria-label={`Display name style: ${s.label}`}
                      className={`epm-chip ${draft.displayNameStyle === s.id ? 'active' : ''}`}
                      onClick={() => set({ displayNameStyle: s.id })}
                    >
                      <span className={`cos-preview-name dns dns-${s.id}`}>{draft.displayName || 'Name'}</span>
                      <span className="epm-chip-label">{s.label}</span>
                    </button>
                  ))}
                </div>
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
                      <option key={t.id} value={t.id}>{t.label}</option>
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