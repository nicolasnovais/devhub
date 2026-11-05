import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRepoLock } from '../../../../server/git/lock.ts';
import { readBranches, readDiff, readLog, readShow, readStatus } from '../../../../server/git/ops.ts';
import { GitError, git, safeFile } from '../../../../server/git/run.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

describe('readers', () => {
  it('reads status with origin, commits and untracked files inside new folders', async () => {
    r.write('src/[id].tsx', 'x\n');
    const s = await readStatus(r.dir);
    expect(s).toMatchObject({ branch: 'main', upstream: 'origin/main', hasOrigin: true, hasCommits: true, operation: null });
    expect(s.untracked.map((f) => f.path)).toEqual(['src/[id].tsx']);
  });

  it('detects a merge in progress', async () => {
    writeFileSync(join(r.dir, '.git', 'MERGE_HEAD'), r.sh('rev-parse', 'HEAD'));
    expect((await readStatus(r.dir)).operation).toBe('merge');
  });

  it('reports a repository without commits', async () => {
    const e = makeRepo();
    await e.sh('checkout', '-q', '--orphan', 'blank');
    expect((await readStatus(e.dir)).hasCommits).toBe(false);
    e.cleanup();
  });

  it('reads an unstaged diff with hunks and contents', async () => {
    r.write('a.txt', 'changed\n' + Array.from({ length: 29 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
    const d = await readDiff(r.dir, 'a.txt', false);
    expect(d.hunks).toHaveLength(1);
    expect(d.oldText.startsWith('line 0')).toBe(true);
    expect(d.newText.startsWith('changed')).toBe(true);
    expect(d.diffHash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.wholeOnly).toBe(false);
  });

  it('shows an untracked file as whole-only', async () => {
    r.write('n.txt', 'hello\n');
    expect(await readDiff(r.dir, 'n.txt', false)).toMatchObject({ newText: 'hello\n', oldText: '', wholeOnly: true, hunks: [] });
  });

  it('marks binary and oversized files', async () => {
    r.write('b.bin', 'a\0b');
    r.sh('add', 'b.bin');
    expect(await readDiff(r.dir, 'b.bin', true)).toMatchObject({ binary: true, wholeOnly: true, newText: '' });
    r.write('big.txt', 'x'.repeat(1_100_000));
    expect(await readDiff(r.dir, 'big.txt', false)).toMatchObject({ tooLarge: true, wholeOnly: true, newText: '' });
  });

  it('pages the log and shows a commit', async () => {
    const [c] = await readLog(r.dir, 0);
    expect(c.subject).toBe('first');
    expect(await readLog(r.dir, 1)).toEqual([]);
    expect((await readShow(r.dir, c.hash)).patch).toContain('line 0');
  });

  it('refuses a commit reference that is not a hash', async () => {
    await expect(readShow(r.dir, '--output=x')).rejects.toBeInstanceOf(GitError);
  });

  it('lists branches', async () => {
    r.sh('branch', 'dev');
    const b = await readBranches(r.dir);
    expect(b.map((x) => x.name).sort()).toEqual(['dev', 'main', 'origin/main']);
  });
});

describe('run', () => {
  it('rejects unsafe paths', () => {
    for (const p of ['../x', 'a/../../x', 'C:\\x', '/etc/passwd', '.git/config', '.GIT/config', '']) expect(() => safeFile(p)).toThrow(GitError);
    expect(safeFile('src\\a.ts')).toBe('src/a.ts');
  });

  it('classifies a held index lock', async () => {
    writeFileSync(join(r.dir, '.git', 'index.lock'), '');
    await expect(git(r.dir, ['add', '-A'])).rejects.toMatchObject({ kind: 'locked' });
  });

  it('kills a command that outlives its timeout', async () => {
    await expect(git(r.dir, ['-c', 'alias.z=!node -e "setTimeout(()=>{},9000)"', 'z'], { timeoutMs: 300 })).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('lock', () => {
  it('runs one write at a time per repository and survives failures', async () => {
    const lock = createRepoLock();
    const log: string[] = [];
    const a = lock.run('C:\\R', async () => { log.push('a1'); await new Promise((f) => setTimeout(f, 20)); log.push('a2'); throw new Error('x'); });
    const b = lock.run('c:\\r', async () => { log.push('b'); });
    await a.catch(() => {});
    await b;
    expect(log).toEqual(['a1', 'a2', 'b']);
  });
});

describe('git stderr fallback', () => {
  it('resolves empty stdout to an empty string unless net is set', async () => {
    // An up-to-date push (local bare remote) writes only to stderr.
    expect(await git(r.dir, ['push', 'origin', 'main'])).toBe('');
    expect(await git(r.dir, ['push', 'origin', 'main'], { net: true })).toContain('up-to-date');
  });

  it('does not turn a CRLF warning on an empty diff into a diff', async () => {
    r.sh('config', 'core.autocrlf', 'true');
    expect(await git(r.dir, ['diff', '--no-color'])).toBe('');
  });
});
