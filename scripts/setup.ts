import "dotenv/config";
import { prepareLocalWorkspace } from "../lib/local-workspace";

async function main() {
  const seedStarterData = process.env.SETUP_WITH_SAMPLE_DATA === "true";
  const installBrowser = process.env.SETUP_INSTALL_BROWSER === "true";

  prepareLocalWorkspace({
    seedStarterData,
    installBrowser,
  });

  console.log("\nSetup completed. The app can now leave preview mode and use a real local workspace.");
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
