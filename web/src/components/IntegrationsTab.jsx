import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createApp,
  createWebhook,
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

  if (loading) {
    return (
      <div className="gs-pane">
        <Spinner size={24} />
      </div>
    );
  }

  return (
    <div className="gs-pane integrations-tab">
      {error ? <div className="auth-error">{error}</div> : null}

      <div className="settings-subhead">Installed Apps</div>
      {installed.length === 0 ? (
        <div className="gs-empty">No apps installed in this server yet.</div>
      ) : (
        <div className="integration-list">
          {installed.map((inst) => {
            const app = inst.app || inst;
            const appId = inst.applicationId || app.applicationId || app.id;
            const cmdCount = (inst.commands || []).length;
            const open = !!expanded[`i-${appId}`];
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
                  <span className="integration-meta">
                    {cmdCount} command{cmdCount === 1 ? '' : 's'}
                  </span>
                  {canManage ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-small"
                      disabled={busy === appId}
                      onClick={() => doUninstall(app)}
                    >
                      Uninstall
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => setExpanded((p) => ({ ...p, [`i-${appId}`]: !p[`i-${appId}`] }))}
                >
                  {open ? 'Hide commands' : `View ${cmdCount} command${cmdCount === 1 ? '' : 's'}`}
                </button>
                {open ? (
                  <div className="integration-commands">
                    {cmdCount === 0 ? (
                      <span className="settings-muted">No commands registered.</span>
                    ) : (
                      (inst.commands || []).map((c) => (
                        <div key={c.id} className="integration-command">
                          <code>/{c.name}</code>
                          <span className="settings-muted">{c.description || 'No description'}</span>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="settings-subhead">App Directory</div>
      <form className="gs-inline gs-inline-wrap" onSubmit={searchApps}>
        <input
          aria-label="Search apps"
          placeholder="Search apps"
          value={appQuery}
          onChange={(e) => setAppQuery(e.target.value)}
        />
        <button type="submit" className="btn btn-ghost btn-small">
          Search
        </button>
      </form>
      {apps.length === 0 ? (
        <div className="gs-empty">No public apps yet.</div>
      ) : (
        <div className="integration-list">
          {apps.map((app) => {
            const appId = app.applicationId || app.id;
            const isInstalled = installedIds.has(appId) || installedIds.has(app.id);
            const cmdCount = (app.commands || []).length || app.commandsCount || 0;
            const open = !!expanded[`d-${appId}`];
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
                  <span className="integration-meta">
                    {cmdCount} command{cmdCount === 1 ? '' : 's'}
                  </span>
                  {isInstalled ? (
                    <span className="integration-installed">Installed</span>
                  ) : canManage ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      disabled={busy === appId}
                      onClick={() => doInstall(app)}
                    >
                      {busy === appId ? 'Installing…' : 'Install'}
                    </button>
                  ) : null}
                </div>
                {cmdCount ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => setExpanded((p) => ({ ...p, [`d-${appId}`]: !p[`d-${appId}`] }))}
                  >
                    {open ? 'Hide commands' : 'View commands'}
                  </button>
                ) : null}
                {open ? (
                  <div className="integration-commands">
                    {(app.commands || []).map((c) => (
                      <div key={c.id || c.name} className="integration-command">
                        <code>/{c.name}</code>
                        <span className="settings-muted">{c.description || 'No description'}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <details className="gs-card integration-register">
        <summary>Register a new app</summary>
        <form className="integration-register-form" onSubmit={registerApp}>
          <div className="field">
            <label htmlFor="app-new-name">APP NAME</label>
            <input
              id="app-new-name"
              value={newAppName}
              maxLength={64}
              onChange={(e) => setNewAppName(e.target.value)}
              placeholder="My Bot"
            />
          </div>
          <div className="field">
            <label htmlFor="app-new-desc">DESCRIPTION</label>
            <input
              id="app-new-desc"
              value={newAppDesc}
              maxLength={200}
              onChange={(e) => setNewAppDesc(e.target.value)}
            />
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

      <div className="settings-subhead">Webhooks</div>
      {canManage ? (
        <form className="gs-inline gs-inline-wrap" onSubmit={addWebhook}>
          <select
            aria-label="Webhook channel"
            value={webhookChannel}
            onChange={(e) => setWebhookChannel(e.target.value)}
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
          <input
            aria-label="Webhook name"
            placeholder="Webhook name"
            value={webhookName}
            maxLength={80}
            onChange={(e) => setWebhookName(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-small" disabled={busy === 'webhook' || !webhookChannel || !webhookName.trim()}>
            <PlusIcon size={14} /> Create Webhook
          </button>
        </form>
      ) : null}
      {webhooks.length === 0 ? (
        <div className="gs-empty">No webhooks in this server.</div>
      ) : (
        <div className="gs-table">
          {webhooks.map((wh) => {
            const ch = (guild.channels || []).find((c) => c.id === wh.channelId);
            const url = wh.url ? (wh.url.startsWith('http') ? wh.url : `${window.location.origin.replace('parallax.', 'parallax-api.')}${wh.url}`) : '';
            return (
              <div className="gs-table-row" key={wh.id}>
                <span className="gs-table-main">
                  <strong>{wh.name}</strong>
                  <span className="settings-muted">
                    {ch ? `#${ch.name}` : 'channel'} · created {new Date(wh.createdAt).toLocaleDateString()}
                  </span>
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(url, 'Webhook URL')}>
                  <CopyIcon size={14} /> Copy URL
                </button>
                {canManage ? (
                  <button type="button" className="btn btn-danger btn-small" onClick={() => removeWebhook(wh)}>
                    <CloseIcon size={14} /> Delete
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
