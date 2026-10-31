import { describe, expect, it } from 'vitest';
import type { GitInfo, Project, PtySessionInfo } from '../../../shared/types.ts';
import { ago, gitBits, hasPending, isRunning, procRows, projectPorts, scriptRunning } from '../../../web/src/projects/format.ts';

const git = (g: Partial<GitInfo>): GitInfo => ({ branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0, lastCommit: 0, ...g });
const proj = (p: Partial<Project> = {}): Project => ({
  path: 'C:\\Code\\vp', name: 'vp', stack: 'nextjs', tags: [], hasGit: true, isProject: true, scripts: { dev: 'next dev' }, readme: '',
  hidden: false, pinned: false, extra: false, missing: false, workspaceId: null, git: git({}), gitError: null, ...p,
});
const sess = (p: Partial<PtySessionInfo>): PtySessionInfo => ({ id: 's', projectPath: 'c:\\code\\VP', cwd: '', shell: 'powershell', title: '', script: null, state: 'running', exitCode: null, hasChildren: true, clients: 0, createdAt: 0, ...p });
const H = 3_600_000;

describe('ago', () => {
  it('speaks Portuguese', () => {
    expect(ago(null)).toBe('sem commits');
    expect(ago(0, 30_000)).toBe('agora');
    expect(ago(0, 5 * 60_000)).toBe('há 5 min');
    expect(ago(0, 2 * H)).toBe('há 2 h');
    expect(ago(0, 50 * H)).toBe('há 2 d');
  });
});

describe('git summary', () => {
  it('lists branch, pending work and age', () => {
    expect(gitBits(proj({ git: git({ ahead: 3, changed: 1, untracked: 1, lastCommit: 0 }) }), 2 * H)).toEqual([
      { text: '⎇ main', warn: false }, { text: '↑3', warn: true }, { text: '●2', warn: true }, { text: 'há 2 h', warn: false },
    ]);
    expect(gitBits(proj({ git: git({ branch: null }) }), 0).map((b) => b.text)).toEqual(['⎇ HEAD destacado', 'limpo', 'agora']);
    expect(gitBits(proj({ hasGit: false, git: null }))).toEqual([{ text: 'sem git', warn: false }]);
    expect(gitBits(proj({ git: null, gitError: 'git não encontrado' }))).toEqual([{ text: 'git não encontrado', warn: true }]);
    expect(gitBits(proj({ git: null }))).toEqual([{ text: 'lendo git…', warn: false }]);
  });

  it('flags pending work', () => {
    expect(hasPending(proj())).toBe(false);
    expect(hasPending(proj({ git: git({ untracked: 1 }) }))).toBe(true);
    expect(hasPending(proj({ git: null }))).toBe(false);
  });
});

describe('sessions and processes', () => {
  it('matches sessions to projects', () => {
    expect(isRunning(proj(), [sess({})])).toBe(true);
    expect(isRunning(proj(), [sess({ hasChildren: false })])).toBe(false);
    expect(scriptRunning(proj(), 'dev', [sess({ script: 'dev' })])).toBe(true);
    expect(scriptRunning(proj(), 'dev', [sess({ script: 'dev', state: 'exited' })])).toBe(false);
  });

  it('collects ports and rows', () => {
    const procs = { available: true, sessions: { s: { projectPath: 'C:\\Code\\vp', cpu: 4, ram: 500, procs: [{ pid: 1, name: 'node.exe', cpu: 4, ram: 400, ports: [3000] }, { pid: 2, name: 'pwsh', cpu: 0, ram: 100, ports: [] }] }, t: { projectPath: null, cpu: 0, ram: 50, procs: [{ pid: 3, name: 'bash', cpu: 0, ram: 50, ports: [] }] } } };
    expect(projectPorts(proj(), procs)).toEqual([{ port: 3000, name: 'node.exe' }]);
    expect(projectPorts(proj(), null)).toEqual([]);
    expect(procRows(procs, [proj()]).map((r) => [r.project, r.name])).toEqual([['vp', 'node.exe'], ['vp', 'pwsh'], ['terminal', 'bash']]);
  });
});
