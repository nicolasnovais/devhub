import { watch as fsWatch } from 'node:fs';
import { join } from 'node:path';
import type { Project, ProjectsState, RootStatus } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { pathKey } from '../paths.ts';
import type { ProjectPref } from '../repo.ts';
import { gitMessage, type GitReader } from './git.ts';
import { scanRoots, type Scanned } from './scan.ts';

export type Watch = (path: string, onChange: (file: string | null) => void) => { close(): void };

export type RegistryDeps = {
  bus: Bus;
  git: GitReader;
  getRoots: () => string[];
  getPrefs: () => ProjectPref[];
  getLinks: () => Record<string, string>;
  scan?: typeof scanRoots;
  watch?: Watch;
  /** Delay before a rescan after a root folder changes. */
  debounceMs?: number;
  /** Delay that groups git results into one `projects` event. */
  emitDelayMs?: number;
};

export type ProjectRegistry = {
  state(): ProjectsState;
  get(path: string): Project | undefined;
  refresh(): Promise<ProjectsState>;
  remerge(): ProjectsState;
  allowedDirs(): string[];
  start(): Promise<void>;
  stop(): void;
};

const defaultWatch: Watch = (path, onChange) => {
  try {
    const w = fsWatch(path, (_event, file) => onChange(file ? String(file) : null));
    w.on('error', () => w.close());
    return w;
  } catch {
    return { close() {} };
  }
};

export function mergeProjects(scanned: Scanned[], prefs: ProjectPref[], links: Record<string, string>, git: GitReader, gitErrors: Map<string, string>): Project[] {
  const byKey = new Map(prefs.map((p) => [p.key, p]));
  return scanned
    .map((s): Project => {
      const key = pathKey(s.path);
      const pref = byKey.get(key);
      return {
        ...s,
        hidden: pref?.hidden ?? !s.isProject,
        pinned: pref?.pinned ?? false,
        workspaceId: links[key] ?? null,
        git: s.hasGit ? (git.cached(s.path) ?? null) : null,
        gitError: gitErrors.get(key) ?? null,
      };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export function createProjectRegistry(d: RegistryDeps): ProjectRegistry {
  const scan = d.scan ?? scanRoots;
  const watch = d.watch ?? defaultWatch;
  const debounceMs = d.debounceMs ?? 500;
  const emitDelayMs = d.emitDelayMs ?? 200;
  let scanned: Scanned[] = [];
  let roots: RootStatus[] = [];
  let current: ProjectsState = { roots: [], projects: [] };
  const gitErrors = new Map<string, string>();
  const gitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let watchers: { close(): void }[] = [];
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  let rescanTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const publish = (): ProjectsState => {
    current = { roots, projects: mergeProjects(scanned, d.getPrefs(), d.getLinks(), d.git, gitErrors) };
    d.bus.emit({ type: 'projects', data: current });
    return current;
  };
  const publishSoon = () => {
    if (emitTimer || stopped) return;
    emitTimer = setTimeout(() => {
      emitTimer = null;
      publish();
    }, emitDelayMs);
  };
  const readGit = (p: Scanned) =>
    d.git
      .read(p.path)
      .then(() => gitErrors.delete(pathKey(p.path)), (err: unknown) => gitErrors.set(pathKey(p.path), gitMessage(err)))
      .finally(publishSoon);
  const rereadGitSoon = (p: Scanned) => {
    const key = pathKey(p.path);
    clearTimeout(gitTimers.get(key));
    gitTimers.set(key, setTimeout(() => {
      gitTimers.delete(key);
      d.git.invalidate(p.path);
      void readGit(p);
    }, debounceMs));
  };
  const scheduleRescan = () => {
    if (rescanTimer || stopped) return;
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      reg.refresh().catch((err) => console.error('DEVHUB: falha ao reler os projetos', err));
    }, debounceMs);
  };
  const rewatch = () => {
    for (const w of watchers) w.close();
    watchers = [];
    if (stopped) return;
    for (const r of roots) if (r.ok) watchers.push(watch(r.path, scheduleRescan));
    for (const p of scanned) {
      if (!p.hasGit || p.missing) continue;
      watchers.push(watch(join(p.path, '.git'), (file) => {
        if (file === null || file === 'HEAD' || file === 'index') rereadGitSoon(p);
      }));
    }
  };

  const reg: ProjectRegistry = {
    state: () => current,
    get: (path) => {
      const key = pathKey(path);
      return current.projects.find((p) => pathKey(p.path) === key);
    },
    async refresh() {
      const extras = d.getPrefs().filter((p) => p.extra).map((p) => p.path);
      const r = await scan(d.getRoots(), extras);
      scanned = r.projects;
      roots = r.roots;
      const state = publish();
      rewatch();
      for (const p of scanned) if (p.hasGit && !p.missing) void readGit(p);
      return state;
    },
    remerge: publish,
    allowedDirs: () => [...roots.filter((r) => r.ok).map((r) => r.path), ...scanned.filter((p) => !p.missing).map((p) => p.path)],
    async start() {
      await reg.refresh();
    },
    stop() {
      stopped = true;
      if (emitTimer) clearTimeout(emitTimer);
      if (rescanTimer) clearTimeout(rescanTimer);
      for (const t of gitTimers.values()) clearTimeout(t);
      for (const w of watchers) w.close();
      watchers = [];
    },
  };
  return reg;
}
