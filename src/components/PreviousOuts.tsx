// Previous outs: one table of each draw's 20 numbers and its date, saved in SQLite.
import { useState } from 'react';
import { formatDateTyping, formatOutDate, parseDate, parseOutsText } from '../../shared/lej';
import { api, plural, type Out } from '../api';
import { useOuts } from '../outs';
import { Page, Section, Status } from './ui';
import { OutsFilterBar } from './OutsFilterBar';
import { applyOutsFilter, DEFAULT_OUTS_FILTER } from '../outsFilter';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type RowState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'error'; text: string };

/**
 * One previous out. Saved rows show as plain text; double-click the row or press Edit
 * to change it. New rows open ready to type, with example text in grey.
 */
function OutRow({
  out,
  autoFocus,
  duplicateDate,
  onSaved,
  onRemove,
}: {
  out?: Out;
  autoFocus?: boolean;
  duplicateDate: (date: string, id?: number) => boolean;
  onSaved: () => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(!out);
  const [text, setText] = useState(out?.lej ?? '');
  const [dateText, setDateText] = useState(out ? formatOutDate(out.draw_date) : '');
  const [state, setState] = useState<RowState>({ kind: 'idle' });
  const [focusNumbers, setFocusNumbers] = useState(false);
  const digits = text.replace(/\D/g, '');
  const date = parseDate(dateText);

  const startEdit = () => {
    if (!out || editing) return;
    setText(out.lej);
    setDateText(formatOutDate(out.draw_date));
    setState({ kind: 'idle' });
    setFocusNumbers(true);
    setEditing(true);
  };

  const cancel = () => {
    if (!out) return onRemove();
    setEditing(false);
    setState({ kind: 'idle' });
  };

  const save = async () => {
    if (digits.length !== 20 || /[^\d\s]/.test(text)) {
      return setState({ kind: 'error', text: /[^\d\s]/.test(text) ? 'Use digits only.' : `Needs 20 digits (has ${digits.length}).` });
    }
    if (!date) return setState({ kind: 'error', text: 'Enter the date as MM/DD/YYYY.' });
    if (out && out.lej === digits && out.draw_date === date) return cancel();
    setState({ kind: 'saving' });
    try {
      if (out) await api.updateOut(out.id, digits, date);
      else await api.addOut(digits, date);
      setEditing(false);
      setState({ kind: 'idle' });
      onSaved();
    } catch (e) {
      setState({ kind: 'error', text: message(e) });
    }
  };

  const remove = async () => {
    if (!out) return onRemove();
    if (!confirm(`Delete the previous out of ${formatOutDate(out.draw_date)}?`)) return;
    try {
      await api.deleteOut(out.id);
      onRemove();
    } catch (e) {
      setState({ kind: 'error', text: message(e) });
    }
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') save();
    if (e.key === 'Escape') cancel();
  };

  if (!editing && out) {
    return (
      <tr onDoubleClick={startEdit} title="Double-click to edit">
        <td className="out-value">{out.lej}</td>
        <td className="out-value">{formatOutDate(out.draw_date)}</td>
        <td className="actions">
          <button key="edit" type="button" className="btn btn-ghost btn-sm" onClick={startEdit}>
            Edit
          </button>
          <button key="delete" type="button" className="btn btn-danger btn-sm" onClick={remove}>
            Delete
          </button>
          {state.kind === 'error' && <span className="row-note bad">{state.text}</span>}
        </td>
      </tr>
    );
  }

  return (
    <tr className={out ? 'is-editing' : 'new-row'}>
      <td>
        <input
          className="text out-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keys}
          inputMode="numeric"
          autoComplete="off"
          placeholder="12345678912345678900"
          aria-label="Previous out"
          aria-invalid={state.kind === 'error' || undefined}
          autoFocus={autoFocus || focusNumbers}
        />
        <span className={`row-note ${state.kind === 'error' ? 'bad' : ''}`} aria-live="polite">
          {state.kind === 'error' ? state.text : state.kind === 'saving' ? 'Saving …' : text && digits.length !== 20 ? `${digits.length} of 20 digits` : ''}
        </span>
      </td>
      <td>
        <input
          className="text out-date-input"
          value={dateText}
          onChange={(e) => setDateText(formatDateTyping(e.target.value))}
          onKeyDown={keys}
          inputMode="numeric"
          autoComplete="off"
          placeholder="MM/DD/YYYY"
          aria-label="Date"
        />
        {date && duplicateDate(date, out?.id) && <span className="row-note bad">Another out has this date.</span>}
      </td>
      <td className="actions">
        <button key="save" type="button" className="btn btn-primary btn-sm" onClick={save} disabled={state.kind === 'saving'}>
          Save
        </button>
        <button key="cancel" type="button" className="btn btn-ghost btn-sm" onClick={cancel}>
          Cancel
        </button>
      </td>
    </tr>
  );
}

export function PreviousOuts() {
  const { outs, refresh } = useOuts();
  const [filter, setFilter] = useState(DEFAULT_OUTS_FILTER);
  const { shown, error: filterError } = applyOutsFilter(outs, filter);
  const [drafts, setDrafts] = useState<number[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [notice, setNotice] = useState('');

  const parsed = paste.trim() ? parseOutsText(paste) : null;
  const duplicateDate = (date: string, id?: number) => outs.some((o) => o.draw_date === date && o.id !== id);

  const addRow = () => {
    setNotice('');
    setDrafts((d) => [Date.now(), ...d]);
  };

  const addPasted = async () => {
    setPasteError('');
    try {
      const added = await api.addOutsText(paste);
      await refresh();
      setPaste('');
      setPasteOpen(false);
      setNotice(`Added ${plural(added.length, 'row')}.`);
    } catch (e) {
      setPasteError(message(e));
    }
  };

  return (
    <Page title="Previous outs" description="Each draw's 20 numbers and its date. Double-click a row, or press Edit, to change it.">
      <Section>
        <div className="outs-toolbar">
          <button type="button" className="btn btn-primary" onClick={addRow}>
            Add row
          </button>
          <button type="button" className={`btn btn-secondary ${pasteOpen ? 'is-on' : ''}`} aria-expanded={pasteOpen} onClick={() => setPasteOpen(!pasteOpen)}>
            Add multiple rows
          </button>
        </div>

        {pasteOpen && (
          <div className="paste-panel">
            <label className="field">
              <span className="label">Paste one out per line: the 20 numbers and the date</span>
              <textarea
                className="text"
                rows={6}
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={'12345678912345678900 01/25/2026\n12345678912345678900=02/26/2026'}
                autoFocus
              />
              <span className="hint">Put a space or an equals sign (=) between the numbers and the date.</span>
            </label>
            {parsed && (
              <p className={`hint ${parsed.errors.length ? 'warn' : ''}`}>
                {parsed.errors.length ? parsed.errors.slice(0, 3).join(' ') : `${plural(parsed.outs.length, 'row')} ready to add.`}
              </p>
            )}
            <Status kind="error">{pasteError}</Status>
            <div className="button-row">
              <button type="button" className="btn btn-primary" onClick={addPasted} disabled={!parsed || parsed.errors.length > 0 || parsed.outs.length === 0}>
                Add {parsed && !parsed.errors.length && parsed.outs.length ? plural(parsed.outs.length, 'row') : 'rows'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => { setPasteOpen(false); setPaste(''); setPasteError(''); }}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <Status kind="success">{notice}</Status>

        {outs.length > 0 && <OutsFilterBar value={filter} onChange={setFilter} shown={shown.length} total={outs.length} error={filterError} />}

        <div className="table-wrap">
          <table className="outs-table">
            <thead>
              <tr>
                <th>Previous out</th>
                <th>Date</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((key, i) => (
                <OutRow
                  key={key}
                  autoFocus={i === 0}
                  duplicateDate={duplicateDate}
                  onSaved={async () => {
                    await refresh();
                    setDrafts((d) => d.filter((k) => k !== key));
                  }}
                  onRemove={() => setDrafts((d) => d.filter((k) => k !== key))}
                />
              ))}
              {shown.map((o) => (
                <OutRow key={`${o.id}-${o.lej}-${o.draw_date}`} out={o} duplicateDate={duplicateDate} onSaved={refresh} onRemove={refresh} />
              ))}
              {drafts.length === 0 && outs.length === 0 && (
                <tr>
                  <td colSpan={3} className="empty-cell">
                    No previous outs yet. Use Add row or Add multiple rows.
                  </td>
                </tr>
              )}
              {outs.length > 0 && shown.length === 0 && (
                <tr>
                  <td colSpan={3} className="empty-cell">
                    No previous outs on {filter.mode === 'day' ? 'that date' : 'those dates'}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
