import { expect, test, type Page } from '@playwright/test';
import type { GamificationProfile } from '../../shared/types.ts';
import { bootToDesktop, win } from './helpers.ts';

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

test('the Perfil shows five quests and six skill branches, with Sincronizar in view', async ({ page }) => {
  await sync(page);
  const w = await openProfile(page);
  await expect(w.getByRole('button', { name: 'Sincronizar' })).toBeInViewport();
  await w.getByRole('tab', { name: 'Quests' }).click();
  await expect(w.locator('.quest')).toHaveCount(5);
  await w.getByRole('tab', { name: 'Skills' }).click();
  await expect(w.locator('.skill')).toHaveCount(6);
});

test('a boss loses HP when a subtask is done and pays its bonus only at zero HP', async ({ page }) => {
  await sync(page);
  const title = `Chefe ${Date.now()}`;
  const { id } = await (await page.request.post('/api/missions', { data: { title, difficulty: 'boss' } })).json();
  const subtasks = (done: boolean) => page.request.put(`/api/missions/${id}/subtasks`, { data: { subtasks: [{ text: 'golpe', done }] } });
  await subtasks(false);
  const before = (await sync(page)).bosses.find((b) => b.missionId === id)!;
  expect(before.maxHp).toBe(125);
  await subtasks(true);
  const after = (await sync(page)).bosses.find((b) => b.missionId === id)!;
  expect(after.hp).toBe(before.hp - 25);

  const w = await openProfile(page);
  await w.getByRole('tab', { name: 'Chefes' }).click();
  await expect(w.locator('.boss').filter({ hasText: title })).toContainText(`${after.hp}/125 HP`);

  await page.request.post(`/api/missions/${id}/move`, { data: { column: 'done', beforeId: null } });
  const done = await sync(page);
  expect(done.bosses.find((b) => b.missionId === id)).toBeUndefined();
  expect(done.recent.filter((e) => e.kind === 'boss' && e.label === title)).toEqual([]);
});
