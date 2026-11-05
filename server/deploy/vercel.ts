import type { Deployment, DeployState, VercelProject } from '../../shared/types.ts';
import { redact } from './secrets.ts';

const API = 'https://api.vercel.com';

export class VercelError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type VercelClient = {
  user(): Promise<string>;
  projects(): Promise<VercelProject[]>;
  deployments(projectId: string, teamId: string | null): Promise<Deployment[]>;
  log(id: string, teamId: string | null): Promise<string>;
};

export function repoFromOrigin(url: string): string | null {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(\.git)?\s*$/i.exec(url);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

type RawProject = { id: string; name: string; link?: { org?: string; repo?: string; productionBranch?: string } };
type RawDeployment = { uid: string; url: string; state?: string; readyState?: string; target?: string | null; created?: number; createdAt?: number; ready?: number; meta?: Record<string, string> };

export function createVercel(o: { token: string; fetch?: typeof fetch }): VercelClient {
  const f = o.fetch ?? fetch;
  const call = async <T>(path: string, query: Record<string, string | null> = {}): Promise<T> => {
    const u = new URL(path, API);
    for (const [k, v] of Object.entries(query)) if (v) u.searchParams.set(k, v);
    const res = await f(u.toString(), { headers: { authorization: `Bearer ${o.token}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new VercelError(res.status, redact(body?.error?.message ?? `Vercel respondeu ${res.status}`, o.token));
    }
    return (await res.json()) as T;
  };
  const list = async (teamId: string | null): Promise<VercelProject[]> => {
    const { projects } = await call<{ projects: RawProject[] }>('/v9/projects', { limit: '100', teamId });
    return projects.map((p) => ({
      id: p.id, name: p.name, teamId,
      repo: p.link?.org && p.link.repo ? `${p.link.org}/${p.link.repo}` : null,
      productionBranch: p.link?.productionBranch ?? null,
    }));
  };
  return {
    user: async () => (await call<{ user: { username: string } }>('/v2/user')).user.username,
    async projects() {
      // A scope the token cannot read must not hide the others, the teams list included.
      const teams = await call<{ teams?: { id: string }[] }>('/v2/teams').then((r) => r.teams ?? [], () => []);
      const scopes = await Promise.allSettled([null, ...teams.map((t) => t.id)].map(list));
      const read = scopes.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      if (!read.length) throw (scopes[0] as PromiseRejectedResult).reason;
      const seen = new Set<string>();
      return read.flat().filter((p) => !seen.has(p.id) && seen.add(p.id));
    },
    async deployments(projectId, teamId) {
      const { deployments } = await call<{ deployments: RawDeployment[] }>('/v6/deployments', { projectId, teamId, limit: '20' });
      return deployments.map((d) => ({
        id: d.uid,
        url: `https://${d.url}`,
        state: (d.state ?? d.readyState ?? 'QUEUED') as DeployState,
        production: d.target === 'production',
        branch: d.meta?.githubCommitRef ?? null,
        sha: d.meta?.githubCommitSha ?? null,
        message: d.meta?.githubCommitMessage ?? null,
        createdAt: d.created ?? d.createdAt ?? 0,
        readyAt: d.ready ?? null,
      }));
    },
    async log(id, teamId) {
      const ev = await call<{ text?: string; payload?: { text?: string } }[]>(`/v3/deployments/${encodeURIComponent(id)}/events`, { teamId, limit: '-1' });
      return ev.map((e) => e.text ?? e.payload?.text).filter((t): t is string => t !== undefined).join('\n');
    },
  };
}
