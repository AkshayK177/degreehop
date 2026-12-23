# WAY-4: Calculate the GPA needed to reach a target

## 1. Problem

A student knows their GPA, their hours and a target. They want the average they'd need over their planned hours to get there. The answer must be right at the edges, where one tiny calculation error could turn "reachable" into "not reachable."

## 2. Approach

One pure function, `gpaNeeded`, with no new dependency. GPA is grade points divided by hours, so:

```
points needed  = target × (completed + planned) − current GPA × completed
needed average = points needed ÷ planned
```

**Handling calculation error.** Computers store most decimals slightly off: `(3.67 * 60 - 3.5 * 45) / 15` gives 4.179999999999999. So the function compares **grade points, before dividing or rounding**, and treats a gap of 0.000000001 points (`1e-9`) or less as equal:

1. Points needed ≤ `1e-9`: any grades work.
2. Points needed − 4 × planned ≤ `1e-9`: reachable.
3. Otherwise: not reachable.

Why that number is safe:

- With hours capped at 1,000 each, calculation error stays below `1e-11` points, far too small to cross the allowance.
- With up to 6 decimals in a GPA and 2 in hours, a real gap is at least `1e-8` points, so it is never hidden. Finer input is accepted, but gaps within the allowance count as equal.
- This isn't rounding, so criterion 5 holds. Rounding to two decimals happens afterward, for display only.

**No shared helper yet.** WAY-5 and WAY-10 face the same problem, but this is the only use today. WAY-5 can move the comparison into its own file if it needs it. The allowance is far too small to let 3.666 meet 3.67.

## 3. Shared contract

`src/engine/gpa-target.ts`:

```ts
export const MAX_GPA = 4;
export const MAX_HOURS = 1000;

/** Hours are GPA hours: only those that count toward the GPA. */
export type GpaTargetInput = {
  /** Ignored when completedHours is 0. Otherwise null is invalid. */
  currentGpa: number | null;
  completedHours: number;
  targetGpa: number;
  plannedHours: number;
};

export type GpaInputProblem = { input: keyof GpaTargetInput; message: string };

export type GpaTargetResult =
  | {
      outcome: 'reachable' | 'not-reachable';
      /** Not rounded. Don't display it or compare it again. */
      neededAverage: number;
      /** What the student sees. */
      neededText: string;
    }
  | { outcome: 'any-grades-work' }
  | { outcome: 'no-planned-hours'; message: string }
  | { outcome: 'invalid-input'; problems: GpaInputProblem[] };

export function gpaNeeded(input: GpaTargetInput): GpaTargetResult;
```

**Example.** `gpaNeeded({ currentGpa: 3.5, completedHours: 45, targetGpa: 3.67, plannedHours: 15 })` returns `{ outcome: 'not-reachable', neededAverage: 4.18, neededText: '4.18' }`, where `neededAverage` may differ from 4.18 by calculation error.

It never throws or changes its input. It checks in this order: invalid input, no planned hours, any grades work, reachable, not reachable. When points needed are within the allowance of 4 × planned, `neededAverage` is exactly `4`.

**`neededText`** is rounded to the nearest hundredth, always with two decimals, and ties go up:

- Use `Math.round(neededAverage * 100 + 1e-7) / 100`, then `toFixed(2)`. The small nudge makes 3.925 show as `3.93` even if it is stored slightly low.
- If a `not-reachable` value would show as `4.00`, the text is `more than 4.00`.
- If a `reachable` value would show as `0.00`, the text is `less than 0.01`.

**Who writes the words.** As in `checkRule`, the engine supplies a message when the input needs fixing. WAY-7 words the three real answers.

| Case | Exact message |
| --- | --- |
| `no-planned-hours` | Enter the GPA hours you plan to take to see the average you'd need. |
| `currentGpa` | Enter your current GPA as a number from 0 to 4. |
| `completedHours` | Enter your completed GPA hours as a number from 0 to 1,000. |
| `targetGpa` | Enter your target GPA as a number from 0 to 4. |
| `plannedHours` | Enter your planned GPA hours as a number from 0 to 1,000. |

`problems` lists every invalid input, in the order of `GpaTargetInput`. An input is invalid if it isn't finite or is outside its range. Both ends of each range are allowed. Nothing is silently corrected.

## 4. Files

| Agent | File | Work |
| --- | --- | --- |
| backend | `src/engine/gpa-target.ts` | Everything in section 3 |
| qa | `tests/engine/gpa-target.test.ts` | Section 6 |
| frontend | none | |

## 5. Edge cases

- **No completed hours:** current points are 0, so the needed average equals the target.
- **Target met now, but could be missed:** a normal `reachable` result. The number is the average that keeps the student at the target.
- **Absurdly small planned hours:** accepted, but the number can be unreadable (`1e-30`) or the outcome wrong: 0 completed hours, a 3.67 target and `1e-10` planned gives `any-grades-work`, because the allowance is larger than all the points available. WAY-7 must reject planned hours above 0 but below its smallest allowed value, because an input step alone doesn't stop typing or pasting.
- **A typed GPA is usually already rounded:** a 3.50 may really be 3.496, which can change an answer right at the 4.0 limit. WAY-6 and WAY-7 should ask for as many decimals as the student has, and WAY-7 should keep "about" beside the result.
- **"Any grades work" is true only for the GPA target:** a low grade could still miss a course's minimum. WAY-7's message must not suggest that grades don't matter.
- **Transfer and pass/fail credit:** left out, because only GPA hours count. WAY-6 explains the term.
- **Repeated courses:** planned hours are assumed to be new courses. A repeat may replace an old grade, so WAY-7 should state this assumption.
- **A rule with no stated minimum (`minimum: null`):** don't call this function. WAY-7 shows "Check with an advisor."
- **Missing grades and unknown courses:** don't apply, because this function takes totals. WAY-5 and WAY-6 handle them.
- **"Reachable" is only arithmetic on a 4.0 scale.** It says nothing about admission or how likely the grades are.

## 6. How to test it

**By hand:** the target needs 3.67 × 60 = 220.2 points. The student has 3.50 × 45 = 157.5. The missing 62.7 points over 15 hours is 4.18, which is above 4.0.

Compare `neededAverage` with `toBeCloseTo(value, 9)`, except where the table says "exactly." Compare everything else exactly.

| Current GPA | Completed | Target | Planned | Outcome | `neededAverage` | `neededText` |
| --- | --- | --- | --- | --- | --- | --- |
| 3.50 | 45 | 3.67 | 15 | `not-reachable` | 4.18 | `4.18` |
| 3.50 | 45 | 3.67 | 30 | `reachable` | 3.925 | `3.93` |
| `null`, 2.10 or 9 | 0 | 3.67 | 15 | `reachable` | 3.67 | `3.67` |
| 3.50 | 33 | 3.67 | 17 | `reachable` | exactly 4 | `4.00` |
| 4.00 | 45 | 4.00 | 15 | `reachable` | exactly 4 | `4.00` |
| `11 / 3` | 45 | 3.75 | 15 | `reachable` | exactly 4 | `4.00` |
| 3.501 | 33 | 3.67 | 17 | `reachable` | 67.967 / 17 | `4.00` |
| 3.499 | 33 | 3.67 | 17 | `not-reachable` | 68.033 / 17 | `more than 4.00` |
| 3.499999 | 33 | 3.67 | 17 | `not-reachable` | 68.000033 / 17 | `more than 4.00` |
| 3.50 | 45 | 3.62625 | 15 | `not-reachable` | 4.005 | `4.01` |
| 2.22 | 15 | 3.00 | 12 | `reachable` | 3.975 | `3.98` |
| 2.39 | 45 | 3.00 | 30 | `reachable` | 3.915 | `3.92` |
| 3.34 | 45 | 3.67 | 45 | `reachable` | exactly 4 | `4.00` |
| 3.16 | 60 | 3.30 | 12 | `reachable` | exactly 4 | `4.00` |
| 3.80 | 60 | 3.67 | 30 | `reachable` | 3.41 | `3.41` |
| 4.00 | 44.99 | 3.00 | 15 | `reachable` | 0.01 / 15 | `less than 0.01` |
| 4.00 | 45 | 3.00 | 15 | `any-grades-work` | none | none |
| 3.90 | 90 | 3.00 | 15 | `any-grades-work` | none | none |
| 3.50 | 45 | 3.67 | 0 | `no-planned-hours` | none | none |
| `null` | 0 | 3.67 | 0 | `no-planned-hours` | none | none |

For `no-planned-hours`, check the exact message. That tests criterion 4 before any screen exists.

Invalid input: start from the first row and make one change. Expect exactly one problem, with its exact message.

| Change | `input` |
| --- | --- |
| `currentGpa` is `null`, `-0.1`, `4.1` or `NaN` | `currentGpa` |
| `completedHours` is `-1`, `1001` or `Infinity` | `completedHours` |
| `targetGpa` is `-0.1`, `4.01` or `NaN` | `targetGpa` |
| `plannedHours` is `-1`, `1001` or `NaN` | `plannedHours` |

Also check that `targetGpa: 5` with `plannedHours: -1` lists both problems in that order, and that `targetGpa: 5` with `plannedHours: 0` is `invalid-input`.

## 7. Alternatives

- **Round the needed average to about 9 decimals, then compare.** Rejected because it rounds before comparing, which criterion 5 rules out.
- **Turn every input into whole numbers, such as 3.67 into 367.** This is exact for typed decimals. Rejected because a GPA worked out from courses, such as 11 ÷ 3, has no exact decimal form.

No decision record is needed. Nothing is stored, so this is easy to change.

## 8. Akshay's decisions

Already made, and no questions are open:

1. The needed average is rounded to the nearest hundredth for display. A needed 3.924 shows as 3.92, so WAY-7 should say "about."
2. When any grades work, the student sees a message and no number.
3. Hours means GPA hours, and WAY-6 explains the term.
4. Planned hours are entered on the results screen (WAY-7).
