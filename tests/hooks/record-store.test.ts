import type { CourseDetails, RecordChange, SavedRecord } from '../../src/engine/saved-record';
import {
  createRecordStore,
  RECORD_KEY,
  type RecordState,
  type RecordStore,
  type TextStorage,
} from '../../src/hooks/record-store';

// Expected values come from docs/designs/way-6-enter-record.md, sections 3 and 6.

const EMPTY: SavedRecord = {
  version: 1,
  school: 'University of Illinois Urbana-Champaign',
  cumulativeGpa: null,
  gpaHours: null,
  courses: [],
};
const CS_225: CourseDetails = {
  code: 'CS 225', grade: 'A', whereTaken: 'taken-here', creditHours: 4, term: { season: 'fall', year: 2025 },
};
const STAT_400: CourseDetails = {
  code: 'STAT 400', grade: null, whereTaken: 'not-answered', creditHours: null, term: null,
};
const SAVED: SavedRecord = { ...EMPTY, cumulativeGpa: 3.666, gpaHours: 45, courses: [{ id: 1, ...CS_225 }] };
/** Extra spaces, so rewriting the same record would still change the text. */
const SAVED_TEXT = JSON.stringify(SAVED, null, 2);
const DAMAGED_TEXT = ' {"version":1, "courses": [oops \u00e9\n';
const NEWER_TEXT = '{ "version": 2, "somethingNew": [1,  2] }\n';

const add = (course: CourseDetails): RecordChange => ({ kind: 'add-course', course });
const ready = (record: SavedRecord): RecordState => ({ state: 'ready', record });

type Method = keyof TextStorage;
type Failure = 'throws' | 'rejects';

/** Stands in for the device, and is slow enough that calls which don't wait would overlap. */
class FakeStorage implements TextStorage {
  calls: Method[] = [];
  failures: Partial<Record<Method, Failure>> = {};
  /** Removing reports success but does nothing. */
  ignoresRemoval = false;
  running = 0;
  mostAtOnce = 0;

  constructor(public text: string | null = null) {}

  getItem(key: string) {
    return this.run('getItem', key, () => this.text);
  }
  setItem(key: string, value: string) {
    return this.run('setItem', key, () => {
      this.text = value;
    });
  }
  removeItem(key: string) {
    return this.run('removeItem', key, () => {
      if (!this.ignoresRemoval) this.text = null;
    });
  }

  private run<Result>(method: Method, key: string, work: () => Result): Promise<Result> {
    if (key !== RECORD_KEY) throw new Error(`Unexpected key ${key}`);
    this.calls.push(method);
    const failure = this.failures[method];
    if (failure === 'throws') throw new Error(`${method} threw`);
    return this.finish(work, failure === 'rejects' ? new Error(`${method} rejected`) : null);
  }

  private async finish<Result>(work: () => Result, error: Error | null): Promise<Result> {
    this.running += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    this.running -= 1;
    if (error) throw error;
    return work();
  }
}

function setUp(text: string | null = null) {
  const storage = new FakeStorage(text);
  return { storage, store: createRecordStore(storage) };
}

async function loaded(text: string | null) {
  const { storage, store } = setUp(text);
  await store.load();
  storage.calls = [];
  return { storage, store };
}

function savedRecord(storage: FakeStorage): unknown {
  return storage.text === null ? null : JSON.parse(storage.text);
}

function codes(store: RecordStore): string[] {
  const state = store.getState();
  if (state.state !== 'ready') throw new Error(`Expected ready, got ${state.state}`);
  return state.record.courses.map(({ code }) => code);
}

test('the key never changes, or every saved record would be lost', () => {
  expect(RECORD_KEY).toBe('degreehop.student-record');
});

describe('load', () => {
  test('creating the store reads nothing', async () => {
    const { storage, store } = setUp(SAVED_TEXT);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(store.getState()).toStrictEqual({ state: 'loading' });
    expect(storage.calls).toStrictEqual([]);
  });

  test.each<[string, string | null, RecordState]>([
    ['nothing saved', null, ready(EMPTY)],
    ['a saved record', SAVED_TEXT, ready(SAVED)],
    ['damaged text', DAMAGED_TEXT, { state: 'damaged', text: DAMAGED_TEXT }],
    ['empty text', '', { state: 'damaged', text: '' }],
    ['newer text', NEWER_TEXT, { state: 'newer' }],
  ])('with %s, it sets the state and never writes', async (_, text, expected) => {
    const { storage, store } = setUp(text);
    await expect(store.load()).resolves.toBeUndefined();
    expect(store.getState()).toStrictEqual(expected);
    expect(storage.calls).toStrictEqual(['getItem']);
    expect(storage.text).toBe(text);
  });

  test.each<Failure>(['throws', 'rejects'])('when reading %s, it is unavailable, then recovers', async (failure) => {
    const { storage, store } = setUp(SAVED_TEXT);
    storage.failures.getItem = failure;
    await expect(store.load()).resolves.toBeUndefined();
    // Never 'ready' and empty, which would look as if the record were gone.
    expect(store.getState()).toStrictEqual({ state: 'unavailable' });

    storage.failures = {};
    await store.load();
    expect(store.getState()).toStrictEqual(ready(SAVED));
  });
});

describe('change', () => {
  test('success saves the record and reports it', async () => {
    const { storage, store } = await loaded(SAVED_TEXT);
    const expected = { ...SAVED, courses: [{ id: 1, ...CS_225 }, { id: 2, ...STAT_400 }] };
    await expect(store.change(add(STAT_400))).resolves.toStrictEqual({ ok: true });
    expect(savedRecord(storage)).toStrictEqual(expected);
    expect(store.getState()).toStrictEqual(ready(expected));
  });

  test('saves a GPA with no courses, and keeps every decimal place', async () => {
    const { storage, store } = setUp();
    const original = { cumulativeGpa: null, gpaHours: null };
    const totals = { cumulativeGpa: 3.6666666667, gpaHours: null };
    await expect(store.change({ kind: 'set-gpa', original, totals })).resolves.toStrictEqual({ ok: true });
    expect(savedRecord(storage)).toStrictEqual({ ...EMPTY, cumulativeGpa: 3.6666666667 });
  });

  test('works before load, without losing what was saved', async () => {
    const { store } = setUp(SAVED_TEXT);
    await store.change(add(STAT_400));
    expect(codes(store)).toStrictEqual(['CS 225', 'STAT 400']);
  });

  test('a new store finds what the last one saved', async () => {
    const { storage, store } = setUp();
    await store.change(add(CS_225));
    const reopened = createRecordStore(storage);
    await reopened.load();
    expect(reopened.getState()).toStrictEqual(ready({ ...EMPTY, courses: [{ id: 1, ...CS_225 }] }));
  });

  test.each<Failure>(['throws', 'rejects'])('when reading %s, nothing is written', async (failure) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    storage.failures.getItem = failure;
    await expect(store.change(add(STAT_400))).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
    expect(store.getState()).toStrictEqual({ state: 'unavailable' });
    expect(storage.calls).toStrictEqual(['getItem']);
    expect(storage.text).toBe(SAVED_TEXT);
  });

  test.each<[string, string, RecordState]>([
    ['damaged', DAMAGED_TEXT, { state: 'damaged', text: DAMAGED_TEXT }],
    ['newer', NEWER_TEXT, { state: 'newer' }],
  ])('never overwrites %s text, even if it changed after loading', async (_, text, expected) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    storage.text = text;
    const changes: RecordChange[] = [
      add(STAT_400),
      { kind: 'edit-course', original: SAVED.courses[0], course: STAT_400 },
      { kind: 'remove-course', original: SAVED.courses[0] },
      { kind: 'set-gpa', original: SAVED, totals: { cumulativeGpa: 4, gpaHours: 60 } },
    ];
    for (const change of changes) {
      await expect(store.change(change)).resolves.toStrictEqual({ ok: false, reason: 'not-readable' });
    }
    expect(store.getState()).toStrictEqual(expected);
    expect(storage.calls).toStrictEqual(['getItem', 'getItem', 'getItem', 'getItem']);
    expect(storage.text).toBe(text);
  });

  test('refuses an edit of something that changed elsewhere, and shows the latest', async () => {
    const { storage, store } = await loaded(SAVED_TEXT);
    const latest = { ...SAVED, courses: [{ id: 1, ...CS_225, grade: 'B' as const }] };
    const latestText = JSON.stringify(latest, null, 2);
    storage.text = latestText;
    const change: RecordChange = { kind: 'edit-course', original: SAVED.courses[0], course: STAT_400 };
    await expect(store.change(change)).resolves.toStrictEqual({ ok: false, reason: 'changed-elsewhere' });
    expect(store.getState()).toStrictEqual(ready(latest));
    expect(storage.calls).toStrictEqual(['getItem']);
    expect(storage.text).toBe(latestText);
  });

  test.each<[string, RecordChange]>([
    ['the code cs225', add({ ...CS_225, code: 'cs225' })],
    ['31 credit hours', add({ ...CS_225, creditHours: 31 })],
    ['a GPA of 5', { kind: 'set-gpa', original: SAVED, totals: { cumulativeGpa: 5, gpaHours: 45 } }],
    ['an edit to code cs225', { kind: 'edit-course', original: SAVED.courses[0], course: { ...CS_225, code: 'cs225' } }],
  ])('refuses %s, which it could not read back', async (_, change) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    await expect(store.change(change)).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
    expect(store.getState()).toStrictEqual(ready(SAVED));
    expect(storage.calls).toStrictEqual(['getItem']);
    expect(storage.text).toBe(SAVED_TEXT);
  });

  // JSON turns NaN and Infinity into null, so "saved" would really mean "lost". TypeScript allows
  // both as numbers, but not a missing term, which only untyped data such as an import could have.
  const { term: _term, ...withoutTerm } = STAT_400;
  const noTerm = withoutTerm as CourseDetails;
  const edit = (course: CourseDetails): RecordChange => ({
    kind: 'edit-course', original: SAVED.courses[0], course,
  });
  const setGpa = (totals: { cumulativeGpa: number; gpaHours: number }): RecordChange => ({
    kind: 'set-gpa', original: SAVED, totals,
  });
  test.each<[string, RecordChange]>([
    ...[NaN, Infinity].flatMap((value): [string, RecordChange][] => [
      [`a GPA of ${value}`, setGpa({ cumulativeGpa: value, gpaHours: 45 })],
      [`GPA hours of ${value}`, setGpa({ cumulativeGpa: 3.666, gpaHours: value })],
      [`a new course with ${value} credit hours`, add({ ...STAT_400, creditHours: value })],
      [`an edit to ${value} credit hours`, edit({ ...CS_225, creditHours: value })],
    ]),
    ['a new course with no term field', add(noTerm)],
    ['an edit to a course with no term field', edit(noTerm)],
  ])('refuses %s, and the next valid change still saves', async (_, change) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    await expect(store.change(change)).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
    expect(store.getState()).toStrictEqual(ready(SAVED));
    expect(storage.calls).toStrictEqual(['getItem']);
    expect(storage.text).toBe(SAVED_TEXT);

    await expect(store.change(add(STAT_400))).resolves.toStrictEqual({ ok: true });
    const expected = { ...SAVED, courses: [{ id: 1, ...CS_225 }, { id: 2, ...STAT_400 }] };
    expect(savedRecord(storage)).toStrictEqual(expected);
    expect(store.getState()).toStrictEqual(ready(expected));
  });

  test.each<Failure>(['throws', 'rejects'])('when writing %s, it reports the record as last saved', async (failure) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    // Catches showing the new record before it is really saved, even for a moment.
    const listener = jest.fn();
    store.subscribe(listener);
    storage.failures.setItem = failure;
    await expect(store.change(add(STAT_400))).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
    expect(store.getState()).toStrictEqual(ready(SAVED));
    expect(storage.text).toBe(SAVED_TEXT);
    expect(listener).not.toHaveBeenCalled();

    // A failure must not block the queue.
    storage.failures = {};
    await expect(store.change(add(STAT_400))).resolves.toStrictEqual({ ok: true });
    expect(codes(store)).toStrictEqual(['CS 225', 'STAT 400']);
  });
});

describe('deleteAll', () => {
  test.each([['a saved record', SAVED_TEXT], ['damaged text', DAMAGED_TEXT], ['newer text', NEWER_TEXT], ['nothing', null]])(
    'removes %s, then reads back to confirm',
    async (_, text) => {
      const { storage, store } = await loaded(text);
      await expect(store.deleteAll()).resolves.toStrictEqual({ ok: true });
      expect(storage.text).toBeNull();
      expect(storage.calls).toStrictEqual(['removeItem', 'getItem']);
      expect(store.getState()).toStrictEqual(ready(EMPTY));
    },
  );

  test('works while loading and when storage was unavailable', async () => {
    const fresh = setUp(SAVED_TEXT);
    await expect(fresh.store.deleteAll()).resolves.toStrictEqual({ ok: true });
    expect(fresh.store.getState()).toStrictEqual(ready(EMPTY));

    const blocked = setUp(SAVED_TEXT);
    blocked.storage.failures.getItem = 'rejects';
    await blocked.store.load();
    blocked.storage.failures = {};
    await expect(blocked.store.deleteAll()).resolves.toStrictEqual({ ok: true });
    expect(blocked.store.getState()).toStrictEqual(ready(EMPTY));
  });

  // Catches telling a student their record is gone while it is still there.
  const failures: [string, (storage: FakeStorage) => void][] = [
    ['removing throws', (storage) => (storage.failures.removeItem = 'throws')],
    ['removing rejects', (storage) => (storage.failures.removeItem = 'rejects')],
    ['the text is still there', (storage) => (storage.ignoresRemoval = true)],
    ['reading back throws', (storage) => (storage.failures.getItem = 'throws')],
    ['reading back rejects', (storage) => (storage.failures.getItem = 'rejects')],
  ];
  test.each(failures)('fails and leaves the state alone when %s', async (_, breakIt) => {
    const { storage, store } = await loaded(SAVED_TEXT);
    const before = store.getState();
    breakIt(storage);
    await expect(store.deleteAll()).resolves.toStrictEqual({ ok: false, reason: 'storage-failed' });
    expect(store.getState()).toBe(before);
  });

  test('a failed delete leaves damaged text and its state alone', async () => {
    const { storage, store } = await loaded(DAMAGED_TEXT);
    storage.ignoresRemoval = true;
    await store.deleteAll();
    expect(store.getState()).toStrictEqual({ state: 'damaged', text: DAMAGED_TEXT });
    expect(storage.text).toBe(DAMAGED_TEXT);
  });
});

describe('calls that overlap', () => {
  test('two changes without waiting are both kept', async () => {
    const { storage, store } = setUp();
    const results = await Promise.all([store.change(add(CS_225)), store.change(add(STAT_400))]);
    expect(results).toStrictEqual([{ ok: true }, { ok: true }]);
    expect(savedRecord(storage)).toStrictEqual({
      ...EMPTY, courses: [{ id: 1, ...CS_225 }, { id: 2, ...STAT_400 }],
    });
    expect(storage.mostAtOnce).toBe(1);
  });

  test('a mix runs one at a time, in the order it was asked for', async () => {
    const { storage, store } = setUp(SAVED_TEXT);
    const results = await Promise.all([
      store.load(),
      store.change(add(STAT_400)),
      store.deleteAll(),
      store.load(),
      store.change(add(CS_225)),
    ]);
    expect(results).toStrictEqual([undefined, { ok: true }, { ok: true }, undefined, { ok: true }]);
    // Only the course added after the delete is left.
    expect(savedRecord(storage)).toStrictEqual({ ...EMPTY, courses: [{ id: 1, ...CS_225 }] });
    expect(storage.calls).toStrictEqual([
      'getItem', 'getItem', 'setItem', 'removeItem', 'getItem', 'getItem', 'getItem', 'setItem',
    ]);
    expect(storage.mostAtOnce).toBe(1);
  });

  test('deleting last leaves nothing', async () => {
    const { storage, store } = setUp(SAVED_TEXT);
    await Promise.all([store.change(add(STAT_400)), store.deleteAll()]);
    expect(storage.text).toBeNull();
    expect(store.getState()).toStrictEqual(ready(EMPTY));
  });

  test('one failure does not affect the calls queued behind it', async () => {
    const { storage, store } = setUp(SAVED_TEXT);
    const gone = { id: 9, ...CS_225 };
    const results = await Promise.all([
      store.change({ kind: 'remove-course', original: gone }),
      store.change(add(STAT_400)),
    ]);
    expect(results).toStrictEqual([{ ok: false, reason: 'changed-elsewhere' }, { ok: true }]);
    expect(storage.mostAtOnce).toBe(1);
  });
});

describe('two stores sharing one storage, like two browser tabs', () => {
  test('each adds a course and both are kept', async () => {
    const { storage, store: first } = await loaded(null);
    const second = createRecordStore(storage);
    await second.load();
    await first.change(add(CS_225));
    await second.change(add(STAT_400));
    expect(codes(second)).toStrictEqual(['CS 225', 'STAT 400']);
    await first.load();
    expect(first.getState()).toStrictEqual(second.getState());
  });

  test('both edit one course, and the second is told', async () => {
    const { storage, store: first } = await loaded(SAVED_TEXT);
    const second = createRecordStore(storage);
    await second.load();
    const [original] = SAVED.courses;
    const edit = (grade: 'B' | 'C'): RecordChange => ({
      kind: 'edit-course', original, course: { ...CS_225, grade },
    });
    await expect(first.change(edit('B'))).resolves.toStrictEqual({ ok: true });
    await expect(second.change(edit('C'))).resolves.toStrictEqual({ ok: false, reason: 'changed-elsewhere' });
    const expected = { ...SAVED, courses: [{ id: 1, ...CS_225, grade: 'B' }] };
    expect(savedRecord(storage)).toStrictEqual(expected);
    expect(second.getState()).toStrictEqual({ state: 'ready', record: expected });
  });

  test('one deletes everything, and the other can no longer edit the old course', async () => {
    const { storage, store: first } = await loaded(SAVED_TEXT);
    const second = createRecordStore(storage);
    await second.load();
    await first.deleteAll();
    await expect(second.change({ kind: 'remove-course', original: SAVED.courses[0] })).resolves.toStrictEqual({
      ok: false, reason: 'changed-elsewhere',
    });
    expect(storage.text).toBeNull();
    expect(second.getState()).toStrictEqual(ready(EMPTY));
  });
});

describe('state and listeners', () => {
  // React reads the state again after every render, so a new object each time could loop.
  test.each<[string, string | null]>([
    ['ready', SAVED_TEXT],
    ['ready and empty', null],
    ['damaged', DAMAGED_TEXT],
    ['newer', NEWER_TEXT],
  ])('loading again while %s keeps the same object and stays quiet', async (_, text) => {
    const { store } = await loaded(text);
    const before = store.getState();
    const listener = jest.fn();
    store.subscribe(listener);
    await store.load();
    expect(store.getState()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  test('a refused change keeps the same object', async () => {
    const { store } = await loaded(SAVED_TEXT);
    const before = store.getState();
    await store.change(add({ ...CS_225, creditHours: 31 }));
    expect(store.getState()).toBe(before);
  });

  test('a real change gives a new object, and the old one is untouched', async () => {
    const { store } = await loaded(SAVED_TEXT);
    const before = store.getState();
    const listener = jest.fn(() => expect(store.getState()).not.toBe(before));
    store.subscribe(listener);
    await store.change(add(STAT_400));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(before).toStrictEqual(ready(SAVED));
  });

  test('damaged text that changes is a new state', async () => {
    const { storage, store } = await loaded(DAMAGED_TEXT);
    storage.text = 'other';
    await store.load();
    expect(store.getState()).toStrictEqual({ state: 'damaged', text: 'other' });
  });

  test('a listener that throws affects neither the save nor other listeners', async () => {
    const { storage, store } = await loaded(null);
    const other = jest.fn();
    store.subscribe(() => {
      throw new Error('broken listener');
    });
    store.subscribe(other);
    await expect(store.change(add(CS_225))).resolves.toStrictEqual({ ok: true });
    await expect(store.deleteAll()).resolves.toStrictEqual({ ok: true });
    storage.text = SAVED_TEXT;
    await expect(store.load()).resolves.toBeUndefined();
    expect(other).toHaveBeenCalledTimes(3);
  });

  test('stopping one listener leaves the others', async () => {
    const { store } = await loaded(null);
    const stopped = jest.fn();
    const kept = jest.fn();
    const stop = store.subscribe(stopped);
    store.subscribe(kept);
    stop();
    stop();
    await store.change(add(CS_225));
    expect(stopped).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  test('a listener can ask for another change without getting stuck', async () => {
    const { store } = await loaded(null);
    let second: Promise<unknown> | undefined;
    store.subscribe(() => {
      second ??= store.change(add(STAT_400));
    });
    await store.change(add(CS_225));
    await expect(second).resolves.toStrictEqual({ ok: true });
    expect(codes(store)).toStrictEqual(['CS 225', 'STAT 400']);
  });
});
