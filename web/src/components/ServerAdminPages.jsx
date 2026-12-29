import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyCommunityDefaults as apiPostCommunityDefaults,
  createChannel,
  fetchInsights,
  fetchOnboarding,
  mediaUrl,
  patchGuild,
  patchOnboarding,
} from '../api.js';
import {
  CheckIcon,
  CloseIcon,
  HashIcon,
  MembersIcon,
  PlusIcon,
  Spinner,
  VolumeIcon,
} from '../icons.jsx';
import { hasPerm } from '../lib/constants.js';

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

/* ------------------------------------------------------------------------- */
/* Access page                                                               */
/* ------------------------------------------------------------------------- */

const EXAMPLE_RULES = [
  'Be civil and respectful',
  'No spam or self-promotion',
  'No age-restricted or obscene content',
  'Help keep things safe',
];

const EXAMPLE_QUESTIONS = [
  'Do you play any of the same games as us?',
  'How did you find us?',
  'What makes you unique?',
];

export function AccessPage({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5) || guild.ownerId;
  const [joinMode, setJoinMode] = useState(guild.joinMode || 'invite');
  const [applyProfile, setApplyProfile] = useState(!!guild.applyFromProfile);
  const [busy, setBusy] = useState(false);
  const [state, reload] = useAsyncSafe(() => fetchOnboarding(guild.id), [guild.id]);
  const [data, setData] = useState({ enabled: false, items: [] });
  const [newRule, setNewRule] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [questions, setQuestions] = useState([
    { id: 'q1', text: 'Why do you want to join our server?', type: 'short' },
  ]);

  useEffect(() => {
    setJoinMode(guild.joinMode || 'invite');
    setApplyProfile(!!guild.applyFromProfile);
  }, [guild.id, guild.joinMode, guild.applyFromProfile]);

  useEffect(() => {
    if (state.data?.rules) setData({ enabled: !!state.data.rules.enabled, items: state.data.rules.items || [] });
  }, [state.data]);

  const dirty =
    joinMode !== (guild.joinMode || 'invite') ||
    applyProfile !== !!guild.applyFromProfile ||
    JSON.stringify(data) !==
      JSON.stringify({ enabled: !!state.data?.rules?.enabled, items: state.data?.rules?.items || [] });

  async function save() {
    if (!canManage || busy) return;
    setBusy(true);
    try {
      await patchGuild(guild.id, { joinMode, applyFromProfile: applyProfile });
      await patchOnboarding(guild.id, { rules: { enabled: !!data.enabled, items: data.items } });
      toast('Access settings saved', 'success');
      await reloadGuild?.();
      reload();
    } catch (err) {
      toast(err.message || 'Could not save access settings');
    } finally {
      setBusy(false);
    }
  }

  const cards = [
    { id: 'invite', title: 'Invite Only', desc: 'People can join your server directly with an invite', icon: 'lock' },
    { id: 'apply', title: 'Apply to Join', desc: 'People must submit an application and be approved to join', icon: 'mail' },
    { id: 'discoverable', title: 'Discoverable', desc: 'Anyone can join your server directly through Server Discovery', icon: 'globe' },
  ];

  return (
    <div className="gs-pane access-page">
      <h3 className="sa-h3">How can people join your server?</h3>
      <p className="sa-sub">
        Keep your server private, or open it up for more people to join. <span className="sa-link">Learn More.</span>
      </p>
      <div className="sa-join-cards" role="radiogroup" aria-label="Join mode">
        {cards.map((c) => (
          <button
            type="button"
            key={c.id}
            role="radio"
            aria-checked={joinMode === c.id}
            className={`sa-join-card ${joinMode === c.id ? 'active' : ''}`}
            onClick={() => canManage && setJoinMode(c.id)}
          >
            <span className={`sa-join-glyph sa-join-glyph-${c.icon}`} aria-hidden="true">
              {c.icon === 'lock' ? '🔒' : c.icon === 'mail' ? '✉️' : '🌐'}
            </span>
            <span className="sa-join-title">{c.title}</span>
            <span className="sa-join-desc">{c.desc}</span>
          </button>
        ))}
      </div>

      {joinMode === 'apply' ? (
        <div className="sa-section">
          <div className="sa-section-title">Join Application</div>
          <p className="sa-sub">
            Add questions to your application. People don&apos;t join your server until you approve their application.
            You&apos;ll have the option to DM applicants before approving or denying them.
          </p>
          <div className="sa-link sa-preview-link">Preview ↗</div>
          <div className="sa-label">Questions ({questions.length}/5)</div>
          <div className="sa-question-list">
            {questions.map((q, i) => (
              <div className="sa-question-card" key={q.id}>
                <span className="sa-question-text">{q.text}</span>
                <span className="sa-question-type">Short Answer</span>
                {canManage && questions.length > 1 ? (
                  <button
                    type="button"
                    className="sa-question-del"
                    aria-label={`Remove question ${i + 1}`}
                    onClick={() => setQuestions((prev) => prev.filter((x) => x.id !== q.id))}
                  >
                    <CloseIcon size={14} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {questions.length < 5 ? (
            <button
              type="button"
              className="sa-dashed-add"
              disabled={!canManage}
              onClick={() => {
                const text = newQuestion.trim() || 'Why do you want to join our server?';
                setQuestions((prev) => [...prev, { id: `q${Date.now()}`, text, type: 'short' }]);
                setNewQuestion('');
              }}
            >
              <PlusIcon size={14} /> Add a question
            </button>
          ) : null}
          <input
            className="sa-inline-new"
            aria-label="New question"
            placeholder="Type a question and press Enter"
            value={newQuestion}
            disabled={!canManage || questions.length >= 5}
            onChange={(e) => setNewQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newQuestion.trim() && questions.length < 5) {
                e.preventDefault();
                setQuestions((prev) => [...prev, { id: `q${Date.now()}`, text: newQuestion.trim(), type: 'short' }]);
                setNewQuestion('');
              }
            }}
          />
          <div className="sa-label sa-label-muted">Example questions</div>
          <div className="sa-chips">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                type="button"
                key={q}
                className="sa-chip"
                disabled={!canManage || questions.length >= 5}
                onClick={() => setQuestions((prev) => [...prev, { id: `q${Date.now()}`, text: q, type: 'short' }])}
              >
                {q}
              </button>
            ))}
          </div>
          <div className="sa-apply-profile">
            <div className="sa-apply-copy">
              <div className="sa-row-title">Apply from Profile</div>
              <div className="sa-sub">Allow people who see your server profile to apply.</div>
              <div className="sa-sub sa-sub-small">
                You can&apos;t enable Apply from Profile if your server has &ldquo;Private Profile&rdquo; enabled. You can
                change this setting in the Profile tab.
              </div>
            </div>
            <Toggle label="Apply from Profile" checked={applyProfile} disabled={!canManage} onChange={setApplyProfile} />
            <div className="sa-apply-preview" aria-hidden="true">
              <div className="sa-apply-preview-head">2 Online · 2 Members</div>
              <div className="sa-apply-preview-date">Est. Dec 2026</div>
              <div className="sa-apply-preview-btn">Apply to Join</div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="sa-section">
        <div className="sa-rules-head">
          <div>
            <div className="sa-row-title">Server Rules</div>
            <div className="sa-sub">Members must agree to rules before they can chat or interact in the server.</div>
          </div>
          <Toggle
            label="Server Rules"
            checked={!!data.enabled}
            disabled={!canManage}
            onChange={(v) => setData((d) => ({ ...d, enabled: v }))}
          />
        </div>
        <div className="sa-rules-editor">
          <div className="sa-label sa-label-muted">Rules</div>
          {data.items.length ? (
            <div className="sa-rules-list">
              {data.items.map((r, i) => (
                <div className="sa-rule-row" key={`${i}-${r.slice(0, 12)}`}>
                  <span className="sa-rule-grip" aria-hidden="true">⋮⋮</span>
                  <input
                    className="sa-rule-input"
                    aria-label={`Rule ${i + 1}`}
                    value={r}
                    disabled={!canManage}
                    onChange={(e) =>
                      setData((d) => ({ ...d, items: d.items.map((x, j) => (j === i ? e.target.value : x)) }))
                    }
                  />
                  {canManage ? (
                    <button
                      type="button"
                      className="sa-rule-del"
                      aria-label={`Remove rule ${i + 1}`}
                      onClick={() => setData((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }))}
                    >
                      <CloseIcon size={14} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="sa-rule-single">
              <input
                className="sa-rule-input"
                aria-label="Rule 1"
                placeholder="Enter a rule"
                value={newRule}
                disabled={!canManage}
                onChange={(e) => setNewRule(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newRule.trim()) {
                    e.preventDefault();
                    setData((d) => ({ ...d, items: [newRule.trim()] }));
                    setNewRule('');
                  }
                }}
              />
            </div>
          )}
          <button
            type="button"
            className="sa-dashed-add"
            disabled={!canManage}
            onClick={() => {
              const text = newRule.trim() || 'Enter a rule';
              setData((d) => ({ ...d, items: [...d.items, text] }));
              setNewRule('');
            }}
          >
            <PlusIcon size={14} /> Add a rule
          </button>
          <div className="sa-label sa-label-muted">Example rules</div>
          <div className="sa-chips">
            {EXAMPLE_RULES.map((r) => (
              <button
                type="button"
                key={r}
                className="sa-chip"
                disabled={!canManage}
                onClick={() => setData((d) => ({ ...d, items: [...d.items, r] }))}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {dirty ? (
        <div className="sa-unsaved-bar" role="status">
          <span>Careful — you have unsaved changes!</span>
          <div className="sa-unsaved-actions">
            <button
              type="button"
              className="sa-reset"
              disabled={!canManage}
              onClick={() => {
                setJoinMode(guild.joinMode || 'invite');
                setApplyProfile(!!guild.applyFromProfile);
                setData({ enabled: !!state.data?.rules?.enabled, items: state.data?.rules?.items || [] });
                setNewRule('');
              }}
            >
              Reset
            </button>
            <button type="button" className="btn btn-primary btn-small" disabled={!canManage || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function useAsyncSafe(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fn()
      .then((d) => alive && setState({ loading: false, data: d, error: '' }))
      .catch((e) => alive && setState({ loading: false, data: null, error: e.message || 'Error' }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return [state, () => setTick((t) => t + 1)];
}

/* ------------------------------------------------------------------------- */
/* Enable Community                                                          */
/* ------------------------------------------------------------------------- */

const WIZARD_STEPS = [
  { id: 'safety', label: '1. Safety Check' },
  { id: 'channels', label: '2. Set up the basics' },
  { id: 'questions', label: '3. Customization Questions' },
  { id: 'guide', label: '4. Server Guide' },
  { id: 'review', label: '5. One last step' },
];

export function EnableCommunityPage({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5) || guild.ownerId;
  const [stage, setStage] = useState('marketing'); // marketing | confirm | wizard | done
  const [step, setStep] = useState(0);
  const [safetyAck, setSafetyAck] = useState(true);
  const [busy, setBusy] = useState(false);
  const [state] = useAsyncSafe(() => fetchOnboarding(guild.id), [guild.id]);
  const [defaultChannels, setDefaultChannels] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [welcome, setWelcome] = useState({ enabled: true, description: '' });
  const [rulesOn, setRulesOn] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [rulesChannelId, setRulesChannelId] = useState('');
  const [updatesChannelId, setUpdatesChannelId] = useState('');
  const [createRulesChannel, setCreateRulesChannel] = useState(false);
  const [showDefaults, setShowDefaults] = useState(false);
  const [defaultsBusy, setDefaultsBusy] = useState(false);
  const [defaultsApplied, setDefaultsApplied] = useState(null);
  const [defaultsApplyNotif, setDefaultsApplyNotif] = useState(true);
  const [defaultsApplyPerms, setDefaultsApplyPerms] = useState(true);

  useEffect(() => {
    if (!state.data) return;
    setDefaultChannels((state.data.defaultChannels || []).map((x) => (typeof x === 'string' ? x : x.channelId || x.id)));
    setPrompts(Array.isArray(state.data.prompts) ? state.data.prompts : []);
    if (state.data.welcome) setWelcome({ enabled: !!state.data.welcome.enabled, description: state.data.welcome.description || '' });
    setRulesOn(!!state.data.rules?.enabled);
    setRulesChannelId(state.data.rules?.channelId || '');
    setUpdatesChannelId(state.data.updatesChannelId || '');
  }, [state.data]);

  const channels = (guild.channels || []).filter((c) => [0, 2, 4, 5, 13, 15].includes(c.type));
  const textChannels = channels.filter((c) => [0, 5, 15].includes(c.type));
  const voiceChannels = channels.filter((c) => [2, 13].includes(c.type));
  const uncategorized = channels.filter((c) => !c.parentId);
  const orderedChannels = useMemo(() => {
    const list = [...channels];
    return list.sort((a, b) => (a.type === 4 ? -1 : 0) - (b.type === 4 ? -1 : 0) || (a.position || 0) - (b.position || 0));
  }, [channels]);

  const toggleDefault = (id) =>
    setDefaultChannels((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  async function enableCommunity() {
    if (busy || !canManage) return;
    setBusy(true);
    try {
      await patchGuild(guild.id, { community: true, joinMode: guild.joinMode === 'invite' ? 'discoverable' : guild.joinMode });
      await reloadGuild?.();
      toast('Community enabled', 'success');
      setStage('done');
    } catch (err) {
      toast(err.message || 'Could not enable Community');
    } finally {
      setBusy(false);
    }
  }

  async function finishWizard() {
    if (busy || !canManage) return;
    setBusy(true);
    try {
      await patchOnboarding(guild.id, {
        enabled: true,
        mode: 'onboarding',
        defaultChannels: defaultChannels.map((id) => ({ channelId: id })),
        prompts,
        welcome: { enabled: !!welcome.enabled, description: welcome.description || '', channels: [] },
        rules: { enabled: !!rulesOn, items: (state.data?.rules?.items || []), channelId: rulesChannelId || null },
        updatesChannelId: updatesChannelId || null,
      });
      await patchGuild(guild.id, { community: true });
      toast('Onboarding enabled', 'success');
      await reloadGuild?.();
      setStage('done');
    } catch (err) {
      toast(err.message || 'Could not finish setup');
    } finally {
      setBusy(false);
    }
  }

  const progress = (step + 1) / WIZARD_STEPS.length;

  if (stage === 'marketing') {
    const feats = [
      ['grow', 'Grow your community', 'Apply to be in Server Discovery so more people can find your server directly.'],
      ['engage', 'Keep members engaged', 'Access tools like Server Insights that can better help you moderate and keep your server engaged.'],
      ['informed', 'Stay informed', 'Get direct updates about new features built for communities.'],
    ];
    return (
      <div className="gs-pane community-marketing">
        <div className="cm-hero" aria-hidden="true">
          <div className="cm-hero-art" />
        </div>
        <h2 className="cm-title">Are you building a Community?</h2>
        <p className="cm-sub">
          Convert to a Community Server to access additional administrative tools that help you moderate and grow your
          server. <span className="sa-link">Learn more.</span>
        </p>
        <button type="button" className="btn btn-primary cm-cta" onClick={() => setStage('confirm')}>
          Enable Community
        </button>
        <div className="cm-divider" />
        <p className="cm-note">
          Community Servers are larger spaces where people with shared interests can come together.
          <br />
          Enabling Community does not make your server visible on Server Discovery. <span className="sa-link">Learn more here.</span>
        </p>
        <div className="cm-feature-grid">
          {feats.map(([k, title, body]) => (
            <div className="cm-feature" key={k}>
              <span className={`cm-feature-icon cm-feature-${k}`} aria-hidden="true">
                {k === 'grow' ? '↗' : k === 'engage' ? '📈' : 'ℹ'}
              </span>
              <div className="cm-feature-title">{title}</div>
              <div className="cm-feature-body">{body}</div>
            </div>
          ))}
        </div>
        <div className="cm-guide-teaser">
          <h3 className="cm-title cm-title-sm">Welcome your new members with Onboarding!</h3>
          <p className="cm-sub">Customize channels and roles for your new members. Give them the perfect starting experience.</p>
          <button type="button" className="btn btn-primary" onClick={() => setStage('confirm')}>
            Check it out
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'confirm') {
    return (
      <div className="gs-pane community-marketing community-dim">
        <div className="cm-modal cm-confirm" role="dialog" aria-modal="true" aria-label="Keep your community safe">
          <div className="cm-modal-progress">
            <span style={{ width: '18%' }} />
          </div>
          <button type="button" className="cm-modal-x" aria-label="Close" onClick={() => setStage('marketing')}>
            <CloseIcon size={18} />
          </button>
          <h3 className="cm-modal-title">Keep your community safe</h3>
          <p className="cm-modal-sub">
            To ensure user safety, Community Servers must have the following moderation settings enabled.
          </p>
          <div className="cm-check-row">
            <span className="cm-check-dot" aria-hidden="true">
              <CheckIcon size={12} />
            </span>
            <div>
              <div className="cm-check-title">Verified email required</div>
              <div className="cm-check-desc">
                To minimize spam, members of the server must have a verified email before they can send messages. This
                does not apply to members with roles.
              </div>
              <div className="cm-check-extra">
                <CheckIcon size={12} /> Your setting: {guild.verificationLevel >= 1 ? 'Enabled' : 'Enabled automatically when Community is turned on'}
              </div>
            </div>
          </div>
          <div className="cm-check-row">
            <span className="cm-check-dot" aria-hidden="true">
              <CheckIcon size={12} />
            </span>
            <div>
              <div className="cm-check-title">Explicit Media Content Filter</div>
              <div className="cm-check-desc">
                Parallax will automatically scan and delete media sent in this server that contain explicit content
                (excludes age-restricted channels).
              </div>
              <div className="cm-check-extra">
                <CheckIcon size={12} /> Your setting: {guild.explicitContentFilter >= 1 ? 'Enabled' : 'Enabled automatically when Community is turned on'}
              </div>
            </div>
          </div>
          <div className="cm-modal-foot">
            <button type="button" className="cm-modal-back" onClick={() => setStage('marketing')}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!safetyAck}
              onClick={() => {
                setSafetyAck(true);
                setStage('wizard');
                setStep(0);
              }}
            >
              Get Started
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'wizard') {
    return (
      <div className="gs-pane community-wizard">
        <div className="cw-rail" aria-label="Community setup progress">
          {WIZARD_STEPS.map((s, i) => (
            <button
              type="button"
              key={s.id}
              className={`cw-rail-step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`}
              onClick={() => setStep(i)}
            >
              <span className="cw-rail-bar" />
              <span className="cw-rail-label">{s.label}</span>
            </button>
          ))}
        </div>

        {showDefaults ? (
          <div className="cw-body cw-defaults" data-testid="cw-update-defaults">
            <h3 className="sa-h3">Update default settings</h3>
            <label className="cw-defaults-check">
              <input
                type="checkbox"
                checked={defaultsApplyNotif}
                onChange={(e) => setDefaultsApplyNotif(e.target.checked)}
                data-testid="cw-defaults-notifications"
              />
              <span>
                <strong>Set default settings to Mentions Only</strong>
                <small>
                  Because Community Servers tend to have a lot of people talking at once, defaulting Server Notifications
                  for members to Mentions Only can help reduce members leaving. Members can always override this option.
                </small>
              </span>
            </label>
            <label className="cw-defaults-check">
              <input
                type="checkbox"
                checked={defaultsApplyPerms}
                onChange={(e) => setDefaultsApplyPerms(e.target.checked)}
                data-testid="cw-defaults-permissions"
              />
              <span>
                <strong>Disable risky permissions for @everyone</strong>
                <small>
                  This will remove the following permissions from the @everyone role: Administrator, Manage Server,
                  Manage Channels, Manage Roles, Kick Members, Ban Members, Manage Messages, and Mention @everyone,
                  @here, and All Roles.
                </small>
              </span>
            </label>
            <div className="cw-defaults-box">
              <div className="cw-defaults-box-title">Disabling risky permissions…</div>
              <div className="cw-defaults-two-col">
                {['Create Emoji', 'Mention @everyone', 'Create Events'].map((x) => (
                  <div className="cw-defaults-dot" key={x}>
                    <span aria-hidden="true">•</span> {x}
                  </div>
                ))}
              </div>
            </div>
            <div className="cw-defaults-box">
              <div className="cw-defaults-box-title">Currently Disabled</div>
              <div className="cw-defaults-two-col cw-defaults-muted">
                {[
                  'Administrator',
                  'Ban Members',
                  'Manage Channels',
                  'Manage Messages',
                  'Manage Events',
                  'Manage Official Messages',
                  'Kick Members',
                  'Manage Server',
                  'Manage Roles',
                  'Manage Emoji',
                  'Moderate Members',
                ].map((x) => (
                  <div className="cw-defaults-dot" key={x}>
                    <span aria-hidden="true">•</span> {x}
                  </div>
                ))}
              </div>
            </div>
            <div className="cw-defaults-foot">
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowDefaults(false)}>
                Back
              </button>
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={defaultsBusy}
                data-testid="cw-defaults-apply"
                onClick={async () => {
                  setDefaultsBusy(true);
                  try {
                    const res = await apiPostCommunityDefaults(guild.id, {
                      notificationsOnly: defaultsApplyNotif,
                      fixPermissions: defaultsApplyPerms,
                    });
                    setDefaultsApplied(res);
                    toast('Default settings updated', 'success');
                    setShowDefaults(false);
                    setStep(2);
                  } catch (err) {
                    toast(err.message || 'Could not update default settings');
                  } finally {
                    setDefaultsBusy(false);
                  }
                }}
              >
                {defaultsBusy ? 'Updating…' : 'Enable'}
              </button>
            </div>
          </div>
        ) : null}

        {!showDefaults && step === 0 ? (
          <div className="cw-body">
            <h3 className="sa-h3">Safety Setup</h3>
            <div className="cw-safety-card">
              {[
                ['🛡️', 'Raid Protection and CAPTCHA', '2 of 3 enabled'],
                ['💬', 'DM and Spam Protection', '5 of 5 enabled'],
                ['🤖', 'AutoMod', '1 of 5 enabled'],
                ['🚨', 'Permissions', '1 of 3 enabled'],
              ].map(([ic, title, sub]) => (
                <div className="cw-safety-row" key={title}>
                  <span className="cw-safety-icon" aria-hidden="true">{ic}</span>
                  <span className="cw-safety-copy">
                    <strong>{title}</strong>
                    <small>{sub}</small>
                  </span>
                  <button type="button" className="btn btn-ghost btn-small" disabled>
                    Edit
                  </button>
                </div>
              ))}
            </div>
            <div className="cw-coach">
              <div className="cw-coach-step">Step 1</div>
              <div className="cw-coach-title">Let&apos;s confirm your safety setup</div>
              <div className="cw-coach-body">
                Raid and DM protection is active. Enable any additional AutoMod settings now.
              </div>
              <button type="button" className="btn btn-primary btn-small" onClick={() => setStep(1)}>
                Got it!
              </button>
            </div>
          </div>
        ) : null}

        {!showDefaults && step === 1 ? (
          <div className="cw-body">
            <h3 className="sa-h3">Set up the basics</h3>
            <p className="sa-sub">
              Tell us which channel has your server rules and which channel we should send announcements to!
            </p>
            <div className="cw-select-field">
              <label className="cw-select-label" htmlFor="cw-rules-channel">
                Rules or Guidelines Channel
              </label>
              <p className="sa-sub">
                Optionally select a channel for your server rules or guidelines, or choose None.
              </p>
              <select
                id="cw-rules-channel"
                className="cw-select"
                data-testid="cw-rules-channel"
                value={createRulesChannel ? '__create' : rulesChannelId}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__create') {
                    setCreateRulesChannel(true);
                    setRulesChannelId('');
                  } else {
                    setCreateRulesChannel(false);
                    setRulesChannelId(v);
                  }
                }}
              >
                <option value="">Create one for me</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
              {createRulesChannel ? (
                <div className="cw-select-hint">We&apos;ll create a #rules channel for you when you finish setup.</div>
              ) : null}
            </div>
            <div className="cw-select-field">
              <label className="cw-select-label" htmlFor="cw-updates-channel">
                Community Updates Channel
              </label>
              <p className="sa-sub">
                This is the channel where Parallax will send relevant updates for Community admins and moderators. As
                some info might be sensitive, we recommend selecting a role-restricted channel.
              </p>
              <select
                id="cw-updates-channel"
                className="cw-select"
                data-testid="cw-updates-channel"
                value={updatesChannelId}
                onChange={(e) => setUpdatesChannelId(e.target.value)}
              >
                <option value="">None</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
              <div className="cw-select-hint">
                Optional Without a moderator channel, raid alerts and lockdown notices won&apos;t be delivered.
              </div>
            </div>
          </div>
        ) : null}

        {!showDefaults && step === 2 ? (
          <div className="cw-body">
            <h3 className="sa-h3">Questions</h3>
            <p className="sa-sub">
              Create questions to help members pick additional channels and roles. Their channel list will be customized
              based on their answers.
            </p>
            <div className="sa-link-row">
              <span className="sa-link">See examples</span>
              <span className="sa-link">Preview</span>
              <span className="sa-link">Switch to Advanced Mode</span>
            </div>
            <div className="cw-warning-bar">
              <span className="cw-warning-icon" aria-hidden="true">!</span>
              <span>{channels.filter((c) => c.type === 0 || c.type === 5).length} public channels are missing from Questions and Default Channels.</span>
            </div>
            <div className="sa-section-title">Pre-join Questions</div>
            <p className="sa-sub">
              Members will be asked these questions before they join your server. Use them to assign channels and important
              roles. Pre-join Questions will also be available on the Channels &amp; Roles page.
            </p>
            <div className="cw-question-card">
              <div className="cw-question-head">Question 1</div>
              <input
                className="cw-question-input"
                aria-label="Question 1 title"
                placeholder="What do you want to do in this community?"
                value={prompts[0]?.title || ''}
                onChange={(e) => {
                  const next = prompts.slice();
                  next[0] = { ...(next[0] || { options: [], singleSelect: false, required: false }), title: e.target.value };
                  setPrompts(next);
                }}
              />
              <div className="cw-question-label">Available Answers — {prompts[0]?.options?.length || 0} of 50</div>
              <button
                type="button"
                className="cw-add-answer"
                onClick={() => {
                  const next = prompts.slice();
                  const p = next[0] || { title: 'What do you want to do in this community?', options: [], singleSelect: false, required: false };
                  next[0] = { ...p, options: [...(p.options || []), { label: `Option ${(p.options?.length || 0) + 1}`, description: '', channelIds: [], roleIds: [] }] };
                  setPrompts(next);
                }}
              >
                <PlusIcon size={14} /> Add an Answer
              </button>
              <label className="cw-check">
                <input
                  type="checkbox"
                  checked={prompts[0] ? prompts[0].singleSelect === false : true}
                  onChange={(e) => {
                    const next = prompts.slice();
                    const p = next[0] || { title: '', options: [], required: false };
                    next[0] = { ...p, singleSelect: !e.target.checked };
                    setPrompts(next);
                  }}
                />{' '}
                Allow multiple answers
              </label>
              <label className="cw-check">
                <input
                  type="checkbox"
                  checked={!!prompts[0]?.required}
                  onChange={(e) => {
                    const next = prompts.slice();
                    const p = next[0] || { title: '', options: [], singleSelect: false };
                    next[0] = { ...p, required: e.target.checked };
                    setPrompts(next);
                  }}
                />{' '}
                Required
              </label>
            </div>
            <button
              type="button"
              className="cw-add-question"
              onClick={() =>
                setPrompts((prev) => [
                  ...prev,
                  { title: `Question ${prev.length + 1}`, description: '', required: false, singleSelect: false, options: [] },
                ])
              }
            >
              <PlusIcon size={14} /> Add a Question
            </button>
            <div className="sa-section-title">Post-join Questions</div>
            <p className="sa-sub">
              Members will be asked these questions after they join your server, on the Channels &amp; Roles page. Use
              them to assign roles that members can pick later, like vanity roles.
            </p>
            <button type="button" className="cw-add-question" disabled>
              <PlusIcon size={14} /> Add a Question
            </button>
          </div>
        ) : null}

        {!showDefaults && step === 3 ? (
          <div className="cw-body">
            <div className="cw-two-col">
              <div>
                <h3 className="sa-h3">Welcome Sign</h3>
                <p className="sa-sub">Tell new members what&apos;s special about your community and why you&apos;re excited to see them!</p>
                <button type="button" className="btn btn-primary btn-small" onClick={() => setWelcome((w) => ({ ...w, enabled: true }))}>
                  Set Up Welcome Sign
                </button>
                <div className="sa-section-title">New Member To Do&apos;s</div>
                <p className="sa-sub">Optionally add up to 5 tasks for your new members to do. Get them to talk and engage in your channels.</p>
                <div className="sa-label sa-label-muted">Don&apos;t Do This: Too General</div>
                <div className="cw-task-card cw-task-bad">
                  <span className="cw-task-icon cw-task-icon-bad" aria-hidden="true">✕</span>
                  <span>
                    <strong>chat with the community</strong>
                    <small>in #{textChannels[0]?.name || 'general'}</small>
                  </span>
                </div>
                <div className="cw-task-card">
                  <span className="cw-task-icon" aria-hidden="true">☑</span>
                  <span>
                    <strong>Read the rules</strong>
                  </span>
                </div>
                <button type="button" className="cw-add-question" disabled>
                  <PlusIcon size={14} /> Add a task
                </button>
                <div className="sa-section-title">Resource Pages</div>
                <p className="sa-sub">
                  Turn read-only channels into fancy resource pages in your Server Guide. They will no longer appear on the
                  channel list unless you enable All Channels. Resources come with some perks:
                </p>
                <ul className="cw-bullets">
                  <li>Members start at the top of pages instead of the bottom of a message thread</li>
                  <li>Chat bars and avatars are removed so it looks cleaner</li>
                  <li>All the content, embeds, media, and formatting will stay the same</li>
                </ul>
                <button type="button" className="cw-add-question" disabled>
                  <PlusIcon size={14} /> Add a resource
                </button>
                <div className="sa-section-title">Server Guide Banner</div>
                <p className="sa-sub">The recommended minimum size is 1920x480 and recommended aspect ratio is 4:1.</p>
              </div>
              <div className="cw-guide-preview">
                <div className="cw-guide-label">Example</div>
                <div className="cw-phone">
                  <div className="cw-phone-status">9:41</div>
                  <div className="cw-phone-banner" aria-hidden="true">
                    <span>🏝️</span>
                  </div>
                  <div className="cw-phone-title">
                    {guild.name} {guild.community ? '✓' : ''}
                  </div>
                  <div className="cw-phone-meta">Public · {guild.members?.length || 1} members online</div>
                  <div className="cw-phone-welcome">
                    <div className="cw-phone-avatar" aria-hidden="true" />
                    <span className="cw-phone-name">Welcome</span>
                    <p>{welcome.description || "Hi there! So glad you're here. We've made a bunch of things for you to get started with below!"}</p>
                  </div>
                  <div className="cw-phone-section">Get Started</div>
                  {['Tell us how you know this server', 'Post a recent photo', 'Ask a question'].map((t, i) => (
                    <div className="cw-phone-task" key={t}>
                      <span className="cw-phone-task-dot" aria-hidden="true">{i + 1}</span>
                      <span>
                        <strong>{t}</strong>
                        <small>in #{textChannels[i]?.name || textChannels[0]?.name || 'general'}</small>
                      </span>
                    </div>
                  ))}
                  <div className="cw-phone-task cw-phone-task-rule">
                    <span className="cw-phone-task-dot" aria-hidden="true">☑</span>
                    <strong>Read the Rules</strong>
                  </div>
                  <div className="cw-phone-resources">Resources</div>
                  <div className="cw-phone-tabs">
                    <span className="active">Joiner</span>
                    <span>Member</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="cw-coach">
              <div className="cw-coach-step">Step 4</div>
              <div className="cw-coach-title">Set up your Server Guide</div>
              <div className="cw-coach-body">
                Try making sure all your Get Started items are actionable. We&apos;ve added a &quot;Read the Rules&quot;
                task so you don&apos;t have to!
              </div>
              <button type="button" className="btn btn-primary btn-small" onClick={() => setStep(4)}>
                Got it!
              </button>
            </div>
          </div>
        ) : null}

        {!showDefaults && step === 4 ? (
          <div className="cw-body">
            <div className="cw-review-head">
              <div>
                <div className="sa-row-title">One last step</div>
                <div className="sa-sub">Follow the rules, then finish setup to turn on your new member experience.</div>
              </div>
              <div className="cw-review-actions">
                <button type="button" className="btn btn-ghost btn-small" disabled>
                  Preview
                </button>
                <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={finishWizard}>
                  {busy ? 'Enabling…' : 'Enable Onboarding'}
                </button>
              </div>
            </div>
            <div className="cw-review-list">
              <div className="cw-review-row">
                <span className="cw-review-icon" aria-hidden="true"><HashIcon size={18} /></span>
                <span className="cw-review-copy">
                  <strong>Default Channels</strong>
                  <small>You have {defaultChannels.length} Default Channels</small>
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setStep(1)}>
                  Set up →
                </button>
              </div>
              <div className="cw-review-row">
                <span className="cw-review-icon" aria-hidden="true"><MembersIcon size={18} /></span>
                <span className="cw-review-copy">
                  <strong>Questions</strong>
                  <small>
                    {channels.filter((c) => c.type === 0 || c.type === 5).length - defaultChannels.length} of{' '}
                    {channels.filter((c) => c.type === 0 || c.type === 5).length} public channels are assignable through
                    Questions and Default Channels.
                  </small>
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setStep(2)}>
                  Edit
                </button>
              </div>
              <div className="cw-review-row">
                <span className="cw-review-icon" aria-hidden="true">🔖</span>
                <span className="cw-review-copy">
                  <strong>Server Guide</strong>
                  <small>Set up your Server Guide to help new members get started.</small>
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setStep(3)}>
                  Set up →
                </button>
              </div>
            </div>
            <div className="cw-agree">
              <div className="cw-agree-title">Follow the rules</div>
              <p className="sa-sub">
                By setting your server as a Community Server, you agree that your server complies with our Community
                Server Guidelines. <span className="sa-link">Learn more about Community Servers.</span>
              </p>
              <label className="cw-check">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I agree and understand
              </label>
            </div>

          </div>
        ) : null}

        <div className="cw-foot" hidden={showDefaults}>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => (step === 0 ? setStage('confirm') : setStep(step - 1))}
          >
            ← Back
          </button>
          <div className="cw-foot-progress">{Math.round(progress * 100)}%</div>
          {step < 4 ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              data-testid="cw-foot-next"
              onClick={() => {
                if (step === 1) {
                  setShowDefaults(true);
                  return;
                }
                setStep(step + 1);
              }}
            >
              Next →
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-small" disabled={!agreed || busy} onClick={finishWizard}>
              {busy ? 'Enabling…' : 'Finish Setup'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="gs-pane community-done">
      <h3 className="sa-h3">Community is enabled</h3>
      <p className="sa-sub">
        Your server now has onboarding, welcome screens, discovery eligibility and community moderation tools.
      </p>
      <div className="cm-feature-grid">
        {[
          ['Community Overview', 'See how your community is growing.'],
          ['Onboarding', 'Customize the new member experience.'],
          ['Server Insights', 'Track messages, joins and active channels.'],
        ].map(([t, b]) => (
          <div className="cm-feature" key={t}>
            <div className="cm-feature-title">{t}</div>
            <div className="cm-feature-body">{b}</div>
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-primary btn-small" onClick={() => setStage('wizard')}>
        Open Onboarding
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Onboarding (community) page                                               */
/* ------------------------------------------------------------------------- */

export function CommunityOnboardingPage({ guild, toast, reloadGuild }) {
  const [state, reload] = useAsyncSafe(() => fetchOnboarding(guild.id), [guild.id]);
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
        <div className="auth-error">{state.error || 'Could not load onboarding'}</div>
      </div>
    );
  }
  const textChannels = (guild.channels || []).filter((c) => [0, 5, 15].includes(c.type));
  const prompts = Array.isArray(data.prompts) ? data.prompts : [];
  const progress = 3;

  function setPrompt(i, patch) {
    const next = prompts.slice();
    next[i] = { ...(next[i] || { options: [] }), ...patch };
    setData({ ...data, prompts: next });
  }

  async function save() {
    setBusy(true);
    try {
      await patchOnboarding(guild.id, {
        enabled: !!data.enabled,
        mode: data.mode || 'onboarding',
        defaultChannels: data.defaultChannels || [],
        prompts,
        welcome: { ...(data.welcome || {}) },
        rules: { ...(data.rules || {}) },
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

  return (
    <div className="gs-pane community-wizard community-onboarding-page">
      <div className="cw-rail" aria-label="Onboarding progress">
        {WIZARD_STEPS.map((s, i) => (
          <div key={s.id} className={`cw-rail-step ${i === 2 ? 'active' : ''}`}>
            <span className="cw-rail-bar" />
            <span className="cw-rail-label">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="cw-body">
        <h3 className="sa-h3">Questions</h3>
        <p className="sa-sub">
          Create questions to help members pick additional channels and roles. Their channel list will be customized based
          on their answers.
        </p>
        <div className="sa-link-row">
          <span className="sa-link">See examples</span>
          <span className="sa-link">Preview</span>
        </div>
        <div className="cw-warning-bar">
          <span className="cw-warning-icon" aria-hidden="true">!</span>
          <span>{textChannels.length} public channels are missing from Questions and Default Channels.</span>
        </div>
        <div className="sa-section-title">Pre-join Questions</div>
        <p className="sa-sub">
          Members will be asked these questions before they join your server. Use them to assign channels and important
          roles. Pre-join Questions will also be available on the Channels &amp; Roles page.
        </p>
        {prompts.map((p, i) => (
          <div className="cw-question-card" key={i}>
            <div className="cw-question-head">Question {i + 1}</div>
            <input
              className="cw-question-input"
              aria-label={`Question ${i + 1} title`}
              value={p.title || ''}
              onChange={(e) => setPrompt(i, { title: e.target.value })}
            />
            <div className="cw-question-label">Available Answers — {(p.options || []).length} of 50</div>
            <button
              type="button"
              className="cw-add-answer"
              onClick={() =>
                setPrompt(i, {
                  options: [...(p.options || []), { label: `Option ${(p.options?.length || 0) + 1}`, description: '', channelIds: [], roleIds: [] }],
                })
              }
            >
              <PlusIcon size={14} /> Add an Answer
            </button>
            {(p.options || []).length ? (
              <div className="cw-options">
                {(p.options || []).map((o, j) => (
                  <div className="cw-option-row" key={j}>
                    <span className="cw-option-label">{o.label}</span>
                    <span className="cw-option-channels">
                      {(o.channelIds || []).length} channel{(o.channelIds || []).length === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <label className="cw-check">
              <input
                type="checkbox"
                checked={p.singleSelect === false}
                onChange={(e) => setPrompt(i, { singleSelect: !e.target.checked })}
              />{' '}
              Allow multiple answers
            </label>
            <label className="cw-check">
              <input type="checkbox" checked={!!p.required} onChange={(e) => setPrompt(i, { required: e.target.checked })} /> Required
            </label>
          </div>
        ))}
        <button
          type="button"
          className="cw-add-question"
          disabled={prompts.length >= 5}
          onClick={() =>
            setData({
              ...data,
              prompts: [...prompts, { title: 'What do you want to do in this community?', description: '', required: false, singleSelect: false, options: [] }],
            })
          }
        >
          <PlusIcon size={14} /> Add a Question
        </button>
        <div className="sa-section-title">Post-join Questions</div>
        <p className="sa-sub">
          Members will be asked these questions after they join your server, on the Channels &amp; Roles page. Use them to
          assign roles that members can pick later, like vanity roles.
        </p>
        <button type="button" className="cw-add-question" disabled>
          <PlusIcon size={14} /> Add a Question
        </button>

        <div className="sa-section-title">Welcome Sign</div>
        <div className="gs-toggle-line">
          <div>
            <div className="gs-row-title">Welcome screen</div>
            <div className="sa-sub">Shown to members who have not sent a message yet.</div>
          </div>
          <Toggle
            label="Welcome screen"
            checked={!!data.welcome?.enabled}
            onChange={(v) => setData({ ...data, welcome: { ...(data.welcome || {}), enabled: v } })}
          />
        </div>
        <input
          className="cw-question-input"
          aria-label="Welcome description"
          placeholder="Tell new members what's special about your community"
          value={data.welcome?.description || ''}
          onChange={(e) => setData({ ...data, welcome: { ...(data.welcome || {}), description: e.target.value } })}
        />
        <div className="sa-section-title">Server Rules</div>
        <div className="gs-toggle-line">
          <div className="sa-sub">Members must agree to rules before they can chat or interact in the server.</div>
          <Toggle
            label="Rules screening"
            checked={!!data.rules?.enabled}
            onChange={(v) => setData({ ...data, rules: { ...(data.rules || {}), enabled: v } })}
          />
        </div>
        <div className="gs-save-row">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Server Web Page                                                           */
/* ------------------------------------------------------------------------- */

const PAGE_CATEGORIES = [
  'Gaming',
  'Music',
  'Technology',
  'Education',
  'Science & Tech',
  'Entertainment',
  'Anime & Manga',
  'Movies & TV',
  'Art',
  'Community',
  'Sports',
  'Other',
];

export function ServerWebPage({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5) || guild.ownerId;
  const [category, setCategory] = useState(guild.category || '');
  const [subcategory, setSubcategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setChecking(false), 600);
    return () => clearTimeout(t);
  }, [guild.id]);
  const discoverable = !!guild.discoverable || guild.joinMode === 'discoverable';
  const ageWeeks = Math.floor((Date.now() - (guild.createdAt || Date.now())) / (7 * 86400000));

  async function save() {
    setBusy(true);
    try {
      await patchGuild(guild.id, { category: category || null });
      toast('Server web page saved', 'success');
      await reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save the server web page');
    } finally {
      setBusy(false);
    }
  }

  const improv = [
    ['Upload a cover image', !!guild.banner],
    ['Short description', (guild.description || '').trim().length > 0],
    ['About your server', (guild.description || '').length > 40],
    ['Reasons to join', (guild.tags || []).length > 0],
  ];

  return (
    <div className="gs-pane web-page-tab">
      <div className="wp-layout">
        <div className="wp-main">
          <h3 className="sa-h3">Server Web Page</h3>
          <p className="sa-sub">
            When your server is Discoverable, it gets a page that people can find through web search. You can edit the
            page here now. <span className="sa-link">Learn more.</span>
          </p>
          {checking ? (
            <div className="wp-checking">
              <div className="wp-checking-title">Checking if your server passes requirements...</div>
              <div className="wp-checking-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          ) : discoverable ? (
            <div className="wp-ok">
              <CheckIcon size={18} /> Your server is Discoverable. Your web page is live.
            </div>
          ) : (
            <div className="wp-not-discoverable">
              <div className="wp-nd-head">
                <span className="wp-nd-icon" aria-hidden="true">🗒️</span>
                <div>
                  <strong>Your server is not Discoverable, so it has no page yet</strong>
                  <p>
                    When your server meets these requirements, make it Discoverable in{' '}
                    <span className="sa-link">Access</span> to publish this page. You can edit the page now.
                  </p>
                </div>
              </div>
              <div className="wp-req-list">
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-ok" aria-hidden="true"><CheckIcon size={13} /></span>
                  <div>
                    <strong>Safe Environment</strong>
                    <small>Thanks for abiding by our Community Guidelines and keeping your server safe!</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>Fewer Than 1,000 Members</strong>
                    <small>Your server must have at least 1,000 members to be eligible.</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>Server Too Young</strong>
                    <small>
                      Servers in Discovery need to be at least 8 weeks old.{' '}
                      {ageWeeks < 8 ? `Please check back on ${new Date((guild.createdAt || Date.now()) + 8 * 7 * 86400000).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}.` : ''}
                    </small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-warn" aria-hidden="true">!</span>
                  <div>
                    <strong>Waiting on Server Activity Metrics</strong>
                    <small>We&apos;re unable to calculate your server&apos;s activity metrics until your server has at least 200 members.</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-ok" aria-hidden="true"><CheckIcon size={13} /></span>
                  <div>
                    <strong>No Bad Content</strong>
                    <small>Your server assets look appropriate for Discovery!</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>Please Enable the [2FA Requirement For Moderation] Setting</strong>
                    <small>
                      This setting will require all members with moderation powers to have 2FA enabled before they can
                      perform moderation actions. This can help protect against compromised admin or mod accounts.{' '}
                      <span className="sa-link">Enable at the bottom of the Safety Setup tab.</span>
                    </small>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="sa-section-title">Category</div>
          <p className="sa-sub">
            Categories help users discover communities that interest them. If you&apos;ve already set one that you&apos;re
            happy with, there&apos;s no need to change it.
          </p>
          <select
            aria-label="Category"
            className="wp-select"
            value={category}
            disabled={!canManage}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Select</option>
            {PAGE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="sa-section-title">Subcategories</div>
          <select
            aria-label="Subcategories"
            className="wp-select"
            value={subcategory}
            disabled={!canManage}
            onChange={(e) => setSubcategory(e.target.value)}
          >
            <option value="">Select...</option>
            {['General', 'LFG', 'Clans & Guilds', 'Creators', 'Art', 'Discussion'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="wp-cover-block">
            <div>
              <div className="sa-row-title">Discovery listing cover image</div>
              <p className="sa-sub">
                This image will be displayed on both your Discovery Listing and Server Web Page. The recommended minimum
                size is 1920x1080 and recommended aspect ratio is 16:9.
              </p>
            </div>
            <div className="wp-cover-preview">
              {guild.banner ? <img src={mediaUrl(guild.banner)} alt="" /> : <span aria-hidden="true">🎨</span>}
            </div>
          </div>
          <div className="gs-save-row">
            <button type="button" className="btn btn-primary btn-small" disabled={!canManage || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
        <aside className="wp-side">
          <div className="wp-side-title">Ways to improve your page</div>
          {improv.map(([label, ok]) => (
            <div className="wp-side-row" key={label}>
              <span className={ok ? 'sa-link' : 'sa-link sa-link-muted'}>{label}</span>
              <span className={`wp-side-dot ${ok ? 'done' : ''}`} aria-hidden="true" />
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Server Insights                                                           */
/* ------------------------------------------------------------------------- */

export function ServerInsightsPage({ guild, myPerms, toast }) {
  const canInsights = hasPerm(myPerms, 19);
  const [state] = useAsyncSafe(() => (canInsights ? fetchInsights(guild.id) : Promise.resolve(null)), [guild.id, canInsights]);
  const data = state.data;
  return (
    <div className="gs-pane insights-tab">
      <h3 className="sa-h3">Server Insights</h3>
      <p className="sa-sub">
        We&apos;ve put together a bunch of helpful data to help you better run your community. Learn how active your
        community is, where new members are coming from, and much more. Use what you learn to make decisions to improve
        your server&apos;s engagement!
      </p>
      <p className="sa-sub">Analytics about Announcement Channels, Server Discovery, and Welcome Screen also live here.</p>
      <div className="wp-info-note" role="note">
        <span aria-hidden="true">ℹ</span>
        <span>
          Looks like your server isn&apos;t quite ready to see full insights. You will only have access to Announcement
          Channels and Welcome Screen analytics.
        </span>
      </div>
      {data ? (
        <div className="ins-stats">
          {[
            ['Members', data.memberCount ?? 0],
            ['Online', data.onlineCount ?? 0],
            ['Messages (7d)', data.messagesLast7Days ?? 0],
            ['Joins (7d)', data.joinsLast7Days ?? 0],
          ].map(([label, value]) => (
            <div className="ins-stat" key={label}>
              <div className="ins-stat-value">{value}</div>
              <div className="ins-stat-label">{label}</div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="ins-hosted">
        <p>Server Insights is hosted on a separate website so that it&apos;s easier to share links and browse cross platform.</p>
        <button
          type="button"
          className="btn btn-primary btn-small ins-open-btn"
          data-testid="insights-open"
          onClick={() => toast?.('Server Insights opens on the hosted analytics site — this build shows the summary above.', 'info')}
        >
          Go to Server Insights
        </button>
      </div>
    </div>
  );
}
