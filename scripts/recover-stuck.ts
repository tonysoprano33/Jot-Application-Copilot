import "dotenv/config";
import { db } from "../lib/db";
import { readDatabaseUrl } from "../lib/local-workspace";
import { recoverStaleStartedApplications } from "../lib/stale-applications";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running recover-stuck.");
    return;
  }

  const result = await recoverStaleStartedApplications();
  console.log(JSON.stringify(result, null, 2));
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
