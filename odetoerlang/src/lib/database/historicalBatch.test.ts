import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { saveHistoricalDataBatch, type HistoricalData } from './dataAccess/historical';
import schemaSql from './schema.sql?raw';

// The real engine and schema; only the connection and the browser's storage are replaced.
const connection = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('./initDatabase', () => ({
  getDatabase: () => connection.db,
  saveDatabase: vi.fn(),
}));

let SQL: SqlJsStatic;
let db: Database;
let batch = 0;
let A: number;
let B: number;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  db = new SQL.Database();
  db.exec(schemaSql);
  connection.db = db;
  db.run("INSERT INTO Clients (client_name) VALUES ('Batch client')");
  const client = value('SELECT MAX(id) FROM Clients') as number;
  [A, B] = ['Batch A', 'Batch B'].map((name) => {
    db.run(
      "INSERT INTO Campaigns (campaign_name, client_id, channel_type, start_date) VALUES (?, ?, 'Voice', '2025-01-01')",
      [name, client],
    );
    return value('SELECT MAX(id) FROM Campaigns') as number;
  }) as [number, number];
});

afterEach(() => {
  db.close();
});

function value(query: string, parameters: (string | number)[] = []) {
  return db.exec(query, parameters)[0]!.values[0]![0];
}

function volumes(campaign: number) {
  return db.exec('SELECT volume FROM HistoricalData WHERE campaign_id = ? ORDER BY volume, id', [campaign])[0]!
    .values.map(([volume]) => volume);
}

const original = { date: '2025-01-20', volume: 75, aht: 260 };

/** One import: all rows get the same new batch number. */
function importRows(campaign: number, rows: Partial<HistoricalData>[]) {
  batch++;
  return saveHistoricalDataBatch(
    rows.map((row) => ({ ...original, ...row, campaign_id: campaign, import_batch_id: batch })) as HistoricalData[],
  );
}

describe('saveHistoricalDataBatch', () => {
  test('N4a: a row of an earlier import is skipped', () => {
    expect(importRows(A, [{}])).toBe(1);
    expect(importRows(A, [{}])).toBe(0);
    expect(volumes(A)).toEqual([75]);
  });

  test('N4b: equal rows within one import are all stored', () => {
    expect(importRows(A, [{}, {}, {}])).toBe(3);
    expect(importRows(A, [{}, {}, {}])).toBe(0);
    expect(volumes(A)).toEqual([75, 75, 75]);
  });

  test('N4c: only the new rows of a mixed import are stored', () => {
    expect(importRows(A, [{}])).toBe(1);
    expect(importRows(A, [{}, { volume: 76 }, { volume: 76 }])).toBe(2);
    expect(volumes(A)).toEqual([75, 76, 76]);
  });

  test('N4d: the same figures in another campaign are stored', () => {
    expect(importRows(A, [{}])).toBe(1);
    expect(importRows(B, [{}])).toBe(1);
    expect(importRows(A, [{}])).toBe(0);
    expect(importRows(B, [{}])).toBe(0);
    expect(volumes(A)).toEqual([75]);
    expect(volumes(B)).toEqual([75]);
  });

  test('N4e: a row stored without a batch number counts as an earlier import', () => {
    db.run('INSERT INTO HistoricalData (campaign_id, date, volume, aht) VALUES (?, ?, ?, ?)', [
      A, original.date, original.volume, original.aht,
    ]);
    expect(value('SELECT import_batch_id FROM HistoricalData WHERE campaign_id = ?', [A])).toBeNull();

    expect(importRows(A, [{}])).toBe(0);
    expect(volumes(A)).toEqual([75]);
  });

  test('N4f: a start time of 0900 is recognised although the engine stores 900', () => {
    expect(importRows(A, [{ interval_start: '0900' }])).toBe(1);
    expect(value('SELECT interval_start FROM HistoricalData WHERE campaign_id = ?', [A])).toBe(900);
    expect(importRows(A, [{ interval_start: '0900' }])).toBe(0);
    expect(volumes(A)).toEqual([75]);
  });

  test('N4g: a row of another interval is stored', () => {
    expect(importRows(A, [{ interval_start: '0900' }])).toBe(1);
    expect(importRows(A, [{ interval_start: '0930' }])).toBe(1);
    expect(value('SELECT COUNT(DISTINCT interval_start) FROM HistoricalData WHERE campaign_id = ?', [A])).toBe(2);
    expect(volumes(A)).toEqual([75, 75]);
  });

  test('N4h: 20,000 rows with one date are stored, and recognised again, in under 5 seconds each', () => {
    const rows = Array.from({ length: 20_000 }, (_, index) => ({ volume: index + 1 }));

    for (const expected of [20_000, 0]) {
      const start = performance.now();
      const stored = importRows(A, rows);
      const duration = performance.now() - start;

      expect(stored).toBe(expected);
      expect(duration).toBeLessThan(5_000);
      expect(db.exec(
        `SELECT COUNT(*), COUNT(DISTINCT volume), MIN(volume), MAX(volume), MIN(date), MAX(date)
         FROM HistoricalData WHERE campaign_id = ?`,
        [A],
      )[0]!.values).toEqual([[20_000, 20_000, 1, 20_000, '2025-01-20', '2025-01-20']]);
    }
    expect(volumes(A)).toEqual(rows.map((row) => row.volume));
  }, 120_000);
});
