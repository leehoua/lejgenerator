// Main window of LejGenerator.py, redesigned: digits go in a board of cells under their
// letters, rows can be filled from Previous outs, and inputs are checked as you type
// (no SET step). The calculation runs on the server and is saved to History.
import { useMemo, useState } from 'react';
import { DEFAULT_ROWS, MAX_ROWS, MIN_ROWS, formatOutDate, matchLevels, rowNumbers, safeFileName, type HTF } from '../../shared/lej';
import { api, downloadUrl, plural, urls, type Run } from '../api';
import { useDatasets } from '../datasets';
import { usePrefill, type Prefill } from '../prefill';
import { DigitCells, HTF_LABELS, HtfPicker, LETTER_LABELS, NeedsDataFile, Page, Section, Status } from './ui';
import { OutsDialog } from './OutsDialog';

/** Entries keyed by row number (2 = "2 Xuj Dhau los"), so changing the row count keeps what was typed. */
type ByRow = Record<number, string>;
type MainRun = Extract<Run, { tool: 'main' }>;

const isLej = (v = '') => /^\d{20}$/.test(v);
const isHtf = (v = '') => /^\d{3}$/.test(v);
const digitCount = (v = '') => v.replace(/\D/g, '').length;
/** A draw's HTF: the 4th, 5th and 6th digits of its 20 numbers (letters E, F, G). */
const htfOf = (out: string) => out.slice(3, 6);

export function LejGenerator({ prefill, onRun }: { prefill: Prefill | null; onRun: () => void }) {
  const { selectedId, datasets } = useDatasets();
  const [rowCount, setRowCount] = useState(DEFAULT_ROWS);
  const [lej, setLej] = useState<ByRow>({});
  const [catches, setCatches] = useState<ByRow>({});
  /** Date of the previous out a row's lej was filled from, if any. */
  const [source, setSource] = useState<ByRow>({});
  /** The row whose "Choose previous out" window is open. */
  const [pickerRow, setPickerRow] = useState<number | null>(null);
  const [htf, setHtf] = useState<HTF>('H');
  const [prefix, setPrefix] = useState('Lej');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<MainRun | null>(null);

  const rows = rowNumbers(rowCount);
  const lejList = rows.map((r) => lej[r] ?? '');
  const catchList = rows.map((r) => catches[r] ?? '');

  // What's still missing, in plain words, so GENERATE never fails on input.
  const missing = useMemo(() => {
    const out: string[] = [];
    rows.forEach((r) => {
      const l = lej[r] ?? '';
      const c = catches[r] ?? '';
      if (!isLej(l)) out.push(`${r} Xuj Dhau los needs ${20 - digitCount(l) > 0 ? `${20 - digitCount(l)} more digit${20 - digitCount(l) === 1 ? '' : 's'}` : 'all 20 cells filled'}`);
      if (!isHtf(c)) out.push(`${r} Xuj Dhau los needs its 3 HTF digits`);
    });
    return out;
  }, [rows, lej, catches]);
  const readyRows = rows.filter((r) => isLej(lej[r]) && isHtf(catches[r])).length;
  const ready = missing.length === 0;

  const edited = () => {
    setRun(null);
    setError('');
  };

  /**
   * Set one row's 20 numbers. Once they're complete, the row above gets its HTF from them:
   * row r's HTF ("Xuj r-1 HTF") is the 4th, 5th and 6th digits of row r-1's out. Row 2's
   * HTF comes from the latest draw, which isn't on the board, so it's typed by hand.
   */
  const setLejRow = (row: number, value: string, fromDate = '') => {
    setLej((prev) => ({ ...prev, [row]: value }));
    setSource((prev) => ({ ...prev, [row]: fromDate }));
    if (isLej(value)) setCatches((prev) => ({ ...prev, [row + 1]: htfOf(value) }));
    edited();
  };

  const setHtfRow = (row: number, value: string) => {
    setCatches((prev) => ({ ...prev, [row]: value }));
    edited();
  };

  /** Add a row on top, giving it its HTF from the row below if that's already filled in. */
  const addRow = () => {
    const top = rowCount + 2;
    const below = lej[top - 1];
    if (isLej(below) && !(catches[top] ?? '').trim()) setCatches((prev) => ({ ...prev, [top]: htfOf(below!) }));
    setRowCount(rowCount + 1);
    edited();
  };

  usePrefill(prefill, 'main', (p) => {
    const nums = rowNumbers(p.lej.length);
    setRowCount(p.lej.length);
    setLej((prev) => ({ ...prev, ...Object.fromEntries(nums.map((r, i) => [r, p.lej[i]])) }));
    setCatches((prev) => ({ ...prev, ...Object.fromEntries(nums.map((r, i) => [r, p.catches[i]])) }));
    setSource({});
    setHtf(p.htf);
    setPrefix(p.prefix);
    setNotice('Inputs loaded from History.');
    edited();
  });

  const hasInput = rows.some((r) => (lej[r] ?? '').trim() || (catches[r] ?? '').trim());

  const clearRows = () => {
    if (!hasInput) return;
    if (!confirm(`Clear all ${rows.length} rows? Every lej and HTF you typed will be removed.`)) return;
    setLej({});
    setCatches({});
    setSource({});
    setNotice('');
    edited();
  };

  const generate = async () => {
    if (!selectedId) return setError('Choose or upload a data file first (top of the page).');
    setBusy(true);
    setError('');
    try {
      setRun((await api.runMain(selectedId, { lej: lejList, catches: catchList, htf, prefix })) as MainRun);
      onRun();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const htfDigits = (k: HTF) => (catchList.every(isHtf) ? catchList.map((c) => c['HTF'.indexOf(k)]).join(' ') : '–');
  const p = safeFileName(prefix, 'Lej');
  const levels = run ? matchLevels(run.params.lej.length) : [];
  const maxCount = run ? Math.max(1, ...levels.map((l) => run.summary.counts[l])) : 1;

  return (
    <Page title="Lej Generator" description="Find the combinations whose totals match the HTF of past draws.">
      <NeedsDataFile />

      <Section
        title="Past draws"
        hint={`${readyRows} of ${rows.length} rows ready`}
        actions={
          <>
          <button type="button" className="btn btn-ghost" onClick={clearRows} disabled={!hasInput}>
            Clear rows
          </button>
          <div className="stepper" role="group" aria-label="Rows to run">
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Fewer rows" disabled={rowCount <= MIN_ROWS} onClick={() => { setRowCount(rowCount - 1); edited(); }}>
              −
            </button>
            <span className="stepper-value" aria-live="polite">
              {rowCount} rows
            </span>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="More rows" disabled={rowCount >= MAX_ROWS} onClick={addRow}>
              +
            </button>
          </div>
          </>
        }
      >
        <Status kind="info">{notice}</Status>
        <p className="hint">Each row's HTF fills in from the 4th, 5th and 6th numbers of the row below it. Type the HTF for 2 Xuj Dhau los yourself.</p>

        <div className="board">
          <div className="board-row board-head" aria-hidden>
            <span />
            <div className="cells-head cells-20">
              {LETTER_LABELS.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </div>
            <div className="cells-head cells-3">
              {HTF_LABELS.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </div>
          </div>
          {rows.map((r, i) => {
            const ok = isLej(lej[r]) && isHtf(catches[r]);
            return (
              <div className={`board-row ${ok ? 'is-ready' : ''}`} key={r}>
                <div className="row-name">
                  <span>{r} Xuj Dhau los</span>
                  <small>{r === 2 ? 'Latest HTF' : `Xuj ${r - 1} HTF`}</small>
                  {source[r] && <small className="row-source">From {formatOutDate(source[r])}</small>}
                  <button type="button" className="btn btn-secondary btn-sm row-choose" onClick={() => setPickerRow(r)} aria-label={`Choose a previous out for ${r} Xuj Dhau los`}>
                    {source[r] ? 'Change' : 'Choose previous out'}
                  </button>
                </div>
                <DigitCells value={lej[r] ?? ''} onChange={(v) => setLejRow(r, v)} length={20} labels={LETTER_LABELS} ariaLabel={`${r} Xuj Dhau los lej`} autoFocus={i === 0} />
                <DigitCells value={catches[r] ?? ''} onChange={(v) => setHtfRow(r, v)} length={3} labels={HTF_LABELS} ariaLabel={`${r} Xuj Dhau los HTF`} />
              </div>
            );
          })}
        </div>
        <OutsDialog
          open={pickerRow !== null}
          title={`Choose a previous out for ${pickerRow} Xuj Dhau los`}
          onClose={() => setPickerRow(null)}
          onPick={(o) => pickerRow !== null && setLejRow(pickerRow, o.lej, o.draw_date)}
          usedIn={(o) => {
            const r = rows.find((row) => row !== pickerRow && source[row] === o.draw_date && lej[row] === o.lej);
            return r ? `In row ${r}` : null;
          }}
        />
      </Section>

      <Section title="Generate" hint={`Makes ${p}_Match_2.csv${rowCount > 2 ? ` to ${p}_Match_${rowCount}.csv` : ''}`}>
        <div className="generate-grid">
          <div className="field">
            <span className="label">Use the H, T or F digit of each HTF</span>
            <HtfPicker value={htf} onChange={(v) => { setHtf(v); edited(); }} digits={htfDigits} />
          </div>
          <label className="field">
            <span className="label">File name prefix</span>
            <input className="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </label>
        </div>

        {!ready && (
          <p className="missing" aria-live="polite">
            {missing.slice(0, 2).join('. ')}
            {missing.length > 2 ? `, and ${missing.length - 2} more.` : '.'}
          </p>
        )}
        <Status kind="error">{error}</Status>

        <button type="button" className="btn btn-primary btn-big" disabled={!ready || !selectedId || busy || datasets.length === 0} onClick={generate}>
          {busy ? 'Generating …' : 'Generate'}
        </button>
      </Section>

      {run && (
        <Section
          title="Results"
          hint={`Saved to History. ${run.params.htf} digits, ${run.params.lej.length} rows, ${run.dataset_name}.`}
          actions={
            <button type="button" className="btn btn-secondary" onClick={() => downloadUrl(urls.zip(run.id))}>
              Download all (.zip)
            </button>
          }
        >
          <ol className="ladder">
            {levels.map((l) => (
              <li key={l}>
                <span className="ladder-name">Match {l}</span>
                <span className="ladder-bar" aria-hidden>
                  <span style={{ width: `${(run.summary.counts[l] / maxCount) * 100}%` }} />
                </span>
                <span className="ladder-count">{plural(run.summary.counts[l], 'pair')}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadUrl(urls.run(run.id, l))}>
                  {run.params.prefix}_Match_{l}.csv
                </button>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </Page>
  );
}
