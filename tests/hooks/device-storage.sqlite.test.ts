/// <reference types="node" />
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type * as DeviceStorageModule from '../../src/hooks/device-storage';
import type { TextStorage } from '../../src/hooks/record-store';

// Runs the iPhone file's SQL against real SQLite, using the copy built into Node and a temporary
// file. This catches SQL that looks right but does the wrong thing. Expo's own copy of SQLite and
// its iPhone code can't run here, so those are still checked on a simulator.

const KEY = 'degreehop.student-record';
let mockFolder = '';
const mockOpenDatabases = new Set<DatabaseSync>();

function mockOpen(name: string) {
  const db = new DatabaseSync(join(mockFolder, name));
  mockOpenDatabases.add(db);
  // Some builds of SQLite turn this on by themselves, which would hide a missing setting.
  db.exec('PRAGMA secure_delete = OFF');
  return {
    execAsync: async (sql: string) => db.exec(sql),
    getFirstAsync: async (sql: string, ...values: string[]) => db.prepare(sql).get(...values) ?? null,
    runAsync: async (sql: string, ...values: string[]) => db.prepare(sql).run(...values),
    closeAsync: async () => {
      db.close();
      mockOpenDatabases.delete(db);
    },
  };
}
const mockDelete = (name: string) => rmSync(join(mockFolder, name));
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string) => mockOpen(name),
  deleteDatabaseAsync: async (name: string) => mockDelete(name),
}));

/** Loads the file again, like starting the app. */
function startApp(): TextStorage {
  jest.resetModules();
  return jest.requireActual<typeof DeviceStorageModule>('../../src/hooks/device-storage').deviceStorage;
}

const databasePath = () => join(mockFolder, 'degreehop.db');
/** True if any file SQLite left in the folder still holds the text. */
const isOnDisk = (text: string) =>
  readdirSync(mockFolder).some((file) => readFileSync(join(mockFolder, file)).includes(text));

beforeEach(() => {
  mockFolder = mkdtempSync(join(tmpdir(), 'degreehop-test-'));
});
afterEach(() => {
  mockOpenDatabases.forEach((db) => db.close());
  mockOpenDatabases.clear();
  rmSync(mockFolder, { recursive: true, force: true });
});

test('saves, replaces and reads, also after a restart', async () => {
  const storage = startApp();
  await expect(storage.getItem(KEY)).resolves.toBeNull();
  await storage.setItem(KEY, 'first');
  await expect(storage.getItem(KEY)).resolves.toBe('first');
  // `SET value = value` would report one changed row and still keep the old text.
  await storage.setItem(KEY, 'second');
  await expect(storage.getItem(KEY)).resolves.toBe('second');
  await expect(startApp().getItem(KEY)).resolves.toBe('second');
});

test('turns on secure_delete, which reads back as 1', async () => {
  await startApp().getItem(KEY);
  const [db] = mockOpenDatabases;
  expect(db.prepare('PRAGMA secure_delete').get()).toMatchObject({ secure_delete: 1 });
});

test('changes and removes only the key it was given', async () => {
  const storage = startApp();
  await storage.setItem(KEY, 'text');
  await storage.setItem('other', 'other text');
  await storage.setItem('other', 'newer text');
  await expect(storage.getItem(KEY)).resolves.toBe('text');
  await storage.removeItem('other');
  await expect(storage.getItem('other')).resolves.toBeNull();
  await expect(storage.getItem(KEY)).resolves.toBe('text');
});

test.each([
  ['quotes and SQL', "it's; DROP TABLE saved_text; -- ?"],
  ['accents and emoji', '{"a":"\u00e9\u{1F393}\\n"}'],
  ['empty text', ''],
  ['long text', 'x'.repeat(50_000)],
])('keeps %s exactly', async (_, text) => {
  const storage = startApp();
  await storage.setItem(KEY, text);
  await expect(storage.getItem(KEY)).resolves.toBe(text);
});

test('replaced and removed text is wiped from the disk', async () => {
  const storage = startApp();
  // Long enough to fill several of the database's pages, as a full record does.
  const text = 'ZQX 101 B+ '.repeat(1000);
  await storage.setItem(KEY, text);
  expect(isOnDisk('ZQX 101')).toBe(true);
  await storage.setItem(KEY, 'short');
  expect(isOnDisk('ZQX 101')).toBe(false);
  await storage.setItem(KEY, text);
  await storage.removeItem(KEY);
  await expect(storage.getItem(KEY)).resolves.toBeNull();
  expect(isOnDisk('ZQX 101')).toBe(false);
});

test('a junk file is an error, never empty, until it is removed', async () => {
  const junk = 'This is not a database. '.repeat(500);
  writeFileSync(databasePath(), junk);
  const storage = startApp();
  await expect(storage.getItem(KEY)).rejects.toThrow('not a database');
  await expect(storage.setItem(KEY, 'text')).rejects.toThrow('not a database');
  expect(readFileSync(databasePath(), 'utf8')).toBe(junk);

  await expect(storage.removeItem(KEY)).resolves.toBeUndefined();
  await expect(storage.getItem(KEY)).resolves.toBeNull();
  await storage.setItem(KEY, 'text');
  await expect(startApp().getItem(KEY)).resolves.toBe('text');
});
