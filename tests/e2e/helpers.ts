import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';

export async function bootToDesktop(page: Page): Promise<void> {
  await page.goto('/auth?t=e2e-token');
  await page.request.put('/api/settings', { data: { quality: 'off', fastBoot: true, sound: false } });
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('boot')).toBeHidden({ timeout: 10_000 });
}

export const win = (page: Page, app: string) => page.locator(`[data-testid="window"][data-app="${app}"]`);

export async function setupProjects(page: Page): Promise<string> {
  const root = resolve('test-results/e2e-projects');
  mkdirSync(resolve(root, 'alpha'), { recursive: true });
  mkdirSync(resolve(root, 'beta'), { recursive: true });
  writeFileSync(resolve(root, 'alpha', 'package.json'), JSON.stringify({
    name: 'alpha',
    scripts: {
      hello: "node -e \"console.log('hello-'+(40+2))\"",
      wait: 'node -e "setTimeout(()=>{},60000)"',
    },
  }));
  writeFileSync(resolve(root, 'alpha', 'README.md'), '# Alpha\n\nProjeto de teste do DEVHUB.');
  writeFileSync(resolve(root, 'beta', 'requirements.txt'), 'flask\n');
  await page.request.put('/api/settings', { data: { projectRoots: [root], keepAwake: 'off' } });
  await expect.poll(async () => (await (await page.request.get('/api/projects')).json()).projects.map((p: { name: string }) => p.name)).toContain('alpha');
  return root;
}

export const visibleTerm = (page: Page) => page.locator('[data-testid="termview"]:visible .xterm-rows');
