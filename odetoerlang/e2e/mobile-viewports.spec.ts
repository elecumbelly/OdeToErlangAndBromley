import { test, expect, type Page, type ViewportSize } from '@playwright/test'

const VIEWPORTS: { name: string; size: ViewportSize }[] = [
  { name: '360x640 (small phone)', size: { width: 360, height: 640 } },
  { name: '390x844 (iPhone 14)', size: { width: 390, height: 844 } },
  { name: '768x1024 (iPad portrait)', size: { width: 768, height: 1024 } },
]

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const docWidth = document.documentElement.scrollWidth
    const viewWidth = document.documentElement.clientWidth
    return { docWidth, viewWidth, overflow: docWidth - viewWidth }
  })
  expect(overflow.overflow, `${label}: doc width ${overflow.docWidth}px > viewport ${overflow.viewWidth}px`).toBeLessThanOrEqual(1)
}

async function assertNoDbError(page: Page) {
  await expect(page.getByText(/DB ERROR/)).not.toBeVisible()
}

async function openHub(page: Page, hub: string) {
  const mobileSectionPicker = page.getByLabel('Choose section')
  if (await mobileSectionPicker.isVisible()) {
    await mobileSectionPicker.selectOption({ label: hub })
    return
  }

  await page.getByRole('button', { name: new RegExp(hub) }).click()
}

test('mode toggle stays anchored when advanced-only controls appear', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  const toggle = page.getByTestId('mode-toggle')
  const before = await toggle.boundingBox()
  expect(before).not.toBeNull()

  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Math Model' })).toBeVisible()
  const after = await toggle.boundingBox()
  expect(after).not.toBeNull()
  expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1)
})

for (const { name, size } of VIEWPORTS) {
  test.describe(`viewport ${name}`, () => {
    test.use({ viewport: size })

    test('landing renders without horizontal overflow', async ({ page }) => {
      await page.goto('/')
      await assertNoDbError(page)
      await assertNoHorizontalOverflow(page, 'landing')
      await expect(page.getByRole('button', { name: 'Open advanced planner' })).toBeVisible()
    })

    test('advanced calculator renders without horizontal overflow', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Open advanced planner' }).click()
      await page.locator('#volume').fill('500')
      await page.locator('#aht').fill('300')
      await expect(page.getByRole('heading', { name: 'Results' }).first()).toBeVisible()
      await assertNoDbError(page)
      await assertNoHorizontalOverflow(page, 'advanced calculator')

      if (size.width < 640) {
        const sectionPicker = page.getByLabel('Choose section')
        const toolPicker = page.getByLabel('Choose tool')
        await expect(sectionPicker).toBeVisible()
        await expect(toolPicker).toBeVisible()

        const sectionBox = await sectionPicker.boundingBox()
        const toolBox = await toolPicker.boundingBox()
        expect(sectionBox?.height).toBeGreaterThanOrEqual(44)
        expect(toolBox?.height).toBeGreaterThanOrEqual(44)

        await sectionPicker.selectOption({ label: 'Data' })
        await expect(toolPicker).toHaveValue('import')
        await expect(page.getByRole('heading', { name: 'Universal CSV Importer' })).toBeVisible()
      }
    })

    test('dashboard renders without horizontal overflow', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Open advanced planner' }).click()
      // Advanced mode lands on the Command overview by default.
      await openHub(page, 'Command')
      // Wait for the lazy-loaded Dashboard to mount (the lazy chunk takes a moment)
      await page.waitForLoadState('networkidle')
      await assertNoDbError(page)
      await assertNoHorizontalOverflow(page, 'dashboard')
    })
  })
}
