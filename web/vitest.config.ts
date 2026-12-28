import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Browser tests are the *.spec.ts files, run by Playwright.
  test: { include: ['tests/**/*.test.ts'] },
})
