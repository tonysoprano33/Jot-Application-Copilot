import { db } from "@/lib/db";
import { upsertJobAndScore } from "@/lib/job-pipeline";
import { serializeStringList } from "@/lib/profile";

type SampleJobSeed = {
  sourceName: "LinkedIn" | "Get on Board";
  sourceJobId: string;
  title: string;
  company: string;
  location?: string;
  workMode: "remote" | "hybrid" | "on-site" | "unknown";
  seniority: "junior" | "semi-senior bajo" | "semi-senior" | "senior" | "unknown";
  employmentType?: string;
  salaryText?: string;
  languageRequirement?: string;
  applyType: "easy_apply" | "external_short" | "external_long" | "unknown";
  description: string;
  url: string;
  score: {
    fitScore: number;
    technicalRisk: number;
    englishRisk: number;
    confidence: number;
    decision: "APPLY" | "REVIEW" | "SKIP";
    reason: string;
    recommendedCvKey: "automation:en" | "automation:es" | "data:en" | "data:es";
  };
  application?: {
    id: string;
    status: string;
    platform: string;
    appliedAt?: Date;
    decisionReason: string;
    finalNotes?: string;
    cvKey: "automation:en" | "automation:es" | "data:en" | "data:es";
    answers?: Array<{
      id: string;
      questionText: string;
      answerText: string;
      answerType: string;
    }>;
  };
};

export async function seedSampleWorkspace() {
  await clearSampleWorkspace();

  const profile = await db.profile.upsert({
    where: {
      email: "demo@jobcopilot.local",
    },
    update: {
      name: "Sofia Demo",
      location: "Buenos Aires",
      country: "Argentina",
      englishLevel: "intermediate",
      linkedinUrl: "https://linkedin.com/in/sofia-demo",
      githubUrl: "https://github.com/sofia-demo",
      portfolioUrl: "https://sofia-demo.dev",
      summary:
        "Perfil de ejemplo para entender el flujo completo: automatizacion, operaciones, analisis de datos y tooling interno.",
    },
    create: {
      id: "sample-profile",
      name: "Sofia Demo",
      email: "demo@jobcopilot.local",
      location: "Buenos Aires",
      country: "Argentina",
      englishLevel: "intermediate",
      linkedinUrl: "https://linkedin.com/in/sofia-demo",
      githubUrl: "https://github.com/sofia-demo",
      portfolioUrl: "https://sofia-demo.dev",
      summary:
        "Perfil de ejemplo para entender el flujo completo: automatizacion, operaciones, analisis de datos y tooling interno.",
    },
  });

  await db.profilePreference.upsert({
    where: {
      profileId: profile.id,
    },
    update: {
      remoteOnly: true,
      allowHybrid: false,
      maxSeniority: "semi-senior bajo",
      minSalaryUsd: 1300,
      preferredRolesJson: serializeStringList(["automation analyst", "operations analyst", "data operations"]),
      preferredCompaniesJson: serializeStringList(["Northstar Ops", "Southgrid Systems", "Get on Board Labs"]),
      blockedCompaniesJson: serializeStringList(["Atlas Infra"]),
      blockedKeywordsJson: serializeStringList(["staff", "principal", "architect"]),
      preferredKeywordsJson: serializeStringList(["python", "automation", "sql", "reporting"]),
      blockedCountriesJson: serializeStringList(["United States"]),
      notes: "Workspace de ejemplo para explorar scoring, revision y auto-apply sin usar datos reales.",
    },
    create: {
      id: "sample-preference",
      profileId: profile.id,
      remoteOnly: true,
      allowHybrid: false,
      maxSeniority: "semi-senior bajo",
      minSalaryUsd: 1300,
      preferredRolesJson: serializeStringList(["automation analyst", "operations analyst", "data operations"]),
      preferredCompaniesJson: serializeStringList(["Northstar Ops", "Southgrid Systems", "Get on Board Labs"]),
      blockedCompaniesJson: serializeStringList(["Atlas Infra"]),
      blockedKeywordsJson: serializeStringList(["staff", "principal", "architect"]),
      preferredKeywordsJson: serializeStringList(["python", "automation", "sql", "reporting"]),
      blockedCountriesJson: serializeStringList(["United States"]),
      notes: "Workspace de ejemplo para explorar scoring, revision y auto-apply sin usar datos reales.",
    },
  });

  await db.automationSettings.upsert({
    where: {
      profileId: profile.id,
    },
    update: {
      dryRun: true,
      headless: true,
      autopilotEnabled: false,
      autopilotExecuteApply: false,
      autopilotIntervalMinutes: 20,
      phoneNumber: "+54 11 5555 0101",
      expectedSalary: "USD 1300 - 1800 segun alcance y modalidad.",
      workAuthorization: "Autorizada para trabajar en mi ubicacion actual.",
      noticePeriod: "Inicio flexible con aviso razonable.",
      coverLetter: "Me interesa el rol por el foco en automatizacion, procesos y mejora operativa.",
      linkedInHeadline: "Automation, operations and data tooling.",
      yearsPython: "2",
      yearsSql: "2",
      yearsExcel: "4",
      willingToRelocate: "Depende del alcance del rol.",
      contractorPreference: "Abierta segun condiciones.",
      sponsorshipNeeded: "No",
    },
    create: {
      id: "sample-automation",
      profileId: profile.id,
      dryRun: true,
      headless: true,
      autopilotEnabled: false,
      autopilotExecuteApply: false,
      autopilotIntervalMinutes: 20,
      phoneNumber: "+54 11 5555 0101",
      expectedSalary: "USD 1300 - 1800 segun alcance y modalidad.",
      workAuthorization: "Autorizada para trabajar en mi ubicacion actual.",
      noticePeriod: "Inicio flexible con aviso razonable.",
      coverLetter: "Me interesa el rol por el foco en automatizacion, procesos y mejora operativa.",
      linkedInHeadline: "Automation, operations and data tooling.",
      yearsPython: "2",
      yearsSql: "2",
      yearsExcel: "4",
      willingToRelocate: "Depende del alcance del rol.",
      contractorPreference: "Abierta segun condiciones.",
      sponsorshipNeeded: "No",
    },
  });

  const projectSeeds = [
    {
      id: "sample-project-ops-console",
      name: "Ops Automation Console",
      category: "automation",
      summary: "Panel interno para ejecutar tareas operativas repetitivas, controlar corridas y reducir trabajo manual.",
      stack: "Python, Playwright, SQL, Dash",
      evidence: "Bajo tiempos manuales y ordeno ejecuciones repetitivas con un mismo flujo.",
      priority: 9,
      url: "https://github.com/sofia-demo/ops-automation-console",
    },
    {
      id: "sample-project-data-monitor",
      name: "Data Quality Monitor",
      category: "data",
      summary: "Sistema para revisar calidad de datos, detectar inconsistencias y producir alertas accionables para equipos operativos.",
      stack: "Python, SQL, Pandas",
      evidence: "Generaba chequeos recurrentes y alertas claras para corregir problemas antes de impactar operaciones.",
      priority: 8,
      url: "https://github.com/sofia-demo/data-quality-monitor",
    },
  ] as const;

  for (const seed of projectSeeds) {
    await db.project.upsert({
      where: { id: seed.id },
      update: {
        profileId: profile.id,
        name: seed.name,
        category: seed.category,
        summary: seed.summary,
        stack: seed.stack,
        evidence: seed.evidence,
        priority: seed.priority,
        url: seed.url,
      },
      create: {
        id: seed.id,
        profileId: profile.id,
        name: seed.name,
        category: seed.category,
        summary: seed.summary,
        stack: seed.stack,
        evidence: seed.evidence,
        priority: seed.priority,
        url: seed.url,
      },
    });
  }

  const answerTemplateSeeds = [
    { key: "salary", label: "Salario esperado", value: "Depende del alcance, modalidad y responsabilidad real del rol." },
    { key: "availability", label: "Disponibilidad", value: "Disponibilidad flexible para coordinar inicio con aviso razonable." },
    { key: "english", label: "Ingles", value: "Nivel operativo para documentacion, herramientas y conversaciones de trabajo no excesivamente avanzadas." },
    { key: "python_years", label: "Python", value: "Experiencia aplicando Python en automatizacion, tooling interno y tareas operativas." },
    { key: "project_story", label: "Proyecto relevante", value: "Experiencia en automatizacion y control operativo con proyectos orientados a reducir trabajo manual." },
  ] as const;

  for (const seed of answerTemplateSeeds) {
    await db.answerTemplate.upsert({
      where: {
        profileId_key: {
          profileId: profile.id,
          key: seed.key,
        },
      },
      update: {
        label: seed.label,
        value: seed.value,
      },
      create: {
        profileId: profile.id,
        key: seed.key,
        label: seed.label,
        value: seed.value,
      },
    });
  }

  const cvSeeds = [
    { id: "sample-cv-automation-en", label: "automation en", language: "en", track: "automation", filePath: "public/cvs/automation-en.pdf", isDefault: true },
    { id: "sample-cv-automation-es", label: "automation es", language: "es", track: "automation", filePath: "public/cvs/automation-es.pdf", isDefault: false },
    { id: "sample-cv-data-en", label: "data en", language: "en", track: "data", filePath: "public/cvs/data-en.pdf", isDefault: false },
    { id: "sample-cv-data-es", label: "data es", language: "es", track: "data", filePath: "public/cvs/data-es.pdf", isDefault: false },
  ] as const;

  for (const seed of cvSeeds) {
    await db.cvVariant.upsert({
      where: { id: seed.id },
      update: {
        profileId: profile.id,
        label: seed.label,
        language: seed.language,
        track: seed.track,
        filePath: seed.filePath,
        isDefault: seed.isDefault,
      },
      create: {
        id: seed.id,
        profileId: profile.id,
        label: seed.label,
        language: seed.language,
        track: seed.track,
        filePath: seed.filePath,
        isDefault: seed.isDefault,
      },
    });
  }

  const cvVariants = await db.cvVariant.findMany({
    where: {
      profileId: profile.id,
    },
  });
  const cvByKey = Object.fromEntries(
    cvVariants.map((variant) => [`${variant.track}:${variant.language}`, variant]),
  ) as Record<string, (typeof cvVariants)[number] | undefined>;

  const linkedIn = await db.jobSource.upsert({
    where: { name: "LinkedIn" },
    update: { baseUrl: "https://www.linkedin.com", isActive: true },
    create: { name: "LinkedIn", baseUrl: "https://www.linkedin.com", isActive: true },
  });

  const getOnBoard = await db.jobSource.upsert({
    where: { name: "Get on Board" },
    update: { baseUrl: "https://www.getonbrd.com", isActive: true },
    create: { name: "Get on Board", baseUrl: "https://www.getonbrd.com", isActive: true },
  });

  const savedSearchSeeds = [
    {
      sourceId: linkedIn.id,
      label: "LinkedIn Automation LATAM",
      searchUrl: "https://www.linkedin.com/jobs/search/?keywords=automation%20analyst&f_WT=2",
      notes: "Busqueda de ejemplo para roles operativos y remotos.",
      lastStatus: "completed",
      lastResultCount: 12,
      lastNewJobs: 3,
      lastApplyCount: 1,
      lastReviewCount: 1,
      lastSkipCount: 1,
    },
    {
      sourceId: getOnBoard.id,
      label: "Get on Board Data Ops",
      searchUrl: "https://www.getonbrd.com/jobs?search=data%20operations",
      notes: "Busqueda de ejemplo con foco en data ops y reporting.",
      lastStatus: "completed",
      lastResultCount: 9,
      lastNewJobs: 2,
      lastApplyCount: 1,
      lastReviewCount: 1,
      lastSkipCount: 0,
    },
  ] as const;

  for (const seed of savedSearchSeeds) {
    await db.savedSearch.upsert({
      where: {
        sourceId_searchUrl: {
          sourceId: seed.sourceId,
          searchUrl: seed.searchUrl,
        },
      },
      update: {
        label: seed.label,
        resultLimit: 8,
        isActive: true,
        notes: seed.notes,
        lastRunAt: hoursAgo(3),
        lastStatus: seed.lastStatus,
        lastResultCount: seed.lastResultCount,
        lastNewJobs: seed.lastNewJobs,
        lastApplyCount: seed.lastApplyCount,
        lastReviewCount: seed.lastReviewCount,
        lastSkipCount: seed.lastSkipCount,
        lastError: null,
      },
      create: {
        sourceId: seed.sourceId,
        label: seed.label,
        searchUrl: seed.searchUrl,
        resultLimit: 8,
        isActive: true,
        notes: seed.notes,
        lastRunAt: hoursAgo(3),
        lastStatus: seed.lastStatus,
        lastResultCount: seed.lastResultCount,
        lastNewJobs: seed.lastNewJobs,
        lastApplyCount: seed.lastApplyCount,
        lastReviewCount: seed.lastReviewCount,
        lastSkipCount: seed.lastSkipCount,
        lastError: null,
      },
    });
  }

  const jobSeeds: SampleJobSeed[] = [
    {
      sourceName: "LinkedIn",
      sourceJobId: "sample-linkedin-automation-1",
      title: "Junior Python Automation Analyst",
      company: "Northstar Ops",
      location: "Remote LATAM",
      workMode: "remote",
      seniority: "junior",
      employmentType: "full-time",
      salaryText: "USD 1400 - 1700",
      languageRequirement: "English B2 for async collaboration",
      applyType: "easy_apply",
      description: "Rol orientado a automatizar tareas internas, reporting operativo y soporte a equipos con Python, SQL y herramientas internas.",
      url: "https://www.linkedin.com/jobs/view/sample-linkedin-automation-1",
      score: {
        fitScore: 8.8,
        technicalRisk: 2.8,
        englishRisk: 3.4,
        confidence: 8.1,
        decision: "APPLY",
        reason: "Buen fit tecnico, remoto real y friccion baja. CV sugerido: automation en.",
        recommendedCvKey: "automation:en",
      },
    },
    {
      sourceName: "Get on Board",
      sourceJobId: "sample-gob-data-ops-1",
      title: "Data Operations Assistant",
      company: "Get on Board Labs",
      location: "Remote LATAM",
      workMode: "remote",
      seniority: "semi-senior bajo",
      employmentType: "full-time",
      salaryText: "USD 1200 - 1500",
      languageRequirement: "English intermediate with some client exposure",
      applyType: "external_short",
      description: "Posicion para reporting, data QA, seguimiento operativo y mejora de procesos con SQL, planillas y automatizaciones livianas.",
      url: "https://www.getonbrd.com/jobs/sample-gob-data-ops-1",
      score: {
        fitScore: 6.9,
        technicalRisk: 4.2,
        englishRisk: 6.1,
        confidence: 6.3,
        decision: "REVIEW",
        reason: "Buen match operativo, pero conviene revisar el grado real de exposicion en ingles antes de aplicar.",
        recommendedCvKey: "data:en",
      },
      application: {
        id: "sample-application-review",
        status: "review_ready",
        platform: "Get on Board",
        decisionReason: "La vacante tiene potencial, pero el flujo pidio una validacion humana antes del envio final.",
        finalNotes: "Quedo frenada antes del submit final para revisar ingles y respuesta abierta.",
        cvKey: "data:en",
        answers: [
          {
            id: "sample-answer-review-1",
            questionText: "Tell us about a relevant project",
            answerText: "Automatice tareas operativas y reporting interno con Python, SQL y tooling liviano para reducir trabajo manual.",
            answerType: "textarea",
          },
        ],
      },
    },
    {
      sourceName: "LinkedIn",
      sourceJobId: "sample-linkedin-senior-1",
      title: "Senior Platform Engineer",
      company: "Atlas Infra",
      location: "Remote US",
      workMode: "remote",
      seniority: "senior",
      employmentType: "full-time",
      salaryText: "USD 5000+",
      languageRequirement: "Advanced English C1",
      applyType: "easy_apply",
      description: "Puesto senior con foco en arquitectura de plataformas, kubernetes, system design y ownership tecnico amplio.",
      url: "https://www.linkedin.com/jobs/view/sample-linkedin-senior-1",
      score: {
        fitScore: 3.4,
        technicalRisk: 8.9,
        englishRisk: 6.4,
        confidence: 4.6,
        decision: "SKIP",
        reason: "Seniority fuera de rango y stack demasiado senior para aplicar con confianza.",
        recommendedCvKey: "automation:en",
      },
    },
    {
      sourceName: "LinkedIn",
      sourceJobId: "sample-linkedin-automation-2",
      title: "Operations Automation Associate",
      company: "Southgrid Systems",
      location: "Remote LATAM",
      workMode: "remote",
      seniority: "junior",
      employmentType: "contract",
      salaryText: "USD 1500",
      languageRequirement: "English basic to intermediate",
      applyType: "easy_apply",
      description: "Rol de automatizacion de tareas operativas, mejora continua y soporte con scripts de Python, tableros y procesos internos.",
      url: "https://www.linkedin.com/jobs/view/sample-linkedin-automation-2",
      score: {
        fitScore: 8.5,
        technicalRisk: 2.9,
        englishRisk: 2.7,
        confidence: 8.2,
        decision: "APPLY",
        reason: "Muy buen fit con automatizacion operativa y friccion baja para postular.",
        recommendedCvKey: "automation:en",
      },
      application: {
        id: "sample-application-submitted",
        status: "submitted",
        platform: "LinkedIn",
        appliedAt: hoursAgo(6),
        decisionReason: "Vacante alineada con el perfil y ya enviada en modo de ejemplo.",
        finalNotes: "La postulacion llego a confirmacion final sin bloqueos.",
        cvKey: "automation:en",
        answers: [
          {
            id: "sample-answer-submitted-1",
            questionText: "Expected salary",
            answerText: "USD 1300 - 1800 depending on scope and modality.",
            answerType: "text",
          },
        ],
      },
    },
  ];

  const jobBySeedId = new Map<string, string>();

  for (const seed of jobSeeds) {
    const { job } = await upsertJobAndScore({
      sourceName: seed.sourceName,
      sourceJobId: seed.sourceJobId,
      title: seed.title,
      company: seed.company,
      location: seed.location,
      workMode: seed.workMode,
      seniority: seed.seniority,
      employmentType: seed.employmentType,
      salaryText: seed.salaryText,
      languageRequirement: seed.languageRequirement,
      applyType: seed.applyType,
      description: seed.description,
      url: seed.url,
    });

    jobBySeedId.set(seed.sourceJobId, job.id);

    const recommendedCv = cvByKey[seed.score.recommendedCvKey];
    await db.jobScore.upsert({
      where: {
        jobId_profileId: {
          jobId: job.id,
          profileId: profile.id,
        },
      },
      update: {
        fitScore: seed.score.fitScore,
        technicalRisk: seed.score.technicalRisk,
        englishRisk: seed.score.englishRisk,
        confidence: seed.score.confidence,
        recommendedCvVariantId: recommendedCv?.id ?? null,
        decision: seed.score.decision,
        reason: seed.score.reason,
        manualDecision: null,
        manualDecisionReason: null,
        manualDecisionAt: null,
      },
      create: {
        jobId: job.id,
        profileId: profile.id,
        fitScore: seed.score.fitScore,
        technicalRisk: seed.score.technicalRisk,
        englishRisk: seed.score.englishRisk,
        confidence: seed.score.confidence,
        recommendedCvVariantId: recommendedCv?.id ?? null,
        decision: seed.score.decision,
        reason: seed.score.reason,
      },
    });

    if (seed.application) {
      const application = seed.application;
      const applicationCv = cvByKey[application.cvKey];
      await db.application.upsert({
        where: {
          id: application.id,
        },
        update: {
          jobId: job.id,
          profileId: profile.id,
          cvVariantId: applicationCv?.id ?? null,
          status: application.status,
          platform: application.platform,
          appliedAt: application.appliedAt ?? null,
          decisionReason: application.decisionReason,
          finalNotes: application.finalNotes ?? null,
        },
        create: {
          id: application.id,
          jobId: job.id,
          profileId: profile.id,
          cvVariantId: applicationCv?.id ?? null,
          status: application.status,
          platform: application.platform,
          appliedAt: application.appliedAt ?? null,
          decisionReason: application.decisionReason,
          finalNotes: application.finalNotes ?? null,
        },
      });

      await db.applicationAnswer.deleteMany({
        where: {
          applicationId: application.id,
        },
      });

      if (application.answers?.length) {
        await db.applicationAnswer.createMany({
          data: application.answers.map((answer) => ({
            id: answer.id,
            applicationId: application.id,
            questionText: answer.questionText,
            answerText: answer.answerText,
            answerType: answer.answerType,
          })),
        });
      }
    }
  }

  const runSeeds = [
    {
      id: "sample-run-ingestion",
      mode: "ingestion",
      startedAt: hoursAgo(3.2),
      finishedAt: hoursAgo(3.1),
      status: "completed",
      jobsScanned: 12,
      jobsApplied: 0,
      jobsSkipped: 1,
      jobsReview: 1,
      logs: [
        {
          id: "sample-runlog-ingestion-1",
          jobSeedId: "sample-linkedin-automation-1",
          step: "runner",
          status: "completed",
          message: "Importo una vacante con muy buen fit para automation.",
        },
        {
          id: "sample-runlog-ingestion-2",
          jobSeedId: "sample-gob-data-ops-1",
          step: "score",
          status: "completed",
          message: "La vacante quedo en revision por exposicion de ingles y respuesta abierta.",
        },
      ],
    },
    {
      id: "sample-run-autoapply",
      mode: "auto_apply",
      startedAt: hoursAgo(1.5),
      finishedAt: hoursAgo(1.4),
      status: "completed",
      jobsScanned: 2,
      jobsApplied: 1,
      jobsSkipped: 0,
      jobsReview: 1,
      logs: [
        {
          id: "sample-runlog-apply-1",
          jobSeedId: "sample-linkedin-automation-2",
          step: "submit",
          status: "submitted",
          message: "La postulacion de ejemplo llego al submit final.",
        },
        {
          id: "sample-runlog-apply-2",
          jobSeedId: "sample-gob-data-ops-1",
          step: "guard",
          status: "review_ready",
          message: "Se freno el envio para revisar una respuesta abierta antes de seguir.",
        },
      ],
    },
  ] as const;

  for (const seed of runSeeds) {
    await db.run.upsert({
      where: {
        id: seed.id,
      },
      update: {
        mode: seed.mode,
        startedAt: seed.startedAt,
        finishedAt: seed.finishedAt,
        status: seed.status,
        jobsScanned: seed.jobsScanned,
        jobsApplied: seed.jobsApplied,
        jobsSkipped: seed.jobsSkipped,
        jobsReview: seed.jobsReview,
      },
      create: {
        id: seed.id,
        mode: seed.mode,
        startedAt: seed.startedAt,
        finishedAt: seed.finishedAt,
        status: seed.status,
        jobsScanned: seed.jobsScanned,
        jobsApplied: seed.jobsApplied,
        jobsSkipped: seed.jobsSkipped,
        jobsReview: seed.jobsReview,
      },
    });

    await db.runLog.deleteMany({
      where: {
        runId: seed.id,
      },
    });

    await db.runLog.createMany({
      data: seed.logs.map((log) => ({
        id: log.id,
        runId: seed.id,
        jobId: jobBySeedId.get(log.jobSeedId) ?? null,
        step: log.step,
        status: log.status,
        message: log.message,
      })),
    });
  }

  return {
    profileId: profile.id,
    jobsCount: jobSeeds.length,
  };
}

export async function clearSampleWorkspace() {
  await db.runLog.deleteMany({
    where: {
      runId: {
        in: ["sample-run-ingestion", "sample-run-autoapply"],
      },
    },
  });

  await db.run.deleteMany({
    where: {
      id: {
        in: ["sample-run-ingestion", "sample-run-autoapply"],
      },
    },
  });

  await db.savedSearch.deleteMany({
    where: {
      searchUrl: {
        in: [
          "https://www.linkedin.com/jobs/search/?keywords=automation%20analyst&f_WT=2",
          "https://www.getonbrd.com/jobs?search=data%20operations",
        ],
      },
    },
  });

  await db.job.deleteMany({
    where: {
      sourceJobId: {
        in: [
          "sample-linkedin-automation-1",
          "sample-gob-data-ops-1",
          "sample-linkedin-senior-1",
          "sample-linkedin-automation-2",
        ],
      },
    },
  });

  await db.profile.deleteMany({
    where: {
      OR: [
        { id: "sample-profile" },
        { email: "demo@jobcopilot.local" },
      ],
    },
  });
}

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}
