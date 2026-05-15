import type { AnswerTemplate, AutomationSettings, CvVariant, Job, JobScore, JobSource, Profile, Project } from "@prisma/client";

export type AutomationJob = Job & {
  source: JobSource;
  scores: (JobScore & {
    recommendedCvVariant: CvVariant | null;
  })[];
  applications: {
    id: string;
    status: string;
    appliedAt: Date | null;
  }[];
};

export type AutomationProfile = Profile & {
  answerTemplates: AnswerTemplate[];
  automationSettings: AutomationSettings | null;
  cvVariants: CvVariant[];
  projects: Project[];
};

export type EffectiveAutomationConfig = {
  dryRun: boolean;
  headless: boolean;
  screenshotDir: string;
  maxSteps: number;
  linkedInStorageStatePath: string;
  linkedInEmail: string;
  linkedInPassword: string;
  phoneNumber: string;
  expectedSalary: string;
  workAuthorization: string;
  noticePeriod: string;
  coverLetter: string;
  linkedInHeadline: string;
  yearsPython: string;
  yearsSql: string;
  yearsExcel: string;
  willingToRelocate: string;
  contractorPreference: string;
  sponsorshipNeeded: string;
};

export type AutomationStatus = "submitted" | "review_ready" | "aborted" | "failed";

export type AutomationResult = {
  status: AutomationStatus;
  finalNotes: string;
  answers: Array<{
    questionText: string;
    answerText: string;
    answerType: string;
  }>;
};

export type ResolvedAnswer = {
  value: string;
  answerType: string;
  questionText: string;
};

export type AnswerContext = {
  source?: string;
  jobTitle?: string;
  company?: string;
  description?: string;
  stepTitle?: string;
};

export type FieldMeta = {
  prompt: string;
  visible: boolean;
  disabled: boolean;
  type: string;
  tagName: string;
  required: boolean;
  value: string;
  checked: boolean;
  name: string;
  id: string;
  options: string[];
};

export type FillFieldsResult = {
  answers: Array<{
    questionText: string;
    answerText: string;
    answerType: string;
  }>;
  unresolvedRequired: string[];
  unresolvedOptional: string[];
};
