import React, { useEffect, useRef, useState } from 'react';

const VIEW = 280;
const OUT = 256;

/**
 * Square avatar cropper: drag to pan, slider to zoom, exports a 256×256 PNG.
 */
export default function AvatarCropModal({ file, onCancel, onDone }) {
  const [src, setSrc] = useState('');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const imgRef = useRef(null);
  const dragRef = useRef(null);
  const [dims, setDims] = useState({ w: 1, h: 1 });

  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setSrc(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    };
  }, [file]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  function baseScale() {
    if (!dims.w || !dims.h) return 1;
    return Math.max(VIEW / dims.w, VIEW / dims.h);
  }

  function onMouseDown(e) {
    e.preventDefault();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      setOffset({ x: d.ox + (ev.clientX - d.sx), y: d.oy + (ev.clientY - d.sy) });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function exportCrop() {
    const img = imgRef.current;
    if (!img || !img.complete) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUT;
      canvas.height = OUT;
      const ctx = canvas.getContext('2d');
      const bs = baseScale() * zoom;
      const dw = dims.w * bs * (OUT / VIEW);
      const dh = dims.h * bs * (OUT / VIEW);
      const dx = OUT / 2 - dw / 2 + offset.x * (OUT / VIEW);
      const dy = OUT / 2 - dh / 2 + offset.y * (OUT / VIEW);
      ctx.fillStyle = '#1a1a1e';
      ctx.fillRect(0, 0, OUT, OUT);
      ctx.drawImage(img, dx, dy, dw, dh);
      canvas.toBlob(
        (blob) => {
          setBusy(false);
          if (!blob) {
            onCancel?.();
            return;
          }
          const ext = 'png';
          const name = (file && file.name ? file.name.replace(/\.[^.]+$/, '') : 'avatar') + `-cropped.${ext}`;
          const outFile = new File([blob], name, { type: 'image/png' });
          onDone?.(outFile);
        },
        'image/png',
        0.95
      );
    } catch {
      setBusy(false);
      onCancel?.();
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel?.()}>
      <div className="modal avatar-crop-modal" role="dialog" aria-modal="true" aria-label="Crop avatar" data-testid="avatar-crop-modal">
        <h2 className="modal-title">Crop avatar</h2>
        <p className="modal-subtitle">Drag to reposition and zoom to choose the square that will be your avatar.</p>
        <div
          className="avatar-crop-stage"
          style={{ width: VIEW, height: VIEW }}
          onMouseDown={onMouseDown}
        >
          {src ? (
            <img
              ref={imgRef}
              src={src}
              alt=""
              draggable="false"
              onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
              style={{
                width: dims.w * baseScale(),
                height: dims.h * baseScale(),
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${zoom})`,
              }}
            />
          ) : null}
          <span className="avatar-crop-ring" aria-hidden="true" />
        </div>
        <div className="avatar-crop-zoom">
          <label htmlFor="avatar-crop-zoom">Zoom</label>
          <input
            id="avatar-crop-zoom"
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" data-testid="avatar-crop-save" disabled={busy} onClick={exportCrop}>
            {busy ? 'Cropping…' : 'Save Avatar'}
          </button>
        </div>
      </div>
    </div>
  );
}
