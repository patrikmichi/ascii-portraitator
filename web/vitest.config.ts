import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Browser tests are the *.spec.ts files, run by Playwright.
  test: { include: ['tests/**/*.test.ts'] },
})
