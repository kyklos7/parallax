import React from 'react';
import { CloseIcon, HashIcon, VolumeIcon } from '../icons.jsx';

const TYPE_NAMES = { 0: 'Text channel', 2: 'Voice channel', 4: 'Category', 5: 'Announcement channel', 13: 'Stage channel', 15: 'Forum channel', 16: 'Media channel' };

export default function ChannelInfoModal({ channel, onClose }) {
  if (!channel) return null;
  const voice = channel.type === 2 || channel.type === 13;
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal channel-info-modal" role="dialog" aria-modal="true" aria-label="Channel info">
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title channel-info-title">
          {voice ? <VolumeIcon size={20} /> : <HashIcon size={20} />} {channel.name}
        </h2>
        <p className="modal-subtitle">{TYPE_NAMES[channel.type] || 'Channel'}</p>
        {channel.topic ? (
          <div className="field">
            <label>TOPIC</label>
            <p className="channel-info-topic">{channel.topic}</p>
          </div>
        ) : null}
        <div className="channel-info-grid">
          <div><span>ID</span><code>{channel.id}</code></div>
          <div><span>Position</span><strong>{channel.position ?? 0}</strong></div>
          <div><span>Slowmode</span><strong>{channel.slowmode ? `${channel.slowmode}s` : 'Off'}</strong></div>
          <div><span>Age-restricted</span><strong>{channel.nsfw ? 'Yes' : 'No'}</strong></div>
          <div><span>Created</span><strong>{channel.createdAt ? new Date(channel.createdAt).toLocaleString() : '—'}</strong></div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
