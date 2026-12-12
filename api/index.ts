// Vercel runs this file as the app's server (a Vercel Function). vercel.json sends every
// /api/... request here; Vercel serves the built React app (dist/) itself.
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { dbConfig } from '../server/env.js';

let label = 'database';
let database: ReturnType<typeof openDb>;
try {
  label = dbConfig().label;
  database = openDb();
} catch (e) {
  database = Promise.reject(e);
}
// Keep an unhandled rejection from crashing the function before a request can report it.
database.catch(() => {});

export default createApp(database, label);
