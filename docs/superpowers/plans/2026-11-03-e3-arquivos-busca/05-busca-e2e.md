# E3 · Part 5 — Busca, E2E and docs

Read `00-index.md` first. It holds the global constraints. This part builds on Parts 3 and 4.

---

### Task 19: Busca app and search inside Arquivos

**Files:**
- Create: `web/src/search/stream.ts`
- Create: `web/src/search/useSearch.ts`
- Create: `web/src/search/Results.tsx`
- Create: `web/src/apps/Search.tsx`
- Create: `web/src/files/FilterPanel.tsx`
- Modify: `web/src/apps/Files.tsx` (filter field above the tree)
- Modify: `web/src/apps/registry.tsx` (app `busca`)
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/search-stream.test.ts`, `tests/unit/web/search-app.test.tsx`, `tests/unit/web/files-filter.test.tsx`

**Interfaces:**
- Consumes: `SearchQuery`, `SearchLine`, `SearchMatch` (Task 1); `ApiError`, `api.names` (Task 12); `useFiles` (Task 12); `openFile` (Task 13); `relTo`, `baseName`, `keyOf`, `isUnder` (Task 12).
- Produces:
  - `streamSearch(q: SearchQuery, onLine: (l: SearchLine) => void, signal: AbortSignal): Promise<void>`
  - `SEARCH_DELAY_MS = 300`
  - `type SearchState = { matches: SearchMatch[]; done: Extract<SearchLine, { type: 'done' }> | null; error: string | null; running: boolean }`
  - `useSearch(q: SearchQuery | null): SearchState` (debounced, aborts the previous search, `null` clears)
  - `Results({ matches, roots, onOpen })`
  - `SearchApp({ winId })`. Its window props are `{ query, regex, caseSensitive, wholeWord, scope, include, exclude }`. `include` and `exclude` are comma-separated strings.
  - `FilterPanel({ root, query, mode })`, used inside Arquivos

- [ ] **Step 1: Write the failing stream test**

Create `tests/unit/web/search-stream.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/search/stream.ts`**

Run: `npx vitest run tests/unit/web/search-stream.test.ts` (expected: FAIL). Then create:

```ts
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
```

Run: `npx vitest run tests/unit/web/search-stream.test.ts`
Expected: PASS.

- [ ] **Step 3: Implement `web/src/search/useSearch.ts`**

```ts
import { useEffect, useState } from 'react';
import type { SearchLine, SearchMatch, SearchQuery } from '../../../shared/types.ts';
import { streamSearch } from './stream.ts';

export const SEARCH_DELAY_MS = 300;
export type SearchState = { matches: SearchMatch[]; done: Extract<SearchLine, { type: 'done' }> | null; error: string | null; running: boolean };
const EMPTY: SearchState = { matches: [], done: null, error: null, running: false };

/** Runs `q` 300 ms after it stops changing, aborting the previous run. Matches arrive in batches per animation frame. */
export function useSearch(q: SearchQuery | null): SearchState {
  const [state, setState] = useState<SearchState>(EMPTY);
  const key = q ? JSON.stringify(q) : '';
  useEffect(() => {
    if (!q || !q.query.trim()) {
      setState(EMPTY);
      return;
    }
    const ac = new AbortController();
    let pending: SearchMatch[] = [];
    let raf: number | null = null;
    const flush = () => {
      raf = null;
      const add = pending;
      pending = [];
      setState((s) => ({ ...s, matches: [...s.matches, ...add] }));
    };
    const timer = setTimeout(() => {
      setState({ ...EMPTY, running: true });
      streamSearch(
        q,
        (l) => {
          if (ac.signal.aborted) return;
          if (l.type === 'match') {
            pending.push(l);
            raf ??= requestAnimationFrame(flush);
          } else if (l.type === 'done') {
            if (raf !== null) cancelAnimationFrame(raf);
            flush();
            setState((s) => ({ ...s, done: l, running: false }));
          } else setState((s) => ({ ...s, error: l.message, running: false }));
        },
        ac.signal,
      ).catch((e: unknown) => {
        if (!ac.signal.aborted) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e), running: false }));
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      if (raf !== null) cancelAnimationFrame(raf);
      ac.abort();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
```

- [ ] **Step 4: Implement `web/src/search/Results.tsx`**

```tsx
import { useMemo, useState } from 'react';
import type { SearchMatch } from '../../../shared/types.ts';
import { baseName, isUnder, keyOf, relTo } from '../files/paths.ts';

function Line({ m }: { m: SearchMatch }) {
  const parts: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [s, e] of m.ranges) {
    if (s > at) parts.push({ text: m.text.slice(at, s), hit: false });
    parts.push({ text: m.text.slice(s, e), hit: true });
    at = e;
  }
  if (at < m.text.length) parts.push({ text: m.text.slice(at), hit: false });
  return <>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

export function Results({ matches, roots, onOpen }: { matches: SearchMatch[]; roots: string[]; onOpen(m: SearchMatch): void }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const map = new Map<string, { path: string; items: SearchMatch[] }>();
    for (const m of matches) {
      const k = keyOf(m.path);
      const g = map.get(k) ?? { path: m.path, items: [] };
      g.items.push(m);
      map.set(k, g);
    }
    return [...map.values()];
  }, [matches]);
  const display = (p: string) => {
    const root = roots.filter((r) => isUnder(p, r)).sort((a, b) => b.length - a.length)[0];
    return root ? `${baseName(root)}/${relTo(root, p)}` : p;
  };
  return (
    <div className="results" data-testid="results">
      {groups.map((g) => {
        const k = keyOf(g.path);
        const isClosed = closed.has(k);
        return (
          <section key={k} className="rgroup">
            <header onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>
              <span className="chev">{isClosed ? '▸' : '▾'}</span>
              <b>{baseName(g.path)}</b>
              <span className="rpath">{display(g.path)}</span>
              <span className="rcount">{g.items.length}</span>
            </header>
            {!isClosed && g.items.map((m, i) => (
              <button key={i} className="rline" data-testid="result-line" onClick={() => onOpen(m)}>
                <span className="ln">{m.line}</span>
                <code><Line m={m} /></code>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 5: Write the failing app tests**

Create `tests/unit/web/search-app.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/search/stream.ts', () => ({
  streamSearch: vi.fn(async (_q: unknown, onLine: (l: unknown) => void) => {
    onLine({ type: 'match', path: 'C:\\R\\src\\a.ts', line: 2, col: 14, text: 'export const needle = 1;', ranges: [[13, 19]] });
    onLine({ type: 'match', path: 'C:\\R\\src\\a.ts', line: 9, col: 1, text: 'needle()', ranges: [[0, 6]] });
    onLine({ type: 'match', path: 'C:\\R\\b.md', line: 1, col: 3, text: '# needle', ranges: [[2, 8]] });
    onLine({ type: 'done', matches: 3, files: 2, ms: 12, truncated: false });
  }),
}));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', () => ({ api: { filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null })) } }));

import { SearchApp } from '../../../web/src/apps/Search.tsx';
import { openFile } from '../../../web/src/files/open.ts';
import { useFiles } from '../../../web/src/files/store.ts';
import { SEARCH_DELAY_MS } from '../../../web/src/search/useSearch.ts';
import { streamSearch } from '../../../web/src/search/stream.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetWm();
  useFiles.setState({ info: { roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null }, dirs: {} });
  win = useWm.getState().open('busca', { props: { query: '' } });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SearchApp', () => {
  it('searches after the delay with the toggles, groups by file and opens a line', async () => {
    render(<SearchApp winId={win} />);
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'needle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Diferenciar maiúsculas' }));
    fireEvent.change(screen.getByLabelText('Incluir'), { target: { value: '*.ts, src/**' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10); });
    expect(streamSearch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toEqual({ query: 'needle', regex: false, caseSensitive: true, wholeWord: false, include: ['*.ts', 'src/**'] });
    expect(screen.getAllByTestId('result-line')).toHaveLength(3);
    expect(screen.getByText('3 resultados em 2 arquivos')).toBeTruthy();
    expect(screen.getAllByText('needle')[0].tagName).toBe('MARK');
    fireEvent.click(screen.getAllByTestId('result-line')[1]);
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\a.ts', { line: 9, col: 1 });
  });

  it('starts from the window props (query and scope from Ctrl+K or Arquivos)', async () => {
    useWm.getState().setProps(win, { query: 'needle', scope: 'C:\\R\\src' });
    render(<SearchApp winId={win} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10); });
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toMatchObject({ query: 'needle', scope: 'C:\\R\\src' });
  });
});
```

Create `tests/unit/web/files-filter.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { names: vi.fn(async () => ({ hits: [{ path: 'C:\\R\\src\\Button.tsx', root: 'C:\\R', rel: 'src/Button.tsx', name: 'Button.tsx', score: 1 }], partial: false })) },
}));
vi.mock('../../../web/src/search/stream.ts', () => ({ streamSearch: vi.fn(async () => {}) }));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));

import { FilterPanel } from '../../../web/src/files/FilterPanel.tsx';
import { openFile } from '../../../web/src/files/open.ts';
import { api } from '../../../web/src/lib/api.ts';
import { streamSearch } from '../../../web/src/search/stream.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('FilterPanel', () => {
  it('filters by name under the current folder and opens a hit', async () => {
    render(<FilterPanel root="C:\\R" query="butt" mode="name" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(api.names).toHaveBeenCalledWith('butt', { under: 'C:\\R', limit: 50 });
    fireEvent.click(screen.getByText('Button.tsx'));
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx');
  });

  it('searches content limited to the folder', async () => {
    render(<FilterPanel root="C:\\R" query="needle" mode="content" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toMatchObject({ query: 'needle', scope: 'C:\\R' });
  });
});
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/search-app.test.tsx tests/unit/web/files-filter.test.tsx`
Expected: FAIL.

- [ ] **Step 7: Implement `web/src/apps/Search.tsx`**

```tsx
import { useEffect, useMemo, useRef } from 'react';
import type { SearchQuery } from '../../../shared/types.ts';
import { openFile } from '../files/open.ts';
import { useFiles } from '../files/store.ts';
import { Results } from '../search/Results.tsx';
import { useSearch } from '../search/useSearch.ts';
import { useWm } from '../wm/store.ts';

type SearchProps = { query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; scope: string; include: string; exclude: string };

function searchProps(raw: Record<string, unknown> | undefined): SearchProps {
  const p = raw ?? {};
  return {
    query: typeof p.query === 'string' ? p.query : '',
    regex: p.regex === true,
    caseSensitive: p.caseSensitive === true,
    wholeWord: p.wholeWord === true,
    scope: typeof p.scope === 'string' ? p.scope : '',
    include: typeof p.include === 'string' ? p.include : '',
    exclude: typeof p.exclude === 'string' ? p.exclude : '',
  };
}

const globs = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function SearchApp({ winId }: { winId: string }) {
  const p = searchProps(useWm((s) => s.wins[winId]?.props));
  const set = (patch: Partial<SearchProps>) => useWm.getState().setProps(winId, patch);
  const info = useFiles((s) => s.info);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!useFiles.getState().info) void useFiles.getState().load().catch(() => {});
    input.current?.focus();
  }, []);

  const q = useMemo((): SearchQuery | null => {
    if (!p.query.trim()) return null;
    const out: SearchQuery = { query: p.query, regex: p.regex, caseSensitive: p.caseSensitive, wholeWord: p.wholeWord };
    if (p.scope) out.scope = p.scope;
    if (globs(p.include).length) out.include = globs(p.include);
    if (globs(p.exclude).length) out.exclude = globs(p.exclude);
    return out;
  }, [p.query, p.regex, p.caseSensitive, p.wholeWord, p.scope, p.include, p.exclude]);
  const r = useSearch(q);
  const roots = (info?.roots ?? []).filter((x) => !x.missing);
  const toggle = (key: 'regex' | 'caseSensitive' | 'wholeWord', label: string, text: string) => (
    <button className={`tgl ${p[key] ? 'on' : ''}`} aria-label={label} aria-pressed={p[key]} title={label} onClick={() => set({ [key]: !p[key] })}>{text}</button>
  );

  return (
    <div className="search-app">
      <div className="search-bar">
        <input ref={input} aria-label="Buscar" placeholder="Buscar no conteúdo dos arquivos…" value={p.query} className={r.error ? 'bad' : ''} onChange={(e) => set({ query: e.target.value })} />
        {toggle('caseSensitive', 'Diferenciar maiúsculas', 'Aa')}
        {toggle('wholeWord', 'Palavra inteira', 'ab|')}
        {toggle('regex', 'Expressão regular', '.*')}
      </div>
      <div className="search-filters">
        <select aria-label="Escopo" value={p.scope} onChange={(e) => set({ scope: e.target.value })}>
          <option value="">Todas as pastas</option>
          {roots.map((x) => <option key={x.path} value={x.path}>{x.kind === 'project' ? `projeto ${x.name}` : x.name}</option>)}
          {p.scope && !roots.some((x) => x.path === p.scope) && <option value={p.scope}>{p.scope}</option>}
        </select>
        <input aria-label="Incluir" placeholder="incluir: *.ts, src/**" value={p.include} onChange={(e) => set({ include: e.target.value })} />
        <input aria-label="Excluir" placeholder="excluir: dist, *.min.js" value={p.exclude} onChange={(e) => set({ exclude: e.target.value })} />
      </div>
      {r.error && <div className="band bad" role="alert"><span>{r.error}</span></div>}
      <Results matches={r.matches} roots={roots.map((x) => x.path)} onOpen={(m) => openFile(m.path, { line: m.line, col: m.col })} />
      <div className="files-status">
        {r.running && <span>buscando…</span>}
        {r.done && <span>{r.done.matches} resultados em {r.done.files} arquivos</span>}
        {r.done && <span>{r.done.ms} ms</span>}
        {r.done?.truncated && <span className="warn">limite atingido: refine a busca</span>}
        {!q && <span>Digite para buscar. Respeita o .gitignore de cada projeto.</span>}
      </div>
    </div>
  );
}
```

- [ ] **Step 8: Implement `web/src/files/FilterPanel.tsx`**

```tsx
import { useEffect, useMemo, useState } from 'react';
import type { NameHit, SearchQuery } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { Results } from '../search/Results.tsx';
import { useSearch } from '../search/useSearch.ts';
import { openFile } from './open.ts';

export function FilterPanel({ root, query, mode }: { root: string; query: string; mode: 'name' | 'content' }) {
  const [hits, setHits] = useState<NameHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (mode !== 'name' || !query.trim()) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.names(query, { under: root, limit: 50 }).then(
        (r) => { if (live) { setHits(r.hits); setError(null); } },
        (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); },
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [root, query, mode]);
  const q = useMemo((): SearchQuery | null => (mode === 'content' && query.trim() ? { query, regex: false, caseSensitive: false, wholeWord: false, scope: root } : null), [mode, query, root]);
  const r = useSearch(q);

  if (mode === 'content') {
    return (
      <div className="filter-panel">
        {r.error && <p className="tree-error">{r.error}</p>}
        <Results matches={r.matches} roots={[root]} onOpen={(m) => openFile(m.path, { line: m.line, col: m.col })} />
        {r.done && <p className="filter-foot">{r.done.matches} resultados{r.done.truncated ? ' (limite atingido)' : ''}</p>}
      </div>
    );
  }
  return (
    <div className="filter-panel">
      {error && <p className="tree-error">{error}</p>}
      <ul className="name-hits">
        {hits.map((h) => (
          <li key={h.path}>
            <button onClick={() => openFile(h.path)} title={h.path}>
              <b>{h.name}</b>
              <span>{h.rel.includes('/') ? h.rel.slice(0, h.rel.lastIndexOf('/')) : ''}</span>
            </button>
          </li>
        ))}
        {query.trim() && hits.length === 0 && !error && <li className="empty">Nada encontrado</li>}
      </ul>
    </div>
  );
}
```

- [ ] **Step 9: Add the filter field to Arquivos**

In `web/src/apps/Files.tsx`, import `FilterPanel` and add local state:

```tsx
  const [filter, setFilter] = useState('');
  const [filterMode, setFilterMode] = useState<'name' | 'content'>('name');
```

Replace the `props.root ? (…)` block in the tree column with:

```tsx
        {props.root ? (
          <>
            <div className="files-root" title={props.root}>{baseName(props.root)}</div>
            <div className="files-filter">
              <input
                aria-label="Filtrar arquivos"
                placeholder={filterMode === 'name' ? 'Filtrar por nome…' : 'Buscar conteúdo nesta pasta…'}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }}
              />
              <button className={`tgl ${filterMode === 'content' ? 'on' : ''}`} aria-pressed={filterMode === 'content'} aria-label="Buscar no conteúdo" title="Buscar no conteúdo" onClick={() => setFilterMode(filterMode === 'name' ? 'content' : 'name')}>conteúdo</button>
            </div>
            {filter.trim() ? (
              <FilterPanel root={props.root} query={filter} mode={filterMode} />
            ) : (
              <Tree
                root={props.root}
                expanded={props.expanded}
                selected={selected}
                showHidden={showHidden}
                onExpanded={(expanded) => setP({ expanded })}
                onSelect={setSelected}
                onOpen={(path) => {
                  const known = props.tabs.some((t) => keyOf(t.path) === keyOf(path));
                  setP({ tabs: known ? props.tabs : [...props.tabs, { path, mode: 'preview' }], active: path });
                }}
              />
            )}
          </>
        ) : (
          <p className="files-msg">Escolha uma pasta na barra lateral.</p>
        )}
```

The filter is scoped to the root shown in the tree. The spec calls it "pasta atual", and the tree's current folder is its root.

- [ ] **Step 10: Register Busca**

In `web/src/apps/registry.tsx`, import `SearchApp` from `./Search.tsx` and add after the `arquivos` entry:

```ts
  { id: 'busca', title: 'Busca', icon: 'search', stage: 'E3', singleton: true, size: { w: 0.5, h: 0.72 }, component: SearchApp },
```

Add to `tests/unit/web/apps.test.tsx`:

```ts
  it('registers Busca as an E3 app', () => {
    expect(appById('busca')).toMatchObject({ stage: 'E3', singleton: true, icon: 'search' });
  });
```

- [ ] **Step 11: Add the styles**

Append to `web/src/styles.css`:

```css
/* E3 · Busca */
.search-app { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.search-bar, .search-filters { display: flex; gap: 6px; padding: 8px 12px 0; }
.search-bar input, .search-filters input, .search-filters select, .files-filter input {
  flex: 1; min-width: 0; font: 13px var(--mono); color: var(--txt); background: #050205; border: 1px solid var(--line); padding: 6px 8px; }
.search-bar input:focus, .files-filter input:focus { border-color: var(--cyan); outline: none; }
.search-bar input.bad { border-color: var(--red); }
.search-filters select { flex: 0 0 200px; }
.tgl { padding: 4px 9px; font: 600 12px var(--mono); color: var(--sub); background: rgba(255, 255, 255, 0.05); border: 1px solid transparent; }
.tgl.on { color: #0b0508; background: var(--cyan); }
.results { flex: 1; overflow: auto; padding: 8px 0; }
.rgroup header { display: flex; align-items: center; gap: 8px; padding: 4px 12px; cursor: pointer; }
.rgroup header:hover { background: rgba(255, 255, 255, 0.04); }
.rgroup header b { color: var(--txt); }
.rpath { color: var(--mute); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.rcount { min-width: 22px; padding: 0 6px; text-align: center; font-size: 11px; color: #0b0508; background: var(--y); }
.rline { display: flex; gap: 10px; width: 100%; padding: 2px 12px 2px 34px; text-align: left; color: var(--sub); }
.rline:hover { background: rgba(0, 229, 245, 0.08); color: var(--txt); }
.rline .ln { min-width: 36px; text-align: right; color: var(--mute); }
.rline code { font: 13px var(--mono); white-space: pre; overflow: hidden; text-overflow: ellipsis; }
.rline mark { color: #0b0508; background: var(--y); }
.files-filter { display: flex; gap: 4px; padding: 0 8px 6px; }
.filter-panel { flex: 1; overflow: auto; }
.name-hits { list-style: none; margin: 0; padding: 0; }
.name-hits button { display: flex; flex-direction: column; width: 100%; padding: 4px 12px; text-align: left; }
.name-hits button:hover { background: rgba(0, 229, 245, 0.08); }
.name-hits span { font-size: 12px; color: var(--mute); }
.name-hits .empty, .filter-foot { padding: 8px 12px; color: var(--mute); }
```

- [ ] **Step 12: Run the tests, the typecheck and the build**

Run: `npx vitest run tests/unit/web && npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add web/src/search web/src/apps/Search.tsx web/src/files/FilterPanel.tsx web/src/apps/Files.tsx web/src/apps/registry.tsx web/src/styles.css tests/unit/web/search-stream.test.ts tests/unit/web/search-app.test.tsx tests/unit/web/files-filter.test.tsx tests/unit/web/apps.test.tsx
git commit -m "feat(web): Busca app with streaming results and a name/content filter inside Arquivos"
```

---

### Task 20: E2E tests, manual checklist and README

**Files:**
- Modify: `tests/e2e/helpers.ts` (`setupFiles`)
- Create: `tests/e2e/e3.spec.ts`
- Modify: `docs/checklist-manual.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces: `setupFiles(page): Promise<string>`. It writes a fixture root to `test-results/e2e-files`, sets it as the only `fileRoots` entry and waits until its index is ready. It returns the root path.

- [ ] **Step 1: Add the fixture helper**

Append to `tests/e2e/helpers.ts`:

```ts
import { rmSync } from 'node:fs';

/** 1×1 transparent PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

export async function setupFiles(page: Page): Promise<string> {
  const root = resolve('test-results/e2e-files');
  rmSync(root, { recursive: true, force: true });
  mkdirSync(resolve(root, 'src'), { recursive: true });
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const needle = 1;\nexport const other = 2;\n');
  writeFileSync(resolve(root, 'README.md'), '# Fixture E3\n\nTexto de teste.\n');
  writeFileSync(resolve(root, 'data.csv'), 'nome;idade\nAna;30\nBia;25\n');
  writeFileSync(resolve(root, 'logo.png'), PNG);
  await page.request.put('/api/settings', { data: { fileRoots: [root] } });
  await expect.poll(async () => {
    const info = await (await page.request.get('/api/files/roots')).json();
    return info.index.some((s: { root: string; state: string }) => s.root.toLowerCase() === root.toLowerCase() && s.state === 'ready');
  }, { timeout: 15_000 }).toBe(true);
  return root;
}
```

Merge the `rmSync` import into the existing `node:fs` import line instead of adding a second one.

- [ ] **Step 2: Write the E2E spec**

Create `tests/e2e/e3.spec.ts`:

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { bootToDesktop, setupFiles, win } from './helpers.ts';

let root: string;
test.beforeEach(async ({ page }) => {
  await bootToDesktop(page);
  root = await setupFiles(page);
});

async function palette(page: Page, text: string) {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('textbox', { name: 'Comando' });
  await input.fill(text);
  return input;
}

async function openArquivos(page: Page) {
  const input = await palette(page, 'Abrir Arquivos');
  await input.press('Enter');
  const app = win(page, 'arquivos');
  await expect(app).toBeVisible();
  await app.locator('.files-side').getByRole('button', { name: 'e2e-files' }).click();
  return app;
}

async function openAppTs(page: Page) {
  const app = await openArquivos(page);
  await app.getByTestId('tree-row').filter({ hasText: 'src' }).click();
  await app.getByTestId('tree-row').filter({ hasText: 'app.ts' }).click();
  await expect(app.locator('.cm-content')).toContainText('export const needle');
  return app;
}

test('edits and saves a file', async ({ page }) => {
  const app = await openAppTs(page);
  await app.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('// e2e\n');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).toContainText('●');
  await page.keyboard.press('Control+s');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).not.toContainText('●');
  expect(readFileSync(resolve(root, 'src', 'app.ts'), 'utf8')).toMatch(/^\/\/ e2e\n/);
});

test('reloads a clean tab on an outside change and flags a dirty one', async ({ page }) => {
  const app = await openAppTs(page);
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const changedOutside = true;\n');
  await expect(app.locator('.cm-content')).toContainText('changedOutside', { timeout: 10_000 });
  await app.locator('.cm-content').click();
  await page.keyboard.type('mine ');
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const second = true;\n');
  await expect(app.getByRole('alert')).toContainText('O arquivo mudou no disco', { timeout: 10_000 });
  await app.getByRole('button', { name: 'Manter o meu' }).click();
  await page.keyboard.press('Control+s');
  await expect(app.getByRole('alert')).toHaveCount(0);
  expect(readFileSync(resolve(root, 'src', 'app.ts'), 'utf8')).toContain('mine ');
});

test('restores unsaved changes after a reload', async ({ page }) => {
  const app = await openAppTs(page);
  await app.locator('.cm-content').click();
  await page.keyboard.type('draft-text ');
  await page.waitForTimeout(1500); // draft is saved 1 s after the last key
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  const again = win(page, 'arquivos');
  await expect(again.locator('.cm-content')).toContainText('draft-text', { timeout: 15_000 });
  await expect(again.getByText('Alterações não salvas restauradas.')).toBeVisible();
});

test('creates, renames and trashes from the tree', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  const app = await openArquivos(page);
  await app.getByRole('button', { name: 'Novo arquivo' }).click();
  await app.getByLabel('Nome do arquivo').fill('notes.md');
  await app.getByLabel('Nome do arquivo').press('Enter');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'notes.md' })).toBeVisible();
  await app.getByTestId('tree-row').filter({ hasText: 'notes.md' }).click();
  await app.getByTestId('tree').press('F2');
  await app.getByLabel('Novo nome').fill('renamed.md');
  await app.getByLabel('Novo nome').press('Enter');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'renamed.md' })).toBeVisible();
  await app.getByTestId('tree-row').filter({ hasText: 'renamed.md' }).click();
  await app.getByTestId('tree').press('Delete');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'renamed.md' })).toHaveCount(0, { timeout: 10_000 });
});

test('previews Markdown, CSV and images', async ({ page }) => {
  const app = await openArquivos(page);
  await app.getByTestId('tree-row').filter({ hasText: 'README.md' }).click();
  await expect(app.locator('.md h1')).toHaveText('Fixture E3');
  await app.getByTestId('tree-row').filter({ hasText: 'data.csv' }).click();
  await expect(app.locator('.csv th')).toHaveText(['nome', 'idade']);
  await app.getByTestId('tree-row').filter({ hasText: 'logo.png' }).click();
  await expect(app.locator('.img-stage img')).toBeVisible();
});

test('Busca finds content and opens the line', async ({ page }) => {
  const input = await palette(page, 'Buscar no conteúdo');
  await input.press('Enter');
  const busca = win(page, 'busca');
  await busca.getByLabel('Buscar').fill('needle');
  await expect(busca.getByTestId('result-line')).toHaveCount(1, { timeout: 10_000 });
  await busca.getByTestId('result-line').click();
  const app = win(page, 'arquivos');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).toHaveAttribute('aria-selected', 'true');
  await expect(app.locator('.cm-activeLine')).toContainText('needle');
});

test('Ctrl+K finds a file by name', async ({ page }) => {
  const input = await palette(page, 'app.ts');
  await expect(page.getByRole('option', { name: /app\.ts/ })).toBeVisible({ timeout: 5000 });
  await page.getByRole('option', { name: /app\.ts/ }).click();
  await expect(win(page, 'arquivos').getByRole('tab', { name: /app\.ts/ })).toHaveAttribute('aria-selected', 'true');
  void input;
});
```

The sidebar button for the fixture root is named after its folder (`e2e-files`). If `win()` matches several `arquivos` windows across workspaces, it only matches visible ones, because inactive workspaces are not rendered. Confirm this in `tests/e2e/desktop.spec.ts`.

- [ ] **Step 3: Run the E2E tests**

Run: `npm run test:e2e`
Expected: every E1, E2 and E3 spec passes. The trash test really sends `renamed.md` to the Windows Recycle Bin, which is expected.

If the outside-change test is flaky, the watcher event may arrive before the editor finishes loading. Add `await page.waitForTimeout(300)` after `openAppTs` in that test. Do not raise the watcher batch time.

- [ ] **Step 4: Update the manual checklist**

Append to `docs/checklist-manual.md`:

```markdown
## Arquivos e busca (E3)

- [ ] Abrir um projeto do varzeapro em Arquivos, editar um arquivo e salvar com Ctrl+S. O VSCode, aberto no mesmo arquivo, mostra a mudança.
- [ ] Editar no VSCode um arquivo aberto (sem alterações) no DEVHUB. O DEVHUB recarrega sozinho, sem perder a posição do cursor.
- [ ] Editar no DEVHUB sem salvar e mudar o mesmo arquivo no VSCode. Aparece a faixa "O arquivo mudou no disco". "Comparar" mostra as duas versões e "Manter o meu" + Ctrl+S grava a minha.
- [ ] Pedir ao Claude Code para editar um arquivo aberto no DEVHUB. A faixa aparece se houver alteração local, e a aba recarrega se não houver.
- [ ] Rodar `npm install` num projeto com a árvore aberta. A interface não trava, e a árvore e o índice se atualizam depois.
- [ ] Busca de conteúdo em todo `Desktop\Codigos` (por exemplo, `useState`) volta em poucos segundos e respeita o `.gitignore` (nada de `node_modules`).
- [ ] Ctrl+K com parte de um nome de arquivo acha o arquivo. Ctrl+Enter abre no VSCode.
- [ ] Mandar um arquivo para a Lixeira pelo DEVHUB e restaurá-lo pela Lixeira do Windows.
- [ ] Deixar uma alteração sem salvar, desligar o PC e ligar de novo. O rascunho volta com a faixa "Alterações não salvas restauradas".
- [ ] Pré-visualizar o README do varzeapro, uma imagem, um PDF, um JSON grande e um CSV com ponto e vírgula.
- [ ] Adicionar uma pasta extra nas Configurações (ex.: Documentos). Ela aparece em Arquivos e entra na busca.
```

- [ ] **Step 5: Update the README**

Add a section after "Projetos, terminal e telemetria (E2)":

```markdown
## Arquivos e busca (E3)

- **Arquivos:** árvore das pastas dos projetos e das pastas extras (Configurações → Arquivos e busca), com status git (`M` alterado, `U` novo, `A` adicionado, `D` apagado). Clique abre o arquivo numa aba.
- **Editor:** CodeMirror com destaque de sintaxe. Atalhos: `Ctrl+S` salva, `Ctrl+Shift+S` salva todas, `Ctrl+F` busca, `Ctrl+H` substitui, `Ctrl+G` vai para a linha, `Ctrl+D` seleciona a próxima ocorrência, `Alt+clique` cria outro cursor, `Ctrl+W` fecha a aba, `Ctrl+Tab` troca de aba.
- **Na árvore:** `F2` renomeia, `Del` manda para a Lixeira (com confirmação), `Ctrl+C`/`Ctrl+X`/`Ctrl+V` copiam e movem, arrastar move (`Ctrl` + arrastar copia), `F5` atualiza. Botão direito: copiar caminho, abrir no VSCode, mostrar no Explorer, terminal aqui.
- **Previews:** Markdown, imagens, PDF, JSON em árvore e CSV em tabela. "Fonte" abre o arquivo no editor.
- **Segurança das edições:** alterações não salvas viram rascunho em 1 s e sobrevivem a recarregar e a desligar o PC. Se o arquivo mudar no disco (VSCode, Claude, git), o DEVHUB recarrega sozinho ou mostra a faixa de conflito, e nunca sobrescreve às cegas.
- **Busca:** app Busca (regex, maiúsculas, palavra inteira, incluir e excluir por glob), `Ctrl+K` (nome de arquivo; vazio mostra os recentes) e o campo de filtro do Arquivos. Tudo respeita o `.gitignore`.
- Se a busca disser "ripgrep indisponível", rode `npm rebuild @vscode/ripgrep`.
```

In the "Atalhos" section, add `Ctrl+K` + nome de arquivo → abre o arquivo, e `Ctrl+Enter` na paleta → abre no VSCode. In "Roteiro", mark E3 as done.

- [ ] **Step 6: Run everything**

Run: `npm test && npm run typecheck && npm run test:e2e`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add tests/e2e/helpers.ts tests/e2e/e3.spec.ts docs/checklist-manual.md README.md
git commit -m "test(e2e): Arquivos, editor, drafts, previews, Busca and Ctrl+K; E3 checklist and README"
```

After this task, request the whole-branch review (`superpowers:requesting-code-review`). Then hand the manual checklist to the user. E3 closes only after the user approves it, as with E1 and E2.
