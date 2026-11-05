import { useEffect } from 'react';
import type { KeepAwakeMode, Project } from '../../../shared/types.ts';
import { useActions, type Action } from '../actions/registry.ts';
import { openGit } from '../git/open.ts';
import { useSettings } from '../settings/store.ts';
import { newTerminalTab, runScript } from '../terminal/actions.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { openProject } from './open.ts';
import { useProjects } from './store.ts';

export const KEEP_LABEL: Record<KeepAwakeMode, string> = { auto: 'automático', on: 'ligado', off: 'desligado' };

export function activeProject(): Project | null {
  const id = useWorkspaces.getState().activeId;
  return useProjects.getState().projects.find((p) => p.workspaceId !== null && p.workspaceId === id) ?? null;
}

export function useProjectActions(): void {
  const projects = useProjects((s) => s.projects);
  useEffect(() => {
    const visible = projects.filter((p) => !p.hidden && !p.missing);
    const actions: Action[] = [
      ...visible.map((p) => ({ id: `proj:${p.path}`, title: `Abrir projeto ${p.name}`, group: 'projeto', keywords: p.stack, run: () => openProject(p) })),
      ...visible.flatMap((p) =>
        Object.keys(p.scripts).map((s) => ({ id: `script:${p.path}:${s}`, title: `Rodar ${s} de ${p.name}`, group: 'script', keywords: p.scripts[s], run: () => runScript(p, s) })),
      ),
      ...visible.filter((p) => p.hasGit).map((p) => ({ id: `git:${p.path}`, title: `Git: ${p.name}`, group: 'git', keywords: 'commit push deploy branch', run: () => openGit(p.path) })),
      {
        id: 'term:new', title: 'Novo terminal aqui', group: 'terminal', keywords: 'shell powershell bash',
        run: () => {
          const here = activeProject();
          return newTerminalTab({ cwd: here?.path, projectPath: here?.path });
        },
      },
      ...(['auto', 'on', 'off'] as const).map((m) => ({
        id: `keepawake:${m}`, title: `Manter ligado: ${KEEP_LABEL[m]}`, group: 'energia', keywords: 'desligar inatividade energia',
        run: () => useSettings.getState().update({ keepAwake: m }),
      })),
    ];
    return useActions.getState().register(actions);
  }, [projects]);
}
