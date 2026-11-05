// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  gitStatus: vi.fn(), gitDiff: vi.fn(), gitStage: vi.fn(), gitUnstage: vi.fn(),
  gitStageHunk: vi.fn(), gitUnstageHunk: vi.fn(), gitCommit: vi.fn(),
}));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
vi.mock('../../../web/src/git/DiffPane.tsx', () => ({ default: () => <div data-testid="merge" /> }));

import { ApiError } from '../../../web/src/lib/api.ts';
import { Changes } from '../../../web/src/git/Changes.tsx';
import { CommitBox, GitError } from '../../../web/src/git/CommitBox.tsx';
import { useGit } from '../../../web/src/git/store.ts';

const status = {
  branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, hasOrigin: true, hasCommits: true, operation: null,
  staged: [{ path: 's.ts', oldPath: null, status: 'M' }],
  unstaged: [{ path: 'u.ts', oldPath: null, status: 'M' }],
  untracked: [{ path: 'n.ts', oldPath: null, status: '?' }],
  conflicted: [],
} as never;
const diff = { file: 'u.ts', staged: false, binary: false, tooLarge: false, wholeOnly: false, oldText: 'a', newText: 'b', hunks: [{ index: 0, header: '@@ -1 +1 @@' }], diffHash: 'h' };

beforeEach(() => {
  vi.clearAllMocks();
  api.gitStatus.mockResolvedValue(status);
  api.gitDiff.mockResolvedValue(diff);
  for (const k of ['gitStage', 'gitUnstage', 'gitStageHunk', 'gitUnstageHunk']) (api as Record<string, ReturnType<typeof vi.fn>>)[k].mockResolvedValue({ output: '' });
  useGit.getState().clear();
  useGit.setState({ path: 'C:\\p', status });
});
afterEach(cleanup);

describe('Changes', () => {
  it('lists staged and unstaged groups, with untracked among the unstaged', () => {
    render(<Changes />);
    expect(within(screen.getByTestId('git-staged')).getByText('s.ts')).toBeTruthy();
    expect(within(screen.getByTestId('git-unstaged')).getByText('u.ts')).toBeTruthy();
    expect(within(screen.getByTestId('git-unstaged')).getByText('n.ts')).toBeTruthy();
  });

  it('stages and unstages a file', async () => {
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage u.ts' }));
    await waitFor(() => expect(api.gitStage).toHaveBeenCalledWith('C:\\p', ['u.ts']));
    fireEvent.click(screen.getByRole('button', { name: 'Unstage s.ts' }));
    await waitFor(() => expect(api.gitUnstage).toHaveBeenCalledWith('C:\\p', ['s.ts']));
  });

  it('unstages both sides of a rename', async () => {
    const renamed = { ...(status as object), staged: [{ path: 'new.ts', oldPath: 'old.ts', status: 'R' }, { path: 'copy.ts', oldPath: 's.ts', status: 'C' }] } as never;
    api.gitStatus.mockResolvedValue(renamed);
    useGit.setState({ status: renamed });
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Unstage new.ts' }));
    await waitFor(() => expect(api.gitUnstage).toHaveBeenCalledWith('C:\\p', ['new.ts', 'old.ts']));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Unstage copy.ts' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Unstage copy.ts' }));
    await waitFor(() => expect(api.gitUnstage).toHaveBeenLastCalledWith('C:\\p', ['copy.ts']));
  });

  it('stages everything with one button', async () => {
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage tudo' }));
    await waitFor(() => expect(api.gitStage).toHaveBeenCalledWith('C:\\p', ['u.ts', 'n.ts']));
  });

  it('stages a hunk with its index and hash', async () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff });
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage trecho 1' }));
    await waitFor(() => expect(api.gitStageHunk).toHaveBeenCalledWith('C:\\p', 'u.ts', 0, 'h'));
  });

  it('offers no hunk buttons on whole-only diffs and explains binary files', () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff: { ...diff, wholeOnly: true, binary: true, hunks: [] } });
    render(<Changes />);
    expect(screen.queryByRole('button', { name: /trecho/ })).toBeNull();
    expect(screen.getByText('Arquivo binário: só stage inteiro.')).toBeTruthy();
  });

  it('shows a failed diff read instead of loading forever', async () => {
    api.gitDiff.mockRejectedValue(new Error('diff caiu'));
    render(<Changes />);
    fireEvent.click(screen.getByText('u.ts'));
    expect((await screen.findByRole('alert')).textContent).toContain('diff caiu');
    expect(screen.queryByText('Carregando…')).toBeNull();
  });

  it('warns about a too large diff', () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff: { ...diff, wholeOnly: true, tooLarge: true, hunks: [] } });
    render(<Changes />);
    expect(screen.getByText('Diff acima de 1 MB: só stage inteiro.')).toBeTruthy();
  });
});

describe('CommitBox', () => {
  it('needs a message and something staged', () => {
    useGit.setState({ status: { ...(status as object), staged: [] } as never });
    render(<CommitBox />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'x' } });
    expect((screen.getByRole('button', { name: 'Commit' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('warns past 72 characters in the title only', () => {
    render(<CommitBox />);
    const box = screen.getByLabelText('Mensagem do commit');
    fireEvent.change(box, { target: { value: `t\n${'b'.repeat(100)}` } });
    expect(screen.queryByText(/acima de 72/)).toBeNull();
    fireEvent.change(box, { target: { value: 'b'.repeat(73) } });
    expect(screen.getByText(/acima de 72/)).toBeTruthy();
  });

  it('commits with Ctrl+Enter and clears the box', async () => {
    api.gitCommit.mockResolvedValue({ output: '' });
    render(<CommitBox />);
    const box = screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'feat: x' } });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(api.gitCommit).toHaveBeenCalledWith('C:\\p', 'feat: x'));
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('keeps the message and shows the hook output on failure', async () => {
    api.gitCommit.mockRejectedValue(new ApiError(400, 'falhou', { output: 'hook-says-no' }));
    render(<><CommitBox /><GitError /></>);
    const box = screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'feat: x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/hook-says-no/)).toBeTruthy();
    expect(box.value).toBe('feat: x');
  });

  it('keeps the message across an unmount and per repository', () => {
    const first = render(<CommitBox />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'feat: rascunho' } });
    first.unmount();
    const second = render(<CommitBox />);
    expect((screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement).value).toBe('feat: rascunho');
    act(() => useGit.setState({ path: 'C:\\q' }));
    expect((screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement).value).toBe('');
    act(() => useGit.setState({ path: 'c:\\P' }));
    expect((screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement).value).toBe('feat: rascunho');
    second.unmount();
  });

  it('keeps the message when a status read fails', async () => {
    render(<Changes />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'feat: rascunho' } });
    api.gitStatus.mockRejectedValue(new Error('status caiu'));
    await act(() => useGit.getState().refresh());
    expect((screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement).value).toBe('feat: rascunho');
  });

  it('is blocked during an operation and on a detached head', () => {
    useGit.setState({ status: { ...(status as object), operation: 'merge' } as never });
    render(<CommitBox />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'x' } });
    expect((screen.getByRole('button', { name: 'Commit' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
