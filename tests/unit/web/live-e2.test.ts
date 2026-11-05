// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyTelemetry, type PtySessionInfo } from '../../../shared/types.ts';
import { useGit } from '../../../web/src/git/store.ts';
import { handleEvent } from '../../../web/src/lib/live.ts';
import { projectByPath, samePath, useProjects } from '../../../web/src/projects/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';

beforeEach(() => {
  useProjects.setState({ roots: [], projects: [], loaded: false });
  usePty.setState({ sessions: [] });
  useTelemetry.setState({ data: null, procs: null, keepAwake: null });
});

const session = { id: 's', projectPath: null, cwd: 'C:\\', shell: 'powershell', title: 't', script: null, state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 0 } as PtySessionInfo;

describe('handleEvent', () => {
  it('shows git progress only while an operation runs', () => {
    useGit.setState({ path: 'C:\\p', busy: null, progress: null });
    handleEvent({ type: 'git:progress', data: { path: 'C:\\p', op: 'fetch', line: 'late' } });
    expect(useGit.getState().progress).toBeNull();
    useGit.setState({ busy: 'Fetch' });
    handleEvent({ type: 'git:progress', data: { path: 'c:\\P', op: 'fetch', line: 'now' } });
    expect(useGit.getState().progress).toBe('now');
    useGit.setState({ path: null, busy: null, progress: null });
  });

  it('routes every E2 event to its store', () => {
    handleEvent({ type: 'telemetry', data: emptyTelemetry({ cpu: 7 }) });
    handleEvent({ type: 'projects', data: { roots: [{ path: 'C:\\Code', ok: true }], projects: [] } });
    handleEvent({ type: 'pty:list', data: [session] });
    handleEvent({ type: 'procs', data: { available: true, sessions: {} } });
    handleEvent({ type: 'keepawake', data: { mode: 'auto', active: false, reason: null, procs: 0, error: null } });
    expect(useTelemetry.getState().data?.cpu).toBe(7);
    expect(useProjects.getState()).toMatchObject({ loaded: true, roots: [{ path: 'C:\\Code', ok: true }] });
    expect(usePty.getState().sessions).toEqual([session]);
    expect(useTelemetry.getState().procs).toEqual({ available: true, sessions: {} });
    expect(useTelemetry.getState().keepAwake?.mode).toBe('auto');
  });
});

describe('samePath and projectByPath', () => {
  it('compares Windows paths without case', () => {
    expect(samePath('C:\\Code\\VP', 'c:\\code\\vp')).toBe(true);
    expect(samePath(null, 'C:\\')).toBe(false);
    useProjects.getState().set({ roots: [], projects: [{ path: 'C:\\Code\\VP', name: 'VP' } as never] });
    expect(projectByPath('c:\\code\\vp')?.name).toBe('VP');
  });
});
