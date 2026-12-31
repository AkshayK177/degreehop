# WAY-5: Check a student's record against one major

Status: approved by Akshay on 2026-12-30, with three changes, all included below:

1. Where a course was taken can be "not answered," and an unanswered course never counts as `yes`.
2. A GPA exactly at the minimum is still Met, but the reason asks for every decimal place.
3. A later stand-in (CS 241) counts only if the earlier one (CS 233) does.

Parts marked **[build]** are clarifications added during the build. They came after the first approval. Akshay approved them separately on 2026-12-30. Section 9 lists them.

## 1. Problem

A student enters their courses and cumulative GPA. The engine must say, for each requirement, whether it is met, not met or something to check with an advisor, and why. It must never turn missing or unclear information into "met" or "not met."

## 2. Approach

One pure function, `checkRecord`, takes a rule and a record. It has no network, storage, clock or new dependency.

**The main idea:** decide whether each course counts (`yes`, `no` or `maybe`), then count.

| Count | Outcome |
| --- | --- |
| `yes` courses ≥ courses needed | `met` |
| `yes` + `maybe` courses ≥ courses needed | `needs-advisor` |
| anything less | `not-met` |

So an unclear course matters only when it could change the answer.

**GPA** uses a plain `gpa >= minimum`, with no rounding. Both numbers are stored as typed, not calculated, so 3.67 equals 3.67 exactly and 3.666 stays below it. WAY-4's allowance isn't needed. If a later ticket passes in a calculated GPA, revisit this.

**A rule that isn't `approved`** stops everything first: the requirements are listed, and nothing is calculated.

## 3. Shared contract

### The record: `src/engine/student-record.ts`

```ts
import { MIN_GRADES } from './rule-types';

export const RECORD_GRADES = [
  ...MIN_GRADES,
  'F',
  'credit',      // Passed with no letter: CR, PS, or transfer and exam credit without a grade
  'no-credit',   // Finished without credit: NC or U
  'withdrawn',   // W, or audited
  'in-progress', // Also incomplete (I) and deferred (DFR)
] as const;
export type RecordGrade = (typeof RECORD_GRADES)[number];

export const WHERE_TAKEN = [
  'taken-here',       // At the school whose rule is being checked
  'transfer-or-exam', // Transfer credit, or credit from an exam such as AP
  'not-answered',     // The student hasn't said. Never treat this as taken here.
] as const;
export type WhereTaken = (typeof WHERE_TAKEN)[number];

export type RecordCourse = {
  /** As typed. checkRecord normalizes it. */
  code: string;
  /** null means the student hasn't entered one. */
  grade: RecordGrade | null;
  whereTaken: WhereTaken;
};

export type StudentRecord = {
  /** Entered by the student, never calculated from courses. null means not entered. */
  cumulativeGpa: number | null;
  courses: RecordCourse[];
};

/** "cs225", "CS 225" and "CS-225" all give "CS 225". Returns null if it isn't a course code. */
export function normalizeCourseCode(text: string): string | null;
```

- The engine owns `normalizeCourseCode`, so WAY-6 and the check can't disagree. WAY-6 calls it when a course is entered.
- It trims, changes to capitals, and matches `^([A-Z]+(?:[\s-]+[A-Z]+)*)[\s-]*(\d{3}[A-Z]?)$`. Spaces and hyphens inside the subject become one space, and one space goes before the number.
- `whereTaken` is required, and "not answered" is a word instead of `null` or `false`, so code can't skip it or confuse it with "taken here." Only the exact value `taken-here` can lead to `yes`.
- **WAY-6 must ask where each course was taken, with nothing preselected.** Until the student answers, it saves `not-answered`.
- **WAY-6 must ask for the GPA unrounded**, with every decimal place on the student's school record.
- WAY-6 also collects credit hours and term. They aren't here because this check doesn't read them. WAY-6 can add them to its own type: `RecordCourse & { creditHours: ...; term: ... }`.

### The result: `src/engine/check-record.ts`

```ts
import type { MajorRule, RequirementType } from './rule-types';
import type { StudentRecord } from './student-record';

export type RequirementOutcome = 'met' | 'not-met' | 'needs-advisor';

export type ResultSource = {
  title: string;
  url: string;
  checkedOn: string;
  locator: string | null;
};

/** Has no outcome, so a screen can't show one by mistake. */
export type ListedRequirement = {
  id: string;
  type: RequirementType;
  label: string;
  source: ResultSource;
};

/** Explains one course. `counts` is not a requirement result, so never show it as one. */
export type CourseNote = { course: string; counts: 'yes' | 'maybe' | 'no'; note: string };

export type RequirementResult = ListedRequirement & {
  outcome: RequirementOutcome;
  reason: string;
  /** Courses that matter to this requirement, in record order. Always [] for a GPA. */
  courses: CourseNote[];
};

export type RecordProblem =
  | { input: 'cumulativeGpa'; message: string }
  | { input: 'course'; index: number; message: string };

export type RecordCheck =
  | { state: 'not-verified'; selective: boolean | null; requirements: ListedRequirement[] }
  | { state: 'invalid-input'; problems: RecordProblem[] }
  | {
      state: 'checked';
      selective: boolean | null;
      /** Course and GPA requirements, in the rule's order. */
      results: RequirementResult[];
      /** Action and timing requirements, in the rule's order. */
      toDo: ListedRequirement[];
    };

export function checkRecord(rule: MajorRule, record: StudentRecord): RecordCheck;
```

It never throws or changes its input. It checks in this order:

1. **Not verified:** `rule.status` is `draft` or `under-review`. The record isn't read, even if it has mistakes.
2. **Invalid input:** every problem is listed, GPA first, then courses in order. A GPA that isn't a finite number from 0 to `MAX_GPA` gives `Enter your cumulative GPA as a number from 0 to 4.` A code that can't be normalized gives `Enter a course code such as STAT 400.` Neither is an advisor question, because the student can fix it.
3. **Checked.**

**How the rule gets in.** The caller imports the JSON, passes it to `checkRule`, and passes `check.rule` to `checkRecord` only when `check.ok` is `true`. Never use a cast.

### Does one course count?

**Group first.** Entries for the same course form one group. In a `courses` requirement, all codes in one inner `anyOf` list are the same course, so STAT 400 and MATH 463 are one group. `course` in the note is the group's different codes in record order, joined by ` / `. If a group has any entry that isn't `withdrawn`, drop its `withdrawn` ones. **[build]** Name the group before dropping them, so `course` still shows every number the student entered.

**Which courses matter.** For `courses`: those in `anyOf`. For `coursePool`: every course whose subject appears in `typical`, `ifTypicalAlreadyCredited` or `excluded` (for this rule, `CS`). Ignore the rest.

**Check each entry.** The first matching row wins.

| # | Case | Counts | Note |
| --- | --- | --- | --- |
| 1 | In `excluded` | no | The official page says this course doesn't count. |
| 2 | `F`, `no-credit` or `withdrawn` | no | You didn't earn credit for this course. |
| 3 | Letter below `minGrade` | no | `<grade>` is below the minimum grade of `<minGrade>`. |
| 4 | Pool, `transfer-or-exam`, `mustBeTakenAt` is set | no | Transfer or exam credit doesn't count here. The course must be taken at `<mustBeTakenAt>`. |
| 5 | `not-answered` | maybe | Tell us where you took this course: at `<rule.school>`, or as transfer or exam credit. |
| 6 | `in-progress` | maybe | This course isn't finished, so it may not count yet. |
| 7 | Grade is `null` | maybe | You haven't entered a grade for this course. |
| 8 | Any other `transfer-or-exam` | maybe | We couldn't confirm whether transfer or exam credit counts here. |
| 9 | `minGrade` is `null` | maybe | We couldn't confirm the minimum grade for this course. |
| 10 | `credit` | maybe | This course has no letter grade to compare with the minimum of `<minGrade>`. |
| 11 | Pool, `mustBeTakenAt` is set but isn't `rule.school` | maybe | We couldn't confirm that this course was taken at `<mustBeTakenAt>`. |
| 12 | Pool, not in any list | maybe | The official page doesn't name this course, so we couldn't confirm that it counts. |
| 13 | In `ifTypicalAlreadyCredited` | see below | see below |
| 14 | Anything else | yes | Counts with a grade of `<grade>`. |

Rows 1 to 3 come before row 5 because they are certain wherever the course was taken.

**Combine a group.** The first matching line wins:

1. Any entry stopped at row 5: the group is `maybe`, with row 5's note, because answering may settle it.
2. Every entry has the same answer: use the first entry's answer and note. Here, reaching row 13 counts as its own answer.
3. Otherwise: `maybe`. "You entered this course more than once. We couldn't confirm which attempt counts."

**Comparing grades.** `MIN_GRADES` is only a list of spellings, so `check-record.ts` declares its own order, `GRADES_HIGH_TO_LOW`: A+, A, A-, B+, B, B-, C+, C, C-, D+, D, D-. This matches [UIUC Student Code § 3-103](https://studentcode.illinois.edu/article3/part1/3-103). Compare positions, not grade points, because A+ and A are both worth 4.00. Before UT Austin is added, check its scale.

### Stand-ins: CS 233 and CS 241 (decision B)

A **typical course is credited** when it is on the record and *every* entry left in its group is `transfer-or-exam` with a letter from A+ to D- or `credit`. If any of those entries was taken at UIUC or is `not-answered`, it isn't credited. So one course can't be used twice, and a missing answer never opens a place.

Each credited typical course opens **one** stand-in place. Go through `ifTypicalAlreadyCredited` **in the rule's order**, never the record's. For each course whose group reached row 13, the first matching line wins:

1. **No place is left:** `maybe`. "The official page names this course for students who already have credit for the usual ones. We couldn't confirm that it counts for you."
2. **An earlier course in the list isn't `yes`**, including one that isn't on the record: `maybe`. "We couldn't confirm that this course counts unless `<earlier course>` counts too." Name the first such course.
3. **Otherwise:** `yes`, and one place is used. "Counts with a grade of `<grade>`, in place of a course you have transfer or exam credit for."

So CS 241 is `yes` only when CS 233 is. The code reads this order from the rule and names no courses itself.

> **Akshay must check this order before approving the rule.** It comes from an automated summary of the [LAS page](https://las.illinois.edu/academics/programs/declaring), which put CS 233 first and CS 241 after it for students who already have credit for the usual courses. Nobody has confirmed it against the page itself.

All courses below are A's, taken at UIUC unless marked "exam."

| Record | `yes` | `maybe` | Outcome |
| --- | --- | --- | --- |
| CS 173 exam, CS 225, CS 233 | 225, 233 | none | `met` |
| CS 173 exam, CS 225 exam, CS 233, CS 241 | 233, 241 | none | `met` |
| CS 173 exam, CS 225 exam, CS 233 | 233 | none | `not-met` |
| CS 225, CS 233 | 225 | 233 | `needs-advisor` |
| CS 173 exam, CS 233, CS 241 | 233 | 241 | `needs-advisor` |
| CS 173 exam, CS 225, CS 233, CS 241 | 225, 233 | 241 | `met` |
| CS 173 exam, CS 225, CS 241 | 225 | 241 | `needs-advisor` |
| CS 173 exam, CS 225 exam, CS 241 | none | 241 | `not-met` |

### Reasons

`<n courses>` is `1 course` or, for example, `2 courses`. `<yes>` is the number of courses that count. The first matching row wins.

| Case | Outcome | Reason |
| --- | --- | --- |
| No courses entered at all | `needs-advisor` | You haven't entered any courses yet. Add them, or ask an advisor. |
| `minCount` is `null` | `needs-advisor` | We couldn't confirm how many courses are needed. Ask an advisor. |
| **[build]** `coursePool` with `typical`, `ifTypicalAlreadyCredited` and `excluded` all `null`. The subject is unknown, so `courses` is `[]`. | `needs-advisor` | We couldn't confirm which courses count. Ask an advisor. |
| Enough count | `met` | Your record has the `<n courses>` needed. |
| Enough might count | `needs-advisor` | Your record has `<yes>` of the `<n courses>` needed. Read the note on each unconfirmed course, then ask an advisor if it's still unclear. |
| Not enough, `courses` | `not-met` | Your record has `<yes>` of the `<n courses>` needed. If you took another one, add it. |
| Not enough, `coursePool` | `not-met` | The same, then: If a course also has a `<subject>` number, enter that number. |
| GPA `scope` is `null` | `needs-advisor` | We couldn't confirm which GPA this means. Ask an advisor. |
| GPA `minimum` is `null` | `needs-advisor` | We couldn't confirm the minimum GPA. Ask an advisor. |
| No GPA entered | `needs-advisor` | You haven't entered your cumulative GPA. Add it, or ask an advisor. |
| GPA exactly at the minimum | `met` | Your cumulative GPA of `<gpa>` meets the published minimum of `<minimum>`. If your school record shows more decimal places, enter all of them. |
| GPA above the minimum | `met` | Your cumulative GPA of `<gpa>` meets the published minimum of `<minimum>`. |
| GPA too low | `not-met` | Your cumulative GPA of `<gpa>` is below the published minimum of `<minimum>`. |

Show both GPAs with `String(value)`, never rounded, so a student never reads "3.67 is below 3.67." If a pool has several subjects, join them with ` or `.

**Who writes the rest.** WAY-7 shows the words Met, Not met, Check with an advisor and Not verified. It also shows one fixed notice with every result: DegreeHop is unofficial, an advisor has the final word, and meeting the minimum doesn't guarantee a place. The engine only passes `selective` along and never mentions chances. WAY-7 reads `windows` and `advisorQuestions` from the rule. The engine doesn't decide whether a deadline has passed.

### Example

For an approved copy of the rule and this record:

```ts
{
  cumulativeGpa: 3.666,
  courses: [
    { code: 'cs173', grade: 'credit', whereTaken: 'transfer-or-exam' },
    { code: 'CS 225', grade: 'A', whereTaken: 'taken-here' },
    { code: 'CS 233', grade: 'A-', whereTaken: 'taken-here' },
    { code: 'MATH 463', grade: 'B', whereTaken: 'taken-here' },
  ],
}
```

`state` is `checked` and `selective` is `true`. The `cs-courses` result is:

```ts
{
  id: 'cs-courses',
  type: 'coursePool',
  label: 'Earn at least an A- in two CS courses that the major requires, beyond CS 128',
  source: {
    title: 'LAS: Declaring a major',
    url: 'https://las.illinois.edu/academics/programs/declaring',
    checkedOn: '2026-12-22',
    locator: '<heading Akshay confirms>',
  },
  outcome: 'met',
  reason: 'Your record has the 2 courses needed.',
  courses: [
    { course: 'CS 173', counts: 'no', note: "Transfer or exam credit doesn't count here. The course must be taken at University of Illinois Urbana-Champaign." },
    { course: 'CS 225', counts: 'yes', note: 'Counts with a grade of A.' },
    { course: 'CS 233', counts: 'yes', note: 'Counts with a grade of A-, in place of a course you have transfer or exam credit for.' },
  ],
}
```

The others: `calculus` is `not-met` (no MATH 241), `statistics-course` is `met` (B is above B-), and `cumulative-gpa` is `not-met` (3.666 is below 3.67). `toDo` lists the session, the portfolio and both timing items.

## 4. Files

| Agent | File | Work |
| --- | --- | --- |
| backend | `src/engine/student-record.ts` | Record types and `normalizeCourseCode` |
| backend | `src/engine/check-record.ts` | Result types and `checkRecord` |
| qa | `tests/engine/student-record.test.ts`, `tests/engine/check-record.test.ts` | Section 6 |
| architect | `docs/rule-format.md` | The two edits below, made on 2026-12-30 |
| frontend | none | |

No existing engine file or rule file changes. Edits to `docs/rule-format.md`:

1. `ifTypicalAlreadyCredited`: each course counts only in place of a typical course the student has transfer or exam credit for, and the list order matters.
2. The `poolIsComplete` note: an unlisted course gives `needs-advisor` only when it is in the same subject and could decide the result.

## 5. Edge cases

- **Transfer or exam credit for calculus or statistics:** the rule doesn't say, so it is `maybe`. A grade below the minimum is still `no`.
- **Zero credit hours:** this check doesn't read hours.
- **Cross-listed CS courses:** the rule doesn't list other departments' numbers for CS courses. A course entered only as `ECE 374` is ignored, so the "not met" reason asks for the CS number.
- **A typed GPA may already be rounded:** a real 3.666 typed as 3.67 still shows Met. The engine can't detect this, so the reason asks for every decimal place, and so must WAY-6.
- **A wrong answer about where a course was taken** can't be detected either. A missing answer can, and it never leads to Met by itself.
- **[build] Known limit, a pool that names a different school:** row 4 gives `no` for transfer credit even when `mustBeTakenAt` isn't `rule.school`, though the credit could have come from that school. This can cause a false Not met, never a false Met. It can't happen with the current rule, where the two are the same. Settle it before adding a rule where they differ.
- **A withdrawn attempt with no answer** is dropped like any other when the course has another entry, because it can't count wherever it was taken.
- **"Taken here" is assumed to mean the rule's school.** Before UT Austin is added, the record needs to name the student's school. So does code matching, because `cs312` won't match `C S 312`.

## 6. How to test it

**The approved sample.** In the test file, copy `sampleRule`, set `status` to `approved`, `approvedBy` to `Test data`, `approvedOn` to `2026-12-22`, every null `locator` to `Sample heading` and the GPA minimum to 3.67. Pass it through `checkRule`. Never change the real rule's status.

**By hand:** CS 225 A and CS 374 A. CS 225 is listed, so `yes` = 1. CS 374 isn't, so `maybe` = 1. One is less than 2, but 1 + 1 = 2, so the outcome is `needs-advisor`.

In the tables, a course is `taken-here` unless marked. "Exam" means `transfer-or-exam` with the grade `credit`, unless a letter is given. "Unanswered" means `not-answered`. The criterion number is from the ticket, and "change" is one of Akshay's three.

### `cs-courses`: 2 needed, A- or better

Also test the eight stand-in rows in section 3. Run each with its courses in reverse order too, and expect the same outcome and the same answer for each course.

| Criterion | Courses | `yes` | `maybe` | Outcome |
| --- | --- | --- | --- | --- |
| 3 | CS 173 A-, CS 225 A- | 2 | 0 | `met` |
| 3 | CS 173 A-, CS 225 B+ | 1 | 0 | `not-met` |
| 2 | CS 225 A, CS 222 A | 1 | 0 | `not-met` |
| 2 | CS 173 A, CS 225 A, CS 222 A | 2 | 0 | `met`, and CS 222 is `no` |
| | CS 225 A, CS 128 A | 1 | 0 | `not-met` |
| 5 | CS 225 A, CS 374 A | 1 | 1 | `needs-advisor` |
| 5 | CS 374 A, CS 421 A | 0 | 2 | `needs-advisor` |
| 5 | CS 173 A, CS 225 A, CS 374 A | 2 | 1 | `met` |
| 5 | CS 374 A only | 0 | 1 | `not-met`, and CS 374 is `maybe` |
| | CS 225 A, CS 374 B+ | 1 | 0 | `not-met` |
| | CS 225 A, CS 173 exam | 1 | 0 | `not-met` |
| | CS 225 A, CS 374 exam | 1 | 0 | `not-met` |
| | CS 225 A, CS 173 in progress, no grade, or `credit` taken here | 1 | 1 | `needs-advisor` |
| | CS 225 A, CS 173 A, CS 173 B | 1 | 1 | `needs-advisor` |
| | CS 225 A, CS 173 A, CS 173 A- | 2 | 0 | `met` |
| | CS 225 A, CS 173 B, CS 173 C | 1 | 0 | `not-met` |
| | CS 225 A, CS 173 withdrawn, CS 173 A | 2 | 0 | `met` |
| | CS 173 exam, CS 173 A, CS 233 A | 0 | 2 | `needs-advisor` |
| | CS 225 A, MATH 241 A | 1 | 0 | `not-met`, and MATH 241 isn't in `courses` |
| | none entered | | | `needs-advisor` |
| [build] | CS 173 A, CS 225 A, with all three of the pool's lists changed to `null` | 0 | 0 | `needs-advisor`: "We couldn't confirm which courses count. Ask an advisor." `courses` is `[]`. |
| change 1 | CS 173 A and CS 225 A, both unanswered | 0 | 2 | `needs-advisor`, both with row 5's note |
| change 1 | CS 225 A, CS 173 A unanswered | 1 | 1 | `needs-advisor` |
| change 1 | CS 225 A, CS 173 B+ unanswered | 1 | 0 | `not-met`, with row 3's note |
| change 1 | CS 225 A, CS 222 A unanswered | 1 | 0 | `not-met`, with row 1's note |
| change 1 | CS 225 A, CS 173 F unanswered | 1 | 0 | `not-met`, with row 2's note |
| change 1 | CS 225 A, CS 374 A unanswered | 1 | 1 | `needs-advisor`, with row 5's note |
| change 1 | CS 225 A, CS 173 A, CS 173 A unanswered | 1 | 1 | `needs-advisor`, with row 5's note |
| change 1 | CS 225 A, CS 173 A, CS 173 withdrawn unanswered | 2 | 0 | `met` |
| change 1 | CS 173 `credit` unanswered, CS 225 A, CS 233 A | 1 | 2 | `needs-advisor`; no place opens |
| change 1 | CS 173 exam, CS 173 `credit` unanswered, CS 225 A, CS 233 A | 1 | 2 | `needs-advisor`; no place opens |
| change 3 | CS 173 exam, CS 225 A, CS 233 B+, CS 241 A | 1 | 1 | `needs-advisor`; CS 233 is `no` |
| change 3 | CS 173 exam, CS 225 exam, CS 233 in progress, CS 241 A | 0 | 2 | `needs-advisor` |
| change 3 | CS 173 exam, CS 225 exam, CS 233 B+, CS 241 A | 0 | 1 | `not-met` |
| 1 and 3 | CS 173 exam, CS 225 exam, CS 233 A unanswered, CS 241 A | 0 | 2 | `needs-advisor` |
| 1 and 3 | CS 173 exam, CS 225 exam, CS 233 A, CS 241 A unanswered | 1 | 1 | `needs-advisor` |

**By hand, for change 3:** with CS 173 by exam, CS 225 A and CS 241 A, one place opens. CS 233 isn't on the record, so CS 241 is `maybe`: "We couldn't confirm that this course counts unless CS 233 counts too." That is 1 `yes` and 1 `maybe`, so `needs-advisor`.

Also swap the sample's list to `["CS 241", "CS 233"]` and check that the same record gives `met`. This proves the order comes from the rule.

### Other requirements

| Criterion | Requirement | Input | Outcome |
| --- | --- | --- | --- |
| 1 | `statistics-course` | STAT 400 B- | `met` |
| 1 | `statistics-course` | STAT 400 C+ | `not-met` |
| 1 | `statistics-course` | STAT 408 A, `transfer-or-exam` | `needs-advisor` |
| change 1 | `statistics-course` | STAT 400 A unanswered | `needs-advisor`, with row 5's note |
| change 1 | `statistics-course` | STAT 400 C+ unanswered | `not-met` |
| change 1 | `statistics-course` | STAT 400 A, MATH 463 A unanswered | `needs-advisor`: one group, with row 5's note |
| change 1 | `statistics-course` | STAT 408 A, STAT 400 A unanswered | `met`: STAT 408 is enough |
| [build] | `statistics-course` | STAT 400 withdrawn, MATH 463 B | `met`, with one note for `STAT 400 / MATH 463`: "Counts with a grade of B." |
| change 1 | `calculus` | MATH 241 A unanswered | `needs-advisor`, with row 5's note |
| 4 | `statistics-course` | STAT 400 A, MATH 463 A | `met`, with one note for `STAT 400 / MATH 463` |
| 4 | `statistics-course`, `minCount` changed to 2 | STAT 400 A, MATH 463 A | `not-met` (1 of 2) |
| 4 | Same change | STAT 400 A, MATH 463 A, STAT 408 B | `met` (2 of 2) |
| 1 | `calculus` | STAT 400 A only | `not-met` |
| 1 | `calculus` | MATH 241 F | `not-met` |
| 1 | `calculus` | MATH 241 A | `needs-advisor` |
| 6 | `cumulative-gpa` | 3.666 | `not-met` |
| 6 | `cumulative-gpa` | 3.669999 | `not-met` |
| change 2 | `cumulative-gpa` | 3.67 | `met`, and the reason asks for more decimal places |
| change 2 | `cumulative-gpa` | 3.671 | `met`, and the reason doesn't |
| 1 | `cumulative-gpa` | `null` | `needs-advisor` |

### The whole result

| Criterion | Case | Expected |
| --- | --- | --- |
| 7 | `draft`, with any record | `not-verified`, all 8 requirements with sources, and no `outcome` |
| 7 | `under-review` | Same |
| 7 | `draft`, GPA 5 | `not-verified` |
| 8 | Approved, any valid record | `toDo` ids are `information-session`, `application`, `apply-by-term`, `admitted-by-term`. None is in `results`. |
| 1 | Approved, any valid record | 4 results, each with a reason, link, checked date and locator |
| | GPA `-0.1`, `4.1` or `NaN` | `invalid-input` with one problem |
| | GPA 5, second course code `hello` | `invalid-input`: GPA first, then course `index: 1` |

`normalizeCourseCode`: `cs225`, `CS 225`, `CS-225` and ` cs  225 ` give `CS 225`. `eco304k` gives `ECO 304K`, and `c s 312` gives `C S 312`. Empty text, `CS`, `225` and `CS 22` give `null`.

Compare exact reasons and notes at least once for each row in section 3's tables, and confirm that the inputs aren't changed.

## 7. Alternatives

- **Return only an outcome and one sentence.** Smaller, but a student with several courses couldn't see which one fell short or why.
- **A yes/no marker for transfer or exam credit.** The first draft had this. Rejected because a student who never answered looked the same as one who took the course at UIUC, which could give a false Met.
- **Try every combination of stand-ins.** Rejected because counting places gives the same answer and is easier to explain.
- **Add a `subject` field to the rule.** Clearer than reading "CS" from the listed codes, but it changes the format and every file. Reconsider it if a major's pool covers a subject it doesn't list.

No decision record is needed. Nothing is stored yet, and WAY-6 will choose how to save the record.

## 8. Akshay's decisions

Akshay approved everything below on 2026-12-30. No design questions are open.

**Decided before the design:** an unapproved rule gives no results (A), CS 233 and CS 241 count only as stand-ins (B), and the record marks transfer or exam credit (C).

**Changes made at approval:**

- **Where a course was taken has three states.** "Not answered" is never `yes`, and never opens a stand-in place. WAY-6 asks with nothing preselected.
- **A GPA exactly at the minimum is Met,** and the reason asks for every decimal place. WAY-6 asks for the unrounded GPA.
- **CS 241 is `yes` only if CS 233 is too.** The order comes from the rule's list.

**Confirmed:**

1. MATH 241 missing is Not met. MATH 241 passed is Check with an advisor, because the rule has no minimum grade.
2. Courses in progress, and repeats that give different answers, are Check with an advisor when they would decide the result.
3. The student enters their cumulative GPA. Missing is Check with an advisor, and exactly 3.67 is Met.
4. CS 128 and CS courses not taken at UIUC never count toward the two.
5. An unlisted CS course matters only if it could complete the two. One unlisted course alone gives Not met, with a note that we couldn't confirm it. This narrows criterion 5.
6. Transfer or exam credit for the calculus or statistics course is Check with an advisor.
7. Any passing transfer or exam credit for CS 173 or CS 225 opens a stand-in place, whatever its grade.
8. A withdrawn attempt is ignored when the course was taken again.

9. If no courses are entered, the course requirements are Check with an advisor. WAY-6 lets students skip courses, so an empty list means "not entered," not "not taken."

**Before approving the rule** (not needed to build WAY-5): read the LAS page directly and confirm that CS 233 comes before CS 241.

## 9. Clarifications added during the build

Added on 2026-12-30, after the first approval. **Akshay approved all three on 2026-12-30.** None changes an outcome for the current rule.

1. **A pool with no named courses** gives Check with an advisor. The first design would have given a false Not met.
2. **A cross-listed course keeps all its numbers in the note,** even if one attempt was withdrawn.
3. **Known limit:** transfer credit when a pool names a different school (section 5). No code change now.
