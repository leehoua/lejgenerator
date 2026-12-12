// Sorting and date filtering for previous outs, shared by the Previous outs page and the
// "Choose previous out" window. Pure functions, so they can be unit-tested.
import { parseDate } from '../shared/lej';

export type OutsOrder = 'newest' | 'oldest';
export type OutsDateMode = 'all' | 'day' | 'range';

export interface OutsFilter {
  order: OutsOrder;
  mode: OutsDateMode;
  /** Typed dates (MM/DD/YYYY or 8 digits). */
  day: string;
  from: string;
  to: string;
}

export const DEFAULT_OUTS_FILTER: OutsFilter = { order: 'newest', mode: 'all', day: '', from: '', to: '' };

/** Anything with a YYYY-MM-DD draw date. */
interface Dated {
  draw_date: string;
}

/**
 * Apply the filter to outs that arrive newest first. Returns the outs to show and, if a
 * typed date can't be used, a message saying why (the date filter is then not applied).
 */
export function applyOutsFilter<T extends Dated>(outs: T[], f: OutsFilter): { shown: T[]; error: string } {
  let shown = outs;
  let error = '';

  if (f.mode === 'day' && f.day.trim()) {
    const day = parseDate(f.day);
    if (day) shown = shown.filter((o) => o.draw_date === day);
    else error = 'Enter the date as MM/DD/YYYY.';
  } else if (f.mode === 'range' && (f.from.trim() || f.to.trim())) {
    const from = f.from.trim() ? parseDate(f.from) : '0000-00-00';
    const to = f.to.trim() ? parseDate(f.to) : '9999-99-99';
    if (!from || !to) error = 'Enter dates as MM/DD/YYYY.';
    else if (from > to) error = 'The From date is after the To date.';
    else shown = shown.filter((o) => o.draw_date >= from && o.draw_date <= to);
  }

  // Outs come from the server newest first; reverse a copy for oldest first.
  if (f.order === 'oldest') shown = [...shown].reverse();
  return { shown, error };
}

/** True when the filter hides anything (used to offer a "Show all" reset). */
export const isFiltering = (f: OutsFilter) =>
  (f.mode === 'day' && f.day.trim() !== '') || (f.mode === 'range' && (f.from.trim() !== '' || f.to.trim() !== ''));
