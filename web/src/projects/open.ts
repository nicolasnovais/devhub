import type { Project } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { switchWorkspace } from '../shell/transitions.ts';
import { useWm } from '../wm/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';

/** Opens the project's own workspace, creating it with the default layout the first time. */
export async function openProject(p: Project): Promise<void> {
  const ws = useWorkspaces.getState();
  if (p.workspaceId && ws.list.some((w) => w.id === p.workspaceId)) {
    await switchWorkspace(p.workspaceId);
    return;
  }
  const created = await ws.create(p.name.slice(0, 40));
  await api.setProjectWorkspace(p.path, created.id);
  await switchWorkspace(created.id);
  if (useWorkspaces.getState().activeId !== created.id) return; // another switch won the race
  const wm = useWm.getState();
  const panel = wm.open('projectPanel', { props: { path: p.path } });
  wm.snapTo(panel, 'left');
  const term = wm.open('terminal', { singleton: true, props: { cwd: p.path, projectPath: p.path, tabs: [], active: null } });
  wm.snapTo(term, 'right');
  const files = wm.open('arquivos', { singleton: true, size: { w: 0.62, h: 0.78 }, props: { root: p.path, cwd: p.path, expanded: [p.path], tabs: [], active: null } });
  wm.minimize(files);
}
