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

/** Row numbers of the main screen, top to bottom: "6 Xuj Dhau los" … "2 Xuj Dhau los". */
export const MAIN_ROWS = [6, 5, 4, 3, 2] as const;
export const MATCH_LEVELS = [2, 3, 4, 5] as const;
export type MatchLevel = (typeof MATCH_LEVELS)[number];

export interface MainInput {
  /** Lej entries for 6, 5, 4, 3, 2 Xuj Dhau los, in that order. */
  lej: string[];
  /** HTF catch entries next to each row, same order. */
  catches: string[];
  htf: HTF;
}

export type MainResult = Record<MatchLevel, string[]>;

/** Validate the main screen's inputs. Returns an error message, or null. */
export function validateMainInput(input: Partial<MainInput>): string | null {
  if (!Array.isArray(input.lej) || input.lej.length !== 5) return 'Five lej entries are required.';
  if (!Array.isArray(input.catches) || input.catches.length !== 5) return 'Five HTF entries are required.';
  for (let i = 0; i < 5; i++) {
    const e = validateLej(input.lej[i]);
    if (e) return `${MAIN_ROWS[i]} Xuj Dhau los ${e}.`;
    const c = validateHTF(input.catches[i]);
    if (c) return `HTF for ${MAIN_ROWS[i]} Xuj Dhau los ${c}.`;
  }
  if (!isHTF(input.htf)) return 'Choose H, T or F.';
  return null;
}

/** Port of App.generateData. */
export function generateMatches(lines: Iterable<string>, input: MainInput): MainResult {
  const [m6, m5, m4, m3, m2] = input.lej.map(buildDigitMap);
  const [c6, c5, c4, c3, c2] = catchValues(input.catches, input.htf);
  const r: MainResult = { 2: [], 3: [], 4: [], 5: [] };

  for (const line of lines) {
    if (lineTotal(line, m2) !== c2 || lineTotal(line, m3) !== c3) continue;
    r[2].push(line);
    if (lineTotal(line, m4) !== c4) continue;
    r[3].push(line);
    if (lineTotal(line, m5) !== c5) continue;
    r[4].push(line);
    if (lineTotal(line, m6) !== c6) continue;
    r[5].push(line);
  }
  return { 2: uniqueSorted(r[2]), 3: uniqueSorted(r[3]), 4: uniqueSorted(r[4]), 5: uniqueSorted(r[5]) };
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
export function validateLavXuj(start: unknown, end: unknown): string | null {
  const s = Number(start);
  const e = Number(end);
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || s > e) {
    return 'Invalid input — type a start and end number (start ≤ end, at least 1).';
  }
  return null;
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
