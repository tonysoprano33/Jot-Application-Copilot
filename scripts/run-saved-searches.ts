import "dotenv/config";
import { runActiveSavedSearches } from "../lib/ingestion/saved-searches";
import { readDatabaseUrl } from "../lib/local-workspace";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running run-saved-searches.");
    return;
  }

  const results = await runActiveSavedSearches();
  console.log(results);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
