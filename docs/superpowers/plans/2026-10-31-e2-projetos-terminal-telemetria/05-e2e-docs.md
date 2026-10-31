# E2 · Part 5 — E2E tests, manual checklist and README

Read `00-index.md` first. It holds the global constraints.

---

### Task 23: E2E tests, manual checklist and README

**Files:**
- Create: `tests/e2e/e2.spec.ts`
- Modify: `tests/e2e/helpers.ts`
- Modify: `docs/checklist-manual.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: the whole E2 build; the E1 e2e helpers (`bootToDesktop`, `win`).
- Produces:
  - `setupProjects(page): Promise<string>` in `helpers.ts` — writes fixture projects under `test-results/e2e-projects`, points `projectRoots` at it, sets `keepAwake: 'off'` and returns the absolute root
  - `visibleTerm(page)` — locator of the visible terminal rows

The Playwright web server (E1 config) uses one fresh `DEVHUB_DATA` per run and keeps state between tests in that run. The E2 tests therefore assert behaviour that holds whether a project workspace already exists or not.

- [ ] **Step 1: Add the helpers**

Append to `tests/e2e/helpers.ts`:

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
```

Merge the `expect, type Page` import with the existing one at the top of the file.

- [ ] **Step 2: Write the E2E tests**

Create `tests/e2e/e2.spec.ts`:

```ts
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
  await expect(win(page, 'terminal').getByRole('tab', { name: /hello/ })).toBeVisible();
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
  await page.request.put('/api/settings', { data: { keepAwake: 'auto' } });
  const chip = page.getByTestId('keepawake-chip');
  await expect(chip).toContainText('desligamento: normal');
  await chip.click();
  await expect(chip).toContainText('ligado · manual', { timeout: 10_000 });
  await chip.click();
  await expect(chip).toContainText('desligamento: normal', { timeout: 10_000 });
  await chip.click();
  await expect(chip).toContainText('desligamento: normal');
});
```

- [ ] **Step 3: Run the E2E suite**

Run: `npm run test:e2e`
Expected: the 6 E1 tests and the 5 new tests PASS. If the terminal tests are flaky only on the first prompt, raise the first `toContainText` timeout; do not add `waitForTimeout` beyond the existing 900 ms autosave wait.

- [ ] **Step 4: Extend the manual checklist**

Append to `docs/checklist-manual.md`:

```markdown
# Checklist manual · E2 Projetos, Terminal e Telemetria

Rode com `npm run build` e `npm start` (ou pelo atalho DEVHUB). Marque cada item.

## Projetos

- [ ] O app Projetos lista varzeapro, devhub, Oversight e Placar. Claude_Economia aparece só em "Escondidos".
- [ ] varzeapro mostra Next.js e a linha de git (branch, commits sem push e arquivos alterados batem com `git status`).
- [ ] Clique direito → Fixar coloca o projeto no topo e o estado volta igual depois de recarregar.
- [ ] Abrir o varzeapro cria o espaço "varzeapro" com o painel à esquerda e o terminal à direita. Abrir de novo volta ao mesmo espaço.
- [ ] Criar uma pasta nova em Desktop\Codigos faz ela aparecer na lista em poucos segundos.
- [ ] "Abrir no VSCode" e "Abrir pasta" abrem o projeto certo.

## Terminal

- [ ] O terminal abre no Windows PowerShell na pasta do projeto. `git status`, `npm -v` e `claude --version` funcionam.
- [ ] Programas interativos funcionam: `npm init` (responder as perguntas) e um `git` que pede confirmação.
- [ ] Ctrl+C interrompe um comando. Ctrl+Shift+C copia a seleção e Ctrl+Shift+V cola.
- [ ] Recarregar a página (F5) mantém a saída e o processo do terminal.
- [ ] Fechar a janela com um processo rodando pergunta o que fazer. "Manter em segundo plano" deixa a sessão em "Segundo plano" e dá para reconectar.
- [ ] O botão `dev` do varzeapro abre a aba "dev", o botão vira "rodando ●" e a porta :3000 aparece no painel com o link funcionando.
- [ ] Parar o `dev` com Ctrl+C não gera alerta. Um script que falha (por exemplo, `build` com erro) gera a notificação "build do varzeapro caiu".

## Telemetria

- [ ] Os cartões de CPU, RAM, disco e rede mudam a cada segundo. O cartão de temperatura não aparece.
- [ ] O gráfico de 1 h mostra linhas depois de alguns minutos com o DEVHUB aberto.
- [ ] A tabela "Processos dos projetos" mostra o node do `npm run dev` do varzeapro com a porta :3000.
- [ ] Com 4 terminais abertos e o 3D em qualidade Completo, o DEVHUB continua fluido.

## Manter ligado

- [ ] Com o modo automático e um `npm run dev` rodando, o chip mostra "ligado · auto (1 proc)".
- [ ] Deixar o PC sem mexer por 16 minutos com o `npm run dev` rodando: o PC não desliga e `C:\Users\Nicolas\Scripts\auto-desligar\monitor.log` não registra "Aviso de desligamento".
- [ ] Parar o `dev`: o chip mostra "ligado · auto (encerrando)" e, 2 minutos depois, "desligamento: normal".
- [ ] Fechar o servidor do DEVHUB com o modo "ligado": em até 10 segundos não sobra nenhum `powershell.exe` do DEVHUB no Gerenciador de Tarefas.
```

- [ ] **Step 5: Update the README**

In `README.md`:
- Replace the first paragraph's list with: "desktop 3D, janelas, espaços de trabalho, paleta de comandos, notificações, projetos com espaço próprio, terminal integrado e telemetria".
- Add after "Atalhos":

```markdown
## Projetos, terminal e telemetria (E2)

- O app **Projetos** lista as pastas de `Desktop\Codigos` (ou das pastas definidas em Configurações → Projetos e terminal). Clique abre o espaço do projeto; clique direito fixa, esconde ou abre no VSCode.
- O **Terminal** é um shell de verdade (Windows PowerShell ou Git Bash). As sessões continuam rodando se a janela fechar ou a página recarregar. Os botões de script do painel rodam `npm run <script>` numa aba própria.
- A **Telemetria** mostra CPU, RAM, disco, rede, o histórico das últimas 24 h e os processos e portas de cada projeto.
- **Manter ligado** (chip na topbar): no modo automático, o PC não desliga por inatividade enquanto um processo de projeto roda, e fica assim por mais 2 minutos depois que ele termina. Com o modo ativo, a tela também não apaga sozinha.

| Atalho no terminal | Ação |
|---|---|
| Ctrl+Shift+C / Ctrl+Shift+V | copiar / colar |
| Ctrl+C | interromper o processo |
| Ctrl+K | abre a paleta do DEVHUB (não chega ao shell) |
```

- In "Roteiro", change "E1 Fundação (esta versão) · E2 Projetos, Terminal e Telemetria" to "E1 Fundação · E2 Projetos, Terminal e Telemetria (esta versão)".

- [ ] **Step 6: Run everything**

Run: `npm test && npm run typecheck && npm run test:e2e`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add tests/e2e docs/checklist-manual.md README.md
git commit -m "test(e2e): projects, terminal, scripts, telemetry and keep-awake; E2 checklist and README"
```

---

## After Task 23

1. Run the final whole-branch review (superpowers:requesting-code-review) and fix what it finds.
2. Hand the manual checklist (`docs/checklist-manual.md`, section E2) to the user. E2 is done only after the user runs it and approves.
3. Do not push or merge without the user's go-ahead.
