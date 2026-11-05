import type { GitBranch, GitCommit, GitFile, GitFileStatus, GitStatus } from '../../shared/types.ts';

export const LOG_FORMAT = '%H%x1f%h%x1f%s%x1f%an%x1f%ct%x1e';
export const BRANCH_FORMAT = '%(refname)%1f%(upstream:short)%1f%(committerdate:unix)%1f%(HEAD)';

/** Text after the nth space; paths may contain spaces. */
const afterSpaces = (s: string, n: number): string => {
  let i = -1;
  for (let k = 0; k < n; k++) i = s.indexOf(' ', i + 1);
  return s.slice(i + 1);
};
const file = (path: string, status: string, oldPath: string | null = null): GitFile => ({ path, oldPath, status: status as GitFileStatus });

export function parseStatusZ(out: string): Omit<GitStatus, 'hasOrigin' | 'hasCommits' | 'operation'> {
  const s = { branch: null as string | null, upstream: null as string | null, ahead: 0, behind: 0, staged: [] as GitFile[], unstaged: [] as GitFile[], untracked: [] as GitFile[], conflicted: [] as GitFile[] };
  const f = out.split('\0');
  for (let i = 0; i < f.length; i++) {
    const r = f[i];
    if (r.startsWith('# branch.head ')) {
      const h = r.slice(14);
      s.branch = h === '(detached)' ? null : h;
    } else if (r.startsWith('# branch.upstream ')) {
      s.upstream = r.slice(18);
    } else if (r.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(r);
      if (m) [s.ahead, s.behind] = [Number(m[1]), Number(m[2])];
    } else if (r.startsWith('1 ') || r.startsWith('2 ')) {
      const rename = r[0] === '2';
      const path = afterSpaces(r, rename ? 9 : 8);
      const oldPath = rename ? f[++i] : null;
      const [x, y] = [r[2], r[3]];
      if (x !== '.') s.staged.push(file(path, x, oldPath));
      if (y !== '.') s.unstaged.push(file(path, y, oldPath));
    } else if (r.startsWith('u ')) {
      s.conflicted.push(file(afterSpaces(r, 10), 'U'));
    } else if (r.startsWith('? ')) {
      s.untracked.push(file(r.slice(2), '?'));
    }
  }
  return s;
}

export type ParsedDiff = { header: string[]; hunks: { header: string; lines: string[] }[]; binary: boolean; rename: boolean };

/** Splits on \n only: a \r at line end belongs to the file and must survive into the patch. */
export function parseDiff(raw: string): ParsedDiff {
  const lines = raw.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const d: ParsedDiff = { header: [], hunks: [], binary: false, rename: false };
  for (const l of lines) {
    if (l.startsWith('@@ ')) d.hunks.push({ header: l.replace(/\r$/, ''), lines: [l] });
    else if (d.hunks.length) d.hunks.at(-1)!.lines.push(l);
    else {
      d.header.push(l);
      if (l.startsWith('Binary files ') || l === 'GIT binary patch') d.binary = true;
      if (l.startsWith('rename from ')) d.rename = true;
    }
  }
  return d;
}

export function patchFor(d: ParsedDiff, index: number): string {
  const h = d.hunks[index];
  if (!h) throw new Error('hunk not found');
  return [...d.header, ...h.lines].join('\n') + '\n';
}

export function parseLog(out: string): GitCommit[] {
  return out.split('\x1e').map((r) => r.trim()).filter(Boolean).map((r) => {
    const [hash, short, subject, author, ct] = r.split('\x1f');
    return { hash, short, subject, author, date: Number(ct) * 1000 };
  });
}

export function parseBranches(out: string): GitBranch[] {
  const list: GitBranch[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    const [ref, upstream, date, head] = line.split('\x1f');
    const remote = ref.startsWith('refs/remotes/');
    if (remote && ref.endsWith('/HEAD')) continue;
    list.push({ name: ref.replace(/^refs\/(heads|remotes)\//, ''), remote, current: head === '*', upstream: upstream || null, date: Number(date) * 1000 });
  }
  return list;
}
