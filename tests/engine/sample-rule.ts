/**
 * TEST DATA, not a real requirement. Never show this to a student or copy it into data/.
 *
 * It has the structure the WAY-3 design's table of small changes relies on: two sources, all five
 * requirement types, some null values and one window. It stays fixed when the real files change.
 */
export const SAMPLE_ID = 'uiuc/sample-major';

export const sampleRule = {
  schemaVersion: 1,
  id: SAMPLE_ID,
  school: 'Example University',
  college: 'Example College',
  major: 'Sample Major',
  status: 'draft',
  approval: { approvedBy: null, approvedOn: null },
  selective: true,
  sources: [
    { id: 'las-declaring', title: 'Example: Declaring', url: 'https://example.edu/declaring', checkedOn: '2026-12-22' },
    { id: 'las-ict', title: 'Example: Transfers', url: 'https://example.edu/transfers', checkedOn: '2026-12-22' },
  ],
  requirements: [
    {
      id: 'calculus', type: 'courses', label: 'Sample course', minCount: 1, anyOf: [['MATH 241']],
      minGrade: null, sourceId: 'las-declaring', locator: 'Sample heading',
    },
    {
      id: 'statistics-course', type: 'courses', label: 'Sample choice of courses', minCount: 1,
      anyOf: [['STAT 400', 'MATH 463'], ['STAT 408'], ['MATH 461']],
      minGrade: 'B-', sourceId: 'las-declaring', locator: 'Sample heading',
    },
    {
      id: 'cs-courses', type: 'coursePool', label: 'Sample course pool', minCount: 2, minGrade: 'A-',
      typical: ['CS 173', 'CS 225'], ifTypicalAlreadyCredited: ['CS 233', 'CS 241'], excluded: ['CS 128', 'CS 222'],
      mustBeTakenAt: 'Example University', poolIsComplete: false, sourceId: 'las-declaring', locator: null,
    },
    {
      id: 'cumulative-gpa', type: 'gpa', label: 'Sample GPA', scope: 'cumulative', minimum: 3.5,
      sourceId: 'las-declaring', locator: 'Sample heading',
    },
    { id: 'information-session', type: 'action', label: 'Sample session', sourceId: 'las-ict', locator: null },
    { id: 'application', type: 'action', label: 'Sample application', sourceId: 'las-declaring', locator: null },
    {
      id: 'apply-by-term', type: 'timing', label: 'Sample limit on applying', latestTerm: 5,
      countsTermsElsewhere: null, sourceId: 'las-declaring', locator: null,
    },
    {
      id: 'admitted-by-term', type: 'timing', label: 'Sample limit on admission', latestTerm: 6,
      countsTermsElsewhere: true, sourceId: 'las-ict', locator: null,
    },
  ],
  windows: [{ opens: '2027-02-08', closes: '2027-02-26', sourceId: 'las-ict' }],
  advisorQuestions: ['Sample question about a value the page does not state?'],
};
