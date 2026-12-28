// Dynamic favicon with an unread badge, drawn on a canvas in the brand colours.

const originals = new Map();
let lastKey = '__unset__';

function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawIcon(count) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const grad = c.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#5B5BF0');
  grad.addColorStop(1, '#8B5CF6');
  c.fillStyle = grad;
  roundedRect(c, 0, 0, size, size, 18);
  c.fill();
  // Two offset planes = the parallax mark.
  c.save();
  c.translate(size / 2, size / 2);
  c.rotate(-0.2);
  c.fillStyle = 'rgba(255,255,255,0.55)';
  roundedRect(c, -20, -16, 22, 34, 6);
  c.fill();
  c.fillStyle = '#ffffff';
  roundedRect(c, -8, -18, 22, 34, 6);
  c.fill();
  c.restore();
  if (count > 0) {
    c.beginPath();
    c.arc(47, 17, 17, 0, Math.PI * 2);
    c.fillStyle = '#f23f43';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#202024';
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = 'bold 19px Inter, Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const label = count > 99 ? '99+' : String(count);
    c.font = `bold ${label.length > 2 ? 14 : 19}px Inter, Arial, sans-serif`;
    c.fillText(label, 47, 18);
  }
  return canvas.toDataURL('image/png');
}

export function setFaviconBadge(count) {
  if (typeof document === 'undefined') return;
  const links = Array.from(document.querySelectorAll('link[rel~="icon"]'));
  if (!links.length) return;
  const n = Math.max(0, Number(count) || 0);
  const key = n > 99 ? '99+' : String(n);
  if (key === lastKey) return;
  lastKey = key;
  for (const l of links) {
    if (!originals.has(l)) {
      originals.set(l, {
        href: l.getAttribute('href'),
        type: l.getAttribute('type'),
        sizes: l.getAttribute('sizes'),
      });
    }
  }
  if (n === 0) {
    for (const l of links) {
      const o = originals.get(l);
      if (!o) continue;
      if (o.href) l.setAttribute('href', o.href);
      if (o.type) l.setAttribute('type', o.type);
      if (o.sizes) l.setAttribute('sizes', o.sizes);
    }
    return;
  }
  const data = drawIcon(n);
  if (!data) return;
  for (const l of links) {
    l.setAttribute('href', data);
    l.setAttribute('type', 'image/png');
    l.removeAttribute('sizes');
  }
}
