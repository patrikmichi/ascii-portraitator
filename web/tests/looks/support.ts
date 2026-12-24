import type { Page } from '@playwright/test'
import { existsSync, readdirSync, rmSync } from 'node:fs'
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

/** Where the sheet and its images are left. */
export const output = new URL('../../node_modules/.cache/rendering/looks/', import.meta.url)

/** Removes a portrait's images of an earlier run, so that none stands in for one that fails or is no longer drawn. */
export function clear(folder: string, isStale: (file: string) => boolean): void {
  const from = new URL(folder, output)
  if (!existsSync(from)) return
  for (const file of readdirSync(from)) if (isStale(file)) rmSync(new URL(file, from))
}

export async function open(page: Page): Promise<void> {
  await page.goto(new URL('/tests/looks/harness.html', 'http://127.0.0.1:5199').href)
  await page.waitForFunction(() => window.gallery !== undefined)
}
