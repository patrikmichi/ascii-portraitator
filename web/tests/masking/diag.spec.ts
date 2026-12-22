import { test } from '@playwright/test'

test('diagnose', async ({ page }) => {
  test.skip(process.platform !== 'darwin')
  test.setTimeout(900_000)
  page.on('console', (message) => console.log(message.text().slice(0, 300)))
  const model = 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx'
  const body = Buffer.from(await (await fetch(model)).arrayBuffer())
  await page.route('**/diag/fp32.onnx', (route) => route.fulfill({ body }))
  await page.goto('/tests/masking/diag.html')
  await page.waitForFunction(() => 'diagnose' in window)
  await page.evaluate(() => (window as unknown as { diagnose(): Promise<void> }).diagnose())
})
