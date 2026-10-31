import type { ProcsSnapshot, Project, PtySessionInfo, Stack } from '../../../shared/types.ts';
import { samePath } from './store.ts';

export const STACK_LABEL: Record<Stack, string> = {
  nextjs: 'Next.js', react: 'React', vite: 'Vite', 'node-api': 'Node API', node: 'Node', python: 'Python', dotnet: '.NET', git: 'git', folder: 'pasta',
};

export function ago(ts: number | null, now = Date.now()): string {
  if (ts === null) return 'sem commits';
  const min = Math.floor((now - ts) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

export const hasPending = (p: Project): boolean => !!p.git && (p.git.ahead > 0 || p.git.changed + p.git.untracked > 0);

export type Bit = { text: string; warn: boolean };

export function gitBits(p: Project, now = Date.now()): Bit[] {
  if (!p.hasGit) return [{ text: 'sem git', warn: false }];
  if (p.gitError) return [{ text: p.gitError, warn: true }];
  if (!p.git) return [{ text: 'lendo git…', warn: false }];
  const g = p.git;
  const bits: Bit[] = [{ text: `⎇ ${g.branch ?? 'HEAD destacado'}`, warn: false }];
  if (g.ahead > 0) bits.push({ text: `↑${g.ahead}`, warn: true });
  if (g.behind > 0) bits.push({ text: `↓${g.behind}`, warn: true });
  if (g.changed + g.untracked > 0) bits.push({ text: `●${g.changed + g.untracked}`, warn: true });
  if (bits.length === 1) bits.push({ text: 'limpo', warn: false });
  bits.push({ text: ago(g.lastCommit, now), warn: false });
  return bits;
}

export const isRunning = (p: Project, sessions: PtySessionInfo[]): boolean =>
  sessions.some((s) => samePath(s.projectPath, p.path) && s.state === 'running' && s.hasChildren);

export const scriptRunning = (p: Project, script: string, sessions: PtySessionInfo[]): boolean =>
  sessions.some((s) => samePath(s.projectPath, p.path) && s.script === script && s.state === 'running');

export const mb = (bytes: number): string => `${Math.round(bytes / 1024 ** 2)} MB`;
export const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

export function projectPorts(p: Project, procs: ProcsSnapshot | null): { port: number; name: string }[] {
  const out = new Map<number, string>();
  for (const s of Object.values(procs?.sessions ?? {})) {
    if (!samePath(s.projectPath, p.path)) continue;
    for (const proc of s.procs) for (const port of proc.ports) if (!out.has(port)) out.set(port, proc.name);
  }
  return [...out].sort((a, b) => a[0] - b[0]).map(([port, name]) => ({ port, name }));
}

export type ProcRowView = { key: string; project: string; name: string; cpu: number; ram: number; ports: number[] };

export function procRows(procs: ProcsSnapshot | null, projects: Project[]): ProcRowView[] {
  const rows: ProcRowView[] = [];
  for (const [sid, s] of Object.entries(procs?.sessions ?? {})) {
    const project = projects.find((p) => samePath(p.path, s.projectPath))?.name ?? 'terminal';
    for (const p of s.procs) rows.push({ key: `${sid}:${p.pid}`, project, name: p.name, cpu: p.cpu, ram: p.ram, ports: p.ports });
  }
  return rows;
}
