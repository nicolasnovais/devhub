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
