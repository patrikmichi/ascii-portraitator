/** The ready-made motions as the videos the export dialog writes of them. */
import { expect, test } from '@playwright/test'
import { motions } from '../../../src/looks'
import type {} from './harness'

const portraits = ['curls', 'studio-suit']

for (const portrait of portraits) {
  for (const { id } of motions) {
    test(`${id} as MP4 and WebM stays within 8 of 255 of its frames, on ${portrait}`, async ({ page }) => {
      test.setTimeout(900_000)
      await page.goto('/tests/editor/motion/harness.html')
      await page.waitForFunction(() => window.animation !== undefined)
      for (const format of ['mp4', 'webm'] as const) {
        const found = await page.evaluate(
          ([portrait, id, format]) => window.animation.quality(portrait, id, { format, edge: 1280, fps: 24, transparent: false }),
          [portrait, id, format] as const,
        )
        console.log(`quality ${portrait} ${id} ${format}: mean ${found.mean.toFixed(2)}, worst frame ${found.worst.toFixed(2)}, ${found.frames} frames`)
        expect(found.frames).toBe(found.count)
        expect.soft(found.mean, format).toBeLessThanOrEqual(8)
      }
    })
  }
}
