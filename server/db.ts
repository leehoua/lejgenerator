// SQLite database: schema and the queries the API uses.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

const SCHEMA = `
-- Combination lists: uploaded .txt files and generated Lav-Xuj sets.
CREATE TABLE IF NOT EXISTS datasets (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  source      TEXT    NOT NULL CHECK (source IN ('upload', 'lavxuj')),
  line_count  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- One row per line of a dataset, in file order.
CREATE TABLE IF NOT EXISTS dataset_lines (
  dataset_id  INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  line_no     INTEGER NOT NULL,
  line        TEXT    NOT NULL,
  PRIMARY KEY (dataset_id, line_no)
) WITHOUT ROWID;

-- Every Generate run: which tool, which data file, and the inputs (JSON).
CREATE TABLE IF NOT EXISTS runs (
  id            INTEGER PRIMARY KEY,
  tool          TEXT    NOT NULL CHECK (tool IN ('main', 'one', 'find')),
  dataset_id    INTEGER REFERENCES datasets(id) ON DELETE SET NULL,
  dataset_name  TEXT    NOT NULL,
  params        TEXT    NOT NULL,
  summary       TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Matched pairs of a run. level = 2..5 for the main screen's Match files, 1 for Khiav 1 Lav Xuj.
CREATE TABLE IF NOT EXISTS run_results (
  id      INTEGER PRIMARY KEY,
  run_id  INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  level   INTEGER NOT NULL,
  line    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS run_results_by_run ON run_results(run_id, level, id);

-- Previous outs: each draw's 20 digits and its date.
CREATE TABLE IF NOT EXISTS outs (
  id          INTEGER PRIMARY KEY,
  lej         TEXT    NOT NULL CHECK (length(lej) = 20 AND lej NOT GLOB '*[^0-9]*'),
  draw_date   TEXT    NOT NULL CHECK (draw_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS outs_by_date ON outs(draw_date DESC, id DESC);
`;

export function openDb(file = process.env.LEJ_DB ?? path.resolve('data', 'lej.db')): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

export interface DatasetRow {
  id: number;
  name: string;
  source: 'upload' | 'lavxuj';
  line_count: number;
  created_at: string;
}

export interface RunRow {
  id: number;
  tool: 'main' | 'one' | 'find';
  dataset_id: number | null;
  dataset_name: string;
  params: string;
  summary: string;
  created_at: string;
}

/**
 * Store lines as a new dataset inside one transaction, so a failed import leaves nothing behind.
 */
export function insertDataset(db: DB, name: string, source: DatasetRow['source'], lines: Iterable<string>): DatasetRow {
  const insertDs = db.prepare('INSERT INTO datasets (name, source) VALUES (?, ?)');
  const insertLine = db.prepare('INSERT INTO dataset_lines (dataset_id, line_no, line) VALUES (?, ?, ?)');
  const setCount = db.prepare('UPDATE datasets SET line_count = ? WHERE id = ?');

  const run = db.transaction(() => {
    const id = Number(insertDs.run(name, source).lastInsertRowid);
    let n = 0;
    for (const line of lines) insertLine.run(id, ++n, line);
    setCount.run(n, id);
    return id;
  });
  return getDataset(db, run())!;
}

export const getDataset = (db: DB, id: number) =>
  db.prepare('SELECT * FROM datasets WHERE id = ?').get(id) as DatasetRow | undefined;

export const listDatasets = (db: DB) =>
  db.prepare('SELECT * FROM datasets ORDER BY created_at DESC, id DESC').all() as DatasetRow[];

/** Iterate a dataset's lines in file order without loading them all into memory. */
export function datasetLines(db: DB, id: number): Iterable<string> {
  return db.prepare('SELECT line FROM dataset_lines WHERE dataset_id = ? ORDER BY line_no').pluck().iterate(id) as Iterable<string>;
}

export function insertRun(
  db: DB,
  run: { tool: RunRow['tool']; dataset: DatasetRow; params: unknown; summary: unknown },
  results: { level: number; lines: string[] }[] = [],
): RunRow {
  const insert = db.prepare(
    'INSERT INTO runs (tool, dataset_id, dataset_name, params, summary) VALUES (?, ?, ?, ?, ?)',
  );
  const insertResult = db.prepare('INSERT INTO run_results (run_id, level, line) VALUES (?, ?, ?)');
  const id = db.transaction(() => {
    const runId = Number(
      insert.run(run.tool, run.dataset.id, run.dataset.name, JSON.stringify(run.params), JSON.stringify(run.summary))
        .lastInsertRowid,
    );
    for (const r of results) for (const line of r.lines) insertResult.run(runId, r.level, line);
    return runId;
  })();
  return getRun(db, id)!;
}

export const getRun = (db: DB, id: number) => db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined;

export const listRuns = (db: DB, limit = 200) =>
  db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT ?').all(limit) as RunRow[];

export function runResults(db: DB, runId: number, level: number): Iterable<string> {
  return db
    .prepare('SELECT line FROM run_results WHERE run_id = ? AND level = ? ORDER BY id')
    .pluck()
    .iterate(runId, level) as Iterable<string>;
}

export interface OutRow {
  id: number;
  lej: string;
  draw_date: string;
  created_at: string;
}

/** Newest draw first. */
export const listOuts = (db: DB) => db.prepare('SELECT * FROM outs ORDER BY draw_date DESC, id DESC').all() as OutRow[];
export const getOut = (db: DB, id: number) => db.prepare('SELECT * FROM outs WHERE id = ?').get(id) as OutRow | undefined;

export function insertOuts(db: DB, outs: { lej: string; date: string }[]): OutRow[] {
  const stmt = db.prepare('INSERT INTO outs (lej, draw_date) VALUES (?, ?)');
  const ids = db.transaction(() => outs.map((o) => Number(stmt.run(o.lej, o.date).lastInsertRowid)))();
  return ids.map((id) => getOut(db, id)!);
}
