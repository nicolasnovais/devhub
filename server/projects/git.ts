import { execFile } from 'node:child_process';
import type { GitInfo, GitMark } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';

export type GitRun = (args: string[], cwd: string) => Promise<string>;

export const runGit: GitRun = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 5000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

export function parseStatus(out: string): Omit<GitInfo, 'lastCommit'> {
  const info = { branch: null as string | null, upstream: false, ahead: 0, behind: 0, changed: 0, untracked: 0 };
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length);
      info.branch = head === '(detached)' ? null : head;
    } else if (line.startsWith('# branch.upstream ')) {
      info.upstream = true;
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) {
        info.ahead = Number(m[1]);
        info.behind = Number(m[2]);
      }
    } else if (/^[12u] /.test(line)) {
      info.changed++;
    } else if (line.startsWith('? ')) {
      info.untracked++;
    }
  }
  return info;
}

export function createLimiter(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        fn().then(resolve, reject).finally(() => {
          active--;
          queue.shift()?.();
        });
      };
      if (active < n) start();
      else queue.push(start);
    });
}

export function gitMessage(err: unknown): string {
  return (err as { code?: string } | null)?.code === 'ENOENT' ? 'git não encontrado' : 'git indisponível';
}

export type GitReader = { read(path: string): Promise<GitInfo>; invalidate(path: string): void; cached(path: string): GitInfo | undefined };

export function createGitReader(o: { run?: GitRun; ttlMs?: number; concurrency?: number; now?: () => number } = {}): GitReader {
  const run = o.run ?? runGit;
  const ttl = o.ttlMs ?? 30_000;
  const now = o.now ?? Date.now;
  const limit = createLimiter(o.concurrency ?? 2);
  const cache = new Map<string, { at: number; info: GitInfo }>();
  const inflight = new Map<string, Promise<GitInfo>>();

  const load = async (path: string): Promise<GitInfo> => {
    const status = parseStatus(await run(['--no-optional-locks', 'status', '--porcelain=v2', '--branch'], path));
    let lastCommit: number | null = null;
    try {
      const ct = (await run(['log', '-1', '--format=%ct'], path)).trim();
      lastCommit = ct ? Number(ct) * 1000 : null;
    } catch {
      lastCommit = null; // a repository without commits
    }
    return { ...status, lastCommit };
  };

  return {
    read(path) {
      const key = pathKey(path);
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttl) return Promise.resolve(hit.info);
      const running = inflight.get(key);
      if (running) return running;
      const p = limit(() => load(path))
        .then((info) => {
          cache.set(key, { at: now(), info });
          return info;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    invalidate(path) {
      cache.delete(pathKey(path));
    },
    cached(path) {
      return cache.get(pathKey(path))?.info;
    },
  };
}

export type GitMarks = Map<string, GitMark | '!'>;

const markKey = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Parses `git status --porcelain=v1 -z --ignored`. Renames carry the old path as the next NUL field. */
export function parsePorcelainZ(out: string): GitMarks {
  const marks: GitMarks = new Map();
  const fields = out.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.length < 4) continue;
    const x = f[0];
    const y = f[1];
    const path = markKey(f.slice(3));
    let mark: GitMark | '!';
    if (x === '!') mark = '!';
    else if (x === '?') mark = 'U';
    else if (x === 'D' || y === 'D') mark = 'D';
    else if (x === 'A' || x === 'R' || x === 'C') mark = 'A';
    else mark = 'M';
    marks.set(path, mark);
    if (x === 'R' || x === 'C') i++; // skip the original path
  }
  return marks;
}

export type GitMarksReader = { read(repo: string): Promise<GitMarks> };

export function createGitMarks(o: { run?: GitRun; ttlMs?: number; now?: () => number } = {}): GitMarksReader {
  const run = o.run ?? runGit;
  const ttl = o.ttlMs ?? 3000;
  const now = o.now ?? Date.now;
  const limit = createLimiter(2);
  const cache = new Map<string, { at: number; marks: Promise<GitMarks> }>();
  return {
    read(repo) {
      const key = pathKey(repo);
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttl) return hit.marks;
      const marks = limit(() => run(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--ignored'], repo)).then(parsePorcelainZ);
      cache.set(key, { at: now(), marks });
      marks.catch(() => cache.delete(key));
      return marks;
    },
  };
}
