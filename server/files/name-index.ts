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
