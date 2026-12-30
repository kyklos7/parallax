import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, loadTheme } from './lib/theme.js';
import { applyAppearancePrefs, loadAppearancePrefs } from './lib/prefs.js';
import { initTooltips } from './lib/tooltips.js';
import './styles.css';
import './mobile.css';

// iOS Safari still pinch-zooms on some gesture paths even with user-scalable=no
// in the viewport meta (a deliberate app-shell choice, like Discord). Block the
// Safari gesture events and multi-touch drags while leaving single-finger
// scrolling and browser text-size settings intact.
function initZoomGuards() {
  const prevent = (e) => {
    e.preventDefault();
  };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, prevent, { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    },
    { passive: false }
  );
}

// Apply theme + appearance before first paint to avoid a flash.
const bootTheme = applyTheme(loadTheme());
applyAppearancePrefs(loadAppearancePrefs(), bootTheme);
if (typeof document !== 'undefined') {
  initTooltips();
  initZoomGuards();
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* PWA installability is optional */
    });
  });
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
