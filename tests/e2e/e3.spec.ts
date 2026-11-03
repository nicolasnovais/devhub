import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { bootToDesktop, setupFiles, win } from './helpers.ts';

let root: string;
/** Earlier specs leave windows and drafts behind; start each E3 test from a clean layout. */
async function resetState(page: Page) {
  await page.goto('/auth?t=e2e-token');
  const spaces: { id: string }[] = await (await page.request.get('/api/workspaces')).json();
  for (const w of spaces) await page.request.put(`/api/workspaces/${w.id}/windows`, { data: [] });
  const drafts: { path: string }[] = await (await page.request.get('/api/files/drafts')).json();
  for (const d of drafts) await page.request.delete('/api/files/drafts', { data: { path: d.path } });
}

test.beforeEach(async ({ page }) => {
  await resetState(page);
  await bootToDesktop(page);
  root = await setupFiles(page);
});

async function palette(page: Page, text: string) {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('textbox', { name: 'Comando' });
  await input.fill(text);
  return input;
}

async function openArquivos(page: Page) {
  const input = await palette(page, 'Abrir Arquivos');
  await input.press('Enter');
  const app = win(page, 'arquivos');
  await expect(app).toBeVisible();
  await app.locator('.files-side').getByRole('button', { name: 'e2e-files' }).click();
  return app;
}

async function openAppTs(page: Page) {
  const app = await openArquivos(page);
  await app.getByTestId('tree-row').filter({ hasText: 'src' }).click();
  await app.getByTestId('tree-row').filter({ hasText: 'app.ts' }).click();
  await expect(app.locator('.cm-content')).toContainText('export const needle');
  return app;
}

test('edits and saves a file', async ({ page }) => {
  const app = await openAppTs(page);
  await app.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('// e2e\n');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).toContainText('●');
  await page.keyboard.press('Control+s');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).not.toContainText('●');
  expect(readFileSync(resolve(root, 'src', 'app.ts'), 'utf8')).toMatch(/^\/\/ e2e\n/);
});

test('reloads a clean tab on an outside change and flags a dirty one', async ({ page }) => {
  const app = await openAppTs(page);
  await page.waitForTimeout(1000); // the file watch is subscribed shortly after the tab opens
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const changedOutside = true;\n');
  await expect(app.locator('.cm-content')).toContainText('changedOutside', { timeout: 10_000 });
  await app.locator('.cm-content').click();
  await page.keyboard.type('mine ');
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const second = true;\n');
  await expect(app.getByRole('alert')).toContainText('O arquivo mudou no disco', { timeout: 10_000 });
  await app.getByRole('button', { name: 'Manter o meu' }).click();
  await expect(app.getByRole('alert')).toHaveCount(0);
  await app.locator('.cm-content').click(); // the banner button took the focus and unmounted
  await page.keyboard.press('Control+s');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).not.toContainText('●');
  expect(readFileSync(resolve(root, 'src', 'app.ts'), 'utf8')).toContain('mine ');
});

test('restores unsaved changes after a reload', async ({ page }) => {
  const app = await openAppTs(page);
  await app.locator('.cm-content').click();
  await page.keyboard.type('draft-text ');
  await page.waitForTimeout(1500); // draft is saved 1 s after the last key
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  const again = win(page, 'arquivos');
  await expect(again.locator('.cm-content')).toContainText('draft-text', { timeout: 15_000 });
  await expect(again.getByText('Alterações não salvas restauradas.')).toBeVisible();
});

test('creates, renames and trashes from the tree', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  const app = await openArquivos(page);
  await app.getByRole('button', { name: 'Novo arquivo' }).click();
  await app.getByLabel('Nome do arquivo').fill('notes.md');
  await app.getByLabel('Nome do arquivo').press('Enter');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'notes.md' })).toBeVisible();
  await app.getByTestId('tree-row').filter({ hasText: 'notes.md' }).click();
  await app.getByTestId('tree').press('F2');
  await app.getByLabel('Novo nome').fill('renamed.md');
  await app.getByLabel('Novo nome').press('Enter');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'renamed.md' })).toBeVisible();
  await app.getByTestId('tree-row').filter({ hasText: 'renamed.md' }).click();
  await app.getByTestId('tree').press('Delete');
  await expect(app.getByTestId('tree-row').filter({ hasText: 'renamed.md' })).toHaveCount(0, { timeout: 10_000 });
});

test('previews Markdown, CSV and images', async ({ page }) => {
  const app = await openArquivos(page);
  await app.getByTestId('tree-row').filter({ hasText: 'README.md' }).click();
  await expect(app.locator('.md h1')).toHaveText('Fixture E3');
  await app.getByTestId('tree-row').filter({ hasText: 'data.csv' }).click();
  await expect(app.locator('.csv th')).toHaveText(['nome', 'idade']);
  await app.getByTestId('tree-row').filter({ hasText: 'logo.png' }).click();
  await expect(app.locator('.img-stage img')).toBeVisible();
});

test('Busca finds content and opens the line', async ({ page }) => {
  const input = await palette(page, 'Buscar no conteúdo');
  await input.press('Enter');
  const busca = win(page, 'busca');
  await busca.getByLabel('Buscar', { exact: true }).fill('needle');
  await expect(busca.getByTestId('result-line')).toHaveCount(1, { timeout: 10_000 });
  await busca.getByTestId('result-line').click();
  const app = win(page, 'arquivos');
  await expect(app.getByRole('tab', { name: /app\.ts/ })).toHaveAttribute('aria-selected', 'true');
  await expect(app.locator('.cm-activeLine')).toContainText('needle');
});

test('Ctrl+K finds a file by name', async ({ page }) => {
  await palette(page, 'app.ts');
  const hit = page.getByRole('option', { name: 'app.ts src' });
  await expect(hit).toBeVisible({ timeout: 5000 });
  await hit.click();
  await expect(win(page, 'arquivos').getByRole('tab', { name: /app\.ts/ })).toHaveAttribute('aria-selected', 'true');
});
