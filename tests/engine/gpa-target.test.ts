import {
  gpaNeeded,
  MAX_GPA,
  MAX_HOURS,
  type GpaTargetInput,
  type GpaTargetResult,
} from '../../src/engine/gpa-target';

// Expected values are worked out by hand from docs/designs/way-4-gpa-target.md:
//   points needed = target x (completed + planned) - current x completed
//   needed average = points needed / planned

type Row = [
  currentGpa: number | null,
  completedHours: number,
  targetGpa: number,
  plannedHours: number,
];

function needed([currentGpa, completedHours, targetGpa, plannedHours]: Row): GpaTargetResult {
  return gpaNeeded({ currentGpa, completedHours, targetGpa, plannedHours });
}

/** `average` is compared to 9 decimals, and `text` and `outcome` exactly. */
function expectAverage(
  row: Row,
  outcome: 'reachable' | 'not-reachable',
  average: number,
  text: string,
) {
  const result = needed(row);
  expect(result).toStrictEqual({ outcome, neededAverage: expect.any(Number), neededText: text });
  if ('neededAverage' in result) expect(result.neededAverage).toBeCloseTo(average, 9);
}

const NO_PLANNED_HOURS: GpaTargetResult = {
  outcome: 'no-planned-hours',
  message: "Enter the GPA hours you plan to take to see the average you'd need.",
};

const MESSAGES = {
  currentGpa: 'Enter your current GPA as a number from 0 to 4.',
  completedHours: 'Enter your completed GPA hours as a number from 0 to 1,000.',
  targetGpa: 'Enter your target GPA as a number from 0 to 4.',
  plannedHours: 'Enter your planned GPA hours as a number from 0 to 1,000.',
};

/** The ticket's first example. */
const EXAMPLE: GpaTargetInput = {
  currentGpa: 3.5,
  completedHours: 45,
  targetGpa: 3.67,
  plannedHours: 15,
};

describe('criterion 1: 15 planned hours need 4.18, which is not reachable', () => {
  // Catches a wrong formula, such as averaging the GPAs without weighting by hours.
  // 3.67 x 60 = 220.2 points, minus 3.5 x 45 = 157.5, leaves 62.7. 62.7 / 15 = 4.18.
  it('needs 4.18', () => {
    expectAverage([3.5, 45, 3.67, 15], 'not-reachable', 4.18, '4.18');
  });
});

describe('criterion 2: 30 planned hours need 3.925, which is reachable', () => {
  // Catches showing 3.92 because the tie was rounded down.
  // 3.67 x 75 = 275.25, minus 157.5, leaves 117.75. 117.75 / 30 = 3.925.
  it('needs 3.925, shown as 3.93', () => {
    expectAverage([3.5, 45, 3.67, 30], 'reachable', 3.925, '3.93');
  });
});

describe('criterion 3: no completed hours', () => {
  // Catches the current GPA being used, or rejected, when no hours stand behind it.
  test.each([[null], [2.1], [9], [NaN]])('ignores a current GPA of %p', (currentGpa) => {
    expectAverage([currentGpa, 0, 3.67, 15], 'reachable', 3.67, '3.67');
  });
});

describe('criterion 4: no planned hours', () => {
  // Catches dividing by zero, or wording that differs from the approved message.
  test.each<Row>([
    [3.5, 45, 3.67, 0],
    [null, 0, 3.67, 0],
    // The target is already met, but there is still nothing to plan.
    [3.9, 45, 3.67, 0],
  ])('GPA %p over %p hours, target %p, %p planned', (...row) => {
    expect(needed(row)).toStrictEqual(NO_PLANNED_HOURS);
  });
});

describe('criterion 5: values are compared before rounding', () => {
  // Catches comparing rounded averages: every one of these rounds to 4.00.
  test.each<[...Row, 'reachable' | 'not-reachable', number, string]>([
    [3.501, 33, 3.67, 17, 'reachable', 67.967 / 17, '4.00'],
    [3.499, 33, 3.67, 17, 'not-reachable', 68.033 / 17, 'more than 4.00'],
    [3.499999, 33, 3.67, 17, 'not-reachable', 68.000033 / 17, 'more than 4.00'],
  ])(
    'GPA %p over %p hours, target %p, %p planned: %s',
    (current, completed, target, planned, outcome, average, text) => {
      expectAverage([current, completed, target, planned], outcome, average, text);
    },
  );

  // Catches a missing allowance for calculation error. In the last two rows, dividing gives
  // 4.000000000000001 and 3.999999999999998, so they also catch the answer not being set to 4.
  test.each<Row>([
    [3.5, 33, 3.67, 17],
    [4, 45, 4, 15],
    [11 / 3, 45, 3.75, 15],
    [3.34, 45, 3.67, 45],
    [3.16, 60, 3.3, 12],
  ])('GPA %p over %p hours, target %p, %p planned needs exactly 4', (...row) => {
    expect(needed(row)).toStrictEqual({
      outcome: 'reachable',
      neededAverage: 4,
      neededText: '4.00',
    });
  });
});

describe('other answers', () => {
  // Catches wrong tie rounding, a wrong sign when the target is already met, and "0.00".
  test.each<[...Row, 'reachable' | 'not-reachable', number, string]>([
    [3.5, 45, 3.62625, 15, 'not-reachable', 4.005, '4.01'],
    [3.8, 60, 3.67, 30, 'reachable', 3.41, '3.41'],
    [4, 44.99, 3, 15, 'reachable', 0.01 / 15, 'less than 0.01'],
  ])(
    'GPA %p over %p hours, target %p, %p planned: %s',
    (current, completed, target, planned, outcome, average, text) => {
      expectAverage([current, completed, target, planned], outcome, average, text);
    },
  );

  // Catches a missing nudge: both averages are ties that the computer stores slightly low.
  // 3 x 27 - 2.22 x 15 = 47.7, and 47.7 / 12 = 3.975.
  // 3 x 75 - 2.39 x 45 = 117.45, and 117.45 / 30 = 3.915.
  test.each<[...Row, number, string]>([
    [2.22, 15, 3, 12, 3.975, '3.98'],
    [2.39, 45, 3, 30, 3.915, '3.92'],
  ])(
    'GPA %p over %p hours, target %p, %p planned: the tie %p rounds up',
    (current, completed, target, planned, average, text) => {
      expectAverage([current, completed, target, planned], 'reachable', average, text);
    },
  );

  // Catches showing a needed average of 0 or less. The first row lands exactly on 0.
  test.each<Row>([
    [4, 45, 3, 15],
    [3.9, 90, 3, 15],
  ])('GPA %p over %p hours, target %p, %p planned: any grades work', (...row) => {
    expect(needed(row)).toStrictEqual({ outcome: 'any-grades-work' });
  });
});

describe('both ends of every range are allowed', () => {
  it('has the agreed limits', () => {
    expect([MAX_GPA, MAX_HOURS]).toEqual([4, 1000]);
  });

  // Catches a limit that shuts out its own end. Each row moves one input of the example.
  // The low ends of both hours are covered by criteria 3 and 4.
  test.each<[string, ...Row, 'reachable' | 'not-reachable', number, string]>([
    ['current GPA 0', 0, 45, 3.67, 15, 'not-reachable', 14.68, '14.68'],
    ['current GPA 4', 4, 45, 3.67, 15, 'reachable', 2.68, '2.68'],
    ['completed hours 1,000', 3.5, 1000, 3.67, 15, 'not-reachable', 225.05 / 15, '15.00'],
    ['target GPA 4', 3.5, 45, 4, 15, 'not-reachable', 5.5, '5.50'],
    ['planned hours 1,000', 3.5, 45, 3.67, 1000, 'reachable', 3.67765, '3.68'],
    ['every input at its maximum', 4, 1000, 4, 1000, 'reachable', 4, '4.00'],
  ])('%s', (_name, current, completed, target, planned, outcome, average, text) => {
    expectAverage([current, completed, target, planned], outcome, average, text);
  });

  it('target GPA 0', () => {
    expect(needed([3.5, 45, 0, 15])).toStrictEqual({ outcome: 'any-grades-work' });
  });
});

describe('invalid input', () => {
  // Catches a missing check, a wrong message, and a value being silently corrected.
  test.each<[keyof GpaTargetInput, number | null]>([
    ['currentGpa', null],
    ['currentGpa', -0.1],
    ['currentGpa', 4.1],
    ['currentGpa', NaN],
    ['completedHours', -1],
    ['completedHours', 1001],
    ['completedHours', Infinity],
    ['targetGpa', -0.1],
    ['targetGpa', 4.01],
    ['targetGpa', NaN],
    ['plannedHours', -1],
    ['plannedHours', 1001],
    ['plannedHours', NaN],
    // Just outside each range.
    ['currentGpa', -0.000001],
    ['currentGpa', 4.000001],
    ['completedHours', -0.01],
    ['completedHours', 1000.01],
    ['targetGpa', -0.000001],
    ['targetGpa', 4.000001],
    ['plannedHours', -0.01],
    ['plannedHours', 1000.01],
  ])('%s of %p is the only problem', (input, value) => {
    expect(gpaNeeded({ ...EXAMPLE, [input]: value })).toStrictEqual({
      outcome: 'invalid-input',
      problems: [{ input, message: MESSAGES[input] }],
    });
  });

  // Catches stopping at the first problem, or listing problems in another order.
  it('lists two problems in order', () => {
    expect(gpaNeeded({ ...EXAMPLE, targetGpa: 5, plannedHours: -1 })).toStrictEqual({
      outcome: 'invalid-input',
      problems: [
        { input: 'targetGpa', message: MESSAGES.targetGpa },
        { input: 'plannedHours', message: MESSAGES.plannedHours },
      ],
    });
  });

  it('lists all four problems in order', () => {
    expect(needed([null, -1, 5, Infinity])).toStrictEqual({
      outcome: 'invalid-input',
      problems: [
        { input: 'currentGpa', message: MESSAGES.currentGpa },
        { input: 'completedHours', message: MESSAGES.completedHours },
        { input: 'targetGpa', message: MESSAGES.targetGpa },
        { input: 'plannedHours', message: MESSAGES.plannedHours },
      ],
    });
  });

  // Catches checking for zero planned hours first, which would hide the bad target.
  it('comes before the no-planned-hours message', () => {
    expect(gpaNeeded({ ...EXAMPLE, targetGpa: 5, plannedHours: 0 })).toStrictEqual({
      outcome: 'invalid-input',
      problems: [{ input: 'targetGpa', message: MESSAGES.targetGpa }],
    });
  });
});

// Catches a crash on odd values, and code that edits the caller's object.
it('never throws or changes its input, for every mix of ordinary and odd values', () => {
  const odd = [NaN, Infinity, -Infinity, -1, -0, 0, 0.01, 4, 4.01, 1000, 1001, Number.MAX_VALUE];
  const outcomes = new Set<GpaTargetResult['outcome']>();

  for (const currentGpa of [null, ...odd]) {
    for (const completedHours of odd) {
      for (const targetGpa of odd) {
        for (const plannedHours of odd) {
          const input = { currentGpa, completedHours, targetGpa, plannedHours };
          outcomes.add(gpaNeeded(input).outcome);
          const unchanged =
            Object.keys(input).length === 4 &&
            Object.is(input.currentGpa, currentGpa) &&
            Object.is(input.completedHours, completedHours) &&
            Object.is(input.targetGpa, targetGpa) &&
            Object.is(input.plannedHours, plannedHours);
          if (!unchanged) throw new Error(`The input was changed to ${JSON.stringify(input)}`);
        }
      }
    }
  }
  expect([...outcomes].sort()).toEqual([
    'any-grades-work',
    'invalid-input',
    'no-planned-hours',
    'not-reachable',
    'reachable',
  ]);
});

/**
 * Checks the decimal math against exact whole-number math.
 *
 * GPAs are whole millionths and hours are whole hundredths, so points are whole
 * hundred-millionths and nothing is ever stored slightly off. One unit of points (0.00000001)
 * is the smallest gap these inputs can have.
 */
describe('agrees with exact whole-number math (criterion 5)', () => {
  type WholeCase = { current: number; completed: number; target: number; planned: number };
  const FOUR = 4_000_000; // A 4.0 GPA in millionths.

  function exactAnswer({ current, completed, target, planned }: WholeCase) {
    const hours = BigInt(planned);
    const points = BigInt(target) * BigInt(completed + planned) - BigInt(current * completed);
    if (points <= BigInt(0)) return { outcome: 'any-grades-work', text: null };

    const outcome = points <= BigInt(FOUR) * hours ? 'reachable' : 'not-reachable';
    // Points / hours is in millionths, and a hundredth is 10,000 of those.
    // Adding half before BigInt drops the remainder rounds to nearest, with ties going up.
    const hundredth = hours * BigInt(10_000);
    const text = (Number((points + hundredth / BigInt(2)) / hundredth) / 100).toFixed(2);
    if (outcome === 'reachable' && text === '0.00') return { outcome, text: 'less than 0.01' };
    if (outcome === 'not-reachable' && text === '4.00') return { outcome, text: 'more than 4.00' };
    return { outcome, text };
  }

  function engineAnswer({ current, completed, target, planned }: WholeCase) {
    const result = needed([current / 1e6, completed / 100, target / 1e6, planned / 100]);
    return {
      outcome: result.outcome,
      text: 'neededText' in result ? result.neededText : null,
    };
  }

  /** Every case where the two disagree, so a failure prints the inputs to try. */
  function disagreements(cases: WholeCase[]) {
    return cases
      .map((input) => ({ input, exact: exactAnswer(input), engine: engineAnswer(input) }))
      .filter(({ exact, engine }) => exact.outcome !== engine.outcome || exact.text !== engine.text);
  }

  /** Whole numbers from `low` to `high`. The same seed always gives the same list. */
  function seededRandom(seed: number) {
    let state = seed;
    return (low: number, high: number) => {
      state = (state * 48271) % 2147483647;
      return low + (state % (high - low + 1));
    };
  }

  /** The number that, multiplied by `a`, leaves 1 when divided by `m`. Null if there is none. */
  function inverse(a: number, m: number): number | null {
    let [r, nextR, x, nextX] = [m, a % m, 0, 1];
    while (nextR !== 0) {
      const q = Math.floor(r / nextR);
      [r, nextR, x, nextX] = [nextR, r - q * nextR, nextX, x - q * nextX];
    }
    return r === 1 ? (x + m) % m : null;
  }

  /** Cases whose points needed are exactly `gap` units: -1, 0 or 1. */
  function casesNearZero(gap: -1 | 0 | 1, count: number): WholeCase[] {
    const random = seededRandom(20261223);
    const cases: WholeCase[] = [];
    while (cases.length < count) {
      const completed = random(100, 100_000);
      const planned = random(1, 100_000);
      const total = completed + planned;
      const inverseOfPlanned = inverse(planned, completed);
      if (inverseOfPlanned === null) continue;

      // Pick a target that makes target x total - gap divide evenly by completed.
      const start = (gap * inverseOfPlanned + completed) % completed;
      const target = start + completed * random(0, Math.floor(FOUR / total) - 1);
      cases.push({ current: (target * total - gap) / completed, completed, target, planned });
    }
    return cases;
  }

  /**
   * Measuring both GPAs down from 4.0 instead of up from 0 moves a case from the 0 edge to the
   * 4.0 edge and flips its gap: 1 unit above 0 becomes 1 unit below 4.0.
   */
  function mirror({ current, completed, target, planned }: WholeCase): WholeCase {
    return { current: FOUR - current, completed, target: FOUR - target, planned };
  }

  // Catches a wrong formula, comparison or display rounding anywhere in the allowed ranges.
  it('for 5,000 ordinary cases', () => {
    const random = seededRandom(4);
    const cases = Array.from({ length: 5000 }, () => ({
      current: random(0, FOUR),
      completed: random(0, 100_000),
      target: random(0, FOUR),
      planned: random(1, 100_000),
    }));
    // Without this, a generator that only made easy cases could pass unnoticed.
    const outcomes = new Set(cases.map((input) => exactAnswer(input).outcome));
    expect([...outcomes].sort()).toEqual(['any-grades-work', 'not-reachable', 'reachable']);
    expect(disagreements(cases)).toEqual([]);
  });

  // Catches an allowance that is too small (the exact rows) or too big (the rows beside them).
  test.each<[string, -1 | 0 | 1, (input: WholeCase) => WholeCase, string, string | null]>([
    ['exactly on 0', 0, (input) => input, 'any-grades-work', null],
    ['one unit below 0', -1, (input) => input, 'any-grades-work', null],
    ['one unit above 0', 1, (input) => input, 'reachable', 'less than 0.01'],
    ['exactly on 4.0', 0, mirror, 'reachable', '4.00'],
    ['one unit below 4.0', 1, mirror, 'reachable', '4.00'],
    ['one unit above 4.0', -1, mirror, 'not-reachable', 'more than 4.00'],
  ])('for 1,000 cases %s', (_name, gap, place, outcome, text) => {
    const cases = casesNearZero(gap, 1000).map(place);
    // First check that the generator built the edge it claims to.
    const wrongEdge = cases.filter((input) => {
      const exact = exactAnswer(input);
      return exact.outcome !== outcome || exact.text !== text;
    });
    expect(wrongEdge).toEqual([]);
    expect(disagreements(cases)).toEqual([]);
  });
});
