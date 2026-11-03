import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamSearch } from '../../../web/src/search/stream.ts';
import type { SearchLine } from '../../../shared/types.ts';

const q = { query: 'x', regex: false, caseSensitive: false, wholeWord: false };
afterEach(() => vi.unstubAllGlobals());

function bodyOf(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); } });
}

describe('streamSearch', () => {
  it('posts the query and parses lines split across chunks', async () => {
    const fetchMock = vi.fn(async () => new Response(bodyOf(['{"type":"match","path":"C:\\\\a","line":1,"col":1,"text":"x","ranges":[[0,1]]}\n{"type":"do', 'ne","matches":1,"files":1,"ms":3,"truncated":false}\n'])));
    vi.stubGlobal('fetch', fetchMock);
    const lines: SearchLine[] = [];
    await streamSearch(q, (l) => lines.push(l), new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledWith('/api/files/search', expect.objectContaining({ method: 'POST', body: JSON.stringify(q) }));
    expect(lines.map((l) => l.type)).toEqual(['match', 'done']);
  });

  it('turns an HTTP error into a thrown message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'rg_unavailable', message: 'ripgrep indisponível' }), { status: 503 })));
    await expect(streamSearch(q, () => {}, new AbortController().signal)).rejects.toThrow('ripgrep indisponível');
  });
});
