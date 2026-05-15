import "dotenv/config";
import { getNpmCommand, runCommand } from "../lib/local-workspace";

async function main() {
  const npmCommand = getNpmCommand();

  runCommand(npmCommand, ["run", "setup"], "Prepare local environment");
  runCommand(npmCommand, ["run", "dev"], "Start Next.js dev server");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
