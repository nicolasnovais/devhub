// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  deployToken: vi.fn(), deploySetToken: vi.fn(), deployClearToken: vi.fn(), deployProjects: vi.fn(), deployLink: vi.fn(), deploySetLink: vi.fn(),
  deployments: vi.fn(), deployLog: vi.fn(), migrations: vi.fn(), markMigration: vi.fn(), unmarkMigration: vi.fn(), readFile: vi.fn(),
}));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));

const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/notify/store.ts', async (orig) => ({ ...(await orig<object>()), notify }));

import { DeployTab } from '../../../web/src/deploy/DeployTab.tsx';
import { useDeploy } from '../../../web/src/deploy/store.ts';
import { TokenSettings } from '../../../web/src/deploy/TokenSettings.tsx';
import { useGit } from '../../../web/src/git/store.ts';

const dep = { id: 'd1', url: 'https://x.vercel.app', state: 'READY', production: true, branch: 'main', sha: 'abcdef1234', message: 'feat: x', createdAt: 1000, readyAt: 61000 };
const noLink = { projectPath: 'C:\\p', vercelProjectId: null, vercelProjectName: null, vercelTeamId: null, productionBranch: null, supabaseRef: null };
const linked = { ...noLink, vercelProjectId: 'prj', vercelProjectName: 'site', productionBranch: 'main' };
const rows = [
  { file: '0001.sql', path: 'C:\\p\\supabase\\migrations\\0001.sql', state: 'applied', outOfOrder: false, appliedAt: 't' },
  { file: '0002.sql', path: 'C:\\p\\supabase\\migrations\\0002.sql', state: 'pending', outOfOrder: true, appliedAt: null },
  { file: '0003.sql', path: 'C:\\p\\supabase\\migrations\\0003.sql', state: 'changed', outOfOrder: false, appliedAt: 't' },
];

beforeEach(() => {
  vi.clearAllMocks();
  useGit.setState({ path: 'C:\\p' });
  useDeploy.getState().clear();
});
afterEach(cleanup);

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
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'Not authorized', invalid: true });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockResolvedValue({ deployments: [], fetchedAt: null, error: null });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    render(<DeployTab />);
    expect(await screen.findByText(/Token inválido/)).toBeTruthy();
  });
});

describe('Vercel link', () => {
  const projects = [{ id: 'prj', name: 'site', teamId: null, repo: 'o/r', productionBranch: 'main' }, { id: 'prj2', name: 'other', teamId: 't2', repo: 'o/x', productionBranch: 'prod' }];
  const withRef = { ...linked, supabaseRef: 'abcdefghijklmnopqrst' };
  beforeEach(() => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'n', error: null, invalid: false });
    api.deployLink.mockResolvedValue(withRef);
    api.deployments.mockResolvedValue({ deployments: [dep], fetchedAt: 5, error: null });
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    api.deployProjects.mockResolvedValue({ projects, suggested: 'prj' });
    api.deploySetLink.mockResolvedValue(withRef);
  });

  it('changes the link through the selector', async () => {
    render(<DeployTab />);
    await screen.findByText('feat: x');
    expect(api.deployProjects).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Trocar vínculo' }));
    const select = await screen.findByLabelText('Projeto na Vercel');
    expect(api.deployProjects).toHaveBeenCalledWith('C:\\p');
    fireEvent.change(select, { target: { value: 'prj2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vincular' }));
    await waitFor(() => expect(api.deploySetLink).toHaveBeenCalledWith({ path: 'C:\\p', vercelProjectId: 'prj2', vercelProjectName: 'other', vercelTeamId: 't2', productionBranch: 'prod', supabaseRef: 'abcdefghijklmnopqrst' }));
    await waitFor(() => expect(screen.queryByLabelText('Projeto na Vercel')).toBeNull());
  });

  it('can give up on changing the link', async () => {
    render(<DeployTab />);
    await screen.findByText('feat: x');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar vínculo' }));
    await screen.findByLabelText('Projeto na Vercel');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Projeto na Vercel')).toBeNull();
    expect(screen.getByRole('button', { name: 'Trocar vínculo' })).toBeTruthy();
  });

  it('removes the Vercel fields and keeps the Supabase ref', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(<DeployTab />);
    await screen.findByText('feat: x');
    fireEvent.click(screen.getByRole('button', { name: 'Remover vínculo' }));
    expect(api.deploySetLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remover vínculo' }));
    await waitFor(() => expect(api.deploySetLink).toHaveBeenCalledWith({ path: 'C:\\p', vercelProjectId: null, vercelProjectName: null, vercelTeamId: null, productionBranch: null, supabaseRef: 'abcdefghijklmnopqrst' }));
    confirm.mockRestore();
  });

  it('offers removal, not a change, while the token is rejected', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'Not authorized', invalid: true });
    render(<DeployTab />);
    expect(await screen.findByRole('button', { name: 'Remover vínculo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Trocar vínculo' })).toBeNull();
  });

  it('shows why the projects failed instead of saying there are none', async () => {
    api.deployLink.mockResolvedValue(noLink);
    api.deployProjects.mockRejectedValue(new Error('rate limit'));
    render(<DeployTab />);
    expect(await screen.findByText(/rate limit/)).toBeTruthy();
    expect(screen.queryByText('Nenhum projeto encontrado na Vercel.')).toBeNull();
  });

  it('says there are no projects only after a good read', async () => {
    api.deployLink.mockResolvedValue(noLink);
    api.deployProjects.mockResolvedValue({ projects: [], suggested: null });
    render(<DeployTab />);
    expect(await screen.findByText('Nenhum projeto encontrado na Vercel.')).toBeTruthy();
  });
});

describe('token errors', () => {
  beforeEach(() => {
    api.deployLink.mockResolvedValue(noLink);
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
  });

  it('calls the token invalid only for a 401 or 403', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'Forbidden', invalid: true });
    render(<DeployTab />);
    expect(await screen.findByText(/Token inválido: Forbidden/)).toBeTruthy();
  });

  it('reports any other failure as a connection problem', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'fetch failed', invalid: false });
    render(<DeployTab />);
    expect(await screen.findByText('Não foi possível falar com a Vercel: fetch failed')).toBeTruthy();
    expect(screen.queryByText(/Token inválido/)).toBeNull();
  });
});

describe('updated', () => {
  it('keeps the last read and stores a failed reload as an error', async () => {
    api.deployments.mockRejectedValue(new Error('rede caiu'));
    useDeploy.setState({ path: 'C:\\p', info: { deployments: [dep] as never, fetchedAt: 5, error: null } });
    useDeploy.getState().updated('C:\\p');
    await waitFor(() => expect(useDeploy.getState().info?.error).toBe('rede caiu'));
    expect(useDeploy.getState().info).toMatchObject({ deployments: [{ id: 'd1' }], fetchedAt: 5 });
  });

  it('stores a failure without an earlier read', async () => {
    api.deployments.mockRejectedValue(new Error('rede caiu'));
    useDeploy.setState({ path: 'C:\\p', info: null });
    useDeploy.getState().updated('C:\\p');
    await waitFor(() => expect(useDeploy.getState().info).toEqual({ deployments: [], fetchedAt: null, error: 'rede caiu' }));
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

describe('failures', () => {
  it('reports a rejected mark, unmark and mark-all', async () => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deployLink.mockResolvedValue(noLink);
    api.migrations.mockResolvedValue({ present: true, supabaseRef: null, rows });
    api.markMigration.mockRejectedValue(new Error('boom'));
    api.unmarkMigration.mockRejectedValue(new Error('boom'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<DeployTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar 0002.sql como aplicada' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível atualizar a migration', 'boom'));
    notify.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar 0001.sql' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível atualizar a migration', 'boom'));
  });

  it('reports a rejected mark-all', async () => {
    api.deployToken.mockResolvedValue({ configured: false, user: null, error: null });
    api.deployLink.mockResolvedValue(noLink);
    api.migrations.mockResolvedValue({ present: true, supabaseRef: null, rows: rows.map((r) => ({ ...r, state: 'pending', appliedAt: null, outOfOrder: false })) });
    api.markMigration.mockRejectedValue(new Error('boom'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<DeployTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar todas como aplicadas' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível atualizar a migration', 'boom'));
  });

  it('shows the error instead of loading forever when deployments fail', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: 'n', error: null });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockRejectedValue(new Error('rede caiu'));
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    render(<DeployTab />);
    expect(await screen.findByText(/rede caiu/)).toBeTruthy();
    expect(screen.queryByText('Carregando…')).toBeNull();
  });

  it('shows the error with an invalid token when deployments fail', async () => {
    api.deployToken.mockResolvedValue({ configured: true, user: null, error: 'Not authorized' });
    api.deployLink.mockResolvedValue(linked);
    api.deployments.mockRejectedValue(new Error('rede caiu'));
    api.migrations.mockResolvedValue({ present: false, supabaseRef: null, rows: [] });
    render(<DeployTab />);
    expect(await screen.findByText(/rede caiu/)).toBeTruthy();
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
