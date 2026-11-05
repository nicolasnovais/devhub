import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../server/git/run.ts', async (orig) => ({ ...(await orig<typeof import('../../../../server/git/run.ts')>()), git: vi.fn() }));
import { git, GitError } from '../../../../server/git/run.ts';
import { readCommits } from '../../../../server/gamification/scan.ts';

const mocked = vi.mocked(git);
const script = (config: () => string, log: () => string) =>
  mocked.mockImplementation(async (_cwd, args) => (args.includes('config') ? config() : log()));

describe('readCommits failures', () => {
  it('treats an unset key (exit 1, no message) as no own email', async () => {
    script(() => { throw new GitError('failed', 'O git falhou.', ''); }, () => 'x@y.z\x1f100\x1fs\x1e');
    expect(await readCommits('C:/r', 0, ['x@y.z'])).toHaveLength(1);
    expect(await readCommits('C:/r', 0, [])).toEqual([]);
  });

  it('rethrows a config timeout or a missing git', async () => {
    script(() => { throw new GitError('timeout', 'tempo'); }, () => '');
    await expect(readCommits('C:/r', 0, [])).rejects.toMatchObject({ kind: 'timeout' });
    script(() => { throw new GitError('not_found', 'git não encontrado'); }, () => '');
    await expect(readCommits('C:/r', 0, [])).rejects.toMatchObject({ kind: 'not_found' });
    script(() => { throw new GitError('failed', 'fatal: x', 'fatal: x'); }, () => '');
    await expect(readCommits('C:/r', 0, [])).rejects.toBeInstanceOf(GitError);
  });

  it('returns [] only for the exact empty-history message', async () => {
    script(() => 't@t.t\n', () => { throw new GitError('failed', 'fatal', "fatal: bad revision 'HEAD'"); });
    expect(await readCommits('C:/r', 0, [])).toEqual([]);
    script(() => 't@t.t\n', () => { throw new GitError('failed', 'fatal', "fatal: ambiguous argument 'HEAD': both revision and filename"); });
    await expect(readCommits('C:/r', 0, [])).rejects.toBeInstanceOf(GitError);
  });

  it('always reads without locks and ends the revisions with --', async () => {
    script(() => 't@t.t\n', () => '');
    mocked.mockClear();
    await readCommits('C:/r', 0, []);
    for (const [, args] of mocked.mock.calls) expect(args).toContain('--no-optional-locks');
    const logArgs = mocked.mock.calls.find(([, a]) => a.includes('log'))![1];
    expect(logArgs.at(-1)).toBe('--');
  });
});
