// Starts the background worker for a session-only data file and waits for its answer.
import type { MainInput } from '../shared/lej';
import type { WorkerRequest } from './localRun.worker';

function ask<T>(msg: WorkerRequest, onProgress?: (done: number) => void): Promise<T> {
  const worker = new Worker(new URL('./localRun.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = (e) => {
      if (typeof e.data?.progress === 'number') return onProgress?.(e.data.progress);
      worker.terminate();
      if (e.data?.error) reject(new Error(e.data.error));
      else resolve(e.data as T);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'The data file could not be read.'));
    };
    worker.postMessage(msg);
  });
}

export const countLocalLines = (file: File) => ask<{ lines: number }>({ type: 'count', file }).then((r) => r.lines);

export const runLocalMain = (file: File, input: MainInput) =>
  ask<{ counts: Record<number, number>; files: Record<number, Blob> }>({ type: 'main', file, input });

export const runLocalFind = (file: File, lej: string, catchValue: number) =>
  ask<{ lines: number; file: Blob }>({ type: 'find', file, lej, catchValue });

/** Generate Lav-Xuj's file in the browser, for "Download only". */
export const makeLavXujFile = (start: number, end: number, onProgress?: (done: number) => void) =>
  ask<{ file: Blob }>({ type: 'lavxuj', start, end }, onProgress).then((r) => r.file);
