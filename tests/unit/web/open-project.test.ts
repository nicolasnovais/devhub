// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createWorkspace: vi.fn(async (name: string) => ({ id: 'new-ws', name, position: 1 })), setProjectWorkspace: vi.fn(async () => {}) },
}));
vi.mock('../../../web/src/shell/transitions.ts', async () => {
  const { useWorkspaces } = await import('../../../web/src/workspaces/store.ts');
  const { resetWm } = await import('../../../web/src/wm/store.ts');
  return { switchWorkspace: vi.fn(async (id: string) => { resetWm(); useWorkspaces.setState({ activeId: id }); }), openApp: vi.fn() };
});

import type { Project } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { openProject } from '../../../web/src/projects/open.ts';
import { switchWorkspace } from '../../../web/src/shell/transitions.ts';
import { useWm } from '../../../web/src/wm/store.ts';
import { useWorkspaces } from '../../../web/src/workspaces/store.ts';

const p = { path: 'C:\\Code\\vp', name: 'varzeapro', workspaceId: null } as Project;

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaces.setState({ list: [{ id: 'geral', name: 'Geral', position: 0 }], activeId: 'geral' });
});

describe('openProject', () => {
  it('creates a workspace with the panel on the left and a terminal on the right', async () => {
    await openProject(p);
    expect(api.createWorkspace).toHaveBeenCalledWith('varzeapro');
    expect(api.setProjectWorkspace).toHaveBeenCalledWith('C:\\Code\\vp', 'new-ws');
    expect(switchWorkspace).toHaveBeenCalledWith('new-ws');
    const wins = Object.values(useWm.getState().wins);
    expect(wins.map((w) => [w.appId, w.snap])).toEqual([['projectPanel', 'left'], ['terminal', 'right'], ['arquivos', null]]);
    expect(wins[2]).toMatchObject({ state: 'minimized' });
    expect(wins[2].props.root).toBe('C:\\Code\\vp');
    expect(wins[0].props).toEqual({ path: 'C:\\Code\\vp' });
    expect(wins[1].props).toEqual({ cwd: 'C:\\Code\\vp', projectPath: 'C:\\Code\\vp', tabs: [], active: null });
  });

  it('switches to the linked workspace when it still exists', async () => {
    useWorkspaces.setState({ list: [{ id: 'geral', name: 'Geral', position: 0 }, { id: 'vp-ws', name: 'vp', position: 1 }] });
    await openProject({ ...p, workspaceId: 'vp-ws' });
    expect(api.createWorkspace).not.toHaveBeenCalled();
    expect(switchWorkspace).toHaveBeenCalledWith('vp-ws');
  });
});
