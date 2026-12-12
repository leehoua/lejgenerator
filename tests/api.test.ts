// End-to-end API tests on a real (temporary) SQLite database: upload a data file, run every
// tool through HTTP, and compare the downloaded files with the original Python output.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import JSZip from 'jszip';
import ref from './fixtures/python-reference.json';
import { createApp } from '../server/app';
import { openDb, type DB } from '../server/db';
import { findCatch, generateMatches, lavXuj, toPairsCsv, type HTF } from '../shared/lej';

let db: DB;
let server: Server;
let base: string;
let datasetId: number;

const api = async (path: string, init?: RequestInit) => {
  const res = await fetch(base + path, init);
  return { res, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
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
    const zipRes = await fetch(`${base}/api/runs/${run.id}/zip`);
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

    const c = ref.main[2];
    const expected = generateMatches(lines, { lej: c.lej, catches: c.catches, htf: c.htf as HTF });
    const { body: run } = await post('/api/runs/main', { datasetId: up.body.id, lej: c.lej, catches: c.catches, htf: c.htf, prefix: 'Big' });
    for (const level of [2, 3, 4, 5]) {
      expect((await api(`/api/runs/${run.id}/download?level=${level}`)).body).toBe(toPairsCsv(expected[level]));
    }
    const f = await post('/api/runs/find', { datasetId: up.body.id, lej: c.lej[0], catch: '4', outName: 'big' });
    expect((await api(`/api/runs/${f.body.id}/download`)).body).toBe([...findCatch(lines, c.lej[0], 4)].join(''));

    for (const r of [run, f.body]) await api(`/api/runs/${r.id}`, { method: 'DELETE' });
    await api(`/api/datasets/${up.body.id}`, { method: 'DELETE' });
  }, 60_000);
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
    const zip = await JSZip.loadAsync(await (await fetch(`${base}/api/runs/${run.id}/zip`)).arrayBuffer());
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
