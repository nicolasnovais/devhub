import type { Deployment, DeployLink } from '../../shared/types.ts';
import type { Poller } from '../deploy/poller.ts';

/** Every known deployment per linked project. Empty when the deploy module failed to start. */
export function deploymentsOf(links: DeployLink[], poller: Pick<Poller, 'info'> | undefined): { path: string; deployment: Deployment }[] {
  if (!poller) return [];
  return links.flatMap((l) => poller.info(l.projectPath).deployments.map((deployment) => ({ path: l.projectPath, deployment })));
}
