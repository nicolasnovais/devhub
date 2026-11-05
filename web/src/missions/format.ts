import type { Mission, MissionColumn, MissionDifficulty, MissionPriority, Project } from '../../../shared/types.ts';
import { samePath } from '../projects/store.ts';

export const COLUMNS: [MissionColumn, string][] = [['backlog', 'Backlog'], ['todo', 'A fazer'], ['doing', 'Em curso'], ['done', 'Feito']];
export const PRIORITIES: [MissionPriority, string][] = [['low', 'Baixa'], ['medium', 'Média'], ['high', 'Alta'], ['critical', 'Crítica']];
export const DIFFICULTIES: [MissionDifficulty, string][] = [['easy', 'Fácil'], ['medium', 'Média'], ['hard', 'Difícil'], ['boss', 'Chefe']];
export const label = <T extends string>(list: [T, string][], id: T): string => list.find(([k]) => k === id)?.[1] ?? id;

export type MissionFilter = { project: string | null; priority: MissionPriority | null; query: string };

export function visibleMissions(list: Mission[], f: MissionFilter): Mission[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((m) => (!f.project || samePath(m.projectPath, f.project))
    && (!f.priority || m.priority === f.priority)
    && (!q || m.title.toLowerCase().includes(q) || `m-${m.id}`.includes(q)));
}

/** `today` is local YYYY-MM-DD. A mission in Feito is never late. */
export const isOverdue = (m: Mission, today: string): boolean => !!m.dueDate && m.column !== 'done' && m.dueDate < today;
export const todayLocal = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Hidden, missing and unknown projects count as unavailable. */
export const availableProject = (path: string | null, projects: Project[]): Project | null =>
  projects.find((p) => samePath(p.path, path) && !p.missing && !p.hidden) ?? null;

export const projectOf = (m: Mission, projects: Project[]): Project | null => availableProject(m.projectPath, projects);

export const projectLabel = (m: Mission, projects: Project[]): string | null =>
  !m.projectPath ? null : projectOf(m, projects)?.name ?? folderName(m.projectPath);
