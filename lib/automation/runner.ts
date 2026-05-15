import { db } from "@/lib/db";
import { buildAutomationConfig, getSourceAutomationStatus } from "@/lib/automation/config";
import { resolvePreferredChromiumExecutable } from "@/lib/automation/browser-launch";
import { RunLogger } from "@/lib/automation/logger";
import { hasStoredLinkedInSession, resolveLinkedInStorageStatePath } from "@/lib/automation/session-state";
import type { AutomationJob, AutomationProfile, AutomationResult, EffectiveAutomationConfig } from "@/lib/automation/types";
import { applyOnLinkedIn } from "@/agents/linkedin/apply";
import { applyOnGetOnBoard } from "@/agents/getonboard/apply";

export async function runAutoApply(jobId: string) {
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: {
      source: true,
      scores: {
        include: {
          recommendedCvVariant: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      },
      applications: {
        orderBy: {
          appliedAt: "desc",
        },
        select: {
          id: true,
          status: true,
          appliedAt: true,
        },
      },
    },
  });

  const profile = await db.profile.findFirst({
    include: {
      answerTemplates: {
        orderBy: [{ updatedAt: "desc" }],
      },
      automationSettings: true,
      cvVariants: true,
      projects: {
        orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  if (!job || !profile) {
    throw new Error("Faltan datos base para ejecutar esta postulacion. Revisa perfil y vacante antes de reintentar.");
  }

  const run = await db.run.create({
    data: {
      mode: "auto_apply",
      startedAt: new Date(),
      status: "started",
      jobsScanned: 1,
    },
  });

  const logger = new RunLogger(run.id, job.id);
  await logger.info("start", `Starting auto-apply for ${job.title} at ${job.company}.`);

  const failBeforeExecution = async ({
    message,
    step,
    runStatus,
  }: {
    message: string;
    step: string;
    runStatus: "aborted" | "failed";
  }): Promise<never> => {
    if (runStatus === "failed") {
      await logger.error(step, message);
    } else {
      await logger.warn(step, message);
    }

    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: runStatus,
        jobsSkipped: 1,
        jobsReview: runStatus === "aborted" ? 1 : 0,
      },
    });

    throw new Error(message);
  };

  const score = job.scores[0];
  const latestApplication = job.applications[0] ?? null;
  if (!score) {
    await failBeforeExecution({
      message: "Esta vacante todavia no fue evaluada. Reevaluala antes de intentar la postulacion automatica.",
      step: "score",
      runStatus: "failed",
    });
  }

  if (score.decision !== "APPLY") {
    await failBeforeExecution({
      message: "La postulacion automatica solo se habilita en vacantes marcadas como para aplicar.",
      step: "guard",
      runStatus: "aborted",
    });
  }

  if (latestApplication?.status === "submitted") {
    await failBeforeExecution({
      message: "Esta vacante ya fue enviada. Conviene revisarla desde historial en vez de volver a postular.",
      step: "guard",
      runStatus: "aborted",
    });
  }

  if (latestApplication?.status === "started") {
    await failBeforeExecution({
      message: "Esta vacante ya tiene una postulacion en curso. Espera o recuperala antes de reintentar.",
      step: "guard",
      runStatus: "aborted",
    });
  }

  const effectiveConfig = buildAutomationConfig(profile.automationSettings);
  if (!effectiveConfig.dryRun && profile.automationSettings?.realApplyAcknowledged !== true) {
    await failBeforeExecution({
      message: "Antes de enviar de verdad, confirma el envio real desde Automatizacion.",
      step: "guard",
      runStatus: "aborted",
    });
  }

  const cv = score.recommendedCvVariant ?? profile.cvVariants.find((variant) => variant.isDefault) ?? null;
  if (!cv) {
    await failBeforeExecution({
      message: "No hay un CV disponible para esta vacante. Revisa tus CVs cargados y deja uno por defecto.",
      step: "resume",
      runStatus: "failed",
    });
  }
  const selectedCv = cv!;

  const sourceStatus = getSourceAutomationStatus(job.source.name, effectiveConfig);
  if (sourceStatus === "missing_credentials") {
    await failBeforeExecution({
      message: `Antes de postular en ${job.source.name}, guarda las credenciales necesarias en Automatizacion.`,
      step: "login",
      runStatus: "aborted",
    });
  }

  const existingApplication = await db.application.findFirst({
    where: {
      jobId: job.id,
      profileId: profile.id,
    },
    select: {
      id: true,
    },
  });

  let applicationId = existingApplication?.id ?? null;
  if (applicationId) {
    await db.application.update({
      where: { id: applicationId },
      data: {
        status: "started",
        platform: job.source.name,
        cvVariantId: selectedCv.id,
        decisionReason: score.reason,
        finalNotes: effectiveConfig.dryRun ? "Dry run in progress." : "Auto-apply in progress.",
      },
    });
  } else {
    const application = await db.application.create({
      data: {
        jobId: job.id,
        profileId: profile.id,
        cvVariantId: selectedCv.id,
        status: "started",
        platform: job.source.name,
        decisionReason: score.reason,
        finalNotes: effectiveConfig.dryRun ? "Dry run in progress." : "Auto-apply in progress.",
      },
    });
    applicationId = application.id;
  }

  try {
    const result = await executeAgent({
      job: job as AutomationJob,
      profile: profile as AutomationProfile,
      config: effectiveConfig,
      cvPath: selectedCv.filePath,
      logger,
    });

    await db.application.update({
      where: { id: applicationId },
      data: {
        status: mapApplicationStatus(result.status),
        appliedAt: result.status === "submitted" ? new Date() : null,
        finalNotes: result.finalNotes,
        answers: {
          deleteMany: {},
          create: result.answers,
        },
      },
    });

    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: result.status,
        jobsApplied: result.status === "submitted" ? 1 : 0,
        jobsSkipped: result.status === "aborted" ? 1 : 0,
        jobsReview: result.status === "review_ready" ? 1 : 0,
      },
    });

    await logger.info("finish", `Auto-apply finished with status: ${result.status}.`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown automation error.";
    const failureStep = classifyFailureStep(message);
    const normalizedStatus = classifyAutomationFailureStatus(message);
    if (normalizedStatus === "review_ready" || normalizedStatus === "aborted") {
      await logger.warn(failureStep, message);
    } else {
      await logger.error(failureStep, message);
    }

    await db.application.update({
      where: { id: applicationId },
      data: {
        status: mapApplicationStatus(normalizedStatus),
        finalNotes: message,
      },
    });

    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: normalizedStatus,
        jobsApplied: 0,
        jobsSkipped: normalizedStatus === "aborted" ? 1 : 0,
        jobsReview: normalizedStatus === "review_ready" ? 1 : 0,
      },
    });

    throw error;
  }
}

async function executeAgent(args: {
  job: AutomationJob;
  profile: AutomationProfile;
  config: EffectiveAutomationConfig;
  cvPath: string;
  logger: RunLogger;
}): Promise<AutomationResult> {
  const { chromium } = await import("playwright");
  const source = args.job.source.name.toLowerCase();
  const linkedInStorageStatePath = await resolveLinkedInStorageStatePath(args.profile.id);
  const runtimeConfig: EffectiveAutomationConfig = {
    ...args.config,
    linkedInStorageStatePath,
  };
  const forceVisibleBrowser = source.includes("linkedin") && !runtimeConfig.dryRun;
  const preferredExecutablePath = forceVisibleBrowser ? resolvePreferredChromiumExecutable() : null;
  const browser = await chromium.launch({
    headless: forceVisibleBrowser ? false : runtimeConfig.headless,
    executablePath: preferredExecutablePath ?? undefined,
  });
  const context = await browser.newContext(
    hasStoredLinkedInSession(linkedInStorageStatePath)
      ? { storageState: linkedInStorageStatePath }
      : undefined,
  );

  try {
    if (source.includes("linkedin")) {
      return await applyOnLinkedIn({ context, ...args, config: runtimeConfig });
    }

    if (source.includes("get on board") || source.includes("getonboard")) {
      return await applyOnGetOnBoard({ context, ...args, config: runtimeConfig });
    }

    return {
      status: "aborted",
      finalNotes: `La fuente ${args.job.source.name} todavia no esta soportada para envio automatico.`,
      answers: [],
    };
  } finally {
    await context.close();
    await browser.close();
  }
}

function mapApplicationStatus(status: AutomationResult["status"]) {
  switch (status) {
    case "submitted":
      return "submitted";
    case "review_ready":
      return "review_ready";
    case "aborted":
      return "aborted";
    default:
      return "failed";
  }
}

function classifyFailureStep(message: string) {
  const lower = message.toLowerCase();

  if (lower.includes("captcha") || lower.includes("verification") || lower.includes("checkpoint") || lower.includes("challenge")) {
    return "guard";
  }

  if (lower.includes("login")) {
    return "login";
  }

  if (lower.includes("resume")) {
    return "resume";
  }

  if (lower.includes("submit")) {
    return "submit";
  }

  return "runner";
}

function classifyAutomationFailureStatus(message: string): AutomationResult["status"] {
  const lower = message.toLowerCase();

  if (
    lower.includes("captcha") ||
    lower.includes("checkpoint") ||
    lower.includes("manual verification") ||
    lower.includes("manual review") ||
    lower.includes("sign-in") ||
    lower.includes("sign in") ||
    lower.includes("login step") ||
    lower.includes("identity verification") ||
    lower.includes("review manually")
  ) {
    return "review_ready";
  }

  if (
    lower.includes("already applied") ||
    lower.includes("already exists for this vacancy") ||
    lower.includes("no longer accepting applications") ||
    lower.includes("vacancy is no longer available") ||
    lower.includes("redirected this vacancy to an external apply flow")
  ) {
    return "aborted";
  }

  return "failed";
}
