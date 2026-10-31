import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Settings } from '../../shared/types.ts';

export const defaultRoots = (): string[] => [join(homedir(), 'Desktop', 'Codigos')];
export const effectiveRoots = (s: Settings): string[] => (s.projectRoots.length > 0 ? s.projectRoots : defaultRoots());
