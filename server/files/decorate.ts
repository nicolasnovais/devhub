import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { FileEntry } from '../../shared/types.ts';
import { isInside } from '../paths.ts';
import type { GitMarks } from '../projects/git.ts';

export function findRepo(dir: string, root: string, exists: (p: string) => boolean = existsSync): string | null {
  let cur = dir;
  for (;;) {
    if (exists(join(cur, '.git'))) return cur;
    const up = dirname(cur);
    if (up === cur || !isInside(up, root)) return null;
    cur = up;
  }
}

export function decorate(entries: FileEntry[], repo: string, marks: GitMarks): FileEntry[] {
  const keys = [...marks.keys()];
  return entries.map((e) => {
    const rel = relative(repo, e.path).replace(/\\/g, '/').toLowerCase();
    // Ignored when the entry or one of its parent folders is listed as ignored.
    const parts = rel.split('/');
    const ignored = e.ignored || parts.some((_, i) => marks.get(parts.slice(0, i + 1).join('/')) === '!');
    const own = marks.get(rel);
    const git = own && own !== '!' ? own : null;
    const dirty = e.dir && (git !== null || keys.some((k) => k.startsWith(`${rel}/`) && marks.get(k) !== '!'));
    return { ...e, ignored, git, dirty };
  });
}
