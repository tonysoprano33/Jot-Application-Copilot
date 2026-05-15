import { z } from "zod";

export const savedSearchSchema = z.object({
  label: z.string().min(2),
  sourceName: z.enum(["LinkedIn", "Get on Board"]),
  searchUrl: z.string().url(),
  resultLimit: z.number().int().min(1).max(25),
  isActive: z.boolean(),
  notes: z.string().optional(),
});

export function parseSavedSearchForm(formData: FormData) {
  return savedSearchSchema.parse({
    label: requiredString(formData.get("label")),
    sourceName: requiredString(formData.get("sourceName")),
    searchUrl: requiredString(formData.get("searchUrl")),
    resultLimit: Number(requiredString(formData.get("resultLimit")) || "8"),
    isActive: formData.get("isActive") === "on",
    notes: optionalString(formData.get("notes")),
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
