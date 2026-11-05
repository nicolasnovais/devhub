import { mkdirSync, writeFileSync } from 'node:fs';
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
