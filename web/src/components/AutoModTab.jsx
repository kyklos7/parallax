import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createAutomodRule,
  deleteAutomodRule,
  fetchAutomodAlerts,
  fetchAutomodRules,
  patchAutomodRule,
  patchGuild,
} from '../api.js';
import { Spinner, TrashIcon, EditIcon, CheckIcon } from '../icons.jsx';

const TRIGGERS = [
  ['KEYWORD', 'Keyword', 'Flag messages containing specific words.'],
  ['KEYWORD_PRESET', 'Keyword preset', 'Flag common profanity, sexual or slur presets.'],
  ['MENTION_SPAM', 'Mention spam', 'Flag messages with too many mentions.'],
  ['SPAM', 'Spam', 'Flag rapid-fire messages.'],
  ['LINK', 'Link', 'Flag links, with an optional allowlist.'],
  ['REGEX', 'Regex', 'Flag messages matching a pattern.'],
];

const ACTIONS = [
  ['BLOCK_MESSAGE', 'Block message', 'Stop the message from being posted.'],
  ['ALERT', 'Send alert', 'Notify moderators in the alert channel.'],
  ['TIMEOUT', 'Timeout user', 'Temporarily stop the user from posting.'],
];

const PRESET_LABELS = { 1: 'Profanity', 2: 'Sexual content', 3: 'Slurs' };

function splitList(value) {
  return String(value || '')
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function emptyDraft() {
  return {
    name: '',
    triggerType: 'KEYWORD',
    enabled: true,
    keywords: '',
    allowList: '',
    presets: [1],
    mentionTotalLimit: 5,
    raid: false,
    frequency: 5,
    cooldownSeconds: 10,
    patterns: '',
    actions: ['BLOCK_MESSAGE'],
    timeoutSeconds: 300,
    exemptRoles: [],
    exemptChannels: [],
  };
}

function draftFromRule(rule) {
  const md = rule.triggerMetadata || {};
  return {
    name: rule.name || '',
    triggerType: rule.triggerType || 'KEYWORD',
    enabled: !!rule.enabled,
    keywords: (md.keywords || []).join(', '),
    allowList: (md.allowList || []).join(', '),
    presets: md.presets || [1],
    mentionTotalLimit: md.mentionTotalLimit || 5,
    raid: !!md.mentionRaidProtectionEnabled,
    frequency: md.frequency || 5,
    cooldownSeconds: md.cooldownSeconds || 10,
    patterns: (md.patterns || []).join(', '),
    actions: (rule.actions || []).map((a) => a.type),
    timeoutSeconds: ((rule.actions || []).find((a) => a.type === 'TIMEOUT') || {}).durationSeconds || 300,
    exemptRoles: rule.exemptRoles || [],
    exemptChannels: rule.exemptChannels || [],
  };
}

function draftPayload(d) {
  const meta = {};
  if (d.triggerType === 'KEYWORD') {
    meta.keywords = splitList(d.keywords);
    const allow = splitList(d.allowList);
    if (allow.length) meta.allowList = allow;
  } else if (d.triggerType === 'KEYWORD_PRESET') {
    meta.presets = d.presets.map(Number);
  } else if (d.triggerType === 'MENTION_SPAM') {
    meta.mentionTotalLimit = Number(d.mentionTotalLimit) || 5;
    meta.mentionRaidProtectionEnabled = !!d.raid;
  } else if (d.triggerType === 'SPAM') {
    meta.frequency = Number(d.frequency) || 5;
    meta.cooldownSeconds = Number(d.cooldownSeconds) || 10;
  } else if (d.triggerType === 'LINK') {
    meta.allowList = splitList(d.allowList);
  } else if (d.triggerType === 'REGEX') {
    meta.patterns = splitList(d.patterns);
  }
  const actions = d.actions.map((type) =>
    type === 'TIMEOUT' ? { type, durationSeconds: Math.max(1, Number(d.timeoutSeconds) || 300) } : { type }
  );
  return {
    name: d.name.trim() || `${d.triggerType} rule`,
    triggerType: d.triggerType,
    triggerMetadata: meta,
    actions,
    enabled: !!d.enabled,
    eventType: 'MESSAGE_SEND',
    exemptRoles: d.exemptRoles,
    exemptChannels: d.exemptChannels,
  };
}


const PRESET_CARDS = [
  {
    id: 'mention-spam',
    icon: '@',
    title: 'Block Mention Spam',
    body: 'Block messages with an excessive # of role and user mentions',
    chips: ['block message', 'send alert', 'timeout member'],
    button: 'Set Up',
    draft: () => ({
      ...emptyDraft(),
      name: 'Block Mention Spam',
      triggerType: 'MENTION_SPAM',
      actions: ['BLOCK_MESSAGE', 'ALERT', 'TIMEOUT'],
    }),
  },
  {
    id: 'spam',
    icon: '☺',
    title: 'Block Suspected Spam Content',
    body: 'Monitor messages, Forum posts, and threads for potentially spammy content or activity. (Support for English only)',
    chips: ['block message', 'send alert'],
    button: 'Set Up',
    draft: () => ({ ...emptyDraft(), name: 'Block Suspected Spam Content', triggerType: 'SPAM', actions: ['BLOCK_MESSAGE', 'ALERT'] }),
  },
  {
    id: 'flagged',
    icon: '≡',
    title: 'Block Commonly Flagged Words',
    body: 'Flag messages that contain profanity and more. (Support for English only)',
    chips: ['block message', 'send alert'],
    button: 'Set Up',
    draft: () => ({
      ...emptyDraft(),
      name: 'Block Commonly Flagged Words',
      triggerType: 'KEYWORD_PRESET',
      presets: [1, 2, 3],
      actions: ['BLOCK_MESSAGE', 'ALERT'],
    }),
  },
  {
    id: 'custom',
    icon: '≡+',
    title: 'Block Custom Words',
    body: 'Create your own filter to block specific language from your server.',
    chips: ['block message', 'send alert', 'timeout member'],
    button: 'Create',
    draft: () => ({
      ...emptyDraft(),
      name: 'Block Custom Words',
      triggerType: 'KEYWORD',
      actions: ['BLOCK_MESSAGE', 'ALERT', 'TIMEOUT'],
    }),
  },
];

function actionLabel(a) {
  const map = { BLOCK_MESSAGE: 'Block', ALERT: 'Alert', TIMEOUT: 'Timeout' };
  return map[a.type] || a.type;
}

export default function AutoModTab({ guild, toast, reloadGuild }) {
  const [rules, setRules] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // rule id or 'new'
  const [draft, setDraft] = useState(emptyDraft());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [alertChannel, setAlertChannel] = useState(guild.automodAlertChannelId || '');

  const channels = useMemo(
    () => (guild.channels || []).filter((c) => c.type !== 4 && c.type !== 11 && c.type !== 12),
    [guild.channels]
  );
  const roles = useMemo(() => (guild.roles || []).filter((r) => r.id !== guild.id), [guild.roles, guild.id]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, logs] = await Promise.all([
        fetchAutomodRules(guild.id),
        fetchAutomodAlerts(guild.id, { limit: 20 }).catch(() => []),
      ]);
      setRules(Array.isArray(list) ? list : []);
      setAlerts(Array.isArray(logs) ? logs : []);
    } catch (err) {
      setError(err.message || 'Could not load AutoMod rules');
    } finally {
      setLoading(false);
    }
  }, [guild.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setAlertChannel(guild.automodAlertChannelId || '');
  }, [guild.id, guild.automodAlertChannelId]);

  function startNew() {
    setEditing('new');
    setDraft(emptyDraft());
    setError('');
  }

  function startPreset(card) {
    setEditing('new');
    setDraft(card.draft());
    setError('');
  }

  function startEdit(rule) {
    setEditing(rule.id);
    setDraft(draftFromRule(rule));
    setError('');
  }

  function toggleAction(type) {
    setDraft((d) => {
      const has = d.actions.includes(type);
      const next = has ? d.actions.filter((x) => x !== type) : [...d.actions, type];
      return { ...d, actions: next.length ? next : [type] };
    });
  }

  function toggleId(field, id) {
    setDraft((d) => {
      const list = d[field] || [];
      return { ...d, [field]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
    });
  }

  async function saveRule() {
    if (busy || !draft.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const payload = draftPayload(draft);
      if (editing === 'new') {
        const created = await createAutomodRule(guild.id, payload);
        setRules((prev) => [...prev, created]);
        toast('AutoMod rule created', 'success');
      } else {
        const updated = await patchAutomodRule(guild.id, editing, payload);
        setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        toast('AutoMod rule updated', 'success');
      }
      setEditing(null);
      setDraft(emptyDraft());
      reloadGuild?.();
    } catch (err) {
      setError(err.message || 'Could not save that rule');
    } finally {
      setBusy(false);
    }
  }

  async function removeRule(rule) {
    if (!window.confirm(`Delete the AutoMod rule "${rule.name}"?`)) return;
    try {
      await deleteAutomodRule(guild.id, rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      if (editing === rule.id) setEditing(null);
      toast('AutoMod rule deleted', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not delete that rule');
    }
  }

  async function toggleEnabled(rule) {
    try {
      const updated = await patchAutomodRule(guild.id, rule.id, { enabled: !rule.enabled });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      toast(err.message || 'Could not update that rule');
    }
  }

  async function saveAlertChannel(value) {
    setAlertChannel(value);
    try {
      await patchGuild(guild.id, { automodAlertChannelId: value || null });
      toast(value ? 'AutoMod alert channel saved' : 'AutoMod alerts disabled', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save the alert channel');
    }
  }

  if (loading) {
    return (
      <div className="gs-pane">
        <Spinner size={24} />
      </div>
    );
  }

  const metaFields = (
    <>
      {draft.triggerType === 'KEYWORD' ? (
        <>
          <div className="field">
            <label htmlFor="am-keywords">KEYWORDS (COMMA OR NEWLINE SEPARATED)</label>
            <textarea
              id="am-keywords"
              rows={2}
              value={draft.keywords}
              placeholder="badword, another phrase"
              onChange={(e) => setDraft({ ...draft, keywords: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="am-allow">ALLOW LIST (OPTIONAL)</label>
            <input
              id="am-allow"
              value={draft.allowList}
              placeholder="words that bypass the rule"
              onChange={(e) => setDraft({ ...draft, allowList: e.target.value })}
            />
          </div>
        </>
      ) : null}
      {draft.triggerType === 'KEYWORD_PRESET' ? (
        <div className="field">
          <label>PRESETS</label>
          <div className="am-check-row">
            {[1, 2, 3].map((p) => (
              <label key={p} className="am-check">
                <input
                  type="checkbox"
                  checked={draft.presets.includes(p)}
                  onChange={() =>
                    setDraft({
                      ...draft,
                      presets: draft.presets.includes(p) ? draft.presets.filter((x) => x !== p) : [...draft.presets, p],
                    })
                  }
                />
                {PRESET_LABELS[p]}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      {draft.triggerType === 'MENTION_SPAM' ? (
        <>
          <div className="field">
            <label htmlFor="am-mentions">MENTION LIMIT</label>
            <input
              id="am-mentions"
              type="number"
              min={1}
              max={50}
              value={draft.mentionTotalLimit}
              onChange={(e) => setDraft({ ...draft, mentionTotalLimit: e.target.value })}
            />
          </div>
          <label className="am-check">
            <input type="checkbox" checked={draft.raid} onChange={(e) => setDraft({ ...draft, raid: e.target.checked })} />
            Mention raid protection
          </label>
        </>
      ) : null}
      {draft.triggerType === 'SPAM' ? (
        <div className="am-inline-fields">
          <div className="field">
            <label htmlFor="am-freq">MESSAGES</label>
            <input
              id="am-freq"
              type="number"
              min={1}
              max={100}
              value={draft.frequency}
              onChange={(e) => setDraft({ ...draft, frequency: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="am-cool">WITHIN SECONDS</label>
            <input
              id="am-cool"
              type="number"
              min={1}
              max={3600}
              value={draft.cooldownSeconds}
              onChange={(e) => setDraft({ ...draft, cooldownSeconds: e.target.value })}
            />
          </div>
        </div>
      ) : null}
      {draft.triggerType === 'LINK' ? (
        <div className="field">
          <label htmlFor="am-link-allow">ALLOWED DOMAINS (COMMA SEPARATED)</label>
          <input
            id="am-link-allow"
            value={draft.allowList}
            placeholder="example.com, youtube.com"
            onChange={(e) => setDraft({ ...draft, allowList: e.target.value })}
          />
        </div>
      ) : null}
      {draft.triggerType === 'REGEX' ? (
        <div className="field">
          <label htmlFor="am-patterns">PATTERNS (COMMA OR NEWLINE SEPARATED)</label>
          <textarea
            id="am-patterns"
            rows={2}
            value={draft.patterns}
            placeholder="\\b(?:bad|worse)\\b"
            onChange={(e) => setDraft({ ...draft, patterns: e.target.value })}
          />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="gs-pane automod-tab">
      <h3 className="sa-h3">AutoMod</h3>
      <p className="sa-sub">
        Give your mods a break while keeping your server safe! Set up filters to moderate content and automate a custom
        response when they&rsquo;re found, and AutoMod will make it happen. <span className="sa-link">Learn More</span>
      </p>
      {!editing ? (
        <>
          <div className="sa-section-title">Content</div>
          <div className="am-presets">
            {PRESET_CARDS.map((card) => (
              <div className="am-preset-card" key={card.id}>
                <span className="am-preset-icon" aria-hidden="true">{card.icon}</span>
                <div className="am-preset-copy">
                  <div className="am-preset-title">{card.title}</div>
                  <div className="am-preset-body">{card.body}</div>
                  <div className="am-preset-chips">
                    {card.chips.map((c) => (
                      <span className="am-preset-chip" key={c}>{c}</span>
                    ))}
                  </div>
                </div>
                <button type="button" className="btn btn-primary btn-small" onClick={() => startPreset(card)}>
                  {card.button}
                </button>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <div className="gs-card">
        <div className="gs-card-head">Alert Channel</div>
        <div className="gs-inline gs-inline-wrap">
          <select
            aria-label="AutoMod alert channel"
            value={alertChannel}
            onChange={(e) => saveAlertChannel(e.target.value)}
          >
            <option value="">No alert channel</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
          <span className="settings-muted">Moderators get a ping here when a rule fires.</span>
        </div>
      </div>

      <div className="gs-inline gs-automod-head">
        <div className="settings-subhead">Your Rules</div>
        <button type="button" className="btn btn-primary btn-small" onClick={startNew}>
          Create Rule
        </button>
      </div>

      {editing ? (
        <div className="gs-card am-editor">
          <div className="gs-card-head">{editing === 'new' ? 'New AutoMod Rule' : 'Edit AutoMod Rule'}</div>
          {error ? <div className="auth-error">{error}</div> : null}
          <div className="field">
            <label htmlFor="am-name">NAME</label>
            <input
              id="am-name"
              value={draft.name}
              placeholder="Block bad words"
              maxLength={100}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="am-trigger">TRIGGER</label>
            <select
              id="am-trigger"
              value={draft.triggerType}
              onChange={(e) => setDraft({ ...draft, triggerType: e.target.value })}
            >
              {TRIGGERS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <span className="settings-row-hint">{TRIGGERS.find((t) => t[0] === draft.triggerType)?.[2]}</span>
          </div>
          {metaFields}
          <div className="field">
            <label>ACTIONS</label>
            <div className="am-check-row">
              {ACTIONS.map(([id, label, hint]) => (
                <label key={id} className="am-check am-check-wide" title={hint}>
                  <input type="checkbox" checked={draft.actions.includes(id)} onChange={() => toggleAction(id)} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          {draft.actions.includes('TIMEOUT') ? (
            <div className="field">
              <label htmlFor="am-timeout">TIMEOUT DURATION (SECONDS)</label>
              <input
                id="am-timeout"
                type="number"
                min={1}
                max={2419200}
                value={draft.timeoutSeconds}
                onChange={(e) => setDraft({ ...draft, timeoutSeconds: e.target.value })}
              />
            </div>
          ) : null}
          <div className="field">
            <label>EXEMPT ROLES</label>
            <div className="am-pick-list">
              {roles.length === 0 ? (
                <span className="settings-muted">No roles to exempt.</span>
              ) : (
                roles.map((r) => (
                  <label key={r.id} className="am-check">
                    <input type="checkbox" checked={draft.exemptRoles.includes(r.id)} onChange={() => toggleId('exemptRoles', r.id)} />
                    {r.name}
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="field">
            <label>EXEMPT CHANNELS</label>
            <div className="am-pick-list">
              {channels.map((c) => (
                <label key={c.id} className="am-check">
                  <input
                    type="checkbox"
                    checked={draft.exemptChannels.includes(c.id)}
                    onChange={() => toggleId('exemptChannels', c.id)}
                  />
                  #{c.name}
                </label>
              ))}
            </div>
          </div>
          <label className="am-check">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
            Rule enabled
          </label>
          <div className="gs-save-row gs-save-split">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setEditing(null);
                setDraft(emptyDraft());
                setError('');
              }}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !draft.name.trim()} onClick={saveRule}>
              {busy ? 'Saving…' : editing === 'new' ? 'Create Rule' : 'Save Rule'}
            </button>
          </div>
        </div>
      ) : null}

      {rules.length === 0 ? (
        <div className="gs-empty">No AutoMod rules yet. Create one to filter spam, links or keywords.</div>
      ) : (
        <div className="am-rules">
          {rules.map((r) => (
            <div className="gs-card am-rule" key={r.id}>
              <div className="am-rule-head">
                <strong>{r.name}</strong>
                <span className="am-rule-trigger">{r.triggerType.replace(/_/g, ' ').toLowerCase()}</span>
                <span className="am-rule-actions">
                  {(r.actions || []).map((a) => (
                    <span key={a.type} className="am-action-chip">
                      {actionLabel(a)}
                      {a.type === 'TIMEOUT' ? ` ${a.durationSeconds}s` : ''}
                    </span>
                  ))}
                </span>
                <span className="am-rule-spacer" />
                <label className="am-switch" title={r.enabled ? 'Enabled' : 'Disabled'}>
                  <input type="checkbox" checked={!!r.enabled} onChange={() => toggleEnabled(r)} />
                  <span>{r.enabled ? 'On' : 'Off'}</span>
                </label>
                <button type="button" className="icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => startEdit(r)}>
                  <EditIcon size={16} />
                </button>
                <button type="button" className="icon-btn" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => removeRule(r)}>
                  <TrashIcon size={16} />
                </button>
              </div>
              {r.exemptRoles?.length || r.exemptChannels?.length ? (
                <div className="settings-muted am-rule-exempt">
                  Exempt: {r.exemptRoles?.length || 0} role{r.exemptRoles?.length === 1 ? '' : 's'},{' '}
                  {r.exemptChannels?.length || 0} channel{r.exemptChannels?.length === 1 ? '' : 's'}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {alerts.length ? (
        <>
          <div className="settings-subhead">Recent Alerts</div>
          <div className="gs-audit-list">
            {alerts.map((a) => {
              const rule = rules.find((r) => r.id === a.ruleId);
              const ch = (guild.channels || []).find((c) => c.id === a.channelId);
              return (
                <div className="gs-audit-row" key={a.id}>
                  <div className="gs-audit-head">
                    <strong>{rule ? rule.name : 'AutoMod'}</strong>
                    <span className="settings-muted">{a.actionType || ''}</span>
                    <span className="settings-muted">{new Date(a.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="gs-audit-meta">
                    {ch ? `#${ch.name}` : 'channel'} · {a.matched ? `matched: ${a.matched}` : 'triggered'}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
