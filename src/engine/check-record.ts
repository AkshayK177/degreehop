import { MAX_GPA } from './gpa-target';
import type {
  CoursePoolRequirement,
  CoursesRequirement,
  GpaRequirement,
  MajorRule,
  MinGrade,
  Requirement,
  RequirementType,
} from './rule-types';
import {
  normalizeCourseCode,
  type RecordCourse,
  type RecordGrade,
  type StudentRecord,
} from './student-record';

export type RequirementOutcome = 'met' | 'not-met' | 'needs-advisor';

export type ResultSource = {
  title: string;
  url: string;
  checkedOn: string;
  locator: string | null;
};

/** Has no outcome, so a screen can't show one by mistake. */
export type ListedRequirement = {
  id: string;
  type: RequirementType;
  label: string;
  source: ResultSource;
};

/** Explains one course. `counts` is not a requirement result, so never show it as one. */
export type CourseNote = { course: string; counts: 'yes' | 'maybe' | 'no'; note: string };

export type RequirementResult = ListedRequirement & {
  outcome: RequirementOutcome;
  reason: string;
  /** Courses that matter to this requirement, in record order. Always [] for a GPA. */
  courses: CourseNote[];
};

export type RecordProblem =
  | { input: 'cumulativeGpa'; message: string }
  | { input: 'course'; index: number; message: string };

export type RecordCheck =
  | { state: 'not-verified'; selective: boolean | null; requirements: ListedRequirement[] }
  | { state: 'invalid-input'; problems: RecordProblem[] }
  | {
      state: 'checked';
      selective: boolean | null;
      /** Course and GPA requirements, in the rule's order. */
      results: RequirementResult[];
      /** Action and timing requirements, in the rule's order. */
      toDo: ListedRequirement[];
    };

type CourseRequirement = CoursesRequirement | CoursePoolRequirement;

type Judgment = { outcome: RequirementOutcome; reason: string };

/**
 * What one entry says before its group is combined. Two answers need more work:
 * - unanswered: the student hasn't said where the course was taken. Becomes `maybe`.
 * - stand-in: good enough, but only in place of a typical course. Its note is used if it counts.
 */
type EntryAnswer = { counts: CourseNote['counts'] | 'unanswered' | 'stand-in'; note: string };

/** Every entry for one course, which may have been entered under more than one number. */
type CourseGroup = { course: string; entries: RecordCourse[] };

type JudgedGroup = CourseGroup & { answer: EntryAnswer };

/**
 * UIUC's order, from Student Code 3-103. Compare positions, not grade points, because A+ and A
 * are both worth 4.00. Check UT Austin's scale before adding its majors.
 */
const GRADES_HIGH_TO_LOW: readonly MinGrade[] = [
  'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-',
];

const GPA_PROBLEM = 'Enter your cumulative GPA as a number from 0 to 4.';
const COURSE_PROBLEM = 'Enter a course code such as STAT 400.';

/**
 * Compares a student's record with each requirement of one major and says why.
 * Pass only a rule that came from checkRule.
 */
export function checkRecord(rule: MajorRule, record: StudentRecord): RecordCheck {
  const { selective } = rule;
  // First, so that nothing is calculated from a rule Akshay hasn't approved.
  if (rule.status !== 'approved') {
    const requirements = rule.requirements.map((requirement) => listRequirement(rule, requirement));
    return { state: 'not-verified', selective, requirements };
  }

  const { problems, courses } = readRecord(record);
  if (problems.length > 0) return { state: 'invalid-input', problems };

  const results: RequirementResult[] = [];
  const toDo: ListedRequirement[] = [];
  for (const requirement of rule.requirements) {
    const listed = listRequirement(rule, requirement);
    switch (requirement.type) {
      case 'courses':
      case 'coursePool': {
        const notes = explainCourses(requirement, courses, rule.school);
        const judgment = judgeCount(requirement, notes, courses.length === 0);
        results.push({ ...listed, ...judgment, courses: notes });
        break;
      }
      case 'gpa':
        results.push({ ...listed, ...judgeGpa(requirement, record.cumulativeGpa), courses: [] });
        break;
      case 'action':
      case 'timing':
        toDo.push(listed);
        break;
    }
  }
  return { state: 'checked', selective, results, toDo };
}

/** The parts of a requirement that are safe to show whether or not the rule is approved. */
function listRequirement(rule: MajorRule, requirement: Requirement): ListedRequirement {
  const { id, type, label, sourceId, locator } = requirement;
  // checkRule has already rejected a sourceId with no source, so the `?? ''` never shows.
  const source = rule.sources.find((candidate) => candidate.id === sourceId);
  return {
    id,
    type,
    label,
    source: {
      title: source?.title ?? '',
      url: source?.url ?? '',
      checkedOn: source?.checkedOn ?? '',
      locator,
    },
  };
}

// Reading the record.

/** Lists every problem, GPA first, and returns copies of the courses with normalized codes. */
function readRecord(record: StudentRecord): {
  problems: RecordProblem[];
  courses: RecordCourse[];
} {
  const problems: RecordProblem[] = [];
  const courses: RecordCourse[] = [];

  if (record.cumulativeGpa !== null && !isValidGpa(record.cumulativeGpa)) {
    problems.push({ input: 'cumulativeGpa', message: GPA_PROBLEM });
  }
  for (const [index, course] of record.courses.entries()) {
    const code = normalizeCourseCode(course.code);
    if (code === null) problems.push({ input: 'course', index, message: COURSE_PROBLEM });
    else courses.push({ ...course, code });
  }
  return { problems, courses };
}

function isValidGpa(gpa: number): boolean {
  return Number.isFinite(gpa) && gpa >= 0 && gpa <= MAX_GPA;
}

// GPA.

function judgeGpa({ scope, minimum }: GpaRequirement, gpa: number | null): Judgment {
  if (scope === null) {
    return needsAdvisor("We couldn't confirm which GPA this means. Ask an advisor.");
  }
  if (minimum === null) {
    return needsAdvisor("We couldn't confirm the minimum GPA. Ask an advisor.");
  }
  if (gpa === null) {
    return needsAdvisor("You haven't entered your cumulative GPA. Add it, or ask an advisor.");
  }

  // Both numbers are stored as typed, so they compare exactly. Rounding could hide a shortfall.
  const yourGpa = `Your cumulative GPA of ${String(gpa)}`;
  const theMinimum = `the published minimum of ${String(minimum)}`;
  if (gpa < minimum) {
    return { outcome: 'not-met', reason: `${yourGpa} is below ${theMinimum}.` };
  }
  const reason = `${yourGpa} meets ${theMinimum}.`;
  if (gpa > minimum) return { outcome: 'met', reason };
  // A GPA exactly at the minimum may have been rounded up before it was typed.
  const askForDecimals = 'If your school record shows more decimal places, enter all of them.';
  return { outcome: 'met', reason: `${reason} ${askForDecimals}` };
}

function needsAdvisor(reason: string): Judgment {
  return { outcome: 'needs-advisor', reason };
}

// Counting courses.

function judgeCount(
  requirement: CourseRequirement,
  notes: CourseNote[],
  recordIsEmpty: boolean,
): Judgment {
  const { minCount } = requirement;
  if (recordIsEmpty) {
    return needsAdvisor("You haven't entered any courses yet. Add them, or ask an advisor.");
  }
  if (minCount === null) {
    return needsAdvisor("We couldn't confirm how many courses are needed. Ask an advisor.");
  }
  // Without a subject we can't tell which courses matter, so "not met" would be a guess.
  if (requirement.type === 'coursePool' && findSubjects(requirement).length === 0) {
    return needsAdvisor("We couldn't confirm which courses count. Ask an advisor.");
  }

  const yes = notes.filter(({ counts }) => counts === 'yes').length;
  const maybe = notes.filter(({ counts }) => counts === 'maybe').length;
  const needed = minCount === 1 ? '1 course' : `${minCount} courses`;
  if (yes >= minCount) {
    return { outcome: 'met', reason: `Your record has the ${needed} needed.` };
  }

  const soFar = `Your record has ${yes} of the ${needed} needed.`;
  // An unclear course matters only when it could change the answer.
  if (yes + maybe >= minCount) {
    return needsAdvisor(
      `${soFar} Read the note on each unconfirmed course, then ask an advisor if it's still unclear.`,
    );
  }
  return { outcome: 'not-met', reason: `${soFar} ${suggestMissingCourse(requirement)}` };
}

function suggestMissingCourse(requirement: CourseRequirement): string {
  const addIt = 'If you took another one, add it.';
  if (requirement.type === 'courses') return addIt;
  const subjects = findSubjects(requirement).join(' or ');
  return `${addIt} If a course also has a ${subjects} number, enter that number.`;
}

// Deciding whether each course counts.

/** One note for each course that matters to this requirement, in record order. */
function explainCourses(
  requirement: CourseRequirement,
  courses: RecordCourse[],
  school: string,
): CourseNote[] {
  const groups = groupCourses(requirement, courses).map((group) => {
    const answers = group.entries.map((entry) => judgeEntry(requirement, entry, school));
    return { ...group, answer: combineAnswers(answers) };
  });
  const standIns = settleStandIns(requirement, groups);
  return groups.map(({ course, answer }) => standIns.get(course) ?? toNote(course, answer));
}

/** Puts entries for the same course together, and leaves out courses that don't matter. */
function groupCourses(requirement: CourseRequirement, courses: RecordCourse[]): CourseGroup[] {
  const entriesByKey = new Map<string, RecordCourse[]>();
  for (const entry of courses) {
    const key = findGroupKey(requirement, entry.code);
    if (key !== null) entriesByKey.set(key, [...(entriesByKey.get(key) ?? []), entry]);
  }
  return Array.from(entriesByKey.values(), (entries) => ({
    course: Array.from(new Set(entries.map(({ code }) => code))).join(' / '),
    entries: dropReplacedWithdrawals(entries),
  }));
}

/** The same for every number of one course. Null when the course doesn't matter. */
function findGroupKey(requirement: CourseRequirement, code: string): string | null {
  if (requirement.type === 'coursePool') {
    return findSubjects(requirement).includes(subjectOf(code)) ? code : null;
  }
  return requirement.anyOf.find((codes) => codes.includes(code))?.join(' / ') ?? null;
}

/** The subjects of every course a pool names. The format has no field for them. */
function findSubjects(pool: CoursePoolRequirement): string[] {
  const named = [
    ...(pool.typical ?? []),
    ...(pool.ifTypicalAlreadyCredited ?? []),
    ...(pool.excluded ?? []),
  ];
  return Array.from(new Set(named.map(subjectOf)));
}

/** "C S 312" gives "C S". */
function subjectOf(code: string): string {
  return code.slice(0, code.lastIndexOf(' '));
}

/** A withdrawn attempt says nothing once the student has another attempt. */
function dropReplacedWithdrawals(entries: RecordCourse[]): RecordCourse[] {
  const others = entries.filter(({ grade }) => grade !== 'withdrawn');
  return others.length > 0 ? others : entries;
}

/**
 * The order of these checks matters: the first match wins. What is certain wherever the course
 * was taken comes first, then what is unclear. Only an entry that passes them all can count.
 */
function judgeEntry(
  requirement: CourseRequirement,
  { code, grade, whereTaken }: RecordCourse,
  school: string,
): EntryAnswer {
  const { minGrade } = requirement;
  const pool = requirement.type === 'coursePool' ? requirement : null;
  const requiredSchool = pool?.mustBeTakenAt ?? null;

  if (pool?.excluded?.includes(code)) {
    return no("The official page says this course doesn't count.");
  }
  if (grade === 'F' || grade === 'no-credit' || grade === 'withdrawn') {
    return no("You didn't earn credit for this course.");
  }
  if (minGrade !== null && isLetterGrade(grade) && isBelow(grade, minGrade)) {
    return no(`${grade} is below the minimum grade of ${minGrade}.`);
  }
  if (whereTaken === 'transfer-or-exam' && requiredSchool !== null) {
    return no(
      `Transfer or exam credit doesn't count here. The course must be taken at ${requiredSchool}.`,
    );
  }
  // Not `=== 'not-answered'`, so that an unexpected saved value can't pass as taken here.
  if (whereTaken !== 'taken-here' && whereTaken !== 'transfer-or-exam') {
    const note = `Tell us where you took this course: at ${school}, or as transfer or exam credit.`;
    return { counts: 'unanswered', note };
  }
  if (grade === 'in-progress') {
    return maybe("This course isn't finished, so it may not count yet.");
  }
  if (grade === null) return maybe("You haven't entered a grade for this course.");
  if (whereTaken === 'transfer-or-exam') {
    return maybe("We couldn't confirm whether transfer or exam credit counts here.");
  }
  if (minGrade === null) {
    return maybe("We couldn't confirm the minimum grade for this course.");
  }
  // Only `credit` should be left here. Checking for a letter also stops an unexpected value.
  if (!isLetterGrade(grade)) {
    return maybe(
      `This course has no letter grade to compare with the minimum of ${minGrade}.`,
    );
  }
  if (requiredSchool !== null && requiredSchool !== school) {
    return maybe(`We couldn't confirm that this course was taken at ${requiredSchool}.`);
  }

  const countsWithGrade = `Counts with a grade of ${grade}`;
  if (pool?.ifTypicalAlreadyCredited?.includes(code)) {
    const note = `${countsWithGrade}, in place of a course you have transfer or exam credit for.`;
    return { counts: 'stand-in', note };
  }
  if (pool !== null && !pool.typical?.includes(code)) {
    return maybe(
      "The official page doesn't name this course, so we couldn't confirm that it counts.",
    );
  }
  return { counts: 'yes', note: `${countsWithGrade}.` };
}

function no(note: string): EntryAnswer {
  return { counts: 'no', note };
}

function maybe(note: string): EntryAnswer {
  return { counts: 'maybe', note };
}

function isLetterGrade(grade: RecordGrade | null): grade is MinGrade {
  return GRADES_HIGH_TO_LOW.some((letter) => letter === grade);
}

function isBelow(grade: MinGrade, minGrade: MinGrade): boolean {
  return GRADES_HIGH_TO_LOW.indexOf(grade) > GRADES_HIGH_TO_LOW.indexOf(minGrade);
}

/** Turns the answers for every attempt at one course into one answer. */
function combineAnswers(answers: EntryAnswer[]): EntryAnswer {
  // First, because saying where the course was taken may settle it.
  const unanswered = answers.find(({ counts }) => counts === 'unanswered');
  if (unanswered !== undefined) return unanswered;

  const [first] = answers;
  if (answers.every(({ counts }) => counts === first.counts)) return first;
  return maybe(
    "You entered this course more than once. We couldn't confirm which attempt counts.",
  );
}

/** Any stand-in has been settled by now, so what isn't a plain yes or no is unclear. */
function toNote(course: string, { counts, note }: EntryAnswer): CourseNote {
  return { course, counts: counts === 'yes' || counts === 'no' ? counts : 'maybe', note };
}

// Stand-ins: courses that count only in place of a typical course the student has credit for.

/** Decides each stand-in on the record. Follows the rule's order, because it matters. */
function settleStandIns(
  requirement: CourseRequirement,
  groups: JudgedGroup[],
): Map<string, CourseNote> {
  const settled = new Map<string, CourseNote>();
  if (requirement.type !== 'coursePool') return settled;

  let placesLeft = countOpenPlaces(requirement, groups);
  let firstNotCounting: string | null = null;
  for (const course of requirement.ifTypicalAlreadyCredited ?? []) {
    const answer = groups.find((group) => group.course === course)?.answer;
    if (answer?.counts === 'stand-in') {
      settled.set(course, settleStandIn(course, answer.note, placesLeft, firstNotCounting));
    }
    if (settled.get(course)?.counts === 'yes') placesLeft -= 1;
    else firstNotCounting ??= course;
  }
  return settled;
}

function settleStandIn(
  course: string,
  noteIfItCounts: string,
  placesLeft: number,
  earlierNotCounting: string | null,
): CourseNote {
  if (placesLeft === 0) {
    const note =
      'The official page names this course for students who already have credit for the usual ' +
      "ones. We couldn't confirm that it counts for you.";
    return { course, counts: 'maybe', note };
  }
  if (earlierNotCounting !== null) {
    const note = `We couldn't confirm that this course counts unless ${earlierNotCounting} counts too.`;
    return { course, counts: 'maybe', note };
  }
  return { course, counts: 'yes', note: noteIfItCounts };
}

/** Each typical course the student already has credit for opens one place. */
function countOpenPlaces(pool: CoursePoolRequirement, groups: JudgedGroup[]): number {
  const credited = groups.filter(
    ({ course, entries }) =>
      pool.typical?.includes(course) && entries.every(isTransferOrExamCredit),
  );
  return credited.length;
}

/** Any passing grade is enough here, even one below the requirement's minimum. */
function isTransferOrExamCredit({ grade, whereTaken }: RecordCourse): boolean {
  return whereTaken === 'transfer-or-exam' && (grade === 'credit' || isLetterGrade(grade));
}
