# Where the iPhone app saves a student's record: options

Status: Akshay chose option B on 2026-12-31, with one addition: Delete everything must still work when the database is damaged. This page records the comparison. The exact contract is in the [WAY-6 design](../designs/way-6-enter-record.md), which wins if the two differ.

## Problem

We chose Async Storage partly because it writes each file in one step. That is true, but one save can touch two files, and the library keeps its own list of them in memory. Reading its iPhone code (2.2.0) showed four ways that goes wrong:

1. **A failed read looks like an empty record next time.** The next save would then replace the real one. This affects records over 1,024 characters, about 8 courses.
2. **A failed save is remembered as if it worked.** The next change builds on a record that was never saved.
3. **When a record shrinks to 1,024 characters or fewer,** the old file is deleted before the new text is safely written.
4. **Delete ignores a file it couldn't remove,** so we could say the grades are gone while they are still on the phone.

The website isn't affected. No student has saved anything, so changing now costs little.

## Recommendation: B, SQLite on iPhone and `localStorage` on the web

SQLite is a small database that lives in one file. Each save is a **transaction**: it either happens completely or not at all. That is the promise we need, and it's better to use well-tested code for it than to write our own.

| | A. Async Storage with workarounds | B. SQLite on iPhone | C. Expo FileSystem on iPhone |
| --- | --- | --- | --- |
| 1. Failed read | Fixed: after any failed read, refuse to read or save until the app restarts | Fixed: a failed read is an error, every time | Fixed: a failed read is an error, every time |
| 2. Failed save | Mostly fixed: put the old text back in the library's memory | Fixed: a failed save is undone | Fixed, if we write a new file and rename it only when complete |
| 3. Shrinking record | Fixed: pad the text past 1,024 characters | Doesn't apply | Doesn't apply, with the same steps as above |
| 4. Delete | Mostly fixed: overwrite with blanks, then remove | Fixed, with SQLite's `secure_delete` setting on | Fixed: a failed delete is an error |
| **What remains** | A damaged index file, or a missing record file, still looks empty. A crash during the first long save can leave a file that delete never finds. | A database file cut to zero length would look empty. We know of no normal way that happens. | A sudden power loss could leave an empty or partial file, because nothing forces the text onto the disk first |
| Our code | About 50 lines that depend on the library's internals | About 35 lines | About 45 lines, with several crash cases to explain |
| New package | None | `expo-sqlite` 58.0.20: MIT, 31 MB before building. Also `await-lock`: MIT, 14 KB. | None. `expo` already installs it, but we should list it in `package.json`. |

**Why not A?** Four workarounds would each depend on how one version of the library behaves inside, and an empty-looking record is still possible.

**Why not C?** It is the smallest, and a good second choice. But its write isn't done in one step, and its "move and overwrite" deletes the old file before moving the new one. We'd have to build a safe order ourselves: write a temporary file, check it, rename it, then delete the old one. SQLite already does this and also asks iPhone to put the data on disk.

**What B costs:** a larger app (we don't know by how much until it is built) and two small files, one for each platform. If the database file is ever damaged, the student is told we couldn't open their record. They can try again or delete everything, which removes the whole file. The record is never silently replaced.

## How B works

`src/hooks/device-storage.ts` (iPhone) and `src/hooks/device-storage.web.ts` each export `deviceStorage: TextStorage`. The engine, `TextStorage` and the store's behavior don't change. Section 3 of the design has the SQL and the exact steps.

- **Don't use Expo's ready-made `expo-sqlite/kv-store`.** It never turns on `secure_delete`, so deleted text could stay inside the file, and it gives us no way to turn it on.
- **Keep SQLite's default journal.** Don't switch on WAL, which keeps recent text in a second file. The default journal holds old text only while a save is running, then is deleted.
- **After a delete,** the database file stays, with the old text overwritten by zeros. This also happens each time a record is edited.
- **Web:** three async functions around `window.localStorage`, the same as today. Async means an error is reported as a failed promise.

**Does the platform file avoid SQLite's web setup?** By design, yes. Expo builds a separate bundle for each platform and picks `.web.ts` for the website, including the static export. This project already does that with `use-color-scheme.web.ts`. The extra Metro setup and server headers are needed only if SQLite is in the web bundle. Check this after installing: nothing in `dist/` may mention `wa-sqlite`, SQLite's web version.

**Backups:** the file is in the app's `Documents/SQLite` folder. Apple excludes only temporary and cache folders by default, so your decision to allow backups holds with **no** setting in `app.json`.

## What was checked, and what wasn't

**Read in the source:**

- **Async Storage 2.2.0:** all four problems, in the installed code.
- **`expo-file-system` 58.0.18:** the write, move, rename and delete code, in the installed code.
- **`expo-sqlite` 58.0.20,** on unpkg first, then in the installed code: it sets no journal, sync or `secure_delete` option. Its build settings don't turn on `secure_delete` either. Every failed statement throws an error.

**Read in documentation:** SQLite's [settings](https://www.sqlite.org/pragma.html) and [crash behavior](https://www.sqlite.org/atomiccommit.html), Apple's [backup rules](https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup), and Expo's SDK 58 docs, which say SQLite is included in Expo Go.

**Not checked when this was written.** QA has since tested some of these. See section 9 of the [WAY-6 design](../designs/way-6-enter-record.md).

- That the web export builds and leaves SQLite out
- The size added to the iPhone app
- Closing the app during a save, a full disk, and a real power loss. SQLite's own docs say no software can fully protect against a disk that reports data as saved too early.
- That deleted text is really gone from the file. QA can check this on the simulator by searching the database file for a course code after a delete.
- Restoring from a backup

No option can remove copies from backups the student has already made, and none adds encryption of its own.
