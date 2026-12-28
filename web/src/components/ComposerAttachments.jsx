import React from 'react';
import { CloseIcon, EyeIcon, EyeOffIcon, FileIcon, RetryIcon } from '../icons.jsx';
import { formatBytesShort } from '../lib/upload.js';

// Preview strip shown above the composer while files upload / are queued.
export default function ComposerAttachments({ items, onRemove, onRetry, onToggleSpoiler }) {
  if (!items.length) return null;
  return (
    <div className="attach-strip" role="list" aria-label="Attachments">
      {items.map((it) => {
        const isImage = it.preview && /^image\//.test(it.file?.type || '');
        const uploading = it.status === 'uploading';
        const failed = it.status === 'error';
        return (
          <div
            key={it.key}
            role="listitem"
            className={`attach-item ${isImage ? 'is-image' : ''} ${failed ? 'is-failed' : ''} ${
              it.status === 'done' ? 'is-done' : ''
            } ${it.spoiler ? 'is-spoiler' : ''}`}
            data-status={it.status}
            data-name={it.name}
          >
            <div className="attach-thumb-wrap">
              {isImage ? (
                <img className="attach-thumb" src={it.preview} alt="" draggable="false" />
              ) : (
                <div className="attach-thumb attach-file">
                  <FileIcon size={26} />
                </div>
              )}
              {it.spoiler ? <span className="attach-spoiler-cover" aria-hidden="true">SPOILER</span> : null}
            </div>
            <div className="attach-info">
              <div className="attach-name" title={it.name}>
                {it.name}
              </div>
              <div className="attach-meta">
                {failed ? (
                  <span className="attach-error-text">{it.error || 'Upload failed'}</span>
                ) : uploading ? (
                  <span>{it.progress >= 100 ? 'Finishing…' : `Uploading ${it.progress}%`}</span>
                ) : (
                  <span>{formatBytesShort(it.size)}</span>
                )}
              </div>
              {uploading ? (
                <div className="attach-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={it.progress}>
                  <span style={{ width: `${it.progress}%` }} />
                </div>
              ) : null}
              {failed ? (
                <button type="button" className="attach-retry" onClick={() => onRetry(it.key)}>
                  <RetryIcon size={13} /> Retry
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className={`attach-spoiler-toggle ${it.spoiler ? 'active' : ''}`}
              aria-label={it.spoiler ? `Remove spoiler from ${it.name}` : `Mark ${it.name} as spoiler`}
              aria-pressed={!!it.spoiler}
              title={it.spoiler ? 'Spoiler on — click to turn off' : 'Mark as spoiler'}
              data-testid="attach-spoiler-toggle"
              onClick={() => onToggleSpoiler && onToggleSpoiler(it.key)}
            >
              {it.spoiler ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
            </button>
            <button
              type="button"
              className="attach-remove"
              aria-label={`Remove ${it.name}`}
              title="Remove"
              onClick={() => onRemove(it.key)}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export const MAX_ATTACHMENTS = Infinity;
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
