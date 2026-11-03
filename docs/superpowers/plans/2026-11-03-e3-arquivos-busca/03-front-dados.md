# E3 · Part 3 — Front: data, documents and palette

Read `00-index.md` first. It holds the global constraints. The server API comes from Part 2 (`02-servidor-busca.md`, Task 10).

The browser cannot use `node:path`. Every path helper on the front lives in `web/src/files/paths.ts` and assumes Windows paths, because DEVHUB only runs on Windows.

---

### Task 12: Front data layer

**Files:**
- Create: `web/src/files/paths.ts`
- Create: `web/src/files/store.ts`
- Modify: `web/src/lib/api.ts`
- Modify: `web/src/lib/ws.ts` (`send`)
- Modify: `web/src/lib/live.ts`
- Test: `tests/unit/web/files-paths.test.ts`, `tests/unit/web/files-store.test.ts`, and add a case to `tests/unit/web/ws.test.ts`

**Interfaces:**
- Consumes: shared types (Task 1); routes (Task 10).
- Produces:
  - `paths.ts`: `keyOf(p)`, `samePathKey(a, b)`, `parentOf(p)`, `baseName(p)`, `joinPath(dir, name)`, `extOf(p)` (lowercase, with the dot, `''` when none), `isUnder(child, parent)`, `relTo(root, p)` (`/`-separated)
  - `ApiError` gains `data: unknown` (the parsed JSON error body)
  - `api.filesInfo()`, `api.listDir(path)`, `api.readFile(path)`, `api.writeFile(b)`, `api.createFile(path, kind)`, `api.renameFile(path, name)`, `api.moveFiles(paths, dest)`, `api.copyFiles(paths, dest)`, `api.trashFiles(paths)`, `api.openFileExternal(path, target)`, `api.names(q, o?)`, `api.rebuildIndex(root)`, `api.recentFiles()`, `api.getDraft(path)`, `api.putDraft(d)`, `api.deleteDraft(path)`, and `rawUrl(path): string`
  - `connectWs(…)` returns `{ close(): void; send(m: WsClientMessage): boolean }`
  - `useFiles` store: `info: FilesInfo | null`, `dirs: Record<string, DirState>` (keyed by `keyOf`), `load()`, `loadDir(path)`, `setIndex(s)`, `changed(c)`, `watch(owner, dirs, files)`, `unwatch(owner)`, `resend()`
  - `type DirState = { path: string; entries: FileEntry[]; loading: boolean; error: string | null }` (`path` keeps the original casing)
  - `setFilesSender(fn: ((m: WsClientMessage) => void) | null): void`, `onDiskChange(fn: (c: FilesChanged) => void): () => void`
  - `live.ts` routes `files:changed` and `files:index`, reloads `useFiles` info on `projects`, and installs the sender

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/web/files-paths.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { baseName, extOf, isUnder, joinPath, keyOf, parentOf, relTo, samePathKey } from '../../../web/src/files/paths.ts';

describe('front path helpers', () => {
  it('normalizes and compares Windows paths', () => {
    expect(keyOf('C:/Code/App/')).toBe('c:\\code\\app');
    expect(keyOf('C:\\')).toBe('c:\\');
    expect(samePathKey('C:\\A\\b.ts', 'c:/a/B.TS')).toBe(true);
  });

  it('splits and joins', () => {
    expect(parentOf('C:\\Code\\app\\a.ts')).toBe('C:\\Code\\app');
    expect(parentOf('C:\\Code')).toBe('C:\\');
    expect(baseName('C:\\Code\\app\\')).toBe('app');
    expect(joinPath('C:\\Code\\', 'a.ts')).toBe('C:\\Code\\a.ts');
    expect(extOf('C:\\x\\README.MD')).toBe('.md');
    expect(extOf('C:\\x\\.env')).toBe('');
    expect(extOf('Makefile')).toBe('');
  });

  it('tells containment and relative paths', () => {
    expect(isUnder('C:\\Code\\app\\a.ts', 'c:\\code')).toBe(true);
    expect(isUnder('C:\\Code2\\a.ts', 'C:\\Code')).toBe(false);
    expect(isUnder('C:\\Code', 'C:\\Code')).toBe(true);
    expect(relTo('C:\\Code', 'C:\\Code\\app\\a.ts')).toBe('app/a.ts');
  });
});
```

Create `tests/unit/web/files-store.test.ts`:

```ts
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null })),
    listDir: vi.fn(async (p: string) => [{ name: 'a.ts', path: `${p}\\a.ts`, dir: false, size: 1, mtime: 1, hidden: false, ignored: false, git: null, dirty: false }]),
  },
}));

import { api } from '../../../web/src/lib/api.ts';
import { onDiskChange, setFilesSender, useFiles } from '../../../web/src/files/store.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useFiles.setState({ info: null, dirs: {} });
});
afterEach(() => {
  vi.useRealTimers();
  setFilesSender(null);
});

describe('useFiles', () => {
  it('loads roots and folders keyed without case', async () => {
    await useFiles.getState().load();
    expect(useFiles.getState().info?.roots[0].path).toBe('C:\\R');
    await useFiles.getState().loadDir('C:\\R\\Src');
    expect(useFiles.getState().dirs['c:\\r\\src'].entries[0].name).toBe('a.ts');
  });

  it('sends the union of watched paths, debounced, and resends on demand', () => {
    const sent: unknown[] = [];
    setFilesSender((m) => sent.push(m));
    useFiles.getState().watch('w1', ['C:\\R'], ['C:\\R\\a.ts']);
    useFiles.getState().watch('w2', ['C:\\R', 'C:\\R\\src'], []);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([{ type: 'files:watching', dirs: ['C:\\R', 'C:\\R\\src'], files: ['C:\\R\\a.ts'] }]);
    useFiles.getState().unwatch('w2');
    vi.advanceTimersByTime(100);
    expect(sent.at(-1)).toEqual({ type: 'files:watching', dirs: ['C:\\R'], files: ['C:\\R\\a.ts'] });
    useFiles.getState().resend();
    expect(sent).toHaveLength(3);
  });

  it('caps the watched list at 300 paths, files first', () => {
    const sent: { dirs: string[]; files: string[] }[] = [];
    setFilesSender((m) => sent.push(m));
    useFiles.getState().watch('w', Array.from({ length: 400 }, (_, i) => `C:\\d${i}`), ['C:\\f1', 'C:\\f2']);
    vi.advanceTimersByTime(100);
    expect(sent[0].files).toEqual(['C:\\f1', 'C:\\f2']);
    expect(sent[0].dirs).toHaveLength(298);
  });

  it('reloads cached folders touched by a change and tells disk listeners', async () => {
    await useFiles.getState().loadDir('C:\\R');
    await useFiles.getState().loadDir('C:\\R\\other');
    vi.mocked(api.listDir).mockClear();
    const seen = vi.fn();
    const off = onDiskChange(seen);
    useFiles.getState().changed({ root: 'C:\\R', paths: ['C:\\R\\b.ts'] });
    await vi.runAllTimersAsync();
    expect(api.listDir).toHaveBeenCalledTimes(1);
    expect(api.listDir).toHaveBeenCalledWith('C:\\R');
    expect(seen).toHaveBeenCalledWith({ root: 'C:\\R', paths: ['C:\\R\\b.ts'] });
    useFiles.getState().changed({ root: 'C:\\R', paths: [], full: true });
    await vi.runAllTimersAsync();
    expect(api.listDir).toHaveBeenCalledTimes(3);
    off();
  });

  it('updates one index state', async () => {
    await useFiles.getState().load();
    useFiles.getState().setIndex({ root: 'C:\\R', state: 'ready', count: 9, error: null });
    expect(useFiles.getState().info?.index).toEqual([{ root: 'C:\\R', state: 'ready', count: 9, error: null }]);
  });
});
```

Add to `tests/unit/web/ws.test.ts`, following that file's fake `WebSocket` setup:

```ts
  it('sends client messages only while open', () => {
    const conn = connectWs(() => {}, () => {}, 'ws://x/ws');
    const sock = sockets.at(-1)!;
    expect(conn.send({ type: 'files:watching', dirs: [], files: [] })).toBe(false);
    sock.readyState = 1;
    sock.onopen?.(new Event('open'));
    expect(conn.send({ type: 'files:watching', dirs: ['C:\\R'], files: [] })).toBe(true);
    expect(sock.sent).toEqual([JSON.stringify({ type: 'files:watching', dirs: ['C:\\R'], files: [] })]);
    conn.close();
  });
```

If the fake socket in `ws.test.ts` has no `readyState` or `sent` field, add them to the fake class (`readyState = 0; sent: string[] = []; send(d: string) { this.sent.push(d); }`).

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/files-paths.test.ts tests/unit/web/files-store.test.ts tests/unit/web/ws.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `web/src/files/paths.ts`**

```ts
const trimEnd = (p: string) => (/^[a-zA-Z]:[\\/]?$/.test(p) ? `${p.slice(0, 2)}\\` : p.replace(/[\\/]+$/, ''));

export const keyOf = (p: string): string => trimEnd(p.replace(/\//g, '\\')).toLowerCase();
export const samePathKey = (a: string, b: string): boolean => keyOf(a) === keyOf(b);

export function parentOf(p: string): string {
  const t = trimEnd(p.replace(/\//g, '\\'));
  const i = t.lastIndexOf('\\');
  if (i < 0) return t;
  const up = t.slice(0, i);
  return /^[a-zA-Z]:$/.test(up) ? `${up}\\` : up;
}

export const baseName = (p: string): string => trimEnd(p.replace(/\//g, '\\')).split('\\').pop() ?? p;
export const joinPath = (dir: string, name: string): string => `${dir.replace(/[\\/]+$/, '')}\\${name}`;

export function extOf(p: string): string {
  const b = baseName(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i).toLowerCase() : '';
}

export function isUnder(child: string, parent: string): boolean {
  const c = keyOf(child);
  const p = keyOf(parent);
  return c === p || c.startsWith(p.endsWith('\\') ? p : `${p}\\`);
}

export const relTo = (root: string, p: string): string =>
  isUnder(p, root) ? p.replace(/\//g, '\\').slice(trimEnd(root.replace(/\//g, '\\')).length).replace(/^\\/, '').replace(/\\/g, '/') : p;
```

- [ ] **Step 4: Extend the API client in `web/src/lib/api.ts`**

Give `ApiError` the error body:

```ts
export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data: unknown = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
```

In `req`, keep the parsed body:

```ts
  if (!res.ok) {
    let message = res.statusText;
    let data: unknown = null;
    try {
      data = await res.json();
      const d = data as { error?: string; message?: string };
      message = d.message ?? d.error ?? message;
    } catch {
      // body was not JSON
    }
    throw new ApiError(res.status, message, data);
  }
```

Add the E3 types to the import from `shared/types.ts` (`BatchResult`, `FileDraft`, `FileEntry`, `FilesInfo`, `FileStat`, `FileText`, `Eol`, `NamesResult`, `RecentFile`). Then add:

```ts
const enc = encodeURIComponent;
export const rawUrl = (path: string): string => `/api/files/raw?path=${enc(path)}`;
```

and these entries to the `api` object:

```ts
  filesInfo: () => req<FilesInfo>('GET', '/api/files/roots'),
  listDir: (path: string) => req<FileEntry[]>('GET', `/api/files/list?path=${enc(path)}`),
  readFile: (path: string) => req<FileText>('GET', `/api/files/read?path=${enc(path)}`),
  writeFile: (b: { path: string; content: string; baseMtime: number; baseSize: number; eol: Eol; bom: boolean }) => req<FileStat>('PUT', '/api/files/write', b),
  createFile: (path: string, kind: 'file' | 'dir') => req<{ path: string }>('POST', '/api/files/create', { path, kind }),
  renameFile: (path: string, name: string) => req<{ path: string }>('POST', '/api/files/rename', { path, name }),
  moveFiles: (paths: string[], dest: string) => req<BatchResult>('POST', '/api/files/move', { paths, dest }),
  copyFiles: (paths: string[], dest: string) => req<BatchResult>('POST', '/api/files/copy', { paths, dest }),
  trashFiles: (paths: string[]) => req<BatchResult>('POST', '/api/files/trash', { paths }),
  openFileExternal: (path: string, target: 'vscode' | 'explorer') => req<void>('POST', '/api/files/open-external', { path, target }),
  names: (q: string, o: { root?: string; under?: string; limit?: number } = {}) => {
    const p = new URLSearchParams({ q });
    if (o.root) p.set('root', o.root);
    if (o.under) p.set('under', o.under);
    if (o.limit) p.set('limit', String(o.limit));
    return req<NamesResult>('GET', `/api/files/names?${p}`);
  },
  rebuildIndex: (root: string) => req<void>('POST', '/api/files/rebuild', { root }),
  recentFiles: () => req<RecentFile[]>('GET', '/api/files/recent'),
  getDraft: (path: string) => req<FileDraft>('GET', `/api/files/drafts?path=${enc(path)}`),
  putDraft: (d: { path: string; content: string; baseMtime: number; baseSize: number }) => req<void>('PUT', '/api/files/drafts', d),
  deleteDraft: (path: string) => req<void>('DELETE', '/api/files/drafts', { path }),
```

- [ ] **Step 5: Add `send` to `web/src/lib/ws.ts`**

Import `WsClientMessage`, change the return type to `{ close(): void; send(m: WsClientMessage): boolean }`, and add next to `close`:

```ts
    send(m) {
      if (!socket || socket.readyState !== 1) return false; // 1 = OPEN
      socket.send(JSON.stringify(m));
      return true;
    },
```

- [ ] **Step 6: Implement `web/src/files/store.ts`**

```ts
import { create } from 'zustand';
import type { FileEntry, FilesChanged, FilesInfo, IndexState, WsClientMessage } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { isUnder, keyOf, parentOf } from './paths.ts';

export type DirState = { path: string; entries: FileEntry[]; loading: boolean; error: string | null };

type FilesStore = {
  info: FilesInfo | null;
  dirs: Record<string, DirState>;
  load(): Promise<void>;
  loadDir(path: string): Promise<void>;
  setIndex(s: IndexState): void;
  changed(c: FilesChanged): void;
  watch(owner: string, dirs: string[], files: string[]): void;
  unwatch(owner: string): void;
  resend(): void;
};

const MAX_WATCHING = 300;
const owners = new Map<string, { dirs: string[]; files: string[] }>();
const diskListeners = new Set<(c: FilesChanged) => void>();
let sender: ((m: WsClientMessage) => void) | null = null;
let sendTimer: ReturnType<typeof setTimeout> | null = null;

export const setFilesSender = (fn: ((m: WsClientMessage) => void) | null): void => {
  sender = fn;
};
export function onDiskChange(fn: (c: FilesChanged) => void): () => void {
  diskListeners.add(fn);
  return () => diskListeners.delete(fn);
}

function union(pick: 'dirs' | 'files'): string[] {
  const seen = new Map<string, string>();
  for (const o of owners.values()) for (const p of o[pick]) if (!seen.has(keyOf(p))) seen.set(keyOf(p), p);
  return [...seen.values()];
}

function message(): WsClientMessage {
  const files = union('files').slice(0, MAX_WATCHING);
  const dirs = union('dirs').slice(0, MAX_WATCHING - files.length);
  return { type: 'files:watching', dirs, files };
}

function scheduleSend() {
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    sender?.(message());
  }, 100);
}

export const useFiles = create<FilesStore>((set, get) => ({
  info: null,
  dirs: {},
  async load() {
    set({ info: await api.filesInfo() });
  },
  async loadDir(path) {
    const k = keyOf(path);
    const prev = get().dirs[k];
    set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries: prev?.entries ?? [], loading: true, error: null } } }));
    try {
      const entries = await api.listDir(path);
      set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries, loading: false, error: null } } }));
    } catch (e) {
      set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries: [], loading: false, error: e instanceof Error ? e.message : String(e) } } }));
    }
  },
  setIndex(st) {
    const info = get().info;
    if (!info) return;
    const index = [...info.index.filter((i) => keyOf(i.root) !== keyOf(st.root)), st];
    set({ info: { ...info, index } });
  },
  changed(c) {
    // Reload every cached folder that the batch touched (or every folder under the root for a full batch).
    const touched = new Set(c.paths.map((p) => keyOf(parentOf(p))));
    for (const p of c.paths) touched.add(keyOf(p)); // a changed folder itself (renamed, emptied)
    const reload = Object.keys(get().dirs).filter((k) => (c.full ? isUnder(k, c.root) : touched.has(k)));
    for (const k of reload) void get().loadDir(get().dirs[k].path);
    for (const fn of diskListeners) fn(c);
  },
  watch(owner, dirs, files) {
    owners.set(owner, { dirs, files });
    scheduleSend();
  },
  unwatch(owner) {
    owners.delete(owner);
    scheduleSend();
  },
  resend() {
    sender?.(message());
  },
}));
```

A cached folder that is no longer watched is still reloaded when it changes. The cost is small, and it keeps an expanded-then-collapsed folder fresh.

- [ ] **Step 7: Route the events in `web/src/lib/live.ts`**

```ts
import type { WsEvent } from '../../../shared/types.ts';
import { setFilesSender, useFiles } from '../files/store.ts';
// …existing imports…

export function handleEvent(e: WsEvent): void {
  switch (e.type) {
    // …existing cases…
    case 'projects':
      useProjects.getState().set(e.data);
      if (useFiles.getState().info) void useFiles.getState().load().catch(() => {});
      break;
    case 'files:changed':
      useFiles.getState().changed(e.data);
      break;
    case 'files:index':
      useFiles.getState().setIndex(e.data);
      break;
  }
}

export function startLive(): () => void {
  const conn = connectWs(handleEvent, (status) => {
    useTelemetry.setState((s) => ({ status, everOpen: s.everOpen || status === 'open' }));
    if (status === 'open') useFiles.getState().resend();
  });
  setFilesSender((m) => conn.send(m));
  return () => {
    setFilesSender(null);
    conn.close();
  };
}
```

Keep the existing `projects` case body and add the `useFiles` line to it. Do not add a second `projects` case.

- [ ] **Step 8: Run the tests and the typecheck**

Run: `npx vitest run tests/unit/web && npm run typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add web/src/files/paths.ts web/src/files/store.ts web/src/lib/api.ts web/src/lib/ws.ts web/src/lib/live.ts tests/unit/web/files-paths.test.ts tests/unit/web/files-store.test.ts tests/unit/web/ws.test.ts
git commit -m "feat(web): files store, path helpers, E3 API calls and the watching channel"
```

---

### Task 13: Documents store and open helpers

**Files:**
- Create: `web/src/files/docs.ts`
- Create: `web/src/files/open.ts`
- Test: `tests/unit/web/files-docs.test.ts`, `tests/unit/web/files-open.test.ts`

**Interfaces:**
- Consumes: `api`, `ApiError` (Task 12); `useFiles`, `onDiskChange` (Task 12); path helpers (Task 12); `useWm` (`web/src/wm/store.ts`); `notify` (`web/src/notify/store.ts`).
- Produces:
  - `type Doc = { path: string; state: 'loading' | 'ready' | 'binary' | 'error'; error: string | null; text: string; saved: string; version: number; base: FileStat; eol: Eol; bom: boolean; readOnly: boolean; reason: string | null; dirty: boolean; restored: boolean; disk: 'same' | 'changed' | 'deleted'; diskText: string | null; reveal: { line: number; col: number } | null }`
  - `useDocs` store with `docs: Record<string, Doc>` (keyed by `keyOf`) and the actions `open(path)`, `close(path)`, `edit(path, text)`, `save(path): Promise<boolean>`, `saveAll(paths): Promise<void>`, `reload(path)`, `keepMine(path)`, `discard(path)`, `onDisk(c)`, `retarget(from, to)`, `reveal(path, pos)`
  - `docOf(path): Doc | undefined`
  - `DRAFT_DELAY_MS = 1000`
  - `open.ts`:
    - `type FilesTab = { path: string; mode: 'preview' | 'source' }`
    - `type FilesProps = { root: string | null; cwd: string | null; expanded: string[]; tabs: FilesTab[]; active: string | null }`
    - `filesProps(w?: Win): FilesProps`
    - `filesWindow(): string | null`
    - `rootFor(path): string | null`
    - `openFolder(dir, o?: { root?: string }): string`
    - `openFile(path, pos?: { line: number; col: number }): string`
    - `openSearch(query?: string, scope?: string): string`

- [ ] **Step 1: Write the failing documents test**

Create `tests/unit/web/files-docs.test.ts`:

```ts
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = { content: 'one\n', mtime: 10, size: 4 };
vi.mock('../../../web/src/lib/api.ts', () => {
  class ApiError extends Error {
    status: number;
    data: unknown;
    constructor(status: number, message: string, data: unknown = null) { super(message); this.status = status; this.data = data; }
  }
  return {
    ApiError,
    api: {
      readFile: vi.fn(async (path: string) => ({ path, content: disk.content, mtime: disk.mtime, size: disk.size, bom: false, eol: 'lf', readOnly: false, reason: null })),
      getDraft: vi.fn(async () => { throw new ApiError(404, 'not_found'); }),
      putDraft: vi.fn(async () => {}),
      deleteDraft: vi.fn(async () => {}),
      writeFile: vi.fn(async () => ({ mtime: 20, size: 5 })),
      createNotification: vi.fn(async () => ({})),
    },
  };
});

import { ApiError, api } from '../../../web/src/lib/api.ts';
import { docOf, DRAFT_DELAY_MS, useDocs } from '../../../web/src/files/docs.ts';

const P = 'C:\\R\\a.ts';
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useDocs.setState({ docs: {} });
  Object.assign(disk, { content: 'one\n', mtime: 10, size: 4 });
});
afterEach(() => vi.useRealTimers());

describe('useDocs', () => {
  it('opens a file and tracks dirty state against the saved text', async () => {
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'ready', text: 'one\n', dirty: false, base: { mtime: 10, size: 4 } });
    useDocs.getState().edit(P, 'two\n');
    expect(docOf(P)!.dirty).toBe(true);
    useDocs.getState().edit(P, 'one\n');
    expect(docOf(P)!.dirty).toBe(false);
  });

  it('saves a draft 1 s after the last edit and saving clears it', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'a');
    vi.advanceTimersByTime(DRAFT_DELAY_MS - 1);
    useDocs.getState().edit(P, 'ab');
    vi.advanceTimersByTime(DRAFT_DELAY_MS);
    expect(api.putDraft).toHaveBeenCalledTimes(1);
    expect(api.putDraft).toHaveBeenCalledWith({ path: P, content: 'ab', baseMtime: 10, baseSize: 4 });
    expect(await useDocs.getState().save(P)).toBe(true);
    expect(api.writeFile).toHaveBeenCalledWith({ path: P, content: 'ab', baseMtime: 10, baseSize: 4, eol: 'lf', bom: false });
    expect(docOf(P)).toMatchObject({ dirty: false, base: { mtime: 20, size: 5 }, saved: 'ab' });
  });

  it('restores a draft and flags a disk change when the draft base is stale', async () => {
    vi.mocked(api.getDraft).mockResolvedValueOnce({ path: P, content: 'mine', baseMtime: 5, baseSize: 3, updatedAt: 1 });
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ text: 'mine', dirty: true, restored: true, disk: 'changed', diskText: 'one\n', base: { mtime: 5, size: 3 } });
  });

  it('turns a 409 on save into the conflict state', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'x');
    vi.mocked(api.writeFile).mockRejectedValueOnce(new ApiError(409, 'conflict', { error: 'conflict', current: { mtime: 30, size: 9 } }));
    disk.content = 'theirs\n';
    expect(await useDocs.getState().save(P)).toBe(false);
    expect(docOf(P)).toMatchObject({ disk: 'changed', diskText: 'theirs\n', dirty: true });
  });

  it('reloads clean docs silently on disk change, flags dirty ones, and ignores its own save echo', async () => {
    await useDocs.getState().open(P);
    Object.assign(disk, { content: 'outside\n', mtime: 11, size: 8 });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] });
    expect(docOf(P)).toMatchObject({ text: 'outside\n', dirty: false, disk: 'same', version: 2 });
    useDocs.getState().edit(P, 'local');
    Object.assign(disk, { content: 'again\n', mtime: 12, size: 6 });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] });
    expect(docOf(P)).toMatchObject({ text: 'local', disk: 'changed', diskText: 'again\n' });
    await useDocs.getState().keepMine(P);
    expect(docOf(P)).toMatchObject({ disk: 'same', base: { mtime: 12, size: 6 }, text: 'local' });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] }); // same stat as base: nothing to do
    expect(docOf(P)!.disk).toBe('same');
  });

  it('marks a doc deleted when the file disappears', async () => {
    await useDocs.getState().open(P);
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [], full: true });
    expect(docOf(P)!.disk).toBe('deleted');
  });

  it('handles binary files and retargets after rename', async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(415, 'binary'));
    await useDocs.getState().open('C:\\R\\img.png');
    expect(docOf('C:\\R\\img.png')!.state).toBe('binary');
    await useDocs.getState().open('C:\\R\\src\\b.ts');
    useDocs.getState().retarget('C:\\R\\src', 'C:\\R\\lib');
    expect(docOf('C:\\R\\lib\\b.ts')?.path).toBe('C:\\R\\lib\\b.ts');
    expect(docOf('C:\\R\\src\\b.ts')).toBeUndefined();
  });

  it('discard reloads from disk and deletes the draft', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'zzz');
    await useDocs.getState().discard(P);
    expect(docOf(P)).toMatchObject({ text: 'one\n', dirty: false });
    expect(api.deleteDraft).toHaveBeenCalledWith(P);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/files/docs.ts`**

Run: `npx vitest run tests/unit/web/files-docs.test.ts` (expected: FAIL). Then create:

```ts
import { create } from 'zustand';
import type { Eol, FilesChanged, FileStat, FileText } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { baseName, isUnder, keyOf } from './paths.ts';

export type Doc = {
  path: string;
  state: 'loading' | 'ready' | 'binary' | 'error';
  error: string | null;
  text: string;
  /** Text as it is on disk at `base`. `dirty` is `text !== saved`. */
  saved: string;
  /** Bumped whenever `text` is replaced from outside the editor (reload, restore). */
  version: number;
  base: FileStat;
  eol: Eol;
  bom: boolean;
  readOnly: boolean;
  reason: string | null;
  dirty: boolean;
  restored: boolean;
  disk: 'same' | 'changed' | 'deleted';
  diskText: string | null;
  reveal: { line: number; col: number } | null;
};

export const DRAFT_DELAY_MS = 1000;

type DocsStore = {
  docs: Record<string, Doc>;
  open(path: string): Promise<void>;
  close(path: string): Promise<void>;
  edit(path: string, text: string): void;
  save(path: string): Promise<boolean>;
  saveAll(paths: string[]): Promise<void>;
  reload(path: string): Promise<void>;
  keepMine(path: string): Promise<void>;
  discard(path: string): Promise<void>;
  onDisk(c: FilesChanged): Promise<void>;
  retarget(from: string, to: string): void;
  reveal(path: string, pos: { line: number; col: number } | null): void;
};

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const warnedFull = new Set<string>();
const blank = (path: string): Doc => ({
  path, state: 'loading', error: null, text: '', saved: '', version: 0, base: { mtime: 0, size: 0 }, eol: 'lf', bom: false,
  readOnly: false, reason: null, dirty: false, restored: false, disk: 'same', diskText: null, reveal: null,
});
const fromText = (prev: Doc, t: FileText): Doc => ({
  ...prev, state: 'ready', error: null, text: t.content, saved: t.content, version: prev.version + 1, base: { mtime: t.mtime, size: t.size },
  eol: t.eol, bom: t.bom, readOnly: t.readOnly, reason: t.reason, dirty: false, restored: false, disk: 'same', diskText: null,
});
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useDocs = create<DocsStore>((set, get) => {
  const patch = (path: string, p: Partial<Doc> | ((d: Doc) => Partial<Doc>)) =>
    set((s) => {
      const k = keyOf(path);
      const d = s.docs[k];
      if (!d) return s;
      return { docs: { ...s.docs, [k]: { ...d, ...(typeof p === 'function' ? p(d) : p) } } };
    });
  const put = (doc: Doc) => set((s) => ({ docs: { ...s.docs, [keyOf(doc.path)]: doc } }));
  const cancelDraft = (path: string) => {
    clearTimeout(timers.get(keyOf(path)));
    timers.delete(keyOf(path));
  };

  return {
    docs: {},

    async open(path) {
      const existing = get().docs[keyOf(path)];
      if (existing && existing.state !== 'error') return;
      put(blank(path));
      try {
        const t = await api.readFile(path);
        let draft = null;
        try {
          draft = await api.getDraft(path);
        } catch {
          draft = null;
        }
        const doc = fromText(get().docs[keyOf(path)] ?? blank(path), t);
        if (draft && !t.readOnly) {
          const stale = draft.baseMtime !== t.mtime || draft.baseSize !== t.size;
          put({ ...doc, text: draft.content, base: { mtime: draft.baseMtime, size: draft.baseSize }, saved: stale ? '\u0000' : t.content, dirty: true, restored: true, disk: stale ? 'changed' : 'same', diskText: stale ? t.content : null });
        } else put(doc);
      } catch (e) {
        if (e instanceof ApiError && e.status === 415) patch(path, { state: 'binary' });
        else patch(path, { state: 'error', error: errText(e) });
      }
    },

    async close(path) {
      cancelDraft(path);
      set((s) => {
        const docs = { ...s.docs };
        delete docs[keyOf(path)];
        return { docs };
      });
    },

    edit(path, text) {
      const d = get().docs[keyOf(path)];
      if (!d || d.readOnly) return;
      patch(path, { text, dirty: text !== d.saved });
      cancelDraft(path);
      if (text === d.saved) {
        void api.deleteDraft(path).catch(() => {});
        return;
      }
      timers.set(keyOf(path), setTimeout(() => {
        timers.delete(keyOf(path));
        const cur = get().docs[keyOf(path)];
        if (!cur?.dirty) return;
        api.putDraft({ path: cur.path, content: cur.text, baseMtime: cur.base.mtime, baseSize: cur.base.size }).catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 409 && !warnedFull.has(keyOf(path))) {
            warnedFull.add(keyOf(path));
            void notify('warn', 'Rascunho não guardado', 'Limite de 20 rascunhos atingido. Salve ou descarte outros arquivos.');
          }
        });
      }, DRAFT_DELAY_MS));
    },

    async save(path) {
      const d = get().docs[keyOf(path)];
      if (!d || d.readOnly || d.state !== 'ready') return false;
      cancelDraft(path);
      const text = d.text;
      try {
        const st = await api.writeFile({ path: d.path, content: text, baseMtime: d.base.mtime, baseSize: d.base.size, eol: d.eol, bom: d.bom });
        patch(path, (cur) => ({ base: st, saved: text, dirty: cur.text !== text, disk: 'same', diskText: null, restored: false }));
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const cur = await api.readFile(d.path).catch(() => null);
          patch(path, { disk: 'changed', diskText: cur?.content ?? null });
          await notify('warn', 'O arquivo mudou no disco', `${baseName(d.path)} foi alterado por outro programa. Escolha o que fazer na faixa do editor.`);
        } else {
          await notify('error', `Não foi possível salvar ${baseName(d.path)}`, errText(e));
        }
        return false;
      }
    },

    async saveAll(paths) {
      for (const p of paths) if (get().docs[keyOf(p)]?.dirty) await get().save(p);
    },

    async reload(path) {
      cancelDraft(path);
      try {
        const t = await api.readFile(path);
        set((s) => {
          const k = keyOf(path);
          const d = s.docs[k];
          return d ? { docs: { ...s.docs, [k]: fromText(d, t) } } : s;
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) patch(path, { disk: 'deleted' });
        else patch(path, { state: 'error', error: errText(e) });
      }
      await api.deleteDraft(path).catch(() => {});
    },

    async keepMine(path) {
      try {
        const t = await api.readFile(path);
        patch(path, (d) => ({ base: { mtime: t.mtime, size: t.size }, saved: t.content, dirty: d.text !== t.content, disk: 'same', diskText: null }));
      } catch {
        patch(path, { disk: 'same', diskText: null }); // deleted on disk: saving recreates it
      }
    },

    async discard(path) {
      await get().reload(path);
    },

    async onDisk(c) {
      const targets = Object.values(get().docs).filter((d) => d.state === 'ready' && (c.full ? isUnder(d.path, c.root) : c.paths.some((p) => keyOf(p) === keyOf(d.path))));
      for (const d of targets) {
        try {
          const t = await api.readFile(d.path);
          const cur = get().docs[keyOf(d.path)];
          if (!cur) continue;
          if (t.mtime === cur.base.mtime && t.size === cur.base.size) {
            if (cur.disk === 'deleted') patch(d.path, { disk: 'same' });
            continue;
          }
          if (!cur.dirty) set((s) => ({ docs: { ...s.docs, [keyOf(d.path)]: { ...fromText(cur, t), reveal: cur.reveal } } }));
          else patch(d.path, { disk: 'changed', diskText: t.content });
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) patch(d.path, { disk: 'deleted' });
        }
      }
    },

    retarget(from, to) {
      set((s) => {
        const docs: Record<string, Doc> = {};
        for (const [k, d] of Object.entries(s.docs)) {
          if (!isUnder(d.path, from)) {
            docs[k] = d;
            continue;
          }
          const path = `${to}${d.path.slice(from.replace(/[\\/]+$/, '').length)}`;
          docs[keyOf(path)] = { ...d, path };
          const t = timers.get(k);
          if (t) {
            timers.delete(k);
            timers.set(keyOf(path), t);
          }
        }
        return { docs };
      });
    },

    reveal(path, pos) {
      patch(path, { reveal: pos });
    },
  };
});

export const docOf = (path: string): Doc | undefined => useDocs.getState().docs[keyOf(path)];
```

A stale restored draft sets `saved` to a value that can never equal the text. That keeps the doc dirty until the user picks "recarregar" or "manter o meu", even if the draft happens to equal the disk content.

Disk listeners connect in `open.ts` (Step 4), so the store module has no side effects in tests.

Run: `npx vitest run tests/unit/web/files-docs.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing open test**

Create `tests/unit/web/files-open.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: {} }));

import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps, openFile, openFolder, openSearch, rootFor } from '../../../web/src/files/open.ts';
import { useFiles } from '../../../web/src/files/store.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => {
  resetWm();
  useDocs.setState({ docs: {} });
  useFiles.setState({
    info: {
      roots: [
        { path: 'C:\\Code', name: 'Code', kind: 'root', missing: false, indexed: true },
        { path: 'C:\\Code\\app', name: 'app', kind: 'project', missing: false, indexed: false },
      ],
      index: [],
      rgError: null,
    },
    dirs: {},
  });
});

describe('open helpers', () => {
  it('picks the most specific root', () => {
    expect(rootFor('C:\\Code\\app\\src\\a.ts')).toBe('C:\\Code\\app');
    expect(rootFor('C:\\Code\\other\\b.ts')).toBe('C:\\Code');
    expect(rootFor('D:\\x')).toBeNull();
  });

  it('opens a file in a new Arquivos window, expanding its folders', () => {
    const id = openFile('C:\\Code\\app\\src\\lib\\a.ts', { line: 3, col: 2 });
    const p = filesProps(useWm.getState().wins[id]);
    expect(p).toMatchObject({ root: 'C:\\Code\\app', active: 'C:\\Code\\app\\src\\lib\\a.ts', tabs: [{ path: 'C:\\Code\\app\\src\\lib\\a.ts', mode: 'preview' }] });
    expect(p.expanded).toEqual(['C:\\Code\\app', 'C:\\Code\\app\\src', 'C:\\Code\\app\\src\\lib']);
  });

  it('reuses the window and does not duplicate tabs', () => {
    const a = openFile('C:\\Code\\app\\a.ts');
    const b = openFile('C:\\Code\\app\\b.ts');
    openFile('c:\\code\\app\\A.TS');
    expect(b).toBe(a);
    const p = filesProps(useWm.getState().wins[a]);
    expect(p.tabs.map((t) => t.path)).toEqual(['C:\\Code\\app\\a.ts', 'C:\\Code\\app\\b.ts']);
    expect(p.active).toBe('C:\\Code\\app\\a.ts');
  });

  it('opens a folder and the search app', () => {
    const id = openFolder('C:\\Code\\other');
    expect(filesProps(useWm.getState().wins[id])).toMatchObject({ root: 'C:\\Code', cwd: 'C:\\Code\\other' });
    const s = openSearch('needle', 'C:\\Code\\app');
    expect(useWm.getState().wins[s]).toMatchObject({ appId: 'busca', props: { query: 'needle', scope: 'C:\\Code\\app' } });
  });
});
```

- [ ] **Step 4: Implement `web/src/files/open.ts`**

```ts
import { useWm, type Win } from '../wm/store.ts';
import { useDocs } from './docs.ts';
import { isUnder, keyOf, parentOf } from './paths.ts';
import { onDiskChange, useFiles } from './store.ts';

// Local copy of terminal/actions focusWin: importing that module would pull apps/registry.tsx into a cycle with the Arquivos app.
function focusWin(id: string): void {
  const wm = useWm.getState();
  const w = wm.wins[id];
  if (!w) return;
  if (w.state === 'minimized') wm.restore(id);
  else wm.focus(id);
}

export type FilesTab = { path: string; mode: 'preview' | 'source' };
export type FilesProps = { root: string | null; cwd: string | null; expanded: string[]; tabs: FilesTab[]; active: string | null };

export function filesProps(w?: Win): FilesProps {
  const p = (w?.props ?? {}) as Partial<FilesProps>;
  return {
    root: p.root ?? null,
    cwd: p.cwd ?? null,
    expanded: Array.isArray(p.expanded) ? p.expanded : [],
    tabs: Array.isArray(p.tabs) ? p.tabs.filter((t) => t && typeof t.path === 'string').map((t) => ({ path: t.path, mode: t.mode === 'source' ? 'source' : 'preview' })) : [],
    active: p.active ?? null,
  };
}

export function rootFor(path: string): string | null {
  const roots = useFiles.getState().info?.roots ?? [];
  let best: string | null = null;
  for (const r of roots) if (!r.missing && isUnder(path, r.path) && (!best || r.path.length > best.length)) best = r.path;
  return best;
}

export function filesWindow(): string | null {
  const s = useWm.getState();
  return [...s.order].reverse().find((id) => s.wins[id]?.appId === 'arquivos') ?? null;
}

const SIZE = { w: 0.62, h: 0.78 };

function ensureWindow(root: string | null): string {
  const existing = filesWindow();
  if (existing) return existing;
  return useWm.getState().open('arquivos', { singleton: true, size: SIZE, props: { root, cwd: root, expanded: root ? [root] : [], tabs: [], active: null } });
}

/** Folders from the root down to `dir`, inclusive. */
function chain(root: string, dir: string): string[] {
  const out: string[] = [];
  let cur = dir;
  while (isUnder(cur, root)) {
    out.unshift(cur);
    if (keyOf(cur) === keyOf(root)) break;
    const up = parentOf(cur);
    if (up === cur) break;
    cur = up;
  }
  return out;
}

const mergeExpanded = (a: string[], b: string[]) => {
  const seen = new Set(a.map(keyOf));
  return [...a, ...b.filter((p) => !seen.has(keyOf(p)))];
};

export function openFolder(dir: string, o: { root?: string } = {}): string {
  const root = o.root ?? rootFor(dir) ?? dir;
  const id = ensureWindow(root);
  const p = filesProps(useWm.getState().wins[id]);
  useWm.getState().setProps(id, { root, cwd: dir, expanded: mergeExpanded(keyOf(p.root ?? '') === keyOf(root) ? p.expanded : [], chain(root, dir)) });
  focusWin(id);
  return id;
}

export function openFile(path: string, pos?: { line: number; col: number }): string {
  const fileRoot = rootFor(path);
  const id = ensureWindow(fileRoot);
  const p = filesProps(useWm.getState().wins[id]);
  const known = p.tabs.find((t) => keyOf(t.path) === keyOf(path));
  const tabs = known ? p.tabs : [...p.tabs, { path, mode: 'preview' as const }];
  const root = p.root && isUnder(path, p.root) ? p.root : fileRoot;
  useWm.getState().setProps(id, {
    root,
    tabs,
    active: known?.path ?? path,
    expanded: root ? mergeExpanded(keyOf(p.root ?? '') === keyOf(root) ? p.expanded : [], chain(root, parentOf(path))) : p.expanded,
  });
  if (pos) useDocs.getState().reveal(known?.path ?? path, pos);
  focusWin(id);
  return id;
}

export function openSearch(query = '', scope?: string): string {
  const s = useWm.getState();
  const existing = [...s.order].reverse().find((id) => s.wins[id]?.appId === 'busca');
  const props = { query, ...(scope ? { scope } : {}) };
  if (existing) {
    s.setProps(existing, props);
    focusWin(existing);
    return existing;
  }
  return s.open('busca', { singleton: true, size: { w: 0.5, h: 0.72 }, props });
}

// Disk changes reach open documents through this single subscription.
onDiskChange((c) => void useDocs.getState().onDisk(c));
```

Run: `npx vitest run tests/unit/web/files-open.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/files/docs.ts web/src/files/open.ts tests/unit/web/files-docs.test.ts tests/unit/web/files-open.test.ts
git commit -m "feat(web): documents store with drafts, conflicts and disk sync; open helpers"
```

---

### Task 14: Palette providers and file actions

**Files:**
- Modify: `web/src/actions/registry.ts`
- Modify: `web/src/actions/CommandPalette.tsx`
- Create: `web/src/files/actions.ts`
- Modify: `web/src/shell/Shell.tsx` (call `useFileActions()` next to `useProjectActions()`)
- Test: `tests/unit/web/palette-providers.test.tsx`, `tests/unit/web/file-actions.test.ts`

**Interfaces:**
- Consumes: `api.recentFiles`, `api.names`, `api.openFileExternal` (Task 12); `openFile`, `openSearch`, `openFolder`, `filesWindow` (Task 13); `activeProject` from `web/src/projects/actions.ts`; `openApp` from `web/src/shell/transitions.ts`.
- Produces:
  - `Action` gains `alt?: () => void | Promise<void>` (runs on Ctrl+Enter)
  - `type Provider = { id: string; run(query: string, signal: AbortSignal): Promise<Action[]> }`
  - `useActions` gains `providers: Provider[]` and `registerProvider(p): () => void`
  - `PROVIDER_DELAY_MS = 150` exported from `CommandPalette.tsx`
  - `fileProvider: Provider`, `useFileActions(): void`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/web/palette-providers.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette, PROVIDER_DELAY_MS, usePalette } from '../../../web/src/actions/CommandPalette.tsx';
import { useActions } from '../../../web/src/actions/registry.ts';

beforeEach(() => {
  vi.useFakeTimers();
  useActions.setState({ actions: [], providers: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('palette providers', () => {
  it('appends provider results after the delay, cancels stale queries and runs alt on Ctrl+Enter', async () => {
    const run = vi.fn();
    const alt = vi.fn();
    const seen: string[] = [];
    useActions.getState().register([{ id: 'a', title: 'Abrir Configurações', group: 'app', run: vi.fn() }]);
    useActions.getState().registerProvider({
      id: 'p',
      run: async (q, signal) => {
        seen.push(q);
        return signal.aborted ? [] : [{ id: `f:${q}`, title: `arquivo-${q}.ts`, group: 'src', run, alt }];
      },
    });
    usePalette.setState({ open: true });
    render(<CommandPalette />);
    const input = screen.getByLabelText('Comando');
    fireEvent.change(input, { target: { value: 'ab' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS - 50); });
    fireEvent.change(input, { target: { value: 'abc' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS); });
    expect(seen).toEqual(['abc']);
    expect(screen.getByText('arquivo-abc.ts')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(alt).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});
```

Create `tests/unit/web/file-actions.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    recentFiles: vi.fn(async () => [{ path: 'C:\\R\\recent.md', openedAt: 1 }]),
    names: vi.fn(async () => ({ hits: [{ path: 'C:\\R\\src\\Button.tsx', root: 'C:\\R', rel: 'src/Button.tsx', name: 'Button.tsx', score: 9 }], partial: false })),
    openFileExternal: vi.fn(async () => {}),
  },
}));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn(), openSearch: vi.fn(), openFolder: vi.fn(), filesWindow: vi.fn(() => null) }));

import { fileProvider } from '../../../web/src/files/actions.ts';
import { openFile, openSearch } from '../../../web/src/files/open.ts';
import { api } from '../../../web/src/lib/api.ts';

beforeEach(() => vi.clearAllMocks());

describe('fileProvider', () => {
  it('shows recent files for an empty query', async () => {
    const list = await fileProvider.run('', new AbortController().signal);
    expect(list.map((a) => a.title)).toEqual(['recent.md']);
  });

  it('shows name hits plus a content search action', async () => {
    const list = await fileProvider.run('butt', new AbortController().signal);
    expect(api.names).toHaveBeenCalledWith('butt', { limit: 8 });
    expect(list.map((a) => [a.title, a.group])).toEqual([['Button.tsx', 'src'], ['Buscar "butt" no conteúdo', 'busca']]);
    await list[0].run();
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx');
    await list[0].alt!();
    expect(api.openFileExternal).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx', 'vscode');
    await list[1].run();
    expect(openSearch).toHaveBeenCalledWith('butt');
  });

  it('returns nothing when search is unavailable', async () => {
    vi.mocked(api.names).mockRejectedValueOnce(new Error('rg_unavailable'));
    expect((await fileProvider.run('x', new AbortController().signal)).map((a) => a.id)).toEqual(['files:content']);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/palette-providers.test.tsx tests/unit/web/file-actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add providers to `web/src/actions/registry.ts`**

```ts
import { create } from 'zustand';
import { fuzzyScore } from './fuzzy.ts';

export type Action = { id: string; title: string; group: string; keywords?: string; run: () => void | Promise<void>; alt?: () => void | Promise<void> };
/** Async source of palette results (for example, files). Called after a short delay and cancelled when the query changes. */
export type Provider = { id: string; run(query: string, signal: AbortSignal): Promise<Action[]> };

type Registry = { actions: Action[]; providers: Provider[]; register(list: Action[]): () => void; registerProvider(p: Provider): () => void };

export const useActions = create<Registry>((set) => ({
  actions: [],
  providers: [],
  register(list) {
    const ids = new Set(list.map((a) => a.id));
    set((s) => ({ actions: [...s.actions.filter((a) => !ids.has(a.id)), ...list] }));
    return () => set((s) => ({ actions: s.actions.filter((a) => !ids.has(a.id)) }));
  },
  registerProvider(p) {
    set((s) => ({ providers: [...s.providers.filter((x) => x.id !== p.id), p] }));
    return () => set((s) => ({ providers: s.providers.filter((x) => x !== p) }));
  },
}));
```

Keep `filterActions` unchanged.

- [ ] **Step 4: Show provider results in `web/src/actions/CommandPalette.tsx`**

Add `export const PROVIDER_DELAY_MS = 150;`. Inside `CommandPalette`, after the `results` memo, replace it with:

```tsx
  const providers = useActions((s) => s.providers);
  const [extra, setExtra] = useState<Action[]>([]);
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      const lists = await Promise.all(providers.map((p) => p.run(query, ac.signal).catch(() => [] as Action[])));
      if (!ac.signal.aborted) setExtra(lists.flat());
    }, PROVIDER_DELAY_MS);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [query, open, providers]);
  const results = useMemo(() => [...filterActions(actions, query).slice(0, 12), ...extra].slice(0, 20), [actions, query, extra]);
```

Import `Action` from `./registry.ts`. Reset `extra` to `[]` when the palette opens, in the existing `useEffect` on `[open]`. Change `run` to take a flag:

```tsx
  const run = (i: number, alt = false) => {
    const a = results[i];
    if (!a) return;
    setOpen(false);
    void (alt && a.alt ? a.alt() : a.run());
  };
```

and the Enter handler to `if (e.key === 'Enter') run(sel, e.ctrlKey);`. Change the input placeholder to `Digite um comando, app, espaço ou arquivo…`.

- [ ] **Step 5: Implement `web/src/files/actions.ts`**

```ts
import { useEffect } from 'react';
import { useActions, type Action, type Provider } from '../actions/registry.ts';
import { api } from '../lib/api.ts';
import { activeProject } from '../projects/actions.ts';
import { openApp } from '../shell/transitions.ts';
import { filesWindow, openFile, openFolder, openSearch } from './open.ts';
import { baseName } from './paths.ts';

const fileAction = (path: string, group: string): Action => ({
  id: `file:${path}`,
  title: baseName(path),
  group,
  run: () => {
    openFile(path);
  },
  alt: () => api.openFileExternal(path, 'vscode'),
});

const dirOf = (rel: string) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '·');

export const fileProvider: Provider = {
  id: 'files',
  async run(query, signal) {
    const q = query.trim();
    if (!q) {
      const recent = await api.recentFiles().catch(() => []);
      return recent.slice(0, 8).map((r) => fileAction(r.path, 'recente'));
    }
    const content: Action = { id: 'files:content', title: `Buscar "${q}" no conteúdo`, group: 'busca', run: () => { openSearch(q); } };
    try {
      const res = await api.names(q, { limit: 8 });
      if (signal.aborted) return [];
      return [...res.hits.map((h) => fileAction(h.path, dirOf(h.rel))), content];
    } catch {
      return [content];
    }
  },
};

export function useFileActions(): void {
  useEffect(() => {
    const offProvider = useActions.getState().registerProvider(fileProvider);
    const offActions = useActions.getState().register([
      { id: 'files:search', title: 'Buscar no conteúdo…', group: 'busca', keywords: 'grep procurar texto', run: () => { openSearch(''); } },
      {
        id: 'files:recent', title: 'Arquivos recentes', group: 'arquivos', keywords: 'abertos',
        run: () => {
          const here = activeProject();
          if (filesWindow() || !here) openApp('arquivos');
          else openFolder(here.path);
        },
      },
    ]);
    return () => {
      offProvider();
      offActions();
    };
  }, []);
}
```

In `web/src/shell/Shell.tsx`, import `useFileActions` and call it right after `useProjectActions();`.

- [ ] **Step 6: Run the tests and the typecheck**

Run: `npx vitest run tests/unit/web && npm run typecheck`
Expected: PASS. `tests/unit/web/actions.test.ts` resets `useActions` with `{ actions: [] }`. Zustand merges state, so `providers` stays an array.

- [ ] **Step 7: Commit**

```bash
git add web/src/actions/registry.ts web/src/actions/CommandPalette.tsx web/src/files/actions.ts web/src/shell/Shell.tsx tests/unit/web/palette-providers.test.tsx tests/unit/web/file-actions.test.ts
git commit -m "feat(web): async palette providers with file search, recents and Ctrl+Enter"
```
