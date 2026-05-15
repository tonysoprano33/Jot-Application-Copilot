import type { Page } from "playwright";

export type PortalGuardResult = {
  status: "aborted" | "review_ready";
  finalNotes: string;
};

export type DetectPortalGuardOptions = {
  allowLoginStep?: boolean;
};

export async function detectPortalGuard(page: Page, source: string, options: DetectPortalGuardOptions = {}) {
  const url = page.url().toLowerCase();
  const text = await readPageText(page);
  const lower = text.toLowerCase();

  if (url.includes("/checkpoint/") || url.includes("/challenge/") || url.includes("captcha")) {
    return review(`${source} requires manual verification because the session hit a checkpoint or captcha.`);
  }

  if (hasAny(lower, ["captcha", "recaptcha", "security verification", "verify your identity", "two-step verification", "challenge"])) {
    return review(`${source} requires manual verification because it asked for captcha or identity verification.`);
  }

  if (hasAny(lower, ["wrong password", "incorrect password", "couldn't find a linkedin account", "there was a problem logging in", "check your email and password"])) {
    return review(`${source} requires manual review because the current credentials did not pass the portal login step.`);
  }

  if (!options.allowLoginStep && (url.includes("authwall") || url.includes("/login") || url.includes("/webpros/login"))) {
    return review(`${source} requires manual review because the portal redirected the apply flow to a login step.`);
  }

  if (!options.allowLoginStep && hasAny(lower, ["sign in with email", "sign in with google", "sign in with linkedin", "sign in with github"])) {
    return review(`${source} requires manual review because the apply flow is blocked behind account sign-in.`);
  }

  if (hasAny(lower, ["job is no longer available", "no longer accepting applications", "vacancy expired", "esta vacante ya no está disponible", "ya no recibe postulaciones"])) {
    return abort(`${source} reports that this vacancy is no longer accepting applications.`);
  }

  if (hasAny(lower, ["already applied", "ya postulaste", "already submitted an application"])) {
    return abort(`${source} reports that an application already exists for this vacancy.`);
  }

  if (hasAny(lower, ["too many requests", "try again later", "rate limit", "temporarily unavailable"])) {
    return review(`${source} is throttling requests right now. Retry later or review manually.`);
  }

  return null;
}

export async function detectSubmissionConfirmation(page: Page) {
  const text = (await readPageText(page)).toLowerCase();
  return hasAny(text, [
    "application submitted",
    "your application was sent",
    "solicitud enviada",
    "postulacion enviada",
    "applied successfully",
    "your application has been submitted",
  ]);
}

export async function classifyMissingApplyButton(page: Page, source: string) {
  const text = (await readPageText(page)).toLowerCase();

  if (hasAny(text, ["apply on company website", "apply on company site", "sitio de la empresa", "ir al sitio de la empresa"])) {
    return abort(`${source} redirected this vacancy to an external apply flow that still needs manual review.`);
  }

  if (hasAny(text, ["already applied", "ya postulaste", "application submitted"])) {
    return abort(`${source} indicates this vacancy was already applied before.`);
  }

  if (hasAny(text, ["job is no longer available", "no longer accepting applications", "ya no recibe postulaciones"])) {
    return abort(`${source} indicates the vacancy is no longer available.`);
  }

  return review(`${source} did not expose a supported apply button on this page.`);
}

function hasAny(text: string, needles: string[]) {
  return needles.some((needle) => text.includes(needle));
}

async function readPageText(page: Page) {
  return page.evaluate(() => document.body?.innerText ?? "");
}

function review(finalNotes: string): PortalGuardResult {
  return {
    status: "review_ready",
    finalNotes,
  };
}

function abort(finalNotes: string): PortalGuardResult {
  return {
    status: "aborted",
    finalNotes,
  };
}

export function pageLooksLikeLoginStep(page: Pick<Page, "url">, text: string) {
  const url = page.url().toLowerCase();
  const lower = text.toLowerCase();

  return (
    url.includes("authwall") ||
    url.includes("/login") ||
    url.includes("/checkpoint/challenge") ||
    hasAny(lower, [
      "sign in",
      "agree & join",
      "continue with google",
      "continue with email",
      "join linkedin",
      "welcome back",
    ])
  );
}
