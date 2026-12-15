import fs from 'node:fs';

/**
 * Read a text file line by line, synchronously and in chunks, so a large upload can be
 * stored inside one SQLite transaction without loading the whole file into memory.
 * Handles Windows line endings and a UTF-8 BOM, and skips blank lines.
 */
export function* readFileLines(file: string): Generator<string> {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  const decoder = new TextDecoder('utf-8');
  let rest = '';
  let first = true;
  try {
    let n: number;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      let text = rest + decoder.decode(buf.subarray(0, n), { stream: true });
      if (first) {
        text = text.replace(/^﻿/, '');
        first = false;
      }
      const parts = text.split('\n');
      rest = parts.pop()!;
      for (const p of parts) {
        const line = p.endsWith('\r') ? p.slice(0, -1) : p;
        if (line !== '') yield line;
      }
    }
    rest += decoder.decode();
    const last = rest.endsWith('\r') ? rest.slice(0, -1) : rest;
    if (last !== '') yield last;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The lines in one uploaded piece of a file. Pieces always end on a whole line, so a
 * character is never split between two pieces. Same rules as readFileLines.
 */
export function bufferLines(buf: Buffer): string[] {
  return buf
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split('\n')
    .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
    .filter((l) => l !== '');
}
