// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/projects/open.ts', () => ({ openProject: vi.fn() }));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ runScript: vi.fn(), newTerminalTab: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', () => ({ api: { putSettings: vi.fn(async (p: object) => p) } }));

import type { Project } from '../../../shared/types.ts';
import { useActions } from '../../../web/src/actions/registry.ts';
import { activeProject, useProjectActions } from '../../../web/src/projects/actions.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { newTerminalTab, runScript } from '../../../web/src/terminal/actions.ts';
import { useWorkspaces } from '../../../web/src/workspaces/store.ts';

const proj = (name: string, p: Partial<Project> = {}) => ({ path: `C:\\${name}`, name, stack: 'node', scripts: {}, hidden: false, missing: false, workspaceId: null, ...p }) as Project;

beforeEach(() => {
  useActions.setState({ actions: [] });
  useProjects.getState().set({ roots: [], projects: [proj('vp', { scripts: { dev: 'next dev' }, workspaceId: 'ws-vp' }), proj('old', { hidden: true })] });
  useWorkspaces.setState({ activeId: 'ws-vp' });
});

describe('useProjectActions', () => {
  it('registers project, script, terminal and keep-awake actions', async () => {
    renderHook(() => useProjectActions());
    const titles = useActions.getState().actions.map((a) => a.title);
    expect(titles).toEqual(['Abrir projeto vp', 'Rodar dev de vp', 'Novo terminal aqui', 'Manter ligado: automático', 'Manter ligado: ligado', 'Manter ligado: desligado']);
    await useActions.getState().actions.find((a) => a.id === 'script:C:\\vp:dev')!.run();
    expect(runScript).toHaveBeenCalledWith(expect.objectContaining({ name: 'vp' }), 'dev');
    await useActions.getState().actions.find((a) => a.id === 'term:new')!.run();
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: 'C:\\vp', projectPath: 'C:\\vp' });
  });

  it('finds the project of the active workspace', () => {
    expect(activeProject()?.name).toBe('vp');
    useWorkspaces.setState({ activeId: 'geral' });
    expect(activeProject()).toBeNull();
  });
});
