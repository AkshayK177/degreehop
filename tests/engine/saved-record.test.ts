/// <reference types="node" />
import { readFileSync } from 'node:fs';

import { checkRecord } from '../../src/engine/check-record';
import { checkRule } from '../../src/engine/check-rule';
import { gpaNeeded } from '../../src/engine/gpa-target';
import {
  applyChange,
  emptyRecord,
  parseRecord,
  readCourseForm,
  readGpaForm,
  RECORD_SCHOOL,
  RECORD_VERSION,
  serializeRecord,
  TERM_SEASONS,
  toGpaInput,
  toStudentRecord,
  type CourseDetails,
  type CourseForm,
  type GpaTotals,
  type RecordChange,
  type SavedCourse,
  type SavedRecord,
} from '../../src/engine/saved-record';
import { RECORD_GRADES, WHERE_TAKEN } from '../../src/engine/student-record';
import { SAMPLE_ID, sampleRule } from './sample-rule';

// Expected values come from docs/designs/way-6-enter-record.md, sections 3 and 6.

const MESSAGES = {
  code: 'Enter a course code such as STAT 400.',
  creditHours: 'Enter credit hours as a number from 0 to 30, with up to 2 decimal places.',
  season: 'Choose a season, or clear the year.',
  yearMissing: 'Enter a year, or clear the season.',
  yearInvalid: 'Enter a four-digit year such as 2026.',
  cumulativeGpa: 'Enter your cumulative GPA as a number from 0 to 4, with up to 10 decimal places.',
  gpaHours: 'Enter your GPA hours as a number from 0 to 1,000, with up to 2 decimal places.',
  gpaWithoutHours: "You can't have a GPA with 0 GPA hours. Correct the hours or clear the GPA.",
};

const EXAMPLE_FORM: CourseForm = {
  code: 'cs-225', grade: 'A', whereTaken: 'taken-here', creditHours: '4', season: 'fall', year: '2025',
};
const CS_225: CourseDetails = {
  code: 'CS 225', grade: 'A', whereTaken: 'taken-here', creditHours: 4, term: { season: 'fall', year: 2025 },
};
/** Everything empty except the code. */
const BARE: CourseDetails = {
  code: 'STAT 400', grade: null, whereTaken: 'not-answered', creditHours: null, term: null,
};
/** The design's example, written out by hand. */
const EXAMPLE: SavedRecord = {
  version: 1,
  school: 'University of Illinois Urbana-Champaign',
  cumulativeGpa: 3.666,
  gpaHours: 45,
  courses: [{ id: 1, ...CS_225 }],
};

const typedCourse = (edit: Partial<CourseForm> = {}) => readCourseForm({ ...EXAMPLE_FORM, ...edit });
const withCourses = (...courses: SavedCourse[]): SavedRecord => ({ ...EXAMPLE, courses });

function deepFreeze<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function mustApply(record: SavedRecord, change: RecordChange): SavedRecord {
  const next = applyChange(record, change);
  if (next === null) throw new Error('Expected the change to apply');
  return next;
}

describe('typed numbers', () => {
  // Catches rounding, a blank becoming 0, and "1,000" hours quietly becoming 1.
  const X = 'problem';
  const rows: [typed: string, gpa: number | null | 'problem', hours: number | null | 'problem', credit: number | null | 'problem'][] = [
    ['', null, null, null],
    ['   ', null, null, null],
    ['0', 0, 0, 0],
    ['3.666', 3.666, X, X],
    ['3,666', 3.666, X, X],
    [' 3.670 ', 3.67, X, X],
    ['3.', 3, 3, 3],
    ['.5', 0.5, 0.5, 0.5],
    ['3.6666666667', 3.6666666667, X, X],
    ['3.66999999999999999', X, X, X],
    ['4.01', X, 4.01, 4.01],
    ['30.5', X, 30.5, X],
    ['1,000', 1, X, X],
    ['1000', X, 1000, X],
    ['-1', X, X, X],
    ['1e2', X, X, X],
    ['3 .5', X, X, X],
    ['abc', X, X, X],
    // Not in the design's table: the edges of each range, and text that Number() accepts.
    ['4', 4, 4, 4],
    ['4.0000000001', X, X, X],
    ['3.12345678901', X, X, X],
    ['30', X, 30, 30],
    ['30.01', X, 30.01, X],
    ['1000.01', X, X, X],
    ['.', X, X, X],
    [',', X, X, X],
    ['1,2.3', X, X, X],
    ['+3', X, X, X],
    ['0x3', X, X, X],
    ['Infinity', X, X, X],
    ['NaN', X, X, X],
  ];

  test.each(rows)('%j as a GPA, GPA hours and credit hours', (typed, gpa, hours, credit) => {
    expect(readGpaForm({ cumulativeGpa: typed, gpaHours: '' })).toStrictEqual(
      gpa === X
        ? { ok: false, problems: [{ input: 'cumulativeGpa', message: MESSAGES.cumulativeGpa }] }
        : { ok: true, value: { cumulativeGpa: gpa, gpaHours: null } },
    );
    expect(readGpaForm({ cumulativeGpa: '', gpaHours: typed })).toStrictEqual(
      hours === X
        ? { ok: false, problems: [{ input: 'gpaHours', message: MESSAGES.gpaHours }] }
        : { ok: true, value: { cumulativeGpa: null, gpaHours: hours } },
    );
    expect(typedCourse({ creditHours: typed })).toStrictEqual(
      credit === X
        ? { ok: false, problems: [{ input: 'creditHours', message: MESSAGES.creditHours }] }
        : { ok: true, value: { ...CS_225, creditHours: credit } },
    );
  });
});

describe('readGpaForm', () => {
  test.each(['3.5', '0'])('a GPA of %s with 0 hours is a problem on the hours', (cumulativeGpa) => {
    expect(readGpaForm({ cumulativeGpa, gpaHours: '0' })).toStrictEqual({
      ok: false, problems: [{ input: 'gpaHours', message: MESSAGES.gpaWithoutHours }],
    });
  });

  test('0 hours with no GPA is fine, and stays 0 and null', () => {
    expect(readGpaForm({ cumulativeGpa: '', gpaHours: '0' })).toStrictEqual({
      ok: true, value: { cumulativeGpa: null, gpaHours: 0 },
    });
  });

  test('lists both problems in field order', () => {
    expect(readGpaForm({ cumulativeGpa: '5', gpaHours: '-1' })).toStrictEqual({
      ok: false,
      problems: [
        { input: 'cumulativeGpa', message: MESSAGES.cumulativeGpa },
        { input: 'gpaHours', message: MESSAGES.gpaHours },
      ],
    });
  });
});

describe('readCourseForm', () => {
  test.each(['cs225', 'CS 225', 'CS-225', '  cs - 225 '])('saves %j as CS 225', (code) => {
    expect(typedCourse({ code })).toStrictEqual({ ok: true, value: CS_225 });
  });

  test.each(['', '   ', 'CS', '225', 'CS 22', 'CS 2255', 'Data Structures'])(
    'refuses the code %j',
    (code) => {
      expect(typedCourse({ code })).toStrictEqual({
        ok: false, problems: [{ input: 'code', message: MESSAGES.code }],
      });
    },
  );

  test('only the code is required, and nothing missing is filled in', () => {
    expect(
      readCourseForm({
        code: 'stat 400', grade: null, whereTaken: 'not-answered', creditHours: '', season: null, year: '',
      }),
    ).toStrictEqual({ ok: true, value: BARE });
  });

  test.each([
    ['fall', '', 'year', MESSAGES.yearMissing],
    [null, '2025', 'season', MESSAGES.season],
    ['fall', '1949', 'year', MESSAGES.yearInvalid],
    ['fall', '2101', 'year', MESSAGES.yearInvalid],
    ['fall', '25', 'year', MESSAGES.yearInvalid],
    ['fall', '02025', 'year', MESSAGES.yearInvalid],
    ['fall', '2025.0', 'year', MESSAGES.yearInvalid],
    ['fall', '20x5', 'year', MESSAGES.yearInvalid],
    // An invalid year gives only the year problem, even with no season.
    [null, '25', 'year', MESSAGES.yearInvalid],
  ] as const)('season %s with year %j', (season, year, input, message) => {
    expect(typedCourse({ season, year })).toStrictEqual({ ok: false, problems: [{ input, message }] });
  });

  test.each([['1950', 1950], ['2100', 2100]])('accepts the year %s', (typed, year) => {
    expect(typedCourse({ year: typed })).toStrictEqual({
      ok: true, value: { ...CS_225, term: { season: 'fall', year } },
    });
  });

  test('lists every problem in field order', () => {
    const result = typedCourse({ code: '?', creditHours: '31', season: null, year: '2025' });
    expect(result).toStrictEqual({
      ok: false,
      problems: [
        { input: 'code', message: MESSAGES.code },
        { input: 'creditHours', message: MESSAGES.creditHours },
        { input: 'season', message: MESSAGES.season },
      ],
    });
  });

  test('a huge pasted code is a problem, not a crash', () => {
    const result = typedCourse({ code: 'A '.repeat(3_000_000) });
    expect(result).toStrictEqual({ ok: false, problems: [{ input: 'code', message: MESSAGES.code }] });
  });
});

describe('applyChange', () => {
  test('starts empty, with the school and version', () => {
    expect(emptyRecord()).toStrictEqual({
      version: 1,
      school: 'University of Illinois Urbana-Champaign',
      cumulativeGpa: null,
      gpaHours: null,
      courses: [],
    });
  });

  test('the same course entered twice stays two courses', () => {
    const once = mustApply(emptyRecord(), { kind: 'add-course', course: CS_225 });
    const twice = mustApply(once, { kind: 'add-course', course: CS_225 });
    const [first, second] = twice.courses;
    expect(twice.courses).toStrictEqual([{ id: 1, ...CS_225 }, { id: 2, ...CS_225 }]);

    // Catches finding a course by its code, which would change the first one.
    const edited = mustApply(twice, { kind: 'edit-course', original: second, course: { ...CS_225, grade: 'C' } });
    expect(edited.courses).toStrictEqual([first, { id: 2, ...CS_225, grade: 'C' }]);

    const removed = mustApply(edited, { kind: 'remove-course', original: edited.courses[1] });
    expect(removed.courses).toStrictEqual([first]);
  });

  test('a new id is one above the highest, wherever that is, and goes last', () => {
    const record = withCourses({ id: 7, ...CS_225 }, { id: 3, ...BARE });
    const next = mustApply(record, { kind: 'add-course', course: BARE });
    expect(next.courses.map(({ id }) => id)).toStrictEqual([7, 3, 8]);
  });

  test('an edit keeps the id and the position', () => {
    const record = withCourses({ id: 7, ...CS_225 }, { id: 3, ...BARE });
    const next = mustApply(record, { kind: 'edit-course', original: record.courses[0], course: BARE });
    expect(next.courses).toStrictEqual([{ id: 7, ...BARE }, { id: 3, ...BARE }]);
  });

  // Catches a comparison that skips a field, which would overwrite another tab's change.
  const differences: [string, Partial<SavedCourse>][] = [
    ['id', { id: 2 }],
    ['code', { code: 'CS 173' }],
    ['grade', { grade: null }],
    ['whereTaken', { whereTaken: 'not-answered' }],
    ['creditHours', { creditHours: null }],
    ['term', { term: null }],
    ['season', { term: { season: 'spring', year: 2025 } }],
    ['year', { term: { season: 'fall', year: 2024 } }],
  ];
  test.each(differences)('refuses an edit or removal whose original has another %s', (_, difference) => {
    const original = { ...EXAMPLE.courses[0], ...difference };
    expect(applyChange(EXAMPLE, { kind: 'edit-course', original, course: BARE })).toBeNull();
    expect(applyChange(EXAMPLE, { kind: 'remove-course', original })).toBeNull();
  });

  test('null credit hours and 0 credit hours are different', () => {
    const record = withCourses({ id: 1, ...CS_225, creditHours: 0 });
    const original = { id: 1, ...CS_225, creditHours: null };
    expect(applyChange(record, { kind: 'remove-course', original })).toBeNull();
  });

  test('accepts an original whose fields are in another order', () => {
    const original: SavedCourse = {
      term: { year: 2025, season: 'fall' }, creditHours: 4, whereTaken: 'taken-here', grade: 'A', code: 'CS 225', id: 1,
    };
    expect(applyChange(EXAMPLE, { kind: 'remove-course', original })?.courses).toStrictEqual([]);
  });

  test('sets the GPA and hours without touching the courses', () => {
    const original = { cumulativeGpa: 3.666, gpaHours: 45 };
    const totals = { cumulativeGpa: null, gpaHours: 0 };
    expect(applyChange(EXAMPLE, { kind: 'set-gpa', original, totals })).toStrictEqual({ ...EXAMPLE, ...totals });
  });

  test.each<GpaTotals>([
    { cumulativeGpa: 3.67, gpaHours: 45 },
    { cumulativeGpa: 3.666, gpaHours: 46 },
    { cumulativeGpa: null, gpaHours: 45 },
    { cumulativeGpa: 3.666, gpaHours: null },
  ])('refuses a GPA change whose original is %j', (original) => {
    const totals = { cumulativeGpa: 4, gpaHours: 60 };
    expect(applyChange(EXAMPLE, { kind: 'set-gpa', original, totals })).toBeNull();
  });

  test('a GPA of null and a GPA of 0 are different', () => {
    const original = { cumulativeGpa: 0, gpaHours: null };
    expect(applyChange(emptyRecord(), { kind: 'set-gpa', original, totals: original })).toBeNull();
  });

  test.each<RecordChange>([
    { kind: 'add-course', course: BARE },
    { kind: 'edit-course', original: { id: 1, ...CS_225 }, course: BARE },
    { kind: 'remove-course', original: { id: 1, ...CS_225 } },
    { kind: 'set-gpa', original: { cumulativeGpa: 3.666, gpaHours: 45 }, totals: { cumulativeGpa: 4, gpaHours: 60 } },
  ])('$kind changes neither of its inputs', (change) => {
    // Frozen objects throw when written to, and the comparison catches anything else.
    const record = deepFreeze(structuredClone(EXAMPLE));
    const frozenChange = deepFreeze(structuredClone(change));
    expect(applyChange(record, frozenChange)).not.toBeNull();
    expect(record).toStrictEqual(EXAMPLE);
    expect(frozenChange).toStrictEqual(change);
  });
});

describe('saved text', () => {
  test('writes the example in the design', () => {
    expect(JSON.parse(serializeRecord(EXAMPLE))).toStrictEqual({
      version: 1,
      school: 'University of Illinois Urbana-Champaign',
      cumulativeGpa: 3.666,
      gpaHours: 45,
      courses: [
        {
          id: 1, code: 'CS 225', grade: 'A', whereTaken: 'taken-here',
          creditHours: 4, term: { season: 'fall', year: 2025 },
        },
      ],
    });
  });

  const roundTrip = (record: SavedRecord) => parseRecord(serializeRecord(record));

  test.each([null, ...RECORD_GRADES])('the grade %s survives', (grade) => {
    const record = withCourses({ id: 1, ...CS_225, grade });
    expect(roundTrip(record)).toStrictEqual({ state: 'ok', record });
  });

  test.each(WHERE_TAKEN)('where taken: %s survives', (whereTaken) => {
    const record = withCourses({ id: 1, ...CS_225, whereTaken });
    expect(roundTrip(record)).toStrictEqual({ state: 'ok', record });
  });

  test.each(TERM_SEASONS)('the season %s survives', (season) => {
    const record = withCourses({ id: 1, ...CS_225, term: { season, year: 2025 } });
    expect(roundTrip(record)).toStrictEqual({ state: 'ok', record });
  });

  test('nulls stay null and zeros stay 0', () => {
    const empty = emptyRecord();
    expect(roundTrip(empty)).toStrictEqual({ state: 'ok', record: empty });
    const bare = { ...empty, courses: [{ id: 1, ...BARE }] };
    expect(roundTrip(bare)).toStrictEqual({ state: 'ok', record: bare });
    const zeros = { ...empty, gpaHours: 0, courses: [{ id: 1, ...BARE, creditHours: 0 }] };
    expect(roundTrip(zeros)).toStrictEqual({ state: 'ok', record: zeros });
  });

  test('a 10-decimal GPA is not rounded', () => {
    const record = { ...EXAMPLE, cumulativeGpa: 3.6666666667 };
    expect(roundTrip(record)).toStrictEqual({ state: 'ok', record });
  });

  test.each([
    ['decimal places', { ...EXAMPLE, gpaHours: 45.123 }],
    ['a GPA with 0 hours', { ...EXAMPLE, gpaHours: 0 }],
  ])('%s are left to the form, so they are not damage', (_, record) => {
    expect(parseRecord(JSON.stringify(record))).toStrictEqual({ state: 'ok', record });
  });

  test.each(['{"version":2}', '{"version":99,"courses":"anything"}'])('%s is newer', (text) => {
    expect(parseRecord(text)).toStrictEqual({ state: 'newer' });
  });

  test.each(['', ' ', 'null', '[]', '0', '"text"', '{', '{}', '[{"version":2}]', '{"version":1}'])(
    '%j is damaged',
    (text) => {
      expect(parseRecord(text)).toStrictEqual({ state: 'damaged' });
    },
  );

  test.each([0, -1, 1.5, 2.5, '1', '2', null, true])('version %j is damaged', (version) => {
    expect(parseRecord(JSON.stringify({ ...EXAMPLE, version }))).toStrictEqual({ state: 'damaged' });
  });

  function expectDamaged(edit: (record: Record<string, unknown>, course: Record<string, unknown>) => void) {
    const course: Record<string, unknown> = { ...EXAMPLE.courses[0], term: { season: 'fall', year: 2025 } };
    const record: Record<string, unknown> = { ...EXAMPLE, courses: [course] };
    // Without this, a mistake in the test data would make every case below pass.
    expect(parseRecord(JSON.stringify(record)).state).toBe('ok');
    edit(record, course);
    expect(parseRecord(JSON.stringify(record))).toStrictEqual({ state: 'damaged' });
  }

  test.each(['version', 'school', 'cumulativeGpa', 'gpaHours', 'courses'])(
    'a record without %s is damaged',
    (field) => expectDamaged((record) => delete record[field]),
  );
  test.each(['id', 'code', 'grade', 'whereTaken', 'creditHours', 'term'])(
    'a course without %s is damaged',
    (field) => expectDamaged((_, course) => delete course[field]),
  );

  test('an unknown field is damaged at every level', () => {
    expectDamaged((record) => (record.note = 'x'));
    expectDamaged((_, course) => (course.note = 'x'));
    expectDamaged((_, course) => (course.term = { season: 'fall', year: 2025, note: 'x' }));
  });

  test.each<[string, unknown]>([
    ['school', 'Example University'],
    ['cumulativeGpa', 5],
    ['cumulativeGpa', -0.1],
    ['cumulativeGpa', '3.5'],
    ['gpaHours', 1000.5],
    ['gpaHours', -1],
    ['courses', null],
    ['courses', {}],
    ['courses', [null]],
  ])('a record with %s %j is damaged', (field, value) =>
    expectDamaged((record) => (record[field] = value)),
  );

  test.each<[string, unknown]>([
    ['id', 0],
    ['id', 1.5],
    ['id', '1'],
    ['id', null],
    ['code', 'cs225'],
    ['code', 'CS  225'],
    ['code', 'nonsense'],
    ['code', null],
    ['grade', 'E'],
    ['grade', 'a'],
    ['grade', ''],
    ['whereTaken', null],
    ['whereTaken', 'elsewhere'],
    ['creditHours', 31],
    ['creditHours', -1],
    ['creditHours', '4'],
    ['term', 'fall 2025'],
    ['term', { season: 'fall' }],
    ['term', { season: null, year: 2025 }],
    ['term', { season: 'autumn', year: 2025 }],
    ['term', { season: 'fall', year: 1949 }],
    ['term', { season: 'fall', year: 2101 }],
    ['term', { season: 'fall', year: 2025.5 }],
  ])('a course with %s %j is damaged', (field, value) =>
    expectDamaged((_, course) => (course[field] = value)),
  );

  test('a repeated id is damaged', () => {
    const record = withCourses({ id: 1, ...CS_225 }, { id: 1, ...BARE });
    expect(parseRecord(JSON.stringify(record))).toStrictEqual({ state: 'damaged' });
  });

  test('text nested too deeply to read is damaged, not a crash', () => {
    const depth = 200_000;
    expect(parseRecord('['.repeat(depth) + ']'.repeat(depth))).toStrictEqual({ state: 'damaged' });
  });
});

describe('the school and version', () => {
  test('match the real UIUC rule file', () => {
    // Read only. Nothing here depends on the rule's status.
    const file = 'data/rules/uiuc/statistics-computer-science.json';
    const rule = JSON.parse(readFileSync(file, 'utf8')) as { school: unknown };
    expect(RECORD_SCHOOL).toBe(rule.school);
    expect(RECORD_VERSION).toBe(1);
  });
});

describe('for the other engine functions', () => {
  test('toStudentRecord copies only what the checker needs, in order', () => {
    const record = withCourses({ id: 2, ...CS_225 }, { id: 1, ...BARE });
    expect(toStudentRecord(deepFreeze(record))).toStrictEqual({
      cumulativeGpa: 3.666,
      courses: [
        { code: 'CS 225', grade: 'A', whereTaken: 'taken-here' },
        { code: 'STAT 400', grade: null, whereTaken: 'not-answered' },
      ],
    });
  });

  // Catches a missing GPA or missing hours being passed along as 0.
  test.each<[GpaTotals, ReturnType<typeof toGpaInput>]>([
    [{ cumulativeGpa: 3.666, gpaHours: 45 }, { currentGpa: 3.666, completedHours: 45 }],
    [{ cumulativeGpa: 0, gpaHours: 45 }, { currentGpa: 0, completedHours: 45 }],
    [{ cumulativeGpa: null, gpaHours: 0 }, { currentGpa: null, completedHours: 0 }],
    [{ cumulativeGpa: null, gpaHours: 45 }, null],
    [{ cumulativeGpa: 3.5, gpaHours: null }, null],
    [{ cumulativeGpa: null, gpaHours: null }, null],
  ])('toGpaInput(%j) gives %j', (totals, expected) => {
    expect(toGpaInput({ ...EXAMPLE, ...totals })).toStrictEqual(expected);
  });

  describe('the hand-worked example', () => {
    /** TEST DATA: a signed copy of the sample. It says nothing about any real rule's approval. */
    function signedSample() {
      const check = checkRule(
        {
          ...structuredClone(sampleRule),
          status: 'approved',
          approval: { approvedBy: 'Test data', approvedOn: '2026-12-22' },
          requirements: sampleRule.requirements.map((requirement) => ({
            ...requirement,
            locator: 'Sample heading',
            ...(requirement.id === 'cumulative-gpa' ? { minimum: 3.67 } : {}),
          })),
        },
        SAMPLE_ID,
      );
      if (!check.ok) throw new Error(JSON.stringify(check.problems));
      return check.rule;
    }

    function typedExample(): SavedRecord {
      const gpa = readGpaForm({ cumulativeGpa: '3.666', gpaHours: '45' });
      const course = typedCourse();
      if (!gpa.ok || !course.ok) throw new Error('Expected both forms to be read');
      const original = { cumulativeGpa: null, gpaHours: null };
      const withGpa = mustApply(emptyRecord(), { kind: 'set-gpa', original, totals: gpa.value });
      const record = mustApply(withGpa, { kind: 'add-course', course: course.value });
      const parsed = parseRecord(serializeRecord(record));
      if (parsed.state !== 'ok') throw new Error(`Expected a readable record, got ${parsed.state}`);
      return parsed.record;
    }

    test('typed, saved and read back gives the design’s record', () => {
      expect(typedExample()).toStrictEqual(EXAMPLE);
    });

    test('checkRecord: 3.666 is below 3.67, and CS 225 is 1 of 2', () => {
      const result = checkRecord(signedSample(), toStudentRecord(typedExample()));
      if (result.state !== 'checked') throw new Error(`Expected a checked record, got ${result.state}`);
      const outcomes = Object.fromEntries(result.results.map(({ id, outcome }) => [id, outcome]));
      expect(outcomes).toMatchObject({ 'cumulative-gpa': 'not-met', 'cs-courses': 'not-met' });
    });

    test('gpaNeeded: 3.67 x 60 - 3.666 x 45 = 55.23, and 55.23 / 15 = 3.682', () => {
      const input = toGpaInput(typedExample());
      if (input === null) throw new Error('Expected a GPA and hours');
      const result = gpaNeeded({ ...input, targetGpa: 3.67, plannedHours: 15 });
      expect(result).toStrictEqual({
        outcome: 'reachable', neededAverage: expect.any(Number), neededText: '3.68',
      });
      if ('neededAverage' in result) expect(result.neededAverage).toBeCloseTo(3.682, 9);
    });
  });
});
