// Session files (a normal user's own upload) are worked out in the browser. Check that gives
// exactly the same files as the original Python app, and as the server.
import { describe, expect, it } from 'vitest';
import ref from './fixtures/python-reference.json';
import { findCatchParts, lavXujParts, mainCsv, textLines } from '../src/localRun';
import type { HTF } from '../shared/lej';

// A BOM and Windows line endings, as a file saved on Windows might have.
const lines = textLines('﻿' + ref.data.replace(/\n/g, '\r\n'));

describe('session files, worked out in the browser', () => {
  it('reads lines like the server does', () => {
    expect(lines).toEqual(ref.data.split('\n').filter((l) => l !== ''));
    expect(textLines('BCD\r\n\r\nEFG')).toEqual(['BCD', 'EFG']);
  });

  it.each(ref.main.map((c, i) => [i, c] as const))('Lej Generator case %i', (_, c) => {
    const r = mainCsv(lines, { lej: c.lej, catches: c.catches, htf: c.htf as HTF });
    expect([2, 3, 4, 5].map((l) => r.csv[l])).toEqual(c.csv);
    expect([2, 3, 4, 5].map((l) => r.counts[l])).toEqual(c.csv.map((t) => t.split('\n').length - 2));
  });

  it.each(ref.find.map((c) => [c.catch, c] as const))('Find Catch %i', (_, c) => {
    expect(findCatchParts(lines, c.lej, c.catch).join('')).toBe(c.out);
  });

  it.each(ref.pairs.map((c) => [c.start, c.end, c] as const))('Lav-Xuj download only %i..%i', (start, end, c) => {
    expect(lavXujParts(start, end).join('')).toBe(c.out);
  });

  it('splits a long Find Catch result into pieces of about 1 MB', () => {
    const many = Array.from({ length: 200_000 }, () => 'BCDEFG');
    const parts = findCatchParts(many, ref.find[0].lej, 4);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('').split('\n').length - 1).toBe(many.length);
  });
});
