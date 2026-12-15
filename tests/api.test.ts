// End-to-end API tests on a real (temporary) SQLite database: upload a data file, run every
// tool through HTTP, and compare the downloaded files with the original Python output.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import JSZip from 'jszip';
import ref from './fixtures/python-reference.json';
import { createApp } from '../server/app';
import { openDb, type DB } from '../server/db';
import { seedDefaultAdmin } from '../server/auth';
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findCatch, generateMatches, lavXuj, toPairsCsv, type HTF } from '../shared/lej';
import { api as client } from '../src/api';

let db: DB;
let server: Server;
let base: string;
let datasetId: number;

/** The signed-in session cookie used by api(); tests start signed in as the default admin. */
let cookie = '';
const api = async (path: string, init: RequestInit = {}, as = cookie) => {
  const headers = new Headers(init.headers);
  if (as) headers.set('Cookie', as);
  const res = await fetch(base + path, { ...init, headers });
  return { res, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
};
const signIn = async (path: string, username: string, password: string) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  const set = res.headers.get('set-cookie') ?? '';
  return { res, body: await res.json(), cookie: set.split(';')[0] };
};
const post = (path: string, body: unknown) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const countRows = async (sql: string, ...args: number[]) => Number((await db.execute({ sql, args })).rows[0].n);
const uploadText = (name: string, text: string) => {
  const fd = new FormData();
  fd.append('file', new Blob([text], { type: 'text/plain' }), name);
  return api('/api/datasets', { method: 'POST', body: fd });
};

beforeAll(async () => {
  db = await openDb(':memory:');
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const admin = await signIn('/api/auth/login', 'adminuser', 'adminpassword');
  expect(admin.res.status).toBe(200);
  cookie = admin.cookie;
  // Windows line endings, to check they're handled like the Python version
  const { res, body } = await uploadText('combo.txt', ref.data.replace(/\n/g, '\r\n'));
  expect(res.status).toBe(201);
  datasetId = body.id;
});

afterAll(() => {
  server.close();
  db.close();
});

describe('data files', () => {
  it('stores every line of the upload', async () => {
    const { body } = await api('/api/datasets');
    expect(body[0]).toMatchObject({ name: 'combo.txt', source: 'upload', line_count: 10475 });
    const dl = await api(`/api/datasets/${datasetId}/download`);
    expect(dl.body).toBe(ref.data);
  });

  it('refuses a second data file with the same name', async () => {
    const dup = await uploadText('COMBO.txt', 'BCD\n');
    expect(dup.res.status).toBe(409);
    expect(dup.body.error).toMatch(/already exists/);
    const lav = await post('/api/datasets/lavxuj', { start: 1, end: 1, name: 'combo' });
    expect(lav.res.status).toBe(409);
    expect((await api('/api/datasets')).body.filter((d: { name: string }) => d.name.toLowerCase() === 'combo.txt').length).toBe(1);
  });

  it('rejects an empty file', async () => {
    const { res } = await uploadText('empty.txt', '\n\n');
    expect(res.status).toBe(400);
  });
});

describe('tools match the Python version through the API', () => {
  it.each(ref.main.map((c, i) => [i, c] as const))('Lej Generator case %i (+ zip)', async (_, c) => {
    const { res, body: run } = await post('/api/runs/main', {
      datasetId,
      lej: c.lej,
      catches: c.catches,
      htf: c.htf,
      prefix: 'Lej',
    });
    expect(res.status).toBe(201);
    for (const [i, level] of [2, 3, 4, 5].entries()) {
      const dl = await api(`/api/runs/${run.id}/download?level=${level}`);
      expect(dl.res.headers.get('content-disposition')).toContain(`Lej_Match_${level}.csv`);
      expect(dl.body).toBe(c.csv[i]);
      expect(run.summary.counts[level]).toBe(c.csv[i].split('\n').length - 2);
    }
    const zipRes = await fetch(`${base}/api/runs/${run.id}/zip`, { headers: { Cookie: cookie } });
    const zip = await JSZip.loadAsync(await zipRes.arrayBuffer());
    expect(await Promise.all([2, 3, 4, 5].map((l) => zip.file(`Lej_Match_${l}.csv`)!.async('string')))).toEqual(c.csv);
  });

  it.each(ref.one.map((c) => [c.htf, c] as const))('Khiav 1 Lav Xuj %s', async (_, c) => {
    const { body: run } = await post('/api/runs/one', { datasetId, lej: c.lej, htfDigits: c.catch, htf: c.htf });
    const dl = await api(`/api/runs/${run.id}/download`);
    expect(dl.body).toBe(c.csv);
  });

  it.each(ref.find.map((c) => [c.catch, c] as const))('Find Catch %i', async (_, c) => {
    const { body: run } = await post('/api/runs/find', { datasetId, lej: c.lej, catch: String(c.catch), outName: 'out' });
    const dl = await api(`/api/runs/${run.id}/download`);
    expect(dl.res.headers.get('content-disposition')).toContain('out.txt');
    expect(dl.body).toBe(c.out);
  });

  it.each(ref.pairs.map((c) => [c.start, c.end, c] as const))('Generate Lav-Xuj %i..%i', async (start, end, c) => {
    const { body: ds } = await post('/api/datasets/lavxuj', { start, end, name: `pairs-${start}-${end}` });
    expect(ds.line_count).toBe(c.out.split('\n').length - 1);
    expect((await api(`/api/datasets/${ds.id}/download`)).body).toBe(c.out);
    expect((await api(`/api/lavxuj/download?start=${start}&end=${end}`)).body).toBe(c.out);
  });
});

describe('large data files (several compressed blocks)', () => {
  it('gives the same results as running the whole file at once', async () => {
    const lines = [...lavXuj(5, 6)]; // 219,604 lines, about 1.3 MB: 3 blocks
    const text = lines.join('\n') + '\n';
    const up = await uploadText('big.txt', text);
    expect(up.body.line_count).toBe(lines.length);
    expect(await countRows('SELECT COUNT(*) AS n FROM data_file_blocks WHERE file_id = ?', up.body.id)).toBeGreaterThan(1);
    expect((await api(`/api/datasets/${up.body.id}/download`)).body).toBe(text);
    // In parts, as the browser downloads it (Vercel sends at most 4.5 MB per request)
    const first = await api(`/api/datasets/${up.body.id}/download?part=0`);
    const parts = Number(first.res.headers.get('x-part-count'));
    expect(parts).toBeGreaterThan(0);
    let joined = first.body as string;
    for (let i = 1; i < parts; i++) joined += (await api(`/api/datasets/${up.body.id}/download?part=${i}`)).body;
    expect(joined).toBe(text);
    expect((await api(`/api/datasets/${up.body.id}/download?part=${parts}`)).res.status).toBe(400);

    const c = ref.main[2];
    const expected = generateMatches(lines, { lej: c.lej, catches: c.catches, htf: c.htf as HTF });
    const { body: run } = await post('/api/runs/main', { datasetId: up.body.id, lej: c.lej, catches: c.catches, htf: c.htf, prefix: 'Big' });
    for (const level of [2, 3, 4, 5]) {
      expect((await api(`/api/runs/${run.id}/download?level=${level}`)).body).toBe(toPairsCsv(expected[level]));
    }
    const f = await post('/api/runs/find', { datasetId: up.body.id, lej: c.lej[0], catch: '4', outName: 'big' });
    expect((await api(`/api/runs/${f.body.id}/download`)).body).toBe([...findCatch(lines, c.lej[0], 4)].join(''));
    const fParts = Number((await api(`/api/runs/${f.body.id}/download?part=0`)).res.headers.get('x-part-count'));
    let fJoined = '';
    for (let i = 0; i < fParts; i++) fJoined += (await api(`/api/runs/${f.body.id}/download?part=${i}`)).body;
    expect(fJoined).toBe([...findCatch(lines, c.lej[0], 4)].join(''));

    for (const r of [run, f.body]) await api(`/api/runs/${r.id}`, { method: 'DELETE' });
    await api(`/api/datasets/${up.body.id}`, { method: 'DELETE' });
  }, 60_000);
});

describe('History is per user', () => {
  it('shows users only their own runs, and admins everyone\'s', async () => {
    const a = await signIn('/api/auth/signup', 'histA', 'password123');
    const b = await signIn('/api/auth/signup', 'histB', 'password123');
    const c = ref.main[0];
    const runAs = (as: string) =>
      api('/api/runs/main', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ datasetId, lej: c.lej, catches: c.catches, htf: c.htf, prefix: 'H' }) }, as);
    const runA = (await runAs(a.cookie)).body;
    const runB = (await runAs(b.cookie)).body;
    expect(runA.user_id).toBe(a.body.id);
    expect(runA.run_by).toBe('histA');

    const listA = (await api('/api/runs', {}, a.cookie)).body as { id: number }[];
    expect(listA.map((r) => r.id)).toEqual([runA.id]);
    // ?user is ignored for normal users: still only their own
    expect(((await api(`/api/runs?user=${b.body.id}`, {}, a.cookie)).body as { id: number }[]).map((r) => r.id)).toEqual([runA.id]);

    // Someone else's run can't be downloaded, zipped or deleted, and looks missing
    expect((await api(`/api/runs/${runB.id}/download?level=2`, {}, a.cookie)).res.status).toBe(404);
    expect((await api(`/api/runs/${runB.id}/zip`, {}, a.cookie)).res.status).toBe(404);
    expect((await api(`/api/runs/${runB.id}`, { method: 'DELETE' }, a.cookie)).res.status).toBe(404);
    expect((await api(`/api/runs/${runA.id}/download?level=2`, {}, a.cookie)).res.status).toBe(200);

    // Admins see both, can filter by user, and can open anyone's run
    const all = (await api('/api/runs')).body as { id: number; run_by: string }[];
    expect(all.find((r) => r.id === runA.id)?.run_by).toBe('histA');
    expect(all.find((r) => r.id === runB.id)?.run_by).toBe('histB');
    expect(((await api(`/api/runs?user=${b.body.id}`)).body as { id: number }[]).map((r) => r.id)).toEqual([runB.id]);
    expect((await api(`/api/runs/${runA.id}/download?level=2`)).res.status).toBe(200);

    // A user deletes their own run; after the account is deleted, admins still see its runs
    expect((await api(`/api/runs/${runA.id}`, { method: 'DELETE' }, a.cookie)).res.status).toBe(204);
    await api(`/api/users/${b.body.id}`, { method: 'DELETE' });
    const after = (await api('/api/runs')).body as { id: number; run_by: string | null; user_id: number }[];
    expect(after.find((r) => r.id === runB.id)).toMatchObject({ user_id: b.body.id, run_by: null });
    await api(`/api/runs/${runB.id}`, { method: 'DELETE' });
    await api(`/api/users/${a.body.id}`, { method: 'DELETE' });
  });

  it('adds the user column to a database made before History was per user', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lej-')), 'old-runs.db');
    const old = createClient({ url: `file:${file}` });
    await old.execute(`CREATE TABLE generate_runs (id INTEGER PRIMARY KEY, tool TEXT NOT NULL, file_id INTEGER,
      file_name TEXT NOT NULL, params TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    await old.execute(`INSERT INTO generate_runs (tool, file_name, params, summary) VALUES ('find', 'x.txt', '{}', '{}')`);
    old.close();
    const upgraded = await openDb(`file:${file}`);
    const rows = (await upgraded.execute('SELECT id, user_id FROM generate_runs')).rows;
    expect(rows.map((r) => r.user_id)).toEqual([null]); // old runs: admins only
    upgraded.close();
  });
});

describe('Generate Lav-Xuj end length', () => {
  it('refuses an end length over 15 when saving and when downloading', async () => {
    const save = await post('/api/datasets/lavxuj', { start: 1, end: 16, name: 'too-long' });
    expect(save.res.status).toBe(400);
    expect(save.body.error).toMatch(/15 at most/);
    const dl = await api('/api/lavxuj/download?start=1&end=16');
    expect(dl.res.status).toBe(400);
    expect((await api('/api/datasets')).body.some((d: { name: string }) => d.name.startsWith('too-long'))).toBe(false);
  });
});

describe('downloading a large data file in parts', () => {
  it('splits a 6 MB file into parts under Vercel\'s 4.5 MB limit that join back exactly', async () => {
    const text = [...lavXuj(6, 7)].join('\n') + '\n'; // about 6.4 MB
    const up = await uploadText('six-mb.txt', text);
    const first = await api(`/api/datasets/${up.body.id}/download?part=0`);
    const parts = Number(first.res.headers.get('x-part-count'));
    expect(parts).toBeGreaterThan(1);
    const bodies = [first.body as string];
    for (let i = 1; i < parts; i++) bodies.push((await api(`/api/datasets/${up.body.id}/download?part=${i}`)).body);
    for (const b of bodies) expect(Buffer.byteLength(b)).toBeLessThan(4.5e6);
    expect(bodies.join('')).toBe(text);
    expect(first.res.headers.get('content-disposition')).toContain('six-mb.txt');
    expect(first.res.headers.get('content-type')).toContain('text/plain');
    await api(`/api/datasets/${up.body.id}`, { method: 'DELETE' });
  }, 60_000);
});

describe('uploading in pieces (for files over Vercel\'s 4.5 MB request limit)', () => {
  /** Run the browser's upload code against the test server, signed in with `as`. */
  const browserUpload = async (file: File, pieceBytes: number, as = cookie) => {
    const realFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = (input, init = {}) => {
      requests++;
      const headers = new Headers(init.headers);
      headers.set('Cookie', as);
      return realFetch(base + String(input), { ...init, headers });
    };
    const progress: number[] = [];
    try {
      const ds = await client.uploadDataset(file, (p) => progress.push(p), pieceBytes);
      return { ds, progress, requests };
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  it('stores a file sent in many pieces exactly as one upload would', async () => {
    const lines = [...lavXuj(5, 6)]; // about 1.3 MB
    // BOM, Windows line endings and a missing final newline, like a real-world file
    const text = '\uFEFF' + lines.join('\r\n');
    const { ds, progress, requests } = await browserUpload(new File([text], 'pieces.txt'), 100 * 1024);
    expect(requests).toBeGreaterThan(10);
    expect(progress.at(-1)).toBe(1);
    expect(ds.name).toBe('pieces.txt');
    expect(ds.line_count).toBe(lines.length);
    expect((await api(`/api/datasets/${ds.id}/download`)).body).toBe(lines.join('\n') + '\n');
    await api(`/api/datasets/${ds.id}`, { method: 'DELETE' });
  }, 60_000);

  it('refuses a repeated piece, duplicate names, empty files and normal users', async () => {
    const start = await post('/api/datasets/uploads', { name: 'retry.txt' });
    expect(start.res.status).toBe(201);
    const piece = (after: number) =>
      api(`/api/datasets/uploads/${start.body.id}?after=${after}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: 'BCD\nEFG\n' });
    expect((await piece(0)).body.lines).toBe(2);
    expect((await piece(0)).res.status).toBe(409); // sent twice: not stored twice
    expect((await piece(2)).body.lines).toBe(4);
    // hidden until finished
    expect((await api('/api/datasets')).body.some((d: { name: string }) => d.name === 'retry.txt')).toBe(false);
    const done = await post(`/api/datasets/uploads/${start.body.id}/finish`, {});
    expect(done.body.line_count).toBe(4);
    expect((await post('/api/datasets/uploads', { name: 'RETRY.txt' })).res.status).toBe(409);
    await api(`/api/datasets/${done.body.id}`, { method: 'DELETE' });

    const empty = await post('/api/datasets/uploads', { name: 'empty.txt' });
    expect((await post(`/api/datasets/uploads/${empty.body.id}/finish`, {})).body.error).toMatch(/empty/);

    const su = await signIn('/api/auth/signup', 'uploader', 'password123');
    await expect(browserUpload(new File(['BCD\n'], 'nope.txt'), 1024, su.cookie)).rejects.toThrow(/Only an admin/);
  });

  it('removes a half-finished upload when one piece fails', async () => {
    const before = await countRows("SELECT COUNT(*) AS n FROM data_files WHERE status = 'importing'");
    const oneLongLine = 'B'.repeat(5000);
    await expect(browserUpload(new File([oneLongLine + '\nCD\n'], 'long.txt'), 1024)).rejects.toThrow(/longer than/);
    await new Promise((r) => setTimeout(r, 100)); // the clean-up request is not awaited
    expect(await countRows("SELECT COUNT(*) AS n FROM data_files WHERE status = 'importing'")).toBe(before);
  });
});

describe('accounts and roles', () => {
  it('requires signing in for everything except health and sign-in', async () => {
    expect((await api('/api/outs', {}, '')).res.status).toBe(401);
    expect((await api('/api/health', {}, '')).res.status).toBe(200);
  });

  it('has the default admin, flagged to change the password', async () => {
    const meRes = await api('/api/auth/me');
    expect(meRes.body).toMatchObject({ username: 'adminuser', role: 'admin', mustChangePassword: true });
    expect((await signIn('/api/auth/login', 'adminuser', 'wrong-password')).res.status).toBe(401);
  });

  it('signs up new people as normal users, who can generate but not manage data files', async () => {
    const su = await signIn('/api/auth/signup', 'Maiv', 'password123');
    expect(su.res.status).toBe(201);
    expect(su.body).toMatchObject({ username: 'Maiv', role: 'user' });
    expect((await signIn('/api/auth/signup', 'maiv', 'password123')).res.status).toBe(409); // names ignore case
    expect((await signIn('/api/auth/signup', 'x', 'password123')).res.status).toBe(400);
    expect((await signIn('/api/auth/signup', 'someone', 'short')).res.status).toBe(400);
    const user = su.cookie;

    expect((await api('/api/datasets', {}, user)).res.status).toBe(200);
    const fd = new FormData();
    fd.append('file', new Blob(['BCD\n']), 'mine.txt');
    expect((await api('/api/datasets', { method: 'POST', body: fd }, user)).res.status).toBe(403);
    expect((await api(`/api/datasets/${datasetId}`, { method: 'DELETE' }, user)).res.status).toBe(403);
    expect((await api('/api/lavxuj/download?start=1&end=1', {}, user)).res.status).toBe(403);
    expect((await api('/api/users', {}, user)).res.status).toBe(403);
    // Previous outs: users can read them to fill rows, but not change them.
    expect((await api('/api/outs', {}, user)).res.status).toBe(200);
    const json = { 'Content-Type': 'application/json' };
    const newOut = JSON.stringify({ lej: '1'.repeat(20), date: '01/25/2026' });
    expect((await api('/api/outs', { method: 'POST', headers: json, body: newOut }, user)).res.status).toBe(403);
    expect((await api('/api/outs/bulk', { method: 'POST', headers: json, body: JSON.stringify({ text: '11111111111111111111 01/25/2026' }) }, user)).res.status).toBe(403);
    expect((await api('/api/outs/1', { method: 'PUT', headers: json, body: newOut }, user)).res.status).toBe(403);
    expect((await api('/api/outs/1', { method: 'DELETE' }, user)).res.status).toBe(403);
    const c = ref.main[0];
    const run = await api('/api/runs/main', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasetId, lej: c.lej, catches: c.catches, htf: c.htf, prefix: 'U' }),
    }, user);
    expect(run.res.status).toBe(201);
    await api(`/api/runs/${run.body.id}`, { method: 'DELETE' });

    const logout = await api('/api/auth/logout', { method: 'POST' }, user);
    expect(logout.res.status).toBe(204);
    expect((await api('/api/auth/me', {}, user)).res.status).toBe(401);
  });

  it('lets the admin manage accounts, and keeps at least one admin', async () => {
    const users = (await api('/api/users')).body;
    const maiv = users.find((u: { username: string }) => u.username === 'Maiv');
    const self = users.find((u: { username: string }) => u.username === 'adminuser');
    const patch = (uid: number, role: string) => api(`/api/users/${uid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) });
    expect((await patch(maiv.id, 'admin')).body.role).toBe('admin');
    expect((await patch(maiv.id, 'user')).body.role).toBe('user');
    expect((await patch(self.id, 'user')).res.status).toBe(400);
    expect((await api(`/api/users/${self.id}`, { method: 'DELETE' })).res.status).toBe(400);

    const reset = await post(`/api/users/${maiv.id}/password`, { password: 'temporary123' });
    expect(reset.res.status).toBe(204);
    const again = await signIn('/api/auth/login', 'maiv', 'temporary123');
    expect(again.body).toMatchObject({ role: 'user', mustChangePassword: true });
    expect((await api(`/api/users/${maiv.id}`, { method: 'DELETE' })).res.status).toBe(204);
    expect((await signIn('/api/auth/login', 'maiv', 'temporary123')).res.status).toBe(401);
  });

  it('disables and re-enables an account', async () => {
    const su = await signIn('/api/auth/signup', 'nengxee', 'password123');
    const uid = su.body.id;
    const patch = (body: unknown, as = cookie) => api(`/api/users/${uid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, as);
    expect(su.body.disabled).toBe(false);

    expect((await patch({ disabled: true })).body.disabled).toBe(true);
    expect((await api('/api/auth/me', {}, su.cookie)).res.status).toBe(401); // logged out straight away
    const blocked = await signIn('/api/auth/login', 'nengxee', 'password123');
    expect(blocked.res.status).toBe(403);
    expect(blocked.body.error).toMatch(/disabled/);
    expect(blocked.cookie).toBe('');
    // A wrong password still gets the usual answer, so nobody learns the account exists.
    expect((await signIn('/api/auth/login', 'nengxee', 'wrong-pass')).body.error).toBe('Wrong username or password.');

    expect((await patch({ disabled: false })).body.disabled).toBe(false);
    expect((await signIn('/api/auth/login', 'nengxee', 'password123')).res.status).toBe(200);

    const self = (await api('/api/users')).body.find((u: { username: string }) => u.username === 'adminuser');
    const selfPatch = await api(`/api/users/${self.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ disabled: true }) });
    expect(selfPatch.res.status).toBe(400);
    expect((await patch({ disabled: 'yes' })).res.status).toBe(400);
    // Normal users can't change anyone's status, their own included.
    const fresh = await signIn('/api/auth/login', 'nengxee', 'password123');
    expect((await patch({ disabled: true }, fresh.cookie)).res.status).toBe(403);
    await api(`/api/users/${uid}`, { method: 'DELETE' });
  });

  it('lets only admins change a username', async () => {
    const su = await signIn('/api/auth/signup', 'kia', 'password123');
    const other = await signIn('/api/auth/signup', 'tou', 'password123');
    const rename = (uid: number, username: string, as = cookie) =>
      api(`/api/users/${uid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username }) }, as);

    expect((await rename(su.body.id, 'kia.vang', su.cookie)).res.status).toBe(403); // not even their own
    expect((await rename(su.body.id, 'TOU')).res.status).toBe(409); // taken, ignoring case
    expect((await rename(su.body.id, 'x')).res.status).toBe(400);
    const done = await rename(su.body.id, ' kia.vang ');
    expect(done.body.username).toBe('kia.vang');
    expect((await signIn('/api/auth/login', 'kia', 'password123')).res.status).toBe(401);
    expect((await signIn('/api/auth/login', 'kia.vang', 'password123')).res.status).toBe(200);
    expect((await api('/api/auth/me', {}, su.cookie)).body.username).toBe('kia.vang'); // still signed in
    expect((await rename(su.body.id, 'KIA.VANG')).body.username).toBe('KIA.VANG'); // own name, new case
    for (const u of [su, other]) await api(`/api/users/${u.body.id}`, { method: 'DELETE' });
  });

  it("doesn't bring back the default admin after it is renamed", async () => {
    const self = (await api('/api/users')).body.find((u: { username: string }) => u.username === 'adminuser');
    const rename = (username: string) =>
      api(`/api/users/${self.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username }) });
    expect((await rename('owner')).body.username).toBe('owner');
    await seedDefaultAdmin(db); // what every server start does
    expect((await signIn('/api/auth/login', 'adminuser', 'adminpassword')).res.status).toBe(401);
    expect((await rename('adminuser')).body.username).toBe('adminuser');
  });

  it('adds the status column to a database made before it existed', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lej-')), 'old.db');
    const old = createClient({ url: `file:${file}` });
    await old.execute(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    await old.execute("INSERT INTO users (username, password_hash, role) VALUES ('olduser', 'x', 'admin')");
    old.close();
    const upgraded = await openDb(`file:${file}`);
    const rows = (await upgraded.execute('SELECT username, disabled FROM users')).rows;
    expect(rows.map((r) => [r.username, Number(r.disabled)])).toEqual([['olduser', 0]]); // no default admin added
    upgraded.close();
  });

  it('changes a password and clears the change-password flag', async () => {
    const su = await signIn('/api/auth/signup', 'pao', 'firstpass1');
    const change = (current: string, next: string) =>
      api('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current, next }) }, su.cookie);
    expect((await change('wrong', 'secondpass2')).res.status).toBe(400);
    expect((await change('firstpass1', 'secondpass2')).body.mustChangePassword).toBe(false);
    expect((await signIn('/api/auth/login', 'pao', 'secondpass2')).res.status).toBe(200);
  });
});

describe('previous outs', () => {
  it('saves, lists newest first, edits and deletes', async () => {
    const a = await post('/api/outs', { lej: '1234567891 2345678900', date: '01/25/2026' });
    expect(a.res.status).toBe(201);
    expect(a.body).toMatchObject({ lej: '12345678912345678900', draw_date: '2026-01-25' });
    const b = await post('/api/outs', { lej: '12345678912345678900', date: '2026-02-26' });
    expect((await api('/api/outs')).body.map((o: { draw_date: string }) => o.draw_date)).toEqual(['2026-02-26', '2026-01-25']);
    const edited = await api(`/api/outs/${a.body.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lej: '0'.repeat(20), date: '1/2/2026' }),
    });
    expect(edited.body).toMatchObject({ lej: '0'.repeat(20), draw_date: '2026-01-02' });
    for (const o of [a.body, b.body]) await api(`/api/outs/${o.id}`, { method: 'DELETE' });
    expect((await api('/api/outs')).body).toEqual([]);
  });

  it('adds many pasted lines at once, or none if a line is wrong', async () => {
    const ok = await post('/api/outs/bulk', { text: '12345678912345678900 01/25/2026\n02/26/2026\t12345 67891 23456 78900\n\n' });
    expect(ok.res.status).toBe(201);
    expect(ok.body.length).toBe(2);
    const bad = await post('/api/outs/bulk', { text: '12345678912345678900 01/25/2026\n123 02/30/2026' });
    expect(bad.res.status).toBe(400);
    expect(bad.body.error).toMatch(/Line 2/);
    expect((await api('/api/outs')).body.length).toBe(2);
    for (const o of ok.body) await api(`/api/outs/${o.id}`, { method: 'DELETE' });
  });

  it('rejects a bad out or date', async () => {
    expect((await post('/api/outs', { lej: '123', date: '01/25/2026' })).body.error).toMatch(/too short/);
    expect((await post('/api/outs', { lej: '1'.repeat(20), date: '13/40/2026' })).body.error).toMatch(/valid date/);
  });
});

describe('row count', () => {
  it('runs 3 rows and only offers Match 2 and 3', async () => {
    const c = ref.main[0];
    const { res, body: run } = await post('/api/runs/main', {
      datasetId, lej: c.lej.slice(2), catches: c.catches.slice(2), htf: c.htf, prefix: 'Three',
    });
    expect(res.status).toBe(201);
    expect(Object.keys(run.summary.counts)).toEqual(['2', '3']);
    expect((await api(`/api/runs/${run.id}/download?level=3`)).body).toBe(c.csv[1]);
    expect((await api(`/api/runs/${run.id}/download?level=4`)).res.status).toBe(400);
    const zip = await JSZip.loadAsync(await (await fetch(`${base}/api/runs/${run.id}/zip`, { headers: { Cookie: cookie } })).arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(['Three_Match_2.csv', 'Three_Match_3.csv']);
    await api(`/api/runs/${run.id}`, { method: 'DELETE' });
  });

  it('rejects 1 row or more than 10', async () => {
    const one = await post('/api/runs/main', { datasetId, lej: ['1'.repeat(20)], catches: ['123'], htf: 'H' });
    expect(one.body.error).toMatch(/Between 2 and 10 rows/);
    const eleven = await post('/api/runs/main', { datasetId, lej: Array(11).fill('1'.repeat(20)), catches: Array(11).fill('123'), htf: 'H' });
    expect(eleven.res.status).toBe(400);
  });
});

describe('validation and history', () => {
  it('rejects bad input with a message', async () => {
    const short = await post('/api/runs/main', { datasetId, lej: ['123', '', '', '', ''], catches: [], htf: 'H' });
    expect(short.res.status).toBe(400);
    const bad = await post('/api/runs/one', { datasetId, lej: '1'.repeat(20), htfDigits: '12', htf: 'H' });
    expect(bad.body.error).toMatch(/3 digits/);
    const big = await post('/api/datasets/lavxuj', { start: 1, end: 12 });
    expect(big.body.error).toMatch(/Download only/);
  });

  it('reports a letter outside B–U in the data', async () => {
    const { body: ds } = await uploadText('bad.txt', 'BCD\nAXZ\n');
    const r = await post('/api/runs/one', { datasetId: ds.id, lej: '1'.repeat(20), htfDigits: '123', htf: 'H' });
    expect(r.res.status).toBe(400);
    expect(r.body.error).toMatch(/"A".*outside B–U/);
  });

  it('keeps runs in history and cleans up when a data file is deleted', async () => {
    const runs = (await api('/api/runs')).body;
    expect(runs.length).toBe(ref.main.length + ref.one.length + ref.find.length);
    const find = runs.find((r: { tool: string }) => r.tool === 'find');

    await api(`/api/datasets/${datasetId}`, { method: 'DELETE' });
    expect(await countRows('SELECT COUNT(*) AS n FROM data_file_blocks WHERE file_id = ?', datasetId)).toBe(0);
    // Stored results still download; Find Catch needs its data file.
    const main = runs.find((r: { tool: string }) => r.tool === 'main');
    expect((await api(`/api/runs/${main.id}/download?level=2`)).res.status).toBe(200);
    expect((await api(`/api/runs/${find.id}/download`)).res.status).toBe(410);

    await api(`/api/runs/${main.id}`, { method: 'DELETE' });
    expect(await countRows('SELECT COUNT(*) AS n FROM run_blocks WHERE run_id = ?', main.id)).toBe(0);
  });
});
