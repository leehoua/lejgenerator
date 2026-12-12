// Starts the API server. In production (after `npm run build`) it also serves the React app.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { openDb } from './db';

const db = openDb();
const app = createApp(db);
const port = Number(process.env.PORT ?? 3001);

const dist = path.resolve('dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(port, () => {
  console.log(`Lej Generator API on http://localhost:${port}  (database: ${db.name})`);
});

process.on('SIGINT', () => {
  db.close();
  process.exit(0);
});
