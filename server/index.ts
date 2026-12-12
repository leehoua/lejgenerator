// Starts the API server. In production (after `npm run build`) it also serves the React app.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { dbConfig } from './env.js';

const fail = (e: unknown): never => {
  console.error(`Could not connect to the database: ${e instanceof Error ? e.message : e}`);
  console.error('Check TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env, or run: npm run db:check');
  process.exit(1);
};
let cfg: ReturnType<typeof dbConfig> | undefined;
try {
  cfg = dbConfig();
} catch (e) {
  fail(e);
}
const db = await openDb().catch(fail);
const app = createApp(db, cfg!.label);
const port = Number(process.env.PORT ?? 3001);

const dist = path.resolve('dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(port, () => {
  console.log(`Lej Generator API on http://localhost:${port}  (database: ${cfg!.label})`);
});

process.on('SIGINT', () => {
  db.close();
  process.exit(0);
});
