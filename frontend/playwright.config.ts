import { defineConfig, devices } from '@playwright/test';

const remoteTarget = Boolean(process.env.PLAYWRIGHT_BASE_URL);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  timeout: remoteTarget ? 80_000 : 45_000,
  retries: remoteTarget ? 1 : 0,
  expect: { timeout: remoteTarget ? 25_000 : 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile-chromium', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: remoteTarget ? undefined : {
    command:'npm start',cwd:'..',url:'http://127.0.0.1:4173/api/v1/health',reuseExistingServer:!process.env.CI,timeout:60000,
    env:{HOST:'127.0.0.1',PORT:'4173',AI_PROVIDER:'rules',AUTH_SQLITE_PATH:':memory:',GENERAL_RATE_LIMIT_PER_MINUTE:'1200',GENERAL_GLOBAL_RATE_LIMIT_PER_MINUTE:'2400',AI_RATE_LIMIT_PER_MINUTE:'400',AI_GLOBAL_RATE_LIMIT_PER_MINUTE:'800',DEMO_ACCOUNT:'1',PUBLIC_ORIGIN:'http://127.0.0.1:4173'}
  },
});
