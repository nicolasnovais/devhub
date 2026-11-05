// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { missions: vi.fn(async () => []), patchProject: vi.fn(async () => ({})), openExternal: vi.fn(async () => {}), removeExtra: vi.fn(async () => {}), createNotification: vi.fn() } }));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ runScript: vi.fn(async () => {}), newTerminalTab: vi.fn(async () => {}) }));
vi.mock('../../../web/src/files/open.ts', () => ({ openFolder: vi.fn() }));

import type { Project } from '../../../shared/types.ts';
import { ProjectPanelApp } from '../../../web/src/apps/ProjectPanel.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { openFolder } from '../../../web/src/files/open.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';
import { newTerminalTab, runScript } from '../../../web/src/terminal/actions.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const vp: Project = {
  path: 'C:\\Code\\varzeapro', name: 'varzeapro', stack: 'nextjs', tags: ['TypeScript'], hasGit: true, isProject: true, scripts: { dev: 'next dev', build: 'next build' },
  readme: 'Gestão de times de várzea.', hidden: false, pinned: false, extra: false, missing: false, workspaceId: 'w',
  git: { branch: 'main', upstream: true, ahead: 3, behind: 0, changed: 2, untracked: 0, lastCommit: Date.now() }, gitError: null,
};
let winId: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  winId = useWm.getState().open('projectPanel', { props: { path: 'c:\\code\\VARZEAPRO' } });
  useProjects.getState().set({ roots: [], projects: [vp] });
  usePty.setState({ sessions: [{ id: 's', projectPath: vp.path, cwd: vp.path, shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: true, clients: 1, createdAt: 0 }] });
  useTelemetry.setState({ procs: { available: true, sessions: { s: { projectPath: vp.path, cpu: 4, ram: 1, procs: [{ pid: 1, name: 'node.exe', cpu: 4, ram: 1, ports: [3000] }] } } } });
});
afterEach(cleanup);

describe('ProjectPanelApp', () => {
  it('opens the project in Arquivos', () => {
    render(<ProjectPanelApp winId={winId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivos' }));
    expect(openFolder).toHaveBeenCalledWith(vp.path, { root: vp.path });
  });

  it('shows the overview, git, scripts, ports and README', () => {
    render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByRole('heading', { name: 'varzeapro' })).toBeTruthy();
    expect(screen.getByText('Next.js')).toBeTruthy();
    expect(screen.getByText('↑3')).toBeTruthy();
    expect(screen.getByText('●2')).toBeTruthy();
    const dev = screen.getAllByTestId('script').find((b) => b.getAttribute('data-script') === 'dev')!;
    expect(dev.textContent).toContain('rodando ●');
    expect(screen.getByRole('link', { name: 'abrir ↗' }).getAttribute('href')).toBe('http://localhost:3000');
    expect(screen.getByText('Gestão de times de várzea.')).toBeTruthy();
  });

  it('runs scripts and opens things', () => {
    render(<ProjectPanelApp winId={winId} />);
    fireEvent.click(screen.getAllByTestId('script').find((b) => b.getAttribute('data-script') === 'build')!);
    expect(runScript).toHaveBeenCalledWith(vp, 'build');
    fireEvent.click(screen.getByRole('button', { name: 'VSCode' }));
    expect(api.openExternal).toHaveBeenCalledWith(vp.path, 'vscode');
    fireEvent.click(screen.getByRole('button', { name: 'Pasta' }));
    expect(api.openExternal).toHaveBeenCalledWith(vp.path, 'explorer');
    fireEvent.click(screen.getByRole('button', { name: '+ Terminal' }));
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: vp.path, projectPath: vp.path });
    fireEvent.click(screen.getByRole('button', { name: 'Fixar' }));
    expect(api.patchProject).toHaveBeenCalledWith(vp.path, { pinned: true });
  });

  it('explains a missing project and a missing folder', () => {
    useProjects.getState().set({ roots: [], projects: [] });
    const { unmount } = render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByText('Projeto não encontrado')).toBeTruthy();
    unmount();
    useProjects.getState().set({ roots: [], projects: [{ ...vp, missing: true, extra: true }] });
    render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByText('Pasta não encontrada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remover projeto' }));
    expect(api.removeExtra).toHaveBeenCalledWith(vp.path);
  });
});
