import { useEffect } from 'react';
import type { FindParams, MainParams, OneParams } from './api';

interface ParamsByTool {
  main: MainParams;
  one: OneParams;
  find: FindParams;
}

/** Inputs loaded from History into a tool's form. `key` changes on every load. */
export type Prefill = { [T in keyof ParamsByTool]: { tool: T; params: ParamsByTool[T]; key: number } }[keyof ParamsByTool];

/** Run `apply` when History loads inputs for this tool. */
export function usePrefill<T extends keyof ParamsByTool>(prefill: Prefill | null, tool: T, apply: (params: ParamsByTool[T]) => void) {
  useEffect(() => {
    if (prefill?.tool === tool) apply(prefill.params as ParamsByTool[T]);
    // Only react to a new load, not to apply() changing identity.
  }, [prefill?.key]); // eslint-disable-line react-hooks/exhaustive-deps
}
