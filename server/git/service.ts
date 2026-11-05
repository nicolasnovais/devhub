import type { Bus } from '../bus.ts';
import { createRepoLock, type RepoLock } from './lock.ts';

export type PushLink = { productionBranch: string | null; vercelProjectId: string | null } | null;
export type GitService = {
  lock: RepoLock;
  write<T>(path: string, fn: () => Promise<T>): Promise<T>;
  progress(path: string, op: 'push' | 'pull' | 'fetch'): (line: string) => void;
  link(path: string): PushLink;
};

export function createGitService(d: { bus: Bus; link(path: string): PushLink; onChanged(path: string): void }): GitService {
  const lock = createRepoLock();
  return {
    lock,
    link: d.link,
    write: (path, fn) => lock.run(path, async () => {
      try {
        return await fn();
      } finally {
        d.onChanged(path);
      }
    }),
    progress: (path, op) => (line) => d.bus.emit({ type: 'git:progress', data: { path, op, line } }),
  };
}
