import "dotenv/config";
import { runIngestion } from "../lib/ingestion/runner";
import { readDatabaseUrl } from "../lib/local-workspace";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running ingest-once.");
    return;
  }

  const sourceName = process.env.INGEST_SOURCE;
  const searchUrl = process.env.INGEST_URL;
  const limit = Number(process.env.INGEST_LIMIT ?? "8");

  if (!sourceName || !searchUrl) {
    console.log("Missing INGEST_SOURCE or INGEST_URL.");
    console.log('Example: INGEST_SOURCE="Get on Board" INGEST_URL="https://www.getonbrd.com/jobs-Process%20Automation" npm run ingest-once');
    return;
  }

  if (sourceName !== "LinkedIn" && sourceName !== "Get on Board") {
    console.log('INGEST_SOURCE must be "LinkedIn" or "Get on Board".');
    return;
  }

  const result = await runIngestion({
    sourceName,
    searchUrl,
    limit,
  });

  console.log(result);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
