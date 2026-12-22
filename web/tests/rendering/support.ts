import { expect, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type {} from './harness'

/** Where renderings are left for looking at. Continuous integration keeps them. */
const output = new URL('../../node_modules/.cache/rendering/', import.meta.url)

export async function open(page: Page): Promise<void> {
  await page.goto(new URL('/tests/rendering/harness.html', 'http://127.0.0.1:5199').href)
  await page.waitForFunction(() => window.studio !== undefined)
}

export function save(name: string, base64: string): void {
  const file = fileURLToPath(new URL(name, output))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, Buffer.from(base64, 'base64'))
}

export interface Tolerance {
  /** Average over the cells of how far a cell's average color is from the stored one. */
  mean: number
  /** At most this share of the cells may be further off than `limit`. */
  outliers?: { limit: number; share: number }
}

/**
 * Compares a small image with the one stored under `folder`. A missing one fails, and the
 * image that was drawn is left in the output folder.
 */
export async function matches(
  page: Page,
  folder: URL,
  name: string,
  actual: string,
  tolerance: Tolerance,
  keptAs = `references/${name}.png`,
): Promise<void> {
  save(keptAs, actual)
  const file = fileURLToPath(new URL(`${name}.png`, folder))
  if (!existsSync(file)) {
    expect.soft(false, `${name}: no stored reference`).toBe(true)
    return
  }
  const difference = await page.evaluate(
    async ([a, b, limit]) => window.studio.compare(await window.studio.load(a), await window.studio.load(b), limit),
    [actual, readFileSync(file).toString('base64'), tolerance.outliers?.limit ?? 0] as const,
  )
  const { mean, beyond, max } = difference
  console.log(`${name}: mean ${mean.toFixed(2)}, beyond ${(beyond * 100).toFixed(2)}%, max ${max}`)
  expect.soft(mean, `${name} mean`).toBeLessThanOrEqual(tolerance.mean)
  if (tolerance.outliers) expect.soft(beyond, `${name} outliers`).toBeLessThanOrEqual(tolerance.outliers.share)
}
