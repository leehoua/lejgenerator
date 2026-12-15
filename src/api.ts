// Calls to the Express/SQLite server.
import type { HTF } from '../shared/lej';

export interface Dataset {
  id: number;
  name: string;
  /** 'session': a normal user's own file, kept only in this browser tab (never sent to the server). */
  source: 'upload' | 'lavxuj' | 'session';
  line_count: number;
  created_at: string;
}

export interface User {
  id: number;
  username: string;
  role: 'user' | 'admin';
  mustChangePassword: boolean;
  /** A disabled account can't log in. */
  disabled: boolean;
  created_at: string;
}

/** Fired when the server says the session is gone, so the app can show the login page. */
export const UNAUTHORIZED_EVENT = 'lej:unauthorized';

export interface Out {
  id: number;
  lej: string;
  draw_date: string;
  created_at: string;
}

export interface MainParams {
  lej: string[];
  catches: string[];
  htf: HTF;
  prefix: string;
}
export interface OneParams {
  lej: string;
  htfDigits: string;
  htf: HTF;
}
export interface FindParams {
  lej: string;
  catch: number;
  outName: string;
}

interface RunBase {
  id: number;
  /** Who ran it; null for runs saved before History was kept per user. */
  user_id: number | null;
  /** Their username, or null if that account was deleted (or user_id is null). */
  run_by: string | null;
  dataset_id: number | null;
  dataset_name: string;
  created_at: string;
}
export type Run =
  | (RunBase & { tool: 'main'; params: MainParams; summary: { counts: Record<number, number> } })
  | (RunBase & { tool: 'one'; params: OneParams; summary: { count: number } })
  | (RunBase & { tool: 'find'; params: FindParams; summary: { lines: number } });

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error('Can’t reach the server. Is it running? (npm run dev)');
  }
  if (res.status === 204) return undefined as T;
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status}).`);
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Bytes per upload request. Vercel refuses requests over 4.5 MB, so stay well under it. */
export const UPLOAD_PIECE_BYTES = 3 * 1024 * 1024;

/**
 * Upload a data file of any size: a few MB per request, each piece ending on a whole line.
 * `onProgress` gets 0–1. If anything fails, the half-made file is removed.
 */
async function uploadDataset(file: File, onProgress?: (done: number) => void, pieceBytes = UPLOAD_PIECE_BYTES): Promise<Dataset> {
  const { id } = await request<{ id: number }>('/api/datasets/uploads', json('POST', { name: file.name }));
  try {
    let offset = 0;
    let lines = 0;
    onProgress?.(0);
    while (offset < file.size) {
      let bytes = new Uint8Array(await file.slice(offset, offset + pieceBytes).arrayBuffer());
      if (offset + bytes.length < file.size) {
        const end = bytes.lastIndexOf(10); // last newline in this piece
        if (end < 0) throw new Error(`The file has a line longer than ${Math.round(pieceBytes / 1048576)} MB. Is it the right file?`);
        bytes = bytes.subarray(0, end + 1);
      }
      ({ lines } = await request<{ lines: number }>(`/api/datasets/uploads/${id}?after=${lines}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      }));
      offset += bytes.length;
      onProgress?.(offset / file.size);
    }
    return await request<Dataset>(`/api/datasets/uploads/${id}/finish`, { method: 'POST' });
  } catch (e) {
    fetch(`/api/datasets/uploads/${id}`, { method: 'DELETE' }).catch(() => {});
    throw e;
  }
}

export const api = {
  me: () => request<User>('/api/auth/me'),
  login: (username: string, password: string) => request<User>('/api/auth/login', json('POST', { username, password })),
  signup: (username: string, password: string) => request<User>('/api/auth/signup', json('POST', { username, password })),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  changePassword: (current: string, next: string) => request<User>('/api/auth/password', json('POST', { current, next })),
  users: () => request<User[]>('/api/users'),
  /** Admin: change a user's role, username or status. */
  updateUser: (id: number, changes: Partial<Pick<User, 'role' | 'username' | 'disabled'>>) => request<User>(`/api/users/${id}`, json('PATCH', changes)),
  resetPassword: (id: number, password: string) => request<void>(`/api/users/${id}/password`, json('POST', { password })),
  deleteUser: (id: number) => request<void>(`/api/users/${id}`, { method: 'DELETE' }),

  datasets: () => request<Dataset[]>('/api/datasets'),
  uploadDataset,
  deleteDataset: (id: number) => request<void>(`/api/datasets/${id}`, { method: 'DELETE' }),
  saveLavXuj: (start: number, end: number, name: string) =>
    request<Dataset>('/api/datasets/lavxuj', json('POST', { start, end, name })),

  outs: () => request<Out[]>('/api/outs'),
  addOut: (lej: string, date: string) => request<Out>('/api/outs', json('POST', { lej, date })),
  addOutsText: (text: string) => request<Out[]>('/api/outs/bulk', json('POST', { text })),
  updateOut: (id: number, lej: string, date: string) => request<Out>(`/api/outs/${id}`, json('PUT', { lej, date })),
  deleteOut: (id: number) => request<void>(`/api/outs/${id}`, { method: 'DELETE' }),

  /** Your own runs. Admins get everyone's, or one user's with `userId`. */
  runs: (userId?: number) => request<Run[]>(userId === undefined ? '/api/runs' : `/api/runs?user=${userId}`),
  deleteRun: (id: number) => request<void>(`/api/runs/${id}`, { method: 'DELETE' }),
  runMain: (datasetId: number, p: MainParams) => request<Run>('/api/runs/main', json('POST', { datasetId, ...p })),
  runOne: (datasetId: number, p: OneParams) => request<Run>('/api/runs/one', json('POST', { datasetId, ...p })),
  runFind: (datasetId: number, p: { lej: string; catch: string; outName: string }) =>
    request<Run>('/api/runs/find', json('POST', { datasetId, ...p })),
};

export const urls = {
  dataset: (id: number) => `/api/datasets/${id}/download`,
  run: (id: number, level?: number) => `/api/runs/${id}/download${level ? `?level=${level}` : ''}`,
  zip: (id: number) => `/api/runs/${id}/zip`,
};

/** SQLite stores UTC "YYYY-MM-DD HH:MM:SS"; show it in local time. */
export const formatDate = (s: string) =>
  new Date(s.replace(' ', 'T') + 'Z').toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${n === 1 ? word : word + 's'}`;
