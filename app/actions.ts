"use server";

import { mkdir } from "node:fs/promises";
import { revalidatePath } from "next/cache";
import { runAutoApply } from "@/lib/automation/runner";
import { deleteStoredCvIfManaged, storeCvUpload } from "@/lib/cv-storage";
import { db } from "@/lib/db";
import { parseIngestForm } from "@/lib/ingestion/types";
import { runIngestion } from "@/lib/ingestion/runner";
import { runSavedSearch, runActiveSavedSearches } from "@/lib/ingestion/saved-searches";
import { upsertJobAndScore } from "@/lib/job-pipeline";
import { parseJobForm } from "@/lib/jobs";
import { applyManualDecisionOverride } from "@/lib/manual-decision";
import {
  parseAutomationSettingsForm,
  parseAnswerTemplateForm,
  parseCvVariantForm,
  parsePreferenceForm,
  parseProfileForm,
  parseProjectForm,
  serializeStringList,
} from "@/lib/profile";
import { evaluateJob, jobToScoringInput } from "@/lib/scoring";
import { parseSavedSearchForm } from "@/lib/search-sources";
import { encryptSecret, looksEncrypted } from "@/lib/secret-box";
import { recoverStaleStartedApplications } from "@/lib/stale-applications";
import { runOperationCycle } from "@/lib/operations/cycle";
import { installAutomationBrowser, prepareLocalWorkspace } from "@/lib/local-workspace";
import { bootstrapRecommendedSavedSearches } from "@/lib/saved-search-bootstrap";
import { clearSampleWorkspace, seedSampleWorkspace } from "@/lib/sample-workspace";

type ManualDecision = "APPLY" | "REVIEW" | "SKIP";

export async function saveProfile(formData: FormData) {
  const input = parseProfileForm(formData);

  await db.profile.upsert({
    where: {
      id: input.profileId ?? "__new__",
    },
    update: {
      name: input.name,
      email: input.email,
      location: input.location,
      country: input.country,
      englishLevel: input.englishLevel,
      linkedinUrl: input.linkedinUrl || null,
      githubUrl: input.githubUrl || null,
      portfolioUrl: input.portfolioUrl || null,
      summary: input.summary,
    },
    create: {
      name: input.name,
      email: input.email,
      location: input.location,
      country: input.country,
      englishLevel: input.englishLevel,
      linkedinUrl: input.linkedinUrl || null,
      githubUrl: input.githubUrl || null,
      portfolioUrl: input.portfolioUrl || null,
      summary: input.summary,
    },
  });

  revalidatePath("/");
}

export async function savePreference(formData: FormData) {
  const input = parsePreferenceForm(formData);
  const preferredRolesJson = serializeStringList(input.preferredRoles);
  const preferredCompaniesJson = serializeStringList(input.preferredCompanies);
  const blockedCompaniesJson = serializeStringList(input.blockedCompanies);
  const blockedKeywordsJson = serializeStringList(input.blockedKeywords);
  const preferredKeywordsJson = serializeStringList(input.preferredKeywords);
  const blockedCountriesJson = serializeStringList(input.blockedCountries);

  await db.profilePreference.upsert({
    where: {
      profileId: input.profileId,
    },
    update: {
      remoteOnly: input.remoteOnly,
      allowHybrid: input.allowHybrid,
      maxSeniority: input.maxSeniority,
      minSalaryUsd: input.minSalaryUsd,
      preferredRolesJson,
      preferredCompaniesJson,
      blockedCompaniesJson,
      blockedKeywordsJson,
      preferredKeywordsJson,
      blockedCountriesJson,
      notes: input.notes,
    },
    create: {
      profileId: input.profileId,
      remoteOnly: input.remoteOnly,
      allowHybrid: input.allowHybrid,
      maxSeniority: input.maxSeniority,
      minSalaryUsd: input.minSalaryUsd,
      preferredRolesJson,
      preferredCompaniesJson,
      blockedCompaniesJson,
      blockedKeywordsJson,
      preferredKeywordsJson,
      blockedCountriesJson,
      notes: input.notes,
    },
  });

  revalidatePath("/");
}

export async function addCvVariant(formData: FormData) {
  const input = parseCvVariantForm(formData);
  const uploadedFile = formData.get("cvFile");
  let filePath = input.filePath ?? "";

  if (uploadedFile instanceof File && uploadedFile.size > 0) {
    filePath = await storeCvUpload(uploadedFile, input.label);
  }

  if (!filePath) {
    throw new Error("Upload a PDF CV or provide a file path.");
  }

  await mkdir("public/cvs/uploads", { recursive: true });

  if (input.isDefault) {
    await db.cvVariant.updateMany({
      where: { profileId: input.profileId },
      data: { isDefault: false },
    });
  }

  await db.cvVariant.create({
    data: {
      profileId: input.profileId,
      label: input.label,
      language: input.language,
      track: input.track,
      filePath,
      isDefault: input.isDefault,
    },
  });

  revalidatePath("/");
}

export async function addProject(formData: FormData) {
  const input = parseProjectForm(formData);

  await db.project.create({
    data: {
      profileId: input.profileId,
      name: input.name,
      category: input.category,
      summary: input.summary,
      stack: input.stack,
      evidence: input.evidence ?? null,
      priority: input.priority,
      url: input.url || null,
    },
  });

  revalidatePath("/");
}

export async function saveAutomationSettings(formData: FormData) {
  const input = parseAutomationSettingsForm(formData);
  const existing = await db.automationSettings.findUnique({
    where: {
      profileId: input.profileId,
    },
    select: {
      linkedInPassword: true,
    },
  });
  const preservedPassword =
    input.clearLinkedInPassword
      ? null
      : input.linkedInPassword
        ? encryptSecret(input.linkedInPassword)
        : existing?.linkedInPassword
          ? looksEncrypted(existing.linkedInPassword)
            ? existing.linkedInPassword
            : encryptSecret(existing.linkedInPassword)
          : null;

  await db.automationSettings.upsert({
    where: {
      profileId: input.profileId,
    },
    update: {
      linkedInEmail: input.linkedInEmail || null,
      linkedInPassword: preservedPassword,
      dryRun: input.dryRun,
      headless: input.headless,
      autopilotEnabled: input.autopilotEnabled,
      autopilotExecuteApply: input.autopilotExecuteApply,
      realApplyAcknowledged: input.realApplyAcknowledged,
      autopilotIntervalMinutes: input.autopilotIntervalMinutes,
      phoneNumber: input.phoneNumber ?? null,
      expectedSalary: input.expectedSalary ?? null,
      workAuthorization: input.workAuthorization ?? null,
      noticePeriod: input.noticePeriod ?? null,
      coverLetter: input.coverLetter ?? null,
      linkedInHeadline: input.linkedInHeadline ?? null,
      yearsPython: input.yearsPython ?? null,
      yearsSql: input.yearsSql ?? null,
      yearsExcel: input.yearsExcel ?? null,
      willingToRelocate: input.willingToRelocate ?? null,
      contractorPreference: input.contractorPreference ?? null,
      sponsorshipNeeded: input.sponsorshipNeeded ?? null,
    },
    create: {
      profileId: input.profileId,
      linkedInEmail: input.linkedInEmail || null,
      linkedInPassword: input.clearLinkedInPassword ? null : input.linkedInPassword ? encryptSecret(input.linkedInPassword) : null,
      dryRun: input.dryRun,
      headless: input.headless,
      autopilotEnabled: input.autopilotEnabled,
      autopilotExecuteApply: input.autopilotExecuteApply,
      realApplyAcknowledged: input.realApplyAcknowledged,
      autopilotIntervalMinutes: input.autopilotIntervalMinutes,
      phoneNumber: input.phoneNumber ?? null,
      expectedSalary: input.expectedSalary ?? null,
      workAuthorization: input.workAuthorization ?? null,
      noticePeriod: input.noticePeriod ?? null,
      coverLetter: input.coverLetter ?? null,
      linkedInHeadline: input.linkedInHeadline ?? null,
      yearsPython: input.yearsPython ?? null,
      yearsSql: input.yearsSql ?? null,
      yearsExcel: input.yearsExcel ?? null,
      willingToRelocate: input.willingToRelocate ?? null,
      contractorPreference: input.contractorPreference ?? null,
      sponsorshipNeeded: input.sponsorshipNeeded ?? null,
    },
  });

  revalidatePath("/");
}

export async function upsertAnswerTemplate(formData: FormData) {
  const input = parseAnswerTemplateForm(formData);

  await db.answerTemplate.upsert({
    where: {
      profileId_key: {
        profileId: input.profileId,
        key: input.key,
      },
    },
    update: {
      label: input.label,
      value: input.value,
    },
    create: {
      profileId: input.profileId,
      key: input.key,
      label: input.label,
      value: input.value,
    },
  });

  revalidatePath("/");
}

export async function deleteAnswerTemplate(formData: FormData) {
  const templateId = String(formData.get("templateId") ?? "");

  if (!templateId) {
    return;
  }

  await db.answerTemplate.delete({
    where: { id: templateId },
  });

  revalidatePath("/");
}

export async function deleteProject(formData: FormData) {
  const projectId = String(formData.get("projectId") ?? "");

  if (!projectId) {
    return;
  }

  await db.project.delete({
    where: { id: projectId },
  });

  revalidatePath("/");
}

export async function deleteCvVariant(formData: FormData) {
  const variantId = String(formData.get("variantId") ?? "");

  if (!variantId) {
    return;
  }

  const variant = await db.cvVariant.findUnique({
    where: { id: variantId },
    select: { filePath: true },
  });

  await db.cvVariant.delete({
    where: { id: variantId },
  });

  if (variant?.filePath) {
    await deleteStoredCvIfManaged(variant.filePath);
  }

  revalidatePath("/");
}

export async function createJob(formData: FormData) {
  const input = parseJobForm(formData);
  await upsertJobAndScore(input);

  revalidatePath("/");
}

export async function triggerAutoApply(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");

  if (!jobId) {
    throw new Error("Missing job id.");
  }

  try {
    await runAutoApply(jobId);
  } catch (error) {
    console.error("Auto-apply failed", error);
  }
  revalidatePath("/");
}

export async function rescoreJob(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  if (!jobId) {
    throw new Error("Missing job id.");
  }

  const profile = await db.profile.findFirst({
    include: {
      preference: true,
      cvVariants: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  const job = await db.job.findUnique({
    where: { id: jobId },
  });

  if (!profile || !job) {
    throw new Error("Missing profile or job.");
  }

  const result = evaluateJob(profile, jobToScoringInput(job));
  const existingScore = await db.jobScore.findFirst({
    where: {
      jobId,
      profileId: profile.id,
    },
    select: {
      id: true,
      manualDecision: true,
      manualDecisionReason: true,
      manualDecisionAt: true,
    },
  });
  const nextScore = applyManualDecisionOverride(result, existingScore ?? {});

  if (existingScore) {
    await db.jobScore.update({
      where: {
        id: existingScore.id,
      },
      data: {
        fitScore: nextScore.fitScore,
        technicalRisk: nextScore.technicalRisk,
        englishRisk: nextScore.englishRisk,
        confidence: nextScore.confidence,
        recommendedCvVariantId: nextScore.recommendedCvVariantId,
        decision: nextScore.decision,
        reason: nextScore.reason,
      },
    });
  } else {
    await db.jobScore.create({
      data: {
        jobId,
        profileId: profile.id,
        fitScore: nextScore.fitScore,
        technicalRisk: nextScore.technicalRisk,
        englishRisk: nextScore.englishRisk,
        confidence: nextScore.confidence,
        recommendedCvVariantId: nextScore.recommendedCvVariantId,
        decision: nextScore.decision,
        reason: nextScore.reason,
      },
    });
  }

  revalidatePath("/");
}

export async function overrideJobDecision(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  const decision = String(formData.get("decision") ?? "") as ManualDecision;
  const manualNote = String(formData.get("manualNote") ?? "").trim();

  if (!jobId) {
    throw new Error("Missing job id.");
  }

  if (!["APPLY", "REVIEW", "SKIP"].includes(decision)) {
    throw new Error("Invalid manual decision.");
  }

  const profile = await db.profile.findFirst({
    include: {
      preference: true,
      cvVariants: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  const job = await db.job.findUnique({
    where: { id: jobId },
  });

  if (!profile || !job) {
    throw new Error("Missing profile or job.");
  }

  const baseline = evaluateJob(profile, jobToScoringInput(job));
  const existingScore = await db.jobScore.findFirst({
    where: {
      jobId,
      profileId: profile.id,
    },
    select: {
      id: true,
      fitScore: true,
      technicalRisk: true,
      englishRisk: true,
      confidence: true,
      recommendedCvVariantId: true,
      decision: true,
      reason: true,
      manualDecision: true,
      manualDecisionReason: true,
      manualDecisionAt: true,
    },
  });

  const manualReason = manualNote || "Decision humana fijada desde dashboard.";
  const nextScore = applyManualDecisionOverride(
    {
      fitScore: Number(existingScore?.fitScore ?? baseline.fitScore),
      technicalRisk: Number(existingScore?.technicalRisk ?? baseline.technicalRisk),
      englishRisk: Number(existingScore?.englishRisk ?? baseline.englishRisk),
      confidence: Number(existingScore?.confidence ?? baseline.confidence),
      recommendedCvVariantId: existingScore?.recommendedCvVariantId ?? baseline.recommendedCvVariantId,
      decision,
      reason: baseline.reason,
    },
    {
      manualDecision: decision,
      manualDecisionReason: manualReason,
      manualDecisionAt: new Date(),
    },
  );

  const data = {
    fitScore: nextScore.fitScore,
    technicalRisk: nextScore.technicalRisk,
    englishRisk: nextScore.englishRisk,
    confidence: nextScore.confidence,
    recommendedCvVariantId: nextScore.recommendedCvVariantId,
    decision: nextScore.decision,
    reason: nextScore.reason,
    manualDecision: decision,
    manualDecisionReason: manualReason,
    manualDecisionAt: new Date(),
  };

  if (existingScore) {
    await db.jobScore.update({
      where: {
        id: existingScore.id,
      },
      data,
    });
  } else {
    await db.jobScore.create({
      data: {
        jobId,
        profileId: profile.id,
        ...data,
      },
    });
  }

  revalidatePath("/");
}

export async function clearJobDecisionOverride(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");

  if (!jobId) {
    throw new Error("Missing job id.");
  }

  const profile = await db.profile.findFirst({
    include: {
      preference: true,
      cvVariants: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  const job = await db.job.findUnique({
    where: { id: jobId },
  });

  if (!profile || !job) {
    throw new Error("Missing profile or job.");
  }

  const result = evaluateJob(profile, jobToScoringInput(job));
  const existingScore = await db.jobScore.findFirst({
    where: {
      jobId,
      profileId: profile.id,
    },
    select: {
      id: true,
    },
  });

  if (!existingScore) {
    throw new Error("Missing score to clear.");
  }

  await db.jobScore.update({
    where: {
      id: existingScore.id,
    },
    data: {
      fitScore: result.fitScore,
      technicalRisk: result.technicalRisk,
      englishRisk: result.englishRisk,
      confidence: result.confidence,
      recommendedCvVariantId: result.recommendedCvVariantId,
      decision: result.decision,
      reason: result.reason,
      manualDecision: null,
      manualDecisionReason: null,
      manualDecisionAt: null,
    },
  });

  revalidatePath("/");
}

export async function ingestJobs(formData: FormData) {
  const input = parseIngestForm(formData);
  await runIngestion(input);
  revalidatePath("/");
}

export async function saveSavedSearch(formData: FormData) {
  const input = parseSavedSearchForm(formData);

  const source = await db.jobSource.upsert({
    where: {
      name: input.sourceName,
    },
    update: {
      baseUrl: new URL(input.searchUrl).origin,
      isActive: true,
    },
    create: {
      name: input.sourceName,
      baseUrl: new URL(input.searchUrl).origin,
      isActive: true,
    },
  });

  await db.savedSearch.upsert({
    where: {
      sourceId_searchUrl: {
        sourceId: source.id,
        searchUrl: input.searchUrl,
      },
    },
    update: {
      label: input.label,
      resultLimit: input.resultLimit,
      isActive: input.isActive,
      notes: input.notes,
    },
    create: {
      sourceId: source.id,
      label: input.label,
      searchUrl: input.searchUrl,
      resultLimit: input.resultLimit,
      isActive: input.isActive,
      notes: input.notes,
    },
  });

  revalidatePath("/");
}

export async function triggerSavedSearch(formData: FormData) {
  const savedSearchId = String(formData.get("savedSearchId") ?? "");
  if (!savedSearchId) {
    throw new Error("Missing saved search id.");
  }

  await runSavedSearch(savedSearchId);
  revalidatePath("/");
}

export async function triggerActiveSavedSearches() {
  await runActiveSavedSearches();
  revalidatePath("/");
}

export async function generateRecommendedSearches() {
  await bootstrapRecommendedSavedSearches();
  await runActiveSavedSearches();
  revalidatePath("/");
}

export async function toggleSavedSearch(formData: FormData) {
  const savedSearchId = String(formData.get("savedSearchId") ?? "");
  const nextValue = String(formData.get("nextValue") ?? "") === "true";

  if (!savedSearchId) {
    throw new Error("Missing saved search id.");
  }

  await db.savedSearch.update({
    where: {
      id: savedSearchId,
    },
    data: {
      isActive: nextValue,
    },
  });

  revalidatePath("/");
}

export async function deleteSavedSearch(formData: FormData) {
  const savedSearchId = String(formData.get("savedSearchId") ?? "");

  if (!savedSearchId) {
    throw new Error("Missing saved search id.");
  }

  await db.savedSearch.delete({
    where: {
      id: savedSearchId,
    },
  });

  revalidatePath("/");
}

export async function clearVacancyBacklog() {
  const jobs = await db.job.findMany({
    include: {
      applications: {
        orderBy: {
          updatedAt: "desc",
        },
        take: 1,
      },
      scores: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
  });

  const cutoff = new Date(Date.now() - 1000 * 60 * 60 * 24 * 21);
  const removableIds = jobs
    .filter((job) => {
      const latestApplication = job.applications[0] ?? null;
      const notes = String(latestApplication?.finalNotes ?? "").toLowerCase();
      const status = latestApplication?.status ?? "not_started";
      const decision = job.scores[0]?.decision ?? "REVIEW";

      const explicitlyUnavailable =
        notes.includes("no longer accepting applications") ||
        notes.includes("vacancy is no longer available") ||
        notes.includes("already exists for this vacancy") ||
        notes.includes("already applied") ||
        notes.includes("ya no recibe postulaciones");

      const staleNonSubmitted =
        job.discoveredAt < cutoff &&
        status !== "submitted" &&
        status !== "started" &&
        decision !== "APPLY";

      return explicitlyUnavailable || staleNonSubmitted;
    })
    .map((job) => job.id);

  if (removableIds.length > 0) {
    await db.job.deleteMany({
      where: {
        id: {
          in: removableIds,
        },
      },
    });
  }

  revalidatePath("/");
}

export async function triggerOperationCycle() {
  try {
    await runOperationCycle({ executeApply: true });
  } catch (error) {
    console.error("Operation cycle failed", error);
  }
  revalidatePath("/");
}

export async function previewOperationCycle() {
  try {
    await runOperationCycle({ executeApply: false });
  } catch (error) {
    console.error("Preview operation cycle failed", error);
  }
  revalidatePath("/");
}

export async function recoverStaleApplications() {
  await recoverStaleStartedApplications();
  revalidatePath("/");
}

export async function activateRealMode() {
  prepareLocalWorkspace({ regenerateClient: false });
  revalidatePath("/");
}

export async function enableAutomationBrowser() {
  installAutomationBrowser();
  revalidatePath("/");
}

export async function loadSampleWorkspace() {
  await seedSampleWorkspace();
  revalidatePath("/");
}

export async function removeSampleWorkspace() {
  await clearSampleWorkspace();
  revalidatePath("/");
}
