import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { FileEntry } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { projectByPath } from '../projects/store.ts';
import { newTerminalTab } from '../terminal/actions.ts';
import { copyItems, copyText, createAt, getClip, moveItems, paste, renameItem, setClip, trashItems } from './ops.ts';
import { isUnder, keyOf, parentOf, relTo } from './paths.ts';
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
  const wrap = useRef<HTMLDivElement>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const expandedKeys = useMemo(() => new Set(p.expanded.map(keyOf)), [p.expanded]);
  const selectedKeys = useMemo(() => new Set(p.selected.map(keyOf)), [p.selected]);

  // Collapsed folders get no change events, so a folder is reread each time it enters the expanded set.
  const shown = useRef(new Set<string>());
  useEffect(() => {
    const want = [p.root, ...p.expanded.filter((d) => isUnder(d, p.root))];
    for (const d of want) if (!shown.current.has(keyOf(d))) void useFiles.getState().loadDir(d);
    shown.current = new Set(want.map(keyOf));
  }, [p.root, p.expanded]);

  // Close the context menu on any mousedown outside it.
  const menuOpen = menu !== null;
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: globalThis.MouseEvent) => {
      if (!(e.target instanceof Node && wrap.current?.querySelector('.fctx')?.contains(e.target))) setMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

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

  const startDrag = (e: DragEvent, entry: FileEntry) => {
    const paths = selectedKeys.has(keyOf(entry.path)) ? p.selected : [entry.path];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(paths));
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const drop = (e: DragEvent, dir: string) => {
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

  const startNew = (dir: string, type: 'file' | 'dir') => {
    if (keyOf(dir) !== keyOf(p.root) && !expandedKeys.has(keyOf(dir))) p.onExpanded([...p.expanded, dir]);
    setEditing({ kind: 'new', dir, type });
  };

  const commitEdit = async (value: string) => {
    const ed = editing;
    setEditing(null);
    if (!ed) return;
    if (ed.kind === 'rename') {
      const to = await renameItem(ed.path, value);
      if (to) p.onSelect([to]);
    } else {
      await createAt(ed.dir, ed.type, value);
    }
  };

  const openMenu = (e: MouseEvent, entry: FileEntry | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (entry && !selectedKeys.has(keyOf(entry.path))) p.onSelect([entry.path]);
    const rect = wrap.current?.getBoundingClientRect();
    setMenu({ x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0), target: entry });
  };

  const attempt = (fn: () => Promise<unknown>, title: string) => () => {
    setMenu(null);
    fn().catch((err: unknown) => notify('error', title, err instanceof Error ? err.message : String(err)));
  };

  const newInput = (dir: string, depth: number) =>
    editing?.kind === 'new' && keyOf(editing.dir) === keyOf(dir) ? (
      <NameInput depth={depth} initial="" label={editing.type === 'file' ? 'Nome do arquivo' : 'Nome da pasta'} onDone={commitEdit} onCancel={() => setEditing(null)} commitOnBlur={false} />
    ) : null;

  return (
    <div className="tree-wrap" ref={wrap}>
      <div className="tree-tools">
        <button className="icon-btn" aria-label="Novo arquivo" title="Novo arquivo" onClick={() => startNew(targetDir(), 'file')}>+ arq</button>
        <button className="icon-btn" aria-label="Nova pasta" title="Nova pasta" onClick={() => startNew(targetDir(), 'dir')}>+ pasta</button>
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
            return <NameInput key={k} depth={depth} initial={entry.name} label="Novo nome" onDone={commitEdit} onCancel={() => setEditing(null)} commitOnBlur />;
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
                onDrop={(e) => { e.stopPropagation(); drop(e, entry.dir ? entry.path : parentOf(entry.path)); }}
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
        <ul className="fctx" role="menu" style={{ left: menu.x, top: menu.y }} onMouseLeave={() => setMenu(null)}>
          {menu.target && !menu.target.dir && <li role="menuitem" onClick={() => { setMenu(null); p.onOpen(menu.target!.path); }}>Abrir</li>}
          <li role="menuitem" onClick={() => { setMenu(null); startNew(targetDir(menu.target), 'file'); }}>Novo arquivo</li>
          <li role="menuitem" onClick={() => { setMenu(null); startNew(targetDir(menu.target), 'dir'); }}>Nova pasta</li>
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

function NameInput(o: { depth: number; initial: string; label: string; onDone(v: string): void; onCancel(): void; commitOnBlur: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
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
          if (e.key === 'Enter' && !done.current) { done.current = true; o.onDone(e.currentTarget.value); }
          if (e.key === 'Escape' && !done.current) { done.current = true; o.onCancel(); }
        }}
        onBlur={(e) => {
          if (done.current) return;
          done.current = true;
          if (o.commitOnBlur) o.onDone(e.currentTarget.value);
          else o.onCancel();
        }}
      />
    </div>
  );
}
