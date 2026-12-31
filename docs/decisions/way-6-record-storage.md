# Where a student's record is saved

Status: approved by Akshay on 2026-12-31. The iPhone part changed the same day, from Async Storage to SQLite, before any student had saved anything.

## Choice

Save the record as one piece of JSON with a version number.

- **On iPhone:** in a SQLite database file, through `expo-sqlite` 58.0.20 (MIT).
- **On the web:** in the browser's `localStorage`, with no library.

## Why

- **Each SQLite save happens completely or not at all.** If a save fails or the app closes partway through, the last good record should still be there. QA tested closing the app on a simulator.
- **A failed read is an error,** never an empty record.
- **Deleted text can be overwritten** with SQLite's `secure_delete` setting. Expo's guide suggests two options we avoid because deleted grades could remain on the phone: `expo-sqlite/kv-store` never turns that setting on, and WAL mode keeps recent text in a second file.
- **The website needs no server headers,** so any static host works. SQLite stays out of the web version.
- **It works in Expo Go.**

Async Storage was the first choice, but its iPhone code could lose or duplicate a record. The [comparison](way-6-iphone-storage-options.md) covers all three options.

## What we accept

- **A larger iPhone app.** The package is 31 MB before building. We don't know the final difference yet.
- **Two small files to maintain,** one for each platform.
- **It isn't encrypted by the library.** Someone who can use the unlocked device or browser profile can read it.
- **iPhone backups may include it.** Akshay chose to allow this and tell the student.
- **Browsers can delete it.** Safari may do so after 7 days of use without a visit. Every kind of storage a website can write to has this limit, so another library wouldn't fix it.
- **A sudden power loss is untested.** SQLite is designed to survive one, but no software can fully protect against a disk that reports data as saved too early.
- **A badly damaged database can't be repaired.** The student can try again or delete everything, which removes the whole file and starts fresh. Nothing is replaced without asking.

## Why it is hard to undo

Once students have saved records, moving to another method means reading the old place, writing the new one and only then deleting the old copy. The version number and the small `TextStorage` type keep that change in one place.

## What would make us reconsider

- The record grows to thousands of entries, or needs searching.
- Students report lost records.
- Expo stops supporting `expo-sqlite`, or it makes the app too large.
- Akshay decides the record must be encrypted.
