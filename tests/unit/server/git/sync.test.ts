import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fetchAll, pull, push, pushPreview, readStatus } from '../../../../server/git/ops.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

const opts = { projectName: 'work', link: null };
const localCommit = (name: string) => {
  r.write(name, 'x\n');
  r.sh('add', '-A');
  r.sh('commit', '-qm', name);
};
/** A second clone that pushes to the remote behind the back of the first. */
function remoteCommit() {
  const other = join(r.base, 'other');
  execFileSync('git', ['clone', '-q', r.remote, other]);
  execFileSync('git', ['-c', 'user.email=o@o.o', '-c', 'user.name=O', 'commit', '-q', '--allow-empty', '-m', 'remote'], { cwd: other });
  execFileSync('git', ['push', '-q'], { cwd: other });
}

describe('pushPreview', () => {
  it('lists outgoing commits and the tracked target', async () => {
    localCommit('n1');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ remote: 'origin', branch: 'main', target: 'main', setUpstream: false, commits: [{ subject: 'n1' }] });
  });

  it('marks a first push and lists only commits missing from remotes', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    localCommit('n1');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ target: 'feat', setUpstream: true, commits: [{ subject: 'n1' }] });
  });

  it('classifies production from vercel.json and the remote default branch', async () => {
    r.write('vercel.json', '{}');
    r.sh('remote', 'set-head', 'origin', 'main');
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'production', productionBranch: 'main' });
  });

  it('uses the production branch of the link', async () => {
    r.sh('switch', '-q', '-c', 'release');
    const p = await pushPreview(r.dir, { projectName: 'work', link: { productionBranch: 'release', vercelProjectId: 'p' } });
    expect(p.guard.level).toBe('production');
  });

  it('classifies by the upstream branch name, not the local name', async () => {
    r.write('vercel.json', '{}');
    r.sh('switch', '-q', '-c', 'hotfix', '--track', 'origin/main');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ target: 'main', guard: { level: 'production' } });
  });
});

describe('push and pull', () => {
  it('pushes to the classified target and reports progress', async () => {
    localCommit('n1');
    const lines: string[] = [];
    await push(r.dir, await pushPreview(r.dir, opts), (l) => lines.push(l));
    expect((await readStatus(r.dir)).ahead).toBe(0);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('sets the upstream on a first push', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    localCommit('n1');
    await push(r.dir, await pushPreview(r.dir, opts), () => {});
    expect((await readStatus(r.dir)).upstream).toBe('origin/feat');
  });

  it('reports a rejected push and never forces', async () => {
    remoteCommit();
    localCommit('n1');
    await expect(push(r.dir, await pushPreview(r.dir, opts), () => {})).rejects.toMatchObject({ kind: 'rejected' });
    expect(execFileSync('git', ['log', '--format=%s', 'main'], { cwd: r.remote, encoding: 'utf8' })).toContain('remote');
  });

  it('fast-forwards a pull and refuses a diverged one', async () => {
    remoteCommit();
    await fetchAll(r.dir, () => {});
    expect((await readStatus(r.dir)).behind).toBe(1);
    await pull(r.dir, () => {});
    expect((await readStatus(r.dir)).behind).toBe(0);
    remoteCommitAgain();
    localCommit('n2');
    await expect(pull(r.dir, () => {})).rejects.toMatchObject({ kind: 'diverged' });
  });
});

function remoteCommitAgain() {
  const other = join(r.base, 'other');
  execFileSync('git', ['-c', 'user.email=o@o.o', '-c', 'user.name=O', 'commit', '-q', '--allow-empty', '-m', 'remote2'], { cwd: other });
  execFileSync('git', ['push', '-q'], { cwd: other });
}
