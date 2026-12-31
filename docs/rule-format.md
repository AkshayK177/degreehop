# Rule format

Each major has one JSON file at `data/rules/<school>/<major>.json`. QA's independent reading uses the same format in `data/qa-readings/<school>/<major>.json`.

See `data/rules/uiuc/statistics-computer-science.json` for a full example.

## Top level

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Version of this format. Currently the number `1`. |
| `id` | School and major, such as `uiuc/statistics-computer-science`. Must match the file path. A QA reading uses the same `id`. |
| `school`, `college`, `major` | Names as students know them |
| `status` | `draft`, `under-review` or `approved` |
| `approval` | `approvedBy` and `approvedOn`. Both `null` in a draft, both filled in otherwise. |
| `selective` | `true` when meeting the minimum doesn't guarantee a place, otherwise `false`. `null` when the page doesn't say. |
| `sources` | Official pages, each with an `id`, `title`, `url` and `checkedOn` date. Links start with `https://` and dates are `YYYY-MM-DD`. |
| `requirements` | Everything a student must satisfy or do |
| `windows` | Published application periods, each with `opens`, `closes` and `sourceId`. One date may be `null`. Use `null` for the whole field if no dates are published. |
| `advisorQuestions` | Anything unclear, missing or in conflict between pages. May be `[]` only when nothing is unclear and no value is `null`, apart from `approval` and `locator`. |

## Status

- **`draft`**: written but not approved. Never shown as a verified requirement.
- **`under-review`**: approved before, but the official page changed or a problem was found. Keeps the earlier approval details.
- **`approved`**: Akshay read the official page and confirmed every field. Every requirement also needs a `locator`.

To approve a rule, Akshay edits the file by hand: fill in any `locator` that is still `null`, set `status` to `approved` and fill in `approvedBy` and `approvedOn`.

- **Before approving,** Akshay confirms the order of `ifTypicalAlreadyCredited` on the official page, because it affects results.
- **Test to update:** approving `uiuc/statistics-computer-science`, or changing its `checkedOn` dates, makes the real-rule test in `tests/engine/check-record.test.ts` fail. QA updates that test in the same pull request.

## Planned: keeping rules current

**Not in use yet.** Tickets 13 and 14 in `docs/first-tickets.md` build the first part of this. Don't add new fields to a rule file before then, because the check rejects fields it doesn't know. The architect settles the names and where the values are stored.

**Two dates for students.** They mean different things, so neither replaces the other:

| Date | Meaning | Set by |
| --- | --- | --- |
| Last approved | A person read the official page and confirmed every field. This is today's `approvedOn`. | Akshay, by hand |
| Last checked | The weekly script found the page sections unchanged. This is a new value. | The script |

- A source's `checkedOn` keeps its meaning: the day the page was read for this file. The script never changes it.
- An unchanged page updates only the "last checked" date. It doesn't renew an approval.
- A changed page moves the rule to `under-review`. A page that can't be read leaves the date alone.
- The script can never set a rule to `approved`.
- When the last check is over 30 days old, the app shows "Not verified" instead of results.

**A yearly reread.** At least once a year, a person rereads the official pages for every approved rule, even if the script found no change. The script compares only the sections it was given, so it can miss a new requirement elsewhere. If everything still matches, Akshay updates `checkedOn` and `approvedOn` by hand. Still to decide: how Akshay is reminded, and what students see if a reread is late.

**Named approvers for other schools.** Today only Akshay can approve a rule, for any school. Later, a named person could approve rules for one school. Before that happens:

- Akshay names each approver and the school they cover, in a list kept in the project.
- `approvedBy` holds the approver's name, and the check rejects a name that isn't listed for that school.
- Each approver agrees to their name being public, because the repository is public.
- Akshay updates the approval rule in `CLAUDE.md`. An approver is always a person, never an agent or a script.

## Requirement types

Every requirement has an `id`, a `type`, a `label` in our own words, a `sourceId` and a `locator`. The `sourceId` is the `id` of a source in the same file. The locator names the heading on the page where the requirement appears, or is `null` until someone has confirmed it.

| Type | Use it for | Extra fields |
| --- | --- | --- |
| `courses` | Completing some number of listed courses | `minCount`, `anyOf`, `minGrade` |
| `coursePool` | Courses described by a rule instead of a full list | `minCount`, `minGrade`, `typical`, `ifTypicalAlreadyCredited`, `excluded`, `mustBeTakenAt`, `poolIsComplete` |
| `gpa` | A minimum GPA | `scope`, `minimum` |
| `action` | Something to do, such as attending a session | none |
| `timing` | A limit on when a student can apply or be admitted | `latestTerm`, `countsTermsElsewhere` |

What the extra fields hold:

| Field | Meaning and allowed values | May be `null` |
| --- | --- | --- |
| `minCount` | How many of the courses are needed: a whole number of 1 or more. In `courses`, no more than the number of courses in `anyOf`. | yes |
| `anyOf` | The courses to choose from, as a list of lists | no |
| `minGrade` | Lowest grade that counts: `A+`, `A`, `A-`, `B+`, `B`, `B-`, `C+`, `C`, `C-`, `D+`, `D` or `D-` | yes |
| `typical` | Courses the page names as the usual way to meet the requirement. Not a complete list. | yes |
| `ifTypicalAlreadyCredited` | Courses the page names for students who already have credit for the typical ones. Not a complete list. Each counts only in place of a typical course the student has transfer or exam credit for. **The order matters:** list them in the order the page gives, because a later course counts only if every earlier one does. If the page gives no order, say so in `advisorQuestions`. | yes |
| `excluded` | Courses that don't count | yes |
| `mustBeTakenAt` | Name of the school where the courses must be taken | yes |
| `poolIsComplete` | Must be `false` for now. The format has no place for a full list. | no |
| `scope` | Which GPA is meant: only `cumulative` for now | yes |
| `minimum` | The lowest GPA allowed: a number above 0 and at most 4 | yes |
| `latestTerm` | The last term allowed, counted from 1: a whole number of 1 or more | yes |
| `countsTermsElsewhere` | `true` or `false`: whether terms at other colleges count toward `latestTerm` | yes |

- Use `null` when the page doesn't state a value. Don't fill in what seems likely, and explain it in `advisorQuestions`.
- Write a course code as the subject in capital letters, a space and three digits, with one capital letter after them if the school uses it: `STAT 400`, `C S 312`, `ECO 304K`.
- In `anyOf`, a course and its cross-listed number go together: `["STAT 400", "MATH 463"]` counts as one course.
- When `poolIsComplete` is `false`, a course in the same subject that isn't listed, with a high enough grade, must give the result `needs-advisor`, not `not-met`, whenever it could decide the result.
- `action` and `timing` items are shown to the student. The app doesn't mark them as met by itself.

## The check

`npm test` checks every file in `data/rules/` and `data/qa-readings/`. Passing means the file is **well formed**. It doesn't mean the requirements are true or that Akshay has approved them. A person still has to compare the file with the official page.

- Every field is required, even when its value is `null`. Only the values described above as `null` may be `null`.
- Unknown fields are rejected, so a misspelled name can't silently drop a requirement.
- Text can't be blank, and dates must be real.
- Lists can't be empty, except `advisorQuestions` as described above.
- The `id` of a source or requirement is lowercase words joined by hyphens, and can't repeat within its own list.

It also rejects four mistakes that would mislead a student:

- A course that appears twice within one requirement, even in two different lists
- A `minCount` above the number of courses in `anyOf`
- A window that closes before it opens
- A GPA `minimum` above 4
