// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  gitStatus: vi.fn(), gitFetch: vi.fn(), gitPull: vi.fn(), gitPush: vi.fn(), gitPushPreview: vi.fn(),
  gitLog: vi.fn(), gitShow: vi.fn(), gitBranches: vi.fn(), gitCreateBranch: vi.fn(), gitSwitch: vi.fn(),
}));
const newTerminalTab = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ newTerminalTab }));

import { SyncBar } from '../../../web/src/git/SyncBar.tsx';
import { History } from '../../../web/src/git/History.tsx';
import { Branches } from '../../../web/src/git/Branches.tsx';
import { useGit } from '../../../web/src/git/store.ts';

const base = {
  branch: 'main', upstream: 'origin/main', ahead: 2, behind: 0, hasOrigin: true, hasCommits: true, operation: null,
  staged: [], unstaged: [], untracked: [], conflicted: [],
};
const status = base as never;
const expected = { expectedBranch: 'main', expectedTarget: 'main', expectedHead: 'f00d' };
const preview = {
  remote: 'origin', branch: 'main', target: 'main', head: 'f00d', setUpstream: false, total: 1,
  commits: [{ hash: 'h', short: 'abc', subject: 'feat: x', author: 'A', date: 1 }],
  guard: { level: 'normal', projectName: 'alpha', productionBranch: 'main' },
};

beforeEach(() => {
  vi.clearAllMocks();
  api.gitStatus.mockResolvedValue(status);
  useGit.getState().clear();
  useGit.setState({ path: 'C:\\p', status });
});
afterEach(cleanup);

describe('SyncBar', () => {
  it('hides Pull and Push without origin', () => {
    useGit.setState({ status: { ...base, hasOrigin: false } as never });
    render(<SyncBar />);
    expect(screen.queryByRole('button', { name: 'Push' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pull' })).toBeNull();
  });

  it('runs fetch and pull and shows progress', async () => {
    api.gitFetch.mockResolvedValue({ output: '' });
    useGit.setState({ progress: 'Receiving objects: 50%' });
    render(<SyncBar />);
    expect(screen.getByText('Receiving objects: 50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fetch' }));
    await waitFor(() => expect(api.gitFetch).toHaveBeenCalledWith('C:\\p'));
  });

  it('shows the operation band with a terminal shortcut and blocks actions', () => {
    useGit.setState({ status: { ...base, operation: 'rebase' } as never });
    render(<SyncBar />);
    expect(screen.getByRole('alert').textContent).toContain('rebase');
    expect((screen.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pull' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir terminal' }));
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: 'C:\\p', projectPath: 'C:\\p' });
  });

  it('blocks push on a detached head', () => {
    useGit.setState({ status: { ...base, branch: null } as never });
    render(<SyncBar />);
    expect((screen.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers the terminal after a diverged pull', async () => {
    useGit.setState({ error: { title: 'Pull', message: 'Os históricos divergiram.', output: '' } });
    render(<SyncBar />);
    expect(screen.getByRole('button', { name: 'Abrir terminal' })).toBeTruthy();
  });
});

describe('SyncBar errors', () => {
  it('shows a failed push message from the bar alone', async () => {
    api.gitPushPreview.mockResolvedValue(preview);
    api.gitPush.mockRejectedValue(new Error('rejeitado pelo remoto'));
    render(<SyncBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Confirmar push' })).getByRole('button', { name: 'Enviar' }));
    expect((await screen.findAllByRole('alert')).map((a) => a.textContent).join(' ')).toContain('rejeitado pelo remoto');
  });
});

describe('PushDialog', () => {
  const open = async (p: unknown = preview) => {
    api.gitPushPreview.mockResolvedValue(p);
    api.gitPush.mockResolvedValue({ output: '' });
    render(<SyncBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    return screen.findByRole('dialog', { name: 'Confirmar push' });
  };
  const withLevel = (level: string) => ({ ...preview, guard: { ...preview.guard, level } });

  it('shows the target and commits, and pushes without a name', async () => {
    const d = await open();
    expect(d.textContent).toContain('origin/main');
    expect(d.textContent).toContain('feat: x');
    fireEvent.click(within(d).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(api.gitPush).toHaveBeenCalledWith('C:\\p', undefined, expected));
  });

  it('warns about a preview deploy without asking for the name', async () => {
    const d = await open(withLevel('preview'));
    expect(d.textContent).toContain('preview');
    expect(within(d).queryByLabelText('Nome do projeto')).toBeNull();
  });

  it('requires the exact name for production', async () => {
    const d = await open(withLevel('production'));
    expect(d.textContent).toContain('Isto publica em produção');
    const send = within(d).getByRole('button', { name: 'Enviar' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(d).getByLabelText('Nome do projeto'), { target: { value: 'Alpha' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(within(d).getByLabelText('Nome do projeto'), { target: { value: 'alpha' } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(api.gitPush).toHaveBeenCalledWith('C:\\p', 'alpha', expected));
  });

  it('closes the dialog and pushes nothing when the repo changes', async () => {
    const d = await open();
    act(() => useGit.setState({ path: 'C:\\q' }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
    expect(d.isConnected).toBe(false);
    expect(api.gitPush).not.toHaveBeenCalled();
  });

  it('ignores a preview that resolves after the repo changed', async () => {
    let resolve!: (p: unknown) => void;
    api.gitPushPreview.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<SyncBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    act(() => useGit.setState({ path: 'C:\\q' }));
    await act(async () => resolve(preview));
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
  });

  it('closes when the branch changes while open', async () => {
    await open();
    act(() => useGit.setState({ status: { ...base, branch: 'other' } as never }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
    expect(api.gitPush).not.toHaveBeenCalled();
  });

  it('closes when the commits ahead change while open', async () => {
    await open();
    act(() => useGit.setState({ status: { ...base, ahead: 3 } as never }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
  });

  it('stays open across a status with the same branch and ahead', async () => {
    await open();
    act(() => useGit.setState({ status: { ...base, behind: 1 } as never }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeTruthy();
  });

  it('opens even when the refresh that follows the preview moves ahead', async () => {
    api.gitStatus.mockResolvedValue({ ...base, ahead: 5 });
    const d = await open();
    expect(d.textContent).toContain('feat: x');
  });

  it('shows how many commits the list left out', async () => {
    const commits = Array.from({ length: 200 }, (_, i) => ({ hash: `h${i}`, short: `s${i}`, subject: `c${i}`, author: 'A', date: 1 }));
    const d = await open({ ...preview, commits, total: 212 });
    expect(d.textContent).toContain('+12');
  });

  it('shows no count when the list is complete', async () => {
    const d = await open();
    expect(d.textContent).not.toMatch(/\+\d/);
  });

  it('cancels without pushing', async () => {
    const d = await open();
    fireEvent.click(within(d).getByRole('button', { name: 'Cancelar' }));
    expect(api.gitPush).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
  });
});

describe('History', () => {
  it('pages commits and shows a commit patch', async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({ hash: `h${i}`, short: `s${i}`, subject: `c${i}`, author: 'A', date: 1000 }));
    api.gitLog.mockResolvedValueOnce(page).mockResolvedValueOnce([{ ...page[0], hash: 'z', subject: 'last' }]);
    api.gitShow.mockResolvedValue({ commit: page[0], patch: '+added line', truncated: false });
    render(<History />);
    fireEvent.click(await screen.findByText('c0'));
    expect(await screen.findByText(/added line/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('last')).toBeTruthy();
    expect(api.gitLog).toHaveBeenLastCalledWith('C:\\p', 50);
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('shows an error, not the empty state, when the log fails', async () => {
    api.gitLog.mockRejectedValue(new Error('boom'));
    render(<History />);
    expect(await screen.findByText('Não foi possível ler o histórico.')).toBeTruthy();
    expect(screen.getByText(/boom/)).toBeTruthy();
    expect(screen.queryByText('Nenhum commit ainda.')).toBeNull();
  });

  it('keeps the latest commit when an older show resolves late', async () => {
    const mk = (i: number) => ({ hash: 'h' + i, short: 's' + i, subject: 'c' + i, author: 'A', date: 1 });
    api.gitLog.mockResolvedValue([mk(0), mk(1)]);
    let slow!: (v: unknown) => void;
    api.gitShow.mockReturnValueOnce(new Promise((r) => { slow = r; })).mockResolvedValueOnce({ commit: mk(1), patch: '+second', truncated: false });
    render(<History />);
    fireEvent.click(await screen.findByText('c0'));
    fireEvent.click(screen.getByText('c1'));
    expect(await screen.findByText(/second/)).toBeTruthy();
    await act(async () => slow({ commit: mk(0), patch: '+first', truncated: false }));
    expect(screen.queryByText(/first/)).toBeNull();
    expect(screen.getByText(/second/)).toBeTruthy();
  });

  it('reloads after a sync and keeps the open commit', async () => {
    const c = { hash: 'h', short: 's', subject: 'old', author: 'A', date: 1 };
    api.gitLog.mockResolvedValueOnce([c]).mockResolvedValueOnce([{ ...c, hash: 'n', subject: 'pulled' }, c]);
    api.gitShow.mockResolvedValue({ commit: c, patch: '+kept', truncated: false });
    render(<History />);
    fireEvent.click(await screen.findByText('old'));
    expect(await screen.findByText(/kept/)).toBeTruthy();
    await act(() => useGit.getState().run('Pull', async () => {}));
    expect(await screen.findByText('pulled')).toBeTruthy();
    expect(screen.getByText(/kept/)).toBeTruthy();
  });

  it('keeps the list when a reload fails', async () => {
    const c = { hash: 'h', short: 's', subject: 'old', author: 'A', date: 1 };
    api.gitLog.mockResolvedValueOnce([c]).mockRejectedValueOnce(new Error('boom'));
    render(<History />);
    await screen.findByText('old');
    await act(() => useGit.getState().run('Pull', async () => {}));
    expect(await screen.findByText(/boom/)).toBeTruthy();
    expect(screen.getByText('old')).toBeTruthy();
  });

  it('shows the empty state', async () => {
    api.gitLog.mockResolvedValue([]);
    render(<History />);
    expect(await screen.findByText('Nenhum commit ainda.')).toBeTruthy();
  });
});

describe('Branches', () => {
  const list = [
    { name: 'main', remote: false, current: true, upstream: 'origin/main', date: 1 },
    { name: 'dev', remote: false, current: false, upstream: null, date: 1 },
    { name: 'origin/feat', remote: true, current: false, upstream: null, date: 1 },
  ];
  beforeEach(() => api.gitBranches.mockResolvedValue(list));

  it('switches to a branch', async () => {
    api.gitSwitch.mockResolvedValue(undefined);
    render(<Branches />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar para dev' }));
    await waitFor(() => expect(api.gitSwitch).toHaveBeenCalledWith('C:\\p', 'dev'));
  });

  it('reloads after a sync', async () => {
    render(<Branches />);
    await screen.findByText('dev');
    api.gitBranches.mockResolvedValue([...list, { name: 'origin/new', remote: true, current: false, upstream: null, date: 1 }]);
    await act(() => useGit.getState().run('Fetch', async () => {}));
    expect(await screen.findByText('origin/new')).toBeTruthy();
  });

  it('offers no switch for the current branch', async () => {
    render(<Branches />);
    await screen.findByText('dev');
    expect(screen.queryByRole('button', { name: 'Trocar para main' })).toBeNull();
  });

  it('creates a branch from a chosen origin', async () => {
    api.gitCreateBranch.mockResolvedValue(undefined);
    render(<Branches />);
    await screen.findByText('dev');
    fireEvent.change(screen.getByLabelText('Nova branch'), { target: { value: 'feat/y' } });
    fireEvent.change(screen.getByLabelText('A partir de'), { target: { value: 'dev' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));
    await waitFor(() => expect(api.gitCreateBranch).toHaveBeenCalledWith('C:\\p', 'feat/y', 'dev'));
  });
});
