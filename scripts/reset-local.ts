import "dotenv/config";
import { resetLocalWorkspace } from "../lib/local-workspace";

async function main() {
  resetLocalWorkspace({
    seedStarterData: process.env.RESET_WITH_SAMPLE_DATA === "true",
  });

  console.log("\nLocal reset completed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
