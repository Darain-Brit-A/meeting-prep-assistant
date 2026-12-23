import { defineConfig, devices } from '@playwright/test';

// Uses the installed Chrome locally (no browser download); CI installs Chromium.
const channel = process.env.CI ? undefined : 'chrome';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:3200', channel, trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
  // Its own ports, a fake model and an in-memory database: real data is never touched.
  webServer: [
    { command: 'node tests/fake-anthropic.mjs', port: 4010, reuseExistingServer: false },
    {
      command: 'npx next build && npx next start -H 127.0.0.1 -p 3200',
      port: 3200,
      timeout: 240_000,
      reuseExistingServer: false,
      env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:4010', ANTHROPIC_API_KEY: 'fake', DATABASE_PATH: ':memory:' },
    },
  ],
});
