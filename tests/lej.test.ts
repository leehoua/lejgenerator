// Compares the shared logic with outputs of the original Python code on the same random data.
import { describe, expect, it } from 'vitest';
import ref from './fixtures/python-reference.json';
import {
  deleteDuplicates,
  findCatch,
  generateMatches,
  generateOneXuj,
  lavXuj,
  lavXujLineCount,
  readLines,
  toPairsCsv,
  txisLej,
  type HTF,
} from '../shared/lej';

const lines = readLines(ref.data);
const join = (g: Iterable<string>) => [...g].join('');

describe('logic matches the Python version', () => {
  it.each(ref.main.map((c, i) => [i, c] as const))('Lej Generator case %i', (_, c) => {
    const r = generateMatches(lines, { lej: c.lej, catches: c.catches, htf: c.htf as HTF });
    expect([r[2], r[3], r[4], r[5]].map(toPairsCsv)).toEqual(c.csv);
  });
  it.each(ref.one.map((c) => [c.htf, c] as const))('Khiav 1 Lav Xuj %s', (_, c) => {
    expect(toPairsCsv(generateOneXuj(lines, c.lej, c.catch, c.htf as HTF))).toBe(c.csv);
  });
  it.each(ref.find.map((c) => [c.catch, c] as const))('Find Catch %i', (_, c) => {
    expect(join(findCatch(lines, c.lej, c.catch))).toBe(c.out);
  });
  it.each(ref.pairs.map((c) => [c.start, c.end, c] as const))('Lav-Xuj %i..%i', (s, e, c) => {
    expect(join([...lavXuj(s, e)].map((l) => l + '\n'))).toBe(c.out);
    expect(lavXujLineCount(s, e)).toBe(c.out.split('\n').length - 1);
  });
  it.each(ref.txis.map((c) => [c.h, c] as const))('Txis Lej %s', (_, c) => {
    expect(txisLej(c.h, c.t, c.f)).toBe(c.out);
  });
  it.each(ref.dd.map((c, i) => [i, c] as const))('Delete Duplicates %i', (_, c) => {
    expect(deleteDuplicates(c.keep, c.remove)).toBe(c.out);
  });
});
