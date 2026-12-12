// npm run db:check — confirms the database settings work and shows what's stored.
import { openDb } from './db.js';
import { dbConfig } from './env.js';

try {
  const cfg = dbConfig();
  console.log(`Connecting to ${cfg.label} …`);
  const started = Date.now();
  const db = await openDb();
  const count = async (sql: string) => Number((await db.execute(sql)).rows[0].n);
  console.log(`Connected in ${Date.now() - started} ms. Tables are ready.`);
  console.log(`  Previous outs: ${await count('SELECT COUNT(*) AS n FROM outs')}`);
  console.log(`  Data files:    ${await count("SELECT COUNT(*) AS n FROM data_files WHERE status = 'ready'")}`);
  console.log(`  Runs:          ${await count('SELECT COUNT(*) AS n FROM generate_runs')}`);
  if (!cfg.remote) console.log('\nUsing the local file. To use Turso, set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env.');
  db.close();
} catch (e) {
  console.error(`\nCould not connect: ${e instanceof Error ? e.message : e}`);
  console.error('Check the values in .env. TURSO_DATABASE_URL looks like libsql://<name>-<org>.turso.io');
  process.exit(1);
}
