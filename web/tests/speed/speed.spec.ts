import { test } from '@playwright/test'
import type {} from './harness'

// Times say something only about the machine they are taken on, so they are asked for by name.
test.skip(!process.env.SPEED, 'run with SPEED=1 to time every style and motion')

const parts = 3

for (let part = 0; part < parts; part++) {
  test(`times the next frame of a still photo, part ${part + 1} of ${parts}`, async ({ page }) => {
    test.setTimeout(1_800_000)
    await page.goto(new URL('/tests/speed/harness.html', 'http://127.0.0.1:5199').href)
    await page.waitForFunction(() => window.speed !== undefined)
    const names = (await page.evaluate(() => window.speed.names())).filter((_, i) => i % parts === part)
    console.log('device', await page.evaluate(() => window.speed.device()))
    for (const name of names) {
      const { median, p95 } = await page.evaluate((name) => window.speed.measure(name), name)
      console.log(`speed\t${name}\t${median}\t${p95}`)
    }
  })
}
