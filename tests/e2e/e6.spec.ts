import { expect, test, type Page } from '@playwright/test';
import { bootToDesktop, setupProjects, win } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/auth?t=e2e-token');
  const spaces: { id: string }[] = await (await page.request.get('/api/workspaces')).json();
  for (const w of spaces) await page.request.put(`/api/workspaces/${w.id}/windows`, { data: [] });
  await bootToDesktop(page);
});

/** A reload plays the boot screen again. */
async function desktopAgain(page: Page) {
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('boot')).toBeHidden({ timeout: 10_000 });
}

async function openClaude(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: 'Comando' }).fill('Abrir Claude');
  await page.keyboard.press('Enter');
  await expect(win(page, 'claude')).toBeVisible();
  return win(page, 'claude');
}

test('a chat answers, asks for approval and respects a denial', async ({ page }) => {
  await setupProjects(page);
  const w = await openClaude(page);
  await w.getByRole('button', { name: 'Nova conversa' }).click();
  const box = w.getByLabel('Mensagem para o Claude');

  await box.fill('olá console');
  await box.press('Enter');
  await expect(w.getByText('Resposta para: olá console')).toBeVisible();

  await box.fill('rode um comando');
  await box.press('Enter');
  const card = w.getByRole('region', { name: 'Aprovação pendente' });
  await expect(card).toContainText('echo devhub');
  await expect(card.getByRole('button', { name: 'Aprovar nesta conversa' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Negar' }).click();
  await expect(w.getByText('Comando negado.')).toBeVisible();

  await box.fill('outro comando');
  await box.press('Enter');
  await w.getByRole('region', { name: 'Aprovação pendente' }).getByRole('button', { name: 'Aprovar', exact: true }).click();
  await expect(w.getByText('Comando aprovado.')).toBeVisible();

  await page.reload();
  await desktopAgain(page);
  const again = win(page, 'claude');
  await again.getByRole('button', { name: /^olá console/ }).click();
  await expect(again.getByText('Comando aprovado.')).toBeVisible();
});

test('the Jarvis opens an app from speech, and only when voice is on', async ({ page }) => {
  await page.addInitScript(() => {
    class Fake {
      lang = '';
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {}
      stop() {
        this.onresult?.({ results: [[{ transcript: 'abrir telemetria' }]] });
        this.onend?.();
      }
    }
    // Current Chromium also has the unprefixed API, and the app prefers it.
    Object.assign(window, { SpeechRecognition: Fake, webkitSpeechRecognition: Fake });
  });
  await page.reload();
  await desktopAgain(page);
  await page.keyboard.press('F8');
  await expect(page.getByRole('status').filter({ hasText: 'Ligue a voz' })).toBeVisible();
  await expect(win(page, 'telemetria')).toHaveCount(0);

  await page.request.put('/api/settings', { data: { voiceEnabled: true, voiceSpeak: false } });
  await page.reload();
  await desktopAgain(page);
  await page.keyboard.down('F8');
  await page.keyboard.up('F8');
  await expect(win(page, 'telemetria')).toBeVisible();
  await page.request.put('/api/settings', { data: { voiceEnabled: false, voiceSpeak: true } });
});
