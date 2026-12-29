import { expect, test, type Page } from '@playwright/test'
import {
  dataTab,
  exportBytes,
  openPlanner,
  putStoredBytes,
  sql,
  storedBytes,
} from './support'

const fixtureClient = 'Persistence test client 72941'
const fixtureCampaign = 'Persistence test campaign 72941'

async function importBytes(page: Page, bytes: Uint8Array) {
  await dataTab(page, 'Export')

  const input = page.getByLabel(/Import DB/i)
  const success = page.getByText('Database imported and migrated', {
    exact: true,
  })

  await expect(success).toHaveCount(0, { timeout: 15_000 })

  await input.setInputFiles({
    name: 'persistence-test.sqlite',
    mimeType: 'application/x-sqlite3',
    buffer: Buffer.from(bytes),
  })

  await expect(success).toBeVisible({ timeout: 15_000 })
}

async function records(
  bytes: Uint8Array,
  campaignName: string,
) {
  const SQL = await sql
  const db = new SQL.Database(bytes)

  try {
    const query = db.prepare(`
      SELECT
        c.id AS clientId,
        c.client_name AS clientName,
        p.id AS campaignId,
        p.campaign_name AS campaignName,
        h.id AS historyId,
        h.date AS date,
        h.volume AS volume,
        h.aht AS aht,
        h.sla_achieved AS serviceLevel
      FROM Campaigns p
      JOIN Clients c ON c.id = p.client_id
      LEFT JOIN HistoricalData h ON h.campaign_id = p.id
      WHERE p.campaign_name = ?
      ORDER BY h.volume, h.id
    `)

    try {
      query.bind([campaignName])
      const rows = []

      while (query.step()) {
        rows.push(query.getAsObject())
      }

      return rows
    } finally {
      query.free()
    }
  } finally {
    db.close()
  }
}

async function storedRecords(page: Page, campaignName: string) {
  const bytes = await storedBytes(page)
  return bytes === null ? null : records(bytes, campaignName)
}

async function makeFixture(template: Uint8Array) {
  const SQL = await sql
  const db = new SQL.Database(template)

  try {
    db.run(
      'INSERT INTO Clients (client_name) VALUES (?)',
      [fixtureClient],
    )

    db.run(`
      INSERT INTO Campaigns (
        campaign_name, client_id, channel_type, start_date
      )
      SELECT ?, id, 'Voice', '2025-04-17'
      FROM Clients
      WHERE client_name = ?
    `, [fixtureCampaign, fixtureClient])

    db.run(`
      INSERT INTO HistoricalData (
        campaign_id, date, volume, aht, sla_achieved
      )
      SELECT id, '2025-04-17', 72941, 317, 88
      FROM Campaigns
      WHERE campaign_name = ?
    `, [fixtureCampaign])

    return db.export()
  } finally {
    db.close()
  }
}

async function startWithFixture(page: Page) {
  await page.goto('./')
  await openPlanner(page)

  const original = await exportBytes(page)

  expect(await records(original, fixtureCampaign)).toEqual([])

  const seeded = await makeFixture(original)
  const expected = await records(seeded, fixtureCampaign)

  expect(expected).toEqual([
    expect.objectContaining({
      clientName: fixtureClient,
      campaignName: fixtureCampaign,
      date: '2025-04-17',
      volume: 72941,
      aht: 317,
      serviceLevel: 88,
    }),
  ])

  // Stop the old application before replacing storage so it cannot
  // subsequently overwrite the fixture with an earlier snapshot.
  await page.goto(new URL('vite.svg', page.url()).href)
  await putStoredBytes(page, seeded)

  expect(await storedRecords(page, fixtureCampaign)).toEqual(expected)

  await page.goto('./')
  await openPlanner(page)

  expect(
    await records(await exportBytes(page), fixtureCampaign),
  ).toEqual(expected)

  return { original, expected }
}

async function checkCampaignInPlanner(
  page: Page,
  campaignName: string,
  rowCount: number,
) {
  await page
    .getByRole('navigation', { name: 'Hub navigation' })
    .getByRole('button', { name: /Analytics/i })
    .click()

  await page.getByRole('tab', { name: /Historical$/i }).click()

  const campaign = page.getByRole('combobox', {
    name: 'Active Campaign',
  })

  await campaign.selectOption({ label: campaignName })

  await page.getByRole('combobox', {
    name: 'Analysis Range',
  }).selectOption({ label: 'All Time' })

  await expect(
    page.getByText(
      new RegExp(`Analyzing ${rowCount} records from`),
    ),
  ).toBeVisible({ timeout: 10_000 })
}

test('R2: importing three example rows without a campaign survives reload', async ({
  page,
}) => {
  await page.goto('./')
  await openPlanner(page)

  const name = 'Imported Campaign 1'

  // Establish that this is a new campaign, not seed data.
  const before = await exportBytes(page)
  expect(await records(before, name)).toEqual([])

  await dataTab(page, 'Import')

  await page.getByRole('button', {
    name: 'Load Example Data',
  }).click()

  await expect(
    page.getByRole('heading', {
      name: /Preview \(First 5 Rows of 3\)/i,
    }),
  ).toBeVisible()

  await page.getByRole('button', {
    name: /^Import Data$/i,
  }).click()

  await expect(
    page.getByRole('heading', { name: 'Data Saved to Database!' }),
  ).toBeVisible({ timeout: 15_000 })

  // Capture what the application actually imported.
  const live = await records(await exportBytes(page), name)

  expect(live).toHaveLength(3)

  expect(live.map((row) => [
    row.date, row.volume, row.aht,
  ])).toEqual([
    ['2025-01-01', 950, 240],
    ['2025-01-01', 1000, 230],
    ['2025-01-01', 1050, 220],
  ])

  const first = live[0]!

  expect(first.clientName).toEqual(expect.any(String))
  expect(String(first.clientName).trim()).not.toBe('')

  for (const row of live) {
    expect(row.clientId).toEqual(expect.any(Number))
    expect(row.clientId).toBe(first.clientId)
    expect(row.campaignId).toBe(first.campaignId)
    expect(row.campaignName).toBe(name)
    expect(row.historyId).toEqual(expect.any(Number))
  }

  expect(new Set(live.map((row) => row.historyId)).size).toBe(3)

  // Permit asynchronous persistence to finish. A soft assertion also
  // lets the reload expose the user-visible consequence of a lost save.
  await expect.configure({ soft: true }).poll(
    () => storedRecords(page, name),
    {
      timeout: 10_000,
      message: 'IndexedDB should contain the complete CSV import',
    },
  ).toEqual(live)

  await page.reload()
  await openPlanner(page)

  expect(await storedRecords(page, name)).toEqual(live)
  expect(await records(await exportBytes(page), name)).toEqual(live)

  await checkCampaignInPlanner(page, name, 3)
})

test('R4: a downloaded SQLite backup restores changed data and survives reload', async ({
  page,
}) => {
  const { original, expected } = await startWithFixture(page)

  // This is the actual download that must subsequently be restored.
  const backup = await exportBytes(page)

  expect(await records(backup, fixtureCampaign)).toEqual(expected)

  // Replace the populated database with the original empty-of-fixture
  // database through the app's own Import DB control.
  await importBytes(page, original)

  await expect.poll(
    () => storedRecords(page, fixtureCampaign),
  ).toEqual([])

  expect(
    await records(await exportBytes(page), fixtureCampaign),
  ).toEqual([])

  // Restore the exact bytes downloaded by Export DB.
  await importBytes(page, backup)

  await expect.poll(
    () => storedRecords(page, fixtureCampaign),
  ).toEqual(expected)

  expect(
    await records(await exportBytes(page), fixtureCampaign),
  ).toEqual(expected)

  await page.reload()
  await openPlanner(page)

  expect(await storedRecords(page, fixtureCampaign)).toEqual(expected)

  expect(
    await records(await exportBytes(page), fixtureCampaign),
  ).toEqual(expected)

  await checkCampaignInPlanner(page, fixtureCampaign, 1)
})

test('R5: an ordinary reload preserves an existing SQLite database', async ({
  page,
}) => {
  const { expected } = await startWithFixture(page)

  const before = await storedRecords(page, fixtureCampaign)
  expect(before).toEqual(expected)

  await page.reload()
  await openPlanner(page)

  expect(await storedRecords(page, fixtureCampaign)).toEqual(before)

  expect(
    await records(await exportBytes(page), fixtureCampaign),
  ).toEqual(before)

  await checkCampaignInPlanner(page, fixtureCampaign, 1)
})

/** Every row of every table; dates of creation left out, because they differ per start. */
async function contents(bytes: Uint8Array): Promise<Record<string, unknown[]>> {
  const SQL = await sql
  const db = new SQL.Database(bytes)

  try {
    const names = db.exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )[0]!.values.map(([name]) => String(name))

    return Object.fromEntries(names.map((name) => {
      const rows = []
      const query = db.prepare(`SELECT * FROM "${name}" ORDER BY 1`)

      while (query.step()) {
        rows.push(Object.fromEntries(
          Object.entries(query.getAsObject())
            .filter(([column]) => !['created_at', 'updated_at', 'applied_at'].includes(column)),
        ))
      }

      query.free()
      return [name, rows]
    }))
  } finally {
    db.close()
  }
}

/** What the app holds in memory. An error at the start shows only once the planner is open. */
async function runningContents(page: Page) {
  const bytes = await exportBytes(page)
  await expect(page.getByText(/DB ERROR/)).toHaveCount(0)
  return contents(bytes)
}

/** Replaces the stored database while no page of the app is open, then starts the app. */
async function startWith(page: Page, bytes: Uint8Array) {
  await page.goto(new URL('vite.svg', page.url()).href)
  await putStoredBytes(page, bytes)
  expect(await contents((await storedBytes(page))!)).toEqual(await contents(bytes))

  await page.goto('./')
  await openPlanner(page)
}

test('E1: an emptied staff list starts without an error and stays empty', async ({ page }) => {
  await page.goto('./')
  await openPlanner(page)

  const seeded = await exportBytes(page)
  const before = await contents(seeded)
  expect(before.Staff!.length).toBeGreaterThan(0)
  expect(before.Campaigns!.length).toBeGreaterThan(0)

  const SQL = await sql
  const db = new SQL.Database(seeded)
  db.run('DELETE FROM StaffSkills')
  db.run('DELETE FROM Staff')
  const emptied = db.export()
  db.close()

  const expected = { ...before, Staff: [], StaffSkills: [] }
  expect(await contents(emptied)).toEqual(expected)

  await startWith(page, emptied)
  expect(await runningContents(page)).toEqual(expected)

  await page.reload()
  await openPlanner(page)
  expect(await runningContents(page)).toEqual(expected)
})

for (const withMethods of [true, false]) {
  test(`E2: a first visit cut short ${withMethods ? 'after' : 'before'} the built-in methods gets the example data`, async ({
    page,
  }) => {
    await page.goto('./')
    await openPlanner(page)

    const seeded = await exportBytes(page)
    const reference = await contents(seeded)
    expect(reference.Staff!.length).toBeGreaterThan(0)
    expect(reference.Campaigns!.length).toBeGreaterThan(0)

    const kept = ['schema_version', ...(withMethods ? ['OptimizationMethods'] : [])]
    const SQL = await sql
    const db = new SQL.Database(seeded)
    for (const name of Object.keys(reference)) {
      if (!kept.includes(name)) db.run(`DELETE FROM "${name}"`)
    }
    // Nothing had been stored yet, so the counters for new rows start afresh too.
    db.run(`DELETE FROM sqlite_sequence WHERE name NOT IN (${kept.map((name) => `'${name}'`).join()})`)
    const cutShort = db.export()
    db.close()

    expect(await contents(cutShort)).toEqual(Object.fromEntries(
      Object.entries(reference).map(([name, rows]) => [name, kept.includes(name) ? rows : []]),
    ))

    await startWith(page, cutShort)
    expect(await runningContents(page)).toEqual(reference)

    await expect.poll(
      async () => contents((await storedBytes(page))!),
      { timeout: 15_000, message: 'IndexedDB should hold the example data' },
    ).toEqual(reference)

    await page.reload()
    await openPlanner(page)
    expect(await runningContents(page)).toEqual(reference)
  })
}
