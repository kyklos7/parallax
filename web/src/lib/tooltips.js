// Global 300 ms custom tooltip layer. Native `title` attributes are converted
// into data-tip on hover/focus and restored on leave so every existing control
// gets a styled tooltip without touching call sites.
let tipEl = null;
let showTimer = null;
let activeEl = null;

function ensureTip() {
  if (tipEl) return tipEl;
  tipEl = document.createElement('div');
  tipEl.className = 'parallax-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  document.body.appendChild(tipEl);
  return tipEl;
}

function hide() {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  if (tipEl) tipEl.classList.remove('visible');
  activeEl = null;
}

function position(target) {
  const tip = ensureTip();
  const rect = target.getBoundingClientRect();
  const tr = tip.getBoundingClientRect();
  let top = rect.top - tr.height - 8;
  if (top < 4) top = rect.bottom + 8;
  let left = rect.left + rect.width / 2 - tr.width / 2;
  left = Math.max(6, Math.min(window.innerWidth - tr.width - 6, left));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function schedule(el) {
  if (!el || el === activeEl) return;
  if (activeEl) {
    const title = activeEl.dataset.tip;
    if (title && !activeEl.title) activeEl.title = title;
  }
  const text = el.getAttribute('title') || el.dataset.tip;
  if (!text) return;
  if (el.getAttribute('title')) {
    el.dataset.tip = el.getAttribute('title');
    el.removeAttribute('title');
  }
  activeEl = el;
  if (showTimer) clearTimeout(showTimer);
  showTimer = setTimeout(() => {
    const tip = ensureTip();
    const value = (el.dataset && el.dataset.tip) || text;
    if (!value || !document.body.contains(el)) return;
    tip.textContent = value;
    tip.classList.add('visible');
    position(el);
  }, 300);
}

function release(el) {
  if (activeEl && (!el || activeEl === el)) {
    const title = activeEl.dataset.tip;
    if (title && !activeEl.title) activeEl.title = title;
    activeEl = null;
  }
  hide();
}

export function initTooltips() {
  if (typeof document === 'undefined' || document.__parallaxTooltips) return;
  document.__parallaxTooltips = true;
  document.addEventListener(
    'pointerover',
    (e) => {
      const el = e.target && e.target.closest ? e.target.closest('[title], [data-tip]') : null;
      if (el) schedule(el);
    },
    true
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      const el = e.target && e.target.closest ? e.target.closest('[title], [data-tip]') : null;
      if (el && activeEl === el) release(el);
    },
    true
  );
  document.addEventListener('focusin', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[title], [data-tip]') : null;
    if (el) schedule(el);
  });
  document.addEventListener('focusout', () => release());
  document.addEventListener('mousedown', () => release(), true);
  window.addEventListener('scroll', () => hide(), true);
  window.addEventListener('resize', () => hide());
}
