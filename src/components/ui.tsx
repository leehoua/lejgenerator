import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { LETTERS } from '../../shared/lej';
import { plural } from '../api';
import { useDatasets } from '../datasets';
import { useAuth } from '../auth';
import { downloadBlob, type FileResult } from '../download';

export function Page({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="page" aria-labelledby={`page-${title}`}>
      <header className="page-head">
        <h1 id={`page-${title}`}>{title}</h1>
        {description && <p>{description}</p>}
      </header>
      {children}
    </section>
  );
}

export function Section({ title, hint, actions, children }: { title?: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="section">
      {(title || actions) && (
        <div className="section-head">
          <div>
            {title && <h2>{title}</h2>}
            {hint && <p className="hint">{hint}</p>}
          </div>
          {actions && <div className="section-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export const LETTER_LABELS = LETTERS.split('');
export const HTF_LABELS = ['H', 'T', 'F'];

/**
 * A row of one-digit cells (20 for a lej, 3 for H/T/F). Typing moves to the next cell,
 * pasting fills from the current cell, Backspace steps back, arrow keys move.
 * When the last cell is filled, focus moves on to the next row of cells on the page.
 * The value is a string of digits; an emptied cell in the middle becomes a space.
 */
export function DigitCells({
  value,
  onChange,
  length,
  labels,
  ariaLabel,
  autoFocus,
  size = 'md',
  readOnly = false,
  title,
}: {
  value: string;
  /** Not needed when readOnly. */
  onChange?: (v: string) => void;
  /** Shows the digits but can't be typed in or focused (filled in by the app). */
  readOnly?: boolean;
  title?: string;
  length: number;
  labels?: string[];
  ariaLabel: string;
  autoFocus?: boolean;
  size?: 'md' | 'lg';
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const chars = Array.from({ length }, (_, i) => (/\d/.test(value[i] ?? '') ? value[i] : ''));

  const emit = (next: string[]) => onChange?.(next.map((c) => c || ' ').join('').replace(/\s+$/, ''));

  const focusCell = (i: number) => {
    if (i >= 0 && i < length) return refs.current[i]?.focus();
    if (i >= length) {
      const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-cell]:not([disabled]):not([readonly])'));
      all[all.indexOf(refs.current[length - 1]!) + 1]?.focus();
    }
  };

  const put = (i: number, digits: string) => {
    const next = [...chars];
    let j = i;
    for (const d of digits) {
      if (j >= length) break;
      next[j++] = d;
    }
    emit(next);
    focusCell(j);
  };

  const onInput = (i: number, raw: string) => {
    if (raw === '') {
      const next = [...chars];
      next[i] = '';
      return emit(next);
    }
    let digits = raw.replace(/\D/g, '');
    // Typing over a filled cell leaves both digits in the box: keep the new one.
    if (digits.length === 2 && chars[i] && digits.includes(chars[i])) digits = digits.replace(chars[i], '') || chars[i];
    if (digits) put(i, digits);
  };

  const onKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !chars[i] && i > 0) {
      e.preventDefault();
      const next = [...chars];
      next[i - 1] = '';
      emit(next);
      focusCell(i - 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusCell(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (i < length - 1) focusCell(i + 1);
    }
  };

  const onPaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData('text').replace(/\D/g, '');
    if (digits) put(i, digits);
  };

  return (
    <div className={`cells cells-${length} ${size}${readOnly ? ' readonly' : ''}`} role="group" aria-label={readOnly ? `${ariaLabel} (filled in automatically)` : ariaLabel} title={title}>
      {chars.map((c, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          data-cell
          value={c}
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : undefined}
          placeholder={labels?.[i]}
          inputMode="numeric"
          autoComplete="off"
          aria-label={`${ariaLabel}, ${labels?.[i] ?? i + 1}`}
          autoFocus={autoFocus && i === 0}
          onFocus={readOnly ? undefined : (e) => e.target.select()}
          onChange={readOnly ? undefined : (e) => onInput(i, e.target.value)}
          onKeyDown={readOnly ? undefined : (e) => onKeyDown(i, e)}
          onPaste={readOnly ? undefined : (e) => onPaste(i, e)}
        />
      ))}
    </div>
  );
}

/** The data file the tools read, chosen once for the whole app. */
export function DataFileBar() {
  const { datasets, selectedId, select, upload, removeSessionFile, loadError } = useDatasets();
  const isAdmin = useAuth().user?.role === 'admin';
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const selected = datasets.find((d) => d.id === selectedId);
  const [error, setError] = useState('');

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setProgress(0);
    setError('');
    try {
      await upload(file, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="data-bar">
      <label className="data-bar-pick">
        <span>Data file</span>
        <select value={selectedId ?? ''} onChange={(e) => select(e.target.value ? Number(e.target.value) : null)} disabled={datasets.length === 0}>
          {datasets.length === 0 && <option value="">None yet</option>}
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({plural(d.line_count, 'line')}){d.source === 'session' ? ' – this session only' : ''}
            </option>
          ))}
        </select>
      </label>
      {selected?.source === 'session' && (
        <button type="button" className="btn btn-ghost" onClick={() => removeSessionFile(selected.id)} disabled={busy}>
          Remove
        </button>
      )}
      <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? (isAdmin ? `Uploading … ${Math.floor(progress * 100)}%` : 'Reading file …') : isAdmin ? 'Upload .txt' : 'Use my own .txt'}
      </button>
      <input ref={input} type="file" accept=".txt,.csv,text/plain" className="visually-hidden" aria-label="Upload data file" onChange={(e) => onFile(e.target.files?.[0])} />
      {!isAdmin && (
        <p className="data-bar-note">Your own file stays in this browser only. It isn't uploaded or saved, and it's gone when you log out or reload.</p>
      )}
      {(error || loadError) && (
        <p className="data-bar-error" role="alert">
          {error || loadError}
        </p>
      )}
    </div>
  );
}

/** Reminder shown in tools that need a data file when none exists yet. */
export function NeedsDataFile() {
  const { datasets } = useDatasets();
  const isAdmin = useAuth().user?.role === 'admin';
  if (datasets.length) return null;
  return (
    <Status kind="info">
      {isAdmin
        ? 'Upload a data file (.txt of letter combinations) with the button at the top, or make one in Generate Lav-Xuj.'
        : 'There are no data files yet. Use your own .txt of letter combinations with the button at the top, or ask an admin to add one.'}
    </Status>
  );
}

/** H, T or F as three buttons, each showing the catch digits it would use. */
export function HtfPicker({ value, onChange, digits }: { value: string; onChange: (v: 'H' | 'T' | 'F') => void; digits: (k: 'H' | 'T' | 'F') => string }) {
  return (
    <div className="htf-picker" role="radiogroup" aria-label="H, T or F">
      {(['H', 'T', 'F'] as const).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`htf-option ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
          <span className="htf-letter">{k}</span>
          <span className="htf-digits">{digits(k)}</span>
        </button>
      ))}
    </div>
  );
}

export function Status({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  if (!children) return null;
  return (
    <div className={`status ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** Read-only output box with a copy button. */
export function OutputBox({ label, value, rows = 10 }: { label: string; value: string; rows?: number }) {
  const [copied, setCopied] = useState(false);
  const lines = value ? value.split('\n').filter(Boolean).length : 0;
  return (
    <div className="field">
      <div className="output-head">
        <span className="label">
          {label} {value && <span className="hint">({plural(lines, 'line')})</span>}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={!value}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <textarea className="text output" value={value} readOnly rows={rows} aria-label={label} />
    </div>
  );
}

/**
 * A download button. It prepares the file first (fetching it in parts, or building it in the
 * browser), showing progress, then saves it. Browsers only let a page save a file straight
 * after a click, so if preparing takes a while the button turns into "Save …" for a second click.
 */
export function DownloadButton({
  get,
  children,
  className = 'btn btn-ghost btn-sm',
  disabled,
  title,
}: {
  get: (onProgress: (done: number) => void) => Promise<FileResult>;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const [state, setState] = useState<{ step: 'idle' } | { step: 'busy'; done: number } | { step: 'ready'; file: FileResult } | { step: 'error'; message: string }>({
    step: 'idle',
  });

  const start = async () => {
    setState({ step: 'busy', done: 0 });
    try {
      const file = await get((done) => setState({ step: 'busy', done }));
      if (navigator.userActivation?.isActive ?? false) {
        downloadBlob(file.blob, file.name);
        setState({ step: 'idle' });
      } else {
        setState({ step: 'ready', file });
      }
    } catch (e) {
      setState({ step: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  if (state.step === 'ready') {
    return (
      <button
        type="button"
        className={className.replace(/btn-(ghost|secondary)/, 'btn-primary')}
        onClick={() => {
          downloadBlob(state.file.blob, state.file.name);
          setState({ step: 'idle' });
        }}
      >
        Save {state.file.name}
      </button>
    );
  }
  return (
    <span className="download">
      <button type="button" className={className} onClick={start} disabled={disabled || state.step === 'busy'} title={title}>
        {state.step === 'busy' ? `Preparing … ${Math.floor(state.done * 100)}%` : children}
      </button>
      {state.step === 'error' && (
        <span className="download-error" role="alert">
          {state.message}
        </span>
      )}
    </span>
  );
}
