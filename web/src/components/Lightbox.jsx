import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CloseIcon, PlusIcon, SearchIcon } from '../icons.jsx';

function MinusGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function DownloadGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Lightbox({ src, alt = '', onClose, spoiler = false }) {
  const [zoom, setZoom] = useState(1);
  const [revealed, setRevealed] = useState(!spoiler);
  const hidden = spoiler && !revealed;
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  const reset = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    reset();
    setRevealed(!spoiler);
  }, [src, reset, spoiler]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(5, +(z + 0.25).toFixed(2)));
      else if (e.key === '-') setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      else if (e.key === '0') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, reset]);

  if (!src) return null;

  function step(delta) {
    setZoom((z) => {
      const next = Math.max(0.5, Math.min(5, +(z + delta).toFixed(2)));
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }

  function onWheel(e) {
    e.preventDefault();
    step(e.deltaY < 0 ? 0.25 : -0.25);
  }

  function onMouseDown(e) {
    if (zoom <= 1) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, ox: offset.x, oy: offset.y };
    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      setOffset({ x: d.ox + (ev.clientX - d.startX), y: d.oy + (ev.clientY - d.startY) });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  const filename = (() => {
    try {
      const u = new URL(src, window.location.origin);
      return decodeURIComponent(u.pathname.split('/').pop() || 'image');
    } catch {
      return 'image';
    }
  })();

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <button className="lightbox-close" aria-label="Close image" onClick={onClose}>
        <CloseIcon size={24} />
      </button>
      <div className="lightbox-toolbar" role="toolbar" aria-label="Image controls">
        <button type="button" className="lightbox-tool" aria-label="Zoom out" title="Zoom out (-)" onClick={() => step(-0.25)}>
          <MinusGlyph />
        </button>
        <span className="lightbox-zoom-label" data-testid="lightbox-zoom-label">
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" className="lightbox-tool" aria-label="Zoom in" title="Zoom in (+)" onClick={() => step(0.25)}>
          <PlusIcon size={18} />
        </button>
        <button type="button" className="lightbox-tool" aria-label="Reset zoom" title="Reset zoom (0)" onClick={reset}>
          <SearchIcon size={18} />
        </button>
        <a className="lightbox-tool" href={src} download={filename} aria-label="Download image" title="Download">
          <DownloadGlyph />
        </a>
      </div>
      {hidden ? (
        <button
          type="button"
          className="lightbox-spoiler"
          data-testid="lightbox-spoiler"
          aria-label="Spoiler image — click to reveal"
          onClick={() => setRevealed(true)}
        >
          <img src={src} alt="Spoiler image" className="lightbox-img lightbox-img-blur" draggable="false" />
          <span className="lightbox-spoiler-cover">SPOILER</span>
          <span className="lightbox-spoiler-hint">Click to reveal</span>
        </button>
      ) : (
        <img
          src={src}
          alt={alt}
          className={`lightbox-img ${zoom > 1 ? 'zoomed' : ''}`}
          draggable="false"
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`, cursor: zoom > 1 ? 'grab' : 'default' }}
          onClick={(e) => e.stopPropagation()}
          onWheel={onWheel}
          onMouseDown={onMouseDown}
        />
      )}
      <a className="lightbox-open" href={src} target="_blank" rel="noreferrer noopener">
        Open original
      </a>
    </div>
  );
}
