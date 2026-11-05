import { create } from 'zustand';
import type { DeploymentsInfo, DeployLink, MigrationsInfo, TokenInfo, VercelProject } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { samePath } from '../projects/store.ts';

type DeployStore = {
  path: string | null;
  token: TokenInfo | null;
  link: DeployLink | null;
  info: DeploymentsInfo | null;
  migrations: MigrationsInfo | null;
  /** Null until a read of the Vercel projects ends. */
  projects: VercelProject[] | null;
  projectsError: string | null;
  suggested: string | null;
  /** The selector is open over an existing link. */
  relinking: boolean;
  clear(): void;
  load(path: string): Promise<void>;
  updated(path: string): void;
  reloadMigrations(): Promise<void>;
  loadProjects(): Promise<void>;
  relink(): Promise<void>;
};

/** A failed read keeps the last deployments, like the poller does. */
const failed = (last: DeploymentsInfo | null) => (e: Error): DeploymentsInfo => ({ deployments: last?.deployments ?? [], fetchedAt: last?.fetchedAt ?? null, error: e.message });
const blank = { path: null, token: null, link: null, info: null, migrations: null, projects: null, projectsError: null, suggested: null, relinking: false };

export const useDeploy = create<DeployStore>((set, get) => ({
  ...blank,
  clear: () => set(blank),
  async load(path) {
    set({ ...blank, path });
    const [token, link, migrations] = await Promise.all([api.deployToken().catch(() => null), api.deployLink(path).catch(() => null), api.migrations(path).catch(() => null)]);
    if (get().path !== path) return;
    set({ token, link, migrations });
    if (!token?.configured || token.error) {
      if (link?.vercelProjectId) {
        const info = await api.deployments(path).catch(failed(null));
        if (get().path === path) set({ info });
      }
      return;
    }
    if (link?.vercelProjectId) {
      const info = await api.deployments(path).catch(failed(null));
      if (get().path === path) set({ info });
    } else {
      await get().loadProjects();
    }
  },
  updated(path) {
    if (samePath(get().path, path)) void api.deployments(path).catch(failed(get().info)).then((info) => { if (samePath(get().path, path)) set({ info }); });
  },
  async reloadMigrations() {
    const path = get().path;
    if (!path) return;
    const migrations = await api.migrations(path).catch(() => null);
    if (get().path === path) set({ migrations });
  },
  async loadProjects() {
    const path = get().path;
    if (!path) return;
    try {
      const r = await api.deployProjects(path);
      if (get().path === path) set({ projects: r.projects, suggested: r.suggested, projectsError: null });
    } catch (e) {
      if (get().path === path) set({ projectsError: e instanceof Error ? e.message : String(e) });
    }
  },
  async relink() {
    set({ relinking: true, projects: null, projectsError: null });
    await get().loadProjects();
  },
}));
