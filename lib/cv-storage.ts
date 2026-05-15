import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const uploadsDir = path.resolve(process.cwd(), "public", "cvs", "uploads");

function sanitizeSegment(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function storeCvUpload(file: File, label: string) {
  const mimeType = file.type?.toLowerCase() ?? "";
  const originalName = file.name?.toLowerCase() ?? "";

  if (mimeType !== "application/pdf" && !originalName.endsWith(".pdf")) {
    throw new Error("Only PDF CV uploads are supported.");
  }

  await mkdir(uploadsDir, { recursive: true });

  const safeLabel = sanitizeSegment(label) || "cv";
  const safeOriginal = sanitizeSegment(originalName.replace(/\.pdf$/i, "")) || "upload";
  const fileName = `${Date.now()}-${safeLabel}-${safeOriginal}.pdf`;
  const absolutePath = path.join(uploadsDir, fileName);
  const bytes = Buffer.from(await file.arrayBuffer());

  await writeFile(absolutePath, bytes);

  return `public/cvs/uploads/${fileName}`;
}

export async function deleteStoredCvIfManaged(filePath: string) {
  const normalizedTarget = path.resolve(process.cwd(), filePath);
  const normalizedUploads = `${uploadsDir}${path.sep}`;

  if (!normalizedTarget.startsWith(normalizedUploads)) {
    return;
  }

  try {
    await unlink(normalizedTarget);
  } catch {
    // Ignore missing files so variant deletion is still allowed.
  }
}
