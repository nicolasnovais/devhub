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
