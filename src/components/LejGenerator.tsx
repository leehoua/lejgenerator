// Main window of LejGenerator.py, redesigned: digits go in a board of cells under their
// letters, rows can be filled from Previous outs, and inputs are checked as you type
// (no SET step). With a saved data file the calculation runs on the server and is saved
// to History; with a session file it runs in the browser and nothing is saved.
import { useMemo, useState } from 'react';
import { DEFAULT_ROWS, MAX_ROWS, MIN_ROWS, formatOutDate, matchLevels, rowNumbers, safeFileName, stripSpaces, validateMainInput, type HTF } from '../../shared/lej';
import { api, plural, urls, type Run } from '../api';
import { useDatasets } from '../datasets';
import { fetchFile, type FileResult } from '../download';
import { runLocalMain } from '../localRunner';
import { usePrefill, type Prefill } from '../prefill';
import { DigitCells, DownloadButton, HTF_LABELS, HtfPicker, LETTER_LABELS, NeedsDataFile, Page, Section, Status } from './ui';
import { OutsDialog } from './OutsDialog';

/** Entries keyed by row number (2 = "2 Xuj Dhau los"), so changing the row count keeps what was typed. */
type ByRow = Record<number, string>;
type MainRun = Extract<Run, { tool: 'main' }>;

/** Results of one Generate, from the server (saved) or the browser (session file, not saved). */
interface Results {
  /** Changes with every Generate, so download buttons start fresh. */
  key: string;
  counts: Record<number, number>;
  prefix: string;
  htf: HTF;
  rows: number;
  datasetName: string;
  saved: boolean;
  file: (level: number, onProgress: (done: number) => void) => Promise<FileResult>;
  zip: (onProgress: (done: number) => void) => Promise<FileResult>;
}

const fromServer = (run: MainRun): Results => ({
  key: `run-${run.id}`,
  counts: run.summary.counts,
  prefix: run.params.prefix,
  htf: run.params.htf,
  rows: run.params.lej.length,
  datasetName: run.dataset_name,
  saved: true,
  file: (l, onProgress) => fetchFile(urls.run(run.id, l), `${run.params.prefix}_Match_${l}.csv`, onProgress),
  zip: (onProgress) => fetchFile(urls.zip(run.id), `${run.params.prefix}_Matches.zip`, onProgress),
});

/** A .zip of every Match file, made in the browser (for session files). */
async function makeZip(prefix: string, files: Record<number, Blob>): Promise<FileResult> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const [level, blob] of Object.entries(files)) zip.file(`${prefix}_Match_${level}.csv`, blob);
  return { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), name: `${prefix}_Matches.zip` };
}

const isLej = (v = '') => /^\d{20}$/.test(v);
const isHtf = (v = '') => /^\d{3}$/.test(v);
const digitCount = (v = '') => v.replace(/\D/g, '').length;
/** A draw's HTF: the 4th, 5th and 6th digits of its 20 numbers (letters E, F, G). */
const htfOf = (out: string) => out.slice(3, 6);

export function LejGenerator({ prefill, onRun }: { prefill: Prefill | null; onRun: () => void }) {
  const { selectedId, datasets, sessionFile } = useDatasets();
  const [rowCount, setRowCount] = useState(DEFAULT_ROWS);
  const [lej, setLej] = useState<ByRow>({});
  /** The HTF typed for 2 Xuj Dhau los. Every other row's HTF comes from the row above it. */
  const [htf2, setHtf2] = useState('');
  /** Date of the previous out a row's lej was filled from, if any. */
  const [source, setSource] = useState<ByRow>({});
  /** The row whose "Choose previous out" window is open. */
  const [pickerRow, setPickerRow] = useState<number | null>(null);
  const [htf, setHtf] = useState<HTF>('H');
  const [prefix, setPrefix] = useState('Lej');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Results | null>(null);

  const rows = rowNumbers(rowCount);
  /** On screen the rows run 2, 3, 4 … from the top; the calculation still takes them highest first. */
  const shownRows = [...rows].reverse();
  const lejList = rows.map((r) => lej[r] ?? '');
  /**
   * A row's HTF. Row 2's is typed (it comes from the latest draw, which isn't on the board).
   * Row r's, for r ≥ 3, is always the 4th, 5th and 6th digits of row r-1's 20 numbers, and
   * stays empty until that row is complete. It can't be typed.
   */
  const catchOf = (r: number) => (r === 2 ? htf2 : isLej(lej[r - 1]) ? htfOf(lej[r - 1]!) : '');
  const catchList = rows.map(catchOf);

  // What's still missing, in plain words, so GENERATE never fails on input.
  const missing = useMemo(() => {
    const out: string[] = [];
    rows.forEach((r) => {
      const l = lej[r] ?? '';
      if (!isLej(l)) out.push(`${r} Xuj Dhau los needs ${20 - digitCount(l) > 0 ? `${20 - digitCount(l)} more digit${20 - digitCount(l) === 1 ? '' : 's'}` : 'all 20 cells filled'}`);
      // Other rows' HTF fill in once the row above is complete, which is already listed.
      if (r === 2 && !isHtf(htf2)) out.push('2 Xuj Dhau los needs its 3 HTF digits');
    });
    return out;
  }, [rowCount, lej, htf2]);
  const readyRows = rows.filter((r) => isLej(lej[r]) && isHtf(catchOf(r))).length;
  const ready = missing.length === 0;

  const edited = () => {
    setRun(null);
    setError('');
  };

  /** Set one row's 20 numbers. The next row down takes its HTF from them (see catchOf). */
  const setLejRow = (row: number, value: string, fromDate = '') => {
    setLej((prev) => ({ ...prev, [row]: value }));
    setSource((prev) => ({ ...prev, [row]: fromDate }));
    edited();
  };

  const setHtf2Row = (value: string) => {
    setHtf2(value);
    edited();
  };

  /** Add a row at the bottom. Its HTF comes from the row above, like every row after 2. */
  const addRow = () => {
    setRowCount(rowCount + 1);
    edited();
  };

  usePrefill(prefill, 'main', (p) => {
    const nums = rowNumbers(p.lej.length);
    setRowCount(p.lej.length);
    const loaded: ByRow = Object.fromEntries(nums.map((r, i) => [r, p.lej[i]]));
    setLej((prev) => ({ ...prev, ...loaded }));
    setHtf2(p.catches[nums.indexOf(2)] ?? '');
    setSource({});
    setHtf(p.htf);
    setPrefix(p.prefix);
    // Older runs may have had an HTF typed by hand that differs from the row above.
    const changed = nums.filter((r, i) => r !== 2 && p.catches[i] !== htfOf(loaded[r - 1] ?? ''));
    setNotice(
      changed.length
        ? `Inputs loaded from History. The HTF for ${changed.sort((a, b) => a - b).map((r) => `${r} Xuj Dhau los`).join(', ')} now comes from the row above, so it differs from that run.`
        : 'Inputs loaded from History.',
    );
    edited();
  });

  const hasInput = !!htf2.trim() || rows.some((r) => (lej[r] ?? '').trim());

  const clearRows = () => {
    if (!hasInput) return;
    if (!confirm(`Clear all ${rows.length} rows? Every lej and HTF you typed will be removed.`)) return;
    setLej({});
    setHtf2('');
    setSource({});
    setNotice('');
    edited();
  };

  const generate = async () => {
    if (!selectedId) return setError('Choose or upload a data file first (top of the page).');
    setBusy(true);
    setError('');
    try {
      const file = sessionFile(selectedId);
      if (file) {
        // The user's own file: worked out in this browser, nothing sent or saved.
        const input = { lej: lejList.map(stripSpaces), catches: catchList.map(stripSpaces), htf };
        const err = validateMainInput(input);
        if (err) throw new Error(err);
        const name = safeFileName(prefix, 'Lej');
        const { counts, files } = await runLocalMain(file, input);
        setRun({
          key: `local-${Date.now()}`,
          counts,
          prefix: name,
          htf,
          rows: input.lej.length,
          datasetName: file.name,
          saved: false,
          file: async (l) => ({ blob: files[l], name: `${name}_Match_${l}.csv` }),
          zip: () => makeZip(name, files),
        });
      } else {
        setRun(fromServer((await api.runMain(selectedId, { lej: lejList, catches: catchList, htf, prefix })) as MainRun));
        onRun();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const htfDigits = (k: HTF) => (catchList.every(isHtf) ? catchList.map((c) => c['HTF'.indexOf(k)]).join(' ') : '–');
  const p = safeFileName(prefix, 'Lej');
  const levels = run ? matchLevels(run.rows) : [];
  const maxCount = run ? Math.max(1, ...levels.map((l) => run.counts[l])) : 1;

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
        <p className="hint">Type the HTF for 2 Xuj Dhau los. Every other row's HTF fills in by itself from the 4th, 5th and 6th numbers of the row above it, and can't be typed.</p>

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
          {shownRows.map((r, i) => {
            const ok = isLej(lej[r]) && isHtf(catchOf(r));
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
                {r === 2 ? (
                  <DigitCells value={htf2} onChange={setHtf2Row} length={3} labels={HTF_LABELS} ariaLabel="2 Xuj Dhau los HTF" />
                ) : (
                  <DigitCells
                    value={catchOf(r)}
                    readOnly
                    length={3}
                    labels={HTF_LABELS}
                    ariaLabel={`${r} Xuj Dhau los HTF`}
                    title={`Filled in from the 4th, 5th and 6th numbers of ${r - 1} Xuj Dhau los`}
                  />
                )}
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
          hint={`${run.saved ? 'Saved to History' : 'Made in your browser from your own file, not saved'}. ${run.htf} digits, ${run.rows} rows, ${run.datasetName}.`}
          actions={
            <DownloadButton key={`${run.key}-zip`} className="btn btn-secondary" get={run.zip}>
              Download all (.zip)
            </DownloadButton>
          }
        >
          <ol className="ladder">
            {levels.map((l) => (
              <li key={l}>
                <span className="ladder-name">Match {l}</span>
                <span className="ladder-bar" aria-hidden>
                  <span style={{ width: `${(run.counts[l] / maxCount) * 100}%` }} />
                </span>
                <span className="ladder-count">{plural(run.counts[l], 'pair')}</span>
                <DownloadButton key={`${run.key}-${l}`} get={(onProgress) => run.file(l, onProgress)}>
                  {run.prefix}_Match_{l}.csv
                </DownloadButton>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </Page>
  );
}
