import "dotenv/config";
import { readDatabaseUrl } from "../lib/local-workspace";
import { runOperationCycle } from "../lib/operations/cycle";

async function main() {
  if (!readDatabaseUrl()) {
    console.log("Activate the local workspace before running operate-once.");
    return;
  }

  const executeApply = process.env.OPERATE_ONCE_EXECUTE === "true";
  const result = await runOperationCycle({ executeApply });
  console.log(JSON.stringify(result, null, 2));
  if (!executeApply) {
    console.log("Preview only. Set OPERATE_ONCE_EXECUTE=true to ingest and auto-apply in one cycle.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
