// Previous outs (each draw's 20 digits and date), shared by every screen that can use them.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Out } from './api';

interface OutsState {
  /** Newest draw first. */
  outs: Out[];
  refresh: () => Promise<void>;
}

const Ctx = createContext<OutsState | null>(null);

export function OutsProvider({ children }: { children: ReactNode }) {
  const [outs, setOuts] = useState<Out[]>([]);
  const refresh = useCallback(async () => {
    try {
      setOuts(await api.outs());
    } catch {
      // The data file bar already reports when the server can't be reached.
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return <Ctx.Provider value={{ outs, refresh }}>{children}</Ctx.Provider>;
}

export function useOuts() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useOuts must be used inside OutsProvider');
  return v;
}
