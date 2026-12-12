// Connection settings. Values come from the environment, or from .env.local / .env in the
// project folder (`vercel env pull .env.local` writes the Turso values for you).
import { config } from 'dotenv';
import path from 'node:path';

config({ path: ['.env.local', '.env'], quiet: true });

export interface DbConfig {
  url: string;
  authToken?: string;
  /** Where the data lives, for messages. Never includes the token. */
  label: string;
  remote: boolean;
}

export function dbConfig(): DbConfig {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  if (url) {
    const remote = !url.startsWith('file:') && url !== ':memory:';
    if (remote && !authToken) {
      throw new Error(
        process.env.VERCEL
          ? 'TURSO_DATABASE_URL is set but TURSO_AUTH_TOKEN is missing in this Vercel project. Add it under Project > Settings > Environment Variables, then redeploy.'
          : 'TURSO_DATABASE_URL is set but TURSO_AUTH_TOKEN is missing. Add it to .env (see .env.example).',
      );
    }
    let label = url;
    try {
      label = remote ? `Turso (${new URL(url).host})` : url;
    } catch {
      // keep the raw value for an unusual URL
    }
    return { url, authToken, label, remote };
  }
  // On Vercel there is no lasting disk, so a local file would silently lose data.
  if (process.env.VERCEL) {
    throw new Error(
      `TURSO_DATABASE_URL is not set for this Vercel deployment (${process.env.VERCEL_ENV ?? 'unknown'} environment). ` +
        'Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN under Project > Settings > Environment Variables, then redeploy.',
    );
  }
  // No Turso settings: keep working offline with a local SQLite file.
  const file = path.resolve(process.env.LEJ_DB ?? path.join('data', 'lej.db'));
  return { url: `file:${file}`, label: `local file ${file}`, remote: false };
}
