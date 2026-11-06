import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:7788', viewport: { width: 1600, height: 900 } },
  webServer: {
    command: 'node -e "require(\'fs\').rmSync(\'test-results/e2e-data\',{recursive:true,force:true})" && npm run build && node server/index.ts',
    url: 'http://127.0.0.1:7788/auth?t=e2e-token',
    env: { DEVHUB_DATA: 'test-results/e2e-data', DEVHUB_TOKEN: 'e2e-token', DEVHUB_PORT: '7788', DEVHUB_CLAUDE_FAKE: '1' },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
