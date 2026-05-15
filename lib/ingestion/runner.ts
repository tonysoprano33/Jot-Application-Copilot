import type { Page } from "playwright";
import { chromium } from "playwright";
import { RunLogger } from "@/lib/automation/logger";
import { buildAutomationConfig } from "@/lib/automation/config";
import { canonicalizeJobUrl } from "@/lib/ingestion/normalize";
import { upsertJobAndScore } from "@/lib/job-pipeline";
import type { ExtractedJob, IngestFormInput, SearchCandidate } from "@/lib/ingestion/types";
import { db } from "@/lib/db";

export async function runIngestion(input: IngestFormInput) {
  const profile = await db.profile.findFirst({
    include: {
      automationSettings: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });
  const effectiveConfig = buildAutomationConfig(profile?.automationSettings ?? null);
  const run = await db.run.create({
    data: {
      mode: "ingestion",
      startedAt: new Date(),
      status: "started",
    },
  });

  const logger = new RunLogger(run.id);
  await logger.info("start", `Starting ingestion from ${input.sourceName}: ${input.searchUrl}`);

  const browser = await chromium.launch({ headless: effectiveConfig.headless });
  const context = await browser.newContext();

  try {
    const searchPage = await context.newPage();
    await searchPage.goto(input.searchUrl, { waitUntil: "domcontentloaded" });

    const candidates =
      input.sourceName === "LinkedIn"
        ? await extractLinkedInCandidates(searchPage, input.limit)
        : await extractGetOnBoardCandidates(searchPage, input.limit);
    const uniqueCandidates = dedupeCandidates(candidates).slice(0, input.limit);

    await logger.info("search", `Found ${uniqueCandidates.length} candidate links.`);

    let applied = 0;
    let review = 0;
    let skipped = 0;
    let created = 0;

    for (const candidate of uniqueCandidates) {
      const detailPage = await context.newPage();
      try {
        const extracted =
          input.sourceName === "LinkedIn"
            ? await extractLinkedInJob(detailPage, candidate)
            : await extractGetOnBoardJob(detailPage, candidate);

        if (!extracted) {
          skipped += 1;
          await logger.warn("extract", `Could not normalize ${candidate.url}`);
          continue;
        }

        const { score, created: wasCreated } = await upsertJobAndScore(extracted);
        if (wasCreated) {
          created += 1;
        }
        await logger.info(
          "store",
          `Stored ${extracted.title} at ${extracted.company} with decision ${score?.decision ?? "unscored"}.`,
        );

        if (score?.decision === "APPLY") applied += 1;
        else if (score?.decision === "REVIEW") review += 1;
        else skipped += 1;
      } catch (error) {
        skipped += 1;
        await logger.error("detail", error instanceof Error ? error.message : "Unknown ingestion error", detailPage);
      } finally {
        await detailPage.close();
      }
    }

    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: "completed",
        jobsScanned: uniqueCandidates.length,
        jobsApplied: applied,
        jobsSkipped: skipped,
        jobsReview: review,
      },
    });

    await logger.info(
      "finish",
      `Ingestion finished. TOTAL=${uniqueCandidates.length}, NEW=${created}, APPLY=${applied}, REVIEW=${review}, SKIP=${skipped}.`,
    );
    return { total: uniqueCandidates.length, created, applied, review, skipped };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown ingestion error.";
    await logger.error("runner", message);
    await db.run.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: "failed",
      },
    });
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
}

async function extractLinkedInCandidates(page: Page, limit: number) {
  return page.evaluate((max) => {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/jobs/view/"]'));
    const seen = new Set<string>();
    const items: SearchCandidate[] = [];

    for (const anchor of anchors) {
      let href = anchor.href;
      try {
        const url = new URL(anchor.href);
        url.hash = "";
        for (const param of ["trk", "trackingId", "refId", "originalSubdomain", "position", "pageNum"]) {
          url.searchParams.delete(param);
        }
        href = url.toString();
      } catch {
        href = anchor.href;
      }
      const match = href.match(/\/jobs\/view\/(?:[^/?#]+-)?(\d+)/);
      if (!href || !match || seen.has(match[1])) continue;
      seen.add(match[1]);
      items.push({
        url: href,
        sourceJobId: match[1],
      });
      if (items.length >= max) break;
    }

    return items;
  }, limit);
}

async function extractGetOnBoardCandidates(page: Page, limit: number) {
  return page.evaluate((max) => {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href*="/jobs/"], a[href*="/jobs/"]'));
    const seen = new Set<string>();
    const items: SearchCandidate[] = [];

    for (const anchor of anchors) {
      let href = anchor.href;
      try {
        const url = new URL(anchor.href);
        url.hash = "";
        for (const param of ["utm_source", "utm_medium", "utm_campaign", "ref"]) {
          url.searchParams.delete(param);
        }
        href = url.toString();
      } catch {
        href = anchor.href;
      }
      if (!href || href.includes("/tag/") || href.includes("/home")) continue;
      const path = new URL(href).pathname;
      const segments = path.split("/").filter(Boolean);
      if (segments[0] !== "jobs") continue;
      if (segments.length < 2) continue;
      if (segments.length === 2 && /^[a-z-]+$/i.test(segments[1]) && !segments[1].includes("--")) continue;
      const match = href.match(/\/jobs\/(.+)$/i);
      if (!match || seen.has(match[1])) continue;
      seen.add(match[1]);
      items.push({
        url: href,
        sourceJobId: match[1],
      });
      if (items.length >= max) break;
    }

    return items;
  }, limit);
}

async function extractLinkedInJob(page: Page, candidate: SearchCandidate): Promise<ExtractedJob | null> {
  await page.goto(candidate.url, { waitUntil: "domcontentloaded" });
  const structured = await extractStructuredJobData(page);

  const data = await page.evaluate(() => {
    const title =
      document.querySelector("h1")?.textContent?.trim() ||
      document.querySelector("title")?.textContent?.trim() ||
      "";
    const company =
      document.querySelector('[class*="company"]')?.textContent?.trim() ||
      document.querySelector("h4")?.textContent?.trim() ||
      "";
    const description =
      document.querySelector('[class*="description"]')?.textContent?.trim() ||
      document.body.innerText.slice(0, 5000).trim();
    const body = document.body.innerText;
    return { title, company, description, body };
  });

  const title = cleanTitle(structured.title || data.title);
  const description = ensureDescription(structured.description || data.description);
  const body = `${structured.rawText ?? ""}\n${data.body}`;

  if (!title || !description || isListingPage(title, body)) {
    return null;
  }

  return {
    sourceName: "LinkedIn",
    sourceJobId: candidate.sourceJobId,
    title,
    company: cleanCompany(structured.company || data.company, title),
    location: structured.location || extractLocation(body),
    workMode: normalizeStructuredWorkMode(structured.workMode) || inferWorkMode(body),
    seniority: inferSeniority(`${title} ${description}`),
    employmentType: structured.employmentType || inferEmploymentType(body),
    salaryText: structured.salaryText || extractSalary(body),
    languageRequirement: inferLanguageRequirement(body),
    applyType: inferApplyType(body),
    description,
    url: canonicalizeJobUrl(candidate.url),
  };
}

async function extractGetOnBoardJob(page: Page, candidate: SearchCandidate): Promise<ExtractedJob | null> {
  await page.goto(candidate.url, { waitUntil: "domcontentloaded" });
  const structured = await extractStructuredJobData(page);

  const data = await page.evaluate(() => {
    const title =
      document.querySelector("h1")?.textContent?.trim() ||
      document.querySelector("title")?.textContent?.trim() ||
      "";
    const metaTitle = document.querySelector("title")?.textContent?.trim() || "";
    const body = document.body.innerText;
    const description =
      document.querySelector("main")?.textContent?.trim() ||
      document.body.innerText.slice(0, 5000).trim();
    return { title, metaTitle, body, description };
  });

  const title = cleanTitle(structured.title || data.title);
  const description = ensureDescription(structured.description || data.description);
  const body = `${structured.rawText ?? ""}\n${data.body}`;

  if (!title || !description || isListingPage(title, body)) {
    return null;
  }

  return {
    sourceName: "Get on Board",
    sourceJobId: candidate.sourceJobId,
    title,
    company: structured.company || extractGetOnBoardCompany(data.metaTitle, body),
    location: structured.location || extractLocation(body),
    workMode: normalizeStructuredWorkMode(structured.workMode) || inferWorkMode(body),
    seniority: inferSeniority(`${title} ${description}`),
    employmentType: structured.employmentType || inferEmploymentType(body),
    salaryText: structured.salaryText || extractSalary(body),
    languageRequirement: inferLanguageRequirement(body),
    applyType: inferApplyType(body),
    description,
    url: canonicalizeJobUrl(candidate.url),
  };
}

async function extractStructuredJobData(page: Page) {
  return page.evaluate(() => {
    const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]'));

    const parsed = scripts
      .flatMap((script) => {
        try {
          const json = JSON.parse(script.textContent ?? "null");
          return Array.isArray(json) ? json : [json];
        } catch {
          return [];
        }
      })
      .flatMap((item) => {
        if (Array.isArray(item?.["@graph"])) {
          return item["@graph"];
        }
        return [item];
      });

    const jobPosting = parsed.find((item) => {
      const type = item?.["@type"];
      return type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"));
    });

    if (!jobPosting) {
      return {
        title: "",
        company: "",
        location: "",
        employmentType: "",
        salaryText: "",
        description: "",
        rawText: "",
        workMode: "",
      };
    }

    const hiringOrg = jobPosting.hiringOrganization?.name ?? "";
    const location =
      jobPosting.jobLocation?.address?.addressLocality ??
      jobPosting.jobLocation?.address?.addressRegion ??
      jobPosting.jobLocation?.address?.addressCountry ??
      "";
    const employmentType = Array.isArray(jobPosting.employmentType)
      ? jobPosting.employmentType.join(", ")
      : jobPosting.employmentType ?? "";
    const description = String(jobPosting.description ?? "").replace(/<[^>]+>/g, " ");
    const salaryText =
      jobPosting.baseSalary?.value?.minValue && jobPosting.baseSalary?.value?.maxValue
        ? `${jobPosting.baseSalary.currency ?? "USD"} ${jobPosting.baseSalary.value.minValue}-${jobPosting.baseSalary.value.maxValue}`
        : "";
    const rawText = JSON.stringify(jobPosting);
    const workMode = /remote/i.test(rawText) ? "remote" : /hybrid/i.test(rawText) ? "hybrid" : "";

    return {
      title: String(jobPosting.title ?? ""),
      company: String(hiringOrg),
      location: String(location),
      employmentType: String(employmentType),
      salaryText: String(salaryText),
      description: description.trim(),
      rawText,
      workMode,
    };
  }) as Promise<{
    title: string;
    company: string;
    location: string;
    employmentType: string;
    salaryText: string;
    description: string;
    rawText: string;
    workMode: string;
  }>;
}

function inferWorkMode(text: string): ExtractedJob["workMode"] {
  const lower = text.toLowerCase();
  if (lower.includes("remote")) return "remote";
  if (lower.includes("hybrid") || lower.includes("hibr")) return "hybrid";
  if (lower.includes("in-office") || lower.includes("on-site") || lower.includes("onsite")) return "on-site";
  return "unknown";
}

function inferSeniority(text: string): ExtractedJob["seniority"] {
  const lower = text.toLowerCase();
  if (/(senior|sr\b|staff|lead|principal)/i.test(lower)) return "senior";
  if (/(semi.?senior|ssr)/i.test(lower)) return "semi-senior";
  if (/(junior|jr\b|entry level|no experience)/i.test(lower)) return "junior";
  if (/(analyst|coordinator|assistant)/i.test(lower)) return "semi-senior bajo";
  return "unknown";
}

function inferEmploymentType(text: string) {
  const lower = text.toLowerCase();
  if (lower.includes("full time")) return "full-time";
  if (lower.includes("part time")) return "part-time";
  if (lower.includes("contract")) return "contract";
  if (lower.includes("freelance")) return "freelance";
  if (lower.includes("internship")) return "internship";
  return undefined;
}

function inferLanguageRequirement(text: string) {
  const match = text.match(/(c1|c2|b2|fluent english|advanced english|english required|ingles requerido)/i);
  return match?.[0];
}

function inferApplyType(text: string): ExtractedJob["applyType"] {
  const lower = text.toLowerCase();
  if (lower.includes("easy apply")) return "easy_apply";
  if (/(apply in a snap|quick apply|one-click|postular|solicitud sencilla)/i.test(lower)) return "external_short";
  if (/(long form|application form|complete the form|external application)/i.test(lower)) return "external_long";
  return "unknown";
}

function extractSalary(text: string) {
  const match = text.match(/(\$|usd)[^\n]{0,30}\d[\d,.]*(?:[^\n]{0,20}\d[\d,.]*)?/i);
  return match?.[0]?.trim();
}

function extractLocation(text: string) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.find((line) => /(remote|hybrid|in-office|united states|argentina|mexico|colombia|chile|peru|latam)/i.test(line));
}

function cleanTitle(value: string) {
  return value.replace(/\s+/g, " ").replace(/\|\s*LinkedIn.*$/i, "").replace(/\s+-\s+Get on Board.*$/i, "").trim();
}

function cleanCompany(company: string, fallback: string) {
  if (company) {
    return company
      .replace(/\s+/g, " ")
      .replace(/\s+\d+\s+(seconds?|minutes?|hours?|days?|weeks?)\s+ago.*$/i, "")
      .replace(/\s+over\s+\d+\s+applicants.*$/i, "")
      .replace(/\s+be among the first\s+\d+.*$/i, "")
      .replace(/\s+see who .+ hired for this role.*$/i, "")
      .replace(/\s+(united states|argentina|mexico|colombia|chile|peru|latam)\s*$/i, "")
      .trim();
  }

  const titleMatch = fallback.match(/-\s*([^|-]+)$/);
  return titleMatch?.[1]?.trim() ?? "Unknown company";
}

function extractGetOnBoardCompany(metaTitle: string, body: string) {
  const metaMatch = metaTitle.match(/at\s+(.+?)\s+-/i);
  if (metaMatch?.[1]) {
    return metaMatch[1].trim();
  }

  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  return lines[1] ?? "Unknown company";
}

function ensureDescription(value: string) {
  const compact = value.replace(/\s+/g, " ").trim();
  if (compact.length >= 40) {
    return compact;
  }
  return `${compact} Additional details were limited during ingestion.`;
}

function dedupeCandidates(candidates: SearchCandidate[]) {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.sourceJobId}:${canonicalizeJobUrl(candidate.url)}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function isListingPage(title: string, body: string) {
  const lowerTitle = title.toLowerCase();
  const lowerBody = body.toLowerCase();
  if (/\b\d{2,}[+,]?\s+.*jobs\b/i.test(title)) return true;
  if (/(view all jobs|all jobs|latest job posted|recent jobs)/i.test(lowerBody)) return true;
  if ((body.match(/\bremote\b/gi) ?? []).length > 6 && (body.match(/\busd\b/gi) ?? []).length > 4) return true;
  if (lowerTitle.endsWith("jobs")) return true;
  return false;
}

function normalizeStructuredWorkMode(value: string): ExtractedJob["workMode"] | "" {
  if (value === "remote" || value === "hybrid" || value === "on-site" || value === "unknown") {
    return value;
  }

  return "";
}
