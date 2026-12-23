import {
  GPA_SCOPES,
  MIN_GRADES,
  REQUIREMENT_TYPES,
  RULE_STATUSES,
  type ActionRequirement,
  type ApplicationWindow,
  type Approval,
  type CoursePoolRequirement,
  type CoursesRequirement,
  type GpaRequirement,
  type MajorRule,
  type RequirementType,
  type Source,
  type TimingRequirement,
} from './rule-types';

export type RuleProblem = { path: string; message: string };
export type RuleCheck =
  | { ok: true; rule: MajorRule }
  | { ok: false; problems: RuleProblem[] };

type UncheckedObject = Record<string, unknown>;

/** What a value must be. The wording completes the sentence "must be ...". */
type Expectation = {
  wording: string;
  accepts: (value: unknown) => boolean;
  /** True when null means "the page doesn't state it", which needs an advisor question. */
  nullIsUnstated?: boolean;
};

/** A value and where it was found, so a repeat can be reported at the later place. */
type Located = { path: string; value: string };

type Findings = {
  /** Keyed by path, so each path keeps only its first problem. */
  problems: Map<string, string>;
  /** True once a value is null because the page doesn't state it. */
  hasUnstatedValue: boolean;
};

/** Facts from elsewhere in the file that a nested check needs. */
type FileContext = {
  status: unknown;
  /** Null when `sources` can't be used, so lookups are skipped. */
  sourceIds: Set<string> | null;
};

// Kinds of value.

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RULE_ID = /^[a-z0-9]+(-[a-z0-9]+)*\/[a-z0-9]+(-[a-z0-9]+)*$/;
const COURSE_CODE = /^[A-Z]+( [A-Z]+)* \d{3}[A-Z]?$/;
const HTTPS_LINK = /^https:\/\/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(\/\S*)?$/;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

function isObject(value: unknown): value is UncheckedObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0;
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG.test(value);
}

function isRuleId(value: unknown): value is string {
  return typeof value === 'string' && RULE_ID.test(value);
}

function isCourseCode(value: unknown): value is string {
  return typeof value === 'string' && COURSE_CODE.test(value);
}

function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_SHAPE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  // An impossible day rolls over (February 30 becomes March 2), so compare what comes back.
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isPositiveWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isRequirementType(value: unknown): value is RequirementType {
  return REQUIREMENT_TYPES.some((type) => type === value);
}

function oneOf(allowed: readonly string[]): Expectation {
  const last = allowed.slice(-1).join();
  const others = allowed.slice(0, -1).join(', ');
  return {
    wording: others === '' ? last : `${others} or ${last}`,
    accepts: (value) => allowed.some((option) => option === value),
  };
}

/** For a value that is null when the page doesn't state it. */
function orNull(expected: Expectation): Expectation {
  return {
    wording: `${expected.wording} or null`,
    accepts: (value) => value === null || expected.accepts(value),
    nullIsUnstated: true,
  };
}

/** Accepts null here, because checkApproval decides from the status whether null is right. */
function nullCheckedByStatus(expected: Expectation): Expectation {
  return { ...expected, accepts: (value) => value === null || expected.accepts(value) };
}

const OBJECT: Expectation = { wording: 'an object', accepts: isObject };
const NON_EMPTY_LIST: Expectation = {
  wording: 'a list with at least one entry',
  accepts: isNonEmptyList,
};
const QUESTION_LIST: Expectation = {
  wording: "a list of text entries that aren't blank",
  accepts: Array.isArray,
};
const TEXT: Expectation = { wording: "text that isn't blank", accepts: isNonBlankText };
const TRUE_OR_FALSE: Expectation = {
  wording: 'true or false',
  accepts: (value) => typeof value === 'boolean',
};
const COUNT: Expectation = {
  wording: 'a whole number of 1 or more',
  accepts: isPositiveWholeNumber,
};
const DATE: Expectation = {
  wording: 'a real date written as YYYY-MM-DD',
  accepts: isRealDate,
};
const LOCAL_ID: Expectation = {
  wording: 'lowercase words joined by hyphens',
  accepts: isSlug,
};
const FILE_ID: Expectation = {
  wording: 'lowercase words joined by hyphens, as school/major',
  accepts: isRuleId,
};
const LINK: Expectation = {
  wording: 'a link starting with https://',
  accepts: (value) => typeof value === 'string' && HTTPS_LINK.test(value),
};
const COURSE: Expectation = {
  wording: 'a course code such as STAT 400',
  accepts: isCourseCode,
};
const SCHEMA_VERSION: Expectation = {
  wording: 'the number 1',
  accepts: (value) => value === 1,
};
const GPA_MINIMUM: Expectation = {
  wording: 'a number above 0 and at most 4',
  accepts: (value) => typeof value === 'number' && value > 0 && value <= 4,
};
const INCOMPLETE_POOL: Expectation = {
  wording: 'false until the format can hold a full list',
  accepts: (value) => value === false,
};
const APPROVAL: Expectation = {
  wording: `an object with approvedBy (${TEXT.wording}) and approvedOn (${DATE.wording})`,
  accepts: isObject,
};
const LETTER_GRADE: Expectation = {
  wording: 'a letter grade from A+ to D-',
  accepts: oneOf(MIN_GRADES).accepts,
};
const STATUS = oneOf(RULE_STATUSES);
const REQUIREMENT_TYPE = oneOf(REQUIREMENT_TYPES);
const SCOPE = oneOf(GPA_SCOPES);
// A null locator means nobody has confirmed the heading yet, not that the page is unclear.
const LOCATOR: Expectation = { ...orNull(TEXT), nullIsUnstated: false };

// What each field must be. Record<keyof ...> makes it a type error to add a field to a type
// without saying here what its value must be.

const RULE_FIELDS: Record<keyof MajorRule, Expectation> = {
  schemaVersion: SCHEMA_VERSION,
  id: FILE_ID,
  school: TEXT,
  college: TEXT,
  major: TEXT,
  status: STATUS,
  approval: APPROVAL,
  selective: orNull(TRUE_OR_FALSE),
  sources: NON_EMPTY_LIST,
  requirements: NON_EMPTY_LIST,
  windows: orNull(NON_EMPTY_LIST),
  advisorQuestions: QUESTION_LIST,
};

const APPROVAL_FIELDS: Record<keyof Approval, Expectation> = {
  approvedBy: nullCheckedByStatus(TEXT),
  approvedOn: nullCheckedByStatus(DATE),
};

const SOURCE_FIELDS: Record<keyof Source, Expectation> = {
  id: LOCAL_ID,
  title: TEXT,
  url: LINK,
  checkedOn: DATE,
};

const WINDOW_FIELDS: Record<keyof ApplicationWindow, Expectation> = {
  opens: orNull(DATE),
  closes: orNull(DATE),
  sourceId: TEXT,
};

/** The fields every requirement has. An action has no others. */
const SHARED_FIELDS: Record<keyof ActionRequirement, Expectation> = {
  id: LOCAL_ID,
  type: REQUIREMENT_TYPE,
  label: TEXT,
  sourceId: TEXT,
  locator: LOCATOR,
};

const COURSES_FIELDS: Record<keyof CoursesRequirement, Expectation> = {
  ...SHARED_FIELDS,
  minCount: orNull(COUNT),
  anyOf: NON_EMPTY_LIST,
  minGrade: orNull(LETTER_GRADE),
};

const COURSE_POOL_FIELDS: Record<keyof CoursePoolRequirement, Expectation> = {
  ...SHARED_FIELDS,
  minCount: orNull(COUNT),
  minGrade: orNull(LETTER_GRADE),
  typical: orNull(NON_EMPTY_LIST),
  ifTypicalAlreadyCredited: orNull(NON_EMPTY_LIST),
  excluded: orNull(NON_EMPTY_LIST),
  mustBeTakenAt: orNull(TEXT),
  poolIsComplete: INCOMPLETE_POOL,
};

const GPA_FIELDS: Record<keyof GpaRequirement, Expectation> = {
  ...SHARED_FIELDS,
  scope: orNull(SCOPE),
  minimum: orNull(GPA_MINIMUM),
};

const TIMING_FIELDS: Record<keyof TimingRequirement, Expectation> = {
  ...SHARED_FIELDS,
  latestTerm: orNull(COUNT),
  countsTermsElsewhere: orNull(TRUE_OR_FALSE),
};

const REQUIREMENT_FIELDS: Record<RequirementType, Record<string, Expectation>> = {
  courses: COURSES_FIELDS,
  coursePool: COURSE_POOL_FIELDS,
  gpa: GPA_FIELDS,
  action: SHARED_FIELDS,
  timing: TIMING_FIELDS,
};

// Reporting.

function describe(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return value.length === 0 ? 'an empty list' : 'a list';
  if (isObject(value)) return 'an object';
  return String(value);
}

function report(findings: Findings, path: string, message: string): void {
  if (!findings.problems.has(path)) findings.problems.set(path, message);
}

function checkValue(
  findings: Findings,
  path: string,
  value: unknown,
  expected: Expectation,
): void {
  if (!expected.accepts(value)) {
    report(findings, path, `must be ${expected.wording}, but found ${describe(value)}`);
  }
}

function reportRepeats(findings: Findings, noun: 'id' | 'course', items: Located[]): void {
  const seen = new Set<string>();
  for (const { path, value } of items) {
    if (seen.has(value)) report(findings, path, `repeats the ${noun} "${value}"`);
    seen.add(value);
  }
}

// Checks that read the tables above.

function pathTo(parentPath: string, field: string): string {
  return parentPath === '' ? field : `${parentPath}.${field}`;
}

/** Reports missing fields and wrong values, and notes values the page doesn't state. */
function checkExpectedFields(
  findings: Findings,
  object: UncheckedObject,
  path: string,
  expectations: Record<string, Expectation>,
): void {
  for (const [field, expected] of Object.entries(expectations)) {
    const value = Object.hasOwn(object, field) ? object[field] : undefined;
    if (value === undefined) {
      report(findings, pathTo(path, field), 'is missing');
      continue;
    }
    checkValue(findings, pathTo(path, field), value, expected);
    if (value === null && expected.nullIsUnstated) findings.hasUnstatedValue = true;
  }
}

function checkFields(
  findings: Findings,
  object: UncheckedObject,
  path: string,
  expectations: Record<string, Expectation>,
): void {
  checkExpectedFields(findings, object, path, expectations);
  for (const field of Object.keys(object)) {
    // hasOwn, not `in`: every object inherits names such as toString.
    if (!Object.hasOwn(expectations, field)) {
      report(findings, pathTo(path, field), "isn't a field in the rule format");
    }
  }
}

// Checks for fields that depend on other parts of the file.

function checkSourceId(
  findings: Findings,
  object: UncheckedObject,
  path: string,
  context: FileContext,
): void {
  const { sourceId } = object;
  if (!isNonBlankText(sourceId) || context.sourceIds === null) return;
  if (!context.sourceIds.has(sourceId)) {
    const message = `"${sourceId}" isn't the id of a source in this file`;
    report(findings, pathTo(path, 'sourceId'), message);
  }
}

// Checks for lists.

/** Checks every entry and returns the valid codes, ready for the repeat check. */
function checkCourseCodes(findings: Findings, path: string, codes: unknown): Located[] {
  if (!Array.isArray(codes)) return [];
  const valid: Located[] = [];
  for (const [index, code] of codes.entries()) {
    const codePath = `${path}[${index}]`;
    checkValue(findings, codePath, code, COURSE);
    if (isCourseCode(code)) valid.push({ path: codePath, value: code });
  }
  return valid;
}

type EntryCheck = (entry: UncheckedObject, path: string) => void;

/** Runs a check on each object in a list. The list itself is checked separately. */
function checkEntries(
  findings: Findings,
  path: string,
  list: unknown,
  checkEntry: EntryCheck,
): void {
  if (!Array.isArray(list)) return;
  for (const [index, entry] of list.entries()) {
    const entryPath = `${path}[${index}]`;
    checkValue(findings, entryPath, entry, OBJECT);
    if (isObject(entry)) checkEntry(entry, entryPath);
  }
}

function checkRepeatedIds(findings: Findings, path: string, list: unknown): void {
  const ids: Located[] = [];
  checkEntries(findings, path, list, (entry, entryPath) => {
    if (isSlug(entry.id)) ids.push({ path: pathTo(entryPath, 'id'), value: entry.id });
  });
  reportRepeats(findings, 'id', ids);
}

// Requirements.

function checkLocator(
  findings: Findings,
  requirement: UncheckedObject,
  path: string,
  context: FileContext,
): void {
  if (requirement.locator === null && context.status === 'approved') {
    const message = 'must name the page heading when the status is approved';
    report(findings, pathTo(path, 'locator'), message);
  }
}

function checkMinCountFitsList(
  findings: Findings,
  requirement: UncheckedObject,
  path: string,
): void {
  const { minCount, anyOf } = requirement;
  if (!isPositiveWholeNumber(minCount) || !isNonEmptyList(anyOf)) return;
  if (minCount > anyOf.length) {
    report(findings, pathTo(path, 'minCount'), 'is more than the number of courses listed');
  }
}

function checkCourses(findings: Findings, requirement: UncheckedObject, path: string): void {
  checkMinCountFitsList(findings, requirement, path);

  const { anyOf } = requirement;
  if (!Array.isArray(anyOf)) return;
  const courses: Located[] = [];
  for (const [index, group] of anyOf.entries()) {
    const groupPath = `${pathTo(path, 'anyOf')}[${index}]`;
    checkValue(findings, groupPath, group, NON_EMPTY_LIST);
    courses.push(...checkCourseCodes(findings, groupPath, group));
  }
  reportRepeats(findings, 'course', courses);
}

function checkCoursePool(findings: Findings, requirement: UncheckedObject, path: string): void {
  const courses: Located[] = [];
  for (const field of ['typical', 'ifTypicalAlreadyCredited', 'excluded']) {
    courses.push(...checkCourseCodes(findings, pathTo(path, field), requirement[field]));
  }
  // One list across all three fields: a course can't be both typical and excluded.
  reportRepeats(findings, 'course', courses);
}

function checkRequirement(
  findings: Findings,
  requirement: UncheckedObject,
  path: string,
  context: FileContext,
): void {
  const { type } = requirement;
  if (isRequirementType(type)) {
    checkFields(findings, requirement, path, REQUIREMENT_FIELDS[type]);
  } else {
    // Without a known type we can't tell which other fields belong, so check only the shared ones.
    checkExpectedFields(findings, requirement, path, SHARED_FIELDS);
  }
  if (type === 'courses') checkCourses(findings, requirement, path);
  if (type === 'coursePool') checkCoursePool(findings, requirement, path);
  checkSourceId(findings, requirement, path, context);
  checkLocator(findings, requirement, path, context);
}

// The other parts of a file.

function checkWindow(
  findings: Findings,
  window: UncheckedObject,
  path: string,
  context: FileContext,
): void {
  checkFields(findings, window, path, WINDOW_FIELDS);
  checkSourceId(findings, window, path, context);

  const { opens, closes } = window;
  if (opens === null && closes === null) {
    const message = 'needs at least one date; use "windows": null if none are published';
    report(findings, path, message);
  }
  // Dates written as YYYY-MM-DD sort correctly as text.
  if (isRealDate(opens) && isRealDate(closes) && closes < opens) {
    report(findings, pathTo(path, 'closes'), 'is before the opening date');
  }
}

/** Approval details must be null in a draft and filled in otherwise. */
function checkApproval(findings: Findings, { approval, status }: UncheckedObject): void {
  if (!isObject(approval)) return;
  checkFields(findings, approval, 'approval', APPROVAL_FIELDS);
  for (const field of Object.keys(APPROVAL_FIELDS)) {
    const path = pathTo('approval', field);
    const isEmpty = approval[field] === null;
    if (!isEmpty && status === 'draft') {
      report(findings, path, 'must be null while the status is draft');
    }
    if (isEmpty && (status === 'under-review' || status === 'approved')) {
      report(findings, path, `must be filled in when the status is ${status}`);
    }
  }
}

/** Runs last, because it needs to know whether any other check met a null. */
function checkAdvisorQuestions(findings: Findings, file: UncheckedObject): void {
  const { advisorQuestions } = file;
  if (!Array.isArray(advisorQuestions)) return;
  for (const [index, question] of advisorQuestions.entries()) {
    checkValue(findings, `advisorQuestions[${index}]`, question, TEXT);
  }
  if (advisorQuestions.length === 0 && findings.hasUnstatedValue) {
    const message = "needs an entry, because this file has a value the page doesn't state";
    report(findings, 'advisorQuestions', message);
  }
}

function findSourceIds(sources: unknown): Set<string> | null {
  if (!isNonEmptyList(sources)) return null;
  const ids = new Set<string>();
  for (const source of sources) {
    // Badly written ids count too, so one bad id isn't also reported at every place it's used.
    if (isObject(source) && typeof source.id === 'string') ids.add(source.id);
  }
  return ids;
}

function checkFile(findings: Findings, file: UncheckedObject, expectedId: string): void {
  const context: FileContext = {
    status: file.status,
    sourceIds: findSourceIds(file.sources),
  };

  checkFields(findings, file, '', RULE_FIELDS);
  if (isRuleId(file.id) && file.id !== expectedId) {
    report(findings, 'id', `must match the file's location, "${expectedId}"`);
  }
  checkApproval(findings, file);

  checkEntries(findings, 'sources', file.sources, (source, path) =>
    checkFields(findings, source, path, SOURCE_FIELDS),
  );
  checkRepeatedIds(findings, 'sources', file.sources);

  checkEntries(findings, 'requirements', file.requirements, (requirement, path) =>
    checkRequirement(findings, requirement, path, context),
  );
  checkRepeatedIds(findings, 'requirements', file.requirements);

  checkEntries(findings, 'windows', file.windows, (window, path) =>
    checkWindow(findings, window, path, context),
  );

  checkAdvisorQuestions(findings, file);
}

/**
 * Checks that a value is a well-formed rule and lists every problem found.
 * Passing doesn't mean the rule is true or approved.
 *
 * expectedId is the file's place in its folder, such as "uiuc/statistics-computer-science".
 */
export function checkRule(value: unknown, expectedId: string): RuleCheck {
  if (!isObject(value)) {
    const message = `must be ${OBJECT.wording}, but found ${describe(value)}`;
    return { ok: false, problems: [{ path: '(file)', message }] };
  }

  const findings: Findings = { problems: new Map(), hasUnstatedValue: false };
  checkFile(findings, value, expectedId);
  if (findings.problems.size > 0) {
    const problems = Array.from(findings.problems, ([path, message]) => ({ path, message }));
    return { ok: false, problems };
  }

  // The only cast to MajorRule in the project: every field has just been checked.
  return { ok: true, rule: value as MajorRule };
}
