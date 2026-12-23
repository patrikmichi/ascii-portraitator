import type { Page } from '@playwright/test'
import type {} from './harness'

export const portraits = [
  'crew',
  'curls',
  'dark-on-dark',
  'doorway',
  'fair',
  'grey-studio',
  'loose-hair',
  'overcast',
  'studio-suit',
  'white-beard',
]

export async function open(page: Page): Promise<void> {
  await page.goto(new URL('/tests/looks/harness.html', 'http://127.0.0.1:5199').href)
  await page.waitForFunction(() => window.gallery !== undefined)
}
