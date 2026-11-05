import { describe, expect, it, vi } from 'vitest';
import type { Deployment, DeployLink } from '../../../../shared/types.ts';
import { createPoller } from '../../../../server/deploy/poller.ts';
import { VercelError } from '../../../../server/deploy/vercel.ts';

const link: DeployLink = { projectPath: 'C:\\p', vercelProjectId: 'prj', vercelProjectName: 'p', vercelTeamId: null, productionBranch: 'main', supabaseRef: null };
const dep = (id: string, state: Deployment['state'], production = true): Deployment => ({ id, url: 'u', state, production, branch: 'main', sha: 'abcdef1', message: 'm', createdAt: 1, readyAt: null });

function setup(results: (Deployment[] | Error)[]) {
  const deployments = vi.fn(async () => {
    const r = results.shift()!;
    if (r instanceof Error) throw r;
    return r;
  });
  const notify = vi.fn();
  const emit = vi.fn();
  const p = createPoller({ links: () => [link], client: async () => ({ deployments }) as never, projectName: () => 'p', notify, emit });
  return { p, notify, emit, deployments };
}

describe('poller', () => {
  it('stays silent on the first read, then notifies once per finished production deploy', async () => {
    const { p, notify } = setup([[dep('old', 'ERROR')], [dep('a', 'BUILDING')], [dep('a', 'ERROR')], [dep('a', 'ERROR')]]);
    await p.tick();
    expect(notify).not.toHaveBeenCalled();
    await p.tick();
    await p.tick();
    await p.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('error');
  });

  it('notifies info for a ready production deploy and nothing for a preview', async () => {
    const { p, notify } = setup([[], [dep('a', 'READY'), dep('b', 'ERROR', false)]]);
    await p.tick();
    await p.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('info');
  });

  it('polls faster while a deploy runs and emits on change only', async () => {
    const { p, emit } = setup([[dep('a', 'BUILDING')], [dep('a', 'BUILDING')], [dep('a', 'READY')]]);
    expect(await p.tick()).toBe(10_000);
    expect(emit).toHaveBeenCalledTimes(1);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(await p.tick()).toBe(60_000);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('keeps the last read and doubles the delay up to 10 minutes on failure', async () => {
    const { p } = setup([[dep('a', 'READY')], new Error('down'), new Error('down'), new Error('down'), new Error('down'), new Error('down'), new Error('down')]);
    await p.tick();
    expect(await p.tick()).toBe(120_000);
    expect(await p.tick()).toBe(240_000);
    await p.tick();
    await p.tick();
    expect(await p.tick()).toBe(600_000);
    expect(p.info('C:\\p')).toMatchObject({ deployments: [{ id: 'a' }], error: 'down' });
  });

  it('emits when a read starts failing, when the error changes and on recovery', async () => {
    const { p, emit } = setup([[dep('a', 'READY')], new Error('down'), new Error('down'), new Error('still down'), [dep('a', 'READY')], [dep('a', 'READY')]]);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(1);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(2);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(2);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(3);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(4);
    expect(p.info('C:\\p').error).toBeNull();
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(4);
  });

  it('forgets a project, so the history of a new link stays silent', async () => {
    const { p, notify } = setup([[dep('a', 'READY')], [dep('other', 'ERROR')], [dep('other', 'ERROR'), dep('b', 'READY')]]);
    await p.tick();
    p.forget('C:\\p');
    expect(p.info('C:\\p')).toEqual({ deployments: [], fetchedAt: null, error: null });
    await p.tick();
    expect(notify).not.toHaveBeenCalled();
    await p.tick();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('stops on an invalid token with one warning, until reset', async () => {
    const { p, notify, deployments } = setup([new VercelError(403, 'no'), [dep('a', 'READY')]]);
    await p.tick();
    await p.tick();
    expect(deployments).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('warn');
    p.reset();
    await p.tick();
    expect(deployments).toHaveBeenCalledTimes(2);
  });

  it('skips work without a token', async () => {
    const p = createPoller({ links: () => [link], client: async () => null, projectName: () => 'p', notify: vi.fn(), emit: vi.fn() });
    expect(await p.tick()).toBe(60_000);
    expect(p.info('C:\\p')).toEqual({ deployments: [], fetchedAt: null, error: null });
  });
});
