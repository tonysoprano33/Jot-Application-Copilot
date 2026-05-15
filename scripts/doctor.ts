import "dotenv/config";
import { buildAutomationConfig } from "../lib/automation/config";
import { db } from "../lib/db";
import { buildDoctorChecks } from "../lib/doctor";
import { isPlaywrightReady } from "../lib/playwright-ready";
import { countStaleStartedApplications } from "../lib/stale-applications";

async function main() {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);
  if (!hasDatabaseUrl) {
    console.log("Missing DATABASE_URL. Activate the local workspace before running doctor.");
  }
  let dbReady = false;
  let dbDetail = "El modo real todavia no esta activo.";

  if (hasDatabaseUrl) {
    try {
      await db.profile.count();
      dbReady = true;
      dbDetail = "La app ya puede guardar y leer tus datos reales.";
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown database connection error.";
      const isMissingSchema = message.includes("does not exist") || message.includes("no such table");
      dbDetail = isMissingSchema
        ? "La base local existe, pero todavia no fue preparada por completo."
        : `La app todavia no puede abrir la base real. ${message}`;
    }
  }

  const cvVariants = dbReady
    ? await db.cvVariant.findMany({
        orderBy: {
          updatedAt: "desc",
        },
      })
    : [];
  const projectsCount = dbReady ? await db.project.count() : 0;
  const answerTemplatesCount = dbReady ? await db.answerTemplate.count() : 0;
  const automationSettings = dbReady
    ? await db.automationSettings.findFirst({
        orderBy: {
          updatedAt: "desc",
        },
      })
    : null;
  const effectiveConfig = buildAutomationConfig(automationSettings);

  const activeSavedSearches = dbReady
    ? await db.savedSearch.count({
        where: {
          isActive: true,
        },
      })
    : 0;
  const playwrightReady = await isPlaywrightReady();
  const staleStartedApplications = dbReady ? await countStaleStartedApplications() : 0;

  const checks = buildDoctorChecks({
    dbReady,
    dbDetail,
    cvVariants,
    activeSavedSearches,
    projectsCount,
    answerTemplatesCount,
    linkedInReady: !!(effectiveConfig.linkedInEmail && effectiveConfig.linkedInPassword),
    dryRunEnabled: effectiveConfig.dryRun,
    realApplyAcknowledged: automationSettings?.realApplyAcknowledged === true,
    autopilotEnabled: automationSettings?.autopilotEnabled === true,
    playwrightReady,
    playwrightNeededNow: !!(automationSettings?.autopilotEnabled || (effectiveConfig.linkedInEmail && effectiveConfig.linkedInPassword)),
    staleStartedApplications,
  });

  console.log(JSON.stringify(checks, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (process.env.DATABASE_URL) {
      await db.$disconnect();
    }
  });
