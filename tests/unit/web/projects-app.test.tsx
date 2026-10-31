// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { patchProject: vi.fn(async () => ({})), openExternal: vi.fn(async () => {}), addExtra: vi.fn(async () => ({})), removeExtra: vi.fn(async () => {}), rescan: vi.fn(async () => ({})), createNotification: vi.fn() },
}));
vi.mock('../../../web/src/projects/open.ts', () => ({ openProject: vi.fn(async () => {}) }));

import { cleanup } from '@testing-library/react';
import type { Project } from '../../../shared/types.ts';
import { ProjectsApp } from '../../../web/src/apps/Projects.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { openProject } from '../../../web/src/projects/open.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';

const proj = (name: string, p: Partial<Project> = {}): Project => ({
  path: `C:\\Code\\${name}`, name, stack: 'node', tags: [], hasGit: false, isProject: true, scripts: {}, readme: '',
  hidden: false, pinned: false, extra: false, missing: false, workspaceId: null, git: null, gitError: null, ...p,
});

beforeEach(() => {
  vi.clearAllMocks();
  useProjects.getState().set({
    roots: [{ path: 'C:\\Code', ok: true }, { path: 'D:\\Gone', ok: false }],
    projects: [proj('varzeapro', { pinned: true, extra: true }), proj('devhub', { hasGit: true, git: { branch: 'main', upstream: true, ahead: 2, behind: 0, changed: 0, untracked: 0, lastCommit: null } }), proj('Claude_Economia', { hidden: true, isProject: false })],
  });
  usePty.setState({ sessions: [{ id: 's', projectPath: 'C:\\Code\\varzeapro', cwd: '', shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: true, clients: 1, createdAt: 0 }] });
});
afterEach(cleanup);

const names = () => screen.getAllByTestId('project-card').map((c) => c.getAttribute('data-name'));

describe('ProjectsApp', () => {
  it('shows visible projects, counts and missing roots', () => {
    render(<ProjectsApp winId="w" />);
    expect(names()).toEqual(['varzeapro', 'devhub']);
    expect(screen.getByText(/Pasta raiz não encontrada: D:\\Gone/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rodando 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pendências 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escondidos 1' })).toBeTruthy();
    expect(screen.getByText('● rodando')).toBeTruthy();
  });

  it('filters by state and by name', () => {
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pendências 1' }));
    expect(names()).toEqual(['devhub']);
    fireEvent.click(screen.getByRole('button', { name: 'Escondidos 1' }));
    expect(names()).toEqual(['Claude_Economia']);
    fireEvent.click(screen.getByRole('button', { name: 'Todos 2' }));
    fireEvent.change(screen.getByLabelText('Filtrar projetos'), { target: { value: 'VAR' } });
    expect(names()).toEqual(['varzeapro']);
  });

  it('opens on click and offers actions on right click', () => {
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('project-card')[1]);
    expect(openProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'devhub' }));
    fireEvent.contextMenu(screen.getAllByTestId('project-card')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Desafixar' }));
    expect(api.patchProject).toHaveBeenCalledWith('C:\\Code\\varzeapro', { pinned: false });
    fireEvent.contextMenu(screen.getAllByTestId('project-card')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remover da lista' }));
    expect(api.removeExtra).toHaveBeenCalledWith('C:\\Code\\varzeapro');
  });

  it('adds a folder by path', () => {
    vi.spyOn(window, 'prompt').mockReturnValue('  C:\\Outro  ');
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar pasta' }));
    expect(api.addExtra).toHaveBeenCalledWith('C:\\Outro');
  });
});
