import React, { useEffect } from 'react';
import { CloseIcon } from '../icons.jsx';

export default function Lightbox({ src, alt = '', onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!src) return null;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <button className="lightbox-close" aria-label="Close image" onClick={onClose}>
        <CloseIcon size={24} />
      </button>
      <img src={src} alt={alt} className="lightbox-img" onClick={(e) => e.stopPropagation()} />
      <a className="lightbox-open" href={src} target="_blank" rel="noreferrer noopener">
        Open original
      </a>
    </div>
  );
}
