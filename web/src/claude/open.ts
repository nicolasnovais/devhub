import { openApp } from '../shell/transitions.ts';
import { useClaude } from './store.ts';

/** Opens the console on a new chat of the project. */
export async function openClaude(projectPath: string): Promise<void> {
  openApp('claude');
  await useClaude.getState().create(projectPath);
}
