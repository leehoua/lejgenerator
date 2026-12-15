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
  formatDateTyping,
  parseDate,
  parseOutsText,
  validateLavXuj,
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

describe('dates typed as 8 digits', () => {
  it('formats while typing', () => {
    expect(['0', '05', '051', '0516', '05162', '051620', '05162026', '051620261'].map(formatDateTyping)).toEqual([
      '0', '05', '05/1', '05/16', '05/16/2', '05/16/20', '05/16/2026', '05/16/2026',
    ]);
    expect(formatDateTyping('5/16/2026')).toBe('5/16/2026'); // own slashes are left alone
    // typing one key at a time on top of the slashes it already added
    let v = '';
    for (const ch of '05162026') v = formatDateTyping(v + ch);
    expect(v).toBe('05/16/2026');
    expect(formatDateTyping('05/16/')).toBe('05/16'); // backspacing past a slash
  });
  it('parses MMDDYYYY and rejects impossible dates', () => {
    expect(parseDate('05162026')).toBe('2026-05-16');
    expect(parseDate('02302026')).toBeNull();
    expect(parseDate('5/6/2026')).toBe('2026-05-06');
  });
  it('accepts 8-digit dates when pasting many rows', () => {
    const r = parseOutsText('12345678912345678900 05162026\n05172026\t98765432109876543210\n1234567891 2345678900, 05/18/2026');
    expect(r.errors).toEqual([]);
    expect(r.outs).toEqual([
      { lej: '12345678912345678900', date: '2026-05-16' },
      { lej: '98765432109876543210', date: '2026-05-17' },
      { lej: '12345678912345678900', date: '2026-05-18' },
    ]);
  });

  it('caps Generate Lav-Xuj at an end length of 15', () => {
    expect(validateLavXuj(1, 15)).toBeNull();
    expect(validateLavXuj(15, 15)).toBeNull();
    expect(validateLavXuj(1, 16)).toMatch(/15 at most/);
    expect(validateLavXuj('3', '99')).toMatch(/15 at most/);
    expect(validateLavXuj(5, 4)).toMatch(/start ≤ end/);
  });

  it('accepts an equals sign between the numbers and the date, same as a space', () => {
    const spaced = parseOutsText('12345678912345678900 02/22/2026');
    const r = parseOutsText('12345678912345678900=02/22/2026\n12345678912345678900 = 02/23/2026\n02/24/2026=1234567891 2345678900\n12345678912345678900=02252026');
    expect(r.errors).toEqual([]);
    expect(r.outs[0]).toEqual(spaced.outs[0]);
    expect(r.outs.map((o) => o.date)).toEqual(['2026-02-22', '2026-02-23', '2026-02-24', '2026-02-25']);
    expect(r.outs.every((o) => o.lej === '12345678912345678900')).toBe(true);
    // Still checked: 19 digits is refused
    expect(parseOutsText('1234567891234567890=02/22/2026').errors[0]).toMatch(/needs exactly 20 digits \(found 19\)/);
  });
});
