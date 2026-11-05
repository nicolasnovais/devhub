import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

/** 1×1 transparent PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

export async function setupFiles(page: Page): Promise<string> {
  const root = resolve('test-results/e2e-files');
  // Empty the root instead of deleting it: the server keeps a watcher on the folder, and a deleted-and-recreated root silences it until its 30 s retry.
  mkdirSync(root, { recursive: true });
  for (const name of readdirSync(root)) rmSync(resolve(root, name), { recursive: true, force: true });
  mkdirSync(resolve(root, 'src'), { recursive: true });
  writeFileSync(resolve(root, 'src', 'app.ts'), 'export const needle = 1;\nexport const other = 2;\n');
  writeFileSync(resolve(root, 'README.md'), '# Fixture E3\n\nTexto de teste.\n');
  writeFileSync(resolve(root, 'data.csv'), 'nome;idade\nAna;30\nBia;25\n');
  writeFileSync(resolve(root, 'logo.png'), PNG);
  // The fixture lives inside the repo, which the default project root (Desktop\Codigos) contains; an indexed root nested in another is skipped.
  const projects = resolve('test-results/e2e-projects');
  mkdirSync(projects, { recursive: true });
  await page.request.put('/api/settings', { data: { projectRoots: [projects], fileRoots: [root] } });
  await expect.poll(async () => {
    const info = await (await page.request.get('/api/files/roots')).json();
    return info.index.some((s: { root: string; state: string }) => s.root.toLowerCase() === root.toLowerCase() && s.state === 'ready');
  }, { timeout: 15_000 }).toBe(true);
  return root;
}

export const visibleTerm =(page: Page) => page.locator('[data-testid="termview"]:visible .xterm-rows');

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
