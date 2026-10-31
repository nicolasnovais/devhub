# E2 · Part 4 — Front

Read `00-index.md` first. It holds the global constraints. Approved mockups: `.superpowers/brainstorm/558-1793470015/content/e2-workspace.html` and `e2-projects-telemetry.html`. Open them in a browser before Tasks 17–21 and match their layout and colours.

Web tests run in jsdom (`// @vitest-environment jsdom` on the first line) and mock `web/src/lib/api.ts` with `vi.mock`, as the E1 tests do.

---

### Task 16: Front data layer

**Files:**
- Modify: `web/src/lib/api.ts`
- Modify: `web/src/lib/live.ts`
- Modify: `web/src/telemetry/store.ts`
- Create: `web/src/projects/store.ts`
- Create: `web/src/pty/store.ts`
- Modify: `web/src/wm/store.ts` (`setProps`)
- Create: `web/src/wm/guards.ts`
- Modify: `web/src/wm/Window.tsx` (close through guards)
- Test: `tests/unit/web/live-e2.test.ts`, `tests/unit/web/guards.test.ts`

**Interfaces:**
- Consumes: shared types (Task 1); server routes (Tasks 6, 8, 12).
- Produces:
  - `api.projects()`, `api.patchProject(path, patch)`, `api.addExtra(path)`, `api.removeExtra(path)`, `api.rescan()`, `api.setProjectWorkspace(path, workspaceId)`, `api.openExternal(path, target)`, `api.shells()`, `api.createPty(o)`, `api.killPty(id)`, `api.history(range)`
  - `handleEvent(e: WsEvent): void` exported from `live.ts`
  - `useTelemetry` state gains `procs: ProcsSnapshot | null` and `keepAwake: KeepAwakeState | null`
  - `useProjects` (`roots`, `projects`, `loaded`, `set(s)`), `samePath(a, b)`, `projectByPath(path)`
  - `usePty` (`sessions: PtySessionInfo[]`)
  - `useWm.getState().setProps(id, patch)`
  - `setCloseGuard(winId, guard): () => void`, `requestClose(winId): Promise<boolean>`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/web/live-e2.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyTelemetry, type PtySessionInfo } from '../../../shared/types.ts';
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
```

Create `tests/unit/web/guards.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { requestClose, setCloseGuard } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => resetWm());

describe('setProps', () => {
  it('merges props', () => {
    const id = useWm.getState().open('terminal', { props: { a: 1 } });
    useWm.getState().setProps(id, { b: 2 });
    expect(useWm.getState().wins[id].props).toEqual({ a: 1, b: 2 });
    useWm.getState().setProps('missing', { x: 1 });
  });
});

describe('close guards', () => {
  it('closes when there is no guard or the guard agrees', async () => {
    const a = useWm.getState().open('about');
    expect(await requestClose(a)).toBe(true);
    const b = useWm.getState().open('terminal');
    setCloseGuard(b, async () => true);
    expect(await requestClose(b)).toBe(true);
    expect(useWm.getState().wins[b]).toBeUndefined();
  });

  it('keeps the window when the guard refuses, and unregisters cleanly', async () => {
    const id = useWm.getState().open('terminal');
    const off = setCloseGuard(id, () => false);
    expect(await requestClose(id)).toBe(false);
    expect(useWm.getState().wins[id]).toBeDefined();
    off();
    expect(await requestClose(id)).toBe(true);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/live-e2.test.ts tests/unit/web/guards.test.ts`
Expected: FAIL (modules and exports missing).

- [ ] **Step 3: Add the stores**

`web/src/projects/store.ts`:

```ts
import { create } from 'zustand';
import type { Project, ProjectsState } from '../../../shared/types.ts';

/** Windows paths compare without case. */
export const samePath = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

type ProjectsStore = ProjectsState & { loaded: boolean; set(s: ProjectsState): void };

export const useProjects = create<ProjectsStore>((set) => ({
  roots: [],
  projects: [],
  loaded: false,
  set: (s) => set({ roots: s.roots, projects: s.projects, loaded: true }),
}));

export const projectByPath = (path: string | null | undefined): Project | undefined =>
  useProjects.getState().projects.find((p) => samePath(p.path, path));
```

`web/src/pty/store.ts`:

```ts
import { create } from 'zustand';
import type { PtySessionInfo } from '../../../shared/types.ts';

export const usePty = create<{ sessions: PtySessionInfo[] }>(() => ({ sessions: [] }));
```

`web/src/telemetry/store.ts`:

```ts
import { create } from 'zustand';
import type { KeepAwakeState, ProcsSnapshot, Telemetry } from '../../../shared/types.ts';
import type { WsStatus } from '../lib/ws.ts';

type TelemetryState = {
  data: Telemetry | null;
  status: WsStatus;
  everOpen: boolean;
  procs: ProcsSnapshot | null;
  keepAwake: KeepAwakeState | null;
};
export const useTelemetry = create<TelemetryState>(() => ({ data: null, status: 'connecting', everOpen: false, procs: null, keepAwake: null }));
```

- [ ] **Step 4: Dispatch the events**

`web/src/lib/live.ts`:

```ts
import type { WsEvent } from '../../../shared/types.ts';
import { useNotify } from '../notify/store.ts';
import { useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { connectWs } from './ws.ts';

export function handleEvent(e: WsEvent): void {
  switch (e.type) {
    case 'telemetry':
      useTelemetry.setState({ data: e.data });
      break;
    case 'notification':
      useNotify.getState().add(e.data);
      break;
    case 'projects':
      useProjects.getState().set(e.data);
      break;
    case 'pty:list':
      usePty.setState({ sessions: e.data });
      break;
    case 'procs':
      useTelemetry.setState({ procs: e.data });
      break;
    case 'keepawake':
      useTelemetry.setState({ keepAwake: e.data });
      break;
  }
}

export function startLive(): () => void {
  const conn = connectWs(handleEvent, (status) => useTelemetry.setState((s) => ({ status, everOpen: s.everOpen || status === 'open' })));
  return () => conn.close();
}
```

- [ ] **Step 5: Extend the API client**

In `web/src/lib/api.ts`, extend the type import with `HistoryRange, Project, ProjectsState, PtySessionInfo, Sample, ShellId, ShellOption` and add to `api`:

```ts
  projects: () => req<ProjectsState>('GET', '/api/projects'),
  patchProject: (path: string, patch: { hidden?: boolean; pinned?: boolean }) => req<Project>('PATCH', '/api/projects', { path, ...patch }),
  addExtra: (path: string) => req<Project>('POST', '/api/projects/extra', { path }),
  removeExtra: (path: string) => req<void>('DELETE', '/api/projects/extra', { path }),
  rescan: () => req<ProjectsState>('POST', '/api/projects/rescan'),
  setProjectWorkspace: (path: string, workspaceId: string) => req<void>('PUT', '/api/projects/workspace', { path, workspaceId }),
  openExternal: (path: string, target: 'vscode' | 'explorer') => req<void>('POST', '/api/projects/open-external', { path, target }),
  shells: () => req<ShellOption[]>('GET', '/api/pty/shells'),
  createPty: (o: { cwd?: string; projectPath?: string; script?: string; shell?: ShellId }) => req<PtySessionInfo>('POST', '/api/pty', o),
  killPty: (id: string) => req<void>('DELETE', `/api/pty/${id}`),
  history: (range: HistoryRange) => req<Sample[]>('GET', `/api/telemetry/history?range=${range}`),
```

- [ ] **Step 6: Add `setProps` and the close guards**

In `web/src/wm/store.ts`, add `setProps(id: string, p: Record<string, unknown>): void;` to `WmState` and implement it next to `setRect`:

```ts
    setProps(id, p) {
      const w = get().wins[id];
      if (w) patch(id, { props: { ...w.props, ...p } });
    },
```

Create `web/src/wm/guards.ts`:

```ts
import { useWm } from './store.ts';

type Guard = () => boolean | Promise<boolean>;
const guards = new Map<string, Guard>();

/** An app can veto or delay closing its window (for example, to ask about running terminals). */
export function setCloseGuard(winId: string, guard: Guard): () => void {
  guards.set(winId, guard);
  return () => {
    if (guards.get(winId) === guard) guards.delete(winId);
  };
}

export async function requestClose(winId: string): Promise<boolean> {
  const guard = guards.get(winId);
  if (guard && !(await guard())) return false;
  guards.delete(winId);
  useWm.getState().close(winId);
  return true;
}
```

In `web/src/wm/Window.tsx`, import `requestClose` from `./guards.ts` and change the close button:

```tsx
          <button aria-label="Fechar" className="x" onClick={() => void requestClose(win.id).then((ok) => { if (ok) playSound('close'); })}><Icon name="close" size={14} /></button>
```

- [ ] **Step 7: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS (E1 web tests included).

- [ ] **Step 8: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): E2 stores, API calls, event routing and window close guards"
```

---

### Task 17: Projects app and opening a project

**Files:**
- Create: `web/src/projects/format.ts`
- Create: `web/src/projects/open.ts`
- Create: `web/src/apps/Projects.tsx`
- Modify: `web/src/apps/registry.tsx` (real Projetos app, `future` and `dock` flags)
- Modify: `web/src/shell/Dock.tsx`, `web/src/shell/shortcuts.ts` (use the flags)
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/projects-format.test.ts`, `tests/unit/web/projects-app.test.tsx`, `tests/unit/web/open-project.test.ts`, `tests/unit/web/apps.test.tsx` (one new case)

**Interfaces:**
- Consumes: `useProjects`, `samePath` (Task 16), `usePty`, `api.*`, `useWorkspaces`, `switchWorkspace`, `useWm`.
- Produces:
  - `STACK_LABEL: Record<Stack, string>`, `ago(ts, now?)`, `hasPending(p)`, `isRunning(p, sessions)`, `gitBits(p, now?)`, `mb(bytes)`, `gb(bytes)`, `projectPorts(p, procs)`, `scriptRunning(p, script, sessions)`, `procRows(procs, projects)`
  - `openProject(p: Project): Promise<void>`
  - `AppDef` gains `future?: boolean` (placeholder app) and `dock?: boolean` (default shown)
  - `ProjectsApp` registered as `projetos`

- [ ] **Step 1: Write the failing format test**

Create `tests/unit/web/projects-format.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/projects/format.ts`**

Run: `npx vitest run tests/unit/web/projects-format.test.ts` — Expected: FAIL.

```ts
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
```

Run again — Expected: PASS.

- [ ] **Step 3: Write the failing `openProject` test**

Create `tests/unit/web/open-project.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createWorkspace: vi.fn(async (name: string) => ({ id: 'new-ws', name, position: 1 })), setProjectWorkspace: vi.fn(async () => {}) },
}));
vi.mock('../../../web/src/shell/transitions.ts', async () => {
  const { useWorkspaces } = await import('../../../web/src/workspaces/store.ts');
  const { resetWm } = await import('../../../web/src/wm/store.ts');
  return { switchWorkspace: vi.fn(async (id: string) => { resetWm(); useWorkspaces.setState({ activeId: id }); }), openApp: vi.fn() };
});

import type { Project } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { openProject } from '../../../web/src/projects/open.ts';
import { switchWorkspace } from '../../../web/src/shell/transitions.ts';
import { useWm } from '../../../web/src/wm/store.ts';
import { useWorkspaces } from '../../../web/src/workspaces/store.ts';

const p = { path: 'C:\\Code\\vp', name: 'varzeapro', workspaceId: null } as Project;

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaces.setState({ list: [{ id: 'geral', name: 'Geral', position: 0 }], activeId: 'geral' });
});

describe('openProject', () => {
  it('creates a workspace with the panel on the left and a terminal on the right', async () => {
    await openProject(p);
    expect(api.createWorkspace).toHaveBeenCalledWith('varzeapro');
    expect(api.setProjectWorkspace).toHaveBeenCalledWith('C:\\Code\\vp', 'new-ws');
    expect(switchWorkspace).toHaveBeenCalledWith('new-ws');
    const wins = Object.values(useWm.getState().wins);
    expect(wins.map((w) => [w.appId, w.snap])).toEqual([['projectPanel', 'left'], ['terminal', 'right']]);
    expect(wins[0].props).toEqual({ path: 'C:\\Code\\vp' });
    expect(wins[1].props).toEqual({ cwd: 'C:\\Code\\vp', projectPath: 'C:\\Code\\vp', tabs: [], active: null });
  });

  it('switches to the linked workspace when it still exists', async () => {
    useWorkspaces.setState({ list: [{ id: 'geral', name: 'Geral', position: 0 }, { id: 'vp-ws', name: 'vp', position: 1 }] });
    await openProject({ ...p, workspaceId: 'vp-ws' });
    expect(api.createWorkspace).not.toHaveBeenCalled();
    expect(switchWorkspace).toHaveBeenCalledWith('vp-ws');
  });
});
```

- [ ] **Step 4: Run it to make sure it fails, then implement `web/src/projects/open.ts`**

Run: `npx vitest run tests/unit/web/open-project.test.ts` — Expected: FAIL.

```ts
import type { Project } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { switchWorkspace } from '../shell/transitions.ts';
import { useWm } from '../wm/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';

/** Opens the project's own workspace, creating it with the default layout the first time. */
export async function openProject(p: Project): Promise<void> {
  const ws = useWorkspaces.getState();
  if (p.workspaceId && ws.list.some((w) => w.id === p.workspaceId)) {
    await switchWorkspace(p.workspaceId);
    return;
  }
  const created = await ws.create(p.name.slice(0, 40));
  await api.setProjectWorkspace(p.path, created.id);
  await switchWorkspace(created.id);
  if (useWorkspaces.getState().activeId !== created.id) return; // another switch won the race
  const wm = useWm.getState();
  const panel = wm.open('projectPanel', { props: { path: p.path } });
  wm.snapTo(panel, 'left');
  const term = wm.open('terminal', { singleton: true, props: { cwd: p.path, projectPath: p.path, tabs: [], active: null } });
  wm.snapTo(term, 'right');
}
```

Run again — Expected: PASS.

- [ ] **Step 5: Write the failing Projects app test**

Create `tests/unit/web/projects-app.test.tsx`:

```tsx
// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { patchProject: vi.fn(async () => ({})), openExternal: vi.fn(async () => {}), addExtra: vi.fn(async () => ({})), removeExtra: vi.fn(async () => {}), rescan: vi.fn(async () => ({})), createNotification: vi.fn() },
}));
vi.mock('../../../web/src/projects/open.ts', () => ({ openProject: vi.fn(async () => {}) }));

import { cleanup } from '@testing-library/react';
import type { Project } from '../../../shared/types.ts';
import { ProjectsApp } from '../../../web/src/apps/Projects.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { openProject } from '../../../web/src/projects/open.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';

const proj = (name: string, p: Partial<Project> = {}): Project => ({
  path: `C:\\Code\\${name}`, name, stack: 'node', tags: [], hasGit: false, isProject: true, scripts: {}, readme: '',
  hidden: false, pinned: false, extra: false, missing: false, workspaceId: null, git: null, gitError: null, ...p,
});

beforeEach(() => {
  vi.clearAllMocks();
  useProjects.getState().set({
    roots: [{ path: 'C:\\Code', ok: true }, { path: 'D:\\Gone', ok: false }],
    projects: [proj('varzeapro', { pinned: true, extra: true }), proj('devhub', { hasGit: true, git: { branch: 'main', upstream: true, ahead: 2, behind: 0, changed: 0, untracked: 0, lastCommit: null } }), proj('Claude_Economia', { hidden: true, isProject: false })],
  });
  usePty.setState({ sessions: [{ id: 's', projectPath: 'C:\\Code\\varzeapro', cwd: '', shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: true, clients: 1, createdAt: 0 }] });
});
afterEach(cleanup);

const names = () => screen.getAllByTestId('project-card').map((c) => c.getAttribute('data-name'));

describe('ProjectsApp', () => {
  it('shows visible projects, counts and missing roots', () => {
    render(<ProjectsApp winId="w" />);
    expect(names()).toEqual(['varzeapro', 'devhub']);
    expect(screen.getByText(/Pasta raiz não encontrada: D:\\Gone/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rodando 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pendências 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escondidos 1' })).toBeTruthy();
    expect(screen.getByText('● rodando')).toBeTruthy();
  });

  it('filters by state and by name', () => {
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pendências 1' }));
    expect(names()).toEqual(['devhub']);
    fireEvent.click(screen.getByRole('button', { name: 'Escondidos 1' }));
    expect(names()).toEqual(['Claude_Economia']);
    fireEvent.click(screen.getByRole('button', { name: 'Todos 2' }));
    fireEvent.change(screen.getByLabelText('Filtrar projetos'), { target: { value: 'VAR' } });
    expect(names()).toEqual(['varzeapro']);
  });

  it('opens on click and offers actions on right click', () => {
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('project-card')[1]);
    expect(openProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'devhub' }));
    fireEvent.contextMenu(screen.getAllByTestId('project-card')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Desafixar' }));
    expect(api.patchProject).toHaveBeenCalledWith('C:\\Code\\varzeapro', { pinned: false });
    fireEvent.contextMenu(screen.getAllByTestId('project-card')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remover da lista' }));
    expect(api.removeExtra).toHaveBeenCalledWith('C:\\Code\\varzeapro');
  });

  it('adds a folder by path', () => {
    vi.spyOn(window, 'prompt').mockReturnValue('  C:\\Outro  ');
    render(<ProjectsApp winId="w" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar pasta' }));
    expect(api.addExtra).toHaveBeenCalledWith('C:\\Outro');
  });
});
```

- [ ] **Step 6: Run it to make sure it fails, then implement `web/src/apps/Projects.tsx`**

Run: `npx vitest run tests/unit/web/projects-app.test.tsx` — Expected: FAIL.

```tsx
import { useState, type MouseEvent } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { gitBits, hasPending, isRunning, STACK_LABEL } from '../projects/format.ts';
import { openProject } from '../projects/open.ts';
import { useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { openApp } from '../shell/transitions.ts';

type Filter = 'all' | 'running' | 'pending' | 'hidden';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'running', label: 'Rodando' },
  { id: 'pending', label: 'Pendências' },
  { id: 'hidden', label: 'Escondidos' },
];
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ProjectsApp(_: { winId: string }) {
  const { projects, roots, loaded } = useProjects();
  const sessions = usePty((s) => s.sessions);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<{ p: Project; x: number; y: number } | null>(null);

  const visible = projects.filter((p) => !p.hidden);
  const counts: Record<Filter, number> = {
    all: visible.length,
    running: visible.filter((p) => isRunning(p, sessions)).length,
    pending: visible.filter(hasPending).length,
    hidden: projects.length - visible.length,
  };
  const byFilter = filter === 'hidden'
    ? projects.filter((p) => p.hidden)
    : visible.filter((p) => filter === 'all' || (filter === 'running' ? isRunning(p, sessions) : hasPending(p)));
  const needle = q.trim().toLowerCase();
  const shown = byFilter.filter((p) => p.name.toLowerCase().includes(needle));

  const act = async (fn: () => Promise<unknown>, fail: string) => {
    setMenu(null);
    try {
      await fn();
    } catch (e) {
      await notify('error', fail, errMsg(e));
    }
  };
  const addFolder = () => {
    const path = prompt('Caminho completo da pasta do projeto:');
    if (path?.trim()) void act(() => api.addExtra(path.trim()), 'Não foi possível adicionar a pasta');
  };
  const onContext = (p: Project) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    const box = (e.currentTarget.closest('.projects') as HTMLElement).getBoundingClientRect();
    setMenu({ p, x: e.clientX - box.left, y: e.clientY - box.top });
  };

  return (
    <div className="app projects" onClick={() => setMenu(null)}>
      {roots.filter((r) => !r.ok).map((r) => (
        <div key={r.path} className="banner warn">
          <span>Pasta raiz não encontrada: {r.path}</span>
          <button className="btn ghost" onClick={() => openApp('settings')}>Ajustar</button>
        </div>
      ))}
      <div className="toolbar">
        <input className="pfilter" placeholder="Filtrar projetos…" aria-label="Filtrar projetos" value={q} onChange={(e) => setQ(e.target.value)} />
        {FILTERS.map((f) => (
          <button key={f.id} className={filter === f.id ? 'chip on' : 'chip'} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label} {counts[f.id]}
          </button>
        ))}
      </div>
      {!loaded && <p className="sub">Procurando projetos…</p>}
      {loaded && shown.length === 0 && <p className="sub">Nenhum projeto aqui.</p>}
      <div className="pgrid">
        {shown.map((p) => {
          const running = isRunning(p, sessions);
          return (
            <button
              key={p.path}
              className={`pcard ${running ? 'run' : ''} ${p.hidden ? 'hid' : ''}`}
              data-testid="project-card"
              data-name={p.name}
              onClick={() => void openProject(p).catch((e) => notify('error', 'Não foi possível abrir o projeto', errMsg(e)))}
              onContextMenu={onContext(p)}
            >
              <span className="ptitle">
                {p.pinned && <span className="star on" aria-label="fixado">★</span>}
                <b>{p.name}</b>
                <span className="pstate">{p.missing ? 'pasta sumiu' : running ? '● rodando' : p.hidden ? 'escondido' : 'parado'}</span>
              </span>
              <span className="tags">
                <span className="tag c">{STACK_LABEL[p.stack]}</span>
                {p.tags.map((t) => <span key={t} className="tag">{t}</span>)}
              </span>
              <span className="meta">
                {gitBits(p).map((b, i) => (
                  <span key={i} className={b.warn ? 'warn' : undefined}>{i > 0 ? ' · ' : ''}{b.text}</span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="pfoot">
        <button className="btn ghost" onClick={addFolder}>+ Adicionar pasta</button>
        <button className="btn ghost" onClick={() => void act(() => api.rescan(), 'Não foi possível atualizar a lista')}>Atualizar</button>
        <span className="sub">Clique abre o espaço do projeto. Clique direito mostra mais opções.</span>
      </div>
      {menu && (
        <ul className="ctx" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <li><button role="menuitem" onClick={() => void act(() => api.patchProject(menu.p.path, { pinned: !menu.p.pinned }), 'Não foi possível salvar')}>{menu.p.pinned ? 'Desafixar' : 'Fixar'}</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.patchProject(menu.p.path, { hidden: !menu.p.hidden }), 'Não foi possível salvar')}>{menu.p.hidden ? 'Mostrar' : 'Esconder'}</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.openExternal(menu.p.path, 'vscode'), 'Não foi possível abrir o VSCode')}>Abrir no VSCode</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.openExternal(menu.p.path, 'explorer'), 'Não foi possível abrir a pasta')}>Abrir pasta</button></li>
          {menu.p.extra && <li><button role="menuitem" onClick={() => void act(() => api.removeExtra(menu.p.path), 'Não foi possível remover')}>Remover da lista</button></li>}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 7: Register the app and use the new flags**

In `web/src/apps/registry.tsx`:

```tsx
import { ProjectsApp } from './Projects.tsx';

export type AppDef = {
  id: string;
  title: string;
  icon: IconName;
  stage: Stage;
  singleton: boolean;
  size: { w: number; h: number };
  component: ComponentType<{ winId: string }>;
  teaser?: string[];
  /** Placeholder for a later delivery. */
  future?: boolean;
  /** False hides the app from the dock and the "Abrir …" palette actions. */
  dock?: boolean;
};

const future = (id: string, title: string, icon: IconName, stage: Stage, teaser: string[]): AppDef => ({
  id, title, icon, stage, singleton: true, future: true, size: { w: 0.4, h: 0.5 }, component: makePlaceholder(title, stage, teaser),
});
```

Replace the `future('projetos', …)` entry with:

```tsx
  { id: 'projetos', title: 'Projetos', icon: 'grid', stage: 'E2', singleton: true, size: { w: 0.5, h: 0.7 }, component: ProjectsApp },
```

`web/src/shell/Dock.tsx`: iterate `APPS.filter((a) => a.dock !== false)` and replace each `a.stage !== 'E1'` with `a.future`:

```tsx
          className={`${running.has(a.id) ? 'running' : ''} ${focusedApp === a.id ? 'act' : ''} ${a.future ? 'future' : ''}`}
          …
          {a.future && <span className="stage">{a.stage}</span>}
          <span className="tip">{a.title}{a.future ? ` · chega na ${a.stage}` : ''}</span>
```

`web/src/shell/shortcuts.ts` in `useCoreActions`:

```ts
      ...APPS.filter((a) => a.dock !== false).map((a) => ({ id: `app:${a.id}`, title: `Abrir ${a.title}`, group: a.future ? `app · ${a.stage}` : 'app', run: () => openApp(a.id) })),
```

Add to `tests/unit/web/apps.test.tsx`:

```tsx
  it('ships Projetos as a real app', () => {
    expect(appById('projetos')!.future).toBeUndefined();
    expect(appById('arquivos')!.future).toBe(true);
  });
```

- [ ] **Step 8: Add the styles**

Append to `web/src/styles.css`:

```css
/* ───── E2: projects ───── */
.projects { position: relative; display: flex; flex-direction: column; gap: 12px; min-height: 100%; }
.banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border: 1px solid var(--line); background: var(--card2); }
.banner.warn { border-color: rgba(252, 238, 10, 0.4); color: var(--y); }
.pfilter { flex: 1; min-width: 160px; padding: 8px 12px; background: #000; border: 1px solid var(--line); color: var(--txt); }
.pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.pcard { display: flex; flex-direction: column; gap: 6px; padding: 12px; text-align: left; border: 1px solid var(--line); background: var(--card2); color: var(--txt); }
.pcard:hover { border-color: rgba(252, 238, 10, 0.45); }
.pcard.run { border-color: rgba(0, 229, 245, 0.45); }
.pcard.hid { opacity: 0.55; border-style: dashed; }
.ptitle { display: flex; align-items: center; gap: 8px; font: 700 16px var(--head); }
.pstate { margin-left: auto; font: 500 12px var(--mono); color: var(--mute); }
.pcard.run .pstate { color: var(--cyan); }
.tags { display: flex; flex-wrap: wrap; gap: 6px; }
.tag { font-size: 12px; padding: 1px 7px; border: 1px solid var(--line); color: var(--sub); }
.tag.c { border-color: rgba(0, 229, 245, 0.4); color: var(--cyan); }
.meta { font-size: 13px; color: var(--sub); }
.meta .warn, .gchip.warn { color: var(--y); }
.star { color: var(--mute); }
.star.on { color: var(--y); }
.pfoot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; }
.ctx { position: absolute; z-index: 20; list-style: none; min-width: 190px; padding: 4px; background: #000; border: 1px solid var(--line); box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6); }
.ctx button { width: 100%; padding: 8px 10px; text-align: left; color: var(--txt); }
.ctx button:hover, .ctx button:focus-visible { background: rgba(252, 238, 10, 0.1); color: var(--y); }
```

- [ ] **Step 9: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): Projetos app with filters, context actions and per-project workspaces"
```

---

### Task 18: Terminal app

**Files:**
- Create: `web/src/terminal/theme.ts`
- Create: `web/src/terminal/actions.ts`
- Create: `web/src/terminal/TermView.tsx`
- Create: `web/src/apps/Terminal.tsx`
- Modify: `web/src/apps/registry.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/terminal-actions.test.ts`, `tests/unit/web/terminal-app.test.tsx`

**Interfaces:**
- Consumes: `api.createPty`, `api.killPty`, `usePty`, `useTelemetry.procs`, `useWm.setProps`, `setCloseGuard` (Task 16); `samePath`, `mb` (Tasks 16–17); `PtyClientMsg`, `PtyServerMsg`.
- Produces:
  - `XTERM_THEME`, `SHELL_LABEL: Record<ShellId, string>`
  - `TabMeta = { id: string; title: string; cwd: string; projectPath: string | null; script: string | null; shell: ShellId }`
  - `TermProps = { cwd: string | null; projectPath: string | null; tabs: TabMeta[]; active: string | null }`
  - `termProps(w)`, `metaOf(s)`, `terminalWindow()`, `ensureTerminalWindow(o?)`, `focusWin(id)`, `addTab(winId, s)`, `setActive(winId, id)`, `newTerminalTab(o?)`, `runScript(p, script)`, `closeTab(winId, id)`, `restartTab(winId, old)`, `backgroundOf(tabs, sessions)`
  - `TermView({ meta, visible, onRestart })`
  - `TerminalApp` registered as `terminal`

- [ ] **Step 1: Write the failing actions test**

Create `tests/unit/web/terminal-actions.test.ts`:

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createPty: vi.fn(), killPty: vi.fn(async () => {}), createNotification: vi.fn(async () => ({ id: 'n', kind: 'error', title: '', body: '', createdAt: '', read: false })) },
}));

import type { Project, PtySessionInfo } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { useNotify } from '../../../web/src/notify/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { addTab, backgroundOf, closeTab, newTerminalTab, restartTab, runScript, termProps } from '../../../web/src/terminal/actions.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const sess = (id: string, p: Partial<PtySessionInfo> = {}): PtySessionInfo => ({ id, projectPath: 'C:\\vp', cwd: 'C:\\vp', shell: 'powershell', title: id, script: null, state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 0, ...p });
const proj = { path: 'C:\\vp', name: 'vp', scripts: { dev: 'vite' } } as unknown as Project;
const win = () => Object.values(useWm.getState().wins).find((w) => w.appId === 'terminal')!;

beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  usePty.setState({ sessions: [] });
  useNotify.setState({ items: [], toasts: [] });
});

describe('terminal actions', () => {
  it('opens a terminal window on demand and adds the tab', async () => {
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('a'));
    await newTerminalTab({ cwd: 'C:\\vp', projectPath: 'C:\\vp' });
    expect(api.createPty).toHaveBeenCalledWith({ cwd: 'C:\\vp', projectPath: 'C:\\vp', shell: undefined });
    expect(termProps(win())).toMatchObject({ active: 'a', tabs: [{ id: 'a', cwd: 'C:\\vp', shell: 'powershell' }] });
  });

  it('runs a script once and focuses the running tab on the second call', async () => {
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('d', { script: 'dev', title: 'dev' }));
    await runScript(proj, 'dev');
    expect(api.createPty).toHaveBeenCalledWith({ projectPath: 'C:\\vp', script: 'dev' });
    usePty.setState({ sessions: [sess('d', { script: 'dev', title: 'dev', projectPath: 'c:\\VP' })] });
    useWm.getState().setProps(win().id, { active: null });
    await runScript(proj, 'dev');
    expect(api.createPty).toHaveBeenCalledTimes(1);
    expect(termProps(win()).active).toBe('d');
    expect(termProps(win()).tabs).toHaveLength(1);
  });

  it('asks before closing a tab with a running process', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [] } });
    addTab(id, sess('a'));
    addTab(id, sess('b'));
    usePty.setState({ sessions: [sess('a', { hasChildren: true }), sess('b')] });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await closeTab(id, 'a');
    expect(api.killPty).not.toHaveBeenCalled();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await closeTab(id, 'a');
    expect(api.killPty).toHaveBeenCalledWith('a');
    expect(termProps(useWm.getState().wins[id])).toMatchObject({ tabs: [{ id: 'b' }], active: 'b' });
  });

  it('restarts a tab with the same script or folder', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [] } });
    addTab(id, sess('old', { script: 'build' }));
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('new', { script: 'build' }));
    await restartTab(id, termProps(useWm.getState().wins[id]).tabs[0]);
    expect(api.createPty).toHaveBeenCalledWith({ projectPath: 'C:\\vp', script: 'build', shell: 'powershell' });
    expect(termProps(useWm.getState().wins[id])).toMatchObject({ tabs: [{ id: 'new' }], active: 'new' });
  });

  it('lists background sessions and reports failures', async () => {
    expect(backgroundOf([{ id: 'a' } as never], [sess('a'), sess('b'), sess('c', { clients: 1 })]).map((s) => s.id)).toEqual(['b']);
    vi.mocked(api.createPty).mockRejectedValueOnce(new Error('Limite de 16 terminais abertos'));
    await newTerminalTab({});
    expect(useNotify.getState().items[0]).toMatchObject({ title: 'Não foi possível abrir o terminal' });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement the theme and actions**

Run: `npx vitest run tests/unit/web/terminal-actions.test.ts` — Expected: FAIL.

`web/src/terminal/theme.ts`:

```ts
import type { ShellId } from '../../../shared/types.ts';

export const XTERM_THEME = {
  background: '#050205', foreground: '#f1ecee', cursor: '#fcee0a', cursorAccent: '#050205', selectionBackground: 'rgba(252, 238, 10, 0.3)',
  black: '#07020a', red: '#ff4d6d', green: '#7ee787', yellow: '#fcee0a', blue: '#5ab0ff', magenta: '#ff7edb', cyan: '#00e5f5', white: '#d9d2d5',
  brightBlack: '#8a8086', brightRed: '#ff8099', brightGreen: '#a5f3ab', brightYellow: '#fff56b', brightBlue: '#8ccaff', brightMagenta: '#ffa6e8', brightCyan: '#6ff4ff', brightWhite: '#ffffff',
};

export const SHELL_LABEL: Record<ShellId, string> = { powershell: 'Windows PowerShell', pwsh: 'PowerShell 7', gitbash: 'Git Bash' };
```

`web/src/terminal/actions.ts`:

```ts
import type { Project, PtySessionInfo, ShellId } from '../../../shared/types.ts';
import { appById } from '../apps/registry.tsx';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { samePath } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useWm, type Win } from '../wm/store.ts';

export type TabMeta = { id: string; title: string; cwd: string; projectPath: string | null; script: string | null; shell: ShellId };
export type TermProps = { cwd: string | null; projectPath: string | null; tabs: TabMeta[]; active: string | null };

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function termProps(w: Win | undefined): TermProps {
  const p = (w?.props ?? {}) as Partial<TermProps>;
  return { cwd: p.cwd ?? null, projectPath: p.projectPath ?? null, tabs: Array.isArray(p.tabs) ? p.tabs : [], active: p.active ?? null };
}

export const metaOf = (s: PtySessionInfo): TabMeta => ({ id: s.id, title: s.title, cwd: s.cwd, projectPath: s.projectPath, script: s.script, shell: s.shell });

export function terminalWindow(): string | null {
  const s = useWm.getState();
  return [...s.order].reverse().find((id) => s.wins[id]?.appId === 'terminal') ?? null;
}

export function ensureTerminalWindow(o: { cwd?: string | null; projectPath?: string | null } = {}): string {
  const existing = terminalWindow();
  if (existing) return existing;
  return useWm.getState().open('terminal', {
    singleton: true,
    size: appById('terminal')?.size,
    props: { cwd: o.cwd ?? null, projectPath: o.projectPath ?? null, tabs: [], active: null },
  });
}

export function focusWin(id: string): void {
  const wm = useWm.getState();
  const w = wm.wins[id];
  if (!w) return;
  if (w.state === 'minimized') wm.restore(id);
  else wm.focus(id);
}

export function addTab(winId: string, s: PtySessionInfo): void {
  const wm = useWm.getState();
  if (!wm.wins[winId]) return;
  const p = termProps(wm.wins[winId]);
  const tabs = p.tabs.some((t) => t.id === s.id) ? p.tabs : [...p.tabs, metaOf(s)];
  wm.setProps(winId, { tabs, active: s.id });
}

export const setActive = (winId: string, id: string): void => useWm.getState().setProps(winId, { active: id });

export async function newTerminalTab(o: { winId?: string; cwd?: string | null; projectPath?: string | null; shell?: ShellId } = {}): Promise<void> {
  try {
    const s = await api.createPty({ cwd: o.cwd ?? undefined, projectPath: o.projectPath ?? undefined, shell: o.shell });
    const winId = o.winId && useWm.getState().wins[o.winId] ? o.winId : ensureTerminalWindow(o);
    addTab(winId, s);
    focusWin(winId);
  } catch (e) {
    await notify('error', 'Não foi possível abrir o terminal', errMsg(e));
  }
}

export async function runScript(p: Project, script: string): Promise<void> {
  const running = usePty.getState().sessions.find((s) => samePath(s.projectPath, p.path) && s.script === script && s.state === 'running');
  try {
    const s = running ?? (await api.createPty({ projectPath: p.path, script }));
    const winId = ensureTerminalWindow({ cwd: p.path, projectPath: p.path });
    addTab(winId, s);
    focusWin(winId);
  } catch (e) {
    await notify('error', `Não foi possível rodar ${script}`, errMsg(e));
  }
}

export async function closeTab(winId: string, id: string): Promise<void> {
  const s = usePty.getState().sessions.find((x) => x.id === id);
  if (s?.state === 'running' && s.hasChildren && !confirm('Há um processo rodando nesta aba. Encerrar mesmo assim?')) return;
  await api.killPty(id).catch(() => {});
  const wm = useWm.getState();
  const p = termProps(wm.wins[winId]);
  const tabs = p.tabs.filter((t) => t.id !== id);
  wm.setProps(winId, { tabs, active: p.active === id ? (tabs.at(-1)?.id ?? null) : p.active });
}

export async function restartTab(winId: string, old: TabMeta): Promise<void> {
  await api.killPty(old.id).catch(() => {});
  try {
    const s = await api.createPty(
      old.script && old.projectPath
        ? { projectPath: old.projectPath, script: old.script, shell: old.shell }
        : { cwd: old.cwd, projectPath: old.projectPath ?? undefined, shell: old.shell },
    );
    const wm = useWm.getState();
    const p = termProps(wm.wins[winId]);
    wm.setProps(winId, { tabs: p.tabs.map((t) => (t.id === old.id ? metaOf(s) : t)), active: s.id });
  } catch (e) {
    await notify('error', 'Não foi possível reiniciar o terminal', errMsg(e));
  }
}

/** Sessions with no connected client and no tab in this window. */
export const backgroundOf = (tabs: TabMeta[], sessions: PtySessionInfo[]): PtySessionInfo[] =>
  sessions.filter((s) => s.clients === 0 && !tabs.some((t) => t.id === s.id));
```

Run again — Expected: PASS.

- [ ] **Step 3: Implement `web/src/terminal/TermView.tsx`**

```tsx
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';
import type { PtyClientMsg, PtyServerMsg } from '../../../shared/types.ts';
import type { TabMeta } from './actions.ts';
import { XTERM_THEME } from './theme.ts';

type Props = { meta: TabMeta; visible: boolean; onRestart: () => void };

export function TermView({ meta, visible, onRestart }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<{ fit(): void; focus(): void } | null>(null);
  const [ended, setEnded] = useState<{ code: number | null } | null>(null);

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: 13, lineHeight: 1.2, cursorBlink: true, scrollback: 5000, theme: XTERM_THEME,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, '_blank', 'noopener')));
    term.open(el);
    const safeFit = () => {
      if (el.offsetWidth === 0 || el.offsetHeight === 0) return;
      try {
        fit.fit();
      } catch {
        // not laid out yet
      }
    };

    let ws: WebSocket | null = null;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const send = (m: PtyClientMsg) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    const sendSize = () => send({ t: 'resize', cols: term.cols, rows: term.rows });
    const connect = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/pty/${meta.id}`);
      sock.binaryType = 'arraybuffer';
      ws = sock;
      sock.onopen = () => {
        attempt = 0;
        term.reset(); // the server replays the scrollback next
        safeFit();
        sendSize();
      };
      sock.onmessage = (m) => {
        if (typeof m.data === 'string') {
          const c = JSON.parse(m.data) as PtyServerMsg;
          if (c.t === 'exit') setEnded({ code: c.code });
          return;
        }
        term.write(new Uint8Array(m.data as ArrayBuffer));
      };
      sock.onclose = (e) => {
        if (disposed || ws !== sock) return;
        if (e.code === 4404) {
          setEnded({ code: null });
          return;
        }
        retry = setTimeout(connect, Math.min(5000, 500 * 2 ** attempt++));
      };
    };
    connect();

    term.onData((d) => send({ t: 'in', d }));
    term.onResize(sendSize);
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
      if (e.code === 'KeyC') {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        return false;
      }
      if (e.code === 'KeyV') {
        void navigator.clipboard.readText().then((t) => term.paste(t));
        return false;
      }
      return true;
    });
    const ro = new ResizeObserver(safeFit);
    ro.observe(el);
    handle.current = { fit: safeFit, focus: () => term.focus() };

    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      ro.disconnect();
      ws?.close();
      term.dispose();
    };
  }, [meta.id]);

  useEffect(() => {
    if (!visible) return;
    handle.current?.fit();
    handle.current?.focus();
  }, [visible]);

  return (
    <div className="termview" style={{ display: visible ? 'flex' : 'none' }} data-testid="termview" data-session={meta.id}>
      <div ref={host} className="xhost" />
      {ended && (
        <div className="tended" role="status">
          <p>{ended.code === null ? 'Esta sessão não existe mais (o servidor reiniciou).' : `Sessão encerrada (código ${ended.code}).`}</p>
          <button className="btn" onClick={onRestart}>{meta.script ? `Rodar ${meta.script} de novo` : 'Reiniciar'}</button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Write the failing app test**

Create `tests/unit/web/terminal-app.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/terminal/TermView.tsx', () => ({
  TermView: ({ meta, visible }: { meta: { id: string }; visible: boolean }) => <div data-testid="termview" data-session={meta.id} data-visible={String(visible)} />,
}));
vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createPty: vi.fn(async () => ({ id: 'auto', projectPath: null, cwd: 'C:\\', shell: 'powershell', title: 'Windows PowerShell', script: null, state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 0 })), killPty: vi.fn(async () => {}), createNotification: vi.fn() },
}));

import type { PtySessionInfo } from '../../../shared/types.ts';
import { TerminalApp } from '../../../web/src/apps/Terminal.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { requestClose } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const sess = (id: string, p: Partial<PtySessionInfo> = {}): PtySessionInfo => ({ id, projectPath: null, cwd: 'C:\\', shell: 'powershell', title: id, script: null, state: 'running', exitCode: null, hasChildren: false, clients: 1, createdAt: 0, ...p });
const tab = (id: string) => ({ id, title: id, cwd: 'C:\\', projectPath: null, script: null, shell: 'powershell' as const });

beforeEach(() => { vi.clearAllMocks(); resetWm(); usePty.setState({ sessions: [] }); });
afterEach(cleanup);

describe('TerminalApp', () => {
  it('starts a shell when the window has no tabs', async () => {
    const id = useWm.getState().open('terminal', { props: { cwd: 'C:\\vp', projectPath: 'C:\\vp', tabs: [], active: null } });
    render(<TerminalApp winId={id} />);
    await act(async () => {});
    expect(api.createPty).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tab', { name: /Windows PowerShell/ })).toBeTruthy();
  });

  it('switches tabs and shows background sessions', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [tab('a'), tab('b')], active: 'a' } });
    usePty.setState({ sessions: [sess('a', { hasChildren: true }), sess('b'), sess('bg', { clients: 0, title: 'antigo' })] });
    render(<TerminalApp winId={id} />);
    expect(api.createPty).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('termview').map((t) => t.getAttribute('data-visible'))).toEqual(['true', 'false']);
    fireEvent.click(screen.getByRole('tab', { name: 'b' }));
    expect(screen.getAllByTestId('termview').map((t) => t.getAttribute('data-visible'))).toEqual(['false', 'true']);
    fireEvent.click(screen.getByRole('button', { name: 'Segundo plano (1)' }));
    fireEvent.click(screen.getByRole('button', { name: /antigo/ }));
    expect(screen.getAllByTestId('termview')).toHaveLength(3);
  });

  it('asks what to do with running sessions when the window closes', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [tab('a'), tab('dead')], active: 'a' } });
    usePty.setState({ sessions: [sess('a'), sess('dead', { state: 'exited', exitCode: 0 })] });
    render(<TerminalApp winId={id} />);
    let closed!: Promise<boolean>;
    await act(async () => { closed = requestClose(id); });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(await closed).toBe(false);
    await act(async () => { closed = requestClose(id); });
    fireEvent.click(screen.getByRole('button', { name: 'Manter em segundo plano' }));
    expect(await closed).toBe(true);
    expect(vi.mocked(api.killPty).mock.calls).toEqual([['dead']]);
  });
});
```

- [ ] **Step 5: Run it to make sure it fails, then implement `web/src/apps/Terminal.tsx`**

Run: `npx vitest run tests/unit/web/terminal-app.test.tsx` — Expected: FAIL.

```tsx
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { mb } from '../projects/format.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { addTab, backgroundOf, closeTab, newTerminalTab, restartTab, setActive, termProps } from '../terminal/actions.ts';
import { TermView } from '../terminal/TermView.tsx';
import { SHELL_LABEL } from '../terminal/theme.ts';
import { setCloseGuard } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

type Choice = (keep: boolean | null) => void;

export function TerminalApp({ winId }: { winId: string }) {
  const win = useWm((s) => s.wins[winId]);
  const sessions = usePty((s) => s.sessions);
  const procs = useTelemetry((s) => s.procs);
  const [closing, setClosing] = useState<Choice | null>(null);
  const [showBg, setShowBg] = useState(false);
  const started = useRef(false);
  const p = termProps(win);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice
    started.current = true;
    const now = termProps(useWm.getState().wins[winId]);
    if (now.tabs.length === 0) void newTerminalTab({ winId, cwd: now.cwd, projectPath: now.projectPath });
  }, [winId]);

  useEffect(
    () =>
      setCloseGuard(winId, async () => {
        const tabs = termProps(useWm.getState().wins[winId]).tabs;
        const all = usePty.getState().sessions;
        const live = tabs.filter((t) => all.some((s) => s.id === t.id && s.state === 'running'));
        let keep = true;
        if (live.length > 0) {
          const choice = await new Promise<boolean | null>((resolve) => setClosing(() => resolve));
          setClosing(null);
          if (choice === null) return false;
          keep = choice;
        }
        const doomed = keep ? tabs.filter((t) => !live.includes(t)) : tabs;
        await Promise.all(doomed.map((t) => api.killPty(t.id).catch(() => {})));
        return true;
      }),
    [winId],
  );

  const active = p.tabs.find((t) => t.id === p.active) ?? p.tabs[0] ?? null;
  const info = active ? sessions.find((s) => s.id === active.id) : undefined;
  const usage = active ? procs?.sessions[active.id] : undefined;
  const bg = backgroundOf(p.tabs, sessions);
  const newTab = () => void newTerminalTab({ winId, cwd: p.cwd, projectPath: p.projectPath });

  return (
    <div className="app terminal">
      <div className="ttabs" role="tablist">
        {p.tabs.map((t) => {
          const s = sessions.find((x) => x.id === t.id);
          const isActive = t.id === active?.id;
          return (
            <div key={t.id} className={`tt ${isActive ? 'act' : ''}`}>
              <button role="tab" aria-selected={isActive} onClick={() => setActive(winId, t.id)}>
                {s?.hasChildren && <i className="dot" aria-hidden="true" />}
                {s?.title ?? t.title}
                {(!s || s.state === 'exited') && <small> · encerrado</small>}
              </button>
              <button className="tx" aria-label={`Fechar aba ${t.title}`} onClick={() => void closeTab(winId, t.id)}>×</button>
            </div>
          );
        })}
        <button className="tt plus" aria-label="Nova aba" onClick={newTab}>+</button>
        {bg.length > 0 && <button className="tt bgbtn" onClick={() => setShowBg((v) => !v)}>Segundo plano ({bg.length})</button>}
        <span className="ttinfo">{info ? `${SHELL_LABEL[info.shell]}${usage ? ` · ${mb(usage.ram)} · ${usage.cpu}% CPU` : ''}` : ''}</span>
      </div>
      {showBg && (
        <ul className="bglist">
          {bg.map((s) => (
            <li key={s.id}>
              <button onClick={() => { addTab(winId, s); setShowBg(false); }}>{s.title} <small>{s.cwd}</small></button>
              <button className="btn ghost" onClick={() => void api.killPty(s.id)}>Encerrar</button>
            </li>
          ))}
        </ul>
      )}
      <div className="tbody">
        {p.tabs.length === 0 && (
          <div className="tempty">
            <p className="sub">Nenhum terminal aberto.</p>
            <button className="btn" onClick={newTab}>Novo terminal</button>
          </div>
        )}
        {p.tabs.map((t) => (
          <TermView key={t.id} meta={t} visible={t.id === active?.id} onRestart={() => void restartTab(winId, t)} />
        ))}
      </div>
      {closing && (
        <div className="tclose" role="alertdialog" aria-label="Fechar o terminal">
          <p>Há sessões rodando nesta janela. O que fazer com elas?</p>
          <div className="row-actions">
            <button className="btn" onClick={() => closing(true)}>Manter em segundo plano</button>
            <button className="btn danger" onClick={() => closing(false)}>Encerrar sessões</button>
            <button className="btn ghost" onClick={() => closing(null)}>Voltar</button>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 6: Register the app and add the styles**

In `web/src/apps/registry.tsx`, import `TerminalApp` and replace the `future('terminal', …)` entry with:

```tsx
  { id: 'terminal', title: 'Terminal', icon: 'terminal', stage: 'E2', singleton: true, size: { w: 0.55, h: 0.62 }, component: TerminalApp },
```

Append to `web/src/styles.css`:

```css
/* ───── E2: terminal ───── */
.app.terminal { position: relative; display: flex; flex-direction: column; height: 100%; padding: 0; }
.ttabs { display: flex; align-items: stretch; border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; }
.tt { display: flex; align-items: center; border-right: 1px solid var(--line); color: var(--sub); font-size: 13px; white-space: nowrap; }
.tt > button[role='tab'] { display: flex; align-items: center; gap: 6px; padding: 8px 10px 8px 14px; }
.tt.act { color: var(--txt); background: rgba(252, 238, 10, 0.06); box-shadow: inset 0 -2px 0 var(--y); }
.tt .tx { padding: 8px 10px 8px 4px; color: var(--mute); }
.tt .tx:hover { color: var(--red); }
.tt.plus, .tt.bgbtn { padding: 8px 14px; color: var(--mute); }
.tt.plus:hover, .tt.bgbtn:hover { color: var(--y); }
.dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--cyan); }
.ttinfo { margin-left: auto; padding: 8px 12px; color: var(--mute); font-size: 12px; white-space: nowrap; }
.bglist { list-style: none; border-bottom: 1px solid var(--line); background: #000; }
.bglist li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; }
.bglist small { color: var(--mute); margin-left: 8px; }
.tbody { position: relative; flex: 1; min-height: 0; background: #050205; }
.termview { position: absolute; inset: 0; padding: 8px 4px 4px 10px; }
.xhost { flex: 1; min-width: 0; min-height: 0; }
.tended, .tempty { position: absolute; inset: auto 12px 12px 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; background: rgba(7, 2, 10, 0.95); border: 1px solid rgba(252, 238, 10, 0.4); }
.tempty { inset: 0; justify-content: center; flex-direction: column; border: 0; }
.tclose { position: absolute; inset: 0; z-index: 5; display: grid; place-content: center; gap: 14px; padding: 24px; text-align: center; background: rgba(7, 2, 10, 0.92); }
```

- [ ] **Step 7: Run the tests and the typecheck, then try it**

Run: `npm test && npm run typecheck`
Expected: PASS. `apps.test.tsx` and `shell.test.tsx` now load `@xterm/xterm` through the registry in jsdom. If either fails while importing xterm, add `vi.mock('../../../web/src/terminal/TermView.tsx', () => ({ TermView: () => null }));` at the top of that test file and nothing else.

Run: `npm run dev`, open `http://localhost:5173/auth?t=<token from data/config.json>`, open the Terminal from the dock. Expected: a PowerShell prompt; typing `dir` lists the folder; `+` opens a second tab; reloading the page shows the same output again.

- [ ] **Step 8: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): Terminal app with xterm tabs, reconnection, background sessions and close dialog"
```

---

### Task 19: Project panel

**Files:**
- Create: `web/src/apps/ProjectPanel.tsx`
- Modify: `web/src/apps/registry.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/project-panel.test.tsx`

**Interfaces:**
- Consumes: `useProjects`, `samePath` (Task 16), `gitBits`, `projectPorts`, `scriptRunning`, `STACK_LABEL` (Task 17), `runScript`, `newTerminalTab` (Task 18), `requestClose` (Task 16), `api.patchProject`, `api.openExternal`, `api.removeExtra`.
- Produces: `ProjectPanelApp` registered as `projectPanel` with `dock: false`, `singleton: false`. Window props: `{ path: string }`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/web/project-panel.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { patchProject: vi.fn(async () => ({})), openExternal: vi.fn(async () => {}), removeExtra: vi.fn(async () => {}), createNotification: vi.fn() } }));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ runScript: vi.fn(async () => {}), newTerminalTab: vi.fn(async () => {}) }));

import type { Project } from '../../../shared/types.ts';
import { ProjectPanelApp } from '../../../web/src/apps/ProjectPanel.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';
import { newTerminalTab, runScript } from '../../../web/src/terminal/actions.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const vp: Project = {
  path: 'C:\\Code\\varzeapro', name: 'varzeapro', stack: 'nextjs', tags: ['TypeScript'], hasGit: true, isProject: true, scripts: { dev: 'next dev', build: 'next build' },
  readme: 'Gestão de times de várzea.', hidden: false, pinned: false, extra: false, missing: false, workspaceId: 'w',
  git: { branch: 'main', upstream: true, ahead: 3, behind: 0, changed: 2, untracked: 0, lastCommit: Date.now() }, gitError: null,
};
let winId: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  winId = useWm.getState().open('projectPanel', { props: { path: 'c:\\code\\VARZEAPRO' } });
  useProjects.getState().set({ roots: [], projects: [vp] });
  usePty.setState({ sessions: [{ id: 's', projectPath: vp.path, cwd: vp.path, shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: true, clients: 1, createdAt: 0 }] });
  useTelemetry.setState({ procs: { available: true, sessions: { s: { projectPath: vp.path, cpu: 4, ram: 1, procs: [{ pid: 1, name: 'node.exe', cpu: 4, ram: 1, ports: [3000] }] } } } });
});
afterEach(cleanup);

describe('ProjectPanelApp', () => {
  it('shows the overview, git, scripts, ports and README', () => {
    render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByRole('heading', { name: 'varzeapro' })).toBeTruthy();
    expect(screen.getByText('Next.js')).toBeTruthy();
    expect(screen.getByText('↑3')).toBeTruthy();
    expect(screen.getByText('●2')).toBeTruthy();
    const dev = screen.getAllByTestId('script').find((b) => b.getAttribute('data-script') === 'dev')!;
    expect(dev.textContent).toContain('rodando ●');
    expect(screen.getByRole('link', { name: 'abrir ↗' }).getAttribute('href')).toBe('http://localhost:3000');
    expect(screen.getByText('Gestão de times de várzea.')).toBeTruthy();
  });

  it('runs scripts and opens things', () => {
    render(<ProjectPanelApp winId={winId} />);
    fireEvent.click(screen.getAllByTestId('script').find((b) => b.getAttribute('data-script') === 'build')!);
    expect(runScript).toHaveBeenCalledWith(vp, 'build');
    fireEvent.click(screen.getByRole('button', { name: 'VSCode' }));
    expect(api.openExternal).toHaveBeenCalledWith(vp.path, 'vscode');
    fireEvent.click(screen.getByRole('button', { name: 'Pasta' }));
    expect(api.openExternal).toHaveBeenCalledWith(vp.path, 'explorer');
    fireEvent.click(screen.getByRole('button', { name: '+ Terminal' }));
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: vp.path, projectPath: vp.path });
    fireEvent.click(screen.getByRole('button', { name: 'Fixar' }));
    expect(api.patchProject).toHaveBeenCalledWith(vp.path, { pinned: true });
  });

  it('explains a missing project and a missing folder', () => {
    useProjects.getState().set({ roots: [], projects: [] });
    const { unmount } = render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByText('Projeto não encontrado')).toBeTruthy();
    unmount();
    useProjects.getState().set({ roots: [], projects: [{ ...vp, missing: true, extra: true }] });
    render(<ProjectPanelApp winId={winId} />);
    expect(screen.getByText('Pasta não encontrada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remover projeto' }));
    expect(api.removeExtra).toHaveBeenCalledWith(vp.path);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/apps/ProjectPanel.tsx`**

Run: `npx vitest run tests/unit/web/project-panel.test.tsx` — Expected: FAIL.

```tsx
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { gitBits, projectPorts, scriptRunning, STACK_LABEL } from '../projects/format.ts';
import { samePath, useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { newTerminalTab, runScript } from '../terminal/actions.ts';
import { requestClose } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const attempt = (fn: () => Promise<unknown>, fail: string) => () => void fn().catch((e) => notify('error', fail, errMsg(e)));

export function ProjectPanelApp({ winId }: { winId: string }) {
  const path = useWm((s) => s.wins[winId]?.props.path as string | undefined);
  const loaded = useProjects((s) => s.loaded);
  const p = useProjects((s) => s.projects.find((x) => samePath(x.path, path)));
  const sessions = usePty((s) => s.sessions);
  const procs = useTelemetry((s) => s.procs);

  if (!loaded) return <div className="app panel"><p className="sub">Carregando…</p></div>;
  if (!p) {
    return (
      <div className="app panel">
        <h3>Projeto não encontrado</h3>
        <p className="path">{path ?? '—'}</p>
        <p className="sub">A pasta saiu da raiz de projetos ou foi apagada.</p>
        <button className="btn ghost" onClick={() => void requestClose(winId)}>Fechar</button>
      </div>
    );
  }
  if (p.missing) {
    return (
      <div className="app panel">
        <h3>Pasta não encontrada</h3>
        <p className="path">{p.path}</p>
        <p className="sub">A pasta foi movida ou apagada.</p>
        {p.extra && <button className="btn danger" onClick={attempt(() => api.removeExtra(p.path), 'Não foi possível remover')}>Remover projeto</button>}
      </div>
    );
  }

  const ports = projectPorts(p, procs);
  const scripts = Object.keys(p.scripts);
  return (
    <div className="app panel">
      <div className="ph">
        <h2>{p.name}</h2>
        <span className="tag c">{STACK_LABEL[p.stack]}</span>
        {p.tags.map((t) => <span key={t} className="tag">{t}</span>)}
        <button className={`star ${p.pinned ? 'on' : ''}`} aria-pressed={p.pinned} aria-label={p.pinned ? 'Desafixar' : 'Fixar'} onClick={attempt(() => api.patchProject(p.path, { pinned: !p.pinned }), 'Não foi possível salvar')}>★</button>
      </div>
      <p className="path">{p.path}</p>

      <section>
        <h3>Git · só leitura</h3>
        <div className="gitline">
          {gitBits(p).map((b, i) => <span key={i} className={`gchip ${b.warn ? 'warn' : ''}`}>{b.text}</span>)}
        </div>
      </section>

      {scripts.length > 0 && (
        <section>
          <h3>Scripts</h3>
          <div className="scripts">
            {scripts.map((name) => {
              const running = scriptRunning(p, name, sessions);
              return (
                <button key={name} className={`sb ${running ? 'run' : ''}`} data-testid="script" data-script={name} onClick={() => void runScript(p, name)}>
                  <span>▶ {name}</span>
                  <em>{running ? 'rodando ●' : p.scripts[name]}</em>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h3>Portas ativas</h3>
        {ports.length === 0 ? (
          <p className="sub">Nenhuma porta aberta pelos terminais deste projeto.</p>
        ) : (
          ports.map((pt) => (
            <div key={pt.port} className="port">
              <span>:{pt.port} · {pt.name}</span>
              <a href={`http://localhost:${pt.port}`} target="_blank" rel="noreferrer">abrir ↗</a>
            </div>
          ))
        )}
      </section>

      {p.readme && (
        <section>
          <h3>README</h3>
          <p className="readme">{p.readme}</p>
        </section>
      )}

      <div className="acts">
        <button className="btn" onClick={attempt(() => api.openExternal(p.path, 'vscode'), 'Não foi possível abrir o VSCode')}>VSCode</button>
        <button className="btn ghost" onClick={attempt(() => api.openExternal(p.path, 'explorer'), 'Não foi possível abrir a pasta')}>Pasta</button>
        <button className="btn ghost" onClick={() => void newTerminalTab({ cwd: p.path, projectPath: p.path })}>+ Terminal</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Register the app and add the styles**

In `web/src/apps/registry.tsx`, import `ProjectPanelApp` and add after the Projetos entry:

```tsx
  { id: 'projectPanel', title: 'Projeto', icon: 'info', stage: 'E2', singleton: false, dock: false, size: { w: 0.32, h: 0.9 }, component: ProjectPanelApp },
```

Append to `web/src/styles.css`:

```css
/* ───── E2: project panel ───── */
.panel .ph { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; }
.panel .ph h2 { margin: 0; font-size: 22px; }
.panel .ph .star { margin-left: auto; font-size: 18px; }
.panel .path { color: var(--mute); font-size: 12px; word-break: break-all; margin: 2px 0 12px; }
.gitline { display: flex; flex-wrap: wrap; gap: 8px; }
.gchip { padding: 5px 10px; background: var(--card2); border: 1px solid var(--line); }
.gchip.warn { border-color: rgba(252, 238, 10, 0.35); }
.scripts { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px; }
.sb { display: flex; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); background: var(--card2); color: var(--txt); text-align: left; }
.sb:hover { border-color: rgba(252, 238, 10, 0.45); }
.sb em { font-style: normal; color: var(--mute); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb.run { border-color: rgba(0, 229, 245, 0.5); color: var(--cyan); }
.sb.run em { color: var(--cyan); }
.port { display: flex; justify-content: space-between; padding: 8px 10px; border: 1px solid rgba(0, 229, 245, 0.3); background: rgba(0, 229, 245, 0.05); margin-bottom: 6px; }
.port a { color: var(--cyan); }
.readme { color: var(--sub); border-left: 2px solid var(--line); padding-left: 10px; }
.acts { display: flex; gap: 6px; flex-wrap: wrap; }
```

- [ ] **Step 4: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): project panel with read-only git, script buttons, ports and README"
```

---

### Task 20: Palette actions

**Files:**
- Create: `web/src/projects/actions.ts`
- Modify: `web/src/shell/Shell.tsx`
- Test: `tests/unit/web/project-actions.test.tsx`

**Interfaces:**
- Consumes: `useActions` (E1), `useProjects` (Task 16), `openProject` (Task 17), `runScript`, `newTerminalTab` (Task 18), `useSettings`, `useWorkspaces`.
- Produces:
  - `useProjectActions(): void` — registers `proj:<path>` ("Abrir projeto <nome>"), `script:<path>:<script>` ("Rodar <script> de <nome>"), `term:new` ("Novo terminal aqui") and `keepawake:auto|on|off` ("Manter ligado: automático|ligado|desligado")
  - `activeProject(): Project | null` — the project linked to the active workspace

- [ ] **Step 1: Write the failing test**

Create `tests/unit/web/project-actions.test.tsx`:

```tsx
// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/projects/open.ts', () => ({ openProject: vi.fn() }));
vi.mock('../../../web/src/terminal/actions.ts', () => ({ runScript: vi.fn(), newTerminalTab: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', () => ({ api: { putSettings: vi.fn(async (p: object) => p) } }));

import type { Project } from '../../../shared/types.ts';
import { useActions } from '../../../web/src/actions/registry.ts';
import { activeProject, useProjectActions } from '../../../web/src/projects/actions.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { newTerminalTab, runScript } from '../../../web/src/terminal/actions.ts';
import { useWorkspaces } from '../../../web/src/workspaces/store.ts';

const proj = (name: string, p: Partial<Project> = {}) => ({ path: `C:\\${name}`, name, stack: 'node', scripts: {}, hidden: false, missing: false, workspaceId: null, ...p }) as Project;

beforeEach(() => {
  useActions.setState({ actions: [] });
  useProjects.getState().set({ roots: [], projects: [proj('vp', { scripts: { dev: 'next dev' }, workspaceId: 'ws-vp' }), proj('old', { hidden: true })] });
  useWorkspaces.setState({ activeId: 'ws-vp' });
});

describe('useProjectActions', () => {
  it('registers project, script, terminal and keep-awake actions', async () => {
    renderHook(() => useProjectActions());
    const titles = useActions.getState().actions.map((a) => a.title);
    expect(titles).toEqual(['Abrir projeto vp', 'Rodar dev de vp', 'Novo terminal aqui', 'Manter ligado: automático', 'Manter ligado: ligado', 'Manter ligado: desligado']);
    await useActions.getState().actions.find((a) => a.id === 'script:C:\\vp:dev')!.run();
    expect(runScript).toHaveBeenCalledWith(expect.objectContaining({ name: 'vp' }), 'dev');
    await useActions.getState().actions.find((a) => a.id === 'term:new')!.run();
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: 'C:\\vp', projectPath: 'C:\\vp' });
  });

  it('finds the project of the active workspace', () => {
    expect(activeProject()?.name).toBe('vp');
    useWorkspaces.setState({ activeId: 'geral' });
    expect(activeProject()).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `web/src/projects/actions.ts`**

Run: `npx vitest run tests/unit/web/project-actions.test.tsx` — Expected: FAIL.

```ts
import { useEffect } from 'react';
import type { KeepAwakeMode, Project } from '../../../shared/types.ts';
import { useActions, type Action } from '../actions/registry.ts';
import { useSettings } from '../settings/store.ts';
import { newTerminalTab, runScript } from '../terminal/actions.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { openProject } from './open.ts';
import { useProjects } from './store.ts';

export const KEEP_LABEL: Record<KeepAwakeMode, string> = { auto: 'automático', on: 'ligado', off: 'desligado' };

export function activeProject(): Project | null {
  const id = useWorkspaces.getState().activeId;
  return useProjects.getState().projects.find((p) => p.workspaceId !== null && p.workspaceId === id) ?? null;
}

export function useProjectActions(): void {
  const projects = useProjects((s) => s.projects);
  useEffect(() => {
    const visible = projects.filter((p) => !p.hidden && !p.missing);
    const actions: Action[] = [
      ...visible.map((p) => ({ id: `proj:${p.path}`, title: `Abrir projeto ${p.name}`, group: 'projeto', keywords: p.stack, run: () => openProject(p) })),
      ...visible.flatMap((p) =>
        Object.keys(p.scripts).map((s) => ({ id: `script:${p.path}:${s}`, title: `Rodar ${s} de ${p.name}`, group: 'script', keywords: p.scripts[s], run: () => runScript(p, s) })),
      ),
      {
        id: 'term:new', title: 'Novo terminal aqui', group: 'terminal', keywords: 'shell powershell bash',
        run: () => {
          const here = activeProject();
          return newTerminalTab({ cwd: here?.path, projectPath: here?.path });
        },
      },
      ...(['auto', 'on', 'off'] as const).map((m) => ({
        id: `keepawake:${m}`, title: `Manter ligado: ${KEEP_LABEL[m]}`, group: 'energia', keywords: 'desligar inatividade energia',
        run: () => useSettings.getState().update({ keepAwake: m }),
      })),
    ];
    return useActions.getState().register(actions);
  }, [projects]);
}
```

In `web/src/shell/Shell.tsx`, import `useProjectActions` from `../projects/actions.ts` and call it next to `useCoreActions()`.

Run again — Expected: PASS.

- [ ] **Step 3: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): palette actions to open projects, run scripts, open terminals and switch keep-awake"
```

---

### Task 21: Telemetry app

**Files:**
- Create: `web/src/telemetry/Chart.tsx`
- Create: `web/src/apps/Telemetry.tsx`
- Modify: `web/src/apps/registry.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/telemetry-app.test.tsx`

**Interfaces:**
- Consumes: `useTelemetry` (Task 16), `useProjects`, `procRows`, `gb`, `mb` (Task 17), `api.history`.
- Produces:
  - `toPoints(values: number[], w: number, h: number, max?: number): [number, number][]`
  - `Chart({ series, label, height? })` — canvas line chart, values 0–100
  - `diskLevel(usedPct: number): '' | 'warn' | 'bad'` (≥ 85 warn, ≥ 95 bad)
  - `TelemetryApp` registered as `telemetria`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/web/telemetry-app.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { history: vi.fn(async () => [{ ts: 1, cpu: 20, ramUsed: 5, ramTotal: 10, netRx: 0, netTx: 0 }]) } }));

import { emptyTelemetry } from '../../../shared/types.ts';
import { diskLevel, TelemetryApp } from '../../../web/src/apps/Telemetry.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { toPoints } from '../../../web/src/telemetry/Chart.tsx';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';

const GB = 1024 ** 3;
beforeEach(() => {
  vi.clearAllMocks();
  useProjects.getState().set({ roots: [], projects: [{ path: 'C:\\vp', name: 'varzeapro' } as never] });
  useTelemetry.setState({
    data: emptyTelemetry({ cpu: 23, ramUsed: 9.1 * GB, ramTotal: 16 * GB, cores: [10, 50], netRx: 1.2 * 1024 ** 2, netTx: 0.1 * 1024 ** 2, disks: [{ mount: 'C:', total: 100 * GB, used: 88 * GB }] }),
    procs: { available: true, sessions: { s: { projectPath: 'C:\\vp', cpu: 4, ram: 412 * 1024 ** 2, procs: [{ pid: 1, name: 'node.exe', cpu: 4, ram: 412 * 1024 ** 2, ports: [3000] }] } } },
  });
});
afterEach(cleanup);

describe('toPoints and diskLevel', () => {
  it('maps values to the canvas', () => {
    expect(toPoints([0, 50, 100], 100, 50)).toEqual([[0, 50], [50, 25], [100, 0]]);
    expect(toPoints([150], 100, 50)).toEqual([[0, 0]]);
    expect(toPoints([], 100, 50)).toEqual([]);
    expect([diskLevel(50), diskLevel(85), diskLevel(96)]).toEqual(['', 'warn', 'bad']);
  });
});

describe('TelemetryApp', () => {
  it('shows live cards, cores and project processes', async () => {
    render(<TelemetryApp winId="w" />);
    await act(async () => {});
    expect(screen.getByText('23%')).toBeTruthy();
    expect(screen.getByText('9.1 / 16.0 GB')).toBeTruthy();
    expect(screen.getByText('DISCO C:')).toBeTruthy();
    expect(screen.getByText('88%').closest('.k')!.className).toContain('warn');
    expect(screen.getByText('↓1.2')).toBeTruthy();
    expect(screen.getByLabelText('Uso por núcleo').children).toHaveLength(2);
    expect(screen.getByText('varzeapro')).toBeTruthy();
    expect(screen.getByRole('link', { name: ':3000' }).getAttribute('href')).toBe('http://localhost:3000');
    expect(screen.queryByText('TEMPERATURA')).toBeNull();
  });

  it('loads history per range', async () => {
    render(<TelemetryApp winId="w" />);
    await act(async () => {});
    expect(api.history).toHaveBeenCalledWith('1h');
    fireEvent.click(screen.getByRole('button', { name: '24 h' }));
    await act(async () => {});
    expect(api.history).toHaveBeenLastCalledWith('24h');
  });

  it('says when processes are unavailable', () => {
    useTelemetry.setState({ procs: { available: false, sessions: {} } });
    render(<TelemetryApp winId="w" />);
    expect(screen.getByText(/Processos indisponíveis/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement the chart**

Run: `npx vitest run tests/unit/web/telemetry-app.test.tsx` — Expected: FAIL.

`web/src/telemetry/Chart.tsx`:

```tsx
import { useEffect, useRef } from 'react';

export type Series = { values: number[]; color: string };

export function toPoints(values: number[], w: number, h: number, max = 100): [number, number][] {
  if (values.length === 0) return [];
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const r = (n: number) => Math.round(n * 10) / 10;
  return values.map((v, i) => [r(i * step), r(h - (Math.max(0, Math.min(max, v)) / max) * h)]);
}

export function Chart({ series, label, height = 140 }: { series: Series[]; label: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const draw = () => {
      const ctx = c.getContext('2d');
      if (!ctx) return; // jsdom
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(0, Math.round(h * f) + 0.5);
        ctx.lineTo(w, Math.round(h * f) + 0.5);
        ctx.stroke();
      }
      for (const s of series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        toPoints(s.values, w, h - 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y + 2) : ctx.lineTo(x, y + 2)));
        ctx.stroke();
      }
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [series]);
  return <canvas ref={ref} className="chart" style={{ height }} role="img" aria-label={label} />;
}
```

- [ ] **Step 3: Implement `web/src/apps/Telemetry.tsx`**

```tsx
import { useEffect, useMemo, useState } from 'react';
import type { Disk, HistoryRange, Sample } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { gb, mb, procRows } from '../projects/format.ts';
import { useProjects } from '../projects/store.ts';
import { Chart } from '../telemetry/Chart.tsx';
import { useTelemetry } from '../telemetry/store.ts';

const RANGES: { id: HistoryRange; label: string }[] = [
  { id: '5m', label: '5 min' },
  { id: '1h', label: '1 h' },
  { id: '24h', label: '24 h' },
];
const CYAN = '#00e5f5';
const YELLOW = '#fcee0a';
const gbn = (b: number) => (b / 1024 ** 3).toFixed(1);
const mbs = (b: number) => (b / 1024 ** 2).toFixed(1);

export const diskLevel = (usedPct: number): '' | 'warn' | 'bad' => (usedPct >= 95 ? 'bad' : usedPct >= 85 ? 'warn' : '');
const fullest = (disks: Disk[] | null): Disk | null =>
  disks && disks.length > 0 ? [...disks].sort((a, b) => b.used / b.total - a.used / a.total)[0] : null;

function Card({ label, value, hint, level = '' }: { label: string; value: string; hint: string; level?: string }) {
  return (
    <div className={`k ${level}`}>
      <small>{label}</small>
      <b>{value}</b>
      <span className="hint">{hint}</span>
    </div>
  );
}

export function TelemetryApp(_: { winId: string }) {
  const data = useTelemetry((s) => s.data);
  const procs = useTelemetry((s) => s.procs);
  const projects = useProjects((s) => s.projects);
  const [range, setRange] = useState<HistoryRange>('1h');
  const [hist, setHist] = useState<Sample[]>([]);
  const [histError, setHistError] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.history(range).then(
        (rows) => {
          if (!alive) return;
          setHist(rows);
          setHistError(false);
        },
        () => {
          if (alive) setHistError(true);
        },
      );
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range]);

  const series = useMemo(
    () => [
      { values: hist.map((s) => s.cpu), color: CYAN },
      { values: hist.map((s) => (s.ramUsed / s.ramTotal) * 100), color: YELLOW },
    ],
    [hist],
  );
  const disk = fullest(data?.disks ?? null);
  const diskPct = disk ? Math.round((disk.used / disk.total) * 100) : 0;
  const rows = procRows(procs, projects).sort((a, b) => b.ram - a.ram);
  const rangeLabel = RANGES.find((r) => r.id === range)!.label;

  return (
    <div className="app telemetry">
      <div className="kcards">
        <Card label="CPU" value={data ? `${data.cpu}%` : '--'} hint={data ? `${data.cores.length} núcleos` : ''} />
        <Card label="RAM" value={data ? `${Math.round((data.ramUsed / data.ramTotal) * 100)}%` : '--'} hint={data ? `${gbn(data.ramUsed)} / ${gbn(data.ramTotal)} GB` : ''} />
        <Card label={disk ? `DISCO ${disk.mount}` : 'DISCO'} value={disk ? `${diskPct}%` : '--'} hint={disk ? `${gb(disk.total - disk.used)} livres` : 'indisponível'} level={disk ? diskLevel(diskPct) : ''} />
        <Card label="REDE" value={data?.netRx != null ? `↓${mbs(data.netRx)}` : '--'} hint={data?.netTx != null ? `↑${mbs(data.netTx)} MB/s` : 'indisponível'} />
        {data?.tempC != null && <Card label="TEMPERATURA" value={`${data.tempC}°C`} hint="sensor da placa" />}
      </div>

      <div className="rng">
        {RANGES.map((r) => (
          <button key={r.id} className={range === r.id ? 'act' : ''} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>
        ))}
        <em><span style={{ color: CYAN }}>── CPU</span> · <span style={{ color: YELLOW }}>── RAM</span></em>
      </div>
      {histError ? <p className="sub">Histórico indisponível.</p> : <Chart series={series} label={`CPU e RAM, últimos ${rangeLabel}`} />}

      {data && (
        <div className="cores" aria-label="Uso por núcleo">
          {data.cores.map((c, i) => <i key={i} title={`Núcleo ${i + 1}: ${c}%`} style={{ ['--h' as string]: `${c}%` }} />)}
        </div>
      )}

      <h3>Processos dos projetos</h3>
      {procs && !procs.available && <p className="sub">Processos indisponíveis no momento (o PowerShell não respondeu).</p>}
      {rows.length === 0 ? (
        <p className="sub">Nenhum processo rodando nos terminais do DEVHUB.</p>
      ) : (
        <table className="ptable">
          <thead>
            <tr><th>Projeto</th><th>Processo</th><th>CPU</th><th>RAM</th><th>Portas</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.project}</td>
                <td>{r.name}</td>
                <td>{r.cpu}%</td>
                <td>{mb(r.ram)}</td>
                <td>{r.ports.length === 0 ? '—' : r.ports.map((p) => <a key={p} href={`http://localhost:${p}`} target="_blank" rel="noreferrer">:{p}</a>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Register the app and add the styles**

In `web/src/apps/registry.tsx`, import `TelemetryApp` and replace the `future('telemetria', …)` entry with:

```tsx
  { id: 'telemetria', title: 'Telemetria', icon: 'pulse', stage: 'E2', singleton: true, size: { w: 0.5, h: 0.78 }, component: TelemetryApp },
```

Append to `web/src/styles.css`:

```css
/* ───── E2: telemetry ───── */
.kcards { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.k { padding: 10px; border: 1px solid var(--line); background: var(--card2); }
.k small { display: block; color: var(--mute); font-size: 12px; }
.k b { font: 700 22px var(--head); }
.k .hint { display: block; font-size: 12px; color: var(--sub); }
.k.warn b { color: var(--y); }
.k.bad b { color: var(--red); }
.rng { display: flex; align-items: center; gap: 4px; margin: 14px 0 6px; }
.rng button { padding: 4px 10px; border: 1px solid var(--line); color: var(--sub); font-size: 12px; }
.rng button.act { background: var(--y); color: #0b0508; border-color: var(--y); }
.rng em { margin-left: auto; font-style: normal; font-size: 12px; color: var(--mute); }
.chart { display: block; width: 100%; background: #050205; border: 1px solid var(--line); }
.cores { display: grid; grid-template-columns: repeat(auto-fill, minmax(14px, 1fr)); gap: 3px; margin: 8px 0 16px; }
.cores i { position: relative; height: 26px; background: rgba(255, 255, 255, 0.06); }
.cores i::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: var(--h); background: var(--cyan); opacity: 0.8; transition: height 0.6s; }
.ptable { width: 100%; border-collapse: collapse; font-size: 13px; }
.ptable th, .ptable td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: left; }
.ptable th { color: var(--mute); font-weight: 500; }
.ptable a { color: var(--cyan); margin-right: 8px; }
```

- [ ] **Step 5: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS. jsdom prints "Not implemented: HTMLCanvasElement.prototype.getContext" once; that warning is expected.

- [ ] **Step 6: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): Telemetria app with live cards, history chart, cores and project processes"
```

---

### Task 22: Keep-awake chip and settings

**Files:**
- Create: `web/src/shell/KeepAwakeChip.tsx`
- Modify: `web/src/shell/Topbar.tsx`
- Modify: `web/src/apps/Settings.tsx`
- Modify: `web/src/styles.css`
- Test: `tests/unit/web/keepawake-chip.test.tsx`, `tests/unit/web/settings-e2.test.tsx`

**Interfaces:**
- Consumes: `useTelemetry.keepAwake` (Task 16), `useSettings.update`, `api.shells`, `KEEP_LABEL` (Task 20).
- Produces:
  - `keepAwakeView(s: KeepAwakeState | null): { text: string; cls: '' | 'awake' | 'bad'; title: string }`
  - `nextMode(m: KeepAwakeMode): KeepAwakeMode` — `auto → on → off → auto`
  - `KeepAwakeChip` in the topbar (test id `keepawake-chip`)
  - Settings section "Projetos e terminal" (roots, default shell, keep-awake mode)

Chip text (pt-BR, exact): `ligado · auto (N proc)`, `ligado · auto (encerrando)` during the grace period, `ligado · manual`, `desligamento: normal`, `manter ligado falhou`.

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/web/keepawake-chip.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { putSettings: vi.fn(async (p: object) => ({ ...p })) } }));

import type { KeepAwakeState } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { KeepAwakeChip, keepAwakeView, nextMode } from '../../../web/src/shell/KeepAwakeChip.tsx';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';

const st = (p: Partial<KeepAwakeState>): KeepAwakeState => ({ mode: 'auto', active: false, reason: null, procs: 0, error: null, ...p });
afterEach(cleanup);

describe('keepAwakeView', () => {
  it('describes every state', () => {
    expect(keepAwakeView(st({ active: true, reason: 'procs', procs: 2 })).text).toBe('ligado · auto (2 proc)');
    expect(keepAwakeView(st({ active: true, reason: 'grace' })).text).toBe('ligado · auto (encerrando)');
    expect(keepAwakeView(st({ mode: 'on', active: true, reason: 'manual' })).text).toBe('ligado · manual');
    expect(keepAwakeView(st({}))).toMatchObject({ text: 'desligamento: normal', cls: '' });
    expect(keepAwakeView(st({ error: 'parou' }))).toMatchObject({ text: 'manter ligado falhou', cls: 'bad', title: 'parou' });
    expect(keepAwakeView(st({ active: true, reason: 'procs', procs: 1 })).cls).toBe('awake');
    expect([nextMode('auto'), nextMode('on'), nextMode('off')]).toEqual(['on', 'off', 'auto']);
  });
});

describe('KeepAwakeChip', () => {
  it('cycles the mode through the settings', () => {
    useTelemetry.setState({ keepAwake: st({ mode: 'auto' }) });
    render(<KeepAwakeChip />);
    fireEvent.click(screen.getByTestId('keepawake-chip'));
    expect(api.putSettings).toHaveBeenCalledWith({ keepAwake: 'on' });
  });
});
```

Create `tests/unit/web/settings-e2.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { shells: vi.fn(async () => [{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]), putSettings: vi.fn(async (p: object) => p), createNotification: vi.fn() },
}));

import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { SettingsApp } from '../../../web/src/apps/Settings.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

beforeEach(() => { vi.clearAllMocks(); useSettings.setState({ settings: DEFAULT_SETTINGS, loaded: true }); });
afterEach(cleanup);

describe('Settings · Projetos e terminal', () => {
  it('saves roots, the default shell and the keep-awake mode', async () => {
    render(<SettingsApp />);
    await act(async () => {});
    const roots = screen.getByLabelText('Pastas de projetos');
    fireEvent.change(roots, { target: { value: ' C:\\Code \n\nD:\\Work ' } });
    fireEvent.blur(roots);
    expect(api.putSettings).toHaveBeenCalledWith({ projectRoots: ['C:\\Code', 'D:\\Work'] });
    fireEvent.change(screen.getByLabelText('Shell padrão'), { target: { value: 'gitbash' } });
    expect(api.putSettings).toHaveBeenCalledWith({ defaultShell: 'gitbash' });
    fireEvent.change(screen.getByLabelText('Manter o PC ligado'), { target: { value: 'off' } });
    expect(api.putSettings).toHaveBeenCalledWith({ keepAwake: 'off' });
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/web/keepawake-chip.test.tsx tests/unit/web/settings-e2.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `web/src/shell/KeepAwakeChip.tsx`**

```tsx
import type { KeepAwakeMode, KeepAwakeState } from '../../../shared/types.ts';
import { KEEP_LABEL } from '../projects/actions.ts';
import { useSettings } from '../settings/store.ts';
import { useTelemetry } from '../telemetry/store.ts';

export const nextMode = (m: KeepAwakeMode): KeepAwakeMode => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto');

export function keepAwakeView(s: KeepAwakeState | null): { text: string; cls: '' | 'awake' | 'bad'; title: string } {
  if (!s) return { text: 'desligamento: --', cls: '', title: 'Estado do manter ligado ainda desconhecido' };
  if (s.error) return { text: 'manter ligado falhou', cls: 'bad', title: s.error };
  if (s.active) {
    const text = s.mode === 'on' ? 'ligado · manual' : s.reason === 'grace' ? 'ligado · auto (encerrando)' : `ligado · auto (${s.procs} proc)`;
    return { text, cls: 'awake', title: 'O PC não desliga por inatividade enquanto isto estiver ativo' };
  }
  return { text: 'desligamento: normal', cls: '', title: 'O desligamento por inatividade funciona normalmente' };
}

export function KeepAwakeChip() {
  const state = useTelemetry((s) => s.keepAwake);
  const mode = useSettings((s) => s.settings.keepAwake);
  const view = keepAwakeView(state);
  const next = nextMode(state?.mode ?? mode);
  return (
    <button
      className={`chip ka ${view.cls}`}
      data-testid="keepawake-chip"
      title={`${view.title}. Modo: ${KEEP_LABEL[state?.mode ?? mode]}. Clique para mudar para ${KEEP_LABEL[next]}.`}
      aria-label={`Manter ligado: ${view.text}. Clique para mudar para ${KEEP_LABEL[next]}`}
      onClick={() => void useSettings.getState().update({ keepAwake: next })}
    >
      <span aria-hidden="true">◉</span> {view.text}
    </button>
  );
}
```

In `web/src/shell/Topbar.tsx`, import `KeepAwakeChip` from `./KeepAwakeChip.tsx` and place `<KeepAwakeChip />` right after the RAM chip.

Append to `web/src/styles.css`:

```css
.chip.ka { cursor: pointer; }
.chip.ka.awake { border-color: rgba(0, 229, 245, 0.5); color: var(--cyan); }
.chip.ka.bad { border-color: rgba(255, 77, 109, 0.6); color: var(--red); }
.field { display: flex; flex-direction: column; gap: 6px; padding: 9px 0; border-bottom: 1px solid var(--line); }
.field textarea { background: #000; border: 1px solid var(--line); padding: 6px 8px; color: var(--txt); font: inherit; resize: vertical; }
```

- [ ] **Step 4: Add the settings section**

In `web/src/apps/Settings.tsx`, add these imports and the component, then render `<ProjectsSettings />` right after the "Movimento e boot" section:

```tsx
import { useEffect } from 'react';
import type { KeepAwakeMode, ShellId, ShellOption } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

function ProjectsSettings() {
  const { settings, update } = useSettings();
  const [shells, setShells] = useState<ShellOption[]>([]);
  useEffect(() => {
    void api.shells().then(setShells, () => setShells([]));
  }, []);
  const joined = settings.projectRoots.join('\n');
  return (
    <section>
      <h3>Projetos e terminal</h3>
      <label className="field">
        <span>Pastas de projetos, uma por linha. Vazio usa Desktop\Codigos.</span>
        <textarea
          key={joined}
          rows={3}
          defaultValue={joined}
          aria-label="Pastas de projetos"
          onBlur={(e) => {
            const roots = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (roots.join('\n') !== joined) void update({ projectRoots: roots });
          }}
        />
      </label>
      <label className="row">
        <span>Shell padrão</span>
        <select aria-label="Shell padrão" value={settings.defaultShell ?? ''} onChange={(e) => void update({ defaultShell: (e.target.value || null) as ShellId | null })}>
          <option value="">Automático</option>
          {shells.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="row">
        <span>Manter o PC ligado</span>
        <select aria-label="Manter o PC ligado" value={settings.keepAwake} onChange={(e) => void update({ keepAwake: e.target.value as KeepAwakeMode })}>
          <option value="auto">Automático (enquanto um projeto roda)</option>
          <option value="on">Sempre</option>
          <option value="off">Nunca</option>
        </select>
      </label>
    </section>
  );
}
```

The shell `<select>` shows "Gitbash" only after `api.shells()` resolves, so the test waits with `act` before changing it.

- [ ] **Step 5: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src tests/unit/web
git commit -m "feat(web): keep-awake chip in the topbar and the Projetos e terminal settings"
```
