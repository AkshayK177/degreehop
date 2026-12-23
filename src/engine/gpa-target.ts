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

/**
 * Computers store most decimals slightly off, so an exact tie can come out a hair above or
 * below. Grade points this close count as equal. We don't round before comparing, because
 * rounding could hide a real shortfall. This allowance is larger than the calculation error
 * but smaller than any gap between GPAs with up to 6 decimals and hours with up to 2.
 */
const POINTS_ALLOWANCE = 1e-9;

/** In hundredths. Lifts a tie such as 3.925 that is stored slightly low, so it rounds up. */
const TIE_NUDGE = 1e-7;

const NO_PLANNED_HOURS_MESSAGE =
  "Enter the GPA hours you plan to take to see the average you'd need.";

const INPUT_MESSAGES: Record<keyof GpaTargetInput, string> = {
  currentGpa: 'Enter your current GPA as a number from 0 to 4.',
  completedHours: 'Enter your completed GPA hours as a number from 0 to 1,000.',
  targetGpa: 'Enter your target GPA as a number from 0 to 4.',
  plannedHours: 'Enter your planned GPA hours as a number from 0 to 1,000.',
};

/** Finds the average needed over the planned hours to bring the cumulative GPA to the target. */
export function gpaNeeded(input: GpaTargetInput): GpaTargetResult {
  const problems = findProblems(input);
  if (problems.length > 0) return { outcome: 'invalid-input', problems };

  const { completedHours, targetGpa, plannedHours } = input;
  if (plannedHours === 0) {
    return { outcome: 'no-planned-hours', message: NO_PLANNED_HOURS_MESSAGE };
  }

  // With no completed hours there is no GPA yet, so whatever was entered is ignored.
  // With completed hours, findProblems has already rejected a null GPA, so `?? 0` never
  // stands in for a missing one. It only satisfies TypeScript.
  const currentGpa = completedHours === 0 ? 0 : (input.currentGpa ?? 0);
  const pointsNeeded = targetGpa * (completedHours + plannedHours) - currentGpa * completedHours;
  if (pointsNeeded <= POINTS_ALLOWANCE) return { outcome: 'any-grades-work' };

  // Compare points, not averages: dividing first would add another calculation error.
  const pointsOverMax = pointsNeeded - MAX_GPA * plannedHours;
  const outcome = pointsOverMax <= POINTS_ALLOWANCE ? 'reachable' : 'not-reachable';

  // Use exactly 4 for a tie, because dividing can give 4.000000000000001 beside "reachable".
  const needsExactlyMax = Math.abs(pointsOverMax) <= POINTS_ALLOWANCE;
  const neededAverage = needsExactlyMax ? MAX_GPA : pointsNeeded / plannedHours;

  return { outcome, neededAverage, neededText: describeAverage(neededAverage, outcome) };
}

/** Lists every invalid input, in the order of GpaTargetInput. */
function findProblems(input: GpaTargetInput): GpaInputProblem[] {
  const { currentGpa, completedHours, targetGpa, plannedHours } = input;
  const invalid: (keyof GpaTargetInput)[] = [];

  if (completedHours !== 0 && !isInRange(currentGpa, MAX_GPA)) invalid.push('currentGpa');
  if (!isInRange(completedHours, MAX_HOURS)) invalid.push('completedHours');
  if (!isInRange(targetGpa, MAX_GPA)) invalid.push('targetGpa');
  if (!isInRange(plannedHours, MAX_HOURS)) invalid.push('plannedHours');

  return invalid.map((name) => ({ input: name, message: INPUT_MESSAGES[name] }));
}

function isInRange(value: number | null, max: number): boolean {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= max;
}

/** Rounds for display only. The outcome was already decided from the unrounded points. */
function describeAverage(average: number, outcome: 'reachable' | 'not-reachable'): string {
  const text = (Math.round(average * 100 + TIE_NUDGE) / 100).toFixed(2);

  // Plain rounding would make these look like exactly 4.00 or exactly 0.
  if (outcome === 'not-reachable' && text === '4.00') return 'more than 4.00';
  if (outcome === 'reachable' && text === '0.00') return 'less than 0.01';
  return text;
}
