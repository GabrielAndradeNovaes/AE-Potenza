import { defineConfig, devices } from '@playwright/test';

const pnpmCmd = process.platform === 'win32' ? 'corepack pnpm' : 'pnpm';
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
const apiHealthUrl = process.env.E2E_API_HEALTH_URL ?? 'http://127.0.0.1:3000/api/v1/health/live';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: [
    {
      command: 'node apps/api/dist/main.js',
      url: apiHealthUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `${pnpmCmd} --filter @potenza/web preview --host 127.0.0.1 --port 4173 --strictPort`,
      url: `${baseURL}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
