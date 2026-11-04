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
  const listed = known ? p.tabs : [...p.tabs, { path, mode: 'preview' as const }];
  // A position only exists in the editor, so it wins over the preview.
  const tabs = pos ? listed.map((t) => (keyOf(t.path) === keyOf(path) ? { ...t, mode: 'source' as const } : t)) : listed;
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
