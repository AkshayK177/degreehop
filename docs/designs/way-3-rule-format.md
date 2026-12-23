# WAY-3: Define and check the rule format

## 1. Problem

Each major's requirements live in a JSON file. TypeScript doesn't inspect a file's contents while the app runs, so a typo such as `mingrade` could silently drop a requirement. We need types that match `docs/rule-format.md`, and a check in `npm test` that rejects badly formed files.

Passing means **well formed**. It doesn't mean true, approved or verified.

## 2. Approach

One pure function, `checkRule`, takes a value it knows nothing about and returns either a typed rule or a list of **all** the problems, so one run shows everything to fix. A test finds the files, reads them and calls the function. No new dependency, no AI.

- **Unchecked data has the type `unknown`.** TypeScript won't let code read fields from `unknown` until it has checked them. `MajorRule` is the trusted type, and `checkRule` is the only place that converts one to the other.
- **The same function can guard the app later.** WAY-5 gets its `MajorRule` from `checkRule`, not from a cast.

## 3. Shared contract

### Types: `src/engine/rule-types.ts`

```ts
export const RULE_STATUSES = ['draft', 'under-review', 'approved'] as const;
export const REQUIREMENT_TYPES = ['courses', 'coursePool', 'gpa', 'action', 'timing'] as const;
export const GPA_SCOPES = ['cumulative'] as const;
/** Allowed spellings only. The order carries no meaning; each school's scale is separate. */
export const MIN_GRADES = [
  'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-',
] as const;

export type RuleStatus = (typeof RULE_STATUSES)[number];
export type RequirementType = (typeof REQUIREMENT_TYPES)[number];
export type GpaScope = (typeof GPA_SCOPES)[number];
export type MinGrade = (typeof MIN_GRADES)[number];

export type Source = { id: string; title: string; url: string; checkedOn: string };

type RequirementBase = {
  id: string;
  label: string;
  sourceId: string;
  locator: string | null;
};

export type CoursesRequirement = RequirementBase & {
  type: 'courses';
  minCount: number | null;
  /** Each inner list is one course under all its cross-listed numbers. */
  anyOf: string[][];
  minGrade: MinGrade | null;
};

export type CoursePoolRequirement = RequirementBase & {
  type: 'coursePool';
  minCount: number | null;
  minGrade: MinGrade | null;
  typical: string[] | null;
  ifTypicalAlreadyCredited: string[] | null;
  excluded: string[] | null;
  mustBeTakenAt: string | null;
  poolIsComplete: false;
};

export type GpaRequirement = RequirementBase & {
  type: 'gpa';
  scope: GpaScope | null;
  minimum: number | null;
};

export type ActionRequirement = RequirementBase & { type: 'action' };

export type TimingRequirement = RequirementBase & {
  type: 'timing';
  latestTerm: number | null;
  countsTermsElsewhere: boolean | null;
};

export type Requirement =
  | CoursesRequirement
  | CoursePoolRequirement
  | GpaRequirement
  | ActionRequirement
  | TimingRequirement;

export type ApplicationWindow = {
  opens: string | null;
  closes: string | null;
  sourceId: string;
};

export type NoApproval = { approvedBy: null; approvedOn: null };
export type Approval = { approvedBy: string; approvedOn: string };

type RuleBase = {
  schemaVersion: 1;
  id: string;
  school: string;
  college: string;
  major: string;
  selective: boolean | null;
  sources: Source[];
  requirements: Requirement[];
  windows: ApplicationWindow[] | null;
  advisorQuestions: string[];
};

export type MajorRule = RuleBase &
  (
    | { status: 'draft'; approval: NoApproval }
    | { status: 'under-review' | 'approved'; approval: Approval }
  );
```

### Function: `src/engine/check-rule.ts`

```ts
export type RuleProblem = { path: string; message: string };
export type RuleCheck =
  | { ok: true; rule: MajorRule }
  | { ok: false; problems: RuleProblem[] };

/** expectedId is the file's place in its folder, such as "uiuc/statistics-computer-science". */
export function checkRule(value: unknown, expectedId: string): RuleCheck;
```

It never throws, changes its input or reads the current date. `problems` is never empty when `ok` is `false`. Its order isn't part of the contract.

**Example.** `checkRule({ ...draft, status: 'aproved' }, 'uiuc/statistics-computer-science')` returns:

```ts
{ ok: false, problems: [{
  path: 'status',
  message: 'must be draft, under-review or approved, but found "aproved"',
}] }
```

### Every field must be present

"Or null" means the value may be `null`; the field itself is still required. A field set to `undefined` counts as missing. The middle column, up to any semicolon and without code formatting, is also the wording used in messages.

| Field | Must be | Or null |
| --- | --- | --- |
| the whole file; each entry in `sources`, `requirements` and `windows` | an object | no |
| `schemaVersion` | the number 1 | no |
| `id` | lowercase words joined by hyphens, as school/major; and equal to `expectedId` | no |
| `school`, `college`, `major`, `title`, `label` | text that isn't blank | no |
| `status` | draft, under-review or approved | no |
| `approval` | an object with `approvedBy` (text that isn't blank) and `approvedOn` (a real date written as YYYY-MM-DD) | depends on `status`; never add `or null` to the message |
| `selective` | true or false | yes |
| `sources`, `requirements`, `anyOf`, each list in `anyOf` | a list with at least one entry | no |
| `id` of a source or requirement | lowercase words joined by hyphens | no |
| `url` | a link starting with https:// | no |
| `checkedOn` | a real date written as YYYY-MM-DD | no |
| `type` | courses, coursePool, gpa, action or timing | no |
| `sourceId` | text that isn't blank; and a source `id` in the same file | no |
| `locator`, `mustBeTakenAt` | text that isn't blank | yes |
| `minCount`, `latestTerm` | a whole number of 1 or more | yes |
| `minGrade` | a letter grade from A+ to D- | yes |
| `scope` | cumulative | yes |
| `minimum` | a number above 0 and at most 4 | yes |
| `countsTermsElsewhere` | true or false | yes |
| `typical`, `ifTypicalAlreadyCredited`, `excluded` | a list with at least one entry | yes |
| each course code | a course code such as STAT 400 | no |
| `poolIsComplete` | false until the format can hold a full list | no |
| `windows` | a list with at least one entry | yes |
| `opens`, `closes` | a real date written as YYYY-MM-DD | yes, but not both |
| `advisorQuestions` | a list of text entries that aren't blank | no, but may be `[]` |
| each advisor question, at its own path such as `advisorQuestions[0]` | text that isn't blank | no |

Patterns:

- **Lowercase words:** `^[a-z0-9]+(-[a-z0-9]+)*$`. The file `id` is two of these joined by `/`.
- **Course code:** `^[A-Z]+( [A-Z]+)* \d{3}[A-Z]?$`. This also accepts codes shaped like `C S 312` or `ECO 304K`. Check it against UT Austin's catalog when we add those majors.
- **Link:** `^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(/\S*)?$`. This rejects placeholders such as `https://...`. Don't use `URL`, so the result can't vary between Node and a phone.
- **Date:** match `^\d{4}-\d{2}-\d{2}$`, then build it with `Date.UTC` and confirm that year, month and day come back unchanged.

### Checks across fields

| Rule | Problem path | Message |
| --- | --- | --- |
| Field absent | the field | `is missing` |
| Field not in the format | the field | `isn't a field in the rule format` |
| Wrong value | the field | `must be <middle column>, but found <value>`; add `or null` after the middle column where null is allowed |
| `id` differs from the file's place | `id` | `must match the file's location, "<expectedId>"` |
| Repeated source or requirement `id` | the later one | `repeats the id "<id>"` |
| `sourceId` matches no source | the `sourceId` | `"<sourceId>" isn't the id of a source in this file` |
| `draft` with approval details | `approval.approvedBy`, `approval.approvedOn` | `must be null while the status is draft` |
| `under-review` or `approved` without them | same | `must be filled in when the status is <status>` |
| `approved` with a null locator | each `locator` | `must name the page heading when the status is approved` |
| Any null except in `approval` or `locator`, with no questions | `advisorQuestions` | `needs an entry, because this file has a value the page doesn't state` |
| Course repeated within one requirement. A `coursePool` compares `typical`, `ifTypicalAlreadyCredited` and `excluded` together, in that order. | the later one | `repeats the course "<code>"` |
| `minCount` above the number of `anyOf` groups | `minCount` | `is more than the number of courses listed` |
| `closes` before `opens` | `closes` | `is before the opening date` |
| Both window dates null | the window | `needs at least one date; use "windows": null if none are published` |

`<value>` is the JSON form of text, a number, true, false or null. Otherwise it is `an empty list`, `a list` or `an object`.

To keep one mistake from causing a pile of messages:

- Report at most one problem per path, in this order: absent, wrong value, across fields.
- Run a cross-field check only when the values it uses are themselves valid. Skip `sourceId` lookups if `sources` isn't a non-empty list. Otherwise look up every source `id` that is text.
- When `type` is absent or unknown, check only `id`, `label`, `sourceId` and `locator`.
- Paths look like `requirements[1].anyOf[0][1]`, counting from 0. A problem with the whole value uses `(file)`.

### What the less obvious fields mean

- **`null`:** the page doesn't state it. WAY-5 must turn a null it needs into "Check with an advisor," never "Met" or "Not met."
- **`typical`:** courses the page names as the usual way to meet the requirement.
- **`ifTypicalAlreadyCredited`:** courses the page names for students who already have credit for the typical ones. Neither list is complete.
- **`windows`:** each entry is one published application period. Past ones are allowed.
- **`id`:** unique within `data/rules/` because it must match the file path. The QA reading has the same `id` on purpose, so the two can be compared. Source and requirement ids only need to be unique within their own list.

## 4. Files

| Agent | File | Work |
| --- | --- | --- |
| backend | `src/engine/rule-types.ts` | The types above |
| backend | `src/engine/check-rule.ts` | `checkRule` |
| backend | `data/rules/uiuc/statistics-computer-science.json` | Add one entry to `advisorQuestions`: "Does the fifth-semester limit for applying count terms at other colleges?" Change nothing else. |
| qa | `tests/engine/check-rule.test.ts`, plus a fixed sample rule in `tests/engine/` | Section 6 |
| qa | `tests/data/rule-folder.ts` | `checkRuleFolder(folder: string, options: { mayBeEmpty: boolean }): string[]` |
| qa | `tests/data/rule-files.test.ts` | Expects `[]` for both real folders |
| frontend | none | |

**Keeping types and check in step.** Backend declares one table per type, such as `Record<keyof CoursesRequirement, Expectation>`, that maps every field to what its value must be. Adding a field to a type without saying what its value must be is then a type error. `checkRule` has exactly one `as MajorRule`, after zero problems are found. No `any`.

**Limit:** two gaps remain, and review must watch for both.

- Course lists, `sourceId`, `locator` and `approval` need more than one simple check, so they have their own functions. No type error appears if a similar new field is given only a simple check.
- A field added to only one `status` branch of `MajorRule`, or only to `NoApproval`, gives no type error at all.

**`checkRuleFolder`** searches all subfolders and returns lines such as `data/rules/uiuc/example.json: status: is missing`.

- Report a file that starts with a dot and ends in `.json` as `<file>: (file): must not start with a dot`, so a hidden rule can't be skipped silently. Skip other files starting with a dot, such as `.DS_Store`. Search folders starting with a dot like any other.
- Report any other file that doesn't end in `.json` as `<file>: (file): must end in .json`, so a misnamed rule can't be skipped silently.
- Report invalid JSON as `<file>: (file): isn't valid JSON` and continue with the other files.
- `data/rules/` uses `mayBeEmpty: false`: a missing folder or no JSON files is reported as `<folder>: (folder): has no rule files`. `data/qa-readings/` uses `true`.
- Assign `JSON.parse` output to a `const` typed `unknown`, because it returns `any`.
- Build `expectedId` from the path below the folder, without `.json` and with `/` separators.
- If the type check can't find `node:fs`, add `/// <reference types="node" />` to the file. Those types are already installed through other packages.

### Changes to `docs/rule-format.md` after approval

1. `id` row: add "Must match the file path. A QA reading uses the same `id`."
2. `approval` row: replace with "`approvedBy` and `approvedOn`. Both `null` in a draft, both filled in otherwise."
3. `selective` row: add "`null` when the page doesn't say."
4. `sources` row: add "Links start with `https://` and dates are `YYYY-MM-DD`."
5. `windows` row: replace with "Published application periods, each with `opens`, `closes` and `sourceId`. One date may be `null`. Use `null` for the whole field if no dates are published."
6. `advisorQuestions` row: add "May be `[]` only when nothing is unclear and no value is `null`, apart from `approval` and `locator`."
7. Status: `under-review` keeps the earlier approval details. `approved` also needs a `locator` on every requirement.
8. Requirement types: add the allowed values for `minGrade`, `scope` and course codes, plus the meanings of `typical` and `ifTypicalAlreadyCredited` from section 3.
9. `poolIsComplete`: "Must be `false` for now. The format has no place for a full list."
10. New section, "The check": every field is required, unknown fields are rejected, other lists can't be empty, and `npm test` checks both folders.

## 5. Edge cases

- **Missing grades, pass/fail, transfer credit, zero hours and unknown courses** belong to the student's record, so WAY-5 handles them. This format protects the third result by keeping `null` and rejecting `poolIsComplete: true`.
- **Repeated courses in a rule** are rejected, because one course could be counted twice.
- **Input that isn't an object**, such as `[]`, `null` or text, gives one `(file)` problem.
- **Names such as `toString` or `__proto__`** must be treated as unknown. Compare against the lists and use `Object.hasOwn`, not `in`.

**What the check can't catch:**

- Whether a requirement is true, a link is official or working, or a locator is right
- Who approved a rule
- Whether an advisor question explains a particular `null`. It only knows that at least one question exists. A person must match them up in review.
- A plausible wrong date, including one in the future
- The same field written twice in one object, because `JSON.parse` keeps only the last one

## 6. How to test it

### Worked example: one bad file

As `data/rules/uiuc/example.json` in a temporary folder, or passed to `checkRule` with the id `uiuc/example`:

```json
{
  "schemaVersion": 1,
  "id": "uiuc/example",
  "school": "Example University",
  "college": "Example College",
  "major": "Example",
  "status": "approved",
  "approval": { "approvedBy": null, "approvedOn": "2026-02-30" },
  "selective": true,
  "sources": [{ "id": "page", "title": "Example page", "checkedOn": "2026-12-22" }],
  "requirements": [
    { "id": "gpa", "type": "gpa", "label": "Have a 3.0 GPA", "scope": "cumulative",
      "minimum": 3.0, "sourceId": "pgae", "locator": null },
    { "id": "gpa", "type": "quiz", "label": "Take the quiz",
      "sourceId": "page", "locator": "Steps" },
    { "id": "stats", "type": "courses", "label": "Take STAT 400", "minCount": 1,
      "anyOf": [["STAT 400"]], "mingrade": "B-", "sourceId": "page", "locator": "Steps" }
  ],
  "windows": null,
  "advisorQuestions": []
}
```

Exactly these 10 problems:

| Path | Message |
| --- | --- |
| `approval.approvedBy` | must be filled in when the status is approved |
| `approval.approvedOn` | must be a real date written as YYYY-MM-DD, but found "2026-02-30" |
| `sources[0].url` | is missing |
| `requirements[0].sourceId` | "pgae" isn't the id of a source in this file |
| `requirements[0].locator` | must name the page heading when the status is approved |
| `requirements[1].id` | repeats the id "gpa" |
| `requirements[1].type` | must be courses, coursePool, gpa, action or timing, but found "quiz" |
| `requirements[2].minGrade` | is missing |
| `requirements[2].mingrade` | isn't a field in the rule format |
| `advisorQuestions` | needs an entry, because this file has a value the page doesn't state |

### Small changes to a sample rule

Use a fixed sample rule in `tests/engine/`, not the live draft, so routine updates to the draft don't break these tests. The sample has its own `id`, `uiuc/sample-major`, and the draft's structure as of 2026-12-22, so the paths below hold. It is test data, never a source for requirements. `rule-files.test.ts` still checks the real draft.

Copy the sample in memory, make one change and compare the full set of paths. Below, `r` is short for `requirements`.

| Change | Expected problem paths |
| --- | --- |
| None | none (`ok: true`) |
| Remove `sources[0].url` | `sources[0].url` |
| Remove `sources[1].checkedOn` | `sources[1].checkedOn` |
| `sources[0].url` starts with `http://`, or is `https://...` | `sources[0].url` |
| `sources[0].checkedOn` is `2026-02-29` or `12/22/2026` | `sources[0].checkedOn` |
| `sources[0].checkedOn` is `2028-02-29` (a leap year) | none |
| `r[3].type` is `GPA` | `r[3].type` |
| `r[1].id` is `calculus` | `r[1].id` |
| `r[0].sourceId` is `las` | `r[0].sourceId` |
| `sources[1].id` is `las-declaring` | `sources[1].id`, `r[4].sourceId`, `r[7].sourceId`, `windows[0].sourceId` |
| `status` is `aproved` | `status` |
| `status` is `approved`, nothing else | `approval.approvedBy`, `approval.approvedOn`, and `locator` on `r[2]`, `r[4]`, `r[5]`, `r[6]`, `r[7]` |
| `approved`, with a name, a date and all locators | none |
| `under-review`, nothing else | `approval.approvedBy`, `approval.approvedOn` |
| `under-review`, with a name and a date | none; null locators are allowed |
| Still `draft`, with `approvedBy` filled in | `approval.approvedBy` |
| Rename `r[1].minGrade` to `mingrade` | `r[1].minGrade`, `r[1].mingrade` |
| `r[1].minGrade` is `b-` | `r[1].minGrade` |
| `r[2].poolIsComplete` is `true` | `r[2].poolIsComplete` |
| `r[1].anyOf[0][0]` is `STAT400` | `r[1].anyOf[0][0]` |
| `r[1].anyOf[2]` is `["STAT 400"]` | `r[1].anyOf[2][0]` |
| `r[1].anyOf[0]` is `[]` | `r[1].anyOf[0]` |
| Add `CS 225` to the end of `r[2].excluded` | `r[2].excluded[2]` |
| `r[1].minCount` is `4`, `0` or `1.5` | `r[1].minCount` |
| `r[3].minimum` is `"3.67"` or `36.7` | `r[3].minimum` |
| `r[3].minimum` is `null` | none; the file has advisor questions |
| `sources` is `[]` | `sources` |
| `requirements` is `[]` | `requirements` |
| `advisorQuestions` is `[]` | `advisorQuestions` |
| Same, with `r[0].minGrade` `"C"` and `r[6].countsTermsElsewhere` `false` | none; no unexplained nulls remain |
| `windows` is `[]` | `windows` |
| `windows` is `null` | none |
| `windows[0].closes` is `2027-02-01` | `windows[0].closes` |
| `id` is `uiuc/statistics` | `id` |
| `schemaVersion` is `"1"` or `2` | `schemaVersion` |
| Add `notes` at the top level | `notes` |

Test `checkRuleFolder` with temporary folders: missing, empty, only `.DS_Store`, invalid JSON beside a valid file, a file ending in `.jsn`, a file in the wrong school folder, a dot-file ending in `.json`, and a bad file inside a folder starting with a dot. Run the first three with both `mayBeEmpty` settings.

## 7. Alternatives

- **Zod, a checking library** (MIT license, 4.6.7, about 6.1 MB unpacked with no dependencies). It is already in our lockfile through another package, but we'd have to list it ourselves. It would replace the hand-written shape checks and create the types from one description. Rejected because we'd still write the cross-field rules and plain messages, and the app would carry it too. The unpacked size isn't what a student would download; we haven't measured that.
- **Linking each question to a field**, such as `{ "about": "calculus.minGrade", "question": "..." }`. This would let the check prove every null is explained. Rejected for now because it changes the format and every file. Reconsider it if review finds unexplained nulls in WAY-8.

No decision record is needed. There is one rule file today, and `schemaVersion` gives us a way to change the format later. WAY-8's term-specific requirements will probably need such a change.

## 8. Akshay's decisions

Both made on 2026-12-22. No questions are open.

1. **`advisorQuestions` may be `[]` when nothing is unclear.** This is the one exception to rejecting empty lists, so nobody invents a question to pass the check. It stays rejected whenever a value is `null`, apart from `approval` and `locator`.
2. **The four extra checks are included.** They reject a course repeated within one requirement, a `minCount` larger than the list, a window that closes before it opens, and a GPA minimum above 4. Each would mislead a student.
