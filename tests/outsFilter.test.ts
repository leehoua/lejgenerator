// Sorting and date filtering of previous outs (Previous outs page and the choose-out window).
import { describe, expect, it } from 'vitest';
import { applyOutsFilter, DEFAULT_OUTS_FILTER, type OutsFilter } from '../src/outsFilter';

// As the server returns them: newest first.
const outs = ['2026-03-05', '2026-03-01', '2026-02-20', '2026-02-20', '2026-01-15'].map((d, i) => ({ id: i + 1, draw_date: d }));
const dates = (f: Partial<OutsFilter>) => applyOutsFilter(outs, { ...DEFAULT_OUTS_FILTER, ...f }).shown.map((o) => o.draw_date);

describe('previous outs sort and date filter', () => {
  it('shows everything newest first by default', () => {
    expect(dates({})).toEqual(['2026-03-05', '2026-03-01', '2026-02-20', '2026-02-20', '2026-01-15']);
  });
  it('sorts oldest first', () => {
    expect(dates({ order: 'oldest' })).toEqual(['2026-01-15', '2026-02-20', '2026-02-20', '2026-03-01', '2026-03-05']);
  });
  it('shows one date, typed either way', () => {
    expect(dates({ mode: 'day', day: '02/20/2026' })).toEqual(['2026-02-20', '2026-02-20']);
    expect(dates({ mode: 'day', day: '03012026' })).toEqual(['2026-03-01']);
    expect(dates({ mode: 'day', day: '04/01/2026' })).toEqual([]);
  });
  it('shows a range, including both ends, with either end optional', () => {
    expect(dates({ mode: 'range', from: '02/20/2026', to: '03/01/2026' })).toEqual(['2026-03-01', '2026-02-20', '2026-02-20']);
    expect(dates({ mode: 'range', from: '03/01/2026' })).toEqual(['2026-03-05', '2026-03-01']);
    expect(dates({ mode: 'range', to: '02/01/2026', order: 'oldest' })).toEqual(['2026-01-15']);
  });
  it('explains an unusable date instead of hiding everything', () => {
    const bad = applyOutsFilter(outs, { ...DEFAULT_OUTS_FILTER, mode: 'range', from: '03/05/2026', to: '01/01/2026' });
    expect(bad.error).toMatch(/after the To date/);
    expect(bad.shown.length).toBe(5);
    expect(applyOutsFilter(outs, { ...DEFAULT_OUTS_FILTER, mode: 'day', day: '13/45/2026' }).error).toMatch(/MM\/DD\/YYYY/);
  });
});
