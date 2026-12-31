import type { CourseDetails } from '../../src/engine/saved-record';
import type * as DeviceStorageModule from '../../src/hooks/device-storage';
import { createRecordStore, RECORD_KEY, type TextStorage } from '../../src/hooks/record-store';

// The iPhone version. Expected results come from docs/designs/way-6-enter-record.md, sections 3
// and 6. The fake below copies the rules of the installed expo-sqlite source that matter here, but
// it can't prove what real SQLite does. device-storage.sqlite.test.ts runs the same SQL for real.

const KEY = RECORD_KEY;

type Step =
  | 'open' | 'close' | 'delete file'
  | 'secure_delete on' | 'secure_delete read' | 'create table'
  | 'select' | 'insert' | 'delete row';
/** What goes wrong the next time a step runs. 'throws' fails before returning a promise. */
type Fault = { step: Step; result: 'rejects' | 'throws' | { value: unknown } };

/**
 * Every SQL statement the app may run, copied from the design, and the method that must run it.
 * Compared in full, because a small slip such as `SET value = value` would stop edits from saving.
 */
const STATEMENTS: [sql: string, method: string, step: Step][] = [
  ['PRAGMA secure_delete = ON', 'execAsync', 'secure_delete on'],
  ['PRAGMA secure_delete', 'getFirstAsync', 'secure_delete read'],
  [
    'CREATE TABLE IF NOT EXISTS saved_text (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    'execAsync',
    'create table',
  ],
  ['SELECT (SELECT value FROM saved_text WHERE key = ?) AS value', 'getFirstAsync', 'select'],
  [
    'INSERT INTO saved_text (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    'runAsync',
    'insert',
  ],
  ['DELETE FROM saved_text WHERE key = ?', 'runAsync', 'delete row'],
];

class FakeSqlite {
  /** null when there is no file. `rows` is null until the table exists. */
  file: { damaged: boolean; rows: Map<string, string> | null } | null = null;
  steps: Step[] = [];
  faults: Fault[] = [];
  openConnections = 0;
  private busy = 0;

  count = (step: Step) => this.steps.filter((done) => done === step).length;

  openDatabaseAsync = async (...args: unknown[]) => {
    // Only the name, so the default options and folder are used.
    if (args.length !== 1 || args[0] !== 'degreehop.db') throw new Error(`Unexpected open: ${args.join()}`);
    return this.run('open', () => {
      this.openConnections += 1;
      // SQLite creates a missing file. It doesn't notice damage until the first real read.
      this.file ??= { damaged: false, rows: null };
      return this.connection();
    });
  };

  deleteDatabaseAsync = async (...args: unknown[]) => {
    if (args.length !== 1 || args[0] !== 'degreehop.db') throw new Error(`Unexpected delete: ${args.join()}`);
    return this.run('delete file', () => {
      if (this.openConnections > 0) throw new Error('Unable to delete database that is currently open');
      if (this.file === null) throw new Error('Database not found');
      this.file = null;
    });
  };

  private connection() {
    let isOpen = true;
    let overwritesDeletedText = false;

    const runSql = (method: string, sql: string, values: unknown[]) => {
      const found = STATEMENTS.find(([allowed]) => sql === allowed);
      if (!found || found[1] !== method) throw new Error(`Unexpected ${method}: ${sql}`);
      const step = found[2];
      if ((sql.match(/\?/g) ?? []).length !== values.length) throw new Error(`Wrong number of values: ${sql}`);
      return this.run(step, () => {
        if (!isOpen) throw new Error('Access to closed resource');
        if (step === 'secure_delete on') {
          overwritesDeletedText = true;
          return undefined;
        }
        if (step === 'secure_delete read') return { secure_delete: overwritesDeletedText ? 1 : 0 };

        const file = this.file;
        if (file === null || file.damaged) throw new Error('file is not a database');
        if (step === 'create table') {
          file.rows ??= new Map();
          return undefined;
        }
        const { rows } = file;
        if (rows === null) throw new Error('no such table: saved_text');
        const [key, value] = values as string[];
        if (step === 'select') return { value: rows.get(key) ?? null };
        if (step === 'delete row') return { changes: rows.delete(key) ? 1 : 0, lastInsertRowId: 0 };
        rows.set(key, value);
        return { changes: 1, lastInsertRowId: 1 };
      });
    };

    return {
      execAsync: (sql: string, ...values: unknown[]) => runSql('execAsync', sql, values),
      getFirstAsync: (sql: string, ...values: unknown[]) => runSql('getFirstAsync', sql, values),
      runAsync: (sql: string, ...values: unknown[]) => runSql('runAsync', sql, values),
      closeAsync: () =>
        this.run('close', () => {
          if (!isOpen) throw new Error('Access to closed resource');
          isOpen = false;
          this.openConnections -= 1;
        }),
    };
  }

  /** Runs one step. Two at the same time is an error, because closing would break the other one. */
  private run<Result>(step: Step, work: () => Result): Promise<Result> {
    this.steps.push(step);
    const index = this.faults.findIndex((fault) => fault.step === step);
    const fault = index === -1 ? null : this.faults.splice(index, 1)[0].result;
    if (fault === 'throws') throw new Error(`${step} failed`);
    return this.finish(() => {
      if (fault === 'rejects') throw new Error(`${step} failed`);
      return fault === null ? work() : (fault.value as Result);
    });
  }

  private async finish<Result>(work: () => Result): Promise<Result> {
    if (this.busy > 0) throw new Error('Two steps ran at the same time');
    this.busy += 1;
    try {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return work();
    } finally {
      this.busy -= 1;
    }
  }
}

let mockSqlite = new FakeSqlite();
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: (...args: unknown[]) => mockSqlite.openDatabaseAsync(...args),
  deleteDatabaseAsync: (...args: unknown[]) => mockSqlite.deleteDatabaseAsync(...args),
}));

/** Loads the file again, like starting the app. The connection belongs to the file. */
function startApp(): TextStorage {
  jest.resetModules();
  return jest.requireActual<typeof DeviceStorageModule>('../../src/hooks/device-storage').deviceStorage;
}

const SETUP: Step[] = ['secure_delete on', 'secure_delete read', 'create table'];
const START_FRESH: Step[] = ['close', 'delete file', 'open', ...SETUP, 'select'];

let storage: TextStorage;
beforeEach(() => {
  mockSqlite = new FakeSqlite();
  storage = startApp();
});

/** Saves text, then clears the list of steps. */
async function withSaved(text: string) {
  await storage.setItem(KEY, text);
  mockSqlite.steps = [];
}

describe('saving and reading', () => {
  test('importing the file does nothing', async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(mockSqlite.steps).toStrictEqual([]);
  });

  test('nothing saved gives null', async () => {
    await expect(storage.getItem(KEY)).resolves.toBeNull();
    expect(mockSqlite.steps).toStrictEqual(['open', ...SETUP, 'select']);
  });

  test('gives the latest text, from one connection set up once', async () => {
    await expect(storage.setItem(KEY, 'first')).resolves.toBeUndefined();
    await expect(storage.getItem(KEY)).resolves.toBe('first');
    await storage.setItem(KEY, 'second');
    await expect(storage.getItem(KEY)).resolves.toBe('second');
    expect(mockSqlite.steps).toStrictEqual(['open', ...SETUP, 'insert', 'select', 'insert', 'select']);
  });

  // Catches joining the text into the SQL, and '' being treated as nothing saved.
  test.each(["it's; DROP TABLE saved_text; -- ?", '{"a":"\u00e9\u{1F393}\\n"}', ''])('keeps %j exactly', async (text) => {
    await storage.setItem(KEY, text);
    await expect(storage.getItem(KEY)).resolves.toBe(text);
  });

  test('keeps keys apart', async () => {
    await storage.setItem(KEY, 'text');
    await expect(storage.getItem('other')).resolves.toBeNull();
    await storage.removeItem('other');
    await expect(storage.getItem(KEY)).resolves.toBe('text');
  });

  test('is still there after the app restarts', async () => {
    await storage.setItem(KEY, 'text');
    await expect(startApp().getItem(KEY)).resolves.toBe('text');
  });

  test('several first calls at once share one connection and run in order', async () => {
    const results = await Promise.all([
      storage.getItem(KEY),
      storage.setItem(KEY, 'first'),
      storage.getItem(KEY),
      storage.setItem(KEY, 'second'),
      storage.removeItem(KEY),
      storage.getItem(KEY),
    ]);
    expect(results).toStrictEqual([null, undefined, 'first', undefined, undefined, null]);
    expect(mockSqlite.count('open')).toBe(1);
  });
});

describe('when something fails', () => {
  test('a failed open is tried again', async () => {
    mockSqlite.faults = [{ step: 'open', result: 'rejects' }];
    await expect(storage.getItem(KEY)).rejects.toThrow('open failed');
    await expect(storage.getItem(KEY)).resolves.toBeNull();
    expect(mockSqlite.steps).toStrictEqual(['open', 'open', ...SETUP, 'select']);
  });

  // Catches opening a second connection, which would make the file impossible to delete.
  test.each<Fault>([
    { step: 'secure_delete on', result: 'rejects' },
    { step: 'secure_delete read', result: 'rejects' },
    { step: 'secure_delete read', result: { value: { secure_delete: 0 } } },
    { step: 'secure_delete read', result: { value: null } },
    { step: 'create table', result: 'rejects' },
  ])('setup that fails with %j is repeated on the same connection', async (fault) => {
    mockSqlite.faults = [fault];
    await expect(storage.setItem(KEY, 'text')).rejects.toThrow();
    expect(mockSqlite.count('insert')).toBe(0);
    mockSqlite.steps = [];
    await expect(storage.setItem(KEY, 'text')).resolves.toBeUndefined();
    expect(mockSqlite.steps).toStrictEqual([...SETUP, 'insert']);
  });

  // null would look like an empty record, and the next save would replace the real one.
  test.each<Fault['result']>(['rejects', { value: null }])('a read that gives %j rejects, never null', async (result) => {
    await withSaved('text');
    mockSqlite.faults = [{ step: 'select', result }];
    await expect(storage.getItem(KEY)).rejects.toThrow();
    await expect(storage.getItem(KEY)).resolves.toBe('text');
    expect(mockSqlite.count('open')).toBe(0);
  });

  test.each<Fault['result']>(['rejects', { value: { changes: 0, lastInsertRowId: 0 } }])(
    'a save that gives %j rejects, and the next one works',
    async (result) => {
      await withSaved('old');
      mockSqlite.faults = [{ step: 'insert', result }];
      await expect(storage.setItem(KEY, 'new')).rejects.toThrow();
      await expect(storage.getItem(KEY)).resolves.toBe('old');
      await storage.setItem(KEY, 'new');
      await expect(storage.getItem(KEY)).resolves.toBe('new');
    },
  );

  test('a failure does not affect calls already waiting', async () => {
    mockSqlite.faults = [{ step: 'insert', result: 'rejects' }];
    const results = await Promise.allSettled([
      storage.setItem(KEY, 'first'),
      storage.setItem(KEY, 'second'),
      storage.getItem(KEY),
    ]);
    expect(results.map(({ status }) => status)).toStrictEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(results[2]).toMatchObject({ value: 'second' });
  });
});

describe('removeItem', () => {
  /** The promise of a removal that resolved: nothing is left, and storage still works. */
  async function expectGone() {
    await expect(storage.getItem(KEY)).resolves.toBeNull();
    expect(mockSqlite.openConnections).toBe(1);
    await storage.setItem(KEY, 'after');
    await expect(storage.getItem(KEY)).resolves.toBe('after');
  }

  test('normally deletes the row, reads it back and keeps the file', async () => {
    await withSaved('text');
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    expect(mockSqlite.steps).toStrictEqual(['delete row', 'select']);
    await expectGone();
  });

  test('works when nothing was saved', async () => {
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    expect(mockSqlite.steps).toStrictEqual(['open', ...SETUP, 'delete row', 'select']);
    await expectGone();
  });

  test.each<[Fault, Step[]]>([
    [{ step: 'delete row', result: 'rejects' }, ['delete row']],
    [{ step: 'select', result: 'rejects' }, ['delete row', 'select']],
    [{ step: 'select', result: { value: null } }, ['delete row', 'select']],
    [{ step: 'select', result: { value: { value: 'text' } } }, ['delete row', 'select']],
  ])('after %j, it deletes the whole file and starts fresh', async (fault, before) => {
    await withSaved('text');
    mockSqlite.faults = [fault];
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    expect(mockSqlite.steps).toStrictEqual([...before, ...START_FRESH]);
    await expectGone();
  });

  test('works on a damaged file', async () => {
    mockSqlite.file = { damaged: true, rows: null };
    await expect(storage.getItem(KEY)).rejects.toThrow('file is not a database');
    mockSqlite.steps = [];
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    expect(mockSqlite.steps).toStrictEqual([...SETUP, ...START_FRESH]);
    await expectGone();
  });

  test.each([['exists', true], ['is missing', false]])(
    'when opening fails and the file %s, it has nothing to close and starts fresh',
    async (_, exists) => {
      if (exists) mockSqlite.file = { damaged: false, rows: new Map([[KEY, 'text']]) };
      mockSqlite.faults = [{ step: 'open', result: 'rejects' }];
      await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
      expect(mockSqlite.steps).toStrictEqual(['open', 'delete file', 'open', ...SETUP, 'select']);
      await expectGone();
    },
  );

  test.each(['rejects', 'throws'] as const)('when closing %s, it keeps the file and connection for a later try', async (result) => {
    await withSaved('text');
    mockSqlite.faults = [{ step: 'delete row', result: 'rejects' }, { step: 'close', result }];
    await expect(storage.removeItem(KEY)).rejects.toThrow();
    expect(mockSqlite.steps).toStrictEqual(['delete row', 'close']);
    await expect(storage.getItem(KEY)).resolves.toBe('text');

    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    expect(mockSqlite.count('open')).toBe(0);
    await expectGone();
  });

  const cannotDeleteFile: Fault[] = [
    { step: 'delete row', result: 'rejects' },
    { step: 'delete file', result: 'rejects' },
  ];

  test('when the file can’t be deleted and the text is still there, it rejects with that error', async () => {
    await withSaved('text');
    mockSqlite.faults = [...cannotDeleteFile];
    await expect(storage.removeItem(KEY)).rejects.toThrow('delete file failed');
    await expect(storage.getItem(KEY)).resolves.toBe('text');
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    await expectGone();
  });

  test('when the file can’t be deleted and starting fresh fails, it rejects with the file error', async () => {
    await withSaved('text');
    mockSqlite.faults = [...cannotDeleteFile, { step: 'open', result: 'rejects' }];
    await expect(storage.removeItem(KEY)).rejects.toThrow('delete file failed');
    await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
    await expectGone();
  });

  test.each<Step>(['open', 'secure_delete on', 'create table', 'select'])(
    'when the file is deleted but the fresh %s fails, it rejects and a later try works',
    async (step) => {
      await withSaved('text');
      mockSqlite.faults = [{ step: 'delete row', result: 'rejects' }, { step, result: 'rejects' }];
      await expect(storage.removeItem(KEY)).rejects.toThrow(`${step} failed`);
      await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
      await expectGone();
    },
  );

  test('calls made during a full reset wait for it', async () => {
    await withSaved('text');
    mockSqlite.faults = [{ step: 'delete row', result: 'rejects' }];
    const results = await Promise.all([storage.removeItem(KEY), storage.setItem(KEY, 'new'), storage.getItem(KEY)]);
    expect(results).toStrictEqual([undefined, undefined, 'new']);
    expect(mockSqlite.openConnections).toBe(1);
  });
});

test('with the store: a damaged database is unavailable, never empty, until everything is deleted', async () => {
  const course: CourseDetails = {
    code: 'CS 225', grade: 'A', whereTaken: 'taken-here', creditHours: 4, term: null,
  };
  mockSqlite.file = { damaged: true, rows: null };
  const store = createRecordStore(storage);
  await store.load();
  expect(store.getState()).toStrictEqual({ state: 'unavailable' });
  await expect(store.change({ kind: 'add-course', course })).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
  expect(store.getState()).toStrictEqual({ state: 'unavailable' });
  expect(mockSqlite.file.damaged).toBe(true);

  await expect(store.deleteAll()).resolves.toStrictEqual({ ok: true });
  await expect(store.change({ kind: 'add-course', course })).resolves.toStrictEqual({ ok: true });
  const reopened = createRecordStore(startApp());
  await reopened.load();
  expect(reopened.getState()).toMatchObject({ state: 'ready', record: { courses: [{ id: 1, ...course }] } });
});
