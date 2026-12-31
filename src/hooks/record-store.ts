import {
  applyChange,
  emptyRecord,
  parseRecord,
  serializeRecord,
  type RecordChange,
  type SavedRecord,
} from '@/engine/saved-record';

export const RECORD_KEY = 'degreehop.student-record';

/** What the store needs from a device. Each method rejects if it fails. */
export type TextStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type RecordState =
  | { state: 'loading' }
  | { state: 'ready'; record: SavedRecord } // emptyRecord() when nothing is saved
  | { state: 'damaged'; text: string } // The saved text, untouched
  | { state: 'newer' }
  | { state: 'unavailable' }; // Storage couldn't be read

export type ChangeResult =
  | { ok: true }
  | { ok: false; reason: 'storage-failed' | 'changed-elsewhere' | 'not-readable' };

export type RecordStore = {
  getState(): RecordState;
  /** Returns a function that stops listening. */
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  change(change: RecordChange): Promise<ChangeResult>;
  deleteAll(): Promise<ChangeResult>;
};

type LoadedState = Exclude<RecordState, { state: 'loading' }>;

/** Reads nothing until `load`, `change` or `deleteAll` is called. */
export function createRecordStore(storage: TextStorage): RecordStore {
  let state: RecordState = { state: 'loading' };
  let lastTask: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  function setState(next: LoadedState) {
    // React compares states by identity, so an unchanged record keeps its object.
    if (isSameValue(state, next)) return;
    state = next;
    for (const notify of listeners) {
      try {
        notify();
      } catch {
        // The save already happened, so a broken listener must not make it look failed.
        // Not logged, because the error could include something from the record.
      }
    }
  }

  /** Each task re-reads storage, so overlapping tasks could overwrite each other's work. */
  function runInOrder<Result>(task: () => Promise<Result>): Promise<Result> {
    const result = lastTask.then(task);
    lastTask = result.catch(() => undefined);
    return result;
  }

  async function readSaved(): Promise<LoadedState> {
    try {
      const text = await storage.getItem(RECORD_KEY);
      if (text === null) return { state: 'ready', record: emptyRecord() };
      const parsed = parseRecord(text);
      if (parsed.state === 'ok') return { state: 'ready', record: parsed.record };
      return parsed.state === 'damaged' ? { state: 'damaged', text } : { state: 'newer' };
    } catch {
      return { state: 'unavailable' };
    }
  }

  async function saveChange(change: RecordChange): Promise<ChangeResult> {
    const saved = await readSaved();
    if (saved.state !== 'ready') {
      // Stop before writing: text we can't read may still be the student's only copy.
      setState(saved);
      const reason = saved.state === 'unavailable' ? 'storage-failed' : 'not-readable';
      return { ok: false, reason };
    }

    try {
      const record = applyChange(saved.record, change);
      if (record === null) {
        setState(saved);
        return { ok: false, reason: 'changed-elsewhere' };
      }

      // Text we couldn't read would lock the student out of their whole record. The values
      // are compared too, because JSON quietly turns a number such as NaN into null.
      const text = serializeRecord(record);
      const readBack = parseRecord(text);
      if (readBack.state === 'ok' && isSameValue(readBack.record, record)) {
        await storage.setItem(RECORD_KEY, text);
        setState({ state: 'ready', record });
        return { ok: true };
      }
    } catch {
      // Storage refused the write, or the change was malformed. Handled below.
    }
    setState(saved);
    return { ok: false, reason: 'storage-failed' };
  }

  async function deleteSaved(): Promise<ChangeResult> {
    try {
      await storage.removeItem(RECORD_KEY);
      // Read it back, so we never say a record is gone while it is still there.
      const remaining = await storage.getItem(RECORD_KEY);
      if (remaining !== null) return { ok: false, reason: 'storage-failed' };
    } catch {
      return { ok: false, reason: 'storage-failed' };
    }
    setState({ state: 'ready', record: emptyRecord() });
    return { ok: true };
  }

  return {
    getState: () => state,
    subscribe(listener) {
      // Wrapped so that the same function subscribed twice counts as two listeners.
      const notify = () => listener();
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    load: () => runInOrder(async () => setState(await readSaved())),
    change: (change) => runInOrder(() => saveChange(change)),
    deleteAll: () => runInOrder(deleteSaved),
  };
}

/** Compares plain JSON-style values by their contents. The order of fields doesn't matter. */
function isSameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const other = new Map<string, unknown>(Object.entries(b));
  const fields = Object.entries(a);
  return (
    fields.length === other.size &&
    fields.every(([name, value]) => other.has(name) && isSameValue(value, other.get(name)))
  );
}
