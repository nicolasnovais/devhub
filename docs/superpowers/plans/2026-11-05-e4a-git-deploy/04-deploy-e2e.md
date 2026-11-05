# Part 4 · Deploy tab and E2E (Tasks 14–15)

### Task 14: Deploy tab and settings section

**Files:**
- Create: `web/src/deploy/store.ts`, `web/src/deploy/DeployTab.tsx`, `web/src/deploy/Migrations.tsx`, `web/src/deploy/TokenSettings.tsx`
- Modify: `web/src/apps/Git.tsx`, `web/src/apps/Settings.tsx`, `web/src/lib/live.ts`, `web/src/styles.css`
- Test: `tests/unit/web/deploy-tab.test.tsx`

**Interfaces:**
- Consumes: `api.deploy*`, `api.migrations`, `api.markMigration`, `api.unmarkMigration`, `api.readFile`, `useGit`.
- Produces: `useDeploy = { path, token, link, info, migrations, suggestion, projects, load(path), updated(path), reloadMigrations() }`, `DeployTab`, `TokenSettings`.

- [ ] **Step 1: Write the failing test.** Mock `api`. Base values:

```tsx
const dep = { id: 'd1', url: 'https://x.vercel.app', state: 'READY', production: true, branch: 'main', sha: 'abcdef1234', message: 'feat: x', createdAt: 1000, readyAt: 61000 };
const noLink = { projectPath: 'C:\\p', vercelProjectId: null, vercelProjectName: null, vercelTeamId: null, productionBranch: null, supabaseRef: null };
const linked = { ...noLink, vercelProjectId: 'prj', vercelProjectName: 'site', productionBranch: 'main' };
const rows = [
  { file: '0001.sql', path: 'C:\\p\\supabase\\migrations\\0001.sql', state: 'applied', outOfOrder: false, appliedAt: 't' },
  { file: '0002.sql', path: 'C:\\p\\supabase\\migrations\\0002.sql', state: 'pending', outOfOrder: true, appliedAt: null },
  { file: '0003.sql', path: 'C:\\p\\supabase\\migrations\\0003.sql', state: 'changed', outOfOrder: false, appliedAt: 't' },
];
```

```tsx
describe('DeployTab', () => {
  it('explains how to configure without a token and still shows migrations', async () => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deployLink.mockResolvedValue(noLink);
    api.migrations.mockResolvedValue({ present: true, supabaseRef: null, rows });
    render(<DeployTab />);
    expect(await screen.findByText(/Configurações, seção Deploy/)).toBeTruthy();
    expect(await screen.findByText('0002.sql')).toBeTruthy();
  });

  it('suggests a link and saves it after confirmation', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'n', error: null });
    api.deployLink.mockResolvedValue(noLink);
    api.deployProjects.mockResolvedValue({ projects: [{ id: 'prj', name: 'site', teamId: 't1', repo: 'o/r', productionBranch: 'main' }], suggested: 'prj' });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    api.deploySetLink.mockResolvedValue(linked);
    render(<DeployTab />);
    const select = await screen.findByLabelText('Projeto na Vercel') as HTMLSelectElement;
    expect(select.value).toBe('prj');
    fireEvent.click(screen.getByRole('button', { name: 'Vincular' }));
    await waitFor(() => expect(api.deploySetLink).toHaveBeenCalledWith({ path: 'C:\\p', vercelProjectId: 'prj', vercelProjectName: 'site', vercelTeamId: 't1', productionBranch: 'main', supabaseRef: null }));
  });

  it('lists deployments and opens the build log', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'n', error: null });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockResolvedValue({ deployments: [dep], fetchedAt: 5, error: null });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    api.deployLog.mockResolvedValue({ log: 'Build OK' });
    render(<DeployTab />);
    fireEvent.click(await screen.findByText('feat: x'));
    expect(await screen.findByText('Build OK')).toBeTruthy();
    expect(screen.getByText('produção')).toBeTruthy();
    expect(screen.getByText('1 min')).toBeTruthy();
  });

  it('shows the last read and its time when the API fails', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'n', error: null });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockResolvedValue({ deployments: [dep], fetchedAt: 5, error: 'Vercel fora do ar' });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    render(<DeployTab />);
    expect(await screen.findByText(/Vercel fora do ar/)).toBeTruthy();
    expect(screen.getByText('feat: x')).toBeTruthy();
  });

  it('asks for a new token when the stored one fails', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'Not authorized' });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockResolvedValue({ deployments: [], fetchedAt: null, error: null });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    render(<DeployTab />);
    expect(await screen.findByText(/Token inválido/)).toBeTruthy();
  });
});

describe('Migrations', () => {
  beforeEach(() => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deployLink.mockResolvedValue({ ...noLink, supabaseRef: 'abcdefghijklmnopqrst' });
    api.migrations.mockResolvedValue({ present: true, supabaseRef: 'abcdefghijklmnopqrst', rows });
  });

  it('labels each state and the out-of-order warning', async () => {
    render(<DeployTab />);
    expect(await screen.findByText('aplicada')).toBeTruthy();
    expect(screen.getByText('pendente')).toBeTruthy();
    expect(screen.getByText('alterada depois de aplicada')).toBeTruthy();
    expect(screen.getByText('fora de ordem')).toBeTruthy();
  });

  it('marks after a confirmation and skips when refused', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    api.markMigration.mockResolvedValue(undefined);
    render(<DeployTab />);
    const mark = await screen.findByRole('button', { name: 'Marcar 0002.sql como aplicada' });
    fireEvent.click(mark);
    expect(api.markMigration).not.toHaveBeenCalled();
    fireEvent.click(mark);
    await waitFor(() => expect(api.markMigration).toHaveBeenCalledWith('C:\\p', '0002.sql'));
    confirm.mockRestore();
  });

  it('shows the SQL and copies it', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    api.readFile.mockResolvedValue({ content: 'select 1;' });
    render(<DeployTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver 0002.sql' }));
    expect(await screen.findByText('select 1;')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar 0002.sql' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('select 1;'));
  });

  it('links to the SQL Editor only with a ref', async () => {
    render(<DeployTab />);
    const a = await screen.findAllByRole('link', { name: 'SQL Editor' });
    expect(a[0].getAttribute('href')).toBe('https://supabase.com/dashboard/project/abcdefghijklmnopqrst/sql/new');
  });

  it('offers to mark all only when nothing is marked', async () => {
    api.migrations.mockResolvedValue({ present: true, supabaseRef: null, rows: rows.map((r) => ({ ...r, state: 'pending', appliedAt: null, outOfOrder: false })) });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.markMigration.mockResolvedValue(undefined);
    render(<DeployTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como aplicadas' }));
    await waitFor(() => expect(api.markMigration).toHaveBeenCalledWith('C:\\p'));
  });
});

describe('TokenSettings', () => {
  it('saves a token, clears the field and never shows it again', async () => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deploySetToken.mockResolvedValue({ configured: true, user: 'nico', error: null });
    render(<TokenSettings />);
    const input = await screen.findByLabelText('Token da Vercel') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: 'tok12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }));
    expect(await screen.findByText(/Conectado como nico/)).toBeTruthy();
    expect(input.value).toBe('');
  });

  it('shows the error of a rejected token', async () => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deploySetToken.mockRejectedValue(new Error('Not authorized'));
    render(<TokenSettings />);
    fireEvent.change(await screen.findByLabelText('Token da Vercel'), { target: { value: 'tok12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }));
    expect(await screen.findByText(/Not authorized/)).toBeTruthy();
  });

  it('removes the token', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'nico', error: null });
    api.deployClearToken.mockResolvedValue(undefined);
    render(<TokenSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remover token' }));
    await waitFor(() => expect(api.deployClearToken).toHaveBeenCalled());
  });
});
```

Set `useGit.setState({ path: 'C:\\p' })` and reset `useDeploy` in `beforeEach`.

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Implement** `web/src/deploy/store.ts`

```ts
import { create } from 'zustand';
import type { DeploymentsInfo, DeployLink, MigrationsInfo, TokenInfo, VercelProject } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { samePath } from '../projects/store.ts';

type DeployStore = {
  path: string | null;
  token: TokenInfo | null;
  link: DeployLink | null;
  info: DeploymentsInfo | null;
  migrations: MigrationsInfo | null;
  projects: VercelProject[];
  suggested: string | null;
  clear(): void;
  load(path: string): Promise<void>;
  updated(path: string): void;
  reloadMigrations(): Promise<void>;
};

const blank = { path: null, token: null, link: null, info: null, migrations: null, projects: [], suggested: null };

export const useDeploy = create<DeployStore>((set, get) => ({
  ...blank,
  clear: () => set(blank),
  async load(path) {
    set({ ...blank, path });
    const [token, link, migrations] = await Promise.all([api.deployToken().catch(() => null), api.deployLink(path).catch(() => null), api.migrations(path).catch(() => null)]);
    if (get().path !== path) return;
    set({ token, link, migrations });
    if (!token?.configured || token.error) {
      if (link?.vercelProjectId) set({ info: await api.deployments(path).catch(() => null) });
      return;
    }
    if (link?.vercelProjectId) {
      const info = await api.deployments(path).catch(() => null);
      if (get().path === path) set({ info });
    } else {
      const r = await api.deployProjects(path).catch(() => null);
      if (r && get().path === path) set({ projects: r.projects, suggested: r.suggested });
    }
  },
  updated(path) {
    if (samePath(get().path, path)) void api.deployments(path).then((info) => { if (samePath(get().path, path)) set({ info }); }, () => {});
  },
  async reloadMigrations() {
    const path = get().path;
    if (!path) return;
    const migrations = await api.migrations(path).catch(() => null);
    if (get().path === path) set({ migrations });
  },
}));
```

`web/src/deploy/Migrations.tsx`

```tsx
import { useState } from 'react';
import type { MigrationRow, MigrationState } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useDeploy } from './store.ts';

const LABEL: Record<MigrationState, string> = { applied: 'aplicada', pending: 'pendente', changed: 'alterada depois de aplicada' };

function Row({ r, projectPath, sqlEditor }: { r: MigrationRow; projectPath: string; sqlEditor: string | null }) {
  const reload = useDeploy((s) => s.reloadMigrations);
  const [sql, setSql] = useState<string | null>(null);
  const view = () => void api.readFile(r.path).then((f) => setSql(f.content), (e: Error) => notify('error', 'Não foi possível ler a migration', e.message));
  const mark = () => {
    if (!confirm(`Marcar ${r.file} como aplicada? O DEVHUB não roda SQL: faça isso depois de aplicar no SQL Editor.`)) return;
    void api.markMigration(projectPath, r.file).then(reload);
  };
  return (
    <li className={`mig mig-${r.state}`}>
      <span>{r.file}</span>
      <small className="mig-state">{LABEL[r.state]}</small>
      {r.outOfOrder && <small className="warn">fora de ordem</small>}
      <button className="btn ghost" aria-label={`Ver ${r.file}`} onClick={view}>Ver</button>
      {sqlEditor && <a className="btn ghost" href={sqlEditor} target="_blank" rel="noreferrer">SQL Editor</a>}
      {r.state === 'applied'
        ? <button className="btn ghost" aria-label={`Desmarcar ${r.file}`} onClick={() => void api.unmarkMigration(projectPath, r.file).then(reload)}>Desmarcar</button>
        : <button className="btn" aria-label={`Marcar ${r.file} como aplicada`} onClick={mark}>Marcar</button>}
      {sql !== null && (
        <div className="mig-sql">
          <button className="btn ghost" aria-label={`Copiar ${r.file}`} onClick={() => void navigator.clipboard.writeText(sql)}>Copiar</button>
          <pre>{sql}</pre>
        </div>
      )}
    </li>
  );
}

export function Migrations() {
  const { path, migrations, link, reloadMigrations } = useDeploy();
  if (!path || !migrations?.present) return null;
  const ref = migrations.supabaseRef ?? link?.supabaseRef ?? null;
  const sqlEditor = ref ? `https://supabase.com/dashboard/project/${ref}/sql/new` : null;
  const none = migrations.rows.every((r) => r.state === 'pending');
  const markAll = () => {
    if (confirm('Marcar todas as migrations como aplicadas? Use só para registrar o estado atual do banco.')) void api.markMigration(path).then(reloadMigrations);
  };
  const saveRef = (value: string) => {
    const v = value.trim() || null;
    if (v === (link?.supabaseRef ?? null) || !link) return;
    void api.deploySetLink({ path, vercelProjectId: link.vercelProjectId, vercelProjectName: link.vercelProjectName, vercelTeamId: link.vercelTeamId, productionBranch: link.productionBranch, supabaseRef: v })
      .then((l) => useDeploy.setState({ link: l }), (e: Error) => notify('error', 'Ref inválido', e.message))
      .then(reloadMigrations);
  };
  return (
    <section className="git-mig">
      <h4>Migrations do Supabase</h4>
      <label className="field"><span>Ref do projeto no Supabase</span>
        <input key={ref ?? ''} aria-label="Ref do Supabase" defaultValue={ref ?? ''} onBlur={(e) => saveRef(e.target.value)} />
      </label>
      {none && migrations.rows.length > 0 && <button className="btn ghost" onClick={markAll}>Marcar todas como aplicadas</button>}
      <ul>{migrations.rows.map((r) => <Row key={r.file} r={r} projectPath={path} sqlEditor={sqlEditor} />)}</ul>
    </section>
  );
}
```

`web/src/deploy/DeployTab.tsx`

```tsx
import { useEffect, useState } from 'react';
import type { Deployment, DeployState } from '../../../shared/types.ts';
import { useGit } from '../git/store.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { Migrations } from './Migrations.tsx';
import { useDeploy } from './store.ts';

const STATE: Record<DeployState, string> = { QUEUED: 'na fila', INITIALIZING: 'iniciando', BUILDING: 'em build', READY: 'no ar', ERROR: 'erro', CANCELED: 'cancelado' };
const duration = (d: Deployment) => (d.readyAt ? `${Math.max(1, Math.round((d.readyAt - d.createdAt) / 60000))} min` : '—');

function Link() {
  const { path, link, projects, suggested } = useDeploy();
  const [id, setId] = useState('');
  const value = id || suggested || '';
  if (!projects.length) return <p className="sub">Nenhum projeto encontrado na Vercel.</p>;
  const save = () => {
    const p = projects.find((x) => x.id === value);
    if (!p || !path) return;
    void api.deploySetLink({ path, vercelProjectId: p.id, vercelProjectName: p.name, vercelTeamId: p.teamId, productionBranch: p.productionBranch, supabaseRef: link?.supabaseRef ?? null })
      .then(() => useDeploy.getState().load(path), (e: Error) => notify('error', 'Não foi possível vincular', e.message));
  };
  return (
    <div className="git-link">
      <label className="row"><span>Projeto na Vercel</span>
        <select aria-label="Projeto na Vercel" value={value} onChange={(e) => setId(e.target.value)}>
          <option value="">Escolha…</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <button className="btn" disabled={!value} onClick={save}>Vincular</button>
    </div>
  );
}

function Deployments() {
  const { path, info } = useDeploy();
  const [log, setLog] = useState<{ id: string; text: string } | null>(null);
  if (!info) return <p className="sub">Carregando…</p>;
  const open = (id: string) => void api.deployLog(path!, id).then((r) => setLog({ id, text: r.log }), (e: Error) => notify('error', 'Não foi possível ler o log', e.message));
  return (
    <>
      {info.error && <p className="git-danger">{info.error}{info.fetchedAt ? ` Última leitura: ${new Date(info.fetchedAt).toLocaleTimeString('pt-BR')}.` : ''}</p>}
      <ul className="git-deploys">
        {info.deployments.map((d) => (
          <li key={d.id} className={`dep dep-${d.state.toLowerCase()}`}>
            <button onClick={() => open(d.id)}>
              <b>{STATE[d.state]}</b> <span>{d.message ?? d.id}</span>
            </button>
            <small>{d.production ? 'produção' : 'preview'}</small>
            <small>{d.branch ?? '—'}</small>
            <code>{d.sha?.slice(0, 7) ?? '—'}</code>
            <small>{duration(d)}</small>
            <a href={d.url} target="_blank" rel="noreferrer">abrir</a>
          </li>
        ))}
      </ul>
      {log && <pre className="git-patch">{log.text || 'Log vazio.'}</pre>}
    </>
  );
}

export function DeployTab() {
  const path = useGit((s) => s.path);
  const { token, link, load } = useDeploy();
  useEffect(() => {
    if (path) void load(path);
  }, [path, load]);
  if (!token) return <div className="git-pane"><p className="sub">Carregando…</p></div>;
  return (
    <div className="git-pane git-deploy">
      <h4>Vercel</h4>
      {!token.configured && <p className="sub">Crie um token em vercel.com/account/tokens e cole em Configurações, seção Deploy.</p>}
      {token.configured && token.error && <p className="git-danger">Token inválido: {token.error}. Atualize em Configurações, seção Deploy.</p>}
      {token.configured && !token.error && !link?.vercelProjectId && <Link />}
      {link?.vercelProjectId && <Deployments />}
      <Migrations />
    </div>
  );
}
```

`web/src/deploy/TokenSettings.tsx`

```tsx
import { useEffect, useState } from 'react';
import type { TokenInfo } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

export function TokenSettings() {
  const [info, setInfo] = useState<TokenInfo | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.deployToken().then(setInfo, (e: Error) => setError(e.message));
  }, []);
  const save = () => {
    setError(null);
    void api.deploySetToken(token).then((i) => {
      setInfo(i);
      setToken('');
    }, (e: Error) => setError(e.message));
  };
  const remove = () => void api.deployClearToken().then(() => setInfo({ configured: false, user: null, error: null }), (e: Error) => setError(e.message));
  return (
    <section>
      <h3>Deploy</h3>
      {info?.user && <p className="sub">Conectado como {info.user}.</p>}
      {info?.error && <p className="git-danger">{info.error}</p>}
      {error && <p className="git-danger">{error}</p>}
      <label className="field"><span>Token da Vercel. Fica cifrado neste PC e nunca volta para a tela.</span>
        <input type="password" aria-label="Token da Vercel" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <button className="btn" disabled={token.length < 8} onClick={save}>Salvar token</button>
      {info?.configured && <button className="btn ghost" onClick={remove}>Remover token</button>}
    </section>
  );
}
```

Wire up:

- In `web/src/apps/Git.tsx`, replace the placeholder line with `{tab === 'deploy' && <DeployTab />}`.
- In `web/src/apps/Settings.tsx`, render `<TokenSettings />` after the "Arquivos e busca" section.
- In `web/src/lib/live.ts`, add the `deploy:updated` case from Task 11.
- Add to `Migrations`: the Supabase ref needs a link row even without Vercel, which `deployLink` supplies with null fields, so `saveRef` works for a project with no Vercel link.
- Styles: `.dep-ready b` cyan, `.dep-error b` red, `.dep-building b` yellow; `.mig-pending .mig-state` yellow, `.mig-changed .mig-state` red, `.mig-applied .mig-state` `--sub`.

`api.readFile` returns `FileText`; confirm its text field name in `shared/types.ts` and use it in `Row`.

- [ ] **Step 4: Run it, then `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): Deploy tab, migrations and token settings`

---

### Task 15: E2E, README and manual checklist

**Files:**
- Create: `tests/e2e/e4.spec.ts`, `docs/checklists/e4a-git-deploy.md` (use the folder where the E3 checklist lives; find it with `git show --stat aae15f7`)
- Modify: `tests/e2e/helpers.ts`, `README.md`

- [ ] **Step 1: Add the helper** to `tests/e2e/helpers.ts`

```ts
import { execFileSync } from 'node:child_process';

/** A throwaway repository under the E2E project root, tracking a local bare remote. */
export async function setupGitRepo(page: Page, name: string, o: { vercel?: boolean } = {}): Promise<{ dir: string; remote: string; sh(...a: string[]): string }> {
  const root = resolve('test-results/e2e-projects');
  const dir = resolve(root, name);
  const remote = resolve('test-results/e2e-remotes', `${name}.git`);
  rmSync(dir, { recursive: true, force: true });
  rmSync(remote, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  mkdirSync(remote, { recursive: true });
  const run = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' });
  run(remote, 'init', '-q', '--bare', '-b', 'main');
  run(dir, 'init', '-q', '-b', 'main');
  run(dir, 'config', 'user.email', 'e@e.e');
  run(dir, 'config', 'user.name', 'E');
  writeFileSync(resolve(dir, 'a.txt'), Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n');
  if (o.vercel) writeFileSync(resolve(dir, 'vercel.json'), '{}');
  run(dir, 'add', '-A');
  run(dir, 'commit', '-qm', 'first');
  run(dir, 'remote', 'add', 'origin', remote);
  run(dir, 'push', '-q', '-u', 'origin', 'main');
  await page.request.put('/api/settings', { data: { projectRoots: [root], keepAwake: 'off' } });
  await page.request.post('/api/projects/rescan');
  await expect.poll(async () => (await (await page.request.get('/api/projects')).json()).projects.map((p: { name: string }) => p.name)).toContain(name);
  return { dir, remote, sh: (...a) => run(dir, ...a) };
}
```

- [ ] **Step 2: Write** `tests/e2e/e4.spec.ts`

```ts
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { bootToDesktop, setupGitRepo, win } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/auth?t=e2e-token');
  const spaces: { id: string }[] = await (await page.request.get('/api/workspaces')).json();
  for (const w of spaces) await page.request.put(`/api/workspaces/${w.id}/windows`, { data: [] });
  await bootToDesktop(page);
});

async function openGit(page: Page, name: string) {
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: 'Comando' }).fill(`Git: ${name}`);
  await page.keyboard.press('Enter');
  await expect(win(page, 'git')).toBeVisible();
  await expect(win(page, 'git').getByTestId('git-branch')).toHaveText('main');
}

test('stages one hunk, commits and pushes to a bare remote', async ({ page }) => {
  const r = await setupGitRepo(page, 'gitflow');
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  lines[1] = 'EDIT A';
  lines[25] = 'EDIT B';
  writeFileSync(resolve(r.dir, 'a.txt'), lines.join('\n') + '\n');
  await openGit(page, 'gitflow');
  const w = win(page, 'git');
  await w.getByTestId('git-unstaged').getByText('a.txt').click();
  await w.getByRole('button', { name: 'Stage trecho 2' }).click();
  await expect(w.getByTestId('git-staged').getByText('a.txt')).toBeVisible();
  await w.getByLabel('Mensagem do commit').fill('feat: trecho');
  await w.getByRole('button', { name: 'Commit' }).click();
  await expect.poll(() => r.sh('log', '-1', '--format=%s').trim()).toBe('feat: trecho');
  expect(r.sh('show', '--format=', 'HEAD')).toContain('EDIT B');
  expect(r.sh('show', '--format=', 'HEAD')).not.toContain('EDIT A');
  await w.getByRole('button', { name: 'Push' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar push' });
  await expect(dialog).toContainText('feat: trecho');
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect.poll(() => r.sh('rev-parse', 'origin/main').trim()).toBe(r.sh('rev-parse', 'HEAD').trim());
});

test('a production push needs the project name', async ({ page }) => {
  const r = await setupGitRepo(page, 'gitprod', { vercel: true });
  r.sh('commit', '-q', '--allow-empty', '-m', 'release');
  await openGit(page, 'gitprod');
  await win(page, 'git').getByRole('button', { name: 'Push' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar push' });
  await expect(dialog).toContainText('Isto publica em produção');
  await expect(dialog.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  const direct = await page.request.post('/api/git/push', { data: { path: r.dir } });
  expect(direct.status()).toBe(428);
  await dialog.getByLabel('Nome do projeto').fill('gitprod');
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect.poll(() => r.sh('rev-parse', 'origin/main').trim()).toBe(r.sh('rev-parse', 'HEAD').trim());
});

test('the Deploy tab tracks migrations without a token', async ({ page }) => {
  const r = await setupGitRepo(page, 'gitmig');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(resolve(r.dir, 'supabase', 'migrations'), { recursive: true });
  writeFileSync(resolve(r.dir, 'supabase', 'migrations', '0001_a.sql'), 'select 1;');
  await openGit(page, 'gitmig');
  const w = win(page, 'git');
  await w.getByRole('tab', { name: 'Deploy' }).click();
  await expect(w.getByText('Configurações, seção Deploy')).toBeVisible();
  await expect(w.getByText('pendente')).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await w.getByRole('button', { name: 'Marcar 0001_a.sql como aplicada' }).click();
  await expect(w.getByText('aplicada', { exact: true })).toBeVisible();
});
```

- [ ] **Step 3: Run** `npm run test:e2e`. Expected: all pass, including E1–E3 specs. A failing older spec that opens the Git placeholder must move to `missoes`.

- [ ] **Step 4: Write the manual checklist** (pt-BR)

```markdown
# Checklist manual · E4a Git & Deploy

Use um projeto que não publica em produção para os itens de push. Não faça push no varzeapro neste checklist.

## Git
- [ ] Abrir o app pelo dock, pelo botão Git do painel do projeto e pelo Ctrl+K ("Git: <projeto>").
- [ ] Repositórios com pendências aparecem primeiro.
- [ ] Editar um arquivo no VSCode: a alteração aparece em até 5 s.
- [ ] Diff lado a lado legível, com cores do DEVHUB.
- [ ] Stage de um trecho só e commit: `git show` confirma.
- [ ] Unstage de um trecho.
- [ ] Hook que falha: saída visível e mensagem mantida.
- [ ] Fetch, Pull e Push com progresso.
- [ ] Pull com históricos divergentes: mensagem e botão de terminal.
- [ ] Criar e trocar branch; troca recusada por alterações locais não muda nada.
- [ ] Histórico carrega e pagina.
- [ ] Merge em andamento: faixa vermelha e ações bloqueadas.

## Proteção de produção
- [ ] Abrir o diálogo de Push no varzeapro, em `main` ou com a branch de produção: faixa vermelha e Enviar desativado. **Cancelar sem enviar.**
- [ ] Em branch que não é a de produção: aviso de preview.

## Vercel
- [ ] Salvar o token em Configurações: "Conectado como ...".
- [ ] O token não aparece em lugar nenhum depois de salvo.
- [ ] Sugestão de vínculo do varzeapro correta; vincular.
- [ ] Deploys reais listados com estado, branch, commit e duração.
- [ ] Log de build abre.
- [ ] Reiniciar o DEVHUB: token continua funcionando e nenhum alerta antigo aparece.

## Supabase
- [ ] Migrations do varzeapro listadas em ordem.
- [ ] "Marcar todas como aplicadas" e depois desmarcar a que estiver pendente de verdade.
- [ ] Ver e copiar o SQL.
- [ ] Preencher o ref: link do SQL Editor abre o projeto certo.
- [ ] Editar uma migration marcada: estado "alterada depois de aplicada". Desfazer a edição.
```

- [ ] **Step 5: Update `README.md`** with a short Git & Deploy section: what the app does, the production push rule, where the token lives, and that DEVHUB never runs SQL.

- [ ] **Step 6: Run** `npm run typecheck && npm test && npm run build`. Expected: PASS.

- [ ] **Step 7: Commit** `test(e2e): Git & Deploy flows, checklist and README`
