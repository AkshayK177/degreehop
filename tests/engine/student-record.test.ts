import { normalizeCourseCode, RECORD_GRADES, WHERE_TAKEN } from '../../src/engine/student-record';

// Expected values come from docs/designs/way-5-record-check.md, section 3 and section 6.

describe('normalizeCourseCode', () => {
  // Catches a spelling that a student would reasonably type being treated as another course.
  test.each([
    ['cs225', 'CS 225'],
    ['CS 225', 'CS 225'],
    ['CS-225', 'CS 225'],
    [' cs  225 ', 'CS 225'],
    ['Cs - 225', 'CS 225'],
    ['\tstat\u00a0400\n', 'STAT 400'],
    ['eco304k', 'ECO 304K'],
    ['c s 312', 'C S 312'],
    ['C-S  312', 'C S 312'],
  ])('reads %j as %j', (typed, expected) => {
    expect(normalizeCourseCode(typed)).toBe(expected);
  });

  // Catches part of the text being accepted, which would check a course the student didn't type.
  test.each([
    [''], ['   '], ['CS'], ['225'], ['CS 22'], ['CS 2250'], ['CS 225 H'], ['CS 225HH'], ['CS 225-'],
    ['-CS 225'], ['CS_225'], ['CS\u2013225'], ['CS 225, CS 173'], ['CS 225 / ECE 225'], ['CS 2 25'],
    ['hello'], ['C5 225'],
  ])('rejects %j', (typed) => {
    expect(normalizeCourseCode(typed)).toBeNull();
  });

  // Catches a saved code changing when WAY-6 has already normalized it.
  test.each([['CS 225'], ['ECO 304K'], ['C S 312']])('leaves %j alone', (code) => {
    expect(normalizeCourseCode(code)).toBe(code);
  });
});

// Catches a value being dropped or renamed, which would change what a saved record means.
describe('the values a record can hold', () => {
  it('has every grade in the design', () => {
    expect(RECORD_GRADES).toEqual([
      'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-',
      'F', 'credit', 'no-credit', 'withdrawn', 'in-progress',
    ]);
  });

  it('has three answers for where a course was taken', () => {
    expect(WHERE_TAKEN).toEqual(['taken-here', 'transfer-or-exam', 'not-answered']);
  });
});
