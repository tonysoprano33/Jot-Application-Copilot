import "dotenv/config";
import { db } from "../lib/db";
import { listApplyCandidates } from "../lib/apply-candidates";
import { runAutoApply } from "../lib/automation/runner";
import { readDatabaseUrl } from "../lib/local-workspace";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running run-once.");
    return;
  }

  const candidates = await listApplyCandidates();

  console.log(`Candidates: ${candidates.length}`);

  if (process.env.RUN_ONCE_EXECUTE !== "true") {
    for (const job of candidates) {
      console.log(`- ${job.source.name} | ${job.company} | ${job.title}`);
    }
    console.log("Preview only. Set RUN_ONCE_EXECUTE=true to actually trigger automation.");
    return;
  }

  let submitted = 0;
  let reviewReady = 0;
  let failed = 0;

  for (const job of candidates) {
    console.log(`Running auto-apply for ${job.company} | ${job.title}`);

    try {
      const result = await runAutoApply(job.id);

      if (result.status === "submitted") submitted += 1;
      else if (result.status === "review_ready") reviewReady += 1;
      else failed += 1;

      console.log(`  -> ${result.status}`);
    } catch (error) {
      failed += 1;
      console.log(`  -> failed`);
      console.error(error instanceof Error ? error.message : error);
    }
  }

  console.log(`Summary: submitted=${submitted}, review_ready=${reviewReady}, failed=${failed}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
