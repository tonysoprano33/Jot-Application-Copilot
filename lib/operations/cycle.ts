import { listApplyCandidates } from "@/lib/apply-candidates";
import { db } from "@/lib/db";
import { runAutoApply } from "@/lib/automation/runner";
import { RunLogger } from "@/lib/automation/logger";
import { runActiveSavedSearches } from "@/lib/ingestion/saved-searches";

export async function previewApplyCandidates() {
  return listApplyCandidates();
}

export async function runOperationCycle(options?: { executeApply?: boolean }) {
  const executeApply = options?.executeApply ?? false;
  const run = await db.run.create({
    data: {
      mode: "operation_cycle",
      startedAt: new Date(),
      status: "started",
    },
  });
  const logger = new RunLogger(run.id);

  try {
    await logger.info("start", `Starting operation cycle in ${executeApply ? "execute" : "preview"} mode.`);

    const ingestionResults = await runActiveSavedSearches();
    const candidates = await previewApplyCandidates();

    await logger.info(
      "ingestion",
      `Saved searches processed: ${ingestionResults.length}. Apply candidates available after ingestion: ${candidates.length}.`,
    );

    const applyResults: Array<{
      jobId: string;
      company: string;
      title: string;
      status: "preview" | "submitted" | "review_ready" | "aborted" | "failed";
    }> = [];

    if (!executeApply) {
      const previewResults = candidates.map((job) => ({
        jobId: job.id,
        company: job.company,
        title: job.title,
        status: "preview" as const,
      }));

      await db.run.update({
        where: { id: run.id },
        data: {
          finishedAt: new Date(),
          status: "preview",
          jobsScanned: ingestionResults.reduce((sum, item) => sum + item.result.total, 0),
          jobsApplied: 0,
          jobsSkipped: 0,
          jobsReview: previewResults.length,
        },
      });

      await logger.info("finish", `Preview cycle finished with ${previewResults.length} candidates ready for apply review.`);

      return {
        runId: run.id,
        ingestionResults,
        applyResults: previewResults,
      };
    }

    for (const job of candidates) {
      try {
        const result = await runAutoApply(job.id);
        applyResults.push({
          jobId: job.id,
          company: job.company,
          title: job.title,
          status: result.status,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown auto-apply error.";
        await logger.warn("apply", `Failed on ${job.title} at ${job.company}: ${message}`);
        applyResults.push({
          jobId: job.id,
          company: job.company,
          title: job.title,
          status: "failed",
        });
      }
    }

    const submitted = applyResults.filter((item) => item.status === "submitted").length;
    const reviewReady = applyResults.filter((item) => item.status === "review_ready").length;
    const skipped = applyResults.filter((item) => item.status === "aborted" || item.status === "failed").length;

    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: "completed",
        jobsScanned: ingestionResults.reduce((sum, item) => sum + item.result.total, 0),
        jobsApplied: submitted,
        jobsSkipped: skipped,
        jobsReview: reviewReady,
      },
    });

    await logger.info(
      "finish",
      `Operation cycle finished. Submitted=${submitted}, Review=${reviewReady}, Skipped=${skipped}.`,
    );

    return {
      runId: run.id,
      ingestionResults,
      applyResults,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown operation cycle error.";
    await logger.error("runner", message);
    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: "failed",
      },
    });
    throw error;
  }
}
