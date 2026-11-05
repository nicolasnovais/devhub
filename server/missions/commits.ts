import type { GitCommit } from '../../shared/types.ts';
import { LOG_FORMAT, parseLog } from '../git/parse.ts';
import { git, GitError } from '../git/run.ts';

export const missionGrep = (id: number): string => `(^|[^[:alnum:]-])M-${id}([^[:alnum:]]|$)`;

/** Read-only: no write lock, and --no-optional-locks keeps git from touching the index. */
export async function missionCommits(path: string, id: number): Promise<GitCommit[]> {
  try {
    return parseLog(await git(path, ['--no-optional-locks', 'log', '--branches', '--tags', '--remotes', '-E', '-i', `--grep=${missionGrep(id)}`, `--format=${LOG_FORMAT}`, '-n', '50'], { timeoutMs: 15_000 }));
  } catch (e) {
    if (e instanceof GitError && /does not have any commits/.test(e.output)) return [];
    throw e;
  }
}
