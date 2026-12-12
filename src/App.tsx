import { useState, type ReactNode } from 'react';
import { DatasetsProvider, useDatasets } from './datasets';
import { OutsProvider, useOuts } from './outs';
import { LejGenerator } from './components/LejGenerator';
import { DeleteDuplicates, FindCatch, GenerateLavXuj, TxisLej } from './components/Tools';
import { DataFiles, History } from './components/Records';
import { PreviousOuts } from './components/PreviousOuts';
import { Settings } from './components/Settings';
import { DataFileBar } from './components/ui';
import type { Prefill } from './prefill';

type PageId = 'settings' | 'main' | 'find' | 'outs' | 'data' | 'history' | 'lavxuj' | 'txis' | 'dedupe';

const NAV: { group: string; items: { id: PageId; label: string }[] }[] = [
  {
    group: 'Generate',
    items: [
      { id: 'main', label: 'Lej Generator' },
      { id: 'find', label: 'Find Catch' },
    ],
  },
  {
    group: 'Saved data',
    items: [
      { id: 'outs', label: 'Previous outs' },
      { id: 'data', label: 'Data files' },
      { id: 'history', label: 'History' },
    ],
  },
  {
    group: 'Tools',
    items: [
      { id: 'lavxuj', label: 'Generate Lav-Xuj' },
      { id: 'txis', label: 'Txis Lej' },
      { id: 'dedupe', label: 'Delete Duplicates' },
    ],
  },
  {
    group: 'App',
    items: [{ id: 'settings', label: 'Settings' }],
  },
];

/** Pages that read the chosen data file show the picker above them. */
const USES_DATA_FILE: PageId[] = ['main', 'find'];

function Shell() {
  const [page, setPage] = useState<PageId>('main');
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const { outs } = useOuts();
  const { datasets } = useDatasets();
  const bumpHistory = () => setHistoryVersion((v) => v + 1);

  const counts: Partial<Record<PageId, number>> = { outs: outs.length, data: datasets.length };

  const pages: Record<PageId, ReactNode> = {
    main: <LejGenerator prefill={prefill} onRun={bumpHistory} />,
    find: <FindCatch prefill={prefill} onRun={bumpHistory} />,
    outs: <PreviousOuts />,
    data: <DataFiles />,
    history: (
      <History
        version={historyVersion}
        onLoad={(p) => {
          setPrefill({ ...p, key: Date.now() } as Prefill);
          if (p.tool !== 'one') setPage(p.tool);
        }}
      />
    ),
    lavxuj: <GenerateLavXuj />,
    txis: <TxisLej />,
    dedupe: <DeleteDuplicates />,
    settings: <Settings />,
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            Lej
          </span>
          <span>Generator</span>
        </div>
        <nav aria-label="Pages">
          {NAV.map((g) => (
            <div className="nav-group" key={g.group}>
              <p className="nav-title">{g.group}</p>
              {g.items.map((it) => (
                <button key={it.id} type="button" className={`nav-item ${page === it.id ? 'active' : ''}`} aria-current={page === it.id ? 'page' : undefined} onClick={() => setPage(it.id)}>
                  <span>{it.label}</span>
                  {counts[it.id] ? <span className="nav-count">{counts[it.id]}</span> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="main">
        {USES_DATA_FILE.includes(page) && <DataFileBar />}
        {/* Every page stays mounted so inputs survive switching pages. */}
        {(Object.keys(pages) as PageId[]).map((id) => (
          <div key={id} hidden={page !== id}>
            {pages[id]}
          </div>
        ))}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <DatasetsProvider>
      <OutsProvider>
        <Shell />
      </OutsProvider>
    </DatasetsProvider>
  );
}
