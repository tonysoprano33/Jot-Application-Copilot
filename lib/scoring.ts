import type { CvVariant, Job, Profile, ProfilePreference } from "@prisma/client";
import type { NormalizedJobInput } from "@/lib/jobs";
import { parseStoredStringList } from "@/lib/profile";

type Decision = "APPLY" | "SKIP" | "REVIEW";

type ProfileWithPreference = Profile & {
  preference: ProfilePreference | null;
  cvVariants: CvVariant[];
};

export type ScoreResult = {
  fitScore: number;
  technicalRisk: number;
  englishRisk: number;
  confidence: number;
  decision: Decision;
  reason: string;
  recommendedCvVariantId: string | null;
  recommendedCvLabel: string | null;
  priority: "high" | "medium" | "low";
};

const dataKeywords = ["sql", "excel", "reporting", "dashboard", "analytics", "analyst", "bi", "data"];
const automationKeywords = ["python", "automation", "workflow", "operations", "internal tools", "scripting", "etl"];
const highRiskKeywords = ["system design", "leetcode", "distributed systems", "kubernetes", "senior architecture"];
const seniorityRank: Record<NormalizedJobInput["seniority"], number> = {
  junior: 1,
  "semi-senior bajo": 2,
  "semi-senior": 3,
  senior: 4,
  unknown: 2,
};

export function evaluateJob(profile: ProfileWithPreference, job: NormalizedJobInput): ScoreResult {
  const haystack = `${job.title} ${job.description} ${job.languageRequirement ?? ""}`.toLowerCase();
  const titleText = job.title.toLowerCase();
  const companyText = job.company.toLowerCase();
  const locationText = (job.location ?? "").toLowerCase();
  const pref = profile.preference;
  const cv = selectCvVariant(profile.cvVariants, haystack, job.languageRequirement);
  const blockedKeywords = parseStoredStringList(pref?.blockedKeywordsJson);
  const preferredKeywords = parseStoredStringList(pref?.preferredKeywordsJson);
  const preferredRoles = parseStoredStringList(pref?.preferredRolesJson);
  const preferredCompanies = parseStoredStringList(pref?.preferredCompaniesJson);
  const blockedCompanies = parseStoredStringList(pref?.blockedCompaniesJson);
  const blockedCountries = parseStoredStringList(pref?.blockedCountriesJson);

  const hardSkipReasons: string[] = [];

  if (pref?.remoteOnly && job.workMode !== "remote") {
    hardSkipReasons.push("No es remoto real.");
  }

  if (job.seniority === "senior") {
    hardSkipReasons.push("Pide seniority alto.");
  }

  if (pref?.maxSeniority && exceedsMaxSeniority(job.seniority, pref.maxSeniority)) {
    hardSkipReasons.push(`Supera el seniority maximo configurado (${pref.maxSeniority}).`);
  }

  if (requiresAdvancedEnglish(job.languageRequirement)) {
    hardSkipReasons.push("El inglés pedido es demasiado alto.");
  }

  if (countMatches(companyText, blockedCompanies) > 0) {
    hardSkipReasons.push("La empresa esta bloqueada por tus filtros.");
  }

  if (countMatches(locationText, blockedCountries) > 0) {
    hardSkipReasons.push("La ubicacion/pais esta bloqueada por tus filtros.");
  }

  if (countMatches(haystack, blockedKeywords) > 0) {
    hardSkipReasons.push("Contiene palabras bloqueadas por tus filtros.");
  }

  let fitScore = 6.5;
  let technicalRisk = 2.5;
  let englishRisk = 2;
  let confidence = 7;

  if (job.workMode === "remote") fitScore += 1.4;
  if (job.workMode === "hybrid") fitScore -= 0.7;
  if (job.workMode === "on-site") fitScore -= 2.5;

  if (job.seniority === "junior") fitScore += 1.3;
  if (job.seniority === "semi-senior bajo") fitScore += 0.8;
  if (job.seniority === "semi-senior") fitScore += 0.2;
  if (job.seniority === "senior") {
    fitScore -= 3;
    technicalRisk += 3;
  }

  if (job.applyType === "easy_apply") fitScore += 0.9;
  if (job.applyType === "external_short") fitScore += 0.2;
  if (job.applyType === "external_long") {
    fitScore -= 1.3;
    confidence -= 0.8;
  }

  const matchedData = countMatches(haystack, dataKeywords);
  const matchedAutomation = countMatches(haystack, automationKeywords);
  const matchedHighRisk = countMatches(haystack, highRiskKeywords);

  if (matchedData > 0 || matchedAutomation > 0) {
    fitScore += Math.min(1.8, (matchedData + matchedAutomation) * 0.4);
    technicalRisk -= Math.min(1.2, (matchedData + matchedAutomation) * 0.2);
  } else {
    fitScore -= 1.5;
    technicalRisk += 1.2;
  }

  if (matchedHighRisk > 0) {
    technicalRisk += Math.min(3, matchedHighRisk * 0.9);
    fitScore -= 1.4;
  }

  if (mentionsInterviewRisk(haystack)) {
    technicalRisk += 1.6;
    fitScore -= 0.8;
  }

  if (requiresEnglish(haystack)) {
    englishRisk += 1;
  }

  if (requiresAdvancedEnglish(job.languageRequirement)) {
    englishRisk += 2.5;
  } else if (requiresEnglish(job.languageRequirement ?? "")) {
    englishRisk += 0.8;
  } else {
    englishRisk -= 0.5;
  }

  if (countMatches(companyText, preferredCompanies) > 0) {
    fitScore += 0.9;
    confidence += 0.4;
  }

  fitScore += countMatches(titleText, preferredRoles) * 0.35;
  fitScore += countMatches(haystack, preferredKeywords) * 0.25;
  fitScore -= countMatches(haystack, blockedKeywords) * 0.5;

  fitScore = clamp(fitScore, 0, 10);
  technicalRisk = clamp(technicalRisk, 0, 10);
  englishRisk = clamp(englishRisk, 0, 10);
  confidence = clamp(confidence - Math.max(0, technicalRisk - 4) * 0.3, 0, 10);

  let decision: Decision = "REVIEW";
  const reasons: string[] = [];

  if (hardSkipReasons.length > 0) {
    decision = "SKIP";
    reasons.push(...hardSkipReasons);
  } else if (fitScore >= 7.5 && technicalRisk <= 4.5 && englishRisk <= 5 && job.applyType !== "external_long") {
    decision = "APPLY";
    reasons.push("Buen fit técnico y fricción baja.");
  } else if (fitScore < 5.5 || technicalRisk >= 7 || englishRisk >= 7) {
    decision = "SKIP";
    reasons.push("El riesgo supera el fit real.");
  } else {
    reasons.push("Hay fit parcial, pero conviene revisar antes.");
  }

  if (!cv) {
    decision = "REVIEW";
    reasons.push("No hay una variante de CV clara para esta vacante.");
  } else {
    reasons.push(`CV sugerido: ${cv.label}.`);
  }

  return {
    fitScore: round(fitScore),
    technicalRisk: round(technicalRisk),
    englishRisk: round(englishRisk),
    confidence: round(confidence),
    decision,
    reason: reasons.join(" "),
    recommendedCvVariantId: cv?.id ?? null,
    recommendedCvLabel: cv?.label ?? null,
    priority: decision === "APPLY" ? "high" : decision === "REVIEW" ? "medium" : "low",
  };
}

export function jobToScoringInput(job: Pick<
  Job,
  | "title"
  | "company"
  | "location"
  | "workMode"
  | "seniority"
  | "employmentType"
  | "salaryText"
  | "languageRequirement"
  | "applyType"
  | "description"
  | "url"
  | "sourceJobId"
>): NormalizedJobInput {
  return {
    sourceName: "stored",
    sourceJobId: job.sourceJobId,
    title: job.title,
    company: job.company,
    location: job.location ?? undefined,
    workMode: normalizeWorkMode(job.workMode),
    seniority: normalizeSeniority(job.seniority),
    employmentType: job.employmentType ?? undefined,
    salaryText: job.salaryText ?? undefined,
    languageRequirement: job.languageRequirement ?? undefined,
    applyType: normalizeApplyType(job.applyType),
    description: job.description,
    url: job.url,
  };
}

function selectCvVariant(cvVariants: CvVariant[], haystack: string, languageRequirement?: string | null) {
  if (cvVariants.length === 0) {
    return null;
  }

  const preferredTrack = countMatches(haystack, dataKeywords) > countMatches(haystack, automationKeywords) ? "data" : "automation";
  const preferredLanguage = requiresEnglish(languageRequirement ?? "") ? "en" : "es";

  const exact = cvVariants.find(
    (variant) => variant.track === preferredTrack && variant.language === preferredLanguage,
  );

  if (exact) return exact;

  const sameTrack = cvVariants.find((variant) => variant.track === preferredTrack);
  if (sameTrack) return sameTrack;

  return cvVariants.find((variant) => variant.isDefault) ?? cvVariants[0] ?? null;
}

function countMatches(haystack: string, keywords: string[]) {
  return keywords.reduce((total, keyword) => total + (haystack.includes(keyword.toLowerCase()) ? 1 : 0), 0);
}

function exceedsMaxSeniority(jobSeniority: NormalizedJobInput["seniority"], maxSeniority: string) {
  const normalizedMax = normalizeSeniority(maxSeniority);
  return seniorityRank[jobSeniority] > seniorityRank[normalizedMax];
}

function mentionsInterviewRisk(text: string) {
  return ["live coding", "algorithm", "system design", "technical challenge", "leetcode"].some((term) =>
    text.includes(term),
  );
}

function requiresEnglish(text: string) {
  return /(english|fluent|advanced|b2|c1|c2)/i.test(text);
}

function requiresAdvancedEnglish(text?: string | null) {
  if (!text) return false;
  return /(c1|c2|fluent english|native english|advanced english)/i.test(text);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}

function normalizeWorkMode(value: string): NormalizedJobInput["workMode"] {
  if (value === "remote" || value === "hybrid" || value === "on-site") {
    return value;
  }

  return "unknown";
}

function normalizeSeniority(value: string): NormalizedJobInput["seniority"] {
  if (
    value === "junior" ||
    value === "semi-senior bajo" ||
    value === "semi-senior" ||
    value === "senior"
  ) {
    return value;
  }

  return "unknown";
}

function normalizeApplyType(value: string): NormalizedJobInput["applyType"] {
  if (value === "easy_apply" || value === "external_short" || value === "external_long") {
    return value;
  }

  return "unknown";
}
