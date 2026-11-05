import { pathKey } from '../paths.ts';

export type RepoLock = { run<T>(path: string, fn: () => Promise<T>): Promise<T> };

export function createRepoLock(): RepoLock {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run(path, fn) {
      const key = pathKey(path);
      const next = (tails.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
      const tail = next.catch(() => {}).finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      tails.set(key, tail);
      return next;
    },
  };
}
