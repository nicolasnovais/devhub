import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenTarget } from '../services.ts';

export function vscodeExe(env: Record<string, string | undefined> = process.env, exists: (p: string) => boolean = existsSync): string | null {
  const candidates = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe') : null,
    env.ProgramFiles ? join(env.ProgramFiles, 'Microsoft VS Code', 'Code.exe') : null,
  ].filter((p): p is string => p !== null);
  return candidates.find((p) => exists(p)) ?? null;
}

export type Launch = (file: string, args: string[], o?: { verbatim?: boolean }) => void;

export const launchDetached: Launch = (file, args, o) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: o?.verbatim ?? false });
  child.on('error', () => {});
  child.unref();
};

export function createOpener(launch: Launch = launchDetached, findCode: () => string | null = vscodeExe) {
  return async (target: OpenTarget, path: string, o: { select?: boolean } = {}): Promise<'ok' | 'not_found'> => {
    if (target === 'explorer') {
      // Windows paths cannot contain a double quote, so wrapping the validated path in quotes is safe.
      if (o.select) launch('explorer.exe', [`/select,"${path}"`], { verbatim: true });
      else launch('explorer.exe', [path]);
      return 'ok';
    }
    const exe = findCode();
    if (!exe) return 'not_found';
    launch(exe, [path]);
    return 'ok';
  };
}
