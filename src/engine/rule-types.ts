export const RULE_STATUSES = ['draft', 'under-review', 'approved'] as const;
export const REQUIREMENT_TYPES = ['courses', 'coursePool', 'gpa', 'action', 'timing'] as const;
export const GPA_SCOPES = ['cumulative'] as const;
/** Allowed spellings only. The order carries no meaning; each school's scale is separate. */
export const MIN_GRADES = [
  'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-',
] as const;

export type RuleStatus = (typeof RULE_STATUSES)[number];
export type RequirementType = (typeof REQUIREMENT_TYPES)[number];
export type GpaScope = (typeof GPA_SCOPES)[number];
export type MinGrade = (typeof MIN_GRADES)[number];

export type Source = { id: string; title: string; url: string; checkedOn: string };

type RequirementBase = {
  id: string;
  label: string;
  sourceId: string;
  locator: string | null;
};

export type CoursesRequirement = RequirementBase & {
  type: 'courses';
  minCount: number | null;
  /** Each inner list is one course under all its cross-listed numbers. */
  anyOf: string[][];
  minGrade: MinGrade | null;
};

export type CoursePoolRequirement = RequirementBase & {
  type: 'coursePool';
  minCount: number | null;
  minGrade: MinGrade | null;
  typical: string[] | null;
  ifTypicalAlreadyCredited: string[] | null;
  excluded: string[] | null;
  mustBeTakenAt: string | null;
  poolIsComplete: false;
};

export type GpaRequirement = RequirementBase & {
  type: 'gpa';
  scope: GpaScope | null;
  minimum: number | null;
};

export type ActionRequirement = RequirementBase & { type: 'action' };

export type TimingRequirement = RequirementBase & {
  type: 'timing';
  latestTerm: number | null;
  countsTermsElsewhere: boolean | null;
};

export type Requirement =
  | CoursesRequirement
  | CoursePoolRequirement
  | GpaRequirement
  | ActionRequirement
  | TimingRequirement;

export type ApplicationWindow = {
  opens: string | null;
  closes: string | null;
  sourceId: string;
};

export type NoApproval = { approvedBy: null; approvedOn: null };
export type Approval = { approvedBy: string; approvedOn: string };

type RuleBase = {
  schemaVersion: 1;
  id: string;
  school: string;
  college: string;
  major: string;
  selective: boolean | null;
  sources: Source[];
  requirements: Requirement[];
  windows: ApplicationWindow[] | null;
  advisorQuestions: string[];
};

export type MajorRule = RuleBase &
  (
    | { status: 'draft'; approval: NoApproval }
    | { status: 'under-review' | 'approved'; approval: Approval }
  );
