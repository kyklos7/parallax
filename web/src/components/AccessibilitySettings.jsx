import React, { useEffect, useRef, useState } from 'react';

const SECTIONS = [
  { id: 'text-readability', label: 'Text Readability' },
  { id: 'visual-density', label: 'Visual Density' },
  { id: 'color-contrast', label: 'Color & Contrast' },
  { id: 'reduced-motion', label: 'Reduced Motion' },
  { id: 'audio-reader', label: 'Audio & Screen Reader' },
];

const TEXT_SIZES = [12, 14, 15, 16, 18, 20, 24];
const DENSITIES = [
  { id: 'compact', label: 'Compact' },
  { id: 'default', label: 'Default' },
  { id: 'spacious', label: 'Spacious' },
];
const SPACING_TICKS = [0, 4, 8, 16, 24];
const ZOOM_TICKS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];
const SAT_TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const NOTIF_TICKS = [3, 5, 10, 15, 20];

function ASlide({ label, hint, value, min, max, step = 1, ticks, format, onChange, testId }) {
  return (
    <div className="a11y-field">
      <div className="a11y-field-label">{label}</div>
      {hint ? <div className="a11y-field-hint">{hint}</div> : null}
      <div className="a11y-slider-wrap">
        {ticks ? (
          <div className="a11y-slider-ticks" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} style={{ left: `${((t - min) / (max - min)) * 100}%` }}>
                {format ? format(t) : t}
              </span>
            ))}
          </div>
        ) : null}
        <input
          className="a11y-slider"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          data-testid={testId}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
    </div>
  );
}

function AToggle({ label, hint, checked, onChange, testId }) {
  return (
    <label className="a11y-toggle-row" data-testid={testId}>
      <span className="a11y-toggle-copy">
        <span className="a11y-toggle-label">{label}</span>
        {hint ? <span className="a11y-toggle-hint">{hint}</span> : null}
      </span>
      <input type="checkbox" className="a11y-switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function ARadio({ name, label, hint, checked, onChange }) {
  return (
    <label className={`a11y-radio-row ${checked ? 'active' : ''}`}>
      <input type="radio" name={name} checked={!!checked} onChange={onChange} />
      <span>
        <span className="a11y-radio-label">{label}</span>
        {hint ? <span className="a11y-radio-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

export default function AccessibilitySettings({ prefs, onChange, messageDisplay, onMessageDisplayChange, onOpenAppearance, toast }) {
  const [active, setActive] = useState('text-readability');
  const rootRef = useRef(null);
  const p = prefs || {};
  const set = (patch) => onChange(patch);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const onScroll = () => {
      const top = root.getBoundingClientRect().top;
      let current = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = root.querySelector(`#a11y-${s.id}`);
        if (el && el.getBoundingClientRect().top - top <= 120) current = s.id;
      }
      setActive(current);
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, []);

  function jump(id) {
    setActive(id);
    const el = rootRef.current?.querySelector(`#a11y-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const chatSize = Number(p.chatFontSize) || 16;
  const spacing = p.messageGroupSpacing == null ? 16 : Number(p.messageGroupSpacing);
  const zoom = Number(p.fontScale) || 100;
  const saturation = p.saturation == null ? 100 : Number(p.saturation);
  const notifDuration = Number(p.notificationDuration) || 5;
  const ttsRate = Number(p.ttsRate) || 1;
  const stickerAnim = p.stickerAnimation || 'always';

  function previewTts() {
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis) {
        toast?.('Speech synthesis is not supported in this browser');
        return;
      }
      const u = new SpeechSynthesisUtterance('Here is a preview of your text to speech rate.');
      u.rate = Math.max(0.5, Math.min(2, ttsRate));
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="a11y-root" ref={rootRef} data-testid="accessibility-page">
      <div className="a11y-subnav" role="tablist" aria-label="Accessibility sections">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={active === s.id}
            className={`a11y-subnav-item ${active === s.id ? 'active' : ''}`}
            data-testid={`a11y-subnav-${s.id}`}
            onClick={() => jump(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="a11y-preview-wrap">
        <div className="a11y-preview-title">Preview</div>
        <div className="a11y-preview" aria-hidden="true" data-testid="a11y-preview">
          <div className="a11y-preview-row">
            <span className="a11y-preview-avatar" />
            <div className="a11y-preview-body">
              <div className="a11y-preview-name">
                Your Name <span className="a11y-preview-time">4:34 PM</span>
              </div>
              <div className="a11y-preview-msg">what happened to all the beans</div>
              <div className="a11y-preview-reactions">
                <span>🎉 3</span>
                <span>🔥 1</span>
              </div>
            </div>
            <div className="a11y-preview-emoji-col" aria-hidden="true">
              <span className="pe pe-green">●</span>
              <span className="pe pe-yellow">●</span>
              <span className="pe pe-red">●</span>
            </div>
          </div>
          <div className="a11y-preview-row">
            <span className="a11y-preview-avatar" />
            <div className="a11y-preview-body">
              <div className="a11y-preview-name">
                Your Name <span className="a11y-preview-time">4:34 PM</span>
              </div>
              <div className="a11y-preview-msg">
                here&apos;s a link <a href="#preview" onClick={(e) => e.preventDefault()}>https://parallax.kyklos.dev/accessibility</a>
              </div>
            </div>
            <span className="a11y-preview-button">Example Button</span>
          </div>
        </div>
      </div>

      <section id="a11y-text-readability" className="a11y-section">
        <h3 className="a11y-section-title">Text Readability</h3>
        <ASlide
          label="Text size in chat"
          hint="Adjust the size of the chat font."
          value={chatSize}
          min={12}
          max={24}
          step={1}
          ticks={TEXT_SIZES}
          format={(t) => `${t}px`}
          testId="a11y-chat-size"
          onChange={(v) => set({ chatFontSize: v })}
        />
        <AToggle
          label="Always underline links"
          hint="Make links stand out more."
          checked={!!p.underlineLinks}
          testId="a11y-underline-links"
          onChange={(v) => set({ underlineLinks: v })}
        />
        <AToggle
          label="Display Name Styles"
          hint="Enable display name styles — including font, effect, and color — across Parallax."
          checked={p.displayNameStyles !== false}
          testId="a11y-display-name-styles"
          onChange={(v) => set({ displayNameStyles: v })}
        />
      </section>

      <section id="a11y-visual-density" className="a11y-section">
        <h3 className="a11y-section-title">Visual Density</h3>
        <div className="a11y-field">
          <div className="a11y-field-label">UI Density</div>
          <div className="a11y-field-hint">Adjust the space between server, channel, and member lists.</div>
          <div className="a11y-radio-group" role="radiogroup" aria-label="UI Density">
            {DENSITIES.map((d) => (
              <ARadio
                key={d.id}
                name="a11y-density"
                label={d.label}
                checked={(p.density || 'default') === d.id}
                onChange={() => set({ density: d.id })}
              />
            ))}
          </div>
        </div>
        <div className="a11y-field">
          <div className="a11y-field-label">Chat Message Display</div>
          <div className="a11y-field-hint">Change the appearance of chat messages.</div>
          <div className="a11y-radio-group" role="radiogroup" aria-label="Chat Message Display">
            <ARadio
              name="a11y-message-display"
              label="Default"
              checked={(messageDisplay || 'cozy') !== 'compact'}
              onChange={() => onMessageDisplayChange?.('cozy')}
            />
            <ARadio
              name="a11y-message-display"
              label="Compact"
              checked={messageDisplay === 'compact'}
              onChange={() => onMessageDisplayChange?.('compact')}
            />
          </div>
        </div>
        <ASlide
          label="Space Between Message Groups"
          hint="Adjust the spacing between message groups."
          value={spacing}
          min={0}
          max={24}
          step={1}
          ticks={SPACING_TICKS}
          format={(t) => `${t}px`}
          testId="a11y-message-spacing"
          onChange={(v) => set({ messageGroupSpacing: v })}
        />
        <ASlide
          label="Zoom level"
          hint="Adjust the size of the interface. You can also change this with ctrl +/-."
          value={zoom}
          min={50}
          max={200}
          step={5}
          ticks={ZOOM_TICKS}
          format={(t) => `${t}`}
          testId="a11y-zoom-level"
          onChange={(v) => set({ fontScale: v })}
        />
      </section>

      <section id="a11y-color-contrast" className="a11y-section">
        <h3 className="a11y-section-title">Color &amp; Contrast</h3>
        <ASlide
          label="Saturation"
          hint="Reduce the saturation of colors within the app, for those with color sensitivities. This does not affect the saturation of images, videos, role colors or other user content."
          value={saturation}
          min={0}
          max={100}
          step={5}
          ticks={SAT_TICKS}
          format={(t) => `${t}%`}
          testId="a11y-saturation"
          onChange={(v) => set({ saturation: v })}
        />
        <AToggle
          label="Apply saturation setting to custom colors"
          hint="Apply the above setting to custom color choices, like role colors."
          checked={!!p.applySaturationCustom}
          testId="a11y-saturation-custom"
          onChange={(v) => set({ applySaturationCustom: v })}
        />
        <AToggle
          label="Enable High Contrast Mode"
          hint="Enhance visibility with bold colors and sharp contrast."
          checked={!!p.highContrast}
          testId="a11y-high-contrast"
          onChange={(v) => {
            set({ highContrast: v });
            toast?.(v ? 'High contrast enabled' : 'High contrast disabled', 'success');
          }}
        />
      </section>

      <section id="a11y-reduced-motion" className="a11y-section">
        <div className="a11y-related">
          <div className="a11y-related-title">Related Settings</div>
          <button type="button" className="a11y-related-card" onClick={() => onOpenAppearance?.()}>
            <span className="a11y-related-icon" aria-hidden="true">🎨</span>
            <span className="a11y-related-copy">
              <strong>Appearance</strong>
              <small>Change your app theme</small>
            </span>
            <span className="a11y-related-caret">›</span>
          </button>
        </div>
        <h3 className="a11y-section-title">Reduced Motion</h3>
        <AToggle
          label="Enable Reduced Motion"
          hint="Reduce the amount and intensity of animations, hover effects, and other moving effects."
          checked={!!p.reduceMotion}
          testId="a11y-reduce-motion"
          onChange={(v) => set({ reduceMotion: v })}
        />
        <AToggle
          label="Sync with computer setting"
          hint="Match your operating system's reduced motion preference."
          checked={p.syncReducedMotion !== false}
          testId="a11y-sync-motion"
          onChange={(v) => set({ syncReducedMotion: v })}
        />
        <ASlide
          label="Minimum notification duration"
          hint="Keep pop-up notifications on screen for at least this long. Notifications that already stay longer are unaffected."
          value={notifDuration}
          min={3}
          max={20}
          step={1}
          ticks={NOTIF_TICKS}
          format={(t) => `${t}s`}
          testId="a11y-notification-duration"
          onChange={(v) => set({ notificationDuration: v })}
        />
        <AToggle
          label="Play GIFs when Parallax is focused"
          hint="GIFs only animate while the window is focused."
          checked={p.gifsWhenFocused !== false}
          testId="a11y-gifs-focus"
          onChange={(v) => set({ gifsWhenFocused: v })}
        />
        <AToggle
          label="Play animated emoji"
          checked={p.animatedEmoji !== false}
          testId="a11y-animated-emoji"
          onChange={(v) => set({ animatedEmoji: v })}
        />
        <div className="a11y-field">
          <div className="a11y-field-label">Play sticker animations</div>
          <div className="a11y-radio-group" role="radiogroup" aria-label="Sticker animations">
            <ARadio name="a11y-stickers" label="Always animate" checked={stickerAnim === 'always'} onChange={() => set({ stickerAnimation: 'always' })} />
            <ARadio
              name="a11y-stickers"
              label="Animate on interaction"
              hint="Stickers will animate on hover or focus. On mobile, stickers will animate on long-press."
              checked={stickerAnim === 'interaction'}
              onChange={() => set({ stickerAnimation: 'interaction' })}
            />
            <ARadio name="a11y-stickers" label="Never animate" checked={stickerAnim === 'never'} onChange={() => set({ stickerAnimation: 'never' })} />
          </div>
        </div>
      </section>

      <section id="a11y-audio-reader" className="a11y-section">
        <h3 className="a11y-section-title">Audio &amp; Screen Reader</h3>
        <div className="a11y-field">
          <div className="a11y-field-label">Text-to-Speech rate</div>
          <div className="a11y-field-hint">Control the speed at which text is read aloud when using Speak Message or other text-to-speech features.</div>
          <div className="a11y-tts">
            <span>Slower</span>
            <span className="a11y-tts-value">{ttsRate.toFixed(1)}</span>
            <span>Faster</span>
          </div>
          <input
            className="a11y-slider"
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={ttsRate}
            aria-label="Text-to-Speech rate"
            data-testid="a11y-tts-rate"
            onChange={(e) => set({ ttsRate: Number(e.target.value) })}
          />
          <button type="button" className="btn a11y-tts-preview" data-testid="a11y-tts-preview" onClick={previewTts}>
            ▶ Preview
          </button>
        </div>
        <AToggle
          label="Show image descriptions"
          hint="Image descriptions are used to describe images for screen readers."
          checked={!!p.imageDescriptions}
          testId="a11y-image-descriptions"
          onChange={(v) => set({ imageDescriptions: v })}
        />
        <AToggle
          label="Use the legacy chat input"
          hint="Disables most chat features but may work better with screen readers."
          checked={!!p.legacyChatInput}
          testId="a11y-legacy-input"
          onChange={(v) => set({ legacyChatInput: v })}
        />
      </section>
    </div>
  );
}
