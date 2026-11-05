import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../web/src/lib/api.ts';

const status = (o = {}) => ({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, hasOrigin: true, hasCommits: true, operation: null, staged: [], unstaged: [{ path: 'a.ts', oldPath: null, status: 'M' }], untracked: [], conflicted: [], ...o });
const api = vi.hoisted(() => ({ gitStatus: vi.fn(), gitDiff: vi.fn(), gitFetch: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const { useGit, FETCH_EVERY } = await import('../../../web/src/git/store.ts');

beforeEach(() => {
  vi.clearAllMocks();
  api.gitStatus.mockResolvedValue(status());
  api.gitDiff.mockResolvedValue({ file: 'a.ts', hunks: [] });
  api.gitFetch.mockResolvedValue({ output: '' });
  useGit.getState().clear();
});

describe('git store', () => {
  it('loads status on select and fetches at most once per interval', async () => {
    await useGit.getState().select('C:\\p');
    expect(useGit.getState().status?.branch).toBe('main');
    expect(api.gitFetch).toHaveBeenCalledTimes(1);
    await useGit.getState().select('C:\\q');
    await useGit.getState().select('C:\\p');
    expect(api.gitFetch).toHaveBeenCalledTimes(2);
    expect(FETCH_EVERY).toBe(300_000);
  });

  it('does not fetch a repository without origin', async () => {
    api.gitStatus.mockResolvedValue(status({ hasOrigin: false }));
    await useGit.getState().select('C:\\z');
    expect(api.gitFetch).not.toHaveBeenCalled();
  });

  it('ignores a status that arrives after the selection moved on', async () => {
    let release!: (v: unknown) => void;
    api.gitStatus.mockReturnValueOnce(new Promise((f) => { release = f; }));
    const first = useGit.getState().select('C:\\a');
    await useGit.getState().select('C:\\b');
    release(status({ branch: 'late' }));
    await first;
    expect(useGit.getState().status?.branch).toBe('main');
  });

  it('drops the selection when the file leaves the list', async () => {
    await useGit.getState().select('C:\\p');
    await useGit.getState().pick('a.ts', false);
    api.gitStatus.mockResolvedValue(status({ unstaged: [] }));
    await useGit.getState().refresh();
    expect(useGit.getState().selected).toBeNull();
    expect(useGit.getState().diff).toBeNull();
  });

  it('run reports an error with the git output and always clears busy', async () => {
    await useGit.getState().select('C:\\p');
    await useGit.getState().run('Commit', async () => { throw new ApiError(400, 'falhou', { output: 'hook-says-no' }); });
    expect(useGit.getState()).toMatchObject({ busy: null, error: { title: 'Commit', message: 'falhou', output: 'hook-says-no' } });
  });
});
