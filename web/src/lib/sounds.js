import { storageGet, storageSetJson } from './storage.js';

// Synthesised Web Audio UI + notification sounds (no audio files to ship).

const KEY = 'sound_settings';

const DEFAULTS = {
  enabled: true,
  volume: 0.7,
  messages: true,
  mentions: true,
  events: true,
  ui: true,
};

export function loadSoundSettings() {
  try {
    const raw = storageGet(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSoundSettings(next) {
  storageSetJson(KEY, { ...loadSoundSettings(), ...next });
}

let ctx = null;

function audio() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    try {
      ctx = new AC();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') {
    try {
      ctx.resume();
    } catch {
      /* needs a user gesture */
    }
  }
  return ctx;
}

export function unlockAudio() {
  audio();
}

// [frequency, offsetSeconds, durationSeconds]
const TONES = {
  message: [
    [660, 0, 0.07],
    [880, 0.075, 0.09],
  ],
  mention: [
    [660, 0, 0.07],
    [880, 0.075, 0.07],
    [1174.66, 0.15, 0.14],
  ],
  sent: [[880, 0, 0.055]],
  join: [
    [523.25, 0, 0.08],
    [783.99, 0.085, 0.11],
  ],
  leave: [
    [783.99, 0, 0.08],
    [523.25, 0.085, 0.11],
  ],
  ring: [
    [440, 0, 0.18],
    [659.25, 0.2, 0.18],
  ],
  mute: [[330, 0, 0.06]],
  camera: [
    [880, 0, 0.05],
    [1174.66, 0.06, 0.07],
  ],
  ui: [[1000, 0, 0.025]],
};

const CATEGORY = {
  message: 'messages',
  sent: 'messages',
  mention: 'mentions',
  join: 'events',
  leave: 'events',
  ring: 'events',
  mute: 'events',
  camera: 'events',
  ui: 'ui',
};

export function playSound(kind = 'message') {
  const settings = loadSoundSettings();
  if (!settings.enabled) return false;
  const cat = CATEGORY[kind] || 'messages';
  if (!settings[cat]) return false;
  const vol = Math.max(0, Math.min(1, Number(settings.volume)));
  if (vol <= 0) return false;
  const ac = audio();
  if (!ac) return false;
  const tones = TONES[kind] || TONES.message;
  try {
    const now = ac.currentTime + 0.01;
    for (const [freq, offset, dur] of tones) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      const peak = vol * 0.22;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(peak, now + offset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
      osc.connect(gain).connect(ac.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

// Play an arbitrary soundboard file through the same master volume.
export function playAudioUrl(url, { volume = 1 } = {}) {
  const settings = loadSoundSettings();
  if (!settings.enabled || Number(settings.volume) <= 0 || !url) return null;
  try {
    const el = new Audio(url);
    el.volume = Math.max(0, Math.min(1, Number(settings.volume) * Number(volume || 1)));
    el.play().catch(() => {});
    return el;
  } catch {
    return null;
  }
}
