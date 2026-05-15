import { z } from "zod";
import { answerTemplateKeys, normalizeAnswerTemplateKey } from "@/lib/answer-templates";

const csvToList = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export function serializeStringList(items: string[]) {
  return JSON.stringify(items);
}

export function parseStoredStringList(value: unknown) {
  if (Array.isArray(value)) {
    return value.map(String).map((item) => item.trim()).filter(Boolean);
  }

  if (typeof value !== "string") {
    return [];
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return [];
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.map(String).map((item) => item.trim()).filter(Boolean);
    }
  } catch {
    return csvToList(trimmed);
  }

  return [];
}

export const profileSchema = z.object({
  profileId: z.string().optional(),
  name: z.string().min(2),
  email: z.string().email(),
  location: z.string().min(2),
  country: z.string().min(2),
  englishLevel: z.string().min(2),
  linkedinUrl: z.string().url().optional().or(z.literal("")),
  githubUrl: z.string().url().optional().or(z.literal("")),
  portfolioUrl: z.string().url().optional().or(z.literal("")),
  summary: z.string().min(20),
});

export const preferenceSchema = z.object({
  profileId: z.string().min(1),
  preferenceId: z.string().optional(),
  remoteOnly: z.boolean(),
  allowHybrid: z.boolean(),
  maxSeniority: z.string().min(2),
  minSalaryUsd: z.number().int().nonnegative().nullable(),
  preferredRoles: z.array(z.string()),
  preferredCompanies: z.array(z.string()),
  blockedCompanies: z.array(z.string()),
  blockedKeywords: z.array(z.string()),
  preferredKeywords: z.array(z.string()),
  blockedCountries: z.array(z.string()),
  notes: z.string().optional(),
});

export const cvVariantSchema = z.object({
  profileId: z.string().min(1),
  label: z.string().min(2),
  language: z.enum(["es", "en"]),
  track: z.enum(["automation", "data"]),
  filePath: z.string().optional(),
  isDefault: z.boolean(),
});

export const projectSchema = z.object({
  profileId: z.string().min(1),
  name: z.string().min(2),
  category: z.string().min(2),
  summary: z.string().min(20),
  stack: z.string().min(2),
  evidence: z.string().optional(),
  priority: z.number().int().min(0).max(10),
  url: z.string().url().optional().or(z.literal("")),
});

export const answerTemplateSchema = z.object({
  profileId: z.string().min(1),
  key: z.enum(answerTemplateKeys),
  label: z.string().min(2),
  value: z.string().min(2),
});

export const automationSettingsSchema = z.object({
  profileId: z.string().min(1),
  linkedInEmail: z.string().email().optional().or(z.literal("")),
  linkedInPassword: z.string().optional(),
  clearLinkedInPassword: z.boolean(),
  dryRun: z.boolean(),
  headless: z.boolean(),
  autopilotEnabled: z.boolean(),
  autopilotExecuteApply: z.boolean(),
  realApplyAcknowledged: z.boolean(),
  autopilotIntervalMinutes: z.number().int().min(1).max(240),
  phoneNumber: z.string().optional(),
  expectedSalary: z.string().optional(),
  workAuthorization: z.string().optional(),
  noticePeriod: z.string().optional(),
  coverLetter: z.string().optional(),
  linkedInHeadline: z.string().optional(),
  yearsPython: z.string().optional(),
  yearsSql: z.string().optional(),
  yearsExcel: z.string().optional(),
  willingToRelocate: z.string().optional(),
  contractorPreference: z.string().optional(),
  sponsorshipNeeded: z.string().optional(),
});

export function parseProfileForm(formData: FormData) {
  return profileSchema.parse({
    profileId: optionalString(formData.get("profileId")),
    name: requiredString(formData.get("name")),
    email: requiredString(formData.get("email")),
    location: requiredString(formData.get("location")),
    country: requiredString(formData.get("country")),
    englishLevel: requiredString(formData.get("englishLevel")),
    linkedinUrl: optionalString(formData.get("linkedinUrl")) ?? "",
    githubUrl: optionalString(formData.get("githubUrl")) ?? "",
    portfolioUrl: optionalString(formData.get("portfolioUrl")) ?? "",
    summary: requiredString(formData.get("summary")),
  });
}

export function parsePreferenceForm(formData: FormData) {
  const minSalaryRaw = optionalString(formData.get("minSalaryUsd"));

  return preferenceSchema.parse({
    profileId: requiredString(formData.get("profileId")),
    preferenceId: optionalString(formData.get("preferenceId")),
    remoteOnly: checkboxValue(formData.get("remoteOnly")),
    allowHybrid: checkboxValue(formData.get("allowHybrid")),
    maxSeniority: requiredString(formData.get("maxSeniority")),
    minSalaryUsd: minSalaryRaw ? Number(minSalaryRaw) : null,
    preferredRoles: csvToList(requiredString(formData.get("preferredRoles"))),
    preferredCompanies: csvToList(optionalString(formData.get("preferredCompanies")) ?? ""),
    blockedCompanies: csvToList(optionalString(formData.get("blockedCompanies")) ?? ""),
    blockedKeywords: csvToList(requiredString(formData.get("blockedKeywords"))),
    preferredKeywords: csvToList(requiredString(formData.get("preferredKeywords"))),
    blockedCountries: csvToList(requiredString(formData.get("blockedCountries"))),
    notes: optionalString(formData.get("notes")),
  });
}

export function parseCvVariantForm(formData: FormData) {
  return cvVariantSchema.parse({
    profileId: requiredString(formData.get("profileId")),
    label: requiredString(formData.get("label")),
    language: requiredString(formData.get("language")),
    track: requiredString(formData.get("track")),
    filePath: optionalString(formData.get("filePath")),
    isDefault: checkboxValue(formData.get("isDefault")),
  });
}

export function parseProjectForm(formData: FormData) {
  return projectSchema.parse({
    profileId: requiredString(formData.get("profileId")),
    name: requiredString(formData.get("name")),
    category: requiredString(formData.get("category")),
    summary: requiredString(formData.get("summary")),
    stack: requiredString(formData.get("stack")),
    evidence: optionalString(formData.get("evidence")),
    priority: Number(requiredString(formData.get("priority")) || "0"),
    url: optionalString(formData.get("url")) ?? "",
  });
}

export function parseAnswerTemplateForm(formData: FormData) {
  return answerTemplateSchema.parse({
    profileId: requiredString(formData.get("profileId")),
    key: normalizeAnswerTemplateKey(requiredString(formData.get("key"))),
    label: requiredString(formData.get("label")),
    value: requiredString(formData.get("value")),
  });
}

export function parseAutomationSettingsForm(formData: FormData) {
  const intervalRaw = requiredString(formData.get("autopilotIntervalMinutes")) || "15";

  return automationSettingsSchema.parse({
    profileId: requiredString(formData.get("profileId")),
    linkedInEmail: optionalString(formData.get("linkedInEmail")) ?? "",
    linkedInPassword: optionalString(formData.get("linkedInPassword")),
    clearLinkedInPassword: checkboxValue(formData.get("clearLinkedInPassword")),
    dryRun: checkboxValue(formData.get("dryRun")),
    headless: checkboxValue(formData.get("headless")),
    autopilotEnabled: checkboxValue(formData.get("autopilotEnabled")),
    autopilotExecuteApply: checkboxValue(formData.get("autopilotExecuteApply")),
    realApplyAcknowledged: checkboxValue(formData.get("realApplyAcknowledged")),
    autopilotIntervalMinutes: Number(intervalRaw),
    phoneNumber: optionalString(formData.get("phoneNumber")),
    expectedSalary: optionalString(formData.get("expectedSalary")),
    workAuthorization: optionalString(formData.get("workAuthorization")),
    noticePeriod: optionalString(formData.get("noticePeriod")),
    coverLetter: optionalString(formData.get("coverLetter")),
    linkedInHeadline: optionalString(formData.get("linkedInHeadline")),
    yearsPython: optionalString(formData.get("yearsPython")),
    yearsSql: optionalString(formData.get("yearsSql")),
    yearsExcel: optionalString(formData.get("yearsExcel")),
    willingToRelocate: optionalString(formData.get("willingToRelocate")),
    contractorPreference: optionalString(formData.get("contractorPreference")),
    sponsorshipNeeded: optionalString(formData.get("sponsorshipNeeded")),
  });
}

export function formatJsonList(value: unknown) {
  return parseStoredStringList(value).join(", ");
}

function requiredString(value: FormDataEntryValue | null) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function optionalString(value: FormDataEntryValue | null) {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function checkboxValue(value: FormDataEntryValue | null) {
  return value === "on";
}
