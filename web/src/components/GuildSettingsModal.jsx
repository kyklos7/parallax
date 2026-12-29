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
  FileIcon,
  GearIcon,
  GiftIcon,
  LinkIcon,
  MembersIcon,
  MoreIcon,
  PlusIcon,
  RetryIcon,
  SearchIcon,
  SmileIcon,
  Spinner,
  StarIcon,
  StickerIcon,
  TrashIcon,
  VolumeIcon,
} from '../icons.jsx';
import {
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
  addMemberRole,
  patchGuild,
  patchMember,
  patchOnboarding,
  patchSound,
  removeMemberRole,
  patchRole,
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
import { searchEmojis } from '../lib/emoji.js';
import AutoModTab from './AutoModTab.jsx';
import IntegrationsTab from './IntegrationsTab.jsx';
import {
  AccessPage,
  CommunityOnboardingPage,
  EnableCommunityPage,
  ServerInsightsPage,
  ServerWebPage,
} from './ServerAdminPages.jsx';
import {
  AUDIT_ACTIONS,
  PERMISSION_DESCRIPTIONS,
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

      <div className="gs-save-row">
        <button type="submit" className="btn btn-primary" disabled={!canManage || busy || !name.trim()}>
          {busy ? 'Saving…' : saved ? (<><CheckIcon size={16} /> Saved</>) : 'Save Changes'}
        </button>
      </div>
    </form>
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
  const [tab, setTab] = useState('display');
  const [members, setMembers] = useState(guild.members || []);
  const [memberQuery, setMemberQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addPicked, setAddPicked] = useState(() => new Set());
  const [addBusy, setAddBusy] = useState(false);
  const [addConnOpen, setAddConnOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, mem] = await Promise.all([
        fetchRoles(guild.id),
        fetchMembers(guild.id).catch(() => null),
      ]);
      setRoles(Array.isArray(list) ? list : []);
      if (Array.isArray(mem)) setMembers(mem);
      else if (Array.isArray(guild.members)) setMembers(guild.members);
    } catch (err) {
      setError(err.message || 'Could not load roles');
    } finally {
      setLoading(false);
    }
  }, [guild.id, guild.members]);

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
      style: selected.style || 'solid',
    });
    setError('');
    setTab('display');
    setPermQuery('');
    setMemberQuery('');
  }, [selectedId, selected?.id]);

  async function addRole() {
    if (!canManage) return;
    try {
      const role = await createRole(guild.id, { name: 'new role', color: 0, hoist: false, mentionable: false });
      setRoles((prev) => [...prev, role]);
      setSelectedId(role.id);
      setTab('display');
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
        style: draft.style || 'solid',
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
        style: role.style || 'solid',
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

  const roleMembers = useMemo(
    () => (members || []).filter((m) => m && m.user && (m.roles || []).map(String).includes(String(selectedId))),
    [members, selectedId]
  );
  const addCandidates = useMemo(() => {
    const q = addQuery.trim().toLowerCase();
    const already = new Set(roleMembers.map((m) => String(m.user.id)));
    return (members || [])
      .filter((m) => m && m.user && !already.has(String(m.user.id)))
      .filter((m) => {
        if (!q) return true;
        return (
          String(m.user.username || '').toLowerCase().includes(q) ||
          String(m.user.displayName || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [members, roleMembers, addQuery]);
  const filteredRoleMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return roleMembers;
    return roleMembers.filter(
      (m) =>
        String(m.user.username || '').toLowerCase().includes(q) ||
        String(m.user.displayName || '').toLowerCase().includes(q)
    );
  }, [roleMembers, memberQuery]);

  async function addPickedMembers() {
    if (!selected || !addPicked.size || addBusy) return;
    setAddBusy(true);
    try {
      for (const uid of addPicked) {
        await addMemberRole(guild.id, uid, selected.id);
      }
      setAddOpen(false);
      setAddPicked(new Set());
      setAddQuery('');
      await load();
      reloadGuild?.();
      toast('Role assigned', 'success');
    } catch (err) {
      toast(err.message || 'Could not add members to this role');
    } finally {
      setAddBusy(false);
    }
  }

  async function removeRoleMember(uid) {
    if (!selected || !canManage) return;
    try {
      await removeMemberRole(guild.id, uid, selected.id);
      await load();
      reloadGuild?.();
      toast('Member removed from role', 'success');
    } catch (err) {
      toast(err.message || 'Could not remove that member');
    }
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
        <p className="gs-roles-empty-sub">Use roles to group your server members and assign permissions.</p>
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
            <small>@everyone · applies to all server members</small>
          </span>
          <span className="gs-default-perms-arrow" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
    );
  }

  const roleColor = draft ? draft.color || '#99aab5' : '#99aab5';
  const roleLabel = draft ? draft.name || 'new role' : 'new role';
  const previewStyleFor = (mode) => {
    if (mode === 'solid') return { color: roleColor };
    if (mode === 'gradient') return { color: 'transparent', background: `linear-gradient(90deg, ${roleColor}, #eb459e)`, WebkitBackgroundClip: 'text', backgroundClip: 'text' };
    return { color: '#fff', background: 'linear-gradient(90deg,#5865f2,#eb459e,#faa81a,#3ba55c)', WebkitBackgroundClip: 'text', backgroundClip: 'text' };
  };
  const roleIconPreview = draft ? draft.icon : null;
  const sampleThemes = [
    { key: 'on', cls: 'rl-prev-on' },
    { key: 'hover', cls: 'rl-prev-hover' },
    { key: 'black', cls: 'rl-prev-black' },
    { key: 'light', cls: 'rl-prev-light' },
  ];
  const permQ = permQuery.trim().toLowerCase();
  const tLabel = (id) => (id === 'display' ? 'Display' : id === 'permissions' ? 'Permissions' : id === 'links' ? 'Links' : `Manage Members (${roleMembers.length})`);

  return (
    <div className="gs-roles-layout gs-roles-v2">
      <div className="gs-roles-list gs-role-rail">
        <div className="gs-role-rail-head">
          <button type="button" className="gs-role-back" onClick={() => setSelectedId(null)}>
            <span aria-hidden="true">←</span> Back
          </button>
          <button
            type="button"
            className="gs-role-add"
            aria-label="Create role"
            title="Create Role"
            disabled={!canManage}
            onClick={addRole}
          >
            <PlusIcon size={18} />
          </button>
        </div>
        <div className="gs-role-rail-list">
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
      </div>
      <div className="gs-role-editor">
        {!selected || !draft ? (
          <div className="gs-empty">Select a role to edit its settings and permissions.</div>
        ) : (
          <>
            {error ? <div className="auth-error">{error}</div> : null}
            <div className="gs-role-editor-head">
              <div className="gs-role-editor-title">Edit Role — {selected.id === guild.id ? '@everyone' : selected.name}</div>
              <div className="gs-role-editor-actions">
                <button type="button" className="gs-role-more" aria-label="Role options" title="More">
                  <MoreIcon size={18} />
                </button>
              </div>
            </div>
            <div className="gs-role-tabs" role="tablist" aria-label="Role settings">
              {['display', 'permissions', 'links', 'manage'].map((id) => (
                <button
                  type="button"
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  className={`gs-role-tab ${tab === id ? 'active' : ''}`}
                  onClick={() => setTab(id)}
                >
                  {tLabel(id)}
                </button>
              ))}
            </div>

            {tab === 'display' ? (
              <div className="gs-role-pane" role="tabpanel" aria-label="Display">
                <div className="field">
                  <label htmlFor="gs-role-name">Role name <span className="gs-req">*</span></label>
                  <input
                    id="gs-role-name"
                    value={draft.name}
                    disabled={!canManage || selected.id === guild.id}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Role Style</label>
                  <div className="gs-role-style-grid" role="radiogroup" aria-label="Role style">
                    {[
                      { id: 'solid', label: 'Solid' },
                      { id: 'gradient', label: 'Gradient' },
                      { id: 'holographic', label: 'Holographic' },
                    ].map((st) => (
                      <button
                        type="button"
                        key={st.id}
                        role="radio"
                        aria-checked={(draft.style || 'solid') === st.id}
                        className={`gs-role-style-tile ${(draft.style || 'solid') === st.id ? 'active' : ''}`}
                        style={previewStyleFor(st.id)}
                        disabled={!canManage}
                        onClick={() => setDraft({ ...draft, style: st.id })}
                      >
                        <span className="gs-role-style-sample" style={st.id === 'solid' ? { color: roleColor } : undefined}>
                          {roleLabel}
                        </span>
                        <span className="gs-role-style-foot">{st.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="settings-row-hint">
                    Make certain roles magical. Solid, Gradient and Holographic styles are all free here.
                  </div>
                </div>
                <div className="field">
                  <label>Role color <span className="gs-req">*</span></label>
                  <div className="settings-row-hint">Members use the color of the highest role they have on the roles list.</div>
                  <div className="gs-role-color-row">
                    <span className="gs-role-color-sample" style={{ background: roleColor }}>
                      <CheckIcon size={14} />
                    </span>
                    <label className="gs-role-eyedrop">
                      <EditIcon size={14} />
                      <input
                        type="color"
                        aria-label="Custom role color"
                        value={draft.color}
                        disabled={!canManage}
                        onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                      />
                    </label>
                    <div className="gs-role-swatch-grid">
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
                    </div>
                  </div>
                </div>
                <div className="field">
                  <label>Role icon</label>
                  <div className="settings-row-hint">
                    Upload an image under 256 KB or pick a custom emoji from this server. We recommend at least 64x64
                    pixels. Members will see the icon for their highest role if they have multiple roles.
                  </div>
                  <div className="gs-role-icon-row">
                    <span className="gs-role-icon-preview" data-testid="role-icon-preview">
                      {draft.icon ? <RoleIcon icon={draft.icon} size={22} /> : <span className="gs-role-icon-none">—</span>}
                    </span>
                    <label className={`btn btn-primary btn-small ${!canManage ? 'disabled' : ''}`}>
                      Choose Image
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
                </div>
                <div className="gs-role-previews" aria-label="Role previews">
                  {sampleThemes.map((th) => (
                    <div key={th.key} className={`gs-role-preview-strip ${th.cls}`}>
                      <span className="rl-prev-avatar" aria-hidden="true" />
                      <span className="rl-prev-body">
                        <span className="rl-prev-name">
                          <span style={previewStyleFor(draft.style || 'solid')}>{roleLabel === 'new role' ? 'Wumpus' : roleLabel}</span>
                          {roleIconPreview ? <RoleIcon icon={roleIconPreview} size={14} /> : null}
                          <span className="rl-prev-time">4:38 PM</span>
                        </span>
                        <span className="rl-prev-msg">rocks are really old</span>
                      </span>
                    </div>
                  ))}
                </div>
                <div className="gs-toggle-line">
                  <div>
                    <div className="gs-row-title">Display role members separately from online members</div>
                  </div>
                  <Toggle label="Hoist role" checked={draft.hoist} disabled={!canManage} onChange={(v) => setDraft({ ...draft, hoist: v })} />
                </div>
                <div className="gs-toggle-line">
                  <div>
                    <div className="gs-row-title">Allow anyone to @mention this role</div>
                    <div className="settings-row-hint">
                      Note: Members with the "Mention @everyone, @here, and All Roles" permission will always be able to
                      ping this role.
                    </div>
                  </div>
                  <Toggle label="Mentionable" checked={draft.mentionable} disabled={!canManage} onChange={(v) => setDraft({ ...draft, mentionable: v })} />
                </div>
                <div className="gs-role-viewas">
                  <div className="gs-row-title">View Server As Role</div>
                  <div className="settings-row-hint">
                    This will let you test what actions this role can take and what channels it can see. Only available
                    to Server Owners and Admins.
                  </div>
                  <button type="button" className="btn btn-ghost btn-small" disabled>
                    View Server As Role <span aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            ) : null}

            {tab === 'permissions' ? (
              <div className="gs-role-pane" role="tabpanel" aria-label="Permissions">
                <div className="gs-perm-search-wrap">
                  <SearchIcon size={16} />
                  <input
                    className="gs-perm-search"
                    aria-label="Search permissions"
                    placeholder="Search permissions"
                    value={permQuery}
                    onChange={(e) => setPermQuery(e.target.value)}
                  />
                </div>
                <div className="gs-perms">
                  {PERMISSION_GROUPS.map((group) => {
                    const perms = group.perms.filter(
                      ([, label]) => !permQ || label.toLowerCase().includes(permQ)
                    );
                    if (!perms.length) return null;
                    return (
                      <div key={group.name} className="gs-perm-group">
                        <div className="gs-perm-group-title">
                          <span>{group.name}</span>
                          {group.name === 'General Server Permissions' && canManage ? (
                            <button
                              type="button"
                              className="gs-perm-clear"
                              onClick={() => setDraft({ ...draft, permissions: '0' })}
                            >
                              Clear permissions
                            </button>
                          ) : null}
                        </div>
                        {perms.map(([bit, label]) => (
                          <div className="gs-perm-row gs-perm-row-desc" key={`${group.name}-${bit}`}>
                            <div className="gs-perm-copy">
                              <div className="gs-perm-name">{label}</div>
                              <div className="gs-perm-desc">{PERMISSION_DESCRIPTIONS[bit] || ''}</div>
                            </div>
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
              </div>
            ) : null}

            {tab === 'links' ? (
              <div className="gs-role-pane gs-role-links" role="tabpanel" aria-label="Links">
                <div className="gs-role-links-title">Create Linked Role</div>
                <p className="gs-role-links-desc">
                  Linking a connection or app requires members to connect their accounts before being added to the
                  role. <span className="gs-link-learn">Learn more about Linked Roles.</span>
                </p>
                <button type="button" className="btn btn-primary gs-role-links-cta" onClick={() => setAddConnOpen(true)}>
                  Add requirement
                </button>
                {addConnOpen ? (
                  <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setAddConnOpen(false)}>
                    <div className="modal gs-conn-modal" role="dialog" aria-modal="true" aria-label="Add Connection">
                      <div className="gs-conn-head">
                        <h3>Add Connection</h3>
                        <button type="button" aria-label="Close" onClick={() => setAddConnOpen(false)}>
                          <CloseIcon size={18} />
                        </button>
                      </div>
                      <div className="gs-conn-grid">
                        {['Bluesky', 'Crunchyroll', 'GitHub', 'Reddit', 'X', 'Google', 'Crunchyroll', 'Amazon Music', 'Epic Games', 'Facebook', 'Roblox', 'Twitch', 'YouTube', 'Steam', 'Spotify', 'Xbox', 'PlayStation', 'Riot Games'].map((name, i) => (
                          <button
                            type="button"
                            key={`${name}-${i}`}
                            className="gs-conn-tile"
                            title={name}
                            onClick={() => {
                              toast(`${name} connection requirement added`, 'success');
                              setAddConnOpen(false);
                            }}
                          >
                            {name.slice(0, 2)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'manage' ? (
              <div className="gs-role-pane" role="tabpanel" aria-label="Manage Members">
                <div className="gs-role-members-bar">
                  <div className="gs-role-members-search">
                    <SearchIcon size={16} />
                    <input
                      aria-label="Search Members"
                      placeholder="Search Members"
                      value={memberQuery}
                      onChange={(e) => setMemberQuery(e.target.value)}
                    />
                  </div>
                  <button type="button" className="btn btn-primary btn-small" disabled={!canManage} onClick={() => setAddOpen(true)}>
                    Add Members
                  </button>
                </div>
                {filteredRoleMembers.length ? (
                  <div className="gs-role-member-list">
                    {filteredRoleMembers.map((m) => (
                      <div className="gs-role-member-row" key={m.user.id}>
                        <Avatar user={m.user} size={32} />
                        <span className="gs-role-member-copy">
                          <strong>{m.nickname || m.user.displayName || m.user.username}</strong>
                          <small>{m.user.username}</small>
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          disabled={!canManage}
                          aria-label={`Remove ${m.user.username} from role`}
                          onClick={() => removeRoleMember(m.user.id)}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="gs-role-members-empty">
                    <MembersIcon size={20} />
                    <span>
                      No members were found.{' '}
                      <button type="button" className="gs-link-learn" disabled={!canManage} onClick={() => setAddOpen(true)}>
                        Add members to this role.
                      </button>
                    </span>
                  </div>
                )}
              </div>
            ) : null}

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

      {addOpen && selected ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !addBusy && setAddOpen(false)}>
          <div className="modal gs-add-members-modal" role="dialog" aria-modal="true" aria-label="Add members">
            <div className="gs-add-members-head">
              <div>
                <h3>Add members</h3>
                <p>
                  Select up to 30 members to add to role <strong>{selected.name}</strong>
                </p>
              </div>
              <button type="button" aria-label="Close" onClick={() => !addBusy && setAddOpen(false)}>
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="gs-add-members-chips">
              {[...addPicked].map((uid) => {
                const m = members.find((x) => x.user && String(x.user.id) === String(uid));
                return (
                  <span className="gs-add-chip" key={uid}>
                    <Avatar user={m?.user || { id: uid }} size={16} />
                    <span>{m?.user?.displayName || m?.user?.username || uid}</span>
                    <button
                      type="button"
                      aria-label="Remove selection"
                      onClick={() =>
                        setAddPicked((prev) => {
                          const n = new Set(prev);
                          n.delete(uid);
                          return n;
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              <input
                autoFocus
                aria-label="Search members"
                value={addQuery}
                placeholder=""
                onChange={(e) => setAddQuery(e.target.value)}
              />
            </div>
            <div className="gs-add-members-label">Members</div>
            <div className="gs-add-members-list">
              {addCandidates.map((m) => {
                const uid = String(m.user.id);
                const on = addPicked.has(uid);
                return (
                  <label className={`gs-add-member-row ${on ? 'active' : ''}`} key={uid}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setAddPicked((prev) => {
                          const n = new Set(prev);
                          if (n.has(uid)) n.delete(uid);
                          else if (n.size < 30) n.add(uid);
                          return n;
                        })
                      }
                    />
                    <Avatar user={m.user} size={26} />
                    <span className="gs-add-member-name">{m.nickname || m.user.displayName || m.user.username}</span>
                    <span className="gs-add-member-username">{m.user.username}</span>
                  </label>
                );
              })}
              {!addCandidates.length ? <div className="gs-empty">No members found.</div> : null}
            </div>
            <div className="gs-add-members-foot">
              <button type="button" className="btn expr-btn-cancel" onClick={() => !addBusy && setAddOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!addPicked.size || addBusy} onClick={addPickedMembers}>
                {addBusy ? 'Adding…' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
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
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);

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
      setShowForm(false);
      toast('User banned', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not ban that user');
    }
  }

  const all = Array.isArray(state.data) ? state.data : [];
  const q = query.trim().toLowerCase();
  const list = q
    ? all.filter(
        (b) =>
          String(b.user.id || '').toLowerCase().includes(q) ||
          String(b.user.username || '').toLowerCase().includes(q) ||
          String(b.user.displayName || '').toLowerCase().includes(q)
      )
    : all;
  return (
    <div className="gs-pane bans-page">
      <h3 className="sa-h3">Server Ban List</h3>
      <p className="sa-sub">
        Bans by default are by account and IP. A user can circumvent an IP ban by using a proxy. Ban circumvention can be
        made very hard by enabling phone verification in <span className="sa-link">Safety Setup</span>.
      </p>
      <div className="bans-search-row">
        <div className="bans-search">
          <SearchIcon size={16} />
          <input
            aria-label="Search Bans by User Id or Username"
            placeholder="Search Bans by User Id or Username"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="button" className="btn btn-primary bans-search-btn" onClick={() => setShowForm((v) => !v)}>
          Ban
        </button>
      </div>
      {showForm ? (
        <div className="bans-form">
          <input aria-label="User ID to ban" placeholder="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} />
          <input aria-label="Ban reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" className="btn btn-danger btn-small" onClick={banById} disabled={!userId.trim()}>
            Confirm Ban
          </button>
        </div>
      ) : null}
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="bans-empty-card">
          <div className="bans-empty-art" aria-hidden="true">🔨</div>
          <div className="bans-empty-title">No Bans</div>
          <div className="bans-empty-sub">
            You haven&apos;t banned anybody... but if and when you must, do not hesitate!
          </div>
        </div>
      ) : (
        <div className="gs-table bans-table">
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
      <div className="gs-invites-table-head">
        <div className="gs-invites-head-left">
          <div className="gs-invites-title">Invites</div>
          <div className="gs-invites-desc">Create an invite link anyone can use to join, or invite friends directly.</div>
        </div>
      </div>
      <div className="settings-subhead">Active invite links</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No active invite links. Create one above to start inviting people.</div>
      ) : (
        <div className="gs-invites-table" data-testid="gs-invites-table">
          <div className="gs-invites-row gs-invites-row-head">
            <span>Inviter</span>
            <span>Invite Code</span>
            <span>Uses</span>
            <span>Expires</span>
            <span>Roles</span>
            <span />
          </div>
          {list.map((inv) => {
            const exp = inv.expiresAt ? Math.max(0, inv.expiresAt - Date.now()) : null;
            const parts = exp != null
              ? [
                  String(Math.floor(exp / 86400000)).padStart(2, '0'),
                  String(Math.floor((exp % 86400000) / 3600000)).padStart(2, '0'),
                  String(Math.floor((exp % 3600000) / 60000)).padStart(2, '0'),
                  String(Math.floor((exp % 60000) / 1000)).padStart(2, '0'),
                ]
              : null;
            return (
              <div className="gs-invites-row" key={inv.code}>
                <span className="gs-invites-inviter">
                  <Avatar user={inv.inviter || { id: inv.inviterId || inv.code, username: inv.inviter ? inv.inviter.username : '—' }} size={28} />
                  <span className="gs-invites-inviter-text">
                    <strong>{inv.inviter ? inv.inviter.displayName || inv.inviter.username : '—'}</strong>
                    <small>{inv.channel ? `#${inv.channel.name}` : '—'}</small>
                  </span>
                </span>
                <span className="gs-invite-code">{inv.code}</span>
                <span>{inv.uses || 0}</span>
                <span>{parts ? `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}` : 'Never'}</span>
                <span className="gs-invites-roles">{inv.roles ? inv.roles.map((r) => r.name || r).join(', ') : '—'}</span>
                <span className="gs-invites-row-actions">
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(inv.code)} title="Copy invite link">
                    <CopyIcon size={14} />
                  </button>
                  <button type="button" className="btn btn-danger btn-small" onClick={() => revoke(inv)}>
                    Revoke
                  </button>
                </span>
              </div>
            );
          })}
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
  const [users, setUsers] = useState([]);

  useEffect(() => {
    fetchMembers(guild.id)
      .then((m) => Array.isArray(m) && setUsers(m.filter((x) => x && x.user)))
      .catch(() => {});
  }, [guild.id]);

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
    <div className="gs-pane audit-page">
      <div className="audit-head">
        <h3 className="sa-h3">Audit Log</h3>
        <div className="audit-filters">
          <div className="audit-filter">
            <label htmlFor="audit-filter-user">Filter by User</label>
            <select id="audit-filter-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">All Users</option>
              {users.map((m) => (
                <option key={m.user.id} value={m.user.id}>
                  {m.nickname || m.user.displayName || m.user.username}
                </option>
              ))}
            </select>
          </div>
          <div className="audit-filter">
            <label htmlFor="audit-filter-action">Filter by Action</label>
            <select id="audit-filter-action" value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All Actions</option>
              {AUDIT_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {auditActionLabel(a)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      {loading ? (
        <Spinner size={22} />
      ) : error ? (
        <div className="auth-error">{error}</div>
      ) : list.length === 0 ? (
        <div className="gs-empty">No audit entries match those filters.</div>
      ) : (
        <>
          <div className="audit-list">
            {list.map((e) => {
              const actor = users.find((m) => String(m.user.id) === String(e.actorId));
              const actorName = actor ? actor.nickname || actor.user.displayName || actor.user.username : e.actorId ? 'Unknown User' : 'Parallax';
              const label = auditActionLabel(e.actionType);
              const change = e.changes && typeof e.changes === 'object' ? Object.keys(e.changes)[0] : '';
              const after = change && e.changes[change] && e.changes[change].after !== undefined ? e.changes[change].after : '';
              return (
                <div className="audit-row" key={e.id}>
                  <span className={`audit-icon audit-icon-${String(e.actionType || '').split('_')[0].toLowerCase()}`} aria-hidden="true">⚙</span>
                  <Avatar user={actor?.user || { id: e.actorId || 'system', username: actorName, displayName: actorName }} size={30} />
                  <div className="audit-copy">
                    <div className="audit-text">
                      <strong>{actorName}</strong> {label.toLowerCase()}
                      {e.targetType === 'channel' && e.targetId ? ` #${(guild.channels || []).find((c) => c.id === e.targetId)?.name || ''}` : ''}
                      {after ? ` ${typeof after === 'string' || typeof after === 'number' ? after : JSON.stringify(after)}` : ''}
                      {e.reason ? ` — ${e.reason}` : ''}
                    </div>
                    <div className="audit-time">{fmtDate(e.createdAt)}</div>
                  </div>
                  <span className="audit-chevron" aria-hidden="true">›</span>
                </div>
              );
            })}
          </div>
          {hasMore ? (
            <div className="gs-load-more">
              <button type="button" className="btn btn-ghost btn-small" disabled={loadingMore} onClick={() => load(list[list.length - 1]?.id)}>
                {loadingMore ? 'Loading…' : 'Load More'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function ExpressionsTab({ guild, myPerms, toast, initialKind = 'emojis' }) {
  const canManage = hasPerm(myPerms, 30);
  const [kind, setKind] = useState(initialKind);
  const [emojis, setEmojis] = useState([]);
  const [stickers, setStickers] = useState([]);
  const [builtin, setBuiltin] = useState([]);
  const [sounds, setSounds] = useState([]);
  const [members, setMembers] = useState(guild.members || []);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [emojiUpload, setEmojiUpload] = useState(null); // { file, url }
  const [emojiName, setEmojiName] = useState('');
  const [emojiZoom, setEmojiZoom] = useState(1);
  const [stickerUpload, setStickerUpload] = useState(null); // { file, url, name, desc }
  const [soundUpload, setSoundUpload] = useState(null); // { file, url, name, volume }
  const [editSound, setEditSound] = useState(null); // { id, name, volume }
  const [relPicker, setRelPicker] = useState(null); // 'sticker' | 'sound' | 'edit'
  const [relQuery, setRelQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hoverRow, setHoverRow] = useState(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    setKind(initialKind);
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

  // Resolve "Uploaded By" names from the member list (guild.members may be truncated).
  useEffect(() => {
    let alive = true;
    fetchMembers(guild.id)
      .then((list) => {
        if (alive && Array.isArray(list)) {
          setMembers(list);
          setMembersLoaded(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [guild.id]);

  const uploaderOf = useCallback(
    (id) => {
      if (!id) return null;
      if (id === 'system') return { id: 'system', username: 'Parallax', displayName: 'Parallax' };
      const list = members.length ? members : guild.members || [];
      const m = list.find((x) => x.user && String(x.user.id) === String(id));
      return m ? m.user : { id, username: String(id).slice(0, 8), displayName: String(id).slice(0, 8) };
    },
    [members, guild.members]
  );

  const closeModals = () => {
    setEmojiUpload(null);
    setStickerUpload(null);
    setSoundUpload(null);
    setEditSound(null);
    setRelPicker(null);
    setBusy(false);
  };

  // --- Emoji upload flow (Add Emoji modal) ---
  function pickEmojiFile(file) {
    if (!file) return;
    if (!canManage) {
      toast('You need Manage Emojis and Stickers to change these.');
      return;
    }
    const url = URL.createObjectURL(file);
    const name = String(file.name || '').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
    setEmojiZoom(1);
    setEmojiName(name.length >= 2 ? name : `${name}_emoji`.slice(0, 32));
    setEmojiUpload({ file, url });
  }

  async function finishEmoji() {
    if (!emojiUpload || busy) return;
    const clean = emojiName.trim().replace(/^:|:$/g, '');
    if (!/^[a-zA-Z0-9_]{2,32}$/.test(clean)) {
      toast('Emoji name must be 2-32 chars: letters, numbers, underscores');
      return;
    }
    setBusy(true);
    try {
      const res = await uploadGuildEmoji(guild.id, clean, emojiUpload.file);
      URL.revokeObjectURL(emojiUpload.url);
      closeModals();
      setEmojiName('');
      toast(`:${clean}: added to ${guild.name}`, 'success');
      await load();
      return res;
    } catch (err) {
      toast(err.message || 'Could not upload that emoji');
      setBusy(false);
    }
  }

  async function quickUploadEmojis(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    if (!canManage) {
      toast('You need Manage Emojis and Stickers to change these.');
      return;
    }
    setBusy(true);
    let ok = 0;
    for (const file of list) {
      const raw = String(file.name || '').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
      const name = raw.length >= 2 ? raw : `${raw}_emoji`.slice(0, 32);
      try {
        await uploadGuildEmoji(guild.id, name, file);
        ok += 1;
      } catch (err) {
        toast(err.message || `Could not upload ${file.name}`);
      }
    }
    setBusy(false);
    if (ok) {
      toast(ok === 1 ? 'Emoji uploaded' : `${ok} emojis uploaded`, 'success');
      load();
    }
  }

  // --- Sticker upload flow ---
  function pickStickerFile(file) {
    if (!file) return;
    setStickerUpload((prev) => ({
      file,
      url: URL.createObjectURL(file),
      name: (prev && prev.name) || '',
      desc: (prev && prev.desc) || '',
      rel: (prev && prev.rel) || '',
    }));
  }

  async function finishSticker() {
    if (!stickerUpload || !stickerUpload.file || busy) return;
    const name = stickerUpload.name.trim();
    if (!name) {
      toast('Give your sticker a name first');
      return;
    }
    setBusy(true);
    try {
      await uploadGuildSticker(guild.id, name.slice(0, 32), (stickerUpload.desc || '').trim().slice(0, 100), stickerUpload.file);
      URL.revokeObjectURL(stickerUpload.url);
      closeModals();
      toast('Sticker uploaded', 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not upload that sticker');
      setBusy(false);
    }
  }

  // --- Sound upload / edit flow ---
  function pickSoundFile(file) {
    if (!file) return;
    setSoundUpload((prev) => ({
      file,
      url: URL.createObjectURL(file),
      name: (prev && prev.name) || '',
      volume: (prev && prev.volume) ?? 100,
      rel: (prev && prev.rel) || '',
    }));
  }

  async function finishSound() {
    if (!soundUpload || !soundUpload.file || busy) return;
    const name = soundUpload.name.trim();
    if (!name) {
      toast('Give your sound a name first');
      return;
    }
    setBusy(true);
    try {
      await uploadSound(guild.id, name.slice(0, 32), Number(soundUpload.volume) || 100, soundUpload.file);
      URL.revokeObjectURL(soundUpload.url);
      closeModals();
      toast('Sound uploaded', 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not upload that sound');
      setBusy(false);
    }
  }

  async function saveEditSound() {
    if (!editSound || busy) return;
    const name = editSound.name.trim();
    if (!name) {
      toast('Give your sound a name first');
      return;
    }
    setBusy(true);
    try {
      await patchSound(guild.id, editSound.id, { name: name.slice(0, 32), volume: Number(editSound.volume) || 100 });
      setEditSound(null);
      toast('Sound saved', 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not save that sound');
    } finally {
      setBusy(false);
    }
  }

  async function remove(kindNow, item) {
    try {
      if (kindNow === 'emojis') await deleteGuildEmoji(guild.id, item.id);
      else if (kindNow === 'stickers') await deleteGuildSticker(guild.id, item.id);
      else await deleteSound(guild.id, item.id);
      toast('Deleted', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not delete that item');
    }
  }

  const customEmojisForPick = useMemo(
    () => [...(emojis || []), ...(builtin || [])].map((e) => ({ id: e.id, name: e.name, url: e.url })),
    [emojis, builtin]
  );
  const relResults = useMemo(() => searchEmojis(relQuery, 24), [relQuery]);
  const relCancel = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setRelPicker(null);
    setRelQuery('');
  };

  const uploading = Boolean(emojiUpload || stickerUpload || soundUpload || editSound);

  return (
    <div
      className={`gs-pane expressions-pane expressions-pane-${kind}`}
      data-expression-kind={kind}
      onDragEnter={(e) => {
        if (kind !== 'emojis' || !canManage) return;
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (kind !== 'emojis' || !canManage) return;
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        if (!dragging) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (kind !== 'emojis' || !canManage) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) quickUploadEmojis(files);
      }}
    >
      {kind === 'emojis' ? (
        <>
          <p className="expressions-desc expressions-lead">
            Add up to 50 custom emoji that anyone can use in this server. Animated GIF emoji may be used by
            members of this server.
          </p>
          <div className="expressions-head">
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={!canManage || busy}
              onClick={() => {
                const input = document.getElementById('gs-emoji-upload-input');
                if (input) input.click();
              }}
            >
              Upload Emoji
            </button>
            <input
              id="gs-emoji-upload-input"
              type="file"
              hidden
              accept="image/png,image/jpeg,image/gif,image/webp"
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                pickEmojiFile(f);
              }}
            />
          </div>
          <p className="expressions-hint">
            If you want to upload multiple emojis or skip the editor, drag and drop the file(s) onto this page. The
            emojis will be named using the file name.
          </p>
          {!canManage ? (
            <p className="settings-muted">You need Manage Emojis and Stickers to change these.</p>
          ) : null}

          {emojis.length ? (
            <>
              <div className="expr-section-head">
                <div>
                  <h3 className="expr-h3">Emoji</h3>
                  <div className="expr-slots">{Math.max(0, 50 - emojis.length)} slots available</div>
                </div>
              </div>
              <div className="expr-table">
                <div className="expr-thead">
                  <span>Image</span>
                  <span>Name</span>
                  <span>Uploaded By</span>
                  <span />
                </div>
                {emojis.map((e) => (
                  <div
                    className="expr-row"
                    key={e.id}
                    onMouseEnter={() => setHoverRow(`emoji-${e.id}`)}
                    onMouseLeave={() => setHoverRow(null)}
                  >
                    <span className="expr-cell-img">
                      <img src={mediaUrl(e.url)} alt={e.name} />
                    </span>
                    <span className="expr-cell-name">:{e.name}:</span>
                    <span className="expr-cell-by">
                      <Avatar user={uploaderOf(e.uploaderId)} size={20} />
                      <span>{uploaderOf(e.uploaderId)?.username || 'unknown'}</span>
                    </span>
                    <span className="expr-cell-actions">
                      {hoverRow === `emoji-${e.id}` || true ? (
                        <button
                          type="button"
                          className="expr-icon-btn expr-icon-btn-danger"
                          aria-label={`Delete ${e.name}`}
                          title="Delete"
                          disabled={!canManage}
                          onClick={() => remove('emojis', e)}
                        >
                          <TrashIcon size={14} />
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
              <div className="expr-section-head expr-section-head-2">
                <div>
                  <h3 className="expr-h3">Animated Emoji</h3>
                  <div className="expr-slots">50 slots available</div>
                </div>
              </div>
              <div className="expr-none">None</div>
            </>
          ) : (
            <div className="expr-empty-block">
              <div className="expr-empty-title">No Emoji</div>
              <div className="expr-empty-sub">Get the party started by uploading an emoji</div>
            </div>
          )}
          {dragging ? (
            <div className="expr-drop-overlay" aria-hidden="true">
              <div className="expr-drop-card">Drop images to upload</div>
            </div>
          ) : null}
        </>
      ) : null}

      {kind === 'stickers' ? (
        <>
          <p className="expressions-desc expressions-lead">
            Stickers can be static (JPG, PNG) or animated (APNG, GIF). Stickers must be exactly 320 x 320 pixels and no
            larger than 512KB. We will automatically resize static JPG, PNG and animated GIF stickers for you.
          </p>
          <div className="expr-free-card">
            <div className="expr-free-head">
              <div>
                <h3 className="expr-h3">Free Slots</h3>
                <div className="expr-slots">
                  {Math.max(0, 5 - stickers.length)} of 5 slots available
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={!canManage || busy}
                onClick={() => setStickerUpload({ file: null, url: '', name: '', desc: '', rel: '' })}
              >
                Upload Sticker
              </button>
            </div>
            <div className="expr-sticker-grid">
              {stickers.map((s) => (
                <div
                  className="expr-sticker-tile expr-sticker-tile-used"
                  key={s.id}
                  onMouseEnter={() => setHoverRow(`sticker-${s.id}`)}
                  onMouseLeave={() => setHoverRow(null)}
                >
                  <img src={mediaUrl(s.url)} alt={s.name} />
                  <div className="expr-sticker-name">{s.name}</div>
                  <div className="expr-sticker-by">
                    <Avatar user={uploaderOf(s.uploaderId)} size={16} />
                    <span>{uploaderOf(s.uploaderId)?.username || 'unknown'}</span>
                  </div>
                  {canManage ? (
                    <button
                      type="button"
                      className="expr-tile-del"
                      aria-label={`Delete ${s.name}`}
                      onClick={() => remove('stickers', s)}
                    >
                      <TrashIcon size={13} />
                    </button>
                  ) : null}
                </div>
              ))}
              {Array.from({ length: Math.max(0, 5 - stickers.length) }).map((_, i) => (
                <div className="expr-sticker-tile expr-sticker-tile-empty" key={`slot-${i}`}>
                  <StickerIcon size={44} />
                </div>
              ))}
            </div>
          </div>
          {builtin.length ? (
            <p className="settings-muted sticker-builtin-note">
              {builtin.length} built-in stickers are always available to everyone.
            </p>
          ) : null}
        </>
      ) : null}

      {kind === 'soundboard' ? (
        <>
          <p className="expressions-desc expressions-lead">
            Upload custom sound reactions that anyone in this server can use. All sounds are available to everyone in
            this server.
          </p>
          <div className="expressions-head">
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={!canManage || busy}
              onClick={() => setSoundUpload({ file: null, url: '', name: '', volume: 100, rel: '' })}
            >
              Upload Sound
            </button>
          </div>
          {sounds.length ? (
            <>
              <div className="expr-section-head">
                <div className="expr-slots">{Math.max(0, 8 - sounds.length)} Slots of 8 available</div>
              </div>
              <div className="expr-table expr-table-sounds">
                <div className="expr-thead">
                  <span>Emoji</span>
                  <span>Name</span>
                  <span>Uploaded By</span>
                  <span />
                </div>
                {sounds.map((s) => (
                  <div
                    className="expr-row"
                    key={s.id}
                    onMouseEnter={() => setHoverRow(`sound-${s.id}`)}
                    onMouseLeave={() => setHoverRow(null)}
                  >
                    <span className="expr-cell-img expr-cell-sound">
                      <VolumeIcon size={22} />
                    </span>
                    <span className="expr-cell-name">
                      {s.name}
                      {hoverRow === `sound-${s.id}` ? (
                        <audio className="expr-row-audio" controls autoPlay src={mediaUrl(s.url)} />
                      ) : (
                        <span className="expr-sound-wave" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                    </span>
                    <span className="expr-cell-by">
                      <Avatar user={uploaderOf(s.uploaderId)} size={20} />
                      <span>{uploaderOf(s.uploaderId)?.username || 'unknown'}</span>
                    </span>
                    <span className="expr-cell-actions">
                      {hoverRow === `sound-${s.id}` ? (
                        <>
                          <button
                            type="button"
                            className="expr-icon-btn"
                            aria-label={`Edit ${s.name}`}
                            title="Edit"
                            disabled={!canManage}
                            onClick={() => setEditSound({ id: s.id, name: s.name, volume: s.volume ?? 100, url: s.url })}
                          >
                            <EditIcon size={14} />
                          </button>
                          <button
                            type="button"
                            className="expr-icon-btn expr-icon-btn-danger"
                            aria-label={`Delete ${s.name}`}
                            title="Delete"
                            disabled={!canManage}
                            onClick={() => remove('soundboard', s)}
                          >
                            <TrashIcon size={14} />
                          </button>
                        </>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="expr-sound-empty">
              <div className="expr-empty-title">No Sounds</div>
              <div className="expr-empty-sub">Get the party started by uploading a sound</div>
            </div>
          )}
        </>
      ) : null}

      {/* ---------------- Add Emoji modal ---------------- */}
      {emojiUpload ? (
        <div className="modal-overlay expr-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && closeModals()}>
          <div className="expr-modal expr-emoji-modal" role="dialog" aria-modal="true" aria-label="Add Emoji">
            <div className="expr-modal-head">
              <button type="button" className="expr-modal-x" aria-label="Cancel" onClick={() => !busy && closeModals()}>
                <CloseIcon size={18} />
              </button>
              <div className="expr-modal-title">Add Emoji</div>
              <button
                type="button"
                className="expr-modal-x"
                aria-label="Reset zoom"
                onClick={() => setEmojiZoom(1)}
              >
                <RetryIcon size={18} />
              </button>
            </div>
            <div className="expr-emoji-body">
              <div className="expr-emoji-stage">
                <div className="expr-emoji-checker">
                  <img
                    src={emojiUpload.url}
                    alt="Emoji preview"
                    style={{ transform: `scale(${emojiZoom})` }}
                  />
                </div>
                <div className="expr-emoji-drag-hint">Drag image to reposition</div>
                <div className="expr-emoji-zoom">
                  <span className="expr-zoom-icon" aria-hidden="true">
                    <SearchIcon size={14} />
                  </span>
                  <input
                    aria-label="Zoom"
                    type="range"
                    min="0.5"
                    max="2.5"
                    step="0.05"
                    value={emojiZoom}
                    onChange={(e) => setEmojiZoom(Number(e.target.value))}
                  />
                  <span className="expr-zoom-icon" aria-hidden="true">
                    <PlusIcon size={14} />
                  </span>
                </div>
              </div>
              <div className="expr-emoji-side">
                <div className="expr-side-label">Preview</div>
                <div className="expr-emoji-previews">
                  <div className="expr-preview-tile expr-preview-dark">
                    <img src={emojiUpload.url} alt="" />
                  </div>
                  <div className="expr-preview-tile expr-preview-light">
                    <img src={emojiUpload.url} alt="" />
                  </div>
                </div>
                <label className="expr-field-label" htmlFor="gs-emoji-name">
                  Emoji name <span className="expr-req">*</span>
                </label>
                <div className="expr-input-wrap">
                  <input
                    id="gs-emoji-name"
                    className="expr-input"
                    value={emojiName}
                    maxLength={32}
                    onChange={(e) => setEmojiName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && finishEmoji()}
                  />
                  {emojiName ? (
                    <button type="button" className="expr-input-clear" aria-label="Clear name" onClick={() => setEmojiName('')}>
                      <CloseIcon size={14} />
                    </button>
                  ) : null}
                </div>
                <label className="expr-field-label">
                  Upload to <span className="expr-req">*</span>
                </label>
                <div className="expr-upload-to">
                  <img src={mediaUrl(guild.icon) || undefined} alt="" style={{ display: guild.icon ? 'block' : 'none' }} />
                  <span className="expr-upload-to-name">{guild.name}</span>
                  <span className="expr-upload-to-slots">{Math.max(0, 50 - emojis.length)} slots</span>
                </div>
                <div className="expr-modal-foot">
                  <button type="button" className="btn btn-primary expr-finish" disabled={busy} onClick={finishEmoji}>
                    {busy ? 'Uploading…' : 'Finish'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- Upload a file (Sticker) modal ---------------- */}
      {stickerUpload ? (
        <div className="modal-overlay expr-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && closeModals()}>
          <div className="expr-modal expr-sticker-modal" role="dialog" aria-modal="true" aria-label="Upload a file">
            <div className="expr-modal-head expr-modal-head-left">
              <div>
                <div className="expr-modal-title">Upload a file</div>
                <div className="expr-modal-sub">File should be APNG, JPG, PNG, or GIF (512KB max)</div>
              </div>
              <button type="button" className="expr-modal-x" aria-label="Close" onClick={() => !busy && closeModals()}>
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="expr-upload-body">
              <div className="expr-field-label">Preview</div>
              <div className="expr-sticker-preview">
                <div className="expr-preview-tile expr-preview-dark expr-preview-big">
                  {stickerUpload.url ? <img src={stickerUpload.url} alt="Sticker preview" /> : <StickerIcon size={40} />}
                </div>
                <div className="expr-preview-tile expr-preview-light expr-preview-big">
                  {stickerUpload.url ? <img src={stickerUpload.url} alt="Sticker preview" /> : <StickerIcon size={40} />}
                </div>
              </div>
              <label className="expr-field-label" htmlFor="gs-sticker-file">
                File <span className="expr-req">*</span>
              </label>
              <div className="expr-file-input">
                <FileIcon size={16} />
                <span className="expr-file-name">{stickerUpload.file ? stickerUpload.file.name : 'Choose a file'}</span>
                <label className="btn btn-small expr-browse">
                  Browse
                  <input
                    id="gs-sticker-file"
                    type="file"
                    hidden
                    accept="image/png,image/webp,image/gif,image/apng,image/jpeg"
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      pickStickerFile(f);
                    }}
                  />
                </label>
              </div>
              <label className="expr-field-label" htmlFor="gs-sticker-emoji">
                Related Emoji <span className="expr-req">*</span>
              </label>
              <button
                type="button"
                id="gs-sticker-emoji"
                className="expr-related-btn"
                onClick={() => setRelPicker(relPicker === 'sticker' ? null : 'sticker')}
              >
                {stickerUpload.rel ? (
                  <>
                    <span className="expr-related-picked">{stickerUpload.rel}</span>
                  </>
                ) : (
                  <>
                    <SmileIcon size={16} /> Click to select
                  </>
                )}
              </button>
              {relPicker === 'sticker' ? (
                <div className="expr-rel-picker">
                  <div className="expr-rel-picker-head">
                    <input
                      autoFocus
                      className="expr-input"
                      placeholder="Search emoji"
                      value={relQuery}
                      onChange={(e) => setRelQuery(e.target.value)}
                    />
                    <button type="button" className="btn btn-small btn-ghost" onClick={relCancel}>
                      Cancel
                    </button>
                  </div>
                  <div className="expr-rel-grid">
                    {relResults.map((r) => (
                      <button
                        type="button"
                        key={r.u || r.n}
                        className="expr-rel-item"
                        title={`:${r.n}:`}
                        onClick={() => {
                          setStickerUpload((prev) => (prev ? { ...prev, rel: `:${r.n}:` } : prev));
                          setRelPicker(null);
                          setRelQuery('');
                        }}
                      >
                        {r.u ? <span>{r.u}</span> : <span>{String.fromCodePoint(...String(r.n).split('-').map(Number))}</span>}
                      </button>
                    ))}
                    {customEmojisForPick
                      .filter((c) => !relQuery || c.name.toLowerCase().includes(relQuery.toLowerCase()))
                      .slice(0, 12)
                      .map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className="expr-rel-item"
                          title={`:${c.name}:`}
                          onClick={() => {
                            setStickerUpload((prev) => (prev ? { ...prev, rel: `:${c.name}:` } : prev));
                            setRelPicker(null);
                            setRelQuery('');
                          }}
                        >
                          <img src={mediaUrl(c.url)} alt={c.name} />
                        </button>
                      ))}
                  </div>
                </div>
              ) : null}
              <label className="expr-field-label" htmlFor="gs-sticker-name">
                Sticker Name <span className="expr-req">*</span>
              </label>
              <input
                id="gs-sticker-name"
                className="expr-input"
                placeholder="ex: cat hug"
                maxLength={32}
                value={stickerUpload.name}
                onChange={(e) => setStickerUpload((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
              />
              <label className="expr-field-label" htmlFor="gs-sticker-desc">
                Description
              </label>
              <textarea
                id="gs-sticker-desc"
                className="expr-textarea"
                rows={3}
                maxLength={100}
                placeholder=""
                value={stickerUpload.desc}
                onChange={(e) => setStickerUpload((prev) => (prev ? { ...prev, desc: e.target.value } : prev))}
              />
              <p className="expr-help">
                You can add a description, sometimes called alt-text, to your stickers so they're accessible to even
                more people, including those who are blind or visually impaired. Good descriptions are concise, but
                present what's in your stickers accurately enough to understand their context. Descriptions are
                optional but must be more than 1 character.
              </p>
              <div className="expr-modal-foot expr-modal-foot-split">
                <button type="button" className="btn expr-btn-cancel" onClick={() => !busy && closeModals()}>
                  Never Mind
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !stickerUpload.file || !stickerUpload.name.trim()}
                  onClick={finishSticker}
                >
                  {busy ? 'Uploading…' : 'Upload'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- Upload a Sound modal ---------------- */}
      {soundUpload ? (
        <div className="modal-overlay expr-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && closeModals()}>
          <div className="expr-modal expr-sound-modal" role="dialog" aria-modal="true" aria-label="Upload a Sound">
            <div className="expr-modal-head expr-modal-head-left">
              <div className="expr-modal-title">Upload a Sound</div>
              <button type="button" className="expr-modal-x" aria-label="Close" onClick={() => !busy && closeModals()}>
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="expr-upload-body">
              <label className="expr-field-label" htmlFor="gs-sound-file">
                File <span className="expr-req">*</span>
              </label>
              <div className="expr-file-input">
                <FileIcon size={16} />
                <span className="expr-file-name">{soundUpload.file ? soundUpload.file.name : 'Choose a file'}</span>
                <label className="btn btn-small expr-browse">
                  Browse
                  <input
                    id="gs-sound-file"
                    type="file"
                    hidden
                    accept="audio/*"
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      pickSoundFile(f);
                    }}
                  />
                </label>
              </div>
              <div className="expr-form-row">
                <div>
                  <label className="expr-field-label" htmlFor="gs-sound-name">
                    Sound Name <span className="expr-req">*</span>
                  </label>
                  <input
                    id="gs-sound-name"
                    className="expr-input"
                    placeholder="Sound Name"
                    maxLength={32}
                    value={soundUpload.name}
                    onChange={(e) => setSoundUpload((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                  />
                </div>
                <div>
                  <label className="expr-field-label" htmlFor="gs-sound-emoji">
                    Related Emoji
                  </label>
                  <button
                    type="button"
                    id="gs-sound-emoji"
                    className="expr-related-btn"
                    onClick={() => setRelPicker(relPicker === 'sound' ? null : 'sound')}
                  >
                    {soundUpload.rel ? (
                      <span className="expr-related-picked">{soundUpload.rel}</span>
                    ) : (
                      <>
                        <SmileIcon size={16} /> Click to select
                      </>
                    )}
                  </button>
                </div>
              </div>
              {relPicker === 'sound' ? (
                <div className="expr-rel-picker">
                  <div className="expr-rel-picker-head">
                    <input
                      autoFocus
                      className="expr-input"
                      placeholder="Search emoji"
                      value={relQuery}
                      onChange={(e) => setRelQuery(e.target.value)}
                    />
                    <button type="button" className="btn btn-small btn-ghost" onClick={relCancel}>
                      Cancel
                    </button>
                  </div>
                  <div className="expr-rel-grid">
                    {relResults.map((r) => (
                      <button
                        type="button"
                        key={r.u || r.n}
                        className="expr-rel-item"
                        title={`:${r.n}:`}
                        onClick={() => {
                          setSoundUpload((prev) => (prev ? { ...prev, rel: `:${r.n}:` } : prev));
                          setRelPicker(null);
                          setRelQuery('');
                        }}
                      >
                        {r.u ? <span>{r.u}</span> : <span>{String.fromCodePoint(...String(r.n).split('-').map(Number))}</span>}
                      </button>
                    ))}
                    {customEmojisForPick
                      .filter((c) => !relQuery || c.name.toLowerCase().includes(relQuery.toLowerCase()))
                      .slice(0, 12)
                      .map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className="expr-rel-item"
                          title={`:${c.name}:`}
                          onClick={() => {
                            setSoundUpload((prev) => (prev ? { ...prev, rel: `:${c.name}:` } : prev));
                            setRelPicker(null);
                            setRelQuery('');
                          }}
                        >
                          <img src={mediaUrl(c.url)} alt={c.name} />
                        </button>
                      ))}
                  </div>
                </div>
              ) : null}
              <label className="expr-field-label" htmlFor="gs-sound-volume">
                Sound Volume
              </label>
              <input
                id="gs-sound-volume"
                className="expr-slider"
                type="range"
                min="0"
                max="150"
                step="1"
                value={soundUpload.volume}
                onChange={(e) => setSoundUpload((prev) => (prev ? { ...prev, volume: Number(e.target.value) } : prev))}
              />
              <div className="expr-modal-foot expr-modal-foot-split">
                <button type="button" className="btn expr-btn-cancel" onClick={() => !busy && closeModals()}>
                  Never mind
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !soundUpload.file || !soundUpload.name.trim()}
                  onClick={finishSound}
                >
                  {busy ? 'Uploading…' : 'Upload'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- Edit Sound modal ---------------- */}
      {editSound ? (
        <div className="modal-overlay expr-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && setEditSound(null)}>
          <div className="expr-modal expr-sound-modal" role="dialog" aria-modal="true" aria-label="Edit Sound">
            <div className="expr-modal-head expr-modal-head-left">
              <div className="expr-modal-title">Edit Sound</div>
              <button type="button" className="expr-modal-x" aria-label="Close" onClick={() => !busy && setEditSound(null)}>
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="expr-upload-body">
              <label className="expr-field-label">Preview</label>
              <div className="expr-wave-preview">
                <audio controls src={mediaUrl(editSound.url)} />
                <div className="expr-wave-bars" aria-hidden="true">
                  {Array.from({ length: 48 }).map((_, i) => (
                    <i
                      key={i}
                      style={{ height: `${18 + Math.abs(Math.sin(i * 0.9)) * 46 + ((i * 7) % 11)}%` }}
                    />
                  ))}
                </div>
              </div>
              <div className="expr-form-row">
                <div>
                  <label className="expr-field-label" htmlFor="gs-edit-sound-name">
                    Sound Name <span className="expr-req">*</span>
                  </label>
                  <input
                    id="gs-edit-sound-name"
                    className="expr-input"
                    maxLength={32}
                    value={editSound.name}
                    onChange={(e) => setEditSound((prev) => ({ ...prev, name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="expr-field-label">Related Emoji</label>
                  <div className="expr-related-btn expr-related-static">
                    <SmileIcon size={16} /> :man_facepalming:
                  </div>
                </div>
              </div>
              <label className="expr-field-label" htmlFor="gs-edit-sound-volume">
                Sound Volume
              </label>
              <input
                id="gs-edit-sound-volume"
                className="expr-slider"
                type="range"
                min="0"
                max="150"
                step="1"
                value={editSound.volume}
                onChange={(e) => setEditSound((prev) => ({ ...prev, volume: Number(e.target.value) }))}
              />
              <div className="expr-modal-foot expr-modal-foot-split">
                <button type="button" className="btn expr-btn-cancel" onClick={() => !busy && setEditSound(null)}>
                  Never mind
                </button>
                <button type="button" className="btn btn-primary" disabled={busy || !editSound.name.trim()} onClick={saveEditSound}>
                  {busy ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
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
    <div className="gs-pane templates-page">
      <h3 className="sa-h3">Server Template</h3>
      <p className="sa-sub">
        A server template is an easy way to share your server setup and help anyone create a server instantly.
      </p>
      <p className="sa-sub">
        When someone uses your server template link, they create a new server pre-filled with the same channels, roles,
        permissions, and settings as yours.
      </p>
      <div className="tpl-will-card">
        <div className="tpl-will-col">
          <div className="tpl-will-title">Templates will copy:</div>
          {['Channels and channel topics', 'Roles and permissions', 'Default server settings'].map((t) => (
            <div className="tpl-will-row" key={t}>
              <span className="tpl-will-icon tpl-will-yes" aria-hidden="true"><CheckIcon size={12} /></span>
              <span>{t}</span>
            </div>
          ))}
        </div>
        <div className="tpl-will-col">
          <div className="tpl-will-title">Templates will not copy:</div>
          {['Messages or any content', 'Members or bots', 'Your server icon, or other perks'].map((t) => (
            <div className="tpl-will-row" key={t}>
              <span className="tpl-will-icon tpl-will-no" aria-hidden="true"><CloseIcon size={12} /></span>
              <span>{t}</span>
            </div>
          ))}
        </div>
      </div>
      <label className="tpl-label" htmlFor="gs-tpl-title">
        Template Title <span className="gs-req">*</span>
      </label>
      <input
        id="gs-tpl-title"
        className="tpl-input"
        placeholder="Who is this server for? E.g. School Club, Artists' Community"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={100}
      />
      <label className="tpl-label" htmlFor="gs-tpl-desc">
        Template Description
      </label>
      <textarea
        id="gs-tpl-desc"
        className="tpl-textarea"
        placeholder="What can people do in this server?"
        rows={4}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={300}
      />
      <div className="gs-save-row">
        <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={create}>
          {busy ? 'Generating…' : 'Generate Template'}
        </button>
      </div>
      {list.length ? (
        <>
          <div className="sa-section-title">Your Templates</div>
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
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onApplied(t.code)}>
                    Use
                  </button>
                ) : null}
                <button type="button" className="btn btn-danger btn-small" onClick={() => remove(t)}>
                  Delete
                </button>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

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
    { id: 'onboarding', label: 'Onboarding', group: '', icon: <EditIcon size={18} />, show: canManage && !!(g.community || g.joinMode !== 'invite') },
    { id: 'insights', label: 'Server Insights', group: '', icon: <StarIcon size={18} />, show: canManage && hasPerm(myPerms, 19) },
    { id: 'webpage', label: 'Server Web Page', group: '', icon: <LinkIcon size={18} />, show: canManage && (!!g.community || g.joinMode !== 'invite' || !!g.discoverable) },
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
    } else if (section === 'templates') {
      content = <TemplatesTab guild={g} toast={toast} onApplied={onApplyTemplate} />;
    } else if (section === 'engagement') {
      content = <EngagementTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'access') {
      content = <AccessPage guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'community') {
      content = <EnableCommunityPage guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'onboarding') {
      content = <CommunityOnboardingPage guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'insights') {
      content = <ServerInsightsPage guild={g} myPerms={myPerms} />;
    } else if (section === 'webpage') {
      content = <ServerWebPage guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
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
