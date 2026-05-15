import type { BrowserContext } from "playwright";
import { clickByText, existsButton, fillVisibleFields, uploadResume } from "@/agents/shared/form-filler";
import { classifyMissingApplyButton, detectPortalGuard, detectSubmissionConfirmation } from "@/agents/shared/portal-guards";
import type { RunLogger } from "@/lib/automation/logger";
import type { AutomationJob, AutomationProfile, AutomationResult, EffectiveAutomationConfig, FillFieldsResult } from "@/lib/automation/types";

export async function applyOnGetOnBoard(args: {
  context: BrowserContext;
  job: AutomationJob;
  profile: AutomationProfile;
  config: EffectiveAutomationConfig;
  cvPath: string;
  logger: RunLogger;
}): Promise<AutomationResult> {
  const { context, job, profile, config, cvPath, logger } = args;
  const page = await context.newPage();
  const answers: AutomationResult["answers"] = [];

  try {
    await page.goto(job.url, { waitUntil: "domcontentloaded" });
    await logger.info("job", `Opened ${job.url}`, page);
    const pageGuard = await detectPortalGuard(page, "Get on Board");
    if (pageGuard) {
      await logger.warn("guard", pageGuard.finalNotes, page);
      return { ...pageGuard, answers };
    }

    const directApplyLink = page.locator('a[href*="/applications/new"]').first();
    if (await directApplyLink.count()) {
      const href = await directApplyLink.getAttribute("href");
      await directApplyLink.click();
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(1200);
      await logger.info("modal", `Triggered Get on Board apply flow via applications/new link: ${href ?? "unknown"}`, page);
    } else {
      const opened = await clickByText(page, ["Postular", "Aplicar", "Apply"]);
      if (opened) {
        await page.waitForLoadState("domcontentloaded");
        await page.waitForTimeout(1200);
        await logger.info("modal", `Triggered Get on Board apply flow with button: ${opened}`, page);
      } else {
        const classified = await classifyMissingApplyButton(page, "Get on Board");
        await logger.warn("apply_button", classified.finalNotes, page);
        return { ...classified, answers };
      }
    }

    const postApplyGuard = await detectPortalGuard(page, "Get on Board");
    if (postApplyGuard) {
      await logger.warn("guard", postApplyGuard.finalNotes, page);
      return { ...postApplyGuard, answers };
    }

    const uploaded = await uploadResume(page, cvPath, logger);
    if (!uploaded) {
      await logger.warn("resume", "Get on Board did not expose a visible resume upload field at this step.");
    }
    let lastFieldResult: FillFieldsResult = { answers: [], unresolvedRequired: [], unresolvedOptional: [] };

    for (let step = 0; step < config.maxSteps; step += 1) {
      const stepGuard = await detectPortalGuard(page, "Get on Board");
      if (stepGuard) {
        await logger.warn("guard", stepGuard.finalNotes, page);
        return { ...stepGuard, answers };
      }

      lastFieldResult = await fillVisibleFields(page, profile, config, logger);
      answers.push(...lastFieldResult.answers);

      if (await existsButton(page, ["Enviar postulacion", "Enviar", "Submit application", "Submit"])) {
        if (lastFieldResult.unresolvedRequired.length > 0) {
          const note = buildReviewNote("Get on Board", lastFieldResult.unresolvedRequired);
          await logger.warn("submit_guard", note, page);
          return {
            status: "review_ready",
            finalNotes: note,
            answers,
          };
        }

        if (config.dryRun) {
          await logger.success("submit", "Dry run enabled. Stopped before final submission.", page);
          return {
            status: "review_ready",
            finalNotes: "Dry run completed before submit.",
            answers,
          };
        }

        await clickByText(page, ["Enviar postulacion", "Enviar", "Submit application", "Submit"]);
        await page.waitForTimeout(1500);
        const confirmed = await detectSubmissionConfirmation(page);
        if (!confirmed) {
          const note = "Get on Board submit was clicked, but no final confirmation was detected. Review manually.";
          await logger.warn("submit_confirm", note, page);
          return {
            status: "review_ready",
            finalNotes: note,
            answers,
          };
        }

        await logger.success("submit", "Get on Board application submitted.", page);
        return {
          status: "submitted",
          finalNotes: "Application submitted on Get on Board.",
          answers,
        };
      }

      const progressed = await clickByText(page, ["Continuar", "Next", "Siguiente", "Review", "Revisar"]);
      if (!progressed) {
        break;
      }

      await page.waitForTimeout(1000);
    }

    return {
      status: "review_ready",
      finalNotes: buildReviewNote("Get on Board", lastFieldResult.unresolvedRequired),
      answers,
    };
  } catch (error) {
    await logger.error("getonboard", error instanceof Error ? error.message : "Unknown Get on Board error", page);
    return {
      status: "failed",
      finalNotes: error instanceof Error ? error.message : "Unknown Get on Board error.",
      answers,
    };
  } finally {
    await page.close();
  }
}

function buildReviewNote(source: string, required: string[]) {
  if (required.length === 0) {
    return `${source} flow needs manual review before final submit.`;
  }

  return `${source} flow needs manual review. Unanswered required prompts: ${required.slice(0, 5).join(" | ")}.`;
}
