import type { Settings } from '../shared/types.ts';
import type { ProjectRegistry } from './projects/registry.ts';

export type OpenTarget = 'vscode' | 'explorer';

/** Long-lived E2 services, built in index.ts and handed to buildApp. Routes read them from app.devhub.services. */
export type Services = {
  projects: ProjectRegistry;
  settings: () => Settings;
  openExternal: (target: OpenTarget, path: string) => Promise<'ok' | 'not_found'>;
  /** Called after PUT /api/settings stores a change. */
  onSettings: (s: Settings) => void;
};
