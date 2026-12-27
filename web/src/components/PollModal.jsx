import React, { useState } from 'react';
import { CloseIcon, PlusIcon, TrashIcon } from '../icons.jsx';
import { createPoll } from '../api.js';

const DURATIONS = [
  [3600, '1 hour'],
  [4 * 3600, '4 hours'],
  [8 * 3600, '8 hours'],
  [24 * 3600, '24 hours'],
  [3 * 86400, '3 days'],
  [7 * 86400, '7 days'],
];

export default function PollModal({ channel, onClose, onCreated, toast }) {
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState(['', '']);
  const [multiselect, setMultiselect] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [duration, setDuration] = useState(86400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function setAnswer(i, val) {
    setAnswers((prev) => prev.map((a, idx) => (idx === i ? val : a)));
  }
  function addAnswer() {
    if (answers.length >= 10) return;
    setAnswers((prev) => [...prev, '']);
  }
  function removeAnswer(i) {
    if (answers.length <= 2) return;
    setAnswers((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function submit(e) {
    e.preventDefault();
    const q = question.trim();
    const clean = answers.map((a) => a.trim()).filter(Boolean);
    if (!q) {
      setError('Write a question for your poll');
      return;
    }
    if (clean.length < 2) {
      setError('Add at least two answers');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await createPoll(channel.id, {
        question: q,
        answers: clean,
        multiselect,
        anonymous,
        durationSeconds: duration,
      });
      onCreated?.(res);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not create the poll');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal cs-modal" role="dialog" aria-modal="true" aria-label="Create poll">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Create Poll</h2>
        <form onSubmit={submit} className="poll-form">
          {error ? <div className="auth-error">{error}</div> : null}
          <div className="field">
            <label htmlFor="poll-question">QUESTION</label>
            <input
              id="poll-question"
              autoFocus
              value={question}
              maxLength={300}
              placeholder="What should we play next?"
              onChange={(e) => setQuestion(e.target.value)}
            />
          </div>
          <div className="field">
            <label>ANSWERS</label>
            {answers.map((a, i) => (
              <div className="poll-answer-input" key={i}>
                <input
                  aria-label={`Answer ${i + 1}`}
                  value={a}
                  maxLength={100}
                  placeholder={`Answer ${i + 1}`}
                  onChange={(e) => setAnswer(i, e.target.value)}
                />
                <button
                  type="button"
                  aria-label={`Remove answer ${i + 1}`}
                  disabled={answers.length <= 2}
                  onClick={() => removeAnswer(i)}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-ghost btn-small" disabled={answers.length >= 10} onClick={addAnswer}>
              <PlusIcon size={14} /> Add answer
            </button>
          </div>
          <div className="poll-opts">
            <label className="gs-role-toggle">
              <input type="checkbox" checked={multiselect} onChange={(e) => setMultiselect(e.target.checked)} />
              <span>Allow multiple answers</span>
            </label>
            <label className="gs-role-toggle">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              <span>Anonymous votes</span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="poll-duration">DURATION</label>
            <select id="poll-duration" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {DURATIONS.map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Posting…' : 'Post Poll'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
