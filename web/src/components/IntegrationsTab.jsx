import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createApp,
  createWebhook,
  patchWebhook,
  deleteWebhook,
  fetchAppDirectory,
  fetchGuildApps,
  fetchGuildWebhooks,
  installApp,
  mediaUrl,
  uninstallApp,
} from '../api.js';
import { CloseIcon, CopyIcon, PlusIcon, Spinner } from '../icons.jsx';
import { hasPerm } from '../lib/constants.js';

export default function IntegrationsTab({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5);
  const [installed, setInstalled] = useState([]);
  const [installing, setInstalling] = useState([]);
  const [apps, setApps] = useState([]);
  const [webhooks, setWebhooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [appQuery, setAppQuery] = useState('');
  const [busy, setBusy] = useState(null);
  const [webhookChannel, setWebhookChannel] = useState('');
  const [webhookName, setWebhookName] = useState('');
  const [newAppName, setNewAppName] = useState('');
  const [newAppDesc, setNewAppDesc] = useState('');
  const [createdToken, setCreatedToken] = useState('');
  const [expanded, setExpanded] = useState({});
  const [error, setError] = useState('');
  const [page, setPage] = useState('list'); // list | webhooks
  const [editingWebhook, setEditingWebhook] = useState(null);
  const [whNameDraft, setWhNameDraft] = useState('');
  const [whChannelDraft, setWhChannelDraft] = useState('');
  const [creating, setCreating] = useState(false);

  const channels = useMemo(
    () => (guild.channels || []).filter((c) => [0, 5, 15].includes(c.type)),
    [guild.channels]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [inst, wh] = await Promise.all([
        fetchGuildApps(guild.id).catch(() => []),
        fetchGuildWebhooks(guild.id).catch(() => []),
      ]);
      setInstalled(Array.isArray(inst) ? inst : []);
      setWebhooks(Array.isArray(wh) ? wh : []);
      const dir = await fetchAppDirectory('').catch(() => []);
      setApps(Array.isArray(dir) ? dir : []);
    } catch (err) {
      setError(err.message || 'Could not load integrations');
    } finally {
      setLoading(false);
    }
  }, [guild.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!webhookChannel && channels.length) setWebhookChannel(channels[0].id);
  }, [channels, webhookChannel]);

  async function searchApps(e) {
    e?.preventDefault?.();
    try {
      const dir = await fetchAppDirectory(appQuery.trim());
      setApps(Array.isArray(dir) ? dir : []);
    } catch (err) {
      toast(err.message || 'Could not search apps');
    }
  }

  async function doInstall(app) {
    if (busy) return;
    setBusy(app.id);
    try {
      await installApp(app.id, guild.id);
      toast?.(`Installed ${app.name}`, 'success');
      await load();
      reloadGuild?.();
    } catch (err) {
      toast?.(err.message || 'Could not install that app');
    } finally {
      setBusy(null);
    }
  }

  async function doUninstall(app) {
    if (busy) return;
    const appId = app.applicationId || app.id;
    if (!window.confirm(`Uninstall ${app.name} from ${guild.name}? Its commands will stop working here.`)) return;
    setBusy(appId);
    try {
      await uninstallApp(appId, guild.id);
      toast?.(`Uninstalled ${app.name}`, 'success');
      await load();
      reloadGuild?.();
    } catch (err) {
      toast?.(err.message || 'Could not uninstall that app');
    } finally {
      setBusy(null);
    }
  }

  async function addWebhook(e) {
    e.preventDefault();
    if (!webhookChannel || !webhookName.trim()) return;
    setBusy('webhook');
    try {
      await createWebhook(webhookChannel, { name: webhookName.trim() });
      setWebhookName('');
      toast?.('Webhook created', 'success');
      await load();
      reloadGuild?.();
    } catch (err) {
      toast?.(err.message || 'Could not create that webhook');
    } finally {
      setBusy(null);
    }
  }

  async function removeWebhook(wh) {
    if (!window.confirm(`Delete the webhook "${wh.name}"?`)) return;
    try {
      await deleteWebhook(wh.id);
      setWebhooks((prev) => prev.filter((x) => x.id !== wh.id));
      toast?.('Webhook deleted', 'success');
      reloadGuild?.();
    } catch (err) {
      toast?.(err.message || 'Could not delete that webhook');
    }
  }

  function copy(text, label) {
    try {
      navigator.clipboard.writeText(text);
      toast?.(`${label} copied`, 'success');
    } catch {
      toast?.('Clipboard unavailable');
    }
  }

  async function registerApp(e) {
    e.preventDefault();
    if (!newAppName.trim()) return;
    setBusy('app');
    try {
      const res = await createApp({ name: newAppName.trim(), description: newAppDesc.trim() });
      setNewAppName('');
      setNewAppDesc('');
      setCreatedToken(res.token || '');
      toast?.('App created — copy its bot token now', 'success');
      await load();
    } catch (err) {
      toast?.(err.message || 'Could not create that app');
    } finally {
      setBusy(null);
    }
  }

  const installedIds = new Set(installed.map((i) => i.applicationId || i.app?.applicationId || i.app?.id || i.id));

  function startCreateWebhook() {
    setEditingWebhook(null);
    setWhNameDraft('');
    setWhChannelDraft(channels[0]?.id || '');
    setCreating(true);
  }

  async function startEditWebhook(wh) {
    setCreating(false);
    setEditingWebhook(wh);
    setWhNameDraft(wh.name || '');
    setWhChannelDraft(wh.channelId || channels[0]?.id || '');
  }

  async function saveWebhookEdit() {
    if (!editingWebhook || !whNameDraft.trim()) return;
    setBusy('webhook-edit');
    try {
      const payload = { name: whNameDraft.trim() };
      if (whChannelDraft) payload.channelId = whChannelDraft;
      await patchWebhook(editingWebhook.id, payload);
      toast?.('Webhook updated', 'success');
      setEditingWebhook(null);
      await load();
      reloadGuild?.();
    } catch (err) {
      toast?.(err.message || 'Could not update that webhook');
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="gs-pane">
        <Spinner size={24} />
      </div>
    );
  }

  const webhookUrlOf = (wh) => {
    if (!wh) return '';
    const raw = wh.url || `/api/webhooks/${wh.id}/${wh.token || ''}`;
    return raw.startsWith('http') ? raw : `${window.location.origin.replace('parallax.', 'parallax-api.')}${raw}`;
  };

  if (page === 'webhooks') {
    return (
      <div className="gs-pane integrations-tab integrations-webhooks-page">
        <div className="iw-crumb">
          <button type="button" className="iw-crumb-root" onClick={() => setPage('list')}>
            Integrations
          </button>
          <span aria-hidden="true">›</span>
          <span>Webhooks</span>
        </div>
        <p className="sa-sub">
          Webhooks are a simple way to post messages from other apps and websites into this server using internet magic.{' '}
          <span className="sa-link">Learn more</span>, or try <span className="sa-link">building one yourself</span>.
        </p>
        <div className="iw-actions">
          <button type="button" className="btn btn-primary btn-small" disabled={!canManage} onClick={startCreateWebhook}>
            New Webhook
          </button>
        </div>
        {!webhooks.length ? (
          <div className="iw-empty">
            <div className="iw-empty-title">No Webhooks</div>
            <div className="sa-sub">Create a webhook to start posting messages from other apps.</div>
          </div>
        ) : (
          <div className="iw-list">
            {webhooks.map((wh) => {
              const ch = (guild.channels || []).find((c) => c.id === wh.channelId);
              const open = editingWebhook?.id === wh.id;
              return (
                <div className="iw-webhook-card" key={wh.id}>
                  <div className="iw-wh-head">
                    <span className="iw-wh-avatar" aria-hidden="true">🤖</span>
                    <div className="iw-wh-copy">
                      <div className="iw-wh-name">{wh.name}</div>
                      <div className="iw-wh-meta">Created on {new Date(wh.createdAt).toLocaleDateString()} by {wh.creatorId || 'server'}</div>
                    </div>
                    <button type="button" className="iw-wh-toggle" aria-label={`Edit ${wh.name}`} onClick={() => (open ? setEditingWebhook(null) : startEditWebhook(wh))}>
                      ▾
                    </button>
                  </div>
                  <div className="iw-wh-posting">Posting to #{ch?.name || 'channel'}</div>
                  {open ? (
                    <div className="iw-wh-edit">
                      <div className="iw-wh-edit-avatar">
                        <span className="iw-wh-big-avatar" aria-hidden="true">🤖</span>
                        <span className="iw-wh-min-size">Minimum Size: 128x128</span>
                      </div>
                      <div className="iw-wh-fields">
                        <label className="iw-field">
                          <span>Name</span>
                          <input aria-label="Webhook name" value={whNameDraft} onChange={(e) => setWhNameDraft(e.target.value)} />
                        </label>
                        <label className="iw-field">
                          <span>Channel</span>
                          <select aria-label="Webhook channel" value={whChannelDraft} onChange={(e) => setWhChannelDraft(e.target.value)}>
                            {channels.map((c) => (
                              <option key={c.id} value={c.id}>
                                #{c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="iw-wh-buttons">
                        <button type="button" className="btn iw-wh-copy" onClick={() => copy(webhookUrlOf(wh), 'Webhook URL')}>
                          Copy Webhook URL
                        </button>
                        {canManage ? (
                          <button type="button" className="btn btn-danger btn-small" onClick={() => removeWebhook(wh)}>
                            Delete Webhook
                          </button>
                        ) : null}
                        <button type="button" className="btn btn-primary btn-small" disabled={busy === 'webhook-edit' || !whNameDraft.trim()} onClick={saveWebhookEdit}>
                          {busy === 'webhook-edit' ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="iw-wh-row">
                      <span className="iw-wh-channel">#{ch?.name || 'channel'}</span>
                      <button type="button" className="btn iw-wh-copy" onClick={() => copy(webhookUrlOf(wh), 'Webhook URL')}>
                        Copy Webhook URL
                      </button>
                      {canManage ? (
                        <button type="button" className="btn btn-danger btn-small" onClick={() => removeWebhook(wh)}>
                          Delete Webhook
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {creating ? (
          <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setCreating(false)}>
            <div className="modal iw-new-modal" role="dialog" aria-modal="true" aria-label="New Webhook">
              <div className="iw-new-head">
                <h3>New Webhook</h3>
                <button type="button" aria-label="Close" onClick={() => setCreating(false)}>
                  <CloseIcon size={18} />
                </button>
              </div>
              <form onSubmit={(e) => { e.preventDefault(); addWebhook(e).then(() => setCreating(false)); }}>
                <label className="iw-field">
                  <span>Name</span>
                  <input aria-label="Webhook name" placeholder="Captain Hook" value={webhookName} maxLength={80} onChange={(e) => setWebhookName(e.target.value)} />
                </label>
                <label className="iw-field">
                  <span>Channel</span>
                  <select aria-label="Webhook channel" value={webhookChannel} onChange={(e) => setWebhookChannel(e.target.value)}>
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="iw-new-foot">
                  <button type="button" className="btn expr-btn-cancel" onClick={() => setCreating(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={busy === 'webhook' || !webhookName.trim()}>
                    {busy === 'webhook' ? 'Creating…' : 'Create Webhook'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const webhooksCount = webhooks.length;
  const installedCount = installed.length;

  return (
    <div className="gs-pane integrations-tab">
      {error ? <div className="auth-error">{error}</div> : null}
      <h3 className="sa-h3">Integrations</h3>
      <p className="sa-sub">
        Customize your server with integrations. Manage webhooks, followed channels and apps, as well as Twitch and
        YouTube settings for creators. <span className="sa-link">Learn more about managing integrations.</span>
      </p>
      <div className="ig-cards">
        <div className="ig-card">
          <span className="ig-card-icon" aria-hidden="true">⚙</span>
          <div className="ig-card-copy">
            <div className="ig-card-title">Webhooks</div>
            <div className="ig-card-sub">{webhooksCount} webhook{webhooksCount === 1 ? '' : 's'}</div>
          </div>
          <button type="button" className="btn btn-primary btn-small" onClick={() => setPage('webhooks')}>
            Create Webhook
          </button>
        </div>
        <div className="ig-card">
          <span className="ig-card-icon" aria-hidden="true">⇄</span>
          <div className="ig-card-copy">
            <div className="ig-card-title">Channels Followed</div>
            <div className="ig-card-sub">0 channels</div>
          </div>
          <button type="button" className="btn btn-primary btn-small" onClick={() => toast?.('Follow announcements from other servers from a channel’s Integrations menu', 'success')}>
            Learn More
          </button>
        </div>
      </div>
      <div className="sa-section-title">Bots and Apps</div>
      {installedCount === 0 && apps.length === 0 ? (
        <div className="ig-apps-empty">
          <div className="ig-apps-art" aria-hidden="true">🔍</div>
          <div className="ig-apps-title">You don&apos;t have any apps yet!</div>
          <div className="ig-apps-sub">
            Visit the <span className="sa-link">App Directory</span> to add apps to your server
          </div>
        </div>
      ) : (
        <>
          {installed.length ? (
            <div className="integration-list">
              {installed.map((inst) => {
                const app = inst.app || inst;
                const appId = inst.applicationId || app.applicationId || app.id;
                const cmdCount = (inst.commands || []).length;
                return (
                  <div className="gs-card integration-card" key={appId}>
                    <div className="integration-head">
                      <span className="integration-icon">
                        {app.icon ? <img src={mediaUrl(app.icon)} alt="" /> : (app.name || '?').slice(0, 1).toUpperCase()}
                      </span>
                      <span className="integration-main">
                        <strong>{app.name}</strong>
                        <span className="settings-muted">{app.description || 'Installed app'}</span>
                      </span>
                      <span className="integration-meta">{cmdCount} command{cmdCount === 1 ? '' : 's'}</span>
                      {canManage ? (
                        <button type="button" className="btn btn-danger btn-small" disabled={busy === appId} onClick={() => doUninstall(app)}>
                          Uninstall
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          {apps.length ? (
            <>
              <div className="settings-subhead">App Directory</div>
              <form className="gs-inline gs-inline-wrap" onSubmit={searchApps}>
                <input aria-label="Search apps" placeholder="Search apps" value={appQuery} onChange={(e) => setAppQuery(e.target.value)} />
                <button type="submit" className="btn btn-ghost btn-small">Search</button>
              </form>
              <div className="integration-list">
                {apps.map((app) => {
                  const appId = app.applicationId || app.id;
                  const isInstalled = installedIds.has(appId) || installedIds.has(app.id);
                  return (
                    <div className="gs-card integration-card" key={app.id}>
                      <div className="integration-head">
                        <span className="integration-icon">
                          {app.icon ? <img src={mediaUrl(app.icon)} alt="" /> : (app.name || '?').slice(0, 1).toUpperCase()}
                        </span>
                        <span className="integration-main">
                          <strong>{app.name}</strong>
                          <span className="settings-muted">{app.description || 'A Parallax app'}</span>
                        </span>
                        {isInstalled ? (
                          <span className="integration-installed">Installed</span>
                        ) : canManage ? (
                          <button type="button" className="btn btn-primary btn-small" disabled={busy === appId} onClick={() => doInstall(app)}>
                            {busy === appId ? 'Installing…' : 'Install'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </>
      )}
      <details className="gs-card integration-register">
        <summary>Register a new app</summary>
        <form className="integration-register-form" onSubmit={registerApp}>
          <div className="field">
            <label htmlFor="app-new-name">APP NAME</label>
            <input id="app-new-name" value={newAppName} maxLength={64} onChange={(e) => setNewAppName(e.target.value)} placeholder="My Bot" />
          </div>
          <div className="field">
            <label htmlFor="app-new-desc">DESCRIPTION</label>
            <input id="app-new-desc" value={newAppDesc} maxLength={200} onChange={(e) => setNewAppDesc(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary btn-small" disabled={busy === 'app' || !newAppName.trim()}>
            {busy === 'app' ? 'Creating…' : 'Create App'}
          </button>
        </form>
        {createdToken ? (
          <div className="integration-token-note">
            <strong>Bot token (shown once):</strong>
            <code>{createdToken}</code>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(createdToken, 'Bot token')}>
              <CopyIcon size={14} /> Copy
            </button>
          </div>
        ) : null}
      </details>
    </div>
  );
}
