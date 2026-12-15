// Database access through @libsql/client: the same code talks to a Turso database
// (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN) or to a local SQLite file.
//
// Data files and results are stored as gzip-compressed blocks of lines rather than one row
// per line. Over the network that keeps an upload to a handful of requests and keeps
// Turso's row reads low: a 10,000-line file is one row instead of 10,000.
import { createClient, type Client, type InStatement, type Row } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { dbConfig } from './env.js';
import { migrateUsers, seedDefaultAdmin, USER_TABLES } from './auth.js';

export type DB = Client;

const SCHEMA = [
  // Combination lists: uploaded .txt files and generated Lav-Xuj sets.
  // status is 'importing' while blocks are being written, then 'ready'.
  `CREATE TABLE IF NOT EXISTS data_files (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    source      TEXT    NOT NULL CHECK (source IN ('upload', 'lavxuj')),
    line_count  INTEGER NOT NULL DEFAULT 0,
    status      TEXT    NOT NULL DEFAULT 'importing',
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  )`,
  // The lines of a data file, in order, as compressed blocks.
  `CREATE TABLE IF NOT EXISTS data_file_blocks (
    file_id   INTEGER NOT NULL,
    block_no  INTEGER NOT NULL,
    content   BLOB    NOT NULL,
    PRIMARY KEY (file_id, block_no)
  )`,
  // Every Generate run: which tool, which data file, and the inputs (JSON).
  `CREATE TABLE IF NOT EXISTS generate_runs (
    id            INTEGER PRIMARY KEY,
    tool          TEXT    NOT NULL CHECK (tool IN ('main', 'one', 'find')),
    file_id       INTEGER,
    file_name     TEXT    NOT NULL,
    params        TEXT    NOT NULL,
    summary       TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    user_id       INTEGER
  )`,
  // Matched pairs of a run as compressed blocks. level = 2.. for Match files, 1 for 1 Lav Xuj.
  `CREATE TABLE IF NOT EXISTS run_blocks (
    run_id    INTEGER NOT NULL,
    level     INTEGER NOT NULL,
    block_no  INTEGER NOT NULL,
    content   BLOB    NOT NULL,
    PRIMARY KEY (run_id, level, block_no)
  )`,
  // Previous outs: each draw's 20 digits and its date.
  `CREATE TABLE IF NOT EXISTS outs (
    id          INTEGER PRIMARY KEY,
    lej         TEXT    NOT NULL CHECK (length(lej) = 20 AND lej NOT GLOB '*[^0-9]*'),
    draw_date   TEXT    NOT NULL CHECK (draw_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS outs_by_date ON outs(draw_date DESC, id DESC)`,
];

/** Open the database (Turso or local file) and make sure the tables exist. */
export async function openDb(url?: string): Promise<DB> {
  const cfg = url ? { url, authToken: undefined } : dbConfig();
  if (cfg.url.startsWith('file:')) fs.mkdirSync(path.dirname(cfg.url.slice(5)), { recursive: true });
  const db = createClient({ url: cfg.url, authToken: cfg.authToken });
  await db.batch([...SCHEMA, ...USER_TABLES], 'write');
  await migrateUsers(db);
  await migrateRuns(db);
  await seedDefaultAdmin(db);
  // Remove data files left half-written by a server that stopped mid-upload.
  const stale = await db.execute(
    "SELECT id FROM data_files WHERE status = 'importing' AND created_at < datetime('now', '-30 minutes')",
  );
  for (const r of stale.rows) await deleteDataFile(db, Number(r.id));
  return db;
}

// --------------------------------------------------------------------- blocks

/** Raw text per block before compression. */
const BLOCK_CHARS = 512 * 1024;

const pack = (lines: string[]) => gzipSync(lines.join('\n'));
const unpack = (content: unknown) => {
  const buf = content instanceof ArrayBuffer ? Buffer.from(content) : Buffer.from(content as Uint8Array);
  const text = gunzipSync(buf).toString('utf8');
  return text === '' ? [] : text.split('\n');
};

/** Group lines into blocks of about BLOCK_CHARS and hand each to `write`. Returns the line count. */
async function writeBlocks(lines: Iterable<string>, write: (blockNo: number, content: Buffer) => Promise<unknown>) {
  let block: string[] = [];
  let size = 0;
  let blockNo = 0;
  let count = 0;
  for (const line of lines) {
    block.push(line);
    size += line.length + 1;
    count++;
    if (size >= BLOCK_CHARS) {
      await write(blockNo++, pack(block));
      block = [];
      size = 0;
    }
  }
  if (block.length) await write(blockNo, pack(block));
  return count;
}

// ----------------------------------------------------------------- data files

export interface DatasetRow {
  id: number;
  name: string;
  source: 'upload' | 'lavxuj';
  line_count: number;
  created_at: string;
}

const toDataset = (r: Row): DatasetRow => ({
  id: Number(r.id),
  name: String(r.name),
  source: r.source as DatasetRow['source'],
  line_count: Number(r.line_count),
  created_at: String(r.created_at),
});

/**
 * Store lines as a new data file. It stays hidden ('importing') until every block is
 * written, and is removed again if writing fails, so a failed upload leaves nothing behind.
 */
export async function insertDataset(db: DB, name: string, source: DatasetRow['source'], lines: Iterable<string>): Promise<DatasetRow> {
  const res = await db.execute({ sql: 'INSERT INTO data_files (name, source) VALUES (?, ?) RETURNING id', args: [name, source] });
  const id = Number(res.rows[0].id);
  try {
    const count = await writeBlocks(lines, (blockNo, content) =>
      db.execute({ sql: 'INSERT INTO data_file_blocks (file_id, block_no, content) VALUES (?, ?, ?)', args: [id, blockNo, content] }),
    );
    await db.execute({ sql: "UPDATE data_files SET line_count = ?, status = 'ready' WHERE id = ?", args: [count, id] });
  } catch (e) {
    await deleteDataFile(db, id).catch(() => {});
    throw e;
  }
  return (await getDataset(db, id))!;
}

// Uploads in pieces. Vercel refuses any request over 4.5 MB, so the browser sends a large
// file a few MB at a time: start → append (once per piece) → finish. Until finish, the file
// stays 'importing' and hidden, and a server start removes it if it sits untouched for 30 minutes.

/** Start a data file that will be filled by appendDatasetLines. Returns its id. */
export async function startDataset(db: DB, name: string, source: DatasetRow['source']) {
  const res = await db.execute({ sql: 'INSERT INTO data_files (name, source) VALUES (?, ?) RETURNING id', args: [name, source] });
  return Number(res.rows[0].id);
}

/** An unfinished upload's line count, or undefined if there is no such upload. */
export async function importingLineCount(db: DB, id: number) {
  const r = await db.execute({ sql: "SELECT line_count FROM data_files WHERE id = ? AND status = 'importing'", args: [id] });
  return r.rows[0] ? Number(r.rows[0].line_count) : undefined;
}

/**
 * Add one piece of lines to an unfinished upload. The blocks and the new line count are
 * written in one transaction, so a piece is either stored whole or not at all.
 */
export async function appendDatasetLines(db: DB, id: number, lines: string[]) {
  const n = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM data_file_blocks WHERE file_id = ?', args: [id] });
  const first = Number(n.rows[0].n);
  const statements: InStatement[] = [];
  const count = await writeBlocks(lines, async (blockNo, content) => {
    statements.push({ sql: 'INSERT INTO data_file_blocks (file_id, block_no, content) VALUES (?, ?, ?)', args: [id, first + blockNo, content] });
  });
  // Touching created_at keeps a long, still-active upload from being cleaned up as stale.
  statements.push({
    sql: "UPDATE data_files SET line_count = line_count + ?, created_at = datetime('now') WHERE id = ? AND status = 'importing'",
    args: [count, id],
  });
  await db.batch(statements, 'write');
  return (await importingLineCount(db, id)) ?? 0;
}

/** Mark an upload complete so it shows up in the lists. */
export async function finishDataset(db: DB, id: number) {
  await db.execute({ sql: "UPDATE data_files SET status = 'ready', created_at = datetime('now') WHERE id = ? AND status = 'importing'", args: [id] });
  return (await getDataset(db, id))!;
}

/** A ready data file with this name, ignoring upper/lower case, if there is one. */
export async function findDatasetByName(db: DB, name: string) {
  const r = await db.execute({ sql: "SELECT * FROM data_files WHERE status = 'ready' AND lower(name) = lower(?) LIMIT 1", args: [name.trim()] });
  return r.rows[0] ? toDataset(r.rows[0]) : undefined;
}

export async function getDataset(db: DB, id: number) {
  const r = await db.execute({ sql: "SELECT * FROM data_files WHERE id = ? AND status = 'ready'", args: [id] });
  return r.rows[0] ? toDataset(r.rows[0]) : undefined;
}

export async function listDatasets(db: DB) {
  const r = await db.execute("SELECT * FROM data_files WHERE status = 'ready' ORDER BY created_at DESC, id DESC");
  return r.rows.map(toDataset);
}

/** Delete a data file and its blocks. Runs that used it keep their results. */
export async function deleteDataFile(db: DB, id: number) {
  await db.batch(
    [
      { sql: 'DELETE FROM data_file_blocks WHERE file_id = ?', args: [id] },
      { sql: 'UPDATE generate_runs SET file_id = NULL WHERE file_id = ?', args: [id] },
      { sql: 'DELETE FROM data_files WHERE id = ?', args: [id] },
    ],
    'write',
  );
}

/** How many stored blocks a data file has. */
export async function countDatasetBlocks(db: DB, id: number) {
  const n = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM data_file_blocks WHERE file_id = ?', args: [id] });
  return Number(n.rows[0].n);
}

/**
 * A data file's lines in file order, one block at a time, so large files never have to
 * be in memory all at once. Each yielded array is one block of lines.
 */
export async function* datasetBlocks(db: DB, id: number, from = 0, count = Infinity): AsyncGenerator<string[]> {
  const total = await countDatasetBlocks(db, id);
  for (let b = from; b < Math.min(total, from + count); b++) {
    const r = await db.execute({ sql: 'SELECT content FROM data_file_blocks WHERE file_id = ? AND block_no = ?', args: [id, b] });
    if (r.rows[0]) yield unpack(r.rows[0].content);
  }
}

// ----------------------------------------------------------------------- runs

export interface RunRow {
  id: number;
  /** Who ran it. null for runs saved before History was kept per user. */
  user_id: number | null;
  /** Their current username, or null if that account was deleted (or user_id is null). */
  run_by: string | null;
  tool: 'main' | 'one' | 'find';
  dataset_id: number | null;
  dataset_name: string;
  params: string;
  summary: string;
  created_at: string;
}

const toRun = (r: Row): RunRow => ({
  id: Number(r.id),
  user_id: r.user_id === null || r.user_id === undefined ? null : Number(r.user_id),
  run_by: r.run_by === null || r.run_by === undefined ? null : String(r.run_by),
  tool: r.tool as RunRow['tool'],
  dataset_id: r.file_id === null ? null : Number(r.file_id),
  dataset_name: String(r.file_name),
  params: String(r.params),
  summary: String(r.summary),
  created_at: String(r.created_at),
});

export async function insertRun(
  db: DB,
  run: { tool: RunRow['tool']; userId: number; dataset: DatasetRow; params: unknown; summary: unknown },
  results: { level: number; lines: string[] }[] = [],
): Promise<RunRow> {
  const res = await db.execute({
    sql: 'INSERT INTO generate_runs (tool, user_id, file_id, file_name, params, summary) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    args: [run.tool, run.userId, run.dataset.id, run.dataset.name, JSON.stringify(run.params), JSON.stringify(run.summary)],
  });
  const id = Number(res.rows[0].id);
  try {
    for (const r of results) {
      await writeBlocks(r.lines, (blockNo, content) =>
        db.execute({ sql: 'INSERT INTO run_blocks (run_id, level, block_no, content) VALUES (?, ?, ?, ?)', args: [id, r.level, blockNo, content] }),
      );
    }
  } catch (e) {
    await deleteRun(db, id).catch(() => {});
    throw e;
  }
  return (await getRun(db, id))!;
}

const RUN_SELECT = 'SELECT g.*, u.username AS run_by FROM generate_runs g LEFT JOIN users u ON u.id = g.user_id';

export async function getRun(db: DB, id: number) {
  const r = await db.execute({ sql: `${RUN_SELECT} WHERE g.id = ?`, args: [id] });
  return r.rows[0] ? toRun(r.rows[0]) : undefined;
}

/** Newest first. With userId, only that user's runs; without, everyone's (for admins). */
export async function listRuns(db: DB, opts: { userId?: number; limit?: number } = {}) {
  const limit = opts.limit ?? 200;
  const r =
    opts.userId === undefined
      ? await db.execute({ sql: `${RUN_SELECT} ORDER BY g.id DESC LIMIT ?`, args: [limit] })
      : await db.execute({ sql: `${RUN_SELECT} WHERE g.user_id = ? ORDER BY g.id DESC LIMIT ?`, args: [opts.userId, limit] });
  return r.rows.map(toRun);
}

/** Databases made before History was kept per user get the user_id column (old runs stay NULL). */
async function migrateRuns(db: DB) {
  const cols = await db.execute('PRAGMA table_info(generate_runs)');
  if (!cols.rows.some((c) => c.name === 'user_id')) await db.execute('ALTER TABLE generate_runs ADD COLUMN user_id INTEGER');
}

export async function deleteRun(db: DB, id: number) {
  await db.batch(
    [
      { sql: 'DELETE FROM run_blocks WHERE run_id = ?', args: [id] },
      { sql: 'DELETE FROM generate_runs WHERE id = ?', args: [id] },
    ],
    'write',
  );
}

/** All matched pairs of one level of a run, in order. */
export async function runResults(db: DB, runId: number, level: number): Promise<string[]> {
  const r = await db.execute({ sql: 'SELECT content FROM run_blocks WHERE run_id = ? AND level = ? ORDER BY block_no', args: [runId, level] });
  return r.rows.flatMap((row) => unpack(row.content));
}

// --------------------------------------------------------------- previous outs

export interface OutRow {
  id: number;
  lej: string;
  draw_date: string;
  created_at: string;
}

const toOut = (r: Row): OutRow => ({ id: Number(r.id), lej: String(r.lej), draw_date: String(r.draw_date), created_at: String(r.created_at) });

/** Newest draw first. */
export async function listOuts(db: DB) {
  return (await db.execute('SELECT * FROM outs ORDER BY draw_date DESC, id DESC')).rows.map(toOut);
}

export async function getOut(db: DB, id: number) {
  const r = await db.execute({ sql: 'SELECT * FROM outs WHERE id = ?', args: [id] });
  return r.rows[0] ? toOut(r.rows[0]) : undefined;
}

/** Add one or many outs in a single all-or-nothing batch. */
export async function insertOuts(db: DB, outs: { lej: string; date: string }[]): Promise<OutRow[]> {
  const stmts: InStatement[] = outs.map((o) => ({ sql: 'INSERT INTO outs (lej, draw_date) VALUES (?, ?) RETURNING *', args: [o.lej, o.date] }));
  const results = await db.batch(stmts, 'write');
  return results.map((r) => toOut(r.rows[0]));
}

export async function updateOut(db: DB, id: number, lej: string, date: string) {
  const r = await db.execute({ sql: 'UPDATE outs SET lej = ?, draw_date = ? WHERE id = ?', args: [lej, date, id] });
  return r.rowsAffected > 0;
}

export async function deleteOut(db: DB, id: number) {
  await db.execute({ sql: 'DELETE FROM outs WHERE id = ?', args: [id] });
}
