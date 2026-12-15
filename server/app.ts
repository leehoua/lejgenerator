// HTTP API. createApp() takes the database (Turso or a local file) so tests can use a throwaway one.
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
  uniqueSorted,
  validateHTF,
  validateLavXuj,
  validateLej,
  validateMainInput,
} from '../shared/lej.js';
import {
  datasetBlocks,
  countDatasetBlocks,
  deleteDataFile,
  deleteOut,
  deleteRun,
  findDatasetByName,
  getDataset,
  getOut,
  getRun,
  insertDataset,
  startDataset,
  importingLineCount,
  appendDatasetLines,
  finishDataset,
  insertOuts,
  insertRun,
  listDatasets,
  listOuts,
  listRuns,
  runResults,
  updateOut,
  type DB,
  type RunRow,
} from './db.js';
import { bufferLines, readFileLines } from './readLines.js';
import {
  countAdmins,
  createUser,
  endAllSessions,
  endSession,
  findUserByName,
  getUser,
  listUsers,
  renameUser,
  sessionUser,
  setDisabled,
  setPassword,
  startSession,
  validatePassword,
  validateUsername,
  verifyPassword,
  type Role,
  type User,
} from './auth.js';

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
async function streamLines(res: Response, blocks: Iterable<Iterable<string>> | AsyncIterable<Iterable<string>>, suffix = '') {
  let buf = '';
  for await (const block of blocks) {
    for (const l of block) {
      buf += l + suffix;
      if (buf.length > 1 << 20) {
        res.write(buf);
        buf = '';
      }
    }
  }
  res.end(buf);
}

/**
 * Large downloads come in parts. Vercel refuses to send more than 4.5 MB from one request,
 * so with ?part=N the browser gets one part of the file (a few stored blocks, about 2 MB of
 * text) and the X-Part-Count header says how many parts to ask for. Without ?part the whole
 * file is sent at once, which is fine when running locally.
 */
const BLOCKS_PER_PART = 4;

function partOf(req: Request, blockCount: number) {
  if (req.query.part === undefined) return null;
  const count = Math.max(1, Math.ceil(blockCount / BLOCKS_PER_PART));
  const part = Number(req.query.part);
  if (!Number.isInteger(part) || part < 0 || part >= count) throw new HttpError(400, `part must be 0 to ${count - 1}.`);
  return { count, from: part * BLOCKS_PER_PART };
}

/** Wrap a plain line generator as blocks, for streamLines. */
const asBlocks = (lines: Iterable<string>) => [lines];

/**
 * Build the Express app. `database` may still be connecting (on Vercel each cold start
 * connects again); API requests wait for it, and report clearly if it can't connect.
 */
export function createApp(database: DB | Promise<DB>, label = 'database') {
  const app = express();
  const upload = multer({ dest: path.join(os.tmpdir(), 'lej-uploads') });
  app.use(express.json({ limit: '1mb' }));
  // Vercel sits in front of the app; trust it for https detection (Secure cookies).
  app.set('trust proxy', 1);

  let db!: DB;
  let connectError: unknown = null;
  const ready = Promise.resolve(database).then(
    (d) => {
      db = d;
    },
    (e) => {
      connectError = e;
    },
  );

  // Shows whether the server can reach the database, e.g. https://your-app.vercel.app/api/health
  app.get('/api/health', async (_req, res) => {
    await ready;
    if (connectError) {
      return res.status(503).json({ ok: false, database: label, error: connectError instanceof Error ? connectError.message : String(connectError) });
    }
    const n = await db.execute('SELECT COUNT(*) AS n FROM outs');
    res.json({ ok: true, database: label, previousOuts: Number(n.rows[0].n) });
  });

  app.use('/api', async (_req, _res, next) => {
    await ready;
    if (connectError) {
      return next(new HttpError(503, `Can't reach the database (${label}): ${connectError instanceof Error ? connectError.message : connectError}`));
    }
    next();
  });

  /** Data file names must be unique (ignoring upper/lower case). */
  const assertNewName = async (name: string) => {
    if (await findDatasetByName(db, name)) {
      throw new HttpError(409, `A data file named "${name}" already exists. Rename the file, or delete the old one in Data files first.`);
    }
  };

  const dataset = async (raw: unknown) => {
    const d = await getDataset(db, id(raw));
    if (!d) throw new HttpError(404, 'That data file no longer exists. Choose another one.');
    return d;
  };

  // ---------------------------------------------------------------- accounts

  const me = (res: Response) => res.locals.user as User;
  const publicUser = (u: User) => ({ id: u.id, username: u.username, role: u.role, mustChangePassword: u.mustChangePassword, disabled: u.disabled, created_at: u.created_at });

  app.post('/api/auth/signup', async (req, res) => {
    const { username, password } = req.body ?? {};
    const e = validateUsername(username) ?? validatePassword(password);
    if (e) throw new HttpError(400, e);
    if (await findUserByName(db, String(username))) throw new HttpError(409, 'That username is taken. Choose another one.');
    const user = await createUser(db, String(username), String(password), 'user');
    await startSession(db, user.id, req, res);
    res.status(201).json(publicUser(user));
  });

  app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body ?? {};
    const found = await findUserByName(db, String(username ?? ''));
    if (!found || !(await verifyPassword(String(password ?? ''), found.hash))) {
      await new Promise((r) => setTimeout(r, 400)); // slow down password guessing
      throw new HttpError(401, 'Wrong username or password.');
    }
    // Checked after the password, so this never tells a stranger which accounts exist.
    if (found.user.disabled) throw new HttpError(403, 'This account is disabled. Ask an admin to turn it back on.');
    await startSession(db, found.user.id, req, res);
    res.json(publicUser(found.user));
  });

  app.post('/api/auth/logout', async (req, res) => {
    await endSession(db, req, res);
    res.status(204).end();
  });

  // Everything below needs a signed-in user.
  app.use('/api', async (req, res, next) => {
    const user = await sessionUser(db, req);
    if (!user) return next(new HttpError(401, 'Please log in.'));
    res.locals.user = user;
    next();
  });

  /** Only admins may continue. */
  const adminOnly = (_req: Request, res: Response, next: NextFunction) =>
    me(res).role === 'admin' ? next() : next(new HttpError(403, 'Only an admin can do that.'));

  app.get('/api/auth/me', (_req, res) => {
    res.json(publicUser(me(res)));
  });

  app.post('/api/auth/password', async (req, res) => {
    const { current, next: newPassword } = req.body ?? {};
    const found = await findUserByName(db, me(res).username);
    if (!found || !(await verifyPassword(String(current ?? ''), found.hash))) throw new HttpError(400, 'Your current password is wrong.');
    const e = validatePassword(newPassword);
    if (e) throw new HttpError(400, e);
    if (String(newPassword) === String(current)) throw new HttpError(400, 'Choose a password different from the current one.');
    await setPassword(db, me(res).id, String(newPassword));
    res.json(publicUser((await getUser(db, me(res).id))!));
  });

  // Admin: manage accounts.
  app.get('/api/users', adminOnly, async (_req, res) => {
    res.json((await listUsers(db)).map(publicUser));
  });

  // Change any of: role, username, disabled.
  app.patch('/api/users/:id', adminOnly, async (req, res) => {
    const userId = id(req.params.id);
    const body = req.body ?? {};
    const target = await getUser(db, userId);
    if (!target) throw new HttpError(404, 'That user no longer exists.');
    const self = target.id === me(res).id;

    if (body.username !== undefined) {
      const username = String(body.username).trim();
      const e = validateUsername(username);
      if (e) throw new HttpError(400, e);
      const other = await findUserByName(db, username);
      if (other && other.user.id !== userId) throw new HttpError(409, 'That username is taken. Choose another one.');
    }
    if (body.role !== undefined) {
      if (body.role !== 'user' && body.role !== 'admin') throw new HttpError(400, 'Role must be user or admin.');
      if (self && body.role !== 'admin') throw new HttpError(400, "You can't remove your own admin role.");
    }
    if (body.disabled !== undefined) {
      if (typeof body.disabled !== 'boolean') throw new HttpError(400, 'disabled must be true or false.');
      if (self && body.disabled) throw new HttpError(400, "You can't disable your own account.");
      if (body.disabled && target.role === 'admin' && !target.disabled && (await countAdmins(db)) <= 1) {
        throw new HttpError(400, "You can't disable the last admin who can log in.");
      }
    }

    if (body.username !== undefined) await renameUser(db, userId, String(body.username));
    if (body.role !== undefined) await db.execute({ sql: 'UPDATE users SET role = ? WHERE id = ?', args: [body.role as Role, userId] });
    if (body.disabled !== undefined) await setDisabled(db, userId, body.disabled);
    res.json(publicUser((await getUser(db, userId))!));
  });

  app.post('/api/users/:id/password', adminOnly, async (req, res) => {
    const userId = id(req.params.id);
    const e = validatePassword(req.body?.password);
    if (e) throw new HttpError(400, e);
    if (!(await getUser(db, userId))) throw new HttpError(404, 'That user no longer exists.');
    // Another user must pick their own password next time, and their sign-ins end.
    await setPassword(db, userId, String(req.body.password), userId !== me(res).id);
    if (userId !== me(res).id) await endAllSessions(db, userId);
    res.status(204).end();
  });

  app.delete('/api/users/:id', adminOnly, async (req, res) => {
    const userId = id(req.params.id);
    if (userId === me(res).id) throw new HttpError(400, "You can't delete your own account.");
    const target = await getUser(db, userId);
    if (target?.role === 'admin' && !target.disabled && (await countAdmins(db)) <= 1) throw new HttpError(400, "You can't delete the last admin.");
    await endAllSessions(db, userId);
    await db.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [userId] });
    res.status(204).end();
  });

  // ------------------------------------------------------------------ data files

  app.get('/api/datasets', async (_req, res) => {
    res.json(await listDatasets(db));
  });

  app.post('/api/datasets', adminOnly, upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a .txt file to upload.');
    try {
      const name = String(req.body?.name || file.originalname || 'data.txt').trim();
      await assertNewName(name);
      const ds = await insertDataset(db, name, 'upload', readFileLines(file.path));
      if (ds.line_count === 0) {
        await deleteDataFile(db, ds.id);
        throw new HttpError(400, 'That file is empty.');
      }
      res.status(201).json(ds);
    } finally {
      fs.rm(file.path, { force: true }, () => {});
    }
  });

  // Large files go up in pieces (Vercel limits each request to 4.5 MB). The browser sends
  // each piece as raw bytes ending on a whole line, with ?after=<lines stored so far> so a
  // repeated or out-of-order piece is refused instead of stored twice.
  app.post('/api/datasets/uploads', adminOnly, async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) throw new HttpError(400, 'The file needs a name.');
    await assertNewName(name);
    res.status(201).json({ id: await startDataset(db, name, 'upload') });
  });

  app.put('/api/datasets/uploads/:id', adminOnly, express.raw({ type: 'application/octet-stream', limit: '8mb' }), async (req, res) => {
    const uploadId = id(req.params.id);
    const stored = await importingLineCount(db, uploadId);
    if (stored === undefined) throw new HttpError(404, 'That upload no longer exists. Start the upload again.');
    if (Number(req.query.after) !== stored) throw new HttpError(409, 'Part of the upload went missing. Start the upload again.');
    if (!Buffer.isBuffer(req.body)) throw new HttpError(400, 'Send the file piece as raw bytes.');
    res.json({ lines: await appendDatasetLines(db, uploadId, bufferLines(req.body)) });
  });

  app.post('/api/datasets/uploads/:id/finish', adminOnly, async (req, res) => {
    const uploadId = id(req.params.id);
    const stored = await importingLineCount(db, uploadId);
    if (stored === undefined) throw new HttpError(404, 'That upload no longer exists. Start the upload again.');
    if (stored === 0) {
      await deleteDataFile(db, uploadId);
      throw new HttpError(400, 'That file is empty.');
    }
    const name = String((await db.execute({ sql: 'SELECT name FROM data_files WHERE id = ?', args: [uploadId] })).rows[0].name);
    try {
      await assertNewName(name); // someone may have saved the same name meanwhile
    } catch (e) {
      await deleteDataFile(db, uploadId);
      throw e;
    }
    res.status(201).json(await finishDataset(db, uploadId));
  });

  app.delete('/api/datasets/uploads/:id', adminOnly, async (req, res) => {
    const uploadId = id(req.params.id);
    if ((await importingLineCount(db, uploadId)) !== undefined) await deleteDataFile(db, uploadId);
    res.status(204).end();
  });

  app.post('/api/datasets/lavxuj', adminOnly, async (req, res) => {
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
    await assertNewName(label);
    res.status(201).json(await insertDataset(db, label, 'lavxuj', lavXuj(Number(start), Number(end))));
  });

  app.get('/api/datasets/:id/download', async (req, res) => {
    const d = await dataset(req.params.id);
    const part = partOf(req, await countDatasetBlocks(db, d.id));
    attachment(res, safeFileName(d.name, 'data', '.txt'), 'text/plain');
    if (part) res.setHeader('X-Part-Count', String(part.count));
    await streamLines(res, part ? datasetBlocks(db, d.id, part.from, BLOCKS_PER_PART) : datasetBlocks(db, d.id), '\n');
  });

  app.delete('/api/datasets/:id', adminOnly, async (req, res) => {
    await deleteDataFile(db, id(req.params.id));
    res.status(204).end();
  });

  // Lav-Xuj straight to a file, without saving it in the database.
  app.get('/api/lavxuj/download', adminOnly, async (req, res) => {
    const { start, end, name } = req.query;
    const err = validateLavXuj(start, end);
    if (err) throw new HttpError(400, err);
    attachment(res, safeFileName(String(name ?? ''), 'comboPairsData_Letters', '.txt'), 'text/plain');
    await streamLines(res, asBlocks(lavXuj(Number(start), Number(end))), '\n');
  });

  // --------------------------------------------------------------- previous outs
  // Everyone signed in can read them (to fill rows); only admins can change them.

  const outInput = (body: { lej?: unknown; date?: unknown }) => {
    const lej = stripSpaces(String(body?.lej ?? ''));
    const e = validateLej(lej);
    if (e) throw new HttpError(400, `Previous out ${e}.`);
    const date = parseDate(String(body?.date ?? ''));
    if (!date) throw new HttpError(400, 'Enter a valid date (MM/DD/YYYY).');
    return { lej, date };
  };

  app.get('/api/outs', async (_req, res) => {
    res.json(await listOuts(db));
  });

  app.post('/api/outs', adminOnly, async (req, res) => {
    res.status(201).json((await insertOuts(db, [outInput(req.body)]))[0]);
  });

  // Many at once, pasted one per line ("12345678912345678900 01/25/2026").
  app.post('/api/outs/bulk', adminOnly, async (req, res) => {
    const { outs, errors } = parseOutsText(String(req.body?.text ?? ''));
    if (errors.length) throw new HttpError(400, errors.slice(0, 5).join(' ') + (errors.length > 5 ? ` …and ${errors.length - 5} more.` : ''));
    if (!outs.length) throw new HttpError(400, 'Paste at least one line.');
    res.status(201).json(await insertOuts(db, outs));
  });

  app.put('/api/outs/:id', adminOnly, async (req, res) => {
    const outId = id(req.params.id);
    const { lej, date } = outInput(req.body);
    if (!(await updateOut(db, outId, lej, date))) throw new HttpError(404, 'That previous out no longer exists.');
    res.json(await getOut(db, outId));
  });

  app.delete('/api/outs/:id', adminOnly, async (req, res) => {
    await deleteOut(db, id(req.params.id));
    res.status(204).end();
  });

  // ------------------------------------------------------------------------ runs

  // History is per user: users see only their own runs. Admins see everyone's, or one
  // user's with ?user=<id>.
  app.get('/api/runs', async (req, res) => {
    const user = me(res);
    const userId = user.role !== 'admin' ? user.id : req.query.user !== undefined ? id(req.query.user) : undefined;
    res.json((await listRuns(db, { userId })).map(runJson));
  });

  app.delete('/api/runs/:id', async (req, res) => {
    await findRun(req.params.id, res); // only your own, unless you're an admin
    await deleteRun(db, id(req.params.id));
    res.status(204).end();
  });

  // Lej Generator main screen
  app.post('/api/runs/main', async (req, res) => {
    const body = req.body ?? {};
    const err = validateMainInput(body);
    if (err) throw new HttpError(400, err);
    const d = await dataset(body.datasetId);
    const params = {
      lej: (body.lej as string[]).map(stripSpaces),
      catches: (body.catches as string[]).map(stripSpaces),
      htf: body.htf,
      prefix: safeFileName(String(body.prefix ?? ''), 'Lej'),
    };
    // Work through the data file block by block, then merge: unique-and-sorted of the
    // combined blocks is the same as unique-and-sorted of the whole file.
    const levels = matchLevels(params.lej.length);
    const r: Record<number, string[]> = Object.fromEntries(levels.map((l) => [l, [] as string[]]));
    for await (const block of datasetBlocks(db, d.id)) {
      const part = generateMatches(block, params);
      for (const l of levels) r[l].push(...part[l]);
    }
    for (const l of levels) r[l] = uniqueSorted(r[l]);
    const counts = Object.fromEntries(levels.map((l) => [l, r[l].length]));
    const run = await insertRun(
      db,
      { tool: 'main', userId: me(res).id, dataset: d, params, summary: { counts } },
      levels.map((level) => ({ level, lines: r[level] })),
    );
    res.status(201).json(runJson(run));
  });

  // Khiav 1 Lav Xuj
  app.post('/api/runs/one', async (req, res) => {
    const { datasetId, lej, htfDigits, htf } = req.body ?? {};
    const e1 = validateLej(lej);
    if (e1) throw new HttpError(400, `Lav Xuj ${e1}.`);
    const e2 = validateHTF(htfDigits);
    if (e2) throw new HttpError(400, `HTF ${e2}.`);
    if (!isHTF(htf)) throw new HttpError(400, 'Choose H, T or F.');
    const d = await dataset(datasetId);
    const params = { lej: stripSpaces(lej), htfDigits: stripSpaces(htfDigits), htf };
    let all: string[] = [];
    for await (const block of datasetBlocks(db, d.id)) all = all.concat(generateOneXuj(block, params.lej, params.htfDigits, htf));
    const matches = uniqueSorted(all);
    const run = await insertRun(db, { tool: 'one', userId: me(res).id, dataset: d, params, summary: { count: matches.length } }, [
      { level: 1, lines: matches },
    ]);
    res.status(201).json(runJson(run));
  });

  // Find Catch. Its output is as long as the data file, so it isn't stored:
  // downloading the run recomputes it from the saved inputs.
  app.post('/api/runs/find', async (req, res) => {
    const { datasetId, lej, outName } = req.body ?? {};
    const catchValue = String(req.body?.catch ?? '').trim();
    const e1 = validateLej(lej);
    if (e1) throw new HttpError(400, `20 tus lej tawm ${e1}.`);
    if (!/^\d+$/.test(catchValue)) throw new HttpError(400, 'Catch must be a number.');
    const d = await dataset(datasetId);
    const params = {
      lej: stripSpaces(lej),
      catch: Number(catchValue),
      outName: safeFileName(String(outName ?? ''), 'FindCatch', '.txt'),
    };
    // Check the data once now, so a bad line is reported here rather than as a broken download.
    for await (const block of datasetBlocks(db, d.id)) for (const _ of findCatch(block, params.lej, params.catch));
    const run = await insertRun(db, { tool: 'find', userId: me(res).id, dataset: d, params, summary: { lines: d.line_count } });
    res.status(201).json(runJson(run));
  });

  // ------------------------------------------------------------------ downloads

  /** A run the signed-in user may see: their own, or any run for an admin. */
  const findRun = async (raw: unknown, res: Response) => {
    const r = await getRun(db, id(raw));
    // Someone else's run looks the same as a missing one, so its existence isn't revealed.
    if (!r || (me(res).role !== 'admin' && r.user_id !== me(res).id)) throw new HttpError(404, 'That run no longer exists.');
    return runJson(r);
  };

  app.get('/api/runs/:id/download', async (req, res) => {
    const run = await findRun(req.params.id, res);
    if (run.tool === 'one') {
      attachment(res, oneXujFileName(run.params.htf), 'text/csv');
      return res.end(toPairsCsv(await runResults(db, run.id, 1)));
    }
    if (run.tool === 'find') {
      if (run.dataset_id === null) throw new HttpError(410, 'The data file for this run was deleted.');
      const fileId = run.dataset_id;
      const part = partOf(req, await countDatasetBlocks(db, fileId));
      attachment(res, run.params.outName, 'text/plain');
      if (part) res.setHeader('X-Part-Count', String(part.count));
      return streamLines(
        res,
        (async function* () {
          const blocks = part ? datasetBlocks(db, fileId, part.from, BLOCKS_PER_PART) : datasetBlocks(db, fileId);
          for await (const block of blocks) yield findCatch(block, run.params.lej, run.params.catch);
        })(),
      );
    }
    const level = Number(req.query.level);
    const levels = matchLevels(run.params.lej.length);
    if (!levels.includes(level)) throw new HttpError(400, `level must be ${levels.join(', ')}.`);
    attachment(res, `${run.params.prefix}_Match_${level}.csv`, 'text/csv');
    res.end(toPairsCsv(await runResults(db, run.id, level)));
  });

  app.get('/api/runs/:id/zip', async (req, res) => {
    const run = await findRun(req.params.id, res);
    if (run.tool !== 'main') throw new HttpError(400, 'Only Lej Generator runs have a .zip.');
    const zip = new JSZip();
    for (const level of matchLevels(run.params.lej.length)) {
      zip.file(`${run.params.prefix}_Match_${level}.csv`, toPairsCsv(await runResults(db, run.id, level)));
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
