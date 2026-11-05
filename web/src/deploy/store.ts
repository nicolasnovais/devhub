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
  projects: VercelProject[];
  suggested: string | null;
  clear(): void;
  load(path: string): Promise<void>;
  updated(path: string): void;
  reloadMigrations(): Promise<void>;
};

const failed = (e: Error): DeploymentsInfo => ({ deployments: [], fetchedAt: null, error: e.message });
const blank = { path: null, token: null, link: null, info: null, migrations: null, projects: [], suggested: null };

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
        const info = await api.deployments(path).catch(failed);
        if (get().path === path) set({ info });
      }
      return;
    }
    if (link?.vercelProjectId) {
      const info = await api.deployments(path).catch(failed);
      if (get().path === path) set({ info });
    } else {
      const r = await api.deployProjects(path).catch(() => null);
      if (r && get().path === path) set({ projects: r.projects, suggested: r.suggested });
    }
  },
  updated(path) {
    if (samePath(get().path, path)) void api.deployments(path).then((info) => { if (samePath(get().path, path)) set({ info }); }, () => {});
  },
  async reloadMigrations() {
    const path = get().path;
    if (!path) return;
    const migrations = await api.migrations(path).catch(() => null);
    if (get().path === path) set({ migrations });
  },
}));
