// Main window of LejGenerator.py. The calculation runs on the server and the
// results are saved in SQLite, so they stay available in History.
import { useState } from 'react';
import { MAIN_ROWS, MATCH_LEVELS, catchValues, safeFileName, stripSpaces, validateMainInput, type HTF } from '../../shared/lej';
import { api, downloadUrl, plural, urls, type Run } from '../api';
import { useDatasets } from '../datasets';
import { usePrefill, type Prefill } from '../prefill';
import { Card, DatasetPicker, DigitInput, HtfBar, Status } from './ui';

const PLACEHOLDERS = ['Xuj 5 HTF', 'Xuj 4 HTF', 'Xuj 3 HTF', 'Xuj 2 HTF', 'Latest HTF'];
const empty = () => ['', '', '', '', ''];

export function LejGenerator({ prefill, onRun }: { prefill: Prefill | null; onRun: () => void }) {
  const { selectedId } = useDatasets();
  const [lej, setLej] = useState(empty);
  const [catches, setCatches] = useState(empty);
  const [isSet, setIsSet] = useState(false);
  const [htf, setHtf] = useState<HTF>('H');
  const [prefix, setPrefix] = useState('Lej');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Extract<Run, { tool: 'main' }> | null>(null);

  usePrefill(prefill, 'main', (p) => {
    setLej(p.lej);
    setCatches(p.catches);
    setHtf(p.htf);
    setPrefix(p.prefix);
    setIsSet(true);
    setRun(null);
    setError('');
  });

  const update = (setter: typeof setLej, i: number, v: string) => {
    setter((prev) => prev.map((x, j) => (j === i ? v : x)));
    // Changing an input after SET means SET has to be pressed again.
    setIsSet(false);
    setRun(null);
  };

  const handleSet = () => {
    const err = validateMainInput({ lej, catches, htf: 'H' });
    setError(err ?? '');
    if (err) return;
    setLej(lej.map(stripSpaces));
    setCatches(catches.map(stripSpaces));
    setHtf('H');
    setIsSet(true);
  };

  const handleGenerate = async () => {
    if (!selectedId) return setError('Choose or upload a data file first.');
    setError('');
    setBusy(true);
    try {
      const r = await api.runMain(selectedId, { lej, catches, htf, prefix });
      setRun(r as Extract<Run, { tool: 'main' }>);
      onRun();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const p = safeFileName(prefix, 'Lej');

  return (
    <Card title="Lej Generator" subtitle="Match a data file against the last five draws.">
      <DatasetPicker />

      <div className="lej-grid" role="group" aria-label="Lej entries">
        <span className="col-head" />
        <span className="col-head">Lej (20 digits)</span>
        <span className="col-head">HTF</span>
        {MAIN_ROWS.map((n, i) => (
          <div className="lej-row" key={n}>
            <span className="row-label">{n} Xuj Dhau los</span>
            <DigitInput value={lej[i]} onChange={(v) => update(setLej, i, v)} length={20} autoFocus={i === 0} ariaLabel={`${n} Xuj Dhau los lej`} />
            <DigitInput value={catches[i]} onChange={(v) => update(setCatches, i, v)} placeholder={PLACEHOLDERS[i]} size="sm" ariaLabel={`${n} Xuj Dhau los HTF`} />
          </div>
        ))}
      </div>

      <HtfBar
        isSet={isSet}
        htf={htf}
        onHtf={(v) => {
          setHtf(v);
          setRun(null);
        }}
        onSet={handleSet}
        optionLabel={(k) => `${k} –  ${catchValues(catches, k).join(', ')}`}
      />

      <label className="field">
        <span className="label">File name prefix</span>
        <input className="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
        <span className="hint">
          Files download as {p}_Match_2.csv … {p}_Match_5.csv
        </span>
      </label>

      <Status kind="error">{error}</Status>

      <button type="button" className="btn btn-primary btn-big" disabled={!isSet || !selectedId || busy} onClick={handleGenerate}>
        {busy ? 'Generating …' : 'GENERATE'}
      </button>

      {run && (
        <div className="results">
          <div className="results-head">
            <h3>Results <span className="hint">· saved to History</span></h3>
            <button type="button" className="btn btn-secondary" onClick={() => downloadUrl(urls.zip(run.id))}>
              Download all (.zip)
            </button>
          </div>
          <ul className="result-list">
            {MATCH_LEVELS.map((n) => (
              <li key={n}>
                <span className="result-name">Match {n}</span>
                <span className="result-count">{plural(run.summary.counts[n], 'pair')}</span>
                <button type="button" className="btn btn-quiet" onClick={() => downloadUrl(urls.run(run.id, n))}>
                  {run.params.prefix}_Match_{n}.csv
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
