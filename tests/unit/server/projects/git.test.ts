import { describe, expect, it, vi } from 'vitest';
import { createGitMarks, createGitReader, createLimiter, gitMessage, parsePorcelainZ, parseStatus } from '../../../../server/projects/git.ts';

const CLEAN = '# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +0 -0\n';
const DIRTY = '# branch.oid abc\n# branch.head feat/x\n# branch.upstream origin/feat/x\n# branch.ab +3 -1\n1 .M N... 100644 100644 100644 a b src/a.ts\n2 R. N... 100644 100644 100644 a b R100 n.ts\to.ts\nu UU N... 1 2 3 4 a b c x.ts\n? notes.md\n? tmp/\n';

describe('parseStatus', () => {
  it('reads a clean branch with upstream', () => {
    expect(parseStatus(CLEAN)).toEqual({ branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0 });
  });
  it('counts changes, conflicts and untracked files', () => {
    expect(parseStatus(DIRTY)).toEqual({ branch: 'feat/x', upstream: true, ahead: 3, behind: 1, changed: 3, untracked: 2 });
  });
  it('handles detached HEAD and no upstream', () => {
    expect(parseStatus('# branch.oid abc\n# branch.head (detached)\n')).toEqual({ branch: null, upstream: false, ahead: 0, behind: 0, changed: 0, untracked: 0 });
  });
  it('accepts CRLF output', () => {
    expect(parseStatus(CLEAN.replace(/\n/g, '\r\n')).branch).toBe('main');
  });
});

describe('createLimiter', () => {
  it('runs at most n tasks at once', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    const job = () => limit(async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); active--; });
    await Promise.all([job(), job(), job(), job(), job()]);
    expect(peak).toBe(2);
  });
});

describe('createGitReader', () => {
  it('reads status and last commit, then serves the cache until invalidated', async () => {
    const run = vi.fn(async (args: string[]) => (args.includes('status') ? CLEAN : '1793400000\n'));
    let t = 0;
    const g = createGitReader({ run, now: () => t });
    expect(await g.read('C:\\P')).toEqual({ branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0, lastCommit: 1793400000000 });
    expect(run.mock.calls[0][0][0]).toBe('--no-optional-locks');
    await g.read('c:\\p');
    expect(run).toHaveBeenCalledTimes(2);
    expect(g.cached('C:\\P')?.branch).toBe('main');
    t = 31_000;
    await g.read('C:\\P');
    expect(run).toHaveBeenCalledTimes(4);
    g.invalidate('C:\\P');
    await g.read('C:\\P');
    expect(run).toHaveBeenCalledTimes(6);
  });

  it('shares one in-flight read and tolerates repositories without commits', async () => {
    const run = vi.fn(async (args: string[]) => {
      if (args.includes('log')) throw new Error('does not have any commits yet');
      return CLEAN;
    });
    const g = createGitReader({ run });
    const [a, b] = await Promise.all([g.read('C:\\Q'), g.read('C:\\Q')]);
    expect(a).toBe(b);
    expect(a.lastCommit).toBeNull();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects when status fails', async () => {
    const g = createGitReader({ run: async () => { throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }); } });
    await expect(g.read('C:\\R')).rejects.toThrow();
  });
});

describe('gitMessage', () => {
  it('explains a missing git binary', () => {
    expect(gitMessage(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBe('git não encontrado');
    expect(gitMessage(new Error('fatal'))).toBe('git indisponível');
  });
});

describe('parsePorcelainZ', () => {
  it('maps v1 -z entries to marks, including renames, untracked dirs and ignored items', () => {
    const out = [' M src/a.ts', 'A  src/new.ts', ' D old.ts', 'R  src/b2.ts', 'src/b.ts', '?? notes/', '!! node_modules/', '!! .env', 'MM Src/Mixed.TS', ''].join('\0');
    const m = parsePorcelainZ(out);
    expect(Object.fromEntries(m)).toEqual({
      'src/a.ts': 'M', 'src/new.ts': 'A', 'old.ts': 'D', 'src/b2.ts': 'A', notes: 'U', node_modules: '!', '.env': '!', 'src/mixed.ts': 'M',
    });
  });

  it('caches marks per repository for the TTL', async () => {
    let now = 0;
    const run = vi.fn(async (_args: string[]) => ' M a.ts\0');
    const r = createGitMarks({ run, ttlMs: 3000, now: () => now });
    await r.read('C:\\Repo');
    await r.read('c:\\repo');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toEqual(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--ignored']);
    now = 5000;
    await r.read('C:\\Repo');
    expect(run).toHaveBeenCalledTimes(2);
  });
});
