import { existsSync } from "node:fs";

export async function isPlaywrightReady() {
  try {
    const { chromium } = await import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
