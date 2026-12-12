import { useRef, useState, type ReactNode } from 'react';
import { plural } from '../api';
import { useDatasets } from '../datasets';

export function Card({ title, subtitle, children, actions }: { title: string; subtitle?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

/** Choose a saved data file, or upload a new one into the database. */
export function DatasetPicker({ label = 'Data file' }: { label?: string }) {
  const { datasets, selectedId, select, upload, loadError } = useDatasets();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await upload(file);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="picker">
        <select
          value={selectedId ?? ''}
          onChange={(e) => select(e.target.value ? Number(e.target.value) : null)}
          disabled={datasets.length === 0}
          aria-label={label}
        >
          {datasets.length === 0 && <option value="">No data files yet — upload one</option>}
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {plural(d.line_count, 'line')}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-secondary" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? 'Uploading …' : 'Upload .txt'}
        </button>
        <input
          ref={input}
          type="file"
          accept=".txt,.csv,text/plain"
          className="visually-hidden"
          aria-label="Upload data file"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </div>
      <Status kind="error">{error || loadError}</Status>
    </div>
  );
}

/** Text input with an optional digit counter (e.g. 14/20). */
export function DigitInput({
  value,
  onChange,
  length,
  placeholder,
  size = 'lg',
  autoFocus,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  placeholder?: string;
  size?: 'sm' | 'lg';
  autoFocus?: boolean;
  ariaLabel?: string;
}) {
  const count = value.replace(/ /g, '').length;
  return (
    <div className={`digit-input ${size}`}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
      />
      {length !== undefined && (
        <span className={`counter ${count === length ? 'ok' : count > length ? 'over' : ''}`}>
          {count}/{length}
        </span>
      )}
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
          {label} {value && <span className="hint">· {plural(lines, 'line')}</span>}
        </span>
        <button
          type="button"
          className="btn btn-quiet"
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
      <textarea className="output" value={value} readOnly rows={rows} aria-label={label} />
    </div>
  );
}

/** H / T / F dropdown that unlocks after SET, plus the SET button. */
export function HtfBar({
  isSet,
  htf,
  onHtf,
  onSet,
  optionLabel,
}: {
  isSet: boolean;
  htf: string;
  onHtf: (v: 'H' | 'T' | 'F') => void;
  onSet: () => void;
  optionLabel: (k: 'H' | 'T' | 'F') => string;
}) {
  return (
    <div className="htf-bar">
      <label className="field inline">
        <span className="label">H / T / F</span>
        <select value={htf} disabled={!isSet} onChange={(e) => onHtf(e.target.value as 'H' | 'T' | 'F')}>
          {isSet ? (
            (['H', 'T', 'F'] as const).map((k) => (
              <option key={k} value={k}>
                {optionLabel(k)}
              </option>
            ))
          ) : (
            <option>Press SET first</option>
          )}
        </select>
      </label>
      <button type="button" className={`btn ${isSet ? 'btn-done' : 'btn-secondary'}`} onClick={onSet}>
        {isSet ? 'SET ✓' : 'SET'}
      </button>
    </div>
  );
}
