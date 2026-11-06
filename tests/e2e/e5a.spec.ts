import { expect, test, type Page } from '@playwright/test';
import type { GamificationProfile } from '../../shared/types.ts';
import { bootToDesktop, setupGitRepo, win } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/auth?t=e2e-token');
  const spaces: { id: string }[] = await (await page.request.get('/api/workspaces')).json();
  for (const w of spaces) await page.request.put(`/api/workspaces/${w.id}/windows`, { data: [] });
  await bootToDesktop(page);
});

const sync = async (page: Page): Promise<GamificationProfile> => (await page.request.post('/api/gamification/sync')).json();

async function openProfile(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: 'Comando' }).fill('Abrir Perfil');
  await page.keyboard.press('Enter');
  await expect(win(page, 'perfil')).toBeVisible();
  return win(page, 'perfil');
}

test('a new commit becomes XP and unlocks the first achievement', async ({ page }) => {
  const r = await setupGitRepo(page, 'xprepo');
  await sync(page);
  // Commits are dated in whole seconds; keep this one clearly after the game started.
  await page.waitForTimeout(1500);
  const subject = `feat: xp ${Date.now()}`;
  r.sh('commit', '-q', '--allow-empty', '-m', subject);
  const w = await openProfile(page);
  await w.getByRole('button', { name: 'Sincronizar' }).click();
  const row = w.locator('.xp-list li').filter({ hasText: subject });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/\+10 XP|teto diário/);
  await w.getByRole('tab', { name: 'Conquistas' }).click();
  await expect(w.locator('.ach.on').filter({ hasText: 'Primeiro Commit' })).toBeVisible();
});

test('a finished mission counts once, even after moving out and back', async ({ page }) => {
  await sync(page);
  const title = `Gamificada ${Date.now()}`;
  const { id } = await (await page.request.post('/api/missions', { data: { title } })).json();
  const move = (column: string) => page.request.post(`/api/missions/${id}/move`, { data: { column, beforeId: null } });
  await move('done');
  const first = await sync(page);
  expect(first.recent.filter((e) => e.kind === 'mission' && e.label === title)).toHaveLength(1);
  await move('doing');
  await move('done');
  const second = await sync(page);
  expect(second.recent.filter((e) => e.kind === 'mission' && e.label === title)).toHaveLength(1);
  expect(second.xp).toBe(first.xp);
});

test('the profile and the level chip survive a reload', async ({ page }) => {
  const { xp, level, rank } = await sync(page);
  const w = await openProfile(page);
  await expect(w.getByText(`${xp} XP`).first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: `Perfil: nível ${level}, ${rank}` })).toBeVisible();
  await page.getByRole('button', { name: `Perfil: nível ${level}, ${rank}` }).click();
  await expect(win(page, 'perfil').getByText(`${xp} XP`).first()).toBeVisible();
});
