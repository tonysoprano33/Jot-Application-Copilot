import { z } from "zod";

export const ingestFormSchema = z.object({
  sourceName: z.enum(["LinkedIn", "Get on Board"]),
  searchUrl: z.string().url(),
  limit: z.number().int().min(1).max(25),
});

export type IngestFormInput = z.infer<typeof ingestFormSchema>;

export type SearchCandidate = {
  url: string;
  sourceJobId: string;
};

export type ExtractedJob = {
  sourceName: string;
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
};

export function parseIngestForm(formData: FormData) {
  return ingestFormSchema.parse({
    sourceName: requiredString(formData.get("sourceName")),
    searchUrl: requiredString(formData.get("searchUrl")),
    limit: Number(requiredString(formData.get("limit")) || "10"),
  });
}

function requiredString(value: FormDataEntryValue | null) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}
