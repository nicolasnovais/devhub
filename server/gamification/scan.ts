import { createHash } from 'node:crypto';
import { skillsOf, type SkillId } from '../../shared/gamification.ts';
import { git, GitError } from '../git/run.ts';

export type ScannedCommit = { key: string; subject: string; at: number; skills: SkillId[] };

export const commitKey = (email: string, seconds: number, subject: string): string =>
  `commit:${createHash('sha256').update(`${email.toLowerCase()}\0${seconds}\0${subject}`).digest('hex')}`;

/** Short pt-BR text for the Perfil. The git output itself stays in the server log. */
export function scanMessage(e: unknown): string {
  if (e instanceof GitError) {
    if (e.kind === 'timeout' || e.kind === 'not_found' || e.kind === 'locked') return e.message;
    if (/dubious ownership|safe\.directory/.test(e.output)) return 'O git recusou esta pasta porque ela pertence a outro usuário do Windows.';
  }
  return 'Não foi possível ler o histórico deste projeto.';
}

/** The one message of a repository with no commit at all. */
const noHistory = (e: unknown) => e instanceof GitError && /bad revision 'HEAD'/.test(e.output);

async function ownEmail(path: string): Promise<string | null> {
  try {
    return (await git(path, ['--no-optional-locks', 'config', 'user.email'], { timeoutMs: 5_000 })).trim().toLowerCase() || null;
  } catch (e) {
    // Exit 1 with no message means the key is not set. A timeout or a missing git is a real failure.
    if (e instanceof GitError && e.kind === 'failed' && !e.output.trim()) return null;
    throw e;
  }
}

/** Read-only. Commits by recognised authors with a commit date since `since`, oldest first. */
export async function readCommits(path: string, since: number, extra: string[]): Promise<ScannedCommit[]> {
  const own = await ownEmail(path);
  const emails = new Set(extra.map((e) => e.trim().toLowerCase()));
  if (own) emails.add(own);
  if (!emails.size) return [];
  let out: string;
  try {
    out = await git(path, ['--no-optional-locks', 'log', 'HEAD', '--branches', '--tags', '--remotes', '--no-merges', `--since=${new Date(since).toISOString()}`, '--name-only', '--format=%x1e%ae%x1f%at%x1f%s%x1f', '--'], { timeoutMs: 30_000 });
  } catch (e) {
    if (noHistory(e)) return [];
    throw e;
  }
  const list: ScannedCommit[] = [];
  for (const row of out.split('\x1e')) {
    const [email, at, subject, files] = row.trim().split('\x1f');
    if (!email || !at || !emails.has(email.toLowerCase())) continue;
    list.push({ key: commitKey(email, Number(at), subject ?? ''), subject: subject ?? '', at: Number(at) * 1000, skills: skillsOf((files ?? '').split('\n').map((f) => f.trim()).filter(Boolean)) });
  }
  return list.sort((a, b) => a.at - b.at);
}
