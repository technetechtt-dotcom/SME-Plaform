import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5175',
    trace: 'retain-on-failure'
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run dev -- --port 5175 --strictPort',
    url: 'http://localhost:5175',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // The production portal must be exercised even if a developer .env
      // enables the UI-only demo mode locally.
      VITE_DEMO_MODE: 'false',
      VITE_API_BASE_URL: 'http://localhost:4000/api'
    }
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
});
