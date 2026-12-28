import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, MicIcon, RetryIcon, TrashIcon } from '../icons.jsx';

const MAX_VOICE_MS = 4 * 60 * 1000;
const SAMPLE_INTERVAL = 100;
const BAR_COUNT = 64;

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function extForMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4')) return 'm4a';
  return 'webm';
}

// The upload service sniffs containers and stores WebM as video/webm, while
// voice messages must be an audio/* attachment. Re-encode the recording to
// mono 16 kHz WAV (audio/wav) so every browser's voice note is accepted and
// stays well under the upload cap.
function encodeWav(audioBuffer) {
  const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const frames = audioBuffer.length;
  const sampleRate = audioBuffer.sampleRate;
  const outChannels = 1;
  const bytesPerSample = 2;
  const dataSize = frames * outChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, outChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * outChannels * bytesPerSample, true);
  view.setUint16(32, outChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  const chData = [];
  for (let c = 0; c < channels; c += 1) chData.push(audioBuffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < frames; i += 1) {
    let s = 0;
    for (let c = 0; c < channels; c += 1) s += chData[c][i] || 0;
    s /= channels;
    const clamped = Math.max(-1, Math.min(1, s));
    view.setInt16(off, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    off += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function convertToWav(blob) {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return blob;
  let ac;
  try {
    ac = new AC({ sampleRate: 16000 });
  } catch {
    try {
      ac = new AC();
    } catch {
      return blob;
    }
  }
  try {
    const ab = await blob.arrayBuffer();
    const audioBuf = await new Promise((resolve, reject) => ac.decodeAudioData(ab, resolve, reject));
    const wav = encodeWav(audioBuf);
    return wav.size > 44 ? wav : blob;
  } catch {
    return blob;
  } finally {
    try {
      ac.close();
    } catch {
      /* ignore */
    }
  }
}

export function formatVoiceTime(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function downsample(samples, count = BAR_COUNT) {
  if (!samples.length) return new Array(count).fill(0);
  const out = [];
  const bucket = samples.length / count;
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor(i * bucket);
    const end = Math.max(start + 1, Math.floor((i + 1) * bucket));
    let sum = 0;
    let n = 0;
    for (let j = start; j < end && j < samples.length; j += 1) {
      sum += samples[j];
      n += 1;
    }
    out.push(n ? Math.round(sum / n) : 0);
  }
  return out;
}

/**
 * Inline voice-message recorder used by the composer.
 * Records audio via MediaRecorder, samples the live level with an AnalyserNode
 * (0-255 values stored as the message waveform) and hands the result to onSend.
 */
export function VoiceRecorder({ onCancel, onSend, onToast }) {
  const [status, setStatus] = useState('starting'); // starting | recording | stopped | sending
  const [elapsed, setElapsed] = useState(0);
  const [liveBars, setLiveBars] = useState(() => new Array(40).fill(8));
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { blob, durationMs, waveform, mime }

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const rafRef = useRef(null);
  const timersRef = useRef([]);
  const samplesRef = useRef([]);
  const startRef = useRef(0);
  const stoppedRef = useRef(false);
  const previewUrlRef = useRef(null);
  const statusRef = useRef('starting');
  statusRef.current = status;

  const cleanupAudio = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    timersRef.current.forEach((t) => clearInterval(t));
    timersRef.current = [];
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    } catch {
      /* ignore */
    }
    try {
      (streamRef.current || []).getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    streamRef.current = null;
    try {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') audioCtxRef.current.close();
    } catch {
      /* ignore */
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
  }, []);

  useEffect(
    () => () => {
      stoppedRef.current = true;
      cleanupAudio();
      if (previewUrlRef.current) {
        try {
          URL.revokeObjectURL(previewUrlRef.current);
        } catch {
          /* ignore */
        }
      }
    },
    [cleanupAudio]
  );

  const finish = useCallback(async () => {
    const durationMs = Math.max(1, Math.min(MAX_VOICE_MS, Date.now() - startRef.current));
    const mime = (recorderRef.current && recorderRef.current.mimeType) || 'audio/webm';
    const rawBlob = new Blob(chunksRef.current, { type: mime.split(';')[0] || 'audio/webm' });
    cleanupAudio();
    if (!rawBlob.size || durationMs < 350) {
      onToast?.('That voice message was too short — hold on a moment longer.');
      onCancel?.();
      return;
    }
    const blob = await convertToWav(rawBlob);
    const waveform = downsample(samplesRef.current, BAR_COUNT).map((n) => Math.max(0, Math.min(255, Math.round(n))));
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setElapsed(durationMs);
    setResult({ blob, durationMs, waveform, mime: blob.type || 'audio/wav' });
    setStatus('stopped');
  }, [cleanupAudio, onCancel, onToast]);

  // Start recording as soon as the recorder opens.
  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Voice recording is not supported in this browser.');
        setStatus('error');
        return;
      }
      if (typeof MediaRecorder === 'undefined') {
        setError('Voice recording is not supported in this browser.');
        setStatus('error');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mime = pickMime();
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        recorderRef.current = rec;
        chunksRef.current = [];
        samplesRef.current = [];
        rec.ondataavailable = (e) => {
          if (e.data && e.data.size) chunksRef.current.push(e.data);
        };
        rec.onstop = () => {
          if (!stoppedRef.current) {
            stoppedRef.current = true;
            finish();
          }
        };
        rec.onerror = () => {
          setError('Recording failed — check your microphone and try again.');
          setStatus('error');
        };
        rec.start(250);
        startRef.current = Date.now();
        setStatus('recording');

        // Live level meter -> waveform samples.
        const AC = window.AudioContext || window.webkitAudioContext;
        let analyser = null;
        let data = null;
        if (AC) {
          try {
            const ac = new AC();
            audioCtxRef.current = ac;
            const source = ac.createMediaStreamSource(stream);
            analyser = ac.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.6;
            source.connect(analyser);
            analyserRef.current = analyser;
            data = new Uint8Array(analyser.fftSize);
          } catch {
            analyser = null;
          }
        }

        const sample = () => {
          if (statusRef.current !== 'recording') return;
          let level = 0;
          if (analyser && data) {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i += 1) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            level = Math.max(0, Math.min(255, Math.round(rms * 255 * 2.6)));
          }
          samplesRef.current.push(level);
          setLiveBars((prev) => {
            const next = [...prev, Math.max(6, level)].slice(-40);
            return next;
          });
        };
        sample();
        timersRef.current.push(setInterval(sample, SAMPLE_INTERVAL));
        timersRef.current.push(
          setInterval(() => {
            const ms = Date.now() - startRef.current;
            setElapsed(Math.min(MAX_VOICE_MS, ms));
            if (ms >= MAX_VOICE_MS) {
              stopRecording();
            }
          }, 100)
        );
      } catch (err) {
        if (cancelled) return;
        const name = err && err.name;
        setError(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'Microphone access was blocked. Allow it in your browser settings and try again.'
            : 'Could not start recording — check your microphone.'
        );
        setStatus('error');
      }
    }
    start();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopRecording() {
    if (statusRef.current !== 'recording') return;
    if (timersRef.current.length) {
      timersRef.current.forEach((t) => clearInterval(t));
      timersRef.current = [];
    }
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      } else {
        stoppedRef.current = true;
        finish();
      }
    } catch {
      stoppedRef.current = true;
      finish();
    }
  }

  async function send() {
    if (!result || statusRef.current === 'sending') return;
    setStatus('sending');
    try {
      const ok = await onSend(result);
      if (ok === false) setStatus('stopped');
    } catch (err) {
      onToast?.((err && err.message) || 'Could not send the voice message');
      setStatus('stopped');
    }
  }

  if (status === 'error') {
    return (
      <div className="voice-recorder voice-recorder-error" data-testid="voice-recorder" role="alert">
        <span className="voice-recorder-error-text">{error || 'Voice recording is unavailable.'}</span>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => onCancel?.()}>
          Close
        </button>
      </div>
    );
  }

  return (
    <div className={`voice-recorder voice-recorder-${status}`} data-testid="voice-recorder" role="group" aria-label="Voice message recorder">
      <button
        type="button"
        className="voice-rec-cancel"
        aria-label="Cancel recording"
        title="Cancel"
        onClick={() => {
          stoppedRef.current = true;
          cleanupAudio();
          onCancel?.();
        }}
      >
        <TrashIcon size={18} />
      </button>
      <span className={`voice-rec-dot ${status === 'recording' ? 'recording' : ''}`} aria-hidden="true" />
      <span className="voice-rec-time" data-testid="voice-rec-timer">
        {formatVoiceTime(elapsed)}
        <span className="voice-rec-max"> / 4:00</span>
      </span>
      <div className="voice-rec-wave" aria-hidden="true">
        {status === 'recording'
          ? liveBars.map((v, i) => (
              <span
                key={i}
                className="voice-rec-bar"
                style={{ height: `${Math.max(8, Math.round((v / 255) * 100))}%` }}
              />
            ))
          : result &&
            result.waveform.map((v, i) => (
              <span
                key={i}
                className="voice-rec-bar preview"
                style={{ height: `${Math.max(8, Math.round((v / 255) * 100))}%` }}
              />
            ))}
      </div>
      {status === 'stopped' && previewUrl ? (
        <audio className="voice-rec-preview" src={previewUrl} controls preload="metadata" />
      ) : null}
      {status === 'starting' ? <span className="voice-rec-hint">Requesting microphone…</span> : null}
      {status === 'recording' ? (
        <button
          type="button"
          className="voice-rec-stop"
          data-testid="voice-rec-stop"
          aria-label="Stop recording"
          title="Stop"
          onClick={stopRecording}
        >
          <span />
        </button>
      ) : (
        <button
          type="button"
          className="voice-rec-send"
          data-testid="voice-rec-send"
          aria-label="Send voice message"
          title="Send voice message"
          disabled={status !== 'stopped' || !result}
          onClick={send}
        >
          {status === 'sending' ? <span className="voice-rec-spinner" aria-hidden="true" /> : <MicIcon size={16} />}
          <span>{status === 'sending' ? 'Sending…' : 'Send'}</span>
        </button>
      )}
    </div>
  );
}

function fallbackWave(count = BAR_COUNT) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const v = 0.35 + 0.35 * Math.sin(i * 0.6) * Math.cos(i * 0.21) + 0.15 * Math.sin(i * 1.7);
    out.push(Math.max(12, Math.min(240, Math.round(v * 200))));
  }
  return out;
}

/**
 * Voice-message bubble: play/pause, progress, duration, waveform seeking,
 * playback rate and download.
 */
export function VoiceMessageBubble({ voiceMessage, src, authorName = '' }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(voiceMessage?.durationMs || 0);
  const [rate, setRate] = useState(1);
  const [ended, setEnded] = useState(false);

  const bars = useMemo(() => {
    const wf = voiceMessage && Array.isArray(voiceMessage.waveform) ? voiceMessage.waveform : null;
    if (wf && wf.length) {
      // Normalize to always render a consistent bar count.
      if (wf.length >= BAR_COUNT) return wf.slice(0, BAR_COUNT);
      const out = new Array(BAR_COUNT).fill(0);
      const step = BAR_COUNT / wf.length;
      for (let i = 0; i < wf.length; i += 1) {
        const idx = Math.floor(i * step);
        out[idx] = wf[i];
      }
      for (let i = 0; i < BAR_COUNT; i += 1) {
        if (!out[i] && i > 0) out[i] = out[i - 1];
      }
      return out;
    }
    return fallbackWave(BAR_COUNT);
  }, [voiceMessage]);

  const totalMs = Math.max(1, duration || voiceMessage?.durationMs || 1);
  const progress = Math.max(0, Math.min(1, current / totalMs));

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return undefined;
    const onTime = () => setCurrent(Math.round((el.currentTime || 0) * 1000));
    const onMeta = () => {
      if (el.duration && Number.isFinite(el.duration) && el.duration > 0.05 && !voiceMessage?.durationMs) {
        setDuration(Math.round(el.duration * 1000));
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setEnded(true);
      setCurrent(0);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('ended', onEnd);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('ended', onEnd);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
    };
  }, [voiceMessage?.durationMs]);

  if (!src) return null;

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      if (ended || el.ended) el.currentTime = 0;
      setEnded(false);
      el.playbackRate = rate;
      el.play().catch(() => setPlaying(false));
    }
  }

  function seek(e) {
    const el = audioRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ms = ratio * totalMs;
    try {
      el.currentTime = Math.min(el.duration || ms / 1000, ms / 1000);
    } catch {
      /* ignore */
    }
    setCurrent(Math.round(ms));
    setEnded(false);
  }

  function cycleRate() {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  const playedBars = Math.round(progress * BAR_COUNT);

  return (
    <div className="voice-msg" data-testid="voice-message" aria-label={`Voice message from ${authorName || 'user'}`}>
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        className="voice-msg-play"
        data-testid="voice-msg-play"
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        onClick={toggle}
      >
        {playing ? (
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
            <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" fill="currentColor" />
          </svg>
        )}
      </button>
      <div
        className="voice-msg-wave"
        role="slider"
        tabIndex={0}
        aria-label="Seek voice message"
        aria-valuemin={0}
        aria-valuemax={Math.round(totalMs / 1000)}
        aria-valuenow={Math.round(current / 1000)}
        onClick={seek}
        onKeyDown={(e) => {
          const el = audioRef.current;
          if (!el) return;
          if (e.key === 'ArrowRight') {
            el.currentTime = Math.min(el.duration || 9999, el.currentTime + 1);
            e.preventDefault();
          } else if (e.key === 'ArrowLeft') {
            el.currentTime = Math.max(0, el.currentTime - 1);
            e.preventDefault();
          } else if (e.key === ' ' || e.key === 'Enter') {
            toggle();
            e.preventDefault();
          }
        }}
      >
        {bars.map((v, i) => (
          <span
            key={i}
            className={`voice-msg-bar ${i < playedBars ? 'played' : ''}`}
            style={{ height: `${Math.max(10, Math.round((Number(v) / 255) * 100))}%` }}
          />
        ))}
      </div>
      <div className="voice-msg-meta">
        <span className="voice-msg-time" data-testid="voice-msg-time">
          {formatVoiceTime(current > 0 || playing ? current : totalMs)}
        </span>
        <button
          type="button"
          className="voice-msg-rate"
          aria-label={`Playback speed ${rate}x`}
          title="Playback speed"
          onClick={cycleRate}
        >
          {rate}x
        </button>
        <a
          className="voice-msg-download"
          href={src}
          download
          aria-label="Download voice message"
          title="Download"
          onClick={(e) => e.stopPropagation()}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
    </div>
  );
}

export { MAX_VOICE_MS };
