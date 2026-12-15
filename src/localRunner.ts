// Starts the background worker for a session-only data file and waits for its answer.
import type { MainInput } from '../shared/lej';
import type { WorkerRequest } from './localRun.worker';

function ask<T>(msg: WorkerRequest): Promise<T> {
  const worker = new Worker(new URL('./localRun.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = (e) => {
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

/** Save a file made in the browser. Call it from a click, so the browser allows the download. */
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
