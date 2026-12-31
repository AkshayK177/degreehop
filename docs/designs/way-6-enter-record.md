# WAY-6: Enter courses and grades

Status: approved by Akshay on 2026-12-31. Part 1 is WAY-6. Part 2 is WAY-16 (ticket 12 in `docs/first-tickets.md`), and also waits for a visual design.

Changed during the build and approved by Akshay on 2026-12-31: the iPhone app saves with SQLite instead of Async Storage, Delete everything works even when the database is damaged, and the store checks a record before saving it. Section 8 lists these.

## 1. Problem

A student needs to enter their courses, GPA and GPA hours in a few minutes, and find them there next time. The record must stay on their device. A missing answer must stay missing, and a saved record must never disappear without the student being told.

## 2. Approach

Four small layers:

1. **Rules for the record** (`src/engine/saved-record.ts`): plain functions that turn typed text into values, apply one change, and read or write the saved text. No storage.
2. **The store** (`src/hooks/record-store.ts`): reads, saves and deletes that text. It is given its storage, so tests can pass a fake one.
3. **Device storage** (`src/hooks/device-storage.ts` and `.web.ts`): keeps the text on this iPhone or in this browser.
4. **The screen**: shows what the store holds and calls the first two.

The whole record is one piece of JSON under one key. It is a few kilobytes and always read together, so it doesn't need separate tables or columns.

**Storage: SQLite on iPhone**, through the new dependency `expo-sqlite`, **and the browser's `localStorage` on the web.** SQLite is a small database in one file. We use it because each save either happens completely or not at all. The reasons are in [`docs/decisions/way-6-record-storage.md`](../decisions/way-6-record-storage.md).

**Every change re-reads first.** The store reads the latest saved record, applies one change, then writes. A second browser tab can't overwrite the first tab's work with an old copy.

### Two pull requests

The numbers below are the criteria of the original ticket, before it was split. WAY-6 and WAY-16 now have their own numbering.

| Criterion | Part 1: saving, no screen | Part 2: the entry screen |
| --- | --- | --- |
| 1. Add, edit, remove | The functions | The form, with every grade offered |
| 2. Same course, any spelling | Done here | Shows the tidied code |
| 3. Where taken | Saves `not-answered` | Asks, with nothing preselected |
| 4. GPA without courses | Reads and saves the values | Fields and explanations |
| 5. Still there after reopening | Store and hook, tested with fake storage | **Proved here**, on a real iPhone or simulator and in a browser |
| 6. School and version | Done here | Shows the school as text |
| 7. Delete everything | Deletes and confirms it is gone | Button and confirmation |
| 8. Nothing sent | | QA watches network activity |
| 9. VoiceOver and keyboard | | Done here |
| 10. Replace the starter | | Done here |

Part 1 alone doesn't prove criterion 5. Part 2 also waits for Akshay's visual design.

## 3. Shared contract

### The record: `src/engine/saved-record.ts`

```ts
import type { RecordCourse, RecordGrade, StudentRecord, WhereTaken } from './student-record';

export const RECORD_VERSION = 1;
/** Must match `school` in the UIUC rule files. */
export const RECORD_SCHOOL = 'University of Illinois Urbana-Champaign';
export const MAX_CREDIT_HOURS = 30;
export const TERM_SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
export type TermSeason = (typeof TERM_SEASONS)[number];

/** Always complete. If either half is unknown, the whole term is null. */
export type Term = { season: TermSeason; year: number };

/** In all of these, null means not entered. It never means 0. */
export type CourseDetails = RecordCourse & { creditHours: number | null; term: Term | null };
export type SavedCourse = CourseDetails & { id: number };
export type GpaTotals = { cumulativeGpa: number | null; gpaHours: number | null };

export type SavedRecord = GpaTotals & {
  version: typeof RECORD_VERSION;
  school: typeof RECORD_SCHOOL;
  courses: SavedCourse[];
};

// 1. From the form. Number fields hold the text exactly as typed.
export type CourseForm = {
  code: string;
  grade: RecordGrade | null;
  whereTaken: WhereTaken;
  creditHours: string;
  season: TermSeason | null;
  year: string;
};
export type GpaForm = { cumulativeGpa: string; gpaHours: string };
export type FormResult<Form, Value> =
  | { ok: true; value: Value }
  | { ok: false; problems: { input: keyof Form; message: string }[] };
export function readCourseForm(form: CourseForm): FormResult<CourseForm, CourseDetails>;
export function readGpaForm(form: GpaForm): FormResult<GpaForm, GpaTotals>;

// 2. Changing the record. `original` is what the student was looking at.
export type RecordChange =
  | { kind: 'add-course'; course: CourseDetails }
  | { kind: 'edit-course'; original: SavedCourse; course: CourseDetails }
  | { kind: 'remove-course'; original: SavedCourse }
  | { kind: 'set-gpa'; original: GpaTotals; totals: GpaTotals };
export function emptyRecord(): SavedRecord;
/** Returns null if `original` no longer matches the record. */
export function applyChange(record: SavedRecord, change: RecordChange): SavedRecord | null;

// 3. To and from saved text.
export type ParsedRecord =
  | { state: 'ok'; record: SavedRecord }
  | { state: 'newer' }
  | { state: 'damaged' };
export function serializeRecord(record: SavedRecord): string;
export function parseRecord(text: string): ParsedRecord;

// 4. For the existing engine functions.
export function toStudentRecord(record: SavedRecord): StudentRecord;
/** null means ask the student for what's missing. Never fill it with 0. */
export function toGpaInput(
  record: SavedRecord,
): { currentGpa: number | null; completedHours: number } | null;
```

No function changes its input, and none throws for valid typed input. `applyChange` trusts its types: it throws if a course has no `term` field, and the store catches that. `parseRecord` never throws, whatever the text.

**Turning text into numbers.** Trim it. Blank gives `null`. Otherwise it must match `^(?:\d+(?:[.,]\d*)?|[.,]\d+)$`; change a comma to a point (some iPhone regions type a comma), then use `Number`. Nothing is rounded. Too many decimal places is a problem to fix, not something to trim. `3.670` is stored as the number `3.67`, the same value. A GPA stops at 10 decimal places because beyond about 15 digits a computer would round it silently: `3.66999999999999999` would become 3.67.

`problems` lists every problem in the form's field order, at most one per input:

| Input | Allowed | Message |
| --- | --- | --- |
| `code` | `normalizeCourseCode` accepts it, and its result is saved | Enter a course code such as STAT 400. |
| `creditHours` | Blank, or 0 to 30 with up to 2 decimals | Enter credit hours as a number from 0 to 30, with up to 2 decimal places. |
| `season` | Chosen if a year is entered | Choose a season, or clear the year. |
| `year` | Blank with no season | Enter a year, or clear the season. |
| `year` | Four digits, 1950 to 2100 | Enter a four-digit year such as 2026. |
| `cumulativeGpa` | Blank, or 0 to `MAX_GPA` with up to 10 decimals | Enter your cumulative GPA as a number from 0 to 4, with up to 10 decimal places. |
| `gpaHours` | Blank, or 0 to `MAX_HOURS` with up to 2 decimals | Enter your GPA hours as a number from 0 to 1,000, with up to 2 decimal places. |
| `gpaHours` | Not 0 when a GPA is entered | You can't have a GPA with 0 GPA hours. Correct the hours or clear the GPA. |

An invalid year gives only the `year` problem. Only `code` is required. `1,000` hours is rejected because it has three decimals once the comma is read as a point, so it can't quietly become 1.

**Course ids.** A new course goes last, with an id one above the highest in the record, or 1. An edit keeps the id and the position. The same course can be entered twice, because students retake courses, so edit and remove use the id and never the code.

**`applyChange` compares every field of `original`.** If the course was changed or removed in another tab, it returns `null` instead of overwriting. This also makes a reused id harmless.

**`parseRecord`** checks in this order:

1. Not JSON, or not an object: `damaged`.
2. `version` is a whole number above 1: `newer`.
3. Anything else that doesn't match `SavedRecord` exactly: `damaged`. That covers a wrong or missing field, an unknown field, a value outside the table's ranges, a code that isn't already normalized, and an id that repeats or isn't a whole number of 1 or more. Decimal places and the "GPA with 0 hours" row aren't checked here.

Unknown fields are refused because the next save would silently drop them. **A change to the format raises `RECORD_VERSION`** and adds a step here that upgrades older records. Adding a school counts as a change.

**`toStudentRecord`** copies `cumulativeGpa` and each course's `code`, `grade` and `whereTaken`, in order. **`toGpaInput`** returns `null` when `gpaHours` is `null`, or when it is above 0 and the GPA is `null`. WAY-7 adds the target and planned hours, and must check that `record.school` equals `rule.school` before calling `checkRecord`.

### The store: `src/hooks/record-store.ts`

```ts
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
export function createRecordStore(storage: TextStorage): RecordStore;
```

Calls run one at a time, in order, and never reject. Creating the store reads nothing, and `load` never writes.

| `change` finds | Result | State afterward |
| --- | --- | --- |
| Reading fails | `storage-failed` | `unavailable` |
| Saved text is damaged or newer | `not-readable`. **Nothing is written.** | `damaged` or `newer` |
| `applyChange` returns `null` | `changed-elsewhere` | `ready`, with the latest record |
| **[build]** The new record can't be saved and read back as the same values, or building it throws | `storage-failed`. **Nothing is written.** | `ready`, with the record as last saved |
| Writing fails | `storage-failed` | `ready`, with the record as last saved |
| Success | `ok: true` | `ready`, with the new record |

**[build]** Added during the build, and approved by Akshay on 2026-12-31 in all three parts: checking that the new record can be read, comparing the values, because JSON silently turns `NaN` and `Infinity` into `null`, and catching an error while the record is built. `applyChange` trusts the values it is given, so without this check, a value that skipped the form readers could make the whole record unreadable.

`deleteAll` works from any state. It removes the key, then reads it back. Only `null` counts as deleted, and the state becomes `ready` with an empty record. Otherwise it returns `storage-failed` and leaves the state alone.

### Device storage: `src/hooks/device-storage.ts` and `src/hooks/device-storage.web.ts`

Each file has one export, and Expo picks the right file for each platform:

```ts
export const deviceStorage: TextStorage;
```

Importing either file does nothing until a method is called. **The web file must never import `expo-sqlite`**, because its web version needs extra setup and server headers. It is three `async` functions around `window.localStorage`, so an error becomes a rejected promise.

**The iPhone file** keeps one connection to `degreehop.db`, opened with the default options and folder. It uses only `openDatabaseAsync` and `deleteDatabaseAsync` from `expo-sqlite`, and `execAsync`, `getFirstAsync`, `runAsync` and `closeAsync` on the database.

*Calls run one at a time, in order.* A failed call rejects and doesn't block the next. This matters because closing the database during another call would break that call.

*Getting ready.* Before its work, each call makes sure of two things:

1. **There is a connection.** If not, open one and keep it at once. If opening rejects, keep nothing, so the next call opens again.
2. **It is set up.** Run the three steps below in order, then remember that it's done. If one fails, reject but **keep the connection**. The next call repeats the setup without opening again.

```ts
await db.execAsync('PRAGMA secure_delete = ON'); // Overwrite old text with zeros
const row = await db.getFirstAsync<{ secure_delete: number }>('PRAGMA secure_delete'); // Throw unless 1
await db.execAsync(
  'CREATE TABLE IF NOT EXISTS saved_text (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
);
```

Never open a second connection or drop one without closing it. Expo counts each open, and refuses to delete the file while any connection is open.

*The methods.* Values are passed as separate arguments after the SQL, never joined into it.

| Method | SQL | Result |
| --- | --- | --- |
| `getItem` | `SELECT (SELECT value FROM saved_text WHERE key = ?) AS value` with `getFirstAsync` | `row.value`, which is `null` when nothing is saved. This always gives one row, so throw if there is none. |
| `setItem` | `INSERT INTO saved_text (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value` with `runAsync` | Throw unless `changes` is 1 |
| `removeItem` | `DELETE FROM saved_text WHERE key = ?` with `runAsync` | See below. Removing nothing is fine. |

*`removeItem` must work even if the database is damaged:*

1. **Normal delete.** Get ready, delete the row, then read it back as `getItem` does. If all of that works and gives `null`, resolve. Otherwise go on, whatever failed.
2. **Close** the connection, if there is one. If closing fails, reject and keep the connection, so a later call can try again. Otherwise forget the connection and its setup.
3. **Delete the file** with `deleteDatabaseAsync('degreehop.db')`. If this fails, remember the error and go on. Step 4 decides, because a file that was already missing also gives an error.
4. **Start fresh.** Get ready again, which creates an empty file, and read the key. If that gives `null`, resolve. If it fails or gives text, reject, with step 3's error if there was one.

So it resolves only after a real read finds nothing, and the next `getItem` works and returns `null`. Expo ignores a failure to delete SQLite's temporary journal file, but SQLite tries to remove a leftover journal when step 4 first reads the empty database. If both fail, old text could stay in that file, and neither reports it. We accept this rare limit.

If step 3 works but step 4 fails, the record is gone and we still reject. That is the safe mistake. Trying again is harmless.

### The hook: `src/hooks/use-student-record.ts`

```ts
export function useStudentRecord(): { state: RecordState } & Pick<
  RecordStore,
  'load' | 'change' | 'deleteAll'
>;
```

It creates one shared store with `deviceStorage`, imported from `@/hooks/device-storage`, and reads its state with `useSyncExternalStore`. The server snapshot is `{ state: 'loading' }`. It calls `load` in an effect, because pages are built in Node.js, where `localStorage` doesn't exist. On the web it also listens for the window's `storage` event and calls `load` when `key` is `RECORD_KEY` or `null`, so other tabs update.

### Example

In: `readGpaForm({ cumulativeGpa: '3.666', gpaHours: '45' })` and `readCourseForm({ code: 'cs-225', grade: 'A', whereTaken: 'taken-here', creditHours: '4', season: 'fall', year: '2025' })`, each saved with `change`. Out, as saved text (spaced here for reading):

```json
{
  "version": 1,
  "school": "University of Illinois Urbana-Champaign",
  "cumulativeGpa": 3.666,
  "gpaHours": 45,
  "courses": [
    { "id": 1, "code": "CS 225", "grade": "A", "whereTaken": "taken-here",
      "creditHours": 4, "term": { "season": "fall", "year": 2025 } }
  ]
}
```

`toStudentRecord` gives `{ cumulativeGpa: 3.666, courses: [{ code: 'CS 225', grade: 'A', whereTaken: 'taken-here' }] }`. `toGpaInput` gives `{ currentGpa: 3.666, completedHours: 45 }`.

### What the screen must do (part 2)

This is behavior and wording. The visual design decides the look.

- **School:** shown as text. No picker.
- **Grades:** offer every value in `RECORD_GRADES`, plus Not entered. Letters show as they are. The rest: `credit` is "Credit or pass, no letter grade," `no-credit` is "No credit," `withdrawn` is "Withdrawn or audited," `in-progress` is "In progress or incomplete."
- **Where did you take this course?** "At University of Illinois Urbana-Champaign" or "Transfer credit, or exam credit such as AP." Nothing is preselected, and the answer can be cleared. A student can save without answering, and the list then says "Where taken: not answered."
- **Cumulative GPA:** "Your average so far at this school. Enter every decimal place your school record shows."
- **GPA hours:** "The credit hours that count toward your GPA. Pass/fail, transfer and exam credit usually don't count. Your school record may list this total. If you have none yet, enter 0. If you aren't sure, leave it empty." Always show "Not entered" and 0 differently.
- **Privacy, before the first field:** "Your courses and grades are saved on this device, and DegreeHop never receives them. If you back up your device, for example to iCloud, your backup may include them." On the web, add: "Your browser may delete them. Safari can do this after 7 days of use without a visit here. On a shared computer, delete everything when you finish."
- **Delete everything:** ask "Delete all your courses, GPA and hours from this device? You can't undo this. Backups you already made aren't changed." Build the question into the screen, because `Alert.alert` does nothing on the web. When the state is `unavailable`, ask this instead: "We couldn't open your saved record, but it may still be readable later. Delete it from this device anyway? You can't undo this. Backups you already made aren't changed." If deleting fails, say "We couldn't confirm that your record was deleted. It may still be on this device. Try again."
- **Editing one course, GPA or hours:** save only when the student presses Save, and disable the button while saving. If saving fails, keep what they typed on the screen.

| State or result | What the student reads | Actions |
| --- | --- | --- |
| `loading` | Loading your record. | None. Don't show an empty form. |
| `damaged` | We found your saved record but couldn't read it. We haven't changed it. | Show the saved text so it can be copied; Try again; Delete everything |
| `newer` | Your record was saved by a newer version of DegreeHop. Update or reload to open it. We haven't changed it. | Try again; Delete everything |
| `unavailable` | We couldn't open your saved record, so nothing can be saved right now. It may still be readable later. | Try again first; then Delete everything, with its own warning above |
| `storage-failed` from `change` | We couldn't save that. Your last saved record hasn't changed. | Try again |
| `changed-elsewhere` | This changed in another tab. Check the latest version and try again. | Keep the typed values; show the latest record |
| `not-readable` | Show the message for the new state. | |

- **Nothing leaks:** never put a code, grade, GPA or hours in a web address, log or error report. Turn off autocorrect and spell check on typed fields, because some browsers send that text to a spelling service.
- **VoiceOver and keyboard:** every field has a visible label that is also read aloud. Problems are read aloud, and focus moves to the first one. Each Edit and Remove button names its course and term, so two attempts can be told apart. After a save, removal or closed confirmation, focus goes somewhere sensible. Everything works with Tab, Enter, Space and Escape.

## 4. Files

| Part | Agent | File | Work |
| --- | --- | --- | --- |
| 1 | main session | `package.json`, `package-lock.json` | `npx @expo/agent-cli install expo-sqlite`, and remove Async Storage |
| 1 | main session | `app.json` | Remove `ios.infoPlist`. The installer adds the plugin line `expo-sqlite`, which changes nothing without options. |
| 1 | backend | `src/engine/saved-record.ts` | The record |
| 1 | frontend | `src/hooks/record-store.ts`, `src/hooks/use-student-record.ts` | The store and hook |
| 1 | frontend | `src/hooks/device-storage.ts`, `src/hooks/device-storage.web.ts` | Device storage |
| 1 | qa | `tests/engine/saved-record.test.ts`, `tests/hooks/record-store.test.ts`, `tests/hooks/use-student-record.test.ts`, `tests/hooks/device-storage.test.ts`, `tests/hooks/device-storage.web.test.ts` | Section 6 |
| 2 | frontend | `src/app/index.tsx`, `src/app/_layout.tsx`, new files in `src/components/` | The screen |
| 2 | frontend | Delete `src/app/explore.tsx`; `src/components/` files `animated-icon*`, `app-tabs*`, `hint-row.tsx`, `web-badge.tsx` and `ui/collapsible.tsx` if unused; and the starter images only they use | Starter removal. Keep `external-link.tsx` for WAY-7, and keep every image `app.json` names. |
| 2 | main session | `README.md`; delete `scripts/reset-project.js` and its line in `package.json` | Starter removal. That script can delete `src/`. |
| 2 | qa | Manual checks in section 6 | |

**No folder ownership changes.** The store isn't pure, so it can't go in `src/engine/`. `src/hooks/` already belongs to frontend, and a new `src/storage/` would need changes to `CLAUDE.md` and an agent file for one small file. No existing engine file changes.

## 5. Edge cases

- **Missing values:** grade, GPA, GPA hours, credit hours and term can each be `null`. This also covers WAY-14, which must leave unreadable values empty. An import can use the same `add-course` change, so hand entry stays as it is.
- **Repeated courses:** saved separately. `checkRecord` already decides what they mean.
- **Transfer or exam credit:** often has no letter or term. Use `credit` and leave the term empty.
- **Zero credit hours:** allowed for a course.
- **0 GPA hours with no GPA:** a new student. `toGpaInput` passes 0 along, and `gpaNeeded` handles it.
- **Unknown courses:** any well-formed code is saved. We don't check that the course exists.
- **Two tabs saving in the same instant:** one could still win. This needs two saves within milliseconds, so we accept it.
- **A damaged database on iPhone:** reading fails, so the state is `unavailable`, not `damaged`, and nothing is overwritten. The student can try again or delete everything.
- **Known limit on iPhone:** a database file cut to zero length would look like an empty record. We know of no normal way that happens.
- **Browser data cleared, or the app removed:** the record is gone unless a device backup has it.

## 6. How to test it

**By hand:** use the example record, with an approved copy of the sample rule (WAY-5, section 6) and its 3.67 minimum.

- `checkRecord`: 3.666 is below 3.67, so `cumulative-gpa` is `not-met`. CS 225 is 1 of 2, so `cs-courses` is `not-met`.
- `gpaNeeded` with 15 planned hours: 3.67 × 60 = 220.2 points needed, minus 3.666 × 45 = 164.97, leaves 55.23. Divided by 15, that is 3.682: `reachable`, shown as `3.68`.

**Part 1, numbers:**

| Typed | GPA | GPA hours | Credit hours |
| --- | --- | --- | --- |
| blank or spaces | `null` | `null` | `null` |
| `0` | 0 | 0 | 0 |
| `3.666`, `3,666` | 3.666 | problem | problem |
| ` 3.670 ` | 3.67 | problem | problem |
| `3.`, `.5` | 3, 0.5 | 3, 0.5 | 3, 0.5 |
| `3.6666666667` | the same | problem | problem |
| `3.66999999999999999` | problem | problem | problem |
| `4.01` | problem | 4.01 | 4.01 |
| `30.5` | problem | 30.5 | problem |
| `1,000` | 1 | problem | problem |
| `1000` | problem | 1000 | problem |
| `-1`, `1e2`, `3 .5`, `abc` | problem | problem | problem |

Test each field alone, with the other blank. Then test GPA `3.5` with hours `0` (problem on `gpaHours`), GPA blank with hours `0` (fine), and GPA `3.5` with hours blank (fine, and `toGpaInput` is `null`).

**Part 1, the rest:**

- Every `RECORD_GRADES` and `WHERE_TAKEN` value survives saving and reading, and so does a course with everything empty except its code.
- `cs225`, `CS 225` and `CS-225` are all saved as `CS 225`.
- `RECORD_SCHOOL` equals `school` in the UIUC rule file.
- Enter CS 225 twice, then edit and remove the second. The first is unchanged.
- An edit or removal whose `original` differs in any one field gives `null`.
- `parseRecord`: `''`, `[]`, `null`, a missing field, an unknown field, a repeated id, GPA 5, code `cs225` and version `0` or `"1"` are `damaged`. `{"version":2}` is `newer`.
- Store: each row of the `change` table, including a new course with code `cs225`, credit hours 31 or no `term` field, and a GPA of `NaN` or `Infinity`, which must leave the saved text identical. Check that damaged and newer text is identical afterward.
- Two stores sharing one fake storage: each adds a course, and both are kept. Both edit the same course, and the second gets `changed-elsewhere`.
- Two `change` calls without waiting between them are both kept.
- `deleteAll` leaves the key `null`, and returns `storage-failed` if removing fails or the text is still there.
- The hook, using the real `device-storage.web.ts`.
- `npx expo export -p web` still finishes, and nothing in `dist/` mentions `wa-sqlite`, SQLite's web version.

**Part 1, device storage.** Mock `expo-sqlite` with a fake that has the six functions named in section 3. Have it recognize SQL by its first words, count open connections, and refuse to delete the file while one is open, as Expo does. The web file is tested with a fake `localStorage`: each method passes its values through, and an error becomes a rejection.

| Case | Expected |
| --- | --- |
| Save, read, replace, read | The latest text. `openDatabaseAsync` was called once. |
| Nothing saved | `getItem` gives `null` |
| Several calls at once, on first use | One open, and the calls run in order |
| Opening fails, then works | The first call rejects. The next opens again and works. |
| A setup step fails, or `secure_delete` reads 0, then works | The first call rejects. The next repeats the setup on the same connection. |
| A read fails, or gives no row | `getItem` rejects, never `null`. The next call still works. |
| `setItem` changes 0 rows | Rejects |
| Remove, normally or with nothing saved | Resolves. The file isn't deleted. |
| Remove: the row delete fails, the read back fails, or it still gives text | Closes, deletes the file, reopens, in that order. Resolves, and `getItem` gives `null`. |
| Remove: opening fails at first, then works in step 4 | No close. Deletes the file, reopens, resolves. |
| Remove: setup fails because of damage | Closes, deletes the file, reopens, resolves |
| Remove: closing fails | Rejects, and the file isn't deleted. A later remove works on the same connection. |
| Remove: deleting the file fails because it is missing | Resolves if step 4 reads `null` |
| Remove: deleting the file fails, and step 4 fails or still finds text | Rejects with the file error |
| Remove: the file is deleted, but step 4 fails | Rejects. A later remove works. |

The fake can't prove what Expo's SQLite does on iPhone. QA checked that on a simulator during part 1 (section 9). Part 2 repeats it in a DegreeHop build, because Expo Go uses its own copy of SQLite.

**Part 2, in a DegreeHop build on the iPhone simulator:** replace `degreehop.db`, in the app's `Documents/SQLite` folder, with a file of random text. Expect `unavailable`, then Delete everything, then a working empty record that saves and survives reopening. Separately, save a course, delete everything normally, close the app, and search every `degreehop.db*` file for the course code: it must not be there.

**Part 2, by hand on web and iPhone:** close and fully reopen, then find the record. Delete, reopen, and find nothing. Try two tabs, blocked browser storage, a damaged value and a `{"version":2}` value. Use only a keyboard, then only VoiceOver. On the exported website, watch the browser's network panel while adding, editing and deleting: no request may contain a code, grade, GPA or hours. Do the same on iPhone, ignoring the development server. QA should confirm which tool can watch iPhone traffic before starting.

## 7. Alternatives

- **Async Storage.** The first choice, with one version for both platforms. Rejected during the build, because on iPhone a failed read, a failed save or a crash could lose or duplicate a record. The [comparison](../decisions/way-6-iphone-storage-options.md) has the details.
- **Expo FileSystem on iPhone.** Already installed with Expo, but it doesn't write safely in one step, so we'd have to write our own protection against a half-saved file.
- **SQLite on the web too.** It needs extra Metro setup and special server headers, and `localStorage` is enough.
- **Save the GPA as text.** Keeps `3.670` exactly, but every use would have to convert it. The number has the same value.

## 8. Akshay's decisions

All made on 2026-12-31. No questions are open.

1. **Storage:** SQLite on iPhone and `localStorage` on the web. This replaces the earlier approval of Async Storage. It adds `expo-sqlite` 58.0.20 (MIT, 31 MB before building) and `await-lock` 2.2.2 (MIT, 14 KB).
2. **Backups:** the student's own iPhone backup may include the record, and the screen says so. SQLite's folder is included by default, so this needs no setting.
3. **Delete everything must work when the database is damaged,** by deleting the whole file.
4. **The save check:** the store refuses to save a record that can't be read back, that would change when read back, or that causes an error while it is built.

## 9. What was checked

All on 2026-12-31.

| Fact | Where |
| --- | --- |
| SQLite is included in Expo Go, and what its web version needs; FileSystem lists no web support | Local SDK 58 docs |
| Expo counts opens, closes only at zero, and keeps the connection if closing fails. Deleting refuses while a connection is open, gives an error for a missing file, and ignores a failure to delete the journal. | `SQLiteModule.swift` and `DatabaseFileUtils.swift` in `node_modules/expo-sqlite/ios` |
| With `runAsync` and `getFirstAsync`, every SQLite result except success, a row or "done" becomes an error | `SQLiteResult.swift` and `NativeStatement.swift`, same folder |
| SQLite tries to remove a leftover journal when the database is empty. `secure_delete` is off unless turned on. | `vendor/sqlite3/sqlite3.c` in the same package |
| Licenses and sizes | npm registry |
| FileSystem's iPhone write isn't done in one step; `Alert.alert` is empty on the web | Installed source in `node_modules` |
| Static pages are built in Node.js without `localStorage` | Local docs, `static-rendering.md` |
| Backups leave out only temporary and cache folders by default | [Apple](https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup) |
| Safari's 7-day limit | [WebKit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), from 2020. Not checked against current Safari. |

**Run by QA** with made-up courses, in Expo Go on an iPhone simulator with real SQLite:

- A record survived closing the app fully and reopening it.
- After Delete everything, the app's `Documents` folder held no trace of the deleted courses.
- A damaged database file gave `unavailable`, never an empty record. Delete everything then worked, and new courses saved.
- The app was closed during repeated saves 25 times. It always reopened with a complete record, old or new.

QA also confirmed that the web export contains no SQLite.

**Still untested:** a real iPhone, a DegreeHop build instead of Expo Go, a sudden power loss, a full disk, restoring from a backup, and the app's final size.
