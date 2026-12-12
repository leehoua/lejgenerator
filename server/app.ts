// HTTP API. createApp() takes the database so tests can use a throwaway one.
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import JSZip from 'jszip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findCatch,
  generateMatches,
  generateOneXuj,
  isHTF,
  lavXuj,
  lavXujLineCount,
  matchLevels,
  oneXujFileName,
  parseDate,
  parseOutsText,
  safeFileName,
  stripSpaces,
  toPairsCsv,
  validateHTF,
  validateLavXuj,
  validateLej,
  validateMainInput,
} from '../shared/lej';
import {
  datasetLines,
  getDataset,
  getOut,
  insertOuts,
  listOuts,
  getRun,
  insertDataset,
  insertRun,
  listDatasets,
  listRuns,
  runResults,
  type DB,
  type RunRow,
} from './db';
import { readFileLines } from './readLines';

/** Largest Lav-Xuj set saved to the database; bigger ranges can still be downloaded directly. */
export const MAX_LAVXUJ_DB_LINES = 10_000_000;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const id = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Invalid id.');
  return n;
};

const runJson = (r: RunRow) => ({ ...r, params: JSON.parse(r.params), summary: JSON.parse(r.summary) });

function attachment(res: Response, fileName: string, type: string) {
  res.setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
}

/** Write lines to the response in ~1 MB chunks, so large files never sit in memory. */
function streamLines(res: Response, lines: Iterable<string>, suffix = '') {
  let buf = '';
  for (const l of lines) {
    buf += l + suffix;
    if (buf.length > 1 << 20) {
      res.write(buf);
      buf = '';
    }
  }
  res.end(buf);
}

export function createApp(db: DB) {
  const app = express();
  const upload = multer({ dest: path.join(os.tmpdir(), 'lej-uploads') });
  app.use(express.json({ limit: '1mb' }));

  const dataset = (raw: unknown) => {
    const d = getDataset(db, id(raw));
    if (!d) throw new HttpError(404, 'That data file no longer exists. Choose another one.');
    return d;
  };

  // ------------------------------------------------------------------ data files

  app.get('/api/datasets', (_req, res) => {
    res.json(listDatasets(db));
  });

  app.post('/api/datasets', upload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a .txt file to upload.');
    try {
      const name = String(req.body?.name || file.originalname || 'data.txt');
      const ds = insertDataset(db, name, 'upload', readFileLines(file.path));
      if (ds.line_count === 0) {
        db.prepare('DELETE FROM datasets WHERE id = ?').run(ds.id);
        throw new HttpError(400, 'That file is empty.');
      }
      res.status(201).json(ds);
    } finally {
      fs.rm(file.path, { force: true }, () => {});
    }
  });

  app.post('/api/datasets/lavxuj', (req, res) => {
    const { start, end, name } = req.body ?? {};
    const err = validateLavXuj(start, end);
    if (err) throw new HttpError(400, err);
    const total = lavXujLineCount(Number(start), Number(end));
    if (total > MAX_LAVXUJ_DB_LINES) {
      throw new HttpError(
        400,
        `That range has ${total.toLocaleString('en-US')} lines, more than the ${MAX_LAVXUJ_DB_LINES.toLocaleString('en-US')} that can be saved. Use "Download only" instead.`,
      );
    }
    const label = safeFileName(String(name ?? ''), `Lav-Xuj ${start}-${end}`, '.txt');
    res.status(201).json(insertDataset(db, label, 'lavxuj', lavXuj(Number(start), Number(end))));
  });

  app.get('/api/datasets/:id/download', (req, res) => {
    const d = dataset(req.params.id);
    attachment(res, safeFileName(d.name, 'data', '.txt'), 'text/plain');
    streamLines(res, datasetLines(db, d.id), '\n');
  });

  app.delete('/api/datasets/:id', (req, res) => {
    db.prepare('DELETE FROM datasets WHERE id = ?').run(id(req.params.id));
    res.status(204).end();
  });

  // Lav-Xuj straight to a file, without saving it in the database.
  app.get('/api/lavxuj/download', (req, res) => {
    const { start, end, name } = req.query;
    const err = validateLavXuj(start, end);
    if (err) throw new HttpError(400, err);
    attachment(res, safeFileName(String(name ?? ''), 'comboPairsData_Letters', '.txt'), 'text/plain');
    streamLines(res, lavXuj(Number(start), Number(end)), '\n');
  });

  // --------------------------------------------------------------- previous outs

  const outInput = (body: { lej?: unknown; date?: unknown }) => {
    const lej = stripSpaces(String(body?.lej ?? ''));
    const e = validateLej(lej);
    if (e) throw new HttpError(400, `Previous out ${e}.`);
    const date = parseDate(String(body?.date ?? ''));
    if (!date) throw new HttpError(400, 'Enter a valid date (MM/DD/YYYY).');
    return { lej, date };
  };

  app.get('/api/outs', (_req, res) => {
    res.json(listOuts(db));
  });

  app.post('/api/outs', (req, res) => {
    res.status(201).json(insertOuts(db, [outInput(req.body)])[0]);
  });

  // Many at once, pasted one per line ("12345678912345678900 01/25/2026").
  app.post('/api/outs/bulk', (req, res) => {
    const { outs, errors } = parseOutsText(String(req.body?.text ?? ''));
    if (errors.length) throw new HttpError(400, errors.slice(0, 5).join(' ') + (errors.length > 5 ? ` …and ${errors.length - 5} more.` : ''));
    if (!outs.length) throw new HttpError(400, 'Paste at least one line.');
    res.status(201).json(insertOuts(db, outs));
  });

  app.put('/api/outs/:id', (req, res) => {
    const outId = id(req.params.id);
    const { lej, date } = outInput(req.body);
    const r = db.prepare('UPDATE outs SET lej = ?, draw_date = ? WHERE id = ?').run(lej, date, outId);
    if (!r.changes) throw new HttpError(404, 'That previous out no longer exists.');
    res.json(getOut(db, outId));
  });

  app.delete('/api/outs/:id', (req, res) => {
    db.prepare('DELETE FROM outs WHERE id = ?').run(id(req.params.id));
    res.status(204).end();
  });

  // ------------------------------------------------------------------------ runs

  app.get('/api/runs', (_req, res) => {
    res.json(listRuns(db).map(runJson));
  });

  app.delete('/api/runs/:id', (req, res) => {
    db.prepare('DELETE FROM runs WHERE id = ?').run(id(req.params.id));
    res.status(204).end();
  });

  // Lej Generator main screen
  app.post('/api/runs/main', (req, res) => {
    const body = req.body ?? {};
    const err = validateMainInput(body);
    if (err) throw new HttpError(400, err);
    const d = dataset(body.datasetId);
    const params = {
      lej: (body.lej as string[]).map(stripSpaces),
      catches: (body.catches as string[]).map(stripSpaces),
      htf: body.htf,
      prefix: safeFileName(String(body.prefix ?? ''), 'Lej'),
    };
    const r = generateMatches(datasetLines(db, d.id), params);
    const levels = matchLevels(params.lej.length);
    const counts = Object.fromEntries(levels.map((l) => [l, r[l].length]));
    const run = insertRun(
      db,
      { tool: 'main', dataset: d, params, summary: { counts } },
      levels.map((level) => ({ level, lines: r[level] })),
    );
    res.status(201).json(runJson(run));
  });

  // Khiav 1 Lav Xuj
  app.post('/api/runs/one', (req, res) => {
    const { datasetId, lej, htfDigits, htf } = req.body ?? {};
    const e1 = validateLej(lej);
    if (e1) throw new HttpError(400, `Lav Xuj ${e1}.`);
    const e2 = validateHTF(htfDigits);
    if (e2) throw new HttpError(400, `HTF ${e2}.`);
    if (!isHTF(htf)) throw new HttpError(400, 'Choose H, T or F.');
    const d = dataset(datasetId);
    const params = { lej: stripSpaces(lej), htfDigits: stripSpaces(htfDigits), htf };
    const matches = generateOneXuj(datasetLines(db, d.id), params.lej, params.htfDigits, htf);
    const run = insertRun(db, { tool: 'one', dataset: d, params, summary: { count: matches.length } }, [
      { level: 1, lines: matches },
    ]);
    res.status(201).json(runJson(run));
  });

  // Find Catch. Its output is as long as the data file, so it isn't stored:
  // downloading the run recomputes it from the saved inputs.
  app.post('/api/runs/find', (req, res) => {
    const { datasetId, lej, outName } = req.body ?? {};
    const catchValue = String(req.body?.catch ?? '').trim();
    const e1 = validateLej(lej);
    if (e1) throw new HttpError(400, `20 tus lej tawm ${e1}.`);
    if (!/^\d+$/.test(catchValue)) throw new HttpError(400, 'Catch must be a number.');
    const d = dataset(datasetId);
    const params = {
      lej: stripSpaces(lej),
      catch: Number(catchValue),
      outName: safeFileName(String(outName ?? ''), 'FindCatch', '.txt'),
    };
    // Check the data once now, so a bad line is reported here rather than as a broken download.
    for (const _ of findCatch(datasetLines(db, d.id), params.lej, params.catch));
    const run = insertRun(db, { tool: 'find', dataset: d, params, summary: { lines: d.line_count } });
    res.status(201).json(runJson(run));
  });

  // ------------------------------------------------------------------ downloads

  const findRun = (raw: unknown) => {
    const r = getRun(db, id(raw));
    if (!r) throw new HttpError(404, 'That run no longer exists.');
    return runJson(r);
  };

  app.get('/api/runs/:id/download', (req, res) => {
    const run = findRun(req.params.id);
    if (run.tool === 'one') {
      attachment(res, oneXujFileName(run.params.htf), 'text/csv');
      return res.end(toPairsCsv(runResults(db, run.id, 1)));
    }
    if (run.tool === 'find') {
      if (run.dataset_id === null) throw new HttpError(410, 'The data file for this run was deleted.');
      attachment(res, run.params.outName, 'text/plain');
      return streamLines(res, findCatch(datasetLines(db, run.dataset_id), run.params.lej, run.params.catch));
    }
    const level = Number(req.query.level);
    const levels = matchLevels(run.params.lej.length);
    if (!levels.includes(level)) throw new HttpError(400, `level must be ${levels.join(', ')}.`);
    attachment(res, `${run.params.prefix}_Match_${level}.csv`, 'text/csv');
    res.end(toPairsCsv(runResults(db, run.id, level)));
  });

  app.get('/api/runs/:id/zip', async (req, res) => {
    const run = findRun(req.params.id);
    if (run.tool !== 'main') throw new HttpError(400, 'Only Lej Generator runs have a .zip.');
    const zip = new JSZip();
    for (const level of matchLevels(run.params.lej.length)) {
      zip.file(`${run.params.prefix}_Match_${level}.csv`, toPairsCsv(runResults(db, run.id, level)));
    }
    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${run.params.prefix}_Matches.zip"`);
    res.end(buf);
  });

  // ------------------------------------------------------------------- errors

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : err instanceof Error && /outside B–U/.test(err.message) ? 400 : 500;
    if (status === 500) console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    if (res.headersSent) return res.end();
    res.status(status).json({ error: status === 500 ? `Server error: ${message}` : message });
  });

  return app;
}
