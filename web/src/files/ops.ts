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
