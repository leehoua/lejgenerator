// Saved data files, shared by every tool. The chosen file stays selected across tabs.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Dataset } from './api';

interface DatasetsState {
  datasets: Dataset[];
  selectedId: number | null;
  select: (id: number | null) => void;
  refresh: () => Promise<void>;
  upload: (file: File, onProgress?: (done: number) => void) => Promise<Dataset>;
  loadError: string;
}

const Ctx = createContext<DatasetsState | null>(null);

export function DatasetsProvider({ children }: { children: ReactNode }) {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedId, select] = useState<number | null>(null);
  const [loadError, setLoadError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const list = await api.datasets();
      setDatasets(list);
      setLoadError('');
      // Keep the selection valid: fall back to the newest file.
      select((cur) => (cur !== null && list.some((d) => d.id === cur) ? cur : (list[0]?.id ?? null)));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const upload = useCallback(
    async (file: File, onProgress?: (done: number) => void) => {
      // Same rule the server enforces: no two data files with the same name.
      if (datasets.some((d) => d.name.toLowerCase() === file.name.trim().toLowerCase())) {
        throw new Error(`A data file named "${file.name}" already exists. Rename the file, or delete the old one in Data files first.`);
      }
      const ds = await api.uploadDataset(file, onProgress);
      await refresh();
      select(ds.id);
      return ds;
    },
    [refresh, datasets],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  return <Ctx.Provider value={{ datasets, selectedId, select, refresh, upload, loadError }}>{children}</Ctx.Provider>;
}

export function useDatasets() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDatasets must be used inside DatasetsProvider');
  return v;
}
