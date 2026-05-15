import { db } from "@/lib/db";

export async function listApplyCandidates() {
  const jobs = await db.job.findMany({
    include: {
      source: true,
      scores: {
        orderBy: {
          createdAt: "desc",
        },
      },
      applications: {
        orderBy: {
          appliedAt: "desc",
        },
      },
    },
    orderBy: {
      discoveredAt: "desc",
    },
  });

  return jobs.filter((job) => {
    const decision = job.scores[0]?.decision;
    const status = job.applications[0]?.status ?? "not_started";
    return decision === "APPLY" && status === "not_started";
  });
}
