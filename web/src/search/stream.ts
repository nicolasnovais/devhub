import type { SearchLine, SearchQuery } from '../../../shared/types.ts';
import { ApiError } from '../lib/api.ts';

export async function streamSearch(q: SearchQuery, onLine: (l: SearchLine) => void, signal: AbortSignal): Promise<void> {
  const res = await fetch('/api/files/search', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(q),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = res.statusText;
    let data: unknown = null;
    try {
      data = await res.json();
      message = (data as { message?: string; error?: string }).message ?? (data as { error?: string }).error ?? message;
    } catch {
      // not JSON
    }
    throw new ApiError(res.status, message, data);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onLine(JSON.parse(line) as SearchLine);
    }
  }
  if (buf.trim()) onLine(JSON.parse(buf) as SearchLine);
}
