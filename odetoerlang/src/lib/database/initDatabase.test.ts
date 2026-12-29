import { describe, test, expect, vi, beforeEach } from 'vitest';

const sqlMockState = vi.hoisted(() => ({ execError: null as Error | null }));

/**
 * initDatabase.ts Test Suite
 *
 * Tests SQLite database initialization and lifecycle with mocked sql.js.
 * Validates singleton pattern, schema creation, and persistence operations.
 *
 * NOTE: These tests are complex due to the singleton pattern and module-level state.
 * We use vi.resetModules() to get fresh module instances.
 */

// Mock storage module
vi.mock('./storage', () => ({
  saveDatabaseBinary: vi.fn().mockResolvedValue(undefined),
  loadDatabaseBinary: vi.fn().mockResolvedValue(null),
  deleteDatabaseBinary: vi.fn().mockResolvedValue(undefined),
  migrateFromLocalStorage: vi.fn().mockResolvedValue(false),
}));

// Mock sql.js - must use a class for proper `new` usage
vi.mock('sql.js', () => {
  // Create a class that can be used with `new`
  class MockDatabaseClass {
    exec = vi.fn(() => {
      if (sqlMockState.execError) throw sqlMockState.execError;
      return [];
    });
    export = vi.fn(() => new Uint8Array([1, 2, 3]));
  }

  return {
    default: vi.fn().mockResolvedValue({
      Database: MockDatabaseClass,
    }),
    __MockDatabaseClass: MockDatabaseClass,
  };
});

// Mock schema import
vi.mock('./schema.sql?raw', () => ({
  default: 'CREATE TABLE test (id INTEGER);',
}));

beforeEach(async () => {
  vi.clearAllMocks();
  sqlMockState.execError = null;
  // Reset module state to clear singleton
  vi.resetModules();
});

describe('initDatabase - Basic Operations', () => {
  test('getDatabase throws when not initialized', async () => {
    const { getDatabase } = await import('./initDatabase');

    expect(() => getDatabase()).toThrow('Database not initialized');
  });

  test('initDatabase returns database instance', async () => {
    const { initDatabase } = await import('./initDatabase');
    const storage = await import('./storage');

    const db = await initDatabase();

    expect(db).toBeDefined();
    expect(storage.migrateFromLocalStorage).toHaveBeenCalled();
  });

  test('getDatabase returns instance after init', async () => {
    const { initDatabase, getDatabase } = await import('./initDatabase');

    await initDatabase();
    const db = getDatabase();

    expect(db).toBeDefined();
  });

  test('singleton pattern returns same instance', async () => {
    const { initDatabase } = await import('./initDatabase');

    const db1 = await initDatabase();
    const db2 = await initDatabase();

    expect(db1).toBe(db2);
  });
});

describe('initDatabase - Loading Saved Database', () => {
  test('loads database from IndexedDB when data exists', async () => {
    const storage = await import('./storage');
    const savedData = new Uint8Array([10, 20, 30]);

    vi.mocked(storage.loadDatabaseBinary).mockResolvedValueOnce(savedData);

    vi.resetModules();
    const { initDatabase } = await import('./initDatabase');

    const db = await initDatabase();

    expect(db).toBeDefined();
  });

  test('does not replace persisted data when migration fails', async () => {
    const storage = await import('./storage');
    vi.mocked(storage.loadDatabaseBinary).mockResolvedValueOnce(new Uint8Array([10, 20, 30]));
    sqlMockState.execError = new Error('migration failed');

    vi.resetModules();
    const { initDatabase } = await import('./initDatabase');

    await expect(initDatabase()).rejects.toThrow('Your stored data was left untouched');
    expect(storage.saveDatabaseBinary).not.toHaveBeenCalled();
  });
});

describe('initDatabase - Schema Creation', () => {
  test('executes schema on new database', async () => {
    vi.resetModules();
    const { initDatabase } = await import('./initDatabase');

    const db = await initDatabase();

    // Schema exec should have been called (on the db.exec mock)
    expect(db.exec).toHaveBeenCalled();
  });
});

describe('initDatabase - saveDatabase', () => {
  test('exports and saves database binary', async () => {
    const storage = await import('./storage');

    vi.resetModules();
    const { initDatabase, saveDatabase } = await import('./initDatabase');

    const db = await initDatabase();
    vi.clearAllMocks();

    await saveDatabase();

    expect(db.export).toHaveBeenCalled();
    expect(storage.saveDatabaseBinary).toHaveBeenCalled();
  });

  test('does nothing when database not initialized', async () => {
    const storage = await import('./storage');

    vi.resetModules();
    const { saveDatabase } = await import('./initDatabase');

    await saveDatabase(); // Should not throw

    expect(storage.saveDatabaseBinary).not.toHaveBeenCalled();
  });
});

describe('initDatabase - exportDatabase', () => {
  test('returns Blob with database data', async () => {
    vi.resetModules();
    const { initDatabase, exportDatabase } = await import('./initDatabase');

    await initDatabase();

    const blob = exportDatabase();

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/x-sqlite3');
  });

  test('throws when not initialized', async () => {
    vi.resetModules();
    const { exportDatabase } = await import('./initDatabase');

    expect(() => exportDatabase()).toThrow('Database not initialized');
  });
});

describe('initDatabase - resetDatabase', () => {
  test('deletes and reinitializes database', async () => {
    const storage = await import('./storage');

    vi.resetModules();
    const { initDatabase, resetDatabase } = await import('./initDatabase');

    await initDatabase();
    vi.clearAllMocks();

    await resetDatabase();

    expect(storage.deleteDatabaseBinary).toHaveBeenCalled();
  });
});

describe('initDatabase - importDatabase', () => {
  test('imports database from file', async () => {
    const storage = await import('./storage');

    vi.resetModules();
    const { initDatabase, importDatabase } = await import('./initDatabase');

    await initDatabase();
    vi.clearAllMocks();

    const fileData = new Uint8Array([10, 20, 30]);
    // Create a mock file with arrayBuffer method
    const mockFile = {
      name: 'test.db',
      type: 'application/x-sqlite3',
      arrayBuffer: vi.fn().mockResolvedValue(fileData.buffer),
    } as unknown as File;

    await importDatabase(mockFile);

    expect(storage.saveDatabaseBinary).toHaveBeenCalled();
  });
});

describe('saveDatabase - concurrent callers and durable snapshots', () => {
  function gate() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { promise, open };
  }

  async function fixture() {
    const storage = await import('./storage');
    const { initDatabase, saveDatabase } = await import('./initDatabase');
    const db = await initDatabase();

    const store = vi.mocked(storage.saveDatabaseBinary);
    const originalStore = store.getMockImplementation();

    const changes: number[] = [];
    const overlaps: string[] = [];
    let committed: number[] = [];
    let activeStores = 0;
    let attempts = 0;

    const firstStarted = gate();
    const firstAllowed = gate();
    const secondStarted = gate();
    const secondAllowed = gate();

    let failFirstStore = false;
    let failNextExport = false;

    vi.mocked(db.export).mockImplementation(() => {
      if (activeStores !== 0) {
        overlaps.push('export started during a store');
      }

      if (failNextExport) {
        failNextExport = false;
        throw new Error('injected export failure');
      }

      return Uint8Array.from(changes);
    });

    store.mockImplementation(async (data) => {
      const snapshot = Array.from(data);
      const attempt = ++attempts;

      if (activeStores !== 0) {
        overlaps.push('two stores were active');
      }

      activeStores++;

      try {
        if (attempt === 1) {
          firstStarted.open();
          await firstAllowed.promise;

          if (failFirstStore) {
            throw new Error('injected storage failure');
          }
        }

        if (attempt === 2) {
          secondStarted.open();
          await secondAllowed.promise;
        }

        committed = snapshot;
      } finally {
        activeStores--;
      }
    });

    function changeAndSave(value: number) {
      changes.push(value);
      const required = changes.slice();

      // Capture storage at settlement, before the test can release
      // another blocked write or make another change.
      const result = saveDatabase().then(
        () => ({
          status: 'fulfilled' as const,
          required,
          stored: committed.slice(),
        }),
        (error: unknown) => ({
          status: 'rejected' as const,
          required,
          stored: committed.slice(),
          error,
        }),
      );

      return result;
    }

    function cleanup() {
      firstAllowed.open();
      secondAllowed.open();

      if (originalStore) {
        store.mockImplementation(originalStore);
      } else {
        store.mockReset();
        store.mockResolvedValue(undefined);
      }
    }

    return {
      changeAndSave,
      firstStarted,
      firstAllowed,
      secondStarted,
      secondAllowed,
      overlaps,
      stored: () => committed.slice(),
      active: () => activeStores,
      attempts: () => attempts,
      failFirstStore: () => {
        failFirstStore = true;
      },
      failNextExport: () => {
        failNextExport = true;
      },
      cleanup,
    };
  }

  type SaveResult = Awaited<
    ReturnType<Awaited<ReturnType<typeof fixture>>['changeAndSave']>
  >;

  function expectDurable(result: SaveResult) {
    expect(result.status).toBe('fulfilled');

    // A newer snapshot is also acceptable.
    expect(result.stored.slice(0, result.required.length))
      .toEqual(result.required);
  }

  test('a change during a store is durable when its own save resolves', async () => {
    const f = await fixture();

    try {
      const first = f.changeAndSave(1);
      await f.firstStarted.promise;

      const second = f.changeAndSave(2);

      f.firstAllowed.open();

      // A broken implementation might settle the second caller
      // without ever attempting another store.
      await Promise.race([f.secondStarted.promise, second]);

      expect(f.attempts()).toBeGreaterThanOrEqual(2);
      expect(f.overlaps).toEqual([]);

      f.secondAllowed.open();

      const [a, b] = await Promise.all([first, second]);

      expectDurable(a);
      expectDurable(b);
      expect(f.stored()).toEqual([1, 2]);
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      f.cleanup();
    }
  });

  test('a change arriving during a follow-up store is also saved', async () => {
    const f = await fixture();

    try {
      const first = f.changeAndSave(1);
      await f.firstStarted.promise;

      const second = f.changeAndSave(2);
      f.firstAllowed.open();

      await Promise.race([f.secondStarted.promise, second]);
      expect(f.attempts()).toBeGreaterThanOrEqual(2);

      const third = f.changeAndSave(3);
      f.secondAllowed.open();

      const results = await Promise.all([first, second, third]);

      results.forEach(expectDurable);
      expect(f.stored()).toEqual([1, 2, 3]);
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      f.cleanup();
    }
  });

  test('a burst settles with every caller covered by a durable snapshot', async () => {
    const f = await fixture();

    try {
      const pending = [f.changeAndSave(1)];
      await f.firstStarted.promise;

      for (let i = 2; i <= 100; i++) {
        pending.push(f.changeAndSave(i));
      }

      f.firstAllowed.open();
      f.secondAllowed.open();

      const results = await Promise.all(pending);

      expect(results).toHaveLength(100);
      results.forEach(expectDurable);

      expect(f.stored()).toEqual(
        Array.from({ length: 100 }, (_, i) => i + 1),
      );
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      f.cleanup();
    }
  });

  test('a failed store does not strand a caller already waiting', async () => {
    const f = await fixture();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      f.failFirstStore();

      const first = f.changeAndSave(1);
      await f.firstStarted.promise;

      const second = f.changeAndSave(2);

      f.firstAllowed.open();
      f.secondAllowed.open();

      const [a, b] = await Promise.all([first, second]);

      expect(a.status).toBe('fulfilled');
      expect(error).toHaveBeenCalled();
      expectDurable(b);
      expect(f.stored()).toEqual([1, 2]);

      const third = await f.changeAndSave(3);
      expectDurable(third);

      expect(f.stored()).toEqual([1, 2, 3]);
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      error.mockRestore();
      f.cleanup();
    }
  });

  test('a failed store does not prevent a later independent save', async () => {
    const f = await fixture();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      f.failFirstStore();
      f.firstAllowed.open();
      f.secondAllowed.open();

      const failed = await f.changeAndSave(1);

      expect(failed.status).toBe('fulfilled');
      expect(error).toHaveBeenCalled();

      const later = await f.changeAndSave(2);

      expectDurable(later);
      expect(f.stored()).toEqual([1, 2]);
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      error.mockRestore();
      f.cleanup();
    }
  });

  test('an export failure does not prevent a later save', async () => {
    const f = await fixture();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      f.failNextExport();
      f.firstAllowed.open();
      f.secondAllowed.open();

      const failed = await f.changeAndSave(1);

      expect(failed.status).toBe('fulfilled');
      expect(error).toHaveBeenCalled();

      const later = await f.changeAndSave(2);

      expectDurable(later);
      expect(f.stored()).toEqual([1, 2]);
      expect(f.active()).toBe(0);
      expect(f.overlaps).toEqual([]);
    } finally {
      error.mockRestore();
      f.cleanup();
    }
  });
});
