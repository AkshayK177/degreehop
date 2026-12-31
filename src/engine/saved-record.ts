import { MAX_GPA, MAX_HOURS } from './gpa-target';
import {
  normalizeCourseCode,
  RECORD_GRADES,
  WHERE_TAKEN,
  type RecordCourse,
  type RecordGrade,
  type StudentRecord,
  type WhereTaken,
} from './student-record';

/** Raise this for any change to the format, and teach parseRecord to upgrade older records. */
export const RECORD_VERSION = 1;
/** Must match `school` in the UIUC rule files. */
export const RECORD_SCHOOL = 'University of Illinois Urbana-Champaign';
export const MAX_CREDIT_HOURS = 30;
export const TERM_SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
export type TermSeason = (typeof TERM_SEASONS)[number];

/** Always complete. If either half is unknown, the whole term is null. */
export type Term = { season: TermSeason; year: number };

/** In all of these, null means not entered. It never means 0. */
export type CourseDetails = RecordCourse & { creditHours: number | null; term: Term | null };
export type SavedCourse = CourseDetails & { id: number };
export type GpaTotals = { cumulativeGpa: number | null; gpaHours: number | null };

export type SavedRecord = GpaTotals & {
  version: typeof RECORD_VERSION;
  school: typeof RECORD_SCHOOL;
  courses: SavedCourse[];
};

/** Number fields hold the text exactly as typed. */
export type CourseForm = {
  code: string;
  grade: RecordGrade | null;
  whereTaken: WhereTaken;
  creditHours: string;
  season: TermSeason | null;
  year: string;
};
export type GpaForm = { cumulativeGpa: string; gpaHours: string };

type FormProblem<Form> = { input: keyof Form; message: string };
export type FormResult<Form, Value> =
  | { ok: true; value: Value }
  | { ok: false; problems: FormProblem<Form>[] };

/** `original` is what the student was looking at. */
export type RecordChange =
  | { kind: 'add-course'; course: CourseDetails }
  | { kind: 'edit-course'; original: SavedCourse; course: CourseDetails }
  | { kind: 'remove-course'; original: SavedCourse }
  | { kind: 'set-gpa'; original: GpaTotals; totals: GpaTotals };

export type ParsedRecord =
  | { state: 'ok'; record: SavedRecord }
  | { state: 'newer' }
  | { state: 'damaged' };

const MIN_YEAR = 1950;
const MAX_YEAR = 2100;
const HOURS_DECIMALS = 2;
/** Beyond about 15 digits, a computer would silently round what the student typed. */
const GPA_DECIMALS = 10;

/** Digits with an optional point or comma. Refuses signs, exponents and inner spaces. */
const TYPED_NUMBER = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
const TYPED_YEAR = /^\d{4}$/;

const CODE_PROBLEM = 'Enter a course code such as STAT 400.';
const CREDIT_HOURS_PROBLEM =
  'Enter credit hours as a number from 0 to 30, with up to 2 decimal places.';
const SEASON_MISSING = 'Choose a season, or clear the year.';
const YEAR_MISSING = 'Enter a year, or clear the season.';
const YEAR_PROBLEM = 'Enter a four-digit year such as 2026.';
const GPA_PROBLEM =
  'Enter your cumulative GPA as a number from 0 to 4, with up to 10 decimal places.';
const GPA_HOURS_PROBLEM =
  'Enter your GPA hours as a number from 0 to 1,000, with up to 2 decimal places.';
const GPA_WITHOUT_HOURS =
  "You can't have a GPA with 0 GPA hours. Correct the hours or clear the GPA.";

// From the form.

export function readCourseForm(form: CourseForm): FormResult<CourseForm, CourseDetails> {
  const problems: FormProblem<CourseForm>[] = [];

  const code = readCode(form.code);
  if (code === null) problems.push({ input: 'code', message: CODE_PROBLEM });

  const creditHours = readNumber(form.creditHours, MAX_CREDIT_HOURS, HOURS_DECIMALS);
  if (creditHours === 'invalid') {
    problems.push({ input: 'creditHours', message: CREDIT_HOURS_PROBLEM });
  }

  const term = readTerm(form.season, form.year);
  if (!term.ok) problems.push(...term.problems);

  // The same as problems.length > 0, but written so TypeScript knows every value is good.
  if (code === null || creditHours === 'invalid' || !term.ok) return { ok: false, problems };

  const { grade, whereTaken } = form;
  return { ok: true, value: { code, grade, whereTaken, creditHours, term: term.value } };
}

export function readGpaForm(form: GpaForm): FormResult<GpaForm, GpaTotals> {
  const problems: FormProblem<GpaForm>[] = [];

  const cumulativeGpa = readNumber(form.cumulativeGpa, MAX_GPA, GPA_DECIMALS);
  if (cumulativeGpa === 'invalid') problems.push({ input: 'cumulativeGpa', message: GPA_PROBLEM });

  const gpaHours = readNumber(form.gpaHours, MAX_HOURS, HOURS_DECIMALS);
  if (gpaHours === 'invalid') {
    problems.push({ input: 'gpaHours', message: GPA_HOURS_PROBLEM });
  } else if (gpaHours === 0 && cumulativeGpa !== null) {
    problems.push({ input: 'gpaHours', message: GPA_WITHOUT_HOURS });
  }

  if (cumulativeGpa === 'invalid' || gpaHours === 'invalid' || problems.length > 0) {
    return { ok: false, problems };
  }
  return { ok: true, value: { cumulativeGpa, gpaHours } };
}

/** A pasted code millions of characters long can make the pattern match throw. */
function readCode(typed: string): string | null {
  try {
    return normalizeCourseCode(typed);
  } catch {
    return null;
  }
}

/** Blank gives null. Too many decimal places is invalid, because nothing is ever rounded. */
function readNumber(typed: string, max: number, maxDecimals: number): number | null | 'invalid' {
  const text = typed.trim();
  if (text === '') return null;
  if (!TYPED_NUMBER.test(text)) return 'invalid';

  const withPoint = text.replace(',', '.');
  const [, decimals = ''] = withPoint.split('.');
  const value = Number(withPoint);
  return decimals.length <= maxDecimals && value <= max ? value : 'invalid';
}

function readTerm(season: TermSeason | null, typedYear: string): FormResult<CourseForm, Term | null> {
  const text = typedYear.trim();
  if (text === '') {
    if (season === null) return { ok: true, value: null };
    return { ok: false, problems: [{ input: 'year', message: YEAR_MISSING }] };
  }

  const year = Number(text);
  if (!TYPED_YEAR.test(text) || !isYear(year)) {
    return { ok: false, problems: [{ input: 'year', message: YEAR_PROBLEM }] };
  }
  if (season === null) {
    return { ok: false, problems: [{ input: 'season', message: SEASON_MISSING }] };
  }
  return { ok: true, value: { season, year } };
}

// Changing the record.

export function emptyRecord(): SavedRecord {
  return {
    version: RECORD_VERSION,
    school: RECORD_SCHOOL,
    cumulativeGpa: null,
    gpaHours: null,
    courses: [],
  };
}

/**
 * Returns null if `original` no longer matches the record. New values are saved as given, so
 * they must come from readCourseForm or readGpaForm, or parseRecord may refuse them later.
 */
export function applyChange(record: SavedRecord, change: RecordChange): SavedRecord | null {
  const { courses } = record;
  switch (change.kind) {
    case 'add-course': {
      const highestId = courses.reduce((highest, { id }) => Math.max(highest, id), 0);
      const added = copyCourse({ ...change.course, id: highestId + 1 });
      return { ...record, courses: [...courses, added] };
    }
    case 'edit-course': {
      const { original } = change;
      if (!hasCourse(courses, original)) return null;
      const edited = copyCourse({ ...change.course, id: original.id });
      return {
        ...record,
        courses: courses.map((course) => (course.id === original.id ? edited : course)),
      };
    }
    case 'remove-course': {
      const { original } = change;
      if (!hasCourse(courses, original)) return null;
      return { ...record, courses: courses.filter(({ id }) => id !== original.id) };
    }
    case 'set-gpa': {
      const { original, totals } = change;
      const isUnchanged =
        record.cumulativeGpa === original.cumulativeGpa && record.gpaHours === original.gpaHours;
      if (!isUnchanged) return null;
      // Named one by one, so passing a whole record as `totals` can't replace the courses.
      return { ...record, cumulativeGpa: totals.cumulativeGpa, gpaHours: totals.gpaHours };
    }
  }
}

/** True only if the course is there and every field still matches. */
function hasCourse(courses: SavedCourse[], original: SavedCourse): boolean {
  const current = courses.find(({ id }) => id === original.id);
  // copyCourse puts the fields in one fixed order, so equal courses give equal text.
  return (
    current !== undefined &&
    JSON.stringify(copyCourse(current)) === JSON.stringify(copyCourse(original))
  );
}

/** Keeps only the known fields, because parseRecord refuses a record with any others. */
function copyCourse({ id, code, grade, whereTaken, creditHours, term }: SavedCourse): SavedCourse {
  return {
    id,
    code,
    grade,
    whereTaken,
    creditHours,
    term: term === null ? null : { season: term.season, year: term.year },
  };
}

// To and from saved text.

export function serializeRecord(record: SavedRecord): string {
  return JSON.stringify(record);
}

/** Never repairs or guesses. Text it can't read exactly is `damaged`, or `newer`. */
export function parseRecord(text: string): ParsedRecord {
  try {
    const value: unknown = JSON.parse(text);
    if (isNewer(value)) return { state: 'newer' };
    return isSavedRecord(value) ? { state: 'ok', record: value } : { state: 'damaged' };
  } catch {
    // Usually text that isn't JSON. Also covers text too long or deep for the device to check.
    return { state: 'damaged' };
  }
}

type Check = (value: unknown) => boolean;

// Listing every field by type means a new field won't compile until it has a check here.
const TERM_CHECKS: Record<keyof Term, Check> = {
  season: (value) => isOneOf(TERM_SEASONS, value),
  year: isYear,
};
const COURSE_CHECKS: Record<keyof SavedCourse, Check> = {
  // Past the safe limit, computers can't tell neighboring whole numbers apart.
  id: (value) => Number.isSafeInteger(value) && isInRange(value, 1, Infinity),
  code: (value) => typeof value === 'string' && normalizeCourseCode(value) === value,
  grade: (value) => value === null || isOneOf(RECORD_GRADES, value),
  whereTaken: (value) => isOneOf(WHERE_TAKEN, value),
  creditHours: (value) => value === null || isInRange(value, 0, MAX_CREDIT_HOURS),
  term: (value) => value === null || matchesExactly(value, TERM_CHECKS),
};
const RECORD_CHECKS: Record<keyof SavedRecord, Check> = {
  version: (value) => value === RECORD_VERSION,
  school: (value) => value === RECORD_SCHOOL,
  cumulativeGpa: (value) => value === null || isInRange(value, 0, MAX_GPA),
  gpaHours: (value) => value === null || isInRange(value, 0, MAX_HOURS),
  courses: (value) =>
    Array.isArray(value) && value.every((course) => matchesExactly(course, COURSE_CHECKS)),
};

function isNewer(value: unknown): boolean {
  if (!isObject(value)) return false;
  const { version } = value;
  return typeof version === 'number' && Number.isInteger(version) && version > RECORD_VERSION;
}

function isSavedRecord(value: unknown): value is SavedRecord {
  if (!matchesExactly<SavedRecord>(value, RECORD_CHECKS)) return false;
  const ids = new Set(value.courses.map(({ id }) => id));
  return ids.size === value.courses.length;
}

/** True if the value has exactly the listed fields and each one passes its check. */
function matchesExactly<Shape>(
  value: unknown,
  checks: Record<keyof Shape, Check>,
): value is Shape {
  if (!isObject(value)) return false;
  const expected = Object.entries<Check>(checks);
  return (
    Object.keys(value).length === expected.length &&
    // A missing field reads as undefined, which fails every check.
    expected.every(([name, check]) => check(value[name]))
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf(allowed: readonly unknown[], value: unknown): boolean {
  return allowed.includes(value);
}

function isInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && value >= min && value <= max;
}

function isYear(value: unknown): boolean {
  return Number.isInteger(value) && isInRange(value, MIN_YEAR, MAX_YEAR);
}

// For the existing engine functions.

export function toStudentRecord({ cumulativeGpa, courses }: SavedRecord): StudentRecord {
  return {
    cumulativeGpa,
    courses: courses.map(({ code, grade, whereTaken }) => ({ code, grade, whereTaken })),
  };
}

/** null means ask the student for what's missing. Never fill it with 0. */
export function toGpaInput(
  record: SavedRecord,
): { currentGpa: number | null; completedHours: number } | null {
  const { cumulativeGpa, gpaHours } = record;
  if (gpaHours === null) return null;
  // With 0 hours there is no GPA yet, so a missing one is fine.
  if (gpaHours > 0 && cumulativeGpa === null) return null;
  return { currentGpa: cumulativeGpa, completedHours: gpaHours };
}
