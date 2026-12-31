import { MIN_GRADES } from './rule-types';

export const RECORD_GRADES = [
  ...MIN_GRADES,
  'F',
  'credit', // Passed with no letter: CR, PS, or transfer and exam credit without a grade
  'no-credit', // Finished without credit: NC or U
  'withdrawn', // W, or audited
  'in-progress', // Also incomplete (I) and deferred (DFR)
] as const;
export type RecordGrade = (typeof RECORD_GRADES)[number];

export const WHERE_TAKEN = [
  'taken-here', // At the school whose rule is being checked
  'transfer-or-exam', // Transfer credit, or credit from an exam such as AP
  'not-answered', // The student hasn't said. Never treat this as taken here.
] as const;
export type WhereTaken = (typeof WHERE_TAKEN)[number];

export type RecordCourse = {
  /** As typed. checkRecord normalizes it. */
  code: string;
  /** null means the student hasn't entered one. */
  grade: RecordGrade | null;
  whereTaken: WhereTaken;
};

export type StudentRecord = {
  /** Entered by the student, never calculated from courses. null means not entered. */
  cumulativeGpa: number | null;
  courses: RecordCourse[];
};

/** Captures the subject, such as "CS" or "C S", and the number, such as "225" or "304K". */
const TYPED_COURSE_CODE = /^([A-Z]+(?:[\s-]+[A-Z]+)*)[\s-]*(\d{3}[A-Z]?)$/;

/** "cs225", "CS 225" and "CS-225" all give "CS 225". Returns null if it isn't a course code. */
export function normalizeCourseCode(text: string): string | null {
  const match = TYPED_COURSE_CODE.exec(text.trim().toUpperCase());
  if (match === null) return null;
  const [, subject, number] = match;
  return `${subject.replace(/[\s-]+/g, ' ')} ${number}`;
}
