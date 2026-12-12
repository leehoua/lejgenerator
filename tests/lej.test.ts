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
  matchLevels,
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

// The original always ran 5 rows. With other row counts the same rule applies:
// Match_L needs rows 2 … L+1, so rows added on top never change the lower levels.
describe('choosing how many rows to run', () => {
  const c = ref.main[1];
  const htf = c.htf as HTF;
  it.each([2, 3, 4])('%i rows give the same Match files as the bottom rows of a 5-row run', (rows) => {
    const r = generateMatches(lines, { lej: c.lej.slice(5 - rows), catches: c.catches.slice(5 - rows), htf });
    expect(Object.keys(r).map(Number)).toEqual(matchLevels(rows));
    expect(matchLevels(rows).map((l) => toPairsCsv(r[l]))).toEqual(c.csv.slice(0, rows - 1));
  });
  it('more rows keep Match 2–5 and add Match 6 and up, each a subset of the one below', () => {
    const extraLej = ['0123456789'.repeat(2), '9876543210'.repeat(2), '5'.repeat(20), '1'.repeat(20), '2'.repeat(20)];
    const extraHtf = ['000', '111', '222', '333', '444'];
    const r = generateMatches(lines, { lej: [...extraLej, ...c.lej], catches: [...extraHtf, ...c.catches], htf });
    expect(Object.keys(r).map(Number)).toEqual(matchLevels(10));
    expect([2, 3, 4, 5].map((l) => toPairsCsv(r[l]))).toEqual(c.csv);
    for (let l = 3; l <= 10; l++) expect(r[l].every((x) => r[l - 1].includes(x))).toBe(true);
  });
});
