import { expect, test } from '@playwright/test';
import { bootToDesktop, win } from './helpers.ts';

test('boot completes and lands on the Geral workspace', async ({ page }) => {
  await bootToDesktop(page);
  await expect(page.getByRole('tab', { name: /Geral/ })).toHaveAttribute('aria-selected', 'true');
});

test('opens an app from the dock, snaps it, maximizes and restores', async ({ page }) => {
  await bootToDesktop(page);
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const w = win(page, 'settings');
  await expect(w).toHaveAttribute('data-state', 'normal');
  // The window opens with a 0.5 s win-in animation (transform + clip-path); a title measured or grabbed mid-animation is shifted/clipped and the drag misses it.
  await w.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

  const title = w.locator('.win-title');
  const tb = (await title.boundingBox())!;
  const desk = (await page.getByTestId('desktop').boundingBox())!;
  await page.mouse.move(tb.x + 60, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(desk.x + 4, desk.y + desk.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(w).toHaveAttribute('data-state', 'snapped');

  await title.dblclick();
  await expect(w).toHaveAttribute('data-state', 'maximized');
  await title.dblclick();
  await expect(w).toHaveAttribute('data-state', 'normal');
});

test('workspaces keep their windows across a reload', async ({ page }) => {
  await bootToDesktop(page);
  await page.getByRole('button', { name: 'Novo espaço' }).click();
  const name = page.getByRole('textbox', { name: 'Nome do espaço' });
  await name.fill('varzeapro');
  await name.press('Enter');
  await expect(page.getByRole('tab', { name: /varzeapro/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Sobre', exact: true }).click();
  await expect(win(page, 'about')).toBeVisible();
  await page.waitForTimeout(900);

  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('tab', { name: /varzeapro/ })).toHaveAttribute('aria-selected', 'true');
  await expect(win(page, 'about')).toBeVisible();

  await page.getByRole('tab', { name: /Geral/ }).click();
  await expect(win(page, 'about')).toHaveCount(0);
});

test('Ctrl+K runs an action', async ({ page }) => {
  await bootToDesktop(page);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('textbox', { name: 'Comando' });
  await input.fill('notifica');
  await input.press('Enter');
  await expect(win(page, 'notifications')).toBeVisible();
});

test('shows the connection banner when the live channel drops and recovers', async ({ page }) => {
  const sockets: { close: () => Promise<void> }[] = [];
  await page.routeWebSocket('**/ws', (ws) => {
    ws.connectToServer();
    sockets.push(ws);
  });
  await bootToDesktop(page);
  await sockets[sockets.length - 1].close();
  await expect(page.getByRole('alert')).toContainText('Conexão perdida');
  await expect(page.getByRole('alert')).toBeHidden({ timeout: 10_000 });
});

test('boot stops with a retry button when the live channel is down', async ({ page }) => {
  await page.goto('/auth?t=e2e-token');
  await page.request.put('/api/settings', { data: { quality: 'off', fastBoot: true, sound: false } });
  await page.routeWebSocket('**/ws', (ws) => ws.close());
  await page.reload();
  await expect(page.getByText('falha')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
});
