import { useState, type ReactNode } from 'react';
import { AuthProvider, useAuth } from './auth';
import { DatasetsProvider, useDatasets } from './datasets';
import { OutsProvider, useOuts } from './outs';
import { LejGenerator } from './components/LejGenerator';
import { DeleteDuplicates, FindCatch, GenerateLavXuj, GeneratePercentage, TxisLej } from './components/Tools';
import { DataFiles, History } from './components/Records';
import { PreviousOuts } from './components/PreviousOuts';
import { Settings } from './components/Settings';
import { Users } from './components/Users';
import { Login } from './components/Login';
import { DataFileBar } from './components/ui';
import type { Prefill } from './prefill';

type PageId = 'settings' | 'users' | 'main' | 'find' | 'outs' | 'data' | 'history' | 'lavxuj' | 'txis' | 'dedupe' | 'percent';

/** `admin: true` pages are hidden from normal users (the server refuses them too). */
const NAV: { group: string; items: { id: PageId; label: string; admin?: boolean }[] }[] = [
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
      { id: 'outs', label: 'Previous outs', admin: true },
      { id: 'data', label: 'Data files', admin: true },
      { id: 'history', label: 'History' },
    ],
  },
  {
    group: 'Tools',
    items: [
      { id: 'lavxuj', label: 'Generate Lav-Xuj', admin: true },
      { id: 'txis', label: 'Txis Lej' },
      { id: 'dedupe', label: 'Delete Duplicates' },
      { id: 'percent', label: 'Generate Percentage' },
    ],
  },
  {
    group: 'App',
    items: [
      { id: 'users', label: 'Users', admin: true },
      { id: 'settings', label: 'Settings' },
    ],
  },
];

/** Pages that read the chosen data file show the picker above them. */
const USES_DATA_FILE: PageId[] = ['main', 'find'];

function Shell() {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [page, setPage] = useState<PageId>('main');
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const { outs } = useOuts();
  const { datasets } = useDatasets();
  const bumpHistory = () => setHistoryVersion((v) => v + 1);

  const counts: Partial<Record<PageId, number>> = { outs: outs.length, data: datasets.length };
  const nav = NAV.map((g) => ({ ...g, items: g.items.filter((it) => isAdmin || !it.admin) })).filter((g) => g.items.length);
  const allowed = new Set(nav.flatMap((g) => g.items.map((it) => it.id)));

  const pages: Partial<Record<PageId, ReactNode>> = {
    main: <LejGenerator prefill={prefill} onRun={bumpHistory} />,
    find: <FindCatch prefill={prefill} onRun={bumpHistory} />,
    history: (
      <History
        version={historyVersion}
        onLoad={(p) => {
          setPrefill({ ...p, key: Date.now() } as Prefill);
          if (p.tool !== 'one') setPage(p.tool);
        }}
      />
    ),
    txis: <TxisLej />,
    dedupe: <DeleteDuplicates />,
    percent: <GeneratePercentage />,
    settings: <Settings />,
    ...(isAdmin ? { outs: <PreviousOuts />, data: <DataFiles />, lavxuj: <GenerateLavXuj />, users: <Users /> } : {}),
  };
  const current = allowed.has(page) ? page : 'main';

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
          {nav.map((g) => (
            <div className="nav-group" key={g.group}>
              <p className="nav-title">{g.group}</p>
              {g.items.map((it) => (
                <button key={it.id} type="button" className={`nav-item ${current === it.id ? 'active' : ''}`} aria-current={current === it.id ? 'page' : undefined} onClick={() => setPage(it.id)}>
                  <span>{it.label}</span>
                  {counts[it.id] ? <span className="nav-count">{counts[it.id]}</span> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="account">
          <div className="account-who">
            <strong>{user?.username}</strong>
            <span className="hint">{isAdmin ? 'Admin' : 'User'}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>
      <main className="main">
        {user?.mustChangePassword && (
          <div className="banner" role="alert">
            <span>
              {user.username === 'adminuser'
                ? "You're using the default admin password. Anyone who knows it can log in as admin, so change it now."
                : 'Choose your own password. The one you have now was set for you, so someone else may know it.'}
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPage('settings')}>
              Change password
            </button>
          </div>
        )}
        {USES_DATA_FILE.includes(current) && <DataFileBar />}
        {/* Every page stays mounted so inputs survive switching pages. */}
        {(Object.keys(pages) as PageId[]).map((id) => (
          <div key={id} hidden={current !== id}>
            {pages[id]}
          </div>
        ))}
      </main>
    </div>
  );
}

function Gate() {
  const { user, checking } = useAuth();
  if (checking) return <div className="splash" aria-busy="true" />;
  if (!user) return <Login />;
  // key: a different person gets a fresh app (no inputs left over from the last one).
  return (
    <DatasetsProvider key={user.id}>
      <OutsProvider>
        <Shell />
      </OutsProvider>
    </DatasetsProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
