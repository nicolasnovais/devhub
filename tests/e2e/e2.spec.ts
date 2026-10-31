import { expect, test } from '@playwright/test';
import { bootToDesktop, setupProjects, visibleTerm, win } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await bootToDesktop(page);
  await setupProjects(page);
});

async function openAlpha(page: import('@playwright/test').Page) {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('textbox', { name: 'Comando' });
  await input.fill('Abrir projeto alpha');
  await input.press('Enter');
  await expect(page.getByRole('tab', { name: /alpha/ })).toHaveAttribute('aria-selected', 'true');
  await expect(win(page, 'projectPanel')).toBeVisible();
  await expect(win(page, 'terminal')).toBeVisible();
}

test('Projetos lists the fixture projects and opens one in its own workspace', async ({ page }) => {
  await page.getByRole('button', { name: 'Projetos', exact: true }).click();
  const app = win(page, 'projetos');
  await expect(app.getByTestId('project-card').filter({ hasText: 'alpha' })).toBeVisible();
  await expect(app.getByTestId('project-card').filter({ hasText: 'beta' })).toContainText('Python');
  await app.getByTestId('project-card').filter({ hasText: 'alpha' }).click();
  await expect(page.getByRole('tab', { name: /alpha/ })).toHaveAttribute('aria-selected', 'true');
  await expect(win(page, 'projectPanel')).toContainText('Projeto de teste do DEVHUB.');
  await expect(win(page, 'projectPanel')).toHaveAttribute('data-state', 'snapped');
  await expect(win(page, 'terminal')).toHaveAttribute('data-state', 'snapped');

  const tabs = await page.getByRole('tab', { name: /alpha/ }).count();
  await page.getByRole('tab', { name: /Geral/ }).click();
  await expect(page.getByRole('tab', { name: /Geral/ })).toHaveAttribute('aria-selected', 'true'); // the switch animates; wait before going back
  await openAlpha(page);
  expect(await page.getByRole('tab', { name: /alpha/ }).count()).toBe(tabs);
});

test('the terminal runs commands and keeps its screen across a reload', async ({ page }) => {
  await openAlpha(page);
  const term = win(page, 'terminal');
  await expect(visibleTerm(page)).toContainText('alpha', { timeout: 15_000 }); // the prompt shows the folder
  await term.locator('[data-testid="termview"]:visible .xterm').click();
  await page.keyboard.type('echo e2e-$((40+2))');
  await page.keyboard.press('Enter');
  await expect(visibleTerm(page)).toContainText('e2e-42', { timeout: 15_000 });
  await page.waitForTimeout(900); // layout autosave
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(visibleTerm(page)).toContainText('e2e-42', { timeout: 15_000 });
});

test('script buttons run in a terminal tab and focus it on the second click', async ({ page }) => {
  await openAlpha(page);
  const panel = win(page, 'projectPanel');
  await panel.locator('[data-script="hello"]').click();
  await expect(win(page, 'terminal').getByRole('tab', { name: /hello/ })).toBeVisible({ timeout: 20_000 });
  await expect(visibleTerm(page)).toContainText('hello-42', { timeout: 20_000 });

  const wait = panel.locator('[data-script="wait"]');
  await wait.click();
  await expect(wait).toContainText('rodando', { timeout: 10_000 });
  const count = await win(page, 'terminal').getByRole('tab').count();
  await wait.click();
  expect(await win(page, 'terminal').getByRole('tab').count()).toBe(count);
  await expect(win(page, 'terminal').getByRole('tab', { name: /wait/ })).toHaveAttribute('aria-selected', 'true');
});

test('Telemetria shows live cards and the history chart', async ({ page }) => {
  await page.getByRole('button', { name: 'Telemetria', exact: true }).click();
  const app = win(page, 'telemetria');
  await expect(app.locator('.k').first()).toContainText('%');
  await expect(app.getByRole('img', { name: /CPU e RAM/ })).toBeVisible();
  await app.getByRole('button', { name: '24 h' }).click();
  await expect(app.getByRole('button', { name: '24 h' })).toHaveAttribute('aria-pressed', 'true');
});

test('the keep-awake chip cycles its modes', async ({ page }) => {
  // Earlier tests leave project processes running (the `wait` script); auto mode would count them, so stop every session first.
  const sessions: { id: string }[] = await (await page.request.get('/api/pty')).json();
  for (const s of sessions) await page.request.delete(`/api/pty/${s.id}`);
  await page.request.put('/api/settings', { data: { keepAwake: 'auto' } });
  const chip = page.getByTestId('keepawake-chip');
  await expect(chip).toContainText('desligamento: normal', { timeout: 15_000 });
  await chip.click();
  await expect(chip).toContainText('ligado · manual', { timeout: 10_000 });
  await chip.click();
  await expect(chip).toContainText('desligamento: normal', { timeout: 10_000 });
  await chip.click();
  await expect(chip).toContainText('desligamento: normal');
});
