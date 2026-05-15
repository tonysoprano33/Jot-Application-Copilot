import type { BrowserContext, Locator, Page } from "playwright";
import { clickByText, fillVisibleFields, uploadResume } from "@/agents/shared/form-filler";
import { classifyMissingApplyButton, detectPortalGuard, detectSubmissionConfirmation, pageLooksLikeLoginStep } from "@/agents/shared/portal-guards";
import type { RunLogger } from "@/lib/automation/logger";
import type { AutomationJob, AutomationProfile, AutomationResult, EffectiveAutomationConfig, FillFieldsResult } from "@/lib/automation/types";

export async function applyOnLinkedIn(args: {
  context: BrowserContext;
  job: AutomationJob;
  profile: AutomationProfile;
  config: EffectiveAutomationConfig;
  cvPath: string;
  logger: RunLogger;
}): Promise<AutomationResult> {
  const { context, job, profile, config, cvPath, logger } = args;

  if (!config.linkedInEmail || !config.linkedInPassword) {
    return {
      status: "aborted",
      finalNotes: "Missing LinkedIn credentials.",
      answers: [],
    };
  }

  const page = await context.newPage();
  const answers: AutomationResult["answers"] = [];

  try {
    await loginIfNeeded(page, logger, config);
    await openJobWithRecovery(page, logger, config, job.url);
    await logger.info("job", `Opened ${job.url}`, page);

    const pageGuard = await detectPortalGuard(page, "LinkedIn");
    if (pageGuard) {
      await logger.warn("guard", pageGuard.finalNotes, page);
      return { ...pageGuard, answers };
    }

    const opened = await openLinkedInEasyApply(page);
    if (!opened) {
      const classified = await classifyMissingApplyButton(page, "LinkedIn");
      await logger.warn("apply_button", classified.finalNotes, page);
      return { ...classified, answers };
    }

    await logger.info("modal", `Triggered apply flow with button: ${opened}`);
    const initialRoot = await findLinkedInApplyRoot(page);
    const uploaded = await uploadResume(initialRoot ?? page, cvPath, logger);
    if (!uploaded) {
      await logger.warn("resume", "LinkedIn did not expose a visible resume upload field at this step.");
    }

    let lastFieldResult: FillFieldsResult = { answers: [], unresolvedRequired: [], unresolvedOptional: [] };

    for (let step = 0; step < config.maxSteps; step += 1) {
      const stepGuard = await detectPortalGuard(page, "LinkedIn");
      if (stepGuard) {
        await logger.warn("guard", stepGuard.finalNotes, page);
        return { ...stepGuard, answers };
      }

      const applyRoot = await findLinkedInApplyRoot(page);
      const stepTitle = applyRoot ? (await readStepHeading(applyRoot)) ?? undefined : undefined;
      if (applyRoot) {
        if (stepTitle) {
          await logger.info("step", `LinkedIn apply step ${step + 1}: ${stepTitle}`);
        }

        await uploadResume(applyRoot, cvPath, logger);
      }

      lastFieldResult = await fillVisibleFields(page, profile, config, logger, {
        scope: applyRoot ?? page,
        answerContext: {
          source: "LinkedIn",
          jobTitle: job.title,
          company: job.company,
          description: job.description,
          stepTitle,
        },
      });
      answers.push(...lastFieldResult.answers);

      if (await hasLinkedInSubmitAction(applyRoot ?? page)) {
        if (lastFieldResult.unresolvedRequired.length > 0) {
          const note = buildReviewNote("LinkedIn", lastFieldResult.unresolvedRequired);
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

        await clickLinkedInAction(applyRoot ?? page, LINKEDIN_SUBMIT_LABELS);
        await page.waitForTimeout(1500);
        const confirmed = await detectSubmissionConfirmation(page);
        if (!confirmed) {
          const note = "LinkedIn submit was clicked, but no final confirmation was detected. Review manually.";
          await logger.warn("submit_confirm", note, page);
          return {
            status: "review_ready",
            finalNotes: note,
            answers,
          };
        }

        await logger.success("submit", "LinkedIn application submitted.", page);
        return {
          status: "submitted",
          finalNotes: "Application submitted on LinkedIn.",
          answers,
        };
      }

      const progressed = await clickLinkedInAction(applyRoot ?? page, LINKEDIN_PROGRESS_LABELS);
      if (!progressed) {
        await logger.warn("flow", "No next or review button was found.", page);
        break;
      }

      await page.waitForTimeout(1200);
    }

    await logger.warn("flow", "LinkedIn flow ended without final submission.", page);
    return {
      status: "review_ready",
      finalNotes: buildReviewNote("LinkedIn", lastFieldResult.unresolvedRequired),
      answers,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown LinkedIn error";
    const status = classifyLinkedInErrorStatus(message);
    if (status === "review_ready" || status === "aborted") {
      await logger.warn("linkedin", message, page);
    } else {
      await logger.error("linkedin", message, page);
    }
    return {
      status,
      finalNotes: message,
      answers,
    };
  } finally {
    await page.close();
  }
}

const LINKEDIN_SUBMIT_LABELS = [
  "Submit application",
  "Enviar solicitud",
  "Send application",
];

const LINKEDIN_PROGRESS_LABELS = [
  "Review your application",
  "Review application",
  "Continue to next step",
  "Continue applying",
  "Save and continue",
  "Review",
  "Revisar",
  "Continue",
  "Continuar",
  "Next",
  "Siguiente",
];

function buildReviewNote(source: string, required: string[]) {
  if (required.length === 0) {
    return `${source} flow reached a state that should be reviewed manually.`;
  }

  return `${source} flow needs manual review. Unanswered required prompts: ${required.slice(0, 5).join(" | ")}.`;
}

async function findLinkedInApplyRoot(page: Page) {
  const candidates = [
    page.locator('[role="dialog"] form').first(),
    page.locator('[role="dialog"]').first(),
    page.locator("form").filter({ hasText: /apply to|easy apply|solicitud sencilla|additional questions|resume/i }).first(),
    page.locator("main").filter({ hasText: /apply to|easy apply|solicitud sencilla|additional questions|resume/i }).first(),
  ];

  for (const candidate of candidates) {
    if (await candidate.isVisible().catch(() => false)) {
      return candidate;
    }
  }

  return null;
}

async function readStepHeading(root: Locator) {
  const headings = root.locator("h1, h2, h3, legend, [data-test-form-element-label]");
  const count = await headings.count();
  for (let index = 0; index < count; index += 1) {
    const text = (await headings.nth(index).innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    if (!text) {
      continue;
    }

    if (/apply to|easy apply|contact info|resume|experience|additional questions|review/i.test(text)) {
      return text;
    }
  }

  return null;
}

async function hasLinkedInSubmitAction(root: Page | Locator) {
  return Boolean(await findLinkedInAction(root, LINKEDIN_SUBMIT_LABELS));
}

async function clickLinkedInAction(root: Page | Locator, labels: string[]) {
  const action = await findLinkedInAction(root, labels);
  if (!action) {
    return null;
  }

  try {
    await action.click();
  } catch {
    await action.click({ force: true });
  }
  return await action.innerText().catch(() => labels[0] ?? "LinkedIn action");
}

async function findLinkedInAction(root: Page | Locator, labels: string[]) {
  for (const label of labels) {
    const matcher = new RegExp(escapeRegex(label), "i");
    const button = root.getByRole("button", { name: matcher }).first();
    if (await button.isVisible().catch(() => false)) {
      return button;
    }

    const link = root.getByRole("link", { name: matcher }).first();
    if (await link.isVisible().catch(() => false)) {
      return link;
    }
  }

  const fallback = await clickByTextProbe(root, labels);
  return fallback;
}

async function clickByTextProbe(root: Page | Locator, labels: string[]) {
  for (const label of labels) {
    const locator = root.locator("button, a, span").filter({ hasText: new RegExp(escapeRegex(label), "i") }).first();
    if (await locator.isVisible().catch(() => false)) {
      return locator;
    }
  }

  return null;
}

async function loginIfNeeded(page: Page, logger: RunLogger, config: EffectiveAutomationConfig) {
  await page.goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded" });

  if (page.url().includes("/feed")) {
    await logger.info("login", "LinkedIn session already active.");
    return;
  }

  const loginPrepared = await prepareLoginSurface(page, logger);
  if (!loginPrepared) {
    const existingGuard = await detectPortalGuard(page, "LinkedIn", { allowLoginStep: true });
    if (existingGuard) {
      throw new Error(existingGuard.finalNotes);
    }
  }

  const existingGuard = await detectPortalGuard(page, "LinkedIn", { allowLoginStep: true });
  if (existingGuard) {
    throw new Error(existingGuard.finalNotes);
  }

  await completeLogin(page, logger, config);
}

async function openJobWithRecovery(page: Page, logger: RunLogger, config: EffectiveAutomationConfig, jobUrl: string) {
  await page.goto(jobUrl, { waitUntil: "domcontentloaded" });
  const text = await readVisibleText(page);

  if (!pageLooksLikeLoginStep(page, text)) {
    return;
  }

  await logger.warn("login_redirect", "LinkedIn redirected the vacancy to a sign-in gate. Trying to recover the session.", page);
  const prepared = await prepareLoginSurface(page, logger);
  if (!prepared) {
    return;
  }

  const emailField = page
    .locator('input[name="session_key"]:visible, input#username:visible, input[autocomplete="username"]:visible, input[type="email"]:visible')
    .first();

  if (!(await emailField.isVisible().catch(() => false))) {
    return;
  }

  await completeLogin(page, logger, config);
  await page.goto(jobUrl, { waitUntil: "domcontentloaded" });
}

async function prepareLoginSurface(page: Page, logger: RunLogger) {
  const text = await readVisibleText(page);
  if (!pageLooksLikeLoginStep(page, text)) {
    return false;
  }

  const signInLink = page
    .locator('a[href*="login"], a[href*="signin"], a[data-tracking-control-name*="sign_in"], a')
    .filter({ hasText: /sign in|inicia sesion/i })
    .first();
  const signInButton = page
    .locator("button, a")
    .filter({ hasText: /sign in|inicia sesion/i })
    .first();

  if (await signInLink.isVisible().catch(() => false)) {
    await signInLink.click();
    await page.waitForLoadState("domcontentloaded");
    await logger.info("login", "Opened LinkedIn sign-in form from auth wall.");
    return true;
  }

  if (await signInButton.isVisible().catch(() => false)) {
    await signInButton.click();
    await page.waitForLoadState("domcontentloaded");
    await logger.info("login", "Opened LinkedIn sign-in action from auth wall.");
    return true;
  }

  return page.url().includes("/login");
}

async function completeLogin(page: Page, logger: RunLogger, config: EffectiveAutomationConfig) {
  const emailField = page
    .locator('input[name="session_key"]:visible, input#username:visible, input[autocomplete="username"]:visible, input[type="email"]:visible')
    .first();
  const passwordField = page
    .locator('input[name="session_password"]:visible, input[autocomplete="current-password"]:visible, input[type="password"]:visible')
    .first();

  await emailField.waitFor({ state: "visible", timeout: 30000 });
  await passwordField.waitFor({ state: "visible", timeout: 30000 });
  await emailField.fill(config.linkedInEmail);
  await passwordField.fill(config.linkedInPassword);

  const signInButton = findLinkedInSignInButton(page);
  if (await signInButton.isVisible().catch(() => false)) {
    await signInButton.click();
  } else {
    await passwordField.press("Enter");
  }
  await Promise.race([
    page.waitForURL((url) => !url.toString().includes("/login") && !url.toString().includes("authwall"), { timeout: 15000 }),
    page.waitForTimeout(5000),
  ]);

  const approvalRecovered = await waitForLinkedInApproval(page, logger, config);
  if (approvalRecovered) {
    return;
  }

  const guard = await detectPortalGuard(page, "LinkedIn", { allowLoginStep: true });
  if (guard) {
    throw new Error(guard.finalNotes);
  }

  if (page.url().includes("/login") || page.url().includes("authwall")) {
    throw new Error("LinkedIn kept the session on the sign-in screen. The portal may require manual verification or a direct user login.");
  }

  await saveSessionSnapshot(page.context(), config);
  await logger.info("login", "LinkedIn login completed.");
}

async function openLinkedInEasyApply(page: Page) {
  const directApplyLink = page
    .locator('a[href*="/apply/"][href*="openSDUIApplyFlow=true"]')
    .first();

  if (await directApplyLink.isVisible().catch(() => false)) {
    const href = await directApplyLink.getAttribute("href");
    if (href) {
      await page.goto(href, { waitUntil: "domcontentloaded" });
    } else {
      await directApplyLink.click();
    }
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    return "Easy Apply link";
  }

  const directApplyByAria = page.locator('a[aria-label*="Solicitud sencilla" i], a[aria-label*="Easy Apply" i]').first();
  if (await directApplyByAria.isVisible().catch(() => false)) {
    const href = await directApplyByAria.getAttribute("href");
    if (href) {
      await page.goto(href, { waitUntil: "domcontentloaded" });
    } else {
      await directApplyByAria.click();
    }
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    return "Easy Apply aria-link";
  }

  const easyApplyButton = page.locator('button[aria-label*="Easy Apply" i], button[aria-label*="Solicitud sencilla" i]').first();
  if (await easyApplyButton.isVisible().catch(() => false)) {
    await easyApplyButton.click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    return "Easy Apply aria-button";
  }

  return await clickByText(page, ["Easy Apply", "Solicitud sencilla", "Aplicar"]);
}

function findLinkedInSignInButton(page: Page) {
  return page
    .locator('button[type="submit"], button[aria-label*="sign in" i], button[data-litms-control-urn*="login-submit"], button')
    .filter({ hasText: /sign in|inicia sesion/i })
    .first();
}

async function saveSessionSnapshot(context: BrowserContext, config: EffectiveAutomationConfig) {
  if (!config.linkedInStorageStatePath) {
    return;
  }

  await context.storageState({ path: config.linkedInStorageStatePath });
}

async function readVisibleText(page: Page) {
  return page.evaluate(() => document.body?.innerText ?? "");
}

async function waitForLinkedInApproval(page: Page, logger: RunLogger, config: EffectiveAutomationConfig) {
  const initialText = await readVisibleText(page);
  if (!pageNeedsLinkedInApproval(page, initialText)) {
    return false;
  }

  await logger.warn(
    "checkpoint",
    "LinkedIn requested device verification. Waiting up to 90 seconds for the account approval to complete.",
    page,
  );

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(3_000);
    const currentText = await readVisibleText(page);
    if (!pageNeedsLinkedInApproval(page, currentText)) {
      const guard = await detectPortalGuard(page, "LinkedIn", { allowLoginStep: true });
      if (!guard) {
        await saveSessionSnapshot(page.context(), config);
        await logger.info("checkpoint", "LinkedIn device verification completed.");
        return true;
      }
    }
  }

  return false;
}

function pageNeedsLinkedInApproval(page: Page, text: string) {
  const url = page.url().toLowerCase();
  const lower = text.toLowerCase();

  return (
    url.includes("/checkpoint/") ||
    lower.includes("check your linkedin app") ||
    lower.includes("tap yes to confirm") ||
    lower.includes("verify using authenticator app") ||
    lower.includes("recognize this device in the future")
  );
}

function classifyLinkedInErrorStatus(message: string): AutomationResult["status"] {
  const lower = message.toLowerCase();

  if (
    lower.includes("captcha") ||
    lower.includes("checkpoint") ||
    lower.includes("manual verification") ||
    lower.includes("manual review") ||
    lower.includes("review manually") ||
    lower.includes("sign-in") ||
    lower.includes("sign in") ||
    lower.includes("identity verification") ||
    lower.includes("kept the session on the sign-in screen")
  ) {
    return "review_ready";
  }

  if (lower.includes("already applied") || lower.includes("no longer accepting applications")) {
    return "aborted";
  }

  return "failed";
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
