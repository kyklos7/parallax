import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, GiftIcon, PlusIcon, VolumeIcon, ScheduleIcon, PinIcon } from '../icons.jsx';
import {
  createEvent,
  deleteEvent,
  fetchEvents,
  patchEvent,
  rsvpEvent,
  unrsvpEvent,
  uploadImage,
} from '../api.js';
import { hasPerm, memberPermissions } from '../lib/constants.js';

function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v) {
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function fmtRange(ev) {
  const start = new Date(ev.scheduledStartTime);
  const end = ev.scheduledEndTime ? new Date(ev.scheduledEndTime) : null;
  const datePart = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const timePart = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${datePart} · ${timePart}${end ? ` – ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`;
}

const STATUS_LABEL = { SCHEDULED: 'Scheduled', ACTIVE: 'Live', COMPLETED: 'Ended', CANCELED: 'Canceled' };
const WEEKDAYS = [
  [0, 'Sun'],
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
];

function formatRecurrence(rec) {
  if (!rec || !rec.frequency) return '';
  const every = Number(rec.interval) > 1 ? `every ${rec.interval} ${rec.frequency === 'daily' ? 'days' : rec.frequency === 'weekly' ? 'weeks' : 'months'}` : rec.frequency;
  const parts = [`repeats ${every}`];
  if (Array.isArray(rec.byWeekday) && rec.byWeekday.length) {
    parts.push(rec.byWeekday.map((d) => (WEEKDAYS.find(([v]) => v === d) || [, String(d)])[1]).join(', '));
  }
  if (rec.count) parts.push(`${rec.count}×`);
  if (rec.until) parts.push(`until ${new Date(rec.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
  return parts.join(' · ');
}

function EventForm({ guild, initial, channels, onSubmit, onCancel, busy }) {
  const editingExisting = !!initial;
  const [step, setStep] = useState(editingExisting ? 2 : 1); // 1 Location, 2 Event Info, 3 Review
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [start, setStart] = useState(toLocalInput(initial?.scheduledStartTime || Date.now() + 3600000));
  const [end, setEnd] = useState(toLocalInput(initial?.scheduledEndTime || 0));
  const [entityType, setEntityType] = useState(initial?.entityType || 2);
  const [channelId, setChannelId] = useState(initial?.channelId || (channels.find((c) => c.type === 2)?.id || ''));
  const [location, setLocation] = useState(initial?.location || '');
  const [coverImage, setCoverImage] = useState(initial?.image || '');
  const initialRec = initial?.recurrence || {};
  const [frequency, setFrequency] = useState(initialRec.frequency || '');
  const [interval, setIntervalValue] = useState(String(initialRec.interval || 1));
  const [count, setCount] = useState(initialRec.count ? String(initialRec.count) : '');
  const [byWeekday, setByWeekday] = useState(Array.isArray(initialRec.byWeekday) ? initialRec.byWeekday : []);
  const [until, setUntil] = useState(toLocalInput(initialRec.until || 0));
  const [error, setError] = useState('');
  const [channelOpen, setChannelOpen] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState('');
  const coverInputRef = useRef(null);

  function toggleWeekday(day) {
    setByWeekday((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)));
  }

  const voiceChannels = channels.filter((c) => c.type === 2 || c.type === 13);
  const selectedChannel = channels.find((c) => c.id === channelId) || voiceChannels[0] || null;

  // Step 1 validation: a voice location needs a channel, somewhere-else needs a place.
  const step1Valid = entityType === 3 ? !!location.trim() : !!channelId || voiceChannels.length === 0;

  function buildPayload() {
    const startMs = fromLocalInput(start);
    const untilMs = until ? fromLocalInput(until) : null;
    const recInterval = Number(interval);
    const recCount = count ? Number(count) : null;
    return {
      name: name.trim(),
      description,
      scheduledStartTime: startMs,
      scheduledEndTime: end ? fromLocalInput(end) : null,
      entityType: Number(entityType),
      channelId: entityType === 3 ? null : channelId || null,
      location: entityType === 3 ? location.trim() : null,
      image: coverImage.trim() || null,
      recurrence: frequency
        ? {
            frequency,
            interval: recInterval,
            ...(recCount != null ? { count: recCount } : {}),
            ...(frequency === 'weekly' && byWeekday.length ? { byWeekday: byWeekday.slice().sort((a, b) => a - b) } : {}),
            ...(untilMs ? { until: untilMs } : {}),
          }
        : null,
    };
  }

  function validateInfo() {
    setError('');
    if (!name.trim()) return 'Give your event a name';
    const startMs = fromLocalInput(start);
    if (!startMs) return 'Pick a start time';
    const untilMs = until ? fromLocalInput(until) : null;
    if (frequency && untilMs && untilMs <= startMs) return 'Repeat-until date must be after the start time';
    const recInterval = Number(interval);
    if (frequency && (!Number.isInteger(recInterval) || recInterval < 1 || recInterval > 52)) return 'Repeat interval must be between 1 and 52';
    const recCount = count ? Number(count) : null;
    if (recCount != null && (!Number.isInteger(recCount) || recCount < 1 || recCount > 100)) return 'Repeat count must be between 1 and 100';
    if (end && fromLocalInput(end) && fromLocalInput(end) < startMs) return 'End time must be after the start time';
    return '';
  }

  async function next() {
    setError('');
    if (step === 1) {
      if (!step1Valid) {
        setError(entityType === 3 ? 'Enter where the event takes place' : 'Pick a voice channel');
        return;
      }
      // Defer the step swap one tick so the click that triggered it finishes
      // before the Next button is replaced in place.
      setTimeout(() => setStep(2), 60);
      return;
    }
    if (step === 2) {
      const msg = validateInfo();
      if (msg) {
        setError(msg);
        return;
      }
      setTimeout(() => setStep(3), 60);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (step < 3) {
      await next();
      return;
    }
    const msg = validateInfo();
    if (msg) {
      setError(msg);
      setStep(2);
      return;
    }
    try {
      await onSubmit(buildPayload());
    } catch (err) {
      setError(err.message || 'Could not save the event');
    }
  }

  const startMsPreview = fromLocalInput(start);
  const startsInMin = startMsPreview ? Math.round((startMsPreview - Date.now()) / 60000) : 0;
  const startsLabel =
    startsInMin <= 0
      ? 'Starting soon'
      : startsInMin < 60
        ? `Starting in ${startsInMin}m`
        : startsInMin < 60 * 24
          ? `Starting in ${Math.round(startsInMin / 60)}h`
          : `Starting ${new Date(startMsPreview).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  const whereLabel = entityType === 3 ? location.trim() || 'Somewhere Else' : selectedChannel ? selectedChannel.name : 'Voice Channel';

  return (
    <form className="event-form event-wizard" onSubmit={submit} data-step={step}>
      <div className="event-wizard-steps" aria-label="Create event steps">
        {[
          [1, 'Location'],
          [2, 'Event Info'],
          [3, 'Review'],
        ].map(([n, label]) => (
          <div key={n} className={`event-wizard-step ${step === n ? 'active' : step > n ? 'done' : ''}`}>
            <span className="event-wizard-bar" aria-hidden="true" />
            <span className="event-wizard-step-label">{label}</span>
          </div>
        ))}
      </div>
      {error ? <div className="auth-error">{error}</div> : null}

      {step === 1 ? (
        <div className="event-step event-step-location">
          <h3 className="event-step-title">Where is your event?</h3>
          <p className="event-step-sub">So no one gets lost on where to go.</p>
          <div className="event-location-options" role="radiogroup" aria-label="Event location type">
            <label className={`event-location-opt ${entityType !== 3 ? 'selected' : ''}`}>
              <input
                type="radio"
                name="ev-entity-radio"
                value="2"
                checked={entityType !== 3 && entityType !== 1}
                onChange={() => setEntityType(2)}
              />
              <span className="event-location-icon"><VolumeIcon size={18} /></span>
              <span className="event-location-body">
                <strong>Voice Channel</strong>
                <small>Hang out with voice, video, screenshare, and Go Live.</small>
              </span>
            </label>
            <label className={`event-location-opt ${entityType === 3 ? 'selected' : ''}`}>
              <input
                type="radio"
                name="ev-entity-radio"
                value="3"
                checked={entityType === 3}
                onChange={() => setEntityType(3)}
              />
              <span className="event-location-icon"><PinIcon size={18} /></span>
              <span className="event-location-body">
                <strong>Somewhere Else</strong>
                <small>Text channel, external link, or in-person location.</small>
              </span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="ev-entity" className="sr-only">WHERE</label>
            <select
              id="ev-entity"
              value={entityType}
              aria-label="Event location type"
              onChange={(e) => setEntityType(Number(e.target.value))}
              style={{ display: 'none' }}
            >
              <option value={2}>Voice Channel</option>
              <option value={1}>Stage Channel</option>
              <option value={3}>Somewhere Else</option>
            </select>
            {entityType === 3 ? (
              <input
                id="ev-loc"
                className="event-location-input"
                placeholder="Location"
                aria-label="Location"
                value={location}
                maxLength={200}
                onChange={(e) => setLocation(e.target.value)}
              />
            ) : (
              <div className="event-channel-picker">
                <button
                  type="button"
                  className="event-channel-select"
                  aria-haspopup="listbox"
                  aria-expanded={channelOpen}
                  onClick={() => setChannelOpen((v) => !v)}
                >
                  <VolumeIcon size={16} />
                  <span>{selectedChannel ? selectedChannel.name : 'Select a channel'}</span>
                  <span className="event-channel-caret" aria-hidden="true">{channelOpen ? '⌃' : '⌄'}</span>
                </button>
                {channelOpen ? (
                  <div className="event-channel-list" role="listbox" aria-label="Voice channels">
                    {voiceChannels.length ? (
                      voiceChannels.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          role="option"
                          aria-selected={c.id === channelId}
                          className={`event-channel-opt ${c.id === channelId ? 'selected' : ''}`}
                          onClick={() => {
                            setChannelId(c.id);
                            setChannelOpen(false);
                          }}
                        >
                          <VolumeIcon size={14} />
                          <span>{c.name}</span>
                          {c.id === channelId ? <span className="event-channel-check">✓</span> : null}
                        </button>
                      ))
                    ) : (
                      <div className="event-channel-empty">No voice channels yet.</div>
                    )}
                  </div>
                ) : null}
                <select
                  id="ev-channel"
                  value={channelId}
                  aria-label="CHANNEL"
                  onChange={(e) => setChannelId(e.target.value)}
                  style={{ display: 'none' }}
                >
                  <option value="">Select a channel…</option>
                  {channels
                    .filter((c) => (entityType === 1 ? c.type === 13 : [2, 13].includes(c.type)))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="event-step event-step-info">
          <h3 className="event-step-title">What&apos;s your event about?</h3>
          <p className="event-step-sub">Fill out the details of your event.</p>
          <div className="field">
            <label htmlFor="ev-name">Event Topic</label>
            <input id="ev-name" placeholder="What's your event?" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="gs-grid-2">
            <div className="field">
              <label htmlFor="ev-start">Start Date</label>
              <input id="ev-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ev-end">End (optional)</label>
              <input id="ev-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ev-repeat">Event Frequency</label>
            <select id="ev-repeat" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
              <option value="">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          {frequency ? (
            <div className="event-recurrence" data-testid="event-recurrence-fields">
              <div className="gs-grid-2">
                <div className="field">
                  <label htmlFor="ev-interval">EVERY</label>
                  <div className="event-interval-row">
                    <input
                      id="ev-interval"
                      type="number"
                      min="1"
                      max="52"
                      value={interval}
                      onChange={(e) => setIntervalValue(e.target.value)}
                    />
                    <span className="settings-muted">
                      {frequency === 'daily' ? 'day(s)' : frequency === 'weekly' ? 'week(s)' : 'month(s)'}
                    </span>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="ev-count">NUMBER OF OCCURRENCES (OPTIONAL)</label>
                  <input
                    id="ev-count"
                    type="number"
                    min="1"
                    max="100"
                    placeholder="No limit (up to 100)"
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </div>
              </div>
              {frequency === 'weekly' ? (
                <div className="field">
                  <label>REPEAT ON</label>
                  <div className="event-weekdays" role="group" aria-label="Repeat on weekdays">
                    {WEEKDAYS.map(([day, label]) => (
                      <button
                        key={day}
                        type="button"
                        className={`event-weekday ${byWeekday.includes(day) ? 'active' : ''}`}
                        aria-pressed={byWeekday.includes(day)}
                        data-testid={`event-weekday-${day}`}
                        onClick={() => toggleWeekday(day)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="settings-row-hint">Leave all off to repeat on the event&apos;s start weekday.</div>
                </div>
              ) : null}
              <div className="field">
                <label htmlFor="ev-until">ENDS ON (OPTIONAL)</label>
                <input id="ev-until" type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
              </div>
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="ev-desc">Description</label>
            <textarea
              id="ev-desc"
              rows={3}
              maxLength={1000}
              placeholder="Tell people a little more about your event. Markdown, new lines, and links are supported."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ev-cover">Cover Image</label>
            <div className="settings-row-hint">We recommend an image that&apos;s at least 800px wide and 320px tall.</div>
            <div className="ev-cover-row">
              <button
                type="button"
                className="btn btn-primary btn-small ev-cover-upload"
                data-testid="event-cover-upload"
                disabled={coverBusy}
                onClick={() => coverInputRef.current?.click()}
              >
                {coverBusy ? 'Uploading…' : 'Upload Cover Image'}
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="ev-cover-file"
                aria-label="Choose a cover image file"
                onChange={async (e) => {
                  const file = e.target.files && e.target.files[0];
                  e.target.value = '';
                  if (!file) return;
                  setCoverError('');
                  setCoverBusy(true);
                  try {
                    const up = await uploadImage(file);
                    setCoverImage(up.url || up.path || '');
                  } catch (err) {
                    setCoverError(err.message || 'Could not upload that image');
                  } finally {
                    setCoverBusy(false);
                  }
                }}
              />
              <input
                id="ev-cover"
                className="ev-cover-url"
                placeholder="Or paste an image URL"
                value={coverImage}
                maxLength={512}
                onChange={(e) => setCoverImage(e.target.value)}
              />
            </div>
            {coverError ? <div className="ev-cover-error" role="alert">{coverError}</div> : null}
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="event-step event-step-review">
          <div className="event-preview-card" data-testid="event-preview-card">
            {coverImage.trim() ? (
              <div className="event-preview-cover" style={{ backgroundImage: `url(${coverImage.trim()})` }} />
            ) : null}
            <div className="event-preview-top">
              <span className="event-preview-when"><ScheduleIcon size={14} /> {startsLabel}</span>
              <span className="event-preview-who">
                <span className="event-preview-dot" aria-hidden="true">✦</span>
                <span className="event-preview-count">0</span>
              </span>
            </div>
            <div className="event-preview-name">{name.trim() || 'Untitled Event'}</div>
            {description.trim() ? <div className="event-preview-desc">{description.trim()}</div> : null}
            <div className="event-preview-where">
              <VolumeIcon size={16} /> {whereLabel}
            </div>
          </div>
          <h3 className="event-step-title">Here&apos;s a preview of your event.</h3>
          <p className="event-step-sub">This event will auto start when it&apos;s time.</p>
        </div>
      ) : null}

      <div className="modal-actions event-wizard-actions">
        {step > 1 ? (
          <button type="button" className="btn btn-link event-wizard-back" onClick={() => setStep((s) => s - 1)}>
            Back
          </button>
        ) : null}
        <span className="event-wizard-spacer" />
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        {step < 3 ? (
          <button
            type="button"
            className="btn btn-primary"
            data-testid="event-wizard-next"
            disabled={step === 1 && !step1Valid}
            onClick={next}
          >
            Next
          </button>
        ) : (
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : initial ? 'Save Event' : 'Create Event'}
          </button>
        )}
      </div>
    </form>
  );
}

export default function EventsModal({ guild, user, onClose, toast, onOpenRoles }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPast, setShowPast] = useState(false);
  const [editing, setEditing] = useState(null); // null | 'new' | event
  const [busy, setBusy] = useState(false);

  const me = (guild.members || []).find((m) => m.user?.id === user.id);
  const myPerms = useMemo(() => memberPermissions(guild, me), [guild, me]);
  const canManage = hasPerm(myPerms, 33);
  const channels = (guild.channels || []).filter((c) => [2, 13, 0, 15].includes(c.type));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchEvents(guild.id, { upcoming: showPast ? undefined : 'true', limit: 50 });
      setEvents(Array.isArray(list) ? list : []);
    } catch (err) {
      toast?.(err.message || 'Could not load events');
    } finally {
      setLoading(false);
    }
  }, [guild.id, showPast, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function create(payload) {
    setBusy(true);
    try {
      await createEvent(guild.id, payload);
      toast?.('Event created', 'success');
      setEditing(null);
      load();
      setBusy(false);
    } catch (err) {
      setBusy(false);
      throw err;
    }
  }

  async function update(ev, payload) {
    setBusy(true);
    try {
      await patchEvent(guild.id, ev.id, payload);
      toast?.('Event updated', 'success');
      setEditing(null);
      load();
      setBusy(false);
    } catch (err) {
      setBusy(false);
      throw err;
    }
  }

  async function cancelEvent(ev) {
    if (!window.confirm(`Cancel "${ev.name}"?`)) return;
    try {
      await patchEvent(guild.id, ev.id, { status: 'CANCELED' });
      toast?.('Event canceled', 'success');
      load();
    } catch (err) {
      toast?.(err.message || 'Could not cancel the event');
    }
  }

  async function removeEvent(ev) {
    if (!window.confirm(`Delete "${ev.name}"?`)) return;
    try {
      await deleteEvent(guild.id, ev.id);
      toast?.('Event deleted', 'success');
      load();
    } catch (err) {
      toast?.(err.message || 'Could not delete the event');
    }
  }

  async function toggleRsvp(ev, status) {
    const mine = ev.userInterest;
    try {
      if (mine === status) await unrsvpEvent(guild.id, ev.id);
      else await rsvpEvent(guild.id, ev.id, status);
      load();
    } catch (err) {
      toast?.(err.message || 'Could not update your RSVP');
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal modal-wide events-modal ${editing ? 'events-modal-wizard' : ''}`} role="dialog" aria-modal="true" aria-label="Server events">
        {editing ? (
          <EventForm
            guild={guild}
            channels={channels}
            initial={editing === 'new' ? null : editing}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSubmit={(payload) => (editing === 'new' ? create(payload) : update(editing, payload))}
          />
        ) : (
          <>
            <button className="modal-close" aria-label="Close" onClick={onClose}>
              <CloseIcon size={18} />
            </button>
            <div className="events-head">
              <span className="events-head-icon"><ScheduleIcon size={18} /></span>
              <h2 className="events-head-title">Events</h2>
              {canManage ? (
                <button type="button" className="btn btn-primary btn-small events-create-btn" onClick={() => setEditing('new')}>
                  Create Event
                </button>
              ) : null}
            </div>
            {events.length ? (
              <div className="gs-segment events-tabs">
                <button type="button" className={!showPast ? 'active' : ''} onClick={() => setShowPast(false)}>
                  Upcoming
                </button>
                <button type="button" className={showPast ? 'active' : ''} onClick={() => setShowPast(true)}>
                  All / Past
                </button>
                {canManage ? (
                  <button type="button" onClick={() => setEditing('new')}>
                    <PlusIcon size={14} /> New Event
                  </button>
                ) : null}
              </div>
            ) : null}
            {loading ? (
          <div className="gs-empty">Loading events…</div>
        ) : events.length === 0 ? (
          <div className="events-empty">
            <div className="events-empty-title">There are no upcoming events.</div>
            <p className="events-empty-sub">Schedule an event for any planned activity in your server.</p>
            <p className="events-empty-sub">
              You can give other people permission to create events in{' '}
              <button
                type="button"
                className="events-empty-link"
                data-testid="events-roles-link"
                onClick={() => {
                  onClose?.();
                  onOpenRoles?.();
                }}
              >
                Server Settings &gt; Roles
              </button>
              .
            </p>
          </div>
        ) : (
          <div className="event-list">
            {events.map((ev) => {
              const mine = ev.userInterest;
              const mineIsCreator = ev.creatorId === user.id;
              const mineCanManage = canManage || mineIsCreator;
              const ch = channels.find((c) => c.id === ev.channelId);
              return (
                <div className={`event-card ${ev.status === 'CANCELED' ? 'canceled' : ''}`} key={ev.id} data-event-id={ev.id}>
                  <div className="event-card-head">
                    <strong>{ev.name}</strong>
                    <span className={`event-status event-status-${ev.status}`}>{STATUS_LABEL[ev.status] || ev.status}</span>
                  </div>
                  <div className="event-time">{fmtRange(ev)}</div>
                  <div className="event-where">
                    {ev.entityType === 3 ? ev.location || 'External location' : ch ? `# ${ch.name}` : ev.channelId ? 'Channel' : '—'}
                    {ev.recurrence ? ` · ${formatRecurrence(ev.recurrence)}` : ''}
                  </div>
                  {ev.description ? <div className="event-desc">{ev.description}</div> : null}
                  <div className="event-foot">
                    <span className="event-interest">
                      {ev.interestedCount || 0} interested
                    </span>
                    <div className="event-actions">
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'interested' ? 'btn-primary' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'interested')}
                      >
                        {mine === 'interested' ? 'Interested ✓' : 'Interested'}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'going' ? 'btn-primary' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'going')}
                      >
                        {mine === 'going' ? 'Going ✓' : 'Going'}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'no' ? 'btn-danger' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'no')}
                      >
                        {mine === 'no' ? 'Not Going ✓' : 'Not Going'}
                      </button>
                      {mineCanManage && ev.status === 'SCHEDULED' ? (
                        <>
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(ev)}>
                            Edit
                          </button>
                          <button type="button" className="btn btn-danger btn-small" onClick={() => cancelEvent(ev)}>
                            Cancel
                          </button>
                        </>
                      ) : null}
                      {mineIsCreator || canManage ? (
                        <button type="button" className="btn btn-danger btn-small" onClick={() => removeEvent(ev)}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
