import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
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

describe('pushPreview binding', () => {
  it('names the full HEAD and counts every outgoing commit', async () => {
    localCommit('n1');
    localCommit('n2');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ head: r.sh('rev-parse', 'HEAD').trim(), total: 2 });
  });

  it('counts past the 200 listed commits', async () => {
    const parent = r.sh('rev-parse', 'HEAD').trim();
    const stream = Array.from({ length: 205 }, (_, i) => `commit refs/heads/main\ncommitter T <t@t.t> ${2_000_000_000 + i} +0000\ndata 1\nx\n${i ? '' : `from ${parent}\n`}\n`).join('');
    execFileSync('git', ['fast-import', '--quiet'], { cwd: r.dir, input: stream });
    const p = await pushPreview(r.dir, opts);
    expect(p.commits).toHaveLength(200);
    expect(p.total).toBe(205);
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

  it('explains a pull on a branch without upstream', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    await expect(pull(r.dir, () => {})).rejects.toMatchObject({ kind: 'failed', message: 'Esta branch não tem upstream. Faça Push primeiro.' });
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

describe('guard hardening', () => {
  it('never forces through a branch name starting with +', async () => {
    r.sh('switch', '-q', '-c', 'x');
    localCommit('xc');
    r.sh('switch', '-q', 'main');
    r.sh('switch', '-q', '-c', '+x', '--track', 'origin/main');
    remoteCommit();
    await fetchAll(r.dir, () => {});
    await expect(push(r.dir, await pushPreview(r.dir, opts), () => {})).rejects.toMatchObject({ kind: 'rejected' });
    expect(execFileSync('git', ['log', '--format=%s', 'main'], { cwd: r.remote, encoding: 'utf8' })).toContain('remote');
  });

  it('classifies production from the live remote HEAD when origin/HEAD is not cached', async () => {
    r.sh('push', '-q', 'origin', 'main:release');
    execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/release'], { cwd: r.remote });
    r.write('vercel.json', '{}');
    r.sh('config', 'remote.origin.followRemoteHEAD', 'never');
    r.sh('fetch', '-q');
    r.sh('switch', '-q', '-c', 'release', '--track', 'origin/release');
    expect(() => r.sh('symbolic-ref', '-q', 'refs/remotes/origin/HEAD')).toThrow();
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'production', productionBranch: 'release' });
  });

  it('prefers the live remote HEAD over a stale cached origin/HEAD', async () => {
    r.sh('push', '-q', 'origin', 'main:master');
    execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/master'], { cwd: r.remote });
    r.sh('remote', 'set-head', 'origin', 'main');
    r.write('vercel.json', '{}');
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'preview', productionBranch: 'master' });
  });

  it('treats every target as production when the remote has no usable HEAD', async () => {
    execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/nothing'], { cwd: r.remote });
    r.write('vercel.json', '{}');
    r.sh('switch', '-q', '-c', 'feat');
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'production', productionBranch: 'feat' });
  });

  it('treats every target as production when ls-remote and the cache both fail, even with a link', async () => {
    r.write('vercel.json', '{}');
    r.sh('remote', 'set-url', 'origin', join(r.base, 'gone.git'));
    r.sh('switch', '-q', '-c', 'feat');
    expect(() => r.sh('symbolic-ref', '-q', 'refs/remotes/origin/HEAD')).toThrow();
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'production', productionBranch: 'feat' });
    const linked = { projectName: 'work', link: { productionBranch: 'main', vercelProjectId: 'p' } };
    expect((await pushPreview(r.dir, linked)).guard).toMatchObject({ level: 'production', productionBranch: 'feat' });
  });

  it('uses the cached default when ls-remote fails', async () => {
    r.write('vercel.json', '{}');
    r.sh('remote', 'set-head', 'origin', 'main');
    r.sh('remote', 'set-url', 'origin', join(r.base, 'gone.git'));
    r.sh('switch', '-q', '-c', 'feat');
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'preview', productionBranch: 'main' });
  });

  it('keeps the remote default as production when the link names another branch', async () => {
    const p = await pushPreview(r.dir, { projectName: 'work', link: { productionBranch: 'release', vercelProjectId: 'p' } });
    expect(p).toMatchObject({ target: 'main', guard: { level: 'production' } });
  });

  it('survives an upstream deleted on the remote', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    localCommit('n1');
    await push(r.dir, await pushPreview(r.dir, opts), () => {});
    execFileSync('git', ['branch', '-D', 'feat'], { cwd: r.remote });
    await fetchAll(r.dir, () => {});
    expect(await pushPreview(r.dir, opts)).toMatchObject({ target: 'feat', commits: [{ subject: 'n1' }] });
  });

  it('keeps remote and target right for a remote name with a slash', async () => {
    r.sh('remote', 'add', 'team/prod', r.remote);
    r.sh('push', '-q', '-u', 'team/prod', 'main');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ remote: 'team/prod', target: 'main', setUpstream: false });
  });

  it('treats a local upstream as no upstream', async () => {
    r.sh('switch', '-q', '-c', 'feat', '--track', 'main');
    localCommit('n1');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ remote: 'origin', target: 'feat', setUpstream: true, commits: [{ subject: 'n1' }] });
  });

  it('refuses pull and pushPreview during a merge', async () => {
    writeFileSync(join(r.dir, '.git', 'MERGE_HEAD'), r.sh('rev-parse', 'HEAD'));
    await expect(pull(r.dir, () => {})).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('operação em andamento') });
    await expect(pushPreview(r.dir, opts)).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('operação em andamento') });
  });

  it('is normal for a link without a Vercel project and no files, production for a link alone', async () => {
    expect((await pushPreview(r.dir, { projectName: 'work', link: { productionBranch: 'main', vercelProjectId: null } })).guard.level).toBe('normal');
    expect((await pushPreview(r.dir, { projectName: 'work', link: { productionBranch: 'main', vercelProjectId: 'p' } })).guard.level).toBe('production');
  });
});
