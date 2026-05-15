import type { AnswerContext, AutomationProfile, EffectiveAutomationConfig, FieldMeta, ResolvedAnswer } from "@/lib/automation/types";
import { normalizeAnswerTemplateKey } from "@/lib/answer-templates";

export function resolveAnswer(
  prompt: string,
  profile: AutomationProfile,
  config: EffectiveAutomationConfig,
  field?: FieldMeta,
  context?: AnswerContext,
): ResolvedAnswer | null {
  const text = prompt.toLowerCase();
  const fromTemplate = (key: string, answerType: string) => {
    const match = profile.answerTemplates.find((item) => normalizeAnswerTemplateKey(item.key) === key);
    return match ? answer(prompt, match.value, answerType) : null;
  };

  if (field && field.tagName === "textarea" && config.coverLetter) {
    if (matches(text, ["cover letter", "message", "why are you", "por que", "about yourself", "why do you want"])) {
      return answer(prompt, config.coverLetter, "cover_letter");
    }
  }

  if (matches(text, ["full name", "name", "nombre"])) {
    return answer(prompt, profile.name, "profile");
  }

  if (matches(text, ["email", "correo"])) {
    return answer(prompt, profile.email, "profile");
  }

  if (matches(text, ["phone", "telefono", "celular", "mobile"])) {
    return config.phoneNumber ? answer(prompt, config.phoneNumber, "contact") : null;
  }

  if (matches(text, ["location", "ubicacion", "city", "country"])) {
    return answer(prompt, `${profile.location}, ${profile.country}`, "profile");
  }

  if (matches(text, ["physical address", "street address", "direccion"])) {
    return answer(prompt, `${profile.location}, ${profile.country}`, "profile");
  }

  if (matches(text, ["linkedin"])) {
    if (matches(text, ["github", "portfolio", "website", "links", "repositories", "case studies"])) {
      const linkBundle = buildLinkBundle(profile);
      return linkBundle ? answer(prompt, linkBundle, "profile") : null;
    }

    return profile.linkedinUrl ? answer(prompt, profile.linkedinUrl, "profile") : null;
  }

  if (matches(text, ["headline", "titulo profesional"])) {
    return config.linkedInHeadline
      ? answer(prompt, config.linkedInHeadline, "profile")
      : null;
  }

  if (matches(text, ["github"])) {
    return profile.githubUrl ? answer(prompt, profile.githubUrl, "profile") : null;
  }

  if (matches(text, ["portfolio", "website", "sitio"])) {
    if (matches(text, ["linkedin", "github", "links", "repositories", "case studies"])) {
      const linkBundle = buildLinkBundle(profile);
      return linkBundle ? answer(prompt, linkBundle, "profile") : null;
    }

    return profile.portfolioUrl ? answer(prompt, profile.portfolioUrl, "profile") : null;
  }

  if (matches(text, ["salary", "compensation", "expected pay", "remuneracion", "salario"])) {
    return config.expectedSalary
      ? answer(prompt, config.expectedSalary, "expectation")
      : fromTemplate("salary", "expectation");
  }

  if (matches(text, ["english", "ingles"])) {
    const englishValue = normalizeEnglishLevel(fromTemplate("english", "profile")?.value ?? profile.englishLevel, prompt);
    return answer(prompt, englishValue, "profile");
  }

  if (matches(text, ["spoken english", "describe your english", "english proficiency", "how would you describe your spoken english"])) {
    const englishValue = normalizeEnglishLevel(fromTemplate("english", "profile")?.value ?? profile.englishLevel, prompt);
    return answer(prompt, englishValue, "profile");
  }

  if (matches(text, ["years", "anos", "a\u00f1os", "experience with"])) {
    if (matches(text, ["python"])) {
      return config.yearsPython
        ? answer(prompt, config.yearsPython, "experience")
        : fromTemplate("python_years", "experience");
    }

    if (matches(text, ["sql"])) {
      return config.yearsSql
        ? answer(prompt, config.yearsSql, "experience")
        : fromTemplate("sql_years", "experience");
    }

    if (matches(text, ["excel"])) {
      return config.yearsExcel
        ? answer(prompt, config.yearsExcel, "experience")
        : fromTemplate("excel_years", "experience");
    }

    const generalExperience = resolveGeneralExperienceAnswer(prompt, profile, context);
    if (generalExperience) {
      return answer(prompt, generalExperience, "experience");
    }
  }

  if (matches(text, ["worked directly with business stakeholders", "leadership teams", "gather requirements", "design solutions"])) {
    return answer(prompt, "Yes", "experience");
  }

  if (matches(text, ["how comfortable are you", "client meetings", "strategic discussions", "solution planning"])) {
    return answer(prompt, "Very comfortable", "experience");
  }

  if (matches(text, ["bachelor's degree", "bachelors degree", "licenciatura", "degree completed"])) {
    return answer(prompt, "No", "education");
  }

  if (matches(text, ["experience using jira", "jira as an agile project management tool", "jira"])) {
    return answer(prompt, "No", "experience");
  }

  if (matches(text, ["est hours", "u.s.-based team", "business hours", "time zone"])) {
    return answer(prompt, "Yes", "availability");
  }

  if (matches(text, ["comfortable commuting", "commuting to this job's location", "travel to this job's location"])) {
    return answer(prompt, "No", "preference");
  }

  if (matches(text, ["which of the following platforms", "select all that apply", "tools or technologies"])) {
    const platformStack = buildPlatformStackAnswer(profile, context);
    return platformStack ? answer(prompt, platformStack, "experience") : null;
  }

  if (matches(text, ["work authorization", "visa", "sponsorship", "permiso de trabajo"])) {
    return config.workAuthorization
      ? answer(prompt, config.workAuthorization, "legal")
      : fromTemplate("work_authorization", "legal");
  }

  if (matches(text, ["citizenship", "employment eligibility"])) {
    return answer(prompt, "I require sponsorship", "legal");
  }

  if (matches(text, ["need sponsorship", "require sponsorship", "sponsorship required"])) {
    return config.sponsorshipNeeded
      ? answer(prompt, config.sponsorshipNeeded, "legal")
      : fromTemplate("needs_sponsorship", "legal");
  }

  if (matches(text, ["relocate", "reubic", "mudarte"])) {
    if (config.willingToRelocate) {
      const normalizedRelocation = config.willingToRelocate.toLowerCase();
      if (normalizedRelocation.includes("prob")) {
        return answer(prompt, "Yes", "preference");
      }
      return answer(prompt, config.willingToRelocate, "preference");
    }

    return fromTemplate("relocate", "preference");
  }

  if (matches(text, ["contractor", "freelance", "independent contractor"])) {
    return config.contractorPreference
      ? answer(prompt, config.contractorPreference, "preference")
      : fromTemplate("contractor", "preference");
  }

  if (matches(text, ["notice period", "start date", "available", "disponibilidad"])) {
    return config.noticePeriod
      ? answer(prompt, config.noticePeriod, "availability")
      : fromTemplate("availability", "availability");
  }

  if (matches(text, ["how did you hear", "where did you hear", "como te enteraste"])) {
    return answer(prompt, context?.source ?? "LinkedIn", "source");
  }

  if (field && field.tagName === "textarea" && matches(text, ["summary", "about", "sobre vos", "tell us about"])) {
    if (matches(text, ["interests you most", "motivation", "why"])) {
      const motivation = buildMotivationAnswer(profile, context);
      return motivation ? answer(prompt, motivation, "cover_letter") : null;
    }

    return answer(prompt, profile.summary, "profile");
  }

  if (
    field &&
    field.tagName === "textarea" &&
    matches(text, ["cover letter", "message", "why are you", "why do you want", "por que", "motivation", "interested"])
  ) {
    const tailoredLetter = buildTailoredCoverLetter(profile, config, context, prompt);
    return tailoredLetter ? answer(prompt, tailoredLetter, "cover_letter") : null;
  }

  if (
    field &&
    field.tagName === "textarea" &&
    matches(text, ["project", "proyecto", "achievement", "logro", "relevant experience", "similar experience"])
  ) {
    const customProjectAnswer = fromTemplate("project_story", "project");
    if (customProjectAnswer) {
      return customProjectAnswer;
    }

    const projectAnswer = buildProjectEvidence(profile);
    return projectAnswer ? answer(prompt, projectAnswer, "project") : null;
  }

  return null;
}

function buildProjectEvidence(profile: AutomationProfile) {
  const projects = profile.projects.slice(0, 2);
  if (projects.length === 0) {
    return null;
  }

  return projects
    .map((project) => {
      const evidence = project.evidence ? ` Evidencia: ${project.evidence}.` : "";
      return `${project.name}: ${project.summary} Stack: ${project.stack}.${evidence}`;
    })
    .join(" ");
}

function buildLinkBundle(profile: AutomationProfile) {
  const links = [profile.portfolioUrl, profile.linkedinUrl, profile.githubUrl].filter(Boolean);
  return links.length > 0 ? links.join(" | ") : null;
}

function resolveGeneralExperienceAnswer(prompt: string, profile: AutomationProfile, context?: AnswerContext) {
  const text = prompt.toLowerCase();
  const projectText = profile.projects.map((project) => `${project.name} ${project.summary} ${project.stack}`).join(" ").toLowerCase();
  const description = `${context?.description ?? ""} ${context?.jobTitle ?? ""}`.toLowerCase();
  const combined = `${text} ${projectText} ${description}`;

  if (matches(combined, ["openai", "chatgpt", "claude", "llm", "ai tools", "ai-assisted"])) {
    return "1-2 years";
  }

  if (matches(combined, ["workflow automation", "automation platforms", "api integrations", "systems integration"])) {
    return "1-2 years";
  }

  if (matches(combined, ["operational processes", "business workflows", "operations", "process design"])) {
    return "1-2 years";
  }

  if (matches(text, ["years of experience", "how many years"])) {
    return "1-2 years";
  }

  return null;
}

function buildMotivationAnswer(profile: AutomationProfile, context?: AnswerContext) {
  const company = context?.company?.trim() || "the team";
  const role = context?.jobTitle?.trim() || "this role";
  const strengths = inferStrengths(profile, context?.description);

  return `I enjoy turning manual operations into reliable workflows, and ${role} at ${company} feels like a strong fit for my background in ${strengths}.`;
}

function buildPlatformStackAnswer(profile: AutomationProfile, context?: AnswerContext) {
  const text = `${profile.summary} ${context?.description ?? ""} ${profile.projects.map((project) => `${project.summary} ${project.stack}`).join(" ")}`.toLowerCase();
  const selected = [
    ["openai", "OpenAI"],
    ["api", "API integrations"],
    ["automation", "Workflow automation platforms"],
    ["chatbot", "AI chatbot systems"],
    ["crm", "CRM integrations"],
    ["power automate", "Power Automate"],
    ["zapier", "Zapier"],
    ["claude", "Claude"],
  ].filter(([token]) => text.includes(token)).map(([, label]) => label);

  const fallback = ["OpenAI", "API integrations", "Workflow automation platforms"];
  const values = selected.length > 0 ? selected : fallback;
  return values.join(" | ");
}

function buildTailoredCoverLetter(
  profile: AutomationProfile,
  config: EffectiveAutomationConfig,
  context: AnswerContext | undefined,
  prompt: string,
) {
  const role = context?.jobTitle?.trim() || "the role";
  const company = context?.company?.trim() || "your team";
  const summary = compact(profile.summary, 160);
  const strengths = inferStrengths(profile, context?.description);
  const availability = config.noticePeriod?.trim() || "1 week";
  const expectedSalary = config.expectedSalary?.trim();
  const isSpanish = looksSpanish(prompt);

  if (isSpanish) {
    return [
      `Me interesa ${role} en ${company} porque encaja con mi experiencia en ${strengths}.`,
      summary ? `Aporto ${summary}` : "",
      `Puedo empezar en ${availability}${expectedSalary ? ` y mi expectativa salarial es ${expectedSalary}` : ""}.`,
      "Gracias por considerar mi perfil.",
    ].filter(Boolean).join(" ");
  }

  return [
    `I am interested in the ${role} opportunity at ${company} because it aligns with my experience in ${strengths}.`,
    summary ? `I bring ${summary}` : "",
    `I can start within ${availability}${expectedSalary ? ` and I am targeting ${expectedSalary}` : ""}.`,
    "Thank you for considering my application.",
  ].filter(Boolean).join(" ");
}

function inferStrengths(profile: AutomationProfile, description?: string) {
  const descriptionText = (description ?? "").toLowerCase();
  const topProjects = profile.projects.slice(0, 3);
  const stack = topProjects
    .flatMap((project) => project.stack.split(/[,+/]/))
    .map((item) => item.trim())
    .filter(Boolean);

  const preferred = [
    ["sql", "SQL and data analysis"],
    ["python", "Python automation and data workflows"],
    ["excel", "reporting and operational analysis"],
    ["dashboard", "reporting and dashboards"],
    ["automation", "process automation"],
    ["operations", "operations analysis"],
  ] as const;

  const matched = preferred
    .filter(([token]) => descriptionText.includes(token))
    .map(([, label]) => label);

  if (matched.length > 0) {
    return matched.slice(0, 2).join(" and ");
  }

  if (stack.length > 0) {
    return compactList(stack.slice(0, 3));
  }

  return "automation, data analysis, and operational improvement";
}

function compact(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1).trimEnd()}.`;
}

function compactList(values: string[]) {
  return [...new Set(values)].join(", ");
}

function normalizeEnglishLevel(value: string, prompt: string) {
  const normalized = value.trim().toLowerCase();
  if (normalized.includes("intermed")) {
    return "Intermediate";
  }
  if (normalized.includes("advanced") || normalized.includes("avanz")) {
    return prompt.toLowerCase().includes("spoken english") ? "Fluent" : "Advanced";
  }
  if (normalized.includes("basic") || normalized.includes("basic")) {
    return "Basic";
  }
  if (normalized.includes("flu")) {
    return "Fluent";
  }
  if (normalized.includes("native") || normalized.includes("bilingual")) {
    return "Native / Bilingual";
  }

  return value;
}

function looksSpanish(text: string) {
  const lower = text.toLowerCase();
  return matches(lower, [" por ", "porque", "carta", "mensaje", "interesa", "postul"]);
}

function matches(text: string, needles: string[]) {
  return needles.some((needle) => text.includes(needle));
}

function answer(questionText: string, value: string, answerType: string): ResolvedAnswer {
  return {
    value,
    answerType,
    questionText,
  };
}
