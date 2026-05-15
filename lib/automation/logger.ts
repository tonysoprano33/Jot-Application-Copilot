import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import { db } from "@/lib/db";
import { automationConfig } from "@/lib/automation/config";

export class RunLogger {
  constructor(
    private readonly runId: string,
    private readonly jobId?: string,
  ) {}

  async info(step: string, message: string, page?: Page) {
    const screenshotPath = page ? await this.capture(page, step) : null;
    await this.write(step, "info", message, screenshotPath);
  }

  async warn(step: string, message: string, page?: Page) {
    const screenshotPath = page ? await this.capture(page, step) : null;
    await this.write(step, "warn", message, screenshotPath);
  }

  async error(step: string, message: string, page?: Page) {
    const screenshotPath = page ? await this.capture(page, step) : null;
    await this.write(step, "error", message, screenshotPath);
    return screenshotPath;
  }

  async success(step: string, message: string, page?: Page) {
    const screenshotPath = page ? await this.capture(page, step) : null;
    await this.write(step, "success", message, screenshotPath);
    return screenshotPath;
  }

  private async write(step: string, status: string, message: string, screenshotPath?: string | null) {
    await db.runLog.create({
      data: {
        runId: this.runId,
        jobId: this.jobId,
        step,
        status,
        message,
        screenshotPath: screenshotPath ?? null,
      },
    });
  }

  private async capture(page: Page, step: string) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const folder = path.resolve(process.cwd(), automationConfig.screenshotDir);
    await mkdir(folder, { recursive: true });

    const fileName = `${this.runId}-${step}-${stamp}.png`;
    const absolutePath = path.join(folder, fileName);
    await page.screenshot({ path: absolutePath, fullPage: true });

    return path.posix.join("/", automationConfig.screenshotDir.replace(/\\/g, "/"), fileName);
  }
}
