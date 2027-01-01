import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect as baseExpect, test, type Page } from '@playwright/test'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const file = (name: string) => fileURLToPath(new URL(`../../../public/samples/${name}.jpg`, import.meta.url))

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const detail = (page: Page) => page.getByRole('textbox', { name: 'Detail value' })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
const canvasOf = (page: Page, name: string) => page.getByRole('group', { name: `Canvas, ${name}` })
const notice = (page: Page, words: RegExp) => page.getByRole('status').filter({ hasText: words })
const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)

async function settled(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

async function open(page: Page, address = '/') {
  await page.goto(address)
  await settled(page)
}

async function type(page: Page, value: string) {
  await detail(page).fill(value)
  await detail(page).press('Enter')
  await settled(page)
}

/** Opens a photo of the user's, without a cutout, which takes a model to make. */
async function openPhoto(page: Page, name = 'studio-suit') {
  await page.getByLabel('Photo file').setInputFiles(file(name))
  await expect(canvasOf(page, `${name}.jpg`)).toBeVisible()
  await settled(page)
}

const cutoutOff = (page: Page) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off'))

/** What is stored under a key. */
const stored = <T = Record<string, unknown>>(page: Page, key: string) =>
  page.evaluate(
    (key) =>
      new Promise<unknown>((resolve) => {
        const opening = indexedDB.open('portraitator-work')
        opening.onsuccess = () => {
          const request = opening.result.transaction('work').objectStore('work').get(key)
          request.onsuccess = () => {
            opening.result.close()
            resolve(request.result && { ...request.result, blob: undefined, data: undefined })
          }
        }
      }),
    key,
  ) as Promise<T | undefined>

const store = (page: Page, key: string, change: string) =>
  page.evaluate(
    ([key, change]) =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('portraitator-work')
        opening.onsuccess = () => {
          const work = opening.result.transaction('work', 'readwrite').objectStore('work')
          const request = work.get(key!)
          request.onsuccess = () => {
            work.put(new Function('entry', `${change}; return entry`)(request.result), key!)
            work.transaction.oncomplete = () => resolve()
          }
        }
      }),
    [key, change],
  )

/** Waits until the kept settings say this. */
const kept = (page: Page, holds: string) =>
  expect.poll(async () => JSON.stringify(await stored(page, 'settings'))).toContain(holds)

async function download(page: Page, start: () => Promise<unknown>) {
  const [saved] = await Promise.all([page.waitForEvent('download'), start()])
  return { name: saved.suggestedFilename(), data: await readFile(await saved.path()) }
}

test('brings back the photo, mask, strokes, turn, text, background picture and settings after a reload, with the same picture', async ({ page }) => {
  const models: string[] = []
  page.on('request', (request) => /\.onnx$/.test(request.url()) && request.url().includes('modnet') && models.push(request.url()))
  await open(page)
  await button(page, 'Close').click()
  await section(page, 'Crop')
  await button(page, 'Rotate right').click()
  await button(page, 'Add text').click()
  await page.locator('textarea').fill('Kept')
  await page.getByRole('banner').locator('svg').first().click()
  await page.keyboard.press('Escape')
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  const box = (await page.getByTestId('brush').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.8, { steps: 8 })
  await page.mouse.up()
  await button(page, 'Done').click()
  await section(page, 'Layers')
  await page.getByRole('list', { name: 'Layers' }).getByRole('button', { name: /^Background/ }).click()
  await page.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Your picture', exact: true }).click()
  await page.getByLabel('Background picture').setInputFiles(file('grey-studio'))
  await kept(page, '"picture":true')
  await section(page, 'Style')
  await type(page, '90')
  await kept(page, '"columns":90')
  await kept(page, '"strokes":[{')
  await page.waitForTimeout(500)
  await settled(page)
  const before = await pixels(page)

  await open(page)
  await expect(detail(page)).toHaveValue('90')
  await expect.poll(() => pixels(page)).toBe(before)
  await expect(page.getByText('This is a sample')).toHaveCount(0)
  // The mask is the stored one, not one the model made again.
  expect(models).toEqual([])
})

test("brings back the user's own photo and its crop", async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await button(page, 'Crop').click()
  await page.getByRole('combobox', { name: 'Aspect ratio' }).first().click()
  await page.getByRole('option', { name: 'Square, 1:1', exact: true }).click()
  await button(page, 'Crop').click()
  await kept(page, '"aspect":"1:1"')
  await page.waitForTimeout(500)
  await settled(page)
  const before = await pixels(page)

  await open(page)
  await expect(canvasOf(page, 'studio-suit.jpg')).toBeVisible()
  await expect.poll(() => pixels(page)).toBe(before)
})

test('brings back the canvas of Flow, its chosen style and node places', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await button(page, 'Close').click()
  await button(page, 'Flow').click()
  const nodes = page.locator('.react-flow__node')
  const added = node(page, 'Style Halftone dots')
  await expect(node(page, 'Photo')).toBeVisible()
  await page.getByRole('region', { name: 'Canvas' }).focus()
  await page.keyboard.press('a')
  await page.getByRole('dialog').getByRole('combobox').fill('styles halftone')
  await page.keyboard.press('Enter')
  await expect(added).toBeVisible()
  await button(page, 'Fit').click()
  await page.waitForTimeout(500)
  await added.getByRole('heading').click()
  const from = page.getByRole('complementary', { name: 'Node settings' }).getByRole('combobox', { name: 'Picture from' })
  await from.press('Enter')
  await page.keyboard.type('Photo')
  await page.keyboard.press('Enter')
  await expect(from).toContainText('Photo')
  await button(page, 'Style Halftone dots menu').click()
  await page.getByRole('menuitem', { name: 'Edit in Studio' }).click()
  const title = (await added.getByRole('heading').boundingBox())!
  await page.mouse.move(title.x + 20, title.y + 5)
  await page.mouse.down()
  await page.mouse.move(title.x + 60, title.y + 90, { steps: 5 })
  await page.mouse.up()
  const chosen = await added.getAttribute('data-id')
  await kept(page, `"chosen":"${chosen}"`)
  const count = await nodes.count()
  const moved = await added.evaluate((element) => element.style.transform)

  await open(page)
  await button(page, 'Flow').click()
  await expect(nodes).toHaveCount(count)
  await expect.poll(() => added.evaluate((element) => element.style.transform)).toBe(moved)
  await expect(added).toContainText('In Studio')
})

test('keeps nothing of the sample as it came', async ({ page }) => {
  await open(page)
  await page.waitForTimeout(500)
  expect(await stored(page, 'settings')).toBeUndefined()
  await type(page, '90')
  await kept(page, '"columns":90')
})

test('writes the photo once, and the settings only when a drag ends', async ({ page }) => {
  await cutoutOff(page)
  await page.addInitScript(() => {
    const puts: string[] = []
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      puts.push(String(key))
      return put.call(this, value, key)
    }
    Object.assign(window, { puts })
  })
  const written = (key: string) => page.evaluate((key) => (window as unknown as { puts: string[] }).puts.filter((each) => each === key).length, key)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await expect.poll(() => written('photo')).toBe(1)
  await kept(page, '"columns":90')
  const before = await written('settings')

  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  await page.mouse.move(track.x + track.width * 0.2, track.y + track.height / 2)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) await page.mouse.move(track.x + track.width * (0.2 + step / 30), track.y + track.height / 2)
  await settled(page)
  expect(await written('settings')).toBe(before)
  await page.mouse.up()
  await expect.poll(() => written('settings')).toBe(before + 1)
  expect(await written('photo')).toBe(1)
})

test('keeps a change that was still being made when the tab was closed', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  await page.mouse.move(track.x + track.width * 0.2, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.8, track.y + track.height / 2, { steps: 4 })
  const value = await detail(page).inputValue()
  const context = page.context()
  await page.close({ runBeforeUnload: true })
  const next = await context.newPage()
  await cutoutOff(next)
  await open(next)
  await expect(detail(next)).toHaveValue(value)
})

test("keeps one tab's work, and the other's only once it is asked to", async ({ page, context }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')

  const other = await context.newPage()
  await cutoutOff(other)
  await open(other)
  await expect(detail(other)).toHaveValue('90')
  await expect(notice(other, /Another tab is keeping its work/)).toBeVisible()
  await type(other, '110')
  await other.waitForTimeout(500)
  expect(JSON.stringify(await stored(other, 'settings'))).toContain('"columns":90')

  await button(other, "Keep this tab's work").click()
  await kept(other, '"columns":110')
  await expect(notice(page, /Another tab is keeping its work/)).toBeVisible()
  await type(page, '70')
  await page.waitForTimeout(500)
  expect(JSON.stringify(await stored(page, 'settings'))).toContain('"columns":110')
})

for (const [what, change] of [
  ['of a newer version', 'entry.version = 99'],
  ['that is damaged', 'entry.branches[0].style.id = "nothing"'],
] as const) {
  test(`leaves work ${what} as it is until it is removed, and saves it as a file`, async ({ page }) => {
    await cutoutOff(page)
    await open(page)
    await openPhoto(page)
    await kept(page, '"columns"')
    await store(page, 'settings', change)
    const left = JSON.stringify(await stored(page, 'settings'))

    await open(page)
    await expect(notice(page, /left as it is/)).toBeVisible()
    await expect(canvasOf(page, 'Back light')).toBeVisible()
    await type(page, '90')
    await page.waitForTimeout(500)
    expect(JSON.stringify(await stored(page, 'settings'))).toBe(left)

    const saved = await download(page, () => button(page, 'Save it as a file').click())
    expect(saved.name).toBe('studio-suit.jpg')
    expect(saved.data.equals(await readFile(file('studio-suit')))).toBe(true)

    await button(page, 'Remove it').click()
    await button(page, 'Remove').click()
    await kept(page, '"columns":90')
    await expect(notice(page, /left as it is/)).toHaveCount(0)
  })
}

test('says that the work cannot be kept where storage is refused, and works without it', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new DOMException('Refused', 'SecurityError')
    }
  })
  await open(page)
  await expect(notice(page, /does not let the editor keep your work/)).toBeVisible()
  await type(page, '90')
})

test('says that the latest changes are not kept where storage is full, and catches up', async ({ page }) => {
  await cutoutOff(page)
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if ((window as unknown as { full?: boolean }).full) throw new DOMException('Full', 'QuotaExceededError')
      return put.call(this, value, key)
    }
  })
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  await page.evaluate(() => Object.assign(window, { full: true }))
  await type(page, '100')
  await expect(notice(page, /could not be kept/)).toBeVisible()
  await page.evaluate(() => Object.assign(window, { full: false }))
  await type(page, '110')
  await kept(page, '"columns":110')
  await expect(notice(page, /could not be kept/)).toHaveCount(0)
})

test('lets a photo opened while the kept one loads take its place, with the kept look', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  await page.addInitScript((size) => {
    const decode = window.createImageBitmap
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    Object.assign(window, { release })
    window.createImageBitmap = (async (source: Blob, ...rest: []) => {
      if (source.size === size) await held
      return decode(source, ...rest)
    }) as typeof createImageBitmap
  }, (await readFile(file('studio-suit'))).length)
  await page.goto('/')
  await expect(page.getByLabel('Photo file')).toBeAttached()
  await openPhoto(page, 'grey-studio')
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await page.waitForTimeout(500)
  await expect(canvasOf(page, 'grey-studio.jpg')).toBeVisible()
  await expect(detail(page)).toHaveValue('90')
  await expect.poll(async () => (await stored(page, 'photo'))?.name).toBe('grey-studio.jpg')
})

test('applies the look of a share link to the kept photo', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  const recipe = { version: 1, style: { id: 'ascii', params: { columns: 150 } } }
  const link = `/#look=${Buffer.from(JSON.stringify(recipe)).toString('base64url')}`
  await page.goto('about:blank')
  await open(page, link)
  await expect(canvasOf(page, 'studio-suit.jpg')).toBeVisible()
  await expect(detail(page)).toHaveValue('150')
  await kept(page, '"columns":150')
  expect(page.url()).not.toContain('#')
})

test('removes the kept work from the main menu once its consequence is accepted', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  const ask = async () => {
    await button(page, 'Main menu').click()
    await page.getByRole('menuitem', { name: 'Remove kept work' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('deleted for good')
  }
  await ask()
  await button(page, 'Cancel').click()
  expect(await stored(page, 'photo')).toBeDefined()

  await ask()
  await button(page, 'Remove').click()
  await expect(canvasOf(page, 'Back light')).toBeVisible()
  await settled(page)
  for (const key of ['settings', 'photo', 'mask']) expect(await stored(page, key), key).toBeUndefined()
})

test('removes the kept work from a second tab, and the first writes no more of it', async ({ page, context }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  const other = await context.newPage()
  await cutoutOff(other)
  await open(other)
  await button(other, 'Main menu').click()
  await other.getByRole('menuitem', { name: 'Remove kept work' }).click()
  await button(other, 'Remove').click()
  await expect(canvasOf(other, 'Back light')).toBeVisible()
  await expect(notice(page, /Another tab is keeping its work/)).toBeVisible()
  await type(page, '70')
  await page.waitForTimeout(500)
  expect(await stored(page, 'settings')).toBeUndefined()
})

test('keeps work again once work whose photo cannot be opened is removed', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  await store(page, 'photo', 'entry.blob = new Blob(["no picture"], { type: "image/png" })')
  await page.goto('/')
  await expect(notice(page, /left as it is/)).toBeVisible()
  await button(page, 'Remove it').click()
  await button(page, 'Remove').click()
  await openPhoto(page, 'grey-studio')
  await kept(page, '"columns"')
  await expect(notice(page, /left as it is/)).toHaveCount(0)
  expect((await stored(page, 'photo'))?.name).toBe('grey-studio.jpg')
})

/** A second tab on the same work. */
async function second(page: Page) {
  const other = await page.context().newPage()
  await cutoutOff(other)
  await open(other)
  return other
}

/** The photo the settings were written for, and the one that is stored. */
const photos = async (page: Page) => [(await stored(page, 'settings'))?.photo, (await stored(page, 'photo'))?.id]
const take = (page: Page) => button(page, "Keep this tab's work").click()
const storedName = async (page: Page) => (await stored(page, 'photo'))?.name

test('writes all of its work when a tab takes over after the other has opened another photo', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  const other = await second(page)
  await openPhoto(page, 'grey-studio')
  await expect.poll(() => storedName(page)).toBe('grey-studio.jpg')
  await take(other)
  await expect.poll(() => storedName(other)).toBe('studio-suit.jpg')
  const [wrote, holds] = await photos(other)
  expect(wrote).toBe(holds)
  await open(other)
  await expect(canvasOf(other, 'studio-suit.jpg')).toBeVisible()
  await expect(notice(other, /left as it is/)).toHaveCount(0)
})

test('removes the kept work for good also in a tab that has lost it again', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  const other = await second(page)
  for (const tab of [other, page, other]) {
    await take(tab)
    await expect(button(tab, "Keep this tab's work")).toHaveCount(0)
    await tab.waitForTimeout(300)
  }
  await button(page, 'Main menu').click()
  await page.getByRole('menuitem', { name: 'Remove kept work' }).click()
  await expect.soft(page.getByRole('alertdialog')).toContainText('Another tab is keeping its work')
  await button(page, 'Remove').click()
  await expect(canvasOf(page, 'Back light')).toBeVisible()
  await type(other, '70')
  await other.waitForTimeout(500)
  expect(await stored(other, 'settings')).toBeUndefined()
})

test('leaves what another tab has kept since, when asked to remove what this one could not read', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  await store(page, 'settings', 'entry.branches[0].style.id = "nothing"')
  await open(page)
  // Both have read it, and this one removes it and goes on to keep its work.
  const other = await second(page)
  await button(page, 'Remove it').click()
  await button(page, 'Remove').click()
  await openPhoto(page, 'grey-studio')
  await expect.poll(() => storedName(page)).toBe('grey-studio.jpg')

  await button(other, 'Remove it').click()
  await button(other, 'Remove').click()
  await other.waitForTimeout(500)
  expect(await storedName(other)).toBe('grey-studio.jpg')
  const [wrote, holds] = await photos(other)
  expect(wrote).toBe(holds)
  await expect(other.getByText('has changed since this tab read it')).toBeVisible()
})

test('writes nothing beside a photo that it has not read or written', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  await store(page, 'photo', 'entry.id = "another"')
  const left = JSON.stringify(await stored(page, 'settings'))
  for (const value of ['100', '110']) await type(page, value)
  await page.waitForTimeout(500)
  expect(JSON.stringify(await stored(page, 'settings'))).toBe(left)
  expect((await stored(page, 'photo'))?.id).toBe('another')
})

test('writes nothing over work that could not be read from the store', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  await page.addInitScript(() => {
    IDBObjectStore.prototype.getAll = () => {
      throw new DOMException('Unreadable', 'UnknownError')
    }
  })
  await open(page)
  await openPhoto(page, 'grey-studio')
  await page.waitForTimeout(500)
  expect(await storedName(page)).toBe('studio-suit.jpg')
})

test('opens where the browser refuses the lock along with the storage', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.locks.request = () => Promise.reject(new DOMException('Denied', 'SecurityError'))
    indexedDB.open = () => {
      throw new DOMException('Denied', 'SecurityError')
    }
  })
  await open(page)
  await expect(notice(page, /does not let the editor keep your work/)).toBeVisible()
})

test('keeps no mask of a photo without a subject', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  const flat = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(320, 320)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#808080'
    context.fillRect(0, 0, 320, 320)
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())]
  })
  await page.getByLabel('Photo file').setInputFiles({ name: 'flat.png', mimeType: 'image/png', buffer: Buffer.from(flat) })
  const none = page.getByText('No subject found')
  await expect(none).toBeVisible({ timeout: 180_000 })
  await expect.poll(() => storedName(page)).toBe('flat.png')
  await page.waitForTimeout(500)
  await settled(page)
  const before = await pixels(page)
  expect(await stored(page, 'mask')).toBeUndefined()
  await open(page)
  await expect(none).toBeVisible({ timeout: 180_000 })
  await expect.poll(() => pixels(page)).toBe(before)
})

test('brings the kept photo back after a file that cannot be opened was chosen while it loaded', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await type(page, '90')
  await kept(page, '"columns":90')
  await page.addInitScript((size) => {
    const decode = window.createImageBitmap
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    Object.assign(window, { release })
    window.createImageBitmap = (async (source: Blob, ...rest: []) => {
      if (source.size === size) await held
      return decode(source, ...rest)
    }) as typeof createImageBitmap
  }, (await readFile(file('studio-suit'))).length)
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(page.getByText('This file could not be opened').first()).toBeVisible()
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await expect(canvasOf(page, 'studio-suit.jpg')).toBeVisible()
  await settled(page)
  await expect(detail(page)).toHaveValue('90')
  await page.waitForTimeout(500)
  expect(await storedName(page)).toBe('studio-suit.jpg')
})

test('has the place its notices are said in before there is one', async ({ page }) => {
  await open(page)
  const place = page.getByTestId('kept-notice')
  await expect(place).toHaveAttribute('role', 'status')
  await expect(place).toBeEmpty()
})

test('removes nothing that has changed since this tab read it, also beside the same photo', async ({ page }) => {
  await cutoutOff(page)
  await open(page)
  await openPhoto(page)
  await kept(page, '"columns"')
  await store(page, 'settings', 'entry.branches[0].style.id = "nothing"')
  await open(page)
  await store(page, 'settings', 'entry.branches[0].seed = 7')
  await button(page, 'Remove it').click()
  await button(page, 'Remove').click()
  await expect(page.getByText('has changed since this tab read it')).toBeVisible()
  await kept(page, '"seed":7')
})
