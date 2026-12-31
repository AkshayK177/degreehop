import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import type { TextStorage } from '@/hooks/record-store';

const DATABASE_NAME = 'degreehop.db';

/**
 * The only connection. Expo won't delete the file while any connection is open, so never open a
 * second one, and never forget this one without closing it.
 */
let connection: SQLiteDatabase | null = null;
let isSetUp = false;
let lastCall: Promise<unknown> = Promise.resolve();

/**
 * Saves on this iPhone with SQLite. The website uses device-storage.web.ts instead.
 *
 * Don't switch to `expo-sqlite/kv-store` or turn on WAL, though Expo's guide suggests both.
 * Deleted grades could remain on the device: kv-store never turns on secure_delete, and WAL
 * keeps recent text in a second file. See docs/decisions/way-6-record-storage.md.
 */
export const deviceStorage: TextStorage = {
  getItem: (key) => runInOrder(async () => readText(await getReady(), key)),
  setItem: (key, value) => runInOrder(() => writeText(key, value)),
  removeItem: (key) => runInOrder(() => removeText(key)),
};

/** Closing the database during another call would break that call, so calls never overlap. */
function runInOrder<Result>(call: () => Promise<Result>): Promise<Result> {
  const result = lastCall.then(call);
  lastCall = result.catch(() => undefined);
  return result;
}

/** If setup fails, the connection is kept and the next call repeats only the setup. */
async function getReady(): Promise<SQLiteDatabase> {
  connection ??= await openDatabaseAsync(DATABASE_NAME);
  if (!isSetUp) {
    await setUp(connection);
    isSetUp = true;
  }
  return connection;
}

async function setUp(db: SQLiteDatabase): Promise<void> {
  // Overwrites deleted text with zeros. Otherwise old grades could stay in the file.
  await db.execAsync('PRAGMA secure_delete = ON');
  const row = await db.getFirstAsync<{ secure_delete: number }>('PRAGMA secure_delete');
  if (row?.secure_delete !== 1) throw new Error('Could not turn on secure delete.');

  await db.execAsync(
    'CREATE TABLE IF NOT EXISTS saved_text (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
  );
}

async function readText(db: SQLiteDatabase, key: string): Promise<string | null> {
  // Always gives one row, so a missing row means the read failed, not that nothing is saved.
  const row = await db.getFirstAsync<{ value: string | null }>(
    'SELECT (SELECT value FROM saved_text WHERE key = ?) AS value',
    key,
  );
  if (row === null) throw new Error('Could not read the saved text.');
  return row.value;
}

async function writeText(key: string, value: string): Promise<void> {
  const db = await getReady();
  const { changes } = await db.runAsync(
    'INSERT INTO saved_text (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
  if (changes !== 1) throw new Error('Could not save the text.');
}

/** Resolves only after a read finds nothing. Works even if the database is damaged. */
async function removeText(key: string): Promise<void> {
  try {
    const db = await getReady();
    await db.runAsync('DELETE FROM saved_text WHERE key = ?', key);
    if ((await readText(db, key)) === null) return;
  } catch {
    // Whatever failed, delete the whole file instead.
  }

  await closeConnection();
  let fileError: unknown;
  try {
    await deleteDatabaseAsync(DATABASE_NAME);
  } catch (error) {
    // Expo also rejects when the file is already missing, so the read below decides.
    fileError = error;
  }

  let remaining: string | null;
  try {
    remaining = await readText(await getReady(), key);
  } catch (error) {
    throw fileError ?? error;
  }
  if (remaining !== null) throw fileError ?? new Error('Could not delete the saved text.');
}

/** If closing fails, this rejects and keeps the connection, so a later call can try again. */
async function closeConnection(): Promise<void> {
  if (connection === null) return;
  await connection.closeAsync();
  connection = null;
  isSetUp = false;
}
