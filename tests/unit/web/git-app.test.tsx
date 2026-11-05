// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ gitStatus: vi.fn(), gitFetch: vi.fn(), gitDiff: vi.fn(), gitLog: vi.fn(), gitBranches: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));

import type { Project } from '../../../shared/types.ts';
import { GitApp } from '../../../web/src/apps/Git.tsx';
import { useGit } from '../../../web/src/git/store.ts';
import { useProjects } from '../../../web/src/projects/store.ts';

const proj = (name: string, o: Partial<Project> = {}): Project => ({
  path: `C:\\Code\\${name}`, name, stack: 'node', tags: [], hasGit: true, isProject: true, scripts: {}, readme: '', hidden: false, pinned: false, extra: false, missing: false, workspaceId: null,
  git: { branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0, lastCommit: 1 }, gitError: null, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.gitLog.mockResolvedValue([]);
  api.gitBranches.mockResolvedValue([]);
  api.gitStatus.mockResolvedValue({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, hasOrigin: true, hasCommits: true, operation: null, staged: [], unstaged: [], untracked: [], conflicted: [] });
  api.gitFetch.mockResolvedValue({ output: '' });
  useGit.getState().clear();
  useProjects.getState().set({
    roots: [],
    projects: [
      proj('beta'),
      proj('alpha', { git: { branch: 'main', upstream: true, ahead: 1, behind: 0, changed: 2, untracked: 0, lastCommit: 1 } }),
      proj('gamma', { hasGit: false, git: null }),
    ],
  });
});
afterEach(cleanup);

describe('GitApp shell', () => {
  it('lists repositories with pending ones first and hides folders without git', () => {
    render(<GitApp winId="w" />);
    const rows = screen.getAllByTestId('git-repo');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('alpha'), expect.stringContaining('beta')]);
  });

  it('marks only the selected repository', () => {
    render(<GitApp winId="w" />);
    const rows = screen.getAllByTestId('git-repo');
    fireEvent.click(rows[1]);
    expect(screen.getAllByTestId('git-repo').map((r) => r.classList.contains('on'))).toEqual([false, true]);
  });

  it('selects a repository and shows the branch', async () => {
    render(<GitApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('git-repo')[0]);
    expect((await screen.findByTestId('git-branch')).textContent).toContain('main');
  });

  it('shows the empty state before a choice', () => {
    render(<GitApp winId="w" />);
    expect(screen.getByText('Escolha um repositório')).toBeTruthy();
  });

  it('switches tabs', async () => {
    render(<GitApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('git-repo')[0]);
    fireEvent.click(await screen.findByRole('tab', { name: 'Histórico' }));
    expect(useGit.getState().tab).toBe('history');
  });
});
