import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, loadTheme } from './lib/theme.js';
import { applyAppearancePrefs, loadAppearancePrefs } from './lib/prefs.js';
import { initTooltips } from './lib/tooltips.js';
import './styles.css';
import './mobile.css';

// Apply theme + appearance before first paint to avoid a flash.
const bootTheme = applyTheme(loadTheme());
applyAppearancePrefs(loadAppearancePrefs(), bootTheme);
if (typeof document !== 'undefined') {
  initTooltips();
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
