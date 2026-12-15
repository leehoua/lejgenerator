// Runs for a data file that lives only in this browser (a normal user's own upload).
// The same calculations as the server, so results match whichever file is used.
import { findCatch, generateMatches, lavXuj, lavXujLineCount, matchLevels, toPairsCsv, type MainInput } from '../shared/lej';

/** A file's lines: UTF-8 BOM and Windows line endings handled, blank lines skipped (as on the server). */
export function textLines(text: string): string[] {
  return text
    .replace(/^﻿/, '')
    .split('\n')
    .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
    .filter((l) => l !== '');
}

/** Lej Generator: each Match level's .csv text and its pair count. */
export function mainCsv(lines: string[], input: MainInput) {
  const r = generateMatches(lines, input);
  const levels = matchLevels(input.lej.length);
  return {
    counts: Object.fromEntries(levels.map((l) => [l, r[l].length])) as Record<number, number>,
    csv: Object.fromEntries(levels.map((l) => [l, toPairsCsv(r[l])])) as Record<number, string>,
  };
}

/** Find Catch output, in pieces of about 1 MB so a huge result never has to be one string. */
export function findCatchParts(lines: string[], lej: string, catchValue: number): string[] {
  return joinInParts(findCatch(lines, lej, catchValue));
}

/** Generate Lav-Xuj's file (one combination per line), in pieces of about 1 MB. */
export function lavXujParts(start: number, end: number, onProgress?: (done: number) => void): string[] {
  const total = lavXujLineCount(start, end);
  let n = 0;
  return joinInParts(
    (function* () {
      for (const line of lavXuj(start, end)) {
        if (++n % 200_000 === 0) onProgress?.(n / total);
        yield line + '\n';
      }
    })(),
  );
}

function joinInParts(pieces: Iterable<string>): string[] {
  const parts: string[] = [];
  let buf = '';
  for (const s of pieces) {
    buf += s;
    if (buf.length >= 1 << 20) {
      parts.push(buf);
      buf = '';
    }
  }
  if (buf) parts.push(buf);
  return parts;
}
