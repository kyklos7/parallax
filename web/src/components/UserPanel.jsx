import React from 'react';
import Avatar from '../Avatar.jsx';
import { GearIcon, HeadphonesIcon, MicIcon } from '../icons.jsx';

export default function UserPanel({ user, voice, voiceSnap, onUserMenu, onUserStatusMenu }) {
  return (
    <div className="user-panel">
      <button className="user-panel-main" aria-label="User menu" onClick={onUserStatusMenu}>
        <Avatar user={user} size={32} status="online" />
        <div className="user-panel-text">
          <div className="user-panel-name">{user.displayName || user.username}</div>
          <div className="user-panel-tag">
            {user.customStatus && user.customStatus.text
              ? `${user.customStatus.emoji ? `${user.customStatus.emoji} ` : ''}${user.customStatus.text}`
              : `@${user.username}`}
          </div>
        </div>
      </button>
      <div className="user-panel-actions">
        <button
          className={`icon-btn ${voiceSnap && voiceSnap.selfMute ? 'voice-btn-active' : ''}`}
          aria-label="Mute"
          title={voiceSnap && voiceSnap.selfMute ? 'Unmute' : 'Mute'}
          onClick={() => voice && voice.toggleMute && voice.toggleMute()}
        >
          <MicIcon size={20} muted={!!(voiceSnap && voiceSnap.selfMute)} />
        </button>
        <button
          className={`icon-btn ${voiceSnap && voiceSnap.selfDeaf ? 'voice-btn-active' : ''}`}
          aria-label="Deafen"
          title={voiceSnap && voiceSnap.selfDeaf ? 'Undeafen' : 'Deafen'}
          onClick={() => voice && voice.toggleDeaf && voice.toggleDeaf()}
        >
          <HeadphonesIcon size={20} />
        </button>
        <button className="icon-btn" aria-label="User settings" title="User settings" onClick={onUserMenu}>
          <GearIcon size={20} />
        </button>
      </div>
    </div>
  );
}
