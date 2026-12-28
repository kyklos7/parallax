import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { ShieldIcon } from '../voice/voice-ui.jsx';
import {
  BellIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CrownIcon,
  EditIcon,
  GearIcon,
  GiftIcon,
  LinkIcon,
  MembersIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
  SmileIcon,
  Spinner,
  StickerIcon,
  TrashIcon,
  VolumeIcon,
} from '../icons.jsx';
import {
  addBoost,
  banMember,
  createGuildInvite,
  createRole,
  createTemplate,
  deleteGuild,
  deleteGuildEmoji,
  deleteGuildSticker,
  deleteInvite,
  deleteRole,
  deleteSound,
  deleteTemplate,
  fetchAuditLogs,
  fetchBans,
  fetchBoosts,
  fetchBuiltinStickers,
  fetchGuildEmojis,
  fetchGuildInvites,
  fetchGuildTheme,
  fetchGuildStickers,
  fetchInsights,
  fetchMembers,
  fetchOnboarding,
  fetchRoles,
  fetchSoundboard,
  fetchTemplates,
  kickMember,
  mediaUrl,
  patchGuild,
  patchMember,
  patchOnboarding,
  patchRole,
  removeBoost,
  transferOwnership,
  unbanMember,
  uploadGuildEmoji,
  uploadGuildSticker,
  uploadImage,
  uploadSound,
  updateGuildTheme,
} from '../api.js';
import RoleIcon, { roleIconKind } from '../RoleIcon.jsx';
import { storageGet, storageSet } from '../lib/storage.js';
import AutoModTab from './AutoModTab.jsx';
import IntegrationsTab from './IntegrationsTab.jsx';
import {
  AUDIT_ACTIONS,
  PERMISSION_GROUPS,
  auditActionLabel,
  hasPerm,
  memberPermissions,
  permColor,
  setPerm,
} from '../lib/constants.js';

// Discord's Server Profile trait chip row suggestions (server personality).
const TRAIT_SUGGESTIONS = [
  'chill', 'competitive', 'creative', 'cozy', 'friendly', 'gaming',
  'helpful', 'lgbtqia+', 'music', 'roleplay', 'study', 'tech',
  'wholesome', 'art', 'anime', 'memes', 'sports', 'movies',
];

const ROLE_COLORS = [
  '#1ABC9C', '#2ECC71', '#3498DB', '#9B59B6', '#E91E63', '#F1C40F',
  '#E67E22', '#E74C3C', '#95A5A6', '#607D8B', '#11806A', '#206694',
];
const TIMEOUT_OPTIONS = [
  { label: '60 seconds', ms: 60000 },
  { label: '5 minutes', ms: 300000 },
  { label: '10 minutes', ms: 600000 },
  { label: '1 hour', ms: 3600000 },
  { label: '1 day', ms: 86400000 },
  { label: '1 week', ms: 604800000 },
];

function fmtDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function useAsync(loader, deps) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const reload = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: '' }));
    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (!cancelled) setState({ loading: false, error: '', data });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: err.message || 'Could not load', data: null });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => reload(), [reload]);
  return [state, reload];
}

function Toggle({ checked, onChange, disabled, label }) {
  return (
    <label className={`gs-toggle ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={!!checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="gs-switch">
        <span />
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function OverviewTab({ guild, myPerms, onGuildSaved, toast, reloadGuild, mode = 'all', onOpenSection, onDeleteOrLeave }) {
  const canManage = hasPerm(myPerms, 5);
  const canInsights = hasPerm(myPerms, 19);
  // Discord keeps the Overview to Server Profile fields only; tags, discovery,
  // vanity, safety and theme live in their own tabs.
  const showProfile = mode === 'all' || mode === 'profile';
  const showDiscovery = mode === 'discovery';
  const showBoosts = mode === 'boosts';
  const showTags = mode === 'tags';
  const showVanity = mode === 'vanity';
  const showSafety = mode === 'safety';
  const showTheme = mode === 'profile';
  const [name, setName] = useState(guild.name || '');
  const [description, setDescription] = useState(guild.description || '');
  const [tags, setTags] = useState((guild.tags || []).join(', '));
  const [traits, setTraits] = useState(() => (Array.isArray(guild.tags) ? guild.tags.slice(0, 5) : []));
  const [traitDraft, setTraitDraft] = useState('');
  const [traitPickerOpen, setTraitPickerOpen] = useState(false);
  const [games, setGames] = useState(() => (Array.isArray(guild.games) ? guild.games.slice(0, 8) : []));
  const [gameDraft, setGameDraft] = useState('');
  const [category, setCategory] = useState(guild.category || '');
  const [vanity, setVanity] = useState(guild.vanityCode || '');
  const [discoverable, setDiscoverable] = useState(!!guild.discoverable);
  const [verificationLevel, setVerificationLevel] = useState(guild.verificationLevel ?? 0);
  const [explicitContentFilter, setExplicitContentFilter] = useState(guild.explicitContentFilter ?? 0);
  const [mfaModeration, setMfaModeration] = useState(!!guild.mfaModeration);
  const [showMembersPref, setShowMembersPref] = useState(!!guild.showMembersChannelList);
  const [pruneAdminsPref, setPruneAdminsPref] = useState(!!guild.restrictPruneAdmins);
  const [activityAlertsPref, setActivityAlertsPref] = useState(guild.activityAlerts !== false);
  const [alertChannelId, setAlertChannelId] = useState(guild.automodAlertChannelId || '');
  const [voiceRegion, setVoiceRegion] = useState(guild.voiceRegion || 'auto');
  const [banner, setBanner] = useState(guild.banner || null);
  const [splash, setSplash] = useState(guild.splash || null);
  const [accent, setAccent] = useState('#5865F2');
  const [gradient, setGradient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(guild.name || '');
    setDescription(guild.description || '');
    setTags((guild.tags || []).join(', '));
    setTraits(Array.isArray(guild.tags) ? guild.tags.slice(0, 5) : []);
    setGames(Array.isArray(guild.games) ? guild.games.slice(0, 8) : []);
    setCategory(guild.category || '');
    setVanity(guild.vanityCode || '');
    setDiscoverable(!!guild.discoverable);
    setVerificationLevel(guild.verificationLevel ?? 0);
    setExplicitContentFilter(guild.explicitContentFilter ?? 0);
    setMfaModeration(!!guild.mfaModeration);
    setShowMembersPref(!!guild.showMembersChannelList);
    setPruneAdminsPref(!!guild.restrictPruneAdmins);
    setActivityAlertsPref(guild.activityAlerts !== false);
    setAlertChannelId(guild.automodAlertChannelId || '');
    setVoiceRegion(guild.voiceRegion || 'auto');
    setBanner(guild.banner || null);
    setSplash(guild.splash || null);
  }, [guild.id]);

  useEffect(() => {
    setBanner(guild.banner || null);
    setSplash(guild.splash || null);
  }, [guild.banner, guild.splash]);

  useEffect(() => {
    fetchGuildTheme(guild.id)
      .then((t) => {
        if (!t) return;
        if (t.accent) setAccent(t.accent);
        if (t.gradient) setGradient(t.gradient);
      })
      .catch(() => {});
  }, [guild.id]);

  function addTrait(value) {
    const t = String(value || '').trim().toLowerCase().slice(0, 32);
    setTraitDraft('');
    if (!t || traits.includes(t) || traits.length >= 5) return;
    setTraits((prev) => [...prev, t]);
    setTags((prev) => {
      const list = prev
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      if (!list.includes(t)) list.push(t);
      return list.slice(0, 10).join(', ');
    });
  }

  function removeTrait(index) {
    const t = traits[index];
    setTraits((prev) => prev.filter((_, i) => i !== index));
    setTags((prev) =>
      prev
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x && x !== t)
        .join(', ')
    );
  }

  function addGame(value) {
    const game = String(value || '').trim().slice(0, 32);
    setGameDraft('');
    if (!game || games.includes(game)) return;
    setGames((prev) => [...prev, game].slice(0, 8));
  }

  function removeGame(index) {
    setGames((prev) => prev.filter((_, i) => i !== index));
  }

  const [boostState, reloadBoosts] = useAsync(() => fetchBoosts(guild.id), [guild.id]);
  const [boostSplashOpen, setBoostSplashOpen] = useState(false);
  const [insightsState, reloadInsights] = useAsync(
    () => (canInsights ? fetchInsights(guild.id) : Promise.resolve(null)),
    [guild.id, canInsights]
  );

  async function save(e) {
    e?.preventDefault?.();
    if (!canManage || busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        description,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        category: category.trim() || null,
        discoverable,
        verificationLevel: Number(verificationLevel) || 0,
        explicitContentFilter: Number(explicitContentFilter) || 0,
        mfaModeration: !!mfaModeration,
        showMembersChannelList: !!showMembersPref,
        restrictPruneAdmins: !!pruneAdminsPref,
        activityAlerts: !!activityAlertsPref,
        automodAlertChannelId: alertChannelId || null,
        games,
        voiceRegion,
      };
      const v = vanity.trim().toLowerCase();
      if (v !== (guild.vanityCode || '')) payload.vanityCode = v || null;
      await patchGuild(guild.id, payload);
      await updateGuildTheme(guild.id, { accent: accent || null, gradient: gradient || null });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      toast('Server updated', 'success');
      await reloadGuild();
      onGuildSaved?.();
    } catch (err) {
      setError(err.message || 'Could not save the server');
    } finally {
      setBusy(false);
    }
  }

  async function uploadIcon(file) {
    if (!file) return;
    setError('');
    try {
      const att = await uploadImage(file);
      await patchGuild(guild.id, { icon: att.url });
      await reloadGuild();
      toast('Server icon updated', 'success');
    } catch (err) {
      setError(err.message || 'Could not upload the icon');
    }
  }

  async function uploadBrandImage(kind, file) {
    if (!file || !canManage) return;
    setError('');
    try {
      const att = await uploadImage(file);
      await patchGuild(guild.id, { [kind]: att.url });
      if (kind === 'banner') setBanner(att.url);
      else setSplash(att.url);
      await reloadGuild();
      toast(kind === 'banner' ? 'Server banner updated' : 'Server splash updated', 'success');
    } catch (err) {
      setError(err.message || `Could not upload the ${kind}`);
    }
  }

  async function clearBrandImage(kind) {
    if (!canManage) return;
    setError('');
    try {
      await patchGuild(guild.id, { [kind]: null });
      if (kind === 'banner') setBanner(null);
      else setSplash(null);
      await reloadGuild();
      toast(kind === 'banner' ? 'Server banner removed' : 'Server splash removed', 'success');
    } catch (err) {
      setError(err.message || `Could not remove the ${kind}`);
    }
  }

  const boost = boostState.data;
  const insights = insightsState.data;
  const memberCount = (guild.members || []).length || insights?.memberCount || 0;
  const onlineCount = (guild.members || []).filter(
    (m) => m && m.user && m.user.presence && m.user.presence !== 'offline'
  ).length;

  return (
    <>
    <form className="gs-pane" onSubmit={save}>
      {showProfile && mode === 'profile' ? (
        <>
      <div className="gs-profile-layout">
        <div className="gs-profile-main">
          <p className="settings-muted gs-profile-intro">
            Customize how your server appears in invite links and, if enabled, in Server Discovery and Announcement
            Channel messages.
          </p>
          {error ? <div className="auth-error">{error}</div> : null}
          <div className="field">
            <label htmlFor="gs-name">Name</label>
            <input
              id="gs-name"
              value={name}
              maxLength={100}
              disabled={!canManage}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="gs-profile-section">
            <div className="gs-profile-section-title">Icon</div>
            <div className="settings-muted">We recommend an image of at least 512x512.</div>
            <div className="gs-overview-top">
              <div
                className="gs-icon-preview"
                data-testid="gs-icon-preview"
                style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}
              >
                {guild.icon ? null : <span>{(guild.name || 'S').slice(0, 2).toUpperCase()}</span>}
              </div>
              <div className="gs-icon-actions">
                <label className={`btn btn-primary btn-small ${!canManage ? 'disabled' : ''}`}>
                  Change Server Icon
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={!canManage}
                    aria-label="Upload server icon"
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      uploadIcon(f);
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="gs-profile-section">
            <div className="gs-profile-section-title">Banner</div>
            <div className="gs-banner-grid" role="radiogroup" aria-label="Banner colour">
              {[
                '#1E1F22', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
                '#9B59B6', '#00A8FC', '#57F287', '#3BA55D', '#5865F2',
              ].map((sw, i) => (
                <button
                  key={sw}
                  type="button"
                  role="radio"
                  aria-checked={String(accent).toLowerCase() === sw.toLowerCase()}
                  aria-label={`Banner colour ${sw}`}
                  className={`gs-banner-swatch ${String(accent).toLowerCase() === sw.toLowerCase() ? 'active' : ''} ${
                    i === 0 ? 'gradient-dark' : ''
                  } ${i === 9 ? 'gradient-muted' : ''}`}
                  style={{ background: sw }}
                  disabled={!canManage}
                  onClick={() => {
                    setAccent(sw);
                    updateGuildTheme(guild.id, { accent: sw, gradient: null })
                      .then(() => toast('Banner colour updated', 'success'))
                      .catch(() => {});
                  }}
                />
              ))}
            </div>
            <div
              className="gs-banner-preview"
              data-testid="gs-banner-preview"
              style={
                banner
                  ? { backgroundImage: `url(${mediaUrl(banner)})` }
                  : { background: `linear-gradient(135deg, ${accent}, ${accent}aa)` }
              }
            >
              {banner ? null : <span className="gs-brand-empty">No banner image</span>}
            </div>
            <div className="gs-icon-actions">
              <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
                {banner ? 'Change Banner' : 'Upload Banner'}
                <input
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={!canManage}
                  aria-label="Upload server banner"
                  onChange={(e) => {
                    const f = e.target.files && e.target.files[0];
                    e.target.value = '';
                    uploadBrandImage('banner', f);
                  }}
                />
              </label>
              {banner ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  disabled={!canManage}
                  onClick={() => clearBrandImage('banner')}
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>

          <div className="gs-profile-section">
            <div className="gs-profile-section-title">Traits</div>
            <div className="settings-muted">Add up to 5 traits to show off your server&apos;s interests and personality.</div>
            <div className="gs-traits gs-traits-chips" data-testid="gs-traits" role="list" aria-label="Server traits">
              {[0, 1, 2, 3, 4].map((slot) => {
                const t = traits[slot];
                if (t) {
                  return (
                    <span className="gs-trait-chip" role="listitem" key={`${t}-${slot}`} data-testid={`gs-trait-chip-${slot}`}>
                      <span className="gs-trait-chip-label">{t}</span>
                      <button
                        type="button"
                        className="gs-trait-chip-remove"
                        aria-label={`Remove trait ${t}`}
                        disabled={!canManage}
                        onClick={() => removeTrait(slot)}
                      >
                        ×
                      </button>
                    </span>
                  );
                }
                if (slot === traits.length) {
                  return (
                    <button
                      type="button"
                      key={`add-${slot}`}
                      className="gs-trait-chip gs-trait-add-chip"
                      data-testid="gs-trait-add"
                      aria-expanded={traitPickerOpen}
                      disabled={!canManage}
                      onClick={() => setTraitPickerOpen((v) => !v)}
                    >
                      <PlusIcon size={14} /> Add Trait
                    </button>
                  );
                }
                return (
                  <span
                    className="gs-trait-chip gs-trait-chip-empty"
                    role="listitem"
                    key={`empty-${slot}`}
                    aria-hidden="true"
                  >
                    Add Trait
                  </span>
                );
              })}
            </div>
            {traitPickerOpen && traits.length < 5 ? (
              <div className="gs-trait-picker" data-testid="gs-trait-picker">
                <div className="gs-trait-suggestions" role="listbox" aria-label="Trait suggestions">
                  {TRAIT_SUGGESTIONS.filter((x) => !traits.includes(x)).slice(0, 12).map((sg) => (
                    <button
                      type="button"
                      key={sg}
                      className="gs-trait-suggestion"
                      role="option"
                      aria-selected={false}
                      onClick={() => {
                        addTrait(sg);
                        setTraitPickerOpen(false);
                      }}
                    >
                      {sg}
                    </button>
                  ))}
                </div>
                <input
                  className="gs-trait-input"
                  aria-label="Add a trait"
                  placeholder="Add a trait…"
                  value={traitDraft}
                  autoFocus
                  disabled={!canManage}
                  maxLength={32}
                  onChange={(e) => setTraitDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTrait(traitDraft);
                    }
                    if (e.key === 'Escape') setTraitPickerOpen(false);
                  }}
                  onBlur={() => {
                    if (traitDraft.trim()) addTrait(traitDraft);
                  }}
                />
              </div>
            ) : null}
          </div>

          <div className="gs-profile-section">
            <div className="gs-profile-section-title">Description</div>
            <div className="settings-muted">How did your server get started? Why should people join?</div>
            <textarea
              id="gs-desc"
              rows={4}
              maxLength={300}
              disabled={!canManage}
              value={description}
              placeholder="Tell the world a bit about this server."
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="gs-profile-section">
            <div className="gs-profile-section-title">Games</div>
            <div className="settings-muted">What games does your server play?</div>
            <div className="gs-traits">
              {games.map((g, i) => (
                <span className="gs-trait" key={`${g}-${i}`}>
                  {g}
                  <button type="button" aria-label={`Remove game ${g}`} onClick={() => removeGame(i)}>
                    ×
                  </button>
                </span>
              ))}
              <input
                className="gs-trait-input"
                aria-label="Add a game"
                placeholder="Add a game…"
                value={gameDraft}
                maxLength={32}
                onChange={(e) => setGameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addGame(gameDraft);
                  }
                }}
                onBlur={() => addGame(gameDraft)}
              />
            </div>
          </div>

          <div className="gs-profile-section gs-splash-legacy">
            <div className="gs-profile-section-title">Server Splash</div>
            <div
              className="gs-banner-preview gs-splash-preview"
              data-testid="gs-splash-preview"
              style={splash ? { backgroundImage: `url(${mediaUrl(splash)})` } : undefined}
            >
              {splash ? null : <span className="gs-brand-empty">No splash</span>}
            </div>
            <div className="gs-icon-actions">
              <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
                {splash ? 'Change Splash' : 'Upload Splash'}
                <input
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={!canManage}
                  aria-label="Upload server splash"
                  onChange={(e) => {
                    const f = e.target.files && e.target.files[0];
                    e.target.value = '';
                    uploadBrandImage('splash', f);
                  }}
                />
              </label>
              {splash ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  disabled={!canManage}
                  onClick={() => clearBrandImage('splash')}
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>

          <div className="gs-profile-section gs-profile-rows" data-testid="gs-profile-extra-rows">
            <div className="gs-profile-row">
              <div className="gs-profile-row-copy">
                <div className="gs-profile-row-title">Enable Community</div>
                <div className="settings-muted">
                  Turn this server into a community to unlock onboarding, welcome screens and discovery.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => onOpenSection?.('community')}
              >
                Get Started
              </button>
            </div>
            <div className="gs-profile-row">
              <div className="gs-profile-row-copy">
                <div className="gs-profile-row-title">Server Template</div>
                <div className="settings-muted">
                  Share a template of your server&apos;s channels and roles with others.
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpenSection?.('templates')}>
                Create Template
              </button>
            </div>
            <div className="gs-profile-row gs-profile-row-danger">
              <div className="gs-profile-row-copy">
                <div className="gs-profile-row-title">Delete Server</div>
                <div className="settings-muted">
                  Permanently delete this server and all of its messages, channels and members.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-danger btn-small"
                data-testid="gs-delete-server"
                disabled={!canManage}
                onClick={() => {
                  if (onDeleteOrLeave) {
                    onDeleteOrLeave();
                    return;
                  }
                  if (!window.confirm(`Delete ${guild.name}? This removes the server for everyone and can't be undone.`)) return;
                  deleteGuild(guild.id)
                    .then(() => {
                      toast?.('Server deleted', 'success');
                      window.location.href = '/friends';
                    })
                    .catch((err) => {
                      toast?.(err.message || 'Could not delete that server');
                    });
                }}
              >
                Delete Server
              </button>
            </div>
          </div>
        </div>

        <aside className="gs-profile-card" data-testid="server-profile-preview">
          <div
            className="gs-profile-banner"
            style={
              banner
                ? { backgroundImage: `url(${mediaUrl(banner)})` }
                : { background: `linear-gradient(135deg, ${accent}, ${accent}99)` }
            }
          >
            <span
              className="gs-profile-icon"
              style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}
            >
              {guild.icon ? null : (guild.name || 'S').slice(0, 2).toUpperCase()}
            </span>
          </div>
          <div className="gs-profile-body">
            <div className="gs-profile-name">{name || guild.name}</div>
            {traits.length ? (
              <div className="gs-profile-traits">
                {traits.slice(0, 3).map((t) => (
                  <span className="gs-trait gs-trait-small" key={t}>
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="gs-profile-meta">
              <span className="gs-profile-online">
                <span className="gs-profile-online-dot" aria-hidden="true" />
                {onlineCount} Online
              </span>
              <span className="gs-profile-members">
                {memberCount} Member{memberCount === 1 ? '' : 's'}
              </span>
            </div>
            {guild.createdAt ? (
              <div className="gs-profile-est">
                Est.{' '}
                {new Date(guild.createdAt).toLocaleString(undefined, { month: 'short', year: 'numeric' })}
              </div>
            ) : null}
          </div>
        </aside>
      </div>
        </>
      ) : null}
      {showTags ? (
        <div className="field">
          <label htmlFor="gs-tags">SERVER TAG</label>
          <input
            id="gs-tags"
            value={tags.split(',')[0] ? tags.split(',')[0].trim() : ''}
            disabled={!canManage}
            placeholder="e.g. wumpus"
            maxLength={8}
            onChange={(e) => {
              const rest = tags
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
                .slice(1);
              setTags([e.target.value.trim().toLowerCase(), ...rest].filter(Boolean).join(', '));
            }}
          />
        </div>
      ) : null}
      {showDiscovery ? (
        <>
          <div className="gs-grid-2">
            <div className="field">
              <label htmlFor="gs-category">DISCOVERY CATEGORY</label>
              <input
                id="gs-category"
                value={category}
                disabled={!canManage}
                placeholder="Community"
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Server Discovery</div>
                <div className="settings-row-hint">List this server publicly so anyone can find and join it.</div>
              </div>
              <Toggle label="Server discovery" checked={discoverable} disabled={!canManage} onChange={setDiscoverable} />
            </div>
          </div>
        </>
      ) : null}
      {showVanity ? (
        <div className="field">
          <label htmlFor="gs-vanity">VANITY URL</label>
          <div className="gs-prefix-input">
            <span>parallax.kyklos.dev/invite/</span>
            <input
              id="gs-vanity"
              value={vanity}
              disabled={!canManage}
              placeholder="my-server"
              maxLength={32}
              onChange={(e) => setVanity(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      {showSafety ? (
        <>
      <div className="gs-safety">
        <div className="gs-toggle-line">
          <div>
            <div className="gs-row-title">Show Members in Channel List</div>
            <div className="settings-row-hint">
              Enabling this will show the members page in the channel list, allowing you to quickly see who&apos;s
              recently joined your server, and find any users flagged for unusual activity.
            </div>
          </div>
          <Toggle
            label="Show members in channel list"
            checked={showMembersPref}
            disabled={!canManage}
            onChange={setShowMembersPref}
          />
        </div>
        <div className="gs-notice" role="note">
          Becoming a community will automatically enable this experience for you.
        </div>

        <div className="gs-safety-section">
          <div className="gs-safety-head">
            <div>
              <div className="gs-row-title">Verification Level</div>
              <div className="settings-row-hint">
                Members of the server must meet the following criteria before they can send messages in text channels or
                initiate a direct message conversation. If a member has an assigned role and server onboarding is not
                enabled, this does not apply. We recommend setting a verification level for a Community Server.
              </div>
            </div>
          </div>
          <div className="gs-select-row">
            <select
              id="gs-verification"
              aria-label="Verification level"
              value={verificationLevel}
              disabled={!canManage}
              onChange={(e) => setVerificationLevel(Number(e.target.value))}
            >
              <option value={0}>None — Unrestricted</option>
              <option value={1}>Low — Verified email</option>
              <option value={2}>Medium — Registered for 5+ minutes</option>
              <option value={3}>High — Member for 10+ minutes</option>
              <option value={4}>Highest — Verified phone</option>
            </select>
            <span className="gs-select-value">
              {verificationLevel === 0
                ? 'None'
                : verificationLevel === 1
                  ? 'Low'
                  : verificationLevel === 2
                    ? 'Medium'
                    : verificationLevel === 3
                      ? 'High'
                      : 'Highest'}
            </span>
          </div>
          <div className="settings-row-hint">
            {verificationLevel === 0 ? 'Unrestricted' : 'Members are checked against this level before messaging.'}
          </div>
        </div>

        <div className="gs-safety-section">
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Require 2FA for moderator actions</div>
              <div className="settings-row-hint">
                Moderators must have two-factor authentication enabled to ban, kick, or timeout members and delete
                messages. Only the server owner can change this setting if they have 2FA enabled.
              </div>
            </div>
            <Toggle
              label="Require 2FA for moderation"
              checked={mfaModeration}
              disabled={!canManage}
              onChange={setMfaModeration}
            />
          </div>
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Restrict member prune to admins</div>
              <div className="settings-row-hint">
                Only administrators and the server owner can prune inactive members when this setting is enabled.
              </div>
            </div>
            <Toggle
              label="Restrict member prune to admins"
              checked={pruneAdminsPref}
              disabled={!canManage}
              onChange={setPruneAdminsPref}
            />
          </div>
        </div>

        <div className="gs-safety-section">
          <div className="gs-safety-head">
            <div>
              <div className="gs-row-title">Sensitive content filters</div>
              <div className="settings-row-hint">
                Choose if server members can share image-based media detected by Parallax&apos;s sensitive content filters.
                This setting will apply to channels that are not age-restricted.
              </div>
            </div>
          </div>
          <div className="gs-select-row">
            <select
              id="gs-explicit"
              aria-label="Sensitive content filters"
              value={explicitContentFilter}
              disabled={!canManage}
              onChange={(e) => setExplicitContentFilter(Number(e.target.value))}
            >
              <option value={0}>Do not filter — Messages will not be filtered for sensitive image-based media.</option>
              <option value={1}>Scan media content from members without a role</option>
              <option value={2}>Scan all media content</option>
            </select>
            <span className="gs-select-value">
              {explicitContentFilter === 0 ? 'Do not filter' : explicitContentFilter === 1 ? 'Some' : 'All'}
            </span>
          </div>
        </div>

        <div className="gs-safety-section">
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Activity Alerts</div>
              <div className="settings-row-hint">
                Receive notifications for DM or join activity that exceeds usual numbers for your server. Each
                notification will contain information about the activity, including time period and approximate number
                of joins or DMs.
              </div>
            </div>
            <Toggle
              label="Activity Alerts"
              checked={activityAlertsPref}
              disabled={!canManage}
              onChange={setActivityAlertsPref}
            />
          </div>
          <div className="field">
            <label htmlFor="gs-safety-channel">Safety Notifications Channel</label>
            <select
              id="gs-safety-channel"
              value={alertChannelId || ''}
              disabled={!canManage}
              onChange={(e) => setAlertChannel(e.target.value || null)}
            >
              <option value="">Select…</option>
              {(guild.channels || [])
                .filter((c) => c.type === 0 || c.type === 5)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
            </select>
            <div className="settings-row-hint">
              Select a channel to turn on Activity Alerts. Anyone with access to this text channel will be able to see
              the notifications.
            </div>
          </div>
        </div>
      </div>
        </>
      ) : null}

      {showBoosts ? (
        <>
          <div className="gs-boosts-layout">
            <div className="gs-boosts-main">
              <h3 className="gs-boosts-heading">Levels</h3>
              <p className="gs-boosts-sub">Your server will automatically level up once it has enough available Boosts.</p>
              <div className="gs-boost-levels">
                {[
                  {
                    level: 1,
                    need: 2,
                    perks: ['100 Emoji Slots', '24 Soundboard Slots', 'Animated Server Icon', 'Better Audio Quality', '...and more!'],
                  },
                  {
                    level: 2,
                    need: 7,
                    perks: ['HD Streaming', '50MB File Uploads', 'Custom Role Icons', 'Server Banner', '...and more!'],
                  },
                  {
                    level: 3,
                    need: 14,
                    perks: ['Custom Server Invite Link', '100MB File Uploads', 'Highest Audio Quality', 'Animated Server Banner', '...and more!'],
                  },
                ].map((tier) => (
                  <div className={`gs-boost-tier ${boost && boost.level >= tier.level ? 'unlocked' : ''}`} key={tier.level}>
                    <div className="gs-boost-tier-head">
                      <span className="gs-boost-gem" aria-hidden="true">◆</span>
                      <div className="gs-boost-tier-title">Level {tier.level}</div>
                    </div>
                    <ul className="gs-boost-tier-perks">
                      {tier.perks.map((perk) => (
                        <li key={perk}>{perk}</li>
                      ))}
                    </ul>
                    <div className="gs-boost-tier-need">
                      <span className="gs-boost-gem" aria-hidden="true">◆</span> {tier.need} Boosts
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="gs-boosts-heading">Additional Perks</h3>
              <p className="gs-boosts-sub">Individual perks that can be unlocked using available Boosts. No level required.</p>
              <div className="gs-boost-extra-grid">
                {[
                  { title: 'Server Tag', desc: "Let your members represent your server everywhere on Parallax.", cost: 3, art: 'TAG' },
                  { title: 'Server Tag Badge Packs', desc: 'Stand out with special themed badge packs for your Server Tag.', cost: 2, art: 'BADGE' },
                  { title: 'Enhanced Role Styles', desc: 'Make certain roles stand out with animated, vibrant gradients.', cost: 3, art: 'ROLE' },
                ].map((perk) => (
                  <div className="gs-boost-extra-card" key={perk.title}>
                    <div className="gs-boost-extra-art" aria-hidden="true">{perk.art}</div>
                    <div className="gs-boost-extra-title">{perk.title}</div>
                    <div className="settings-row-hint">{perk.desc}</div>
                    <div className="gs-boost-tier-need">
                      <span className="gs-boost-gem" aria-hidden="true">◆</span> {perk.cost} Boosts
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <aside className="gs-boosts-rail">
              <div className="gs-boosts-rail-head">Server Boosts</div>
              <div className="gs-boosts-stats">
                <div><strong>0</strong><span>Available</span></div>
                <div><strong>{boost ? boost.count : '—'}</strong><span>Spent</span></div>
                <div><strong>{boost ? boost.count : '—'}</strong><span>Total</span></div>
              </div>
              <button
                type="button"
                className="btn btn-primary gs-boost-cta"
                data-testid="boost-server-button"
                onClick={() => setBoostSplashOpen(true)}
              >
                Boost This Server
              </button>
              <div className="gs-boosts-notice">
                <div className="gs-boosts-notice-art" aria-hidden="true">BOOST</div>
                <div className="gs-boosts-notice-title">How do Boosts work?</div>
                <div className="settings-row-hint">
                  Members of this server can pay to Boost it, and admins can use these Boosts to unlock new features.
                </div>
              </div>
            </aside>
          </div>
          {boost && boost.level > 0 ? (
            <div className="gs-row-actions">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() =>
                  removeBoost(guild.id)
                    .then(reloadBoosts)
                    .then(() => toast('Boost removed', 'success'))
                    .catch((e) => toast(e.message))
                }
              >
                Remove My Boost
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {mode !== 'boosts' ? (
      <div className="gs-save-row">
        <button type="submit" className="btn btn-primary" disabled={!canManage || busy || !name.trim()}>
          {busy ? 'Saving…' : saved ? (<><CheckIcon size={16} /> Saved</>) : 'Save Changes'}
        </button>
      </div>
      ) : null}
    </form>
    {boostSplashOpen ? (
      <div className="gs-boost-splash-overlay" onMouseDown={(e) => e.target === e.currentTarget && setBoostSplashOpen(false)}>
        <div className="gs-boost-splash" role="dialog" aria-modal="true" aria-label="Boost this server and unlock perks" data-testid="boost-splash-modal">
          <button type="button" className="modal-close" aria-label="Close boost splash" onClick={() => setBoostSplashOpen(false)}>
            <CloseIcon size={18} />
          </button>
          <div className="gs-boost-splash-art" aria-hidden="true">BOOST</div>
          <h2 className="gs-boost-splash-title">BOOST THIS SERVER &amp; UNLOCK PERKS</h2>
          <p className="gs-boosts-sub">Boosts help unlock more perks for everyone in this server.</p>
          <ul className="gs-boost-splash-perks">
            <li>100 Emoji Slots</li>
            <li>50MB File Uploads</li>
            <li>HD Streaming</li>
            <li>Custom Server Invite Link</li>
            <li>Animated Server Banner</li>
          </ul>
          <div className="gs-boost-splash-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                addBoost(guild.id)
                  .then(reloadBoosts)
                  .then(() => {
                    setBoostSplashOpen(false);
                    toast('Boost added', 'success');
                  })
                  .catch((e) => toast(e.message || 'Could not boost this server'))
              }
            >
              Boost
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setBoostSplashOpen(false)}>
              Maybe Later
            </button>
          </div>
          <p className="settings-row-hint gs-boost-splash-note">Boosts are free in Parallax — one per member, no payment required.</p>
        </div>
      </div>
    ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

function RolesTab({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 28);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permQuery, setPermQuery] = useState('');
  const [dragRoleId, setDragRoleId] = useState(null);

  const load = useCallback(async () => {
    try {
      const list = await fetchRoles(guild.id);
      setRoles(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Could not load roles');
    } finally {
      setLoading(false);
    }
  }, [guild.id]);

  useEffect(() => {
    load();
  }, [load]);

  const ordered = useMemo(() => {
    const arr = [...roles].sort((a, b) => (b.position || 0) - (a.position || 0));
    const everyone = arr.filter((r) => r.id === guild.id);
    const rest = arr.filter((r) => r.id !== guild.id);
    return [...rest, ...everyone];
  }, [roles, guild.id]);

  const selected = roles.find((r) => r.id === selectedId) || null;

  useEffect(() => {
    if (!selected) {
      setDraft(null);
      return;
    }
    setDraft({
      name: selected.name,
      color: permColor(selected.color),
      icon: selected.icon || null,
      iconDraft: selected.icon && roleIconKind(selected.icon) === 'emoji' ? selected.icon : '',
      hoist: !!selected.hoist,
      mentionable: !!selected.mentionable,
      permissions: String(selected.permissions || '0'),
    });
    setError('');
  }, [selectedId, selected?.id]);

  async function addRole() {
    if (!canManage) return;
    try {
      const role = await createRole(guild.id, { name: 'new role', color: 0, hoist: false, mentionable: false });
      setRoles((prev) => [...prev, role]);
      setSelectedId(role.id);
      toast('Role created', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not create role');
    }
  }

  async function saveRole() {
    if (!selected || !draft || busy || !canManage) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: draft.name.trim() || selected.name,
        color: parseInt(String(draft.color).replace('#', ''), 16) || 0,
        icon: draft.icon || null,
        hoist: !!draft.hoist,
        mentionable: !!draft.mentionable,
        permissions: draft.permissions,
      };
      const updated = await patchRole(guild.id, selected.id, payload);
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      toast('Role updated', 'success');
      reloadGuild?.();
    } catch (err) {
      setError(err.message || 'Could not save role');
    } finally {
      setBusy(false);
    }
  }

  async function removeRole() {
    if (!selected || selected.id === guild.id || !canManage) return;
    if (!window.confirm(`Delete the role "${selected.name}"? This cannot be undone.`)) return;
    try {
      await deleteRole(guild.id, selected.id);
      setRoles((prev) => prev.filter((r) => r.id !== selected.id));
      setSelectedId(null);
      toast('Role deleted', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not delete role');
    }
  }

  async function duplicateRole(role) {
    if (!canManage) return;
    try {
      const copy = await createRole(guild.id, {
        name: `${role.name} copy`.slice(0, 100),
        color: role.color || 0,
        icon: role.icon || null,
        hoist: !!role.hoist,
        mentionable: !!role.mentionable,
        permissions: String(role.permissions || '0'),
        position: role.position,
      });
      await load();
      setSelectedId(copy.id);
      toast('Role duplicated', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not duplicate role');
    }
  }

  async function reorderRole(dragId, targetId) {
    if (!canManage || !dragId || dragId === targetId) return;
    const base = ordered.filter((r) => r.id !== guild.id);
    const from = base.findIndex((r) => r.id === dragId);
    const to = base.findIndex((r) => r.id === targetId);
    if (from < 0 || to < 0) return;
    const next = base.slice();
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    try {
      await Promise.all(
        next.map((r, i) => {
          const pos = next.length - i;
          return r.position === pos ? null : patchRole(guild.id, r.id, { position: pos });
        })
      );
      await load();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not reorder roles');
      await load();
    }
  }

  async function moveRole(role, dir) {
    if (!canManage) return;
    const list = ordered.filter((r) => r.id !== guild.id);
    const idx = list.findIndex((r) => r.id === role.id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const other = list[swapIdx];
    let aPos = role.position ?? 0;
    let bPos = other.position ?? 0;
    if (aPos === bPos) {
      // Duplicate positions: normalise the whole list top-down first.
      aPos = list.length - idx;
      bPos = list.length - swapIdx;
    }
    try {
      await patchRole(guild.id, role.id, { position: bPos });
      await patchRole(guild.id, other.id, { position: aPos });
      await load();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not reorder roles');
      await load();
    }
  }

  async function createAndUpload() {
    await load();
  }

  if (loading) return <div className="gs-pane"><Spinner /></div>;

  const customRoles = ordered.filter((r) => r.id !== guild.id);
  if (!customRoles.length && selectedId !== guild.id) {
    const openEveryone = () => {
      const everyone = ordered.find((r) => r.id === guild.id);
      setSelectedId(everyone ? everyone.id : guild.id);
    };
    return (
      <div className="gs-pane gs-roles-empty" data-testid="roles-empty">
        <div className="gs-roles-empty-art" aria-hidden="true">
          <div className="gs-roles-card gs-roles-card-a">
            <span className="gs-roles-card-avatar" />
            <span>
              <strong>Member</strong>
              <small>@member</small>
            </span>
          </div>
          <div className="gs-roles-card gs-roles-card-b">
            <span className="gs-roles-card-avatar gs-roles-card-avatar-b" />
            <span>
              <strong>Mood</strong>
              <small>@mood</small>
            </span>
            <span className="gs-roles-card-chips">
              <em>L1</em>
              <em>Moderator</em>
            </span>
          </div>
        </div>
        <h3 className="gs-roles-empty-title">Organize your members</h3>
        <p className="gs-roles-empty-sub">Use roles to group your members and assign permissions.</p>
        <button
          type="button"
          className="btn btn-primary gs-roles-empty-cta"
          disabled={!canManage}
          onClick={addRole}
        >
          Create Role
        </button>
        <button
          type="button"
          className="gs-default-perms-card"
          data-testid="default-permissions-card"
          onClick={openEveryone}
        >
          <span className="gs-default-perms-icon" aria-hidden="true">
            <MembersIcon size={18} />
          </span>
          <span className="gs-default-perms-copy">
            <strong>Default Permissions</strong>
            <small>@everyone applies to all server members</small>
          </span>
          <span className="gs-default-perms-arrow" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="gs-roles-layout">
      <div className="gs-roles-list">
        <div className="gs-roles-list-head">
          <span>Roles</span>
          <button type="button" className="btn btn-primary btn-small" disabled={!canManage} onClick={addRole}>
            Create Role
          </button>
        </div>
        {ordered.map((r) => {
          const isEveryone = r.id === guild.id;
          const idx = ordered.filter((x) => x.id !== guild.id).findIndex((x) => x.id === r.id);
          return (
            <div
              key={r.id}
              className={`gs-role-row ${r.id === selectedId ? 'active' : ''} ${dragRoleId === r.id ? 'dragging' : ''}`}
              draggable={!isEveryone && canManage}
              onDragStart={(e) => {
                if (isEveryone || !canManage) return;
                setDragRoleId(r.id);
                try {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', r.id);
                } catch {
                  /* ignore */
                }
              }}
              onDragEnd={() => setDragRoleId(null)}
              onDragOver={(e) => {
                if (dragRoleId && dragRoleId !== r.id && !isEveryone) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragRoleId && !isEveryone) reorderRole(dragRoleId, r.id);
                setDragRoleId(null);
              }}
            >
              <button type="button" className="gs-role-main" onClick={() => setSelectedId(r.id)}>
                <RoleIcon role={r} size={16} />
                <span className="gs-role-dot" style={{ background: permColor(r.color) }} />
                <span className="gs-role-name">{r.name}</span>
                {isEveryone ? <span className="gs-role-tag">default</span> : null}
              </button>
              {!isEveryone && canManage ? (
                <span className="gs-role-order">
                  <button type="button" aria-label={`Move ${r.name} up`} title="Move up" disabled={idx <= 0} onClick={() => moveRole(r, -1)}>
                    ↑
                  </button>
                  <button type="button" aria-label={`Move ${r.name} down`} title="Move down" disabled={idx >= ordered.length - 2} onClick={() => moveRole(r, 1)}>
                    ↓
                  </button>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="gs-role-editor">
        {!selected || !draft ? (
          <div className="gs-empty">Select a role to edit its settings and permissions.</div>
        ) : (
          <>
            {error ? <div className="auth-error">{error}</div> : null}
            <div className="field">
              <label htmlFor="gs-role-name">ROLE NAME</label>
              <input
                id="gs-role-name"
                value={draft.name}
                disabled={!canManage || selected.id === guild.id}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>ROLE ICON</label>
              <div className="gs-role-icon-row">
                <span className="gs-role-icon-preview" data-testid="role-icon-preview">
                  {draft.icon ? <RoleIcon icon={draft.icon} size={22} /> : <span className="gs-role-icon-none">—</span>}
                </span>
                <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
                  Upload Image
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={!canManage}
                    aria-label="Upload role icon"
                    onChange={async (e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        const att = await uploadImage(f);
                        setDraft((d) => ({ ...d, icon: att.url, iconDraft: '' }));
                      } catch (err) {
                        setError(err.message || 'Could not upload the role icon');
                      }
                    }}
                  />
                </label>
                <input
                  className="gs-role-icon-input"
                  aria-label="Role icon emoji"
                  placeholder="Emoji or text"
                  maxLength={32}
                  disabled={!canManage}
                  value={draft.iconDraft || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.includes(':') || v.includes('/')) return;
                    setDraft((d) => ({ ...d, iconDraft: v, icon: v.trim() ? v.trim() : null }));
                  }}
                />
                {draft.icon ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={!canManage}
                    onClick={() => setDraft((d) => ({ ...d, icon: null, iconDraft: '' }))}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <div className="settings-row-hint">Upload a PNG/JPG/GIF/WebP, or use an emoji (up to 32 characters).</div>
            </div>
            <div className="field">
              <label>ROLE COLOR</label>
              <div className="gs-swatches">
                {ROLE_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    aria-label={`Color ${c}`}
                    className={`gs-swatch ${draft.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                    style={{ background: c }}
                    disabled={!canManage}
                    onClick={() => setDraft({ ...draft, color: c })}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom role color"
                  value={draft.color}
                  disabled={!canManage}
                  onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                />
              </div>
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Display role members separately</div>
                <div className="settings-row-hint">Show this role as its own group in the member list.</div>
              </div>
              <Toggle label="Hoist role" checked={draft.hoist} disabled={!canManage} onChange={(v) => setDraft({ ...draft, hoist: v })} />
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Allow anyone to @mention this role</div>
              </div>
              <Toggle label="Mentionable" checked={draft.mentionable} disabled={!canManage} onChange={(v) => setDraft({ ...draft, mentionable: v })} />
            </div>

            <div className="settings-subhead">Permissions</div>
            <input
              className="gs-perm-search"
              aria-label="Search permissions"
              placeholder="Search permissions…"
              value={permQuery}
              onChange={(e) => setPermQuery(e.target.value)}
            />
            <div className="gs-perms">
              {PERMISSION_GROUPS.map((group) => {
                const q = permQuery.trim().toLowerCase();
                const perms = group.perms.filter(([, label]) => !q || label.toLowerCase().includes(q));
                if (!perms.length) return null;
                return (
                  <div key={group.name} className="gs-perm-group">
                    <div className="gs-perm-group-title">{group.name}</div>
                    {perms.map(([bit, label]) => (
                      <div className="gs-perm-row" key={bit}>
                        <span>{label}</span>
                        <Toggle
                          label={label}
                          checked={hasPerm(draft.permissions, bit)}
                          disabled={!canManage}
                          onChange={(v) => setDraft({ ...draft, permissions: setPerm(draft.permissions, bit, v) })}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="gs-save-row gs-save-split">
              <button type="button" className="btn btn-danger btn-small" disabled={!canManage || selected.id === guild.id} onClick={removeRole}>
                Delete Role
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={!canManage || selected.id === guild.id}
                onClick={() => duplicateRole(selected)}
              >
                Duplicate Role
              </button>
              <button type="button" className="btn btn-primary" disabled={!canManage || busy} onClick={saveRole}>
                {busy ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

function MembersTab({ guild, user, myPerms, toast, reloadGuild }) {
  const canManageRoles = hasPerm(myPerms, 28);
  const canNick = hasPerm(myPerms, 27);
  const canKick = hasPerm(myPerms, 1);
  const canBan = hasPerm(myPerms, 2);
  const canTimeout = hasPerm(myPerms, 40);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState(guild.members || []);
  const [roles, setRoles] = useState(guild.roles || []);
  const [checkedIds, setCheckedIds] = useState(() => new Set());
  const [manageId, setManageId] = useState(null);
  const [rowMenuId, setRowMenuId] = useState(null);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [selectSheetOpen, setSelectSheetOpen] = useState(false);
  const [sortKey, setSortKey] = useState('name');
  const [sortDirLocal, setSortDirLocal] = useState('asc');
  const [roleFilterId, setRoleFilterId] = useState('');
  const [pruneOpen, setPruneOpen] = useState(false);
  const [pruneDays, setPruneDays] = useState('7');
  const [showMembersList, setShowMembersList] = useState(guild.showMembersChannelList !== false);
  const [newSince] = useState(() => Date.now());
  const [headerFlash, setHeaderFlash] = useState(false);
  const [seenNew, setSeenNew] = useState(false);
  const [indexed, setIndexed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [transferConfirm, setTransferConfirm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchMembers(guild.id).catch(() => null), fetchRoles(guild.id).catch(() => null)]).then(([ms, rs]) => {
      if (cancelled) return;
      if (Array.isArray(ms)) {
        setMembers(ms);
        setIndexed(true);
      }
      if (Array.isArray(rs)) setRoles(rs);
    });
    return () => {
      cancelled = true;
    };
  }, [guild.id]);

  useEffect(() => {
    if (!rowMenuId) return undefined;
    const close = () => setRowMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [rowMenuId]);

  const manageMember = members.find((m) => m.user?.id === manageId) || null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => {
      if (!m.user) return false;
      if (!q) return true;
      return (
        String(m.user.username || '').toLowerCase().includes(q) ||
        String(m.user.displayName || '').toLowerCase().includes(q) ||
        String(m.nickname || '').toLowerCase().includes(q) ||
        String(m.user.id || '').toLowerCase().includes(q)
      );
    });
  }, [members, query]);

  function applyMember(updated) {
    if (!updated) return;
    setMembers((prev) => prev.map((m) => (m.user?.id === updated.user?.id ? { ...m, ...updated } : m)));
    reloadGuild?.();
  }

  function toggleChecked(id) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function toggleShowMembersList(v) {
    setShowMembersList(v);
    try {
      await patchGuild(guild.id, { showMembersChannelList: v });
      reloadGuild?.();
    } catch (err) {
      setShowMembersList(!v);
      toast(err.message || 'Could not update the member list setting');
    }
  }

  const roleName = (m) => {
    const ids = (m.roles || []).filter((r) => r !== guild.id);
    if (!ids.length) return null;
    return ids
      .map((id) => roles.find((r) => r.id === id))
      .filter(Boolean)
      .sort((a, b) => (b.position || 0) - (a.position || 0))[0];
  };

  const visible = useMemo(() => {
    let list = filtered.filter((m) => {
      if (!roleFilterId) return true;
      if (roleFilterId === '__none__') return !(m.roles || []).some((r) => r !== guild.id);
      return (m.roles || []).includes(roleFilterId);
    });
    const nameOf = (m) => String(m.nickname || m.user.displayName || m.user.username || '').toLowerCase();
    const cmp = (a, b) => {
      if (sortKey === 'joined') return (a.joinedAt || 0) - (b.joinedAt || 0);
      if (sortKey === 'discord') return (a.user.createdAt || 0) - (b.user.createdAt || 0);
      if (sortKey === 'method') return String(a.joinMethod || '').localeCompare(String(b.joinMethod || ''));
      if (sortKey === 'signals') return (a.signals || []).length - (b.signals || []).length;
      if (sortKey === 'roles') return String(roleName(a)?.name || '').localeCompare(String(roleName(b)?.name || ''));
      return nameOf(a).localeCompare(nameOf(b));
    };
    const sorted = list.slice().sort(cmp);
    if (sortDirLocal === 'desc') sorted.reverse();
    return sorted;
  }, [filtered, roleFilterId, sortKey, sortDirLocal, roles]);

  function clickHeader(key) {
    if (sortKey === key) {
      setSortDirLocal((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirLocal('asc');
    }
  }

  function SortGlyph({ col }) {
    const on = sortKey === col;
    return (
      <svg className={`gs-sort-glyph ${on ? 'on' : ''}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M4 1v10M4 1L2 3.2M4 1l2 2.2M8 11V1M8 11l-2-2.2M8 11l2-2.2" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  function joinMethodLabel(m) {
    if (m.user?.id === guild.ownerId) return 'Server Owner';
    return m.joinMethod || 'Unknown';
  }

  function signalsFor(m) {
    const out = [];
    if (m.user?.bot) out.push('BOT');
    if (m.timeoutUntil && m.timeoutUntil > Date.now()) out.push('Timed out');
    if (m.user?.id === guild.ownerId) out.push('Owner');
    return out;
  }

  async function timeoutMember(m, ms) {
    if (!canTimeout) return;
    try {
      const updated = await patchMember(guild.id, m.user.id, { timeoutUntil: ms ? Date.now() + ms : null });
      applyMember(updated);
      toast(ms ? 'Member timed out' : 'Timeout removed', 'success');
    } catch (err) {
      toast(err.message || 'Could not update the timeout');
    }
    setRowMenuId(null);
  }

  async function kickMemberRow(m) {
    if (!canKick) return;
    const reason = window.prompt(`Kick ${m.user.displayName || m.user.username}? Optional reason:`);
    if (reason === null) return;
    try {
      await kickMember(guild.id, m.user.id, reason || undefined);
      setMembers((prev) => prev.filter((x) => x.user?.id !== m.user.id));
      setCheckedIds((prev) => {
        const next = new Set(prev);
        next.delete(m.user.id);
        return next;
      });
      toast('Member kicked', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not kick that member');
    }
    setRowMenuId(null);
  }

  async function banSelected() {
    const ids = [...checkedIds];
    if (!ids.length || !canBan) return;
    const label = `${ids.length} member${ids.length === 1 ? '' : 's'}`;
    const reason = window.prompt(`Ban ${label}? Optional reason:`);
    if (reason === null) return;
    let done = 0;
    for (const id of ids) {
      try {
        await banMember(guild.id, id, { reason: reason || undefined });
        done += 1;
      } catch {
        /* skip individual failures */
      }
    }
    setMembers((prev) => prev.filter((m) => !checkedIds.has(m.user?.id)));
    setCheckedIds(new Set());
    toast(`Banned ${done} member${done === 1 ? '' : 's'}`, 'success');
    reloadGuild?.();
  }

  async function pruneInactive() {
    const days = Number(pruneDays) || 7;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const candidates = members.filter((m) => {
      if (!m.user || m.user.id === user.id || m.user.id === guild.ownerId) return false;
      const last = m.lastActiveAt || m.joinedAt || 0;
      return last && last < cutoff;
    });
    if (!candidates.length) {
      toast('No inactive members found for that period', 'success');
      setPruneOpen(false);
      return;
    }
    const confirmed = window.confirm(
      `Prune ${candidates.length} member${candidates.length === 1 ? '' : 's'} who have not been active in the last ${days} days?`
    );
    if (!confirmed) return;
    let done = 0;
    for (const m of candidates) {
      try {
        await kickMember(guild.id, m.user.id, `Inactive for ${days} days (prune)`);
        done += 1;
      } catch {
        /* skip individual failures */
      }
    }
    setMembers((prev) => prev.filter((m) => !candidates.some((c) => c.user?.id === m.user?.id)));
    setPruneOpen(false);
    toast(`Pruned ${done} member${done === 1 ? '' : 's'}`, 'success');
    reloadGuild?.();
  }

  /** Rolling relative time ("16 hrs ago", "1 year ago") to match the refs. */
  function relTime(ts) {
    if (!ts) return '—';
    const diff = Math.max(0, Date.now() - ts);
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
    const days = Math.floor(hrs / 24);
    if (days < 365) return `${days} day${days === 1 ? '' : 's'} ago`;
    const years = Math.max(1, Math.floor(days / 365));
    return `${years} year${years === 1 ? '' : 's'} ago`;
  }

  const newMembers = useMemo(
    () => members.filter((m) => m.user && m.joinedAt && newSince - m.joinedAt <= 24 * 60 * 60 * 1000),
    [members, newSince]
  );
  const allChecked = visible.length > 0 && visible.every((m) => checkedIds.has(m.user.id));
  const selectedCount = checkedIds.size;

  return (
    <div className="gs-pane gs-members-pane" data-testid="members-pane">
      <div className="gs-members-head">
        <h2 className="gs-members-title">Server Members</h2>
      </div>

      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Show Members In Channel List</div>
          <div className="settings-row-hint">
            Enabling this will show the members page in the channel list, allowing you to quickly see who&apos;s
            recently joined your server, and find any users flagged for unusual activity.
          </div>
        </div>
        <Toggle label="Show Members In Channel List" checked={showMembersList} onChange={toggleShowMembersList} />
      </div>

      <div className="gs-members-block">
        <div className="gs-members-block-head">
          <div className="gs-members-block-title">Recent Members</div>
          <div className="gs-members-toolbar">
            <div className="gs-member-search">
              <SearchIcon size={16} />
              <input
                aria-label="Search members"
                placeholder="Search by username or id"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="gs-members-actions">
              <button
                type="button"
                className="btn btn-small gs-members-btn"
                onClick={() => setSortSheetOpen(true)}
                data-testid="members-sort-button"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M4.5 2v10M4.5 2 2 4.6M4.5 2l2.5 2.6M9.5 12V2M9.5 12 7 9.4M9.5 12 12 9.4" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                </svg>
                Sort
              </button>
              <button
                type="button"
                className="btn btn-small gs-members-btn"
                onClick={() => setSelectSheetOpen(true)}
                data-testid="members-select-list-button"
              >
                Select by List
              </button>
              <button
                type="button"
                className={`btn btn-small gs-prune-btn ${pruneOpen ? 'active' : ''}`}
                data-testid="members-prune-button"
                onClick={() => setPruneOpen((v) => !v)}
              >
                Prune
              </button>
            </div>
          </div>
        </div>

        {pruneOpen ? (
          <div className="gs-prune-row">
            <span className="settings-muted">Remove members who have not been active in the last</span>
            <select aria-label="Prune inactivity period" value={pruneDays} onChange={(e) => setPruneDays(e.target.value)}>
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
            </select>
            <button type="button" className="btn btn-danger btn-small" onClick={pruneInactive}>
              Prune Members
            </button>
          </div>
        ) : null}

        {!indexed || members.length === 0 ? (
          <div className="gs-members-empty">
            <div className="gs-members-empty-title">Before searching, we need to index this server.</div>
            <div className="settings-muted">Member indexing is running — this can take a moment on larger servers.</div>
            <div className="gs-members-index-bar" role="progressbar" aria-label="Indexing progress" aria-valuetext="Indexing">
              <span style={{ width: '100%' }} />
            </div>
          </div>
        ) : (
          <>
            <div className="gs-members-table-wrap">
              <table className="gs-members-table">
                <thead>
                  <tr>
                    <th className="gs-col-check">
                      <input
                        type="checkbox"
                        aria-label="Select all members"
                        checked={allChecked}
                        onChange={(e) => {
                          if (e.target.checked) setCheckedIds(new Set(visible.map((m) => m.user.id)));
                          else setCheckedIds(new Set());
                        }}
                      />
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('name')}>
                        Name <SortGlyph col="name" />
                      </button>
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('joined')}>
                        Member Since <SortGlyph col="joined" />
                      </button>
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('discord')}>
                        Joined Discord <SortGlyph col="discord" />
                      </button>
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('method')}>
                        Join Method <SortGlyph col="method" />
                      </button>
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('roles')}>
                        Roles <SortGlyph col="roles" />
                      </button>
                    </th>
                    <th>
                      <button type="button" className="gs-th-btn" onClick={() => clickHeader('signals')}>
                        Signals <SortGlyph col="signals" />
                      </button>
                    </th>
                    <th className="gs-col-menu" />
                  </tr>
                </thead>
                <tbody>
                  {newMembers.length > 0 ? (
                    <tr className={`gs-new-members-row ${headerFlash ? 'flash' : ''}`}>
                      <td colSpan={8}>
                        <div className="gs-new-bar">
                        <span>
                          {newMembers.length} new members since{' '}
                          {new Date(newSince).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </span>
                        <button
                          type="button"
                          className="gs-view-new-members"
                          onClick={() => {
                            setQuery('');
                            setRoleFilterId('');
                            setSortKey('joined');
                            setSortDirLocal('desc');
                            setHeaderFlash(true);
                            setSeenNew(true);
                            setTimeout(() => setHeaderFlash(false), 900);
                          }}
                        >
                          View New Members <MembersIcon size={14} />
                        </button>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                  {visible.map((m) => {
                    const r = roleName(m);
                    const sig = signalsFor(m);
                    const checked = checkedIds.has(m.user.id);
                    const menuOpen = rowMenuId === m.user.id;
                    return (
                      <tr
                        key={m.user.id}
                        className={`gs-member-row ${checked ? 'checked' : ''} ${menuOpen ? 'menu-open' : ''}`}
                        data-testid={`member-row-${m.user.id}`}
                      >
                        <td className="gs-col-check">
                          <input
                            type="checkbox"
                            aria-label={`Select ${m.user.username}`}
                            checked={checked}
                            onChange={() => toggleChecked(m.user.id)}
                          />
                        </td>
                        <td>
                          <div className="gs-member-cell">
                            <Avatar user={m.user} size={28} status={m.status || 'offline'} />
                            <div className="gs-member-names">
                              <span className="gs-member-display">
                                {m.nickname || m.user.displayName || m.user.username}
                              </span>
                              <span className="gs-member-username">{m.user.username}</span>
                            </div>
                          </div>
                        </td>
                        <td>{relTime(m.joinedAt)}</td>
                        <td>{relTime(m.user.createdAt)}</td>
                        <td>{joinMethodLabel(m)}</td>
                        <td>
                          {r ? (
                            <span className="gs-role-tag" style={{ color: permColor(r.color) }}>
                              {r.name}
                            </span>
                          ) : (
                            <span className="gs-role-add" aria-label="No roles">
                              +
                            </span>
                          )}
                        </td>
                        <td>
                          {sig.length ? (
                            <div className="gs-member-signals">
                              {sig.map((s) => (
                                <span className="gs-role-tag" key={s}>
                                  {s}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td className="gs-col-menu">
                          <button
                            type="button"
                            className="gs-row-action"
                            aria-label={`More actions for ${m.user.username}`}
                            title="Member actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRowMenuId((prev) => (prev === m.user.id ? null : m.user.id));
                            }}
                          >
                            <MembersIcon size={15} />
                          </button>
                          <button
                            type="button"
                            className="gs-row-more"
                            aria-label={`More options for ${m.user.username}`}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setRowMenuId((prev) => (prev === m.user.id ? null : m.user.id));
                            }}
                          >
                            <MoreIcon size={16} />
                          </button>
                          {menuOpen ? (
                            <div
                              className="gs-row-menu"
                              role="menu"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                role="menuitem"
                                className="gs-row-menu-item danger"
                                disabled={!canTimeout}
                                onClick={() => timeoutMember(m, 86400000)}
                              >
                                Timeout
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="gs-row-menu-item danger"
                                disabled={!canKick || m.user.id === user.id}
                                onClick={() => kickMemberRow(m)}
                              >
                                Kick
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={8}>
                        <div className="gs-empty">No members match that search.</div>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="gs-members-count">
              Showing {visible.length} member{visible.length === 1 ? '' : 's'}
            </div>
          </>
        )}
      </div>

      {selectedCount > 0 ? (
        <div className="gs-selection-bar" role="region" aria-label="Selected members actions" data-testid="members-selection-bar">
          <span className="gs-selection-count">
            <MembersIcon size={16} /> {selectedCount} member{selectedCount === 1 ? '' : 's'} selected
          </span>
          <button type="button" className="gs-link-btn" onClick={() => setCheckedIds(new Set())}>
            Clear selection
          </button>
          <div className="gs-selection-actions">
            <button
              type="button"
              className="btn btn-small gs-selection-btn"
              onClick={() => setManageId([...checkedIds][0] || null)}
            >
              Edit Roles
            </button>
            <button
              type="button"
              className="btn btn-small btn-danger gs-selection-btn"
              disabled={!canBan}
              onClick={banSelected}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M2 4h10M5 4V2.6h4V4M3.5 4l.7 7.4h5.6l.7-7.4M6 6.2v3.6M8 6.2v3.6" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
              </svg>
              Ban Members
            </button>
            <button type="button" className="btn btn-small gs-selection-more" aria-label="More bulk actions">
              <MoreIcon size={16} />
            </button>
          </div>
        </div>
      ) : null}

      {sortSheetOpen ? (
        <div className="gs-sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSortSheetOpen(false)}>
          <div className="gs-sheet" role="dialog" aria-modal="true" aria-label="Sort members">
            <div className="gs-sheet-head">
              <h3>Sort</h3>
              <button type="button" className="modal-close" aria-label="Close" onClick={() => setSortSheetOpen(false)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="gs-sheet-body">
              {[
                ['name', 'Name'],
                ['joined', 'Member Since'],
                ['discord', 'Joined Discord'],
                ['method', 'Join Method'],
                ['roles', 'Roles'],
                ['signals', 'Signals'],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className={`gs-sheet-row ${sortKey === key ? 'active' : ''}`}
                  onClick={() => {
                    setSortKey(key);
                    setSortDirLocal('asc');
                    setSortSheetOpen(false);
                  }}
                >
                  {label}
                  {sortKey === key ? <CheckIcon size={14} /> : null}
                </button>
              ))}
              <button
                type="button"
                className="gs-sheet-row"
                onClick={() => {
                  setSortDirLocal((d) => (d === 'asc' ? 'desc' : 'asc'));
                  setSortSheetOpen(false);
                }}
              >
                {sortDirLocal === 'asc' ? 'Descending' : 'Ascending'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {selectSheetOpen ? (
        <div className="gs-sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSelectSheetOpen(false)}>
          <div className="gs-sheet" role="dialog" aria-modal="true" aria-label="Select members by list">
            <div className="gs-sheet-head">
              <h3>Select by List</h3>
              <button type="button" className="modal-close" aria-label="Close" onClick={() => setSelectSheetOpen(false)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="gs-sheet-body">
              <button
                type="button"
                className={`gs-sheet-row ${roleFilterId === '' ? 'active' : ''}`}
                onClick={() => {
                  setRoleFilterId('');
                  setCheckedIds(new Set(members.map((m) => m.user.id)));
                  setSelectSheetOpen(false);
                }}
              >
                All Members
              </button>
              <button
                type="button"
                className={`gs-sheet-row ${roleFilterId === '__none__' ? 'active' : ''}`}
                onClick={() => {
                  setRoleFilterId('__none__');
                  setCheckedIds(new Set(members.filter((m) => !(m.roles || []).some((r) => r !== guild.id)).map((m) => m.user.id)));
                  setSelectSheetOpen(false);
                }}
              >
                No Roles
              </button>
              {roles
                .filter((r) => r.id !== guild.id)
                .sort((a, b) => (b.position || 0) - (a.position || 0))
                .map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={`gs-sheet-row ${roleFilterId === r.id ? 'active' : ''}`}
                    onClick={() => {
                      setRoleFilterId(r.id);
                      setCheckedIds(new Set(members.filter((m) => (m.roles || []).includes(r.id)).map((m) => m.user.id)));
                      setSelectSheetOpen(false);
                    }}
                  >
                    <span className="gs-sheet-dot" style={{ background: permColor(r.color) }} />
                    {r.name}
                  </button>
                ))}
            </div>
          </div>
        </div>
      ) : null}

      {manageMember ? (
        <div
          className="gs-member-modal-overlay"
          onMouseDown={(e) => e.target === e.currentTarget && setManageId(null)}
        >
          <div className="gs-member-modal" role="dialog" aria-modal="true" aria-label="Edit Roles">
            <button
              type="button"
              className="modal-close"
              aria-label="Close member management"
              onClick={() => setManageId(null)}
            >
              ✕
            </button>
            <div className="gs-member-head">
              <Avatar user={manageMember.user} size={56} status={manageMember.status || 'offline'} />
              <div>
                <div className="gs-member-display">
                  {manageMember.nickname || manageMember.user.displayName || manageMember.user.username}
                </div>
                <div className="gs-member-username">@{manageMember.user.username}</div>
              </div>
            </div>
            <div className="settings-subhead">Roles</div>
            <div className="gs-member-roles">
              {roles
                .filter((r) => r.id !== guild.id)
                .sort((a, b) => (b.position || 0) - (a.position || 0))
                .map((r) => {
                  const on = (manageMember.roles || []).includes(r.id);
                  return (
                    <label key={r.id} className="gs-role-toggle">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!canManageRoles}
                        onChange={async () => {
                          if (!canManageRoles) return;
                          const uid = manageMember.user.id;
                          const current = manageMember.roles || [];
                          const next = current.includes(r.id) ? current.filter((x) => x !== r.id) : [...current, r.id];
                          setMembers((prev) => prev.map((m) => (m.user?.id === uid ? { ...m, roles: next } : m)));
                          try {
                            const updated = await patchMember(guild.id, uid, { roles: next });
                            applyMember(updated);
                          } catch (err) {
                            setMembers((prev) =>
                              prev.map((m) => (m.user?.id === uid ? { ...m, roles: current } : m))
                            );
                            toast(err.message || 'Could not update roles');
                          }
                        }}
                      />
                      <RoleIcon role={r} size={16} />
                      <span className="gs-role-dot" style={{ background: permColor(r.color) }} />
                      <span>{r.name}</span>
                    </label>
                  );
                })}
            </div>
            <div className="gs-save-row gs-save-split">
              <button type="button" className="btn btn-primary btn-small" onClick={() => setManageId(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}


// ---------------------------------------------------------------------------
// Bans
// ---------------------------------------------------------------------------

function BansTab({ guild, toast, reloadGuild }) {
  const [state, reload] = useAsync(() => fetchBans(guild.id), [guild.id]);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');

  async function unban(b) {
    try {
      await unbanMember(guild.id, b.user.id);
      toast('User unbanned', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not unban that user');
    }
  }

  async function banById() {
    const id = userId.trim();
    if (!id) return;
    try {
      await banMember(guild.id, id, { reason: reason.trim() || undefined });
      setUserId('');
      setReason('');
      toast('User banned', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not ban that user');
    }
  }

  const list = Array.isArray(state.data) ? state.data : [];
  return (
    <div className="gs-pane">
      <div className="settings-subhead">Ban a user</div>
      <div className="gs-inline">
        <input aria-label="User ID to ban" placeholder="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} />
        <input aria-label="Ban reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button type="button" className="btn btn-danger btn-small" onClick={banById} disabled={!userId.trim()}>
          Ban
        </button>
      </div>
      <div className="settings-subhead">Banned users</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No banned users. Nice and peaceful.</div>
      ) : (
        <div className="gs-table">
          {list.map((b) => (
            <div className="gs-table-row" key={b.user.id}>
              <Avatar user={b.user} size={28} />
              <span className="gs-table-main">
                <strong>{b.user.displayName || b.user.username}</strong>
                <span className="settings-muted">@{b.user.username}</span>
              </span>
              <span className="gs-table-reason">{b.reason || 'No reason given'}</span>
              <span className="settings-muted">{fmtDate(b.createdAt)}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => unban(b)}>
                Unban
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

function InvitesTab({ guild, toast }) {
  const [state, reload] = useAsync(() => fetchGuildInvites(guild.id), [guild.id]);
  const textChannels = (guild.channels || []).filter((c) => [0, 2, 5, 13, 15, 16].includes(c.type));
  const [channelId, setChannelId] = useState(textChannels[0]?.id || '');
  const [maxUses, setMaxUses] = useState('0');
  const [expiry, setExpiry] = useState('0');
  const [temporary, setTemporary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(() => {
    try {
      return storageGet('guild_invites_paused') === String(guild.id);
    } catch {
      return false;
    }
  });

  function togglePaused() {
    const next = !paused;
    setPaused(next);
    try {
      if (next) storageSet('guild_invites_paused', String(guild.id));
      else if (storageGet('guild_invites_paused') === String(guild.id)) storageSet('guild_invites_paused', '');
    } catch {
      /* ignore */
    }
    toast(next ? 'Invites paused' : 'Invites resumed', 'success');
  }

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const payload = {
        channelId: channelId || undefined,
        maxUses: Number(maxUses) || 0,
        temporary: !!temporary,
      };
      const hours = Number(expiry);
      if (hours > 0) payload.expiresAt = Date.now() + hours * 3600 * 1000;
      await createGuildInvite(guild.id, payload);
      toast('Invite created', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not create an invite');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(inv) {
    try {
      await deleteInvite(inv.code);
      toast('Invite revoked', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not revoke the invite');
    }
  }

  function copy(code) {
    const url = `${window.location.origin}/invite/${code}`;
    try {
      navigator.clipboard.writeText(url);
      toast('Invite link copied', 'success');
    } catch {
      toast('Clipboard unavailable');
    }
  }

  const list = Array.isArray(state.data) ? state.data : [];
  return (
    <div className="gs-pane gs-invites-pane">
      <p className="settings-muted gs-invites-sub">
        Create an invite link anyone can use to join, or invite friends directly.
      </p>
      {list.length === 0 && !state.loading ? (
        <div className="gs-invites-empty-bar">
          <span className="gs-invites-empty-copy">No active invite links</span>
          <span className="gs-invites-empty-actions">
            <button
              type="button"
              className={`btn btn-small ${paused ? 'btn-primary' : 'btn-ghost'} gs-invites-pause`}
              onClick={togglePaused}
            >
              {paused ? 'Resume Invites' : 'Pause Invites'}
            </button>
            <button type="button" className="btn btn-primary btn-small" onClick={create} disabled={busy}>
              Create Invite Link
            </button>
          </span>
        </div>
      ) : (
        <div className="gs-invites-actions">
          <button
            type="button"
            className={`btn btn-small ${paused ? 'btn-primary' : 'btn-ghost'} gs-invites-pause`}
            onClick={togglePaused}
          >
            {paused ? 'Resume Invites' : 'Pause Invites'}
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={create} disabled={busy}>
            Create Invite Link
          </button>
        </div>
      )}
      <div className="settings-subhead">Create an invite</div>
      <div className="gs-inline gs-inline-wrap">
        <select aria-label="Invite channel" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
          {textChannels.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </select>
        <select aria-label="Max uses" value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
          <option value="0">No limit</option>
          <option value="1">1 use</option>
          <option value="5">5 uses</option>
          <option value="10">10 uses</option>
          <option value="25">25 uses</option>
        </select>
        <select aria-label="Expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
          <option value="0">Never expires</option>
          <option value="1">1 hour</option>
          <option value="24">1 day</option>
          <option value="168">7 days</option>
          <option value="720">30 days</option>
        </select>
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={create}>
          Create Invite
        </button>
        <label className="gs-invite-temp">
          <Toggle label="Temporary membership" checked={temporary} onChange={setTemporary} />
          <span>Temporary</span>
        </label>
      </div>
      <div className="settings-row-hint">
        Temporary members are removed when they go offline, unless they were given a role.
      </div>
      <div className="settings-subhead">Active invites</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No active invite links. Create one above to start inviting people.</div>
      ) : (
        <div className="gs-table">
          {list.map((inv) => (
            <div className="gs-table-row" key={inv.code}>
              <span className="gs-invite-code">{inv.code}</span>
              <span className="gs-table-main">
                <strong>{inv.channel ? `#${inv.channel.name}` : '—'}</strong>
                <span className="settings-muted">
                  {inv.uses || 0} / {inv.maxUses ? inv.maxUses : '∞'} uses ·{' '}
                  {inv.expiresAt ? `expires ${fmtDate(inv.expiresAt)}` : 'never expires'}
                  {inv.temporary ? ' · temporary' : ''}
                </span>
              </span>
              <span className="settings-muted">{inv.inviter ? inv.inviter.username : ''}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(inv.code)}>
                <CopyIcon size={14} /> Copy
              </button>
              <button type="button" className="btn btn-danger btn-small" onClick={() => revoke(inv)}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

function AuditTab({ guild, toast }) {
  const [action, setAction] = useState('');
  const [userId, setUserId] = useState('');
  const [range, setRange] = useState('');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(
    async (before) => {
      if (before) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const page = await fetchAuditLogs(guild.id, {
          limit: 50,
          before: before || undefined,
          actionType: action || undefined,
          userId: userId.trim() || undefined,
          from: range === '24h' ? Date.now() - 86400000 : range === '7d' ? Date.now() - 7 * 86400000 : undefined,
        });
        const rows = Array.isArray(page) ? page : [];
        setList((prev) => (before ? [...prev, ...rows] : rows));
        setHasMore(rows.length === 50);
      } catch (err) {
        setError(err.message || 'Could not load the audit log');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [guild.id, action, range, userId]
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="gs-pane">
      <div className="gs-inline gs-inline-wrap">
        <input className="gs-filter-input" aria-label="Filter by action" placeholder="Action e.g. MESSAGE_DELETE" list="gs-audit-actions" value={action} onChange={(e) => setAction(e.target.value.toUpperCase())} />
        <datalist id="gs-audit-actions">
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <input aria-label="Filter by user ID" placeholder="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} />
        <select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="">All time</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
        </select>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => load()}>
          Refresh
        </button>
      </div>
      <div className="settings-subhead">Audit Log</div>
      {loading ? (
        <Spinner size={22} />
      ) : error ? (
        <div className="auth-error">{error}</div>
      ) : list.length === 0 ? (
        <div className="gs-empty">No audit entries match those filters.</div>
      ) : (
        <>
          <div className="gs-audit-list">
            {list.map((e) => {
              const changes = e.changes || {};
              const keys = Object.keys(changes);
              return (
                <div className="gs-audit-row" key={e.id}>
                  <div className="gs-audit-head">
                    <strong>{auditActionLabel(e.actionType)}</strong>
                    <span className="settings-muted">by {e.actorId || 'system'}</span>
                    <span className="settings-muted">{fmtDate(e.createdAt)}</span>
                  </div>
                  <div className="gs-audit-meta">
                    {e.targetType ? `${e.targetType} ${e.targetId || ''}` : e.targetId || ''}
                    {e.reason ? ` · reason: ${e.reason}` : ''}
                  </div>
                  {keys.length ? (
                    <div className="gs-audit-changes">
                      {keys.slice(0, 4).map((k) => (
                        <code key={k}>
                          {k}: {JSON.stringify(changes[k])}
                        </code>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          {hasMore ? (
            <div className="gs-load-more">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={loadingMore}
                onClick={() => load(list[list.length - 1]?.id)}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Expressions: emojis / stickers / soundboard
// ---------------------------------------------------------------------------

function ExpressionsTab({ guild, myPerms, toast, initialKind = 'emojis' }) {
  const canManage = hasPerm(myPerms, 30);
  const [kind, setKind] = useState(initialKind);
  const [emojis, setEmojis] = useState([]);
  const [stickers, setStickers] = useState([]);
  const [builtin, setBuiltin] = useState([]);
  const [sounds, setSounds] = useState([]);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [volume, setVolume] = useState('100');
  const [busy, setBusy] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  useEffect(() => {
    setKind(initialKind);
    setUploadOpen(false);
  }, [initialKind]);

  const load = useCallback(async () => {
    try {
      const [e, s, sb, b] = await Promise.all([
        fetchGuildEmojis(guild.id).catch(() => []),
        fetchGuildStickers(guild.id).catch(() => []),
        fetchSoundboard(guild.id).catch(() => []),
        fetchBuiltinStickers().catch(() => []),
      ]);
      setEmojis(Array.isArray(e) ? e : []);
      setStickers(Array.isArray(s) ? s : []);
      setSounds(Array.isArray(sb) ? sb : []);
      setBuiltin(Array.isArray(b) ? b : []);
    } catch {
      /* handled per call */
    }
  }, [guild.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function upload(kindNow, file) {
    if (!file) return;
    if (!name.trim()) {
      toast('Give it a name first');
      return;
    }
    setBusy(true);
    try {
      if (kindNow === 'emojis') await uploadGuildEmoji(guild.id, name.trim(), file);
      else if (kindNow === 'stickers') await uploadGuildSticker(guild.id, name.trim(), desc.trim(), file);
      else await uploadSound(guild.id, name.trim(), Number(volume) || 100, file);
      setName('');
      setDesc('');
      setUploadOpen(false);
      toast('Uploaded', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not upload that file');
    } finally {
      setBusy(false);
    }
  }

  async function remove(kindNow, id) {
    try {
      if (kindNow === 'emojis') await deleteGuildEmoji(guild.id, id);
      else if (kindNow === 'stickers') await deleteGuildSticker(guild.id, id);
      else await deleteSound(guild.id, id);
      toast('Deleted', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not delete that item');
    }
  }

  const copy =
    kind === 'emojis'
      ? {
          heading: 'Emoji',
          desc: 'Add up to 50 custom emoji that anyone can use in this server.',
          button: 'Upload Emoji',
          emptyTitle: 'No Emoji',
          emptySub: 'Get the party started by uploading some custom emoji.',
          accept: 'image/png,image/jpeg,image/gif,image/webp',
        }
      : kind === 'stickers'
        ? {
            heading: 'Stickers',
            desc: 'Add up to 5 custom stickers that anyone can use in this server.',
            button: 'Upload Stickers',
            emptyTitle: 'No Stickers',
            emptySub: 'Get the party started by uploading some custom stickers.',
            accept: 'image/png,image/webp,image/gif',
          }
        : {
            heading: 'Soundboard',
            desc: 'Add up to 50 custom sounds that anyone can play in voice channels.',
            button: 'Upload Sound',
            emptyTitle: 'No Sounds',
            emptySub: 'Get the party started by uploading some sounds.',
            accept: 'audio/*',
          };

  const freeSlots = Math.max(0, 5 - stickers.length);

  return (
    <div className="gs-pane expressions-pane" data-expression-kind={kind}>
      <div className="expressions-head">
        <div>
          <p className="expressions-desc">{copy.desc}</p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-small"
          disabled={!canManage || busy}
          onClick={() => setUploadOpen((v) => !v)}
        >
          {copy.button}
        </button>
      </div>

      {!canManage ? <p className="settings-muted">You need Manage Emojis and Stickers to change these.</p> : null}

      {uploadOpen ? (
        <div className="gs-inline gs-inline-wrap expressions-upload">
          <input aria-label="Name" placeholder="Name" value={name} disabled={!canManage} onChange={(e) => setName(e.target.value)} maxLength={32} />
          {kind === 'stickers' ? (
            <input aria-label="Description" placeholder="Description (optional)" value={desc} disabled={!canManage} onChange={(e) => setDesc(e.target.value)} />
          ) : null}
          {kind === 'soundboard' ? (
            <input aria-label="Volume" type="number" min="0" max="200" value={volume} disabled={!canManage} onChange={(e) => setVolume(e.target.value)} style={{ width: 80 }} />
          ) : null}
          <label className={`btn btn-primary btn-small ${!canManage || busy ? 'disabled' : ''}`}>
            Upload
            <input
              type="file"
              hidden
              disabled={!canManage || busy}
              aria-label="Upload file"
              accept={copy.accept}
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                upload(kind, f);
              }}
            />
          </label>
        </div>
      ) : null}

      {kind === 'emojis' ? (
        emojis.length ? (
          <div className="gs-emoji-grid">
            {emojis.map((e) => (
              <div className="gs-emoji-card" key={e.id}>
                <img src={mediaUrl(e.url)} alt={e.name} />
                <span>:{e.name}:</span>
                <button type="button" aria-label={`Delete ${e.name}`} disabled={!canManage} onClick={() => remove('emojis', e.id)}>
                  <TrashIcon size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="expressions-empty">
            <div className="expressions-empty-art" aria-hidden="true">
              <SmileIcon size={40} />
            </div>
            <div className="expressions-empty-title">{copy.emptyTitle}</div>
            <div className="expressions-empty-sub">{copy.emptySub}</div>
          </div>
        )
      ) : null}

      {kind === 'stickers' ? (
        <>
          <div className="sticker-slots">
            <div className="sticker-slots-row">
              <span className="sticker-slot-label">Free Slots</span>
              <span className="sticker-slot-count">{freeSlots}/5</span>
            </div>
            <div className="sticker-slot-grid">
              {Array.from({ length: 5 }).map((_, i) => (
                <span key={`free-${i}`} className={`sticker-slot ${i < freeSlots ? 'open' : 'used'}`} />
              ))}
            </div>
            <div className="sticker-slots-row locked">
              <span className="sticker-slot-label">Level 1</span>
              <span className="sticker-slot-count">0/1</span>
            </div>
            <div className="sticker-slot-grid">
              <span className="sticker-slot locked" title="Unlock by boosting the server" />
            </div>
            <div className="sticker-slots-row locked">
              <span className="sticker-slot-label">Level 2</span>
              <span className="sticker-slot-count">0/1</span>
            </div>
            <div className="sticker-slot-grid">
              <span className="sticker-slot locked" title="Unlock by boosting the server" />
            </div>
          </div>
          <div className="sticker-boost-banner">
            <span>Get more sticker slots by boosting this server.</span>
            <a className="btn btn-primary btn-small" href="#boosts" onClick={(e) => e.preventDefault()}>
              Get Boosted
            </a>
          </div>
          {stickers.length ? (
            <div className="gs-emoji-grid">
              {stickers.map((s) => (
                <div className="gs-emoji-card" key={s.id}>
                  <img src={mediaUrl(s.url)} alt={s.name} />
                  <span>{s.name}</span>
                  <button type="button" aria-label={`Delete ${s.name}`} disabled={!canManage} onClick={() => remove('stickers', s.id)}>
                    <TrashIcon size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="expressions-empty">
              <div className="expressions-empty-art" aria-hidden="true">
                <StickerIcon size={40} />
              </div>
              <div className="expressions-empty-title">{copy.emptyTitle}</div>
              <div className="expressions-empty-sub">{copy.emptySub}</div>
            </div>
          )}
          {builtin.length ? (
            <p className="settings-muted sticker-builtin-note">
              {builtin.length} built-in stickers are always available to everyone.
            </p>
          ) : null}
        </>
      ) : null}

      {kind === 'soundboard' ? (
        sounds.length ? (
          <div className="gs-sound-list">
            {sounds.map((s) => (
              <div className="gs-sound-row" key={s.id}>
                <VolumeIcon size={18} />
                <span className="gs-sound-name">{s.name}</span>
                <span className="settings-muted">{s.volume}%</span>
                <audio controls preload="none" src={mediaUrl(s.url)} />
                <button type="button" aria-label={`Delete ${s.name}`} disabled={!canManage} onClick={() => remove('soundboard', s.id)}>
                  <TrashIcon size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="expressions-empty">
            <div className="expressions-empty-art" aria-hidden="true">
              <VolumeIcon size={40} />
            </div>
            <div className="expressions-empty-title">{copy.emptyTitle}</div>
            <div className="expressions-empty-sub">{copy.emptySub}</div>
          </div>
        )
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onboarding / welcome / rules
// ---------------------------------------------------------------------------

function OnboardingTab({ guild, toast, reloadGuild }) {
  const [state, reload] = useAsync(() => fetchOnboarding(guild.id), [guild.id]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.data) setData(state.data);
  }, [state.data]);

  if (state.loading && !data) return <div className="gs-pane"><Spinner /></div>;
  if (!data) return <div className="gs-pane"><div className="auth-error">{state.error || 'Could not load onboarding'}</div></div>;

  const channels = (guild.channels || []).filter((c) => [0, 5, 15, 2, 13].includes(c.type));
  const guildRoles = (guild.roles || []).filter((r) => r && r.id !== guild.id);
  const prompts = Array.isArray(data.prompts) ? data.prompts : [];
  const rolePrompt = prompts.find((p) => (p.options || []).some((o) => (o.roleIds || []).length)) || null;
  const pickedRoleIds = new Set();
  (rolePrompt?.options || []).forEach((o) => (o.roleIds || []).forEach((id) => pickedRoleIds.add(String(id))));
  const rolePromptTitle = rolePrompt?.title || 'Pick your roles';

  function setRolePrompt(title, ids) {
    const others = prompts.filter((p) => p !== rolePrompt);
    if (!ids.length) {
      setData({ ...data, prompts: others });
      return;
    }
    const prompt = {
      title: (title || 'Pick your roles').slice(0, 100),
      description: 'Choose the roles that fit you',
      required: false,
      singleSelect: false,
      options: ids.map((id) => {
        const r = guildRoles.find((x) => String(x.id) === String(id));
        return { label: (r ? r.name : 'Role').slice(0, 50), description: '', channelIds: [], roleIds: [String(id)] };
      }),
    };
    setData({ ...data, prompts: [...others, prompt] });
  }

  function toggleRolePrompt(id) {
    const next = new Set(pickedRoleIds);
    if (next.has(String(id))) next.delete(String(id));
    else next.add(String(id));
    setRolePrompt(rolePromptTitle, [...next]);
  }

  const toggleDefault = (cid) => {
    const cur = Array.isArray(data.defaultChannels) ? data.defaultChannels : [];
    const ids = cur.map((c) => (typeof c === 'string' ? c : c.channelId || c.id));
    const next = ids.includes(cid) ? cur.filter((c) => (typeof c === 'string' ? c : c.channelId || c.id) !== cid) : [...cur, { channelId: cid }];
    setData({ ...data, defaultChannels: next });
  };
  const rulesText = (data.rules?.items || []).map((r) => (typeof r === 'string' ? r : r.text || r.title || '')).join('\n');

  async function save() {
    setBusy(true);
    try {
      await patchOnboarding(guild.id, {
        enabled: !!data.enabled,
        mode: data.mode || 'onboarding',
        defaultChannels: data.defaultChannels || [],
        prompts: data.prompts || [],
        welcome: { enabled: !!data.welcome?.enabled, description: data.welcome?.description || '', channels: data.welcome?.channels || [] },
        rules: { enabled: !!data.rules?.enabled, items: (data.rules?.items || []).map((r) => (typeof r === 'string' ? r : r.text || r.title || '')) },
      });
      toast('Onboarding saved', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save onboarding');
    } finally {
      setBusy(false);
    }
  }

  const updateRules = (text) =>
    setData({ ...data, rules: { ...(data.rules || {}), items: text.split('\n').map((l) => l.trim()).filter(Boolean) } });

  return (
    <div className="gs-pane">
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Onboarding</div>
          <div className="settings-row-hint">Show new members a short welcome flow and let them pick channels and roles.</div>
        </div>
        <Toggle label="Enable onboarding" checked={data.enabled} onChange={(v) => setData({ ...data, enabled: v })} />
      </div>
      <div className="field">
        <label>DEFAULT CHANNELS</label>
        <div className="gs-check-grid">
          {channels.map((c) => {
            const ids = (data.defaultChannels || []).map((x) => (typeof x === 'string' ? x : x.channelId || x.id));
            return (
              <label key={c.id} className="gs-role-toggle">
                <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggleDefault(c.id)} />
                <span>#{c.name}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Role Picker</div>
      <div className="field">
        <label htmlFor="gs-role-prompt-title">PROMPT TITLE</label>
        <input
          id="gs-role-prompt-title"
          value={rolePromptTitle}
          maxLength={100}
          data-testid="onboarding-role-prompt-title"
          onChange={(e) => setRolePrompt(e.target.value, [...pickedRoleIds])}
        />
        <div className="settings-row-hint">New members pick from the roles selected below during onboarding.</div>
      </div>
      <div className="field">
        <label>ROLES TO OFFER</label>
        {guildRoles.length ? (
          <div className="gs-check-grid" data-testid="onboarding-role-picker">
            {guildRoles.map((r) => (
              <label key={r.id} className="gs-role-toggle">
                <input
                  type="checkbox"
                  checked={pickedRoleIds.has(String(r.id))}
                  onChange={() => toggleRolePrompt(r.id)}
                />
                <RoleIcon role={r} size={15} />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
        ) : (
          <div className="settings-muted">Create a role first to offer it during onboarding.</div>
        )}
      </div>
      <div className="gs-save-row">
        <a className="btn btn-ghost btn-small" href={`/guide/${guild.id}`} target="_blank" rel="noreferrer">
          Open Server Guide
        </a>
      </div>

      <div className="settings-subhead">Welcome Screen</div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Welcome screen</div>
          <div className="settings-row-hint">Shown to members who have not sent a message yet.</div>
        </div>
        <Toggle
          label="Enable welcome screen"
          checked={!!data.welcome?.enabled}
          onChange={(v) => setData({ ...data, welcome: { ...(data.welcome || {}), enabled: v } })}
        />
      </div>
      <div className="field">
        <label htmlFor="gs-welcome-desc">WELCOME DESCRIPTION</label>
        <textarea
          id="gs-welcome-desc"
          rows={2}
          value={data.welcome?.description || ''}
          onChange={(e) => setData({ ...data, welcome: { ...(data.welcome || {}), description: e.target.value } })}
        />
      </div>

      <div className="settings-subhead">Membership Screening</div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Rules screening</div>
          <div className="settings-row-hint">New members must accept these rules before they can post.</div>
        </div>
        <Toggle label="Require rules acceptance" checked={!!data.rules?.enabled} onChange={(v) => setData({ ...data, rules: { ...(data.rules || {}), enabled: v } })} />
      </div>
      <div className="field">
        <label htmlFor="gs-rules">RULES (ONE PER LINE)</label>
        <textarea id="gs-rules" rows={5} value={rulesText} placeholder={'Be kind\nNo spam'} onChange={(e) => updateRules(e.target.value)} />
      </div>
      <div className="gs-save-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function TemplatesTab({ guild, toast, onApplied }) {
  const [state, reload] = useAsync(() => fetchTemplates(guild.id), [guild.id]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const list = Array.isArray(state.data) ? state.data : [];

  async function create() {
    setBusy(true);
    try {
      await createTemplate(guild.id, { name: name.trim() || undefined, description: description.trim() || undefined });
      setName('');
      setDescription('');
      toast('Template created', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not create the template');
    } finally {
      setBusy(false);
    }
  }

  async function remove(t) {
    try {
      await deleteTemplate(t.code);
      toast('Template deleted', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not delete the template');
    }
  }

  function copy(t) {
    try {
      navigator.clipboard.writeText(`${window.location.origin}/template/${t.code}`);
      toast('Template link copied', 'success');
    } catch {
      toast('Clipboard unavailable');
    }
  }

  return (
    <div className="gs-pane">
      <div className="settings-subhead">Create a template</div>
      <div className="gs-inline gs-inline-wrap">
        <input aria-label="Template name" placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Template description" placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={create}>
          Create Template
        </button>
      </div>
      <div className="settings-subhead">Server templates</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No templates yet. Templates snapshot your channels, roles and permissions.</div>
      ) : (
        <div className="gs-table">
          {list.map((t) => (
            <div className="gs-table-row" key={t.code}>
              <span className="gs-table-main">
                <strong>{t.name || 'Unnamed template'}</strong>
                <span className="settings-muted">{t.description || 'No description'} · {t.uses || 0} uses</span>
              </span>
              <span className="gs-invite-code">{t.code}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(t)}>
                Copy Link
              </button>
              {onApplied ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => {
                    onApplied(t.code);
                  }}
                >
                  Use
                </button>
              ) : null}
              <button type="button" className="btn btn-danger btn-small" onClick={() => remove(t)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

function EngagementTab({ guild, toast, reloadGuild, communityMode = false }) {
  const [state, reload] = useAsync(() => fetchOnboarding(guild.id), [guild.id]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.data) setData(state.data);
  }, [state.data]);

  if (state.loading && !data) {
    return (
      <div className="gs-pane">
        <Spinner size={22} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="gs-pane">
        <div className="auth-error">{state.error || 'Could not load engagement settings'}</div>
      </div>
    );
  }

  async function save() {
    setBusy(true);
    try {
      await patchOnboarding(guild.id, {
        enabled: !!data.enabled,
        mode: data.mode || 'onboarding',
        defaultChannels: data.defaultChannels || [],
        prompts: data.prompts || [],
        welcome: { ...(data.welcome || {}) },
        rules: { ...(data.rules || {}) },
      });
      toast(communityMode ? 'Community settings saved' : 'Engagement settings saved', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save engagement settings');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gs-pane">
      {communityMode ? (
        <>
          <div className="gs-notice" role="note">
            Becoming a community enables onboarding, welcome screens and discovery features for this server.
          </div>
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Enable Community</div>
              <div className="settings-row-hint">
                Community servers get onboarding, welcome screens, server discovery and announcement channels.
              </div>
            </div>
            <Toggle
              label="Enable community"
              checked={!!data.enabled}
              onChange={(v) => setData({ ...data, enabled: v })}
            />
          </div>
        </>
      ) : (
        <>
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Onboarding</div>
              <div className="settings-row-hint">
                Show new members a short welcome flow and let them pick channels and roles.
              </div>
            </div>
            <Toggle
              label="Enable onboarding"
              checked={!!data.enabled}
              onChange={(v) => setData({ ...data, enabled: v })}
            />
          </div>
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Welcome Screen</div>
              <div className="settings-row-hint">Greet new members with a welcome message and suggested channels.</div>
            </div>
            <Toggle
              label="Enable welcome screen"
              checked={!!data.welcome?.enabled}
              onChange={(v) =>
                setData({ ...data, welcome: { ...(data.welcome || {}), enabled: v } })
              }
            />
          </div>
          <div className="gs-toggle-line">
            <div>
              <div className="gs-row-title">Rules Screen</div>
              <div className="settings-row-hint">Ask members to accept your server rules before they can chat.</div>
            </div>
            <Toggle
              label="Enable rules screen"
              checked={!!data.rules?.enabled}
              onChange={(v) => setData({ ...data, rules: { ...(data.rules || {}), enabled: v } })}
            />
          </div>
        </>
      )}
      <div className="gs-save-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
}

const TAG_BADGES = ['🎮', '⚔️', '💗', '🔥', '💎', '🍀', '🌙', '⚡', '🎧', '🎨'];
const TAG_COLORS = [
  '#5865F2', '#EB459E', '#F23F43', '#F2803B', '#FEE75C',
  '#57F287', '#00A8FC', '#9B59B6', '#3BA55D', '#1E1F22',
];

function TagTab({ guild, canManage, toast, reloadGuild }) {
  const existing = Array.isArray(guild.tags) && guild.tags[0] ? String(guild.tags[0]) : '';
  const [name, setName] = useState(existing);
  const [badge, setBadge] = useState(() => {
    try {
      return localStorage.getItem('guild_tag_badge') || TAG_BADGES[0];
    } catch {
      return TAG_BADGES[0];
    }
  });
  const [color, setColor] = useState(() => {
    try {
      return localStorage.getItem('guild_tag_color') || TAG_COLORS[0];
    } catch {
      return TAG_COLORS[0];
    }
  });
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy || !canManage) return;
    const clean = name.trim().toLowerCase().slice(0, 8);
    if (!clean) {
      toast('Choose a server tag name first');
      return;
    }
    setBusy(true);
    try {
      const rest = (guild.tags || []).slice(1);
      await patchGuild(guild.id, { tags: [clean, ...rest] });
      try {
        localStorage.setItem('guild_tag_badge', badge);
        localStorage.setItem('guild_tag_color', color);
      } catch {
        /* ignore */
      }
      toast('Server tag updated', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save the server tag');
    } finally {
      setBusy(false);
    }
  }

  const previewName = name.trim().toLowerCase() || 'wumpus';

  return (
    <div className="gs-pane gs-tag-pane">
      <p className="settings-muted">
        Create a tag that your server members can display next to their name! Anyone outside your server can view your
        Server Profile through the Server Tag, and if applications are enabled, they can apply to it too.
      </p>
      <div className="gs-notice" role="note">
        Your Server Profile is private. Users will not be able to see it from a Server Tag. <a href="#" onClick={(e) => e.preventDefault()}>Learn More</a>
      </div>
      <button type="button" className="btn btn-primary gs-tag-boost" disabled>
        <GiftIcon size={16} /> Unlock with Boosting
      </button>

      <div className="gs-profile-section">
        <div className="gs-profile-section-title">Choose Name</div>
        <div className="gs-tag-name">
          <span className="gs-tag-badge" style={{ background: color }}>
            {badge}
          </span>
          <input
            id="gs-tag-name"
            aria-label="Server tag name"
            value={name}
            maxLength={4}
            placeholder="WUMP"
            disabled={!canManage}
            onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
          />
        </div>
        <div className="settings-row-hint">You may use max 4 characters, alphabet and numbers.</div>
        <div className="gs-notice" role="note">
          Unlocking your Server Tag will require all of your members to manually reapply the tag to their profile. We do
          this to prevent abuse.
        </div>
      </div>

      <div className="gs-profile-section">
        <div className="gs-profile-section-title">Choose Badge</div>
        <div className="settings-row-hint">Changing just the badge won&apos;t remove the Server Tag from members.</div>
        <div className="gs-tag-badge-grid" role="radiogroup" aria-label="Server tag badge">
          {TAG_BADGES.map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={badge === b}
              aria-label={`Badge ${b}`}
              className={`gs-tag-badge-option ${badge === b ? 'active' : ''}`}
              onClick={() => setBadge(b)}
            >
              {b}
            </button>
          ))}
        </div>
        <button type="button" className="gs-tag-show-all" onClick={() => {}}>
          Show all badges ⌄
        </button>
      </div>

      <div className="gs-profile-section">
        <div className="gs-profile-section-title">Choose Color</div>
        <div className="gs-swatch-grid gs-tag-color-grid" role="radiogroup" aria-label="Server tag colour">
          {TAG_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={`Tag colour ${c}`}
              className={`gs-swatch gs-tag-swatch ${color === c ? 'active' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
            >
              <span aria-hidden="true">{badge}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="gs-profile-section">
        <div className="gs-profile-section-title">Preview</div>
        <div className="gs-tag-preview" aria-label="Server tag chat preview">
          <div className="gs-tag-msg">
            <span className="gs-tag-avatar" />
            <div>
              <div className="gs-tag-msg-name">
                Wumpus <span className="gs-tag-chip" style={{ background: color }}>{badge} {previewName.toUpperCase()}</span>
              </div>
              <div className="gs-tag-msg-text">Check out my tag!</div>
            </div>
          </div>
          <div className="gs-tag-msg">
            <span className="gs-tag-avatar alt" />
            <div>
              <div className="gs-tag-msg-name">
                Wumpus <span className="gs-tag-chip" style={{ background: color }}>{badge} {previewName.toUpperCase()}</span>
              </div>
              <div className="gs-tag-msg-text">woah how did you get that</div>
            </div>
          </div>
          <div className="gs-tag-msg">
            <span className="gs-tag-avatar" />
            <div>
              <div className="gs-tag-msg-name">Wumpus</div>
              <div className="gs-tag-msg-text">anyone here can get it!</div>
            </div>
          </div>
        </div>
      </div>

      <div className="gs-save-row">
        <button type="button" className="btn btn-primary" disabled={!canManage || busy} onClick={save}>
          {busy ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
}

function AccessTab({ guild, toast, reloadGuild }) {
  const me = (guild.members || []).find((m) => m.user?.id === (guild.ownerId || m.user?.id));
  void me;
  const channels = (guild.channels || []).filter((c) => c.type === 0 || c.type === 5);
  const roles = (guild.roles || []).filter((r) => r && r.id !== guild.id);
  return (
    <div className="gs-pane">
      <div className="settings-muted">
        Control who can view channels and connect to voice by editing channel and role permissions.
      </div>
      <div className="settings-subhead">Text Channels</div>
      <div className="gs-table">
        {channels.length ? (
          channels.map((c) => (
            <div className="gs-table-row" key={c.id}>
              <span className="gs-table-main">
                <strong>#{c.name}</strong>
              </span>
              <span className="settings-muted">Channel permissions</span>
            </div>
          ))
        ) : (
          <div className="gs-empty">No text channels yet.</div>
        )}
      </div>
      <div className="settings-subhead">Roles</div>
      <div className="gs-table">
        {roles.length ? (
          roles.map((r) => (
            <div className="gs-table-row" key={r.id}>
              <span className="gs-table-main">
                <strong>{r.name}</strong>
                <span className="settings-muted">Role permissions</span>
              </span>
            </div>
          ))
        ) : (
          <div className="gs-empty">No custom roles yet.</div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export default function GuildSettingsModal({ guild, user, onClose, reloadGuild, onGuildUpdate, onToast, onLeave, onApplyTemplate, initialSection }) {
  const [section, setSection] = useState(initialSection || 'profile');
  const [detail, setDetail] = useState(guild);
  const toast = useCallback((text, kind = 'error') => onToast?.(text, kind), [onToast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const reload = useCallback(async () => {
    try {
      const full = await reloadGuild?.();
      if (full) setDetail(full);
      return full;
    } catch {
      return null;
    }
  }, [reloadGuild]);

  useEffect(() => {
    setDetail(guild);
  }, [guild]);

  const g = detail || guild;
  const me = useMemo(() => (g.members || []).find((m) => m.user?.id === user.id), [g, user.id]);
  const myPerms = useMemo(() => memberPermissions(g, me), [g, me]);
  const isOwner = g.ownerId === user.id;
  const canManage = isOwner || hasPerm(myPerms, 5);

  // Discord's Server Settings information architecture: grouped nav, Server
  // Profile as the landing page (no duplicate Overview).
  const tabs = [
    { id: 'profile', label: 'Server Profile', group: '', icon: <EditIcon size={18} />, show: canManage },
    { id: 'tags', label: 'Server Tag', group: '', icon: <EditIcon size={18} />, show: canManage },
    { id: 'engagement', label: 'Engagement', group: '', icon: <GiftIcon size={18} />, show: canManage },
    { id: 'boosts', label: 'Boost Perks', group: '', icon: <GiftIcon size={18} />, show: true },
    { id: 'emoji', label: 'Emoji', group: 'Expression', icon: <SmileIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'stickers', label: 'Stickers', group: 'Expression', icon: <StickerIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'soundboard', label: 'Soundboard', group: 'Expression', icon: <VolumeIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'members', label: 'Members', group: 'People', icon: <MembersIcon size={18} />, show: true },
    { id: 'roles', label: 'Roles', group: 'People', icon: <MembersIcon size={18} />, show: hasPerm(myPerms, 28) },
    { id: 'invites', label: 'Invites', group: 'People', icon: <LinkIcon size={18} />, show: hasPerm(myPerms, 0) || hasPerm(myPerms, 5) },
    { id: 'access', label: 'Access', group: 'People', icon: <MembersIcon size={18} />, show: canManage },
    { id: 'integrations', label: 'Integrations', group: 'Apps', icon: <LinkIcon size={18} />, show: true },
    { id: 'appdirectory', label: 'App Directory', group: 'Apps', icon: <SearchIcon size={18} />, show: true },
    { id: 'safety', label: 'Safety Setup', group: 'Moderation', icon: <ShieldIcon size={18} />, show: canManage },
    { id: 'audit', label: 'Audit Log', group: 'Moderation', icon: <EditIcon size={18} />, show: hasPerm(myPerms, 7) },
    { id: 'bans', label: 'Bans', group: 'Moderation', icon: <CloseIcon size={18} />, show: hasPerm(myPerms, 2) },
    { id: 'automod', label: 'AutoMod', group: 'Moderation', icon: <CheckIcon size={18} />, show: canManage },
    { id: 'community', label: 'Enable Community', group: '', icon: <MembersIcon size={18} />, show: canManage },
    { id: 'templates', label: 'Server Template', group: '', icon: <CopyIcon size={18} />, show: canManage },
  ].filter((t) => t.show);

  useEffect(() => {
    if (!tabs.some((t) => t.id === section)) setSection(tabs[0]?.id || 'members');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.length]);

  const current = tabs.find((t) => t.id === section);

  let content = null;
  if (current) {
    if (section === 'overview') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} />;
    } else if (section === 'profile') {
      content = (
        <OverviewTab
          guild={g}
          myPerms={myPerms}
          toast={toast}
          reloadGuild={reload}
          onGuildSaved={() => onGuildUpdate?.()}
          mode="profile"
          onOpenSection={setSection}
          onDeleteOrLeave={onLeave}
        />
      );
    } else if (section === 'boosts') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="boosts" />;
    } else if (section === 'safety') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="safety" />;
    } else if (section === 'discovery') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="discovery" />;
    } else if (section === 'roles') {
      content = <RolesTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'members') {
      content = <MembersTab guild={g} user={user} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'bans') {
      content = <BansTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'invites') {
      content = <InvitesTab guild={g} toast={toast} />;
    } else if (section === 'audit') {
      content = <AuditTab guild={g} toast={toast} />;
    } else if (section === 'automod') {
      content = <AutoModTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'integrations') {
      content = <IntegrationsTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'expressions' || section === 'emoji') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="emojis" />;
    } else if (section === 'stickers') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="stickers" />;
    } else if (section === 'soundboard') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="soundboard" />;
    } else if (section === 'tags') {
      content = <TagTab guild={g} canManage={canManage} toast={toast} reloadGuild={reload} />;
    } else if (section === 'vanity') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="vanity" />;
    } else if (section === 'appdirectory') {
      content = (
        <div className="gs-pane">
          <p className="settings-muted">No apps are available in the directory yet.</p>
        </div>
      );
    } else if (section === 'onboarding') {
      content = <OnboardingTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'templates') {
      content = <TemplatesTab guild={g} toast={toast} onApplied={onApplyTemplate} />;
    } else if (section === 'engagement') {
      content = <EngagementTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'access') {
      content = <AccessTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'community') {
      content = (
        <EngagementTab
          guild={g}
          toast={toast}
          reloadGuild={reload}
          communityMode
        />
      );
    }
  }

  return (
    <div className="settings-overlay gs-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="settings-card gs-card" role="dialog" aria-modal="true" aria-label="Server settings">
        <nav className="settings-nav" aria-label="Server settings sections">
          <div className="settings-nav-scroll">
            {tabs.map((t, i) => {
              const prev = tabs[i - 1];
              const showGroup = t.group && (!prev || prev.group !== t.group);
              return (
                <React.Fragment key={t.id}>
                  {showGroup ? <div className="settings-nav-group">{t.group}</div> : null}
                  <button
                    className={`settings-nav-item ${section === t.id ? 'active' : ''}`}
                    onClick={() => setSection(t.id)}
                  >
                    <span className="settings-nav-icon">{t.icon}</span>
                    <span>{t.label}</span>
                    {t.id === 'tags' ? <span className="sr-only">Server Tags</span> : null}
                    {t.id === 'boosts' ? <span className="sr-only">Boosts</span> : null}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          {onLeave ? (
            <div className="settings-nav-foot">
              <button className="btn btn-ghost btn-small gs-leave gs-leave-danger" onClick={onLeave}>
                <TrashIcon size={14} /> {g?.ownerId === user?.id ? 'Delete Server' : 'Leave Server'}
              </button>
            </div>
          ) : null}
        </nav>
        <div className="settings-content" tabIndex={0}>
          <h2 className="settings-title">{current ? current.label : 'Server Settings'}</h2>
          {current ? (
            content
          ) : (
            <div className="gs-empty">You do not have permission to view any server settings here.</div>
          )}
        </div>
        <button className="settings-close" aria-label="Close server settings" title="Close (ESC)" onClick={onClose}>
          <CloseIcon size={20} />
          <span className="settings-close-esc">ESC</span>
        </button>
      </div>
    </div>
  );
}
