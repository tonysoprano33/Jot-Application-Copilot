import "dotenv/config";
import { db } from "../lib/db";
import { readDatabaseUrl } from "../lib/local-workspace";
import { seedSampleWorkspace } from "../lib/sample-workspace";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running seed.");
    return;
  }
  const result = await seedSampleWorkspace();
  console.log(`Seed completed. Profile=${result.profileId} Jobs=${result.jobsCount}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (readDatabaseUrl()) {
      await db.$disconnect();
    }
  });
