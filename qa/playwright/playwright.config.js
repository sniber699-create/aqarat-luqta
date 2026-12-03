const { defineConfig, devices } = require('@playwright/test');

const baseURL = process.env.BASE_URL;
if (!baseURL) {
  throw new Error('BASE_URL must be set explicitly by the isolated QA workflow.');
}

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
});
