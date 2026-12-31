/// <reference types="node" />
import { readFileSync } from 'node:fs';

import {
  checkRecord,
  type CourseNote,
  type RecordCheck,
  type RequirementOutcome,
  type RequirementResult,
} from '../../src/engine/check-record';
import { checkRule } from '../../src/engine/check-rule';
import type { MajorRule } from '../../src/engine/rule-types';
import {
  RECORD_GRADES,
  WHERE_TAKEN,
  type RecordCourse,
  type RecordGrade,
  type StudentRecord,
  type WhereTaken,
} from '../../src/engine/student-record';
import { SAMPLE_ID, sampleRule } from './sample-rule';

// Expected values are worked out by hand from docs/designs/way-5-record-check.md. For each course
// requirement: count the `yes` and `maybe` courses, then compare them with the number needed.
//   yes >= needed: met.   yes + maybe >= needed: needs-advisor.   Anything less: not-met.

type Counts = CourseNote['counts'];
type Checked = Extract<RecordCheck, { state: 'checked' }>;
type RuleEdit = {
  status?: 'approved' | 'under-review';
  /** Changed fields of a requirement, by requirement id. */
  requirements?: Record<string, Record<string, unknown>>;
};

/** TEST DATA: a signed copy of the sample. It says nothing about any real rule's approval. */
function signedSample({ status = 'approved', requirements = {} }: RuleEdit = {}): MajorRule {
  const unknownIds = Object.keys(requirements).filter(
    (id) => !sampleRule.requirements.some((requirement) => requirement.id === id),
  );
  // A mistyped id would otherwise test the unchanged sample.
  if (unknownIds.length > 0) throw new Error(`No such requirement: ${unknownIds.join()}`);
  return readRule({
    ...sampleRule,
    status,
    approval: { approvedBy: 'Test data', approvedOn: '2026-12-22' },
    requirements: sampleRule.requirements.map((requirement) => ({
      ...requirement,
      locator: 'Sample heading',
      ...(requirement.id === 'cumulative-gpa' ? { minimum: 3.67 } : {}),
      ...requirements[requirement.id],
    })),
  });
}

function readRule(value: unknown, id = SAMPLE_ID): MajorRule {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  const check = checkRule(copy, id);
  if (!check.ok) throw new Error(JSON.stringify(check.problems));
  return check.rule;
}

const here = (code: string, grade: RecordGrade | null): RecordCourse => ({
  code, grade, whereTaken: 'taken-here',
});
const exam = (code: string, grade: RecordGrade | null = 'credit'): RecordCourse => ({
  code, grade, whereTaken: 'transfer-or-exam',
});
const unanswered = (code: string, grade: RecordGrade | null): RecordCourse => ({
  code, grade, whereTaken: 'not-answered',
});

function check(courses: RecordCourse[], cumulativeGpa: number | null = 3.8, rule = signedSample()) {
  const result = checkRecord(rule, { cumulativeGpa, courses });
  if (result.state !== 'checked') throw new Error(`Expected a checked record, got ${result.state}`);
  return result;
}

function find(checked: Checked, id: string): RequirementResult {
  const result = checked.results.find((candidate) => candidate.id === id);
  if (!result) throw new Error(`No result for ${id}`);
  return result;
}

const judge = (id: string, courses: RecordCourse[], edit?: RuleEdit) =>
  find(check(courses, 3.8, signedSample(edit)), id);

const countsByCourse = (result: RequirementResult) =>
  Object.fromEntries(result.courses.map(({ course, counts }) => [course, counts]));

const SCHOOL = 'Example University';
const NOTE = {
  excluded: "The official page says this course doesn't count.",
  noCredit: "You didn't earn credit for this course.",
  elsewhere: `Transfer or exam credit doesn't count here. The course must be taken at ${SCHOOL}.`,
  unanswered: `Tell us where you took this course: at ${SCHOOL}, or as transfer or exam credit.`,
  unfinished: "This course isn't finished, so it may not count yet.",
  noGrade: "You haven't entered a grade for this course.",
  transfer: "We couldn't confirm whether transfer or exam credit counts here.",
  noMinimum: "We couldn't confirm the minimum grade for this course.",
  unlisted: "The official page doesn't name this course, so we couldn't confirm that it counts.",
  repeated: "You entered this course more than once. We couldn't confirm which attempt counts.",
  noPlace:
    "The official page names this course for students who already have credit for the usual ones. We couldn't confirm that it counts for you.",
  unless233: "We couldn't confirm that this course counts unless CS 233 counts too.",
};
const UNCLEAR = "Read the note on each unconfirmed course, then ask an advisor if it's still unclear.";
const ADD_IT = 'If you took another one, add it.';
const CS_NUMBER = 'If a course also has a CS number, enter that number.';

type PoolRow = {
  name: string;
  courses: RecordCourse[];
  /** The answer for every course that should be listed, and no others. */
  counts: Record<string, Counts>;
  outcome: RequirementOutcome;
  /** Exact notes, for the rows where the design names one. */
  notes?: Record<string, string>;
};

/** Checks the order as entered and reversed, because the order must never matter. */
function testPoolRows(rows: PoolRow[]) {
  describe.each(rows)('$name gives $outcome', ({ courses, counts, outcome, notes = {} }) => {
    test.each([
      ['as entered', courses],
      ['reversed', [...courses].reverse()],
    ])('%s', (_order, entered) => {
      const result = judge('cs-courses', entered);
      expect(countsByCourse(result)).toEqual(counts);
      expect(result.outcome).toBe(outcome);
      for (const [course, note] of Object.entries(notes)) {
        expect(result.courses).toContainEqual({ course, counts: counts[course], note });
      }
    });
  });
}

describe('criterion 1: each course and GPA requirement has an outcome, reason and source', () => {
  // The design's worked example. Catches a wrong shape, order, source or sentence anywhere.
  // CS 173 is exam credit, so it opens one place, which CS 233 takes: CS 225 + CS 233 = 2.
  it('gives the whole result for the worked example', () => {
    const record: StudentRecord = {
      cumulativeGpa: 3.666,
      courses: [exam('cs173'), here('CS 225', 'A'), here('CS 233', 'A-'), here('MATH 463', 'B')],
    };
    const declaring = {
      title: 'Example: Declaring', url: 'https://example.edu/declaring',
      checkedOn: '2026-12-22', locator: 'Sample heading',
    };
    const transfers = {
      title: 'Example: Transfers', url: 'https://example.edu/transfers',
      checkedOn: '2026-12-22', locator: 'Sample heading',
    };
    expect(checkRecord(signedSample(), record)).toStrictEqual({
      state: 'checked',
      selective: true,
      results: [
        {
          id: 'calculus', type: 'courses', label: 'Sample course', source: declaring,
          outcome: 'not-met',
          reason: `Your record has 0 of the 1 course needed. ${ADD_IT}`,
          courses: [],
        },
        {
          id: 'statistics-course', type: 'courses', label: 'Sample choice of courses',
          source: declaring, outcome: 'met', reason: 'Your record has the 1 course needed.',
          courses: [{ course: 'MATH 463', counts: 'yes', note: 'Counts with a grade of B.' }],
        },
        {
          id: 'cs-courses', type: 'coursePool', label: 'Sample course pool', source: declaring,
          outcome: 'met', reason: 'Your record has the 2 courses needed.',
          courses: [
            { course: 'CS 173', counts: 'no', note: NOTE.elsewhere },
            { course: 'CS 225', counts: 'yes', note: 'Counts with a grade of A.' },
            {
              course: 'CS 233', counts: 'yes',
              note: 'Counts with a grade of A-, in place of a course you have transfer or exam credit for.',
            },
          ],
        },
        {
          id: 'cumulative-gpa', type: 'gpa', label: 'Sample GPA', source: declaring,
          outcome: 'not-met',
          reason: 'Your cumulative GPA of 3.666 is below the published minimum of 3.67.',
          courses: [],
        },
      ],
      toDo: [
        { id: 'information-session', type: 'action', label: 'Sample session', source: transfers },
        { id: 'application', type: 'action', label: 'Sample application', source: declaring },
        { id: 'apply-by-term', type: 'timing', label: 'Sample limit on applying', source: declaring },
        { id: 'admitted-by-term', type: 'timing', label: 'Sample limit on admission', source: transfers },
      ],
    });
  });

  // Catches a grade compared the wrong way, and an unclear course given a definite answer.
  test.each<[string, string, RecordCourse[], RequirementOutcome]>([
    ['STAT 400 B-', 'statistics-course', [here('STAT 400', 'B-')], 'met'],
    ['STAT 400 C+', 'statistics-course', [here('STAT 400', 'C+')], 'not-met'],
    ['STAT 408 A by transfer', 'statistics-course', [exam('STAT 408', 'A')], 'needs-advisor'],
    ['STAT 408 C by transfer', 'statistics-course', [exam('STAT 408', 'C')], 'not-met'],
    ['only STAT 400', 'calculus', [here('STAT 400', 'A')], 'not-met'],
    ['MATH 241 F', 'calculus', [here('MATH 241', 'F')], 'not-met'],
    ['MATH 241 A', 'calculus', [here('MATH 241', 'A')], 'needs-advisor'],
  ])('%s: %s', (_name, id, courses, outcome) => {
    expect(judge(id, courses).outcome).toBe(outcome);
  });

  it('asks an advisor about both the courses and the GPA when nothing is entered', () => {
    const { results } = check([], null);
    expect(results.map(({ outcome }) => outcome)).toEqual(Array(4).fill('needs-advisor'));
  });
});

describe('criterion 2: CS 222 never counts', () => {
  testPoolRows([
    {
      name: 'CS 225 and CS 222', courses: [here('CS 225', 'A'), here('CS 222', 'A')],
      counts: { 'CS 225': 'yes', 'CS 222': 'no' }, outcome: 'not-met',
      notes: { 'CS 222': NOTE.excluded },
    },
    {
      name: 'CS 173, CS 225 and CS 222',
      courses: [here('CS 173', 'A'), here('CS 225', 'A'), here('CS 222', 'A')],
      counts: { 'CS 173': 'yes', 'CS 225': 'yes', 'CS 222': 'no' }, outcome: 'met',
    },
    {
      name: 'CS 225 and CS 128', courses: [here('CS 225', 'A'), here('CS 128', 'A')],
      counts: { 'CS 225': 'yes', 'CS 128': 'no' }, outcome: 'not-met',
    },
  ]);

  // Catches an exclusion that only works for one grade, place or spelling.
  it('is "no" for every grade and place', () => {
    for (const grade of [...RECORD_GRADES, null]) {
      for (const whereTaken of WHERE_TAKEN) {
        const result = judge('cs-courses', [here('CS 225', 'A'), { code: 'cs-222', grade, whereTaken }]);
        expect(result.outcome).toBe('not-met');
        expect(result.courses[1]).toEqual({ course: 'CS 222', counts: 'no', note: NOTE.excluded });
      }
    }
  });
});

describe('criterion 3: an A- counts for CS and a B+ does not', () => {
  testPoolRows([
    {
      name: 'CS 173 A- and CS 225 A-', courses: [here('CS 173', 'A-'), here('CS 225', 'A-')],
      counts: { 'CS 173': 'yes', 'CS 225': 'yes' }, outcome: 'met',
    },
    {
      name: 'CS 173 A- and CS 225 B+', courses: [here('CS 173', 'A-'), here('CS 225', 'B+')],
      counts: { 'CS 173': 'yes', 'CS 225': 'no' }, outcome: 'not-met',
    },
    {
      name: 'CS 173 A+ and CS 225 A', courses: [here('CS 173', 'A+'), here('CS 225', 'A')],
      counts: { 'CS 173': 'yes', 'CS 225': 'yes' }, outcome: 'met',
    },
  ]);

  // Catches one grade out of place in the order. B- and better are the first six.
  it('puts every letter on the right side of a B- minimum', () => {
    const met = RECORD_GRADES.filter(
      (grade) => judge('statistics-course', [here('STAT 400', grade)]).outcome === 'met',
    );
    expect(met).toEqual(['A+', 'A', 'A-', 'B+', 'B', 'B-']);
  });

  // Catches comparing grade points, where A+ and A are both 4.00.
  it('keeps an A below an A+ minimum', () => {
    const edit = { requirements: { 'statistics-course': { minGrade: 'A+' } } };
    expect(judge('statistics-course', [here('STAT 400', 'A')], edit).outcome).toBe('not-met');
  });
});

describe('criterion 4: STAT 400 and MATH 463 are one course', () => {
  const both = [here('STAT 400', 'A'), here('MATH 463', 'A')];
  const needTwo: RuleEdit = { requirements: { 'statistics-course': { minCount: 2 } } };

  it('gives one note naming both numbers, in record order', () => {
    const result = judge('statistics-course', both);
    expect(result.outcome).toBe('met');
    expect(result.courses).toEqual([
      { course: 'STAT 400 / MATH 463', counts: 'yes', note: 'Counts with a grade of A.' },
    ]);
    const reversed = judge('statistics-course', [...both].reverse());
    expect(reversed.courses.map(({ course }) => course)).toEqual(['MATH 463 / STAT 400']);
  });

  // Catches one course being counted twice, which would be a false Met.
  it('counts them once when two courses are needed', () => {
    const result = judge('statistics-course', both, needTwo);
    expect(result.outcome).toBe('not-met');
    expect(result.reason).toBe(`Your record has 1 of the 2 courses needed. ${ADD_IT}`);
  });

  it('is met when a different course is added', () => {
    const result = judge('statistics-course', [...both, here('STAT 408', 'B')], needTwo);
    expect(result.outcome).toBe('met');
    expect(result.courses).toHaveLength(2);
  });

  it('names each number once when a number is repeated', () => {
    const result = judge('statistics-course', [here('stat400', 'A'), ...both], needTwo);
    expect(result.outcome).toBe('not-met');
    expect(result.courses.map(({ course }) => course)).toEqual(['STAT 400 / MATH 463']);
  });

  it('asks an advisor when the two entries disagree', () => {
    const result = judge('statistics-course', [here('STAT 400', 'C'), here('MATH 463', 'A')]);
    expect(result.outcome).toBe('needs-advisor');
    expect(result.courses).toEqual([
      { course: 'STAT 400 / MATH 463', counts: 'maybe', note: NOTE.repeated },
    ]);
  });

  // Catches the withdrawn number vanishing from the note, or blocking the grade.
  it('still names a withdrawn number beside the one with a grade', () => {
    const result = judge('statistics-course', [here('STAT 400', 'withdrawn'), here('MATH 463', 'B')]);
    expect(result.outcome).toBe('met');
    expect(result.courses).toEqual([
      { course: 'STAT 400 / MATH 463', counts: 'yes', note: 'Counts with a grade of B.' },
    ]);
  });
});

describe('criterion 5: an unlisted CS course matters when it could complete the two', () => {
  testPoolRows([
    {
      name: 'CS 225 and CS 374', courses: [here('CS 225', 'A'), here('CS 374', 'A')],
      counts: { 'CS 225': 'yes', 'CS 374': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 374': NOTE.unlisted },
    },
    {
      name: 'CS 374 and CS 421', courses: [here('CS 374', 'A'), here('CS 421', 'A')],
      counts: { 'CS 374': 'maybe', 'CS 421': 'maybe' }, outcome: 'needs-advisor',
    },
    {
      name: 'CS 173, CS 225 and CS 374',
      courses: [here('CS 173', 'A'), here('CS 225', 'A'), here('CS 374', 'A')],
      counts: { 'CS 173': 'yes', 'CS 225': 'yes', 'CS 374': 'maybe' }, outcome: 'met',
    },
    {
      name: 'CS 374 alone', courses: [here('CS 374', 'A')],
      counts: { 'CS 374': 'maybe' }, outcome: 'not-met',
    },
    {
      name: 'CS 225 and CS 374 B+', courses: [here('CS 225', 'A'), here('CS 374', 'B+')],
      counts: { 'CS 225': 'yes', 'CS 374': 'no' }, outcome: 'not-met',
    },
    {
      name: 'CS 225 and CS 374 by exam', courses: [here('CS 225', 'A'), exam('CS 374')],
      counts: { 'CS 225': 'yes', 'CS 374': 'no' }, outcome: 'not-met',
    },
    {
      name: 'CS 225 and MATH 241', courses: [here('CS 225', 'A'), here('MATH 241', 'A')],
      counts: { 'CS 225': 'yes' }, outcome: 'not-met',
    },
  ]);
});

describe('criterion 6: the GPA is never rounded', () => {
  // Catches rounding, or an allowance that lets a GPA just below the minimum through.
  test.each([
    [0, '0'],
    [3.66, '3.66'],
    [3.666, '3.666'],
    [3.669999, '3.669999'],
    [3.6699999999, '3.6699999999'],
  ])('%p is not met', (gpa, shown) => {
    const { outcome, reason } = find(check([], gpa), 'cumulative-gpa');
    expect(outcome).toBe('not-met');
    expect(reason).toBe(`Your cumulative GPA of ${shown} is below the published minimum of 3.67.`);
  });

  test.each([[3.6700001], [3.671], [4]])('%p is met without the reminder', (gpa) => {
    const { outcome, reason } = find(check([], gpa), 'cumulative-gpa');
    expect(outcome).toBe('met');
    expect(reason).toBe(`Your cumulative GPA of ${gpa} meets the published minimum of 3.67.`);
  });
});

describe('criterion 7: a rule that is not approved gives no outcomes', () => {
  const source = (page: 'declaring' | 'transfers', locator: string | null) => ({
    title: page === 'declaring' ? 'Example: Declaring' : 'Example: Transfers',
    url: `https://example.edu/${page}`,
    checkedOn: '2026-12-22',
    locator,
  });
  const listed = (emptyLocator: string | null) => ({
    state: 'not-verified',
    selective: true,
    requirements: [
      { id: 'calculus', type: 'courses', label: 'Sample course', source: source('declaring', 'Sample heading') },
      {
        id: 'statistics-course', type: 'courses', label: 'Sample choice of courses',
        source: source('declaring', 'Sample heading'),
      },
      { id: 'cs-courses', type: 'coursePool', label: 'Sample course pool', source: source('declaring', emptyLocator) },
      { id: 'cumulative-gpa', type: 'gpa', label: 'Sample GPA', source: source('declaring', 'Sample heading') },
      { id: 'information-session', type: 'action', label: 'Sample session', source: source('transfers', emptyLocator) },
      { id: 'application', type: 'action', label: 'Sample application', source: source('declaring', emptyLocator) },
      { id: 'apply-by-term', type: 'timing', label: 'Sample limit on applying', source: source('declaring', emptyLocator) },
      { id: 'admitted-by-term', type: 'timing', label: 'Sample limit on admission', source: source('transfers', emptyLocator) },
    ],
  });

  // Catches an outcome leaking out, or the record being read before the status.
  // toStrictEqual fails on any extra field, such as `outcome`.
  const records: [string, StudentRecord][] = [
    ['a record that meets everything', {
      cumulativeGpa: 4, courses: [here('CS 173', 'A'), here('CS 225', 'A'), here('STAT 400', 'A')],
    }],
    ['an empty record', { cumulativeGpa: null, courses: [] }],
    ['a record with mistakes', { cumulativeGpa: 5, courses: [here('hello', 'A')] }],
  ];
  test.each(records)('draft, with %s', (_name, record) => {
    expect(checkRecord(readRule(sampleRule), record)).toStrictEqual(listed(null));
  });
  test.each(records)('under-review, with %s', (_name, record) => {
    const rule = signedSample({ status: 'under-review' });
    expect(checkRecord(rule, record)).toStrictEqual(listed('Sample heading'));
  });

  // This must be updated on purpose when Akshay approves the real rule. No agent may approve it.
  it('returns not-verified for the real Statistics & Computer Science rule, still a draft', () => {
    const text = readFileSync('data/rules/uiuc/statistics-computer-science.json', 'utf8');
    const rule = readRule(JSON.parse(text), 'uiuc/statistics-computer-science');
    expect(rule.status).toBe('draft');
    const result = checkRecord(rule, records[0][1]);
    expect(Object.keys(result).sort()).toEqual(['requirements', 'selective', 'state']);
    expect(result.state).toBe('not-verified');
    if (result.state !== 'not-verified') return;
    expect(result.requirements).toHaveLength(8);
    for (const requirement of result.requirements) {
      expect(Object.keys(requirement).sort()).toEqual(['id', 'label', 'source', 'type']);
      expect(requirement.source.url).toMatch(/^https:\/\/las\.illinois\.edu\//);
      expect(requirement.source.checkedOn).toBe('2026-12-22');
    }
  });
});

describe('criterion 8: session, portfolio and timing items are only to-dos', () => {
  test.each<[string, RecordCourse[]]>([
    ['an empty record', []],
    ['a full record', [here('CS 173', 'A'), here('CS 225', 'A'), here('STAT 400', 'A')]],
  ])('with %s', (_name, courses) => {
    const { results, toDo } = check(courses);
    expect(results.map(({ id }) => id)).toEqual([
      'calculus', 'statistics-course', 'cs-courses', 'cumulative-gpa',
    ]);
    expect(toDo.map(({ id }) => id)).toEqual([
      'information-session', 'application', 'apply-by-term', 'admitted-by-term',
    ]);
    // Catches a to-do marked as met.
    for (const item of toDo) expect(Object.keys(item).sort()).toEqual(['id', 'label', 'source', 'type']);
  });
});

describe('change 1: an unanswered "where taken" never leads to yes', () => {
  testPoolRows([
    {
      name: 'both unanswered', courses: [unanswered('CS 173', 'A'), unanswered('CS 225', 'A')],
      counts: { 'CS 173': 'maybe', 'CS 225': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 173': NOTE.unanswered, 'CS 225': NOTE.unanswered },
    },
    {
      name: 'one unanswered', courses: [here('CS 225', 'A'), unanswered('CS 173', 'A')],
      counts: { 'CS 225': 'yes', 'CS 173': 'maybe' }, outcome: 'needs-advisor',
    },
    {
      name: 'unanswered B+', courses: [here('CS 225', 'A'), unanswered('CS 173', 'B+')],
      counts: { 'CS 225': 'yes', 'CS 173': 'no' }, outcome: 'not-met',
      notes: { 'CS 173': 'B+ is below the minimum grade of A-.' },
    },
    {
      name: 'unanswered CS 222', courses: [here('CS 225', 'A'), unanswered('CS 222', 'A')],
      counts: { 'CS 225': 'yes', 'CS 222': 'no' }, outcome: 'not-met',
      notes: { 'CS 222': NOTE.excluded },
    },
    {
      name: 'unanswered F', courses: [here('CS 225', 'A'), unanswered('CS 173', 'F')],
      counts: { 'CS 225': 'yes', 'CS 173': 'no' }, outcome: 'not-met',
      notes: { 'CS 173': NOTE.noCredit },
    },
    {
      name: 'unanswered CS 374', courses: [here('CS 225', 'A'), unanswered('CS 374', 'A')],
      counts: { 'CS 225': 'yes', 'CS 374': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 374': NOTE.unanswered },
    },
    {
      name: 'CS 173 entered twice, once unanswered',
      courses: [here('CS 225', 'A'), here('CS 173', 'A'), unanswered('CS 173', 'A')],
      counts: { 'CS 225': 'yes', 'CS 173': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 173': NOTE.unanswered },
    },
    {
      name: 'an unanswered withdrawal beside a grade',
      courses: [here('CS 225', 'A'), here('CS 173', 'A'), unanswered('CS 173', 'withdrawn')],
      counts: { 'CS 225': 'yes', 'CS 173': 'yes' }, outcome: 'met',
    },
    {
      name: 'unanswered credit, which opens no place',
      courses: [unanswered('CS 173', 'credit'), here('CS 225', 'A'), here('CS 233', 'A')],
      counts: { 'CS 173': 'maybe', 'CS 225': 'yes', 'CS 233': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 233': NOTE.noPlace },
    },
    {
      name: 'exam credit and unanswered credit for one course, which opens no place',
      courses: [
        exam('CS 173'), unanswered('CS 173', 'credit'), here('CS 225', 'A'), here('CS 233', 'A'),
      ],
      counts: { 'CS 173': 'maybe', 'CS 225': 'yes', 'CS 233': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 173': NOTE.unanswered, 'CS 233': NOTE.noPlace },
    },
  ]);

  test.each<[string, string, RecordCourse[], RequirementOutcome, CourseNote[]]>([
    ['STAT 400 A', 'statistics-course', [unanswered('STAT 400', 'A')], 'needs-advisor',
      [{ course: 'STAT 400', counts: 'maybe', note: NOTE.unanswered }]],
    ['STAT 400 C+', 'statistics-course', [unanswered('STAT 400', 'C+')], 'not-met',
      [{ course: 'STAT 400', counts: 'no', note: 'C+ is below the minimum grade of B-.' }]],
    ['MATH 463 beside STAT 400', 'statistics-course',
      [here('STAT 400', 'A'), unanswered('MATH 463', 'A')], 'needs-advisor',
      [{ course: 'STAT 400 / MATH 463', counts: 'maybe', note: NOTE.unanswered }]],
    ['STAT 400 when STAT 408 is enough', 'statistics-course',
      [here('STAT 408', 'A'), unanswered('STAT 400', 'A')], 'met',
      [
        { course: 'STAT 408', counts: 'yes', note: 'Counts with a grade of A.' },
        { course: 'STAT 400', counts: 'maybe', note: NOTE.unanswered },
      ]],
    ['MATH 241 A', 'calculus', [unanswered('MATH 241', 'A')], 'needs-advisor',
      [{ course: 'MATH 241', counts: 'maybe', note: NOTE.unanswered }]],
  ])('%s: %s', (_name, id, courses, outcome, notes) => {
    const result = judge(id, courses);
    expect(result.outcome).toBe(outcome);
    expect(result.courses).toEqual(notes);
  });

  // A record saved by an older or broken version of WAY-6 could hold a value the types don't allow.
  it('treats an unknown saved value as unanswered, not as taken here', () => {
    const saved: RecordCourse[] = JSON.parse(
      '[{"code":"CS 173","grade":"A","whereTaken":"here"},{"code":"CS 225","grade":"A"}]',
    );
    const result = judge('cs-courses', saved);
    expect(result.outcome).toBe('needs-advisor');
    expect(countsByCourse(result)).toEqual({ 'CS 173': 'maybe', 'CS 225': 'maybe' });
  });
});

describe('change 2: a GPA exactly at the minimum', () => {
  // Catches `>` in place of `>=`, and the reminder going missing.
  it('is met, and the reason asks for every decimal place', () => {
    const { outcome, reason } = find(check([], 3.67), 'cumulative-gpa');
    expect(outcome).toBe('met');
    expect(reason).toBe(
      'Your cumulative GPA of 3.67 meets the published minimum of 3.67. If your school record shows more decimal places, enter all of them.',
    );
  });
});

describe('change 3 and stand-ins: CS 233 and CS 241 count only in place of credited courses', () => {
  testPoolRows([
    {
      name: 'one place, CS 225 and CS 233',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'yes' }, outcome: 'met',
    },
    {
      name: 'two places, CS 233 and CS 241',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 233', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'yes', 'CS 241': 'yes' }, outcome: 'met',
    },
    {
      name: 'two places, CS 233 alone',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 233', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'yes' }, outcome: 'not-met',
    },
    {
      name: 'no place, CS 225 and CS 233', courses: [here('CS 225', 'A'), here('CS 233', 'A')],
      counts: { 'CS 225': 'yes', 'CS 233': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 233': NOTE.noPlace },
    },
    {
      name: 'one place, CS 233 and CS 241',
      courses: [exam('CS 173'), here('CS 233', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 233': 'yes', 'CS 241': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 241': NOTE.noPlace },
    },
    {
      name: 'one place, CS 225, CS 233 and CS 241',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'yes', 'CS 241': 'maybe' }, outcome: 'met',
    },
    {
      name: 'CS 241 without CS 233 (change 3)',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 241': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 241': NOTE.unless233 },
    },
    {
      name: 'two places, CS 241 alone',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 241': 'maybe' }, outcome: 'not-met',
      notes: { 'CS 241': NOTE.unless233 },
    },
    {
      name: 'CS 233 below the minimum',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'B+'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'no', 'CS 241': 'maybe' },
      outcome: 'needs-advisor', notes: { 'CS 241': NOTE.unless233 },
    },
    {
      name: 'two places, CS 233 in progress',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 233', 'in-progress'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'maybe', 'CS 241': 'maybe' },
      outcome: 'needs-advisor',
      notes: { 'CS 233': NOTE.unfinished, 'CS 241': NOTE.unless233 },
    },
    {
      name: 'two places, CS 233 below the minimum',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 233', 'B+'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'no', 'CS 241': 'maybe' },
      outcome: 'not-met',
    },
    {
      name: 'two places, CS 233 unanswered',
      courses: [exam('CS 173'), exam('CS 225'), unanswered('CS 233', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'maybe', 'CS 241': 'maybe' },
      outcome: 'needs-advisor',
      notes: { 'CS 233': NOTE.unanswered, 'CS 241': NOTE.unless233 },
    },
    {
      name: 'two places, CS 241 unanswered',
      courses: [exam('CS 173'), exam('CS 225'), here('CS 233', 'A'), unanswered('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'no', 'CS 233': 'yes', 'CS 241': 'maybe' },
      outcome: 'needs-advisor', notes: { 'CS 241': NOTE.unanswered },
    },
    // One course can't open a place and be used itself.
    {
      name: 'CS 173 both by exam and taken here',
      courses: [exam('CS 173'), here('CS 173', 'A'), here('CS 233', 'A')],
      counts: { 'CS 173': 'maybe', 'CS 233': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 173': NOTE.repeated, 'CS 233': NOTE.noPlace },
    },
    // The same exam credit entered twice is one course, so it opens one place, not two.
    {
      name: 'CS 173 exam credit entered twice',
      courses: [exam('CS 173'), exam('cs173'), here('CS 233', 'A'), here('CS 241', 'A')],
      counts: { 'CS 173': 'no', 'CS 233': 'yes', 'CS 241': 'maybe' }, outcome: 'needs-advisor',
    },
    {
      name: 'CS 233 repeated with two good grades',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'A'), here('CS 233', 'A-')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'yes' }, outcome: 'met',
    },
    {
      name: 'CS 233 repeated with one low grade',
      courses: [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'A'), here('CS 233', 'B')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 233': NOTE.repeated },
    },
    {
      name: 'CS 233 itself by transfer',
      courses: [exam('CS 173'), here('CS 225', 'A'), exam('CS 233', 'A')],
      counts: { 'CS 173': 'no', 'CS 225': 'yes', 'CS 233': 'no' }, outcome: 'not-met',
    },
  ]);

  // Confirmed decision 7: any passing transfer or exam credit opens a place. Failing credit doesn't.
  test.each<[RecordGrade | null, RequirementOutcome]>([
    ['A', 'met'], ['D-', 'met'], ['credit', 'met'], ['F', 'needs-advisor'],
    ['no-credit', 'needs-advisor'], ['withdrawn', 'needs-advisor'],
    ['in-progress', 'needs-advisor'], [null, 'needs-advisor'],
  ])('CS 173 by transfer with %p, CS 225 A and CS 233 A gives %s', (grade, outcome) => {
    const courses = [exam('CS 173', grade), here('CS 225', 'A'), here('CS 233', 'A')];
    expect(judge('cs-courses', courses).outcome).toBe(outcome);
  });

  // Catches course names or their order being written into the code.
  it('takes the order from the rule', () => {
    const swapped = { requirements: { 'cs-courses': { ifTypicalAlreadyCredited: ['CS 241', 'CS 233'] } } };
    const with241 = [exam('CS 173'), here('CS 225', 'A'), here('CS 241', 'A')];
    expect(judge('cs-courses', with241).outcome).toBe('needs-advisor');
    expect(judge('cs-courses', with241, swapped).outcome).toBe('met');
    expect(judge('cs-courses', [...with241].reverse(), swapped).outcome).toBe('met');

    const with233 = judge('cs-courses', [exam('CS 173'), here('CS 225', 'A'), here('CS 233', 'A')], swapped);
    expect(with233.outcome).toBe('needs-advisor');
    expect(with233.courses[2].note).toBe(
      "We couldn't confirm that this course counts unless CS 241 counts too.",
    );
  });
});

describe('other course cases', () => {
  testPoolRows([
    {
      name: 'CS 225 and exam credit', courses: [here('CS 225', 'A'), exam('CS 173')],
      counts: { 'CS 225': 'yes', 'CS 173': 'no' }, outcome: 'not-met',
    },
    ...(['in-progress', null, 'credit'] as const).map((grade): PoolRow => ({
      name: `CS 225 and CS 173 with ${grade ?? 'no grade'}`,
      courses: [here('CS 225', 'A'), here('CS 173', grade)],
      counts: { 'CS 225': 'yes', 'CS 173': 'maybe' }, outcome: 'needs-advisor',
    })),
    {
      name: 'a repeat that disagrees',
      courses: [here('CS 225', 'A'), here('CS 173', 'A'), here('CS 173', 'B')],
      counts: { 'CS 225': 'yes', 'CS 173': 'maybe' }, outcome: 'needs-advisor',
      notes: { 'CS 173': NOTE.repeated },
    },
    {
      name: 'a repeat with two good grades',
      courses: [here('CS 225', 'A'), here('CS 173', 'A'), here('CS 173', 'A-')],
      counts: { 'CS 225': 'yes', 'CS 173': 'yes' }, outcome: 'met',
    },
    {
      name: 'a repeat with two low grades',
      courses: [here('CS 225', 'A'), here('CS 173', 'B'), here('CS 173', 'C')],
      counts: { 'CS 225': 'yes', 'CS 173': 'no' }, outcome: 'not-met',
    },
    {
      name: 'a withdrawal, then an A',
      courses: [here('CS 225', 'A'), here('CS 173', 'withdrawn'), here('CS 173', 'A')],
      counts: { 'CS 225': 'yes', 'CS 173': 'yes' }, outcome: 'met',
    },
    {
      name: 'only a withdrawal', courses: [here('CS 225', 'A'), here('CS 173', 'withdrawn')],
      counts: { 'CS 225': 'yes', 'CS 173': 'no' }, outcome: 'not-met',
    },
    { name: 'no courses', courses: [], counts: {}, outcome: 'needs-advisor' },
    {
      name: 'one course spelled two ways', courses: [here('cs225', 'A'), here('CS-225', 'A')],
      counts: { 'CS 225': 'yes' }, outcome: 'not-met',
    },
  ]);
});

describe('exact notes, one for each row of the design', () => {
  const elsewhere = { requirements: { 'cs-courses': { mustBeTakenAt: 'Another University' } } };
  // Rows with two problems prove which one wins.
  test.each<[string, string, RecordCourse, Counts, string, RuleEdit?]>([
    ['1', 'cs-courses', here('CS 128', 'A'), 'no', NOTE.excluded],
    ['1 before 2', 'cs-courses', here('CS 222', 'F'), 'no', NOTE.excluded],
    ['2: F', 'cs-courses', here('CS 173', 'F'), 'no', NOTE.noCredit],
    ['2: no credit', 'calculus', here('MATH 241', 'no-credit'), 'no', NOTE.noCredit],
    ['2: withdrawn', 'calculus', here('MATH 241', 'withdrawn'), 'no', NOTE.noCredit],
    ['2 before 4', 'cs-courses', exam('CS 173', 'F'), 'no', NOTE.noCredit],
    ['3', 'cs-courses', here('CS 173', 'B+'), 'no', 'B+ is below the minimum grade of A-.'],
    ['3 before 4', 'cs-courses', exam('CS 173', 'C'), 'no', 'C is below the minimum grade of A-.'],
    ['4', 'cs-courses', exam('CS 173', 'A'), 'no', NOTE.elsewhere],
    ['4 before 6', 'cs-courses', exam('CS 173', 'in-progress'), 'no', NOTE.elsewhere],
    ['5', 'cs-courses', unanswered('CS 173', 'A'), 'maybe', NOTE.unanswered],
    ['5 before 6', 'cs-courses', unanswered('CS 173', 'in-progress'), 'maybe', NOTE.unanswered],
    ['5 before 7', 'calculus', unanswered('MATH 241', null), 'maybe', NOTE.unanswered],
    ['6', 'cs-courses', here('CS 173', 'in-progress'), 'maybe', NOTE.unfinished],
    ['6 before 8', 'statistics-course', exam('STAT 400', 'in-progress'), 'maybe', NOTE.unfinished],
    ['7', 'cs-courses', here('CS 173', null), 'maybe', NOTE.noGrade],
    ['7 before 8', 'statistics-course', exam('STAT 400', null), 'maybe', NOTE.noGrade],
    ['8', 'statistics-course', exam('STAT 408', 'A'), 'maybe', NOTE.transfer],
    ['8 before 9', 'calculus', exam('MATH 241'), 'maybe', NOTE.transfer],
    ['8 in a pool', 'cs-courses', exam('CS 173', 'A'), 'maybe', NOTE.transfer,
      { requirements: { 'cs-courses': { mustBeTakenAt: null } } }],
    ['9', 'calculus', here('MATH 241', 'D-'), 'maybe', NOTE.noMinimum],
    ['9 before 10', 'calculus', here('MATH 241', 'credit'), 'maybe', NOTE.noMinimum],
    ['10', 'statistics-course', here('STAT 400', 'credit'), 'maybe',
      'This course has no letter grade to compare with the minimum of B-.'],
    ['11', 'cs-courses', here('CS 173', 'A'), 'maybe',
      "We couldn't confirm that this course was taken at Another University.", elsewhere],
    ['11 before 12', 'cs-courses', here('CS 374', 'A'), 'maybe',
      "We couldn't confirm that this course was taken at Another University.", elsewhere],
    ['11 before 13', 'cs-courses', here('CS 233', 'A'), 'maybe',
      "We couldn't confirm that this course was taken at Another University.", elsewhere],
    ['12', 'cs-courses', here('CS 374', 'A'), 'maybe', NOTE.unlisted],
    ['14', 'cs-courses', here('CS 173', 'A+'), 'yes', 'Counts with a grade of A+.'],
  ])('row %s', (...row) => {
    // Named parameters would make Jest pass `done` when a row has no edit.
    const [, id, course, counts, note, edit] = row;
    expect(judge(id, [course], edit).courses).toEqual([{ course: course.code, counts, note }]);
  });
});

describe('exact reasons, one for each row of the design', () => {
  const edit = (id: string, fields: Record<string, unknown>): RuleEdit => ({ requirements: { [id]: fields } });
  const NOTHING_ENTERED = "You haven't entered any courses yet. Add them, or ask an advisor.";
  const NO_COUNT = "We couldn't confirm how many courses are needed. Ask an advisor.";
  const NO_POOL = "We couldn't confirm which courses count. Ask an advisor.";
  const emptyPool = { typical: null, ifTypicalAlreadyCredited: null, excluded: null };
  const twoGood = [here('CS 173', 'A'), here('CS 225', 'A')];

  test.each<[string, string, RecordCourse[], RequirementOutcome, string, RuleEdit?]>([
    ['no courses', 'cs-courses', [], 'needs-advisor', NOTHING_ENTERED],
    ['no courses comes first', 'cs-courses', [], 'needs-advisor', NOTHING_ENTERED,
      edit('cs-courses', { minCount: null })],
    ['no minCount, courses', 'statistics-course', [here('STAT 400', 'A')], 'needs-advisor', NO_COUNT,
      edit('statistics-course', { minCount: null })],
    ['no minCount, pool', 'cs-courses', twoGood, 'needs-advisor', NO_COUNT,
      edit('cs-courses', { minCount: null })],
    ['no pool lists', 'cs-courses', twoGood, 'needs-advisor', NO_POOL, edit('cs-courses', emptyPool)],
    ['minCount before pool lists', 'cs-courses', twoGood, 'needs-advisor', NO_COUNT,
      edit('cs-courses', { ...emptyPool, minCount: null })],
    ['enough, one', 'statistics-course', [here('STAT 400', 'A')], 'met',
      'Your record has the 1 course needed.'],
    ['enough, two', 'cs-courses', twoGood, 'met', 'Your record has the 2 courses needed.'],
    ['more than enough', 'statistics-course', [here('STAT 400', 'A'), here('STAT 408', 'A')], 'met',
      'Your record has the 1 course needed.'],
    ['might be enough, one', 'calculus', [here('MATH 241', 'A')], 'needs-advisor',
      `Your record has 0 of the 1 course needed. ${UNCLEAR}`],
    ['might be enough, two', 'cs-courses', [here('CS 225', 'A'), here('CS 374', 'A')], 'needs-advisor',
      `Your record has 1 of the 2 courses needed. ${UNCLEAR}`],
    ['not enough, courses', 'calculus', [here('STAT 400', 'A')], 'not-met',
      `Your record has 0 of the 1 course needed. ${ADD_IT}`],
    ['not enough, pool', 'cs-courses', [here('CS 225', 'A')], 'not-met',
      `Your record has 1 of the 2 courses needed. ${ADD_IT} ${CS_NUMBER}`],
    // The maybe course isn't in the count.
    ['not enough, one unclear', 'cs-courses', [here('CS 374', 'A')], 'not-met',
      `Your record has 0 of the 2 courses needed. ${ADD_IT} ${CS_NUMBER}`],
    ['two subjects', 'cs-courses', [here('CS 225', 'A')], 'not-met',
      `Your record has 1 of the 2 courses needed. ${ADD_IT} If a course also has a CS or ECE number, enter that number.`,
      edit('cs-courses', { typical: ['CS 225', 'ECE 220'] })],
  ])('%s', (...row) => {
    const [, id, courses, outcome, reason, change] = row;
    expect(judge(id, courses, change)).toMatchObject({ outcome, reason });
  });

  // Catches a course being listed when nothing says which subject matters.
  it('lists no courses when the pool has no lists', () => {
    expect(judge('cs-courses', twoGood, edit('cs-courses', emptyPool)).courses).toEqual([]);
  });

  test.each<[string, number | null, Record<string, unknown>, string]>([
    ['no scope', 4, { scope: null }, "We couldn't confirm which GPA this means. Ask an advisor."],
    ['no scope comes first', null, { scope: null, minimum: null },
      "We couldn't confirm which GPA this means. Ask an advisor."],
    ['no minimum', 4, { minimum: null }, "We couldn't confirm the minimum GPA. Ask an advisor."],
    ['no minimum before no GPA', null, { minimum: null },
      "We couldn't confirm the minimum GPA. Ask an advisor."],
    ['no GPA', null, {}, "You haven't entered your cumulative GPA. Add it, or ask an advisor."],
  ])('GPA: %s', (_name, gpa, fields, reason) => {
    const result = find(check([], gpa, signedSample(edit('cumulative-gpa', fields))), 'cumulative-gpa');
    expect(result).toMatchObject({ outcome: 'needs-advisor', reason, courses: [] });
  });
});

describe('invalid input', () => {
  const GPA = { input: 'cumulativeGpa', message: 'Enter your cumulative GPA as a number from 0 to 4.' };
  const course = (index: number) => ({
    input: 'course', index, message: 'Enter a course code such as STAT 400.',
  });

  test.each([[-0.1], [4.1], [4.0000001], [NaN], [Infinity], [-Infinity]])('a GPA of %p', (gpa) => {
    expect(checkRecord(signedSample(), { cumulativeGpa: gpa, courses: [] })).toStrictEqual({
      state: 'invalid-input', problems: [GPA],
    });
  });

  // Catches stopping at the first problem, or an index counted after bad entries are removed.
  it('lists every problem, GPA first, then courses by their place in the record', () => {
    const courses = [here('CS 225', 'A'), here('hello', 'A'), here('CS 173', 'A'), here('', null)];
    expect(checkRecord(signedSample(), { cumulativeGpa: 5, courses })).toStrictEqual({
      state: 'invalid-input', problems: [GPA, course(1), course(3)],
    });
  });

  test.each([[0], [4], [null]])('accepts a GPA of %p', (gpa) => {
    expect(checkRecord(signedSample(), { cumulativeGpa: gpa, courses: [] }).state).toBe('checked');
  });
});

describe('a pure function', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      Object.values(value).forEach(deepFreeze);
      Object.freeze(value);
    }
    return value;
  }

  it('leaves the rule and record unchanged and gives the same answer again', () => {
    const rule = deepFreeze(signedSample());
    const record = deepFreeze<StudentRecord>({
      cumulativeGpa: 3.67,
      courses: [exam('cs173'), here('cs-225', 'A'), here('CS 233', 'A'), here('CS 233', 'withdrawn')],
    });
    const before = JSON.stringify([rule, record]);
    const first = checkRecord(rule, record);
    expect(checkRecord(rule, record)).toStrictEqual(first);
    expect(JSON.stringify([rule, record])).toBe(before);
  });
});

// These try every combination and compare with a second, simpler statement of when Met is allowed.
describe('no combination gives a false Met', () => {
  const states: { grade: RecordGrade | null; whereTaken: WhereTaken }[] = WHERE_TAKEN.flatMap(
    (whereTaken) => [...RECORD_GRADES, null].map((grade) => ({ grade, whereTaken })),
  );
  const CS_GRADES: (RecordGrade | null)[] = ['A+', 'A', 'A-'];
  const STAT_GRADES: (RecordGrade | null)[] = [...CS_GRADES, 'B+', 'B', 'B-'];
  const describeAll = (courses: RecordCourse[]) =>
    courses.map(({ code, grade, whereTaken }) => `${code} ${grade} ${whereTaken}`).join(', ');

  // Met only if every attempt that wasn't withdrawn was taken here with a high enough grade.
  test.each([
    ['CS 173 twice', 'cs-courses', 'CS 173', 'CS 173', CS_GRADES],
    ['STAT 400 and MATH 463', 'statistics-course', 'STAT 400', 'MATH 463', STAT_GRADES],
  ])('%s, with every pair of grades and places', (_name, id, one, two, enough) => {
    const rule = signedSample();
    const wrong: string[] = [];
    let met = 0;
    for (const first of states) {
      for (const second of states) {
        const attempts = [{ code: one, ...first }, { code: two, ...second }];
        const kept = attempts.filter(({ grade }) => grade !== 'withdrawn');
        const shouldBeMet =
          kept.length > 0 &&
          kept.every(({ grade, whereTaken }) => whereTaken === 'taken-here' && enough.includes(grade));
        const isMet = find(check([here('CS 225', 'A'), ...attempts], 3.8, rule), id).outcome === 'met';
        if (isMet) met += 1;
        if (isMet !== shouldBeMet) wrong.push(describeAll(attempts));
      }
    }
    expect(wrong).toEqual([]);
    // n good grades paired together, or with a withdrawal from any of 3 places, in either order.
    expect(met).toBe(enough.length ** 2 + 2 * 3 * enough.length);
  });

  it('every mix of CS 173, CS 225, CS 233 and CS 241', () => {
    const rule = signedSample();
    const choices: ((code: string) => RecordCourse[])[] = [
      () => [],
      (code) => [here(code, 'A-')],
      (code) => [here(code, 'B+')],
      (code) => [here(code, 'in-progress')],
      (code) => [exam(code)],
      (code) => [exam(code, 'A')],
      (code) => [unanswered(code, 'A')],
      (code) => [exam(code), here(code, 'A')],
    ];
    const GOOD = 1;
    const isCredited = (choice: number) => choice === 4 || choice === 5;
    const wrong: string[] = [];
    let met = 0;
    for (let i = 0; i < 8 ** 4; i += 1) {
      const [a, b, c, d] = [i % 8, Math.floor(i / 8) % 8, Math.floor(i / 64) % 8, Math.floor(i / 512)];
      const places = [a, b].filter(isCredited).length;
      const cs233 = c === GOOD && places >= 1;
      const cs241 = d === GOOD && cs233 && places === 2;
      const shouldBeMet = [a === GOOD, b === GOOD, cs233, cs241].filter(Boolean).length >= 2;
      const courses = [
        ...choices[a]('CS 173'), ...choices[b]('CS 225'), ...choices[c]('CS 233'), ...choices[d]('CS 241'),
      ];
      for (const entered of [courses, [...courses].reverse()]) {
        const isMet = find(check(entered, 3.8, rule), 'cs-courses').outcome === 'met';
        if (isMet) met += 1;
        if (isMet !== shouldBeMet) wrong.push(describeAll(entered));
      }
    }
    expect(wrong).toEqual([]);
    // Both typical: 64. One typical, the other credited (2 x 2), CS 233, any CS 241 (8): 32.
    // Both credited (4), CS 233 and CS 241: 4. That is 100, in two orders.
    expect(met).toBe(200);
  });
});

describe('wording', () => {
  // Catches any sentence that states or hints at a chance of admission.
  it('never mentions a chance, admission or eligibility in any reason, note or message', () => {
    const rule = signedSample();
    const text = new Set<string>();
    const codes = ['CS 173', 'CS 225', 'CS 233', 'CS 241', 'CS 222', 'CS 374', 'STAT 400', 'MATH 241'];
    for (const grade of [...RECORD_GRADES, null]) {
      for (const whereTaken of WHERE_TAKEN) {
        for (const gpa of [null, 3.5, 3.67, 4]) {
          for (const extra of [[], [exam('CS 173')], [here('CS 225', 'A')]]) {
            const courses = [...codes.map((code) => ({ code, grade, whereTaken })), ...extra];
            for (const { reason, courses: notes } of check(courses, gpa, rule).results) {
              text.add(reason);
              notes.forEach(({ note }) => text.add(note));
            }
          }
        }
      }
    }
    const invalid = checkRecord(rule, { cumulativeGpa: 5, courses: [here('hello', 'A')] });
    if (invalid.state === 'invalid-input') invalid.problems.forEach(({ message }) => text.add(message));

    // Proves that there was something to check.
    expect(text).toContain(NOTE.unlisted);
    expect(text).toContain('Enter a course code such as STAT 400.');
    const hints = /chance|likel|probab|odds|admi(t|ss)|accept|eligib|qualif|guarante|competitive|%|can switch/i;
    expect([...text].filter((sentence) => hints.test(sentence))).toEqual([]);
  });
});
