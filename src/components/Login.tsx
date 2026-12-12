// Log in or sign up. New accounts are normal users; an admin can change roles on the Users page.
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { Status } from './ui';

export function Login() {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const switchTo = (m: 'login' | 'signup') => {
    setMode(m);
    setError('');
    setConfirm('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'signup' && password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      if (mode === 'login') await login(username, password);
      else await signup(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand login-brand">
          <span className="brand-mark" aria-hidden>
            Lej
          </span>
          <span>Generator</span>
        </div>

        <div className="login-tabs" role="tablist" aria-label="Log in or sign up">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchTo('login')}>
            Log in
          </button>
          <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''} onClick={() => switchTo('signup')}>
            Sign up
          </button>
        </div>

        <label className="field">
          <span className="label">Username</span>
          <input className="text" value={username} onChange={(e) => setUsername(e.target.value)} aria-label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
          {mode === 'signup' && <span className="hint">3–32 letters, numbers, dots, dashes or underscores.</span>}
        </label>
        <label className="field">
          <span className="label">Password</span>
          <input className="text" type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
          {mode === 'signup' && <span className="hint">At least 8 characters.</span>}
        </label>
        {mode === 'signup' && (
          <label className="field">
            <span className="label">Confirm password</span>
            <input className="text" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Confirm password" autoComplete="new-password" required />
          </label>
        )}

        <Status kind="error">{error}</Status>

        <button type="submit" className="btn btn-primary btn-big" disabled={busy}>
          {busy ? (mode === 'login' ? 'Logging in …' : 'Creating account …') : mode === 'login' ? 'Log in' : 'Create account'}
        </button>
        <p className="hint login-switch">
          {mode === 'login' ? (
            <>
              New here?{' '}
              <button type="button" className="link" onClick={() => switchTo('signup')}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" className="link" onClick={() => switchTo('login')}>
                Log in
              </button>
            </>
          )}
        </p>
      </form>
    </main>
  );
}
