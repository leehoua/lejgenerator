// Downloads. Files are fetched (in parts when large, because Vercel sends at most 4.5 MB
// per request), put together in the browser and then saved. The app never opens an API
// link directly, so an error shows as a message instead of being saved as a .json file.
import { UNAUTHORIZED_EVENT } from './api';

export interface FileResult {
  blob: Blob;
  name: string;
}

/** The file name from a Content-Disposition header, if it has one. */
function headerName(res: Response) {
  return /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
}

async function fetchOk(url: string) {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error('Can’t reach the server. Check your connection and try again.');
  }
  if (res.ok) return res;
  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  const body = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : null;
  throw new Error(body?.error ?? `The download failed (error ${res.status}). Try again.`);
}

/** Fetch a file from the server, part by part when the server splits it. `onProgress` gets 0–1. */
export async function fetchFile(url: string, fallbackName: string, onProgress?: (done: number) => void): Promise<FileResult> {
  const sep = url.includes('?') ? '&' : '?';
  const parts: Blob[] = [];
  let name = fallbackName;
  let type = '';
  let count = 1;
  for (let i = 0; i < count; i++) {
    const res = await fetchOk(`${url}${sep}part=${i}`);
    if (i === 0) {
      count = Math.max(1, Number(res.headers.get('X-Part-Count')) || 1);
      name = headerName(res) ?? fallbackName;
      type = res.headers.get('content-type') ?? '';
    }
    parts.push(await res.blob());
    onProgress?.((i + 1) / count);
  }
  return { blob: new Blob(parts, { type }), name };
}

/** Save a file made in the browser. */
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
