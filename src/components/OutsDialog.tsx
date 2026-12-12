// A pop-up list of saved previous outs. Click one (or press Enter on it) to use it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatOutDate } from '../../shared/lej';
import type { Out } from '../api';
import { useOuts } from '../outs';

export function OutsDialog({
  open,
  title,
  onClose,
  onPick,
  usedIn,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onPick: (out: Out) => void;
  /** Label for outs already used elsewhere, e.g. "In row 4". */
  usedIn?: (out: Out) => string | null;
}) {
  const { outs } = useOuts();
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');

  // Open and close the native dialog to match `open`; it handles focus and Escape.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery('');
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const shown = useMemo(() => {
    const q = query.replace(/\s/g, '');
    if (!q) return outs;
    return outs.filter((o) => o.lej.includes(q) || formatOutDate(o.draw_date).includes(q) || o.draw_date.includes(q));
  }, [outs, query]);

  const pick = (o: Out) => {
    onPick(o);
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="outs-dialog-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="modal-head">
        <h2 id="outs-dialog-title">{title}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          Close
        </button>
      </div>

      {outs.length === 0 ? (
        <p className="empty modal-empty">No previous outs saved yet. Add them on the Previous outs page, then come back here.</p>
      ) : (
        <>
          <input
            className="text modal-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by date or numbers"
            aria-label="Search previous outs"
            inputMode="numeric"
            autoFocus
          />
          <div className="modal-body">
            <table className="pick-table">
              <thead>
                <tr>
                  <th>Previous out</th>
                  <th>Date</th>
                  <th>
                    <span className="visually-hidden">Use</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => {
                  const used = usedIn?.(o);
                  return (
                    <tr key={o.id} onClick={() => pick(o)}>
                      <td className="pick-digits">{o.lej}</td>
                      <td className="pick-date">
                        {formatOutDate(o.draw_date)}
                        {used && <span className="tag">{used}</span>}
                      </td>
                      <td className="actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          aria-label={`Use the out of ${formatOutDate(o.draw_date)}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            pick(o);
                          }}
                        >
                          Use
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={3} className="empty-cell">
                      No previous out matches “{query}”.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="hint modal-foot">{`${shown.length} of ${outs.length}, newest first. Click a row to use it.`}</p>
        </>
      )}
    </dialog>
  );
}
