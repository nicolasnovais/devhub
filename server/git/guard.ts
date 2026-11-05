import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PushGuard } from '../../shared/types.ts';

export const hasDeploySignal = (path: string, linked: boolean): boolean =>
  linked || existsSync(join(path, 'vercel.json')) || existsSync(join(path, '.vercel'));

export function classifyPush(i: { projectName: string; target: string; deploySignal: boolean; productionBranch: string }): PushGuard {
  const level = !i.deploySignal ? 'normal' : i.target === i.productionBranch ? 'production' : 'preview';
  return { level, projectName: i.projectName, productionBranch: i.productionBranch };
}

export const confirmed = (g: PushGuard, confirmName: string | undefined): boolean =>
  g.level !== 'production' || confirmName === g.projectName;
