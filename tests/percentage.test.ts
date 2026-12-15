// Generate Percentage, compared with the original Python generatePercentage output.
import { describe, expect, it } from 'vitest';
import ref from './fixtures/percentage-reference.json';
import { generatePercentage, pyRound2 } from '../shared/lej';

describe('Generate Percentage matches the Python version', () => {
  it.each(ref.cases.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    expect(generatePercentage(c.text, c.lej).text).toBe(c.out);
  });

  it('rounds exact ties like Python (to the even digit)', () => {
    for (const t of ref.ties) expect(pyRound2((t.count / t.total) * 100)).toBe(t.py);
    expect(pyRound2(3.125)).toBe('3.12');
    expect(pyRound2(9.375)).toBe('9.38');
    expect(pyRound2(50)).toBe('50.0');
    expect(pyRound2(100 / 3)).toBe('33.33');
  });

  it('lists digits most common first, skipping lines of 2 characters or fewer', () => {
    const lej = '01234567890123456789'; // B=0, C=1, D=2, …
    const r = generatePercentage('CCC\nCCC\nDDD\nBC\n\nccc\r\n', lej); // CCC = 3, DDD = 6
    expect(r.lines).toBe(4);
    expect(r.rows.slice(0, 2)).toEqual([
      { digit: 3, count: 3, percent: '75.0' },
      { digit: 6, count: 1, percent: '25.0' },
    ]);
    expect(r.rows.slice(2).map((x) => x.digit)).toEqual([0, 1, 2, 4, 5, 7, 8, 9]);
  });

  it('reports a letter outside B–U', () => {
    expect(() => generatePercentage('ABC', '0'.repeat(20))).toThrow(/outside B–U/);
  });
});
