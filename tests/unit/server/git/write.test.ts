import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commit, createBranch, readDiff, readStatus, stage, stageHunk, switchBranch, unstage, unstageHunk } from '../../../../server/git/ops.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

const lines = () => Array.from({ length: 30 }, (_, i) => `line ${i}`);
const twoEdits = () => {
  const l = lines();
  l[1] = 'EDIT A';
  l[25] = 'EDIT B';
  r.write('a.txt', l.join('\n') + '\n');
};

describe('stage', () => {
  it('stages deletions and literal paths, then unstages', async () => {
    r.write('src/[id].tsx', 'x\n');
    await stage(r.dir, ['src/[id].tsx']);
    expect((await readStatus(r.dir)).staged.map((f) => f.path)).toEqual(['src/[id].tsx']);
    await unstage(r.dir, ['src/[id].tsx']);
    expect((await readStatus(r.dir)).staged).toEqual([]);
  });

  it('unstages in a repository without commits', async () => {
    r.sh('checkout', '-q', '--orphan', 'blank');
    await unstage(r.dir, ['a.txt']);
    expect((await readStatus(r.dir)).staged).toEqual([]);
  });

  it('stages one hunk and leaves the other', async () => {
    twoEdits();
    const d = await readDiff(r.dir, 'a.txt', false);
    expect(d.hunks).toHaveLength(2);
    await stageHunk(r.dir, 'a.txt', 1, d.diffHash);
    const cached = r.sh('diff', '--cached');
    expect(cached).toContain('EDIT B');
    expect(cached).not.toContain('EDIT A');
    expect(r.sh('diff')).toContain('EDIT A');
  });

  it('unstages one hunk', async () => {
    twoEdits();
    await stage(r.dir, ['a.txt']);
    const d = await readDiff(r.dir, 'a.txt', true);
    await unstageHunk(r.dir, 'a.txt', 0, d.diffHash);
    const cached = r.sh('diff', '--cached');
    expect(cached).not.toContain('EDIT A');
    expect(cached).toContain('EDIT B');
  });

  it('stages a hunk in a CRLF file under autocrlf', async () => {
    r.sh('config', 'core.autocrlf', 'true');
    const l = lines();
    l[1] = 'EDIT A';
    l[25] = 'EDIT B';
    r.write('a.txt', l.join('\r\n') + '\r\n');
    const d = await readDiff(r.dir, 'a.txt', false);
    await stageHunk(r.dir, 'a.txt', 0, d.diffHash);
    expect(r.sh('diff', '--cached')).toContain('EDIT A');
  });

  it('refuses a stale diff', async () => {
    twoEdits();
    const d = await readDiff(r.dir, 'a.txt', false);
    r.write('a.txt', 'other\n');
    await expect(stageHunk(r.dir, 'a.txt', 0, d.diffHash)).rejects.toMatchObject({ kind: 'stale' });
  });

  it('reports a hunk index that does not exist as stale', async () => {
    twoEdits();
    const d = await readDiff(r.dir, 'a.txt', false);
    await expect(stageHunk(r.dir, 'a.txt', 7, d.diffHash)).rejects.toMatchObject({ kind: 'stale' });
    await expect(stageHunk(r.dir, 'a.txt', -1, d.diffHash)).rejects.toMatchObject({ kind: 'stale' });
  });
});

describe('commit', () => {
  it('commits a multiline message from stdin', async () => {
    r.write('n.txt', 'n\n');
    await stage(r.dir, ['n.txt']);
    await commit(r.dir, 'feat: título\n\ncorpo "com aspas"');
    expect(r.sh('log', '-1', '--format=%B').trim()).toBe('feat: título\n\ncorpo "com aspas"');
  });

  it('surfaces hook output and keeps the index', async () => {
    writeFileSync(join(r.dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho hook-says-no >&2\nexit 1\n');
    chmodSync(join(r.dir, '.git', 'hooks', 'pre-commit'), 0o755);
    r.write('n.txt', 'n\n');
    await stage(r.dir, ['n.txt']);
    await expect(commit(r.dir, 'x')).rejects.toMatchObject({ output: expect.stringContaining('hook-says-no') });
    expect((await readStatus(r.dir)).staged).toHaveLength(1);
  });
});

describe('branches', () => {
  it('creates and switches', async () => {
    await createBranch(r.dir, 'feat/x');
    expect((await readStatus(r.dir)).branch).toBe('feat/x');
  });

  it('refuses a name that looks like an option or an invalid ref', async () => {
    for (const n of ['-x', 'a..b', 'a b']) await expect(createBranch(r.dir, n)).rejects.toMatchObject({ kind: 'failed' });
  });

  it('reports a switch refused by local changes and changes nothing', async () => {
    r.sh('switch', '-q', '-c', 'other');
    r.write('a.txt', 'other side\n');
    r.sh('commit', '-qam', 'o');
    r.sh('switch', '-q', 'main');
    r.write('a.txt', 'dirty\n');
    await expect(switchBranch(r.dir, 'other')).rejects.toMatchObject({ kind: 'dirty' });
    expect((await readStatus(r.dir)).branch).toBe('main');
  });

  it('switching to a remote name creates a tracking branch', async () => {
    r.sh('push', '-q', 'origin', 'main:refs/heads/dev');
    r.sh('fetch', '-q');
    await switchBranch(r.dir, 'origin/dev');
    expect(await readStatus(r.dir)).toMatchObject({ branch: 'dev', upstream: 'origin/dev' });
  });
});

describe('operation block', () => {
  it('refuses commit, switch and branch creation during a merge', async () => {
    writeFileSync(join(r.dir, '.git', 'MERGE_HEAD'), r.sh('rev-parse', 'HEAD'));
    await expect(commit(r.dir, 'm')).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('operação em andamento') });
    await expect(switchBranch(r.dir, 'main')).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('operação em andamento') });
    await expect(createBranch(r.dir, 'zz')).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('operação em andamento') });
  });
});
