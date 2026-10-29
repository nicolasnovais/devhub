import { expect, type Page } from '@playwright/test';

export async function bootToDesktop(page: Page): Promise<void> {
  await page.goto('/auth?t=e2e-token');
  await page.request.put('/api/settings', { data: { quality: 'off', fastBoot: true, sound: false } });
  await page.reload();
  await expect(page.getByTestId('desktop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('boot')).toBeHidden({ timeout: 10_000 });
}

export const win = (page: Page, app: string) => page.locator(`[data-testid="window"][data-app="${app}"]`);
