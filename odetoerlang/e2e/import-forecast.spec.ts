import { expect, test, type Page } from '@playwright/test'
import { dataTab, exportBytes, openPlanner, sql, storedBytes } from './support'

function januaryDates(): string[] {
  return Array.from(
    { length: 28 },
    (_, index) => `2024-01-${String(index + 1).padStart(2, '0')}`,
  )
}

const dailyCsv = [
  'Date,Volume,AHT',
  ...januaryDates().map((date) => `${date},1700,300`),
].join('\n')

// 40 contacts per interval, 30 per row and 120 per day. Two queues share the first interval.
function intervalCsv(minutes: 30 | 60): string {
  const starts = minutes === 30
    ? ['09:00', '09:30', '10:00']
    : ['09:00', '10:00', '11:00']

  return [
    'Date,Interval Start,Volume,AHT',
    ...januaryDates().flatMap((date) => [
      `${date},${starts[0]},20,300`,
      `${date},${starts[0]},40,300`,
      `${date},${starts[1]},30,240`,
      `${date},${starts[2]},30,360`,
    ]),
  ].join('\n')
}

function dailyVolumes(volumes: number[]): string {
  const rows = volumes.map((volume, index) => {
    const date = new Date(Date.UTC(2025, 0, index + 1))
      .toISOString()
      .slice(0, 10)

    return `${date},${volume},240`
  })

  return ['Date,Volume,AHT', ...rows].join('\n')
}

const variedDaily = dailyVolumes([1500, 1900])
const steadyDaily = dailyVolumes(Array<number>(56).fill(1700))

const fourIntervals = [
  'Date,Start Time,Volume,AHT',
  '2025-01-06,09:00,60,240',
  '2025-01-06,09:30,80,240',
  '2025-01-06,10:00,100,240',
  '2025-01-06,10:30,120,240',
].join('\n')

const steadyIntervals = [
  'Date,Start Time,Volume,AHT',
  ...Array.from({ length: 56 }, (_, index) =>
    new Date(Date.UTC(2025, 0, index + 1)).toISOString().slice(0, 10),
  ).flatMap((date) =>
    ['09:00', '09:30', '10:00', '10:30'].map((start) => `${date},${start},90,240`),
  ),
].join('\n')

function rowCount(csv: string): number {
  return csv.split('\n').length - 1
}

async function start(page: Page) {
  await page.goto('./')
  await openPlanner(page)
}

async function hub(page: Page, name: RegExp) {
  await page
    .getByRole('navigation', { name: 'Hub navigation' })
    .getByRole('button', { name })
    .click()
}

async function pasteRows(page: Page, csv: string) {
  await dataTab(page, 'Import')
  await page.locator('textarea').fill(csv)
  await page.getByRole('button', { name: 'Parse Pasted Data' }).click()

  await expect(
    page.getByRole('heading', { name: `Rows of ${rowCount(csv)})` }),
  ).toBeVisible()
}

async function uploadCsv(page: Page, name: string, csv: string) {
  await dataTab(page, 'Import')
  await page.locator('#smart-csv-upload').setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  })

  await expect(
    page.getByRole('heading', { name: /Map Your Columns/i }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByRole('heading', { name: `Rows of ${rowCount(csv)})` }),
  ).toBeVisible()
}

function mapping(page: Page, label: string) {
  return page
    .locator('label')
    .filter({ hasText: new RegExp(`^${label}\\*?$`) })
    .locator('xpath=ancestor::div[contains(@class, "grid-cols-12")]')
    .getByRole('combobox')
}

async function expectMappings(page: Page, expected: Record<string, string>) {
  for (const [label, column] of Object.entries(expected)) {
    await expect(mapping(page, label), label).toHaveValue(column)
  }
}

async function finishImport(page: Page) {
  const button = page.getByRole('button', { name: /^Import Data$/i })
  await expect(button).toBeEnabled()
  await button.click()

  await expect(
    page.getByRole('heading', { name: 'Data Saved to Database!' }),
  ).toBeVisible({ timeout: 15_000 })
}

async function importRows(page: Page, csv: string) {
  await pasteRows(page, csv)
  await finishImport(page)
}

async function setCalculator(
  page: Page,
  values: { volume: number; aht: number; interval: number; hours?: number | '' },
) {
  await hub(page, /Calculator/i)
  await page.locator('#volume').fill(String(values.volume))
  await page.locator('#aht').fill(String(values.aht))
  await page.locator('#intervalMinutes').selectOption(String(values.interval))

  await expect(page.locator('#volume')).toHaveValue(String(values.volume))
  await expect(page.locator('#aht')).toHaveValue(String(values.aht))
  await expect(page.locator('#intervalMinutes')).toHaveValue(String(values.interval))

  if (values.hours === undefined) return

  const hours = page.locator('#operatingHours')
  // An emptied field must not keep the last value.
  await hours.fill('10')
  await hours.fill(String(values.hours))
  await expect(hours).toHaveValue(String(values.hours))
}

async function expectCalculator(
  page: Page,
  expected: { volume: number | [number, number]; aht: number; interval: number },
) {
  await hub(page, /Calculator/i)
  await expect(page.locator('#aht')).toHaveValue(String(expected.aht), { timeout: 30_000 })
  await expect(page.locator('#intervalMinutes')).toHaveValue(String(expected.interval))

  const [lowest, highest] = Array.isArray(expected.volume)
    ? expected.volume
    : [expected.volume, expected.volume]
  const text = await page.locator('#volume').inputValue()
  const volume = Number(text)

  expect(text.trim()).not.toBe('')
  expect(Number.isInteger(volume)).toBe(true)
  expect(volume).toBeGreaterThanOrEqual(lowest)
  expect(volume).toBeLessThanOrEqual(highest)
}

const unrecognisedIntervals =
  /no\s+15[-\s]*,\s*30[-\s]*,?\s*or\s*60[-\s]+minute intervals (?:were )?recogni[sz]ed/i

async function expectDailyExplanation(page: Page, hours: number) {
  const explanation = page.getByText(unrecognisedIntervals)

  await expect(explanation).toBeVisible()
  await expect(explanation).toContainText(
    new RegExp(`\\b${hours} opening hours\\b`, 'i'),
  )
  await expect(page.getByText(/your data holds daily totals/i)).toHaveCount(0)
}

async function buildForecast(page: Page) {
  await page.getByRole('button', { name: 'Backtest and build a forecast' }).click()

  await expect(
    page.getByRole('heading', { name: 'Forecast you can trust' }),
  ).toBeVisible({ timeout: 15_000 })
}

async function openForecast(page: Page, records: number) {
  await hub(page, /Analytics/i)
  await page.getByRole('tab', { name: /Historical$/i }).click()

  // The campaign of the import is still selected.
  await expect(
    page.getByRole('combobox', { name: 'Active Campaign' }).locator('option:checked'),
  ).toHaveText('Imported Campaign 1')
  await page
    .getByRole('combobox', { name: 'Analysis Range' })
    .selectOption({ label: 'All Time' })

  await expect(page.getByText(`Analyzing ${records} records from`)).toBeVisible()
  await page.getByRole('button', { name: 'Volume Forecasting' }).click()

  await expect(
    page.getByRole('heading', { name: 'Forecast you can trust' }),
  ).toBeVisible({ timeout: 15_000 })
}

type Row = Record<string, unknown>

async function tables(bytes: Uint8Array) {
  const SQL = await sql
  const db = new SQL.Database(bytes)

  const read = (query: string): Row[] => {
    const statement = db.prepare(query)
    const rows: Row[] = []

    while (statement.step()) rows.push(statement.getAsObject())

    statement.free()
    return rows
  }

  try {
    return {
      clients: read('SELECT * FROM Clients ORDER BY id'),
      campaigns: read('SELECT * FROM Campaigns ORDER BY id'),
      history: read('SELECT * FROM HistoricalData ORDER BY date, id'),
    }
  } finally {
    db.close()
  }
}

async function exportTables(page: Page) {
  return tables(await exportBytes(page))
}

function historyOf(data: { history: Row[] }, campaignId: unknown) {
  return data.history
    .filter((row) => row.campaign_id === campaignId)
    .map((row) => [row.date, row.volume, row.aht])
}

/** Waits until the browser's own copy holds what the page has in memory. */
async function waitUntilStored(page: Page) {
  const live = await exportTables(page)

  await expect.poll(
    async () => {
      const bytes = await storedBytes(page)
      return bytes === null ? null : tables(bytes)
    },
    { timeout: 15_000, message: 'IndexedDB should hold the import' },
  ).toEqual(live)

  return live
}

// ---------------------------------------------------------------------------
// D1, D4: daily totals
// ---------------------------------------------------------------------------

const settings: Array<{
  requirement: string
  hours: number | ''
  interval: number
  volume: number
  range: [number, number]
}> = [
  { requirement: 'D1a, D1c', hours: 12, interval: 30, volume: 71, range: [68, 74] },
  { requirement: 'D1b, D1c', hours: 10, interval: 30, volume: 85, range: [81, 89] },
  { requirement: 'D1b, D1c', hours: 12, interval: 60, volume: 142, range: [135, 149] },
  { requirement: 'D1d, D1c', hours: '', interval: 30, volume: 71, range: [68, 74] },
  { requirement: 'D1b, D1c', hours: 10, interval: 60, volume: 170, range: [162, 178] },
]

for (const { requirement, hours, interval, volume } of settings) {
  test(`${requirement}: daily totals become ${volume} contacts with hours "${hours}" and ${interval} minutes`, async ({
    page,
  }) => {
    await start(page)
    await setCalculator(page, { volume: 999, aht: 333, interval, hours })

    await uploadCsv(page, 'daily.csv', variedDaily)
    await expectMappings(page, {
      Date: 'Date',
      'Call Volume': 'Volume',
      'Average Handle Time': 'AHT',
      'Interval Start': '',
    })
    await finishImport(page)

    await page.getByRole('button', { name: 'Use average in calculator' }).click()

    await expectDailyExplanation(page, hours === '' ? 12 : hours)
    await expectCalculator(page, { volume, aht: 240, interval })
  })
}

test('D1a: the average interval is rounded to the nearest whole number', async ({ page }) => {
  await start(page)
  await setCalculator(page, { volume: 999, aht: 333, interval: 30, hours: 12 })

  // 1,684 a day are 70.17 per interval.
  await uploadCsv(page, 'daily.csv', dailyVolumes([1600, 1768]))
  await finishImport(page)
  await page.getByRole('button', { name: 'Use average in calculator' }).click()

  await expectCalculator(page, { volume: 70, aht: 240, interval: 30 })
})

for (const { requirement, hours, interval, range } of settings.slice(0, 4)) {
  test(`D4, ${requirement}: a forecast of daily totals is spread over hours "${hours}" at ${interval} minutes`, async ({
    page,
  }) => {
    await start(page)
    await setCalculator(page, { volume: 999, aht: 333, interval, hours })

    await uploadCsv(page, 'steady-daily.csv', steadyDaily)
    await expectMappings(page, {
      Date: 'Date',
      'Call Volume': 'Volume',
      'Average Handle Time': 'AHT',
      'Interval Start': '',
    })
    await finishImport(page)

    await openForecast(page, 56)
    await page.getByRole('button', { name: 'Apply to Calculator' }).click()

    await expectDailyExplanation(page, hours === '' ? 12 : hours)
    await expectCalculator(page, { volume: range, aht: 240, interval })
  })
}

// ---------------------------------------------------------------------------
// D2, D4: interval data
// ---------------------------------------------------------------------------

for (const minutes of [30, 60] as const) {
  test(`D2: ${minutes}-minute rows pass on the average interval and its length`, async ({ page }) => {
    await start(page)
    await hub(page, /Calculator/i)
    await expect(page.locator('#intervalMinutes')).toHaveValue('30')

    await importRows(page, intervalCsv(minutes))
    await page.getByRole('button', { name: 'Use average in calculator' }).click()

    await expectCalculator(page, { volume: 40, aht: 300, interval: minutes })
  })
}

test('D4: a forecast of interval data is passed on per interval', async ({ page }) => {
  await start(page)
  await importRows(page, intervalCsv(30))
  await buildForecast(page)
  await page.getByRole('button', { name: 'Apply to Calculator' }).click()

  await expectCalculator(page, { volume: [38, 42], aht: 300, interval: 30 })
})

for (const hours of [10, 12]) {
  test(`D2: interval history keeps its own length and ignores ${hours} opening hours`, async ({
    page,
  }) => {
    await start(page)
    await setCalculator(page, { volume: 999, aht: 333, interval: 60, hours })

    await uploadCsv(page, 'intervals.csv', fourIntervals)
    await expectMappings(page, { 'Interval Start': 'Start Time' })
    await finishImport(page)
    await page.getByRole('button', { name: 'Use average in calculator' }).click()

    await expect(page.getByText(/^Applied/)).toBeVisible()
    await expect(page.getByText(unrecognisedIntervals)).toHaveCount(0)
    await expectCalculator(page, { volume: 90, aht: 240, interval: 30 })
  })

  test(`D4: the forecast of interval history ignores ${hours} opening hours`, async ({ page }) => {
    await start(page)
    await setCalculator(page, { volume: 999, aht: 333, interval: 60, hours })

    await uploadCsv(page, 'intervals.csv', steadyIntervals)
    await expectMappings(page, { 'Interval Start': 'Start Time' })
    await finishImport(page)

    await openForecast(page, 224)
    await page.getByRole('button', { name: 'Apply to Calculator' }).click()

    await expect(page.getByText(/^Applied/)).toBeVisible()
    await expect(page.getByText(unrecognisedIntervals)).toHaveCount(0)
    await expectCalculator(page, { volume: [86, 94], aht: 240, interval: 30 })
  })
}

// ---------------------------------------------------------------------------
// D3: straight to the forecast
// ---------------------------------------------------------------------------

test('D3: "Backtest and build a forecast" opens the forecast itself', async ({ page }) => {
  await start(page)
  await importRows(page, dailyCsv)
  await buildForecast(page)

  await expect(page.getByRole('button', { name: 'Apply to Calculator' })).toBeVisible()
  // The panel of "Trends & Patterns" isn't shown.
  await expect(page.getByRole('heading', { name: 'Volume History' })).toHaveCount(0)
})

// ---------------------------------------------------------------------------
// D5, D6: importing again
// ---------------------------------------------------------------------------

test('D5: imports after a reload each get a campaign of their own', async ({ page }) => {
  const files: Array<Array<[string, number, number]>> = [
    [['2024-02-01', 111, 301], ['2024-02-02', 112, 302]],
    [['2024-03-01', 221, 311], ['2024-03-02', 222, 312], ['2024-03-03', 223, 313]],
    [['2024-04-01', 331, 321], ['2024-04-02', 332, 322]],
  ]

  await start(page)
  const baseline = await exportTables(page)
  const known = new Set(baseline.campaigns.map((campaign) => campaign.id))
  const added: unknown[] = []

  for (const file of files) {
    await importRows(
      page,
      ['Date,Volume,AHT', ...file.map((row) => row.join(','))].join('\n'),
    )

    const live = await waitUntilStored(page)
    const fresh = live.campaigns.filter((campaign) => !known.has(campaign.id))

    expect(fresh).toHaveLength(1)
    known.add(fresh[0]!.id)
    added.push(fresh[0]!.id)

    // Every import so far, the latest one included, holds exactly its own rows.
    added.forEach((id, index) => {
      expect(historyOf(live, id)).toEqual(files[index])
    })

    await page.reload()
    await openPlanner(page)
  }

  const final = await exportTables(page)
  expect(final.campaigns).toHaveLength(baseline.campaigns.length + 3)
  expect(new Set(added).size).toBe(3)

  const ours = final.campaigns.filter((campaign) => added.includes(campaign.id))
  expect(new Set(ours.map((campaign) => campaign.client_id)).size).toBe(1)

  const defaults = final.clients.filter((client) => client.client_name === 'Default Client')
  expect(defaults).toHaveLength(1)
  expect(ours[0]!.client_id).toBe(defaults[0]!.id)

  added.forEach((id, index) => {
    expect(historyOf(final, id)).toEqual(files[index])
  })
})

const original = [
  'Date,Volume,AHT',
  '2024-05-01,410,280',
  '2024-05-02,420,290',
].join('\n')

test('D6: importing the same rows twice stores them once', async ({ page }) => {
  await start(page)
  await importRows(page, original)

  const first = await exportTables(page)
  const campaign = first.campaigns.at(-1)!
  expect(historyOf(first, campaign.id)).toEqual([
    ['2024-05-01', 410, 280],
    ['2024-05-02', 420, 290],
  ])

  await importRows(page, original)
  await expect(page.getByText(/already stored/i).first()).toBeVisible()

  const second = await exportTables(page)
  expect(second.campaigns).toEqual(first.campaigns)
  expect(second.history).toEqual(first.history)
})

test('D6: a file with known and new rows adds only the new one', async ({ page }) => {
  await start(page)
  await importRows(page, original)
  const campaign = (await exportTables(page)).campaigns.at(-1)!

  await importRows(page, [
    'Date,Volume,AHT',
    '2024-05-02,420,290',
    '2024-05-03,430,300',
  ].join('\n'))

  const expected = [
    ['2024-05-01', 410, 280],
    ['2024-05-02', 420, 290],
    ['2024-05-03', 430, 300],
  ]
  expect(historyOf(await waitUntilStored(page), campaign.id)).toEqual(expected)

  await page.reload()
  await openPlanner(page)
  expect(historyOf(await exportTables(page), campaign.id)).toEqual(expected)
})

test('D6: identical rows within one file are all kept', async ({ page }) => {
  await start(page)
  await importRows(page, [
    'Date,Interval Start,Volume,AHT',
    '2024-06-01,09:00,75,260',
    '2024-06-01,09:00,75,260',
  ].join('\n'))

  const live = await waitUntilStored(page)
  const campaign = live.campaigns.at(-1)!
  const expected = [
    ['2024-06-01', 75, 260],
    ['2024-06-01', 75, 260],
  ]
  expect(historyOf(live, campaign.id)).toEqual(expected)

  await page.reload()
  await openPlanner(page)
  expect(historyOf(await exportTables(page), campaign.id)).toEqual(expected)
})

// ---------------------------------------------------------------------------
// H: a file without a required column
// ---------------------------------------------------------------------------

const missingVolume = [
  'Date,Xyz,AHT',
  '2025-05-01,731,301',
  '2025-05-02,842,302',
  '2025-05-03,953,303',
].join('\n')

async function expectRefusal(page: Page, before: Awaited<ReturnType<typeof exportTables>>) {
  await expect(page.getByRole('cell', { name: '731', exact: true })).toBeVisible()
  await expectMappings(page, {
    Date: 'Date',
    'Call Volume': '',
    'Average Handle Time': 'AHT',
  })

  await page.getByRole('button', { name: /^Import Data$/i }).click()

  await expect(
    page.getByText('Required fields not mapped: Call Volume', { exact: true }).first(),
  ).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Data Saved to Database!' })).toHaveCount(0)

  const after = await exportTables(page)
  expect(after.history).toEqual(before.history)
  expect(after.campaigns).toEqual(before.campaigns)
}

test('H1: replacing a recognised CSV clears the missing Call Volume mapping', async ({ page }) => {
  await start(page)
  const before = await exportTables(page)

  await uploadCsv(page, 'recognised.csv', [
    'Date,Volume,AHT',
    '2025-04-01,1700,240',
    '2025-04-02,1800,250',
  ].join('\n'))
  await expectMappings(page, {
    Date: 'Date',
    'Call Volume': 'Volume',
    'Average Handle Time': 'AHT',
  })

  await uploadCsv(page, 'missing-volume.csv', missingVolume)
  await expectRefusal(page, before)
})

test('H2: a refused first import creates no campaign', async ({ page }) => {
  await start(page)
  const before = await exportTables(page)

  await uploadCsv(page, 'missing-volume.csv', missingVolume)
  await expectRefusal(page, before)
})

// ---------------------------------------------------------------------------
// I1, I2, I3: date order in imported history
// ---------------------------------------------------------------------------

async function expectImportedDates(
  page: Page,
  rows: Array<[string, string]>,
) {
  await start(page)

  const before = await exportTables(page)
  const known = new Set(before.campaigns.map((campaign) => campaign.id))

  await importRows(page, [
    'Date,Volume,AHT',
    ...rows.map(([input], index) => `${input},${1000 + index},240`),
  ].join('\n'))

  const stored = await waitUntilStored(page)
  const fresh = stored.campaigns.filter((campaign) => !known.has(campaign.id))
  expect(fresh).toHaveLength(1)

  // historyOf returns rows ordered by stored date.
  const expected = rows
    .map(([, date], index): [string, number, number] => [
      date, 1000 + index, 240,
    ])
    .sort(([a], [b]) => a.localeCompare(b))

  expect(historyOf(stored, fresh[0]!.id)).toEqual(expected)
}

test('I1: a day above 12 makes the whole slash-separated file day first', async ({
  page,
}) => {
  await expectImportedDates(page, [
    ['13/04/2025', '2025-04-13'],
    ['03/04/2025', '2025-04-03'],
    ['05/06/2025', '2025-06-05'],
    ['12/11/2025', '2025-11-12'],
  ])
})

for (const separator of ['/', '-']) {
  test(`I1: day-first dates accept one or two digits with "${separator}"`, async ({
    page,
  }) => {
    await expectImportedDates(page, [
      [`13${separator}4${separator}2025`, '2025-04-13'],
      [`3${separator}4${separator}2025`, '2025-04-03'],
      [`5${separator}06${separator}2025`, '2025-06-05'],
      [`07${separator}8${separator}2025`, '2025-08-07'],
      [`09${separator}10${separator}2025`, '2025-10-09'],
      [`11${separator}12${separator}2025`, '2025-12-11'],
    ])
  })

  test(`I2: month-first dates stay month first with "${separator}"`, async ({
    page,
  }) => {
    await expectImportedDates(page, [
      [`03${separator}04${separator}2025`, '2025-03-04'],
      [`04${separator}28${separator}2025`, '2025-04-28'],
      [`5${separator}6${separator}2025`, '2025-05-06'],
    ])
  })

  test(`I2: entirely ambiguous dates default to month first with "${separator}"`, async ({
    page,
  }) => {
    await expectImportedDates(page, [
      [`03${separator}04${separator}2025`, '2025-03-04'],
      [`05${separator}06${separator}2025`, '2025-05-06'],
      [`12${separator}01${separator}2025`, '2025-12-01'],
    ])
  })
}

test('I2: ISO dates keep their original year, month and day', async ({ page }) => {
  await expectImportedDates(page, [
    ['2025-04-03', '2025-04-03'],
    ['2025-04-13', '2025-04-13'],
    ['2025-11-12', '2025-11-12'],
    ['2025-12-31', '2025-12-31'],
  ])
})

test('I1, I3: a final 13/04/2025 makes an earlier 03/04/2025 mean 3 April', async ({
  page,
}) => {
  await expectImportedDates(page, [
    ['03/04/2025', '2025-04-03'],
    ['13/04/2025', '2025-04-13'],
  ])
})

test('I1, I3: a telling date in the middle determines dates on both sides', async ({
  page,
}) => {
  await expectImportedDates(page, [
    ['03-04-2025', '2025-04-03'],
    ['13-04-2025', '2025-04-13'],
    ['05-06-2025', '2025-06-05'],
  ])
})

test('I1, I3: the last row determines day-first order after 144 ambiguous rows', async ({
  page,
}) => {
  const rows: Array<[string, string]> = []

  for (let month = 1; month <= 12; month++) {
    for (let day = 1; day <= 12; day++) {
      const dd = String(day).padStart(2, '0')
      const mm = String(month).padStart(2, '0')

      rows.push([`${dd}-${mm}-2025`, `2025-${mm}-${dd}`])
    }
  }

  rows.push(['13-12-2025', '2025-12-13'])

  await expectImportedDates(page, rows)
})

// N1 — thousands separators

const groupedNumbers: Array<[string, string, string, number, number]> = [
  ['2025-01-01', '1,523', '1,200', 1523, 1200],
  ['2025-01-02', '125,650', '300', 125650, 300],
  ['2025-01-03', '1,234,567', '1,250', 1234567, 1250],
  ['2025-01-04', '1,523.75', '1,200.5', 1523.75, 1200.5],
  ['2025-01-05', '1523', '240', 1523, 240],
  ['2025-01-06', '1523.75', '240.5', 1523.75, 240.5],
]

for (const source of ['quoted CSV', 'Excel paste'] as const) {
  test(`N1: ${source} preserves grouped and ungrouped numbers`, async ({
    page,
  }) => {
    await start(page)

    const before = await exportTables(page)
    const known = new Set(before.campaigns.map((campaign) => campaign.id))

    if (source === 'quoted CSV') {
      await uploadCsv(page, 'grouped.csv', [
        'Date,Volume,AHT',
        ...groupedNumbers.map(
          ([date, volume, aht]) => `${date},"${volume}","${aht}"`,
        ),
      ].join('\n'))
    } else {
      await pasteRows(page, [
        'Date\tVolume\tAHT',
        ...groupedNumbers.map(
          ([date, volume, aht]) => [date, volume, aht].join('\t'),
        ),
      ].join('\n'))
    }

    await expectMappings(page, {
      Date: 'Date',
      'Call Volume': 'Volume',
      'Average Handle Time': 'AHT',
    })
    await finishImport(page)

    const stored = await waitUntilStored(page)
    const fresh = stored.campaigns.filter((campaign) => !known.has(campaign.id))
    expect(fresh).toHaveLength(1)

    expect(historyOf(stored, fresh[0]!.id)).toEqual(
      groupedNumbers.map(([date, , , volume, aht]) => [date, volume, aht]),
    )
  })
}

// Answer rate, waiting time and SL threshold are neither stored nor shown, so there is nothing to check.
const optionalNumbers = [
  { label: 'Answered Calls', input: '12,345', column: 'actual_agents', expected: 12345 },
  { label: 'Abandoned Calls', input: '1,234', column: 'abandons', expected: 1234 },
  { label: 'Average Speed of Answer', input: '1,250', column: 'asa', expected: 1250 },
  { label: 'Service Level %', input: '0,080', column: 'sla_achieved', expected: 0.8 },
]

for (const source of ['quoted CSV', 'Excel paste'] as const) {
  test(`N1: ${source} preserves grouped numbers in the optional columns`, async ({ page }) => {
    await start(page)
    const before = await exportTables(page)
    const known = new Set(before.campaigns.map((campaign) => campaign.id))

    const lines = [
      ['Date', 'Volume', 'AHT', ...optionalNumbers.map((_, index) => `Extra ${index + 1}`)],
      ['2025-01-20', '13579', '240', ...optionalNumbers.map(({ input }) => input)],
      ['2025-01-21', '13579', '240', ...optionalNumbers.map(({ input }) => input.replaceAll(',', ''))],
    ]
    if (source === 'quoted CSV') {
      await uploadCsv(page, 'optional.csv', lines.map((line) => line.map((cell) => `"${cell}"`).join(',')).join('\n'))
    } else {
      await pasteRows(page, lines.map((line) => line.join('\t')).join('\n'))
    }

    for (const [index, { label }] of optionalNumbers.entries()) {
      await mapping(page, label).selectOption(`Extra ${index + 1}`)
    }
    await finishImport(page)

    const stored = await waitUntilStored(page)
    const fresh = stored.campaigns.filter((campaign) => !known.has(campaign.id))
    expect(fresh).toHaveLength(1)
    const rows = stored.history.filter((row) => row.campaign_id === fresh[0]!.id)

    expect(rows).toHaveLength(2)
    for (const row of rows) {
      for (const { column, expected } of optionalNumbers) {
        expect(row[column], column).toBeCloseTo(expected)
      }
    }
  })
}

// N2, N3 — invalid dates cannot determine date order

for (const invalid of ['99/01/2025', '13/13/2025', '31/02/2025']) {
  for (const suffix of ['', ' 09:00']) {
    test(`N2, N3: ${invalid}${suffix} cannot make the file day first`, async ({
      page,
    }) => {
      await start(page)

      const before = await exportTables(page)
      const known = new Set(before.campaigns.map((campaign) => campaign.id))

      await importRows(page, [
        'Date,Volume,AHT',
        `03/04/2025${suffix},731,240`,
        `${invalid}${suffix},999,240`,
        `05/06/2025${suffix},842,240`,
      ].join('\n'))

      const stored = await waitUntilStored(page)
      const fresh = stored.campaigns.filter((campaign) => !known.has(campaign.id))
      expect(fresh).toHaveLength(1)

      // Identify the two valid rows independently of the impossible row.
      const valid = historyOf(stored, fresh[0]!.id)
        .filter(([, volume]) => volume === 731 || volume === 842)

      expect(valid).toEqual([
        ['2025-03-04', 731, 240],
        ['2025-05-06', 842, 240],
      ])
    })
  }
}

// N3 — the written calendar date survives time-zone conversion.

for (const timezoneId of ['Pacific/Honolulu', 'Asia/Tokyo']) {
  test.describe(`N3: browser time zone ${timezoneId}`, () => {
    test.use({ timezoneId })

    test('ISO timestamps retain their written dates', async ({ page }) => {
      await expectImportedDates(page, [
        ['2025-01-20T09:00:00Z', '2025-01-20'],
        ['2025-01-21T23:30:00Z', '2025-01-21'],
        ['2025-01-22 09:30', '2025-01-22'],
      ])
    })

    test('a final day-first timestamp determines earlier dates', async ({
      page,
    }) => {
      await expectImportedDates(page, [
        ['03/04/2025 09:00', '2025-04-03'],
        ['05/06/2025 09:30', '2025-06-05'],
        ['20/01/2025 09:00', '2025-01-20'],
      ])
    })

    test('month-first timestamps accept a twelve-hour clock', async ({
      page,
    }) => {
      await expectImportedDates(page, [
        ['03/04/2025 9:00 AM', '2025-03-04'],
        ['01/20/2025 9:00 AM', '2025-01-20'],
        ['05/06/2025 9:30 PM', '2025-05-06'],
      ])
    })

    test('entirely ambiguous timestamps default to month first', async ({
      page,
    }) => {
      await expectImportedDates(page, [
        ['03/04/2025 09:00', '2025-03-04'],
        ['05/06/2025 09:30', '2025-05-06'],
      ])
    })

    test('one timestamp column supplies both date and interval start', async ({
      page,
    }) => {
      await start(page)
      await setCalculator(page, {
        volume: 999, aht: 333, interval: 60, hours: 12,
      })

      await uploadCsv(page, 'timestamps.csv', [
        'Date,Volume,AHT',
        ...['2025-01-20', '2025-01-21'].flatMap((date) => [
          `${date}T09:00:00Z,20,300`,
          `${date}T09:00:00Z,40,300`,
          `${date}T09:30:00Z,30,240`,
          `${date}T10:00:00Z,30,360`,
        ]),
      ].join('\n'))

      await mapping(page, 'Date').selectOption('Date')
      await mapping(page, 'Interval Start').selectOption('Date')

      await expectMappings(page, {
        Date: 'Date',
        'Interval Start': 'Date',
        'Call Volume': 'Volume',
        'Average Handle Time': 'AHT',
      })

      await finishImport(page)
      await page.getByRole('button', {
        name: 'Use average in calculator',
      }).click()

      // 120 per day, 30 per row, 40 per distinct interval.
      await expectCalculator(page, {
        volume: 40, aht: 300, interval: 30,
      })

      const stored = await waitUntilStored(page)
      const campaign = stored.campaigns.at(-1)!

      expect(historyOf(stored, campaign.id)).toEqual(
        ['2025-01-20', '2025-01-21'].flatMap((date) => [
          [date, 20, 300],
          [date, 40, 300],
          [date, 30, 240],
          [date, 30, 360],
        ]),
      )
    })
  })
}

// N7 — unsupported intervals use the daily conversion and explain why.

test('N7: ten-minute rows explain the unrecognised intervals and opening hours', async ({
  page,
}) => {
  await start(page)
  await setCalculator(page, {
    volume: 999, aht: 333, interval: 30, hours: 10,
  })

  await uploadCsv(page, 'ten-minute.csv', [
    'Date,Start Time,Volume,AHT',
    ...['2025-01-06', '2025-01-07'].flatMap((date) =>
      ['09:00', '09:10', '09:20', '09:30'].map(
        (time) => `${date},${time},100,240`,
      ),
    ),
  ].join('\n'))

  await expectMappings(page, { 'Interval Start': 'Start Time' })
  await finishImport(page)

  await page.getByRole('button', {
    name: 'Use average in calculator',
  }).click()

  await expectDailyExplanation(page, 10)

  // 400 contacts over 20 half-hour intervals.
  await expectCalculator(page, { volume: 20, aht: 240, interval: 30 })
})

// N8 — a positive daily average cannot round to zero.

test('N8: eight contacts per day pass on one contact per half hour', async ({
  page,
}) => {
  await start(page)
  await setCalculator(page, {
    volume: 999, aht: 333, interval: 30, hours: 12,
  })

  await uploadCsv(page, 'few-contacts.csv', dailyVolumes([8, 8]))
  await finishImport(page)
  await page.getByRole('button', {
    name: 'Use average in calculator',
  }).click()

  await expectCalculator(page, { volume: 1, aht: 240, interval: 30 })
})

test('N8: a forecast of eight contacts per day also passes on one', async ({
  page,
}) => {
  await start(page)
  await setCalculator(page, {
    volume: 999, aht: 333, interval: 30, hours: 12,
  })

  await uploadCsv(
    page,
    'few-contacts-forecast.csv',
    dailyVolumes(Array<number>(56).fill(8)),
  )
  await finishImport(page)
  await openForecast(page, 56)

  await page.getByRole('button', {
    name: 'Apply to Calculator',
  }).click()

  await expectCalculator(page, { volume: 1, aht: 240, interval: 30 })
})

// N9 — navigating within Historical must reopen the forecast itself.

test('N9: the guide reopens the forecast after switching to Trends & Patterns', async ({
  page,
}) => {
  await start(page)
  await importRows(page, dailyCsv)
  await buildForecast(page)

  const forecast = page.getByRole('heading', {
    name: 'Forecast you can trust',
  })
  const trends = page.getByRole('heading', { name: 'Volume History' })

  await page.getByRole('button', { name: 'Trends & Patterns' }).click()
  await expect(trends).toBeVisible()
  await expect(forecast).toBeHidden()

  await page.getByRole('button', { name: 'Open planning guide' }).click()
  const guide = page.getByRole('region', { name: 'Planning guide' })
  await expect(guide).toBeVisible()

  await guide.getByRole('button', { name: /forecast/i }).click()

  await expect(forecast).toBeVisible({ timeout: 15_000 })
  await expect(trends).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Apply to Calculator' }),
  ).toBeVisible()
})

// N10 — the guide must fit and scroll independently of the page.

test('N10: the guide fits a 640 by 320 viewport and its controls are reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 320 })
  await page.goto('./')

  const trigger = page.getByRole('button', { name: 'Open planning guide' })
  const guide = page.getByRole('region', { name: 'Planning guide' })

  await trigger.click()
  await expect(guide).toBeVisible()

  const expectGuideInsideViewport = async () => {
    await expect.poll(async () =>
      guide.evaluate((element) => {
        const rect = element.getBoundingClientRect()
        return (
          rect.height > 0 &&
          rect.width > 0 &&
          rect.top >= 0 &&
          rect.bottom <= window.innerHeight &&
          rect.left >= 0 &&
          rect.right <= window.innerWidth
        )
      }),
    ).toBe(true)
  }

  await expectGuideInsideViewport()

  const close = guide.getByRole('button', { name: /close/i })
  await expect(close).toBeInViewport({ ratio: 1 })
  await close.click()
  await expect(guide).toBeHidden()

  await trigger.click()
  await expect(guide).toBeVisible()
  await expectGuideInsideViewport()

  const last = guide.getByRole('button').last()
  await expect(last).toBeAttached()
  await expect(last).not.toHaveAccessibleName(/close/i)

  const pagePosition = await page.evaluate(() => window.scrollY)
  const panel = await guide.elementHandle()

  const scrolledInside = await last.evaluate((button, region) => {
    let parent = button.parentElement

    while (parent && region.contains(parent)) {
      const { overflowY } = getComputedStyle(parent)

      if (
        /^(auto|scroll)$/.test(overflowY) &&
        parent.scrollHeight > parent.clientHeight
      ) {
        parent.scrollTop = 0
        parent.scrollTop = parent.scrollHeight
        return parent.scrollTop > 0
      }

      parent = parent.parentElement
    }

    return false
  }, panel)

  expect(scrolledInside).toBe(true)
  await expect(last).toBeInViewport({ ratio: 1 })
  await expectGuideInsideViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(pagePosition)

  // Check actionability without navigating away.
  await last.click({ trial: true })
})

// N11 — durations must not be mistaken for interval boundaries.

for (const header of [
  'Average Handle Time',
  'Avg Handle Time (sec)',
  'Talk Time',
  'Avg Wait Time',
]) {
  test(`N11: "${header}" does not supply either interval boundary`, async ({
    page,
  }) => {
    await start(page)

    await uploadCsv(page, 'duration.csv', [
      `Date,Volume,${header}`,
      '2025-01-20,100,240',
      '2025-01-21,120,300',
    ].join('\n'))

    await expectMappings(page, {
      Date: 'Date',
      'Call Volume': 'Volume',
      'Interval Start': '',
      'Interval End': '',
    })

    if (header !== 'Avg Wait Time') {
      await expectMappings(page, { 'Average Handle Time': header })
    }
  })
}

for (const header of ['Time', 'Start Time', 'Interval', 'Timestamp']) {
  test(`N11: "${header}" still supplies Interval Start`, async ({
    page,
  }) => {
    await start(page)

    const times = header === 'Timestamp'
      ? ['2025-01-20T09:00:00Z', '2025-01-20T09:30:00Z']
      : ['09:00', '09:30']

    await uploadCsv(page, 'starts.csv', [
      `Date,Volume,AHT,${header}`,
      `2025-01-20,100,240,${times[0]}`,
      `2025-01-20,120,240,${times[1]}`,
    ].join('\n'))

    await expectMappings(page, {
      Date: 'Date',
      'Call Volume': 'Volume',
      'Average Handle Time': 'AHT',
      'Interval Start': header,
    })
  })
}

// ---------------------------------------------------------------------------
// P1, P2 — unreadable dates are excluded from imported history
// ---------------------------------------------------------------------------

const unreadableDateWarning = /without a readable date/i

async function expectOnlyImportedHistory(
  page: Page,
  before: Awaited<ReturnType<typeof exportTables>>,
  expected: Array<[string, number, number]>,
) {
  const stored = await waitUntilStored(page)
  const known = new Set(before.campaigns.map((campaign) => campaign.id))
  const fresh = stored.campaigns.filter((campaign) => !known.has(campaign.id))

  expect(fresh).toHaveLength(1)
  expect(historyOf(stored, fresh[0]!.id)).toEqual(expected)

  // An excluded row must not have been saved under another campaign either.
  expect(stored.history).toHaveLength(before.history.length + expected.length)
}

const unreadableRows = [
  'Total,9101,801',
  '31.12.2025,9102,802',
  '31/02/2025,9103,803',
  ',9104,804',
]

for (const [position, index] of [
  ['beginning', 0],
  ['middle', 1],
  ['end', 2],
] as const) {
  test(`P1, I2, N2: unreadable dates at the ${position} are omitted and cannot determine date order`, async ({
    page,
  }) => {
    await start(page)
    const before = await exportTables(page)

    const rows = [
      '03/04/2025,731,241',
      '05/06/2025,842,252',
    ]
    rows.splice(index, 0, ...unreadableRows)

    await uploadCsv(page, `unreadable-${position}.csv`, [
      'Date,Volume,AHT',
      ...rows,
    ].join('\n'))
    await finishImport(page)

    // Neither ambiguous date has valid evidence for day-first order.
    await expectOnlyImportedHistory(page, before, [
      ['2025-03-04', 731, 241],
      ['2025-05-06', 842, 252],
    ])
  })
}

test('P1, I1, I3, N3: interspersed unreadable dates leave valid day-first timestamps intact', async ({
  page,
}) => {
  await start(page)
  const before = await exportTables(page)

  await importRows(page, [
    'Date,Volume,AHT',
    'Total,9101,801',
    '03/04/2025 09:00,731,241',
    '31.12.2025,9102,802',
    '05/06/2025 09:30,842,252',
    ',9103,803',
    '13/04/2025 10:00,953,263',
    '31/02/2025 10:30,9104,804',
  ].join('\n'))

  // The final valid timestamp determines the earlier ambiguous dates.
  await expectOnlyImportedHistory(page, before, [
    ['2025-04-03', 731, 241],
    ['2025-04-13', 953, 263],
    ['2025-06-05', 842, 252],
  ])
})

test('P2: the warning counts excluded rows and gives an actual unreadable date', async ({
  page,
}) => {
  await start(page)

  await importRows(page, [
    'Date,Volume,AHT',
    '31.12.2025,9101,801',
    '2025-01-06,731,241',
    '31/02/2025,9102,802',
    '2025-01-07,842,252',
    '31.12.2025,9103,803',
  ].join('\n'))

  const warning = page.getByText(unreadableDateWarning).first()

  await expect(warning).toBeVisible({ timeout: 15_000 })
  // Three rows were excluded, although there are only two distinct bad dates.
  await expect(warning).toContainText(/\b3\b/)
  await expect(warning).toContainText(/31\.12\.2025|31\/02\/2025/)
})

test('P2: a single Total footer is identified in the warning', async ({
  page,
}) => {
  await start(page)

  await uploadCsv(page, 'one-footer.csv', [
    'Date,Volume,AHT',
    '2025-01-06,731,241',
    '2025-01-07,842,252',
    'Total,1573,246',
  ].join('\n'))
  await finishImport(page)

  const warning = page.getByText(unreadableDateWarning).first()

  await expect(warning).toBeVisible({ timeout: 15_000 })
  await expect(warning).toContainText(/\b1\b/)
  await expect(warning).toContainText(/\bTotal\b/)
})

test('P2: an empty date cell contributes to the excluded row count', async ({
  page,
}) => {
  await start(page)

  await importRows(page, [
    'Date,Volume,AHT',
    '2025-01-06,731,241',
    '31.12.2025,9101,801',
    ',9102,802',
    '2025-01-07,842,252',
  ].join('\n'))

  const warning = page.getByText(unreadableDateWarning).first()

  await expect(warning).toBeVisible({ timeout: 15_000 })
  await expect(warning).toContainText(/\b2\b/)
})

test('P2: an import with only readable dates has no exclusion warning', async ({
  page,
}) => {
  await start(page)
  await importRows(page, variedDaily)

  // finishImport has already observed the completed import.
  await expect(page.getByText(unreadableDateWarning)).toHaveCount(0)
})

// ---------------------------------------------------------------------------
// P3 — summary figures and calculator averages
// ---------------------------------------------------------------------------

async function expectImportFigure(
  page: Page,
  label: RegExp,
  value: RegExp,
) {
  // Accept either label followed by value or value followed by label.
  // Require the two to be adjacent in the visible import summary.
  const figure = new RegExp(
    `(?:${label.source}\\s*:?\\s*${value.source}|` +
    `${value.source}\\s*${label.source})`,
    'i',
  )

  await expect.poll(
    async () => {
      const text = await page.locator('body').innerText()
      const summary = text.split(/Data Saved to Database!/i)[1] ?? ''
      return summary.replace(/\s+/g, ' ').trim()
    },
    { timeout: 15_000, message: `Import summary should show ${label} and ${value}` },
  ).toMatch(figure)
}

const mixedDailyWithFooter = [
  'Date,Volume,AHT',
  '2025-01-06,220,230',
  '31.12.2025,9101,801',
  '2025-01-07,220,250',
  '2025-01-08,220,270',
  'Total,660,900',
].join('\n')

test('P3: the success summary counts only saved rows, their volume and their handling time', async ({
  page,
}) => {
  await start(page)
  await uploadCsv(page, 'mixed-summary.csv', mixedDailyWithFooter)
  await finishImport(page)

  // Three valid rows with equal volumes make both the ordinary and
  // volume-weighted mean handling time exactly 250 seconds.
  await expectImportFigure(
    page,
    /\b(?:(?:total|saved|imported)\s+)?(?:rows|records)(?:\s+(?:saved|imported))?\b/,
    /\b3\b/,
  )
  await expectImportFigure(
    page,
    /\btotal\s+(?:call\s+)?(?:volume|calls|contacts)\b/,
    /\b660\b/,
  )
  await expectImportFigure(
    page,
    /\b(?:avg\.?|average)\s+(?:aht|handl(?:e|ing)\s+time)\b(?:\s*\((?:s|sec|seconds)\))?/,
    /\b250(?:\.0+)?(?:\s*(?:s|sec|seconds))?\b/,
  )
})

test('P3, D1: Use average in calculator excludes unreadable rows from volume and handling time', async ({
  page,
}) => {
  await start(page)
  await setCalculator(page, {
    volume: 999, aht: 333, interval: 30, hours: 10,
  })

  await uploadCsv(page, 'mixed-average.csv', mixedDailyWithFooter)
  await finishImport(page)

  await page.getByRole('button', {
    name: 'Use average in calculator',
  }).click()

  await expectDailyExplanation(page, 10)

  // 660 contacts over three days, with 20 half-hour intervals per day.
  // (230 + 250 + 270) / 3 = 250 seconds.
  await expectCalculator(page, {
    volume: 11, aht: 250, interval: 30,
  })
})

// ---------------------------------------------------------------------------
// P4 — a file without a single readable date
// ---------------------------------------------------------------------------

const noReadableDates =
  /(?:\b(?:no|none|zero|0)\b.{0,100}\b(?:readable|valid|recognisable|recognizable)\s+dates?\b|\b(?:no|none|zero|0)\b.{0,100}\bdates?\b.{0,60}\b(?:read|parsed|recognised|recognized)\b|\b(?:could not|couldn't|cannot|can't|unable to)\s+(?:read|parse|recognise|recognize)\b.{0,60}\bdates?\b)/i

test('P4: an entirely unreadable first import reports the problem and creates no campaign or history', async ({
  page,
}) => {
  await start(page)
  const before = await exportTables(page)

  await uploadCsv(page, 'no-readable-dates.csv', [
    'Date,Volume,AHT',
    ...unreadableRows,
  ].join('\n'))

  // Establish that the file reached import with all required columns mapped.
  await expectMappings(page, {
    Date: 'Date',
    'Call Volume': 'Volume',
    'Average Handle Time': 'AHT',
  })

  // finishImport deliberately expects success, so do not use it here.
  await page.getByRole('button', { name: /^Import Data$/i }).click()

  // Wait for the refusal before making negative assertions.
  await expect(
    page.getByText(noReadableDates).first(),
  ).toBeVisible({ timeout: 30_000 })

  await expect(
    page.getByRole('heading', { name: 'Data Saved to Database!' }),
  ).toHaveCount(0)

  const after = await exportTables(page)
  expect(after.history).toEqual(before.history)
  expect(after.campaigns).toEqual(before.campaigns)
  expect(after.clients).toEqual(before.clients)

  // Check the state loaded from browser storage as well.
  await page.reload()
  await openPlanner(page)

  const reloaded = await exportTables(page)
  expect(reloaded.history).toEqual(before.history)
  expect(reloaded.campaigns).toEqual(before.campaigns)
})

// ---------------------------------------------------------------------------
// P5 — a report footer cannot change or prevent an All Time forecast
// ---------------------------------------------------------------------------

async function forecastOfSixtyDays(page: Page, csv: string) {
  await start(page)
  await setCalculator(page, {
    volume: 999, aht: 333, interval: 30, hours: 12,
  })

  await uploadCsv(page, 'sixty-days.csv', csv)
  await finishImport(page)

  // openForecast selects All Time and waits for exactly 60 records.
  await openForecast(page, 60)

  await expect(
    page.getByRole('combobox', { name: 'Analysis Range' })
      .locator('option:checked'),
  ).toHaveText('All Time')

  const apply = page.getByRole('button', { name: 'Apply to Calculator' })
  await expect(apply).toBeVisible({ timeout: 30_000 })
  await expect(apply).toBeEnabled({ timeout: 30_000 })

  // Compare the visible forecast figures as well as the value eventually
  // applied to the calculator. A heading alone is not a forecast.
  const visibleForecastFigures = async () => {
    const text = await page.locator('main').innerText()
    const forecast = text.split(/Forecast you can trust/i)[1] ?? ''

    return forecast.match(/[-+]?\d[\d,]*(?:\.\d+)?%?/g) ?? []
  }

  await expect.poll(visibleForecastFigures, {
    timeout: 30_000,
    message: 'The forecast should display numerical results',
  }).not.toEqual([])

  const figures = await visibleForecastFigures()

  await apply.click()
  await expectDailyExplanation(page, 12)

  // Reuse the established D4 bounds for 1,700 daily contacts.
  await expectCalculator(page, {
    volume: [68, 74], aht: 240, interval: 30,
  })

  return {
    figures,
    volume: await page.locator('#volume').inputValue(),
    aht: await page.locator('#aht').inputValue(),
    interval: await page.locator('#intervalMinutes').inputValue(),
  }
}

test('P5: 60 historical days produce the same All Time forecast with and without a Total footer', async ({
  page, browser, baseURL,
}) => {
  // Two independent imports and forecasts can each take a full test timeout.
  test.setTimeout(180_000)

  const volumes = Array<number>(60).fill(1700)
  const clean = dailyVolumes(volumes)
  const sum = volumes.reduce((total, volume) => total + volume, 0)
  const withFooter = `${clean}\nTotal,${sum},240`

  expect(rowCount(clean)).toBe(60)
  expect(rowCount(withFooter)).toBe(61)
  expect(sum).toBe(102000)

  // Independent browser storage prevents duplicate detection or an earlier
  // campaign from supplying the forecast in the second run.
  const otherContext = await browser.newContext({ baseURL })

  try {
    const otherPage = await otherContext.newPage()

    const reference = await forecastOfSixtyDays(page, clean)
    const actual = await forecastOfSixtyDays(otherPage, withFooter)

    expect(actual).toEqual(reference)
  } finally {
    await otherContext.close()
  }
})

// Q1 — Apply to Calculator uses only the history after a long gap.

for (const { history, minutes, records } of [
  { history: 'round-the-clock half-hour rows', minutes: 30, records: 1568 },
  { history: 'daily totals without start times', minutes: 0, records: 252 },
  { history: 'round-the-clock hourly rows', minutes: 60, records: 896 },
]) {
  test(`Q1: Apply to Calculator ignores ${history} before a long gap`, async ({
    page,
  }) => {
    test.slow()

    // January 2024, followed by 338 missing days.
    const earlier = januaryDates().flatMap((date) => {
      if (minutes === 0) return [`${date},,2400,600`]

      return Array.from({ length: 1440 / minutes }, (_, index) => {
        const time = new Date(index * minutes * 60_000)
          .toISOString()
          .slice(11, 16)
        const volume = minutes === 30 ? 50 : 100

        return `${date},${time},${volume},600`
      })
    })

    // Reuse the 56-day, 224-row history already covered by D4.
    const [header, ...recent] = steadyIntervals.split('\n')
    const csv = [header, ...earlier, ...recent].join('\n')

    expect(recent).toHaveLength(224)
    expect(rowCount(csv)).toBe(records)

    await start(page)
    await setCalculator(page, {
      volume: 999, aht: 333, interval: 60, hours: 12,
    })

    await uploadCsv(page, 'forecast-gap.csv', csv)
    await expectMappings(page, {
      Date: 'Date',
      'Interval Start': 'Start Time',
      'Call Volume': 'Volume',
      'Average Handle Time': 'AHT',
    })
    await finishImport(page)

    // All Time must include both periods before the forecast selects its days.
    await openForecast(page, records)

    const explanation = page.getByText(/\bgap\b/i).filter({
      hasText: /\b(?:after|since|following)\b|\b56\s+days\b|\b(?:excluded|ignored|discarded)\b/i,
    })
    await expect.soft(
      explanation,
      'The forecast explains that it uses only history after the gap',
    ).toBeVisible({ timeout: 30_000 })

    await page.getByRole('button', { name: 'Apply to Calculator' }).click()

    await expect(page.getByText(/^Applied/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(unrecognisedIntervals)).toHaveCount(0)
    await expectCalculator(page, {
      volume: [86, 94],
      aht: 240,
      interval: 30,
    })
  })
}
