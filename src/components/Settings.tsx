// Settings: how the app looks on this device.
import { useState } from 'react';
import { ACCENTS, DEFAULT_THEME, loadTheme, saveTheme, useIsDark, type Theme, type ThemeMode } from '../theme';
import { Page, Section } from './ui';

const LIGHT = { canvas: '#eef2f5', surface: '#ffffff', ink: '#15233f', line: '#d7dee7' };
const DARK = { canvas: '#0f1724', surface: '#172133', ink: '#e7ecf3', line: '#2a3850' };

/** A tiny picture of the app in light or dark colors. */
function MiniHalf({ dark }: { dark: boolean }) {
  const c = dark ? DARK : LIGHT;
  return (
    <span className="mini-half" style={{ background: c.canvas }}>
      <span className="mini-bar" style={{ background: c.ink }} />
      <span className="mini-bar short" style={{ background: c.line }} />
      <span className="mini-btn" />
    </span>
  );
}

const MODES: { id: ThemeMode; label: string; note: string }[] = [
  { id: 'system', label: 'System', note: 'Matches your device: light by day, dark if your device is set to dark.' },
  { id: 'light', label: 'Light', note: 'Always light.' },
  { id: 'dark', label: 'Dark', note: 'Always dark. Easier on the eyes at night.' },
];

export function Settings() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const isDark = useIsDark(theme.mode);

  const update = (patch: Partial<Theme>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    saveTheme(next);
  };

  const isDefault = theme.mode === DEFAULT_THEME.mode && theme.accent === DEFAULT_THEME.accent;

  return (
    <Page title="Settings" description="Choose how the app looks. These settings are saved in this browser, so each device can have its own.">
      <Section title="Appearance">
        <div className="choice-grid" role="radiogroup" aria-label="Appearance">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={theme.mode === m.id}
              aria-label={m.label}
              aria-describedby={`mode-note-${m.id}`}
              className={`choice ${theme.mode === m.id ? 'on' : ''}`}
              onClick={() => update({ mode: m.id })}
            >
              <span className="mini" aria-hidden>
                {m.id === 'system' ? (
                  <>
                    <MiniHalf dark={false} />
                    <MiniHalf dark />
                  </>
                ) : (
                  <MiniHalf dark={m.id === 'dark'} />
                )}
              </span>
              <span className="choice-name">{m.label}</span>
              <span className="choice-note" id={`mode-note-${m.id}`}>
                {m.note}
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Accent color" hint="Used for buttons, the selected page and highlights.">
        <div className="choice-grid" role="radiogroup" aria-label="Accent color">
          {ACCENTS.map((a) => {
            const color = isDark ? a.dark : a.light;
            return (
              <button key={a.id} type="button" role="radio" aria-checked={theme.accent === a.id} aria-label={a.label} className={`choice ${theme.accent === a.id ? 'on' : ''}`} onClick={() => update({ accent: a.id })}>
                <span className="swatch" style={{ background: color, color: isDark ? '#0f1724' : '#ffffff' }} aria-hidden>
                  Generate
                </span>
                <span className="choice-name">{a.label}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section>
        <div className="button-row">
          <button type="button" className="btn btn-secondary" disabled={isDefault} onClick={() => update(DEFAULT_THEME)}>
            Reset to default
          </button>
          <span className="hint" style={{ alignSelf: 'center' }}>
            Default: System appearance with the Jade accent.
          </span>
        </div>
      </Section>
    </Page>
  );
}
