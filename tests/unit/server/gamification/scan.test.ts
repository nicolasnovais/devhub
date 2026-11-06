import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { commitKey, readCommits } from '../../../../server/gamification/scan.ts';
import { makeRepo } from '../git/fixture.ts';

let r: ReturnType<typeof makeRepo>;
let extraDir: string | null = null;
afterEach(() => {
  r?.cleanup();
  if (extraDir) rmSync(extraDir, { recursive: true, force: true });
  extraDir = null;
});

const DAY = 86_400_000;
const none = Date.now() - 365 * DAY;
const other = ['-c', 'user.email=other@x.y', '-c', 'user.name=O'];

describe('readCommits', () => {
  it('returns own commits and skips other authors', async () => {
    r = makeRepo();
    r.sh('commit', '--allow-empty', '-qm', 'mine');
    r.sh(...other, 'commit', '--allow-empty', '-qm', 'theirs');
    const list = await readCommits(r.dir, none, []);
    expect(list.map((c) => c.subject)).toEqual(['first', 'mine']);
    expect(list.every((c) => c.key.startsWith('commit:') && c.at > 0)).toBe(true);
  });

  it('ignores case in the email check', async () => {
    r = makeRepo();
    r.sh('-c', 'user.email=T@T.T', 'commit', '--allow-empty', '-qm', 'upper');
    expect((await readCommits(r.dir, none, [])).map((c) => c.subject)).toContain('upper');
  });

  it('matches extra emails from settings', async () => {
    r = makeRepo();
    r.sh(...other, 'commit', '--allow-empty', '-qm', 'theirs');
    expect((await readCommits(r.dir, none, [])).map((c) => c.subject)).not.toContain('theirs');
    expect((await readCommits(r.dir, none, ['Other@X.y'])).map((c) => c.subject)).toContain('theirs');
  });

  it('keeps the key after amend and after a rebase', async () => {
    r = makeRepo();
    r.sh('checkout', '-q', '-b', 'feat');
    r.sh('commit', '--allow-empty', '-qm', 'work');
    const before = (await readCommits(r.dir, none, [])).find((c) => c.subject === 'work')!.key;
    r.sh('commit', '--amend', '--no-edit', '--allow-empty', '-q');
    expect((await readCommits(r.dir, none, [])).find((c) => c.subject === 'work')!.key).toBe(before);
    r.sh('checkout', '-q', 'main');
    r.sh('commit', '--allow-empty', '-qm', 'on main');
    r.sh('checkout', '-q', 'feat');
    r.sh('rebase', '-q', 'main');
    const after = await readCommits(r.dir, none, []);
    expect(after.filter((c) => c.subject === 'work').map((c) => c.key)).toEqual([before]);
  });

  it('gives [] for a repository with no commits', async () => {
    r = makeRepo();
    extraDir = mkdtempSync(join(tmpdir(), 'dh-empty-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: extraDir });
    execFileSync('git', ['config', 'user.email', 't@t.t'], { cwd: extraDir });
    expect(await readCommits(extraDir, none, [])).toEqual([]);
  });

  it('skips merge commits', async () => {
    r = makeRepo();
    r.sh('checkout', '-q', '-b', 'side');
    r.sh('commit', '--allow-empty', '-qm', 'side work');
    r.sh('checkout', '-q', 'main');
    r.sh('commit', '--allow-empty', '-qm', 'main work');
    r.sh('merge', '--no-ff', '-q', '-m', 'merge side', 'side');
    const subjects = (await readCommits(r.dir, none, [])).map((c) => c.subject);
    expect(subjects).toContain('side work');
    expect(subjects).not.toContain('merge side');
  });

  it('is read-only: status and index mtime are unchanged', async () => {
    r = makeRepo();
    r.write('dirty.txt', 'x');
    const idx = join(r.dir, '.git', 'index');
    const status = r.sh('status', '--porcelain');
    const mtime = statSync(idx).mtimeMs;
    await readCommits(r.dir, none, []);
    expect(r.sh('status', '--porcelain')).toBe(status);
    expect(statSync(idx).mtimeMs).toBe(mtime);
  });

  it('builds a stable key', () => {
    expect(commitKey('A@B.C', 5, 's')).toBe(commitKey('a@b.c', 5, 's'));
    expect(commitKey('a@b.c', 5, 's')).not.toBe(commitKey('a@b.c', 6, 's'));
  });
});

describe('readCommits with real git edge cases', () => {
  it('reads a repository that has a root entry named head', async () => {
    r = makeRepo();
    r.write('head/x.txt', 'x');
    r.sh('add', '-A');
    r.sh('commit', '-qm', 'with head folder');
    expect((await readCommits(r.dir, none, [])).map((c) => c.subject)).toContain('with head folder');
  });

  it('excludes commits older than since', async () => {
    r = makeRepo();
    const old = '2020-01-01T12:00:00';
    execFileSync('git', ['commit', '--allow-empty', '-qm', 'ancient'], { cwd: r.dir, env: { ...process.env, GIT_AUTHOR_DATE: old, GIT_COMMITTER_DATE: old } });
    expect((await readCommits(r.dir, none, [])).map((c) => c.subject)).not.toContain('ancient');
    expect((await readCommits(r.dir, new Date('2019-01-01').getTime(), [])).map((c) => c.subject)).toContain('ancient');
  });
});

describe('commit skills', () => {
  it('reads the branches each commit touched', async () => {
    r = makeRepo();
    r.write('a.css', 'a{}\n');
    r.write('README.md', '# x\n');
    r.sh('add', '-A');
    r.sh('commit', '-qm', 'style and docs');
    r.sh('commit', '--allow-empty', '-qm', 'nothing | with pipe');
    const list = await readCommits(r.dir, none, []);
    expect(list.find((c) => c.subject === 'style and docs')!.skills.sort()).toEqual(['docs', 'frontend']);
    expect(list.find((c) => c.subject === 'nothing | with pipe')!.skills).toEqual([]);
  });
});
