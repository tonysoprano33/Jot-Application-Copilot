import { db } from "@/lib/db";

export const STALE_STARTED_MINUTES = 90;
const RECOVERY_NOTE = "Recovered from stale started state by operator.";

export function getStaleStartedCutoff(reference = new Date()) {
  return new Date(reference.getTime() - STALE_STARTED_MINUTES * 60 * 1000);
}

export async function countStaleStartedApplications() {
  return db.application.count({
    where: {
      status: "started",
      updatedAt: {
        lt: getStaleStartedCutoff(),
      },
    },
  });
}

export async function recoverStaleStartedApplications() {
  const result = await db.application.updateMany({
    where: {
      status: "started",
      updatedAt: {
        lt: getStaleStartedCutoff(),
      },
    },
    data: {
      status: "failed",
      finalNotes: RECOVERY_NOTE,
    },
  });

  return {
    recovered: result.count,
    note: RECOVERY_NOTE,
    cutoff: getStaleStartedCutoff(),
  };
}
