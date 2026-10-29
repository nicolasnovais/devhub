# Part 4 — Autostart, e2e e fechamento (Tasks 18–20)

Read `00-index.md` (Global Constraints) first.

---

### Task 18: Supervisor + autostart

**Files:**
- Create: `scripts/restart-policy.ts`, `scripts/supervisor.ts`, `scripts/autostart-install.ps1`, `scripts/autostart-remove.ps1`
- Modify: `server/system.ts` (also detect the Startup-folder fallback)
- Test: `tests/unit/scripts/restart-policy.test.ts`

**Interfaces:**
- Produces:
  - `MAX_RESTARTS = 5`, `WINDOW_MS = 60_000`
  - `shouldRestart(history: number[], now: number): boolean`
  - `logFileName(d: Date): string`, which returns `devhub-YYYY-MM-DD.log`
  - `expiredLogs(files: string[], now: Date, keepDays?: number): string[]`
  - `findBrowser(candidates: string[], exists: (p: string) => boolean): string | null`
  - `npm run autostart:install` and `npm run autostart:remove`

- [ ] **Step 1: Write the failing test `tests/unit/scripts/restart-policy.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { expiredLogs, findBrowser, logFileName, shouldRestart } from '../../../scripts/restart-policy.ts';

describe('shouldRestart', () => {
  it('allows up to 5 restarts per minute', () => {
    const now = 100_000;
    expect(shouldRestart([], now)).toBe(true);
    expect(shouldRestart([now - 1, now - 2, now - 3, now - 4], now)).toBe(true);
    expect(shouldRestart([now - 1, now - 2, now - 3, now - 4, now - 5], now)).toBe(false);
    expect(shouldRestart([now - 61_000, now - 62_000, now - 63_000, now - 64_000, now - 65_000], now)).toBe(true);
  });
});

describe('logs', () => {
  it('names daily files and expires those older than 7 days', () => {
    expect(logFileName(new Date(2026, 9, 29))).toBe('devhub-2026-10-29.log');
    const files = ['devhub-2026-10-29.log', 'devhub-2026-10-22.log', 'devhub-2026-10-21.log', 'other.txt'];
    expect(expiredLogs(files, new Date(2026, 9, 29))).toEqual(['devhub-2026-10-21.log']);
  });
});

describe('findBrowser', () => {
  it('returns the first existing candidate', () => {
    expect(findBrowser(['a', 'b', 'c'], (p) => p !== 'a')).toBe('b');
    expect(findBrowser(['a'], () => false)).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails, then implement `scripts/restart-policy.ts`**

Run: `npx vitest run tests/unit/scripts` → FAIL.

```ts
export const MAX_RESTARTS = 5;
export const WINDOW_MS = 60_000;

export function shouldRestart(history: number[], now: number): boolean {
  return history.filter((t) => now - t < WINDOW_MS).length < MAX_RESTARTS;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const logFileName = (d: Date): string => `devhub-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`;

export function expiredLogs(files: string[], now: Date, keepDays = 7): string[] {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - keepDays).getTime();
  return files.filter((f) => {
    const m = /^devhub-(\d{4})-(\d{2})-(\d{2})\.log$/.exec(f);
    return m !== null && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() < cutoff;
  });
}

export function findBrowser(candidates: string[], exists: (p: string) => boolean): string | null {
  return candidates.find(exists) ?? null;
}
```

Run again → PASS (3 tests).

- [ ] **Step 3: Implement `scripts/supervisor.ts`**

```ts
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';
import { expiredLogs, findBrowser, logFileName, shouldRestart } from './restart-policy.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const logsDir = join(dataDir, 'logs');
const noBrowser = process.argv.includes('--no-browser');
mkdirSync(logsDir, { recursive: true });
for (const f of expiredLogs(readdirSync(logsDir), new Date())) rmSync(join(logsDir, f), { force: true });

const log = (line: string) => appendFileSync(join(logsDir, logFileName(new Date())), `[${new Date().toISOString()}] ${line}\n`);

const readConfig = (): { token: string; port: number } | null => {
  try {
    return JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8'));
  } catch {
    return null;
  }
};

const portOpen = (port: number) =>
  new Promise<boolean>((done) => {
    const s = connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); done(true); });
    s.once('error', () => done(false));
  });

async function waitPort(port: number, timeoutMs = 20_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function openBrowser(): void {
  const cfg = readConfig();
  if (noBrowser || !cfg) return;
  const local = process.env.LOCALAPPDATA ?? '';
  const exe = findBrowser(
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      join(local, 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ],
    existsSync,
  );
  if (!exe) return log('nenhum Chrome/Edge encontrado; abra o link manualmente');
  spawn(exe, [`--app=http://127.0.0.1:${cfg.port}/auth?t=${cfg.token}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref();
  log(`navegador aberto: ${exe}`);
}

const history: number[] = [];
let opened = false;

function start(): void {
  const child = spawn(process.execPath, [join(root, 'server', 'index.ts')], { cwd: root, windowsHide: true, env: process.env });
  child.stdout.on('data', (d) => log(String(d).trimEnd()));
  child.stderr.on('data', (d) => log(`ERRO ${String(d).trimEnd()}`));
  child.on('exit', (code) => {
    log(`servidor saiu (código ${code})`);
    const now = Date.now();
    if (shouldRestart(history, now)) {
      history.push(now);
      setTimeout(start, 1000);
    } else {
      log('reinícios demais em 1 minuto; supervisor parou');
      process.exit(1);
    }
  });
  if (!opened) {
    opened = true;
    const port = Number(process.env.DEVHUB_PORT ?? readConfig()?.port ?? 7777);
    void waitPort(port).then((up) => (up ? openBrowser() : log('servidor não abriu a porta em 20s')));
  }
}

const port = Number(process.env.DEVHUB_PORT ?? readConfig()?.port ?? 7777);
if (await portOpen(port)) {
  log('servidor já estava rodando; só abrindo o navegador');
  openBrowser();
} else {
  log('supervisor iniciado');
  start();
}
```

- [ ] **Step 4: Create `scripts/autostart-install.ps1`**

Keep this file ASCII-only. Windows PowerShell 5.1 reads BOM-less scripts with the ANSI code page and garbles accents.

```powershell
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source

if (-not (Test-Path (Join-Path $root 'web\dist\index.html'))) {
  Write-Host 'Gerando build da interface...'
  Push-Location $root
  npm run build
  Pop-Location
}

$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
$vbs = Join-Path $data 'launch.vbs'
$supervisor = Join-Path $root 'scripts\supervisor.ts'
@"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "$root"
sh.Run """$node"" ""$supervisor""", 0, False
"@ | Set-Content -Encoding ASCII $vbs

try {
  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'DEVHUB' -Action $action -Trigger $trigger -Settings $settings -Description 'Inicia o DEVHUB OS no logon' -Force | Out-Null
  Write-Host 'Autostart instalado como tarefa agendada "DEVHUB".'
} catch {
  Write-Host "Tarefa agendada recusada ($($_.Exception.Message)). Usando a pasta Inicializar."
  $startup = [Environment]::GetFolderPath('Startup')
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut((Join-Path $startup 'DEVHUB.lnk'))
  $lnk.TargetPath = 'wscript.exe'
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $root
  $lnk.Save()
  Write-Host 'Autostart instalado como atalho na pasta Inicializar.'
}
Write-Host "Para abrir agora: wscript `"$vbs`""
```

- [ ] **Step 5: Create `scripts/autostart-remove.ps1`**

```powershell
$root = Split-Path -Parent $PSScriptRoot
try { Unregister-ScheduledTask -TaskName 'DEVHUB' -Confirm:$false -ErrorAction Stop; Write-Host 'Tarefa "DEVHUB" removida.' } catch { Write-Host 'Nenhuma tarefa "DEVHUB" encontrada.' }
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'DEVHUB.lnk'
if (Test-Path $lnk) { Remove-Item $lnk -Confirm:$false; Write-Host 'Atalho da pasta Inicializar removido.' }
$vbs = Join-Path $root 'data\launch.vbs'
if (Test-Path $vbs) { Remove-Item $vbs -Confirm:$false }
Write-Host 'Autostart desativado.'
```

- [ ] **Step 6: Update `server/system.ts`**

```ts
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const startupShortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'DEVHUB.lnk');

export function isAutostartInstalled(): Promise<boolean> {
  if (existsSync(startupShortcut())) return Promise.resolve(true);
  return new Promise((resolve) => {
    execFile('schtasks', ['/Query', '/TN', 'DEVHUB'], { windowsHide: true }, (err) => resolve(!err));
  });
}
```

- [ ] **Step 7: Smoke-test the supervisor without the browser**

Run: `node scripts/supervisor.ts --no-browser`
Expected: within a few seconds `data/logs/devhub-<today>.log` contains `supervisor iniciado` and the server's `DEVHUB pronto em …` line. Stop it with Ctrl+C.

- [ ] **Step 8: Run unit tests and commit**

Run: `npm test` → PASS.

```bash
git add scripts server tests
git commit -m "feat(autostart): supervisor with restart policy, log rotation and Windows autostart scripts"
```

The install script itself is checked on the user's PC in the manual checklist (Task 20). It changes the user's logon tasks, so do not run it during automated execution.

---

### Task 19: Testes e2e

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/helpers.ts`, `tests/e2e/desktop.spec.ts`

**Interfaces:**
- Consumes: the built UI and the server. Test hooks used: `data-testid="boot" | "desktop" | "window"`, `data-app`, `data-state`, `role="tab"` with `aria-selected`, dock buttons with `aria-label` = app title, `aria-label="Novo espaço"`, `role="alert"` for the connection banner.

- [ ] **Step 1: Install the Chromium browser for Playwright**

Run: `npx playwright install chromium`
Expected: downloads Chromium (one time).

- [ ] **Step 2: Create `playwright.config.ts`**

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:7788', viewport: { width: 1600, height: 900 } },
  webServer: {
    command: 'node -e "require(\'fs\').rmSync(\'test-results/e2e-data\',{recursive:true,force:true})" && npm run build && node server/index.ts',
    url: 'http://127.0.0.1:7788/auth?t=e2e-token',
    env: { DEVHUB_DATA: 'test-results/e2e-data', DEVHUB_TOKEN: 'e2e-token', DEVHUB_PORT: '7788' },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
```

- [ ] **Step 3: Create `tests/e2e/helpers.ts`**

```ts
import { expect, type Page } from '@playwright/test';

export async function bootToDesktop(page: Page): Promise<void> {
  await page.goto('/auth?t=e2e-token');
  await page.request.put('/api/settings', { data: { quality: 'off', fastBoot: true, sound: false } });
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('boot')).toBeHidden({ timeout: 10_000 });
}

export const win = (page: Page, app: string) => page.locator(`[data-testid="window"][data-app="${app}"]`);
```

Setting `quality: 'off'` keeps the e2e run fast and independent of GPU support. The 3D path is covered by the manual checklist.

- [ ] **Step 4: Create `tests/e2e/desktop.spec.ts`**

```ts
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
  await expect(page.getByText('falha')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
});
```

The workspace test creates the workspace "varzeapro". Every test starts with a fresh data folder only once per run (the `webServer` command wipes it), so the tests share state in file order. The first test runs before any workspace exists, and the last ones do not depend on the active workspace.

- [ ] **Step 5: Run the e2e suite**

Run: `npm run test:e2e`
Expected: 6 passed.

If the snap test fails because the window lands as `normal`, print `await page.getByTestId('desktop').boundingBox()` and confirm the pointer ends within 16px of the desktop's left edge.

- [ ] **Step 6: Commit**

```bash
git add playwright.config.ts tests/e2e
git commit -m "test(e2e): boot, windows, workspaces, palette and connection handling"
```

---

### Task 20: Checklist, README e verificação final

**Files:**
- Create: `docs/checklist-manual.md`, `README.md`

- [ ] **Step 1: Create `docs/checklist-manual.md`**

```markdown
# Checklist manual · E1 Fundação

Marque cada item no seu PC. Se algo falhar, anote o que viu e me mostre.

## Visual e 3D
- [ ] No boot, o logo se desenha, as 7 linhas ficam "ok", aparece "Bem-vindo de volta, Nicolas." e a tela abre como persiana.
- [ ] O núcleo 3D aparece com anéis girando, chuva de glifos ao fundo e reflexo no piso.
- [ ] Configurações → Visual 3D → Eco: o reflexo some e a chuva fica mais leve.
- [ ] Configurações → Desligado: aparece o fundo estático e tudo continua funcionando.
- [ ] Automático: depois de 2 minutos sem mexer, o 3D fica mais leve. Ao mexer o mouse, volta.
- [ ] Trocar de aba do Chrome e voltar: o 3D pausa e retoma (o Gerenciador de Tarefas mostra a GPU caindo).
- [ ] Todos os textos são legíveis sem esforço.

## Janelas e espaços
- [ ] Abrir, arrastar, redimensionar pelas bordas e cantos, minimizar, maximizar e fechar funcionam.
- [ ] Arrastar até a borda esquerda/direita encaixa em metade, até um canto encaixa em quarto, e até o topo maximiza.
- [ ] Alt+← / Alt+→ / Alt+↑ / Alt+↓ funcionam na janela focada.
- [ ] Criar espaço, renomear com duplo clique, arrastar a aba para reordenar e apagar com o botão direito.
- [ ] Ctrl+1…9 e Ctrl+Alt+←/→ trocam de espaço com a varredura amarela e a câmera se movendo.
- [ ] Fechar o Chrome, abrir de novo: os espaços e as janelas voltam no lugar.

## Sistema
- [ ] Ctrl+K abre a paleta. Buscar "eco" e Enter muda a qualidade do 3D.
- [ ] CPU e RAM no topo batem com o Gerenciador de Tarefas (diferença pequena é normal).
- [ ] Os sons tocam baixo e somem ao desligar em Configurações.
- [ ] Parar o servidor (fechar a janela do supervisor ou matar o node): aparece "Conexão perdida". Ao voltar, o aviso some.

## Autostart
- [ ] `npm run autostart:install` termina sem erro.
- [ ] Reiniciar o PC: o DEVHUB abre sozinho em janela de app, sem barra do Chrome.
- [ ] O app Sobre mostra "Iniciar com o Windows: Instalado".
- [ ] `npm run autostart:remove` desfaz tudo, e o próximo logon não abre o DEVHUB.
```

- [ ] **Step 2: Create `README.md`**

```markdown
# DEVHUB OS

Estação de comando local do Nicolas: um "sistema operacional" no navegador para gerenciar os projetos de desenvolvimento, com desktop 3D, janelas, espaços de trabalho, paleta de comandos e notificações.

## Requisitos

- Windows 10/11
- Node.js 24 ou mais novo
- Google Chrome (ou Microsoft Edge)

## Uso diário

    npm install
    npm run build
    npm start

O terminal mostra um link `http://127.0.0.1:7777/auth?t=…`. Abra esse link uma vez; depois disso o navegador guarda o acesso.

Para abrir junto com o Windows:

    npm run autostart:install     # instala
    npm run autostart:remove      # remove

## Desenvolvimento

    npm run dev          # servidor + Vite com recarga instantânea (http://localhost:5173)
    npm test             # testes unitários (Vitest)
    npm run test:e2e     # testes de interface (Playwright)
    npm run typecheck

Para entrar no modo dev, abra `http://localhost:5173/auth?t=<token>` com o token de `data/config.json`.

## Atalhos

| Atalho | Ação |
|---|---|
| Ctrl+K | paleta de comandos |
| Ctrl+1…9 | ir para o espaço N |
| Ctrl+Alt+← / → | espaço anterior / próximo |
| Alt+← / → | encaixar a janela à esquerda / direita |
| Alt+↑ / ↓ | maximizar / restaurar ou minimizar |
| Esc (no boot) | acelerar o boot |

## Dados

Tudo fica em `data/` (fora do git): `devhub.db` (SQLite), `config.json` (token) e `logs/`.

## Roteiro

E1 Fundação (esta versão) · E2 Projetos, Terminal e Telemetria · E3 Arquivos · E4 Git & Deploy e Missões · E5 Gamificação · E6 Claude e voz.
```

- [ ] **Step 3: Run the full verification**

Run, in order: `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e`
Expected: all succeed. Record the test counts for the handoff message.

- [ ] **Step 4: Commit**

```bash
git add docs/checklist-manual.md README.md
git commit -m "docs: manual checklist and README for E1"
```

- [ ] **Step 5: Hand off**

Tell the user that E1 is code-complete and list the verification results. Ask them to run `npm run autostart:install` and the manual checklist. The autostart changes their logon tasks, so they run it themselves.
