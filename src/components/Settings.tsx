// Settings: how the app looks on this device.
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ACCENTS, DEFAULT_THEME, loadTheme, saveTheme, useIsDark, type Theme, type ThemeMode } from '../theme';
import { Page, Section, Status } from './ui';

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

/** Change your own password. */
function PasswordForm() {
  const { user, setUser } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setDone('');
    if (next !== confirm) return setError("The two new passwords don't match.");
    try {
      setUser(await api.changePassword(current, next));
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone('Password changed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Section title="Password" hint={`Signed in as ${user?.username}.`}>
      <form className="password-form" onSubmit={submit}>
        <label className="field">
          <span className="label">Current password</span>
          <input className="text" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} aria-label="Current password" autoComplete="current-password" required />
        </label>
        <label className="field">
          <span className="label">New password</span>
          <input className="text" type="password" value={next} onChange={(e) => setNext(e.target.value)} aria-label="New password" autoComplete="new-password" required minLength={8} />
          <span className="hint">At least 8 characters.</span>
        </label>
        <label className="field">
          <span className="label">Confirm new password</span>
          <input className="text" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Confirm new password" autoComplete="new-password" required />
        </label>
        <div className="button-row">
          <button type="submit" className="btn btn-primary">
            Change password
          </button>
        </div>
      </form>
      <Status kind="error">{error}</Status>
      <Status kind="success">{done}</Status>
    </Section>
  );
}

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
    <Page title="Settings" description="Your password, and how the app looks. The look is saved in this browser, so each device can have its own.">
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

      <PasswordForm />

      <Section>
        <div className="button-row">
          <button type="button" className="btn btn-secondary" disabled={isDefault} onClick={() => update(DEFAULT_THEME)}>
            Reset look to default
          </button>
          <span className="hint" style={{ alignSelf: 'center' }}>
            Default: System appearance with the Jade accent.
          </span>
        </div>
      </Section>
    </Page>
  );
}
