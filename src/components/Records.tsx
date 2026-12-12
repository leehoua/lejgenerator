// Screens for what's stored in SQLite: data files and the history of runs.
import { useEffect, useState } from 'react';
import { MATCH_LEVELS } from '../../shared/lej';
import { api, downloadUrl, formatDate, plural, urls, type Run } from '../api';
import { useDatasets } from '../datasets';
import type { Prefill } from '../prefill';
import { Card, DatasetPicker, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DataFiles() {
  const { datasets, refresh, selectedId, select } = useDatasets();
  const [error, setError] = useState('');

  const remove = async (id: number, name: string) => {
    if (!confirm(`Delete “${name}” from the database? Saved results that came from it are kept.`)) return;
    try {
      await api.deleteDataset(id);
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <Card title="Data files" subtitle="Combination lists saved in the database. Upload once, then pick them in any tool.">
      <DatasetPicker label="Selected data file" />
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
                <th>Source</th>
                <th>Added</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {datasets.map((d) => (
                <tr key={d.id} className={d.id === selectedId ? 'selected' : ''}>
                  <td className="strong">{d.name}</td>
                  <td className="num">{d.line_count.toLocaleString()}</td>
                  <td>{d.source === 'upload' ? 'Uploaded' : 'Lav-Xuj'}</td>
                  <td className="muted">{formatDate(d.created_at)}</td>
                  <td className="actions">
                    {d.id !== selectedId && (
                      <button type="button" className="btn btn-quiet" onClick={() => select(d.id)}>
                        Use
                      </button>
                    )}
                    <button type="button" className="btn btn-quiet" onClick={() => downloadUrl(urls.dataset(d.id))}>
                      Download
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => remove(d.id, d.name)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const TOOL_LABEL: Record<Run['tool'], string> = { main: 'Lej Generator', one: 'Khiav 1 Lav Xuj', find: 'Find Catch' };

function describe(r: Run) {
  if (r.tool === 'main') return `${r.params.htf} · ${MATCH_LEVELS.map((l) => r.summary.counts[l]).join(' / ')} pairs (Match 2–5)`;
  if (r.tool === 'one') return `${r.params.htf} = ${r.params.htfDigits['HTF'.indexOf(r.params.htf)]} · ${plural(r.summary.count, 'pair')}`;
  return `Catch ${r.params.catch} · ${plural(r.summary.lines, 'line')}`;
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
    <Card title="History" subtitle="Every run is saved with its inputs and results.">
      <Status kind="error">{error}</Status>
      {runs && runs.length === 0 && <p className="empty">No runs yet. Results from Generate show up here.</p>}
      {runs && runs.length > 0 && (
        <ul className="history">
          {runs.map((r) => (
            <li key={r.id}>
              <div className="history-main">
                <span className="history-tool">{TOOL_LABEL[r.tool]}</span>
                <span className="history-desc">{describe(r)}</span>
                <span className="hint">
                  {formatDate(r.created_at)} · {r.dataset_name}
                  {r.dataset_id === null && ' (deleted)'}
                </span>
              </div>
              <div className="history-actions">
                {r.tool === 'main' ? (
                  <>
                    {MATCH_LEVELS.map((l) => (
                      <button key={l} type="button" className="btn btn-quiet" title={`${r.params.prefix}_Match_${l}.csv`} onClick={() => downloadUrl(urls.run(r.id, l))}>
                        M{l}
                      </button>
                    ))}
                    <button type="button" className="btn btn-quiet" onClick={() => downloadUrl(urls.zip(r.id))}>
                      .zip
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-quiet"
                    disabled={r.tool === 'find' && r.dataset_id === null}
                    title={r.tool === 'find' && r.dataset_id === null ? 'The data file was deleted' : undefined}
                    onClick={() => downloadUrl(urls.run(r.id))}
                  >
                    Download
                  </button>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadInputs(r)}>
                  Load inputs
                </button>
                <button type="button" className="btn btn-danger" aria-label="Delete run" onClick={() => remove(r.id)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
