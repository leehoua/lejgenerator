// Background worker for session-only data files, so a large file doesn't freeze the page.
// The file is read here, in the browser; it is never sent to the server.
import { validateLavXuj, type MainInput } from '../shared/lej';
import { findCatchParts, lavXujParts, mainCsv, textLines } from './localRun';

export type WorkerRequest =
  | { type: 'count'; file: File }
  | { type: 'main'; file: File; input: MainInput }
  | { type: 'find'; file: File; lej: string; catchValue: number }
  | { type: 'lavxuj'; start: number; end: number };

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.type === 'lavxuj') {
      // Made from scratch here, so nothing is downloaded from the server.
      const invalid = validateLavXuj(msg.start, msg.end);
      if (invalid) throw new Error(invalid);
      const parts = lavXujParts(msg.start, msg.end, (progress) => self.postMessage({ progress }));
      self.postMessage({ file: new Blob(parts, { type: 'text/plain' }) });
      return;
    }
    const lines = textLines(await msg.file.text());
    if (msg.type === 'count') {
      self.postMessage({ lines: lines.length });
    } else if (msg.type === 'main') {
      const { counts, csv } = mainCsv(lines, msg.input);
      const files = Object.fromEntries(Object.entries(csv).map(([l, text]) => [l, new Blob([text], { type: 'text/csv' })]));
      self.postMessage({ counts, files });
    } else {
      self.postMessage({ lines: lines.length, file: new Blob(findCatchParts(lines, msg.lej, msg.catchValue), { type: 'text/plain' }) });
    }
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
