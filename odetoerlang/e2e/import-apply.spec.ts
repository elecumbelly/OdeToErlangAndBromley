import { test, expect } from '@playwright/test'

test('primary landing action starts the import-to-forecast workflow', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: 'Import data and build a forecast' }).click()

  await expect(page.getByText(/Universal CSV Importer/i)).toBeVisible()
  await expect(page.getByText(/Paste from Excel/i)).toBeVisible()
})

test('planning guide gives contextual help without leaving the page', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: 'Open planning guide' }).click()

  await expect(page.getByRole('region', { name: 'Planning guide' })).toBeVisible()
  await expect(page.getByText('Bring in your demand history')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import data', exact: true })).toBeVisible()
})

test('advanced mode has a clear path back to the planner', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open advanced planner' }).click()

  const backToPlanner = page.getByRole('button', { name: '← Back to planner', exact: true })
  await expect(backToPlanner).toBeVisible()
  await backToPlanner.click()

  await expect(page.getByRole('heading', { name: 'Plan staffing from your demand.' })).toBeVisible()
})

test('CSV import via "Load Example Data" populates campaigns', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open advanced planner' }).click()

  // Navigate to the Data hub group
  await page.getByRole('button', { name: /Data/ }).click()

  // Click into the SmartCSVImport tab if a sub-tab exists
  const importSubTab = page.getByRole('tab', { name: /Import/i })
  if (await importSubTab.count() > 0) {
    await importSubTab.first().click()
  }

  // Trigger sample data load (deterministic, no fixture file needed)
  await page.getByRole('button', { name: 'Load Example Data' }).click()

  // Confirm a "Loaded:" label appears after sample apply
  await expect(page.getByText(/^Loaded:/)).toBeVisible({ timeout: 10_000 })
})
