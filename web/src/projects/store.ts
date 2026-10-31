import { create } from 'zustand';
import type { Project, ProjectsState } from '../../../shared/types.ts';

/** Windows paths compare without case. */
export const samePath = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

type ProjectsStore = ProjectsState & { loaded: boolean; set(s: ProjectsState): void };

export const useProjects = create<ProjectsStore>((set) => ({
  roots: [],
  projects: [],
  loaded: false,
  set: (s) => set({ roots: s.roots, projects: s.projects, loaded: true }),
}));

export const projectByPath = (path: string | null | undefined): Project | undefined =>
  useProjects.getState().projects.find((p) => samePath(p.path, path));
