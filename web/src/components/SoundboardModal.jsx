import React, { useEffect, useState } from 'react';
import { CloseIcon, VolumeIcon } from '../icons.jsx';
import { fetchSoundboard, mediaUrl } from '../api.js';

export default function SoundboardModal({ guildId, channelId, sendGateway, onClose, toast }) {
  const [sounds, setSounds] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSoundboard(guildId)
      .then((list) => setSounds(Array.isArray(list) ? list : []))
      .catch(() => setSounds([]))
      .finally(() => setLoading(false));
  }, [guildId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function play(sound) {
    try {
      sendGateway({ type: 'SOUNDBOARD_SEND', data: { channelId, soundId: sound.id } });
    } catch {
      toast?.('Could not play that sound');
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal soundboard-modal" role="dialog" aria-modal="true" aria-label="Soundboard">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Soundboard</h2>
        <p className="modal-subtitle">Play a sound for everyone in your voice channel.</p>
        {loading ? (
          <div className="gs-empty">Loading sounds…</div>
        ) : sounds.length === 0 ? (
          <div className="gs-empty">No sounds yet. Upload some in Server Settings → Expressions → Soundboard.</div>
        ) : (
          <div className="soundboard-grid">
            {sounds.map((s) => (
              <button type="button" key={s.id} className="soundboard-btn" onClick={() => play(s)}>
                <VolumeIcon size={18} />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
