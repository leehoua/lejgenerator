// Sort and date-filter controls for previous outs.
import { formatDateTyping } from '../../shared/lej';
import { plural } from '../api';
import { DEFAULT_OUTS_FILTER, isFiltering, type OutsDateMode, type OutsFilter, type OutsOrder } from '../outsFilter';

export function OutsFilterBar({
  value,
  onChange,
  shown,
  total,
  error,
}: {
  value: OutsFilter;
  onChange: (f: OutsFilter) => void;
  shown: number;
  total: number;
  error: string;
}) {
  const set = (patch: Partial<OutsFilter>) => onChange({ ...value, ...patch });
  const dateBox = (key: 'day' | 'from' | 'to', label: string) => (
    <label className="filter-field">
      <span>{label}</span>
      <input
        className="text filter-date"
        aria-label={label}
        value={value[key]}
        onChange={(e) => set({ [key]: formatDateTyping(e.target.value) })}
        placeholder="MM/DD/YYYY"
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={error ? true : undefined}
      />
    </label>
  );

  return (
    <div className="filter-bar" role="group" aria-label="Sort and filter previous outs">
      <label className="filter-field">
        <span>Sort</span>
        <select aria-label="Sort" value={value.order} onChange={(e) => set({ order: e.target.value as OutsOrder })}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </label>
      <label className="filter-field">
        <span>Dates</span>
        <select aria-label="Dates" value={value.mode} onChange={(e) => set({ mode: e.target.value as OutsDateMode })}>
          <option value="all">All dates</option>
          <option value="day">One date</option>
          <option value="range">Date range</option>
        </select>
      </label>
      {value.mode === 'day' && dateBox('day', 'Date')}
      {value.mode === 'range' && (
        <>
          {dateBox('from', 'From')}
          {dateBox('to', 'To')}
        </>
      )}
      <div className="filter-summary">
        <span className={error ? 'filter-error' : 'hint'} aria-live="polite">
          {error || (total === 0 ? '' : shown === total ? `${plural(total, 'out')}` : `Showing ${shown} of ${total}`)}
        </span>
        {(isFiltering(value) || value.mode !== 'all') && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...DEFAULT_OUTS_FILTER, order: value.order })}>
            Show all dates
          </button>
        )}
      </div>
    </div>
  );
}
