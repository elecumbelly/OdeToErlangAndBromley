import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import initSqlJs from 'sql.js'

export const sql = initSqlJs()

async function ready(page: Page) {
  await expect(
    page.getByRole('button', { name: 'Open advanced planner' }),
  ).toBeVisible()

  await expect(
    page.getByText('INITIALIZING DATABASE...', { exact: true }),
  ).toBeHidden({ timeout: 15_000 })

  await expect(page.getByText(/DB ERROR:/)).toHaveCount(0)
}

export async function openPlanner(page: Page) {
  await ready(page)
  await page.getByRole('button', {
    name: 'Open advanced planner',
  }).click()

  await expect(
    page.getByRole('navigation', { name: 'Hub navigation' }),
  ).toBeVisible()

  // Only the planner shows this. Until it is gone, loading replaces typed values.
  await expect(
    page.getByText('INITIALIZING DATABASE...', { exact: true }),
  ).toBeHidden({ timeout: 15_000 })
}

export async function dataTab(page: Page, tab: 'Import' | 'Export') {
  await page
    .getByRole('navigation', { name: 'Hub navigation' })
    .getByRole('button', { name: /Data/i })
    .click()

  await page.getByRole('tab', {
    name: new RegExp(`${tab}$`, 'i'),
  }).click()
}

export async function exportBytes(page: Page): Promise<Uint8Array> {
  await dataTab(page, 'Export')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export DB/i }).click(),
  ])

  expect(await download.failure()).toBeNull()
  expect(download.suggestedFilename()).toMatch(/\.sqlite$/i)

  return new Uint8Array(await readFile(await download.path()))
}

export async function storedBytes(page: Page): Promise<Uint8Array | null> {
  const result = await page.evaluate(async () => {
    return await new Promise<number[] | null>((resolve, reject) => {
      const request = indexedDB.open('odetoerlangandbromley')

      request.onerror = () => reject(request.error)

      request.onsuccess = () => {
        const db = request.result

        if (!db.objectStoreNames.contains('database')) {
          db.close()
          resolve(null)
          return
        }

        const transaction = db.transaction('database', 'readonly')
        const read = transaction.objectStore('database').get('sqlite_binary')

        let bytes: number[] | null = null

        read.onsuccess = () => {
          if (read.result !== undefined) {
            if (!(read.result instanceof Uint8Array)) {
              transaction.abort()
              reject(new Error('Stored database is not a Uint8Array'))
              return
            }

            bytes = Array.from(read.result)
          }
        }

        transaction.oncomplete = () => {
          db.close()
          resolve(bytes)
        }

        transaction.onabort = () => {
          db.close()
          reject(transaction.error ?? new Error('IndexedDB read aborted'))
        }
      }
    })
  })

  return result === null ? null : Uint8Array.from(result)
}

export async function putStoredBytes(page: Page, bytes: Uint8Array) {
  await page.evaluate(async (values) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('odetoerlangandbromley')

      request.onerror = () => reject(request.error)

      request.onsuccess = () => {
        const db = request.result

        if (!db.objectStoreNames.contains('database')) {
          db.close()
          reject(new Error('The app has not created its database store'))
          return
        }

        const transaction = db.transaction('database', 'readwrite')

        transaction.objectStore('database').put(
          Uint8Array.from(values),
          'sqlite_binary',
        )

        transaction.oncomplete = () => {
          db.close()
          resolve()
        }

        transaction.onabort = () => {
          db.close()
          reject(transaction.error ?? new Error('IndexedDB write aborted'))
        }
      }
    })
  }, Array.from(bytes))
}
