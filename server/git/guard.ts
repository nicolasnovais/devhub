import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PushGuard } from '../../shared/types.ts';

export const hasDeploySignal = (path: string, linked: boolean): boolean =>
  linked || existsSync(join(path, 'vercel.json')) || existsSync(join(path, '.vercel'));

/** Fails closed: the remote default is always production, and with it unknown every target is. */
export function classifyPush(i: { projectName: string; target: string; deploySignal: boolean; linkBranch: string | null; remoteDefault: string | null }): PushGuard {
  const productionBranch = i.remoteDefault === null ? i.target : i.linkBranch || i.remoteDefault;
  const production = i.target === productionBranch || i.target === i.remoteDefault;
  return { level: !i.deploySignal ? 'normal' : production ? 'production' : 'preview', projectName: i.projectName, productionBranch };
}

export const confirmed = (g: PushGuard, confirmName: string | undefined): boolean =>
  g.level !== 'production' || confirmName === g.projectName;
