import React from 'react';

export function isPollExpired(poll) {
  if (!poll) return false;
  return !!poll.ended || !!poll.expired || (poll.expiresAt && poll.expiresAt <= Date.now());
}

export default function PollCard({ poll, userId, onVote, onRetract, onClosePoll }) {
  if (!poll) return null;
  const mine = Array.isArray(poll.userVotes) ? poll.userVotes.map(String) : [];
  const expired = isPollExpired(poll);
  const total = poll.totalVotes || 0;
  const answers = poll.answers || [];
  const canClose = !expired && poll.creatorId && poll.creatorId === userId;

  function click(answerId) {
    if (expired || !onVote) return;
    if (poll.multiselect) {
      const next = mine.includes(answerId) ? mine.filter((id) => id !== answerId) : [...mine, answerId];
      if (next.length === 0) onRetract?.();
      else onVote(next);
    } else if (mine.includes(answerId)) {
      onRetract?.();
    } else {
      onVote([answerId]);
    }
  }

  return (
    <div className={`poll-card ${expired ? 'expired' : ''}`} data-poll-id={poll.id}>
      <div className="poll-question">
        {poll.question}
        {poll.multiselect ? <span className="poll-tag">Multiple choice</span> : null}
      </div>
      <div className="poll-answers">
        {answers.map((a) => {
          const voted = mine.includes(a.answerId);
          const pct = total > 0 ? Math.round((a.voteCount / total) * 100) : 0;
          return (
            <button
              type="button"
              key={a.answerId}
              className={`poll-answer ${voted ? 'voted' : ''}`}
              disabled={expired}
              aria-pressed={voted}
              onClick={() => click(a.answerId)}
            >
              <span className="poll-answer-fill" style={{ width: `${pct}%` }} />
              <span className="poll-answer-label">
                <span className="poll-answer-check">{voted ? '✓' : ''}</span>
                {a.emoji ? <span className="poll-answer-emoji">{a.emoji}</span> : null}
                <span className="poll-answer-text">{a.text}</span>
                <span className="poll-answer-pct">{pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="poll-foot">
        <span>
          {total} vote{total === 1 ? '' : 's'}
        </span>
        {expired ? (
          <span> · Final results · Poll ended</span>
        ) : poll.expiresAt ? (
          <span> · Ends {new Date(poll.expiresAt).toLocaleString()}</span>
        ) : null}
        {canClose && onClosePoll ? (
          <button type="button" className="poll-close-btn" onClick={() => onClosePoll(poll)}>
            End poll
          </button>
        ) : null}
      </div>
    </div>
  );
}
