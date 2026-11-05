import { describe, expect, it, vi } from 'vitest';
import { createVercel, repoFromOrigin, VercelError } from '../../../../server/deploy/vercel.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const client = (routes: Record<string, unknown>) => {
  const f = vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const hit = routes[u.pathname];
    return hit === undefined ? json({ error: { message: 'nope' } }, 404) : json(hit);
  });
  return { f, c: createVercel({ token: 'SECRET', fetch: f as unknown as typeof fetch }) };
};

describe('vercel client', () => {
  it('sends the token only to api.vercel.com', async () => {
    const { c, f } = client({ '/v2/user': { user: { username: 'nico' } } });
    expect(await c.user()).toBe('nico');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).host).toBe('api.vercel.com');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer SECRET');
  });

  it('lists projects of the account and of each team', async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      if (u.pathname === '/v2/teams') return json({ teams: [{ id: 'team_1' }] });
      const id = u.searchParams.get('teamId');
      return json({ projects: id ? [{ id: 'p2', name: 'b', link: { org: 'o', repo: 'r', productionBranch: 'main' } }] : [{ id: 'p1', name: 'a' }] });
    });
    const c = createVercel({ token: 'T', fetch: f as unknown as typeof fetch });
    expect(await c.projects()).toEqual([
      { id: 'p1', name: 'a', teamId: null, repo: null, productionBranch: null },
      { id: 'p2', name: 'b', teamId: 'team_1', repo: 'o/r', productionBranch: 'main' },
    ]);
  });

  it('still lists account projects when the token cannot list teams', async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      if (u.pathname === '/v2/teams') return json({});
      return json({ projects: [{ id: 'p1', name: 'a' }] });
    });
    const c = createVercel({ token: 'T', fetch: f as unknown as typeof fetch });
    expect(await c.projects()).toEqual([{ id: 'p1', name: 'a', teamId: null, repo: null, productionBranch: null }]);
  });

  describe('project discovery across scopes', () => {
    const scoped = (fail: (scope: string | null) => boolean, teams: () => Response = () => json({ teams: [{ id: 'team_1' }, { id: 'team_2' }] })) => {
      const f = vi.fn(async (url: string | URL | Request) => {
        const u = new URL(String(url));
        if (u.pathname === '/v2/teams') return teams();
        const id = u.searchParams.get('teamId');
        return fail(id) ? json({ error: { message: `no ${id}` } }, 403) : json({ projects: [{ id: `p-${id}`, name: 'n' }] });
      });
      return createVercel({ token: 'T', fetch: f as unknown as typeof fetch });
    };

    it('keeps the projects of the scopes that answered', async () => {
      const list = await scoped((id) => id === 'team_1').projects();
      expect(list.map((p) => p.id)).toEqual(['p-null', 'p-team_2']);
    });

    it('fails only when every scope fails', async () => {
      await expect(scoped(() => true).projects()).rejects.toBeInstanceOf(VercelError);
    });

    it('lists the account when the teams call fails', async () => {
      const list = await scoped(() => false, () => json({ error: { message: 'x' } }, 403)).projects();
      expect(list.map((p) => p.id)).toEqual(['p-null']);
    });
  });

  it('maps deployments', async () => {
    const { c, f } = client({ '/v6/deployments': { deployments: [{ uid: 'd', url: 'x.vercel.app', state: 'READY', target: 'production', created: 5, ready: 9, meta: { githubCommitRef: 'main', githubCommitSha: 'abc', githubCommitMessage: 'm' } }] } });
    expect(await c.deployments('p', 'team_1')).toEqual([{ id: 'd', url: 'https://x.vercel.app', state: 'READY', production: true, branch: 'main', sha: 'abc', message: 'm', createdAt: 5, readyAt: 9 }]);
    const u = new URL(String(f.mock.calls[0][0]));
    expect(u.searchParams.get('projectId')).toBe('p');
    expect(u.searchParams.get('teamId')).toBe('team_1');
  });

  it('joins build log events from both payload shapes', async () => {
    const { c } = client({ '/v3/deployments/d/events': [{ text: 'a' }, { payload: { text: 'b' } }, { type: 'x' }] });
    expect(await c.log('d', null)).toBe('a\nb');
  });

  it('throws VercelError with the status and without the token', async () => {
    const f = vi.fn(async () => json({ error: { message: 'bad SECRET' } }, 403));
    const c = createVercel({ token: 'SECRET', fetch: f as unknown as typeof fetch });
    const e = await c.user().catch((x: unknown) => x as VercelError);
    expect(e).toBeInstanceOf(VercelError);
    expect((e as VercelError).status).toBe(403);
    expect((e as VercelError).message).not.toContain('SECRET');
  });
});

describe('repoFromOrigin', () => {
  it('reads https and ssh urls', () => {
    expect(repoFromOrigin('https://github.com/Nico/VP.git')).toBe('nico/vp');
    expect(repoFromOrigin('git@github.com:nico/vp.git\n')).toBe('nico/vp');
    expect(repoFromOrigin('C:\\x\\remote.git')).toBeNull();
  });
});
