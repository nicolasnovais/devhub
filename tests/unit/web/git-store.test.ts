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

  it('keeps the status, the first error and the draft when a refresh fails', async () => {
    await useGit.getState().select('C:\\p');
    useGit.getState().setDraft('C:\\p', 'feat: rascunho');
    const before = useGit.getState().status;
    api.gitStatus.mockRejectedValue(new Error('status caiu'));
    await useGit.getState().refresh();
    expect(useGit.getState().status).toBe(before);
    expect(useGit.getState().error).toMatchObject({ title: 'Status', message: 'status caiu' });
    expect(useGit.getState().drafts['c:\\p']).toBe('feat: rascunho');
    await useGit.getState().run('Commit', async () => { throw new ApiError(400, 'hook falhou', { output: 'x' }); });
    expect(useGit.getState().status).toBe(before);
    expect(useGit.getState().error).toMatchObject({ title: 'Commit', message: 'hook falhou', output: 'x' });
  });

  it('keeps drafts per repository, ignoring path case', async () => {
    useGit.getState().setDraft('C:\\P', 'um');
    useGit.getState().setDraft('C:\\q', 'dois');
    await useGit.getState().select('C:\\q');
    await useGit.getState().select('c:\\p');
    expect(useGit.getState().drafts).toEqual({ 'c:\\p': 'um', 'c:\\q': 'dois' });
  });

  it('clears the progress and bumps the revision when an operation ends', async () => {
    await useGit.getState().select('C:\\p');
    const { revision } = useGit.getState();
    useGit.setState({ progress: 'Receiving objects: 50%' });
    await useGit.getState().run('Fetch', async () => {});
    expect(useGit.getState()).toMatchObject({ progress: null, revision: revision + 1 });
    await useGit.getState().run('Fetch', async () => { throw new Error('x'); });
    expect(useGit.getState().revision).toBe(revision + 2);
  });

  it('keeps a failed diff read as an error and drops it on the next good read', async () => {
    await useGit.getState().select('C:\\p');
    api.gitDiff.mockRejectedValueOnce(new Error('diff caiu'));
    await useGit.getState().pick('a.ts', false);
    expect(useGit.getState()).toMatchObject({ diff: null, diffError: 'diff caiu' });
    await useGit.getState().pick('a.ts', false);
    expect(useGit.getState()).toMatchObject({ diff: { file: 'a.ts' }, diffError: null });
  });

  it('run reports an error with the git output and always clears busy', async () => {
    await useGit.getState().select('C:\\p');
    await useGit.getState().run('Commit', async () => { throw new ApiError(400, 'falhou', { output: 'hook-says-no' }); });
    expect(useGit.getState()).toMatchObject({ busy: null, error: { title: 'Commit', message: 'falhou', output: 'hook-says-no' } });
  });
});
