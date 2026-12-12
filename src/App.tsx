import { useState, type ReactNode } from 'react';
import { DatasetsProvider } from './datasets';
import { LejGenerator } from './components/LejGenerator';
import { DeleteDuplicates, FindCatch, GenerateLavXuj, OneXuj, TxisLej } from './components/Tools';
import { DataFiles, History } from './components/Records';
import type { Prefill } from './prefill';

type TabId = 'main' | 'find' | 'one' | 'lavxuj' | 'txis' | 'dedupe' | 'data' | 'history';

const TOOL_TABS: { id: TabId; label: string }[] = [
  { id: 'main', label: 'Lej Generator' },
  { id: 'find', label: 'Find Catch' },
  { id: 'one', label: 'Khiav 1 Lav Xuj' },
  { id: 'lavxuj', label: 'Generate Lav-Xuj' },
  { id: 'txis', label: 'Txis Lej' },
  { id: 'dedupe', label: 'Delete Duplicates' },
];
const RECORD_TABS: { id: TabId; label: string }[] = [
  { id: 'data', label: 'Data files' },
  { id: 'history', label: 'History' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('main');
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const bumpHistory = () => setHistoryVersion((v) => v + 1);

  const panels: Record<TabId, ReactNode> = {
    main: <LejGenerator prefill={prefill} onRun={bumpHistory} />,
    find: <FindCatch prefill={prefill} onRun={bumpHistory} />,
    one: <OneXuj prefill={prefill} onRun={bumpHistory} />,
    lavxuj: <GenerateLavXuj />,
    txis: <TxisLej />,
    dedupe: <DeleteDuplicates />,
    data: <DataFiles />,
    history: (
      <History
        version={historyVersion}
        onLoad={(p) => {
          setPrefill({ ...p, key: Date.now() } as Prefill);
          setTab(p.tool);
        }}
      />
    ),
  };

  const tabButton = (t: { id: TabId; label: string }) => (
    <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
      {t.label}
    </button>
  );

  return (
    <DatasetsProvider>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden>
              L
            </span>
            <span>Lej Generator</span>
          </div>
          <nav className="tabs" role="tablist" aria-label="Tools">
            {TOOL_TABS.map(tabButton)}
            <span className="tab-sep" aria-hidden />
            {RECORD_TABS.map(tabButton)}
          </nav>
        </header>
        <main>
          {/* Every tool stays mounted so inputs survive switching tabs, like the separate windows did. */}
          {(Object.keys(panels) as TabId[]).map((id) => (
            <div key={id} role="tabpanel" hidden={tab !== id}>
              {panels[id]}
            </div>
          ))}
        </main>
      </div>
    </DatasetsProvider>
  );
}
