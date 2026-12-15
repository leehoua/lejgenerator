// Data files, shared by every tool. The chosen file stays selected across tabs.
//
// Admins upload to the server, where the file is saved for everyone. A normal user's
// upload is a "session file": it stays in this browser tab's memory, is never sent to the
// server, and is gone after logging out, reloading or closing the tab.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Dataset } from './api';
import { useAuth } from './auth';
import { countLocalLines } from './localRunner';

interface DatasetsState {
  /** Session files first, then the saved ones. */
  datasets: Dataset[];
  selectedId: number | null;
  select: (id: number | null) => void;
  refresh: () => Promise<void>;
  upload: (file: File, onProgress?: (done: number) => void) => Promise<Dataset>;
  /** The browser file behind a session file (ids below 0), or undefined for a saved one. */
  sessionFile: (id: number | null) => File | undefined;
  removeSessionFile: (id: number) => void;
  loadError: string;
}

const Ctx = createContext<DatasetsState | null>(null);

export function DatasetsProvider({ children }: { children: ReactNode }) {
  const isAdmin = useAuth().user?.role === 'admin';
  const [saved, setSaved] = useState<Dataset[]>([]);
  const [session, setSession] = useState<{ ds: Dataset; file: File }[]>([]);
  const [selectedId, select] = useState<number | null>(null);
  const [loadError, setLoadError] = useState('');
  const nextSessionId = useRef(-1);

  const datasets = [...session.map((s) => s.ds), ...saved];

  const refresh = useCallback(async () => {
    try {
      const list = await api.datasets();
      setSaved(list);
      setLoadError('');
      // Keep the selection valid: fall back to the newest file. Session files (id < 0) stay.
      select((cur) => (cur !== null && (cur < 0 || list.some((d) => d.id === cur)) ? cur : (list[0]?.id ?? null)));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const upload = useCallback(
    async (file: File, onProgress?: (done: number) => void) => {
      // No two data files with the same name (the server checks saved files too).
      if (datasets.some((d) => d.name.toLowerCase() === file.name.trim().toLowerCase())) {
        throw new Error(
          isAdmin
            ? `A data file named "${file.name}" already exists. Rename the file, or delete the old one in Data files first.`
            : `A data file named "${file.name}" is already in the list. Rename the file and try again.`,
        );
      }
      if (isAdmin) {
        const ds = await api.uploadDataset(file, onProgress);
        await refresh();
        select(ds.id);
        return ds;
      }
      onProgress?.(0);
      const lines = await countLocalLines(file);
      if (lines === 0) throw new Error('That file is empty.');
      onProgress?.(1);
      const ds: Dataset = { id: nextSessionId.current--, name: file.name, source: 'session', line_count: lines, created_at: new Date().toISOString() };
      setSession((prev) => [{ ds, file }, ...prev]);
      select(ds.id);
      return ds;
    },
    [refresh, datasets, isAdmin],
  );

  const sessionFile = (id: number | null) => session.find((s) => s.ds.id === id)?.file;

  const removeSessionFile = (id: number) => {
    setSession((prev) => prev.filter((s) => s.ds.id !== id));
    select((cur) => (cur === id ? (saved[0]?.id ?? null) : cur));
  };

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <Ctx.Provider value={{ datasets, selectedId, select, refresh, upload, sessionFile, removeSessionFile, loadError }}>
      {children}
    </Ctx.Provider>
  );
}

export function useDatasets() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDatasets must be used inside DatasetsProvider');
  return v;
}
