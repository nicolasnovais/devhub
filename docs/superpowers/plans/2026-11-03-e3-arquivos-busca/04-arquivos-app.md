# E3 · Part 4 — Arquivos app

Read `00-index.md` first. It holds the global constraints. This part builds on Part 3 (`03-front-dados.md`).

Visual rules come from E1 and E2: flat cards on near-black, Chakra Petch headings, JetBrains Mono body of at least 13px, yellow `--y` for primary actions, cyan for information, red for danger. Reuse the existing classes (`.btn`, `.btn.ghost`, `.btn.danger`, `.field`, `.row`) and tokens (`--y`, `--cyan`, `--red`, `--bg`, `--txt`, `--sub`, `--mute`, `--line`, `--card2`) from `web/src/styles.css`.

CodeMirror needs a few layout APIs that jsdom lacks. Tests that mount the editor start with this polyfill, right after the imports:

```ts
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON() {} }) as DOMRect;
```

---

### Task 15: Arquivos app — sidebar, tree and operations

**Files:**
- Create: `web/src/files/kinds.ts`
- Create: `web/src/files/ops.ts`
- Create: `web/src/files/Tree.tsx`
- Create: `web/src/files/Sidebar.tsx`
- Create: `web/src/files/FileTab.tsx` (text-only for now. Tasks 16 and 17 replace it)
- Create: `web/src/apps/Files.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/files-kinds.test.ts`, `tests/unit/web/files-ops.test.ts`, `tests/unit/web/files-app.test.tsx`

**Interfaces:**
- Consumes: `useFiles` (Task 12); `useDocs`, `openFile`, `filesProps`, `FilesProps`, `FilesTab` (Task 13); `api` (Task 12); `setCloseGuard` (`web/src/wm/guards.ts`); `newTerminalTab` (`web/src/terminal/actions.ts`); `useSettings`; `useProjects`; `notify`.
- Produces:
  - `kinds.ts`:
    - `type ViewKind = 'text' | 'markdown' | 'image' | 'pdf' | 'json' | 'csv'`
    - `viewKind(path): ViewKind`
    - `langLabel(path): string`
    - `IMAGE_EXTS`, `PREVIEW_KINDS` (kinds that have a preview/source toggle: markdown, json, csv)
  - `ops.ts`:
    - `retargetTabs(from, to)`
    - `createAt(dir, kind, name): Promise<string | null>`
    - `renameItem(path, name): Promise<string | null>`
    - `moveItems(paths, dest)`, `copyItems(paths, dest)`
    - `trashItems(paths): Promise<void>` (asks for confirmation)
    - `clip` state: `getClip()`, `setClip(c)`, `paste(dest)`
    - `copyText(text)`
    - `report(r: BatchResult, verb: string)`
  - `FilesApp({ winId })` from `web/src/apps/Files.tsx`
  - `Tree` props: `{ root: string; expanded: string[]; selected: string[]; showHidden: boolean; onExpanded(e: string[]): void; onSelect(p: string[]): void; onOpen(path: string): void }`

- [ ] **Step 1: Write the failing kinds test**

Create `tests/unit/web/files-kinds.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { langLabel, viewKind } from '../../../web/src/files/kinds.ts';

describe('viewKind and langLabel', () => {
  it('maps extensions to views', () => {
    expect(viewKind('C:\\a\\README.md')).toBe('markdown');
    expect(viewKind('x.MDX')).toBe('markdown');
    expect(viewKind('logo.SVG')).toBe('image');
    expect(viewKind('doc.pdf')).toBe('pdf');
    expect(viewKind('package.json')).toBe('json');
    expect(viewKind('data.tsv')).toBe('csv');
    expect(viewKind('a.ts')).toBe('text');
    expect(viewKind('Makefile')).toBe('text');
  });

  it('labels languages for the status bar', () => {
    expect(langLabel('a.tsx')).toBe('TypeScript React');
    expect(langLabel('a.ps1')).toBe('PowerShell');
    expect(langLabel('LICENSE')).toBe('Texto');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/files/kinds.ts`**

Run: `npx vitest run tests/unit/web/files-kinds.test.ts` (expected: FAIL). Then create:

```ts
import { extOf } from './paths.ts';

export type ViewKind = 'text' | 'markdown' | 'image' | 'pdf' | 'json' | 'csv';
export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp']);
/** Kinds whose tab can switch between the preview and the source editor. */
export const PREVIEW_KINDS = new Set<ViewKind>(['markdown', 'json', 'csv']);

export function viewKind(path: string): ViewKind {
  const ext = extOf(path);
  if (ext === '.md' || ext === '.mdx') return 'markdown';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.json') return 'json';
  if (ext === '.csv' || ext === '.tsv') return 'csv';
  return 'text';
}

const LANGS: Record<string, string> = {
  '.ts': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript', '.tsx': 'TypeScript React',
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript React',
  '.json': 'JSON', '.jsonc': 'JSON', '.css': 'CSS', '.scss': 'SCSS', '.html': 'HTML', '.htm': 'HTML',
  '.md': 'Markdown', '.mdx': 'MDX', '.py': 'Python', '.sql': 'SQL', '.yml': 'YAML', '.yaml': 'YAML',
  '.ps1': 'PowerShell', '.psm1': 'PowerShell', '.toml': 'TOML', '.sh': 'Shell', '.bash': 'Shell', '.csv': 'CSV', '.tsv': 'TSV',
};
export const langLabel = (path: string): string => LANGS[extOf(path)] ?? 'Texto';
```

Run: `npx vitest run tests/unit/web/files-kinds.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing ops test**

Create `tests/unit/web/files-ops.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    createFile: vi.fn(async (path: string) => ({ path })),
    renameFile: vi.fn(async (path: string, name: string) => ({ path: `${path.slice(0, path.lastIndexOf('\\'))}\\${name}` })),
    moveFiles: vi.fn(async (paths: string[], dest: string) => ({ done: paths.map((p) => ({ from: p, to: `${dest}\\${p.split('\\').pop()}` })), failed: [] })),
    copyFiles: vi.fn(async () => ({ done: [], failed: [{ path: 'C:\\R\\x', error: 'Sem permissão' }] })),
    trashFiles: vi.fn(async (paths: string[]) => ({ done: paths.map((p) => ({ from: p, to: null })), failed: [] })),
    listDir: vi.fn(async () => []),
    createNotification: vi.fn(async () => ({})),
    deleteDraft: vi.fn(async () => {}),
  },
}));
vi.mock('../../../web/src/files/open.ts', async (orig) => ({ ...(await orig<object>()), openFile: vi.fn() }));

import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps, openFile } from '../../../web/src/files/open.ts';
import { copyItems, createAt, getClip, moveItems, paste, renameItem, setClip, trashItems } from '../../../web/src/files/ops.ts';
import { api } from '../../../web/src/lib/api.ts';
import { useNotify } from '../../../web/src/notify/store.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  useDocs.setState({ docs: {} });
  win = useWm.getState().open('arquivos', { props: { root: 'C:\\R', cwd: 'C:\\R', expanded: ['C:\\R', 'C:\\R\\src'], tabs: [{ path: 'C:\\R\\src\\a.ts', mode: 'preview' }], active: 'C:\\R\\src\\a.ts' } });
  vi.stubGlobal('confirm', vi.fn(() => true));
});

describe('file operations', () => {
  it('creates a file (with subfolders) and opens it', async () => {
    expect(await createAt('C:\\R', 'file', 'lib/new.ts')).toBe('C:\\R\\lib\\new.ts');
    expect(api.createFile).toHaveBeenCalledWith('C:\\R\\lib\\new.ts', 'file');
    expect(openFile).toHaveBeenCalledWith('C:\\R\\lib\\new.ts');
    expect(await createAt('C:\\R', 'dir', ' ')).toBeNull();
  });

  it('renames and moves keep tabs and expanded folders pointing at the new paths', async () => {
    await renameItem('C:\\R\\src', 'lib');
    let p = filesProps(useWm.getState().wins[win]);
    expect(p.tabs[0].path).toBe('C:\\R\\lib\\a.ts');
    expect(p.active).toBe('C:\\R\\lib\\a.ts');
    expect(p.expanded).toEqual(['C:\\R', 'C:\\R\\lib']);
    await moveItems(['C:\\R\\lib\\a.ts'], 'C:\\R\\dest');
    p = filesProps(useWm.getState().wins[win]);
    expect(p.tabs[0].path).toBe('C:\\R\\dest\\a.ts');
  });

  it('reports partial failures in a toast', async () => {
    await copyItems(['C:\\R\\x'], 'C:\\R\\d');
    expect(useNotify.getState().toasts.at(-1)?.title).toMatch(/falh/i);
  });

  it('asks before trashing, closes trashed tabs and does nothing when cancelled', async () => {
    vi.mocked(confirm).mockReturnValueOnce(false);
    await trashItems(['C:\\R\\src\\a.ts']);
    expect(api.trashFiles).not.toHaveBeenCalled();
    await trashItems(['C:\\R\\src']);
    expect(api.trashFiles).toHaveBeenCalledWith(['C:\\R\\src']);
    expect(filesProps(useWm.getState().wins[win]).tabs).toEqual([]);
  });

  it('pastes a cut as a move and clears the clipboard, a copy stays', async () => {
    setClip({ op: 'cut', paths: ['C:\\R\\src\\a.ts'] });
    await paste('C:\\R\\other');
    expect(api.moveFiles).toHaveBeenCalledWith(['C:\\R\\src\\a.ts'], 'C:\\R\\other');
    expect(getClip()).toBeNull();
    setClip({ op: 'copy', paths: ['C:\\R\\x'] });
    await paste('C:\\R');
    expect(api.copyFiles).toHaveBeenCalledWith(['C:\\R\\x'], 'C:\\R');
    expect(getClip()).not.toBeNull();
  });
});
```

If the notify store's toast list has another name than `toasts`, read `web/src/notify/store.ts` and use it.

- [ ] **Step 4: Run it to make sure it fails, then implement `web/src/files/ops.ts`**

Run: `npx vitest run tests/unit/web/files-ops.test.ts` (expected: FAIL). Then create:

```ts
import type { BatchResult } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useWm } from '../wm/store.ts';
import { useDocs } from './docs.ts';
import { filesProps, openFile } from './open.ts';
import { baseName, isUnder, joinPath, keyOf, parentOf } from './paths.ts';
import { useFiles } from './store.ts';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const swap = (p: string, from: string, to: string) => (isUnder(p, from) ? `${to}${p.slice(from.replace(/[\\/]+$/, '').length)}` : p);

/** Points every Arquivos window (tabs, active tab, expanded folders) and every open doc at the new path. */
export function retargetTabs(from: string, to: string): void {
  useDocs.getState().retarget(from, to);
  const wm = useWm.getState();
  for (const id of wm.order) {
    const w = wm.wins[id];
    if (w?.appId !== 'arquivos') continue;
    const p = filesProps(w);
    wm.setProps(id, {
      tabs: p.tabs.map((t) => ({ ...t, path: swap(t.path, from, to) })),
      active: p.active ? swap(p.active, from, to) : null,
      expanded: p.expanded.map((e) => swap(e, from, to)),
      cwd: p.cwd ? swap(p.cwd, from, to) : null,
    });
  }
}

function closeTabsUnder(path: string): void {
  const wm = useWm.getState();
  for (const id of wm.order) {
    const w = wm.wins[id];
    if (w?.appId !== 'arquivos') continue;
    const p = filesProps(w);
    const tabs = p.tabs.filter((t) => !isUnder(t.path, path));
    if (tabs.length === p.tabs.length) continue;
    const active = p.active && !isUnder(p.active, path) ? p.active : (tabs.at(-1)?.path ?? null);
    wm.setProps(id, { tabs, active, expanded: p.expanded.filter((e) => !isUnder(e, path)) });
  }
  for (const d of Object.values(useDocs.getState().docs)) if (isUnder(d.path, path)) void useDocs.getState().close(d.path);
}

export function report(r: BatchResult, verb: string): void {
  if (r.failed.length === 0) return;
  const detail = r.failed.slice(0, 5).map((f) => `${baseName(f.path)}: ${f.error}`).join('\n');
  void notify('warn', `${r.done.length} ${verb}, ${r.failed.length} falharam`, detail);
}

const refresh = (...dirs: string[]) => {
  for (const d of new Set(dirs.map(keyOf))) {
    const original = dirs.find((x) => keyOf(x) === d)!;
    void useFiles.getState().loadDir(original);
  }
};

export async function createAt(dir: string, kind: 'file' | 'dir', name: string): Promise<string | null> {
  const parts = name.trim().split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const path = parts.reduce((acc, p) => joinPath(acc, p), dir);
  try {
    const r = await api.createFile(path, kind);
    refresh(dir);
    if (kind === 'file') openFile(r.path);
    return r.path;
  } catch (e) {
    await notify('error', kind === 'file' ? 'Não foi possível criar o arquivo' : 'Não foi possível criar a pasta', errText(e));
    return null;
  }
}

export async function renameItem(path: string, name: string): Promise<string | null> {
  const clean = name.trim();
  if (!clean || clean === baseName(path)) return null;
  try {
    const r = await api.renameFile(path, clean);
    retargetTabs(path, r.path);
    refresh(parentOf(path));
    return r.path;
  } catch (e) {
    await notify('error', 'Não foi possível renomear', errText(e));
    return null;
  }
}

export async function moveItems(paths: string[], dest: string): Promise<void> {
  try {
    const r = await api.moveFiles(paths, dest);
    for (const d of r.done) if (d.to && keyOf(d.to) !== keyOf(d.from)) retargetTabs(d.from, d.to);
    report(r, 'movidos');
    refresh(dest, ...paths.map(parentOf));
  } catch (e) {
    await notify('error', 'Não foi possível mover', errText(e));
  }
}

export async function copyItems(paths: string[], dest: string): Promise<void> {
  try {
    const r = await api.copyFiles(paths, dest);
    report(r, 'copiados');
    refresh(dest);
  } catch (e) {
    await notify('error', 'Não foi possível copiar', errText(e));
  }
}

export async function trashItems(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const list = paths.slice(0, 10).map((p) => `• ${baseName(p)}`).join('\n') + (paths.length > 10 ? `\n… e mais ${paths.length - 10}` : '');
  const dirty = Object.values(useDocs.getState().docs).filter((d) => d.dirty && paths.some((p) => isUnder(d.path, p)));
  const warn = dirty.length ? `\n\nAtenção: ${dirty.length} arquivo(s) com alterações não salvas serão perdidos.` : '';
  if (!confirm(`Mandar para a Lixeira?\n\n${list}${warn}`)) return;
  try {
    const r = await api.trashFiles(paths);
    for (const d of r.done) closeTabsUnder(d.from);
    report(r, 'na Lixeira');
    refresh(...paths.map(parentOf));
  } catch (e) {
    await notify('error', 'A Lixeira não respondeu', `${errText(e)}. Use "Mostrar no Explorer" para apagar por lá.`);
  }
}

export type Clip = { op: 'copy' | 'cut'; paths: string[] };
let clip: Clip | null = null;
export const getClip = (): Clip | null => clip;
export const setClip = (c: Clip | null): void => {
  clip = c;
};

export async function paste(dest: string): Promise<void> {
  const c = clip;
  if (!c) return;
  if (c.op === 'cut') {
    clip = null;
    await moveItems(c.paths, dest);
  } else await copyItems(c.paths, dest);
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    await notify('error', 'Não foi possível copiar para a área de transferência');
  }
}
```

Run: `npx vitest run tests/unit/web/files-ops.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing app test**

Create `tests/unit/web/files-app.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const entry = (dir: string, name: string, isDir = false, extra = {}) => ({ name, path: `${dir}\\${name}`, dir: isDir, size: 3, mtime: 1, hidden: name.startsWith('.'), ignored: false, git: null, dirty: false, ...extra });
const tree: Record<string, unknown[]> = {
  'C:\\R': [entry('C:\\R', 'src', true, { dirty: true }), entry('C:\\R', '.env'), entry('C:\\R', 'README.md', false, { git: 'M' })],
  'C:\\R\\src': [entry('C:\\R\\src', 'a.ts')],
};
vi.mock('../../../web/src/lib/api.ts', () => ({
  rawUrl: (p: string) => `/raw?${p}`,
  api: {
    filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [{ root: 'C:\\R', state: 'ready', count: 3, error: null }], rgError: null })),
    listDir: vi.fn(async (p: string) => tree[p] ?? []),
    readFile: vi.fn(async (path: string) => ({ path, content: 'hello', mtime: 1, size: 5, bom: false, eol: 'lf', readOnly: false, reason: null })),
    getDraft: vi.fn(async () => { throw new Error('404'); }),
    recentFiles: vi.fn(async () => []),
    renameFile: vi.fn(async (path: string, name: string) => ({ path: `C:\\R\\${name}` })),
    trashFiles: vi.fn(async (paths: string[]) => ({ done: paths.map((p) => ({ from: p, to: null })), failed: [] })),
    createFile: vi.fn(async (path: string) => ({ path })),
    createNotification: vi.fn(async () => ({})),
  },
}));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ newTerminalTab: vi.fn(async () => {}) }));

import { FilesApp } from '../../../web/src/apps/Files.tsx';
import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps } from '../../../web/src/files/open.ts';
import { useFiles } from '../../../web/src/files/store.ts';
import { api } from '../../../web/src/lib/api.ts';
import { requestClose } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  useDocs.setState({ docs: {} });
  useFiles.setState({ info: null, dirs: {} });
  win = useWm.getState().open('arquivos', { props: { root: 'C:\\R', cwd: 'C:\\R', expanded: ['C:\\R'], tabs: [], active: null } });
  vi.stubGlobal('confirm', vi.fn(() => true));
});
afterEach(cleanup);

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('FilesApp', () => {
  it('renders the tree with folders first, hides dotfiles and shows git marks', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    const rows = screen.getAllByTestId('tree-row').map((r) => r.getAttribute('data-name'));
    expect(rows).toEqual(['src', 'README.md']);
    expect(screen.getByText('M')).toBeTruthy();
  });

  it('expands a folder, opens a file in a tab and shows its text', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    fireEvent.click(screen.getByText('a.ts'));
    await settle();
    expect(filesProps(useWm.getState().wins[win]).active).toBe('C:\\R\\src\\a.ts');
    expect(within(screen.getByTestId('files-tabs')).getByText('a.ts')).toBeTruthy();
    expect(screen.getByTestId('file-text').textContent).toBe('hello');
  });

  it('renames with F2 and trashes with Del', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    const readme = screen.getByText('README.md');
    fireEvent.click(readme);
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'F2' });
    const input = screen.getByLabelText('Novo nome') as HTMLInputElement;
    expect(input.value).toBe('README.md');
    fireEvent.change(input, { target: { value: 'LEIAME.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(api.renameFile).toHaveBeenCalledWith('C:\\R\\README.md', 'LEIAME.md');
    fireEvent.click(screen.getByText('src'));
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'Delete' });
    await settle();
    expect(api.trashFiles).toHaveBeenCalledWith(['C:\\R\\src']);
  });

  it('creates a new file from the toolbar', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Novo arquivo' }));
    const input = screen.getByLabelText('Nome do arquivo');
    fireEvent.change(input, { target: { value: 'notes.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(api.createFile).toHaveBeenCalledWith('C:\\R\\notes.md', 'file');
  });

  it('asks before closing the window with unsaved changes', async () => {
    useWm.getState().setProps(win, { tabs: [{ path: 'C:\\R\\src\\a.ts', mode: 'preview' }], active: 'C:\\R\\src\\a.ts' });
    render(<FilesApp winId={win} />);
    await settle();
    useDocs.getState().edit('C:\\R\\src\\a.ts', 'changed');
    vi.mocked(confirm).mockReturnValueOnce(false);
    expect(await requestClose(win)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/não salvas em 1 arquivo/));
  });
});
```

- [ ] **Step 6: Run it to make sure it fails**

Run: `npx vitest run tests/unit/web/files-app.test.tsx`
Expected: FAIL, because `web/src/apps/Files.tsx` does not exist.

- [ ] **Step 7: Implement `web/src/files/Tree.tsx`**

```tsx
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { FileEntry } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { projectByPath } from '../projects/store.ts';
import { newTerminalTab } from '../terminal/actions.ts';
import { copyItems, copyText, createAt, getClip, moveItems, paste, renameItem, setClip, trashItems } from './ops.ts';
import { baseName, isUnder, keyOf, parentOf, relTo } from './paths.ts';
import { useFiles } from './store.ts';

export type TreeProps = {
  root: string;
  expanded: string[];
  selected: string[];
  showHidden: boolean;
  onExpanded(e: string[]): void;
  onSelect(p: string[]): void;
  onOpen(path: string): void;
};

type Row = { entry: FileEntry; depth: number };
type Editing = { kind: 'rename'; path: string } | { kind: 'new'; dir: string; type: 'file' | 'dir' } | null;
type Menu = { x: number; y: number; target: FileEntry | null } | null;

const DRAG_TYPE = 'application/x-devhub-paths';

export function Tree(p: TreeProps) {
  const dirs = useFiles((s) => s.dirs);
  const [editing, setEditing] = useState<Editing>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const expandedKeys = useMemo(() => new Set(p.expanded.map(keyOf)), [p.expanded]);
  const selectedKeys = useMemo(() => new Set(p.selected.map(keyOf)), [p.selected]);

  // Load the root and every expanded folder that is not cached yet.
  useEffect(() => {
    const want = [p.root, ...p.expanded.filter((d) => isUnder(d, p.root))];
    for (const d of want) if (!useFiles.getState().dirs[keyOf(d)]) void useFiles.getState().loadDir(d);
  }, [p.root, p.expanded]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (dir: string, depth: number) => {
      for (const entry of dirs[keyOf(dir)]?.entries ?? []) {
        if (!p.showHidden && entry.hidden) continue;
        out.push({ entry, depth });
        if (entry.dir && expandedKeys.has(keyOf(entry.path))) walk(entry.path, depth + 1);
      }
    };
    walk(p.root, 0);
    return out;
  }, [dirs, expandedKeys, p.root, p.showHidden]);

  const rootState = dirs[keyOf(p.root)];
  const selectedEntries = rows.filter((r) => selectedKeys.has(keyOf(r.entry.path))).map((r) => r.entry);
  /** Folder that new items and pastes go into: the selected folder, the parent of the selected file, or the root. */
  const targetDir = (e: FileEntry | null = selectedEntries[0] ?? null) => (e ? (e.dir ? e.path : parentOf(e.path)) : p.root);

  const toggle = (dir: string) => {
    const k = keyOf(dir);
    p.onExpanded(expandedKeys.has(k) ? p.expanded.filter((d) => !isUnder(d, dir)) : [...p.expanded, dir]);
  };

  const click = (e: MouseEvent, entry: FileEntry) => {
    const k = keyOf(entry.path);
    if (e.ctrlKey) {
      p.onSelect(selectedKeys.has(k) ? p.selected.filter((x) => keyOf(x) !== k) : [...p.selected, entry.path]);
      anchor.current = entry.path;
      return;
    }
    if (e.shiftKey && anchor.current) {
      const i = rows.findIndex((r) => keyOf(r.entry.path) === keyOf(anchor.current!));
      const j = rows.findIndex((r) => keyOf(r.entry.path) === k);
      if (i >= 0 && j >= 0) {
        p.onSelect(rows.slice(Math.min(i, j), Math.max(i, j) + 1).map((r) => r.entry.path));
        return;
      }
    }
    anchor.current = entry.path;
    p.onSelect([entry.path]);
    if (entry.dir) toggle(entry.path);
    else p.onOpen(entry.path);
  };

  const onKey = (e: KeyboardEvent) => {
    if (editing) return;
    const first = selectedEntries[0];
    if (e.key === 'F2' && first) { e.preventDefault(); setEditing({ kind: 'rename', path: first.path }); }
    else if (e.key === 'Delete' && selectedEntries.length) { e.preventDefault(); void trashItems(selectedEntries.map((x) => x.path)); }
    else if (e.key === 'Enter' && first) { e.preventDefault(); if (first.dir) toggle(first.path); else p.onOpen(first.path); }
    else if (e.key === 'F5') { e.preventDefault(); for (const d of [p.root, ...p.expanded]) void useFiles.getState().loadDir(d); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c' && selectedEntries.length) { e.preventDefault(); setClip({ op: 'copy', paths: selectedEntries.map((x) => x.path) }); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'x' && selectedEntries.length) { e.preventDefault(); setClip({ op: 'cut', paths: selectedEntries.map((x) => x.path) }); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'v' && getClip()) { e.preventDefault(); void paste(targetDir()); }
  };

  const startDrag = (e: React.DragEvent, entry: FileEntry) => {
    const paths = selectedKeys.has(keyOf(entry.path)) ? p.selected : [entry.path];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(paths));
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const drop = (e: React.DragEvent, dir: string) => {
    e.preventDefault();
    setDropOn(null);
    let paths: string[] = [];
    try {
      paths = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as string[];
    } catch {
      return;
    }
    if (paths.length === 0) return;
    if (e.ctrlKey) void copyItems(paths, dir);
    else void moveItems(paths, dir);
  };

  const commitEdit = async (value: string) => {
    const ed = editing;
    setEditing(null);
    if (!ed) return;
    if (ed.kind === 'rename') {
      const to = await renameItem(ed.path, value);
      if (to) p.onSelect([to]);
    } else {
      if (!p.expanded.some((d) => keyOf(d) === keyOf(ed.dir)) && keyOf(ed.dir) !== keyOf(p.root)) p.onExpanded([...p.expanded, ed.dir]);
      await createAt(ed.dir, ed.type, value);
    }
  };

  const openMenu = (e: MouseEvent, entry: FileEntry | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (entry && !selectedKeys.has(keyOf(entry.path))) p.onSelect([entry.path]);
    setMenu({ x: e.clientX, y: e.clientY, target: entry });
  };

  const attempt = (fn: () => Promise<unknown>, title: string) => () => {
    setMenu(null);
    fn().catch((err: unknown) => notify('error', title, err instanceof Error ? err.message : String(err)));
  };

  const newInput = (dir: string, depth: number) =>
    editing?.kind === 'new' && keyOf(editing.dir) === keyOf(dir) ? (
      <NameInput depth={depth} initial="" label={editing.type === 'file' ? 'Nome do arquivo' : 'Nome da pasta'} onDone={commitEdit} onCancel={() => setEditing(null)} />
    ) : null;

  return (
    <div className="tree-wrap">
      <div className="tree-tools">
        <button className="icon-btn" aria-label="Novo arquivo" title="Novo arquivo" onClick={() => setEditing({ kind: 'new', dir: targetDir(), type: 'file' })}>+ arq</button>
        <button className="icon-btn" aria-label="Nova pasta" title="Nova pasta" onClick={() => setEditing({ kind: 'new', dir: targetDir(), type: 'dir' })}>+ pasta</button>
        <button className="icon-btn" aria-label="Atualizar" title="Atualizar (F5)" onClick={() => { for (const d of [p.root, ...p.expanded]) void useFiles.getState().loadDir(d); }}>↻</button>
      </div>
      <div
        className="tree"
        data-testid="tree"
        tabIndex={0}
        role="tree"
        aria-label="Arquivos"
        onKeyDown={onKey}
        onContextMenu={(e) => openMenu(e, null)}
        onClick={() => setMenu(null)}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault(); }}
        onDrop={(e) => drop(e, p.root)}
      >
        {rootState?.error && <p className="tree-error">{rootState.error}</p>}
        {newInput(p.root, 0)}
        {rows.map(({ entry, depth }) => {
          const k = keyOf(entry.path);
          const open = entry.dir && expandedKeys.has(k);
          if (editing?.kind === 'rename' && keyOf(editing.path) === k) {
            return <NameInput key={k} depth={depth} initial={entry.name} label="Novo nome" onDone={commitEdit} onCancel={() => setEditing(null)} />;
          }
          return (
            <div key={k}>
              <div
                className={`tree-row ${selectedKeys.has(k) ? 'sel' : ''} ${entry.ignored ? 'dim' : ''} ${dropOn === k ? 'drop' : ''}`}
                data-testid="tree-row"
                data-name={entry.name}
                role="treeitem"
                aria-selected={selectedKeys.has(k)}
                aria-expanded={entry.dir ? open : undefined}
                style={{ paddingLeft: 8 + depth * 14 }}
                draggable
                onDragStart={(e) => startDrag(e, entry)}
                onDragOver={(e) => { if (entry.dir && e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.stopPropagation(); setDropOn(k); } }}
                onDragLeave={() => setDropOn((d) => (d === k ? null : d))}
                onDrop={(e) => { if (entry.dir) { e.stopPropagation(); drop(e, entry.path); } }}
                onClick={(e) => { e.stopPropagation(); click(e, entry); }}
                onContextMenu={(e) => openMenu(e, entry)}
              >
                <span className="chev">{entry.dir ? (open ? '▾' : '▸') : ''}</span>
                <span className={`ico ${entry.dir ? 'dir' : 'file'}`} aria-hidden="true" />
                <span className="name">{entry.name}</span>
                {entry.git && <b className={`git git-${entry.git}`}>{entry.git}</b>}
                {!entry.git && entry.dirty && <i className="git-dot" title="Alterações dentro" />}
              </div>
              {open && newInput(entry.path, depth + 1)}
            </div>
          );
        })}
      </div>
      {menu && (
        <ul className="ctx" role="menu" style={{ left: menu.x, top: menu.y }} onMouseLeave={() => setMenu(null)}>
          {menu.target && !menu.target.dir && <li role="menuitem" onClick={() => { setMenu(null); p.onOpen(menu.target!.path); }}>Abrir</li>}
          <li role="menuitem" onClick={() => { setMenu(null); setEditing({ kind: 'new', dir: targetDir(menu.target), type: 'file' }); }}>Novo arquivo</li>
          <li role="menuitem" onClick={() => { setMenu(null); setEditing({ kind: 'new', dir: targetDir(menu.target), type: 'dir' }); }}>Nova pasta</li>
          {menu.target && <>
            <li role="menuitem" onClick={() => { setMenu(null); setEditing({ kind: 'rename', path: menu.target!.path }); }}>Renomear <kbd>F2</kbd></li>
            <li role="menuitem" onClick={() => { setMenu(null); setClip({ op: 'copy', paths: selectedEntries.map((x) => x.path) }); }}>Copiar <kbd>Ctrl+C</kbd></li>
            <li role="menuitem" onClick={() => { setMenu(null); setClip({ op: 'cut', paths: selectedEntries.map((x) => x.path) }); }}>Recortar <kbd>Ctrl+X</kbd></li>
          </>}
          {getClip() && <li role="menuitem" onClick={() => { setMenu(null); void paste(targetDir(menu.target)); }}>Colar <kbd>Ctrl+V</kbd></li>}
          {menu.target && <>
            <li className="sep" />
            <li role="menuitem" onClick={() => { setMenu(null); void copyText(menu.target!.path); }}>Copiar caminho</li>
            <li role="menuitem" onClick={() => { setMenu(null); void copyText(relTo(p.root, menu.target!.path)); }}>Copiar caminho relativo</li>
            <li role="menuitem" onClick={attempt(() => api.openFileExternal(menu.target!.path, 'vscode'), 'Não foi possível abrir o VSCode')}>Abrir no VSCode</li>
            <li role="menuitem" onClick={attempt(() => api.openFileExternal(menu.target!.path, 'explorer'), 'Não foi possível abrir o Explorer')}>Mostrar no Explorer</li>
          </>}
          <li role="menuitem" onClick={() => { setMenu(null); const dir = targetDir(menu.target); void newTerminalTab({ cwd: dir, projectPath: projectByPath(dir)?.path ?? null }); }}>Terminal aqui</li>
          {menu.target && <>
            <li className="sep" />
            <li role="menuitem" className="danger" onClick={() => { setMenu(null); void trashItems(selectedEntries.map((x) => x.path)); }}>Mandar para a Lixeira <kbd>Del</kbd></li>
          </>}
        </ul>
      )}
    </div>
  );
}

function NameInput(o: { depth: number; initial: string; label: string; onDone(v: string): void; onCancel(): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = o.initial.lastIndexOf('.');
    el.setSelectionRange(0, dot > 0 ? dot : o.initial.length);
  }, [o.initial]);
  return (
    <div className="tree-row editing" style={{ paddingLeft: 8 + o.depth * 14 }}>
      <input
        ref={ref}
        aria-label={o.label}
        defaultValue={o.initial}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') o.onDone(e.currentTarget.value);
          if (e.key === 'Escape') o.onCancel();
        }}
        onBlur={o.onCancel}
      />
    </div>
  );
}
```

`projectByPath` matches only a project's own folder, so "Terminal aqui" links the session to a project only when the folder is the project root. That is enough for the E2 telemetry. Import `DragEvent` from React in place of `React.DragEvent` if your lint setup complains about the namespace.

- [ ] **Step 8: Implement `web/src/files/Sidebar.tsx`**

```tsx
import { useEffect, useState } from 'react';
import type { RecentFile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useProjects } from '../projects/store.ts';
import { useSettings } from '../settings/store.ts';
import { openFile } from './open.ts';
import { baseName, keyOf } from './paths.ts';
import { useFiles } from './store.ts';

export function Sidebar(o: { root: string | null; active: string | null; onRoot(root: string): void }) {
  const info = useFiles((s) => s.info);
  const projects = useProjects((s) => s.projects);
  const { settings, update } = useSettings();
  const [recent, setRecent] = useState<RecentFile[]>([]);
  useEffect(() => {
    void api.recentFiles().then(setRecent, () => setRecent([]));
  }, [o.active]);

  const roots = (info?.roots ?? []).filter((r) => r.kind !== 'project');
  const pinned = (info?.roots ?? []).filter((r) => r.kind === 'project' && projects.some((p) => p.pinned && keyOf(p.path) === keyOf(r.path)));
  const item = (r: { path: string; name: string; missing: boolean; kind: string }) => (
    <li key={r.path} className={`${o.root && keyOf(o.root) === keyOf(r.path) ? 'on' : ''} ${r.missing ? 'gone' : ''}`}>
      <button disabled={r.missing} title={r.path} onClick={() => o.onRoot(r.path)}>{r.name}</button>
      {r.missing && r.kind === 'extra' && (
        <button className="mini-x" title="Remover" aria-label={`Remover ${r.name}`} onClick={() => void update({ fileRoots: settings.fileRoots.filter((p) => keyOf(p) !== keyOf(r.path)) })}>×</button>
      )}
    </li>
  );

  return (
    <aside className="files-side">
      <h4>Pastas</h4>
      <ul>{roots.map(item)}</ul>
      {pinned.length > 0 && <><h4>Fixados</h4><ul>{pinned.map(item)}</ul></>}
      <h4>Recentes</h4>
      <ul className="recent">
        {recent.slice(0, 12).map((r) => (
          <li key={r.path}><button title={r.path} onClick={() => openFile(r.path)}>{baseName(r.path)}</button></li>
        ))}
        {recent.length === 0 && <li className="empty">Nada ainda</li>}
      </ul>
    </aside>
  );
}
```

- [ ] **Step 9: Implement the text-only `web/src/files/FileTab.tsx`**

```tsx
import { useEffect } from 'react';
import { useDocs } from './docs.ts';
import type { FilesTab } from './open.ts';
import { keyOf } from './paths.ts';

export function FileTab({ tab }: { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void }) {
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <div className="files-msg">Arquivo binário</div>;
  return <pre className="file-pre" data-testid="file-text">{doc.text}</pre>;
}
```

- [ ] **Step 10: Implement `web/src/apps/Files.tsx`**

```tsx
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useDocs } from '../files/docs.ts';
import { FileTab } from '../files/FileTab.tsx';
import { langLabel } from '../files/kinds.ts';
import { filesProps, type FilesProps, type FilesTab } from '../files/open.ts';
import { baseName, isUnder, keyOf, relTo } from '../files/paths.ts';
import { Sidebar } from '../files/Sidebar.tsx';
import { useFiles } from '../files/store.ts';
import { Tree } from '../files/Tree.tsx';
import { useSettings } from '../settings/store.ts';
import { setCloseGuard } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

export function FilesApp({ winId }: { winId: string }) {
  const props = filesProps(useWm((s) => s.wins[winId]));
  const info = useFiles((s) => s.info);
  const docs = useDocs((s) => s.docs);
  const showHidden = useSettings((s) => s.settings.showHidden);
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{ line: number; col: number } | null>(null);
  const setP = (p: Partial<FilesProps>) => useWm.getState().setProps(winId, p);

  useEffect(() => {
    if (!useFiles.getState().info) void useFiles.getState().load().catch(() => {});
  }, []);

  const tabPaths = props.tabs.map((t) => t.path);
  useEffect(() => {
    useFiles.getState().watch(winId, props.root ? [props.root, ...props.expanded] : props.expanded, tabPaths);
  }, [winId, props.root, props.expanded.join('|'), tabPaths.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useFiles.getState().unwatch(winId), [winId]);

  useEffect(
    () =>
      setCloseGuard(winId, () => {
        const p = filesProps(useWm.getState().wins[winId]);
        const n = p.tabs.filter((t) => useDocs.getState().docs[keyOf(t.path)]?.dirty).length;
        return n === 0 || confirm(`Há alterações não salvas em ${n} arquivo(s). Fechar mesmo assim? Os rascunhos continuam guardados e voltam quando você reabrir o arquivo.`);
      }),
    [winId],
  );

  const active = props.tabs.find((t) => props.active && keyOf(t.path) === keyOf(props.active)) ?? null;
  const activeDoc = active ? docs[keyOf(active.path)] : undefined;

  const closeTab = async (path: string) => {
    const d = useDocs.getState().docs[keyOf(path)];
    if (d?.dirty && !confirm(`Descartar as alterações em ${baseName(path)}?`)) return;
    if (d?.dirty) await useDocs.getState().discard(path);
    const stillUsed = useWm.getState().order.some((id) => id !== winId && filesProps(useWm.getState().wins[id]).tabs.some((t) => keyOf(t.path) === keyOf(path)));
    if (!stillUsed) await useDocs.getState().close(path);
    const p = filesProps(useWm.getState().wins[winId]);
    const i = p.tabs.findIndex((t) => keyOf(t.path) === keyOf(path));
    const tabs = p.tabs.filter((t) => keyOf(t.path) !== keyOf(path));
    const next = p.active && keyOf(p.active) === keyOf(path) ? (tabs[Math.min(i, tabs.length - 1)]?.path ?? null) : p.active;
    setP({ tabs, active: next });
  };
  const saveAll = () => void useDocs.getState().saveAll(props.tabs.map((t) => t.path));
  const setMode = (mode: FilesTab['mode']) => {
    if (!active) return;
    setP({ tabs: props.tabs.map((t) => (keyOf(t.path) === keyOf(active.path) ? { ...t, mode } : t)) });
  };

  const onKey = (e: KeyboardEvent) => {
    if (!e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'w' && active) { e.preventDefault(); void closeTab(active.path); }
    else if (e.key === 'Tab' && props.tabs.length > 1 && active) {
      e.preventDefault();
      const i = props.tabs.indexOf(active);
      const next = props.tabs[(i + (e.shiftKey ? -1 : 1) + props.tabs.length) % props.tabs.length];
      setP({ active: next.path });
    } else if (k === 's' && e.shiftKey) { e.preventDefault(); saveAll(); }
  };

  const index = props.root ? info?.index.find((s) => isUnder(props.root!, s.root)) : undefined;

  return (
    <div className="files" onKeyDown={onKey}>
      <Sidebar root={props.root} active={props.active} onRoot={(root) => { setSelected([]); setP({ root, cwd: root, expanded: [root] }); }} />
      <div className="files-tree-col">
        {props.root ? (
          <>
            <div className="files-root" title={props.root}>{baseName(props.root)}</div>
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
          </>
        ) : (
          <p className="files-msg">Escolha uma pasta na barra lateral.</p>
        )}
      </div>
      <div className="files-main">
        <div className="files-tabs" data-testid="files-tabs" role="tablist">
          {props.tabs.map((t) => {
            const d = docs[keyOf(t.path)];
            const on = active && keyOf(active.path) === keyOf(t.path);
            return (
              <div key={keyOf(t.path)} role="tab" aria-selected={!!on} className={`ftab ${on ? 'on' : ''} ${d?.disk === 'deleted' ? 'gone' : ''}`} title={t.path} onClick={() => setP({ active: t.path })}>
                <span>{baseName(t.path)}</span>
                {d?.dirty && <b className="dot" aria-label="não salvo">●</b>}
                <button aria-label={`Fechar ${baseName(t.path)}`} onClick={(e) => { e.stopPropagation(); void closeTab(t.path); }}>×</button>
              </div>
            );
          })}
        </div>
        <div className="files-body">
          {active ? (
            <FileTab key={keyOf(active.path)} tab={active} onMode={setMode} onCursor={(line, col) => setCursor({ line, col })} onSaveAll={saveAll} />
          ) : (
            <p className="files-msg">Nenhum arquivo aberto. Clique num arquivo na árvore ou use Ctrl+K.</p>
          )}
        </div>
        <div className="files-status">
          <span>{active && props.root ? relTo(props.root, active.path) : ''}</span>
          {active && cursor && <span>Ln {cursor.line}, Col {cursor.col}</span>}
          {activeDoc?.state === 'ready' && <span>UTF-8{activeDoc.bom ? ' com BOM' : ''}</span>}
          {activeDoc?.state === 'ready' && <span>{activeDoc.eol.toUpperCase()}</span>}
          {active && <span>{langLabel(active.path)}</span>}
          <span className="grow" />
          {info?.rgError ? <span className="bad">busca indisponível</span> : index && <span>índice: {index.state === 'ready' ? `${index.count} arquivos` : index.state === 'building' ? 'montando…' : 'erro'}</span>}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 11: Add the styles**

Append to `web/src/styles.css`:

```css
/* E3 · Arquivos */
.files { display: grid; grid-template-columns: 180px minmax(200px, 280px) 1fr; height: 100%; min-height: 0; }
.files-side { overflow: auto; padding: 10px 8px; border-right: 1px solid var(--line); background: rgba(255, 255, 255, 0.02); }
.files-side h4 { margin: 12px 6px 4px; font: 600 11px var(--head); letter-spacing: 1px; text-transform: uppercase; color: var(--mute); }
.files-side ul { list-style: none; margin: 0; padding: 0; }
.files-side li { display: flex; align-items: center; }
.files-side li button:first-child { flex: 1; text-align: left; padding: 4px 6px; color: var(--sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.files-side li.on button:first-child { color: var(--y); }
.files-side li.gone button:first-child { text-decoration: line-through; color: var(--mute); }
.files-side li.empty { padding: 4px 6px; color: var(--mute); }
.files-side .mini-x { color: var(--red); padding: 0 6px; }
.files-tree-col { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); }
.files-root { padding: 8px 10px 4px; font: 600 13px var(--head); color: var(--y); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-wrap { display: flex; flex-direction: column; min-height: 0; flex: 1; position: relative; }
.tree-tools { display: flex; gap: 4px; padding: 0 8px 6px; }
.icon-btn { padding: 3px 8px; font-size: 12px; color: var(--sub); background: rgba(255, 255, 255, 0.05); }
.icon-btn:hover { color: var(--txt); background: rgba(255, 255, 255, 0.1); }
.tree { flex: 1; overflow: auto; outline: none; padding-bottom: 24px; }
.tree-row { display: flex; align-items: center; gap: 6px; height: 24px; padding-right: 8px; cursor: pointer; white-space: nowrap; user-select: none; }
.tree-row:hover { background: rgba(255, 255, 255, 0.05); }
.tree-row.sel { background: rgba(0, 229, 245, 0.14); }
.tree:focus .tree-row.sel { box-shadow: inset 2px 0 0 var(--cyan); }
.tree-row.dim .name { color: var(--mute); }
.tree-row.drop { outline: 1px dashed var(--y); }
.tree-row .chev { width: 10px; color: var(--mute); }
.tree-row .ico { width: 10px; height: 10px; border: 1px solid var(--sub); }
.tree-row .ico.dir { border-color: var(--y); background: rgba(252, 238, 10, 0.15); }
.tree-row .name { overflow: hidden; text-overflow: ellipsis; }
.tree-row.editing input { flex: 1; font: inherit; color: var(--txt); background: #050205; border: 1px solid var(--cyan); padding: 1px 4px; }
.tree-error { padding: 8px 10px; color: var(--red); }
.git { margin-left: auto; font: 700 11px var(--mono); }
.git-M { color: #fcee0a; } .git-U { color: #00e5f5; } .git-A { color: #7bd88f; } .git-D { color: #ff4d6d; }
.git-dot { margin-left: auto; width: 6px; height: 6px; border-radius: 50%; background: #fcee0a; }
.ctx { position: fixed; z-index: 60; min-width: 220px; list-style: none; margin: 0; padding: 4px 0; background: #0e0a0e; border: 1px solid var(--line); box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6); }
.ctx li { display: flex; justify-content: space-between; gap: 16px; padding: 6px 14px; cursor: pointer; }
.ctx li:hover { background: rgba(0, 229, 245, 0.12); }
.ctx li.sep { height: 1px; padding: 0; margin: 4px 0; background: var(--line); cursor: default; }
.ctx li.danger { color: var(--red); }
.ctx kbd { color: var(--mute); font: 11px var(--mono); }
.files-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.files-tabs { display: flex; overflow-x: auto; border-bottom: 1px solid var(--line); min-height: 34px; }
.ftab { display: flex; align-items: center; gap: 6px; padding: 0 6px 0 12px; height: 34px; color: var(--sub); border-right: 1px solid var(--line); cursor: pointer; white-space: nowrap; }
.ftab.on { color: var(--txt); background: rgba(252, 238, 10, 0.06); box-shadow: inset 0 -2px 0 var(--y); }
.ftab.gone span { text-decoration: line-through; }
.ftab .dot { color: var(--y); font-size: 11px; }
.ftab button { padding: 0 6px; color: var(--mute); }
.ftab button:hover { color: var(--red); }
.files-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.files-msg { margin: 24px; color: var(--sub); }
.files-msg.bad, .files-status .bad { color: var(--red); }
.file-pre { flex: 1; margin: 0; padding: 12px; overflow: auto; font: 13px/1.5 var(--mono); white-space: pre; }
.files-status { display: flex; gap: 16px; padding: 4px 12px; font-size: 12px; color: var(--mute); border-top: 1px solid var(--line); white-space: nowrap; overflow: hidden; }
.files-status .grow { flex: 1; }
```

If `--line` or `--card2` are not defined in `:root`, read the top of `styles.css` and use the token the E2 cards use for borders.

- [ ] **Step 12: Run the tests and the typecheck**

Run: `npx vitest run tests/unit/web && npm run typecheck`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add web/src/files/kinds.ts web/src/files/ops.ts web/src/files/Tree.tsx web/src/files/Sidebar.tsx web/src/files/FileTab.tsx web/src/apps/Files.tsx web/src/styles.css tests/unit/web/files-kinds.test.ts tests/unit/web/files-ops.test.ts tests/unit/web/files-app.test.tsx
git commit -m "feat(web): Arquivos app with sidebar, lazy tree, tabs, file operations and close guard"
```

---

### Task 16: Editor

**Files:**
- Create: `web/src/files/indent.ts`
- Create: `web/src/files/editor/setup.ts`
- Create: `web/src/files/editor/Editor.tsx`
- Create: `web/src/files/editor/Diff.tsx`
- Create: `web/src/files/Banners.tsx`
- Modify: `web/src/files/FileTab.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/files-indent.test.ts`, `tests/unit/web/files-editor.test.tsx`

**Interfaces:**
- Consumes: `useDocs`, `docOf` (Task 13); `useSettings`; `extOf`, `keyOf` (Task 12).
- Produces:
  - `detectIndent(text: string, fallback: number): { tabs: boolean; size: number }`
  - `languageFor(ext: string): Extension | null`
  - `devhubTheme`, `devhubHighlight`
  - `baseExtensions(o: { ext: string; onSave(): void; onSaveAll(): void }): Extension[]`
  - `Editor` (default export of `Editor.tsx`): `{ path: string; onCursor?(line: number, col: number): void; onSaveAll?(): void }`
  - `Diff` (default export of `Diff.tsx`): `{ disk: string; mine: string; ext: string; onClose(): void }`
  - `Banners({ doc, onCompare })`
  - `FileTab` now renders banners and the lazy editor for text files

- [ ] **Step 1: Write the failing indent test**

Create `tests/unit/web/files-indent.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { detectIndent } from '../../../web/src/files/indent.ts';

describe('detectIndent', () => {
  it('detects tabs, 2 and 4 spaces, and falls back', () => {
    expect(detectIndent('a\n\tb\n\t\tc\n', 2)).toEqual({ tabs: true, size: 2 });
    expect(detectIndent('a\n  b\n    c\n  d\n', 4)).toEqual({ tabs: false, size: 2 });
    expect(detectIndent('a\n    b\n        c\n', 2)).toEqual({ tabs: false, size: 4 });
    expect(detectIndent('no indentation here', 8)).toEqual({ tabs: false, size: 8 });
  });

  it('ignores block comment continuation lines', () => {
    expect(detectIndent('/**\n * doc\n */\nfunction a() {\n    return 1;\n}\n', 2)).toEqual({ tabs: false, size: 4 });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/files/indent.ts`**

Run: `npx vitest run tests/unit/web/files-indent.test.ts` (expected: FAIL). Then create:

```ts
/** Looks at the first 200 indented lines. Tabs win when most indented lines start with a tab. */
export function detectIndent(text: string, fallback: number): { tabs: boolean; size: number } {
  let tabs = 0;
  let spaces = 0;
  const widths = new Map<number, number>();
  let prev = 0;
  let seen = 0;
  for (const line of text.split('\n')) {
    if (seen >= 200) break;
    if (!line.trim()) continue;
    if (line.startsWith('\t')) {
      tabs++;
      seen++;
      continue;
    }
    const m = /^( +)\S/.exec(line);
    const width = m ? m[1].length : 0;
    if (m && line.trimStart().startsWith('*')) continue; // " * doc" inside block comments
    if (width > 0) {
      spaces++;
      seen++;
      const delta = Math.abs(width - prev);
      if (delta > 0) widths.set(delta, (widths.get(delta) ?? 0) + 1);
    }
    prev = width;
  }
  if (tabs > spaces) return { tabs: true, size: fallback };
  if (spaces === 0) return { tabs: false, size: fallback };
  let best = fallback;
  let count = 0;
  for (const [w, n] of widths) if ([2, 4, 8].includes(w) && n > count) { best = w; count = n; }
  return { tabs: false, size: best };
}
```

Run: `npx vitest run tests/unit/web/files-indent.test.ts`
Expected: PASS.

- [ ] **Step 3: Implement `web/src/files/editor/setup.ts`**

```ts
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { gotoLine, highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { crosshairCursor, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export function languageFor(ext: string): Extension | null {
  switch (ext) {
    case '.js': case '.mjs': case '.cjs': return javascript();
    case '.jsx': return javascript({ jsx: true });
    case '.ts': case '.mts': case '.cts': return javascript({ typescript: true });
    case '.tsx': return javascript({ jsx: true, typescript: true });
    case '.json': case '.jsonc': return json();
    case '.css': case '.scss': return css();
    case '.html': case '.htm': return html();
    case '.md': case '.mdx': return markdown();
    case '.py': return python();
    case '.sql': return sql();
    case '.yml': case '.yaml': return yaml();
    case '.ps1': case '.psm1': return StreamLanguage.define(powerShell);
    case '.toml': return StreamLanguage.define(toml);
    case '.sh': case '.bash': return StreamLanguage.define(shell);
    default: return null;
  }
}

export const devhubTheme = EditorView.theme(
  {
    '&': { color: '#f1ecee', backgroundColor: '#050205', height: '100%' },
    '.cm-scroller': { fontFamily: "'JetBrains Mono', monospace", lineHeight: '1.55' },
    '.cm-content': { caretColor: '#fcee0a' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#fcee0a', borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(0, 229, 245, 0.22)' },
    '.cm-gutters': { backgroundColor: '#050205', color: '#8a8086', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'rgba(252, 238, 10, 0.05)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#fcee0a' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(0, 229, 245, 0.12)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(252, 238, 10, 0.25)', outline: '1px solid rgba(252, 238, 10, 0.5)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(252, 238, 10, 0.5)' },
    '.cm-matchingBracket': { color: '#fcee0a !important', outline: '1px solid rgba(252, 238, 10, 0.5)' },
    '.cm-panels': { backgroundColor: '#0e0a0e', color: '#f1ecee', borderTop: '1px solid rgba(255,255,255,0.1)' },
    '.cm-panel input, .cm-panel button': { fontFamily: "'JetBrains Mono', monospace", fontSize: '13px' },
    '.cm-foldPlaceholder': { backgroundColor: 'rgba(252, 238, 10, 0.15)', border: 'none', color: '#fcee0a' },
  },
  { dark: true },
);

export const devhubHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: '#fcee0a' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#7bd88f' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#ff9f43' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#8a8086', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#00e5f5' },
  { tag: [t.typeName, t.className, t.namespace, t.tagName], color: '#ff4d6d' },
  { tag: [t.propertyName, t.attributeName], color: '#b3e5fc' },
  { tag: t.heading, color: '#fcee0a', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: '#00e5f5', textDecoration: 'underline' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.invalid, color: '#ff4d6d' },
]);

/** Everything except the parts that change at runtime (read-only, wrap, font size, indentation), which use compartments in Editor.tsx. */
export function baseExtensions(o: { ext: string; onSave(): void; onSaveAll(): void }): Extension[] {
  const lang = languageFor(o.ext);
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter(),
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    syntaxHighlighting(devhubHighlight),
    devhubTheme,
    ...(lang ? [lang] : []),
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { o.onSave(); return true; } },
      { key: 'Mod-Shift-s', preventDefault: true, run: () => { o.onSaveAll(); return true; } },
      { key: 'Mod-g', preventDefault: true, run: gotoLine },
      { key: 'Mod-h', preventDefault: true, run: openSearchPanel },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      indentWithTab,
    ]),
  ];
}

/** Read-only setup for the conflict diff. */
export const viewerExtensions = (ext: string): Extension[] => {
  const lang = languageFor(ext);
  return [lineNumbers(), syntaxHighlighting(devhubHighlight), devhubTheme, EditorView.editable.of(false), ...(lang ? [lang] : [])];
};
```

- [ ] **Step 4: Write the failing editor test**

Create `tests/unit/web/files-editor.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON() {} }) as DOMRect;

vi.mock('../../../web/src/lib/api.ts', () => ({
  ApiError: class extends Error {},
  api: { writeFile: vi.fn(async () => ({ mtime: 2, size: 3 })), putDraft: vi.fn(async () => {}), deleteDraft: vi.fn(async () => {}), readFile: vi.fn(), createNotification: vi.fn() },
}));

import Editor from '../../../web/src/files/editor/Editor.tsx';
import { languageFor } from '../../../web/src/files/editor/setup.ts';
import { docOf, useDocs, type Doc } from '../../../web/src/files/docs.ts';
import { api } from '../../../web/src/lib/api.ts';

const P = 'C:\\R\\a.ts';
const doc = (o: Partial<Doc> = {}): Doc => ({
  path: P, state: 'ready', error: null, text: 'const a = 1;\nconst b = 2;\n', saved: 'const a = 1;\nconst b = 2;\n', version: 1, base: { mtime: 1, size: 26 },
  eol: 'lf', bom: false, readOnly: false, reason: null, dirty: false, restored: false, disk: 'same', diskText: null, reveal: null, ...o,
});
beforeEach(() => {
  vi.clearAllMocks();
  useDocs.setState({ docs: { 'c:\\r\\a.ts': doc() } });
});
afterEach(cleanup);

const viewOf = () => EditorView.findFromDOM(screen.getByTestId('editor').querySelector('.cm-editor') as HTMLElement)!;

describe('Editor', () => {
  it('picks languages by extension', () => {
    expect(languageFor('.ts')).not.toBeNull();
    expect(languageFor('.ps1')).not.toBeNull();
    expect(languageFor('.xyz')).toBeNull();
  });

  it('reports edits to the docs store and saves with Ctrl+S', async () => {
    render(<Editor path={P} />);
    const v = viewOf();
    act(() => { v.dispatch({ changes: { from: 0, insert: '// hi\n' } }); });
    expect(docOf(P)!.dirty).toBe(true);
    expect(docOf(P)!.text.startsWith('// hi\n')).toBe(true);
    await act(async () => {
      v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
      await Promise.resolve();
    });
    expect(api.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: P, content: docOf(P)!.text }));
  });

  it('replaces its content when the doc version changes and honors read-only', () => {
    render(<Editor path={P} />);
    act(() => { useDocs.setState({ docs: { 'c:\\r\\a.ts': doc({ text: 'reloaded\n', saved: 'reloaded\n', version: 2, readOnly: true }) } }); });
    const v = viewOf();
    expect(v.state.doc.toString()).toBe('reloaded\n');
    expect(v.state.readOnly).toBe(true);
    expect(docOf(P)!.dirty).toBe(false);
  });

  it('moves the cursor to a revealed position and clears it', () => {
    const onCursor = vi.fn();
    render(<Editor path={P} onCursor={onCursor} />);
    act(() => { useDocs.getState().reveal(P, { line: 2, col: 7 }); });
    const v = viewOf();
    expect(v.state.selection.main.head).toBe(v.state.doc.line(2).from + 6);
    expect(onCursor).toHaveBeenLastCalledWith(2, 7);
    expect(docOf(P)!.reveal).toBeNull();
  });
});
```

- [ ] **Step 5: Run it to make sure it fails, then implement `web/src/files/editor/Editor.tsx`**

Run: `npx vitest run tests/unit/web/files-editor.test.tsx` (expected: FAIL). Then create:

```tsx
import { indentUnit } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { useSettings } from '../../settings/store.ts';
import { docOf, useDocs } from '../docs.ts';
import { detectIndent } from '../indent.ts';
import { extOf, keyOf } from '../paths.ts';
import { baseExtensions } from './setup.ts';

type Props = { path: string; onCursor?(line: number, col: number): void; onSaveAll?(): void };

export default function Editor({ path, onCursor, onSaveAll }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const version = useRef(0);
  const applying = useRef(false);
  const cursorCb = useRef(onCursor);
  const saveAllCb = useRef(onSaveAll);
  cursorCb.current = onCursor;
  saveAllCb.current = onSaveAll;
  const comps = useRef({ readOnly: new Compartment(), wrap: new Compartment(), font: new Compartment(), indent: new Compartment() });
  const doc = useDocs((s) => s.docs[keyOf(path)]);
  const { editorFontSize, editorWrap, editorTabSize } = useSettings((s) => s.settings);

  const report = (v: EditorView) => {
    const head = v.state.selection.main.head;
    const line = v.state.doc.lineAt(head);
    cursorCb.current?.(line.number, head - line.from + 1);
  };

  useEffect(() => {
    const d = docOf(path);
    if (!d || !host.current) return;
    const ind = detectIndent(d.text, editorTabSize);
    const c = comps.current;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: d.text,
        extensions: [
          ...baseExtensions({ ext: extOf(path), onSave: () => void useDocs.getState().save(path), onSaveAll: () => saveAllCb.current?.() }),
          c.readOnly.of(EditorState.readOnly.of(d.readOnly)),
          c.wrap.of(editorWrap ? EditorView.lineWrapping : []),
          c.font.of(EditorView.theme({ '.cm-scroller': { fontSize: `${editorFontSize}px` } })),
          c.indent.of([indentUnit.of(ind.tabs ? '\t' : ' '.repeat(ind.size)), EditorState.tabSize.of(ind.size)]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !applying.current) useDocs.getState().edit(path, u.state.doc.toString());
            if (u.docChanged || u.selectionSet) report(u.view);
          }),
        ],
      }),
    });
    view.current = v;
    version.current = d.version;
    report(v);
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Text replaced from outside (reload, restore, silent sync): swap the document, keep the cursor where it fits.
  useEffect(() => {
    const v = view.current;
    if (!v || !doc || doc.version === version.current) return;
    version.current = doc.version;
    if (v.state.doc.toString() === doc.text) return;
    const anchor = Math.min(v.state.selection.main.anchor, doc.text.length);
    applying.current = true;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: doc.text }, selection: { anchor } });
    applying.current = false;
  }, [doc?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = view.current;
    if (!v || !doc) return;
    const c = comps.current;
    v.dispatch({
      effects: [
        c.readOnly.reconfigure(EditorState.readOnly.of(doc.readOnly)),
        c.wrap.reconfigure(editorWrap ? EditorView.lineWrapping : []),
        c.font.reconfigure(EditorView.theme({ '.cm-scroller': { fontSize: `${editorFontSize}px` } })),
      ],
    });
  }, [doc?.readOnly, editorWrap, editorFontSize]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = view.current;
    const r = doc?.reveal;
    if (!v || !r) return;
    const line = v.state.doc.line(Math.max(1, Math.min(r.line, v.state.doc.lines)));
    const pos = line.from + Math.max(0, Math.min(r.col - 1, line.length));
    v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    v.focus();
    useDocs.getState().reveal(path, null);
  }, [doc?.reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="cm-host" ref={host} data-testid="editor" />;
}
```

If your linter has no `react-hooks` plugin, drop the `eslint-disable-line` comments.

Run: `npx vitest run tests/unit/web/files-editor.test.tsx`
Expected: PASS. If the Ctrl+S case fails because jsdom does not route the synthetic keydown through CodeMirror's keymap, replace that dispatch with a call to `runScopeHandlers(v, new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor')` from `@codemirror/view`.

- [ ] **Step 6: Implement `web/src/files/editor/Diff.tsx`**

```tsx
import { MergeView } from '@codemirror/merge';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from './setup.ts';

export default function Diff({ disk, mine, ext, onClose }: { disk: string; mine: string; ext: string; onClose(): void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const mv = new MergeView({
      a: { doc: disk, extensions: viewerExtensions(ext) },
      b: { doc: mine, extensions: viewerExtensions(ext) },
      parent: host.current,
      highlightChanges: true,
      gutter: true,
    });
    return () => mv.destroy();
  }, [disk, mine, ext]);
  return (
    <div className="diff" role="dialog" aria-label="Comparar com o disco">
      <div className="diff-head">
        <span>No disco</span>
        <span>Minhas alterações</span>
        <button className="btn ghost" onClick={onClose}>Fechar</button>
      </div>
      <div className="diff-body" ref={host} />
    </div>
  );
}
```

- [ ] **Step 7: Implement `web/src/files/Banners.tsx`**

```tsx
import type { Doc } from './docs.ts';
import { useDocs } from './docs.ts';

export function Banners({ doc, onCompare }: { doc: Doc; onCompare(): void }) {
  const d = useDocs.getState();
  return (
    <>
      {doc.disk === 'changed' && (
        <div className="band warn" role="alert">
          <span>O arquivo mudou no disco.</span>
          <button className="btn ghost" onClick={() => void d.reload(doc.path)}>Recarregar</button>
          {doc.diskText !== null && <button className="btn ghost" onClick={onCompare}>Comparar</button>}
          <button className="btn" onClick={() => void d.keepMine(doc.path)}>Manter o meu</button>
        </div>
      )}
      {doc.disk === 'deleted' && <div className="band bad" role="alert"><span>Apagado no disco. Salvar (Ctrl+S) recria o arquivo.</span></div>}
      {doc.restored && doc.disk === 'same' && (
        <div className="band info">
          <span>Alterações não salvas restauradas.</span>
          <button className="btn ghost" onClick={() => void d.discard(doc.path)}>Descartar</button>
        </div>
      )}
      {doc.reason && <div className="band info"><span>{doc.reason}</span></div>}
    </>
  );
}
```

- [ ] **Step 8: Replace `web/src/files/FileTab.tsx`**

```tsx
import { lazy, Suspense, useEffect, useState } from 'react';
import { Banners } from './Banners.tsx';
import { useDocs } from './docs.ts';
import type { FilesTab } from './open.ts';
import { extOf, keyOf } from './paths.ts';

const Editor = lazy(() => import('./editor/Editor.tsx'));
const Diff = lazy(() => import('./editor/Diff.tsx'));

type Props = { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void };

export function FileTab({ tab, onCursor, onSaveAll }: Props) {
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <div className="files-msg">Arquivo binário</div>;
  return (
    <div className="file-tab">
      <Banners doc={doc} onCompare={() => setComparing(true)} />
      <Suspense fallback={<div className="files-msg">Carregando editor…</div>}>
        <Editor path={doc.path} onCursor={onCursor} onSaveAll={onSaveAll} />
        {comparing && doc.diskText !== null && <Diff disk={doc.diskText} mine={doc.text} ext={extOf(doc.path)} onClose={() => setComparing(false)} />}
      </Suspense>
    </div>
  );
}
```

The Task 15 app test reads `data-testid="file-text"`, which no longer exists. In `tests/unit/web/files-app.test.tsx`, mock the lazy editor at the top:

```ts
vi.mock('../../../web/src/files/editor/Editor.tsx', async () => {
  const { useDocs } = await import('../../../web/src/files/docs.ts');
  const { keyOf } = await import('../../../web/src/files/paths.ts');
  return { default: ({ path }: { path: string }) => <pre data-testid="file-text">{useDocs((s) => s.docs[keyOf(path)]?.text)}</pre> };
});
```

Then change the assertion in "expands a folder, opens a file…" to `expect((await screen.findByTestId('file-text')).textContent).toBe('hello');`.

- [ ] **Step 9: Add the editor styles**

Append to `web/src/styles.css`:

```css
.file-tab { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.cm-host { flex: 1; min-height: 0; }
.cm-host .cm-editor { height: 100%; }
.cm-host .cm-editor.cm-focused { outline: none; }
.band { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-bottom: 1px solid var(--line); }
.band span { flex: 1; }
.band.warn { background: rgba(252, 238, 10, 0.08); border-left: 3px solid var(--y); }
.band.bad { background: rgba(201, 24, 74, 0.14); border-left: 3px solid var(--red); }
.band.info { background: rgba(0, 229, 245, 0.06); border-left: 3px solid var(--cyan); }
.diff { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: #050205; }
.diff-head { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; align-items: center; padding: 6px 12px; font: 600 12px var(--head); color: var(--sub); border-bottom: 1px solid var(--line); }
.diff-body { flex: 1; overflow: auto; }
.diff-body .cm-mergeView { height: 100%; }
.diff-body .cm-changedLine { background: rgba(252, 238, 10, 0.07) !important; }
.diff-body .cm-changedText { background: rgba(252, 238, 10, 0.3) !important; }
.diff-body .cm-deletedChunk { background: rgba(201, 24, 74, 0.18) !important; }
```

- [ ] **Step 10: Run the tests, the typecheck and the build**

Run: `npx vitest run tests/unit/web && npm run typecheck && npm run build`
Expected: PASS, and the build output lists a separate chunk for `Editor` (and one for `Diff`).

- [ ] **Step 11: Commit**

```bash
git add web/src/files/indent.ts web/src/files/editor web/src/files/Banners.tsx web/src/files/FileTab.tsx web/src/styles.css tests/unit/web/files-indent.test.ts tests/unit/web/files-editor.test.tsx tests/unit/web/files-app.test.tsx
git commit -m "feat(web): CodeMirror editor with DEVHUB theme, save keys, reveal, conflict bands and diff"
```

---

### Task 17: Previews

**Files:**
- Create: `web/src/files/csv.ts`
- Create: `web/src/files/previews/Markdown.tsx`, `Image.tsx`, `Pdf.tsx`, `JsonTree.tsx`, `CsvTable.tsx`, `Binary.tsx`
- Modify: `web/src/files/FileTab.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/files-csv.test.ts`, `tests/unit/web/files-previews.test.tsx`

**Interfaces:**
- Consumes: `viewKind`, `PREVIEW_KINDS` (Task 15); `rawUrl`, `api.openFileExternal` (Task 12); `useDocs` (Task 13); `openFile` (Task 13); `joinPath`, `parentOf`, `isUnder` (Task 12).
- Produces:
  - `detectSeparator(firstLine: string, ext: string): string`
  - `parseCsv(text: string, sep: string, maxRows?: number): { rows: string[][]; truncated: boolean }`
  - `renderMarkdown(md: string, dir: string): string` (sanitized HTML; relative images rewritten to `rawUrl`) from `Markdown.tsx`
  - components `MarkdownView({ path, text })`, `ImageView({ path })`, `PdfView({ path })`, `JsonTree({ text })`, `CsvTable({ path, text })`, `BinaryCard({ path, size? })`
  - `FileTab` chooses the view by `viewKind` and the tab `mode`

- [ ] **Step 1: Write the failing CSV test**

Create `tests/unit/web/files-csv.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { detectSeparator, parseCsv } from '../../../web/src/files/csv.ts';

describe('csv', () => {
  it('detects the separator from the first line and the extension', () => {
    expect(detectSeparator('a,b,c', '.csv')).toBe(',');
    expect(detectSeparator('a;b;c', '.csv')).toBe(';');
    expect(detectSeparator('a\tb', '.tsv')).toBe('\t');
    expect(detectSeparator('"x;y",b,c', '.csv')).toBe(',');
  });

  it('parses quotes, escaped quotes, newlines inside quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n"multi\nline",2\n', ',').rows).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', '2']]);
  });

  it('keeps irregular rows and truncates at maxRows', () => {
    expect(parseCsv('a,b,c\n1\n', ',').rows).toEqual([['a', 'b', 'c'], ['1']]);
    const r = parseCsv('h\n1\n2\n3\n', ',', 2);
    expect(r).toEqual({ rows: [['h'], ['1']], truncated: true });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/files/csv.ts`**

Run: `npx vitest run tests/unit/web/files-csv.test.ts` (expected: FAIL). Then create:

```ts
export function detectSeparator(firstLine: string, ext: string): string {
  if (ext === '.tsv') return '\t';
  const outside = firstLine.replace(/"[^"]*"/g, '');
  const count = (c: string) => outside.split(c).length - 1;
  const best = [',', ';', '\t'].map((c) => [c, count(c)] as const).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ',';
}

/** RFC 4180 parser. Rows may have different lengths. */
export function parseCsv(text: string, sep: string, maxRows = 5000): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = '';
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '') { quoted = true; i++; continue; }
    if (ch === sep) { row.push(field); field = ''; i++; continue; }
    if (ch === '\r' && text[i + 1] === '\n') { endRow(); i += 2; }
    else if (ch === '\n') { endRow(); i++; }
    else { field += ch; i++; continue; }
    if (rows.length >= maxRows) return { rows, truncated: i < text.length };
  }
  if (field !== '' || row.length > 0) endRow();
  return { rows: rows.slice(0, maxRows), truncated: rows.length > maxRows };
}
```

Run: `npx vitest run tests/unit/web/files-csv.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the failing previews test**

Create `tests/unit/web/files-previews.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ rawUrl: (p: string) => `/api/files/raw?path=${encodeURIComponent(p)}`, api: { openFileExternal: vi.fn(async () => {}) } }));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));

import { CsvTable } from '../../../web/src/files/previews/CsvTable.tsx';
import { ImageView } from '../../../web/src/files/previews/Image.tsx';
import { JsonTree } from '../../../web/src/files/previews/JsonTree.tsx';
import { MarkdownView, renderMarkdown } from '../../../web/src/files/previews/Markdown.tsx';
import { openFile } from '../../../web/src/files/open.ts';

afterEach(cleanup);

describe('previews', () => {
  it('renders markdown safely and rewrites relative images', () => {
    const html = renderMarkdown('# Título\n\n<img src=x onerror=alert(1)>\n\n![logo](img/logo.png)\n\n<script>alert(1)</script>', 'C:\\R\\docs');
    expect(html).toContain('<h1');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<script');
    expect(html).toContain(`src="/api/files/raw?path=${encodeURIComponent('C:\\R\\docs\\img\\logo.png')}"`);
  });

  it('opens relative markdown links inside DEVHUB', () => {
    render(<MarkdownView path="C:\\R\\README.md" text="[guia](docs/guide.md)" />);
    fireEvent.click(screen.getByText('guia'));
    expect(openFile).toHaveBeenCalledWith('C:\\R\\docs\\guide.md');
  });

  it('shows a JSON tree with counts, collapsible nodes and an error for invalid JSON', () => {
    render(<JsonTree text={'{"name":"devhub","deps":{"a":1,"b":2},"list":[1,2,3]}'} />);
    expect(screen.getByText('"devhub"')).toBeTruthy();
    expect(screen.getByText('{2}')).toBeTruthy();
    expect(screen.getByText('[3]')).toBeTruthy();
    cleanup();
    render(<JsonTree text="{bad" />);
    expect(screen.getByRole('alert').textContent).toMatch(/JSON inválido/);
  });

  it('renders CSV as a table with a fixed header', () => {
    render(<CsvTable path="C:\\R\\d.csv" text={'nome;idade\nAna;30\nBia;25\n'} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['nome', 'idade']);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('zooms images with the wheel and resets with 0', () => {
    render(<ImageView path="C:\\R\\logo.png" />);
    const img = screen.getByRole('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('logo.png');
    fireEvent.wheel(screen.getByTestId('image-stage'), { deltaY: -100 });
    expect(img.style.transform).toMatch(/scale\(1\.\d+\)/);
    fireEvent.keyDown(screen.getByTestId('image-stage'), { key: '0' });
    expect(img.style.transform).toBe('scale(1)');
  });
});
```

- [ ] **Step 4: Run it to make sure it fails**

Run: `npx vitest run tests/unit/web/files-previews.test.tsx`
Expected: FAIL, because the preview modules do not exist.

- [ ] **Step 5: Implement the previews**

`web/src/files/previews/Markdown.tsx`:

```tsx
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo, type MouseEvent } from 'react';
import { rawUrl } from '../../lib/api.ts';
import { openFile } from '../open.ts';
import { joinPath, parentOf } from '../paths.ts';

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const resolveRel = (dir: string, rel: string) => decodeURIComponent(rel.split(/[?#]/)[0]).split('/').filter(Boolean).reduce((acc, seg) => (seg === '..' ? parentOf(acc) : seg === '.' ? acc : joinPath(acc, seg)), dir);

export function renderMarkdown(md: string, dir: string): string {
  const raw = marked.parse(md, { async: false, gfm: true }) as string;
  const clean = DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (src && !ABSOLUTE.test(src)) img.setAttribute('src', rawUrl(resolveRel(dir, src)));
  }
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? '';
    if (/^https?:/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  }
  return doc.body.firstElementChild!.innerHTML;
}

export function MarkdownView({ path, text }: { path: string; text: string }) {
  const dir = parentOf(path);
  const html = useMemo(() => renderMarkdown(text, dir), [text, dir]);
  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href') ?? '';
    if (!a || !href || ABSOLUTE.test(href)) return;
    e.preventDefault();
    openFile(resolveRel(dir, href));
  };
  // The HTML went through DOMPurify above.
  return <article className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
```

`web/src/files/previews/Image.tsx`:

```tsx
import { useState } from 'react';
import { rawUrl } from '../../lib/api.ts';
import { baseName } from '../paths.ts';

export function ImageView({ path }: { path: string }) {
  const [scale, setScale] = useState(1);
  return (
    <div
      className="img-stage"
      data-testid="image-stage"
      tabIndex={0}
      onWheel={(e) => setScale((s) => Math.min(16, Math.max(0.1, s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
      onKeyDown={(e) => { if (e.key === '0') setScale(1); }}
    >
      <img src={rawUrl(path)} alt={baseName(path)} style={{ transform: `scale(${Math.round(scale * 100) / 100})` }} draggable={false} />
      <span className="img-zoom">{Math.round(scale * 100)}% · roda do mouse para zoom, 0 para ajustar</span>
    </div>
  );
}
```

`web/src/files/previews/Pdf.tsx`:

```tsx
import { rawUrl } from '../../lib/api.ts';
import { baseName } from '../paths.ts';

export const PdfView = ({ path }: { path: string }) => <iframe className="pdf" title={baseName(path)} src={rawUrl(path)} />;
```

`web/src/files/previews/JsonTree.tsx`:

```tsx
import { useMemo, useState } from 'react';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function Node({ name, value, depth }: { name: string | null; value: Json; depth: number }) {
  const [open, setOpen] = useState(depth < 1);
  const label = name === null ? null : <span className="jk">{JSON.stringify(name)}: </span>;
  if (value === null || typeof value !== 'object') {
    const cls = value === null ? 'jn' : typeof value === 'string' ? 'js' : typeof value === 'number' ? 'jnum' : 'jb';
    return <div className="jrow" style={{ paddingLeft: depth * 16 }}>{label}<span className={cls}>{JSON.stringify(value)}</span></div>;
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
  const count = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <>
      <div className="jrow toggle" style={{ paddingLeft: depth * 16 }} onClick={() => setOpen(!open)}>
        <span className="chev">{open ? '▾' : '▸'}</span>{label}<span className="jc">{count}</span>
      </div>
      {open && entries.slice(0, 2000).map(([k, v]) => <Node key={k} name={Array.isArray(value) ? null : k} value={v} depth={depth + 1} />)}
    </>
  );
}

export function JsonTree({ text }: { text: string }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(text) as Json };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [text]);
  if (!parsed.ok) return <div className="band bad" role="alert"><span>JSON inválido: {parsed.error}. Use "Fonte" para editar.</span></div>;
  return <div className="json"><Node name={null} value={parsed.value} depth={0} /></div>;
}
```

`web/src/files/previews/CsvTable.tsx`:

```tsx
import { useMemo } from 'react';
import { detectSeparator, parseCsv } from '../csv.ts';
import { extOf } from '../paths.ts';

export function CsvTable({ path, text }: { path: string; text: string }) {
  const { rows, truncated } = useMemo(() => parseCsv(text, detectSeparator(text.split('\n', 1)[0] ?? '', extOf(path))), [path, text]);
  const [head, ...body] = rows;
  if (!head) return <p className="files-msg">Arquivo vazio</p>;
  return (
    <div className="csv">
      {truncated && <div className="band info"><span>Mostrando as primeiras 5.000 linhas.</span></div>}
      <table>
        <thead><tr>{head.map((h, i) => <th key={i} role="columnheader">{h}</th>)}</tr></thead>
        <tbody>{body.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
```

`web/src/files/previews/Binary.tsx`:

```tsx
import { api } from '../../lib/api.ts';
import { notify } from '../../notify/store.ts';
import { baseName, extOf } from '../paths.ts';

export function BinaryCard({ path, note }: { path: string; note?: string }) {
  const open = (target: 'vscode' | 'explorer') => api.openFileExternal(path, target).catch((e: unknown) => notify('error', 'Não foi possível abrir', e instanceof Error ? e.message : String(e)));
  return (
    <div className="bin-card">
      <h3>{baseName(path)}</h3>
      <p>{note ?? `Arquivo ${extOf(path) || 'sem extensão'} sem pré-visualização.`}</p>
      <div className="row-btns">
        <button className="btn ghost" onClick={() => void open('explorer')}>Mostrar no Explorer</button>
        <button className="btn ghost" onClick={() => void open('vscode')}>Abrir no VSCode</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Replace `web/src/files/FileTab.tsx` with the final version**

```tsx
import { lazy, Suspense, useEffect, useState } from 'react';
import { Banners } from './Banners.tsx';
import { useDocs } from './docs.ts';
import { PREVIEW_KINDS, viewKind } from './kinds.ts';
import type { FilesTab } from './open.ts';
import { extOf, keyOf } from './paths.ts';
import { BinaryCard } from './previews/Binary.tsx';
import { CsvTable } from './previews/CsvTable.tsx';
import { ImageView } from './previews/Image.tsx';
import { JsonTree } from './previews/JsonTree.tsx';
import { MarkdownView } from './previews/Markdown.tsx';
import { PdfView } from './previews/Pdf.tsx';

const Editor = lazy(() => import('./editor/Editor.tsx'));
const Diff = lazy(() => import('./editor/Diff.tsx'));

type Props = { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void };

export function FileTab({ tab, onMode, onCursor, onSaveAll }: Props) {
  const kind = viewKind(tab.path);
  if (kind === 'image') return <ImageView path={tab.path} />;
  if (kind === 'pdf') return <PdfView path={tab.path} />;
  return <TextTab tab={tab} onMode={onMode} onCursor={onCursor} onSaveAll={onSaveAll} />;
}

function TextTab({ tab, onMode, onCursor, onSaveAll }: Props) {
  const kind = viewKind(tab.path);
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <BinaryCard path={doc.path} />;
  const hasPreview = PREVIEW_KINDS.has(kind);
  const preview = hasPreview && tab.mode === 'preview' && !doc.dirty;
  return (
    <div className="file-tab">
      <Banners doc={doc} onCompare={() => setComparing(true)} />
      {hasPreview && (
        <div className="view-toggle">
          <button className={preview ? 'on' : ''} onClick={() => onMode('preview')} disabled={doc.dirty} title={doc.dirty ? 'Salve para ver a pré-visualização' : undefined}>Visualizar</button>
          <button className={!preview ? 'on' : ''} onClick={() => onMode('source')}>Fonte</button>
        </div>
      )}
      {preview && kind === 'markdown' && <MarkdownView path={doc.path} text={doc.text} />}
      {preview && kind === 'json' && <JsonTree text={doc.text} />}
      {preview && kind === 'csv' && <CsvTable path={doc.path} text={doc.text} />}
      {!preview && (
        <Suspense fallback={<div className="files-msg">Carregando editor…</div>}>
          <Editor path={doc.path} onCursor={onCursor} onSaveAll={onSaveAll} />
          {comparing && doc.diskText !== null && <Diff disk={doc.diskText} mine={doc.text} ext={extOf(doc.path)} onClose={() => setComparing(false)} />}
        </Suspense>
      )}
    </div>
  );
}
```

A dirty Markdown, JSON or CSV file always shows the source editor, so unsaved text is never hidden behind a stale preview. JSON that does not parse shows the error band in preview mode. The user switches to "Fonte" to fix it.

The raw route serves images and PDF up to 20 MB and answers 413 above that. `ImageView` shows a broken image in that case, which is acceptable for E3. Text previews (Markdown, JSON, CSV) use the editor read path, so files over 5 MB show their first 1 MB with the read-only band.

- [ ] **Step 7: Add the preview styles**

Append to `web/src/styles.css`:

```css
.view-toggle { display: flex; gap: 2px; padding: 6px 12px; border-bottom: 1px solid var(--line); }
.view-toggle button { padding: 3px 12px; font: 600 12px var(--head); color: var(--sub); background: rgba(255, 255, 255, 0.05); }
.view-toggle button.on { color: #0b0508; background: var(--cyan); }
.view-toggle button:disabled { opacity: 0.5; cursor: not-allowed; }
.md { flex: 1; overflow: auto; padding: 18px 28px; max-width: 920px; line-height: 1.65; font-size: 14px; }
.md h1, .md h2, .md h3 { font-family: var(--head); color: var(--y); margin: 1.2em 0 0.5em; }
.md a { color: var(--cyan); }
.md code { background: rgba(255, 255, 255, 0.06); padding: 1px 5px; }
.md pre { background: #050205; padding: 12px; overflow: auto; border-left: 3px solid var(--cyan); }
.md pre code { background: none; padding: 0; }
.md img { max-width: 100%; }
.md table { border-collapse: collapse; }
.md th, .md td { border: 1px solid var(--line); padding: 4px 10px; }
.md blockquote { margin: 0; padding-left: 12px; border-left: 3px solid var(--y); color: var(--sub); }
.img-stage { flex: 1; position: relative; display: grid; place-items: center; overflow: auto; outline: none;
  background: repeating-conic-gradient(#141014 0% 25%, #0b080b 0% 50%) 50% / 20px 20px; }
.img-stage img { max-width: 100%; max-height: 100%; transition: transform 0.08s; image-rendering: auto; }
.img-zoom { position: absolute; right: 12px; bottom: 8px; font-size: 12px; color: var(--sub); background: rgba(0, 0, 0, 0.6); padding: 2px 8px; }
.pdf { flex: 1; width: 100%; border: 0; background: #fff; }
.json { flex: 1; overflow: auto; padding: 10px 12px; font: 13px/1.6 var(--mono); }
.jrow { white-space: nowrap; }
.jrow.toggle { cursor: pointer; }
.jrow .chev { display: inline-block; width: 14px; color: var(--mute); }
.jk { color: #b3e5fc; } .js { color: #7bd88f; } .jnum { color: #ff9f43; } .jb, .jn { color: var(--y); } .jc { color: var(--mute); }
.csv { flex: 1; overflow: auto; }
.csv table { border-collapse: collapse; font-size: 13px; }
.csv th { position: sticky; top: 0; background: #0e0a0e; color: var(--y); font-family: var(--head); text-align: left; }
.csv th, .csv td { padding: 4px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.csv tr:hover td { background: rgba(0, 229, 245, 0.06); }
.bin-card { margin: 32px auto; max-width: 420px; padding: 20px; background: var(--card2, rgba(255, 255, 255, 0.04)); border-left: 3px solid var(--cyan); }
.bin-card h3 { margin: 0 0 6px; font-family: var(--head); }
.row-btns { display: flex; gap: 8px; margin-top: 12px; }
```

- [ ] **Step 8: Run the tests, the typecheck and the build**

Run: `npx vitest run tests/unit/web && npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add web/src/files/csv.ts web/src/files/previews web/src/files/FileTab.tsx web/src/styles.css tests/unit/web/files-csv.test.ts tests/unit/web/files-previews.test.tsx
git commit -m "feat(web): Markdown, image, PDF, JSON tree and CSV previews with a source toggle"
```

---

### Task 18: Settings, registry and project panel

**Files:**
- Modify: `web/src/apps/registry.tsx`
- Modify: `web/src/apps/Settings.tsx`
- Modify: `web/src/apps/ProjectPanel.tsx`
- Modify: `web/src/projects/open.ts`
- Test: `tests/unit/web/settings-e3.test.tsx`, and add cases to `tests/unit/web/apps.test.tsx` and `tests/unit/web/project-panel.test.tsx`

**Interfaces:**
- Consumes: `FilesApp` (Task 15); `openFolder` (Task 13); `useFiles` (Task 12); `api.rebuildIndex` (Task 12).
- Produces:
  - app `arquivos` (stage E3, singleton, size `{ w: 0.62, h: 0.78 }`) replaces the placeholder
  - Settings section "Arquivos e busca"
  - ProjectPanel button "Arquivos"
  - `openProject` also opens Arquivos on the project the first time (minimized, so the default layout stays panel + terminal)

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/web/settings-e3.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    shells: vi.fn(async () => []),
    putSettings: vi.fn(async (p: object) => ({ ...p })),
    filesInfo: vi.fn(async () => ({ roots: [], index: [{ root: 'C:\\Code', state: 'ready', count: 1234, error: null }], rgError: null })),
    rebuildIndex: vi.fn(async () => {}),
    system: vi.fn(async () => ({ version: '0.1.0', uptime: 1, dataDir: '.', autostart: false })),
  },
}));

import { SettingsApp } from '../../../web/src/apps/Settings.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useSettings } from '../../../web/src/settings/store.ts';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';

beforeEach(() => {
  vi.clearAllMocks();
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: true });
});
afterEach(cleanup);

describe('Settings · Arquivos e busca', () => {
  it('edits extra roots and editor options, and rebuilds an index', async () => {
    render(<SettingsApp winId="w" />);
    await act(async () => { await Promise.resolve(); });
    const roots = screen.getByLabelText('Pastas extras');
    fireEvent.change(roots, { target: { value: 'C:\\Docs\n  \nD:\\Notas' } });
    fireEvent.blur(roots);
    expect(api.putSettings).toHaveBeenCalledWith({ fileRoots: ['C:\\Docs', 'D:\\Notas'] });
    fireEvent.click(screen.getByLabelText('Mostrar arquivos ocultos'));
    expect(api.putSettings).toHaveBeenCalledWith({ showHidden: true });
    fireEvent.change(screen.getByLabelText('Tamanho da fonte do editor'), { target: { value: '16' } });
    expect(api.putSettings).toHaveBeenCalledWith({ editorFontSize: 16 });
    expect(await screen.findByText(/1234 arquivos/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruir índice de Code' }));
    expect(api.rebuildIndex).toHaveBeenCalledWith('C:\\Code');
  });
});
```

Add to `tests/unit/web/apps.test.tsx`:

```ts
  it('registers Arquivos as a real E3 app', () => {
    const a = appById('arquivos')!;
    expect(a).toMatchObject({ stage: 'E3', singleton: true });
    expect(a.future).toBeFalsy();
  });
```

Add to `tests/unit/web/project-panel.test.tsx`, after adding `vi.mock('../../../web/src/files/open.ts', () => ({ openFolder: vi.fn() }));` and its import at the top:

```ts
  it('opens the project in Arquivos', () => {
    render(<ProjectPanelApp winId={winId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivos' }));
    expect(openFolder).toHaveBeenCalledWith(vp.path, { root: vp.path });
  });
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/settings-e3.test.tsx tests/unit/web/apps.test.tsx tests/unit/web/project-panel.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Register the app**

In `web/src/apps/registry.tsx`, import `FilesApp` from `./Files.tsx` and replace the `future('arquivos', …)` line with:

```ts
  { id: 'arquivos', title: 'Arquivos', icon: 'folder', stage: 'E3', singleton: true, size: { w: 0.62, h: 0.78 }, component: FilesApp },
```

- [ ] **Step 4: Add the settings section**

In `web/src/apps/Settings.tsx`, add the component and render `<FilesSettings />` right after `<ProjectsSettings />`:

```tsx
function FilesSettings() {
  const { settings, update } = useSettings();
  const info = useFiles((s) => s.info);
  useEffect(() => {
    void useFiles.getState().load().catch(() => {});
  }, [settings.fileRoots.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const joined = settings.fileRoots.join('\n');
  return (
    <section>
      <h3>Arquivos e busca</h3>
      <label className="field">
        <span>Pastas extras que Arquivos e Busca alcançam, uma por linha (além dos projetos).</span>
        <textarea
          key={joined}
          rows={3}
          defaultValue={joined}
          aria-label="Pastas extras"
          onBlur={(e) => {
            const roots = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (roots.join('\n') !== joined) void update({ fileRoots: roots });
          }}
        />
      </label>
      <label className="row">
        <span>Mostrar arquivos ocultos</span>
        <input type="checkbox" aria-label="Mostrar arquivos ocultos" checked={settings.showHidden} onChange={(e) => void update({ showHidden: e.target.checked })} />
      </label>
      <label className="row">
        <span>Tamanho da fonte do editor</span>
        <select aria-label="Tamanho da fonte do editor" value={settings.editorFontSize} onChange={(e) => void update({ editorFontSize: Number(e.target.value) })}>
          {[13, 14, 15, 16, 18, 20].map((n) => <option key={n} value={n}>{n}px</option>)}
        </select>
      </label>
      <label className="row">
        <span>Quebrar linhas longas</span>
        <input type="checkbox" aria-label="Quebrar linhas longas" checked={settings.editorWrap} onChange={(e) => void update({ editorWrap: e.target.checked })} />
      </label>
      <label className="row">
        <span>Largura do tab (quando o arquivo não indica)</span>
        <select aria-label="Largura do tab" value={settings.editorTabSize} onChange={(e) => void update({ editorTabSize: Number(e.target.value) as 2 | 4 | 8 })}>
          {[2, 4, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {info?.rgError && <p className="bad">Busca indisponível: {info.rgError}</p>}
      <ul className="index-list">
        {(info?.index ?? []).map((s) => {
          const name = s.root.split('\\').pop() ?? s.root;
          return (
            <li key={s.root}>
              <span title={s.root}>{name}</span>
              <span>{s.state === 'ready' ? `${s.count} arquivos` : s.state === 'building' ? 'montando…' : `erro: ${s.error}`}</span>
              <button className="btn ghost" aria-label={`Reconstruir índice de ${name}`} onClick={() => void api.rebuildIndex(s.root).catch(() => {})}>Reconstruir</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
```

Import `useFiles` from `../files/store.ts`. Add to `styles.css`:

```css
.index-list { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 6px; }
.index-list li { display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center; }
```

- [ ] **Step 5: Add the "Arquivos" button to the project panel**

In `web/src/apps/ProjectPanel.tsx`, import `openFolder` from `../files/open.ts` and add next to the VSCode and Pasta buttons:

```tsx
        <button className="btn ghost" onClick={() => openFolder(p.path, { root: p.path })}>Arquivos</button>
```

- [ ] **Step 6: Open Arquivos with a new project workspace**

In `web/src/projects/open.ts`, at the end of `openProject` (after the terminal is snapped), add:

```ts
  const files = wm.open('arquivos', { singleton: true, size: { w: 0.62, h: 0.78 }, props: { root: p.path, cwd: p.path, expanded: [p.path], tabs: [], active: null } });
  wm.minimize(files);
```

Update `tests/unit/web/open-project.test.ts`: wherever it asserts the windows created for a new project, add the minimized `arquivos` window with `props.root === p.path`.

- [ ] **Step 7: Run the tests and the typecheck**

Run: `npx vitest run tests/unit/web && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add web/src/apps/registry.tsx web/src/apps/Settings.tsx web/src/apps/ProjectPanel.tsx web/src/projects/open.ts web/src/styles.css tests/unit/web/settings-e3.test.tsx tests/unit/web/apps.test.tsx tests/unit/web/project-panel.test.tsx tests/unit/web/open-project.test.ts
git commit -m "feat(web): register Arquivos, Arquivos e busca settings and project shortcuts"
```
