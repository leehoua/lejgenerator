// Screens for what's stored in SQLite: data files and the history of runs.
import { useEffect, useState } from 'react';
import { matchLevels, oneXujFileName, safeFileName } from '../../shared/lej';
import { api, formatDate, plural, urls, type Run } from '../api';
import { fetchFile } from '../download';
import { useDatasets } from '../datasets';
import type { Prefill } from '../prefill';
import { DownloadButton, Page, Section, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DataFiles() {
  const { datasets, refresh, selectedId, select, upload } = useDatasets();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const remove = async (id: number, name: string) => {
    if (!confirm(`Delete “${name}”? Results already saved in History are kept.`)) return;
    try {
      await api.deleteDataset(id);
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setProgress(0);
    setError('');
    try {
      await upload(file, setProgress);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Data files" description="Lists of letter combinations the tools read. Upload a file once, then choose it at the top of any page.">
      <Section
        actions={
          <label className={`btn btn-primary ${busy ? 'is-busy' : ''}`}>
            {busy ? `Uploading … ${Math.floor(progress * 100)}%` : 'Upload .txt'}
            <input type="file" accept=".txt,.csv,text/plain" className="visually-hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
        }
      >
        <Status kind="error">{error}</Status>
        {datasets.length === 0 ? (
          <p className="empty">No data files yet. Upload a .txt file, or make one in Generate Lav-Xuj.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Lines</th>
                  <th>From</th>
                  <th>Added</th>
                  <th>
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((d) => (
                  <tr key={d.id} className={d.id === selectedId ? 'selected' : ''}>
                    <td className="strong">
                      {d.name}
                      {d.id === selectedId && <span className="tag">In use</span>}
                    </td>
                    <td className="num">{d.line_count.toLocaleString()}</td>
                    <td>{d.source === 'upload' ? 'Upload' : 'Lav-Xuj'}</td>
                    <td className="muted">{formatDate(d.created_at)}</td>
                    <td className="actions">
                      {d.id !== selectedId && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => select(d.id)}>
                          Use
                        </button>
                      )}
                      <DownloadButton get={(onProgress) => fetchFile(urls.dataset(d.id), safeFileName(d.name, 'data', '.txt'), onProgress)}>
                        Download
                      </DownloadButton>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(d.id, d.name)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </Page>
  );
}

const TOOL_LABEL: Record<Run['tool'], string> = { main: 'Lej Generator', one: 'Khiav 1 Lav Xuj', find: 'Find Catch' };

function describe(r: Run) {
  if (r.tool === 'main') {
    const n = r.params.lej.length;
    return `${n} rows, ${r.params.htf} digits. Pairs for Match 2${n > 2 ? `–${n}` : ''}: ${matchLevels(n).map((l) => r.summary.counts[l].toLocaleString()).join(', ')}`;
  }
  if (r.tool === 'one') return `${r.params.htf} = ${r.params.htfDigits['HTF'.indexOf(r.params.htf)]}. ${plural(r.summary.count, 'pair')}`;
  return `Catch ${r.params.catch}. ${plural(r.summary.lines, 'line')}`;
}

export function History({ version, onLoad }: { version: number; onLoad: (p: Omit<Prefill, 'key'>) => void }) {
  const { select, datasets } = useDatasets();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      setRuns(await api.runs());
      setError('');
    } catch (e) {
      setError(message(e));
    }
  };

  useEffect(() => {
    load();
  }, [version]);

  const remove = async (id: number) => {
    if (!confirm('Delete this run and its saved results?')) return;
    await api.deleteRun(id).catch((e) => setError(message(e)));
    load();
  };

  const loadInputs = (r: Run) => {
    if (r.dataset_id && datasets.some((d) => d.id === r.dataset_id)) select(r.dataset_id);
    onLoad({ tool: r.tool, params: r.params } as Omit<Prefill, 'key'>);
  };

  return (
    <Page title="History" description="Every run, with its inputs and results. Download them again or load the inputs back into the form.">
      <Section>
        <Status kind="error">{error}</Status>
        {runs && runs.length === 0 && <p className="empty">No runs yet. Results from Generate show up here.</p>}
        {runs && runs.length > 0 && (
          <ul className="history">
            {runs.map((r) => (
              <li key={r.id}>
                <div className="history-main">
                  <strong>{TOOL_LABEL[r.tool]}</strong>
                  <span>{describe(r)}</span>
                  <span className="hint">
                    {formatDate(r.created_at)}, {r.dataset_name}
                    {r.dataset_id === null && ' (deleted)'}
                  </span>
                </div>
                <div className="history-actions">
                  {r.tool === 'main' ? (
                    <>
                      {matchLevels(r.params.lej.length).map((l) => (
                        <DownloadButton key={l} title={`${r.params.prefix}_Match_${l}.csv`} get={(onProgress) => fetchFile(urls.run(r.id, l), `${r.params.prefix}_Match_${l}.csv`, onProgress)}>
                          Match {l}
                        </DownloadButton>
                      ))}
                      <DownloadButton get={(onProgress) => fetchFile(urls.zip(r.id), `${r.params.prefix}_Matches.zip`, onProgress)}>.zip</DownloadButton>
                    </>
                  ) : (
                    <DownloadButton
                      disabled={r.tool === 'find' && r.dataset_id === null}
                      title={r.tool === 'find' && r.dataset_id === null ? 'The data file was deleted' : undefined}
                      get={(onProgress) => fetchFile(urls.run(r.id), r.tool === 'find' ? r.params.outName : oneXujFileName(r.params.htf), onProgress)}
                    >
                      Download
                    </DownloadButton>
                  )}
                  {r.tool !== 'one' && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadInputs(r)}>
                      Load inputs
                    </button>
                  )}
                  <button type="button" className="btn btn-danger btn-sm" aria-label="Delete run" onClick={() => remove(r.id)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
