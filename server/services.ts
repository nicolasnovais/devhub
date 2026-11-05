import type { Settings } from '../shared/types.ts';
import type { FilesService } from './files/service.ts';
import type { Trash } from './files/trash.ts';
import type { GitService } from './git/service.ts';
import type { GitMarksReader } from './projects/git.ts';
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

export type FilesServices = {
  service: FilesService;
  trash: Trash;
  marks: GitMarksReader;
  /** Path of the ripgrep binary, or null with `rgError` explaining why. */
  rg: string | null;
  rgError: string | null;
};

export type OpenTarget = 'vscode' | 'explorer';

/** Long-lived E2 services, built in index.ts and handed to buildApp. Routes read them from app.devhub.services. */
export type Services = {
  projects: ProjectRegistry;
  settings: () => Settings;
  openExternal: (target: OpenTarget, path: string, o?: { select?: boolean }) => Promise<'ok' | 'not_found'>;
  /** Called after PUT /api/settings stores a change. */
  onSettings: (s: Settings) => void;
  pty?: PtyServices;
  history?: History;
  files?: FilesServices;
  git?: GitService;
};
