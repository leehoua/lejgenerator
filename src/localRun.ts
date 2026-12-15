// Runs for a data file that lives only in this browser (a normal user's own upload).
// The same calculations as the server, so results match whichever file is used.
import { findCatch, generateMatches, matchLevels, toPairsCsv, type MainInput } from '../shared/lej';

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
  const parts: string[] = [];
  let buf = '';
  for (const s of findCatch(lines, lej, catchValue)) {
    buf += s;
    if (buf.length >= 1 << 20) {
      parts.push(buf);
      buf = '';
    }
  }
  if (buf) parts.push(buf);
  return parts;
}
