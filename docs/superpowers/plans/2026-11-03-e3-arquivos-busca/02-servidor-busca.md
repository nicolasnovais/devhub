# E3 · Part 2 — Server: search, watcher and routes

Read `00-index.md` first. It holds the global constraints. Tasks here use modules from Part 1 (`01-servidor-arquivos.md`).

---

### Task 7: Ripgrep module

**Files:**
- Create: `server/files/rg.ts`
- Test: `tests/unit/server/files/rg.test.ts`, `tests/unit/server/files/rg-real.test.ts`

**Interfaces:**
- Consumes: `SearchMatch`, `SearchQuery` (Task 1).
- Produces:
  - `MAX_LINE = 300`
  - `rgBinary(): Promise<{ path: string | null; error: string | null }>`
  - `searchArgs(q: SearchQuery, roots: string[]): string[]`
  - `parseRgLine(line: string): SearchMatch | null`
  - `type SpawnFn = (cmd: string, args: string[], o: { cwd?: string }) => RgChild`, where `RgChild = { stdout: Readable; stderr: Readable; kill(): void; on(ev: 'close', fn: (code: number | null) => void): unknown; on(ev: 'error', fn: (err: Error) => void): unknown }`
  - `listFiles(rg: string, root: string, spawn?: SpawnFn): Promise<string[]>` (relative paths with `/`)
  - `runSearch(o: { rg: string; query: SearchQuery; roots: string[]; onMatch: (m: SearchMatch) => void; signal?: AbortSignal; maxMatches?: number; timeoutMs?: number; spawn?: SpawnFn }): Promise<{ matches: number; files: number; ms: number; truncated: boolean }>`. It rejects with the `rg` message when the search fails without any match.

- [ ] **Step 1: Write the failing unit test**

Create `tests/unit/server/files/rg.test.ts`:

```ts
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { parseRgLine, runSearch, searchArgs, type SpawnFn } from '../../../../server/files/rg.ts';

const q = { query: 'hello', regex: false, caseSensitive: false, wholeWord: false };

describe('searchArgs', () => {
  it('builds a fixed-string, case-insensitive search with the query after -e and roots after --', () => {
    expect(searchArgs(q, ['C:\\A', 'C:\\B'])).toEqual([
      '--json', '--max-filesize', '5M', '--max-count', '200', '--hidden', '--glob', '!.git', '-F', '-i', '-e', 'hello', '--', 'C:\\A', 'C:\\B',
    ]);
  });

  it('adds regex, case, whole word and globs, and keeps a query that starts with -', () => {
    const a = searchArgs({ query: '--files', regex: true, caseSensitive: true, wholeWord: true, include: ['*.ts', 'src/**'], exclude: ['dist'] }, ['C:\\A']);
    expect(a).toEqual(['--json', '--max-filesize', '5M', '--max-count', '200', '--hidden', '--glob', '!.git', '-s', '-w', '--glob', '*.ts', '--glob', 'src/**', '--glob', '!dist', '-e', '--files', '--', 'C:\\A']);
  });
});

describe('parseRgLine', () => {
  it('converts byte offsets to text offsets and strips the line break', () => {
    const line = JSON.stringify({ type: 'match', data: { path: { text: 'C:\\A\\a.txt' }, lines: { text: 'olá hello world\r\n' }, line_number: 3, submatches: [{ match: { text: 'hello' }, start: 5, end: 10 }] } });
    expect(parseRgLine(line)).toEqual({ type: 'match', path: 'C:\\A\\a.txt', line: 3, col: 5, text: 'olá hello world', ranges: [[4, 9]] });
  });

  it('ignores other message types and decodes base64 bytes', () => {
    expect(parseRgLine(JSON.stringify({ type: 'begin', data: {} }))).toBeNull();
    expect(parseRgLine('not json')).toBeNull();
    const b64 = Buffer.from('x hit').toString('base64');
    const m = parseRgLine(JSON.stringify({ type: 'match', data: { path: { bytes: Buffer.from('C:\\b.txt').toString('base64') }, lines: { bytes: b64 }, line_number: 1, submatches: [{ start: 2, end: 5 }] } }));
    expect(m).toMatchObject({ path: 'C:\\b.txt', text: 'x hit', ranges: [[2, 5]] });
  });

  it('cuts long lines to 300 characters around the first match', () => {
    const text = `${'a'.repeat(1000)}NEEDLE${'b'.repeat(1000)}`;
    const m = parseRgLine(JSON.stringify({ type: 'match', data: { path: { text: 'C:\\x' }, lines: { text }, line_number: 1, submatches: [{ start: 1000, end: 1006 }] } }))!;
    expect(m.text.length).toBe(300);
    expect(m.text.slice(m.ranges[0][0], m.ranges[0][1])).toBe('NEEDLE');
    expect(m.col).toBe(1001);
  });
});

function fakeSpawn(lines: string[], code: number, stderr = ''): { spawn: SpawnFn; killed: () => boolean } {
  let killed = false;
  const spawn: SpawnFn = () => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill(): void };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      killed = true;
      child.stdout.end();
      setImmediate(() => child.emit('close', null));
    };
    setImmediate(() => {
      for (const l of lines) child.stdout.write(`${l}\n`);
      child.stderr.end(stderr);
      child.stdout.end();
      setImmediate(() => child.emit('close', code));
    });
    return child as never;
  };
  return { spawn, killed: () => killed };
}

const match = (path: string, n: number) => JSON.stringify({ type: 'match', data: { path: { text: path }, lines: { text: `hello ${n}\n` }, line_number: n, submatches: [{ start: 0, end: 5 }] } });

describe('runSearch', () => {
  it('streams matches and counts files', async () => {
    const { spawn } = fakeSpawn([match('C:\\a', 1), match('C:\\a', 2), match('C:\\b', 1)], 0);
    const onMatch = vi.fn();
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch, spawn });
    expect(onMatch).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ matches: 3, files: 2, truncated: false });
  });

  it('stops at maxMatches and marks the result truncated', async () => {
    const { spawn, killed } = fakeSpawn([match('C:\\a', 1), match('C:\\a', 2), match('C:\\a', 3)], 0);
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn, maxMatches: 2 });
    expect(r).toMatchObject({ matches: 2, truncated: true });
    expect(killed()).toBe(true);
  });

  it('treats exit 1 as no matches and rejects exit 2 without matches with the rg message', async () => {
    expect((await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn: fakeSpawn([], 1).spawn })).matches).toBe(0);
    await expect(runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn: fakeSpawn([], 2, 'rg: regex parse error:\n    (\n    ^\nerror: unclosed group').spawn }))
      .rejects.toThrow(/regex parse error/);
  });

  it('kills rg when the signal aborts', async () => {
    const { spawn, killed } = fakeSpawn([match('C:\\a', 1)], 0);
    const ac = new AbortController();
    ac.abort();
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn, signal: ac.signal });
    expect(r.truncated).toBe(true);
    expect(killed()).toBe(true);
  });
});
```

- [ ] **Step 2: Write the integration test**

Create `tests/unit/server/files/rg-real.test.ts`:

```ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listFiles, rgBinary, runSearch } from '../../../../server/files/rg.ts';
import type { SearchMatch } from '../../../../shared/types.ts';

const root = mkdtempSync(join(tmpdir(), 'dh-rg-'));
mkdirSync(join(root, 'src'));
mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
writeFileSync(join(root, '.gitignore'), 'node_modules\n');
writeFileSync(join(root, 'src', 'a.ts'), 'const a = 1;\nexport const needle = "olá";\n');
writeFileSync(join(root, 'node_modules', 'x', 'i.js'), 'needle');
execFileSync('git', ['init', '-q'], { cwd: root });
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('ripgrep (real)', () => {
  it('lists files respecting .gitignore and finds matches with line and column', async () => {
    const { path: rg, error } = await rgBinary();
    expect(error).toBeNull();
    expect((await listFiles(rg!, root)).sort()).toEqual(['.gitignore', 'src/a.ts']);
    const found: SearchMatch[] = [];
    const r = await runSearch({ rg: rg!, query: { query: 'needle', regex: false, caseSensitive: false, wholeWord: false }, roots: [root], onMatch: (m) => found.push(m) });
    expect(r).toMatchObject({ matches: 1, files: 1, truncated: false });
    expect(found[0]).toMatchObject({ path: join(root, 'src', 'a.ts'), line: 2, col: 14, text: 'export const needle = "olá";' });
  });
});
```

- [ ] **Step 3: Run them to make sure they fail**

Run: `npx vitest run tests/unit/server/files/rg.test.ts tests/unit/server/files/rg-real.test.ts`
Expected: FAIL, because `server/files/rg.ts` does not exist.

- [ ] **Step 4: Implement `server/files/rg.ts`**

```ts
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { SearchMatch, SearchQuery } from '../../shared/types.ts';

export const MAX_LINE = 300;
const MAX_MATCHES = 2000;
const TIMEOUT_MS = 15_000;

export async function rgBinary(): Promise<{ path: string | null; error: string | null }> {
  try {
    const { rgPath } = await import('@vscode/ripgrep');
    return existsSync(rgPath) ? { path: rgPath, error: null } : { path: null, error: 'Binário do ripgrep não encontrado. Rode "npm rebuild @vscode/ripgrep".' };
  } catch (err) {
    return { path: null, error: `ripgrep indisponível: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export function searchArgs(q: SearchQuery, roots: string[]): string[] {
  const a = ['--json', '--max-filesize', '5M', '--max-count', '200', '--hidden', '--glob', '!.git'];
  if (!q.regex) a.push('-F');
  a.push(q.caseSensitive ? '-s' : '-i');
  if (q.wholeWord) a.push('-w');
  for (const g of q.include ?? []) a.push('--glob', g);
  for (const g of q.exclude ?? []) a.push('--glob', `!${g}`);
  a.push('-e', q.query, '--', ...roots);
  return a;
}

type RgText = { text?: string; bytes?: string } | undefined;
const textOf = (t: RgText): string => t?.text ?? (t?.bytes ? Buffer.from(t.bytes, 'base64').toString('utf8') : '');

export function parseRgLine(line: string): SearchMatch | null {
  let msg: { type?: string; data?: { path?: RgText; lines?: RgText; line_number?: number; submatches?: { start: number; end: number }[] } };
  try {
    msg = JSON.parse(line);
  } catch {
    return null;
  }
  if (msg?.type !== 'match' || !msg.data) return null;
  const d = msg.data;
  const raw = textOf(d.lines).replace(/\r?\n$/, '');
  const bytes = Buffer.from(raw, 'utf8');
  const toChar = (b: number) => bytes.subarray(0, Math.min(b, bytes.length)).toString('utf8').length;
  let ranges = (d.submatches ?? []).map((s): [number, number] => [toChar(s.start), toChar(s.end)]);
  const col = (ranges[0]?.[0] ?? 0) + 1;
  let text = raw;
  if (raw.length > MAX_LINE) {
    const first = ranges[0] ?? [0, 0];
    const start = first[1] > MAX_LINE ? Math.max(0, Math.min(first[0] - 40, raw.length - MAX_LINE)) : 0;
    text = raw.slice(start, start + MAX_LINE);
    ranges = ranges
      .map(([s, e]): [number, number] => [Math.max(0, s - start), Math.min(MAX_LINE, e - start)])
      .filter(([s, e]) => e > s);
  }
  return { type: 'match', path: resolve(textOf(d.path)), line: d.line_number ?? 0, col, text, ranges };
}

export type RgChild = {
  stdout: Readable;
  stderr: Readable;
  kill(): void;
  on(ev: 'close', fn: (code: number | null) => void): unknown;
  on(ev: 'error', fn: (err: Error) => void): unknown;
};
export type SpawnFn = (cmd: string, args: string[], o: { cwd?: string }) => RgChild;

const defaultSpawn: SpawnFn = (cmd, args, o) => nodeSpawn(cmd, args, { cwd: o.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) as unknown as RgChild;

export function listFiles(rg: string, root: string, spawn: SpawnFn = defaultSpawn): Promise<string[]> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(rg, ['--files', '--hidden', '--glob', '!.git', '--path-separator', '/', '--no-messages'], { cwd: root });
    const files: string[] = [];
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (l) files.push(l);
    });
    child.stderr.resume();
    child.on('error', reject);
    // Exit 1 means "nothing found" and 2 means "some folders could not be read"; both still return what was listed.
    child.on('close', () => resolvePromise(files));
  });
}

export function runSearch(o: {
  rg: string;
  query: SearchQuery;
  roots: string[];
  onMatch: (m: SearchMatch) => void;
  signal?: AbortSignal;
  maxMatches?: number;
  timeoutMs?: number;
  spawn?: SpawnFn;
}): Promise<{ matches: number; files: number; ms: number; truncated: boolean }> {
  const started = Date.now();
  const max = o.maxMatches ?? MAX_MATCHES;
  return new Promise((resolvePromise, reject) => {
    const child = (o.spawn ?? defaultSpawn)(o.rg, searchArgs(o.query, o.roots), {});
    const files = new Set<string>();
    let matches = 0;
    let truncated = false;
    let stopped = false;
    let stderr = '';
    const stop = () => {
      if (stopped) return;
      stopped = true;
      truncated = true;
      child.kill();
    };
    const timer = setTimeout(stop, o.timeoutMs ?? TIMEOUT_MS);
    const onAbort = () => stop();
    if (o.signal?.aborted) stop();
    else o.signal?.addEventListener('abort', onAbort, { once: true });
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (stopped) return;
      const m = parseRgLine(l);
      if (!m) return;
      matches++;
      files.add(m.path.toLowerCase());
      o.onMatch(m);
      if (matches >= max) stop();
    });
    child.stderr.on('data', (d: Buffer | string) => {
      if (stderr.length < 4000) stderr += String(d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      if (!stopped && code === 2 && matches === 0 && stderr.trim()) {
        reject(new Error(stderr.replace(/^rg: /, '').replace(/\s+/g, ' ').trim().slice(0, 300)));
        return;
      }
      resolvePromise({ matches, files: files.size, ms: Date.now() - started, truncated });
    });
  });
}
```

If `@vscode/ripgrep` has no type declarations, add `server/files/ripgrep.d.ts` with `declare module '@vscode/ripgrep' { export const rgPath: string; }`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/server/files/rg.test.ts tests/unit/server/files/rg-real.test.ts`
Expected: PASS. In the real test, `col` is 14 because `needle` starts at character 13 (0-based) of line 2.

- [ ] **Step 6: Commit**

```bash
git add server/files/rg.ts tests/unit/server/files/rg.test.ts tests/unit/server/files/rg-real.test.ts
git commit -m "feat(files): ripgrep binary, args, JSON parser, file listing and streaming search"
```

If you added `server/files/ripgrep.d.ts`, include it in the commit.

---

### Task 8: Roots and name index

**Files:**
- Create: `server/files/roots.ts`
- Create: `server/files/name-index.ts`
- Test: `tests/unit/server/files/roots.test.ts`, `tests/unit/server/files/name-index.test.ts`

**Interfaces:**
- Consumes: `fuzzyScore` (`shared/fuzzy.ts`); `isInside`, `pathKey` from `server/paths.ts`.
- Produces:
  - `computeRoots(o: { projects: { path: string; name: string }[]; projectRoots: string[]; fileRoots: string[]; exists?: (p: string) => boolean }): FileRoot[]`. Order: project roots, extra roots, then projects. Duplicates are dropped. `indexed` is false when another existing root contains it.
  - `type RootIndex = { root: string; files: string[]; keys: Set<string> }`
  - `makeIndex(root: string, files: string[]): RootIndex`
  - `scoreName(q: string, rel: string): number | null`
  - `rankNames(indexes: RootIndex[], q: string, o: { root?: string; under?: string; limit: number }): NameHit[]`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/server/files/roots.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { computeRoots } from '../../../../server/files/roots.ts';

describe('computeRoots', () => {
  it('merges roots, extras and projects, drops duplicates and marks nested ones as not indexed', () => {
    const roots = computeRoots({
      projectRoots: ['C:\\Code'],
      fileRoots: ['C:\\Docs', 'c:\\code'],
      projects: [{ path: 'C:\\Code\\app', name: 'app' }, { path: 'D:\\Other\\tool', name: 'tool' }],
      exists: (p) => !p.startsWith('D:\\Gone'),
    });
    expect(roots).toEqual([
      { path: 'C:\\Code', name: 'Code', kind: 'root', missing: false, indexed: true },
      { path: 'C:\\Docs', name: 'Docs', kind: 'extra', missing: false, indexed: true },
      { path: 'C:\\Code\\app', name: 'app', kind: 'project', missing: false, indexed: false },
      { path: 'D:\\Other\\tool', name: 'tool', kind: 'project', missing: false, indexed: true },
    ]);
  });

  it('flags missing roots and never indexes them', () => {
    const [r] = computeRoots({ projectRoots: [], fileRoots: ['D:\\Gone'], projects: [], exists: () => false });
    expect(r).toMatchObject({ missing: true, indexed: false });
  });
});
```

Create `tests/unit/server/files/name-index.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { makeIndex, rankNames, scoreName } from '../../../../server/files/name-index.ts';

const code = makeIndex('C:\\Code', ['app/src/Button.tsx', 'app/src/button.test.tsx', 'app/README.md', 'docs/buttons-guide.md', 'tool/src/main.ts']);
const docs = makeIndex('C:\\Docs', ['notes/button ideas.txt']);

describe('scoreName', () => {
  it('prefers file name matches and name prefixes over path matches', () => {
    expect(scoreName('button', 'app/src/Button.tsx')!).toBeGreaterThan(scoreName('button', 'docs/buttons-guide.md')!);
    expect(scoreName('srcmain', 'tool/src/main.ts')).not.toBeNull();
    expect(scoreName('zzz', 'tool/src/main.ts')).toBeNull();
  });

  it('matches against the whole path when the query has a separator', () => {
    expect(scoreName('tool/main', 'tool/src/main.ts')).not.toBeNull();
    expect(scoreName('tool\\main', 'tool/src/main.ts')).not.toBeNull();
  });
});

describe('rankNames', () => {
  it('ranks across roots, limits and returns absolute paths', () => {
    const hits = rankNames([code, docs], 'button', { limit: 3 });
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({ path: 'C:\\Code\\app\\src\\Button.tsx', root: 'C:\\Code', rel: 'app/src/Button.tsx', name: 'Button.tsx' });
  });

  it('filters by a folder below a root and by root', () => {
    expect(rankNames([code, docs], 'main', { under: 'C:\\Code\\tool', limit: 10 }).map((h) => h.rel)).toEqual(['tool/src/main.ts']);
    expect(rankNames([code, docs], 'button', { under: 'C:\\Code\\docs', limit: 10 }).map((h) => h.rel)).toEqual(['docs/buttons-guide.md']);
    expect(rankNames([code, docs], 'button', { root: 'C:\\Docs', limit: 10 }).map((h) => h.root)).toEqual(['C:\\Docs']);
    expect(rankNames([code, docs], '   ', { limit: 10 })).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/server/files/roots.test.ts tests/unit/server/files/name-index.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement `server/files/roots.ts`**

```ts
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { FileRoot, FileRootKind } from '../../shared/types.ts';
import { isInside, pathKey } from '../paths.ts';

export function computeRoots(o: { projects: { path: string; name: string }[]; projectRoots: string[]; fileRoots: string[]; exists?: (p: string) => boolean }): FileRoot[] {
  const exists = o.exists ?? existsSync;
  const seen = new Set<string>();
  const out: FileRoot[] = [];
  const add = (path: string, name: string, kind: FileRootKind) => {
    const key = pathKey(path);
    if (seen.has(key)) return;
    seen.add(key);
    const abs = resolve(path);
    out.push({ path: abs, name: name || basename(abs) || abs, kind, missing: !exists(abs), indexed: false });
  };
  for (const r of o.projectRoots) add(r, basename(resolve(r)), 'root');
  for (const r of o.fileRoots) add(r, basename(resolve(r)), 'extra');
  for (const p of o.projects) add(p.path, p.name, 'project');
  for (const r of out) r.indexed = !r.missing && !out.some((other) => other !== r && !other.missing && isInside(r.path, other.path));
  return out;
}
```

- [ ] **Step 4: Implement `server/files/name-index.ts`**

```ts
import { join, relative } from 'node:path';
import type { NameHit } from '../../shared/types.ts';
import { fuzzyScore } from '../../shared/fuzzy.ts';
import { isInside, pathKey } from '../paths.ts';

export type RootIndex = { root: string; files: string[]; keys: Set<string> };

export const makeIndex = (root: string, files: string[]): RootIndex => ({ root, files, keys: new Set(files.map((f) => f.toLowerCase())) });

export function scoreName(q: string, rel: string): number | null {
  if (/[\\/]/.test(q)) return fuzzyScore(q.replace(/\\/g, '/'), rel);
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  const n = fuzzyScore(q, name);
  const r = fuzzyScore(q, rel);
  if (n === null && r === null) return null;
  const lq = q.toLowerCase().replace(/\s+/g, '');
  const ln = name.toLowerCase();
  const bonus = ln.startsWith(lq) ? 20 : ln.includes(lq) ? 8 : 0;
  return Math.max(n === null ? -Infinity : n * 2 + bonus, r ?? -Infinity);
}

export function rankNames(indexes: RootIndex[], q: string, o: { root?: string; under?: string; limit: number }): NameHit[] {
  const query = q.trim();
  if (!query) return [];
  const scope = o.under ?? o.root;
  const hits: NameHit[] = [];
  for (const idx of indexes) {
    let prefix = '';
    if (scope) {
      if (isInside(scope, idx.root)) {
        const rel = relative(idx.root, scope).replace(/\\/g, '/');
        prefix = rel ? `${rel.toLowerCase()}/` : '';
      } else if (!isInside(idx.root, scope)) continue;
    }
    for (const rel of idx.files) {
      if (prefix && !rel.toLowerCase().startsWith(prefix)) continue;
      const score = scoreName(query, rel);
      if (score === null) continue;
      hits.push({ path: join(idx.root, rel), root: idx.root, rel, name: rel.slice(rel.lastIndexOf('/') + 1), score });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.rel.length - b.rel.length || pathKey(a.path).localeCompare(pathKey(b.path))).slice(0, o.limit);
}
```

`o.root` scopes the search to a root that is not indexed itself (a project inside `Desktop\Codigos`). The prefix filter then works inside the covering index.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/server/files/roots.test.ts tests/unit/server/files/name-index.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/files/roots.ts server/files/name-index.ts tests/unit/server/files/roots.test.ts tests/unit/server/files/name-index.test.ts
git commit -m "feat(files): allowed roots and fuzzy name index ranking"
```

---

### Task 9: Watcher and files service

**Files:**
- Create: `server/files/watch.ts`
- Create: `server/files/service.ts`
- Test: `tests/unit/server/files/watch.test.ts`, `tests/unit/server/files/service.test.ts`, `tests/unit/server/files/watch-real.test.ts`

**Interfaces:**
- Consumes: `Bus` (`server/bus.ts`); `makeIndex`, `rankNames`, `RootIndex` (Task 8); `FileRoot`, `IndexState`, `NamesResult` (Task 1).
- Produces:
  - `type FsWatch = (root: string, onEvent: (file: string | null) => void, onError: (err: unknown) => void) => { close(): void }`
  - `nodeWatch: FsWatch` (recursive `fs.watch`)
  - `type Batch = { paths: string[] } | { full: true }`
  - `createRootWatcher(o: { root: string; onBatch: (b: Batch) => void; watch?: FsWatch; batchMs?: number; maxBatch?: number; retryMs?: number }): { ok(): boolean; close(): void }`. After a successful restart it sends one `{ full: true }`.
  - `type FilesService = { roots(): FileRoot[]; allowed(): string[]; indexedRoots(): string[]; index(): IndexState[]; names(q: string, o?: { root?: string; under?: string; limit?: number }): NamesResult; rebuild(root: string): boolean; sync(): void; stop(): void }`
  - `createFilesService(d: { bus: Bus; getRoots: () => FileRoot[]; listFiles: ((root: string) => Promise<string[]>) | null; watch?: FsWatch; rebuildMs?: number; fullRebuildMs?: number; batchMs?: number; kind?: (p: string) => 'file' | 'dir' | null }): FilesService`

- [ ] **Step 1: Write the failing watcher test**

Create `tests/unit/server/files/watch.test.ts`:

```ts
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRootWatcher, type FsWatch } from '../../../../server/files/watch.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fake() {
  const handles: { onEvent: (f: string | null) => void; onError: (e: unknown) => void; closed: boolean }[] = [];
  const watch: FsWatch = (_root, onEvent, onError) => {
    const h = { onEvent, onError, closed: false };
    handles.push(h);
    return { close: () => { h.closed = true; } };
  };
  return { watch, handles };
}

describe('createRootWatcher', () => {
  it('groups events into one batch of absolute unique paths after 150 ms', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    createRootWatcher({ root: 'C:\\R', watch, onBatch });
    handles[0].onEvent('src\\a.ts');
    handles[0].onEvent('src\\a.ts');
    handles[0].onEvent('b.md');
    vi.advanceTimersByTime(149);
    expect(onBatch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onBatch).toHaveBeenCalledWith({ paths: [join('C:\\R', 'src', 'a.ts'), join('C:\\R', 'b.md')] });
  });

  it('turns a batch over the limit or an unnamed event into full', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    createRootWatcher({ root: 'C:\\R', watch, onBatch, maxBatch: 3 });
    for (let i = 0; i < 5; i++) handles[0].onEvent(`f${i}`);
    vi.advanceTimersByTime(150);
    expect(onBatch).toHaveBeenLastCalledWith({ full: true });
    handles[0].onEvent(null);
    vi.advanceTimersByTime(150);
    expect(onBatch).toHaveBeenLastCalledWith({ full: true });
  });

  it('retries after an error every 30 s and sends full once it is back', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    const w = createRootWatcher({ root: 'C:\\R', watch, onBatch });
    handles[0].onError(new Error('gone'));
    expect(handles[0].closed).toBe(true);
    expect(w.ok()).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(handles).toHaveLength(2);
    expect(w.ok()).toBe(true);
    expect(onBatch).toHaveBeenCalledWith({ full: true });
    w.close();
    expect(handles[1].closed).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `server/files/watch.ts`**

Run: `npx vitest run tests/unit/server/files/watch.test.ts` (expected: FAIL). Then create:

```ts
import { watch as fsWatch } from 'node:fs';
import { join } from 'node:path';

export type FsWatch = (root: string, onEvent: (file: string | null) => void, onError: (err: unknown) => void) => { close(): void };
export type Batch = { paths: string[] } | { full: true };

export const nodeWatch: FsWatch = (root, onEvent, onError) => {
  const w = fsWatch(root, { recursive: true }, (_event, file) => onEvent(file ? String(file) : null));
  w.on('error', onError);
  return w;
};

export function createRootWatcher(o: { root: string; onBatch: (b: Batch) => void; watch?: FsWatch; batchMs?: number; maxBatch?: number; retryMs?: number }): { ok(): boolean; close(): void } {
  const watch = o.watch ?? nodeWatch;
  const batchMs = o.batchMs ?? 150;
  const maxBatch = o.maxBatch ?? 500;
  const retryMs = o.retryMs ?? 30_000;
  let pending = new Set<string>();
  let full = false;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let handle: { close(): void } | null = null;
  let failed = false;
  let closed = false;

  const flush = () => {
    batchTimer = null;
    const b: Batch = full ? { full: true } : { paths: [...pending] };
    pending = new Set();
    full = false;
    o.onBatch(b);
  };
  const onEvent = (file: string | null) => {
    if (closed) return;
    if (file === null) full = true;
    else if (!full) {
      pending.add(join(o.root, file));
      if (pending.size > maxBatch) {
        full = true;
        pending.clear();
      }
    }
    batchTimer ??= setTimeout(flush, batchMs);
  };
  const fail = () => {
    try {
      handle?.close();
    } catch {
      // already closed
    }
    handle = null;
    failed = true;
    if (!closed && !retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        start();
      }, retryMs);
    }
  };
  function start() {
    if (closed) return;
    try {
      handle = watch(o.root, onEvent, fail);
    } catch {
      fail();
      return;
    }
    if (failed) {
      failed = false;
      o.onBatch({ full: true }); // events were missed while the watcher was down
    }
  }

  start();
  return {
    ok: () => handle !== null,
    close() {
      closed = true;
      if (batchTimer) clearTimeout(batchTimer);
      if (retryTimer) clearTimeout(retryTimer);
      handle?.close();
      handle = null;
    },
  };
}
```

Run: `npx vitest run tests/unit/server/files/watch.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing service test**

Create `tests/unit/server/files/service.test.ts`:

```ts
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import { createFilesService } from '../../../../server/files/service.ts';
import type { FsWatch } from '../../../../server/files/watch.ts';
import type { FileRoot, WsEvent } from '../../../../shared/types.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const root = (path: string, o: Partial<FileRoot> = {}): FileRoot => ({ path, name: path, kind: 'root', missing: false, indexed: true, ...o });

function setup(roots: FileRoot[]) {
  const bus = createBus();
  const events: WsEvent[] = [];
  bus.on((e) => events.push(e));
  const handles = new Map<string, { onEvent: (f: string | null) => void; closed: boolean }>();
  const watch: FsWatch = (r, onEvent) => {
    const h = { onEvent, closed: false };
    handles.set(r, h);
    return { close: () => { h.closed = true; } };
  };
  const files: Record<string, string[]> = { 'C:\\Code': ['app/src/a.ts', 'app/README.md'], 'C:\\Docs': ['x.txt'] };
  const listFiles = vi.fn(async (r: string) => files[r] ?? []);
  const kinds: Record<string, 'file' | 'dir' | null> = {};
  let current = roots;
  const svc = createFilesService({ bus, getRoots: () => current, listFiles, watch, kind: (p) => kinds[p] ?? null });
  return { svc, events, handles, listFiles, files, kinds, setRoots: (r: FileRoot[]) => { current = r; } };
}

describe('files service', () => {
  it('watches and indexes only indexed roots, and answers names', async () => {
    const t = setup([root('C:\\Code'), root('C:\\Code\\app', { kind: 'project', indexed: false })]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    expect([...t.handles.keys()]).toEqual(['C:\\Code']);
    expect(t.svc.index()).toEqual([{ root: 'C:\\Code', state: 'ready', count: 2, error: null }]);
    expect(t.svc.names('read').hits[0].path).toBe(join('C:\\Code', 'app', 'README.md'));
    expect(t.svc.names('a', { root: 'C:\\Code\\app' }).hits.every((h) => h.rel.startsWith('app/'))).toBe(true);
    expect(t.svc.allowed()).toEqual(['C:\\Code', 'C:\\Code\\app']);
    expect(t.events.filter((e) => e.type === 'files:index').map((e) => (e.data as { state: string }).state)).toEqual(['building', 'ready']);
  });

  it('emits files:changed and rebuilds only for new or removed indexed paths', async () => {
    const t = setup([root('C:\\Code')]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    t.listFiles.mockClear();
    const a = join('C:\\Code', 'app', 'src', 'a.ts');
    t.kinds[a] = 'file';
    t.handles.get('C:\\Code')!.onEvent('app\\src\\a.ts'); // edit of an indexed file
    t.handles.get('C:\\Code')!.onEvent('node_modules\\x\\y.js'); // ignored folder
    await vi.advanceTimersByTimeAsync(150);
    expect(t.events.at(-1)).toEqual({ type: 'files:changed', data: { root: 'C:\\Code', paths: [a, join('C:\\Code', 'node_modules', 'x', 'y.js')] } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.listFiles).not.toHaveBeenCalled();
    const b = join('C:\\Code', 'app', 'b.ts');
    t.kinds[b] = 'file';
    t.handles.get('C:\\Code')!.onEvent('app\\b.ts'); // new file
    await vi.advanceTimersByTimeAsync(150 + 1000);
    expect(t.listFiles).toHaveBeenCalledTimes(1);
  });

  it('rebuilds 2 s after a full batch and drops roots that went away', async () => {
    const t = setup([root('C:\\Code'), root('C:\\Docs', { kind: 'extra' })]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    t.listFiles.mockClear();
    t.handles.get('C:\\Code')!.onEvent(null);
    await vi.advanceTimersByTimeAsync(150);
    expect(t.events.at(-1)).toEqual({ type: 'files:changed', data: { root: 'C:\\Code', paths: [], full: true } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(t.listFiles).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(t.listFiles).toHaveBeenCalledWith('C:\\Code');
    t.setRoots([root('C:\\Code')]);
    t.svc.sync();
    expect(t.handles.get('C:\\Docs')!.closed).toBe(true);
    expect(t.svc.index().map((s) => s.root)).toEqual(['C:\\Code']);
  });

  it('works without ripgrep: no index, names report partial', () => {
    const bus = createBus();
    const svc = createFilesService({ bus, getRoots: () => [root('C:\\Code')], listFiles: null, watch: () => ({ close() {} }) });
    svc.sync();
    expect(svc.names('x')).toEqual({ hits: [], partial: true });
    svc.stop();
  });
});
```

- [ ] **Step 4: Run it to make sure it fails, then implement `server/files/service.ts`**

Run: `npx vitest run tests/unit/server/files/service.test.ts` (expected: FAIL). Then create:

```ts
import { statSync } from 'node:fs';
import { relative } from 'node:path';
import type { FileRoot, IndexState, NamesResult } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { pathKey } from '../paths.ts';
import { makeIndex, rankNames, type RootIndex } from './name-index.ts';
import { createRootWatcher, type FsWatch } from './watch.ts';

export type FilesService = {
  roots(): FileRoot[];
  allowed(): string[];
  indexedRoots(): string[];
  index(): IndexState[];
  names(q: string, o?: { root?: string; under?: string; limit?: number }): NamesResult;
  rebuild(root: string): boolean;
  sync(): void;
  stop(): void;
};

const statKind = (p: string): 'file' | 'dir' | null => {
  try {
    return statSync(p).isDirectory() ? 'dir' : 'file';
  } catch {
    return null;
  }
};

export function createFilesService(d: {
  bus: Bus;
  getRoots: () => FileRoot[];
  listFiles: ((root: string) => Promise<string[]>) | null;
  watch?: FsWatch;
  rebuildMs?: number;
  fullRebuildMs?: number;
  batchMs?: number;
  kind?: (p: string) => 'file' | 'dir' | null;
}): FilesService {
  const kind = d.kind ?? statKind;
  let roots: FileRoot[] = [];
  const watchers = new Map<string, { root: string; close(): void }>();
  const indexes = new Map<string, RootIndex>();
  const states = new Map<string, IndexState>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const gens = new Map<string, number>();

  const setState = (s: IndexState) => {
    states.set(pathKey(s.root), s);
    d.bus.emit({ type: 'files:index', data: s });
  };

  const build = async (root: string) => {
    if (!d.listFiles) return;
    const k = pathKey(root);
    const gen = (gens.get(k) ?? 0) + 1;
    gens.set(k, gen);
    setState({ root, state: 'building', count: indexes.get(k)?.files.length ?? 0, error: null });
    try {
      const files = await d.listFiles(root);
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      indexes.set(k, makeIndex(root, files));
      setState({ root, state: 'ready', count: files.length, error: null });
    } catch (err) {
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      setState({ root, state: 'error', count: 0, error: err instanceof Error ? err.message : String(err) });
    }
  };

  const schedule = (root: string, ms: number) => {
    const k = pathKey(root);
    clearTimeout(timers.get(k));
    timers.set(k, setTimeout(() => {
      timers.delete(k);
      void build(root);
    }, ms));
  };

  /** True when a batch may have added, removed or renamed indexed files. */
  const needsRebuild = (root: string, paths: string[]) => {
    const idx = indexes.get(pathKey(root));
    return paths.some((p) => {
      const rel = relative(root, p).replace(/\\/g, '/').toLowerCase();
      const segs = rel.split('/');
      if (segs.includes('node_modules') || segs.includes('.git')) return false;
      const k = kind(p);
      if (k === 'dir') return false;
      if (k === 'file') return !idx?.keys.has(rel);
      // Gone: an indexed file, or a folder that held indexed files.
      if (!idx) return true;
      if (idx.keys.has(rel)) return true;
      return idx.files.some((f) => f.toLowerCase().startsWith(`${rel}/`));
    });
  };

  const close = (k: string) => {
    watchers.get(k)?.close();
    watchers.delete(k);
    indexes.delete(k);
    states.delete(k);
    clearTimeout(timers.get(k));
    timers.delete(k);
    gens.set(k, (gens.get(k) ?? 0) + 1);
  };

  return {
    roots: () => roots,
    allowed: () => roots.filter((r) => !r.missing).map((r) => r.path),
    indexedRoots: () => roots.filter((r) => r.indexed).map((r) => r.path),
    index: () => [...states.values()],
    names(q, o = {}) {
      const partial = !d.listFiles || [...states.values()].some((s) => s.state === 'building');
      return { hits: rankNames([...indexes.values()], q, { root: o.root, under: o.under, limit: Math.min(o.limit ?? 50, 50) }), partial };
    },
    rebuild(root) {
      const k = pathKey(root);
      const w = watchers.get(k);
      if (!w) return false;
      void build(w.root);
      return true;
    },
    sync() {
      roots = d.getRoots();
      const wanted = new Map(roots.filter((r) => r.indexed).map((r) => [pathKey(r.path), r.path]));
      for (const k of [...watchers.keys()]) if (!wanted.has(k)) close(k);
      for (const [k, root] of wanted) {
        if (watchers.has(k)) continue;
        const w = createRootWatcher({
          root,
          watch: d.watch,
          batchMs: d.batchMs,
          onBatch: (b) => {
            if ('full' in b) {
              d.bus.emit({ type: 'files:changed', data: { root, paths: [], full: true } });
              schedule(root, d.fullRebuildMs ?? 2000);
            } else if (b.paths.length) {
              d.bus.emit({ type: 'files:changed', data: { root, paths: b.paths } });
              if (needsRebuild(root, b.paths)) schedule(root, d.rebuildMs ?? 1000);
            }
          },
        });
        watchers.set(k, { root, close: () => w.close() });
        void build(root);
      }
    },
    stop() {
      for (const k of [...watchers.keys()]) close(k);
    },
  };
}
```

Run: `npx vitest run tests/unit/server/files/service.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the real watcher test**

Create `tests/unit/server/files/watch-real.test.ts`:

```ts
import { mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createRootWatcher, type Batch } from '../../../../server/files/watch.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-watch-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('recursive fs.watch (real)', () => {
  it('reports create, rename and delete', async () => {
    const seen = new Set<string>();
    const w = createRootWatcher({ root: dir, onBatch: (b: Batch) => { if ('paths' in b) for (const p of b.paths) seen.add(p.toLowerCase()); } });
    await new Promise((r) => setTimeout(r, 200));
    writeFileSync(join(dir, 'a.txt'), 'a');
    renameSync(join(dir, 'a.txt'), join(dir, 'b.txt'));
    unlinkSync(join(dir, 'b.txt'));
    for (let i = 0; i < 40 && !(seen.has(join(dir, 'a.txt').toLowerCase()) && seen.has(join(dir, 'b.txt').toLowerCase())); i++) await new Promise((r) => setTimeout(r, 100));
    w.close();
    expect(seen.has(join(dir, 'a.txt').toLowerCase())).toBe(true);
    expect(seen.has(join(dir, 'b.txt').toLowerCase())).toBe(true);
  }, 10_000);
});
```

Run: `npx vitest run tests/unit/server/files/watch-real.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/files/watch.ts server/files/service.ts tests/unit/server/files/watch.test.ts tests/unit/server/files/service.test.ts tests/unit/server/files/watch-real.test.ts
git commit -m "feat(files): batched recursive watcher and files service with name indexes"
```

---

### Task 10: File routes

**Files:**
- Create: `server/files/routes.ts`
- Modify: `server/services.ts`
- Modify: `server/projects/external.ts`
- Modify: `server/routes.ts` (register the file routes)
- Test: `tests/unit/server/files/routes.test.ts`, and add a case to `tests/unit/server/projects/external.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–9; `repo` recents and drafts (Task 3).
- Produces:
  - `type FilesServices = { service: FilesService; trash: Trash; marks: GitMarksReader; rg: string | null; rgError: string | null }` in `server/services.ts`; `Services.files?: FilesServices`
  - `Services.openExternal: (target: OpenTarget, path: string, o?: { select?: boolean }) => Promise<'ok' | 'not_found'>`
  - `registerFileRoutes(app: FastifyInstance, s: Services): void`
  - The routes of spec 3.4, with the request and response shapes below. Every error body is `{ error, message? }`.

| Route | Request | Success |
|---|---|---|
| `GET /api/files/roots` | — | `FilesInfo` |
| `GET /api/files/list?path=` | — | `FileEntry[]` |
| `GET /api/files/read?path=` | — | `FileText` (415 `{ error: 'binary' }`) |
| `GET /api/files/raw?path=` | — | bytes (415 for other types, 413 over 20 MB) |
| `PUT /api/files/write` | `{ path, content, baseMtime, baseSize, eol, bom }` | `FileStat` (409 `{ error: 'conflict', current }`) |
| `POST /api/files/create` | `{ path, kind }` | 201 `{ path }` (409 `{ error: 'exists' }`) |
| `POST /api/files/rename` | `{ path, name }` | `{ path }` (409 `{ error: 'exists' }`) |
| `POST /api/files/move` / `copy` | `{ paths, dest }` | `BatchResult` |
| `POST /api/files/trash` | `{ paths }` | `BatchResult` (503 `{ error: 'trash_unavailable' }`) |
| `POST /api/files/open-external` | `{ path, target }` | 204 |
| `GET /api/files/names?q=&root=&under=&limit=` | — | `NamesResult` (503 without rg) |
| `POST /api/files/search` | `SearchQuery` | NDJSON `SearchLine`s (503 without rg) |
| `POST /api/files/rebuild` | `{ root }` | 204 (404 unknown root) |
| `GET /api/files/recent` | — | `RecentFile[]` |
| `GET /api/files/drafts` | — | `DraftMeta[]` |
| `GET /api/files/drafts?path=` | — | `FileDraft` (404) |
| `PUT /api/files/drafts` | `{ path, content, baseMtime, baseSize }` | 204 (409 `{ error: 'too_many' }`) |
| `DELETE /api/files/drafts` | `{ path }` | 204 |

- [ ] **Step 1: Write the failing external test case**

Add to `tests/unit/server/projects/external.test.ts`:

```ts
  it('opens Explorer with the item selected when asked', async () => {
    const launch = vi.fn();
    const open = createOpener(launch, () => null);
    expect(await open('explorer', 'C:\\Code\\app\\a.ts', { select: true })).toBe('ok');
    expect(launch).toHaveBeenCalledWith('explorer.exe', ['/select,"C:\\Code\\app\\a.ts"'], { verbatim: true });
  });
```

- [ ] **Step 2: Implement the select option in `server/projects/external.ts`**

```ts
export type Launch = (file: string, args: string[], o?: { verbatim?: boolean }) => void;

export const launchDetached: Launch = (file, args, o) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: o?.verbatim ?? false });
  child.on('error', () => {});
  child.unref();
};

export function createOpener(launch: Launch = launchDetached, findCode: () => string | null = vscodeExe) {
  return async (target: OpenTarget, path: string, o: { select?: boolean } = {}): Promise<'ok' | 'not_found'> => {
    if (target === 'explorer') {
      // Windows paths cannot contain a double quote, so wrapping the validated path in quotes is safe.
      if (o.select) launch('explorer.exe', [`/select,"${path}"`], { verbatim: true });
      else launch('explorer.exe', [path]);
      return 'ok';
    }
    const exe = findCode();
    if (!exe) return 'not_found';
    launch(exe, [path]);
    return 'ok';
  };
}
```

In `server/services.ts`, change `openExternal` to `(target: OpenTarget, path: string, o?: { select?: boolean }) => Promise<'ok' | 'not_found'>` and add:

```ts
import type { Trash } from './files/trash.ts';
import type { FilesService } from './files/service.ts';
import type { GitMarksReader } from './projects/git.ts';

export type FilesServices = {
  service: FilesService;
  trash: Trash;
  marks: GitMarksReader;
  /** Path of the ripgrep binary, or null with `rgError` explaining why. */
  rg: string | null;
  rgError: string | null;
};
```

Then add `files?: FilesServices;` to `Services`.

Run: `npx vitest run tests/unit/server/projects/external.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing routes test**

Create `tests/unit/server/files/routes.test.ts`:

```ts
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import { rgBinary } from '../../../../server/files/rg.ts';
import { createFilesService } from '../../../../server/files/service.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import type { FileRoot, SearchLine } from '../../../../shared/types.ts';

const TOKEN = 'f'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-froutes-'));
const root = join(base, 'root');
afterAll(() => rmSync(base, { recursive: true, force: true }));

let app: FastifyInstance;
let db: Db;
let trash: ReturnType<typeof vi.fn>;
let openExternal: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'src', 'a.ts'), 'export const needle = 1;\r\n');
  writeFileSync(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]));
  writeFileSync(join(root, 'page.html'), '<script>alert(1)</script>');
  db = openDb(':memory:');
  const bus = createBus();
  const roots: FileRoot[] = [{ path: root, name: 'root', kind: 'root', missing: false, indexed: true }];
  const rg = (await rgBinary()).path;
  const service = createFilesService({ bus, getRoots: () => roots, listFiles: async () => ['src/a.ts', 'logo.png'], watch: () => ({ close() {} }) });
  service.sync();
  trash = vi.fn(async (paths: string[]) => paths.map((p) => ({ path: p, error: null })));
  openExternal = vi.fn(async () => 'ok' as const);
  const services = {
    projects: { state: () => ({ roots: [], projects: [] }), remerge: vi.fn(), get: () => undefined } as unknown as Services['projects'],
    settings: () => repo.getSettings(db),
    openExternal,
    onSettings: vi.fn(),
    files: { service, trash, marks: { read: async () => new Map([['src/a.ts', 'M' as const]]) }, rg, rgError: null },
  } as Services;
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
  await new Promise((r) => setTimeout(r, 10)); // let the index build
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const q = (p: string) => encodeURIComponent(p);
const mtime = (p: string) => Math.trunc(statSync(p).mtimeMs);

describe('/api/files', () => {
  it('requires the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/files/list?path=${q(root)}` })).statusCode).toBe(401);
  });

  it('lists roots and folders with git marks, and refuses paths outside', async () => {
    const info = (await call('GET', '/api/files/roots')).json();
    expect(info.roots[0].path).toBe(root);
    expect(info.rgError).toBeNull();
    const list = (await call('GET', `/api/files/list?path=${q(join(root, 'src'))}`)).json();
    expect(list).toEqual([expect.objectContaining({ name: 'a.ts', git: 'M' })]);
    expect((await call('GET', `/api/files/list?path=${q(base)}`)).statusCode).toBe(403);
    expect((await call('GET', `/api/files/list?path=${q(join(root, 'nope'))}`)).statusCode).toBe(404);
  });

  it('reads text, records it as recent and refuses binary', async () => {
    const t = (await call('GET', `/api/files/read?path=${q(join(root, 'src', 'a.ts'))}`)).json();
    expect(t).toMatchObject({ content: 'export const needle = 1;\n', eol: 'crlf', readOnly: false });
    expect((await call('GET', '/api/files/recent')).json()[0].path.toLowerCase()).toBe(join(root, 'src', 'a.ts').toLowerCase());
    expect((await call('GET', `/api/files/read?path=${q(join(root, 'logo.png'))}`)).statusCode).toBe(415);
  });

  it('serves images raw with safe headers and refuses html', async () => {
    const r = await call('GET', `/api/files/raw?path=${q(join(root, 'logo.png'))}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toBe('sandbox');
    expect((await call('GET', `/api/files/raw?path=${q(join(root, 'page.html'))}`)).statusCode).toBe(415);
  });

  it('writes with conflict detection and refuses .git and the root', async () => {
    const p = join(root, 'src', 'a.ts');
    const ok = await call('PUT', '/api/files/write', { path: p, content: 'x\n', baseMtime: mtime(p), baseSize: statSync(p).size, eol: 'crlf', bom: false });
    expect(ok.statusCode).toBe(200);
    expect(readFileSync(p, 'utf8')).toBe('x\r\n');
    const stale = await call('PUT', '/api/files/write', { path: p, content: 'y\n', baseMtime: 1, baseSize: 1, eol: 'lf', bom: false });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: 'conflict', current: { size: 3 } });
    expect((await call('PUT', '/api/files/write', { path: join(root, '.git', 'config'), content: '', baseMtime: 0, baseSize: 0, eol: 'lf', bom: false })).statusCode).toBe(403);
    expect((await call('PUT', '/api/files/write', { path: p, content: 'x', baseMtime: 0, baseSize: 0, eol: 'lf', bom: false, evil: 1 })).statusCode).toBe(400);
  });

  it('creates, renames, copies, moves and trashes', async () => {
    expect((await call('POST', '/api/files/create', { path: join(root, 'docs', 'n.md'), kind: 'file' })).statusCode).toBe(201);
    expect((await call('POST', '/api/files/create', { path: join(root, 'docs', 'n.md'), kind: 'file' })).statusCode).toBe(409);
    expect((await call('POST', '/api/files/create', { path: join(root, '.git', 'x'), kind: 'file' })).statusCode).toBe(403);
    expect((await call('POST', '/api/files/rename', { path: join(root, 'docs', 'n.md'), name: 'm.md' })).json()).toEqual({ path: join(root, 'docs', 'm.md') });
    expect((await call('POST', '/api/files/rename', { path: join(root, 'docs', 'm.md'), name: '../x' })).statusCode).toBe(400);
    expect((await call('POST', '/api/files/rename', { path: root, name: 'x' })).statusCode).toBe(403);
    const copy = (await call('POST', '/api/files/copy', { paths: [join(root, 'docs', 'm.md')], dest: join(root, 'docs') })).json();
    expect(copy.done[0].to).toBe(join(root, 'docs', 'm (cópia).md'));
    const move = (await call('POST', '/api/files/move', { paths: [join(root, 'docs', 'm.md')], dest: join(root, 'src') })).json();
    expect(move.done[0].to).toBe(join(root, 'src', 'm.md'));
    const tr = (await call('POST', '/api/files/trash', { paths: [join(root, 'src', 'm.md'), join(base, 'outside.txt')] })).json();
    expect(tr.done).toEqual([{ from: join(root, 'src', 'm.md'), to: null }]);
    expect(tr.failed[0].path).toBe(join(base, 'outside.txt'));
    expect(trash).toHaveBeenCalledWith([join(root, 'src', 'm.md')]);
  });

  it('answers 503 when the Recycle Bin is unavailable', async () => {
    trash.mockRejectedValueOnce(new Error('trash_unavailable'));
    expect((await call('POST', '/api/files/trash', { paths: [join(root, 'src', 'a.ts')] })).statusCode).toBe(503);
    expect(existsSync(join(root, 'src', 'a.ts'))).toBe(true);
  });

  it('opens externally with selection for files', async () => {
    expect((await call('POST', '/api/files/open-external', { path: join(root, 'src', 'a.ts'), target: 'explorer' })).statusCode).toBe(204);
    expect(openExternal).toHaveBeenCalledWith('explorer', join(root, 'src', 'a.ts'), { select: true });
  });

  it('answers names and streams content search as NDJSON', async () => {
    expect((await call('GET', '/api/files/names?q=a.ts')).json().hits[0].rel).toBe('src/a.ts');
    const r = await call('POST', '/api/files/search', { query: 'needle', regex: false, caseSensitive: false, wholeWord: false });
    expect(r.headers['content-type']).toMatch(/application\/x-ndjson/);
    const lines = r.body.trim().split('\n').map((l) => JSON.parse(l) as SearchLine);
    expect(lines[0]).toMatchObject({ type: 'match', line: 1, col: 14 });
    expect(lines.at(-1)).toMatchObject({ type: 'done', matches: 1, files: 1 });
    const bad = await call('POST', '/api/files/search', { query: '(', regex: true, caseSensitive: false, wholeWord: false });
    expect(JSON.parse(bad.body.trim().split('\n').at(-1)!)).toMatchObject({ type: 'error' });
    expect((await call('POST', '/api/files/search', { query: 'x', regex: false, caseSensitive: false, wholeWord: false, scope: base })).statusCode).toBe(403);
  });

  it('keeps drafts', async () => {
    const p = join(root, 'src', 'a.ts');
    expect((await call('PUT', '/api/files/drafts', { path: p, content: 'draft', baseMtime: 1, baseSize: 2 })).statusCode).toBe(204);
    expect((await call('GET', '/api/files/drafts')).json()).toEqual([expect.objectContaining({ baseMtime: 1 })]);
    expect((await call('GET', `/api/files/drafts?path=${q(p)}`)).json().content).toBe('draft');
    expect((await call('DELETE', '/api/files/drafts', { path: p })).statusCode).toBe(204);
    expect((await call('GET', `/api/files/drafts?path=${q(p)}`)).statusCode).toBe(404);
  });
});
```

- [ ] **Step 4: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/files/routes.test.ts`
Expected: FAIL. The routes return 404.

- [ ] **Step 5: Implement `server/files/routes.ts`**

```ts
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BatchResult, FileStat, FilesInfo, SearchLine, SearchQuery } from '../../shared/types.ts';
import { isInside } from '../paths.ts';
import * as repo from '../repo.ts';
import type { Services } from '../services.ts';
import { decorate, findRepo } from './decorate.ts';
import { copyEntries, createEntry, fsError, LIMITS, listDir, moveEntries, readText, renameEntry, writeText } from './fsops.ts';
import { guardExisting, guardReply, guardTarget, isProtected, validName, type Guarded } from './guard.ts';
import { runSearch } from './rg.ts';

const MB = 1024 * 1024;
const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const pathsSchema = { type: 'array', minItems: 1, maxItems: 500, items: pathSchema } as const;
const pathQuery = { type: 'object', required: ['path'], properties: { path: pathSchema } } as const;
const body = (required: string[], properties: Record<string, unknown>) => ({ type: 'object', required, additionalProperties: strict, properties }) as const;

const RAW_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp', '.pdf': 'application/pdf',
};

const PROTECTED = { error: 'protected', message: 'A raiz e as pastas .git não podem ser alteradas' };

export function registerFileRoutes(app: FastifyInstance, s: Services): void {
  const f = s.files;
  if (!f) return;
  const db = app.devhub.db!;
  const { bus } = app.devhub;
  const allowed = () => f.service.allowed();
  const fail = (reply: FastifyReply, g: Exclude<Guarded, { ok: true }>) => {
    const r = guardReply(g.error);
    return reply.code(r.status).send(r.body);
  };
  const projectOf = (p: string) => s.projects.state().projects.find((x) => isInside(p, x.path))?.path ?? null;
  const noRg = (reply: FastifyReply) => reply.code(503).send({ error: 'rg_unavailable', message: f.rgError ?? 'ripgrep indisponível' });

  app.get('/api/files/roots', async (): Promise<FilesInfo> => ({ roots: f.service.roots(), index: f.service.index(), rgError: f.rgError }));

  app.get<{ Querystring: { path: string } }>('/api/files/list', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    try {
      const entries = await listDir(g.path);
      const repoDir = findRepo(g.path, g.root);
      if (!repoDir) return entries;
      try {
        return decorate(entries, repoDir, await f.marks.read(repoDir));
      } catch {
        return entries; // git missing or broken: the tree still works
      }
    } catch (err) {
      return reply.code(400).send({ error: 'list_failed', message: fsError(err) });
    }
  });

  app.get<{ Querystring: { path: string } }>('/api/files/read', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    try {
      const t = await readText(g.path, { protected: isProtected(g.path, g.root) });
      if (t === 'binary') return reply.code(415).send({ error: 'binary' });
      repo.touchRecent(db, g.path);
      return t;
    } catch (err) {
      return reply.code(400).send({ error: 'read_failed', message: fsError(err) });
    }
  });

  app.get<{ Querystring: { path: string } }>('/api/files/raw', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    const type = RAW_TYPES[extname(g.path).toLowerCase()];
    if (!type) return reply.code(415).send({ error: 'unsupported_type' });
    const st = await stat(g.path);
    if (st.size > LIMITS.raw) return reply.code(413).send({ error: 'too_big', message: 'Arquivo com mais de 20 MB' });
    reply.header('x-content-type-options', 'nosniff').header('content-disposition', 'inline').header('cache-control', 'no-store');
    if (type !== 'application/pdf') reply.header('content-security-policy', 'sandbox');
    return reply.type(type).send(createReadStream(g.path));
  });

  app.put<{ Body: { path: string; content: string; baseMtime: number; baseSize: number; eol: 'lf' | 'crlf'; bom: boolean } }>(
    '/api/files/write',
    {
      bodyLimit: 6 * MB,
      schema: {
        body: body(['path', 'content', 'baseMtime', 'baseSize', 'eol', 'bom'], {
          path: pathSchema, content: { type: 'string', maxLength: 5 * MB }, baseMtime: { type: 'integer', minimum: 0 }, baseSize: { type: 'integer', minimum: 0 }, eol: { enum: ['lf', 'crlf'] }, bom: { type: 'boolean' },
        }),
      },
    },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        const base: FileStat = { mtime: req.body.baseMtime, size: req.body.baseSize };
        const r = await writeText(g.path, req.body.content, base, req.body.eol, req.body.bom);
        if (!r.ok) return reply.code(409).send({ error: 'conflict', current: r.current });
        repo.deleteDraft(db, g.path);
        bus.emit({ type: 'file:saved', data: { path: g.path, projectPath: projectOf(g.path) } });
        return r.stat;
      } catch (err) {
        return reply.code(400).send({ error: 'write_failed', message: fsError(err) });
      }
    },
  );

  app.post<{ Body: { path: string; kind: 'file' | 'dir' } }>(
    '/api/files/create',
    { schema: { body: body(['path', 'kind'], { path: pathSchema, kind: { enum: ['file', 'dir'] } }) } },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        if ((await createEntry(g.path, req.body.kind)) === 'exists') return reply.code(409).send({ error: 'exists', message: 'Já existe um item com esse nome' });
        bus.emit({ type: 'file:created', data: { path: g.path, kind: req.body.kind, projectPath: projectOf(g.path) } });
        return reply.code(201).send({ path: g.path });
      } catch (err) {
        return reply.code(400).send({ error: 'create_failed', message: fsError(err) });
      }
    },
  );

  app.post<{ Body: { path: string; name: string } }>(
    '/api/files/rename',
    { schema: { body: body(['path', 'name'], { path: pathSchema, name: { type: 'string', minLength: 1, maxLength: 255 } }) } },
    async (req, reply) => {
      if (!validName(req.body.name)) return reply.code(400).send(guardReply('bad_name').body);
      const g = await guardExisting(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        const r = await renameEntry(g.path, req.body.name);
        if (r === 'exists') return reply.code(409).send({ error: 'exists', message: 'Já existe um item com esse nome' });
        repo.moveDraft(db, g.path, r);
        return { path: r };
      } catch (err) {
        return reply.code(400).send({ error: 'rename_failed', message: fsError(err) });
      }
    },
  );

  /** Splits a multi-path request into guarded sources and failures. `write` also refuses protected sources. */
  const sources = async (paths: string[], write: boolean): Promise<{ ok: string[]; failed: BatchResult['failed'] }> => {
    const ok: string[] = [];
    const failed: BatchResult['failed'] = [];
    for (const p of paths) {
      const g = await guardExisting(p, allowed());
      if (!g.ok) failed.push({ path: p, error: guardReply(g.error).body.message });
      else if (write && isProtected(g.path, g.root)) failed.push({ path: p, error: PROTECTED.message });
      else ok.push(g.path);
    }
    return { ok, failed };
  };
  /** An existing folder inside the roots and outside `.git`. The root itself is a valid destination. */
  const destination = async (dest: string): Promise<Guarded> => {
    const g = await guardExisting(dest, allowed());
    if (!g.ok) return g;
    const insideGit = isProtected(g.path, g.root) && g.path.toLowerCase() !== g.root.toLowerCase();
    return insideGit ? { ok: false, error: 'outside' } : g;
  };

  for (const op of ['move', 'copy'] as const) {
    app.post<{ Body: { paths: string[]; dest: string } }>(
      `/api/files/${op}`,
      { schema: { body: body(['paths', 'dest'], { paths: pathsSchema, dest: pathSchema }) } },
      async (req, reply) => {
        const d = await destination(req.body.dest);
        if (!d.ok) return fail(reply, d);
        const src = await sources(req.body.paths, op === 'move');
        const r = op === 'move' ? await moveEntries(src.ok, d.path) : await copyEntries(src.ok, d.path);
        if (op === 'move') for (const x of r.done) if (x.to) repo.moveDraft(db, x.from, x.to);
        return { done: r.done, failed: [...src.failed, ...r.failed] };
      },
    );
  }

  app.post<{ Body: { paths: string[] } }>('/api/files/trash', { schema: { body: body(['paths'], { paths: pathsSchema }) } }, async (req, reply) => {
    const src = await sources(req.body.paths, true);
    let results: { path: string; error: string | null }[];
    try {
      results = await f.trash(src.ok);
    } catch {
      return reply.code(503).send({ error: 'trash_unavailable', message: 'A Lixeira do Windows não respondeu' });
    }
    const out: BatchResult = { done: [], failed: [...src.failed] };
    for (const r of results) {
      if (r.error) out.failed.push({ path: r.path, error: r.error });
      else {
        out.done.push({ from: r.path, to: null });
        repo.deleteDraft(db, r.path);
        repo.forgetRecent(db, r.path);
      }
    }
    return out;
  });

  app.post<{ Body: { path: string; target: 'vscode' | 'explorer' } }>(
    '/api/files/open-external',
    { schema: { body: body(['path', 'target'], { path: pathSchema, target: { enum: ['vscode', 'explorer'] } }) } },
    async (req, reply) => {
      const g = await guardExisting(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      const isFile = !(await stat(g.path)).isDirectory();
      const r = await s.openExternal(req.body.target, g.path, { select: req.body.target === 'explorer' && isFile });
      if (r === 'not_found') return reply.code(404).send({ error: 'app_not_found', message: 'VSCode não encontrado' });
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { q?: string; root?: string; under?: string; limit?: number } }>(
    '/api/files/names',
    { schema: { querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 200 }, root: pathSchema, under: pathSchema, limit: { type: 'integer', minimum: 1, maximum: 50 } } } } },
    async (req, reply) => {
      if (!f.rg) return noRg(reply);
      return f.service.names(req.query.q ?? '', { root: req.query.root, under: req.query.under, limit: req.query.limit });
    },
  );

  const active: AbortController[] = [];
  app.post<{ Body: SearchQuery }>(
    '/api/files/search',
    {
      schema: {
        body: body(['query', 'regex', 'caseSensitive', 'wholeWord'], {
          query: { type: 'string', minLength: 1, maxLength: 500 }, regex: { type: 'boolean' }, caseSensitive: { type: 'boolean' }, wholeWord: { type: 'boolean' }, scope: pathSchema,
          include: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 200 } },
          exclude: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 200 } },
        }),
      },
    },
    async (req, reply) => {
      const rg = f.rg;
      if (!rg) return noRg(reply);
      let roots = f.service.indexedRoots();
      if (req.body.scope) {
        const g = await guardExisting(req.body.scope, allowed());
        if (!g.ok) return fail(reply, g);
        roots = [g.path];
      }
      const ac = new AbortController();
      active.push(ac);
      if (active.length > 2) active.shift()!.abort();
      const out = new PassThrough();
      const write = (l: SearchLine) => out.write(`${JSON.stringify(l)}\n`);
      reply.raw.on('close', () => ac.abort());
      const finish = () => {
        const i = active.indexOf(ac);
        if (i >= 0) active.splice(i, 1);
        out.end();
      };
      if (roots.length === 0) {
        write({ type: 'done', matches: 0, files: 0, ms: 0, truncated: false });
        finish();
      } else {
        runSearch({ rg, query: req.body, roots, onMatch: write, signal: ac.signal })
          .then((r) => write({ type: 'done', ...r }))
          .catch((err: unknown) => write({ type: 'error', message: err instanceof Error ? err.message : String(err) }))
          .finally(finish);
      }
      return reply.type('application/x-ndjson').header('cache-control', 'no-store').send(out);
    },
  );

  app.post<{ Body: { root: string } }>('/api/files/rebuild', { schema: { body: body(['root'], { root: pathSchema }) } }, async (req, reply) =>
    f.service.rebuild(req.body.root) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' }),
  );

  app.get('/api/files/recent', async () => repo.listRecent(db));

  app.get<{ Querystring: { path?: string } }>('/api/files/drafts', { schema: { querystring: { type: 'object', properties: { path: pathSchema } } } }, async (req, reply) => {
    if (!req.query.path) return repo.listDrafts(db);
    return repo.getDraft(db, req.query.path) ?? reply.code(404).send({ error: 'not_found' });
  });

  app.put<{ Body: { path: string; content: string; baseMtime: number; baseSize: number } }>(
    '/api/files/drafts',
    {
      bodyLimit: 6 * MB,
      schema: { body: body(['path', 'content', 'baseMtime', 'baseSize'], { path: pathSchema, content: { type: 'string', maxLength: 5 * MB }, baseMtime: { type: 'integer', minimum: 0 }, baseSize: { type: 'integer', minimum: 0 } }) },
    },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (repo.putDraft(db, { ...req.body, path: g.path }) === 'too_many') return reply.code(409).send({ error: 'too_many', message: 'Limite de 20 rascunhos atingido' });
      return reply.code(204).send();
    },
  );

  app.delete<{ Body: { path: string } }>('/api/files/drafts', { schema: { body: body(['path'], { path: pathSchema }) } }, async (req, reply) => {
    repo.deleteDraft(db, req.body.path);
    return reply.code(204).send();
  });
}
```

- [ ] **Step 6: Register the routes**

In `server/routes.ts`, import `registerFileRoutes` from `./files/routes.ts` and call `registerFileRoutes(app, services);` inside the `if (services)` block.

- [ ] **Step 7: Run the tests**

Run: `npx vitest run tests/unit/server/files/routes.test.ts tests/unit/server/projects`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add server/files/routes.ts server/services.ts server/projects/external.ts server/routes.ts tests/unit/server/files/routes.test.ts tests/unit/server/projects/external.test.ts
git commit -m "feat(files): /api/files routes with guard, conflict check, trash, NDJSON search and drafts"
```

---

### Task 11: Watching channel and server wiring

**Files:**
- Create: `server/files/watching.ts`
- Modify: `server/ws.ts`
- Modify: `server/index.ts`
- Test: `tests/unit/server/files/watching.test.ts`, and add a case to `tests/unit/server/ws.test.ts`

**Interfaces:**
- Consumes: `pathKey` (`server/paths.ts`); `FilesChanged` (Task 1); `createFilesService` (Task 9); `computeRoots` (Task 8); `rgBinary`, `listFiles` (Task 7); `createTrash` (Task 5); `createGitMarks` (Task 6).
- Produces:
  - `MAX_WATCHING = 300`
  - `type Watching = { dirs: Set<string>; files: Set<string> }`
  - `emptyWatching(): Watching`
  - `parseWatching(raw: string): Watching | null`
  - `filterChanged(c: FilesChanged, w: Watching): FilesChanged | null`
  - `/ws` accepts `files:watching` and forwards `files:changed` only when it matches that socket.

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/server/files/watching.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { emptyWatching, filterChanged, parseWatching } from '../../../../server/files/watching.ts';

describe('watching', () => {
  it('parses a valid message into case-folded sets', () => {
    const w = parseWatching(JSON.stringify({ type: 'files:watching', dirs: ['C:\\Code\\App'], files: ['C:\\Code\\App\\a.ts'] }))!;
    expect([...w.dirs]).toEqual(['c:\\code\\app']);
    expect([...w.files]).toEqual(['c:\\code\\app\\a.ts']);
  });

  it('refuses malformed or oversized messages', () => {
    expect(parseWatching('nope')).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'other', dirs: [], files: [] }))).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'files:watching', dirs: [1], files: [] }))).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'files:watching', dirs: Array(301).fill('C:\\x'), files: [] }))).toBeNull();
  });

  it('keeps only paths in watched folders or watched files, and always passes full', () => {
    const w = parseWatching(JSON.stringify({ type: 'files:watching', dirs: ['C:\\R\\src'], files: ['C:\\R\\README.md'] }))!;
    expect(filterChanged({ root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\src\\deep\\b.ts', 'C:\\R\\readme.md', 'C:\\R\\x.ts'] }, w))
      .toEqual({ root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\readme.md'] });
    expect(filterChanged({ root: 'C:\\R', paths: ['C:\\R\\x.ts'] }, w)).toBeNull();
    expect(filterChanged({ root: 'C:\\R', paths: [], full: true }, emptyWatching())).toEqual({ root: 'C:\\R', paths: [], full: true });
  });
});
```

Add to `tests/unit/server/ws.test.ts`:

```ts
  it('forwards files:changed only for what the socket watches', async () => {
    const got: unknown[] = [];
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } }, { onInit: (sock) => sock.on('message', (d: Buffer) => got.push(JSON.parse(String(d)))) });
    ws.send(JSON.stringify({ type: 'files:watching', dirs: ['C:\\R\\src'], files: [] }));
    await new Promise((r) => setTimeout(r, 50));
    bus.emit({ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\other.ts'] } });
    bus.emit({ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\other.ts'] } });
    await new Promise((r) => setTimeout(r, 50));
    expect(got).toEqual([{ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\src\\a.ts'] } }]);
    ws.terminate();
  });
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/server/files/watching.test.ts tests/unit/server/ws.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `server/files/watching.ts`**

```ts
import { dirname } from 'node:path';
import type { FilesChanged } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';

export const MAX_WATCHING = 300;
export type Watching = { dirs: Set<string>; files: Set<string> };
export const emptyWatching = (): Watching => ({ dirs: new Set(), files: new Set() });

const isPathList = (v: unknown): v is string[] => Array.isArray(v) && v.every((p) => typeof p === 'string' && p.length > 0 && p.length <= 260);

export function parseWatching(raw: string): Watching | null {
  let m: { type?: unknown; dirs?: unknown; files?: unknown };
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (m?.type !== 'files:watching' || !isPathList(m.dirs) || !isPathList(m.files)) return null;
  if (m.dirs.length + m.files.length > MAX_WATCHING) return null;
  return { dirs: new Set(m.dirs.map(pathKey)), files: new Set(m.files.map(pathKey)) };
}

export function filterChanged(c: FilesChanged, w: Watching): FilesChanged | null {
  if (c.full) return c;
  const paths = c.paths.filter((p) => w.files.has(pathKey(p)) || w.dirs.has(pathKey(dirname(p))));
  return paths.length ? { root: c.root, paths } : null;
}
```

- [ ] **Step 4: Filter per socket in `server/ws.ts`**

```ts
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { WsEvent } from '../shared/types.ts';
import { emptyWatching, filterChanged, parseWatching } from './files/watching.ts';

export async function registerWs(app: FastifyInstance): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  const { bus } = app.devhub;
  app.get('/ws', { websocket: true }, (socket) => {
    let watching = emptyWatching();
    const send = (e: WsEvent) => {
      if (socket.readyState !== socket.OPEN) return;
      if (e.type === 'files:changed') {
        const data = filterChanged(e.data, watching);
        if (!data) return;
        socket.send(JSON.stringify({ type: 'files:changed', data }));
        return;
      }
      socket.send(JSON.stringify(e));
    };
    socket.on('message', (raw: Buffer) => {
      const w = parseWatching(String(raw));
      if (w) watching = w;
    });
    for (const type of ['telemetry', 'projects', 'pty:list', 'procs', 'keepawake'] as const) {
      const last = bus.last(type);
      if (last) send(last);
    }
    const off = bus.on(send);
    socket.on('close', off);
    socket.on('error', off);
  });
}
```

- [ ] **Step 5: Wire the files service in `server/index.ts`**

Add the imports:

```ts
import { listFiles, rgBinary } from './files/rg.ts';
import { computeRoots } from './files/roots.ts';
import { createFilesService, type FilesService } from './files/service.ts';
import { createTrash } from './files/trash.ts';
import { createGitMarks } from './projects/git.ts';
```

After `let manager: PtyManager | null = null;`, add `let files: FilesService | null = null;`. Inside `if (db) { … }`, after `await registry.start();`, add:

```ts
  const rg = await rgBinary();
  if (rg.error) console.error(`DEVHUB: busca indisponível: ${rg.error}`);
  const rgPath = rg.path;
  const filesSvc = createFilesService({
    bus,
    getRoots: () => computeRoots({ projects: registry!.state().projects.filter((p) => !p.missing), projectRoots: effectiveRoots(settings()), fileRoots: settings().fileRoots }),
    listFiles: rgPath ? (root) => listFiles(rgPath, root) : null,
  });
  files = filesSvc;
  filesSvc.sync();
  bus.on((e) => {
    if (e.type === 'projects') filesSvc.sync();
  });
```

In the `onSettings` callback, before the keep-awake line, add:

```ts
      const fileRoots = JSON.stringify(s.fileRoots);
      if (fileRoots !== lastFileRoots) {
        lastFileRoots = fileRoots;
        filesSvc.sync();
      }
```

Declare `let lastFileRoots = JSON.stringify(settings().fileRoots);` next to `lastRoots`. Add to the `services` object:

```ts
    files: { service: filesSvc, trash: createTrash(), marks: createGitMarks(), rg: rg.path, rgError: rg.error },
```

In `shutdown`, call `files?.stop();` right after `registry?.stop();`.

When the project roots change, `reg.refresh()` emits `projects`, and that event already calls `filesSvc.sync()`. `onSettings` does not need a second call for that case.

- [ ] **Step 6: Run the tests and the typecheck**

Run: `npx vitest run tests/unit/server && npm run typecheck`
Expected: PASS and no type errors. `index-smoke.test.ts` starts the real server. It must still report ready.

- [ ] **Step 7: Commit**

```bash
git add server/files/watching.ts server/ws.ts server/index.ts tests/unit/server/files/watching.test.ts tests/unit/server/ws.test.ts
git commit -m "feat(files): per-socket watching filter and files service wiring"
```
