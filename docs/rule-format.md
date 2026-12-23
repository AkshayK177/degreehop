# Rule format

Each major has one JSON file at `data/rules/<school>/<major>.json`. QA's independent reading uses the same format in `data/qa-readings/<school>/<major>.json`.

See `data/rules/uiuc/statistics-computer-science.json` for a full example.

## Top level

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Version of this format. Currently `1`. |
| `id` | School and major, such as `uiuc/statistics-computer-science` |
| `school`, `college`, `major` | Names as students know them |
| `status` | `draft`, `under-review` or `approved` |
| `approval` | Who approved it and when. Empty until Akshay approves. |
| `selective` | `true` when meeting the minimum doesn't guarantee a place |
| `sources` | Official pages, each with an `id`, `title`, `url` and `checkedOn` date |
| `requirements` | Everything a student must satisfy or do |
| `windows` | Published application dates |
| `advisorQuestions` | Anything unclear, missing or in conflict between pages |

## Status

- **`draft`**: written but not approved. Never shown as a verified requirement.
- **`under-review`**: approved before, but the official page changed or a problem was found.
- **`approved`**: Akshay read the official page and confirmed every field.

To approve a rule, Akshay edits the file by hand: set `status` to `approved` and fill in `approvedBy` and `approvedOn`.

## Requirement types

Every requirement has an `id`, a `type`, a `label` in our own words, a `sourceId` and a `locator`. The locator names the heading on the page where the requirement appears, or is `null` until someone has confirmed it.

| Type | Use it for | Extra fields |
| --- | --- | --- |
| `courses` | Completing some number of listed courses | `minCount`, `anyOf`, `minGrade` |
| `coursePool` | Courses described by a rule instead of a full list | `minCount`, `minGrade`, `typical`, `ifTypicalAlreadyCredited`, `excluded`, `mustBeTakenAt`, `poolIsComplete` |
| `gpa` | A minimum GPA | `scope`, `minimum` |
| `action` | Something to do, such as attending a session | none |
| `timing` | A limit on when a student can apply or be admitted | `latestTerm`, `countsTermsElsewhere` |

- Use `null` when the page doesn't state a value. Don't fill in what seems likely, and explain it in `advisorQuestions`.
- In `anyOf`, a course and its cross-listed number go together: `["STAT 400", "MATH 463"]` counts as one course.
- When `poolIsComplete` is `false`, a course that isn't listed must give the result `needs-advisor`, not `not-met`.
- `action` and `timing` items are shown to the student. The app doesn't mark them as met by itself.
