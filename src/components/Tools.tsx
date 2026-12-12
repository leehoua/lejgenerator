// The tool windows from the original app's bottom button row.
import { useState } from 'react';
import {
  deleteDuplicates,
  lavXujLineCount,
  stripSpaces,
  txisLej,
  validateHTF,
  validateLavXuj,
  validateLej,
  oneXujFileName,
  type HTF,
} from '../../shared/lej';
import { api, downloadUrl, plural, urls, type Run } from '../api';
import { useDatasets } from '../datasets';
import { usePrefill, type Prefill } from '../prefill';
import { Card, DatasetPicker, DigitInput, HtfBar, OutputBox, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One generated file, saved in History, with its download button. */
function ResultRow({ label, detail, file, url }: { label: string; detail: string; file: string; url: string }) {
  return (
    <div className="results">
      <ul className="result-list">
        <li className="wide">
          <span className="result-name">{label}</span>
          <span className="result-count">
            {detail} <span className="hint">· saved to History</span>
          </span>
          <button type="button" className="btn btn-quiet" onClick={() => downloadUrl(url)}>
            {file}
          </button>
        </li>
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ Find Catch (addToFindCatch.py)

export function FindCatch({ prefill, onRun }: { prefill: Prefill | null; onRun: () => void }) {
  const { selectedId } = useDatasets();
  const [lej, setLej] = useState('');
  const [catchValue, setCatchValue] = useState('');
  const [outName, setOutName] = useState('FindCatch');
  const [error, setError] = useState('');
  const [run, setRun] = useState<Extract<Run, { tool: 'find' }> | null>(null);
  const [busy, setBusy] = useState(false);

  usePrefill(prefill, 'find', (p) => {
    setLej(p.lej);
    setCatchValue(String(p.catch));
    setOutName(p.outName.replace(/\.txt$/i, ''));
    setRun(null);
  });

  const generate = async () => {
    setError('');
    setRun(null);
    if (!selectedId) return setError('Choose or upload a data file first.');
    const e = validateLej(lej);
    if (e) return setError(`20 tus lej tawm ${e}.`);
    if (!/^\d+$/.test(catchValue.trim())) return setError('Catch must be a number.');
    setBusy(true);
    try {
      setRun((await api.runFind(selectedId, { lej, catch: catchValue, outName })) as Extract<Run, { tool: 'find' }>);
      onRun();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Find Catch" subtitle="Append to every line how far its total is from the catch.">
      <DatasetPicker />
      <div className="field">
        <span className="label">20 tus lej tawm</span>
        <DigitInput value={lej} onChange={setLej} length={20} autoFocus ariaLabel="20 tus lej tawm" />
      </div>
      <div className="field">
        <span className="label">Catch</span>
        <DigitInput value={catchValue} onChange={setCatchValue} size="sm" ariaLabel="Catch" />
      </div>
      <label className="field">
        <span className="label">Output file name</span>
        <input className="text" value={outName} onChange={(e) => setOutName(e.target.value)} />
      </label>
      <Status kind="error">{error}</Status>
      <button type="button" className="btn btn-primary btn-big" onClick={generate} disabled={busy}>
        {busy ? 'Generating …' : 'GENERATE'}
      </button>
      {run && (
        <ResultRow label="Data has been generated" detail={plural(run.summary.lines, 'line')} file={run.params.outName} url={urls.run(run.id)} />
      )}
    </Card>
  );
}

// --------------------------------------------------------- Khiav 1 Lav Xuj (generateIbXuj.py)

export function OneXuj({ prefill, onRun }: { prefill: Prefill | null; onRun: () => void }) {
  const { selectedId } = useDatasets();
  const [lej, setLej] = useState('');
  const [htfDigits, setHtfDigits] = useState('');
  const [isSet, setIsSet] = useState(false);
  const [htf, setHtf] = useState<HTF>('H');
  const [error, setError] = useState('');
  const [run, setRun] = useState<Extract<Run, { tool: 'one' }> | null>(null);
  const [busy, setBusy] = useState(false);

  usePrefill(prefill, 'one', (p) => {
    setLej(p.lej);
    setHtfDigits(p.htfDigits);
    setHtf(p.htf);
    setIsSet(true);
    setRun(null);
  });

  const handleSet = () => {
    setError('');
    const e1 = validateLej(lej);
    if (e1) return setError(`Lav Xuj ${e1}.`);
    const e2 = validateHTF(htfDigits);
    if (e2) return setError(`HTF ${e2}.`);
    setLej(stripSpaces(lej));
    setHtfDigits(stripSpaces(htfDigits));
    setHtf('H');
    setIsSet(true);
  };

  const generate = async () => {
    setError('');
    setRun(null);
    if (!selectedId) return setError('Choose or upload a data file first.');
    setBusy(true);
    try {
      setRun((await api.runOne(selectedId, { lej, htfDigits, htf })) as Extract<Run, { tool: 'one' }>);
      onRun();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const touch = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setIsSet(false);
    setRun(null);
  };

  return (
    <Card title="Khiav 1 Lav Xuj" subtitle="Find lines whose total matches one draw's H, T or F digit.">
      <DatasetPicker />
      <div className="row-2">
        <div className="field grow">
          <span className="label">Lav Xuj</span>
          <DigitInput value={lej} onChange={touch(setLej)} length={20} autoFocus ariaLabel="Lav Xuj" />
        </div>
        <div className="field">
          <span className="label">HTF</span>
          <DigitInput value={htfDigits} onChange={touch(setHtfDigits)} size="sm" length={3} ariaLabel="HTF" />
        </div>
      </div>
      <HtfBar isSet={isSet} htf={htf} onHtf={(v) => { setHtf(v); setRun(null); }} onSet={handleSet} optionLabel={(k) => `${k} –  ${htfDigits['HTF'.indexOf(k)]}`} />
      <Status kind="error">{error}</Status>
      <button type="button" className="btn btn-primary btn-big" disabled={!isSet || busy} onClick={generate}>
        {busy ? 'Generating …' : 'Generate'}
      </button>
      {run && <ResultRow label="Matches" detail={plural(run.summary.count, 'pair')} file={oneXujFileName(run.params.htf)} url={urls.run(run.id)} />}
    </Card>
  );
}

// ------------------------------------------------------ Generate Lav-Xuj (PairsGenerator.py)

const MAX_SAVE = 10_000_000;

export function GenerateLavXuj() {
  const { refresh, select } = useDatasets();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [outName, setOutName] = useState('comboPairsData_Letters');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const valid = /^\d+$/.test(start) && /^\d+$/.test(end) && validateLavXuj(start, end) === null;
  const s = Number(start);
  const e = Number(end);
  const total = valid ? lavXujLineCount(s, e) : 0;
  const approxMB = valid ? (total * (e + 1)) / 1e6 : 0;

  const check = () => {
    setDone('');
    const err = valid ? null : 'Invalid input — type a start and end number (start ≤ end, at least 1).';
    setError(err ?? '');
    return !err;
  };

  const save = async () => {
    if (!check()) return;
    setBusy(true);
    try {
      const ds = await api.saveLavXuj(s, e, outName);
      await refresh();
      select(ds.id);
      setDone(`Pairs have been generated successfully! ${plural(ds.line_count, 'line')} saved as data file “${ds.name}”. It's now selected in the other tools.`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Generate Lav-Xuj" subtitle="Every letter combination (B–U, with repeats) from the end length down to the start length.">
      <div className="row-2">
        <div className="field">
          <span className="label">Start</span>
          <DigitInput value={start} onChange={setStart} size="sm" autoFocus ariaLabel="Start" />
        </div>
        <div className="field">
          <span className="label">End</span>
          <DigitInput value={end} onChange={setEnd} size="sm" ariaLabel="End" />
        </div>
      </div>
      {valid && (
        <p className={`hint ${total > MAX_SAVE ? 'warn' : ''}`}>
          {plural(total, 'line')}, about {approxMB < 1 ? '<1' : Math.round(approxMB).toLocaleString()} MB.
          {total > MAX_SAVE && ' Too large to save as a data file. Use Download only.'}
        </p>
      )}
      <label className="field">
        <span className="label">Name</span>
        <input className="text" value={outName} onChange={(ev) => setOutName(ev.target.value)} />
      </label>
      <Status kind="error">{error}</Status>
      <Status kind="success">{done}</Status>
      <div className="row-2 buttons">
        <button type="button" className="btn btn-primary btn-big grow" onClick={save} disabled={busy || total > MAX_SAVE}>
          {busy ? 'Generating …' : 'Save as data file'}
        </button>
        <button type="button" className="btn btn-secondary btn-big" onClick={() => check() && downloadUrl(urls.lavXuj(s, e, outName))} disabled={busy}>
          Download only
        </button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------- Txis Lej

export function TxisLej() {
  const [h, setH] = useState('');
  const [t, setT] = useState('');
  const [f, setF] = useState('');
  const [out, setOut] = useState('');
  const [error, setError] = useState('');

  const run = () => {
    if (![h, t, f].every((v) => /^\d+$/.test(v))) {
      setError('Invalid inputs — check and type again.');
      setOut('');
      return;
    }
    setError('');
    setOut(txisLej(h, t, f));
  };

  return (
    <Card title="Txis Lej" subtitle="Enter the H, T, F digits, then Generate to get all the possible pairs.">
      <div className="row-3">
        {(
          [
            ['H', h, setH],
            ['T', t, setT],
            ['F', f, setF],
          ] as const
        ).map(([label, v, set], i) => (
          <div className="field" key={label}>
            <span className="label">{label}</span>
            <DigitInput value={v} onChange={set} size="sm" autoFocus={i === 0} ariaLabel={label} />
          </div>
        ))}
      </div>
      <Status kind="error">{error}</Status>
      <button type="button" className="btn btn-primary btn-big" onClick={run}>
        Generate
      </button>
      <OutputBox label="Possible pairs" value={out} rows={12} />
    </Card>
  );
}

// -------------------------------------------------------------- Delete Duplicates

export function DeleteDuplicates() {
  const [keep, setKeep] = useState('');
  const [remove, setRemove] = useState('');
  const [out, setOut] = useState('');

  return (
    <Card title="Delete Duplicates" subtitle="Remove every line in “Data to keep” that also appears in the second box.">
      <label className="field">
        <span className="label tone-keep">Data to keep</span>
        <textarea className="text" rows={6} value={keep} onChange={(e) => setKeep(e.target.value)} autoFocus />
      </label>
      <label className="field">
        <span className="label tone-delete">Duplicated data to delete</span>
        <textarea className="text" rows={6} value={remove} onChange={(e) => setRemove(e.target.value)} />
      </label>
      <button type="button" className="btn btn-primary btn-big" onClick={() => setOut(deleteDuplicates(keep, remove))}>
        Delete Duplicates
      </button>
      <OutputBox label="Result data" value={out} rows={10} />
    </Card>
  );
}
