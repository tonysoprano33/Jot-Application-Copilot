import type { AutomationSettings } from "@prisma/client";
import type { EffectiveAutomationConfig } from "@/lib/automation/types";
import { decryptSecret } from "@/lib/secret-box";

export const envAutomationConfig: EffectiveAutomationConfig = {
  dryRun: process.env.AUTO_APPLY_DRY_RUN !== "false",
  headless: process.env.AUTO_APPLY_HEADLESS !== "false",
  screenshotDir: process.env.AUTO_APPLY_SCREENSHOT_DIR ?? "public/screenshots",
  maxSteps: Number(process.env.AUTO_APPLY_MAX_STEPS ?? "6"),
  linkedInStorageStatePath: "",
  linkedInEmail: process.env.LINKEDIN_EMAIL ?? "",
  linkedInPassword: process.env.LINKEDIN_PASSWORD ?? "",
  phoneNumber: process.env.AUTO_APPLY_PHONE ?? "",
  expectedSalary: process.env.AUTO_APPLY_EXPECTED_SALARY ?? "",
  workAuthorization: process.env.AUTO_APPLY_WORK_AUTHORIZATION ?? "",
  noticePeriod: process.env.AUTO_APPLY_NOTICE_PERIOD ?? "",
  coverLetter: process.env.AUTO_APPLY_COVER_LETTER ?? "",
  linkedInHeadline: process.env.AUTO_APPLY_LINKEDIN_HEADLINE ?? "",
  yearsPython: process.env.AUTO_APPLY_YEARS_PYTHON ?? "",
  yearsSql: process.env.AUTO_APPLY_YEARS_SQL ?? "",
  yearsExcel: process.env.AUTO_APPLY_YEARS_EXCEL ?? "",
  willingToRelocate: process.env.AUTO_APPLY_RELOCATE ?? "",
  contractorPreference: process.env.AUTO_APPLY_CONTRACTOR ?? "",
  sponsorshipNeeded: process.env.AUTO_APPLY_NEEDS_SPONSORSHIP ?? "",
};

export const automationConfig = envAutomationConfig;

function preferString(settingValue: string | null | undefined, envValue: string) {
  return settingValue && settingValue.trim().length > 0 ? settingValue.trim() : envValue;
}

function preferSecret(settingValue: string | null | undefined, envValue: string) {
  const resolved = settingValue && settingValue.trim().length > 0 ? decryptSecret(settingValue) : "";
  return resolved || envValue;
}

export function buildAutomationConfig(settings?: AutomationSettings | null): EffectiveAutomationConfig {
  return {
    ...envAutomationConfig,
    dryRun: settings?.dryRun ?? envAutomationConfig.dryRun,
    headless: settings?.headless ?? envAutomationConfig.headless,
    linkedInEmail: preferString(settings?.linkedInEmail, envAutomationConfig.linkedInEmail),
    linkedInPassword: preferSecret(settings?.linkedInPassword, envAutomationConfig.linkedInPassword),
    phoneNumber: preferString(settings?.phoneNumber, envAutomationConfig.phoneNumber),
    expectedSalary: preferString(settings?.expectedSalary, envAutomationConfig.expectedSalary),
    workAuthorization: preferString(settings?.workAuthorization, envAutomationConfig.workAuthorization),
    noticePeriod: preferString(settings?.noticePeriod, envAutomationConfig.noticePeriod),
    coverLetter: preferString(settings?.coverLetter, envAutomationConfig.coverLetter),
    linkedInHeadline: preferString(settings?.linkedInHeadline, envAutomationConfig.linkedInHeadline),
    yearsPython: preferString(settings?.yearsPython, envAutomationConfig.yearsPython),
    yearsSql: preferString(settings?.yearsSql, envAutomationConfig.yearsSql),
    yearsExcel: preferString(settings?.yearsExcel, envAutomationConfig.yearsExcel),
    willingToRelocate: preferString(settings?.willingToRelocate, envAutomationConfig.willingToRelocate),
    contractorPreference: preferString(settings?.contractorPreference, envAutomationConfig.contractorPreference),
    sponsorshipNeeded: preferString(settings?.sponsorshipNeeded, envAutomationConfig.sponsorshipNeeded),
  };
}

export function getSourceAutomationStatus(source: string, config: EffectiveAutomationConfig = envAutomationConfig) {
  const normalized = source.toLowerCase();

  if (normalized.includes("linkedin")) {
    return config.linkedInEmail && config.linkedInPassword
      ? "ready"
      : "missing_credentials";
  }

  if (normalized.includes("get on board") || normalized.includes("getonboard")) {
    return "ready";
  }

  return "limited";
}
