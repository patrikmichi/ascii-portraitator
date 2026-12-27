import { defineConfig } from '@playwright/test'

const page = 'http://127.0.0.1:5199/tests/fixtures/harness.html'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  outputDir: 'node_modules/.cache/playwright',
  // Software WebGL takes a while at 4096px.
  timeout: 240_000,
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  use: {
    baseURL: page,
    channel: 'chrome',
    // A locator that finds nothing fails here, not at the end of the test's time.
    actionTimeout: 30_000,
    // Without a usable GPU, Chrome has no WebGL unless software drawing is allowed.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: { command: 'vite --host 127.0.0.1 --port 5199 --strictPort', url: page },
})
