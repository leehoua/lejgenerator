// End-to-end API tests on a real (temporary) SQLite database: upload a data file, run every
// tool through HTTP, and compare the downloaded files with the original Python output.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import JSZip from 'jszip';
import ref from './fixtures/python-reference.json';
import { createApp } from '../server/app';
import { openDb, type DB } from '../server/db';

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
const uploadText = (name: string, text: string) => {
  const fd = new FormData();
  fd.append('file', new Blob([text], { type: 'text/plain' }), name);
  return api('/api/datasets', { method: 'POST', body: fd });
};

beforeAll(async () => {
  db = openDb(':memory:');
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
    const { body: ds } = await post('/api/datasets/lavxuj', { start, end, name: 'pairs' });
    expect(ds.line_count).toBe(c.out.split('\n').length - 1);
    expect((await api(`/api/datasets/${ds.id}/download`)).body).toBe(c.out);
    expect((await api(`/api/lavxuj/download?start=${start}&end=${end}`)).body).toBe(c.out);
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
    expect(db.prepare('SELECT COUNT(*) FROM dataset_lines WHERE dataset_id = ?').pluck().get(datasetId)).toBe(0);
    // Stored results still download; Find Catch needs its data file.
    const main = runs.find((r: { tool: string }) => r.tool === 'main');
    expect((await api(`/api/runs/${main.id}/download?level=2`)).res.status).toBe(200);
    expect((await api(`/api/runs/${find.id}/download`)).res.status).toBe(410);

    await api(`/api/runs/${main.id}`, { method: 'DELETE' });
    expect(db.prepare('SELECT COUNT(*) FROM run_results WHERE run_id = ?').pluck().get(main.id)).toBe(0);
  });
});
