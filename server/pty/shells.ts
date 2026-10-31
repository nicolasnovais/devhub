import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ShellId, ShellOption } from '../../shared/types.ts';

export type ShellSpec = { id: ShellId; label: string; file: string; args: string[] };

export function detectShells(env: Record<string, string | undefined> = process.env, exists: (p: string) => boolean = existsSync): ShellSpec[] {
  const sysRoot = env.SystemRoot ?? 'C:\\Windows';
  const pf = env.ProgramFiles ?? 'C:\\Program Files';
  const all: ShellSpec[] = [
    { id: 'pwsh', label: 'PowerShell 7', file: join(pf, 'PowerShell', '7', 'pwsh.exe'), args: ['-NoLogo'] },
    { id: 'powershell', label: 'Windows PowerShell', file: join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo'] },
    { id: 'gitbash', label: 'Git Bash', file: join(pf, 'Git', 'bin', 'bash.exe'), args: ['--login', '-i'] },
  ];
  return all.filter((s) => exists(s.file));
}

export function pickShell(available: ShellSpec[], requested: ShellId | undefined, preferred: ShellId | null): ShellSpec | null {
  if (requested) return available.find((s) => s.id === requested) ?? null;
  return available.find((s) => s.id === preferred) ?? available[0] ?? null;
}

export const shellOptions = (available: ShellSpec[]): ShellOption[] => available.map(({ id, label }) => ({ id, label }));

/** The line a script button types into a fresh shell. The session ends with the script's exit code. */
export const scriptLine = (shell: ShellId, script: string): string =>
  shell === 'gitbash' ? `npm run ${script}; exit $?\r` : `npm run ${script}; exit $LASTEXITCODE\r`;
