import type { Settings } from '../shared/types.ts';
import type { ProjectRegistry } from './projects/registry.ts';
import type { PtyManager } from './pty/sessions.ts';
import type { ShellSpec } from './pty/shells.ts';
import type { History } from './telemetry/history.ts';

export type PtyServices = {
  /** Null when node-pty failed to load; routes answer 503 with `error`. */
  manager: PtyManager | null;
  error: string | null;
  shells: ShellSpec[];
};

export type OpenTarget = 'vscode' | 'explorer';

/** Long-lived E2 services, built in index.ts and handed to buildApp. Routes read them from app.devhub.services. */
export type Services = {
  projects: ProjectRegistry;
  settings: () => Settings;
  openExternal: (target: OpenTarget, path: string) => Promise<'ok' | 'not_found'>;
  /** Called after PUT /api/settings stores a change. */
  onSettings: (s: Settings) => void;
  pty?: PtyServices;
  history?: History;
};
