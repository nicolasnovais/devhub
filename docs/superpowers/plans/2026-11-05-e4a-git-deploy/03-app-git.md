# Part 3 · Git app (Tasks 11–13)

Web tests mirror `tests/unit/web/files-app.test.tsx`: `vi.mock` the `api` object from `web/src/lib/api.ts`, render with Testing Library, reset the store in `beforeEach`. Style with the tokens in `web/src/styles.css` (`--y`, `--cyan`, `--red`, `--line`, `--card`, `--sub`) and existing classes (`app`, `btn`, `btn ghost`, `btn danger`, `sub`, `path`). Body text stays at 13px or more. Yellow marks pending work and red marks danger.

### Task 11: API client, store, app shell and entry points

**Files:**
- Modify: `web/src/lib/api.ts`, `web/src/lib/live.ts`, `web/src/apps/registry.tsx`, `web/src/apps/ProjectPanel.tsx`, `web/src/projects/actions.ts`, `web/src/styles.css`
- Create: `web/src/git/store.ts`, `web/src/git/open.ts`, `web/src/apps/Git.tsx`
- Test: `tests/unit/web/git-store.test.ts`, `tests/unit/web/git-app.test.tsx`; update `tests/unit/web/apps.test.tsx`

**Interfaces:**
- Produces:
  - `api.git*` and `api.deploy*` methods below
  - `useGit` store: `{ path, tab, status, error, busy, progress, selected, diff, select(path), setTab(t), refresh(), pick(file, staged), run(label, fn) }`
  - `openGit(path?: string): void`
  - `GitTab = 'changes' | 'history' | 'branches' | 'deploy'`

- [ ] **Step 1: Add the API methods** to `web/src/lib/api.ts`

```ts
  gitStatus: (path: string) => req<GitStatus>('GET', `/api/git/status?path=${enc(path)}`),
  gitDiff: (path: string, file: string, staged: boolean) => req<GitDiff>('GET', `/api/git/diff?path=${enc(path)}&file=${enc(file)}&staged=${staged}`),
  gitStage: (path: string, files: string[]) => req<void>('POST', '/api/git/stage', { path, files }),
  gitUnstage: (path: string, files: string[]) => req<void>('POST', '/api/git/unstage', { path, files }),
  gitStageHunk: (path: string, file: string, hunk: number, diffHash: string) => req<void>('POST', '/api/git/stage-hunk', { path, file, hunk, diffHash }),
  gitUnstageHunk: (path: string, file: string, hunk: number, diffHash: string) => req<void>('POST', '/api/git/unstage-hunk', { path, file, hunk, diffHash }),
  gitCommit: (path: string, message: string) => req<GitOutput>('POST', '/api/git/commit', { path, message }),
  gitPushPreview: (path: string) => req<PushPreview>('GET', `/api/git/push-preview?path=${enc(path)}`),
  gitPush: (path: string, confirmName?: string) => req<GitOutput>('POST', '/api/git/push', { path, ...(confirmName === undefined ? {} : { confirmName }) }),
  gitPull: (path: string) => req<GitOutput>('POST', '/api/git/pull', { path }),
  gitFetch: (path: string) => req<GitOutput>('POST', '/api/git/fetch', { path }),
  gitLog: (path: string, skip: number) => req<GitCommit[]>('GET', `/api/git/log?path=${enc(path)}&skip=${skip}`),
  gitShow: (path: string, hash: string) => req<GitCommitDetail>('GET', `/api/git/show?path=${enc(path)}&hash=${hash}`),
  gitBranches: (path: string) => req<GitBranch[]>('GET', `/api/git/branches?path=${enc(path)}`),
  gitCreateBranch: (path: string, name: string, from?: string) => req<void>('POST', '/api/git/branch', { path, name, ...(from ? { from } : {}) }),
  gitSwitch: (path: string, name: string) => req<void>('POST', '/api/git/switch', { path, name }),
  deployToken: () => req<TokenInfo>('GET', '/api/deploy/token'),
  deploySetToken: (token: string) => req<TokenInfo>('PUT', '/api/deploy/token', { token }),
  deployClearToken: () => req<void>('DELETE', '/api/deploy/token'),
  deployProjects: (path: string) => req<{ projects: VercelProject[]; suggested: string | null }>('GET', `/api/deploy/projects?path=${enc(path)}`),
  deployLink: (path: string) => req<DeployLink>('GET', `/api/deploy/link?path=${enc(path)}`),
  deploySetLink: (l: Omit<DeployLink, 'projectPath'> & { path: string }) => req<DeployLink>('PUT', '/api/deploy/link', l),
  deployments: (path: string) => req<DeploymentsInfo>('GET', `/api/deploy/deployments?path=${enc(path)}`),
  deployLog: (path: string, id: string) => req<{ log: string }>('GET', `/api/deploy/deployments/${enc(id)}/log?path=${enc(path)}`),
  migrations: (path: string) => req<MigrationsInfo>('GET', `/api/deploy/migrations?path=${enc(path)}`),
  markMigration: (path: string, file?: string) => req<void>('PUT', '/api/deploy/migrations/mark', { path, ...(file ? { file } : {}) }),
  unmarkMigration: (path: string, file: string) => req<void>('DELETE', '/api/deploy/migrations/mark', { path, file }),
```

- [ ] **Step 2: Write the failing store test** `tests/unit/web/git-store.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../web/src/lib/api.ts';

const status = (o = {}) => ({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, hasOrigin: true, hasCommits: true, operation: null, staged: [], unstaged: [{ path: 'a.ts', oldPath: null, status: 'M' }], untracked: [], conflicted: [], ...o });
const api = vi.hoisted(() => ({ gitStatus: vi.fn(), gitDiff: vi.fn(), gitFetch: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const { useGit, FETCH_EVERY } = await import('../../../web/src/git/store.ts');

beforeEach(() => {
  vi.clearAllMocks();
  api.gitStatus.mockResolvedValue(status());
  api.gitDiff.mockResolvedValue({ file: 'a.ts', hunks: [] });
  api.gitFetch.mockResolvedValue({ output: '' });
  useGit.getState().clear();
});

describe('git store', () => {
  it('loads status on select and fetches at most once per interval', async () => {
    await useGit.getState().select('C:\\p');
    expect(useGit.getState().status?.branch).toBe('main');
    expect(api.gitFetch).toHaveBeenCalledTimes(1);
    await useGit.getState().select('C:\\q');
    await useGit.getState().select('C:\\p');
    expect(api.gitFetch).toHaveBeenCalledTimes(2);
    expect(FETCH_EVERY).toBe(300_000);
  });

  it('does not fetch a repository without origin', async () => {
    api.gitStatus.mockResolvedValue(status({ hasOrigin: false }));
    await useGit.getState().select('C:\\z');
    expect(api.gitFetch).not.toHaveBeenCalled();
  });

  it('ignores a status that arrives after the selection moved on', async () => {
    let release!: (v: unknown) => void;
    api.gitStatus.mockReturnValueOnce(new Promise((f) => { release = f; }));
    const first = useGit.getState().select('C:\\a');
    await useGit.getState().select('C:\\b');
    release(status({ branch: 'late' }));
    await first;
    expect(useGit.getState().status?.branch).toBe('main');
  });

  it('drops the selection when the file leaves the list', async () => {
    await useGit.getState().select('C:\\p');
    await useGit.getState().pick('a.ts', false);
    api.gitStatus.mockResolvedValue(status({ unstaged: [] }));
    await useGit.getState().refresh();
    expect(useGit.getState().selected).toBeNull();
    expect(useGit.getState().diff).toBeNull();
  });

  it('run reports an error with the git output and always clears busy', async () => {
    await useGit.getState().select('C:\\p');
    await useGit.getState().run('Commit', async () => { throw new ApiError(400, 'falhou', { output: 'hook-says-no' }); });
    expect(useGit.getState()).toMatchObject({ busy: null, error: { title: 'Commit', message: 'falhou', output: 'hook-says-no' } });
  });
});
```

- [ ] **Step 3: Run it.** Expected: FAIL, module not found.

- [ ] **Step 4: Implement** `web/src/git/store.ts`

```ts
import { create } from 'zustand';
import type { GitDiff, GitStatus } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';

export type GitTab = 'changes' | 'history' | 'branches' | 'deploy';
export const FETCH_EVERY = 300_000;
type Selected = { file: string; staged: boolean };
type GitErr = { title: string; message: string; output: string };

type GitStore = {
  path: string | null;
  tab: GitTab;
  status: GitStatus | null;
  error: GitErr | null;
  busy: string | null;
  progress: string | null;
  selected: Selected | null;
  diff: GitDiff | null;
  clear(): void;
  select(path: string): Promise<void>;
  setTab(t: GitTab): void;
  refresh(): Promise<void>;
  pick(file: string, staged: boolean): Promise<void>;
  /** Runs a write with the busy state, then refreshes. Resolves true when it worked. */
  run(label: string, fn: () => Promise<unknown>): Promise<boolean>;
  dismiss(): void;
};

const lastFetch = new Map<string, number>();
const blank = { path: null, status: null, error: null, busy: null, progress: null, selected: null, diff: null };

export const useGit = create<GitStore>((set, get) => ({
  ...blank,
  tab: 'changes',
  clear() {
    lastFetch.clear();
    set({ ...blank, tab: 'changes' });
  },
  async select(path) {
    set({ path, status: null, selected: null, diff: null, error: null, progress: null });
    await get().refresh();
    const s = get().status;
    const key = path.toLowerCase();
    if (get().path === path && s?.hasOrigin && Date.now() - (lastFetch.get(key) ?? 0) >= FETCH_EVERY) {
      lastFetch.set(key, Date.now());
      await api.gitFetch(path).then(() => get().refresh(), () => {}); // offline is fine; the buttons report errors
    }
  },
  setTab: (tab) => set({ tab }),
  async refresh() {
    const path = get().path;
    if (!path) return;
    let status: GitStatus;
    try {
      status = await api.gitStatus(path);
    } catch (e) {
      if (get().path === path) set({ status: null, error: { title: 'Status', message: e instanceof Error ? e.message : String(e), output: '' } });
      return;
    }
    if (get().path !== path) return; // the selection moved on while this read ran
    set({ status });
    const sel = get().selected;
    if (!sel) return;
    const list = sel.staged ? status.staged : [...status.unstaged, ...status.untracked];
    if (list.some((f) => f.path === sel.file)) await get().pick(sel.file, sel.staged);
    else set({ selected: null, diff: null });
  },
  async pick(file, staged) {
    const path = get().path;
    if (!path) return;
    set({ selected: { file, staged } });
    const diff = await api.gitDiff(path, file, staged).catch(() => null);
    const sel = get().selected;
    if (get().path === path && sel?.file === file && sel.staged === staged) {
      // A refresh must not rebuild the merge view when nothing changed.
      if (!diff || diff.diffHash !== get().diff?.diffHash || diff.newText !== get().diff?.newText) set({ diff });
    }
  },
  async run(label, fn) {
    set({ busy: label, error: null, progress: null });
    try {
      await fn();
      return true;
    } catch (e) {
      const output = e instanceof ApiError ? ((e.data as { output?: string } | null)?.output ?? '') : '';
      set({ error: { title: label, message: e instanceof Error ? e.message : String(e), output } });
      return false;
    } finally {
      set({ busy: null });
      await get().refresh();
    }
  },
  dismiss: () => set({ error: null }),
}));
```

`web/src/git/open.ts`

```ts
import { useWm } from '../wm/store.ts';
import { useGit } from './store.ts';

export function openGit(path?: string): void {
  useWm.getState().open('git', { singleton: true, size: { w: 0.72, h: 0.82 }, props: {} });
  if (path) void useGit.getState().select(path);
}
```

Check how `wm.open` behaves for a singleton that already exists (see `web/src/wm/store.ts`): it must focus and restore the window.

In `web/src/lib/live.ts`:

```ts
    case 'git:progress':
      if (samePath(useGit.getState().path, e.data.path)) useGit.setState({ progress: e.data.line });
      break;
    case 'deploy:updated':
      useDeploy.getState().updated(e.data.path);
      break;
```

and in the `projects` case: `if (useGit.getState().path) void useGit.getState().refresh();`. `useDeploy` arrives in Task 14; until then add only `git:progress`, and Task 14 adds the other case.

- [ ] **Step 5: Write the failing app test** `tests/unit/web/git-app.test.tsx`

Mock `api` with `gitStatus`, `gitFetch`, `gitDiff`. Seed `useProjects` with `alpha` (`hasGit: true`, `git: { changed: 2, ahead: 1, ... }`), `beta` (clean) and `gamma` (`hasGit: false`).

```tsx
describe('GitApp shell', () => {
  it('lists repositories with pending ones first and hides folders without git', () => {
    render(<GitApp winId="w" />);
    const rows = screen.getAllByTestId('git-repo');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('alpha'), expect.stringContaining('beta')]);
  });

  it('selects a repository and shows the branch', async () => {
    render(<GitApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('git-repo')[0]);
    expect(await screen.findByTestId('git-branch')).toHaveTextContent('main');
  });

  it('shows the empty state before a choice', () => {
    render(<GitApp winId="w" />);
    expect(screen.getByText('Escolha um repositório')).toBeTruthy();
  });

  it('switches tabs', async () => {
    render(<GitApp winId="w" />);
    fireEvent.click(screen.getAllByTestId('git-repo')[0]);
    fireEvent.click(await screen.findByRole('tab', { name: 'Histórico' }));
    expect(useGit.getState().tab).toBe('history');
  });
});
```

If the test setup has no `toHaveTextContent`, use `.textContent`, as other web tests do.

- [ ] **Step 6: Implement** `web/src/apps/Git.tsx`

```tsx
import { useEffect, useMemo } from 'react';
import type { Project } from '../../../shared/types.ts';
import { Branches } from '../git/Branches.tsx';
import { Changes } from '../git/Changes.tsx';
import { History } from '../git/History.tsx';
import { useGit, type GitTab } from '../git/store.ts';
import { SyncBar } from '../git/SyncBar.tsx';
import { useProjects } from '../projects/store.ts';

const TABS: [GitTab, string][] = [['changes', 'Alterações'], ['history', 'Histórico'], ['branches', 'Branches'], ['deploy', 'Deploy']];
const pending = (p: Project) => (p.git ? p.git.changed + p.git.untracked + p.git.ahead + p.git.behind : 0);

export function GitApp(_: { winId: string }) {
  const projects = useProjects((s) => s.projects);
  const { path, tab, setTab, select, refresh } = useGit();
  const repos = useMemo(
    () => projects.filter((p) => p.hasGit && !p.hidden && !p.missing).sort((a, b) => Number(pending(b) > 0) - Number(pending(a) > 0) || a.name.localeCompare(b.name)),
    [projects],
  );
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  return (
    <div className="app git">
      <aside className="git-repos" aria-label="Repositórios">
        {repos.map((p) => (
          <button key={p.path} data-testid="git-repo" className={`git-repo ${p.path === path ? 'on' : ''}`} onClick={() => void select(p.path)}>
            <span>{p.name}</span>
            {pending(p) > 0 && <small>{p.git!.changed + p.git!.untracked} ↑{p.git!.ahead} ↓{p.git!.behind}</small>}
          </button>
        ))}
      </aside>
      {!path ? (
        <div className="git-empty"><h3>Escolha um repositório</h3></div>
      ) : (
        <main className="git-main">
          <SyncBar />
          <div role="tablist" className="git-tabs">
            {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === 'changes' && <Changes />}
          {tab === 'history' && <History />}
          {tab === 'branches' && <Branches />}
          {tab === 'deploy' && <p className="sub">Deploy chega na tarefa 14.</p>}
        </main>
      )}
    </div>
  );
}
```

For this task, create minimal `Changes.tsx`, `History.tsx`, `Branches.tsx` and `SyncBar.tsx` so the app compiles: each exports its component and renders `<div className="git-pane" />`. `SyncBar` also renders `<span data-testid="git-branch">{status?.branch ?? 'HEAD destacado'}</span>`. Tasks 12–14 replace them, including the deploy line above.

Add styles to `web/src/styles.css`: `.git` as a two-column grid (220px sidebar), `.git-repo` rows, `.git-repo.on` with a `--y` left border, `.git-main` as a flex column, `.git-tabs` with `aria-selected` underline in `--y`.

Register in `web/src/apps/registry.tsx`, replacing the `future('git', …)` line:

```ts
  { id: 'git', title: 'Git & Deploy', icon: 'branch', stage: 'E4', singleton: true, size: { w: 0.72, h: 0.82 }, component: GitApp },
```

In `tests/unit/web/apps.test.tsx`, point the placeholder test at `missoes` (heading `Missões`), and add `expect(appById('git')).toMatchObject({ stage: 'E4', singleton: true })` without `future`.

In `web/src/apps/ProjectPanel.tsx`, after the Arquivos button: `{p.hasGit && <button className="btn ghost" onClick={() => openGit(p.path)}>Git</button>}`.

In `web/src/projects/actions.ts`, add to the list:

```ts
      ...visible.filter((p) => p.hasGit).map((p) => ({ id: `git:${p.path}`, title: `Git: ${p.name}`, group: 'git', keywords: 'commit push deploy branch', run: () => openGit(p.path) })),
```

- [ ] **Step 7: Run** `npx vitest run tests/unit/web/git-store.test.ts tests/unit/web/git-app.test.tsx tests/unit/web/apps.test.tsx tests/unit/web/project-panel.test.tsx tests/unit/web/project-actions.test.tsx`, then `npm run typecheck`. Expected: PASS.

- [ ] **Step 8: Commit** `feat(web): Git & Deploy app shell, store and entry points`

---

### Task 12: Alterações tab

**Files:**
- Modify: `web/src/git/Changes.tsx`, `web/src/styles.css`
- Create: `web/src/git/DiffPane.tsx`, `web/src/git/CommitBox.tsx`
- Test: `tests/unit/web/git-changes.test.tsx`

**Interfaces:**
- Consumes: `useGit`, `api.gitStage/Unstage/StageHunk/UnstageHunk/Commit`, `viewerExtensions` from `web/src/files/editor/setup.ts`.
- Produces: `Changes`, `CommitBox`; `DiffPane` is default-exported and lazy-loaded.

- [ ] **Step 1: Write the failing test** `tests/unit/web/git-changes.test.tsx`

Mock `api`, and mock `web/src/git/DiffPane.tsx` with a stub that renders `<div data-testid="merge" />`, since CodeMirror needs layout. Seed `useGit.setState({ path: 'C:\\p', status, ... })`.

```tsx
const status = {
  branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, hasOrigin: true, hasCommits: true, operation: null,
  staged: [{ path: 's.ts', oldPath: null, status: 'M' }],
  unstaged: [{ path: 'u.ts', oldPath: null, status: 'M' }],
  untracked: [{ path: 'n.ts', oldPath: null, status: '?' }],
  conflicted: [],
};
const diff = { file: 'u.ts', staged: false, binary: false, tooLarge: false, wholeOnly: false, oldText: 'a', newText: 'b', hunks: [{ index: 0, header: '@@ -1 +1 @@' }], diffHash: 'h' };

describe('Changes', () => {
  it('lists staged and unstaged groups, with untracked among the unstaged', () => {
    render(<Changes />);
    expect(within(screen.getByTestId('git-staged')).getByText('s.ts')).toBeTruthy();
    expect(within(screen.getByTestId('git-unstaged')).getByText('u.ts')).toBeTruthy();
    expect(within(screen.getByTestId('git-unstaged')).getByText('n.ts')).toBeTruthy();
  });

  it('stages and unstages a file', async () => {
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage u.ts' }));
    await waitFor(() => expect(api.gitStage).toHaveBeenCalledWith('C:\\p', ['u.ts']));
    fireEvent.click(screen.getByRole('button', { name: 'Unstage s.ts' }));
    await waitFor(() => expect(api.gitUnstage).toHaveBeenCalledWith('C:\\p', ['s.ts']));
  });

  it('stages everything with one button', async () => {
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage tudo' }));
    await waitFor(() => expect(api.gitStage).toHaveBeenCalledWith('C:\\p', ['u.ts', 'n.ts']));
  });

  it('stages a hunk with its index and hash', async () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff });
    render(<Changes />);
    fireEvent.click(screen.getByRole('button', { name: 'Stage trecho 1' }));
    await waitFor(() => expect(api.gitStageHunk).toHaveBeenCalledWith('C:\\p', 'u.ts', 0, 'h'));
  });

  it('offers no hunk buttons on whole-only diffs and explains binary files', () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff: { ...diff, wholeOnly: true, binary: true, hunks: [] } });
    render(<Changes />);
    expect(screen.queryByRole('button', { name: /trecho/ })).toBeNull();
    expect(screen.getByText('Arquivo binário: só stage inteiro.')).toBeTruthy();
  });

  it('warns about a too large diff', () => {
    useGit.setState({ selected: { file: 'u.ts', staged: false }, diff: { ...diff, wholeOnly: true, tooLarge: true, hunks: [] } });
    render(<Changes />);
    expect(screen.getByText('Diff acima de 1 MB: só stage inteiro.')).toBeTruthy();
  });
});

describe('CommitBox', () => {
  it('needs a message and something staged', () => {
    useGit.setState({ status: { ...status, staged: [] } });
    render(<CommitBox />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'x' } });
    expect((screen.getByRole('button', { name: 'Commit' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('warns past 72 characters in the title only', () => {
    render(<CommitBox />);
    const box = screen.getByLabelText('Mensagem do commit');
    fireEvent.change(box, { target: { value: `t\n${'b'.repeat(100)}` } });
    expect(screen.queryByText(/acima de 72/)).toBeNull();
    fireEvent.change(box, { target: { value: 'b'.repeat(73) } });
    expect(screen.getByText(/acima de 72/)).toBeTruthy();
  });

  it('commits with Ctrl+Enter and clears the box', async () => {
    api.gitCommit.mockResolvedValue({ output: '' });
    render(<CommitBox />);
    const box = screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'feat: x' } });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(api.gitCommit).toHaveBeenCalledWith('C:\\p', 'feat: x'));
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('keeps the message and shows the hook output on failure', async () => {
    api.gitCommit.mockRejectedValue(new ApiError(400, 'falhou', { output: 'hook-says-no' }));
    render(<><CommitBox /><GitError /></>);
    const box = screen.getByLabelText('Mensagem do commit') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'feat: x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/hook-says-no/)).toBeTruthy();
    expect(box.value).toBe('feat: x');
  });

  it('is blocked during an operation and on a detached head', () => {
    useGit.setState({ status: { ...status, operation: 'merge' } });
    render(<CommitBox />);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), { target: { value: 'x' } });
    expect((screen.getByRole('button', { name: 'Commit' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Implement** `web/src/git/CommitBox.tsx`

```tsx
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { useGit } from './store.ts';

export const locked = (s: { operation: unknown; branch: string | null; hasCommits: boolean } | null): boolean =>
  !s || s.operation !== null || (s.branch === null && s.hasCommits);

export function GitError() {
  const { error, dismiss } = useGit();
  if (!error) return null;
  return (
    <div className="git-error" role="alert">
      <strong>{error.title}: {error.message}</strong>
      {error.output && <pre>{error.output}</pre>}
      <button className="btn ghost" onClick={dismiss}>Fechar</button>
    </div>
  );
}

export function CommitBox() {
  const { path, status, busy, run } = useGit();
  const [message, setMessage] = useState('');
  const title = message.split('\n')[0];
  const ready = !!message.trim() && !!status?.staged.length && !locked(status) && !busy;
  const commit = async () => {
    if (!ready || !path) return;
    if (await run('Commit', () => api.gitCommit(path, message))) setMessage('');
  };
  return (
    <div className="git-commit">
      <textarea
        aria-label="Mensagem do commit" rows={3} placeholder="Mensagem do commit" value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.ctrlKey) void commit();
        }}
      />
      <div className="git-commit-row">
        <small className={title.length > 72 ? 'warn' : ''}>{title.length}{title.length > 72 ? ' caracteres: título acima de 72' : ''}</small>
        <button className="btn" disabled={!ready} onClick={() => void commit()}>Commit</button>
      </div>
    </div>
  );
}
```

`web/src/git/DiffPane.tsx`

```tsx
import { MergeView } from '@codemirror/merge';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from '../files/editor/setup.ts';

export default function DiffPane({ oldText, newText, file }: { oldText: string; newText: string; file: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ext = file.includes('.') ? file.split('.').pop()! : '';
  useEffect(() => {
    if (!host.current) return;
    const mv = new MergeView({
      a: { doc: oldText, extensions: viewerExtensions(ext) },
      b: { doc: newText, extensions: viewerExtensions(ext) },
      parent: host.current, highlightChanges: true, gutter: true,
    });
    return () => mv.destroy();
  }, [oldText, newText, ext]);
  return <div className="diff-body" ref={host} />;
}
```

Check `viewerExtensions`' parameter in `web/src/files/editor/setup.ts` (with or without the dot) and pass the same form `Diff.tsx` gets.

`web/src/git/Changes.tsx`

```tsx
import { lazy, Suspense } from 'react';
import type { GitFile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { CommitBox, GitError } from './CommitBox.tsx';
import { useGit } from './store.ts';

const DiffPane = lazy(() => import('./DiffPane.tsx'));

function FileRow({ f, staged }: { f: GitFile; staged: boolean }) {
  const { path, selected, pick, run, busy } = useGit();
  const on = selected?.file === f.path && selected.staged === staged;
  const act = staged ? 'Unstage' : 'Stage';
  return (
    <li className={on ? 'on' : ''}>
      <button className={`git-file st-${f.status === '?' ? 'u' : f.status.toLowerCase()}`} onClick={() => void pick(f.path, staged)}>
        <b>{f.status === '?' ? 'U' : f.status}</b> <span>{f.path}</span>
      </button>
      <button className="btn ghost" aria-label={`${act} ${f.path}`} disabled={!!busy} onClick={() => void run(act, () => (staged ? api.gitUnstage(path!, [f.path]) : api.gitStage(path!, [f.path])))}>{staged ? '−' : '+'}</button>
    </li>
  );
}

function Diff() {
  const { path, diff, selected, run, busy } = useGit();
  if (!selected) return <p className="sub">Escolha um arquivo para ver o diff.</p>;
  if (!diff) return <p className="sub">Carregando…</p>;
  const { file, staged, diffHash } = diff;
  return (
    <div className="git-diff">
      <h4 className="path">{file}</h4>
      {diff.binary && <p className="sub">Arquivo binário: só stage inteiro.</p>}
      {diff.tooLarge && <p className="sub">Diff acima de 1 MB: só stage inteiro.</p>}
      {!diff.wholeOnly && (
        <ul className="git-hunks">
          {diff.hunks.map((h) => (
            <li key={h.index}>
              <code>{h.header}</code>
              <button
                className="btn ghost" disabled={!!busy} aria-label={`${staged ? 'Unstage' : 'Stage'} trecho ${h.index + 1}`}
                onClick={() => void run('Trecho', () => (staged ? api.gitUnstageHunk(path!, file, h.index, diffHash) : api.gitStageHunk(path!, file, h.index, diffHash)))}
              >{staged ? 'Unstage' : 'Stage'}</button>
            </li>
          ))}
        </ul>
      )}
      {!diff.binary && !diff.tooLarge && <Suspense fallback={<p className="sub">Carregando…</p>}><DiffPane oldText={diff.oldText} newText={diff.newText} file={file} /></Suspense>}
    </div>
  );
}

export function Changes() {
  const { path, status, run, busy } = useGit();
  if (!status) return <div className="git-pane"><GitError /></div>;
  const unstaged = [...status.unstaged, ...status.untracked];
  return (
    <div className="git-pane git-changes">
      <div className="git-lists">
        <GitError />
        {status.conflicted.length > 0 && <ul className="git-conflicts">{status.conflicted.map((f) => <li key={f.path}>{f.path}</li>)}</ul>}
        <section data-testid="git-staged">
          <h4>Staged ({status.staged.length})</h4>
          <ul>{status.staged.map((f) => <FileRow key={f.path} f={f} staged />)}</ul>
        </section>
        <section data-testid="git-unstaged">
          <h4>Não staged ({unstaged.length})</h4>
          {unstaged.length > 0 && <button className="btn ghost" disabled={!!busy} onClick={() => void run('Stage', () => api.gitStage(path!, unstaged.map((f) => f.path)))}>Stage tudo</button>}
          <ul>{unstaged.map((f) => <FileRow key={f.path} f={f} staged={false} />)}</ul>
        </section>
        <CommitBox />
      </div>
      <Diff />
    </div>
  );
}
```

Styles: `.git-changes` as a grid `320px 1fr`; `.git-file` with status colors (`M` yellow, `U` cyan, `A` green `#4ade80`, `D` red, `R` cyan), matching the tree colors of E3; `.git-error` with a `--red` border and a scrollable `pre`; `.git-hunks code` in `--sub`; `.warn` in `--y`.

- [ ] **Step 4: Run it, then `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): Alterações tab with hunks, diff and commit`

---

### Task 13: Sync bar, push dialog, history, branches and special states

**Files:**
- Modify: `web/src/git/SyncBar.tsx`, `web/src/git/History.tsx`, `web/src/git/Branches.tsx`, `web/src/styles.css`
- Create: `web/src/git/PushDialog.tsx`
- Test: `tests/unit/web/git-sync.test.tsx`

**Interfaces:**
- Consumes: `useGit`, `locked`, `api.git*`, `newTerminalTab` from `web/src/terminal/actions.ts`.

- [ ] **Step 1: Write the failing test.** Same mocks as Task 12. `status` is the base from Task 12 with `ahead: 2`. `preview = { remote: 'origin', branch: 'main', target: 'main', setUpstream: false, commits: [{ hash: 'h', short: 'abc', subject: 'feat: x', author: 'A', date: 1 }], guard: { level: 'normal', projectName: 'alpha', productionBranch: 'main' } }`.

```tsx
describe('SyncBar', () => {
  it('hides Pull and Push without origin', () => {
    useGit.setState({ status: { ...status, hasOrigin: false } });
    render(<SyncBar />);
    expect(screen.queryByRole('button', { name: 'Push' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pull' })).toBeNull();
  });

  it('runs fetch and pull and shows progress', async () => {
    api.gitFetch.mockResolvedValue({ output: '' });
    useGit.setState({ progress: 'Receiving objects: 50%' });
    render(<SyncBar />);
    expect(screen.getByText('Receiving objects: 50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fetch' }));
    await waitFor(() => expect(api.gitFetch).toHaveBeenCalledWith('C:\\p'));
  });

  it('shows the operation band with a terminal shortcut and blocks actions', () => {
    useGit.setState({ status: { ...status, operation: 'rebase' } });
    render(<SyncBar />);
    expect(screen.getByRole('alert').textContent).toContain('rebase');
    expect((screen.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pull' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir terminal' }));
    expect(newTerminalTab).toHaveBeenCalledWith({ cwd: 'C:\\p', projectPath: 'C:\\p' });
  });

  it('blocks push on a detached head', () => {
    useGit.setState({ status: { ...status, branch: null } });
    render(<SyncBar />);
    expect((screen.getByRole('button', { name: 'Push' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers the terminal after a diverged pull', async () => {
    useGit.setState({ error: { title: 'Pull', message: 'Os históricos divergiram.', output: '' } });
    render(<SyncBar />);
    expect(screen.getByRole('button', { name: 'Abrir terminal' })).toBeTruthy();
  });
});

describe('PushDialog', () => {
  const open = async (p = preview) => {
    api.gitPushPreview.mockResolvedValue(p);
    api.gitPush.mockResolvedValue({ output: '' });
    render(<SyncBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    return screen.findByRole('dialog', { name: 'Confirmar push' });
  };

  it('shows the target and commits, and pushes without a name', async () => {
    const d = await open();
    expect(d.textContent).toContain('origin/main');
    expect(d.textContent).toContain('feat: x');
    fireEvent.click(within(d).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(api.gitPush).toHaveBeenCalledWith('C:\\p', undefined));
  });

  it('warns about a preview deploy without asking for the name', async () => {
    const d = await open({ ...preview, guard: { ...preview.guard, level: 'preview' } });
    expect(d.textContent).toContain('preview');
    expect(within(d).queryByLabelText('Nome do projeto')).toBeNull();
  });

  it('requires the exact name for production', async () => {
    const d = await open({ ...preview, guard: { ...preview.guard, level: 'production' } });
    expect(d.textContent).toContain('Isto publica em produção');
    const send = within(d).getByRole('button', { name: 'Enviar' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(d).getByLabelText('Nome do projeto'), { target: { value: 'Alpha' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(within(d).getByLabelText('Nome do projeto'), { target: { value: 'alpha' } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(api.gitPush).toHaveBeenCalledWith('C:\\p', 'alpha'));
  });

  it('cancels without pushing', async () => {
    const d = await open();
    fireEvent.click(within(d).getByRole('button', { name: 'Cancelar' }));
    expect(api.gitPush).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Confirmar push' })).toBeNull();
  });
});

describe('History', () => {
  it('pages commits and shows a commit patch', async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({ hash: `h${i}`, short: `s${i}`, subject: `c${i}`, author: 'A', date: 1000 }));
    api.gitLog.mockResolvedValueOnce(page).mockResolvedValueOnce([{ ...page[0], hash: 'z', subject: 'last' }]);
    api.gitShow.mockResolvedValue({ commit: page[0], patch: '+added line', truncated: false });
    render(<History />);
    fireEvent.click(await screen.findByText('c0'));
    expect(await screen.findByText(/added line/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('last')).toBeTruthy();
    expect(api.gitLog).toHaveBeenLastCalledWith('C:\\p', 50);
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('shows the empty state', async () => {
    api.gitLog.mockResolvedValue([]);
    render(<History />);
    expect(await screen.findByText('Nenhum commit ainda.')).toBeTruthy();
  });
});

describe('Branches', () => {
  const list = [
    { name: 'main', remote: false, current: true, upstream: 'origin/main', date: 1 },
    { name: 'dev', remote: false, current: false, upstream: null, date: 1 },
    { name: 'origin/feat', remote: true, current: false, upstream: null, date: 1 },
  ];
  beforeEach(() => api.gitBranches.mockResolvedValue(list));

  it('switches to a branch', async () => {
    api.gitSwitch.mockResolvedValue(undefined);
    render(<Branches />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar para dev' }));
    await waitFor(() => expect(api.gitSwitch).toHaveBeenCalledWith('C:\\p', 'dev'));
  });

  it('offers no switch for the current branch', async () => {
    render(<Branches />);
    await screen.findByText('dev');
    expect(screen.queryByRole('button', { name: 'Trocar para main' })).toBeNull();
  });

  it('creates a branch from a chosen origin', async () => {
    api.gitCreateBranch.mockResolvedValue(undefined);
    render(<Branches />);
    await screen.findByText('dev');
    fireEvent.change(screen.getByLabelText('Nova branch'), { target: { value: 'feat/y' } });
    fireEvent.change(screen.getByLabelText('A partir de'), { target: { value: 'dev' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));
    await waitFor(() => expect(api.gitCreateBranch).toHaveBeenCalledWith('C:\\p', 'feat/y', 'dev'));
  });
});
```

Mock `newTerminalTab` from `web/src/terminal/actions.ts`.

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Implement** `web/src/git/PushDialog.tsx`

```tsx
import { useState } from 'react';
import type { PushPreview } from '../../../shared/types.ts';

export function PushDialog({ preview, onCancel, onSend }: { preview: PushPreview; onCancel(): void; onSend(confirmName: string | undefined): void }) {
  const [name, setName] = useState('');
  const { guard } = preview;
  const production = guard.level === 'production';
  return (
    <div className="git-push" role="dialog" aria-label="Confirmar push">
      <h3>Push para {preview.remote}/{preview.target}</h3>
      {production && <p className="git-danger">Isto publica em produção. Digite <b>{guard.projectName}</b> para confirmar.</p>}
      {guard.level === 'preview' && <p className="sub">Este push gera um deploy de preview.</p>}
      {preview.setUpstream && <p className="sub">Primeiro push desta branch: o upstream será criado.</p>}
      {preview.commits.length === 0 ? <p className="sub">Nenhum commit novo.</p> : (
        <ul className="git-push-list">{preview.commits.map((c) => <li key={c.hash}><code>{c.short}</code> {c.subject}</li>)}</ul>
      )}
      {production && (
        <label className="field"><span>Nome do projeto</span>
          <input aria-label="Nome do projeto" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <div className="git-push-row">
        <button className="btn ghost" onClick={onCancel}>Cancelar</button>
        <button className={`btn ${production ? 'danger' : ''}`} disabled={production && name !== guard.projectName} onClick={() => onSend(production ? name : undefined)}>Enviar</button>
      </div>
    </div>
  );
}
```

`web/src/git/SyncBar.tsx`

```tsx
import { useState } from 'react';
import type { PushPreview } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { newTerminalTab } from '../terminal/actions.ts';
import { locked } from './CommitBox.tsx';
import { PushDialog } from './PushDialog.tsx';
import { useGit } from './store.ts';

const OP_LABEL = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert' } as const;

export function SyncBar() {
  const { path, status, busy, progress, error, run, refresh } = useGit();
  const [preview, setPreview] = useState<PushPreview | null>(null);
  if (!path || !status) return <div className="git-sync"><span data-testid="git-branch">…</span></div>;
  const blocked = locked(status) || !!busy;
  const openTerminal = () => void newTerminalTab({ cwd: path, projectPath: path });
  const askPush = () => void run('Push', async () => setPreview(await api.gitPushPreview(path)));
  const send = (name: string | undefined) => {
    setPreview(null);
    void run('Push', () => api.gitPush(path, name));
  };
  return (
    <>
      <div className="git-sync">
        <span data-testid="git-branch" className="git-branch">{status.branch ?? 'HEAD destacado'}</span>
        {status.upstream && <small>{status.upstream} ↑{status.ahead} ↓{status.behind}</small>}
        <span className="git-progress">{busy && !progress ? `${busy}…` : progress}</span>
        <button className="btn ghost" disabled={!!busy} onClick={() => void refresh()}>Atualizar</button>
        {status.hasOrigin && <button className="btn ghost" disabled={!!busy} onClick={() => void run('Fetch', () => api.gitFetch(path))}>Fetch</button>}
        {status.hasOrigin && <button className="btn ghost" disabled={blocked} onClick={() => void run('Pull', () => api.gitPull(path))}>Pull</button>}
        {status.hasOrigin && <button className="btn" disabled={blocked || !status.branch} onClick={askPush}>Push</button>}
      </div>
      {status.operation && (
        <div className="git-band" role="alert">
          Há um {OP_LABEL[status.operation]} em andamento. Termine no terminal: commit, pull, push e troca de branch ficam bloqueados.
          <button className="btn ghost" onClick={openTerminal}>Abrir terminal</button>
        </div>
      )}
      {!status.operation && error?.title === 'Pull' && <button className="btn ghost" onClick={openTerminal}>Abrir terminal</button>}
      {preview && <PushDialog preview={preview} onCancel={() => setPreview(null)} onSend={send} />}
    </>
  );
}
```

`web/src/git/History.tsx`

```tsx
import { useEffect, useState } from 'react';
import type { GitCommit, GitCommitDetail } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useGit } from './store.ts';

const PAGE = 50;

export function History() {
  const path = useGit((s) => s.path)!;
  const [commits, setCommits] = useState<GitCommit[] | null>(null);
  const [more, setMore] = useState(false);
  const [detail, setDetail] = useState<GitCommitDetail | null>(null);
  useEffect(() => {
    let live = true;
    setCommits(null);
    setDetail(null);
    void api.gitLog(path, 0).then((c) => {
      if (!live) return;
      setCommits(c);
      setMore(c.length === PAGE);
    }, () => live && setCommits([]));
    return () => { live = false; };
  }, [path]);
  if (!commits) return <div className="git-pane"><p className="sub">Carregando…</p></div>;
  if (!commits.length) return <div className="git-pane"><p className="sub">Nenhum commit ainda.</p></div>;
  const loadMore = async () => {
    const next = await api.gitLog(path, commits.length);
    setCommits([...commits, ...next]);
    setMore(next.length === PAGE);
  };
  return (
    <div className="git-pane git-history">
      <ul>
        {commits.map((c) => (
          <li key={c.hash}>
            <button className="git-commit-row-btn" onClick={() => void api.gitShow(path, c.hash).then(setDetail)}>
              <code>{c.short}</code> <span>{c.subject}</span> <small>{c.author} · {new Date(c.date).toLocaleDateString('pt-BR')}</small>
            </button>
          </li>
        ))}
        {more && <li><button className="btn ghost" onClick={() => void loadMore()}>Carregar mais</button></li>}
      </ul>
      {detail && <pre className="git-patch">{detail.patch}{detail.truncated ? '\n… cortado em 1 MB' : ''}</pre>}
    </div>
  );
}
```

`web/src/git/Branches.tsx`

```tsx
import { useCallback, useEffect, useState } from 'react';
import type { GitBranch } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { GitError, locked } from './CommitBox.tsx';
import { useGit } from './store.ts';

export function Branches() {
  const { path, status, run, busy } = useGit();
  const [list, setList] = useState<GitBranch[]>([]);
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const load = useCallback(() => {
    if (path) void api.gitBranches(path).then(setList, () => setList([]));
  }, [path]);
  useEffect(load, [load]);
  const blocked = !!busy || (status ? status.operation !== null : false);
  const change = async (label: string, fn: () => Promise<unknown>) => {
    const ok = await run(label, fn);
    load();
    return ok;
  };
  const row = (b: GitBranch) => (
    <li key={b.name} className={b.current ? 'on' : ''}>
      <span>{b.name}</span>
      {b.upstream && <small>{b.upstream}</small>}
      {!b.current && <button className="btn ghost" disabled={blocked} aria-label={`Trocar para ${b.name}`} onClick={() => void change('Trocar branch', () => api.gitSwitch(path!, b.name))}>Trocar</button>}
    </li>
  );
  return (
    <div className="git-pane git-branches">
      <GitError />
      <div className="git-new-branch">
        <input aria-label="Nova branch" placeholder="Nova branch" value={name} onChange={(e) => setName(e.target.value)} />
        <select aria-label="A partir de" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">HEAD atual</option>
          {list.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
        </select>
        <button className="btn" disabled={!name.trim() || blocked} onClick={() => void change('Criar branch', () => api.gitCreateBranch(path!, name.trim(), from || undefined)).then((ok) => ok && setName(''))}>Criar</button>
      </div>
      <h4>Locais</h4>
      <ul>{list.filter((b) => !b.remote).map(row)}</ul>
      <h4>Remotas</h4>
      <ul>{list.filter((b) => b.remote).map(row)}</ul>
    </div>
  );
}
```

Remove the unused `locked` import from `Branches.tsx` if typecheck flags it. Styles: `.git-sync` flex row; `.git-band` and `.git-danger` with a `--red` border; `.git-push` as an overlay card over `.git-main` (`position: absolute`, `.git-main` gets `position: relative`); `.git-patch` scrollable monospace.

- [ ] **Step 4: Run it, then `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): sync bar, push dialog, history and branches`
