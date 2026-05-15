import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const SESSION_ROOT = path.join(process.cwd(), ".runtime", "sessions");

export async function resolveLinkedInStorageStatePath(profileId: string) {
  await mkdir(SESSION_ROOT, { recursive: true });
  return path.join(SESSION_ROOT, `linkedin-${profileId}.json`);
}

export function hasStoredLinkedInSession(storageStatePath: string) {
  return existsSync(storageStatePath);
}
