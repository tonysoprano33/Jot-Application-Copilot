import type { Prisma } from "@prisma/client";
import { cookies, headers } from "next/headers";
import { answerTemplateKeys, answerTemplateMeta } from "@/lib/answer-templates";
import { AutopilotPanel } from "@/components/autopilot-panel";
import { FormSubmitButton } from "@/components/form-submit-button";
import {
  activateRealMode,
  addProject,
  upsertAnswerTemplate,
  addCvVariant,
  clearJobDecisionOverride,
  clearVacancyBacklog,
  createJob,
  deleteAnswerTemplate,
  deleteProject,
  deleteSavedSearch,
  deleteCvVariant,
  generateRecommendedSearches,
  ingestJobs,
  overrideJobDecision,
  previewOperationCycle,
  recoverStaleApplications,
  rescoreJob,
  enableAutomationBrowser,
  loadSampleWorkspace,
  removeSampleWorkspace,
  saveAutomationSettings,
  savePreference,
  saveProfile,
  saveSavedSearch,
  toggleSavedSearch,
  triggerActiveSavedSearches,
  triggerAutoApply,
  triggerOperationCycle,
  triggerSavedSearch,
} from "./actions";
import { buildAutomationConfig, getSourceAutomationStatus } from "@/lib/automation/config";
import { db } from "@/lib/db";
import { buildDoctorChecks } from "@/lib/doctor";
import { buildDashboardMetrics } from "@/lib/metrics";
import { isPlaywrightReady } from "@/lib/playwright-ready";
import { formatJsonList } from "@/lib/profile";
import { buildReviewReason } from "@/lib/review";
import { countStaleStartedApplications } from "@/lib/stale-applications";

export const dynamic = "force-dynamic";

type DashboardSearchParams = {
  view?: string;
  setupStage?: string;
  jobsStage?: string;
  decision?: string;
  applyStatus?: string;
  source?: string;
  q?: string;
};

type DashboardProfile = Prisma.ProfileGetPayload<{
  include: {
    answerTemplates: true;
    automationSettings: true;
    preference: true;
    projects: true;
    cvVariants: true;
  };
}>;

type DashboardJob = Prisma.JobGetPayload<{
  include: {
    source: true;
    scores: {
      include: {
        recommendedCvVariant: true;
      };
    };
    applications: {
      include: {
        answers: true;
        cvVariant: true;
      };
    };
    runLogs: {
      include: {
        run: true;
      };
    };
  };
}>;

type DashboardRun = Prisma.RunGetPayload<{
  include: {
    logs: {
      include: {
        job: true;
      };
    };
  };
}>;

type DashboardSavedSearch = Prisma.SavedSearchGetPayload<{
  include: {
    source: true;
  };
}>;

type OnboardingStep = {
  id: string;
  title: string;
  detail: string;
  href: string;
  cta: string;
  done: boolean;
  blocked?: boolean;
};

type OperatingHint = {
  title: string;
  detail: string;
  href: string;
  cta: string;
  tone: "good" | "warn" | "neutral";
};

type GuidePhase = {
  step: string;
  title: string;
  detail: string;
  href: string;
  cta: string;
  tone: "good" | "warn" | "neutral";
};

type DashboardView = "dashboard" | "setup" | "jobs" | "automation" | "history";
type SetupStage = "core" | "cv" | "evidence";
type JobsStage = "intake" | "list" | "review";
type Locale = "es" | "en";

type ShortcutItem = {
  href: string;
  label: string;
};

type UiFeedback = {
  tone: "success" | "warn" | "error" | "info";
  message: string;
  createdAt: number;
};

type WorkflowStep = {
  label: string;
  detail: string;
  href: string;
  status: "ok" | "attention" | "idle";
  active: boolean;
};

type SetupStep = {
  label: string;
  detail: string;
  href: string;
  done: boolean;
};

async function getDashboardData() {
  try {
    const profile = await db.profile.findFirst({
      include: {
        answerTemplates: {
          orderBy: [{ label: "asc" }],
        },
        automationSettings: true,
        preference: true,
        projects: {
          orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
        },
        cvVariants: {
          orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
        },
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    const jobs = await db.job.findMany({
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
          include: {
            cvVariant: true,
            answers: {
              orderBy: {
                createdAt: "desc",
              },
              take: 6,
            },
          },
          orderBy: [{ appliedAt: "desc" }],
        },
        runLogs: {
          include: {
            run: true,
          },
          orderBy: {
            createdAt: "desc",
          },
          take: 8,
        },
      },
      orderBy: {
        discoveredAt: "desc",
      },
      take: 24,
    });

    const runs = await db.run.findMany({
      include: {
        logs: {
          include: {
            job: true,
          },
          orderBy: {
            createdAt: "desc",
          },
          take: 6,
        },
      },
      orderBy: {
        startedAt: "desc",
      },
      take: 6,
    });

    const savedSearches = await db.savedSearch.findMany({
      include: {
        source: true,
      },
      orderBy: [
        { isActive: "desc" },
        { updatedAt: "desc" },
      ],
      take: 20,
    });
    const staleStartedApplications = await countStaleStartedApplications();

    return {
      profile: profile as DashboardProfile | null,
      jobs: jobs as DashboardJob[],
      runs: runs as DashboardRun[],
      savedSearches: savedSearches as DashboardSavedSearch[],
      staleStartedApplications,
      dbReady: true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isExpectedDemoState =
      message.includes("Environment variable not found: DATABASE_URL") ||
      message.includes("Can't reach database server") ||
      message.includes("does not exist") ||
      message.includes("no such table");

    if (!isExpectedDemoState) {
      console.error("Failed to load dashboard", error);
    }

    return { profile: null, jobs: [], runs: [], savedSearches: [], staleStartedApplications: 0, dbReady: false };
  }
}

const seniorityOptions = ["junior", "semi-senior bajo", "semi-senior"];
const englishOptions = ["basic", "intermediate", "upper-intermediate", "advanced"];
const demoJobs = [
  {
    title: "Junior Python Automation Analyst",
    company: "Northstar Ops",
    source: "LinkedIn",
    decision: "APPLY",
    status: "lista para aplicar",
    reason: "Buen match con Python, automatizacion y operacion remota en LATAM.",
  },
  {
    title: "Data Operations Assistant",
    company: "Get on Board Labs",
    source: "Get on Board",
    decision: "REVIEW",
    status: "necesita revision",
    reason: "Encaja en tareas operativas, pero pide ingles conversacional mas expuesto.",
  },
  {
    title: "Senior Platform Engineer",
    company: "Atlas Infra",
    source: "LinkedIn",
    decision: "SKIP",
    status: "descartada",
    reason: "Seniority fuera de rango y stack demasiado senior para aplicar en automatico.",
  },
] as const;

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<DashboardSearchParams>;
}) {
  const params = (await searchParams) ?? {};
  const requestHeaders = await headers();
  const locale = detectLocale(requestHeaders.get("accept-language"));
  const feedbackCookie = (await cookies()).get("jobcopilot-ui-feedback")?.value;
  const copy = getUiCopy(locale);
  const uiFeedback = parseUiFeedback(feedbackCookie);
  const { profile, jobs, runs, savedSearches, staleStartedApplications, dbReady } = await getDashboardData();
  const activeView = normalizeDashboardView(params.view, dbReady);
  const activeSetupStage = normalizeSetupStage(params.setupStage);
  const activeJobsStage = normalizeJobsStage(params.jobsStage);
  const playwrightReady = await isPlaywrightReady();
  const preference = profile?.preference;
  const cvVariants = profile?.cvVariants ?? [];
  const projects = profile?.projects ?? [];
  const answerTemplates = profile?.answerTemplates ?? [];
  const effectiveAutomationConfig = buildAutomationConfig(profile?.automationSettings);
  const linkedInConfigured = !!(effectiveAutomationConfig.linkedInEmail && effectiveAutomationConfig.linkedInPassword);
  const realApplyAcknowledged = profile?.automationSettings?.realApplyAcknowledged === true;
  const realApplyProtectionReady = effectiveAutomationConfig.dryRun || realApplyAcknowledged;
  const isSampleWorkspace = profile?.email === "demo@jobcopilot.local";
  const hasDefaultCv = cvVariants.some((variant) => variant.isDefault);
  const defaultCvVariant = cvVariants.find((variant) => variant.isDefault) ?? cvVariants[0] ?? null;
  const cvTrackSummary = Array.from(new Set(cvVariants.map((variant) => variant.track))).sort();
  const cvLanguageSummary = Array.from(new Set(cvVariants.map((variant) => variant.language))).sort();
  const automationReady = !!profile && profile.cvVariants.length > 0 && !!preference;
  const metrics = buildDashboardMetrics(jobs, runs);
  const activeSavedSearches = savedSearches.filter((search) => search.isActive);
  const readyToApplyJobs = jobs.filter((job) => {
    const score = job.scores[0];
    const applicationStatus = job.applications[0]?.status ?? "not_started";
    const sourceStatus = getSourceAutomationStatus(job.source.name, effectiveAutomationConfig);
    return score?.decision === "APPLY" && sourceStatus !== "missing_credentials" && applicationStatus === "not_started" && realApplyProtectionReady;
  });
  const filteredJobs = jobs.filter((job) => {
    const decision = job.scores[0]?.decision ?? "UNSCORED";
    const applyStatus = job.applications[0]?.status ?? "not_started";
    const source = job.source.name;
    const haystack = `${job.title} ${job.company} ${job.location ?? ""}`.toLowerCase();

    if (params.decision && params.decision !== "all" && decision !== params.decision) return false;
    if (params.applyStatus && params.applyStatus !== "all" && applyStatus !== params.applyStatus) return false;
    if (params.source && params.source !== "all" && source !== params.source) return false;
    if (params.q && !haystack.includes(params.q.toLowerCase())) return false;
    return true;
  });
  const visibleJobsLimit = params.decision || params.applyStatus || params.source || params.q ? 10 : 5;
  const visibleFilteredJobs = filteredJobs.slice(0, visibleJobsLimit);
  const overflowFilteredJobs = filteredJobs.slice(visibleJobsLimit);
  const browserSetupRecommended =
    linkedInConfigured ||
    profile?.automationSettings?.autopilotEnabled === true ||
    readyToApplyJobs.length > 0;
  const doctorChecks = buildDoctorChecks({
    dbReady,
    cvVariants,
    activeSavedSearches: activeSavedSearches.length,
    projectsCount: projects.length,
    answerTemplatesCount: answerTemplates.length,
    linkedInReady: linkedInConfigured,
    dryRunEnabled: effectiveAutomationConfig.dryRun,
    realApplyAcknowledged,
    autopilotEnabled: profile?.automationSettings?.autopilotEnabled === true,
    playwrightReady,
    playwrightNeededNow: browserSetupRecommended,
    staleStartedApplications,
  });
  const reviewQueue = jobs.filter((job) => {
    const decision = job.scores[0]?.decision;
    const applicationStatus = job.applications[0]?.status;
    return decision === "REVIEW" || ["review_ready", "failed", "aborted"].includes(applicationStatus ?? "");
  });
  const inProgressJobs = jobs.filter((job) => job.applications[0]?.status === "started");
  const recentAnswers = jobs.flatMap((job) =>
    job.applications.flatMap((application) =>
      application.answers.map((answer) => ({
        ...answer,
        jobTitle: job.title,
        company: job.company,
      })),
    ),
  ).slice(0, 12);
  const submittedApplications = jobs
    .flatMap((job) =>
      job.applications
        .filter((application) => application.status === "submitted")
        .map((application) => ({
          ...application,
          jobTitle: job.title,
          company: job.company,
          sourceName: job.source.name,
          cvLabel: application.cvVariant?.label ?? job.scores[0]?.recommendedCvVariant?.label ?? "sin CV registrado",
          latestTraceMessage: job.runLogs[0]?.message ?? null,
          latestTraceScreenshotPath: job.runLogs.find((log) => log.screenshotPath)?.screenshotPath ?? null,
          latestTraceAt: job.runLogs[0]?.createdAt ?? null,
        })),
    )
    .sort((a, b) => (b.appliedAt ?? b.updatedAt).getTime() - (a.appliedAt ?? a.updatedAt).getTime());
  const recentSubmittedApplications = submittedApplications.slice(0, 4);
  const olderSubmittedApplications = submittedApplications.slice(4);
  const recentRuns = runs.slice(0, 4);
  const olderRuns = runs.slice(4);
  const lastSubmittedAt = submittedApplications[0]?.appliedAt ?? submittedApplications[0]?.updatedAt ?? null;
  const lastRunAt = runs[0]?.startedAt ?? null;
  const lastWorkspaceSaveAt = [
    profile?.updatedAt ?? null,
    preference?.updatedAt ?? null,
    profile?.automationSettings?.updatedAt ?? null,
    ...projects.map((project) => project.updatedAt),
    ...cvVariants.map((variant) => variant.updatedAt),
    ...answerTemplates.map((template) => template.updatedAt),
    ...savedSearches.map((search) => search.updatedAt),
  ]
    .filter((value): value is Date => value instanceof Date)
    .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;
  const sourceOptions = Array.from(new Set(jobs.map((job) => job.source.name))).sort();
  const interactiveSectionClass = dbReady ? "" : "pointer-events-none opacity-50";
  const setupSectionClass = dbReady && activeView === "setup" ? "" : "hidden";
  const showSetupCore = dbReady && activeView === "setup" && activeSetupStage === "core";
  const showSetupCv = dbReady && activeView === "setup" && activeSetupStage === "cv";
  const showSetupEvidence = dbReady && activeView === "setup" && activeSetupStage === "evidence";
  const jobsSectionClass = dbReady && activeView === "jobs" ? "" : "hidden";
  const showJobsIntake = dbReady && activeView === "jobs" && activeJobsStage === "intake";
  const showJobsList = dbReady && activeView === "jobs" && activeJobsStage === "list";
  const showJobsReview = dbReady && activeView === "jobs" && activeJobsStage === "review";
  const automationSectionClass = dbReady && activeView === "automation" ? "" : "hidden";
  const historySectionClass = dbReady && activeView === "history" ? "" : "hidden";
  const showOperationalSummary = dbReady && activeView === "dashboard";
  const canLoadSampleWorkspace =
    dbReady &&
    !profile &&
    jobs.length === 0 &&
    savedSearches.length === 0 &&
    runs.length === 0;
  const toplineMetrics = dbReady
    ? metrics.totals
    : {
        jobs: 12,
        apply: 4,
        review: 3,
        submitted: 2,
      };
  const onboardingSteps: OnboardingStep[] = [
    {
      id: "local-ready",
      title: "Entorno local listo",
      detail: dbReady
        ? "La app ya puede guardar tus datos y operar fuera de la vista previa."
        : "Activa la base local desde esta misma pantalla para pasar al modo real.",
      href: dbReady ? "#doctor-section" : "#activation-section",
      cta: dbReady ? "Ver chequeo" : "Activar modo real",
      done: dbReady,
    },
    {
      id: "profile-ready",
      title: "Perfil base",
      detail: profile
        ? "Nombre, ubicacion, ingles y resumen ya estan cargados."
        : "Completa primero la ficha base para que el sistema sepa a quien representar.",
      href: "#profile-section",
      cta: profile ? "Editar perfil" : "Cargar perfil",
      done: !!profile,
      blocked: !dbReady,
    },
    {
      id: "preference-ready",
      title: "Preferencias duras",
      detail: preference
        ? "Ya hay reglas de remoto, seniority y filtros base para el scoring."
        : "Define filtros antes de evaluar vacantes para no aplicar fuera de rango.",
      href: "#preference-section",
      cta: preference ? "Ajustar preferencias" : "Definir preferencias",
      done: !!preference,
      blocked: !dbReady || !profile,
    },
    {
      id: "cv-ready",
      title: "CVs cargados",
      detail:
        cvVariants.length > 0
          ? hasDefaultCv
            ? `${cvVariants.length} variantes cargadas y una marcada como default.`
            : `${cvVariants.length} variantes cargadas, pero falta marcar una como default.`
          : "Sube al menos un PDF de CV para que el auto-apply tenga con que postular.",
      href: "#cv-section",
      cta: cvVariants.length > 0 ? "Revisar CVs" : "Subir CV",
      done: cvVariants.length > 0 && hasDefaultCv,
      blocked: !dbReady || !profile,
    },
    {
      id: "evidence-ready",
      title: "Evidencia y respuestas",
      detail:
        projects.length > 0 || answerTemplates.length > 0
          ? `${projects.length} proyectos y ${answerTemplates.length} respuestas reutilizables para sostener formularios.`
          : "Carga proyectos y respuestas frecuentes para que el agente conteste con mas contexto real.",
      href: "#projects-section",
      cta: projects.length > 0 || answerTemplates.length > 0 ? "Completar evidencia" : "Agregar evidencia",
      done: projects.length > 0 && answerTemplates.length > 0,
      blocked: !dbReady || !profile,
    },
    {
      id: "automation-config-ready",
      title: "Configuracion de auto-apply",
      detail: profile?.automationSettings
        ? `Modo ${formatAutomationMode(effectiveAutomationConfig.dryRun)} guardado y automatizacion continua ${profile.automationSettings.autopilotEnabled ? "activa" : "pausada"}.`
        : "Revisa modo, credenciales y respuestas frecuentes para no depender de archivos .env.",
      href: "#automation-settings-section",
      cta: profile?.automationSettings ? "Ajustar automatizacion" : "Configurar automatizacion",
      done: !!profile?.automationSettings,
      blocked: !dbReady || !profile,
    },
    {
      id: "sources-ready",
      title: "Primera fuente de vacantes",
      detail:
        savedSearches.length > 0 || jobs.length > 0
          ? `${savedSearches.length} busquedas guardadas y ${jobs.length} vacantes registradas para empezar a operar.`
          : "Guarda una busqueda o carga una vacante manual para probar el flujo completo.",
      href: "#ingestion-section",
      cta: savedSearches.length > 0 || jobs.length > 0 ? "Administrar fuentes" : "Cargar primera vacante",
      done: savedSearches.length > 0 || jobs.length > 0,
      blocked: !dbReady || !profile || !preference || cvVariants.length === 0,
    },
  ];
  const completedOnboardingSteps = onboardingSteps.filter((step) => step.done).length;
  const nextOnboardingStep = onboardingSteps.find((step) => !step.done);
  const guidePhases: GuidePhase[] = !dbReady
    ? [
        {
          step: "Paso 1",
          title: "Activar la app real",
          detail: "Crea una base local liviana y convierte esta misma pantalla en tu espacio de trabajo real.",
          href: "#activation-section",
          cta: "Activar ahora",
          tone: "warn",
        },
        {
          step: "Paso 2",
          title: "Cargar tu informacion",
          detail: "Despues completas perfil, preferencias, CVs y respuestas base desde la propia app, sin archivos extra.",
          href: "#activation-section",
          cta: "Ver el recorrido",
          tone: "good",
        },
        {
          step: "Paso 3",
          title: "Automatizar cuando ya confies",
          detail: "Primero operas con tu base real. Despues, si quieres, habilitas el navegador para que tambien postule por vos.",
          href: "#demo-preview-section",
          cta: "Ver resultado esperado",
          tone: "good",
        },
      ]
    : [
        {
          step: "Paso 1",
          title: "Preparar tu base",
          detail: hasDefaultCv && profile && preference
            ? "Tu perfil base ya esta listo para operar."
            : "Completa perfil, preferencias y al menos un CV antes de evaluar vacantes.",
          href: "#profile-section",
          cta: hasDefaultCv && profile && preference ? "Revisar perfil" : "Completar base",
          tone: hasDefaultCv && profile && preference ? "good" : "warn",
        },
        {
          step: "Paso 2",
          title: "Traer vacantes",
          detail: activeSavedSearches.length > 0
            ? `${activeSavedSearches.length} busquedas activas listas para traer vacantes.`
            : "Guarda al menos una busqueda para no depender de pegar URLs cada vez.",
          href: "#ingestion-section",
          cta: activeSavedSearches.length > 0 ? "Ver busquedas" : "Guardar busqueda",
          tone: activeSavedSearches.length > 0 ? "good" : "warn",
        },
        {
          step: "Paso 3",
          title: "Revisar y aplicar",
          detail: reviewQueue.length > 0
            ? `${reviewQueue.length} vacantes necesitan una decision humana.`
            : readyToApplyJobs.length > 0
              ? `${readyToApplyJobs.length} vacantes ya quedaron listas para postular.`
              : "Todavia no hay vacantes esperando una accion inmediata.",
          href: reviewQueue.length > 0 ? "#review-section" : "#jobs-list-section",
          cta: reviewQueue.length > 0 ? "Abrir revision" : "Ver vacantes",
          tone: reviewQueue.length > 0 ? "warn" : readyToApplyJobs.length > 0 ? "good" : "neutral",
        },
      ];
  const primaryOperatingHint: OperatingHint = !dbReady
    ? {
        title: "Activar el modo real",
        detail: "Pasa de la vista previa a un espacio real de trabajo en un solo paso y sin montar infraestructura aparte.",
        href: "#activation-section",
        cta: "Activar ahora",
        tone: "warn",
      }
    : nextOnboardingStep
      ? {
          title: nextOnboardingStep.title,
          detail: nextOnboardingStep.blocked ? "Antes de seguir, resolve el paso anterior que quedo pendiente." : nextOnboardingStep.detail,
          href: nextOnboardingStep.href,
          cta: nextOnboardingStep.cta,
          tone: nextOnboardingStep.blocked ? "neutral" : "warn",
        }
      : activeSavedSearches.length === 0
        ? {
            title: "Guardar una busqueda activa",
            detail: "Te conviene dejar al menos una busqueda guardada para que la app pueda traer vacantes sin pedirte URLs cada vez.",
            href: "#ingestion-section",
            cta: "Guardar busqueda",
            tone: "warn",
          }
        : jobs.length === 0
          ? {
              title: "Traer primeras vacantes",
              detail: "Ya esta todo listo para importar resultados y empezar a decidir sobre vacantes reales.",
              href: "#ingestion-section",
              cta: "Importar vacantes",
              tone: "warn",
            }
          : reviewQueue.length > 0
            ? {
                title: "Resolver revision manual",
                detail: `Tenes ${reviewQueue.length} vacantes esperando una decision humana antes de seguir con mas automatizacion.`,
                href: "#review-section",
                cta: "Revisar pendientes",
                tone: "warn",
              }
            : readyToApplyJobs.length > 0
              ? {
                  title: "Lanzar la proxima tanda",
                  detail: `Hay ${readyToApplyJobs.length} vacantes listas para postular. Podes correr una tanda ahora o dejar la automatizacion continua encendida.`,
                  href: "#automation-hub",
                  cta: "Ir a automatizacion",
                  tone: "good",
                }
              : profile?.automationSettings?.autopilotEnabled
                ? {
                    title: "Sistema corriendo",
                    detail: "La automatizacion continua ya esta activa. Hoy te conviene mirar revision manual e historial de corridas.",
                    href: "#history-section",
                    cta: "Ver historial",
                    tone: "good",
                  }
                : {
                    title: "Activar automatizacion continua",
                    detail: "Ya tenes la base armada. Si queres bajar friccion en el uso diario, deja la automatizacion continua encendida desde la app.",
                    href: "#automation-settings-section",
                    cta: "Configurar automatizacion",
                    tone: "neutral",
                  };
  const secondaryOperatingAction = dbReady
    ? { href: viewPath("history"), label: "Ver historial" }
    : { href: "#demo-preview-section", label: "Ver ejemplo" };
  const primaryOperatingHref = dbReady ? sectionToViewPath(primaryOperatingHint.href) : primaryOperatingHint.href;
  const compactHeader = dbReady && activeView !== "dashboard";
  const workspaceViewTitle = formatDashboardViewTitle(activeView, activeSetupStage, activeJobsStage, locale);
  const workspaceViewCopy = formatDashboardViewCopy(activeView, activeSetupStage, activeJobsStage, locale);
  const doctorStatusCounts = doctorChecks.reduce(
    (counts, check) => {
      counts[check.status] = (counts[check.status] ?? 0) + 1;
      return counts;
    },
    { ok: 0, warn: 0, error: 0 } as Record<string, number>,
  );
  const headerPrimaryAction = compactHeader
    ? activeView === "setup"
      ? activeSetupStage === "core"
        ? { href: setupStagePath("cv"), label: "Seguir con CVs" }
        : activeSetupStage === "cv"
          ? { href: setupStagePath("evidence"), label: "Seguir con respaldo" }
          : { href: jobsStagePath("intake"), label: "Ir a vacantes" }
      : activeView === "jobs"
        ? activeJobsStage === "intake"
          ? { href: jobsStagePath("list"), label: "Ver lista" }
          : activeJobsStage === "list"
            ? reviewQueue.length > 0
              ? { href: jobsStagePath("review"), label: "Resolver revision" }
              : { href: viewPath("automation"), label: "Ir a automatizacion" }
            : { href: viewPath("automation"), label: "Ir a automatizacion" }
        : activeView === "automation"
          ? { href: viewPath("history"), label: "Ver historial" }
          : { href: reviewQueue.length > 0 ? jobsStagePath("review") : jobsStagePath("list"), label: reviewQueue.length > 0 ? "Ver revision" : "Ver lista" }
    : { href: primaryOperatingHref, label: primaryOperatingHint.cta };
  const headerSecondaryAction = compactHeader
    ? activeView === "setup"
      ? activeSetupStage === "core"
        ? { href: viewPath("dashboard"), label: "Volver al inicio" }
        : activeSetupStage === "cv"
          ? { href: setupStagePath("core"), label: "Volver a base" }
          : { href: setupStagePath("cv"), label: "Volver a CVs" }
      : activeView === "jobs"
        ? activeJobsStage === "intake"
          ? { href: viewPath("history"), label: "Ver historial" }
          : activeJobsStage === "list"
            ? { href: jobsStagePath("intake"), label: "Volver a importar" }
            : { href: jobsStagePath("list"), label: "Volver a lista" }
        : activeView === "automation"
          ? { href: jobsStagePath("list"), label: "Ver vacantes" }
          : { href: viewPath("dashboard"), label: "Volver al inicio" }
    : secondaryOperatingAction;
  const viewShortcuts: ShortcutItem[] =
    !dbReady || activeView === "dashboard"
      ? []
      : activeView === "setup"
        ? [
            { href: setupStagePath("core"), label: "Base" },
            { href: setupStagePath("cv"), label: "CVs" },
            { href: setupStagePath("evidence"), label: "Respaldo" },
          ]
        : activeView === "jobs"
          ? [
              { href: jobsStagePath("intake"), label: "Importar" },
              { href: jobsStagePath("list"), label: "Lista" },
              { href: jobsStagePath("review"), label: "Revision" },
            ]
          : activeView === "automation"
            ? [
                { href: sectionToViewPath("#automation-hub"), label: "Tanda" },
                { href: sectionToViewPath("#automation-settings-section"), label: "Configuracion" },
              ]
            : [
                { href: sectionToViewPath("#history-section"), label: "Envios" },
                { href: sectionToViewPath("#runs-section"), label: "Corridas" },
              ];
  const onboardingStatusLabel = nextOnboardingStep
      ? `Paso siguiente: ${nextOnboardingStep.title}`
    : automationReady
      ? effectiveAutomationConfig.dryRun
        ? "Onboarding completo: listo para prueba guiada"
        : "Onboarding completo: listo para envio real"
      : "Onboarding completo";
  const baseReady = Boolean(profile && preference && cvVariants.length > 0);
  const sourcesReady = activeSavedSearches.length > 0 || jobs.length > 0;
  const setupSteps: SetupStep[] = [
    {
      label: "Perfil",
      detail: profile ? "Datos base cargados" : "Nombre, email, ubicacion y resumen",
      href: "#profile-section",
      done: Boolean(profile),
    },
    {
      label: "Filtros",
      detail: preference ? "Reglas de aplicacion listas" : "Roles, seniority, empresas y bloqueos",
      href: "#preference-section",
      done: Boolean(preference),
    },
    {
      label: "CV",
      detail: hasDefaultCv ? "CV por defecto definido" : "Subi un PDF y marca uno por defecto",
      href: "#cv-section",
      done: cvVariants.length > 0 && hasDefaultCv,
    },
    {
      label: "Respaldo",
      detail: projects.length > 0 && answerTemplates.length > 0 ? "Evidencia y respuestas listas" : "Proyectos y respuestas frecuentes",
      href: "#projects-section",
      done: projects.length > 0 && answerTemplates.length > 0,
    },
  ];
  const setupStageItems: Array<{
    stage: SetupStage;
    label: string;
    detail: string;
    href: string;
    done: boolean;
  }> = [
    {
      stage: "core",
      label: "Base",
      detail: "Perfil y filtros antes de aplicar.",
      href: setupStagePath("core"),
      done: Boolean(profile) && Boolean(preference),
    },
    {
      stage: "cv",
      label: "CV",
      detail: "Tus PDFs y el CV por defecto.",
      href: setupStagePath("cv"),
      done: cvVariants.length > 0 && hasDefaultCv,
    },
    {
      stage: "evidence",
      label: "Respaldo",
      detail: "Proyectos y respuestas reutilizables.",
      href: setupStagePath("evidence"),
      done: projects.length > 0 && answerTemplates.length > 0,
    },
  ];
  const jobsStageItems: Array<{
    stage: JobsStage;
    label: string;
    detail: string;
    href: string;
    done: boolean;
  }> = [
    {
      stage: "intake",
      label: locale === "en" ? "Import" : "Importar",
      detail: locale === "en" ? "Import one job or save reusable searches." : "Cargar una vacante o guardar busquedas.",
      href: jobsStagePath("intake"),
      done: savedSearches.length > 0 || jobs.length > 0,
    },
    {
      stage: "list",
      label: locale === "en" ? "List" : "Lista",
      detail: locale === "en" ? "Filter and review the best matches first." : "Filtrar y revisar lo mejor primero.",
      href: jobsStagePath("list"),
      done: jobs.length > 0,
    },
    {
      stage: "review",
      label: locale === "en" ? "Review" : "Revision",
      detail: locale === "en" ? "Resolve uncertain cases before applying." : "Resolver casos dudosos antes de aplicar.",
      href: jobsStagePath("review"),
      done: reviewQueue.length === 0,
    },
  ];
  const historyCards = [
    {
      title: "Envios",
      value: `${submittedApplications.length}`,
      copy: submittedApplications.length > 0 ? "Postulaciones reales ya registradas." : "Todavia no hay envios reales guardados.",
      accent: submittedApplications.length > 0 ? "green" : "slate",
    },
    {
      title: "Ultimo envio",
      value: lastSubmittedAt ? formatRelativeTime(lastSubmittedAt) : "sin dato",
      copy: lastSubmittedAt ? formatDateTime(lastSubmittedAt) : "Aparecera cuando mandes la primera postulacion.",
      accent: lastSubmittedAt ? "green" : "slate",
    },
    {
      title: "Corridas",
      value: `${runs.length}`,
      copy: lastRunAt ? `Ultima tanda: ${formatRelativeTime(lastRunAt)}` : "Todavia no corrio ninguna tanda.",
      accent: runs.length > 0 ? "amber" : "slate",
    },
    {
      title: "Revision",
      value: `${reviewQueue.length}`,
      copy: reviewQueue.length > 0 ? "Vacantes pendientes antes de automatizar mas." : "No hay pendientes manuales ahora.",
      accent: reviewQueue.length > 0 ? "amber" : "green",
    },
  ] as const;
  const hasCapturedEvidence = jobs.some((job) => job.runLogs.some((log) => Boolean(log.screenshotPath)));
  const latestAttentionJob = reviewQueue[0] ?? null;
  const latestAttentionApplication = latestAttentionJob?.applications[0] ?? null;
  const latestAttentionTrace = latestAttentionJob?.runLogs[0] ?? null;
  const automationTrustItems = [
    {
      label: "Datos privados",
      value: profile?.automationSettings?.linkedInPassword ? "clave guardada con cifrado local" : "todavia sin clave guardada",
      tone: profile?.automationSettings?.linkedInPassword ? "good" : "warn",
    },
    {
      label: "Bloqueo de envio real",
      value: effectiveAutomationConfig.dryRun ? "activo por modo prueba" : realApplyAcknowledged ? "levantado con confirmacion" : "falta confirmacion explicita",
      tone: effectiveAutomationConfig.dryRun || realApplyAcknowledged ? "good" : "warn",
    },
    {
      label: "Recuperacion visible",
      value: hasCapturedEvidence ? "capturas y trazas disponibles" : "se habilita al primer intento automatizado",
      tone: hasCapturedEvidence ? "good" : "neutral",
    },
    {
      label: "Portal listo",
      value: playwrightReady ? "navegador de auto-apply preparado" : "todavia falta instalar el navegador",
      tone: playwrightReady ? "good" : browserSetupRecommended ? "warn" : "neutral",
    },
  ] as const;
  const automationNextStep =
    !linkedInConfigured
      ? {
          title: "Completar credenciales de LinkedIn",
          detail: "Sin email y clave la app puede evaluar vacantes, pero no entrar al portal para postular.",
          href: "#automation-settings-section",
          cta: "Completar credenciales",
        }
      : effectiveAutomationConfig.dryRun
        ? {
            title: "Correr una tanda en modo prueba",
            detail: "Es la forma mas segura de validar scoring, respuestas y recuperacion antes de tocar envio real.",
            href: "#automation-hub",
            cta: "Probar una tanda",
          }
        : !realApplyAcknowledged
          ? {
              title: "Confirmar envio real",
              detail: "El bloqueo de seguridad sigue activo hasta que confirmes explicitamente que una postulacion real puede enviarse.",
              href: "#automation-settings-section",
              cta: "Confirmar envio real",
            }
          : reviewQueue.length > 0
            ? {
                title: "Resolver lo que quedo en revision",
                detail: `Hay ${reviewQueue.length} caso${reviewQueue.length === 1 ? "" : "s"} pendiente${reviewQueue.length === 1 ? "" : "s"} antes de automatizar mas sin friccion.`,
                href: "#review-section",
                cta: "Abrir revision",
              }
            : !playwrightReady && browserSetupRecommended
              ? {
                  title: "Instalar el navegador de automatizacion",
                  detail: "Ese paso termina de preparar la app para completar formularios reales cuando quieras.",
                  href: "#automation-settings-section",
                  cta: "Preparar navegador",
                }
              : readyToApplyJobs.length > 0
                ? {
                    title: "Hacer un primer envio controlado",
                    detail: `Ya hay ${readyToApplyJobs.length} vacante${readyToApplyJobs.length === 1 ? "" : "s"} lista${readyToApplyJobs.length === 1 ? "" : "s"} para probar el flujo real con supervision.`,
                    href: "#automation-hub",
                    cta: "Lanzar una tanda",
                  }
                : {
                    title: "Mantener la app observando",
                    detail: "La base ya esta fuerte. El siguiente salto viene de nuevas vacantes y de como responde la automatizacion en vivo.",
                    href: "#history-section",
                    cta: "Ver historial",
                  };
  const latestOperationalIssue = latestAttentionJob
    ? {
        title:
          latestAttentionApplication?.status === "failed"
            ? "Una postulacion fallo"
            : latestAttentionApplication?.status === "aborted"
              ? "Una postulacion se freno por seguridad"
              : latestAttentionApplication?.status === "review_ready"
                ? "Una postulacion quedo esperando revision"
                : "Hay una vacante que pide mirada humana",
        detail:
          latestAttentionTrace?.message ??
          latestAttentionApplication?.finalNotes ??
          buildReviewReason(latestAttentionJob.scores[0]?.decision, latestAttentionApplication?.status),
        href: "#review-section",
        cta: "Resolver ahora",
      }
    : profile?.automationSettings?.autopilotLastStatus === "failed"
      ? {
          title: "La automatizacion continua detecto un error",
          detail: profile.automationSettings.autopilotLastMessage ?? "Conviene revisar la ultima tanda antes de seguir automatizando.",
          href: "#runs-section",
          cta: "Ver ultima corrida",
        }
      : null;
  const workflowSteps: WorkflowStep[] = [
    {
      label: "Base",
      detail: baseReady ? "lista" : "perfil, filtros y CV",
      href: viewPath("setup"),
      status: baseReady ? "ok" : "attention",
      active: activeView === "setup",
    },
    {
      label: "Fuentes",
      detail: sourcesReady ? `${activeSavedSearches.length} busquedas` : "sin busquedas",
      href: viewPath("jobs") + "#ingestion-section",
      status: sourcesReady ? "ok" : "idle",
      active: activeView === "jobs",
    },
    {
      label: "Revision",
      detail: reviewQueue.length > 0 ? `${reviewQueue.length} pendientes` : "al dia",
      href: viewPath("jobs") + "#review-section",
      status: reviewQueue.length > 0 ? "attention" : jobs.length > 0 ? "ok" : "idle",
      active: activeView === "jobs",
    },
    {
      label: "Envio",
      detail: readyToApplyJobs.length > 0 ? `${readyToApplyJobs.length} listas` : formatAutomationMode(effectiveAutomationConfig.dryRun),
      href: viewPath("automation"),
      status: readyToApplyJobs.length > 0 ? "attention" : automationReady ? "ok" : "idle",
      active: activeView === "automation",
    },
    {
      label: "Historial",
      detail: runs.length > 0 ? `${runs.length} corridas` : "sin corridas",
      href: viewPath("history"),
      status: runs.length > 0 ? "ok" : "idle",
      active: activeView === "history",
    },
  ];
  const nextWorkflowStep = workflowSteps.find((step) => step.status !== "ok") ?? workflowSteps[workflowSteps.length - 1];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-8 px-6 py-10 lg:px-10">
      <section
        id={!dbReady ? "doctor-section" : undefined}
        className={
          compactHeader
            ? "rounded-[1.5rem] border border-white/70 bg-white/85 p-5 shadow-card backdrop-blur"
            : "grid gap-5 rounded-[2rem] border border-white/70 bg-white/80 p-8 shadow-card backdrop-blur lg:grid-cols-[1.45fr_0.75fr]"
        }
      >
        <div className={compactHeader ? "flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between" : "space-y-6"}>
          <div className="space-y-3">
            <h1 className={`${compactHeader ? "text-3xl" : "text-4xl"} max-w-3xl font-semibold tracking-tight text-slate-950`}>
              {dbReady
                ? compactHeader
                  ? workspaceViewTitle
                  : "Panel de postulaciones"
                : "Una app para preparar mejor tus postulaciones y automatizar solo cuando ya este todo claro."}
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-600">
              {dbReady
                ? compactHeader
                  ? workspaceViewCopy
                  : "Inicio simple: mira que conviene hacer ahora, revisa pendientes y entra a cada area sin bajar por una pagina infinita."
                : "Arranca guiado, carga tu base una sola vez y despues usa la app para traer vacantes, revisar los casos importantes y dejar que el resto avance con menos trabajo manual."}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <a
              className="inline-flex items-center justify-center rounded-full bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
              href={headerPrimaryAction.href}
            >
              {headerPrimaryAction.label}
            </a>
            {!compactHeader && canLoadSampleWorkspace ? (
              <form action={loadSampleWorkspace}>
                <FormSubmitButton
                  className="rounded-full border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-slate-400"
                  idleLabel="Cargar ejemplo guiado"
                  pendingLabel="Cargando ejemplo..."
                />
              </form>
            ) : (
              <a
                className="inline-flex items-center justify-center rounded-full border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-slate-400"
                href={headerSecondaryAction.href}
              >
                {headerSecondaryAction.label}
              </a>
            )}
          </div>
        </div>

        {!compactHeader ? (
        <CurrentStatePanel
          title={primaryOperatingHint.title}
          detail={primaryOperatingHint.detail}
          tone={primaryOperatingHint.tone}
          stats={[
            { label: "Base", value: dbReady ? "activa" : "vista previa", tone: dbReady ? "good" : "neutral" },
            { label: "Perfil", value: profile ? "cargado" : "pendiente", tone: profile ? "good" : "warn" },
            {
              label: "Postulacion",
              value: automationReady ? (effectiveAutomationConfig.dryRun ? "modo prueba" : "lista para enviar") : "faltan datos base",
              tone: automationReady ? (effectiveAutomationConfig.dryRun ? "neutral" : "good") : "warn",
            },
            { label: "Revision", value: reviewQueue.length ? `${reviewQueue.length} pendientes` : "al dia", tone: reviewQueue.length ? "warn" : "good" },
          ]}
        />
        ) : null}
      </section>

      {dbReady ? (
        <WorkflowRail
          title={locale === "en" ? "Move through the app from here" : "Muévete por la app desde acá"}
          copy={
            locale === "en"
              ? "This is the main navigation. Use these five blocks to move between home, setup, jobs, automation, and history."
              : "Esta es la navegación principal. Usa estos cinco bloques para moverte entre inicio, configuración, vacantes, automatización e historial."
          }
          steps={workflowSteps}
          nextLabel={`${locale === "en" ? "Next:" : "Siguiente:"} ${nextWorkflowStep.label}`}
        />
      ) : null}

      {uiFeedback ? <UiFeedbackBanner tone={uiFeedback.tone} message={uiFeedback.message} /> : null}

      {isSampleWorkspace && activeView === "dashboard" ? (
        <section className="rounded-[2rem] border border-amber-200 bg-amber-50/85 p-6 shadow-card">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-800">Muestra activa</p>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-950">Estas viendo un workspace de ejemplo</h2>
              <p className="max-w-3xl text-sm leading-6 text-slate-700">
                Lo deje cargado para que entiendas el flujo completo con vacantes, revision, historial y automatizacion. Cuando quieras arrancar con tus datos, puedes borrar esta muestra y empezar de cero.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <a
                className="inline-flex items-center justify-center rounded-full bg-amber-500 px-5 py-3 text-sm font-semibold text-white hover:bg-amber-400"
                href={viewPath("setup")}
              >
                Editar esta base
              </a>
              <form action={removeSampleWorkspace}>
                <FormSubmitButton
                  className="rounded-full border border-amber-300 px-5 py-3 text-sm font-semibold text-amber-900 hover:border-amber-500"
                  idleLabel="Borrar muestra"
                  pendingLabel="Borrando muestra..."
                />
              </form>
            </div>
          </div>
        </section>
      ) : null}

      {!dbReady ? (
      <section className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
        <SectionHeader
          eyebrow="Empezar"
          title="Asi se usa de verdad"
          copy="La app esta pensada para que primero dejes tu base bien cargada y despues operes cada vez con menos friccion."
        />

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {guidePhases.map((phase) => (
            <GuidePhaseCard key={phase.step} {...phase} />
          ))}
        </div>
      </section>
      ) : null}

      {dbReady && activeView === "dashboard" && !automationReady ? (
        <section id="onboarding-section" className="grid gap-6 rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card xl:items-start xl:grid-cols-[1.15fr_0.85fr]">
          <article className="space-y-5">
            <SectionHeader
              eyebrow="Onboarding"
              title="Primeros pasos guiados"
              copy="La idea aca es simple: completar lo minimo necesario para que la app empiece a trabajar por vos sin pedirte saber nada tecnico."
            />

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {onboardingSteps.map((step, index) => (
                <OnboardingCard
                  key={step.id}
                  stepNumber={index + 1}
                  title={step.title}
                  detail={step.detail}
                  href={sectionToViewPath(step.href)}
                  cta={step.cta}
                  done={step.done}
                  blocked={step.blocked}
                />
              ))}
            </div>
          </article>

          <article className="self-start rounded-[1.75rem] bg-slate-950 p-5 text-sm text-slate-200">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-slate-200">
                progreso
              </span>
              <span className="text-sm font-semibold text-white">
                {completedOnboardingSteps}/{onboardingSteps.length}
              </span>
            </div>

            <div className="mt-4 h-2 rounded-full bg-white/10">
              <div
                className="h-2 rounded-full bg-emerald-400 transition-all"
                style={{ width: `${Math.max(8, Math.round((completedOnboardingSteps / onboardingSteps.length) * 100))}%` }}
              />
            </div>

            <p className="mt-4 text-lg font-semibold text-white">{onboardingStatusLabel}</p>
            <p className="mt-2 leading-6 text-slate-300">
              {nextOnboardingStep
                ? nextOnboardingStep.done
                  ? "Todo lo esencial ya esta listo."
                  : nextOnboardingStep.blocked
                    ? "Primero resolve el paso anterior y despues seguimos con este."
                    : nextOnboardingStep.detail
                : "Ya tenes la base completa para pasar a ingestion, scoring y auto-apply sin vueltas raras."}
            </p>

            <div className="mt-5 grid gap-3">
              {nextOnboardingStep ? (
                <a
                  className={`inline-flex items-center justify-center rounded-full px-5 py-3 text-sm font-semibold ${
                    nextOnboardingStep.blocked
                      ? "bg-white/10 text-slate-300"
                      : "bg-emerald-500 text-white hover:bg-emerald-400"
                  }`}
                  href={sectionToViewPath(nextOnboardingStep.href)}
                >
                  {nextOnboardingStep.cta}
                </a>
              ) : (
                <a
                  className="inline-flex items-center justify-center rounded-full bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
                  href={viewPath("jobs")}
                >
                  Empezar a operar
                </a>
              )}
              {canLoadSampleWorkspace ? (
                <form action={loadSampleWorkspace}>
                  <FormSubmitButton
                    className="inline-flex w-full items-center justify-center rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-white hover:border-white/30"
                    idleLabel="Ver una muestra completa"
                    pendingLabel="Cargando muestra..."
                  />
                </form>
              ) : null}
              <a
                className="inline-flex items-center justify-center rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-white hover:border-white/30"
                href={viewPath("dashboard") + "#doctor-section"}
              >
                Ver chequeo operativo
              </a>
            </div>
          </article>
        </section>
      ) : null}

      {showOperationalSummary ? (
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard title="Vacantes" value={String(toplineMetrics.jobs)} copy="vacantes registradas" accent="slate" />
        <MetricCard title="Para Aplicar" value={String(toplineMetrics.apply)} copy="listas para postular" accent="green" />
        <MetricCard title="Para Revisar" value={String(toplineMetrics.review)} copy="necesitan criterio humano" accent="amber" />
        <MetricCard title="Enviadas" value={String(toplineMetrics.submitted)} copy="postulaciones enviadas" accent="green" />
      </section>
      ) : null}

      {showOperationalSummary ? (
        <section className="grid gap-4 md:grid-cols-3">
          <ActionTile
            title="Revisar pendientes"
            value={`${reviewQueue.length}`}
            detail="Casos dudosos, frenados o fallidos antes de enviar."
            href={viewPath("jobs") + "#review-section"}
            tone={reviewQueue.length > 0 ? "warn" : "neutral"}
            ctaLabel={copy.open}
          />
          <ActionTile
            title="Aplicar ahora"
            value={`${readyToApplyJobs.length}`}
            detail="Vacantes con decision APPLY y sin postulacion iniciada."
            href="/?view=jobs&decision=APPLY"
            tone={readyToApplyJobs.length > 0 ? "good" : "neutral"}
            ctaLabel={copy.open}
          />
          <ActionTile
            title="Ver envios"
            value={`${submittedApplications.length}`}
            detail="CV usado, empresa, fecha y estado de cada postulacion enviada."
            href={viewPath("history")}
            tone="neutral"
            ctaLabel={copy.open}
          />
        </section>
      ) : null}

      {canLoadSampleWorkspace ? (
        <section className="rounded-[2rem] border border-emerald-200 bg-emerald-50/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Muestra guiada"
            title="Si primero quieres entenderla, puedes cargar un workspace de ejemplo"
            copy="Te deja un perfil listo, CVs, proyectos, vacantes evaluadas, una cola de revision y algo de historial para recorrer el flujo sin inventar datos."
          />

          <div className="mt-6 flex flex-wrap gap-3">
            <form action={loadSampleWorkspace}>
              <FormSubmitButton
                className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                idleLabel="Cargar ejemplo guiado"
                pendingLabel="Cargando ejemplo..."
              />
            </form>
            <a
              className="inline-flex items-center justify-center rounded-full border border-emerald-200 px-5 py-3 text-sm font-semibold text-emerald-800 hover:border-emerald-500"
              href={viewPath("setup")}
            >
              Prefiero cargar mis datos
            </a>
          </div>
        </section>
      ) : null}

      {viewShortcuts.length > 0 ? (
        <section className="rounded-[1.75rem] border border-white/70 bg-white/85 p-4 shadow-card">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <span className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">{locale === "en" ? "View shortcuts" : "Atajos de esta vista"}</span>
            <div className="flex flex-wrap gap-3">
              {viewShortcuts.map((item) => (
                <a
                  key={item.href}
                  className="inline-flex max-w-full items-center justify-center rounded-full border border-slate-200 px-3 py-2 text-[13px] font-semibold text-slate-700 hover:border-slate-400 sm:px-4 sm:text-sm"
                  href={item.href}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {showOperationalSummary ? (
      <details id="doctor-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${interactiveSectionClass}`}>
        <summary className="cursor-pointer list-none">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Chequeo rapido</p>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-950">Antes de dejarla correr sola</h2>
              <p className="max-w-2xl text-sm leading-6 text-slate-600">
                Lo importante sigue visible, pero el detalle tecnico queda guardado aca para no ensuciar el panel principal.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <DoctorStatusPill label="ok" value={doctorStatusCounts.ok} tone="good" />
              <DoctorStatusPill label="atencion" value={doctorStatusCounts.warn} tone="warn" />
              {doctorStatusCounts.error > 0 ? <DoctorStatusPill label="error" value={doctorStatusCounts.error} tone="error" /> : null}
            </div>
          </div>
        </summary>

        <div className="mt-6 grid gap-3">
          {doctorChecks.map((check) => (
            <DoctorRow key={check.label} label={check.label} status={check.status} detail={check.detail} />
          ))}
        </div>
        {dbReady && staleStartedApplications > 0 ? (
          <div className="mt-6 flex justify-end">
            <form action={recoverStaleApplications}>
              <button className="rounded-full border border-amber-300 bg-amber-100 px-5 py-3 text-sm font-semibold text-amber-900 hover:border-amber-500">
                Recuperar procesos trabados
              </button>
            </form>
          </div>
        ) : null}
      </details>
      ) : null}

      {!dbReady ? (
        <section id="activation-section" className="grid gap-4 xl:items-start md:grid-cols-[1.1fr_0.9fr]">
          <article className="rounded-[2rem] border border-white/70 bg-white/88 p-6 shadow-card">
            <SectionHeader
              eyebrow="Primer uso"
              title="Activa tu espacio real en un paso"
              copy="Esto crea una base local para guardar tus datos reales. No necesitas levantar servicios aparte ni completar configuraciones raras para empezar."
            />

            <div className="mt-6 grid gap-3">
              <FeatureCard
                title="Se guarda todo en local"
                body="La app prepara una base liviana dentro del proyecto para que dejes de depender de una vista previa."
              />
              <FeatureCard
                title="Empiezas con tu propio perfil"
                body="Cuando termine la activacion, esta misma pantalla pasa al modo real para que cargues tus datos, tus CVs y tus reglas."
              />
              <FeatureCard
                title="La automatizacion pesada queda para despues"
                body="Primero ganas un espacio real de trabajo. El navegador para auto-apply se instala solo cuando de verdad lo quieras usar."
              />
            </div>

            <form action={activateRealMode} className="mt-6 flex flex-wrap gap-3">
              <FormSubmitButton
                className="rounded-full bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400"
                idleLabel="Activar modo real"
                pendingLabel="Activando espacio real..."
              />
              <a
                className="inline-flex items-center justify-center rounded-full border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-slate-400"
                href="#demo-preview-section"
              >
                Ver antes como funciona
              </a>
            </form>
          </article>

          <article className="rounded-[2rem] border border-white/70 bg-white/88 p-6 shadow-card">
            <SectionHeader
              eyebrow="Despues de activar"
              title="Lo que haces enseguida"
              copy="La idea es llegar rapido a valor real: primero cargar lo minimo, despues traer vacantes y solo al final habilitar auto-apply."
            />

            <div className="mt-6 grid gap-3">
              <OnboardingCard
                stepNumber={1}
                title="Completar perfil y preferencias"
                detail="Con eso la app ya puede empezar a filtrar roles fuera de rango y guardar tu contexto real."
                href="#profile-section"
                cta="Completar base"
                done={false}
              />
              <OnboardingCard
                stepNumber={2}
                title="Subir al menos un CV"
                detail="Subes tu PDF y marcas uno por defecto para que el scoring y las sugerencias tengan con que trabajar."
                href="#cv-section"
                cta="Cargar CV"
                done={false}
              />
              <OnboardingCard
                stepNumber={3}
                title="Instalar navegador solo si quieres auto-apply"
                detail="Ese paso se hace despues, cuando ya estes conforme con la base y quieras automatizar formularios."
                href="#automation-settings-section"
                cta="Ver automatizacion"
                done={false}
              />
            </div>
          </article>
        </section>
      ) : null}

      {!dbReady ? (
        <section id="demo-preview-section" className="grid gap-4 xl:items-start md:grid-cols-[1.1fr_0.9fr]">
          <article className="rounded-[2rem] border border-white/70 bg-white/88 p-6 shadow-card">
            <SectionHeader
              eyebrow="Vista previa"
              title="Asi se ve cuando ya esta trabajando con vos"
              copy="Esto no reemplaza el modo real: solo te adelanta el tipo de decisiones que la app puede dejarte listas cuando ya tengas tu base cargada."
            />

            <div className="mt-6 grid gap-3">
              {demoJobs.map((job) => (
                <article key={job.title} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <DecisionPill decision={job.decision} />
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">{job.source}</span>
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">{job.status}</span>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold text-slate-950">{job.title}</h3>
                  <p className="text-sm text-slate-600">{job.company}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{job.reason}</p>
                </article>
              ))}
            </div>
          </article>

          <article className="rounded-[2rem] border border-white/70 bg-white/88 p-6 shadow-card">
            <SectionHeader
              eyebrow="Despues"
              title="Que se habilita cuando pases al modo real"
              copy="La idea no es llenar formularios tecnicos sino dejar lista una rutina simple de uso."
            />

            <div className="mt-6 grid gap-3">
              <FeatureCard
                title="Traer vacantes sin pegar links todo el tiempo"
                body="Guardas tus busquedas una sola vez y despues la app vuelve a traer resultados cuando haga falta."
              />
              <FeatureCard
                title="Revisar solo los casos donde conviene mirar"
                body="La cola manual te deja ver rapido las vacantes dudosas sin ahogarte en opciones ni pantallas raras."
              />
              <FeatureCard
                title="Aplicar por lotes cuando ya confies"
                body="Cuando el comportamiento te guste, podes dejar el modo prueba o pasar a postulacion real desde la misma app."
              />
            </div>

            <div className="mt-4 rounded-[1.5rem] border border-emerald-200 bg-emerald-50/80 p-4">
              <p className="text-sm font-semibold text-slate-950">Recorrido recomendado</p>
              <p className="mt-3 text-sm leading-6 text-slate-700">
                Primero activa el modo real. Despues vuelves a esta misma app, cargas tu base y solo al final eliges si quieres instalar el navegador para postular en automatico.
              </p>
            </div>
          </article>
        </section>
      ) : null}

      {dbReady && activeView === "setup" ? (
        <SetupGuide steps={setupSteps} />
      ) : null}

      {dbReady && activeView === "setup" ? (
        <SetupStageRail items={setupStageItems} activeStage={activeSetupStage} locale={locale} />
      ) : null}

      {showSetupCore ? (
      <section className={`grid gap-6 xl:items-start xl:grid-cols-[1.25fr_0.95fr] ${setupSectionClass}`}>
        <article id="profile-section" className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Perfil"
            title="Tu perfil base"
            copy="Aca dejas tu informacion principal para que la app sepa como presentarte y que tipo de rol tiene sentido."
          />

          <form action={saveProfile} className="mt-6 grid gap-4">
            <input type="hidden" name="profileId" defaultValue={profile?.id ?? ""} />
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Nombre">
                <input name="name" defaultValue={profile?.name ?? ""} placeholder="Tony Example" required />
              </Field>
              <Field label="Email">
                <input name="email" defaultValue={profile?.email ?? ""} placeholder="tony@mail.com" type="email" required />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Ubicacion">
                <input name="location" defaultValue={profile?.location ?? ""} placeholder="Buenos Aires, AR" required />
              </Field>
              <Field label="Pais">
                <input name="country" defaultValue={profile?.country ?? ""} placeholder="Argentina" required />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Ingles">
                <select name="englishLevel" defaultValue={profile?.englishLevel ?? "intermediate"}>
                  {englishOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="LinkedIn">
                <input name="linkedinUrl" defaultValue={profile?.linkedinUrl ?? ""} placeholder="https://linkedin.com/in/..." />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="GitHub">
                <input name="githubUrl" defaultValue={profile?.githubUrl ?? ""} placeholder="https://github.com/..." />
              </Field>
              <Field label="Portfolio">
                <input name="portfolioUrl" defaultValue={profile?.portfolioUrl ?? ""} placeholder="https://..." />
              </Field>
            </div>
            <Field label="Resumen">
              <textarea
                name="summary"
                defaultValue={profile?.summary ?? ""}
                placeholder="Python, automatizacion, datos, herramientas internas y resolucion operativa."
                rows={6}
                required
              />
            </Field>
            <div className="flex justify-end">
              <button className="rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800">
                Guardar perfil
              </button>
            </div>
          </form>
        </article>

        <article id="preference-section" className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Preferencias"
            title="Filtros antes de aplicar"
            copy="Esto evita que la app pierda tiempo con roles fuera de rango antes incluso de evaluarlos."
          />

          {!profile ? (
            <EmptyBlock message="Primero guarda el perfil para habilitar preferencias y CVs." />
          ) : (
            <form action={savePreference} className="mt-6 grid gap-4">
              <input type="hidden" name="profileId" value={profile.id} />
              <input type="hidden" name="preferenceId" value={preference?.id ?? ""} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Toggle label="Solo remoto" name="remoteOnly" defaultChecked={preference?.remoteOnly ?? true} />
                <Toggle label="Permitir hibrido" name="allowHybrid" defaultChecked={preference?.allowHybrid ?? false} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Seniority maxima">
                  <select name="maxSeniority" defaultValue={preference?.maxSeniority ?? "semi-senior bajo"}>
                    {seniorityOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Piso salarial USD">
                  <input
                    name="minSalaryUsd"
                    defaultValue={preference?.minSalaryUsd ?? ""}
                    inputMode="numeric"
                    placeholder="1200"
                    type="number"
                  />
                </Field>
              </div>
              <Field label="Roles preferidos">
                <input
                  name="preferredRoles"
                  defaultValue={formatJsonList(preference?.preferredRolesJson)}
                  placeholder="automation engineer, data analyst, internal tools"
                  required
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Empresas objetivo">
                  <input
                    name="preferredCompanies"
                    defaultValue={formatJsonList(preference?.preferredCompaniesJson)}
                    placeholder="Deel, Zapier, Mercado Libre"
                  />
                </Field>
                <Field label="Empresas bloqueadas">
                  <input
                    name="blockedCompanies"
                    defaultValue={formatJsonList(preference?.blockedCompaniesJson)}
                    placeholder="empresa a evitar, consultora x"
                  />
                </Field>
              </div>
              <Field label="Palabras a bloquear">
                <input
                  name="blockedKeywords"
                  defaultValue={formatJsonList(preference?.blockedKeywordsJson)}
                  placeholder="senior, staff, architect"
                  required
                />
              </Field>
              <Field label="Palabras a priorizar">
                <input
                  name="preferredKeywords"
                  defaultValue={formatJsonList(preference?.preferredKeywordsJson)}
                  placeholder="python, automation, sql, operations"
                  required
                />
              </Field>
              <Field label="Paises bloqueados">
                <input
                  name="blockedCountries"
                  defaultValue={formatJsonList(preference?.blockedCountriesJson)}
                  placeholder="United States"
                  required
                />
              </Field>
              <Field label="Notas operativas">
                <textarea
                  name="notes"
                  defaultValue={preference?.notes ?? ""}
                  placeholder="Evitar procesos largos, live coding o ingles excluyente alto."
                  rows={4}
                />
              </Field>
              <div className="flex justify-end">
                <button className="rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-slate-950">
                  Guardar preferencias
                </button>
              </div>
            </form>
          )}
        </article>
      </section>
      ) : null}

      {showSetupCv ? (
      <section id="cv-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${setupSectionClass}`}>
        <SectionHeader
          eyebrow="CVs"
          title="Tus CVs cargados"
          copy="Cada variante queda ordenada por idioma y enfoque para elegir mejor con que postular en cada vacante."
        />

        {!profile ? (
          <EmptyBlock message="Primero guarda el perfil para poder cargar tus CVs." />
        ) : (
          <div className="mt-6 grid gap-6">
            <details className="rounded-[1.5rem] border border-slate-200 bg-slate-50/80 p-5" open={profile.cvVariants.length === 0}>
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                Agregar otro CV
              </summary>
              <form action={addCvVariant} className="mt-4 grid gap-4">
                <input type="hidden" name="profileId" value={profile.id} />
                <Field label="Etiqueta">
                  <input name="label" placeholder="automatizacion en" required />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Idioma">
                    <select name="language" defaultValue="en">
                      <option value="en">en</option>
                      <option value="es">es</option>
                    </select>
                  </Field>
                  <Field label="Enfoque">
                    <select name="track" defaultValue="automation">
                      <option value="automation">automatizacion</option>
                      <option value="data">datos</option>
                    </select>
                  </Field>
                </div>
                <Field label="Subir PDF">
                  <input name="cvFile" accept="application/pdf,.pdf" type="file" />
                </Field>
                <Field label="Ruta manual opcional">
                  <input name="filePath" placeholder="public/cvs/automatizacion-en.pdf" />
                </Field>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
                  <input className="h-4 w-4" type="checkbox" name="isDefault" />
                  Marcar como CV por defecto
                </label>
                <p className="text-sm leading-6 text-slate-500">
                  Lo normal es subir el PDF aca. La ruta manual queda solo como opcion de respaldo si ya tenes el archivo en disco.
                </p>
                <FormSubmitButton
                  className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                  idleLabel="Agregar variante"
                  pendingLabel="Guardando CV..."
                />
              </form>
            </details>

            <div className="grid gap-6 xl:items-start xl:grid-cols-[0.78fr_1.22fr]">
              <article className="rounded-[1.5rem] border border-emerald-200 bg-emerald-50/80 p-5">
                <p className="text-sm font-semibold text-slate-950">Biblioteca de CVs</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  Tener varios CVs suma, no ensucia. La clave es dejarlos ordenados por enfoque e idioma para que la app elija mejor segun la vacante.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <AutomationLine label="Variantes guardadas" value={`${cvVariants.length}`} tone={cvVariants.length > 0 ? "good" : "warn"} />
                  <AutomationLine
                    label="CV por defecto"
                    value={defaultCvVariant ? defaultCvVariant.label : "todavia sin CV por defecto"}
                    tone={defaultCvVariant ? "good" : "warn"}
                  />
                  <AutomationLine
                    label="Enfoques cubiertos"
                    value={cvTrackSummary.length > 0 ? cvTrackSummary.join(" + ") : "ninguno todavia"}
                    tone={cvTrackSummary.length > 0 ? "good" : "neutral"}
                  />
                  <AutomationLine
                    label="Idiomas cargados"
                    value={cvLanguageSummary.length > 0 ? cvLanguageSummary.join(" + ") : "ninguno todavia"}
                    tone={cvLanguageSummary.length > 0 ? "good" : "neutral"}
                  />
                </div>
                <div className="mt-4 rounded-[1.2rem] border border-emerald-200 bg-white/80 p-4 text-sm leading-6 text-slate-600">
                  Tus PDFs quedan guardados localmente en esta PC. Aunque cierres la app, siguen disponibles para futuras postulaciones.
                </div>
              </article>

              <div className="grid gap-4">
                {profile.cvVariants.length === 0 ? (
                  <EmptyBlock message="Todavia no hay variantes de CV. Carga al menos una opcion para automatizacion o datos." />
                ) : (
                  profile.cvVariants.map((variant) => (
                    <article
                      key={variant.id}
                      className="flex flex-col gap-4 rounded-[1.5rem] border border-slate-200 bg-white p-5 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                            {variant.label}
                          </span>
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                            {variant.track}
                          </span>
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                            {variant.language}
                          </span>
                          {variant.isDefault ? (
                            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                              CV por defecto
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm text-slate-600">{variant.filePath}</p>
                        {variant.filePath.startsWith("public/") ? (
                          <a
                            className="text-sm font-medium text-emerald-700 hover:underline"
                            href={`/${variant.filePath.replace(/^public\//, "")}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Abrir PDF
                          </a>
                        ) : null}
                      </div>
                      <form action={deleteCvVariant}>
                        <input type="hidden" name="variantId" value={variant.id} />
                        <button className="rounded-full border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400">
                          Eliminar
                        </button>
                      </form>
                    </article>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </section>
      ) : null}

      {showSetupEvidence ? (
      <section id="projects-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${setupSectionClass}`}>
        <SectionHeader
          eyebrow="Proyectos"
          title="Experiencia que te respalda"
          copy="Tus proyectos mas claros quedan guardados aca para sostener decisiones, presentaciones y respuestas abiertas con evidencia real."
        />

        {!profile ? (
          <EmptyBlock message="Primero guarda el perfil para poder registrar proyectos." />
        ) : (
          <div className="mt-6 grid gap-6 xl:items-start xl:grid-cols-[0.9fr_1.1fr]">
            <details className="rounded-[1.5rem] border border-slate-200 bg-slate-50/80 p-5" open={profile.projects.length === 0}>
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                Agregar proyecto
              </summary>
              <form action={addProject} className="mt-4 grid gap-4">
                <input type="hidden" name="profileId" value={profile.id} />
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Nombre">
                    <input name="name" placeholder="Bot interno de operaciones" required />
                  </Field>
                  <Field label="Categoria">
                    <input name="category" placeholder="automatizacion, datos, tooling" required />
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Stack">
                    <input name="stack" placeholder="Python, Playwright, SQL" required />
                  </Field>
                  <Field label="Prioridad">
                    <input name="priority" type="number" min="0" max="10" defaultValue="5" required />
                  </Field>
                </div>
                <Field label="Resumen">
                  <textarea
                    name="summary"
                    rows={5}
                    placeholder="Que resolvio, como automatizo trabajo real y que evidencia concreta deja."
                    required
                  />
                </Field>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Resultado o evidencia">
                    <input name="evidence" placeholder="redujo tiempo manual, dashboard usado, etc." />
                  </Field>
                  <Field label="Link">
                    <input name="url" type="url" placeholder="https://github.com/... o resumen corto" />
                  </Field>
                </div>
                <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                  Agregar proyecto
                </button>
              </form>
            </details>

            <div className="grid gap-4">
              {profile.projects.length === 0 ? (
                <EmptyBlock message="Todavia no cargaste proyectos. Agrega 2 o 3 bien concretos para darle sustancia al perfil." />
              ) : (
                profile.projects.map((project) => (
                  <article key={project.id} className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                        {project.name}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {project.category}
                      </span>
                      <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                        prioridad {project.priority}
                      </span>
                    </div>
                    <p className="mt-3 text-sm font-medium text-slate-900">{project.stack}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{project.summary}</p>
                    {project.evidence ? <p className="mt-2 text-sm text-slate-500">Evidencia: {project.evidence}</p> : null}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      {project.url ? (
                        <a className="text-sm font-medium text-emerald-700 hover:underline" href={project.url} target="_blank" rel="noreferrer">
                          Ver proyecto
                        </a>
                      ) : (
                        <span className="text-sm text-slate-400">Sin URL</span>
                      )}
                      <form action={deleteProject}>
                        <input type="hidden" name="projectId" value={project.id} />
                        <button className="rounded-full border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400">
                          Eliminar
                        </button>
                      </form>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        )}
      </section>
      ) : null}

      {showSetupEvidence ? (
      <section id="answer-bank-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${setupSectionClass}`}>
        <SectionHeader
          eyebrow="Respuestas"
          title="Respuestas reutilizables"
          copy="Aca guardas respuestas base para no escribir lo mismo cada vez que aparece una pregunta repetida."
        />

        {!profile ? (
          <EmptyBlock message="Primero guarda el perfil para poder cargar respuestas reutilizables." />
        ) : (
          <div className="mt-6 grid gap-6 xl:items-start xl:grid-cols-[0.9fr_1.1fr]">
            <details className="rounded-[1.5rem] border border-slate-200 bg-slate-50/80 p-5" open={profile.answerTemplates.length === 0}>
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                Guardar respuesta reutilizable
              </summary>
              <form action={upsertAnswerTemplate} className="mt-4 grid gap-4">
                <input type="hidden" name="profileId" value={profile.id} />
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Tipo de respuesta">
                    <select name="key" defaultValue="salary">
                      {answerTemplateKeys.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Nombre">
                    <input name="label" placeholder="Salario esperado" required />
                  </Field>
                </div>
                <Field label="Respuesta">
                  <textarea
                    name="value"
                    rows={4}
                    placeholder="Respuesta conservadora, reusable y coherente con el perfil real."
                    required
                  />
                </Field>
                <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                  Guardar respuesta
                </button>

                <details className="rounded-[1.25rem] border border-slate-200 bg-white/80 p-4">
                  <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                    Ver tipos disponibles
                  </summary>
                  <div className="mt-3 grid gap-2 text-sm leading-6 text-slate-600">
                    {answerTemplateKeys.map((key) => (
                      <p key={key}>
                        <span className="font-medium text-slate-900">{key}</span>: {answerTemplateMeta[key].hint}
                      </p>
                    ))}
                  </div>
                </details>
              </form>
            </details>

            <div className="grid gap-4">
              {profile.answerTemplates.length === 0 ? (
                <EmptyBlock message="Todavia no hay respuestas guardadas. Carga las que quieras reutilizar cuando aparezcan preguntas repetidas." />
              ) : (
                profile.answerTemplates.map((template) => (
                  <article key={template.id} className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                        {template.label}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {template.key}
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-6 text-slate-600">{template.value}</p>
                    <div className="mt-4 flex justify-end">
                      <form action={deleteAnswerTemplate}>
                        <input type="hidden" name="templateId" value={template.id} />
                        <button className="rounded-full border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400">
                          Eliminar
                        </button>
                      </form>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        )}
      </section>
      ) : null}

      <section id="automation-settings-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${automationSectionClass}`}>
        <SectionHeader
          eyebrow="Automatizacion"
          title="Configuracion privada"
          copy="Aca dejas credenciales, respuestas comunes y el modo de trabajo para usar la app sin vueltas raras."
        />

        {profile ? (
          <div id="automation-hub" className="mt-6 rounded-[1.5rem] border border-slate-200 bg-slate-50/75 p-4 dark:border-emerald-700/35 dark:bg-slate-900/88">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-950">Tanda de postulacion</p>
                <p className="mt-1 text-sm leading-6 text-slate-700">
                  Importa busquedas activas, puntua vacantes y aplica solo si el modo y los filtros lo permiten.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <form action={previewOperationCycle}>
                  <FormSubmitButton
                    className="rounded-full border border-emerald-300 px-5 py-3 text-sm font-semibold text-emerald-900 hover:border-emerald-500 dark:border-emerald-500/40 dark:text-emerald-100"
                    idleLabel="Ver proxima tanda"
                    pendingLabel="Analizando proxima tanda..."
                  />
                </form>
                <form action={triggerOperationCycle}>
                  <FormSubmitButton
                    className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                    idleLabel="Correr tanda completa"
                    pendingLabel="Corriendo tanda..."
                  />
                </form>
              </div>
            </div>
          </div>
        ) : null}

        {!profile ? (
          <EmptyBlock message="Primero guarda el perfil para habilitar la configuracion de automatizacion." />
        ) : (
          <div className="mt-6 grid gap-6 xl:items-start xl:grid-cols-[1fr_0.9fr]">
            <form action={saveAutomationSettings} className="grid gap-4 rounded-[1.5rem] border border-slate-200 bg-slate-50/80 p-5">
              <input type="hidden" name="profileId" value={profile.id} />

              <div
                className={`rounded-[1.25rem] border bg-white/85 p-4 text-sm leading-6 text-slate-700 dark:bg-slate-900/88 dark:text-slate-200 ${
                  effectiveAutomationConfig.dryRun ? "border-amber-200 dark:border-amber-500/35" : "border-emerald-200 dark:border-emerald-500/35"
                }`}
              >
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                    effectiveAutomationConfig.dryRun
                      ? "bg-amber-100 text-amber-900 dark:border dark:border-amber-500/35 dark:bg-amber-950/55 dark:text-amber-100"
                      : "bg-emerald-100 text-emerald-900 dark:border dark:border-emerald-500/35 dark:bg-emerald-950/55 dark:text-emerald-100"
                  }`}
                >
                  {effectiveAutomationConfig.dryRun ? "Modo prueba activo" : "Envio real activo"}
                </span>
                <p className="mt-3">
                  {effectiveAutomationConfig.dryRun
                    ? "La app puede buscar, puntuar y ensayar el flujo sin mandar la postulacion final."
                    : "La automatizacion ya puede enviar postulaciones reales cuando encuentre una vacante apta y el portal no frene el flujo."}
                </p>
              </div>

              <div className="rounded-[1.25rem] border border-emerald-200 bg-white/85 p-4 text-sm leading-6 text-slate-700 dark:border-emerald-500/30 dark:bg-slate-900/88 dark:text-slate-200">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-700 dark:text-emerald-300">Base recomendada</p>
                <p className="mt-2">Empieza por lo minimo: define el modo de envio, guarda email y clave de LinkedIn, telefono y salario esperado. El resto lo puedes completar despues.</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Toggle label="Modo prueba (no envia)" name="dryRun" defaultChecked={profile.automationSettings?.dryRun ?? effectiveAutomationConfig.dryRun} />
                <Toggle label="Abrir navegador en segundo plano" name="headless" defaultChecked={profile.automationSettings?.headless ?? effectiveAutomationConfig.headless} />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Toggle label="Automatizacion continua activa" name="autopilotEnabled" defaultChecked={profile.automationSettings?.autopilotEnabled ?? false} />
                <Toggle
                  label="Aplicar automaticamente cuando haya match"
                  name="autopilotExecuteApply"
                  defaultChecked={profile.automationSettings?.autopilotExecuteApply ?? false}
                />
              </div>

              <div className="grid gap-3">
                <Toggle
                  label="Entiendo que envio real manda la postulacion final"
                  name="realApplyAcknowledged"
                  defaultChecked={realApplyAcknowledged}
                />
              </div>

              <Field label="Cada cuantos minutos revisar">
                <input
                  name="autopilotIntervalMinutes"
                  defaultValue={profile.automationSettings?.autopilotIntervalMinutes ?? 15}
                  inputMode="numeric"
                  min="1"
                  max="240"
                  type="number"
                />
              </Field>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Maximo de envios reales por hora (opcional)">
                  <input
                    name="autopilotHourlyLimit"
                    defaultValue={profile.automationSettings?.autopilotHourlyLimit ?? ""}
                    inputMode="numeric"
                    min="1"
                    max="60"
                    placeholder="ej. 3"
                    type="number"
                  />
                </Field>
                <Field label="Maximo de envios reales por dia (opcional)">
                  <input
                    name="autopilotDailyLimit"
                    defaultValue={profile.automationSettings?.autopilotDailyLimit ?? ""}
                    inputMode="numeric"
                    min="1"
                    max="200"
                    placeholder="ej. 20"
                    type="number"
                  />
                </Field>
              </div>

              <div className="rounded-[1.25rem] border border-slate-200 bg-white/80 p-4 text-sm leading-6 text-slate-600">
                Si completas estos cupos, la automatizacion continua respeta ese ritmo sola. Por ejemplo: 20 por dia, o 3 por hora y 20 por dia.
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Email de LinkedIn">
                  <input
                    name="linkedInEmail"
                    defaultValue={profile.automationSettings?.linkedInEmail ?? effectiveAutomationConfig.linkedInEmail}
                    placeholder="tu-mail@ejemplo.com"
                    type="email"
                  />
                </Field>
                <Field label="Clave de LinkedIn">
                  <div className="grid gap-3">
                    <input
                      name="linkedInPassword"
                      placeholder={profile.automationSettings?.linkedInPassword ? "Guardada de forma local y cifrada. Deja vacio para conservarla." : "Solo si vas a usar LinkedIn"}
                      type="password"
                    />
                    <label className="flex items-center gap-3 rounded-[1rem] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
                      <input className="h-4 w-4" name="clearLinkedInPassword" type="checkbox" />
                      Borrar la clave guardada
                    </label>
                  </div>
                </Field>
              </div>

              <div className="rounded-[1.25rem] border border-slate-200 bg-white/80 p-4 text-sm leading-6 text-slate-600">
                La clave de LinkedIn se guarda cifrada en esta maquina. El email queda visible para que puedas revisarlo y editarlo facil, pero la clave no vuelve a mostrarse en pantalla.
              </div>

              <div className="rounded-[1.25rem] border border-slate-200 bg-white/80 p-4 text-sm leading-6 text-slate-600">
                Tus datos, CVs, respuestas y busquedas quedan guardados localmente en esta PC.
                {lastWorkspaceSaveAt ? ` Ultimo guardado detectado: ${formatDateTime(lastWorkspaceSaveAt)}.` : ""}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Telefono">
                  <input name="phoneNumber" defaultValue={profile.automationSettings?.phoneNumber ?? effectiveAutomationConfig.phoneNumber} placeholder="+54 ..." />
                </Field>
                <Field label="Salario esperado">
                  <input
                    name="expectedSalary"
                    defaultValue={profile.automationSettings?.expectedSalary ?? effectiveAutomationConfig.expectedSalary}
                    placeholder="USD 1200 - 1800"
                  />
                </Field>
              </div>

              <details className="rounded-[1.25rem] border border-slate-200 bg-white/80 p-4">
                <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                  Ver opciones avanzadas
                </summary>
                <div className="mt-4 grid gap-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Permiso de trabajo">
                      <input
                        name="workAuthorization"
                        defaultValue={profile.automationSettings?.workAuthorization ?? effectiveAutomationConfig.workAuthorization}
                        placeholder="Autorizado / No necesito sponsorship"
                      />
                    </Field>
                    <Field label="Disponibilidad / preaviso">
                      <input
                        name="noticePeriod"
                        defaultValue={profile.automationSettings?.noticePeriod ?? effectiveAutomationConfig.noticePeriod}
                        placeholder="Inmediata / 2 semanas / Flexible"
                      />
                    </Field>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Titulo de LinkedIn">
                      <input
                        name="linkedInHeadline"
                        defaultValue={profile.automationSettings?.linkedInHeadline ?? effectiveAutomationConfig.linkedInHeadline}
                        placeholder="Automation y operaciones con datos"
                      />
                    </Field>
                    <Field label="Reubicacion">
                      <input
                        name="willingToRelocate"
                        defaultValue={profile.automationSettings?.willingToRelocate ?? effectiveAutomationConfig.willingToRelocate}
                        placeholder="Si / No / Depende"
                      />
                    </Field>
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="Anos Python">
                      <input name="yearsPython" defaultValue={profile.automationSettings?.yearsPython ?? effectiveAutomationConfig.yearsPython} placeholder="2" />
                    </Field>
                    <Field label="Anos SQL">
                      <input name="yearsSql" defaultValue={profile.automationSettings?.yearsSql ?? effectiveAutomationConfig.yearsSql} placeholder="2" />
                    </Field>
                    <Field label="Anos Excel">
                      <input name="yearsExcel" defaultValue={profile.automationSettings?.yearsExcel ?? effectiveAutomationConfig.yearsExcel} placeholder="3" />
                    </Field>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Trabajo contractor">
                      <input
                        name="contractorPreference"
                        defaultValue={profile.automationSettings?.contractorPreference ?? effectiveAutomationConfig.contractorPreference}
                        placeholder="Si / No / Depende"
                      />
                    </Field>
                    <Field label="Necesita sponsorship">
                      <input
                        name="sponsorshipNeeded"
                        defaultValue={profile.automationSettings?.sponsorshipNeeded ?? effectiveAutomationConfig.sponsorshipNeeded}
                        placeholder="No / Si / Depende"
                      />
                    </Field>
                  </div>

                  <Field label="Presentacion base">
                    <textarea
                      name="coverLetter"
                      rows={5}
                      defaultValue={profile.automationSettings?.coverLetter ?? effectiveAutomationConfig.coverLetter}
                      placeholder="Texto base para formularios que piden una presentacion corta."
                    />
                  </Field>
                </div>
              </details>

              <div className="flex justify-end">
                <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                  Guardar configuracion
                </button>
              </div>
            </form>

            <div className="grid gap-4">
              <article className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-950">Persistencia y respaldo</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Todo lo que cargas queda guardado localmente. Si quieres una copia manual del workspace para tener respaldo, puedes descargarla ahora mismo.
                </p>
                <div className="mt-4 grid gap-3">
                  <AutomationLine label="Guardado local" value="activo en esta PC" tone="good" />
                  <AutomationLine
                    label="Ultimo guardado"
                    value={lastWorkspaceSaveAt ? formatDateTime(lastWorkspaceSaveAt) : "todavia sin cambios guardados"}
                    tone={lastWorkspaceSaveAt ? "good" : "neutral"}
                  />
                </div>
                <a
                  className="mt-4 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950"
                  href="/api/workspace-export"
                >
                  Descargar respaldo JSON
                </a>
              </article>

              <article className="rounded-[1.5rem] border border-emerald-200 bg-white/90 p-5 dark:border-emerald-500/30 dark:bg-slate-900/88">
                <p className="text-sm font-semibold text-slate-950">Confianza antes de enviar</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  Esta lectura te dice si la app esta realmente lista para postular por vos o si todavia conviene seguir en modo controlado.
                </p>
                <div className="mt-4 grid gap-3">
                  {automationTrustItems.map((item) => (
                    <AutomationLine key={item.label} label={item.label} value={item.value} tone={item.tone} />
                  ))}
                </div>
              </article>

              <article className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-950">Que haria ahora</p>
                <p className="mt-3 text-base font-semibold text-slate-950">{automationNextStep.title}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{automationNextStep.detail}</p>
                <a
                  className="mt-4 inline-flex rounded-full bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  href={sectionToViewPath(automationNextStep.href)}
                >
                  {automationNextStep.cta}
                </a>
              </article>

              {latestOperationalIssue ? (
                <article className="rounded-[1.5rem] border border-amber-200 bg-white/90 p-5 dark:border-amber-500/30 dark:bg-slate-900/88">
                  <p className="text-sm font-semibold text-slate-950">Ultimo freno detectado</p>
                  <p className="mt-3 text-base font-semibold text-slate-950">{latestOperationalIssue.title}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{latestOperationalIssue.detail}</p>
                  <a
                    className="mt-4 inline-flex rounded-full border border-amber-300 px-4 py-2 text-sm font-semibold text-amber-900 hover:border-amber-500"
                    href={sectionToViewPath(latestOperationalIssue.href)}
                  >
                    {latestOperationalIssue.cta}
                  </a>
                </article>
              ) : null}

              {staleStartedApplications > 0 ? (
                <article className="rounded-[1.5rem] border border-amber-200 bg-white/90 p-5 dark:border-amber-500/30 dark:bg-slate-900/88">
                  <p className="text-sm font-semibold text-slate-950">Procesos trabados detectados</p>
                  <p className="mt-3 text-base font-semibold text-slate-950">
                    Hay {staleStartedApplications} postulacion{staleStartedApplications === 1 ? "" : "es"} que {staleStartedApplications === 1 ? "quedo" : "quedaron"} colgada{staleStartedApplications === 1 ? "" : "s"}.
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    Si una postulacion quedo demasiado tiempo en curso, puedes recuperarla aca para que vuelva a aparecer como caso a revisar y no quede perdida.
                  </p>
                  <form action={recoverStaleApplications} className="mt-4">
                    <button className="rounded-full border border-amber-300 px-4 py-2 text-sm font-semibold text-amber-900 hover:border-amber-500">
                      Recuperar ahora
                    </button>
                  </form>
                </article>
              ) : null}

              <article className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-950">Estado efectivo</p>
                <div className="mt-4 grid gap-3">
                  <AutomationLine
                    label="Modo"
                    value={formatAutomationMode(effectiveAutomationConfig.dryRun)}
                    tone={effectiveAutomationConfig.dryRun ? "warn" : "good"}
                  />
                  <AutomationLine
                    label="LinkedIn"
                    value={linkedInState(effectiveAutomationConfig)}
                    tone={linkedInTone(effectiveAutomationConfig)}
                  />
                  <AutomationLine
                    label="Confirmacion de envio real"
                    value={realApplyAcknowledged ? "confirmada" : effectiveAutomationConfig.dryRun ? "no hace falta en modo prueba" : "pendiente"}
                    tone={realApplyAcknowledged ? "good" : effectiveAutomationConfig.dryRun ? "neutral" : "warn"}
                  />
                  <AutomationLine label="Get on Board" value="listo" tone="good" />
                  <AutomationLine label="Telefono" value={effectiveAutomationConfig.phoneNumber ? "cargado" : "vacio"} tone={effectiveAutomationConfig.phoneNumber ? "good" : "warn"} />
                  <AutomationLine label="Presentacion base" value={effectiveAutomationConfig.coverLetter ? "cargada" : "vacia"} tone={effectiveAutomationConfig.coverLetter ? "good" : "neutral"} />
                  <AutomationLine
                    label="Navegador para auto-apply"
                    value={playwrightReady ? "listo" : "pendiente"}
                    tone={playwrightReady ? "good" : browserSetupRecommended ? "warn" : "neutral"}
                  />
                </div>
              </article>

              <article className="rounded-[1.5rem] border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-950">Checklist de envio real</p>
                <div className="mt-4 grid gap-3 text-sm leading-6 text-slate-600">
                  <p>1. Si quieres validar con mas prudencia, primero corre una tanda controlada y revisa scoring, CV sugerido y respuestas.</p>
                  <p>2. Guarda telefono, salario y disponibilidad para evitar pausas por preguntas obvias.</p>
                  <p>3. Mantiene visible la confirmacion de envio real para no olvidar que la postulacion final ya puede salir.</p>
                  <p>4. Cuando el flujo te guste, deja la automatizacion continua trabajando con vacantes nuevas y revisa Historial para confirmar resultados.</p>
                </div>
              </article>

              {!playwrightReady ? (
                <article className="rounded-[1.5rem] border border-emerald-200 bg-white/90 p-5 dark:border-emerald-500/30 dark:bg-slate-900/88">
                  <p className="text-sm font-semibold text-slate-950">Habilitar postulacion automatica</p>
                  <p className="mt-3 text-sm leading-6 text-slate-700">
                    Este paso es opcional hasta que quieras que la app complete formularios sola. Primero puedes usar el modo real, revisar vacantes y ajustar tu base.
                  </p>
                  <form action={enableAutomationBrowser} className="mt-4">
                    <FormSubmitButton
                      className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                      idleLabel="Instalar navegador ahora"
                      pendingLabel="Instalando navegador..."
                    />
                  </form>
                </article>
              ) : null}

              <article className="rounded-[1.5rem] border border-amber-200 bg-white/90 p-5 dark:border-amber-500/30 dark:bg-slate-900/88">
                <p className="text-sm font-semibold text-slate-950">Si algo falla, que deberias ver</p>
                <div className="mt-3 grid gap-2 text-sm leading-6 text-slate-700">
                  <p>1. La vacante cambia a revision o fallida en vez de quedar colgada.</p>
                  <p>2. El ultimo paso queda guardado con mensaje y, cuando aplica, con captura del portal.</p>
                  <p>3. Desde Historial puedes abrir corridas, revisar trazas y decidir si reintentar o descartar.</p>
                  <p>4. Si activas la automatizacion continua, deja esta pestana abierta para que la app corra tandas sola.</p>
                </div>
              </article>
            </div>
          </div>
        )}
      </section>

      {dbReady && activeView === "jobs" ? (
        <SetupStageRail
          items={jobsStageItems}
          activeStage={activeJobsStage}
          eyebrow={copy.jobsRail.eyebrow}
          copy={copy.jobsRail.copy}
          locale={locale}
        />
      ) : null}

      <section className={`grid gap-6 ${jobsSectionClass} ${showJobsIntake ? "" : "hidden"}`}>
        <article id="jobs-section" className="surface-soft order-2 max-w-4xl self-start rounded-[2rem] border border-white/70 p-5 shadow-card">
          <SectionHeader
            eyebrow={copy.manualImport.eyebrow}
            title={copy.manualImport.title}
            copy={copy.manualImport.copy}
          />

          {!profile ? (
            <EmptyBlock message={copy.manualImport.empty} />
          ) : (
            <details className="mt-5 rounded-[1.5rem] border border-slate-200 bg-white/70 p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                {copy.manualImport.summary}
              </summary>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{copy.manualImport.secondary}</p>
              <form action={createJob} className="mt-4 grid gap-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={copy.fields.source}>
                    <input name="sourceName" defaultValue="LinkedIn" placeholder="LinkedIn" required />
                  </Field>
                  <Field label={copy.manualImport.jobId}>
                    <input name="sourceJobId" placeholder="li-123456" required />
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={copy.fields.title}>
                    <input name="title" placeholder={copy.manualImport.titlePlaceholder} required />
                  </Field>
                  <Field label={copy.fields.company}>
                    <input name="company" placeholder="Acme Corp" required />
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={copy.fields.location}>
                    <input name="location" placeholder={copy.manualImport.locationPlaceholder} />
                  </Field>
                  <Field label="URL">
                    <input name="url" placeholder="https://..." type="url" required />
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label={copy.manualImport.mode}>
                    <select name="workMode" defaultValue="remote">
                      <option value="remote">{copy.manualImport.remote}</option>
                      <option value="hybrid">{copy.manualImport.hybrid}</option>
                      <option value="on-site">{copy.manualImport.onsite}</option>
                      <option value="unknown">{copy.manualImport.unknown}</option>
                    </select>
                  </Field>
                  <Field label={copy.manualImport.seniority}>
                    <select name="seniority" defaultValue="junior">
                      <option value="junior">{copy.manualImport.junior}</option>
                      <option value="semi-senior bajo">{copy.manualImport.semiLow}</option>
                      <option value="semi-senior">{copy.manualImport.semi}</option>
                      <option value="senior">{copy.manualImport.seniorLabel}</option>
                      <option value="unknown">{copy.manualImport.unknown}</option>
                    </select>
                  </Field>
                  <Field label={copy.manualImport.applyType}>
                    <select name="applyType" defaultValue="easy_apply">
                      <option value="easy_apply">{copy.manualImport.direct}</option>
                      <option value="external_short">{copy.manualImport.externalShort}</option>
                      <option value="external_long">{copy.manualImport.externalLong}</option>
                      <option value="unknown">{copy.manualImport.unknown}</option>
                    </select>
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={copy.manualImport.employmentType}>
                    <input name="employmentType" placeholder={copy.manualImport.employmentPlaceholder} />
                  </Field>
                  <Field label={copy.manualImport.salary}>
                    <input name="salaryText" placeholder={copy.manualImport.salaryPlaceholder} />
                  </Field>
                </div>
                <Field label={copy.manualImport.languageRequirement}>
                  <input name="languageRequirement" placeholder={copy.manualImport.languagePlaceholder} />
                </Field>
                <Field label={copy.manualImport.description}>
                  <textarea
                    name="description"
                    rows={6}
                    placeholder="Python, SQL, automatizacion, reportes, operaciones, remoto, postulación directa..."
                    required
                  />
                </Field>
                <div className="flex justify-end">
                  <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                    {copy.manualImport.evaluate}
                  </button>
                </div>
              </form>
            </details>
          )}
        </article>

        <article id="ingestion-section" className="order-1 self-start rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow={copy.ingestion.eyebrow}
            title={copy.ingestion.title}
            copy={copy.ingestion.copy}
          />

          <div className="surface-positive mt-6 rounded-[1.5rem] border border-emerald-200 p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-sm font-semibold text-emerald-950">{copy.ingestion.recommendedTitle}</p>
                <p className="mt-1 text-sm leading-6 text-emerald-900/80">
                  {copy.ingestion.recommendedCopy}
                </p>
              </div>
              <form action={generateRecommendedSearches}>
                <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                  {copy.ingestion.recommendedCta}
                </button>
              </form>
            </div>
          </div>

          <form action={ingestJobs} className="mt-6 grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={copy.fields.source}>
                <select name="sourceName" defaultValue="LinkedIn">
                  <option value="LinkedIn">LinkedIn</option>
                  <option value="Get on Board">Get on Board</option>
                </select>
              </Field>
              <Field label={copy.ingestion.limit}>
                <input name="limit" type="number" min="1" max="25" defaultValue="8" />
              </Field>
            </div>
            <Field label={copy.ingestion.searchUrl}>
              <input
                name="searchUrl"
                placeholder="https://www.linkedin.com/jobs/search/?keywords=python%20automation&f_WT=2"
                type="url"
                required
              />
            </Field>
            <div className="flex justify-end">
              <button className="rounded-full bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-500">
                {copy.ingestion.importCta}
              </button>
            </div>
          </form>

          <SectionHeader
            eyebrow={copy.savedSearches.eyebrow}
            title={copy.savedSearches.title}
            copy={copy.savedSearches.copy}
          />

          <details className="mt-4 rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4" open={savedSearches.length === 0}>
            <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
              {copy.savedSearches.summary}
            </summary>
            <form action={saveSavedSearch} className="mt-4 grid gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={copy.savedSearches.label}>
                  <input name="label" placeholder={copy.savedSearches.labelPlaceholder} required />
                </Field>
                <Field label={copy.fields.source}>
                  <select name="sourceName" defaultValue="LinkedIn">
                    <option value="LinkedIn">LinkedIn</option>
                    <option value="Get on Board">Get on Board</option>
                  </select>
                </Field>
              </div>
              <Field label={copy.ingestion.searchUrl}>
                <input name="searchUrl" type="url" placeholder="https://..." required />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={copy.savedSearches.runLimit}>
                  <input name="resultLimit" type="number" min="1" max="25" defaultValue="8" />
                </Field>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
                  <input className="h-4 w-4" type="checkbox" name="isActive" defaultChecked />
                  {copy.savedSearches.active}
                </label>
              </div>
              <Field label={copy.savedSearches.notes}>
                <textarea name="notes" rows={3} placeholder={copy.savedSearches.notesPlaceholder} />
              </Field>
              <div className="flex justify-end">
                <button className="rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-slate-950">
                  {copy.savedSearches.summary}
                </button>
              </div>
            </form>
          </details>

          <div className="mt-4 flex justify-end">
            <form action={triggerActiveSavedSearches}>
              <button className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
                {copy.savedSearches.testActive}
              </button>
            </form>
          </div>

          <div className="mt-4 grid gap-3">
            {savedSearches.length === 0 ? (
              <EmptyBlock message="Todavia no guardaste busquedas persistidas." />
            ) : (
              savedSearches.map((search) => (
                <article key={search.id} className="rounded-[1.4rem] border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                      {search.label}
                    </span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                      {search.source.name}
                    </span>
                    <ApplyStatusPill status={search.isActive ? "active" : "paused"} />
                    {search.lastStatus ? <SavedSearchStatusPill status={search.lastStatus} /> : null}
                  </div>
                  <p className="mt-3 text-sm text-slate-600">{search.searchUrl}</p>
                  {search.notes ? <p className="mt-2 text-sm text-slate-500">{search.notes}</p> : null}
                  {(typeof search.lastResultCount === "number" || search.lastError) ? (
                    <div className="mt-3 rounded-[1.2rem] border border-slate-200 bg-slate-50/80 p-3 text-sm text-slate-600">
                      {typeof search.lastResultCount === "number" ? (
                        <p>
                          Resultados: {search.lastResultCount} - Nuevas: {search.lastNewJobs ?? 0} - Para aplicar: {search.lastApplyCount ?? 0} -
                          Para revisar: {search.lastReviewCount ?? 0} - Descartadas: {search.lastSkipCount ?? 0}
                        </p>
                      ) : null}
                      {search.lastError ? <p className="mt-2 text-amber-800">Ultimo error: {search.lastError}</p> : null}
                    </div>
                  ) : null}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">
                      Ultima corrida: {search.lastRunAt ? formatDateTime(search.lastRunAt) : "nunca"}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <form action={triggerSavedSearch}>
                        <input type="hidden" name="savedSearchId" value={search.id} />
                        <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950">
                          Correr ahora
                        </button>
                      </form>
                      <form action={toggleSavedSearch}>
                        <input type="hidden" name="savedSearchId" value={search.id} />
                        <input type="hidden" name="nextValue" value={search.isActive ? "false" : "true"} />
                        <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950">
                          {search.isActive ? "Pausar" : "Activar"}
                        </button>
                      </form>
                      <form action={deleteSavedSearch}>
                        <input type="hidden" name="savedSearchId" value={search.id} />
                        <button className="rounded-full border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400">
                          Eliminar
                        </button>
                      </form>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>

          <details id="jobs-automation-hub" className="mt-6 rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
              Automatizacion y monitoreo
            </summary>

            <p className="mt-3 text-sm leading-6 text-slate-600">
              La app solo intenta postular sola cuando la vacante ya fue marcada para aplicar y todavia no se empezo a procesar.
            </p>

            <div className="mt-4 grid gap-3">
              <AutomationLine
                label="Modo"
                value={formatAutomationMode(effectiveAutomationConfig.dryRun)}
                tone={effectiveAutomationConfig.dryRun ? "warn" : "good"}
              />
              <AutomationLine
                label="LinkedIn"
                value={linkedInState(effectiveAutomationConfig)}
                tone={linkedInTone(effectiveAutomationConfig)}
              />
              <AutomationLine label="Get on Board" value="listo" tone="good" />
              <AutomationLine
                label="Automatizacion continua"
                value={profile?.automationSettings?.autopilotEnabled ? "activa en esta pestana" : "pausada"}
                tone={profile?.automationSettings?.autopilotEnabled ? "good" : "neutral"}
              />
              <AutomationLine label="Tanda completa" value="importar + aplicar" tone="neutral" />
            </div>

            <div className="mt-4 rounded-[1.25rem] border border-amber-200 bg-white/90 p-4 text-sm leading-6 text-slate-700 dark:border-amber-500/30 dark:bg-slate-900/88 dark:text-slate-200">
              {effectiveAutomationConfig.dryRun
                ? "Ahora mismo la tanda corre en modo prueba. Si luego activas envio real, la app no reintenta sola vacantes ya iniciadas, frenadas, fallidas o enviadas."
                : "Ahora mismo la tanda ya puede enviar postulaciones reales. La app no reintenta sola vacantes ya iniciadas, frenadas, fallidas o enviadas."}
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <form action={previewOperationCycle}>
                <FormSubmitButton
                  className="rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-slate-950"
                  idleLabel="Ver proxima tanda"
                  pendingLabel="Analizando proxima tanda..."
                />
              </form>
              <form action={triggerOperationCycle}>
                <FormSubmitButton
                  className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                  idleLabel="Correr tanda completa"
                  pendingLabel="Corriendo tanda..."
                />
              </form>
            </div>

            {profile?.automationSettings ? (
              <div className="mt-4">
                <AutopilotPanel
                  enabled={profile.automationSettings.autopilotEnabled === true}
                  executeApply={profile.automationSettings.autopilotExecuteApply === true}
                  intervalMinutes={profile.automationSettings.autopilotIntervalMinutes ?? 15}
                  hourlyLimit={profile.automationSettings.autopilotHourlyLimit ?? null}
                  dailyLimit={profile.automationSettings.autopilotDailyLimit ?? null}
                  lastTickAt={profile.automationSettings.autopilotLastTickAt?.toISOString() ?? null}
                  lastStatus={profile.automationSettings.autopilotLastStatus ?? null}
                  lastMessage={profile.automationSettings.autopilotLastMessage ?? null}
                />
              </div>
            ) : null}

            <div className="mt-4">
              <p className="text-sm font-semibold text-slate-950">Metricas por fuente</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Te sirve para ver donde conviene concentrar tiempo y donde hay mas friccion.
              </p>
            </div>

            <div className="mt-4 grid gap-3">
              {metrics.bySource.length === 0 ? (
                <EmptyBlock message="Todavia no hay fuentes con jobs cargados." />
              ) : (
                metrics.bySource.map((item) => (
                  <MetricBar key={item.label} label={item.label} value={item.value} total={metrics.totals.jobs || 1} />
                ))
              )}
            </div>
          </details>
        </article>
      </section>

      <section id="jobs-list-section" className={`rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card ${jobsSectionClass} ${showJobsList ? "" : "hidden"}`}>
        <SectionHeader
          eyebrow="Vacantes"
          title="Vacantes evaluadas"
          copy={`Mostrando ${visibleFilteredJobs.length} de ${filteredJobs.length}. Usa filtros para enfocar y deja el resto plegado.`}
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[1.3rem] border border-slate-200 bg-slate-50/70 px-4 py-4">
          <p className="text-sm leading-6 text-slate-600">
            Puedes limpiar vacantes no disponibles o muy viejas para que la lista no siga arrastrando ruido.
          </p>
          <form action={clearVacancyBacklog}>
            <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950">
              Limpiar viejas y no disponibles
            </button>
          </form>
        </div>

        <details
          className="mt-6 rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4"
          open={Boolean(params.decision || params.applyStatus || params.source || params.q)}
        >
          <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
            Filtrar vacantes
          </summary>
          <form className="mt-4 grid gap-4 md:grid-cols-4">
            <input type="hidden" name="view" value="jobs" />
            <Field label="Recomendacion">
              <select name="decision" defaultValue={params.decision ?? "all"}>
                <option value="all">todas</option>
                <option value="APPLY">para aplicar</option>
                <option value="REVIEW">para revisar</option>
                <option value="SKIP">descartar</option>
              </select>
            </Field>
            <Field label="Estado de postulacion">
              <select name="applyStatus" defaultValue={params.applyStatus ?? "all"}>
                <option value="all">todos</option>
                <option value="not_started">sin empezar</option>
                <option value="started">en curso</option>
                <option value="review_ready">requiere revision</option>
                <option value="submitted">enviada</option>
                <option value="aborted">frenada</option>
                <option value="failed">fallida</option>
              </select>
            </Field>
            <Field label="Fuente">
              <select name="source" defaultValue={params.source ?? "all"}>
                <option value="all">todas</option>
                {sourceOptions.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Buscar">
              <input name="q" defaultValue={params.q ?? ""} placeholder="python, remoto, empresa..." />
            </Field>
            <div className="md:col-span-4 flex flex-wrap justify-end gap-3">
              <a
                className="rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-slate-950"
                href={viewPath("jobs")}
              >
                Limpiar
              </a>
              <button className="rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800">
                Filtrar
              </button>
            </div>
          </form>
        </details>

        <div className="mt-6 grid gap-4">
          {filteredJobs.length === 0 ? (
            <EmptyBlock
              message={
                jobs.length === 0
                  ? "Todavia no cargaste vacantes. Usa el formulario de arriba para probar el motor de decision."
                  : "No hay vacantes que coincidan con los filtros actuales."
              }
            />
          ) : (
            visibleFilteredJobs.map((job) => {
              const score = job.scores[0];
              const application = job.applications[0];
              const sourceStatus = getSourceAutomationStatus(job.source.name, effectiveAutomationConfig);
              const applicationStatus = application?.status ?? "not_started";
              const availability = getVacancyAvailability(job.discoveredAt, applicationStatus, application?.finalNotes);
              const latestTrace = job.runLogs[0] ?? null;
              const latestScreenshotPath = job.runLogs.find((log) => log.screenshotPath)?.screenshotPath ?? null;
              const recentAttempts = new Set(job.runLogs.map((log) => log.runId)).size;
              const canApply =
                score?.decision === "APPLY" &&
                sourceStatus !== "missing_credentials" &&
                realApplyProtectionReady &&
                applicationStatus !== "submitted" &&
                applicationStatus !== "started";
              const applyBlockedReason =
                applicationStatus === "submitted"
                  ? "Ya fue enviada."
                  : applicationStatus === "started"
                    ? "Hay una postulacion en curso."
                    : !realApplyProtectionReady
                      ? "Falta confirmar el envio real en Automatizacion."
                      : sourceStatus === "missing_credentials"
                        ? `Faltan credenciales para ${job.source.name}.`
                        : null;

              return (
                <article
                  key={job.id}
                  className="grid gap-5 rounded-[1.6rem] border border-slate-200 bg-white p-5 lg:grid-cols-[1.15fr_0.85fr]"
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <DecisionPill decision={score?.decision ?? "REVIEW"} />
                      {score?.manualDecision ? <ManualDecisionPill decision={score.manualDecision} /> : null}
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {job.source.name}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {formatWorkModeLabel(job.workMode)}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {job.seniority}
                      </span>
                      <VacancyAvailabilityPill label={availability.label} tone={availability.tone} />
                      <ApplyStatusPill status={application?.status ?? "not_started"} />
                    </div>

                    <div>
                      <h3 className="text-xl font-semibold tracking-tight text-slate-950">{job.title}</h3>
                      <p className="text-sm text-slate-600">
                        {job.company}
                        {job.location ? ` - ${job.location}` : ""}
                      </p>
                    </div>

                    <p className="text-sm leading-6 text-slate-600">
                      {score?.reason ?? "Sin evaluacion todavia."}
                    </p>
                    {score?.manualDecisionReason ? (
                      <p className="text-sm leading-6 text-amber-800">
                        Nota manual: {score.manualDecisionReason}
                      </p>
                    ) : null}
                    {latestTrace ? (
                      <div className="rounded-[1.25rem] border border-slate-200 bg-slate-50/80 p-4 text-sm leading-6 text-slate-600">
                        <p className="font-medium text-slate-900">
                          Ultimo evento: {formatVisibleTraceMessage(application?.status, latestTrace.message, application?.finalNotes)}
                        </p>
                        <p className="mt-1">
                          Hace {formatRelativeTime(latestTrace.createdAt)} - {formatLogStepLabel(latestTrace.step)} - {formatApplyStatusLabel(latestTrace.status)} - intentos recientes {recentAttempts}
                        </p>
                        {latestScreenshotPath ? (
                          <a
                            className="mt-3 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950"
                            href={latestScreenshotPath}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Ver captura del portal
                          </a>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-3">
                      <a className="text-sm font-medium text-emerald-700 hover:underline" href={job.url} target="_blank" rel="noreferrer">
                        Ver publicacion
                      </a>
                      {applyBlockedReason ? (
                        <span className="text-sm text-amber-700">{applyBlockedReason}</span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <form action={triggerAutoApply}>
                        <input type="hidden" name="jobId" value={job.id} />
                        <FormSubmitButton
                          className={`rounded-full px-5 py-3 text-sm font-semibold text-white ${
                            canApply ? "bg-emerald-600 hover:bg-emerald-500" : "bg-slate-300"
                          }`}
                          disabled={!canApply}
                          idleLabel="Aplicar"
                          pendingLabel="Enviando postulacion..."
                        />
                      </form>

                      <form action={rescoreJob}>
                        <input type="hidden" name="jobId" value={job.id} />
                        <button className="rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-slate-950">
                          Reevaluar
                        </button>
                      </form>

                      <DecisionOverridePanel
                        jobId={job.id}
                        allowApply={score?.decision !== "APPLY"}
                        allowSkip={score?.decision !== "SKIP"}
                      />
                      {score?.manualDecision ? <ClearDecisionOverrideForm jobId={job.id} /> : null}
                    </div>
                  </div>

                  <details className="rounded-[1.25rem] border border-slate-200 bg-slate-50 p-4 lg:self-start">
                    <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                      Ver scoring y CV sugerido
                    </summary>
                    <div className="mt-3 grid gap-2">
                      <MetricRow label="Fit" value={score ? `${score.fitScore}/10` : "-"} />
                      <MetricRow label="Riesgo tecnico" value={score ? `${score.technicalRisk}/10` : "-"} />
                      <MetricRow label="Riesgo ingles" value={score ? `${score.englishRisk}/10` : "-"} />
                      <MetricRow label="Confianza" value={score ? `${score.confidence}/10` : "-"} />
                      <MetricRow label="CV sugerido" value={score?.recommendedCvVariant?.label ?? "sin match"} />
                      <MetricRow label="Estado actual" value={formatApplyStatusLabel(application?.status ?? "not_started")} />
                    </div>
                  </details>
                </article>
              );
            })
          )}
        </div>
        {overflowFilteredJobs.length > 0 ? (
          <details className="mt-4 rounded-[1.25rem] border border-slate-200 bg-slate-50/70 p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
              Ver {overflowFilteredJobs.length} vacantes anteriores
            </summary>
            <div className="mt-4 grid gap-3">
              {overflowFilteredJobs.map((job) => {
                const score = job.scores[0];
                const application = job.applications[0];

                return (
                  <article key={job.id} className="flex flex-col gap-3 rounded-[1rem] border border-slate-200 bg-white px-4 py-4 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <DecisionPill decision={score?.decision ?? "REVIEW"} />
                        <ApplyStatusPill status={application?.status ?? "not_started"} />
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                          {job.source.name}
                        </span>
                      </div>
                      <h3 className="mt-2 truncate text-base font-semibold text-slate-950">{job.title}</h3>
                      <p className="truncate text-sm text-slate-600">
                        {job.company}
                        {job.location ? ` - ${job.location}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <a className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950" href={job.url} target="_blank" rel="noreferrer">
                        Ver publicacion
                      </a>
                      <form action={rescoreJob}>
                        <input type="hidden" name="jobId" value={job.id} />
                        <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950">
                          Reevaluar
                        </button>
                      </form>
                    </div>
                  </article>
                );
              })}
            </div>
          </details>
        ) : null}
      </section>

      <section className={`grid gap-6 xl:items-start xl:grid-cols-[1fr_1fr] ${jobsSectionClass} ${showJobsReview ? "" : "hidden"}`}>
        <details
          id="applications-section"
          className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card"
          open={inProgressJobs.length > 0}
        >
          <summary className="cursor-pointer list-none">
            <SectionHeader
              eyebrow="En progreso"
              title="Postulaciones en curso"
              copy="Aca ves lo que ya empezo para distinguir entre progreso reciente y algo que ya merece recuperacion."
            />
          </summary>

          <div className="mt-6 grid gap-4">
            {inProgressJobs.length === 0 ? (
              <EmptyBlock message="No hay postulaciones en progreso por ahora." />
            ) : (
              inProgressJobs.map((job) => {
                const application = job.applications[0];

                return (
                  <article key={job.id} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <DecisionPill decision={job.scores[0]?.decision ?? "REVIEW"} />
                      <ApplyStatusPill status={application?.status ?? "started"} />
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-slate-950">{job.title}</h3>
                    <p className="text-sm text-slate-600">{job.company}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Ultimo movimiento: {application ? formatRelativeTime(application.updatedAt) : "sin fecha"}.
                    </p>
                    {application?.finalNotes ? (
                      <p className="mt-2 text-sm leading-6 text-slate-600">{application.finalNotes}</p>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </details>

        <article id="review-section" className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Revision"
            title="Vacantes que necesitan una decision"
            copy="Aca cae todo lo ambiguo, fallido o frenado antes del envio final."
          />

          <div className="mt-6 grid gap-4">
            {reviewQueue.length === 0 ? (
              <EmptyBlock message="No hay vacantes para revisar por ahora." />
            ) : (
              reviewQueue.map((job) => {
                const score = job.scores[0];
                const application = job.applications[0];
                const applicationStatus = application?.status ?? "not_started";
                const sourceStatus = getSourceAutomationStatus(job.source.name, effectiveAutomationConfig);
                const latestTrace = job.runLogs[0] ?? null;
                const latestScreenshotPath = job.runLogs.find((log) => log.screenshotPath)?.screenshotPath ?? null;
                const canRetryApply =
                  score?.decision === "APPLY" &&
                  sourceStatus !== "missing_credentials" &&
                  realApplyProtectionReady &&
                  applicationStatus !== "submitted" &&
                  applicationStatus !== "started";

                return (
                  <article key={job.id} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <DecisionPill decision={score?.decision ?? "REVIEW"} />
                      {score?.manualDecision ? <ManualDecisionPill decision={score.manualDecision} /> : null}
                      <ApplyStatusPill status={application?.status ?? "not_started"} />
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-slate-950">{job.title}</h3>
                    <p className="text-sm text-slate-600">{job.company}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      {buildReviewReason(score?.decision, application?.status)}
                    </p>
                    <div className="mt-3 rounded-[1.1rem] border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm leading-6 text-amber-950">
                      <p className="font-semibold">Que revisar ahora</p>
                      <p className="mt-1">{buildRecoveryGuidance(application?.status, latestTrace?.message)}</p>
                    </div>
                    {latestTrace ? (
                      <div className="mt-3 rounded-[1.1rem] border border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-600">
                        <p className="font-medium text-slate-900">
                          {formatVisibleTraceMessage(application?.status, latestTrace.message, application?.finalNotes)}
                        </p>
                        <p className="mt-1">
                          {formatLogStepLabel(latestTrace.step)} - {formatApplyStatusLabel(latestTrace.status)} - {formatRelativeTime(latestTrace.createdAt)}
                        </p>
                        {latestScreenshotPath ? (
                          <a
                            className="mt-3 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950"
                            href={latestScreenshotPath}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Abrir captura
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-4 flex flex-wrap gap-3">
                      <form action={rescoreJob}>
                        <input type="hidden" name="jobId" value={job.id} />
                        <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950">
                          Reevaluar
                        </button>
                      </form>
                      <DecisionOverridePanel
                        jobId={job.id}
                        allowApply={score?.decision !== "APPLY"}
                        allowSkip={score?.decision !== "SKIP"}
                        compact
                      />
                      {score?.manualDecision ? <ClearDecisionOverrideForm jobId={job.id} compact /> : null}
                      {score?.decision === "APPLY" && canRetryApply ? (
                        <form action={triggerAutoApply}>
                          <input type="hidden" name="jobId" value={job.id} />
                          <FormSubmitButton
                            className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                            idleLabel="Reintentar postulacion"
                            pendingLabel="Reintentando..."
                          />
                        </form>
                      ) : null}
                      {score?.decision === "APPLY" && !canRetryApply ? (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-600">
                          {sourceStatus === "missing_credentials"
                            ? "Faltan credenciales"
                            : !realApplyProtectionReady
                              ? "Falta confirmar envio real"
                              : "Reintento no disponible"}
                        </span>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </article>

        <details className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <summary className="cursor-pointer list-none">
            <SectionHeader
              eyebrow="Respuestas"
              title="Historial de respuestas"
              copy="Sirve para revisar que esta contestando el agente y detectar huecos antes de escalar."
            />
          </summary>

          <div className="mt-6 grid gap-4">
            {recentAnswers.length === 0 ? (
              <EmptyBlock message="Todavia no hay respuestas registradas en postulaciones." />
            ) : (
              recentAnswers.map((item) => (
                <article key={item.id} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {item.company} - {item.jobTitle}
                  </p>
                  <p className="mt-2 text-sm font-medium text-slate-900">{item.questionText}</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{item.answerText}</p>
                </article>
              ))
            )}
          </div>
        </details>
      </section>

      <section className={`grid gap-6 ${historySectionClass}`}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {historyCards.map((card) => (
            <MetricCard key={card.title} title={card.title} value={card.value} copy={card.copy} accent={card.accent} />
          ))}
        </div>

        <article id="history-section" className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Historial"
            title="Envios realizados"
            copy="Aca ves lo importante sin buscar al fondo: fecha, empresa, vacante, fuente y CV usado."
          />

          <div className="mt-6 grid gap-4">
            {submittedApplications.length === 0 ? (
              <EmptyBlock message="Todavia no hay postulaciones enviadas." />
            ) : (
              recentSubmittedApplications.map((application) => (
                <article key={application.id} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <ApplyStatusPill status={application.status} />
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {application.sourceName}
                      </span>
                      <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                        {application.cvLabel}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(application.appliedAt ?? application.updatedAt)}
                    </span>
                  </div>

                  <h3 className="mt-3 text-lg font-semibold text-slate-950">{application.jobTitle}</h3>
                  <p className="text-sm text-slate-600">{application.company}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{application.decisionReason}</p>
                  {application.finalNotes ? (
                    <p className="mt-2 text-sm leading-6 text-slate-500">{application.finalNotes}</p>
                  ) : null}
                  {application.latestTraceMessage ? (
                    <div className="mt-3 rounded-[1.1rem] border border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-600">
                      <p className="font-medium text-slate-900">{application.latestTraceMessage}</p>
                      {application.latestTraceAt ? <p className="mt-1">Ultima traza: {formatDateTime(application.latestTraceAt)}</p> : null}
                      {application.latestTraceScreenshotPath ? (
                        <a
                          className="mt-3 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950"
                          href={application.latestTraceScreenshotPath}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Ver captura asociada
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </div>
          {olderSubmittedApplications.length > 0 ? (
            <details className="mt-4 rounded-[1.2rem] border border-slate-200 bg-slate-50/70 p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900">
                Ver envios anteriores ({olderSubmittedApplications.length})
              </summary>
              <div className="mt-4 grid gap-4">
                {olderSubmittedApplications.map((application) => (
                  <article key={application.id} className="rounded-[1.2rem] border border-slate-200 bg-white px-4 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <ApplyStatusPill status={application.status} />
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                          {application.sourceName}
                        </span>
                        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                          {application.cvLabel}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">
                        {formatDateTime(application.appliedAt ?? application.updatedAt)}
                      </span>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-slate-950">{application.jobTitle}</h3>
                    <p className="text-sm text-slate-600">{application.company}</p>
                  </article>
                ))}
              </div>
            </details>
          ) : null}
        </article>

        <article id="runs-section" className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-card">
          <SectionHeader
            eyebrow="Corridas"
            title="Tandas y automatizacion"
            copy="Cada intento queda registrado para que puedas entender que paso sin mezclarlo con configuracion."
          />

          <div className="mt-6 grid gap-4">
            {runs.length === 0 ? (
              <EmptyBlock message="Todavia no hubo corridas de auto-apply." />
            ) : (
              recentRuns.map((run) => (
                <article key={run.id} className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                        {formatRunModeLabel(run.mode)}
                      </span>
                      <ApplyStatusPill status={run.status} />
                    </div>
                    <span className="text-xs text-slate-500">{formatDateTime(run.startedAt)}</span>
                  </div>

                  <div className="mt-4 grid gap-2 text-sm text-slate-600">
                    <p>Revisadas: {run.jobsScanned} - Enviadas: {run.jobsApplied} - Descartadas: {run.jobsSkipped} - A revisar: {run.jobsReview}</p>
                    <p>Duracion: {formatRunDuration(run.startedAt, run.finishedAt)}</p>
                    <p>Resumen: {formatLogStatusSummary(run.logs)}</p>
                    {run.logs.some((log) => log.job) ? (
                      <p>Vacantes tocadas: {formatTouchedJobs(run.logs)}</p>
                    ) : null}
                  </div>
                  <details className="mt-4 rounded-[1.1rem] border border-slate-200 bg-white px-4 py-4">
                    <summary className="cursor-pointer list-none text-sm font-semibold text-slate-950">
                      Ver trazas de esta corrida
                    </summary>
                    <div className="mt-4 grid gap-3">
                      {run.logs.map((log) => (
                        <article key={log.id} className="rounded-[1rem] border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm leading-6 text-slate-600">
                          <div className="flex flex-wrap items-center gap-2">
                            <ApplyStatusPill status={log.status} />
                            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
                              {formatLogStepLabel(log.step)}
                            </span>
                            {log.job ? (
                              <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700">
                                {log.job.company}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-2 text-sm font-medium text-slate-900">{log.message}</p>
                          <p className="mt-1 text-xs text-slate-500">{formatDateTime(log.createdAt)}</p>
                          {log.screenshotPath ? (
                            <a
                              className="mt-3 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950"
                              href={log.screenshotPath}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Abrir captura
                            </a>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  </details>
                </article>
              ))
            )}
          </div>
          {olderRuns.length > 0 ? (
            <details className="mt-4 rounded-[1.2rem] border border-slate-200 bg-slate-50/70 p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900">
                Ver corridas anteriores ({olderRuns.length})
              </summary>
              <div className="mt-4 grid gap-4">
                {olderRuns.map((run) => (
                  <article key={run.id} className="rounded-[1.2rem] border border-slate-200 bg-white px-4 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
                          {formatRunModeLabel(run.mode)}
                        </span>
                        <ApplyStatusPill status={run.status} />
                      </div>
                      <span className="text-xs text-slate-500">{formatDateTime(run.startedAt)}</span>
                    </div>
                    <div className="mt-3 grid gap-1 text-sm text-slate-600">
                      <p>Revisadas: {run.jobsScanned} - Enviadas: {run.jobsApplied} - Descartadas: {run.jobsSkipped} - A revisar: {run.jobsReview}</p>
                      <p>Duracion: {formatRunDuration(run.startedAt, run.finishedAt)}</p>
                    </div>
                  </article>
                ))}
              </div>
            </details>
          ) : null}
        </article>
      </section>
    </main>
  );
}

function normalizeDashboardView(value: string | undefined, dbReady: boolean): DashboardView {
  if (!dbReady) {
    return "dashboard";
  }

  if (value === "setup" || value === "jobs" || value === "automation" || value === "history") {
    return value;
  }

  return "dashboard";
}

function viewPath(view: DashboardView) {
  return view === "dashboard" ? "/" : `/?view=${view}`;
}

function normalizeSetupStage(stage?: string): SetupStage {
  if (stage === "cv") return "cv";
  if (stage === "evidence") return "evidence";
  return "core";
}

function normalizeJobsStage(stage?: string): JobsStage {
  if (stage === "list") return "list";
  if (stage === "review") return "review";
  return "intake";
}

function formatDashboardViewTitle(view: DashboardView, setupStage: SetupStage, jobsStage: JobsStage, locale: Locale) {
  if (locale === "en") {
    if (view === "setup") {
      if (setupStage === "core") return "Your application base";
      if (setupStage === "cv") return "Your CVs ready to use";
      return "Form support";
    }
    if (view === "jobs") {
      if (jobsStage === "intake") return "Bring in new jobs";
      if (jobsStage === "list") return "Choose where it makes sense to apply";
      return "Resolve review cases";
    }
    if (view === "automation") return "Auto-apply control";
    if (view === "history") return "What the app already did";
    return "Application dashboard";
  }

  if (view === "setup") {
    if (setupStage === "core") return "Tu base de candidatura";
    if (setupStage === "cv") return "Tus CVs listos para usar";
    return "Respaldo para formularios";
  }
  if (view === "jobs") {
    if (jobsStage === "intake") return "Traer nuevas vacantes";
    if (jobsStage === "list") return "Elegir donde conviene aplicar";
    return "Resolver casos a revisar";
  }
  if (view === "automation") return "Control del auto-apply";
  if (view === "history") return "Lo que ya hizo la app";
  return "Panel de postulaciones";
}

function formatDashboardViewCopy(view: DashboardView, setupStage: SetupStage, jobsStage: JobsStage, locale: Locale) {
  if (locale === "en") {
    if (view === "setup") {
      if (setupStage === "core") return "First you shape your profile and hard filters so the app understands what kind of search makes sense.";
      if (setupStage === "cv") return "Here you upload the PDFs the app will use and keep one as the default so nothing blocks you later.";
      return "Your projects and reusable answers give the agent real context when a form opens.";
    }
    if (view === "jobs") {
      if (jobsStage === "intake") return "Bring in new jobs from a search or add a one-off role without mixing it into the full list.";
      if (jobsStage === "list") return "Here you filter and compare scored jobs so you only focus on what is actually worth it.";
      return "Questionable cases live apart so you can resolve them quickly without contaminating the rest of the flow.";
    }
    if (view === "automation") return "This is where you decide how far the app can go on its own and what still needs confirmation.";
    if (view === "history") return "Everything already sent or reviewed stays here with dates, traces, and evidence.";
    return "A simpler workspace so you always know what the app is doing and what still needs you.";
  }

  if (view === "setup") {
    if (setupStage === "core") return "Primero dejas tu perfil y filtros base para que la app entienda que tipo de busqueda tiene sentido.";
    if (setupStage === "cv") return "Aca cargas los PDFs que va a usar la app y dejas uno por defecto para no frenarte despues.";
    return "Tus proyectos y respuestas frecuentes le dan contexto real al agente cuando aparece un formulario abierto.";
  }
  if (view === "jobs") {
    if (jobsStage === "intake") return "Trae vacantes nuevas desde una busqueda o carga una puntual para probar el flujo sin mezclarte con la lista completa.";
    if (jobsStage === "list") return "Aca filtras y comparas vacantes ya evaluadas para enfocarte solo en lo que vale la pena.";
    return "Los casos dudosos viven aparte para que los resuelvas rapido sin contaminar el resto del flujo.";
  }
  if (view === "automation") return "Credenciales, tandas y controles de envio en un solo lugar, tanto para prueba como para modo real.";
  if (view === "history") return "Envios, corridas y trazas resumidas para entender rapido que hizo la app y cuando lo hizo.";
  return "Inicio simple para ver que conviene hacer ahora.";
}

function setupStagePath(stage: SetupStage, sectionId?: string) {
  return `/?view=setup&setupStage=${stage}${sectionId ?? ""}`;
}

function jobsStagePath(stage: JobsStage, sectionId?: string) {
  return `/?view=jobs&jobsStage=${stage}${sectionId ?? ""}`;
}

function sectionToViewPath(href: string) {
  if (href === "#profile-section" || href === "#preference-section") return setupStagePath("core", href);
  if (href === "#cv-section") return setupStagePath("cv", href);
  if (href === "#projects-section" || href === "#answer-bank-section") return setupStagePath("evidence", href);
  if (href === "#jobs-section" || href === "#ingestion-section") return jobsStagePath("intake", href);
  if (href === "#jobs-list-section") return jobsStagePath("list", href);
  if (href === "#review-section") return jobsStagePath("review", href);

  const sectionMap: Record<string, DashboardView> = {
    "#automation-settings-section": "automation",
    "#automation-hub": "automation",
    "#history-section": "history",
    "#runs-section": "history",
    "#doctor-section": "dashboard",
    "#onboarding-section": "dashboard",
  };
  const view = sectionMap[href];
  return view ? `${viewPath(view)}${href}` : href;
}

function linkedInState(config: import("@/lib/automation/types").EffectiveAutomationConfig) {
  return config.linkedInEmail && config.linkedInPassword ? "listo" : "faltan credenciales";
}

function linkedInTone(config: import("@/lib/automation/types").EffectiveAutomationConfig): "neutral" | "good" | "warn" {
  return config.linkedInEmail && config.linkedInPassword ? "good" : "warn";
}

function formatDateTime(value: Date) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(value);
}

function formatRelativeTime(value: Date) {
  const minutes = Math.max(1, Math.round((Date.now() - value.getTime()) / (60 * 1000)));

  if (minutes < 60) {
    return `hace ${minutes} min`;
  }

  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `hace ${hours} h`;
  }

  const days = Math.round(hours / 24);
  return `hace ${days} d`;
}

function formatRunDuration(startedAt: Date, finishedAt?: Date | null) {
  if (!finishedAt) {
    return "en curso";
  }

  const seconds = Math.max(1, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.round(minutes / 60);
  return `${hours} h`;
}

function formatLogStatusSummary(
  logs: Array<{
    status: string;
  }>,
) {
  if (logs.length === 0) {
    return "sin eventos";
  }

  const counts = logs.reduce(
    (acc, log) => {
      acc[log.status] = (acc[log.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => `${formatApplyStatusLabel(status)} ${count}`)
    .join(" - ");
}

function formatTouchedJobs(
  logs: Array<{
    job?: {
      company: string;
      title: string;
    } | null;
  }>,
) {
  const labels = Array.from(
    new Set(
      logs
        .map((log) => (log.job ? `${log.job.company} / ${log.job.title}` : null))
        .filter(Boolean),
    ),
  ) as string[];

  return labels.slice(0, 3).join(" - ");
}

function formatAutomationMode(dryRun: boolean) {
  return dryRun ? "modo prueba" : "envio real";
}

function formatDecisionLabel(decision: string) {
  if (decision === "APPLY") return "para aplicar";
  if (decision === "SKIP") return "descartar";
  if (decision === "REVIEW") return "para revisar";
  return decision.toLowerCase();
}

function formatApplyStatusLabel(status: string) {
  if (status === "not_started") return "sin empezar";
  if (status === "started") return "en curso";
  if (status === "review_ready") return "requiere revision";
  if (status === "submitted") return "enviada";
  if (status === "aborted") return "frenada";
  if (status === "failed") return "fallida";
  if (status === "completed") return "completada";
  if (status === "active") return "activa";
  if (status === "paused") return "pausada";
  if (status === "waiting") return "esperando";
  if (status === "busy") return "trabajando";
  if (status === "limited") return "limitada";
  return status.replaceAll("_", " ").toLowerCase();
}

function formatSavedSearchStatusLabel(status: string) {
  if (status === "started") return "corriendo";
  return formatApplyStatusLabel(status);
}

function formatWorkModeLabel(value: string) {
  if (value === "remote") return "remoto";
  if (value === "hybrid") return "hibrido";
  if (value === "on-site") return "presencial";
  if (value === "unknown") return "sin dato";
  return value;
}

function formatLogStepLabel(step: string) {
  if (step === "guard") return "control de seguridad";
  if (step === "login") return "inicio de sesion";
  if (step === "resume") return "carga de CV";
  if (step === "submit") return "envio";
  if (step === "runner") return "ejecucion";
  if (step === "score") return "evaluacion";
  return step.replaceAll("_", " ");
}

function formatRunModeLabel(mode: string) {
  if (mode === "operation_cycle") return "tanda completa";
  if (mode === "auto_apply") return "postulacion automatica";
  if (mode === "ingestion") return "importacion";
  return mode.replaceAll("_", " ");
}

function buildRecoveryGuidance(status: string | undefined, latestMessage?: string | null) {
  const lower = (latestMessage ?? "").toLowerCase();

  if (lower.includes("account sign-in") || lower.includes("login step") || lower.includes("sign in with")) {
    return "El portal no dejo seguir sin iniciar sesion. Ese caso necesita una cuenta valida ya iniciada o una revision manual puntual antes de continuar.";
  }

  if (status === "failed") {
    if (lower.includes("login") || lower.includes("sesion")) {
      return "Parece un problema de acceso. Revisa credenciales, vuelve a guardar Automatizacion y recien despues intenta de nuevo.";
    }
    if (lower.includes("captcha") || lower.includes("verification") || lower.includes("checkpoint") || lower.includes("challenge")) {
      return "El portal activo una barrera de seguridad. Conviene abrir la captura, revisar el punto exacto y decidir si ese portal necesita intervencion manual.";
    }
    if (lower.includes("resume") || lower.includes("cv")) {
      return "Lo mas probable es que el portal haya frenado en la carga del CV. Revisa que el PDF correcto siga disponible y vuelve a probar.";
    }
    return "Abre la ultima traza y la captura asociada. Si el problema fue puntual, reintenta; si fue por datos faltantes, corrige eso antes.";
  }

  if (status === "aborted") {
    return "La app se freno a proposito para no mandar algo dudoso. Revisa filtros, datos obligatorios y si de verdad queres seguir con esta vacante.";
  }

  if (status === "review_ready") {
    if (lower.includes("account sign-in") || lower.includes("login step") || lower.includes("sign in with")) {
      return "Get on Board desvio el apply a una pantalla de acceso. Si quieres automatizar ese portal de verdad, primero hay que resolver como iniciar sesion ahi.";
    }
    return "La automatizacion llego hasta un punto donde conviene que mires antes del envio final. Usa la captura y la razon guardada para decidir.";
  }

  return "Si la vacante quedo aca, reevaluarla o fijar una decision manual suele ser el siguiente paso correcto.";
}

function formatVisibleTraceMessage(status: string | undefined, latestMessage?: string | null, finalNotes?: string | null) {
  if (status === "review_ready" && latestMessage?.toLowerCase().includes("failed")) {
    return finalNotes ?? "La automatizacion llego a un punto que conviene revisar a mano antes de seguir.";
  }

  return latestMessage ?? finalNotes ?? "Sin eventos recientes.";
}

function getVacancyAvailability(discoveredAt: Date, status: string | undefined, finalNotes?: string | null) {
  const lower = String(finalNotes ?? "").toLowerCase();
  const ageDays = Math.floor((Date.now() - discoveredAt.getTime()) / (1000 * 60 * 60 * 24));

  if (status === "submitted") {
    return { label: "ya enviada", tone: "neutral" as const };
  }

  if (
    lower.includes("no longer accepting applications") ||
    lower.includes("vacancy is no longer available") ||
    lower.includes("already exists for this vacancy") ||
    lower.includes("already applied") ||
    lower.includes("ya no recibe postulaciones")
  ) {
    return { label: "no disponible", tone: "bad" as const };
  }

  if (
    lower.includes("captcha") ||
    lower.includes("checkpoint") ||
    lower.includes("sign-in") ||
    lower.includes("sign in") ||
    lower.includes("login step")
  ) {
    return { label: "requiere ingreso", tone: "warn" as const };
  }

  if (ageDays >= 21) {
    return { label: "vieja", tone: "warn" as const };
  }

  if (ageDays <= 7) {
    return { label: "reciente", tone: "good" as const };
  }

  return { label: "sin validar", tone: "neutral" as const };
}

function SectionHeader({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: string;
  copy: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-300">{eyebrow}</p>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">{title}</h2>
      <p className="max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">{copy}</p>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-2">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Toggle({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-3 rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100">
      <input className="h-4 w-4" type="checkbox" name={name} defaultChecked={defaultChecked} />
      {label}
    </label>
  );
}

function AutomationLine({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "neutral" | "good" | "warn";
}) {
  const textClass =
    tone === "good"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : "text-slate-700 dark:text-slate-100";

  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-700 dark:bg-slate-800/80">
      <span className="text-slate-500 dark:text-slate-300">{label}</span>
      <span className={`font-semibold ${textClass}`}>{value}</span>
    </div>
  );
}

function EmptyBlock({ message }: { message: string }) {
  return (
    <div className="mt-6 rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
      {message}
    </div>
  );
}

function DecisionPill({ decision }: { decision: string }) {
  const styles =
    decision === "APPLY"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : decision === "SKIP"
        ? "bg-rose-100 text-rose-700 dark:border dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-100"
        : "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100";

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${styles}`}>
      {formatDecisionLabel(decision)}
    </span>
  );
}

function ApplyStatusPill({ status }: { status: string }) {
  const styles =
    status === "submitted"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : status === "review_ready"
        ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
        : status === "failed" || status === "aborted"
          ? "bg-rose-100 text-rose-700 dark:border dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-100"
          : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${styles}`}>
      {formatApplyStatusLabel(status)}
    </span>
  );
}

function VacancyAvailabilityPill({
  label,
  tone,
}: {
  label: string;
  tone: "good" | "warn" | "bad" | "neutral";
}) {
  const styles =
    tone === "good"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : tone === "warn"
        ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
        : tone === "bad"
          ? "bg-rose-100 text-rose-700 dark:border dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-100"
          : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${styles}`}>{label}</span>;
}

function SavedSearchStatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const styles =
    normalized === "completed"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : normalized === "failed"
        ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
        : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${styles}`}>
      {formatSavedSearchStatusLabel(normalized)}
    </span>
  );
}

function ManualDecisionPill({ decision }: { decision: string }) {
  return (
    <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100">
      manual: {formatDecisionLabel(decision)}
    </span>
  );
}

function DecisionOverridePanel({
  jobId,
  allowApply,
  allowSkip,
  compact = false,
}: {
  jobId: string;
  allowApply: boolean;
  allowSkip: boolean;
  compact?: boolean;
}) {
  if (!allowApply && !allowSkip) {
    return null;
  }

  const wrapperClass = compact
    ? "flex flex-wrap items-center gap-2"
    : "flex flex-wrap items-center gap-3 rounded-[1.25rem] border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/80";
  const inputClass = compact
    ? "min-w-[13rem] flex-1 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:placeholder:text-slate-400"
    : "min-w-[15rem] flex-1 rounded-full border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:placeholder:text-slate-400";
  const applyClass = compact
    ? "rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
    : "rounded-full border border-emerald-200 px-5 py-3 text-sm font-semibold text-emerald-700 hover:border-emerald-400 dark:border-emerald-700/60 dark:bg-emerald-950/55 dark:text-emerald-100";
  const skipClass = compact
    ? "rounded-full border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400 dark:border-rose-700/60 dark:bg-rose-950/55 dark:text-rose-100"
    : "rounded-full border border-rose-200 px-5 py-3 text-sm font-semibold text-rose-700 hover:border-rose-400 dark:border-rose-700/60 dark:bg-rose-950/55 dark:text-rose-100";

  return (
    <form action={overrideJobDecision} className={wrapperClass}>
      <input type="hidden" name="jobId" value={jobId} />
      <input className={inputClass} name="manualNote" placeholder="nota manual opcional" />
      {allowApply ? (
        <button className={applyClass} name="decision" value="APPLY">
          Marcar para aplicar
        </button>
      ) : null}
      {allowSkip ? (
        <button className={skipClass} name="decision" value="SKIP">
          Marcar para descartar
        </button>
      ) : null}
    </form>
  );
}

function ClearDecisionOverrideForm({
  jobId,
  compact = false,
}: {
  jobId: string;
  compact?: boolean;
}) {
  const className = compact
    ? "rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:border-slate-950 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
    : "rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 hover:border-slate-950 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <form action={clearJobDecisionOverride}>
      <input type="hidden" name="jobId" value={jobId} />
      <button className={className}>Quitar decision manual</button>
    </form>
  );
}

function MetricRow({
  label,
  value,
  dark = false,
}: {
  label: string;
  value: string;
  dark?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-4 rounded-2xl px-4 py-3 text-sm ${dark ? "border border-white/10 bg-white/5" : "border border-slate-200 bg-white"}`}>
      <span className={dark ? "text-slate-400" : "text-slate-500"}>{label}</span>
      <span className={dark ? "font-semibold text-white" : "font-semibold text-slate-950"}>{value}</span>
    </div>
  );
}

function OnboardingCard({
  stepNumber,
  title,
  detail,
  href,
  cta,
  done,
  blocked = false,
}: {
  stepNumber: number;
  title: string;
  detail: string;
  href: string;
  cta: string;
  done: boolean;
  blocked?: boolean;
}) {
  const badgeClass = done
    ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
    : blocked
      ? "bg-slate-100 text-slate-500 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
      : "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100";
  const cardClass = done
    ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-700/60 dark:bg-emerald-950/55"
    : blocked
      ? "border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/80"
      : "border-amber-200 bg-amber-50/70 dark:border-amber-700/60 dark:bg-amber-950/55";
  const linkClass = done
    ? "text-emerald-700 hover:text-emerald-600 dark:text-emerald-200 dark:hover:text-emerald-100"
    : blocked
      ? "text-slate-500 dark:text-slate-300"
      : "text-amber-900 hover:text-amber-700 dark:text-amber-200 dark:hover:text-amber-100";

  return (
    <article className={`rounded-[1.5rem] border p-4 ${cardClass}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white dark:bg-sky-600">
          paso {stepNumber}
        </span>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${badgeClass}`}>
          {done ? "completo" : blocked ? "bloqueado" : "pendiente"}
        </span>
      </div>
      <h3 className="mt-3 text-lg font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">{detail}</p>
      <a className={`mt-4 inline-flex text-sm font-semibold ${linkClass}`} href={href}>
        {cta}
      </a>
    </article>
  );
}

function GuidePhaseCard({
  step,
  title,
  detail,
  href,
  cta,
  tone,
}: GuidePhase) {
  const cardClass =
    tone === "good"
      ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-700/60 dark:bg-emerald-950/55"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50/70 dark:border-amber-700/60 dark:bg-amber-950/55"
        : "border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/80";
  const badgeClass =
    tone === "good"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : tone === "warn"
        ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
        : "bg-slate-100 text-slate-600 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";
  const linkClass =
    tone === "good"
      ? "text-emerald-700 hover:text-emerald-600 dark:text-emerald-200 dark:hover:text-emerald-100"
      : tone === "warn"
        ? "text-amber-900 hover:text-amber-700 dark:text-amber-200 dark:hover:text-amber-100"
        : "text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-slate-50";

  return (
    <article className={`rounded-[1.5rem] border p-4 ${cardClass}`}>
      <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${badgeClass}`}>
        {step}
      </span>
      <h3 className="mt-3 text-lg font-semibold text-slate-950 dark:text-slate-50">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{detail}</p>
      <a className={`mt-4 inline-flex text-sm font-semibold ${linkClass}`} href={href}>
        {cta}
      </a>
    </article>
  );
}

function MetricCard({
  title,
  value,
  copy,
  accent,
}: {
  title: string;
  value: string;
  copy: string;
  accent: "green" | "amber" | "slate";
}) {
  const accentClass =
    accent === "green"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-100"
      : accent === "amber"
        ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/55 dark:text-amber-100"
        : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <article className="rounded-[1.7rem] border border-white/70 bg-white/85 p-5 shadow-card dark:border-slate-700/70 dark:bg-slate-900/90">
      <div className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${accentClass}`}>
        {title}
      </div>
      <p className="mt-4 text-4xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">{value}</p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{copy}</p>
    </article>
  );
}

function CurrentStatePanel({
  title,
  detail,
  tone,
  stats,
}: {
  title: string;
  detail: string;
  tone: "good" | "warn" | "neutral";
  stats: Array<{
    label: string;
    value: string;
    tone: "good" | "warn" | "neutral";
  }>;
}) {
  const toneClass =
    tone === "good"
      ? "bg-emerald-100 text-emerald-800 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-100"
      : tone === "warn"
        ? "bg-amber-100 text-amber-900 dark:border dark:border-amber-700/60 dark:bg-amber-950/55 dark:text-amber-100"
        : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <aside className="rounded-[1.5rem] border border-slate-200 bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(248,250,252,0.85))] p-4 shadow-sm dark:border-slate-700/70 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.96),rgba(30,41,59,0.9))]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-300">Ahora</span>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${toneClass}`}>
          {tone === "good" ? "listo" : tone === "warn" ? "pendiente" : "opcional"}
        </span>
      </div>
      <h2 className="mt-3 text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{detail}</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {stats.map((stat) => (
          <CurrentStateStat key={stat.label} label={stat.label} value={stat.value} tone={stat.tone} />
        ))}
      </div>
    </aside>
  );
}

function CurrentStateStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "good" | "warn" | "neutral";
}) {
  const dotClass = tone === "good" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-slate-400 dark:bg-slate-500";

  return (
    <div className="rounded-[1.1rem] border border-slate-200 bg-white/85 px-3 py-3 dark:border-slate-700 dark:bg-slate-800/90">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-300">
        <span className={`h-2 w-2 rounded-full ${dotClass}`} />
        {label}
      </div>
      <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-slate-50">{value}</p>
    </div>
  );
}

function WorkflowRail({
  title,
  copy,
  steps,
  nextLabel,
}: {
  title: string;
  copy: string;
  steps: WorkflowStep[];
  nextLabel: string;
}) {
  return (
    <section className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card dark:border-slate-700/70 dark:bg-slate-900/90">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-300">Flujo</p>
            <h2 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">{title}</h2>
            <p className="max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-300">{copy}</p>
          </div>
          <span className="inline-flex self-start rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white dark:bg-sky-600 xl:self-center">
            {nextLabel}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {steps.map((step, index) => (
            <a
              key={step.label}
              className={`group inline-flex min-w-[9.5rem] flex-1 items-center gap-3 rounded-xl border px-3 py-3 text-sm transition sm:flex-none ${
                step.active
                  ? "border-sky-700 bg-sky-700 text-white dark:border-sky-500 dark:bg-sky-600"
                  : step.status === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-slate-900 hover:border-emerald-400 dark:border-emerald-700/60 dark:bg-emerald-950/55 dark:text-emerald-50"
                    : step.status === "attention"
                      ? "border-amber-200 bg-amber-50 text-slate-900 hover:border-amber-400 dark:border-amber-700/60 dark:bg-amber-950/55 dark:text-amber-50"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
              }`}
              href={step.href}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  step.active
                    ? "bg-white text-sky-800"
                    : step.status === "ok"
                      ? "bg-emerald-500 text-white"
                      : step.status === "attention"
                        ? "bg-amber-500 text-white"
                        : "bg-slate-200 text-slate-700"
                }`}
              >
                {index + 1}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold leading-5">{step.label}</span>
                <span className={`block truncate text-xs leading-5 ${step.active ? "text-sky-100" : "text-slate-500 dark:text-slate-300"}`}>
                  {step.detail}
                </span>
              </span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

function UiFeedbackBanner({
  tone,
  message,
}: {
  tone: "success" | "warn" | "error" | "info";
  message: string;
}) {
  const className =
    tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-100"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-100"
        : tone === "error"
          ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-100"
          : "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-700/60 dark:bg-sky-950/60 dark:text-sky-100";

  return (
    <section className={`rounded-[1.4rem] border px-5 py-4 shadow-card ${className}`}>
      <p className="text-sm font-semibold">
        {tone === "success" ? "Listo" : tone === "warn" ? "Atencion" : tone === "error" ? "No se pudo completar" : "Actualizacion"}
      </p>
      <p className="mt-1 text-sm leading-6">{message}</p>
    </section>
  );
}

function SetupGuide({ steps }: { steps: SetupStep[] }) {
  const completed = steps.filter((step) => step.done).length;

  return (
    <section className="rounded-[1.25rem] border border-white/70 bg-white/85 p-5 shadow-card dark:border-slate-700/70 dark:bg-slate-900/90">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-300">Minimo para operar</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            Completa esta base y ya puedes evaluar vacantes con confianza
          </h2>
        </div>
        <span className="inline-flex self-start rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white dark:bg-sky-600 lg:self-center">
          {completed}/{steps.length} listo
        </span>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => (
          <a
            key={step.label}
            className={`rounded-xl border px-4 py-4 transition ${
              step.done
                ? "border-emerald-200 bg-emerald-50/80 hover:border-emerald-400 dark:border-emerald-700/60 dark:bg-emerald-950/55 dark:text-emerald-50"
                : "border-slate-200 bg-slate-50/80 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
            }`}
            href={sectionToViewPath(step.href)}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                {index + 1}. {step.label}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wide ${
                  step.done
                    ? "bg-emerald-100 text-emerald-800 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
                    : "bg-amber-100 text-amber-900 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
                }`}
              >
                {step.done ? "ok" : "pendiente"}
              </span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{step.detail}</p>
          </a>
        ))}
      </div>
    </section>
  );
}

function SetupStageRail({
  items,
  activeStage,
  eyebrow = "Configurar por partes",
  copy = "Solo ves un bloque a la vez para completar la base sin mezclar todo en la misma pantalla.",
  locale = "es",
}: {
  items: Array<{
    stage: string;
    label: string;
    detail: string;
    href: string;
    done: boolean;
  }>;
  activeStage: string;
  eyebrow?: string;
  copy?: string;
  locale?: Locale;
}) {
  return (
    <section className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card dark:border-slate-700/70 dark:bg-slate-900/90">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-300">{eyebrow}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{copy}</p>
        </div>
        <span className="inline-flex self-start rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white dark:bg-sky-600 lg:self-center">
          {locale === "en" ? "Current step:" : "Paso actual:"} {items.find((item) => item.stage === activeStage)?.label ?? "Base"}
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {items.map((item, index) => (
          <a
            key={item.stage}
            className={`rounded-[1.2rem] border px-4 py-4 transition ${
              item.stage === activeStage
                ? "border-sky-700 bg-sky-700 text-white dark:border-sky-500 dark:bg-sky-600"
                : item.done
                  ? "border-emerald-200 bg-emerald-50/80 hover:border-emerald-400 dark:border-emerald-700/60 dark:bg-emerald-950/55 dark:text-emerald-50"
                  : "border-slate-200 bg-slate-50/80 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
            }`}
            href={item.href}
          >
            <div className="flex items-center justify-between gap-3">
              <span className={`text-sm font-semibold ${item.stage === activeStage ? "text-white" : "text-slate-950 dark:text-slate-50"}`}>
                {index + 1}. {item.label}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wide ${
                  item.stage === activeStage
                    ? "bg-white text-sky-800"
                    : item.done
                      ? "bg-emerald-100 text-emerald-800 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
                      : "bg-amber-100 text-amber-900 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
                }`}
              >
                {item.stage === activeStage ? (locale === "en" ? "viewing" : "viendo") : item.done ? "ok" : locale === "en" ? "pending" : "pendiente"}
              </span>
            </div>
            <p className={`mt-2 text-sm leading-6 ${item.stage === activeStage ? "text-sky-100" : "text-slate-600 dark:text-slate-300"}`}>
              {item.detail}
            </p>
          </a>
        ))}
      </div>
    </section>
  );
}

function ActionTile({
  title,
  value,
  detail,
  href,
  tone,
  ctaLabel = "Abrir",
}: {
  title: string;
  value: string;
  detail: string;
  href: string;
  tone: "good" | "warn" | "neutral";
  ctaLabel?: string;
}) {
  const valueClass =
    tone === "good"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : "text-slate-950 dark:text-slate-50";
  const linkClass = tone === "good" ? "bg-emerald-600 text-white hover:bg-emerald-500" : "bg-sky-600 text-white hover:bg-sky-500";

  return (
    <article className="rounded-[1.7rem] border border-white/70 bg-white/85 p-5 shadow-card dark:border-slate-700/70 dark:bg-slate-900/90">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-950 dark:text-slate-50">{title}</p>
          <p className="mt-2 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">{detail}</p>
        </div>
        <span className={`text-3xl font-semibold tracking-tight ${valueClass}`}>{value}</span>
      </div>
      <a className={`mt-4 inline-flex rounded-full px-4 py-2 text-sm font-semibold ${linkClass}`} href={href}>
        {ctaLabel}
      </a>
    </article>
  );
}

function detectLocale(acceptLanguage: string | null): Locale {
  return acceptLanguage?.toLowerCase().startsWith("en") ? "en" : "es";
}

function parseUiFeedback(raw: string | undefined): UiFeedback | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as UiFeedback;
    if (!parsed?.message || typeof parsed.createdAt !== "number") {
      return null;
    }

    if (Date.now() - parsed.createdAt > 1000 * 60 * 10) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function getUiCopy(locale: Locale) {
  if (locale === "en") {
    return {
      nav: {
        home: "Home",
        setup: "Setup",
        jobs: "Jobs",
        automation: "Automation",
        history: "History",
      },
      jobsRail: {
        eyebrow: "Jobs in steps",
        copy: "Importing, browsing, and resolving review cases now live in separate blocks so this page does not feel endless.",
      },
      fields: {
        source: "Source",
        title: "Title",
        company: "Company",
        location: "Location",
      },
      manualImport: {
        eyebrow: "Secondary option",
        title: "Adding a job manually is optional",
        copy: "This is now a secondary path for one-off tests. In normal use, the app should search for you automatically.",
        empty: "Save your profile, preferences, and CVs first to unlock job evaluation.",
        summary: "Open manual job import",
        secondary: "Useful for edge cases, private links, or one specific role you want to inspect. You should not need this for normal use.",
        jobId: "Job ID",
        titlePlaceholder: "Junior Python Automation Analyst",
        locationPlaceholder: "Remote - LATAM",
        mode: "Work mode",
        remote: "remote",
        hybrid: "hybrid",
        onsite: "on-site",
        unknown: "unknown",
        seniority: "Seniority",
        junior: "junior",
        semiLow: "lower mid-level",
        semi: "mid-level",
        seniorLabel: "senior",
        applyType: "Apply type",
        direct: "direct",
        externalShort: "short external",
        externalLong: "long external",
        employmentType: "Employment type",
        employmentPlaceholder: "full-time",
        salary: "Salary",
        salaryPlaceholder: "USD 1500 - 2000",
        languageRequirement: "Language requirement",
        languagePlaceholder: "Intermediate English or above",
        description: "Description",
        descriptionPlaceholder: "Python, SQL, automation, reporting, operations, remote, direct application...",
        evaluate: "Evaluate job",
      },
      ingestion: {
        eyebrow: "Import",
        title: "The app can search for you",
        copy: "Use your target roles to generate initial searches, scan results, and score what it finds. If you want, you can still paste a manual URL.",
        recommendedTitle: "Recommended automatic start",
        recommendedCopy: "Generate initial searches from your real profile and run the first batch without pasting jobs one by one.",
        recommendedCta: "Generate and run searches",
        limit: "Limit",
        searchUrl: "Search URL",
        importCta: "Import jobs",
      },
      savedSearches: {
        eyebrow: "Saved searches",
        title: "Reusable sources",
        copy: "Save your searches once so you can bring in fresh jobs again without repeating setup.",
        summary: "Save search",
        label: "Label",
        labelPlaceholder: "LinkedIn Python remote LATAM",
        runLimit: "Limit per run",
        active: "Keep active for future runs",
        notes: "Notes",
        notesPlaceholder: "Remote only, Python, automation, avoid senior roles.",
        testActive: "Test active ones",
      },
      open: "Open",
    };
  }

  return {
    nav: {
      home: "Inicio",
      setup: "Configurar",
      jobs: "Vacantes",
      automation: "Automatizacion",
      history: "Historial",
    },
    jobsRail: {
      eyebrow: "Vacantes por partes",
      copy: "Importar, ver la lista y resolver revision ahora viven en bloques separados para que no tengas una sola pantalla interminable.",
    },
    fields: {
      source: "Fuente",
      title: "Titulo",
      company: "Empresa",
      location: "Ubicacion",
    },
    manualImport: {
      eyebrow: "Opcion secundaria",
      title: "Cargar una vacante manual es opcional",
      copy: "La deje como camino secundario para pruebas puntuales. En el uso normal, la app deberia salir a buscar por vos.",
      empty: "Primero guarda perfil, preferencias y CVs para habilitar la evaluacion de vacantes.",
      summary: "Abrir carga manual",
      secondary: "Sirve para casos raros, links privados o una vacante puntual que quieras inspeccionar. No hace falta para el uso normal.",
      jobId: "ID de la vacante",
      titlePlaceholder: "Junior Python Automation Analyst",
      locationPlaceholder: "Remoto - LATAM",
      mode: "Modalidad",
      remote: "remoto",
      hybrid: "hibrido",
      onsite: "presencial",
      unknown: "sin dato",
      seniority: "Seniority",
      junior: "junior",
      semiLow: "semi-senior bajo",
      semi: "semi-senior",
      seniorLabel: "senior",
      applyType: "Tipo de apply",
      direct: "directo",
      externalShort: "externo corto",
      externalLong: "externo largo",
      employmentType: "Tipo de empleo",
      employmentPlaceholder: "tiempo completo",
      salary: "Salario",
      salaryPlaceholder: "USD 1500 - 2000",
      languageRequirement: "Requisito de idioma",
      languagePlaceholder: "Ingles intermedio o superior",
      description: "Descripcion",
      descriptionPlaceholder: "Python, SQL, automatizacion, reportes, operaciones, remoto, postulacion directa...",
      evaluate: "Evaluar vacante",
    },
    ingestion: {
      eyebrow: "Importar",
      title: "La app puede salir a buscar por vos",
      copy: "Usa tus roles objetivo para generar busquedas iniciales, recorrer resultados y puntuar lo que encuentre. Si quieres, tambien puedes pegar una URL manual.",
      recommendedTitle: "Arranque automatico recomendado",
      recommendedCopy: "Genera busquedas iniciales desde tu perfil real y corre la primera tanda sin que tengas que pegar vacantes una por una.",
      recommendedCta: "Generar y correr busquedas",
      limit: "Limite",
      searchUrl: "URL de busqueda",
      importCta: "Importar vacantes",
    },
    savedSearches: {
      eyebrow: "Busquedas guardadas",
      title: "Fuentes listas para reutilizar",
      copy: "Guarda tus busquedas una sola vez para volver a traer vacantes sin repetir pasos.",
      summary: "Guardar busqueda",
      label: "Etiqueta",
      labelPlaceholder: "LinkedIn Python remoto LATAM",
      runLimit: "Limite por corrida",
      active: "Activa para corridas futuras",
      notes: "Notas",
      notesPlaceholder: "Solo remoto, Python, automatizacion, evitar senior.",
      testActive: "Probar activas",
    },
    open: "Abrir",
  };
}

function MetricBar({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  const width = Math.max(8, Math.round((value / total) * 100));

  return (
    <div className="rounded-[1.4rem] border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-slate-900">{label}</span>
        <span className="text-slate-500">{value}</span>
      </div>
      <div className="mt-3 h-2 rounded-full bg-slate-200">
        <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function FeatureCard({
  title,
  body,
}: {
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50/70 p-4">
      <p className="text-sm font-semibold text-slate-950">{title}</p>
      <p className="mt-1 text-sm leading-6 text-slate-600">{body}</p>
    </div>
  );
}

function DoctorStatusPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "good" | "warn" | "error";
}) {
  const className =
    tone === "good"
      ? "bg-emerald-100 text-emerald-800"
      : tone === "warn"
        ? "bg-amber-100 text-amber-900"
        : "bg-rose-100 text-rose-800";

  return (
    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${className}`}>
      {label} {value}
    </span>
  );
}

function DoctorRow({
  label,
  status,
  detail,
}: {
  label: string;
  status: string;
  detail: string;
}) {
  const dotClass = status === "ok" ? "bg-emerald-500" : status === "warn" ? "bg-amber-500" : "bg-rose-500";
  const textClass = status === "ok" ? "text-emerald-800" : status === "warn" ? "text-amber-900" : "text-rose-800";
  const statusLabel = status === "ok" ? "ok" : status === "warn" ? "atencion" : "error";

  return (
    <article className="flex flex-col gap-3 rounded-[1.2rem] border border-slate-200 bg-slate-50/70 px-4 py-4 md:flex-row md:items-start md:justify-between">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
          <p className="text-sm font-semibold text-slate-950">{label}</p>
        </div>
        <p className="text-sm leading-6 text-slate-600">{detail}</p>
      </div>
      <span className={`inline-flex self-start rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-wide ${textClass}`}>
        {statusLabel}
      </span>
    </article>
  );
}
