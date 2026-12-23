import { checkRule, type RuleProblem } from '../../src/engine/check-rule';
import { SAMPLE_ID, sampleRule } from './sample-rule';

const REMOVE = Symbol('remove this field');
type Edit = [path: string, value: unknown];

function applyEdit(target: unknown, [path, value]: Edit) {
  const keys = path.match(/[^.[\]]+/g) ?? [];
  const field = keys.pop() ?? '';
  const parent = keys.reduce<unknown>(
    (at, key) => (at as Record<string, unknown>)[key],
    target,
  ) as Record<string, unknown>;
  if (value !== REMOVE) {
    parent[field] = value;
    return;
  }
  // A mistyped path would otherwise test nothing.
  if (!Object.hasOwn(parent, field)) throw new Error(`Nothing to remove at ${path}`);
  delete parent[field];
}

/** A changed copy of the sample, so tests never affect each other. */
function editedSample(edits: Edit[] = []): unknown {
  const copy: unknown = JSON.parse(JSON.stringify(sampleRule));
  edits.forEach((edit) => applyEdit(copy, edit));
  return copy;
}

function problemsIn(value: unknown, expectedId = SAMPLE_ID): RuleProblem[] {
  const result = checkRule(value, expectedId);
  return result.ok ? [] : result.problems;
}

// Sorted lists, not sets, so the same path reported twice also fails.
const sortedPaths = (problems: RuleProblem[]) => problems.map(({ path }) => path).sort();
const byPath = (a: RuleProblem, b: RuleProblem) => (a.path < b.path ? -1 : 1);

const signed: Edit[] = [
  ['approval.approvedBy', 'Example Person'],
  ['approval.approvedOn', '2026-12-22'],
];
const allLocators = [2, 4, 5, 6, 7].map((i): Edit => [`requirements[${i}].locator`, 'Steps']);
const noNulls: Edit[] = [
  ['requirements[0].minGrade', 'C'],
  ['requirements[6].countsTermsElsewhere', false],
];

describe('worked example: one bad file', () => {
  const badFile = {
    schemaVersion: 1,
    id: 'uiuc/example',
    school: 'Example University',
    college: 'Example College',
    major: 'Example',
    status: 'approved',
    approval: { approvedBy: null, approvedOn: '2026-02-30' },
    selective: true,
    sources: [{ id: 'page', title: 'Example page', checkedOn: '2026-12-22' }],
    requirements: [
      {
        id: 'gpa', type: 'gpa', label: 'Have a 3.0 GPA', scope: 'cumulative',
        minimum: 3.0, sourceId: 'pgae', locator: null,
      },
      { id: 'gpa', type: 'quiz', label: 'Take the quiz', sourceId: 'page', locator: 'Steps' },
      {
        id: 'stats', type: 'courses', label: 'Take STAT 400', minCount: 1,
        anyOf: [['STAT 400']], mingrade: 'B-', sourceId: 'page', locator: 'Steps',
      },
    ],
    windows: null,
    advisorQuestions: [],
  };

  // Catches stopping at the first problem, extra follow-on messages and changed wording.
  it('reports exactly 10 problems', () => {
    const expected: RuleProblem[] = [
      { path: 'approval.approvedBy', message: 'must be filled in when the status is approved' },
      { path: 'approval.approvedOn', message: 'must be a real date written as YYYY-MM-DD, but found "2026-02-30"' },
      { path: 'sources[0].url', message: 'is missing' },
      { path: 'requirements[0].sourceId', message: '"pgae" isn\'t the id of a source in this file' },
      { path: 'requirements[0].locator', message: 'must name the page heading when the status is approved' },
      { path: 'requirements[1].id', message: 'repeats the id "gpa"' },
      { path: 'requirements[1].type', message: 'must be courses, coursePool, gpa, action or timing, but found "quiz"' },
      { path: 'requirements[2].minGrade', message: 'is missing' },
      { path: 'requirements[2].mingrade', message: "isn't a field in the rule format" },
      { path: 'advisorQuestions', message: "needs an entry, because this file has a value the page doesn't state" },
    ];
    expect(expected).toHaveLength(10);
    expect(problemsIn(badFile, 'uiuc/example').sort(byPath)).toEqual(expected.sort(byPath));
  });
});

type Row = [change: string, edits: Edit[], expectedPaths: string[]];

/** Rows where each bad value should be the only problem, at its own path. */
const eachRejected = (path: string, values: unknown[]): Row[] =>
  values.map((value) => [`${path} is ${JSON.stringify(value)}`, [[path, value]], [path]]);
const eachAccepted = (path: string, values: unknown[]): Row[] =>
  values.map((value) => [`${path} is ${JSON.stringify(value)}`, [[path, value]], []]);

// Each row catches a missing check, or one mistake reported in extra places.
describe('small changes to the sample rule (design table)', () => {
  const rows: Row[] = [
    ['nothing', [], []],
    ['no sources[0].url', [['sources[0].url', REMOVE]], ['sources[0].url']],
    ['no sources[1].checkedOn', [['sources[1].checkedOn', REMOVE]], ['sources[1].checkedOn']],
    ...eachRejected('sources[0].url', ['http://example.edu/declaring']),
    ...eachRejected('sources[0].checkedOn', ['2026-02-29', '12/22/2026']),
    ...eachAccepted('sources[0].checkedOn', ['2028-02-29']),
    ...eachRejected('requirements[3].type', ['GPA']),
    ...eachRejected('requirements[1].id', ['calculus']),
    ...eachRejected('requirements[0].sourceId', ['las']),
    [
      'both sources share an id',
      [['sources[1].id', 'las-declaring']],
      ['sources[1].id', 'requirements[4].sourceId', 'requirements[7].sourceId', 'windows[0].sourceId'],
    ],
    ...eachRejected('status', ['aproved']),
    [
      'approved, nothing else',
      [['status', 'approved']],
      [
        'approval.approvedBy', 'approval.approvedOn', 'requirements[2].locator', 'requirements[4].locator',
        'requirements[5].locator', 'requirements[6].locator', 'requirements[7].locator',
      ],
    ],
    ['approved with a name, date and all locators', [['status', 'approved'], ...signed, ...allLocators], []],
    ['under-review, nothing else', [['status', 'under-review']], ['approval.approvedBy', 'approval.approvedOn']],
    ['under-review with a name and date', [['status', 'under-review'], ...signed], []],
    ['a draft with approvedBy', [['approval.approvedBy', 'Example Person']], ['approval.approvedBy']],
    [
      'minGrade renamed to mingrade',
      [['requirements[1].minGrade', REMOVE], ['requirements[1].mingrade', 'B-']],
      ['requirements[1].minGrade', 'requirements[1].mingrade'],
    ],
    ...eachRejected('requirements[1].minGrade', ['b-']),
    ...eachRejected('requirements[2].poolIsComplete', [true]),
    ...eachRejected('requirements[1].anyOf[0][0]', ['STAT400']),
    ['STAT 400 listed twice', [['requirements[1].anyOf[2]', ['STAT 400']]], ['requirements[1].anyOf[2][0]']],
    ...eachRejected('requirements[1].anyOf[0]', [[]]),
    [
      'CS 225 is also excluded',
      [['requirements[2].excluded', ['CS 128', 'CS 222', 'CS 225']]],
      ['requirements[2].excluded[2]'],
    ],
    ...eachRejected('requirements[1].minCount', [4, 0, 1.5]),
    ...eachRejected('requirements[3].minimum', ['3.67', 36.7]),
    ...eachAccepted('requirements[3].minimum', [null]),
    ...eachRejected('sources', [[]]),
    ...eachRejected('requirements', [[]]),
    ...eachRejected('advisorQuestions', [[]]),
    ['no questions and no nulls', [['advisorQuestions', []], ...noNulls], []],
    ...eachRejected('windows', [[]]),
    ...eachAccepted('windows', [null]),
    ...eachRejected('windows[0].closes', ['2027-02-01']),
    ...eachRejected('id', ['uiuc/statistics']),
    ...eachRejected('schemaVersion', ['1', 2]),
    ...eachRejected('notes', ['Extra']),
  ];

  test.each(rows)('%s', (_change, edits, expectedPaths) => {
    expect(sortedPaths(problemsIn(editedSample(edits)))).toEqual([...expectedPaths].sort());
  });
});

describe('more changes to the sample rule', () => {
  const rows: Row[] = [
    // Boundaries and patterns
    ...eachAccepted('requirements[3].minimum', [4, 0.01]),
    ...eachRejected('requirements[3].minimum', [0, -1, 4.01]),
    ...eachAccepted('requirements[1].minCount', [3, null]),
    ...eachRejected('requirements[6].latestTerm', [0, 1.5, '5']),
    ...eachAccepted('requirements[1].minGrade', ['A+', 'D-']),
    ...eachRejected('requirements[1].minGrade', ['F', 'P', 'B -', 3]),
    ...eachAccepted('requirements[1].anyOf[1][0]', ['C S 312', 'ECO 304K']),
    ...eachRejected('requirements[1].anyOf[1][0]', ['stat 408', 'STAT  408', ' STAT 408', 'STAT 40', 'STAT 4080', '']),
    ...eachRejected('sources[0].url', ['example.edu', 'https://', 'https://localhost', 'https://example.edu/a b']),
    ...eachRejected('sources[0].url', ['https://...', 'https://example..edu', 'https://example.']),
    ...eachAccepted('sources[0].url', [
      'https://example.edu', 'https://example.edu/', 'https://stat-cs.example-school.edu/how-to/apply-now',
      'https://example.edu/majors/cs?term=fall-2027#how-to-apply',
    ]),
    ...eachRejected('sources[0].checkedOn', ['2026-13-01', '2026-04-31', '2026-1-05', '2026-12-22T00:00:00Z', '2026-12-22\n']),
    ...eachRejected('requirements[1].id', ['Stats', 'stats--course', '-stats', 'stats_course']),
    ...eachRejected('id', ['UIUC/Statistics-Computer-Science', 'uiuc', 'uiuc/las/statistics']),
    // The check can't judge plausible dates, and past windows are allowed.
    ...eachAccepted('sources[0].checkedOn', ['2099-01-01']),
    ['a past window', [['windows[0].opens', '2020-02-01'], ['windows[0].closes', '2020-02-02']], []],

    // Windows
    ['a window open for one day', [['windows[0].closes', '2027-02-08']], []],
    ...eachAccepted('windows[0].opens', [null]),
    ...eachAccepted('windows[0].closes', [null]),
    ['a window without dates', [['windows[0].opens', null], ['windows[0].closes', null]], ['windows[0]']],

    // Unknown fields inside each kind of object
    ...['approval', 'sources[0]', 'windows[0]', 'requirements[0]', 'requirements[2]', 'requirements[3]', 'requirements[4]', 'requirements[6]']
      .flatMap((parent) => eachRejected(`${parent}.notes`, ['Extra'])),
    ['a field from another type', [['requirements[3].minGrade', 'B']], ['requirements[3].minGrade']],

    // Approval can't be skipped or half done
    ['approved with a blank name', [['status', 'approved'], ...signed, ...allLocators, ['approval.approvedBy', ' ']], ['approval.approvedBy']],
    ['approved with only a name', [['status', 'approved'], ...signed, ...allLocators, ['approval.approvedOn', null]], ['approval.approvedOn']],
    ['a draft with approvedOn', [['approval.approvedOn', '2026-12-22']], ['approval.approvedOn']],
    ['no status', [['status', REMOVE]], ['status']],
    ['no approval', [['approval', REMOVE]], ['approval']],

    // Repeats
    [
      'three requirements share an id',
      [['requirements[1].id', 'calculus'], ['requirements[2].id', 'calculus']],
      ['requirements[1].id', 'requirements[2].id'],
    ],
    ['a requirement shares an id with a source', [['requirements[0].id', 'las-ict']], []],
    ['a course repeated in one group', [['requirements[1].anyOf[0]', ['STAT 400', 'STAT 400']]], ['requirements[1].anyOf[0][1]']],
    ['a typical course repeated', [['requirements[2].typical', ['CS 173', 'CS 173']]], ['requirements[2].typical[1]']],
    ['a typical course is also a substitute', [['requirements[2].ifTypicalAlreadyCredited', ['CS 173']]], ['requirements[2].ifTypicalAlreadyCredited[0]']],
    ['one course in two requirements', [['requirements[0].anyOf', [['STAT 400']]]], []],

    // One mistake shouldn't cause a pile of messages
    ['no sources', [['sources', REMOVE]], ['sources']],
    ['no type', [['requirements[3].type', REMOVE]], ['requirements[3].type']],
    [
      'a source id in the wrong format that requirements still use',
      [['sources[0].id', 'LAS'], ...[0, 1, 2, 3, 5, 6].map((i): Edit => [`requirements[${i}].sourceId`, 'LAS'])],
      ['sources[0].id'],
    ],

    // Entries of the wrong kind
    ...['approval', 'requirements[1]', 'windows[0]'].flatMap((path) => eachRejected(path, [null, 'text', []])),
    ...eachRejected('requirements[1].anyOf[0]', ['STAT 400', null]),

    // Names every JavaScript object already has
    ...['toString', 'constructor', 'hasOwnProperty'].flatMap((name) => [
      ...eachRejected(name, [1]),
      ...eachRejected('status', [name]),
      ...eachRejected('requirements[3].type', [name]),
      ...eachRejected('requirements[1].minGrade', [name]),
      ...eachRejected('requirements[0].sourceId', [name]),
    ]),
    ...eachRejected('requirements[3].type', ['__proto__']),
    ...eachAccepted('requirements[0].id', ['constructor']),
  ];

  test.each(rows)('%s', (_change, edits, expectedPaths) => {
    expect(sortedPaths(problemsIn(editedSample(edits)))).toEqual([...expectedPaths].sort());
  });

  // Catches a null that slips through without a question to explain it.
  test.each([
    'selective', 'windows', 'windows[0].opens', 'windows[0].closes', 'requirements[0].minCount', 'requirements[0].minGrade',
    'requirements[2].minCount', 'requirements[2].minGrade', 'requirements[2].typical',
    'requirements[2].ifTypicalAlreadyCredited', 'requirements[2].excluded', 'requirements[2].mustBeTakenAt',
    'requirements[3].scope', 'requirements[3].minimum', 'requirements[6].latestTerm', 'requirements[6].countsTermsElsewhere',
  ])('a null %s needs an advisor question', (path) => {
    expect(problemsIn(editedSample([[path, null]]))).toEqual([]);
    const unexplained = editedSample([['advisorQuestions', []], ...noNulls, [path, null]]);
    expect(sortedPaths(problemsIn(unexplained))).toEqual(['advisorQuestions']);
  });
});

describe('messages', () => {
  type WrongValue = [path: string, value: unknown, message: string];
  const notObjects = (path: string, wording: string): WrongValue[] => [
    [path, null, `must be ${wording}, but found null`],
    [path, 'text', `must be ${wording}, but found "text"`],
    [path, [], `must be ${wording}, but found an empty list`],
  ];

  const wrongValues: WrongValue[] = [
    ['schemaVersion', '1', 'must be the number 1, but found "1"'],
    ['id', 'UIUC', 'must be lowercase words joined by hyphens, as school/major, but found "UIUC"'],
    ['school', ' ', 'must be text that isn\'t blank, but found " "'],
    ['status', 'aproved', 'must be draft, under-review or approved, but found "aproved"'],
    ['approval.approvedBy', 7, "must be text that isn't blank, but found 7"],
    ['selective', 'yes', 'must be true or false or null, but found "yes"'],
    ['sources', [], 'must be a list with at least one entry, but found an empty list'],
    ['sources[0].title', '', 'must be text that isn\'t blank, but found ""'],
    ['sources[0].url', 'http://a.edu', 'must be a link starting with https://, but found "http://a.edu"'],
    ['sources[0].checkedOn', null, 'must be a real date written as YYYY-MM-DD, but found null'],
    ['requirements[1].id', 'Stats', 'must be lowercase words joined by hyphens, but found "Stats"'],
    ['requirements[1].sourceId', 7, "must be text that isn't blank, but found 7"],
    ['requirements[1].locator', '', 'must be text that isn\'t blank or null, but found ""'],
    ['requirements[1].minCount', 0, 'must be a whole number of 1 or more or null, but found 0'],
    ['requirements[1].minGrade', 'b-', 'must be a letter grade from A+ to D- or null, but found "b-"'],
    ['requirements[1].anyOf[0][0]', 'STAT400', 'must be a course code such as STAT 400, but found "STAT400"'],
    ['requirements[2].excluded', [], 'must be a list with at least one entry or null, but found an empty list'],
    ['requirements[2].mustBeTakenAt', 7, "must be text that isn't blank or null, but found 7"],
    ['requirements[2].poolIsComplete', true, 'must be false until the format can hold a full list, but found true'],
    ['requirements[3].type', 'GPA', 'must be courses, coursePool, gpa, action or timing, but found "GPA"'],
    ['requirements[3].scope', 'technical', 'must be cumulative or null, but found "technical"'],
    ['requirements[3].minimum', '3.67', 'must be a number above 0 and at most 4 or null, but found "3.67"'],
    ['requirements[6].latestTerm', 0, 'must be a whole number of 1 or more or null, but found 0'],
    ['requirements[6].countsTermsElsewhere', 'no', 'must be true or false or null, but found "no"'],
    ['windows', [], 'must be a list with at least one entry or null, but found an empty list'],
    ['windows[0].opens', 'soon', 'must be a real date written as YYYY-MM-DD or null, but found "soon"'],
    ['advisorQuestions', 'Ask', 'must be a list of text entries that aren\'t blank, but found "Ask"'],
    ['advisorQuestions[0]', ' ', 'must be text that isn\'t blank, but found " "'],
    // Values that should be objects
    ...['requirements[1]', 'windows[0]'].flatMap((path) => notObjects(path, 'an object')),
    ...notObjects(
      'approval',
      "an object with approvedBy (text that isn't blank) and approvedOn (a real date written as YYYY-MM-DD)",
    ),
    // How the found value is described
    ['major', null, "must be text that isn't blank, but found null"],
    ['major', false, "must be text that isn't blank, but found false"],
    ['major', ['a'], "must be text that isn't blank, but found a list"],
    ['major', {}, "must be text that isn't blank, but found an object"],
    ['status', 'a"b', 'must be draft, under-review or approved, but found "a\\"b"'],
  ];

  test.each(wrongValues)('%s is %j', (path, value, message) => {
    expect(problemsIn(editedSample([[path, value]]))).toEqual([{ path, message }]);
  });

  // Only the bad entry is reported, at its own number.
  test.each([[' ', '" "'], [null, 'null'], [7, '7'], [['Why?'], 'a list']])('advisor question %j', (question, found) => {
    expect(problemsIn(editedSample([['advisorQuestions', ['Fine?', question]]]))).toEqual([
      { path: 'advisorQuestions[1]', message: `must be text that isn't blank, but found ${found}` },
    ]);
  });

  const acrossFields: [edits: Edit[], path: string, message: string][] = [
    [[['notes', 'Extra']], 'notes', "isn't a field in the rule format"],
    [[['id', 'uiuc/statistics']], 'id', `must match the file's location, "${SAMPLE_ID}"`],
    [[['sources[1].id', 'las-declaring']], 'sources[1].id', 'repeats the id "las-declaring"'],
    [[['sources[1]', 'text']], 'sources[1]', 'must be an object, but found "text"'],
    [[['approval.approvedBy', 'A']], 'approval.approvedBy', 'must be null while the status is draft'],
    [[['approval.approvedOn', '2026-12-22']], 'approval.approvedOn', 'must be null while the status is draft'],
    [[['status', 'under-review']], 'approval.approvedOn', 'must be filled in when the status is under-review'],
    [[['requirements[2].excluded', ['CS 225']]], 'requirements[2].excluded[0]', 'repeats the course "CS 225"'],
    [[['requirements[1].minCount', 4]], 'requirements[1].minCount', 'is more than the number of courses listed'],
    [[['windows[0].closes', '2027-02-01']], 'windows[0].closes', 'is before the opening date'],
    [
      [['windows[0].opens', null], ['windows[0].closes', null]],
      'windows[0]',
      'needs at least one date; use "windows": null if none are published',
    ],
  ];

  test.each(acrossFields)('%j', (edits, path, message) => {
    expect(problemsIn(editedSample(edits))).toContainEqual({ path, message });
  });
});

/** Every path in the value, such as "sources", "sources[0]" and "sources[0].url". */
function everyPath(value: unknown, path = ''): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const name = Array.isArray(value) ? `[${key}]` : key;
    const childPath = path && !Array.isArray(value) ? `${path}.${name}` : path + name;
    return [childPath, ...everyPath(child, childPath)];
  });
}

function deepFreeze(value: unknown): unknown {
  if (typeof value === 'object' && value !== null) Object.values(Object.freeze(value)).forEach(deepFreeze);
  return value;
}

describe('promises', () => {
  it('returns the same data as a rule when nothing is wrong', () => {
    expect(checkRule(editedSample(), SAMPLE_ID)).toEqual({ ok: true, rule: editedSample() });
  });

  // The sample uses all five requirement types, so this catches any field the check forgot.
  it('requires every field', () => {
    const fields = everyPath(editedSample()).filter((path) => !path.endsWith(']'));
    expect(fields).toContain('requirements[7].countsTermsElsewhere');
    const forgotten = fields.filter((path) => {
      const problem = problemsIn(editedSample([[path, REMOVE]])).find((found) => found.path === path);
      return problem?.message !== 'is missing';
    });
    expect(forgotten).toEqual([]);
  });

  // Swaps every value for each kind of junk. Frozen input makes any change throw.
  it('never throws, changes its input, repeats a path or fails without a reason', () => {
    const junk = [null, undefined, true, 0, -1, Infinity, '', 'text', [], [null], [[]], {}, 10n, Symbol('odd'), () => 1];
    const failures: string[] = [];
    for (const path of everyPath(editedSample())) {
      for (const value of junk) {
        const input = deepFreeze(editedSample([[path, value]]));
        try {
          const result = checkRule(input, SAMPLE_ID);
          if (result.ok) continue;
          const paths = sortedPaths(result.problems);
          if (paths.length === 0) failures.push(`${path}: no reason given`);
          if (new Set(paths).size !== paths.length) failures.push(`${path}: repeated path`);
        } catch (error) {
          failures.push(`${path} as ${String(value)}: ${String(error)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  // Catches use of today's date.
  it('gives the same result in any year', () => {
    const results = ['1990-01-01', '2100-01-01'].map((today) => {
      jest.useFakeTimers().setSystemTime(new Date(today));
      return checkRule(editedSample(), SAMPLE_ID);
    });
    jest.useRealTimers();
    expect(results.map(({ ok }) => ok)).toEqual([true, true]);
  });
});

describe('odd input', () => {
  test.each([
    [null, 'null'], [[], 'an empty list'], [[{}], 'a list'], ['text', '"text"'], ['', '""'], [7, '7'], [true, 'true'],
  ])('%j gives one (file) problem', (value, found) => {
    expect(problemsIn(value)).toEqual([{ path: '(file)', message: `must be an object, but found ${found}` }]);
  });

  // The design gives no wording for undefined, which JSON can't contain.
  it('undefined gives one (file) problem', () => {
    expect(sortedPaths(problemsIn(undefined))).toEqual(['(file)']);
  });

  it('reports every top-level field missing from {}', () => {
    expect(sortedPaths(problemsIn({}))).toEqual([
      'advisorQuestions', 'approval', 'college', 'id', 'major', 'requirements',
      'schemaVersion', 'school', 'selective', 'sources', 'status', 'windows',
    ]);
  });

  // JSON.parse makes __proto__ an ordinary field, which a plain assignment can't do.
  it('rejects a field named __proto__', () => {
    const text = JSON.stringify(editedSample()).replace('{', '{"__proto__": {"status": "approved"}, ');
    const value: unknown = JSON.parse(text);
    expect(problemsIn(value)).toEqual([{ path: '__proto__', message: "isn't a field in the rule format" }]);
  });
});
