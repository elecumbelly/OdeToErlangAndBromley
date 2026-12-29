import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { createServer, type Server } from 'node:http'
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import initSqlJs from 'sql.js'

const base = '/OdeToErlangAndBromley/'
const dist = fileURLToPath(new URL('../dist/', import.meta.url))

const clientName = 'Update test client 81473'
const campaignName = 'Update test campaign 81473'

const sql = initSqlJs()

function gate() {
  let open!: () => void

  const promise = new Promise<void>((resolve) => {
    open = resolve
  })

  return { promise, open }
}

async function filesUnder(root: string): Promise<string[]> {
  const result: string[] = []

  async function visit(directory: string) {
    for (const entry of await readdir(directory, {
      withFileTypes: true,
    })) {
      const path = join(directory, entry.name)

      if (entry.isDirectory()) {
        await visit(path)
      } else if (entry.isFile()) {
        result.push(relative(root, path).replaceAll('\\', '/'))
      }
    }
  }

  await visit(root)
  return result
}

async function createSecondRelease(root: string) {
  await cp(dist, root, { recursive: true })

  const files = await filesUnder(root)

  const scripts = files.filter((file) =>
    file.startsWith('assets/') && file.endsWith('.js'),
  )

  if (scripts.length < 2) {
    throw new Error(
      'The production build does not contain multiple JavaScript assets',
    )
  }

  const replacements = new Map<string, string>()

  for (const file of scripts) {
    const oldName = basename(file)
    replacements.set(oldName, `release-b-${oldName}`)
  }

  for (const file of files) {
    if (!/\.(?:html|js|mjs|css|json|webmanifest)$/i.test(file)) {
      continue
    }

    const path = join(root, file)
    let text = await readFile(path, 'utf8')

    // Rewrite imports, preload references, entry scripts and matching
    // worker precache URLs using the same filename mapping.
    for (const [oldName, newName] of replacements) {
      text = text.replaceAll(oldName, newName)
    }

    if (file === 'index.html') {
      text = text.replace(
        /<head(?:\s[^>]*)?>/i,
        (head) => `${head}<meta name="test-release" content="B">`,
      )
    }

    if (file === 'sw.js') {
      // Workbox uses revisions for unchanged URLs such as index.html.
      // Give the synthetic release distinct revisions as a real build
      // would. Hashed asset entries with null revisions have new URLs.
      text = text.replace(
        /(\brevision["']?\s*:\s*["'])([^"']+)(["'])/g,
        (_match, prefix: string, revision: string, suffix: string) =>
          `${prefix}release-b-${revision}${suffix}`,
      )
    }

    if (scripts.includes(file)) {
      // A browser-visible marker confirms execution of B's JavaScript,
      // independently of the HTML marker.
      text += `
;if (typeof document !== 'undefined') {
  document.documentElement.dataset.testRelease = 'B';
}
`
    }

    await writeFile(path, text)
  }

  for (const file of scripts) {
    const newName = replacements.get(basename(file))!

    await rename(
      join(root, file),
      join(root, file.slice(0, file.lastIndexOf('/') + 1), newName),
    )
  }

  return scripts
}

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

async function startServer(secondRoot: string) {
  const firstFiles = new Set(await filesUnder(dist))
  const secondFiles = new Set(await filesUnder(secondRoot))

  let published = false
  let workerPath = `${base}sw.js`

  const workerAllowed = gate()
  const missing: string[] = []

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const pathname = decodeURIComponent(url.pathname)

      response.setHeader('Cache-Control', 'no-store')

      // A same-origin page outside the application's worker scope
      // can observe worker lifecycle while all app pages are closed.
      if (pathname === '/__observer.html') {
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
        })
        response.end('<!doctype html><title>Update observer</title>')
        return
      }

      if (!pathname.startsWith(base)) {
        response.writeHead(404)
        response.end('Not found')
        return
      }

      const file = pathname.slice(base.length) || 'index.html'
      const useSecond = published
      const root = useSecond ? secondRoot : dist
      const files = useSecond ? secondFiles : firstFiles

      if (!files.has(file)) {
        if (useSecond) {
          missing.push(pathname)
        }

        response.writeHead(404)
        response.end('Not found')
        return
      }

      if (useSecond && pathname === workerPath) {
        await workerAllowed.promise
      }

      const body = await readFile(join(root, file))

      response.writeHead(200, {
        'Content-Type':
          mimeTypes[extname(file)] ?? 'application/octet-stream',
      })

      response.end(body)
    })().catch((error: unknown) => {
      if (!response.headersSent) {
        response.writeHead(500)
      }

      response.end(String(error))
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Could not obtain an ephemeral HTTP port')
  }

  const origin = `http://127.0.0.1:${address.port}`

  return {
    server,
    origin,
    url: `${origin}${base}`,
    missing,

    publish(scriptURL: string) {
      workerPath = new URL(scriptURL).pathname
      published = true
    },

    allowWorker: workerAllowed.open,
  }
}

async function closeServer(server: Server) {
  const closed = new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })

  server.closeAllConnections()
  await closed
}

async function ready(page: Page) {
  await expect(
    page.getByRole('button', { name: 'Open advanced planner' }),
  ).toBeVisible({ timeout: 15_000 })

  await expect(
    page.getByText('INITIALIZING DATABASE...', { exact: true }),
  ).toBeHidden({ timeout: 15_000 })

  await expect(page.getByText(/DB ERROR:/)).toHaveCount(0)
}

async function planner(page: Page) {
  const hubs = page.getByRole('navigation', {
    name: 'Hub navigation',
  })

  if (!(await hubs.isVisible())) {
    await ready(page)
    await page.getByRole('button', {
      name: 'Open advanced planner',
    }).click()
  }

  await expect(hubs).toBeVisible()
}

async function hub(page: Page, name: RegExp) {
  await page.getByRole('navigation', {
    name: 'Hub navigation',
  }).getByRole('button', { name }).click()
}

async function exportBytes(page: Page) {
  await planner(page)
  await hub(page, /Data/i)
  await page.getByRole('tab', { name: /Export$/i }).click()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export DB/i }).click(),
  ])

  expect(await download.failure()).toBeNull()

  return new Uint8Array(await readFile(await download.path()))
}

async function makeDatabase(template: Uint8Array) {
  const SQL = await sql
  const db = new SQL.Database(template)

  try {
    db.run(
      'INSERT INTO Clients (client_name) VALUES (?)',
      [clientName],
    )

    db.run(`
      INSERT INTO Campaigns (
        campaign_name, client_id, channel_type, start_date
      )
      SELECT ?, id, 'Voice', '2025-05-09'
      FROM Clients WHERE client_name = ?
    `, [campaignName, clientName])

    db.run(`
      INSERT INTO HistoricalData (
        campaign_id, date, volume, aht
      )
      SELECT id, '2025-05-09', 81473, 291
      FROM Campaigns WHERE campaign_name = ?
    `, [campaignName])

    return db.export()
  } finally {
    db.close()
  }
}

async function readFixture(bytes: Uint8Array) {
  const SQL = await sql
  const db = new SQL.Database(bytes)

  try {
    const statement = db.prepare(`
      SELECT
        c.id, c.client_name,
        p.id, p.campaign_name,
        h.id, h.date, h.volume, h.aht
      FROM Clients c
      JOIN Campaigns p ON p.client_id = c.id
      JOIN HistoricalData h ON h.campaign_id = p.id
      WHERE p.campaign_name = ?
      ORDER BY h.id
    `)

    try {
      statement.bind([campaignName])
      const rows = []

      while (statement.step()) {
        rows.push(statement.get())
      }

      return rows
    } finally {
      statement.free()
    }
  } finally {
    db.close()
  }
}

async function storage(
  observer: Page,
  write?: Uint8Array,
): Promise<Uint8Array> {
  const values = await observer.evaluate(async (replacement) => {
    return await new Promise<number[]>((resolve, reject) => {
      const request = indexedDB.open('odetoerlangandbromley')

      request.onerror = () => reject(request.error)

      request.onsuccess = () => {
        const db = request.result

        if (!db.objectStoreNames.contains('database')) {
          db.close()
          reject(new Error('Application database store is missing'))
          return
        }

        const tx = db.transaction(
          'database',
          replacement === null ? 'readonly' : 'readwrite',
        )

        const store = tx.objectStore('database')

        if (replacement !== null) {
          store.put(Uint8Array.from(replacement), 'sqlite_binary')
        }

        const read = store.get('sqlite_binary')
        let result: number[] | undefined

        read.onsuccess = () => {
          if (read.result instanceof Uint8Array) {
            result = Array.from(read.result)
          }
        }

        tx.oncomplete = () => {
          db.close()

          if (result === undefined) {
            reject(new Error('Stored SQLite database is missing'))
          } else {
            resolve(result)
          }
        }

        tx.onabort = () => {
          db.close()
          reject(tx.error ?? new Error('Database transaction aborted'))
        }
      }
    })
  }, write === undefined ? null : Array.from(write))

  return Uint8Array.from(values)
}

function watchImportErrors(context: BrowserContext) {
  const errors: string[] = []
  const pattern =
    /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i

  context.on('page', (page) => {
    page.on('pageerror', (error) => {
      if (pattern.test(error.message)) {
        errors.push(error.message)
      }
    })

    page.on('console', (message) => {
      if (message.type() === 'error' && pattern.test(message.text())) {
        errors.push(message.text())
      }
    })
  })

  return errors
}

async function exercisePanels(page: Page) {
  await planner(page)

  await hub(page, /Analytics/i)

  await page.getByRole('tab', { name: /What-If$/i }).click()

  await expect(
    page.getByRole('heading', { name: 'What-If Scenarios' }),
  ).toBeVisible({ timeout: 10_000 })

  await page.getByRole('tab', { name: /Historical$/i }).click()

  await expect(
    page.getByRole('heading', { name: 'Historical Analysis' }),
  ).toBeVisible({ timeout: 10_000 })

  const campaign = page.getByRole('combobox', {
    name: 'Active Campaign',
  })

  await campaign.selectOption({ label: campaignName })

  await page.getByRole('combobox', {
    name: 'Analysis Range',
  }).selectOption({ label: 'All Time' })

  await expect(
    page.getByText(/Analyzing 1 records from/),
  ).toBeVisible()

  await hub(page, /Data/i)
  await page.getByRole('tab', { name: /Import$/i }).click()

  await expect(
    page.getByRole('button', { name: 'Load Example Data' }),
  ).toBeVisible()

  await page.getByRole('tab', { name: /Export$/i }).click()

  await expect(
    page.getByRole('button', { name: /Export DB/i }),
  ).toBeVisible()
}

async function expectReleaseB(page: Page) {
  await expect(
    page.locator('meta[name="test-release"]'),
  ).toHaveAttribute('content', 'B')

  await expect(page.locator('html')).toHaveAttribute(
    'data-test-release',
    'B',
  )
}

test('R3: cached page remains usable across publication and receives the new release after closure', async ({
  context,
  browser,
}) => {
  test.setTimeout(90_000)

  if (
    !existsSync(join(dist, 'index.html')) ||
    !existsSync(join(dist, 'sw.js'))
  ) {
    throw new Error(
      `Production build missing at ${dist}. Run pnpm run build first.`,
    )
  }

  const temporary = await mkdtemp(join(tmpdir(), 'ode-update-'))
  const secondRoot = join(temporary, 'release-b')

  let site: Awaited<ReturnType<typeof startServer>> | undefined

  try {
    const renamed = await createSecondRelease(secondRoot)
    site = await startServer(secondRoot)

    const running = site
    const errors = watchImportErrors(context)

    const observer = await context.newPage()
    await observer.goto(`${running.origin}/__observer.html`)

    const warm = await context.newPage()
    await warm.goto(running.url)
    await ready(warm)

    const scriptURL = await warm.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready

      if (!registration.active) {
        throw new Error('Release A did not activate its service worker')
      }

      return registration.active.scriptURL
    })

    // A first visit need not be controlled immediately.
    await warm.reload()
    await ready(warm)

    await warm.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    )

    expect(await warm.locator(
      'meta[name="test-release"]',
    ).count()).toBe(0)

    const template = await exportBytes(warm)
    const seeded = await makeDatabase(template)
    const expected = await readFixture(seeded)

    expect(expected).toEqual([
      [
        expect.any(Number),
        clientName,
        expect.any(Number),
        campaignName,
        expect.any(Number),
        '2025-05-09',
        81473,
        291,
      ],
    ])

    const originalWorker = await observer.evaluateHandle(
      async (appURL) => {
        const registration =
          await navigator.serviceWorker.getRegistration(appURL)

        if (!registration?.active) {
          throw new Error('Release A worker is unavailable')
        }

        return registration.active
      },
      running.url,
    )

    // There are now no open application pages. The observer is
    // outside the service worker's scope.
    await warm.close()

    expect(
      await readFixture(await storage(observer, seeded)),
    ).toEqual(expected)

    running.publish(scriptURL)

    // Verify actual replacement rather than leaving old chunks
    // available as an accidental fallback.
    const oldAsset = renamed[0]!
    const oldResponse = await context.request.get(
      `${running.url}${oldAsset}`,
    )
    expect(oldResponse.status()).toBe(404)

    const newResponse = await context.request.get(
      `${running.url}${oldAsset.replace(
        basename(oldAsset),
        `release-b-${basename(oldAsset)}`,
      )}`,
    )
    expect(newResponse.status()).toBe(200)

    const returning = await context.newPage()

    let returningLoads = 0
    returning.on('load', () => {
      returningLoads++
    })

    const navigation = await returning.goto(running.url, {
      waitUntil: 'domcontentloaded',
    })

    expect(navigation).not.toBeNull()
    expect(navigation!.fromServiceWorker()).toBe(true)

    await ready(returning)
    await returning.waitForLoadState('load')

    expect(
      returningLoads,
      'R3: the returning page must have loaded exactly once',
    ).toBe(1)

    // The new worker is still held at the server. The old cached
    // document has therefore genuinely opened after publication.
    expect(await returning.locator(
      'meta[name="test-release"]',
    ).count()).toBe(0)

    running.allowWorker()

    // Explicitly request the update check so the test does not
    // depend on Chromium's periodic-update scheduling.
    await observer.evaluate(async (appURL) => {
      const registration =
        await navigator.serviceWorker.getRegistration(appURL)

      if (!registration) {
        throw new Error('Application registration disappeared')
      }

      await registration.update()
    }, running.url)

    // Accept both a waiting worker and an already activated one.
    await observer.waitForFunction(
      async ({ appURL, oldWorker }) => {
        const registration =
          await navigator.serviceWorker.getRegistration(appURL)

        if (!registration) return false

        const waiting = registration.waiting
        const active = registration.active

        return (
          (!!waiting &&
            waiting !== oldWorker &&
            waiting.state === 'installed') ||
          (!!active &&
            active !== oldWorker &&
            active.state === 'activated')
        )
      },
      { appURL: running.url, oldWorker: originalWorker },
      { timeout: 20_000 },
    )

    // A clean profile must be capable of loading the manufactured
    // release. This distinguishes a broken fixture from an upgrade bug.
    const clean = await browser.newContext({
      serviceWorkers: 'allow',
    })

    try {
      const fresh = await clean.newPage()
      await fresh.goto(running.url)
      await ready(fresh)
      await expectReleaseB(fresh)

      await planner(fresh)
      await hub(fresh, /Analytics/i)
      await fresh.getByRole('tab', { name: /What-If$/i }).click()

      await expect(
        fresh.getByRole('heading', { name: 'What-If Scenarios' }),
      ).toBeVisible()

      await hub(fresh, /Data/i)
      await fresh.getByRole('tab', { name: /Import$/i }).click()

      await expect(
        fresh.getByRole('button', { name: 'Load Example Data' }),
      ).toBeVisible()
    } finally {
      await clean.close()
    }

    // Neither Analytics panel has previously been opened in the
    // returning document.
    await exercisePanels(returning)

    expect(
      errors,
      `Dynamic import errors. Server 404s: ${running.missing.join(', ')}`,
    ).toEqual([])

    expect(
      await readFixture(await storage(observer)),
    ).toEqual(expected)

    expect(
      await readFixture(await exportBytes(returning)),
    ).toEqual(expected)

    expect(
      returningLoads,
      'R3: the returning page must remain usable without reloading',
    ).toBe(1)

    await expect(
      returning.locator('meta[name="test-release"]'),
    ).toHaveCount(0)

    await returning.close()

    expect(
      returningLoads,
      'R3: the returning page must not reload before closure',
    ).toBe(1)

    // Only the out-of-scope observer remains in this browser context.
    // A worker that waited for client closure must now be able to activate.
    await observer.waitForFunction(
      async ({ appURL, oldWorker }) => {
        const registration =
          await navigator.serviceWorker.getRegistration(appURL)

        const active = registration?.active

        return (
          !!active &&
          active !== oldWorker &&
          active.state === 'activated'
        )
      },
      { appURL: running.url, oldWorker: originalWorker },
      { timeout: 20_000 },
    )

    await originalWorker.dispose()

    expect(
      await readFixture(await storage(observer)),
    ).toEqual(expected)

    await observer.close()

    const reopened = await context.newPage()
    await reopened.goto(running.url)
    await ready(reopened)

    await expectReleaseB(reopened)
    await exercisePanels(reopened)

    expect(
      await readFixture(await exportBytes(reopened)),
    ).toEqual(expected)

    expect(
      await readFixture(await storage(reopened)),
    ).toEqual(expected)

    expect(errors).toEqual([])
  } finally {
    if (site) {
      site.allowWorker()
      await closeServer(site.server)
    }

    await rm(temporary, { recursive: true, force: true })
  }
})

for (const condition of ['offline', 'after publication'] as const) {
  test(`K1: unopened planner screens work ${condition} on the first visit without reloading`, async ({
    context,
  }) => {
    test.setTimeout(90_000)

    if (
      !existsSync(join(dist, 'index.html')) ||
      !existsSync(join(dist, 'sw.js'))
    ) {
      throw new Error(
        `Production build missing at ${dist}. Run pnpm run build first.`,
      )
    }

    const temporary = await mkdtemp(join(tmpdir(), 'ode-first-visit-'))
    const secondRoot = join(temporary, 'release-b')

    let site: Awaited<ReturnType<typeof startServer>> | undefined

    try {
      const renamed = await createSecondRelease(secondRoot)
      site = await startServer(secondRoot)

      const running = site
      const errors = watchImportErrors(context)
      const page = await context.newPage()

      let loads = 0
      page.on('load', () => {
        loads++
      })

      const navigation = await page.goto(running.url)

      expect(navigation).not.toBeNull()
      expect(navigation!.fromServiceWorker()).toBe(false)

      await ready(page)

      // Wait for installation and activation to finish, independently
      // of whether this first document has acquired a controller.
      await expect.poll(
        () => page.evaluate(async () => {
          const registration =
            await navigator.serviceWorker.getRegistration()

          return registration?.active?.state
        }),
        {
          timeout: 20_000,
          message: 'Release A service worker did not finish activation',
        },
      ).toBe('activated')

      const scriptURL = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready

        if (!registration.active) {
          throw new Error('Release A has no active service worker')
        }

        return registration.active.scriptURL
      })

      expect(loads, 'The first visit must not reload').toBe(1)

      const expectedMissing: string[] = []

      if (condition === 'offline') {
        await context.setOffline(true)
      } else {
        running.publish(scriptURL)

        // Probe the server directly, outside the browser's worker.
        const oldAsset = renamed[0]!
        const oldURL = `${running.url}${oldAsset}`
        const oldResponse = await context.request.get(oldURL)

        expect(oldResponse.status()).toBe(404)
        expectedMissing.push(new URL(oldURL).pathname)

        const newAsset = oldAsset.replace(
          basename(oldAsset),
          `release-b-${basename(oldAsset)}`,
        )

        const newResponse = await context.request.get(
          `${running.url}${newAsset}`,
        )

        expect(newResponse.status()).toBe(200)
      }

      // No planner screen has been opened before the network change.
      // Check the actual screens even if the controller is missing.
      try {
        await planner(page)

        await hub(page, /Analytics/i)

        await page.getByRole('tab', { name: /What-If$/i }).click()

        await expect(
          page.getByRole('heading', { name: 'What-If Scenarios' }),
        ).toBeVisible({ timeout: 10_000 })

        await page.getByRole('tab', { name: /Historical$/i }).click()

        await expect(
          page.getByRole('heading', { name: 'Historical Analysis' }),
        ).toBeVisible({ timeout: 10_000 })

        await hub(page, /Data/i)

        await page.getByRole('tab', { name: /Import$/i }).click()

        await expect(
          page.getByRole('button', { name: 'Load Example Data' }),
        ).toBeVisible({ timeout: 10_000 })

        await page.getByRole('tab', { name: /Export$/i }).click()

        await expect(
          page.getByRole('button', { name: /Export DB/i }),
        ).toBeVisible({ timeout: 10_000 })
      } finally {
        expect.soft(
          await page.evaluate(
            () => navigator.serviceWorker.controller?.scriptURL ?? null,
          ),
          'K1: the worker activated but did not control the first page',
        ).toBe(scriptURL)

        expect.soft(
          loads,
          'K1: the first page must remain usable without a reload',
        ).toBe(1)

        expect.soft(
          errors,
          `K1: dynamic import failures ${condition}`,
        ).toEqual([])

        expect.soft(
          running.missing,
          'K1: the browser requested missing release A files',
        ).toEqual(expectedMissing)
      }

      await expect(page.getByText(/DB ERROR:/)).toHaveCount(0)
    } finally {
      if (site) {
        site.allowWorker()
        await closeServer(site.server)
      }

      await rm(temporary, { recursive: true, force: true })
    }
  })
}
