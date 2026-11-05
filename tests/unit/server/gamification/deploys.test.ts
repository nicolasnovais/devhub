import { describe, expect, it } from 'vitest';
import { deploymentsOf } from '../../../../server/gamification/deploys.ts';
import type { Deployment, DeployLink } from '../../../../shared/types.ts';

const link = (projectPath: string) => ({ projectPath }) as DeployLink;
const d = { id: 'd1' } as Deployment;

describe('deploymentsOf', () => {
  it('maps every link to its known deployments', () => {
    const poller = { info: (p: string) => ({ deployments: p === 'C:/a' ? [d, { id: 'd2' } as Deployment] : [], fetchedAt: null, error: null }) };
    expect(deploymentsOf([link('C:/a'), link('C:/b')], poller).map((x) => [x.path, x.deployment.id])).toEqual([['C:/a', 'd1'], ['C:/a', 'd2']]);
  });
  it('gives [] when the deploy module has no poller', () => {
    expect(deploymentsOf([link('C:/a')], undefined)).toEqual([]);
  });
});
