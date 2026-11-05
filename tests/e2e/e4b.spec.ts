import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { bootToDesktop, setupGitRepo, win } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/auth?t=e2e-token');
  const spaces: { id: string }[] = await (await page.request.get('/api/workspaces')).json();
  for (const w of spaces) await page.request.put(`/api/workspaces/${w.id}/windows`, { data: [] });
  for (const archived of [0, 1]) {
    const list: { id: number }[] = await (await page.request.get(`/api/missions?archived=${archived}`)).json();
    for (const m of list) {
      await page.request.post(`/api/missions/${m.id}/archive`, { data: { archived: true } });
      await page.request.delete(`/api/missions/${m.id}`);
    }
  }
  await bootToDesktop(page);
});

async function openMissions(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: 'Comando' }).fill('Abrir Missões');
  await page.keyboard.press('Enter');
  await expect(win(page, 'missoes')).toBeVisible();
  return win(page, 'missoes');
}

test('creates, edits, drags, finishes, archives and restores', async ({ page }) => {
  const w = await openMissions(page);
  const backlog = w.getByRole('region', { name: 'Backlog' });
  const doing = w.getByRole('region', { name: 'Em curso' });
  await w.getByLabel('Nova missão em Backlog').fill('Primeira');
  await page.keyboard.press('Enter');
  await w.getByLabel('Nova missão em Em curso').fill('Alvo');
  await page.keyboard.press('Enter');
  const card = backlog.getByTestId('mission-card').filter({ hasText: 'Primeira' });
  await card.getByRole('button', { name: /Primeira/ }).click();
  await w.getByLabel('Descrição').fill('texto');
  await w.getByLabel('Título').click();
  await w.getByLabel('Nova subtarefa').fill('passo');
  await page.keyboard.press('Enter');
  await expect(card).toContainText('0/1');
  await w.getByRole('button', { name: 'Fechar detalhe' }).click();
  await card.dragTo(doing.getByTestId('mission-card').filter({ hasText: 'Alvo' }), { targetPosition: { x: 20, y: 4 } });
  await expect(doing.getByTestId('mission-card').first()).toContainText('Primeira');
  await doing.getByTestId('mission-card').first().getByRole('combobox').selectOption('done');
  const done = w.getByRole('region', { name: 'Feito' });
  await done.getByRole('button', { name: /Primeira/ }).click();
  await w.getByRole('button', { name: 'Arquivar' }).click();
  await expect(done.getByTestId('mission-card')).toHaveCount(0);
  await w.getByRole('button', { name: /Arquivadas/ }).click();
  await w.getByRole('button', { name: /Primeira/ }).click();
  await w.getByRole('button', { name: 'Restaurar' }).click();
  await w.getByRole('button', { name: 'Fechar detalhe' }).click();
  await w.getByRole('button', { name: /Arquivadas/ }).click();
  await expect(done.getByTestId('mission-card')).toContainText('Primeira');
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(win(page, 'missoes').getByRole('region', { name: 'Feito' }).getByTestId('mission-card')).toContainText('0/1');
});

test('drags a card below the next one with the lower half of the target', async ({ page }) => {
  const w = await openMissions(page);
  const backlog = w.getByRole('region', { name: 'Backlog' });
  for (const title of ['Topo', 'Base']) {
    await w.getByLabel('Nova missão em Backlog').fill(title);
    await page.keyboard.press('Enter');
    await expect(backlog.getByTestId('mission-card').filter({ hasText: title })).toBeVisible();
  }
  const cards = backlog.getByTestId('mission-card');
  await expect(cards.first()).toContainText('Topo');
  const target = cards.filter({ hasText: 'Base' });
  const box = (await target.boundingBox())!;
  await cards.filter({ hasText: 'Topo' }).dragTo(target, { targetPosition: { x: 20, y: box.height - 4 } });
  await expect(cards.first()).toContainText('Base');
  await expect(cards.last()).toContainText('Topo');
});

test('mission fields follow the theme and stay readable', async ({ page }) => {
  const w = await openMissions(page);
  await w.getByLabel('Nova missão em Backlog').fill('Campos');
  await page.keyboard.press('Enter');
  await w.getByRole('button', { name: /Campos/ }).click();
  const theme = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'color: var(--txt); background: var(--bg); font-family: var(--mono)';
    document.body.append(probe);
    const { color, backgroundColor, fontFamily } = getComputedStyle(probe);
    probe.remove();
    return { color, backgroundColor, fontFamily };
  });
  const fields = [
    w.getByLabel('Filtrar por projeto'), w.getByLabel('Filtrar por prioridade'), w.getByLabel('Buscar missão'),
    w.getByLabel('Nova missão em Backlog'), w.getByRole('combobox', { name: /^Mover M-/ }),
    w.getByLabel('Título'), w.getByLabel('Descrição'), w.getByLabel(/^Prioridade/), w.getByLabel('Prazo'), w.getByLabel('Nova subtarefa'),
  ];
  for (const field of fields) {
    const style = await field.evaluate((el) => {
      const { color, backgroundColor, fontFamily, fontSize, colorScheme } = getComputedStyle(el);
      return { color, backgroundColor, fontFamily, fontSize: parseFloat(fontSize), colorScheme };
    });
    expect(style).toMatchObject({ ...theme, colorScheme: 'dark' });
    expect(style.fontSize).toBeGreaterThanOrEqual(13);
  }
});

test('shows a commit that cites the mission', async ({ page }) => {
  const r = await setupGitRepo(page, 'missionrepo');
  const res = await page.request.post('/api/missions', { data: { title: 'Com commit', projectPath: r.dir } });
  const { id } = await res.json();
  r.sh('commit', '-q', '--allow-empty', '-m', `feat: entrega M-${id}`);
  const w = await openMissions(page);
  await w.getByRole('button', { name: /Com commit/ }).click();
  await w.getByRole('button', { name: `feat: entrega M-${id}` }).click();
  await expect(win(page, 'git')).toBeVisible();
  await expect(win(page, 'git').getByRole('tab', { name: 'Histórico' })).toHaveAttribute('aria-selected', 'true');
});

test('turns a TODO into a mission and removes it from the list', async ({ page }) => {
  const r = await setupGitRepo(page, 'todorepo');
  writeFileSync(resolve(r.dir, 'b.ts'), '// TODO: revisar login\n');
  const w = await openMissions(page);
  await w.getByLabel('Filtrar por projeto').selectOption({ label: 'todorepo' });
  await w.getByRole('button', { name: 'TODOs' }).click();
  await w.getByRole('button', { name: 'Virar missão' }).click();
  await expect(w.getByTestId('mission-todo')).toHaveCount(0);
  await w.getByRole('button', { name: 'TODOs' }).click();
  await expect(w.getByRole('region', { name: 'Backlog' })).toContainText('revisar login');
  expect(r.sh('status', '--short')).toContain('b.ts');
});
