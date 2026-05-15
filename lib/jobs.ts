import { z } from "zod";

export const jobFormSchema = z.object({
  sourceName: z.string().min(2),
  sourceJobId: z.string().min(1),
  title: z.string().min(2),
  company: z.string().min(2),
  location: z.string().optional(),
  workMode: z.enum(["remote", "hybrid", "on-site", "unknown"]),
  seniority: z.enum(["junior", "semi-senior bajo", "semi-senior", "senior", "unknown"]),
  employmentType: z.string().optional(),
  salaryText: z.string().optional(),
  languageRequirement: z.string().optional(),
  applyType: z.enum(["easy_apply", "external_short", "external_long", "unknown"]),
  description: z.string().min(20),
  url: z.string().url(),
});

export type NormalizedJobInput = z.infer<typeof jobFormSchema>;

export function parseJobForm(formData: FormData) {
  return jobFormSchema.parse({
    sourceName: requiredString(formData.get("sourceName")),
    sourceJobId: requiredString(formData.get("sourceJobId")),
    title: requiredString(formData.get("title")),
    company: requiredString(formData.get("company")),
    location: optionalString(formData.get("location")),
    workMode: requiredString(formData.get("workMode")),
    seniority: requiredString(formData.get("seniority")),
    employmentType: optionalString(formData.get("employmentType")),
    salaryText: optionalString(formData.get("salaryText")),
    languageRequirement: optionalString(formData.get("languageRequirement")),
    applyType: requiredString(formData.get("applyType")),
    description: requiredString(formData.get("description")),
    url: requiredString(formData.get("url")),
  });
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
