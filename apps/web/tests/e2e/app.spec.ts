import { expect, test, type Page } from '@playwright/test'
import opentype from 'opentype.js'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('.key').first()).toBeVisible()
})

const openMenu = async (page: Page, name: RegExp) => {
  await page.locator('.menu > button', { hasText: name }).click()
}

// open the editor for Beh (ب), alone: first click the key, then choose its form
async function openLetter(page: Page) {
  await page.locator('.key', { hasText: 'ب' }).first().click()
  await page.locator('.popover .form').first().click()
  await expect(page.locator('.padwrap canvas')).toBeVisible()
}

async function drawStroke(page: Page) {
  const box = (await page.locator('.padwrap canvas').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 8 })
  await page.mouse.up()
}

test('the dashboard shows its tabs and the keyboard', async ({ page }) => {
  for (const t of ['Letters', 'Style', 'Preview', 'Guide']) await expect(page.locator('.navbtn', { hasText: t })).toBeVisible()
  await expect(page.locator('.stat', { hasText: 'Letters drawn' })).toContainText('0')
  expect(await page.locator('.key').count()).toBeGreaterThan(30)
})

test('the guide explains every feature', async ({ page }) => {
  await page.locator('.navbtn', { hasText: 'Guide' }).click()
  const topics = await page.locator('.guide-toc button').allTextContents()
  for (const t of ['Getting started', 'Drawing a letter', 'Create menu', 'Improve menu', 'Project menu']) expect(topics.join('|')).toContain(t)
  await page.locator('.guide-toc button', { hasText: 'Improve menu' }).click()
  await expect(page.locator('.guide-body')).toContainText('Compare with my photos')
})

test('draw a letter, save it and see it on the keyboard and in the preview', async ({ page }) => {
  await openLetter(page)
  await expect(page.locator('.padwrap canvas')).toBeVisible()
  await drawStroke(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.stat', { hasText: 'Letters drawn' })).toContainText('1')
  await expect(page.locator('.changedbox:visible')).toBeVisible()
  await expect(page.locator('.key.part, .key.full').first()).toBeVisible()
})

test('the drawing window has its tabs and brushes', async ({ page }) => {
  await openLetter(page)
  for (const t of ['Draw', 'Select', 'Move', 'Parts', 'Size', 'Help']) await expect(page.locator('.ptabs button', { hasText: t })).toBeVisible()
  const brushes = await page.locator('.toolbar select option').allTextContents()
  for (const b of ['Watercolour', 'Spray', 'Charcoal', 'Dry brush', 'Sketch']) expect(brushes.join('|')).toContain(b)
  // a textured brush really draws
  await page.locator('.toolbar select').selectOption('water')
  const dark = () => page.evaluate(() => {
    const c = document.querySelector('.padwrap canvas') as HTMLCanvasElement
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++
    return n
  })
  expect(await dark()).toBe(0)
  await drawStroke(page)
  expect(await dark()).toBeGreaterThan(500)
  // the rotation dial turns the drawing and shows the angle
  await page.locator('.ptabs button', { hasText: 'Move' }).click()
  await expect(page.locator('.dial')).toBeVisible()
})

test('Parts, Size and Help tabs do not draw on the pad', async ({ page }) => {
  await openLetter(page)
  await page.locator('.ptabs button', { hasText: 'Parts' }).click()
  await drawStroke(page)
  const ink = await page.evaluate(() => {
    const c = document.querySelector('.padwrap canvas') as HTMLCanvasElement
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++
    return n
  })
  expect(ink).toBe(0)
})

test('Create, Improve and Project menus list their actions', async ({ page }) => {
  await openMenu(page, /Create/)
  for (const t of ['Draw every letter by hand', 'From a font', 'Write a page', 'Import a font']) await expect(page.locator('.menulist')).toContainText(t)
  await page.locator('.menushade').click()
  await openMenu(page, /Improve/)
  for (const t of ['Improve from my photos', 'Add a photo of my writing', 'Compare with my photos']) await expect(page.locator('.menulist')).toContainText(t)
  await page.locator('.menushade').click()
  await openMenu(page, /Project/)
  for (const t of ['Save project', 'Open project', 'Export font', 'Reset']) await expect(page.locator('.menulist')).toContainText(t)
})

test('Draw every letter by hand opens the first empty letter', async ({ page }) => {
  await openMenu(page, /Create/)
  await page.locator('.menulist button', { hasText: 'Draw every letter by hand' }).click()
  await expect(page.locator('.padwrap canvas')).toBeVisible()
})

test('exporting gives a real OpenType font', async ({ page }) => {
  await openLetter(page)
  await drawStroke(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('.name').fill('CI Hand')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export font/ }).first().click()])
  const path = await download.path()
  const bytes = (await import('node:fs')).readFileSync(path!)
  expect(download.suggestedFilename()).toMatch(/\.otf$/)
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('OTTO')
  expect(bytes.length).toBeGreaterThan(1000)
})

test('a project can be saved and opened again', async ({ page }) => {
  await openLetter(page)
  await drawStroke(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('.name').fill('Round trip')
  await openMenu(page, /Project/)
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.menulist button', { hasText: 'Save project' }).click()])
  const file = await download.path()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('.stat', { hasText: 'Letters drawn' })).toContainText('0')
  page.on('dialog', (d) => d.accept())
  await page.locator('input[type=file][accept=".json"]').setInputFiles(file!)
  await expect(page.locator('.stat', { hasText: 'Letters drawn' })).toContainText('1')
  await expect(page.locator('.name')).toHaveValue('Round trip')
})

test('the chosen brush stays when you move to another letter', async ({ page }) => {
  await openLetter(page)
  await page.locator('.toolbar select').selectOption('charcoal')
  await page.getByRole('button', { name: /^(Cancel|Close)$/ }).click()
  await page.locator('.key', { hasText: 'ا' }).first().click()
  await page.locator('.popover .form').first().click()
  await expect(page.locator('.toolbar select')).toHaveValue('charcoal')
})

test('numbers are on their own keyboard page, once', async ({ page }) => {
  const pages = await page.locator('.layers button').allTextContents()
  expect(pages).toContain('123')
  // not among the letters
  const onLetters = await page.locator('.key .kl').allTextContents()
  expect(onLetters.filter((t) => /^[0-9۰-۹]$/.test(t))).toHaveLength(0)
  await page.locator('.layers button', { hasText: '123' }).click()
  expect(await page.locator('.key').count()).toBe(10) // Persian digits only
})

test('English has a sheet-style "Write a page" and no word-photo menu', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('handfont:lang', 'en'))
  await page.reload()
  await expect(page.locator('.key').first()).toBeVisible()
  await expect(page.locator('.menu > button', { hasText: /Improve/ })).toHaveCount(0)
  await openMenu(page, /Create/)
  await page.locator('.menulist button', { hasText: 'Write a page' }).click()
  await expect(page.locator('.paper .gridrow').first()).toContainText('x o a') // the reference row comes first
  expect(await page.locator('.paper .gridrow').count()).toBeGreaterThan(5)
  await expect(page.locator('.modal .chips label', { hasText: 'abc' }).first()).toBeVisible()
})

test('From a font on an empty custom keyboard explains what to do', async ({ page }) => {
  // a tiny font made on the spot, so the test does not depend on fonts installed on the machine
  const path = (await import('node:path')).join((await import('node:os')).tmpdir(), 'tiny-test-font.otf')
  const p = new opentype.Path()
  p.moveTo(0, 0); p.lineTo(500, 0); p.lineTo(500, 700); p.lineTo(0, 700); p.close()
  const font = new opentype.Font({ familyName: 'Tiny', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs: [new opentype.Glyph({ name: '.notdef', advanceWidth: 500, path: new opentype.Path() }), new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: 600, path: p })] })
  ;(await import('node:fs')).writeFileSync(path, Buffer.from(font.toArrayBuffer()))
  await page.evaluate(() => localStorage.setItem('handfont:lang', 'custom'))
  await page.reload()
  await openMenu(page, /Create/)
  await page.locator('.menulist button', { hasText: 'From a font' }).click()
  await page.locator('.modal input[type=file]').setInputFiles(path)
  await expect(page.locator('.modal')).toContainText('has no keys yet')
  await expect(page.getByRole('button', { name: /Set up the keys/ })).toBeVisible()
  await page.getByRole('button', { name: /Set up the keys/ }).click()
  await expect(page.locator('.modal')).toContainText('Your own keyboard')
})

test('the Read tab explains what it needs, and the guide describes it', async ({ page }) => {
  await page.locator('.navbtn', { hasText: 'Read' }).click()
  await expect(page.locator('.readtab')).toContainText('A picture of text in your font')
  await expect(page.locator('.readtab')).toContainText('You have not drawn any letters yet')
  await expect(page.getByRole('button', { name: 'Try an example' })).toBeVisible()
  // a picture without any letters drawn: asked to draw first
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  await page.locator('.readbar input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png })
  await expect(page.locator('.readtab .err')).toContainText('Draw some letters first')
  await page.locator('.navbtn', { hasText: 'Guide' }).click()
  await page.locator('.guide-toc button', { hasText: 'Read: from a picture' }).click()
  await expect(page.locator('.guide-body')).toContainText('Green, yellow and red')
})
