import { realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const WIN = process.platform === 'win32';

/** Stable comparison key: absolute, no trailing separator, case-folded on Windows. */
export function pathKey(p: string): string {
  let r = resolve(p);
  if (r.length > 3 && r.endsWith(sep)) r = r.slice(0, -1);
  return WIN ? r.toLowerCase() : r;
}

/** True when `child` is `parent` or lives under it. Both are compared after resolve(). */
export function isInside(child: string, parent: string): boolean {
  const c = pathKey(child);
  const p = pathKey(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** Real path of an existing directory (links and junctions resolved), or null. */
export async function realDir(p: string): Promise<string | null> {
  try {
    const r = await realpath(resolve(p));
    return (await stat(r)).isDirectory() ? r : null;
  } catch {
    return null;
  }
}

/** Real path of `p` when it is a directory inside one of `allowed`, compared after resolving links; otherwise null. */
export async function resolveAllowed(p: string, allowed: string[]): Promise<string | null> {
  const r = await realDir(p);
  if (!r) return null;
  for (const a of allowed) {
    const ra = (await realDir(a)) ?? a;
    if (isInside(r, ra)) return r;
  }
  return null;
}
