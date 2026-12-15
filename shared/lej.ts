// Core logic ported from LejGenerator.py, generateIbXuj.py, addToFindCatch.py and PairsGenerator.py.
// Pure functions with no DOM or database code, shared by the server (heavy tools) and the
// browser (Txis Lej, Delete Duplicates, form validation).

/** The 20 letters that map, in order, to the 20 digits of a "lej" entry. */
export const LETTERS = 'BCDEFGHIJKLMNOPQRSTU';

export type DigitMap = Record<string, number>;
export type HTF = 'H' | 'T' | 'F';
export const HTF_INDEX: Record<HTF, number> = { H: 0, T: 1, F: 2 };
export const isHTF = (v: unknown): v is HTF => v === 'H' || v === 'T' || v === 'F';

/** Remove all spaces, like `.replace(' ', '')` in the Python code. */
export const stripSpaces = (s: string) => s.replace(/ /g, '');

/** Validate a 20-digit lej entry. Returns an error message, or null when valid. */
export function validateLej(raw: string): string | null {
  const s = stripSpaces(raw ?? '');
  if (s.length < 20) return 'is too short (needs 20 digits)';
  if (s.length > 20) return 'is too long (needs 20 digits)';
  if (!/^\d{20}$/.test(s)) return 'must contain only digits';
  return null;
}

/** Validate a 3-digit H/T/F catch entry. */
export function validateHTF(raw: string): string | null {
  return /^\d{3}$/.test(stripSpaces(raw ?? '')) ? null : 'must be exactly 3 digits (H, T, F)';
}

/** Map letters B..U to the 20 digits of an entry. */
export function buildDigitMap(lej: string): DigitMap {
  const digits = stripSpaces(lej);
  const map: DigitMap = {};
  for (let i = 0; i < LETTERS.length; i++) map[LETTERS[i]] = Number(digits[i]);
  return map;
}

/**
 * Sum the mapped digits of every letter in a line, mod 10.
 * Non-letters are ignored, as with `.isalpha()` in Python.
 */
export function lineTotal(line: string, map: DigitMap): number {
  let total = 0;
  for (const ch of line) {
    const up = ch.toUpperCase();
    if (/\p{L}/u.test(up)) {
      const v = map[up];
      if (v === undefined) throw new Error(`Letter "${ch}" in line "${line}" is outside B–U`);
      total += v;
    }
  }
  return total % 10;
}

/** Split text into lines (handles Windows line endings), dropping blank lines. */
export function readLines(text: string): string[] {
  return text.split(/\r?\n/).filter((l) => l !== '');
}

/** Equivalent of np.unique on a list of strings: deduplicate and sort. */
export function uniqueSorted(items: string[]): string[] {
  return [...new Set(items)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** pandas `df.to_csv(index=False)` with a single "Pairs" column. */
export function toPairsCsv(items: Iterable<string>): string {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  let out = 'Pairs\n';
  for (const v of items) out += esc(v) + '\n';
  return out;
}

/** The catch digit for each row under the chosen H/T/F column. */
export function catchValues(catches: string[], htf: HTF): number[] {
  return catches.map((c) => Number(stripSpaces(c)[HTF_INDEX[htf]]));
}

// ---------------------------------------------------------------- Main screen

/**
 * How many rows the main screen can run. The original app always ran 5
 * (6 Xuj Dhau los … 2 Xuj Dhau los); 2 is the fewest that can produce a match.
 */
export const MIN_ROWS = 2;
export const MAX_ROWS = 10;
export const DEFAULT_ROWS = 5;

/** Row numbers shown for a row count, top to bottom: rows=5 → [6, 5, 4, 3, 2]. */
export const rowNumbers = (rows: number) => Array.from({ length: rows }, (_, i) => rows + 1 - i);

/** Match files a row count produces: rows=5 → [2, 3, 4, 5] (Match_2 … Match_5). */
export const matchLevels = (rows: number) => Array.from({ length: rows - 1 }, (_, i) => i + 2);

export interface MainInput {
  /** Lej entries, top row first: for 5 rows that's 6, 5, 4, 3, 2 Xuj Dhau los. */
  lej: string[];
  /** HTF catch entries next to each row, same order. */
  catches: string[];
  htf: HTF;
}

/** Matched pairs by Match level (2 … rows). */
export type MainResult = Record<number, string[]>;

/** Validate the main screen's inputs. Returns an error message, or null. */
export function validateMainInput(input: Partial<MainInput>): string | null {
  const rows = Array.isArray(input.lej) ? input.lej.length : 0;
  if (rows < MIN_ROWS || rows > MAX_ROWS) return `Between ${MIN_ROWS} and ${MAX_ROWS} rows are required.`;
  if (!Array.isArray(input.catches) || input.catches.length !== rows) return 'Every row needs an HTF entry.';
  const nums = rowNumbers(rows);
  for (let i = 0; i < rows; i++) {
    const e = validateLej(input.lej![i]);
    if (e) return `${nums[i]} Xuj Dhau los ${e}.`;
    const c = validateHTF(input.catches[i]);
    if (c) return `HTF for ${nums[i]} Xuj Dhau los ${c}.`;
  }
  if (!isHTF(input.htf)) return 'Choose H, T or F.';
  return null;
}

/**
 * Port of App.generateData, for any number of rows. As in the original, Match_2 needs
 * rows 2 and 3 to match the catch, and each higher Match level adds the next row up:
 * Match_L needs rows 2 … L+1.
 */
export function generateMatches(lines: Iterable<string>, input: MainInput): MainResult {
  // Bottom-up: index 0 is "2 Xuj Dhau los", index 1 is "3 Xuj Dhau los", …
  const maps = input.lej.map(buildDigitMap).reverse();
  const catches = catchValues(input.catches, input.htf).reverse();
  const levels = matchLevels(maps.length);
  const r: MainResult = Object.fromEntries(levels.map((l) => [l, [] as string[]]));

  for (const line of lines) {
    if (lineTotal(line, maps[0]) !== catches[0] || lineTotal(line, maps[1]) !== catches[1]) continue;
    r[2].push(line);
    for (let row = 2; row < maps.length; row++) {
      if (lineTotal(line, maps[row]) !== catches[row]) break;
      r[row + 1].push(line);
    }
  }
  return Object.fromEntries(levels.map((l) => [l, uniqueSorted(r[l])]));
}

// ------------------------------------------------------- Khiav 1 Lav Xuj

/** Port of generate1Xuj.generate1LavXuj. */
export function generateOneXuj(lines: Iterable<string>, lej: string, catchHTF: string, htf: HTF): string[] {
  const map = buildDigitMap(lej);
  const target = Number(stripSpaces(catchHTF)[HTF_INDEX[htf]]);
  const out: string[] = [];
  for (const l of lines) if (lineTotal(l, map) === target) out.push(l);
  return uniqueSorted(out);
}

export const oneXujFileName = (htf: HTF) =>
  `${htf === 'H' ? 'Hundreds' : htf === 'T' ? 'Tens' : 'First'}_Match.csv`;

// ------------------------------------------------------------- Find Catch

/** Port of addFind.generateData: each line followed by how far its total is from the catch. */
export function* findCatch(lines: Iterable<string>, lej: string, catchValue: number): Generator<string> {
  const map = buildDigitMap(lej);
  for (const raw of lines) {
    const line = stripSpaces(raw);
    const total = lineTotal(line, map);
    let remainder: number;
    if (total === catchValue) remainder = 0;
    else if (total < catchValue) remainder = catchValue - total;
    else remainder = catchValue - total + 10;
    yield `${line} ${remainder}\n`;
  }
}

// --------------------------------------------------------- Generate Lav-Xuj

/** Number of combinations with replacement: C(n + k - 1, k). */
export function comboCount(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n + i - 1)) / i;
  return Math.round(r);
}

/** Total lines PairsGenerator.getCombinations writes for start..end. */
export function lavXujLineCount(start: number, end: number): number {
  let total = 0;
  for (let k = start; k <= end; k++) total += comboCount(LETTERS.length, k);
  return total;
}

/**
 * Combinations with replacement of LETTERS of length k, in the same order
 * as Python's itertools.combinations_with_replacement.
 */
export function* combinationsWithReplacement(k: number, alphabet = LETTERS): Generator<string> {
  const n = alphabet.length;
  if (k === 0) {
    yield '';
    return;
  }
  const idx = new Array<number>(k).fill(0);
  while (true) {
    let s = '';
    for (let i = 0; i < k; i++) s += alphabet[idx[i]];
    yield s;
    let i = k - 1;
    while (i >= 0 && idx[i] === n - 1) i--;
    if (i < 0) return;
    const v = idx[i] + 1;
    for (let j = i; j < k; j++) idx[j] = v;
  }
}

/** Every Lav-Xuj line, lengths end, end-1, …, start (the order PairsGenerator writes). */
export function* lavXuj(start: number, end: number): Generator<string> {
  for (let k = end; k >= start; k--) yield* combinationsWithReplacement(k);
}

/** Validate Generate Lav-Xuj start/end. */
/** Longest combination Generate Lav-Xuj will make. */
export const MAX_LAVXUJ_END = 15;

export function validateLavXuj(start: unknown, end: unknown): string | null {
  const s = Number(start);
  const e = Number(end);
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || s > e) {
    return 'Invalid input — type a start and end number (start ≤ end, at least 1).';
  }
  if (e > MAX_LAVXUJ_END) return `The end length can be ${MAX_LAVXUJ_END} at most.`;
  return null;
}

// ------------------------------------------------------ Generate Percentage

/**
 * Python's round(x, 2) printed with str(): ties go to the even digit, and whole numbers
 * keep one decimal ("50.0"). JavaScript's toFixed rounds ties up, so exact ties
 * (x.xx5 is only exact when x is a multiple of 1/8) are handled here.
 */
export function pyRound2(x: number): string {
  let r: number;
  if (Number.isInteger(x * 8) && !Number.isInteger(x * 4)) {
    const lower = Math.floor(x * 100); // exact: x * 100 is a multiple of 12.5
    const hundredths = lower % 2 === 0 ? lower : lower + 1;
    r = Number(`${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}`);
  } else {
    r = Number(x.toFixed(2));
  }
  const text = String(r);
  return Number.isInteger(r) ? `${text}.0` : text;
}

export interface PercentRow {
  digit: number;
  count: number;
  /** As the original prints it, e.g. "33.33" or "50.0". */
  percent: string;
}

/**
 * Port of generatePercentage: each pasted line's total (its letters' digits added up, mod 10),
 * then how often each digit 0–9 comes up, most common first. As in the original, lines of
 * 2 characters or fewer are skipped, and digits with the same count stay in 0–9 order.
 */
export function generatePercentage(pasted: string, lej: string): { lines: number; rows: PercentRow[]; text: string } {
  const map = buildDigitMap(lej);
  const counts = Array<number>(10).fill(0);
  let lines = 0;
  for (const raw of pasted.toUpperCase().split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.length <= 2) continue;
    counts[lineTotal(line, map)]++;
    lines++;
  }
  // Array.prototype.sort is stable, like Python's sorted(), so ties keep 0–9 order.
  const rows = counts
    .map((count, digit) => ({ digit, count, percent: lines ? pyRound2((count / lines) * 100) : '0.0' }))
    .sort((a, b) => b.count - a.count);
  const text =
    'These numbers are the result from the formulas\n' +
    rows.map((r) => `${r.digit}\t`).join('') +
    '\n' +
    rows.map((r) => `${r.digit}=${r.percent}%\t`).join('');
  return { lines, rows, text };
}

// ---------------------------------------------------------------- Txis Lej

/** Every H×T×F digit combination, each followed by "-". */
export function txisLej(h: string, t: string, f: string): string {
  let out = '';
  for (const a of h) for (const b of t) for (const c of f) out += `${a}${b}${c}-\n`;
  return out;
}

// -------------------------------------------------------- Delete Duplicates

/** Lines in `keep` that don't appear in `remove` (spaces and blank lines dropped). */
export function deleteDuplicates(keep: string, remove: string): string {
  const toLines = (s: string) =>
    stripSpaces(s)
      .split('\n')
      .map((l) => l.replace(/\r$/, ''))
      .filter((l) => l !== '');
  const drop = new Set(toLines(remove));
  return toLines(keep)
    .filter((l) => !drop.has(l))
    .map((l) => l + '\n')
    .join('');
}

/** Keep only safe characters in a download file name. */
export function safeFileName(name: string, fallback: string, ext = ''): string {
  let n = (name ?? '').replace(/[^\w\-. ]+/g, '_').trim().replace(/^\.+|\.+$/g, '');
  if (!n) n = fallback;
  return ext && !n.toLowerCase().endsWith(ext) ? n + ext : n;
}

// ------------------------------------------------------------- Previous outs

/**
 * Parse a draw date: MM/DD/YYYY (as in the original sheet), M/D/YYYY, MMDDYYYY (just the
 * 8 digits, e.g. 05162026) or YYYY-MM-DD. Returns YYYY-MM-DD, or null if it isn't a real date.
 */
export function parseDate(raw: string): string | null {
  const s = (raw ?? '').trim();
  let y: number, m: number, d: number;
  let match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (match) [m, d, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Format a date box while typing: digits only ("05162026") get slashes added as they're
 * typed ("05/16/2026"). Anything the person typed with their own slashes is left alone.
 */
export function formatDateTyping(raw: string): string {
  if (/[^\d\s/]/.test(raw)) return raw;
  // Slashes only where this function puts them (after MM and DD) count as automatic;
  // any other layout, like 5/16/2026, was typed by hand and is kept as is.
  const slashes = [...raw].flatMap((c, i) => (c === '/' ? [i] : []));
  if (!slashes.every((i) => i === 2 || i === 5)) return raw;
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** YYYY-MM-DD → MM/DD/YYYY, the way dates are written in the original sheet. */
export function formatOutDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

/**
 * Parse pasted Previous outs, one per line: 20 digits (spaces allowed) and a date,
 * in either order, separated by spaces, tabs, commas, semicolons or an equals sign
 * ("12345678912345678900=02/22/2026"), e.g. copied from Excel.
 */
export function parseOutsText(text: string): { outs: { lej: string; date: string }[]; errors: string[] } {
  const outs: { lej: string; date: string }[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    let dateMatch = /(\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}-\d{1,2}-\d{1,2})/.exec(line);
    // A date typed as 8 digits (05162026) must be its own word, before or after the numbers.
    if (!dateMatch) {
      const words = line.split(/[\s,;=]+/);
      const last = words.at(-1) ?? '';
      const first = words[0] ?? '';
      if (words.length > 1 && /^\d{8}$/.test(last) && parseDate(last)) dateMatch = [last, last] as unknown as RegExpExecArray;
      else if (words.length > 1 && /^\d{8}$/.test(first) && parseDate(first)) dateMatch = [first, first] as unknown as RegExpExecArray;
    }
    const date = dateMatch ? parseDate(dateMatch[1]) : null;
    const digits = (dateMatch ? line.replace(dateMatch[1], ' ') : line).replace(/[\s,;=]/g, '');
    if (!date) errors.push(`Line ${i + 1}: no valid date (use MM/DD/YYYY).`);
    else if (!/^\d{20}$/.test(digits)) errors.push(`Line ${i + 1}: needs exactly 20 digits (found ${digits.replace(/\D/g, '').length}).`);
    else outs.push({ lej: digits, date });
  });
  return { outs, errors };
}
