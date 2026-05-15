import type { Application, Job, JobScore, JobSource, Run } from "@prisma/client";

type JobWithRelations = Job & {
  source: JobSource;
  scores: JobScore[];
  applications: Application[];
};

export function buildDashboardMetrics(jobs: JobWithRelations[], runs: Run[]) {
  const decisionCounts = jobs.reduce(
    (acc, job) => {
      const decision = job.scores[0]?.decision ?? "UNSCORED";
      acc[decision] = (acc[decision] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const sourceCounts = jobs.reduce(
    (acc, job) => {
      acc[job.source.name] = (acc[job.source.name] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const applyStatusCounts = jobs.reduce(
    (acc, job) => {
      const status = job.applications[0]?.status ?? "not_started";
      acc[status] = (acc[status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const averageFit = average(jobs.map((job) => Number(job.scores[0]?.fitScore ?? 0)).filter(Boolean));
  const averageTechnicalRisk = average(jobs.map((job) => Number(job.scores[0]?.technicalRisk ?? 0)).filter(Boolean));
  const averageEnglishRisk = average(jobs.map((job) => Number(job.scores[0]?.englishRisk ?? 0)).filter(Boolean));

  const reviewJobs = jobs.filter(
    (job) =>
      job.scores[0]?.decision === "REVIEW" ||
      ["review_ready", "failed", "aborted"].includes(job.applications[0]?.status ?? ""),
  );

  const submittedJobs = jobs.filter((job) => job.applications[0]?.status === "submitted").length;
  const latestRun = runs[0] ?? null;

  return {
    totals: {
      jobs: jobs.length,
      apply: decisionCounts.APPLY ?? 0,
      review: reviewJobs.length,
      submitted: submittedJobs,
    },
    averages: {
      fit: averageFit,
      technicalRisk: averageTechnicalRisk,
      englishRisk: averageEnglishRisk,
    },
    byDecision: toPairs(decisionCounts),
    bySource: toPairs(sourceCounts),
    byApplyStatus: toPairs(applyStatusCounts),
    latestRun,
  };
}

function average(values: number[]) {
  if (values.length === 0) {
    return 0;
  }

  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round((total / values.length) * 10) / 10;
}

function toPairs(record: Record<string, number>) {
  return Object.entries(record)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));
}
